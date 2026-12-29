import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Lock,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatTime, NOVA_AVATAR_URL } from '../lib/constants';
import type { AdminQuestion, CoachMessage, NovaMessage, UserProfile } from '../types';

interface BackBrainSnapshot {
  summary?: string;
  emotionProfile?: {
    currentMood?: string;
    dominantEmotions?: string[];
    comfortStyle?: string;
    sensitivityNote?: string;
  };
  styleMirror?: {
    languageMix?: string;
    humorLevel?: string;
    emojiHabit?: string;
    pacing?: string;
    signaturePhrases?: string[];
  };
  personalityBlend?: Array<{ trait: string; weight: number; note: string }>;
  coreMemories?: string[];
  behavioralAdaptations?: string[];
  openPatterns?: string[];
}

interface Props {
  adminToken: string;
  users: UserProfile[];
  questions: AdminQuestion[];
  isGoogleLinked: boolean;
  onLinkGoogle?: () => Promise<void>;
  onAnswerQuestion: (q: AdminQuestion, sendToUser: boolean, customReply?: string) => Promise<void>;
  onDismissQuestion: (q: AdminQuestion) => Promise<void>;
  onNotifyToast: (msg: string) => void;
}

const QUICK_PROMPTS = [
  'Iska mood kaisa lag raha hai aaj?',
  'Thori soft aur funny ho jao iske saath',
  'Isko gently appreciate aur motivate karo',
  'Kya koi cheez notice hui jo mujhe pata honi chahiye?',
];

export const NovaBrainWorkspace: React.FC<Props> = ({
  adminToken,
  users,
  questions,
  isGoogleLinked,
  onLinkGoogle,
  onAnswerQuestion,
  onDismissQuestion,
  onNotifyToast,
}) => {
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [userMessages, setUserMessages] = useState<NovaMessage[]>([]);
  const [roomMessages, setRoomMessages] = useState<CoachMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [lastShifts, setLastShifts] = useState<string[]>([]);
  const [showBackBrainMobile, setShowBackBrainMobile] = useState(false);

  // Strictly READ-ONLY Back Brain snapshot state
  const [backBrain, setBackBrain] = useState<BackBrainSnapshot | null>(null);
  const [backBrainMeta, setBackBrainMeta] = useState<{
    generatedAtMs: number;
    totalMessages: number;
    deletedCount: number;
  } | null>(null);
  const [loadingBackBrain, setLoadingBackBrain] = useState(false);
  const [backBrainError, setBackBrainError] = useState('');

  const endRef = useRef<HTMLDivElement>(null);

  // Auto-select first user with an open question, otherwise first user
  useEffect(() => {
    if (selectedUid && users.some((u) => u.uid === selectedUid)) return;
    const openQ = questions.find((q) => q.status === 'open');
    if (openQ && users.some((u) => u.uid === openQ.userUid)) {
      setSelectedUid(openQ.userUid);
    } else if (users.length > 0) {
      setSelectedUid(users[0].uid);
    }
  }, [users, questions, selectedUid]);

  const selectedUser = users.find((u) => u.uid === selectedUid) || null;
  const userQuestions = questions.filter((q) => q.userUid === selectedUid);
  const openUserQuestions = userQuestions.filter((q) => q.status === 'open');

  // Subscribe to selected user's chat log + Front Brain room thread
  useEffect(() => {
    setLastShifts([]);
    setBackBrain(null);
    setBackBrainMeta(null);
    setBackBrainError('');
    if (!selectedUid || !isGoogleLinked) {
      setUserMessages([]);
      setRoomMessages([]);
      return;
    }

    const unsubUser = onSnapshot(
      query(
        collection(db, `novaChats/${selectedUid}/messages`),
        orderBy('createdAt', 'asc'),
        limit(120)
      ),
      (snap) => {
        setUserMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NovaMessage, 'id'>) }))
        );
      },
      (err) => console.warn('Front Brain user log:', err.message)
    );

    const unsubRoom = onSnapshot(
      query(
        collection(db, `adminNotes/${selectedUid}/coachMessages`),
        orderBy('createdAt', 'asc'),
        limit(100)
      ),
      (snap) => {
        setRoomMessages(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CoachMessage, 'id'>) }))
        );
      },
      (err) => console.warn('Front Brain room log:', err.message)
    );

    return () => {
      unsubUser();
      unsubRoom();
    };
  }, [selectedUid, isGoogleLinked]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomMessages.length, openUserQuestions.length]);

  const sendToFrontBrain = async (textOverride?: string) => {
    if (!selectedUser) return;
    const text = (textOverride ?? draft).trim();
    if (!text || sending) return;
    if (!textOverride) setDraft('');
    setSending(true);
    setLastShifts([]);

    try {
      await addDoc(collection(db, `adminNotes/${selectedUser.uid}/coachMessages`), {
        userUid: selectedUser.uid,
        sender: 'admin',
        text: text.slice(0, 2000),
        savedAsGuidance: false,
        createdAt: serverTimestamp(),
      });

      const res = await fetch('/api/admin/front-brain', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          userName: selectedUser.displayName,
          mood: selectedUser.novaMood,
          adminMessage: text,
          currentGuidance: selectedUser.adminGuidance || '',
          currentAboutUser: selectedUser.aboutUser || '',
          novaMemory: selectedUser.novaMemory || '',
          userTopic: selectedUser.userTopic || '',
          history: userMessages.slice(-60).map((m) => ({
            sender: m.sender,
            text: m.text,
            deletedByUser: m.deletedByUser,
            mediaType: m.mediaType || 'none',
          })),
          coachHistory: roomMessages.slice(-20).map((c) => ({
            sender: c.sender,
            text: c.text,
          })),
        }),
      });

      const data = (await res.json()) as {
        reply?: string;
        shouldApply?: boolean;
        frontBrainUpdate?: string;
        personalityShifts?: string[];
        error?: string;
      };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'Nova could not reply right now.');
      }

      // If Nova absorbed organic intuition from Admin's feedback, smoothly fold it into Front Brain
      if (data.shouldApply && data.frontBrainUpdate) {
        const prev = (selectedUser.adminGuidance || '').trim();
        const combined = prev ? `${prev}\n• ${data.frontBrainUpdate}` : `• ${data.frontBrainUpdate}`;
        await updateDoc(doc(db, 'users', selectedUser.uid), {
          adminGuidance: combined.slice(-3800),
          updatedAt: serverTimestamp(),
        });
        setLastShifts(data.personalityShifts || []);
        onNotifyToast('Nova naturally updated her Front Brain.');
      }

      await addDoc(collection(db, `adminNotes/${selectedUser.uid}/coachMessages`), {
        userUid: selectedUser.uid,
        sender: 'nova',
        text: data.reply.slice(0, 6000),
        savedAsGuidance: Boolean(data.shouldApply && data.frontBrainUpdate),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Message failed.');
    } finally {
      setSending(false);
    }
  };

  const refreshBackBrain = async () => {
    if (!selectedUser || loadingBackBrain) return;
    setLoadingBackBrain(true);
    setBackBrainError('');
    try {
      const res = await fetch('/api/admin/back-brain/inspect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          userName: selectedUser.displayName,
          mood: selectedUser.novaMood,
          novaMemory: selectedUser.novaMemory || '',
          aboutUser: selectedUser.aboutUser || '',
          adminGuidance: selectedUser.adminGuidance || '',
          history: userMessages.slice(-100).map((m) => ({
            sender: m.sender,
            text: m.text,
            deletedByUser: m.deletedByUser,
            mediaType: m.mediaType || 'none',
          })),
        }),
      });
      const data = (await res.json()) as {
        snapshot?: BackBrainSnapshot;
        generatedAtMs?: number;
        totalMessages?: number;
        deletedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.snapshot) {
        throw new Error(data.error || 'Could not inspect Back Brain.');
      }
      setBackBrain(data.snapshot);
      setBackBrainMeta({
        generatedAtMs: data.generatedAtMs || Date.now(),
        totalMessages: data.totalMessages ?? userMessages.length,
        deletedCount: data.deletedCount ?? userMessages.filter((m) => m.deletedByUser).length,
      });
    } catch (err) {
      setBackBrainError(err instanceof Error ? err.message : 'Back Brain failed to load.');
    } finally {
      setLoadingBackBrain(false);
    }
  };

  // Auto-parse Nova's raw saved memories into read-only bullet items even before AI snapshot runs
  const rawMemoryLines = (selectedUser?.novaMemory || '')
    .split('\n')
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  const deletedLocalCount = userMessages.filter((m) => m.deletedByUser).length;

  if (!isGoogleLinked) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
          <Brain className="mx-auto h-10 w-10 text-indigo-600 dark:text-indigo-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            Front &amp; Back Brain Chat Room
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Link your Google admin account once to open live per-user Admin ↔ Nova rooms and inspect each user&apos;s read-only Back Brain archive.
          </p>
          {onLinkGoogle && (
            <button
              type="button"
              onClick={() => void onLinkGoogle()}
              className="mt-4 min-h-[42px] rounded-xl bg-indigo-700 px-5 text-xs font-medium text-white transition hover:bg-indigo-800"
            >
              Link Google Account
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden md:flex-row">
      {/* Left: Users directory with open question indicators */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:w-64 md:border-b-0 md:border-r lg:w-72">
        <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Rooms by User ({users.length})
          </h2>
        </div>
        <div className="flex gap-1 overflow-x-auto p-2 md:flex-1 md:flex-col md:overflow-y-auto md:overflow-x-hidden">
          {users.length === 0 && (
            <p className="p-3 text-xs text-slate-500">No users yet.</p>
          )}
          {users.map((u) => {
            const openCnt = questions.filter((q) => q.userUid === u.uid && q.status === 'open').length;
            const active = selectedUid === u.uid;
            return (
              <button
                key={u.uid}
                type="button"
                onClick={() => setSelectedUid(u.uid)}
                className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition md:w-full ${
                  active
                    ? 'bg-indigo-50 text-indigo-950 dark:bg-indigo-950/60 dark:text-white'
                    : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{u.displayName}</p>
                  <p className="truncate font-code text-[10px] text-slate-500">
                    {u.novaMood} · {u.code}
                  </p>
                </div>
                {openCnt > 0 && (
                  <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    {openCnt}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Center: Front Brain — Live Admin <-> Nova Chat Room */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#F7F8FA] dark:bg-[#0B0F19]">
        {!selectedUser ? (
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">
            Select a user to open your private Front Brain room with Nova.
          </div>
        ) : (
          <>
            <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={NOVA_AVATAR_URL}
                  alt="Nova"
                  className="h-9 w-9 shrink-0 rounded-full object-cover ring-2 ring-indigo-500/30"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      Front Brain · {selectedUser.displayName}
                    </h3>
                    <span className="hidden rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 sm:inline">
                      Live Room
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    Chat naturally with Nova — she absorbs your guidance organically, never robotically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBackBrainMobile((v) => !v)}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 lg:hidden"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Back Brain</span>
              </button>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
              {/* Open flagged questions from Nova inside this room */}
              {openUserQuestions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-950/30"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                    <span className="inline-flex items-center gap-1.5">
                      <MessageSquareText className="h-3.5 w-3.5" />
                      Nova asks you about {selectedUser.displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDismissQuestion(q)}
                      className="text-[10px] font-medium text-amber-700 hover:underline dark:text-amber-400"
                    >
                      Dismiss
                    </button>
                  </div>
                  {q.userMessage && (
                    <p className="mt-2 rounded-lg bg-white/70 px-3 py-2 text-xs text-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
                      User said: &ldquo;{q.userMessage}&rdquo;
                    </p>
                  )}
                  <p className="mt-2 text-xs font-medium text-slate-900 dark:text-white">
                    {q.question}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void sendToFrontBrain(
                          `Regarding your question ("${q.question}"): handle it gently and smartly in your natural style.`
                        )
                      }
                      className="rounded-lg bg-indigo-700 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-indigo-800"
                    >
                      Guide in Room
                    </button>
                    <button
                      type="button"
                      onClick={() => void onAnswerQuestion(q, true, draft.trim() || undefined)}
                      className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
                    >
                      Mark answered
                    </button>
                  </div>
                </div>
              ))}

              {/* Empty state */}
              {roomMessages.length === 0 && openUserQuestions.length === 0 && (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center dark:border-slate-700 dark:bg-slate-900/50">
                  <Sparkles className="mx-auto h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                  <p className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                    Start chatting with Nova about {selectedUser.displayName}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Ask how they&apos;re feeling or naturally guide Nova&apos;s vibe, warmth, humor, and emotions.
                  </p>
                </div>
              )}

              {/* Live thread */}
              {roomMessages.map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col ${m.sender === 'admin' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed sm:max-w-[78%] ${
                      m.sender === 'admin'
                        ? 'bg-slate-900 text-white dark:bg-indigo-600'
                        : 'border border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <div className="nova-md break-words">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
                    </div>
                    {m.savedAsGuidance && (
                      <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Absorbed naturally into Front Brain</span>
                      </div>
                    )}
                  </div>
                  <span className="mt-1 px-1 text-[10px] text-slate-400">
                    {m.sender === 'admin' ? 'You (Admin)' : 'Nova'} · {formatTime(m.createdAt)}
                  </span>
                </div>
              ))}

              {lastShifts.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 px-1">
                  <span className="text-[10px] font-medium text-slate-500">Subtle shifts:</span>
                  {lastShifts.map((s) => (
                    <span
                      key={s}
                      className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[10px] font-medium text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              )}

              <div ref={endRef} />
            </div>

            {/* Quick guidance chips + composer */}
            <div className="shrink-0 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendToFrontBrain(qp)}
                    className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-indigo-600"
                  >
                    {qp}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendToFrontBrain();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Talk to Nova or guide her vibe for ${selectedUser.displayName}…`}
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs text-slate-900 outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-700 px-4 text-xs font-medium text-white transition hover:bg-indigo-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{sending ? 'Thinking…' : 'Send'}</span>
                </button>
              </form>
            </div>
          </>
        )}
      </main>

      {/* Right: STRICTLY READ-ONLY Back Brain Archive */}
      <aside
        className={`w-full shrink-0 flex-col border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex lg:w-80 xl:w-96 ${
          showBackBrainMobile ? 'flex border-t border-l-0 lg:border-t-0 lg:border-l' : 'hidden'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Back Brain
            </h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Lock className="h-2.5 w-2.5" />
              Read-Only
            </span>
          </div>
          <button
            type="button"
            disabled={!selectedUser || loadingBackBrain}
            onClick={() => void refreshBackBrain()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[10px] font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3 w-3 ${loadingBackBrain ? 'animate-spin' : ''}`} />
            <span>{backBrain ? 'Refresh' : 'Inspect'}</span>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {!selectedUser ? (
            <p className="text-slate-500">Pick a user to inspect their read-only Back Brain.</p>
          ) : (
            <>
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                Admin can <strong>read</strong> everything Nova observes here—emotions, speaking style, personality blend, and lived memories—but cannot directly edit or overwrite this archive.
              </p>

              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <p className="text-base font-semibold text-slate-900 dark:text-white">
                    {backBrainMeta?.totalMessages ?? userMessages.length}
                  </p>
                  <p className="text-[10px] text-slate-500">Archived msgs</p>
                </div>
                <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <p className="text-base font-semibold text-amber-600 dark:text-amber-400">
                    {backBrainMeta?.deletedCount ?? deletedLocalCount}
                  </p>
                  <p className="text-[10px] text-slate-500">Soft-deleted</p>
                </div>
              </div>

              {backBrainError && (
                <p className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  {backBrainError}
                </p>
              )}

              {backBrain ? (
                <>
                  {backBrain.summary && (
                    <section>
                      <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Bond Summary
                      </h4>
                      <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                        {backBrain.summary}
                      </p>
                    </section>
                  )}

                  {/* Multi-Personality Matrix */}
                  {backBrain.personalityBlend && backBrain.personalityBlend.length > 0 && (
                    <section>
                      <h4 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Multi-Personality Blend
                      </h4>
                      <div className="space-y-2.5">
                        {backBrain.personalityBlend.map((p) => (
                          <div key={p.trait}>
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {p.trait}
                              </span>
                              <span className="tabular-nums text-slate-500">
                                {Math.max(0, Math.min(100, Number(p.weight) || 0))}%
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className="h-full rounded-full bg-indigo-600 dark:bg-indigo-400"
                                style={{
                                  width: `${Math.max(0, Math.min(100, Number(p.weight) || 0))}%`,
                                }}
                              />
                            </div>
                            {p.note && (
                              <p className="mt-0.5 text-[10px] text-slate-500">{p.note}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Emotion Profile */}
                  {backBrain.emotionProfile && (
                    <section className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                      <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Emotion Profile
                      </h4>
                      <p className="text-[11px] font-medium text-slate-900 dark:text-white">
                        Mood: {backBrain.emotionProfile.currentMood || 'Balanced'}
                      </p>
                      {backBrain.emotionProfile.dominantEmotions && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {backBrain.emotionProfile.dominantEmotions.map((em) => (
                            <span
                              key={em}
                              className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                            >
                              {em}
                            </span>
                          ))}
                        </div>
                      )}
                      {backBrain.emotionProfile.comfortStyle && (
                        <p className="mt-2 text-[10px] text-slate-600 dark:text-slate-400">
                          <strong>Comfort:</strong> {backBrain.emotionProfile.comfortStyle}
                        </p>
                      )}
                    </section>
                  )}

                  {/* Style Mirror */}
                  {backBrain.styleMirror && (
                    <section className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                      <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Style Mirror
                      </h4>
                      <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                        <li><strong>Language:</strong> {backBrain.styleMirror.languageMix}</li>
                        <li><strong>Humor:</strong> {backBrain.styleMirror.humorLevel}</li>
                        <li><strong>Pacing:</strong> {backBrain.styleMirror.pacing}</li>
                        <li><strong>Emojis:</strong> {backBrain.styleMirror.emojiHabit}</li>
                      </ul>
                      {backBrain.styleMirror.signaturePhrases &&
                        backBrain.styleMirror.signaturePhrases.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {backBrain.styleMirror.signaturePhrases.map((ph) => (
                              <span
                                key={ph}
                                className="rounded-md bg-slate-100 px-1.5 py-0.5 font-code text-[10px] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                              >
                                {ph}
                              </span>
                            ))}
                          </div>
                        )}
                    </section>
                  )}

                  {/* Evolution / Adaptations */}
                  {backBrain.behavioralAdaptations && backBrain.behavioralAdaptations.length > 0 && (
                    <section>
                      <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Front → Back Evolution
                      </h4>
                      <ul className="list-disc space-y-1 pl-4 text-[11px] text-slate-700 dark:text-slate-300">
                        {backBrain.behavioralAdaptations.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  disabled={loadingBackBrain}
                  onClick={() => void refreshBackBrain()}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-indigo-700 dark:hover:bg-indigo-800"
                >
                  <Brain className="h-4 w-4" />
                  <span>{loadingBackBrain ? 'Reading Back Brain…' : 'Generate Read-Only Snapshot'}</span>
                </button>
              )}

              {/* Raw read-only Core Memories */}
              <section>
                <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Core Memories ({(backBrain?.coreMemories?.length || 0) || rawMemoryLines.length})
                </h4>
                {(backBrain?.coreMemories?.length ? backBrain.coreMemories : rawMemoryLines).length === 0 ? (
                  <p className="text-[11px] text-slate-400">No memories stored yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {(backBrain?.coreMemories?.length ? backBrain.coreMemories : rawMemoryLines).map(
                      (mem, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300"
                        >
                          {mem}
                        </li>
                      )
                    )}
                  </ul>
                )}
              </section>

              {/* Current Front Brain intuition (read-only view inside Back Brain panel) */}
              {selectedUser.adminGuidance && (
                <section>
                  <h4 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    Active Front Brain Intuition
                  </h4>
                  <p className="whitespace-pre-wrap rounded-xl border border-indigo-100 bg-indigo-50/60 p-2.5 text-[11px] leading-relaxed text-indigo-950 dark:border-indigo-900/40 dark:bg-indigo-950/30 dark:text-indigo-200">
                    {selectedUser.adminGuidance}
                  </p>
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
