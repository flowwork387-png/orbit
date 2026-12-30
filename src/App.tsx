import { ChatLock } from './components/ChatLock';
import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Copy,
  Check,
  MessageCircle,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import { logToRecycleBin } from './lib/recycleBin';
import {
  formatTime,
  generateOrbitCode,
  getCompanionAvatar,
  getCompanionName,
  getDirectChatId,
  MOOD_OPTIONS,
  NOVA_AVATAR_URL,
} from './lib/constants';
import { useTheme } from './hooks/useTheme';
import { useNotifications } from './hooks/useNotifications';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { NovaChatView } from './components/NovaChatView';
import { DirectChatView } from './components/DirectChatView';
import { SettingsView } from './components/SettingsView';
import { AdminPanel } from './components/AdminPanel';
import { NovaSetupModal } from './components/NovaSetupModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { StatusLights } from './components/StatusLights';
import { NotificationPopup, type PopupNotificationItem } from './components/NotificationPopup';
import { computeChatTimeGap, toMillis } from './lib/timeGap';
import { isUserOnline } from './lib/presence';
import { useVisualViewport } from './hooks/useVisualViewport';
import type {
  DirectChat,
  DirectMessage,
  GlobalConfig,
  NovaMessage,
  NovaReminder,
  UserDirectoryEntry,
  UserProfile,
} from './types';

type ActiveView =
  | { type: 'nova' }
  | { type: 'direct'; chatId: string }
  | { type: 'settings' };

const PROFILE_CACHE_KEY = 'orbit-cached-profile-v1';

function readCachedProfile(): UserProfile | null {
  try {
    const raw = localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (!parsed?.uid || !parsed?.code) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedProfile(p: UserProfile | null) {
  try {
    if (!p) {
      localStorage.removeItem(PROFILE_CACHE_KEY);
      return;
    }
    const { createdAt: _c, updatedAt: _u, lastChatAt: _l, ...safe } = p;
    localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(safe));
  } catch {
    // ignore storage errors
  }
}

function OrbitApp() {
  const { dark, toggle: toggleTheme } = useTheme();
  const { supported: notifSupported, permission: notifPermission, requestPermission, notify } =
    useNotifications();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(() => readCachedProfile());
  const [globalConfig, setGlobalConfig] = useState<GlobalConfig | null>(null);
  const [directChats, setDirectChats] = useState<DirectChat[]>([]);
  const [directMessages, setDirectMessages] = useState<DirectMessage[]>([]);
  const [novaMessages, setNovaMessages] = useState<NovaMessage[]>([]);
  const [novaReminders, setNovaReminders] = useState<NovaReminder[]>([]);
  const [authError, setAuthError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileRetryTick, setProfileRetryTick] = useState(0);
  const [contactPresence, setContactPresence] = useState<Record<string, number>>({});
  const triggeredRemindersRef = useRef<Set<string>>(new Set());
  const deliveredMarkerRef = useRef<Set<string>>(new Set());
  const lastDirectAlertRef = useRef<Map<string, string>>(new Map());
  const autoPingInFlightRef = useRef(false);
  const askingCharacterRef = useRef(false);
  const latestProfileRef = useRef<UserProfile | null>(null);
  const latestNovaMsgsRef = useRef<NovaMessage[]>([]);
  const latestGlobalCfgRef = useRef<GlobalConfig | null>(null);

  // Floating in-app notification popup state
  const [popupNotif, setPopupNotif] = useState<PopupNotificationItem | null>(null);
  const [dismissedNotifPrompt, setDismissedNotifPrompt] = useState<boolean>(() => {
    try {
      return localStorage.getItem('orbit-notif-prompt-dismissed') === '1';
    } catch {
      return false;
    }
  });

  // Navigation — support direct ?open=nova / ?open=direct&chatId=... deep links from notifications
  const [activeView, setActiveView] = useState<ActiveView>(() => {
    if (typeof window === 'undefined') return { type: 'nova' };
    const params = new URLSearchParams(window.location.search);
    const chatId = params.get('chatId');
    if (params.get('open') === 'direct' && chatId) {
      return { type: 'direct', chatId };
    }
    return { type: 'nova' };
  });
  const [mobileShowPane, setMobileShowPane] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('open') === 'nova' ||
      params.get('open') === 'direct' ||
      params.get('nova') === '1' ||
      window.location.hash === '#nova'
    );
  });

  // Code search
  const [codeInput, setCodeInput] = useState('');
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmDeleteChatId, setConfirmDeleteChatId] = useState<string | null>(null);

  // Admin panel session (unlocked via username "admin" + password — remembered without Google email)
  const [adminToken, setAdminToken] = useState<string | null>(() =>
    localStorage.getItem('orbit-admin-token') || sessionStorage.getItem('orbit-admin-token')
  );
  const [inAdminPanel, setInAdminPanel] = useState<boolean>(() =>
    Boolean(
      localStorage.getItem('orbit-admin-active') === '1' &&
        (localStorage.getItem('orbit-admin-token') || sessionStorage.getItem('orbit-admin-token'))
    )
  );

  // Live green/red status lights for Firebase (DB) & Gemini API
  const [firebaseOk, setFirebaseOk] = useState<boolean | null>(null);
  const [apiOk, setApiOk] = useState<boolean | null>(null);
  const [apiLabel, setApiLabel] = useState<string>('API: Checking…');

  const persistAdminToken = (token: string | null) => {
    setAdminToken(token);
    if (token) {
      localStorage.setItem('orbit-admin-token', token);
      sessionStorage.setItem('orbit-admin-token', token);
    } else {
      localStorage.removeItem('orbit-admin-token');
      localStorage.removeItem('orbit-admin-active');
      sessionStorage.removeItem('orbit-admin-token');
    }
  };

  const viewport = useVisualViewport(mobileShowPane);

  const isSameView = (a?: ActiveView | null, b?: ActiveView | null) => {
    if (!a || !b) return false;
    if (a.type !== b.type) return false;
    if (a.type === 'direct' && b.type === 'direct') return a.chatId === b.chatId;
    return true;
  };

  const openPane = React.useCallback(
    (nextView: ActiveView, opts?: { replace?: boolean }) => {
      setActiveView(nextView);
      setMobileShowPane(true);
      if (typeof window === 'undefined') return;
      const curState = window.history.state as { orbitPane?: string; view?: ActiveView } | null;
      const nextState = { orbitPane: 'pane', view: nextView };
      if (opts?.replace) {
        window.history.replaceState(nextState, '');
      } else if (curState?.orbitPane !== 'pane' || !isSameView(curState.view, nextView)) {
        window.history.pushState(nextState, '');
      }
    },
    []
  );

  const goBackFromPane = React.useCallback(() => {
    if (typeof window !== 'undefined') {
      const curState = window.history.state as { orbitPane?: string } | null;
      if (curState?.orbitPane === 'pane') {
        window.history.back();
        return;
      }
    }
    setMobileShowPane(false);
  }, []);

  // Seed history root sentinel & handle hardware mobile Back button cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state?.orbitPane) {
      window.history.replaceState(
        mobileShowPane ? { orbitPane: 'pane', view: activeView } : { orbitPane: 'list' },
        ''
      );
    }

    const onPopState = (ev: PopStateEvent) => {
      const state = ev.state as { orbitPane?: string; view?: ActiveView } | null;
      if (state?.orbitPane === 'admin') {
        setInAdminPanel(true);
        return;
      }
      setInAdminPanel(false);
      if (state?.orbitPane === 'pane' && state.view) {
        setActiveView(state.view);
        setMobileShowPane(true);
      } else {
        setMobileShowPane(false);
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enterAdminPanel = (token: string) => {
    persistAdminToken(token);
    localStorage.setItem('orbit-admin-active', '1');
    setInAdminPanel(true);
    if (typeof window !== 'undefined' && window.history.state?.orbitPane !== 'admin') {
      window.history.pushState({ orbitPane: 'admin' }, '');
    }
  };

  const exitAdminPanel = () => {
    setInAdminPanel(false);
    localStorage.removeItem('orbit-admin-active');
    if (typeof window !== 'undefined' && window.history.state?.orbitPane === 'admin') {
      window.history.back();
    }
  };

  // Unified alert: shows sleek in-app pop-up banner AND mobile/desktop OS notification + chime
  const pushAlert = React.useCallback(
    (
      title: string,
      body: string,
      opts?: {
        avatarUrl?: string;
        badge?: string;
        target?: { type: 'nova' } | { type: 'direct'; chatId: string };
        tag?: string;
      }
    ) => {
      const cleanBody = (body || 'Sent you a message').trim();
      setPopupNotif({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        body: cleanBody,
        avatarUrl: opts?.avatarUrl,
        badge: opts?.badge,
        tag: opts?.tag,
        target: opts?.target,
      });
      notify(title, cleanBody, {
        avatarUrl: opts?.avatarUrl,
        tag: opts?.tag,
        target: opts?.target,
      });
    },
    [notify]
  );

  // Handle tapping a mobile/desktop Service Worker notification
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; target?: { type?: string; chatId?: string } | null } | null;
      if (data?.type !== 'ORBIT_OPEN_CHAT' || !data.target) return;
      if (data.target.type === 'direct' && data.target.chatId) {
        setActiveView({ type: 'direct', chatId: data.target.chatId });
        setMobileShowPane(true);
      } else if (data.target.type === 'nova') {
        setActiveView({ type: 'nova' });
        setMobileShowPane(true);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  const checkSystemStatus = async (forceProbe = false) => {
    setFirebaseOk(null);
    setApiOk(null);
    setApiLabel('API: Checking…');

    testFirestoreConnection()
      .then((ok) => setFirebaseOk(ok))
      .catch(() => setFirebaseOk(false));

    try {
      const res = await fetch(`/api/health?${forceProbe ? 'force=1' : 'probe=1'}`);
      const data = (await res.json()) as {
        ok?: boolean;
        aiConfigured?: boolean;
        aiLive?: boolean;
        aiError?: string | null;
        model?: string;
      };
      const working = Boolean(res.ok && data.ok && data.aiConfigured && data.aiLive);
      setApiOk(working);
      setApiLabel(
        working
          ? `API: OK (${data.model || 'active'})`
          : `API: ${data.aiError || (data.aiConfigured ? 'Error' : 'Key missing')}`
      );
    } catch {
      setApiOk(false);
      setApiLabel('API: Offline');
    }
  };

  // Boot lazy status check + redirect sign-in (only when pending) + Auth listener
  useEffect(() => {
    const statusTimer = window.setTimeout(() => void checkSystemStatus(false), 1200);
    const hadPendingRedirect = sessionStorage.getItem('orbit-pending-redirect') === '1';
    if (hadPendingRedirect) {
      getRedirectResult(auth)
        .then((result) => {
          sessionStorage.removeItem('orbit-pending-redirect');
          if (!result?.user && !auth.currentUser) {
            setAuthError(
              'Google sign-in redirect was blocked by browser cookie/privacy settings. Open this site in Chrome Incognito (or disable popup/ad-blocker extensions) so Google popup login can complete.'
            );
          }
        })
        .catch((err) => {
          sessionStorage.removeItem('orbit-pending-redirect');
          const code = (err as { code?: string })?.code || '';
          if (code === 'auth/unauthorized-domain') {
            setAuthError(
              `Add "${window.location.hostname}" to Firebase Console → Authentication → Settings → Authorized domains.`
            );
          } else if (err instanceof Error && err.message) {
            setAuthError(err.message);
          }
        });
    }
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (nextUser) {
        sessionStorage.removeItem('orbit-pending-redirect');
        setAuthError('');
        setProfile((prev) => {
          if (prev && prev.uid !== nextUser.uid) {
            writeCachedProfile(null);
            return null;
          }
          return prev;
        });
      } else {
        setProfile(null);
        writeCachedProfile(null);
      }
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => {
      window.clearTimeout(statusTimer);
      unsub();
    };
  }, []);

  // Ensure user profile & public directory entry exist on sign-in
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setProfile(null);
      writeCachedProfile(null);
      return;
    }

    const userRef = doc(db, 'users', user.uid);
    let cancelled = false;
    setProfileError('');

    (async () => {
      let currentStep = 'read users profile';
      const runLoad = async (isRetry: boolean): Promise<void> => {
        try {
          if (isRetry) {
            await user.getIdToken(true);
          }
          currentStep = `getDoc(users/${user.uid})`;
          const snap = await getDoc(userRef);
          if (!snap.exists() && !cancelled) {
            let code = generateOrbitCode();
            // Ensure unique code in directory
            for (let i = 0; i < 4; i++) {
              currentStep = `getDoc(userDirectory/${code})`;
              const existing = await getDoc(doc(db, 'userDirectory', code));
              if (!existing.exists()) break;
              code = generateOrbitCode();
            }
            const displayName = (user.displayName || user.email?.split('@')[0] || 'Orbit User')
              .trim()
              .slice(0, 40);
            const photoURL = (user.photoURL || '').slice(0, 500);

            currentStep = `setDoc(userDirectory/${code})`;
            await setDoc(doc(db, 'userDirectory', code), {
              uid: user.uid,
              code,
              displayName,
              photoURL,
              lastSeenMs: Date.now(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            currentStep = `setDoc(users/${user.uid})`;
            await setDoc(userRef, {
              uid: user.uid,
              code,
              displayName,
              email: (user.email || '').slice(0, 160),
              photoURL,
              novaMood: 'friend',
              customMoodNote: '',
              userGender: '',
              onboardingComplete: false,
              novaName: 'Nova',
              novaGender: 'female',
              novaAvatarUrl: '',
              novaAppearance: '',
              novaRefImageUrl: '',
              blocked: false,
              aboutUser: '',
              novaMemory: '',
              characterStory: '',
              autoPingEnabled: true,
              autoPingMinutes: 120,
              lastAutoPingMs: 0,
              adminAskedCharacter: false,
              userTopic: '',
              adminGuidance: '',
              scheduledMessage: '',
              scheduledTopic: '',
              scheduledAtMs: 0,
              scheduledSent: false,
              lastMessagePreview: '',
              lastSeenMs: Date.now(),
              unreadAdminAlerts: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          // Bind pending username/password from Sign up tab once verified
          const pendingRaw = localStorage.getItem('orbit-pending-signup');
          if (pendingRaw && !cancelled) {
            try {
              const pending = JSON.parse(pendingRaw) as { username?: string; password?: string; displayName?: string };
              if (pending.username && pending.password) {
                await fetch('/api/auth/set-credentials', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    uid: user.uid,
                    email: user.email || '',
                    username: pending.username,
                    password: pending.password,
                  }),
                });
              }
            } catch {
              // Non-blocking
            } finally {
              localStorage.removeItem('orbit-pending-signup');
            }
          }
        } catch (err) {
          const raw = err instanceof Error ? err.message : String(err);
          const code = (err as { code?: string })?.code || '';
          if (!isRetry && (code === 'permission-denied' || raw.toLowerCase().includes('insufficient permissions'))) {
            await runLoad(true);
            return;
          }
          if (!cancelled) {
            const verifyHint =
              user.emailVerified === false
                ? ' (Email is not verified yet — sign in with a verified Google account.)'
                : '';
            setProfileError(`${raw} [${currentStep}]${verifyHint}`);
          }
          try {
            handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
          } catch {
            // Error already surfaced via profileError state
          }
        }
      };

      await runLoad(false);
    })();

    const unsubProfile = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          const next = snap.data() as UserProfile;
          setProfileError('');
          setProfile(next);
          writeCachedProfile(next);
        }
      },
      (err) => {
        if (!cancelled) {
          const raw = err instanceof Error ? err.message : String(err);
          const verifyHint =
            user.emailVerified === false
              ? ' (Email not verified yet.)'
              : '';
          setProfileError(`${raw} [onSnapshot(users)]${verifyHint}`);
        }
      }
    );

    return () => {
      cancelled = true;
      unsubProfile();
    };
  }, [authReady, user?.uid, profileRetryTick]);

  // Online Presence Heartbeat (updates lastSeenMs on sign-in, tab focus, and every 2 min while visible)
  useEffect(() => {
    if (!authReady || !user || !profile) return;
    const uid = profile.uid;
    const code = profile.code;

    const pingPresence = () => {
      if (document.hidden) return;
      const now = Date.now();
      updateDoc(doc(db, 'users', uid), {
        lastSeenMs: now,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      if (/^ORB-[0-9A-F]{8}$/.test(code)) {
        updateDoc(doc(db, 'userDirectory', code), {
          lastSeenMs: now,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    };

    pingPresence();
    const interval = window.setInterval(pingPresence, 2 * 60_000);
    const onVisibility = () => {
      if (!document.hidden) pingPresence();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authReady, user?.uid, profile?.uid, profile?.code]);

  // Refresh online status for up to 20 visible direct contacts (low read quota via getDoc)
  useEffect(() => {
    if (!authReady || !user || !profile) {
      setContactPresence({});
      return;
    }
    const codes = Array.from(
      new Set(
        directChats
          .filter((c) => !c.deletedBy?.includes(profile.uid))
          .slice(0, 20)
          .map((c) => {
            const otherUid = c.participants.find((id) => id !== profile.uid) || '';
            return c.participantCodes?.[otherUid] || '';
          })
          .filter((code) => /^ORB-[0-9A-F]{8}$/.test(code))
      )
    );
    if (codes.length === 0) return;

    let cancelled = false;
    const refresh = async () => {
      const next: Record<string, number> = {};
      await Promise.all(
        codes.map(async (code) => {
          try {
            const snap = await getDoc(doc(db, 'userDirectory', code));
            if (snap.exists()) {
              const data = snap.data() as { lastSeenMs?: number };
              next[code] = typeof data.lastSeenMs === 'number' ? data.lastSeenMs : 0;
            }
          } catch {
            // ignore individual lookup error
          }
        })
      );
      if (!cancelled) {
        setContactPresence((prev) => ({ ...prev, ...next }));
      }
    };

    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [authReady, user?.uid, profile?.uid, directChats]);

  // Listen to global config
  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = onSnapshot(
      doc(db, 'appConfig', 'global'),
      (snap) => {
        if (snap.exists()) setGlobalConfig(snap.data() as GlobalConfig);
      },
      () => {}
    );
    return unsub;
  }, [authReady, user?.uid]);

  // Listen to user's direct chats
  useEffect(() => {
    if (!authReady || !user) {
      setDirectChats([]);
      return;
    }
    const q = query(
      collection(db, 'directChats'),
      where('participants', 'array-contains', user.uid),
      limit(50)
    );
    let initial = true;
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectChat, 'id'>) }));
        // Mark newly received messages as deliveredTo so senders get double ticks promptly
        list.forEach((chat) => {
          if (!chat.lastMessageSenderId || chat.lastMessageSenderId === user.uid) return;
          const markerKey = `${chat.id}:${String((chat.updatedAt as { seconds?: number })?.seconds || '')}:${chat.lastMessageText}`;
          if (deliveredMarkerRef.current.has(markerKey)) return;
          deliveredMarkerRef.current.add(markerKey);
          const recentQ = query(
            collection(db, `directChats/${chat.id}/messages`),
            orderBy('createdAt', 'desc'),
            limit(5)
          );
          getDocs(recentQ)
            .then((mSnap) => {
              mSnap.docs.forEach((md) => {
                const data = md.data() as DirectMessage;
                if (data.senderId !== user.uid && !data.deliveredTo?.includes(user.uid)) {
                  updateDoc(doc(db, `directChats/${chat.id}/messages`, md.id), {
                    deliveredTo: arrayUnion(user.uid),
                  }).catch(() => {});
                }
              });
            })
            .catch(() => {});
        });
        if (!initial) {
          snap.docChanges().forEach((chg) => {
            if (chg.type === 'modified' || chg.type === 'added') {
              const chat = chg.doc.data() as DirectChat;
              if (chat.lastMessageSenderId && chat.lastMessageSenderId !== user.uid) {
                const updatedKey = `${toMillis(chat.updatedAt)}:${chat.lastMessageSenderId}:${chat.lastMessageText}`;
                if (lastDirectAlertRef.current.get(chg.doc.id) === updatedKey) return;
                lastDirectAlertRef.current.set(chg.doc.id, updatedKey);
                const senderName = chat.participantNames?.[chat.lastMessageSenderId] || 'New message';
                const senderPhoto = chat.participantPhotos?.[chat.lastMessageSenderId] || '';
                const viewingThisChat =
                  !document.hidden && activeView.type === 'direct' && activeView.chatId === chg.doc.id;
                if (!viewingThisChat) {
                  pushAlert(senderName, chat.lastMessageText || 'Sent an attachment', {
                    avatarUrl: senderPhoto || undefined,
                    badge: 'Direct',
                    tag: `direct-${chg.doc.id}`,
                    target: { type: 'direct', chatId: chg.doc.id },
                  });
                }
              }
            }
          });
        } else {
          // Seed initial alert signatures so old chats don't pop up on page load
          list.forEach((chat) => {
            if (chat.lastMessageSenderId) {
              lastDirectAlertRef.current.set(
                chat.id,
                `${toMillis(chat.updatedAt)}:${chat.lastMessageSenderId}:${chat.lastMessageText}`
              );
            }
          });
        }
        initial = false;
        setDirectChats(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'directChats')
    );
    return unsub;
  }, [authReady, user?.uid, activeView, pushAlert]);

  // Listen to Nova's autonomous self-scheduled reminders
  useEffect(() => {
    if (!authReady || !user) {
      setNovaReminders([]);
      return;
    }
    const q = query(
      collection(db, `novaReminders/${user.uid}/items`),
      where('sent', '==', false),
      limit(25)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setNovaReminders(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NovaReminder, 'id'>) }))
        );
      },
      (err) => console.warn('Nova reminders listener warning:', err)
    );
    return unsub;
  }, [authReady, user?.uid]);

  // Autonomous reminder trigger engine (fires without Admin whenever due!)
  useEffect(() => {
    if (!authReady || !user || !profile || profile.repliesPaused || novaReminders.length === 0) return;

    const fireReminder = async (rem: NovaReminder) => {
      if (triggeredRemindersRef.current.has(rem.id)) return;
      triggeredRemindersRef.current.add(rem.id);
      try {
        await updateDoc(doc(db, `novaReminders/${user.uid}/items`, rem.id), {
          sent: true,
        });
        await addDoc(collection(db, `novaChats/${user.uid}/messages`), {
          ownerUid: user.uid,
          sender: 'nova',
          text: rem.message.slice(0, 6000),
          mood: profile.novaMood,
          sources: [],
          mediaType: 'none',
          mediaUrl: '',
          mediaName: '',
          mediaMime: '',
          mediaSize: 0,
          deletedByUser: false,
          needsAdminHelp: false,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', user.uid), {
          lastMessagePreview: rem.message.slice(0, 180),
          lastChatAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushAlert(getCompanionName(profile), rem.message, {
          avatarUrl: getCompanionAvatar(profile),
          badge: 'Reminder',
          tag: `nova-${user.uid}`,
          target: { type: 'nova' },
        });
      } catch (err) {
        console.warn('Could not fire autonomous reminder:', err);
        triggeredRemindersRef.current.delete(rem.id);
      }
    };

    const sorted = [...novaReminders]
      .filter((r) => !r.sent && !triggeredRemindersRef.current.has(r.id))
      .sort((a, b) => a.sendAtMs - b.sendAtMs);
    if (sorted.length === 0) return;

    const now = Date.now();
    const dueNow = sorted.filter((r) => r.sendAtMs <= now);
    if (dueNow.length > 0) {
      dueNow.forEach((r) => void fireReminder(r));
      return;
    }

    const next = sorted[0];
    const delay = Math.min(Math.max(1000, next.sendAtMs - now), 2_147_000_000);
    const timer = window.setTimeout(() => {
      void fireReminder(next);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [authReady, user?.uid, profile, novaReminders, notify]);

  // Listen to active user's Nova messages
  useEffect(() => {
    if (!authReady || !user) {
      setNovaMessages([]);
      return;
    }
    const q = query(
      collection(db, `novaChats/${user.uid}/messages`),
      orderBy('createdAt', 'asc'),
      limitToLast(1000)
    );
    let initial = true;
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NovaMessage, 'id'>) }));
        if (!initial) {
          snap.docChanges().forEach((chg) => {
            if (chg.type === 'added') {
              const msg = chg.doc.data() as NovaMessage;
              if (msg.sender !== 'user' && (document.hidden || activeView.type !== 'nova')) {
                const compName = getCompanionName(latestProfileRef.current);
                const compAvatar = getCompanionAvatar(latestProfileRef.current);
                pushAlert(compName, msg.text || 'Sent you a message', {
                  avatarUrl: compAvatar,
                  badge: compName,
                  tag: `nova-${user.uid}`,
                  target: { type: 'nova' },
                });
              }
            }
          });
        }
        initial = false;
        setNovaMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `novaChats/${user.uid}/messages`)
    );
    return unsub;
  }, [authReady, user?.uid, activeView, pushAlert]);

  // Keep fresh refs for background autonomous engine without resetting intervals
  useEffect(() => {
    latestProfileRef.current = profile;
  }, [profile]);
  useEffect(() => {
    latestNovaMsgsRef.current = novaMessages;
  }, [novaMessages]);
  useEffect(() => {
    latestGlobalCfgRef.current = globalConfig;
  }, [globalConfig]);

  // New-user auto-ping: ask Admin once in Inbox for this user's character & story (or permission to auto-create one)
  useEffect(() => {
    if (!authReady || !user || !profile) return;
    if (profile.blocked || profile.onboardingComplete === false) return;
    if ((profile.characterStory || '').trim().length > 0) return;
    if (profile.adminAskedCharacter) return;
    const lockKey = `orbit-asked-char-${profile.uid}`;
    if (askingCharacterRef.current || localStorage.getItem(lockKey) === '1') return;

    askingCharacterRef.current = true;
    localStorage.setItem(lockKey, '1');
    const compName = getCompanionName(profile);
    const compGender = profile.novaGender || 'female';

    (async () => {
      try {
        await addDoc(collection(db, 'adminQuestions'), {
          userUid: profile.uid,
          userCode: profile.code,
          userName: profile.displayName,
          userMessage: `New user joined (${profile.userGender || 'gender not set'} · Companion: ${compName}, ${compGender}, role: ${profile.novaMood})`.slice(0, 1000),
          question: `New user ${profile.displayName} aa gaya hai! Main ${compName} (${compGender}, ${profile.novaMood}) ka kaisa character aur story rakhoon? Apni story yahan Room mein bhej dein — ya mujhe "khud bana lo" bol dein, main foran full character & story ready kar loongi!`.slice(0, 1000),
          status: 'open',
          adminReply: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', profile.uid), {
          adminAskedCharacter: true,
          unreadAdminAlerts: increment(1),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Could not send new-user character request to Admin Inbox:', err);
        localStorage.removeItem(lockKey);
      } finally {
        askingCharacterRef.current = false;
      }
    })();
  }, [authReady, user?.uid, profile?.uid, profile?.onboardingComplete, profile?.characterStory, profile?.adminAskedCharacter, profile?.blocked]);

  // Autonomous proactive self-messaging engine (companion reaches out naturally after quiet time)
  useEffect(() => {
    if (!authReady || !user?.uid) return;

    const tryAutoPing = async () => {
      const p = latestProfileRef.current;
      if (!p || p.blocked || p.repliesPaused || p.onboardingComplete === false) return;
      if (p.autoPingEnabled === false) return;
      if (p.autoPingMinutes === 0) return;
      if (autoPingInFlightRef.current) return;

      const intervalMin = Math.max(15, Number(p.autoPingMinutes ?? 120));
      const msgs = latestNovaMsgsRef.current;
      const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
      const lastMsgMs = toMillis(lastMsg?.createdAt);
      const localLastMs = Number(localStorage.getItem(`orbit-last-autoping-${p.uid}`) || '0') || 0;
      const lastActivityMs = Math.max(
        p.lastAutoPingMs || 0,
        localLastMs,
        lastMsgMs,
        toMillis(p.lastChatAt),
        toMillis(p.createdAt)
      );
      if (lastActivityMs <= 0) return;
      if (Date.now() - lastActivityMs < intervalMin * 60_000) return;

      autoPingInFlightRef.current = true;
      localStorage.setItem(`orbit-last-autoping-${p.uid}`, String(Date.now()));
      const compName = getCompanionName(p);
      const compAvatar = getCompanionAvatar(p);
      const cfg = latestGlobalCfgRef.current;
      const gap = computeChatTimeGap(msgs, toMillis(p.createdAt));

      try {
        const res = await fetch('/api/nova/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userName: p.displayName,
            userGender: p.userGender || '',
            novaName: compName,
            novaGender: p.novaGender || 'female',
            novaAppearance: p.novaAppearance || '',
            mood: p.novaMood,
            customMoodNote: p.customMoodNote,
            topic: p.userTopic || cfg?.defaultTopic || '',
            aboutUser: p.aboutUser,
            novaMemory: p.novaMemory || '',
            characterStory: p.characterStory || '',
            adminGuidance: p.adminGuidance,
            globalInstructions: cfg?.globalInstructions || '',
            userLocalTime: new Date().toLocaleString('en-US', {
              weekday: 'short',
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            }),
            userTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
            timeGapMinutes: gap.timeGapMinutes,
            timeGapLabel: gap.timeGapLabel,
            lastUserMsgLocalTime: gap.lastUserMsgLocalTime,
            silenceLabel: gap.silenceLabel,
            history: msgs.slice(-100).map((m) => ({
              sender: m.sender,
              text: m.text,
              mediaType: m.mediaType,
              deletedByUser: m.deletedByUser,
            })),
            isAutonomousPing: true,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { reply?: string };
        const reply = String(data.reply || '').trim();
        if (!reply) return;

        await addDoc(collection(db, `novaChats/${p.uid}/messages`), {
          ownerUid: p.uid,
          sender: 'nova',
          text: reply.slice(0, 6000),
          mood: p.novaMood,
          sources: [],
          mediaType: 'none',
          mediaUrl: '',
          mediaName: '',
          mediaMime: '',
          mediaSize: 0,
          deletedByUser: false,
          needsAdminHelp: false,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', p.uid), {
          lastAutoPingMs: Date.now(),
          lastMessagePreview: reply.slice(0, 180),
          lastChatAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        pushAlert(compName, reply, {
          avatarUrl: compAvatar,
          badge: 'Message',
          tag: `nova-${p.uid}`,
          target: { type: 'nova' },
        });
      } catch (err) {
        console.warn('Autonomous check-in failed:', err);
      } finally {
        autoPingInFlightRef.current = false;
      }
    };

    const initialTimer = window.setTimeout(() => void tryAutoPing(), 8000);
    const interval = window.setInterval(() => void tryAutoPing(), 60_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [authReady, user?.uid, pushAlert]);

  // Listen to active direct chat messages
  useEffect(() => {
    if (!authReady || !user || activeView.type !== 'direct') {
      setDirectMessages([]);
      return;
    }
    const q = query(
      collection(db, `directChats/${activeView.chatId}/messages`),
      orderBy('createdAt', 'asc'),
      limitToLast(1000)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDirectMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DirectMessage, 'id'>) }))
        );
      },
      (err) =>
        handleFirestoreError(
          err,
          OperationType.LIST,
          `directChats/${activeView.chatId}/messages`
        )
    );
    return unsub;
  }, [authReady, user?.uid, activeView]);

  const signInWithGoogleSmart = async () => {
    if (typeof window !== 'undefined' && typeof window.open !== 'function') {
      sessionStorage.setItem('orbit-pending-redirect', '1');
      await signInWithRedirect(auth, googleProvider);
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        throw new Error(
          `Add "${window.location.hostname}" to Firebase Console → Authentication → Settings → Authorized domains.`
        );
      }
      if (
        msg.includes('window.open') ||
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        sessionStorage.setItem('orbit-pending-redirect', '1');
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    await signInWithGoogleSmart();
  };

  const handleCredentialLogin = async (username: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      role?: 'admin' | 'user';
      token?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Invalid username or password.');
    }

    // Admin signs in directly with username & password — NO Google email required
    if (data.role === 'admin' && data.token) {
      enterAdminPanel(data.token);
      return;
    }

    // Regular verified user login — open directly if session is active; otherwise prompt single Google link
    if (!auth.currentUser) {
      throw new Error('Account verified! Click Continue with Google once on this browser to unlock your chats.');
    }
  };

  const handleCredentialSignup = async (
    displayName: string,
    username: string,
    password: string
  ): Promise<string> => {
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName, username, password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      username?: string;
      displayName?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Could not create account.');
    }

    localStorage.setItem(
      'orbit-pending-signup',
      JSON.stringify({ username: data.username, password, displayName: data.displayName })
    );

    if (auth.currentUser) {
      await fetch('/api/auth/set-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: auth.currentUser.uid,
          email: auth.currentUser.email || '',
          username: data.username,
          password,
        }),
      });
      localStorage.removeItem('orbit-pending-signup');
      return `Account "${data.username}" is ready!`;
    }

    return `Username "${data.username}" created! Now click Continue with Google once to activate your Orbit code.`;
  };

  const handleSearchCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const cleaned = codeInput.trim().toUpperCase();
    setSearchError('');

    if (!/^ORB-[0-9A-F]{8}$/.test(cleaned)) {
      setSearchError('Enter a valid code like ORB-A1B2C3D4.');
      return;
    }
    if (cleaned === profile.code) {
      setSearchError('That is your own Orbit code.');
      return;
    }

    setSearching(true);
    try {
      const snap = await getDoc(doc(db, 'userDirectory', cleaned));
      if (!snap.exists()) {
        setSearchError('No user found with that code.');
        return;
      }
      const target = snap.data() as UserDirectoryEntry;
      const chatId = getDirectChatId(profile.uid, target.uid);
      const chatRef = doc(db, 'directChats', chatId);
      // Rules deny reading a chat that does not exist yet, so treat that as "new chat"
      const chatSnap = await getDoc(chatRef).catch((e: { code?: string }) => {
        if (e?.code === 'permission-denied') return null;
        throw e;
      });

      if (!chatSnap || !chatSnap.exists()) {
        await setDoc(chatRef, {
          id: chatId,
          participants: [profile.uid, target.uid].sort(),
          participantCodes: { [profile.uid]: profile.code, [target.uid]: target.code },
          participantNames: { [profile.uid]: profile.displayName, [target.uid]: target.displayName },
          participantPhotos: { [profile.uid]: profile.photoURL || '', [target.uid]: target.photoURL || '' },
          lastMessageText: '',
          lastMessageSenderId: '',
          lastMessageType: 'text',
          deletedBy: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingData = chatSnap.data() as DirectChat;
        if (existingData.deletedBy?.includes(profile.uid)) {
          await updateDoc(chatRef, {
            deletedBy: arrayRemove(profile.uid),
            updatedAt: serverTimestamp(),
          });
        }
      }
      setCodeInput('');
      openPane({ type: 'direct', chatId });
    } catch (err) {
      setSearchError(`Could not open chat: ${String((err as Error)?.message || err).slice(0, 160)}`);
    } finally {
      setSearching(false);
    }
  };

  const copyMyCode = async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(profile.code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  if (!authReady && !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F7F8FA] dark:bg-[#0B0F19]">
        <div className="text-center">
          <div className="mx-auto h-12 w-12 overflow-hidden rounded-2xl">
            <img src={NOVA_AVATAR_URL} alt="Orbit" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
          </div>
          <p className="mt-3 text-sm font-medium text-slate-500">Loading Orbit…</p>
        </div>
      </div>
    );
  }

  // Standalone Admin session works directly WITHOUT requiring Google email sign-in
  if (inAdminPanel && adminToken) {
    return (
      <>
        <AdminPanel
          adminToken={adminToken}
          onTokenChange={(t) => persistAdminToken(t)}
          onExit={exitAdminPanel}
          onNotify={notify}
          firebaseOk={firebaseOk}
          apiOk={apiOk}
          apiLabel={apiLabel}
          onRefreshStatus={() => void checkSystemStatus(true)}
          isGoogleLinked={Boolean(user)}
          onLinkGoogle={handleGoogleSignIn}
        />
        <OfflineBanner />
      </>
    );
  }

  if (authReady && !user) {
    return (
      <>
        <AuthScreen
          dark={dark}
          onToggleTheme={toggleTheme}
          onGoogleSignIn={handleGoogleSignIn}
          onCredentialLogin={handleCredentialLogin}
          onCredentialSignup={handleCredentialSignup}
          firebaseOk={firebaseOk}
          apiOk={apiOk}
          apiLabel={apiLabel}
          onRefreshStatus={() => void checkSystemStatus(true)}
          error={authError}
        />
        <OfflineBanner />
      </>
    );
  }

  if (!profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F7F8FA] px-6 dark:bg-[#0B0F19]">
        <div className="max-w-sm text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            {profileError ? 'Could not load your Orbit profile' : 'Preparing your Orbit code…'}
          </p>
          {profileError && (
            <>
              <p className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                {profileError}
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setProfileRetryTick((t) => t + 1)}
                  className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-800"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const handleDeleteContact = async (chat: DirectChat) => {
    if (!profile) return;
    const otherUid = chat.participants.find((id) => id !== profile.uid) || '';
    const otherName = chat.participantNames[otherUid] || 'Orbit User';
    const otherCode = chat.participantCodes[otherUid] || '';
    try {
      await updateDoc(doc(db, 'directChats', chat.id), {
        deletedBy: arrayUnion(profile.uid),
        updatedAt: serverTimestamp(),
      });
      void logToRecycleBin({
        itemType: 'contact',
        originalPath: `directChats/${chat.id}`,
        parentId: chat.id,
        ownerUid: profile.uid,
        ownerName: otherName,
        ownerCode: otherCode,
        title: `Contact: ${otherName}`,
        preview: chat.lastMessageText || `Conversation with ${otherName} (${otherCode})`,
        mediaType: 'none',
        mediaUrl: '',
        deletedByUid: profile.uid,
        deletedByName: profile.displayName,
      });
      setConfirmDeleteChatId(null);
      if (activeView.type === 'direct' && activeView.chatId === chat.id) {
        setActiveView({ type: 'nova' });
        setMobileShowPane(false);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `directChats/${chat.id}`);
    }
  };

  const visibleDirectChats = directChats.filter((c) => !c.deletedBy?.includes(profile.uid));

  const activeDirectChat =
    activeView.type === 'direct'
      ? visibleDirectChats.find((c) => c.id === activeView.chatId) || null
      : null;

  const novaMoodLabel =
    MOOD_OPTIONS.find((m) => m.id === profile.novaMood)?.label || 'Friend';

  return (
    <div className="flex h-dvh overflow-hidden bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B0F19] dark:text-slate-100">
      {/* Sidebar: Desktop always visible; Mobile visible when list shown */}
      <aside
        className={`flex w-full shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:w-80 lg:w-96 ${
          mobileShowPane ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Top bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 dark:border-slate-800 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="whitespace-nowrap text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              Orbit
            </span>
            <StatusLights
              firebaseOk={firebaseOk}
              apiOk={apiOk}
              apiLabel={apiLabel}
              onRefresh={() => void checkSystemStatus(true)}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <PWAInstallButton compact />
            <button
              type="button"
              aria-label="Settings"
              onClick={() => openPane({ type: 'settings' })}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Own searchable code bar */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="min-w-0">
            <p className="text-[10px] text-slate-500 dark:text-slate-400">My code</p>
            <p className="font-code text-[11px] text-slate-500 dark:text-slate-400">
              {profile.code}
            </p>
          </div>
          <button
            type="button"
            onClick={copyMyCode}
            aria-label="Copy your Orbit code"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {copiedCode ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
            <span>{copiedCode ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {/* Search by ORB code */}
        <form onSubmit={handleSearchCode} className="border-b border-slate-100 p-4 dark:border-slate-800">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-500" />
              <input
                type="text"
                placeholder="Friend's ORB code"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  setSearchError('');
                }}
                className="font-code shadow-sm min-h-[46px] w-full rounded-full border border-indigo-200 bg-slate-50 pl-10 pr-3 text-xs uppercase text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="min-h-[46px] shrink-0 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-5 shadow-md text-xs font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
            >
              {searching ? '…' : 'Open'}
            </button>
          </div>
          {searchError && (
            <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">
              {searchError}
            </p>
          )}
        </form>

        {/* One-tap Notification Permission Banner for mobile & desktop pop-ups */}
        {notifSupported && notifPermission === 'default' && !dismissedNotifPrompt && (
          <div className="flex items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50 px-4 py-2.5 dark:border-indigo-900/50 dark:bg-indigo-950/40">
            <div className="flex min-w-0 items-center gap-2 text-[11px] font-medium text-indigo-900 dark:text-indigo-200">
              <Bell className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span className="truncate">Enable message pop-ups on this device</span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={async () => {
                  const res = await requestPermission();
                  if (res === 'granted') {
                    pushAlert('Orbit Alerts Active', 'Ab har naye message ka pop-up aur notification aayega!', {
                      badge: 'Alerts',
                    });
                  }
                }}
                className="rounded-lg bg-indigo-700 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-indigo-800"
              >
                Allow
              </button>
              <button
                type="button"
                onClick={() => {
                  setDismissedNotifPrompt(true);
                  try {
                    localStorage.setItem('orbit-notif-prompt-dismissed', '1');
                  } catch {
                    // ignore
                  }
                }}
                className="rounded-lg px-1.5 py-1 text-[10px] text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-900/50"
              >
                Later
              </button>
            </div>
          </div>
        )}

        {/* Conversation List */}
        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {/* Nova AI pinned row */}
          <button
            type="button"
            onClick={() => openPane({ type: 'nova' })}
            className={`flex min-h-[68px] w-full items-center gap-3 px-5 py-3 text-left transition ${
              activeView.type === 'nova'
                ? 'bg-indigo-50/90 dark:bg-indigo-950/40'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
            }`}
          >
            <div className="relative h-11 w-11 shrink-0">
              <img
                src={getCompanionAvatar(profile)}
                alt={getCompanionName(profile)}
                referrerPolicy="no-referrer"
                className="h-full w-full rounded-full bg-indigo-950 object-cover"
              />
              <span
                aria-label="Online"
                className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {getCompanionName(profile)}
                </p>
                <span className="text-[11px] text-indigo-700 dark:text-indigo-300">
                  {novaMoodLabel}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                {profile.lastMessagePreview || 'Chat, photos, voice, video & teaching'}
              </p>
            </div>
          </button>

          {/* Direct chats */}
          {visibleDirectChats.map((chat) => {
            const otherUid = chat.participants.find((id) => id !== profile.uid) || '';
            const otherName = chat.participantNames[otherUid] || 'Orbit User';
            const otherCode = chat.participantCodes?.[otherUid] || '';
            const otherPhoto = chat.participantPhotos[otherUid] || '';
            const otherOnline = isUserOnline(contactPresence[otherCode]);
            const active = activeView.type === 'direct' && activeView.chatId === chat.id;
            const confirming = confirmDeleteChatId === chat.id;
            return (
              <div
                key={chat.id}
                className={`group flex min-h-[68px] w-full items-center gap-2 px-4 py-3 transition ${
                  active
                    ? 'bg-indigo-50/90 dark:bg-indigo-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openPane({ type: 'direct', chatId: chat.id })}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <div className="relative h-11 w-11 shrink-0">
                    <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {otherPhoto ? (
                        <img src={otherPhoto} alt={otherName} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                      ) : (
                        otherName.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    {otherOnline && (
                      <span
                        aria-label="Online"
                        className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                        {otherName}
                      </p>
                      <span className="text-[10px] tabular-nums text-slate-400">
                        {formatTime(chat.updatedAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {chat.lastMessageText || 'Photos, videos & voice ready'}
                    </p>
                  </div>
                </button>
                {confirming ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleDeleteContact(chat)}
                      className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-red-700"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteChatId(null)}
                      className="rounded-lg border border-slate-200 px-1.5 py-1 text-[10px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`Delete contact ${otherName}`}
                    title="Move contact to Recycle Bin"
                    onClick={() => setConfirmDeleteChatId(chat.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 opacity-60 transition hover:bg-red-50 hover:text-red-600 hover:opacity-100 dark:hover:bg-red-950/40 dark:hover:text-red-400 md:opacity-0 md:group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}

          {visibleDirectChats.length === 0 && (
            <div className="px-6 py-8 text-center">
              <MessageCircle className="mx-auto h-6 w-6 text-slate-300 dark:text-slate-600" />
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Search any <span className="font-code">ORB-</span> code above to start a private chat with photos, video, or voice notes.
              </p>
            </div>
          )}
        </div>

        {/* Mobile bottom nav on list view */}
        <nav className="grid shrink-0 grid-cols-2 border-t border-slate-200 bg-white pb-safe dark:border-slate-800 dark:bg-slate-900 md:hidden">
          <button
            type="button"
            onClick={() => openPane({ type: 'nova' })}
            className="flex min-h-[54px] flex-col items-center justify-center gap-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-400"
          >
            <MessageCircle className="h-5 w-5" />
            <span>Talk to Nova</span>
          </button>
          <button
            type="button"
            onClick={() => openPane({ type: 'settings' })}
            className="flex min-h-[54px] flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400"
          >
            <Settings className="h-5 w-5" />
            <span>Settings</span>
          </button>
        </nav>
      </aside>

      {/* Main Active Pane — true full-screen locked to visualViewport above mobile keyboard */}
      <main
        style={
          mobileShowPane && viewport.height !== null
            ? { height: `${viewport.height}px`, top: `${viewport.top}px` }
            : undefined
        }
        className={`flex-1 flex-col overflow-hidden bg-[#0B0F19] ${
          mobileShowPane
            ? 'fixed left-0 right-0 z-30 flex md:static md:inset-auto md:z-auto md:flex md:h-auto'
            : 'hidden md:flex'
        } ${mobileShowPane && viewport.height === null ? 'inset-0' : ''}`}
      >
        {activeView.type === 'nova' && (
          <ChatLock key="nova" chat="nova" onBack={goBackFromPane}>
          <NovaChatView
            profile={profile}
            messages={novaMessages}
            reminders={novaReminders}
            globalConfig={globalConfig}
            onBack={goBackFromPane}
            onNotify={pushAlert}
          />
          </ChatLock>
        )}

        {activeView.type === 'direct' && activeDirectChat && (
          <ChatLock key={activeDirectChat.id} chat={activeDirectChat.id} onBack={goBackFromPane}>
          <DirectChatView
            profile={profile}
            chat={activeDirectChat}
            messages={directMessages}
            onBack={goBackFromPane}
            onDeleteContact={() => handleDeleteContact(activeDirectChat)}
          />
          </ChatLock>
        )}

        {activeView.type === 'settings' && (
          <div className="flex h-full flex-col">
            <header className="flex h-14 shrink-0 items-center border-b border-slate-200 bg-white px-3 dark:border-slate-800 dark:bg-slate-900 md:hidden">
              <button
                type="button"
                onClick={goBackFromPane}
                className="min-h-[40px] rounded-xl px-2 text-sm font-medium text-indigo-700 dark:text-indigo-400"
              >
                ← Back
              </button>
            </header>
            <div className="flex-1 overflow-hidden">
              <SettingsView
                profile={profile}
                dark={dark}
                onToggleTheme={toggleTheme}
                notificationPermission={notifPermission}
                notificationsSupported={notifSupported}
                onEnableNotifications={requestPermission}
                onTestNotification={() => notify('Orbit Notifications', 'Notifications are active on this device.')}
                onSignOut={async () => {
                  persistAdminToken(null);
                  writeCachedProfile(null);
                  setInAdminPanel(false);
                  await signOut(auth);
                }}
              />
            </div>
          </div>
        )}
      </main>

      <OfflineBanner />

      <NotificationPopup
        item={popupNotif}
        onDismiss={() => setPopupNotif(null)}
        onOpen={(item) => {
          setPopupNotif(null);
          if (item.target?.type === 'direct') {
            openPane({ type: 'direct', chatId: item.target.chatId });
          } else if (item.target?.type === 'nova') {
            openPane({ type: 'nova' });
          }
        }}
      />

      {/* First-time Male/Female & Companion Setup Wizard */}
      {profile && profile.onboardingComplete === false && (
        <NovaSetupModal
          profile={profile}
          isOnboarding
          onSaved={() => openPane({ type: 'nova' }, { replace: true })}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <OrbitApp />
    </ErrorBoundary>
  );
}
