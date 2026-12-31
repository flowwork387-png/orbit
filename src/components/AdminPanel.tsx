import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  ExternalLink,
  Inbox,
  KeyRound,
  LogOut,
  MessageSquareText,
  Search,
  Send,
  Shield,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// Remounts when a new item arrives and scrolls its list to the bottom
function ScrollEnd() {
  return (
    <div
      style={{ order: 1 }}
      ref={(el) => {
        const list = el?.parentElement;
        if (list) window.setTimeout(() => (list.scrollTop = list.scrollHeight), 100);
      }}
    />
  );
}
import {
  addDoc,
  collection,
  doc,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatDateTime,
  formatTime,
  MOOD_OPTIONS,
  NOVA_AVATAR_URL,
  safeExternalUrl,
} from '../lib/constants';
import { StatusLights } from './StatusLights';
import { NovaBrainWorkspace } from './NovaBrainWorkspace';
import { RecycleBinView } from './RecycleBinView';
import { formatLastSeen, isUserOnline } from '../lib/presence';
import type {
  AdminQuestion,
  CoachMessage,
  GlobalConfig,
  NovaMessage,
  NovaMood,
  RecycleBinItem,
  SearchSource,
  UserProfile,
} from '../types';

import { MsgDelete, Records } from '../nx';

interface Props {
  adminToken: string;
  onTokenChange: (token: string) => void;
  onExit: () => void;
  onNotify?: (title: string, body: string) => void;
  firebaseOk?: boolean | null;
  apiOk?: boolean | null;
  apiLabel?: string;
  onRefreshStatus?: () => void;
  isGoogleLinked?: boolean;
  onLinkGoogle?: () => Promise<void>;
}

type AdminTab = 'users' | 'inbox' | 'bin' | 'ai' | 'security';

export const AdminPanel: React.FC<Props> = ({
  adminToken,
  onTokenChange,
  onExit,
  onNotify,
  firebaseOk = null,
  apiOk = null,
  apiLabel,
  onRefreshStatus,
  isGoogleLinked = true,
  onLinkGoogle,
}) => {
  const [tab, setTab] = useState<AdminTab>(isGoogleLinked ? 'users' : 'ai');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [recycleItems, setRecycleItems] = useState<RecycleBinItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [novaMessages, setNovaMessages] = useState<NovaMessage[]>([]);
  const [coachMessages, setCoachMessages] = useState<CoachMessage[]>([]);

  // Per-user editor fields
  const [userTopic, setUserTopic] = useState('');
  const [aboutUser, setAboutUser] = useState('');
  const [adminGuidance, setAdminGuidance] = useState('');
  const [schedTopic, setSchedTopic] = useState('');
  const [schedMessage, setSchedMessage] = useState('');
  const [schedDateTime, setSchedDateTime] = useState('');
  const [coachInput, setCoachInput] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [toast, setToast] = useState('');
  const [listenerError, setListenerError] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Question replies
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Global config & live AI test
  const [aiStatus, setAiStatus] = useState<{ aiConfigured: boolean; model: string } | null>(null);
  const [testPrompt, setTestPrompt] = useState('Give a warm one-sentence check-in and share today\'s date using search.');
  const [testResult, setTestResult] = useState<{
    reply: string;
    latencyMs: number;
    model: string;
    sources: SearchSource[];
  } | null>(null);
  const [testError, setTestError] = useState('');
  const [globalTopic, setGlobalTopic] = useState('');
  const [globalMood, setGlobalMood] = useState<NovaMood>('friend');
  const [globalInstructions, setGlobalInstructions] = useState('');
  const [followUpMinutes, setFollowUpMinutes] = useState('0');

  // Admin password change
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [passErr, setPassErr] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  // Fetch server AI config status
  useEffect(() => {
    fetch('/api/admin/status', {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.aiConfigured === 'boolean') {
          setAiStatus({ aiConfigured: d.aiConfigured, model: d.model || 'gemini-helium' });
        }
      })
      .catch(() => {});
  }, [adminToken]);

  // Listen to global config
  useEffect(() => {
    if (!isGoogleLinked) return;
    const unsub = onSnapshot(
      doc(db, 'appConfig', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as GlobalConfig;
        setGlobalTopic(data.defaultTopic || '');
        setGlobalMood(data.defaultMood || 'friend');
        setGlobalInstructions(data.globalInstructions || '');
        setFollowUpMinutes(String(data.followUpMinutes ?? 0));
      },
      (err) => console.warn('Global config listener:', err.message)
    );
    return unsub;
  }, [isGoogleLinked]);

  // Listen to users
  useEffect(() => {
    if (!isGoogleLinked) {
      setUsers([]);
      return;
    }
    const q = query(collection(db, 'users'), limit(150));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserProfile);
        list.sort((a, b) => {
          const aAlerts = a.unreadAdminAlerts || 0;
          const bAlerts = b.unreadAdminAlerts || 0;
          if (aAlerts !== bAlerts) return bAlerts - aAlerts;
          return (a.displayName || '').localeCompare(b.displayName || '');
        });
        setUsers(list);
        setListenerError('');
      },
      (err) => {
        console.warn('Users listener:', err.message);
        setListenerError(`Users load error: ${err.message}`);
      }
    );
    return unsub;
  }, [isGoogleLinked]);

  // Listen to adminQuestions inbox
  useEffect(() => {
    if (!isGoogleLinked) {
      setQuestions([]);
      return;
    }
    const q = query(
      collection(db, 'adminQuestions'),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    let initial = true;
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminQuestion, 'id'>) }));
        if (!initial) {
          snap.docChanges().forEach((chg) => {
            if (chg.type === 'added') {
              const item = chg.doc.data() as AdminQuestion;
              if (item.status === 'open') {
                onNotify?.(`Nova asks (${item.userName})`, item.question);
              }
            }
          });
        }
        initial = false;
        setQuestions(list);
      },
      (err) => {
        console.warn('Admin questions listener:', err.message);
        setListenerError(`Admin Inbox error: ${err.message}`);
      }
    );
    return unsub;
  }, [onNotify, isGoogleLinked]);

  // Listen to Recycle Bin (soft-deleted contacts & messages)
  useEffect(() => {
    if (!isGoogleLinked) {
      setRecycleItems([]);
      return;
    }
    const q = query(
      collection(db, 'recycleBin'),
      orderBy('deletedAtMs', 'desc'),
      limit(200)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setRecycleItems(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecycleBinItem, 'id'>) }))
        );
      },
      (err) => console.warn('Recycle bin listener:', err.message)
    );
    return unsub;
  }, [isGoogleLinked]);

  const selectedUser = users.find((u) => u.uid === selectedUid) || null;

  // Populate editor fields when selecting a user
  useEffect(() => {
    if (!selectedUser) return;
    setUserTopic(selectedUser.userTopic || '');
    setAboutUser(selectedUser.aboutUser || '');
    setAdminGuidance(selectedUser.adminGuidance || '');
    setSchedTopic(selectedUser.scheduledTopic || '');
    setSchedMessage(selectedUser.scheduledMessage || '');
    if (selectedUser.scheduledAtMs) {
      const dt = new Date(selectedUser.scheduledAtMs);
      const local = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
      setSchedDateTime(local);
    } else {
      const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
      tomorrow.setHours(10, 0, 0, 0);
      const local = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16);
      setSchedDateTime(local);
    }
  }, [selectedUser?.uid]);

  // Listen to selected user's FULL Nova chat (including deletedByUser)
  useEffect(() => {
    if (!selectedUid || !isGoogleLinked) {
      setNovaMessages([]);
      setCoachMessages([]);
      return;
    }
    const qNova = query(
      collection(db, `novaChats/${selectedUid}/messages`),
      orderBy('createdAt', 'asc'),
      limitToLast(3000)
    );
    const unsubNova = onSnapshot(
      qNova,
      (snap) => {
        setNovaMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NovaMessage, 'id'>) }))
        );
      },
      (err) => console.warn('Nova chat listener:', err.message)
    );

    const qCoach = query(
      collection(db, `adminNotes/${selectedUid}/coachMessages`),
      orderBy('createdAt', 'asc'),
      limitToLast(3000)
    );
    const unsubCoach = onSnapshot(
      qCoach,
      (snap) => {
        setCoachMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CoachMessage, 'id'>) }))
        );
      },
      (err) => console.warn('Coach listener:', err.message)
    );

    return () => {
      unsubNova();
      unsubCoach();
    };
  }, [selectedUid, isGoogleLinked]);

  const openQuestionsCount = questions.filter((q) => q.status === 'open').length;

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.code.toLowerCase().includes(q) ||
      u.novaMood.toLowerCase().includes(q)
    );
  });

  const deletedCount = novaMessages.filter((m) => m.deletedByUser).length;

  // Admin actions
  const saveUserNotes = async () => {
    if (!selectedUser) return;
    setBusyAction('saveProfile');
    try {
      await updateDoc(doc(db, 'users', selectedUser.uid), {
        userTopic: userTopic.trim().slice(0, 300),
        aboutUser: aboutUser.trim().slice(0, 3000),
        adminGuidance: adminGuidance.trim().slice(0, 4000),
        updatedAt: serverTimestamp(),
      });
      showToast('User notes & guidance saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${selectedUser.uid}`);
    } finally {
      setBusyAction('');
    }
  };

  const toggleBlockUser = async () => {
    if (!selectedUser) return;
    setBusyAction('block');
    try {
      await updateDoc(doc(db, 'users', selectedUser.uid), {
        blocked: !selectedUser.blocked,
        updatedAt: serverTimestamp(),
      });
      showToast(selectedUser.blocked ? 'User unblocked.' : 'User blocked.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${selectedUser.uid}`);
    } finally {
      setBusyAction('');
    }
  };

  const toggleRepliesPaused = async () => {
    if (!selectedUser) return;
    setBusyAction('pauseReplies');
    const nextPaused = !selectedUser.repliesPaused;
    try {
      await updateDoc(doc(db, 'users', selectedUser.uid), {
        repliesPaused: nextPaused,
        updatedAt: serverTimestamp(),
      });
      showToast(
        nextPaused
          ? `Replies paused for ${selectedUser.displayName}. Incoming messages will save silently.`
          : `Replies resumed for ${selectedUser.displayName}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${selectedUser.uid}`);
    } finally {
      setBusyAction('');
    }
  };

  const runCoach = async (mode: 'analyze' | 'chat' | 'draft_followup', saveAsGuidance = false) => {
    if (!selectedUser) return;
    const prompt = mode === 'chat' ? coachInput.trim() : schedTopic.trim();
    if (mode === 'chat' && !prompt) return;
    setBusyAction(mode);
    try {
      if (mode === 'chat') {
        setCoachInput('');
        await addDoc(collection(db, `adminNotes/${selectedUser.uid}/coachMessages`), {
          userUid: selectedUser.uid,
          sender: 'admin',
          text: prompt.slice(0, 6000),
          savedAsGuidance: saveAsGuidance,
          createdAt: serverTimestamp(),
        });
      }

      const res = await fetch('/api/admin/coach', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          userName: selectedUser.displayName,
          mood: selectedUser.novaMood,
          userTopic,
          aboutUser,
          adminGuidance,
          mode,
          prompt,
          history: novaMessages.slice(-80).map((m) => ({
            sender: m.sender,
            text: m.text,
            deletedByUser: m.deletedByUser,
            mediaType: m.mediaType,
          })),
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) throw new Error(data.error || 'Coach call failed.');

      if (mode === 'draft_followup') {
        setSchedMessage(data.answer.slice(0, 1000));
        showToast('Draft follow-up generated.');
        return;
      }

      await addDoc(collection(db, `adminNotes/${selectedUser.uid}/coachMessages`), {
        userUid: selectedUser.uid,
        sender: 'nova',
        text: data.answer.slice(0, 6000),
        savedAsGuidance: false,
        createdAt: serverTimestamp(),
      });

      if (saveAsGuidance) {
        const merged = [adminGuidance.trim(), prompt].filter(Boolean).join('\n').slice(-3900);
        setAdminGuidance(merged);
        await updateDoc(doc(db, 'users', selectedUser.uid), {
          adminGuidance: merged,
          updatedAt: serverTimestamp(),
        });
        showToast('Instruction saved as active guidance.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusyAction('');
    }
  };

  const saveSchedule = async () => {
    if (!selectedUser) return;
    setBusyAction('schedule');
    try {
      const ms = schedDateTime ? new Date(schedDateTime).getTime() : Date.now() + 86400000;
      await updateDoc(doc(db, 'users', selectedUser.uid), {
        scheduledTopic: schedTopic.trim().slice(0, 300),
        scheduledMessage: schedMessage.trim().slice(0, 1000),
        scheduledAtMs: Number.isNaN(ms) ? 0 : ms,
        scheduledSent: false,
        updatedAt: serverTimestamp(),
      });
      showToast('Scheduled message saved for Nova.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${selectedUser.uid}`);
    } finally {
      setBusyAction('');
    }
  };

  const sendScheduledNow = async () => {
    if (!selectedUser) return;
    const text = schedMessage.trim();
    if (!text) {
      showToast('Write or draft a message first.');
      return;
    }
    setBusyAction('sendNow');
    try {
      await addDoc(collection(db, `novaChats/${selectedUser.uid}/messages`), {
        ownerUid: selectedUser.uid,
        sender: 'admin_scheduled',
        text: text.slice(0, 6000),
        mood: selectedUser.novaMood,
        sources: [],
        deletedByUser: false,
        needsAdminHelp: false,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', selectedUser.uid), {
        scheduledSent: true,
        lastMessagePreview: text.slice(0, 180),
        lastChatAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast(`Sent to ${selectedUser.displayName} as Nova.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `novaChats/${selectedUser.uid}/messages`);
    } finally {
      setBusyAction('');
    }
  };

  const answerQuestion = async (q: AdminQuestion, sendToUser: boolean, customReply?: string) => {
    const reply = (customReply || replyDrafts[q.id] || 'Handled directly in Front Brain room.').trim();
    if (!reply) return;
    setBusyAction(`q-${q.id}`);
    try {
      await updateDoc(doc(db, 'adminQuestions', q.id), {
        status: 'answered',
        adminReply: reply.slice(0, 2000),
        updatedAt: serverTimestamp(),
      });

      const target = users.find((u) => u.uid === q.userUid);
      if (target) {
        const merged = [
          target.adminGuidance?.trim(),
          `[Q: ${q.question}] -> ${reply}`,
        ]
          .filter(Boolean)
          .join('\n')
          .slice(-3900);
        await updateDoc(doc(db, 'users', target.uid), {
          adminGuidance: merged,
          unreadAdminAlerts: Math.max(0, (target.unreadAdminAlerts || 1) - 1),
          updatedAt: serverTimestamp(),
        });
        if (sendToUser) {
          await addDoc(collection(db, `novaChats/${target.uid}/messages`), {
            ownerUid: target.uid,
            sender: 'admin_scheduled',
            text: reply.slice(0, 6000),
            mood: target.novaMood,
            sources: [],
            deletedByUser: false,
            needsAdminHelp: false,
            createdAt: serverTimestamp(),
          });
        }
      }
      setReplyDrafts((prev) => ({ ...prev, [q.id]: '' }));
      showToast(sendToUser ? 'Saved & sent to user via Nova.' : 'Saved as guidance for Nova.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `adminQuestions/${q.id}`);
    } finally {
      setBusyAction('');
    }
  };

  const dismissQuestion = async (q: AdminQuestion) => {
    try {
      await updateDoc(doc(db, 'adminQuestions', q.id), {
        status: 'dismissed',
        updatedAt: serverTimestamp(),
      });
      const target = users.find((u) => u.uid === q.userUid);
      if (target && target.unreadAdminAlerts > 0) {
        await updateDoc(doc(db, 'users', target.uid), {
          unreadAdminAlerts: Math.max(0, target.unreadAdminAlerts - 1),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `adminQuestions/${q.id}`);
    }
  };

  const runLiveTest = async () => {
    setBusyAction('testAI');
    setTestError('');
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/test-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ prompt: testPrompt }),
      });
      const data = (await res.json()) as {
        reply?: string;
        latencyMs?: number;
        model?: string;
        sources?: SearchSource[];
        error?: string;
      };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Live test failed.');
      }
      setTestResult({
        reply: data.reply,
        latencyMs: data.latencyMs || 0,
        model: data.model || 'gemini-helium',
        sources: data.sources || [],
      });
      setAiStatus({ aiConfigured: true, model: data.model || 'gemini-helium' });
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Test failed.');
    } finally {
      setBusyAction('');
    }
  };

  const saveGlobalConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('saveGlobal');
    try {
      await setDoc(doc(db, 'appConfig', 'global'), {
        defaultTopic: globalTopic.trim().slice(0, 300),
        defaultMood: globalMood,
        globalInstructions: globalInstructions.trim().slice(0, 4000),
        followUpMinutes: Math.max(0, Math.min(10080, Number(followUpMinutes) || 0)),
        updatedAt: serverTimestamp(),
      });
      showToast('Global Nova settings saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appConfig/global');
    } finally {
      setBusyAction('');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassErr('');
    setPassMsg('');
    if (newPass.length < 10) {
      setPassErr('Password must be at least 10 characters.');
      return;
    }
    if (newPass !== confirmPass) {
      setPassErr('Passwords do not match.');
      return;
    }
    setBusyAction('changePass');
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ newPassword: newPass }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) throw new Error(data.error || 'Update failed.');
      onTokenChange(data.token);
      setNewPass('');
      setConfirmPass('');
      setPassMsg('Admin password updated.');
    } catch (err) {
      setPassErr(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="flex h-dvh flex-col bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B0F19] dark:text-slate-100">
      <Records key={selectedUid} uid={selectedUser?.uid} name={selectedUser?.displayName} msgs={novaMessages} guidance={adminGuidance} paused={selectedUser?.repliesPaused} onGuidance={setAdminGuidance} />
      {/* Top Admin Header */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-700 text-white">
            <Shield className="h-4 w-4" />
          </div>
          <span className="whitespace-nowrap text-base font-semibold tracking-tight text-slate-900 dark:text-white">
            Orbit Admin
          </span>
          <StatusLights
            firebaseOk={firebaseOk}
            apiOk={apiOk}
            apiLabel={apiLabel}
            onRefresh={onRefreshStatus}
          />
        </div>

        <nav className="hidden items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 md:flex">
          {(
            [
              { id: 'users', label: 'Users & Chats', icon: MessageSquareText },
              { id: 'inbox', label: openQuestionsCount > 0 ? `Brain & Inbox (${openQuestionsCount})` : 'Brain & Inbox', icon: Inbox },
              { id: 'bin', label: recycleItems.length > 0 ? `Recycle Bin (${recycleItems.length})` : 'Recycle Bin', icon: Trash2 },
              { id: 'ai', label: 'Nova Test & Setup', icon: Activity },
              { id: 'security', label: 'Security', icon: KeyRound },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition ${
                  tab === item.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onExit}
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Exit</span>
        </button>
      </header>

      {!isGoogleLinked && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          <span>
            Signed in as <strong>Admin</strong> without email. <strong>Nova Test</strong> &amp; <strong>Security</strong> work directly. Link Google only when you need to inspect user chats in Firestore.
          </span>
          {onLinkGoogle && (
            <button
              type="button"
              onClick={() => void onLinkGoogle()}
              className="rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-amber-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
            >
              Link Google for User Chats
            </button>
          )}
        </div>
      )}

      {listenerError && isGoogleLinked && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-5 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          <span>
            <strong>Firestore sync issue:</strong> {listenerError} — confirm you linked an authorized Admin Google email.
          </span>
          <button
            type="button"
            onClick={() => setListenerError('')}
            className="rounded-lg border border-red-300 px-2 py-0.5 text-[10px] font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/50"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile Tab Bar */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900 md:hidden">
        {(
          [
            { id: 'users', label: 'Users' },
            { id: 'inbox', label: openQuestionsCount > 0 ? `Brain (${openQuestionsCount})` : 'Brain' },
            { id: 'bin', label: recycleItems.length > 0 ? `Bin (${recycleItems.length})` : 'Bin' },
            { id: 'ai', label: 'Nova Test' },
            { id: 'security', label: 'Security' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`min-h-[36px] flex-1 whitespace-nowrap rounded-lg px-3 text-xs font-medium ${
              tab === item.id
                ? 'bg-indigo-700 text-white'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden">
        {tab === 'users' && (
          <div className="flex h-full">
            {/* Users Sidebar */}
            <aside
              className={`flex w-full shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:w-80 ${
                selectedUser ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="border-b border-slate-100 p-3 dark:border-slate-800">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search user or ORB code…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <p className="mt-2 px-1 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {filteredUsers.length} users · {openQuestionsCount} open questions
                </p>
              </div>

              <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                {filteredUsers.length === 0 && (
                  <p className="p-6 text-center text-xs text-slate-500">No users found yet.</p>
                )}
                {filteredUsers.map((u) => {
                  const active = u.uid === selectedUid;
                  const online = isUserOnline(u.lastSeenMs);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => setSelectedUid(u.uid)}
                      className={`w-full px-4 py-3.5 text-left transition ${
                        active
                          ? 'bg-indigo-50 dark:bg-indigo-950/50'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            title={online ? 'Online' : formatLastSeen(u.lastSeenMs)}
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                              online ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          />
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {u.displayName}
                          </p>
                        </div>
                        {u.unreadAdminAlerts > 0 && (
                          <span className="font-code text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                            {u.unreadAdminAlerts} ask
                          </span>
                        )}
                      </div>
                      <p className="font-code mt-0.5 pl-4.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className={online ? 'font-medium text-emerald-600 dark:text-emerald-400' : ''}>
                          {online ? 'Online' : formatLastSeen(u.lastSeenMs)}
                        </span>
                        {' · '}
                        {u.code} · {u.novaMood}{u.repliesPaused ? ' · Paused' : ''}{u.blocked ? ' · Blocked' : ''}
                      </p>
                      {u.lastMessagePreview && (
                        <p className="mt-1 truncate pl-4.5 text-xs text-slate-500 dark:text-slate-400">
                          {u.lastMessagePreview}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Selected User Detail Workspace */}
            <main className={`flex-1 overflow-y-auto ${!selectedUser ? 'hidden md:flex md:items-center md:justify-center' : 'block'}`}>
              {!selectedUser ? (
                <div className="text-center">
                  <img
                    src={NOVA_AVATAR_URL}
                    alt="Nova"
                    referrerPolicy="no-referrer"
                    className="mx-auto h-16 w-16 rounded-2xl object-cover"
                  />
                  <p className="mt-4 text-sm font-medium text-slate-700 dark:text-slate-200">
                    Select a user to inspect their Nova chat
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Review full history (including deleted messages), coach Nova, and schedule tomorrow&apos;s topic.
                  </p>
                </div>
              ) : (
                <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
                  {/* User Header */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedUid(null)}
                        aria-label="Back to users"
                        className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 md:hidden dark:hover:bg-slate-800"
                      >
                        <ArrowLeft className="h-5 w-5" />
                      </button>
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                            {selectedUser.displayName}
                          </h2>
                          {isUserOnline(selectedUser.lastSeenMs) ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              Online
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {formatLastSeen(selectedUser.lastSeenMs)}
                            </span>
                          )}
                        </div>
                        <p className="font-code text-xs text-slate-500 dark:text-slate-400">
                          {selectedUser.code} · Mood: {selectedUser.novaMood} · {novaMessages.length} msgs
                          {deletedCount > 0 ? ` · ${deletedCount} deleted by user` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyAction === 'analyze'}
                        onClick={() => runCoach('analyze')}
                        className="min-h-[40px] rounded-xl bg-indigo-700 px-3.5 text-xs font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
                      >
                        {busyAction === 'analyze' ? 'Analyzing…' : 'Analyze user'}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'pauseReplies'}
                        onClick={toggleRepliesPaused}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition ${
                          selectedUser.repliesPaused
                            ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {selectedUser.repliesPaused ? (
                          <VolumeX className="h-3.5 w-3.5" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        <span>{selectedUser.repliesPaused ? 'Resume Replies' : 'Pause Replies'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'block'}
                        onClick={toggleBlockUser}
                        className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition ${
                          selectedUser.blocked
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                            : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300'
                        }`}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        <span>{selectedUser.blocked ? 'Unblock' : 'Block'}</span>
                      </button>
                    </div>
                  </div>

                  {selectedUser.novaMemory && selectedUser.novaMemory.trim() && (
                    <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-4 dark:border-indigo-900/70 dark:bg-indigo-950/30">
                      <p className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                        Nova&apos;s own memory about {selectedUser.displayName}
                      </p>
                      <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-indigo-950/80 dark:text-indigo-100/80">
                        {selectedUser.novaMemory}
                      </p>
                    </div>
                  )}

                  {/* Two-column workspace */}
                  <div className="grid gap-6 lg:grid-cols-12">
                    {/* Left: Full Nova chat log including soft-deleted messages */}
                    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
                      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Full Nova Chat History
                        </h3>
                        <span className="text-[11px] tabular-nums text-slate-500">
                          Retains deleted messages
                        </span>
                      </div>
                      <div className="flex max-h-[440px] flex-col gap-2.5 overflow-y-auto p-4">
                        {novaMessages.length === 0 && (
                          <p className="py-10 text-center text-xs text-slate-500">
                            No messages with Nova yet.
                          </p>
                        )}
                        <ScrollEnd key={`nova-${novaMessages[novaMessages.length - 1]?.id}`} />
                        {novaMessages.map((m) => {
                          const isUser = m.sender === 'user';
                          return (
                            <div
                              key={m.id}
                              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                                isUser
                                  ? 'self-end bg-indigo-700 text-white'
                                  : 'self-start border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                              }`}
                            >
                              <p className={`mb-1 text-[10px] font-medium ${isUser ? 'text-indigo-200' : 'text-slate-500 dark:text-slate-400'}`}>
                                {isUser ? selectedUser.displayName : m.sender === 'admin_scheduled' ? 'Nova (scheduled/admin)' : 'Nova'}
                                {' · '}
                                {formatTime(m.createdAt)}
                                <MsgDelete path={`novaChats/${selectedUser.uid}/messages/${m.id}`} />
                                {m.deletedByUser && (
                                  <span className={`ml-1.5 inline-flex items-center gap-0.5 font-semibold ${isUser ? 'text-amber-200' : 'text-amber-600 dark:text-amber-400'}`}>
                                    <Trash2 className="h-2.5 w-2.5" />
                                    Deleted by user
                                  </span>
                                )}
                              </p>
                              {m.mediaUrl && m.mediaType === 'image' && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxUrl(m.mediaUrl!)}
                                  className="mb-2 block overflow-hidden rounded-xl"
                                >
                                  <img
                                    src={m.mediaUrl}
                                    alt={m.mediaName || 'Shared photo'}
                                    className="max-h-56 w-auto rounded-xl object-cover"
                                  />
                                </button>
                              )}
                              {m.mediaUrl && m.mediaType === 'video' && (
                                <video
                                  src={m.mediaUrl}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className="mb-2 max-h-56 w-full rounded-xl bg-black"
                                />
                              )}
                              {m.mediaUrl && m.mediaType === 'audio' && (
                                <audio
                                  src={m.mediaUrl}
                                  controls
                                  preload="metadata"
                                  className="mb-2 w-full min-w-[200px]"
                                />
                              )}
                              {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    {/* Right: Private Admin <-> Nova Coach */}
                    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-6">
                      <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                          Talk to Nova about {selectedUser.displayName}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Ask about mood, progress, or teach Nova how to respond next.
                        </p>
                      </div>
                      <div className="flex max-h-[300px] flex-1 flex-col gap-2.5 overflow-y-auto p-4">
                        {coachMessages.length === 0 && (
                          <p className="py-8 text-center text-xs text-slate-500">
                            Click &ldquo;Analyze user&rdquo; above or send a private question to Nova below.
                          </p>
                        )}
                        <ScrollEnd key={`coach-${coachMessages[coachMessages.length - 1]?.id}`} />
                        {coachMessages.map((c) => (
                          <div
                            key={c.id}
                            className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                              c.sender === 'admin'
                                ? 'self-end bg-slate-900 text-white dark:bg-indigo-600'
                                : 'self-start border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                            }`}
                          >
                            <div className="nova-md break-words">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>{c.text}</ReactMarkdown>
                            </div>
                            {c.savedAsGuidance && (
                              <p className="mt-1 text-[10px] text-emerald-300">Saved as guidance</p>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="border-t border-slate-100 p-3 dark:border-slate-800">
                        <input
                          type="text"
                          placeholder="Ask Nova or give an instruction…"
                          value={coachInput}
                          onChange={(e) => setCoachInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') runCoach('chat', false);
                          }}
                          className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                        />
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            disabled={!coachInput.trim() || busyAction === 'chat'}
                            onClick={() => runCoach('chat', false)}
                            className="min-h-[38px] flex-1 rounded-xl border border-slate-200 text-xs font-medium text-slate-800 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            Ask Nova
                          </button>
                          <button
                            type="button"
                            disabled={!coachInput.trim() || busyAction === 'chat'}
                            onClick={() => runCoach('chat', true)}
                            className="min-h-[38px] flex-1 rounded-xl bg-indigo-700 text-xs font-medium text-white transition hover:bg-indigo-800 disabled:opacity-40"
                          >
                            Save as guidance
                          </button>
                        </div>
                      </div>
                    </section>
                  </div>

                  {/* Notes & Active Guidance */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      User Profile, Topic &amp; Guidance for Nova
                    </h3>
                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Current focus topic
                        </label>
                        <input
                          type="text"
                          maxLength={300}
                          value={userTopic}
                          onChange={(e) => setUserTopic(e.target.value)}
                          placeholder="e.g. Career planning, daily check-in"
                          className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          About this user
                        </label>
                        <textarea
                          rows={2}
                          maxLength={3000}
                          value={aboutUser}
                          onChange={(e) => setAboutUser(e.target.value)}
                          placeholder="Key facts, personality, preferences Nova should remember…"
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                    </div>
                    <div className="mt-4">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                        Active guidance (Nova follows this in every reply)
                      </label>
                      <textarea
                        rows={3}
                        maxLength={4000}
                        value={adminGuidance}
                        onChange={(e) => setAdminGuidance(e.target.value)}
                        placeholder="e.g. Be extra encouraging, ask how their morning went, remember their goal…"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busyAction === 'saveProfile'}
                      onClick={saveUserNotes}
                      className="mt-4 min-h-[42px] rounded-xl bg-slate-900 px-5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-indigo-700 dark:hover:bg-indigo-800"
                    >
                      {busyAction === 'saveProfile' ? 'Saving…' : 'Save notes & guidance'}
                    </button>
                  </section>

                  {/* Schedule Tomorrow's Message */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center gap-2">
                      <CalendarClock className="h-4 w-4 text-indigo-700 dark:text-indigo-400" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Schedule Next Message &amp; Topic
                      </h3>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Plan what Nova should message {selectedUser.displayName} tomorrow (or send it right now).
                    </p>
                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Topic to talk about
                        </label>
                        <input
                          type="text"
                          maxLength={300}
                          value={schedTopic}
                          onChange={(e) => setSchedTopic(e.target.value)}
                          placeholder="e.g. Ask how their interview went"
                          className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Scheduled date &amp; time
                        </label>
                        <input
                          type="datetime-local"
                          value={schedDateTime}
                          onChange={(e) => setSchedDateTime(e.target.value)}
                          className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                    </div>
                    <div className="mt-4">
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                          Message direction or exact message
                        </label>
                        <button
                          type="button"
                          disabled={busyAction === 'draft_followup'}
                          onClick={() => runCoach('draft_followup')}
                          className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-400"
                        >
                          {busyAction === 'draft_followup' ? 'Drafting…' : 'Draft with Nova'}
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={schedMessage}
                        onChange={(e) => setSchedMessage(e.target.value)}
                        placeholder="Write tomorrow's message or click Draft with Nova…"
                        className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyAction === 'schedule'}
                        onClick={saveSchedule}
                        className="min-h-[42px] rounded-xl bg-indigo-700 px-5 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
                      >
                        {busyAction === 'schedule' ? 'Saving…' : 'Save schedule'}
                      </button>
                      <button
                        type="button"
                        disabled={busyAction === 'sendNow'}
                        onClick={sendScheduledNow}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send right now</span>
                      </button>
                    </div>
                  </section>
                </div>
              )}
            </main>
          </div>
        )}

        {/* INBOX: Front Brain (Live Admin <-> Nova Chat Room) + Back Brain (Read-Only Archive) */}
        {tab === 'inbox' && (
          <NovaBrainWorkspace
            adminToken={adminToken}
            users={users}
            questions={questions}
            isGoogleLinked={isGoogleLinked}
            onLinkGoogle={onLinkGoogle}
            onAnswerQuestion={answerQuestion}
            onDismissQuestion={dismissQuestion}
            onNotifyToast={showToast}
          />
        )}

        {/* RECYCLE BIN: Deleted contacts, direct messages, and Nova messages */}
        {tab === 'bin' && (
          <RecycleBinView
            items={recycleItems}
            isGoogleLinked={isGoogleLinked}
            onLinkGoogle={onLinkGoogle}
            onNotifyToast={showToast}
          />
        )}

        {/* NOVA TEST & GLOBAL SETTINGS */}
        {tab === 'ai' && (
          <div className="h-full overflow-y-auto p-5 sm:p-8">
            <div className="mx-auto max-w-3xl space-y-6">
              {/* Live Gemini Test Card */}
              <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                      Nova AI Live Test
                    </h2>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Model: <span className="font-code">{aiStatus?.model || 'gemini-3.5-flash-lite'}</span> · Status:{' '}
                      <span className={aiStatus?.aiConfigured ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'font-medium text-amber-700 dark:text-amber-400'}>
                        {aiStatus?.aiConfigured ? 'Connected' : 'Not configured'}
                      </span>
                    </p>
                  </div>
                </div>

                <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Your API key is managed securely on the server via environment secrets (<span className="font-code">GEMINI_API_KEY</span>). Update the key there anytime, then run a live test below to confirm Nova is active.
                </p>

                <div className="mt-4 space-y-3">
                  <textarea
                    rows={2}
                    value={testPrompt}
                    onChange={(e) => setTestPrompt(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    disabled={busyAction === 'testAI'}
                    onClick={runLiveTest}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
                  >
                    <Activity className="h-4 w-4" />
                    <span>{busyAction === 'testAI' ? 'Testing Nova live…' : 'Test Nova live'}</span>
                  </button>
                </div>

                {testError && (
                  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                    {testError}
                  </div>
                )}

                {testResult && (
                  <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      Live response · {testResult.model} · <span className="font-code">{testResult.latencyMs} ms</span>
                    </p>
                    <p className="mt-2 whitespace-pre-wrap">{testResult.reply}</p>
                    {testResult.sources.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-3 text-xs">
                        {testResult.sources.map((s, i) => {
                          const safe = safeExternalUrl(s.url);
                          if (!safe) return null;
                          return (
                            <a
                              key={i}
                              href={safe}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 underline"
                            >
                              <span>{s.title || 'Source'}</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Global Nova Settings */}
              <form
                onSubmit={saveGlobalConfig}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-indigo-700 dark:text-indigo-400" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Global Nova Settings
                  </h3>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Default topic
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={globalTopic}
                      onChange={(e) => setGlobalTopic(e.target.value)}
                      className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Default mood for new users
                    </label>
                    <select
                      value={globalMood}
                      onChange={(e) => setGlobalMood(e.target.value as NovaMood)}
                      className="mt-1.5 min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                    >
                      {MOOD_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Global instructions for Nova
                  </label>
                  <textarea
                    rows={4}
                    maxLength={4000}
                    value={globalInstructions}
                    onChange={(e) => setGlobalInstructions(e.target.value)}
                    placeholder="Base personality rules Nova applies to every user…"
                    className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Default follow-up delay in minutes (0 = off)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10080}
                    value={followUpMinutes}
                    onChange={(e) => setFollowUpMinutes(e.target.value)}
                    className="mt-1.5 min-h-[42px] w-44 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm font-code outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busyAction === 'saveGlobal'}
                  className="min-h-[44px] rounded-xl bg-slate-900 px-5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-indigo-700 dark:hover:bg-indigo-800"
                >
                  {busyAction === 'saveGlobal' ? 'Saving…' : 'Save global settings'}
                </button>
              </form>

              <p className="text-center text-xs text-slate-400 dark:text-slate-500">
                Orbit &amp; Nova · Developed by Nexora Developer
              </p>
            </div>
          </div>
        )}

        {/* SECURITY */}
        {tab === 'security' && (
          <div className="h-full overflow-y-auto p-5 sm:p-8">
            <form
              onSubmit={handlePasswordChange}
              className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Change admin password
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                The login code stays <span className="font-code font-semibold">admin</span>. Choose a strong password with at least 10 characters.
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  New password
                </label>
                <input
                  type="password"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Confirm new password
                </label>
                <input
                  type="password"
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              {passErr && <p className="text-xs font-medium text-red-600">{passErr}</p>}
              {passMsg && <p className="text-xs font-medium text-emerald-600">{passMsg}</p>}

              <button
                type="submit"
                disabled={busyAction === 'changePass'}
                className="min-h-[44px] w-full rounded-xl bg-indigo-700 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60"
              >
                {busyAction === 'changePass' ? 'Updating…' : 'Update password'}
              </button>
            </form>
          </div>
        )}
      </div>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="Close preview"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full preview"
            className="max-h-[90vh] max-w-[90vw] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg dark:bg-indigo-600">
          <Check className="h-3.5 w-3.5" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
};
