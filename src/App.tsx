import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  MessageCircle,
  Search,
  Settings,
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
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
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

function OrbitApp() {
  const { dark, toggle: toggleTheme } = useTheme();
  const { supported: notifSupported, permission: notifPermission, requestPermission, notify } =
    useNotifications();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [globalConfig, setGlobalConfig] = useState<GlobalConfig | null>(null);
  const [directChats, setDirectChats] = useState<DirectChat[]>([]);
  const [directMessages, setDirectMessages] = useState<DirectMessage[]>([]);
  const [novaMessages, setNovaMessages] = useState<NovaMessage[]>([]);
  const [novaReminders, setNovaReminders] = useState<NovaReminder[]>([]);
  const [authError, setAuthError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileRetryTick, setProfileRetryTick] = useState(0);
  const triggeredRemindersRef = useRef<Set<string>>(new Set());
  const deliveredMarkerRef = useRef<Set<string>>(new Set());

  // Navigation — support direct ?open=nova / #nova links straight into full-screen Nova chat
  const [activeView, setActiveView] = useState<ActiveView>({ type: 'nova' });
  const [mobileShowPane, setMobileShowPane] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      params.get('open') === 'nova' ||
      params.get('nova') === '1' ||
      window.location.hash === '#nova'
    );
  });

  // Code search
  const [codeInput, setCodeInput] = useState('');
  const [searchError, setSearchError] = useState('');
  const [searching, setSearching] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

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

  const enterAdminPanel = (token: string) => {
    persistAdminToken(token);
    localStorage.setItem('orbit-admin-active', '1');
    setInAdminPanel(true);
  };

  const exitAdminPanel = () => {
    setInAdminPanel(false);
    localStorage.removeItem('orbit-admin-active');
  };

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

  // Boot connection check + redirect sign-in completion + Auth listener
  useEffect(() => {
    void checkSystemStatus(false);
    const hadPendingRedirect = sessionStorage.getItem('orbit-pending-redirect') === '1';
    getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          sessionStorage.removeItem('orbit-pending-redirect');
        } else if (hadPendingRedirect) {
          sessionStorage.removeItem('orbit-pending-redirect');
          if (!auth.currentUser) {
            setAuthError(
              'Google sign-in redirect was blocked by browser cookie/privacy settings. Open this site in Chrome Incognito (or disable popup/ad-blocker extensions) so Google popup login can complete.'
            );
          }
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
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (nextUser) {
        sessionStorage.removeItem('orbit-pending-redirect');
        setAuthError('');
      }
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Ensure user profile & public directory entry exist on sign-in
  useEffect(() => {
    if (!authReady || !user) {
      setProfile(null);
      return;
    }

    const userRef = doc(db, 'users', user.uid);
    let cancelled = false;
    setProfileError('');

    (async () => {
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists() && !cancelled) {
          let code = generateOrbitCode();
          // Ensure unique code in directory
          for (let i = 0; i < 4; i++) {
            const existing = await getDoc(doc(db, 'userDirectory', code));
            if (!existing.exists()) break;
            code = generateOrbitCode();
          }
          const displayName = (user.displayName || user.email?.split('@')[0] || 'Orbit User')
            .trim()
            .slice(0, 40);
          const photoURL = (user.photoURL || '').slice(0, 500);

          await setDoc(doc(db, 'userDirectory', code), {
            uid: user.uid,
            code,
            displayName,
            photoURL,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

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
            userTopic: '',
            adminGuidance: '',
            scheduledMessage: '',
            scheduledTopic: '',
            scheduledAtMs: 0,
            scheduledSent: false,
            lastMessagePreview: '',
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
        if (!cancelled) {
          const raw = err instanceof Error ? err.message : String(err);
          setProfileError(raw);
        }
        try {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
        } catch {
          // Error already surfaced via profileError state
        }
      }
    })();

    const unsubProfile = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          setProfileError('');
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => {
        if (!cancelled) {
          const raw = err instanceof Error ? err.message : String(err);
          setProfileError(raw);
        }
      }
    );

    return () => {
      cancelled = true;
      unsubProfile();
    };
  }, [authReady, user?.uid, profileRetryTick]);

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
                const senderName = chat.participantNames?.[chat.lastMessageSenderId] || 'New message';
                if (document.hidden || activeView.type !== 'direct' || activeView.chatId !== chg.doc.id) {
                  notify(senderName, chat.lastMessageText || 'Sent an attachment');
                }
              }
            }
          });
        }
        initial = false;
        setDirectChats(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'directChats')
    );
    return unsub;
  }, [authReady, user?.uid, activeView, notify]);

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
    if (!authReady || !user || !profile || novaReminders.length === 0) return;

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
        notify('Nova', rem.message);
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
      limit(200)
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
                notify('Nova', msg.text);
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
  }, [authReady, user?.uid, activeView, notify]);

  // Listen to active direct chat messages
  useEffect(() => {
    if (!authReady || !user || activeView.type !== 'direct') {
      setDirectMessages([]);
      return;
    }
    const q = query(
      collection(db, `directChats/${activeView.chatId}/messages`),
      orderBy('createdAt', 'asc'),
      limit(200)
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
      const chatSnap = await getDoc(chatRef);

      if (!chatSnap.exists()) {
        await setDoc(chatRef, {
          id: chatId,
          participants: [profile.uid, target.uid].sort(),
          participantCodes: { [profile.uid]: profile.code, [target.uid]: target.code },
          participantNames: { [profile.uid]: profile.displayName, [target.uid]: target.displayName },
          participantPhotos: { [profile.uid]: profile.photoURL || '', [target.uid]: target.photoURL || '' },
          lastMessageText: '',
          lastMessageSenderId: '',
          lastMessageType: 'text',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setCodeInput('');
      setActiveView({ type: 'direct', chatId });
      setMobileShowPane(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `userDirectory/${cleaned}`);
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

  if (!authReady) {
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

  if (!user) {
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

  const activeDirectChat =
    activeView.type === 'direct'
      ? directChats.find((c) => c.id === activeView.chatId) || null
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
              onClick={() => {
                setActiveView({ type: 'settings' });
                setMobileShowPane(true);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Own searchable code bar */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
              {profile.displayName}
            </p>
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
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search ORB-XXXXXXXX"
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value);
                  setSearchError('');
                }}
                className="font-code min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs uppercase text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="min-h-[42px] shrink-0 rounded-xl bg-indigo-700 px-3.5 text-xs font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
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

        {/* Conversation List */}
        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
          {/* Nova AI pinned row */}
          <button
            type="button"
            onClick={() => {
              setActiveView({ type: 'nova' });
              setMobileShowPane(true);
            }}
            className={`flex min-h-[68px] w-full items-center gap-3 px-5 py-3 text-left transition ${
              activeView.type === 'nova'
                ? 'bg-indigo-50/90 dark:bg-indigo-950/40'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
            }`}
          >
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-indigo-950">
              <img
                src={getCompanionAvatar(profile)}
                alt={getCompanionName(profile)}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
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
          {directChats.map((chat) => {
            const otherUid = chat.participants.find((id) => id !== profile.uid) || '';
            const otherName = chat.participantNames[otherUid] || 'Orbit User';
            const otherPhoto = chat.participantPhotos[otherUid] || '';
            const active = activeView.type === 'direct' && activeView.chatId === chat.id;
            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => {
                  setActiveView({ type: 'direct', chatId: chat.id });
                  setMobileShowPane(true);
                }}
                className={`flex min-h-[68px] w-full items-center gap-3 px-5 py-3 text-left transition ${
                  active
                    ? 'bg-indigo-50/90 dark:bg-indigo-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {otherPhoto ? (
                    <img src={otherPhoto} alt={otherName} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  ) : (
                    otherName.slice(0, 2).toUpperCase()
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
            );
          })}

          {directChats.length === 0 && (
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
            onClick={() => {
              setActiveView({ type: 'nova' });
              setMobileShowPane(true);
            }}
            className="flex min-h-[54px] flex-col items-center justify-center gap-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-400"
          >
            <MessageCircle className="h-5 w-5" />
            <span>Talk to Nova</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveView({ type: 'settings' });
              setMobileShowPane(true);
            }}
            className="flex min-h-[54px] flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-400"
          >
            <Settings className="h-5 w-5" />
            <span>Settings</span>
          </button>
        </nav>
      </aside>

      {/* Main Active Pane — true full-screen on mobile when a chat is opened */}
      <main
        className={`flex-1 flex-col overflow-hidden bg-[#0B0F19] ${
          mobileShowPane ? 'fixed inset-0 z-30 flex md:static md:inset-auto md:z-auto md:flex' : 'hidden md:flex'
        }`}
      >
        {activeView.type === 'nova' && (
          <NovaChatView
            profile={profile}
            messages={novaMessages}
            reminders={novaReminders}
            globalConfig={globalConfig}
            onBack={() => setMobileShowPane(false)}
            onNotify={notify}
          />
        )}

        {activeView.type === 'direct' && activeDirectChat && (
          <DirectChatView
            profile={profile}
            chat={activeDirectChat}
            messages={directMessages}
            onBack={() => setMobileShowPane(false)}
          />
        )}

        {activeView.type === 'settings' && (
          <div className="flex h-full flex-col">
            <header className="flex h-16 shrink-0 items-center border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 md:hidden">
              <button
                type="button"
                onClick={() => setMobileShowPane(false)}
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
                  setInAdminPanel(false);
                  await signOut(auth);
                }}
              />
            </div>
          </div>
        )}
      </main>

      <OfflineBanner />

      {/* First-time Male/Female & Companion Setup Wizard */}
      {profile && profile.onboardingComplete === false && (
        <NovaSetupModal
          profile={profile}
          isOnboarding
          onSaved={() => {
            setActiveView({ type: 'nova' });
            setMobileShowPane(true);
          }}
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
