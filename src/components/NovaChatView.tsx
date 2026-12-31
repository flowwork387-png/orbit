import { RefreshBar } from './RefreshBar';
import { manageChatLock } from './ChatLock';
import { enablePush } from '../lib/push';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Globe,
  ImagePlus,
  Lock,
  Mic,
  Paperclip,
  Phone,
  Plus,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { CodeBlock, DeepSearchToggle } from '../nx';
import remarkGfm from 'remark-gfm';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { logToRecycleBin } from '../lib/recycleBin';
import {
  formatBytes,
  formatTime,
  getCompanionAvatar,
  getCompanionName,
  MAX_MEDIA_BYTES,
  MOOD_OPTIONS,
  safeExternalUrl,
} from '../lib/constants';
import { NovaSetupModal } from './NovaSetupModal';
import { getSpeechRecognitionCtor, speakWithGender, stopSpeaking } from '../lib/voice';
import { computeChatTimeGap, toMillis } from '../lib/timeGap';
import type {
  GlobalConfig,
  NovaMessage,
  NovaReminder,
  SearchSource,
  UserProfile,
} from '../types';

interface Props {
  profile: UserProfile;
  messages: NovaMessage[];
  reminders: NovaReminder[];
  globalConfig: GlobalConfig | null;
  onBack?: () => void;
  onNotify?: (title: string, body: string, opts?: { avatarUrl?: string; badge?: string; target?: { type: 'nova' } }) => void;
}

interface PendingMedia {
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'audio';
  mediaName: string;
  mediaMime: string;
  mediaSize: number;
}

export const NovaChatView: React.FC<Props> = ({
  profile,
  messages,
  reminders,
  globalConfig,
  onBack,
  onNotify,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showReminders, setShowReminders] = useState(false);
  const [optimistic, setOptimistic] = useState<NovaMessage[]>([]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [badgeToast, setBadgeToast] = useState('');
  const [autoVoice, setAutoVoice] = useState<boolean>(() => {
    try {
      return localStorage.getItem('orbit-nova-autovoice') === '1';
    } catch {
      return false;
    }
  });
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [listeningLive, setListeningLive] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const companionGender = (profile.novaGender === 'male' || profile.novaGender === 'neutral'
    ? profile.novaGender
    : 'female');

  const toggleAutoVoice = () => {
    setAutoVoice((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('orbit-nova-autovoice', next ? '1' : '0');
      } catch {
        // ignore
      }
      if (!next) {
        stopSpeaking();
        setSpeakingMsgId(null);
      } else {
        speakWithGender(
          companionGender === 'male'
            ? `Hey! Ab main tumse voice mein baat kar raha hun.`
            : `Hey! Ab main tumse voice mein baat kar rahi hun.`,
          companionGender
        );
      }
      return next;
    });
  };

  const toggleSpeakMessage = (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    const ok = speakWithGender(text, companionGender, {
      onStart: () => setSpeakingMsgId(msgId),
      onEnd: () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)),
      onError: () => setSpeakingMsgId((cur) => (cur === msgId ? null : cur)),
    });
    if (!ok) {
      setError('Voice playback is not supported in this browser.');
    }
  };

  const toggleLiveVoiceTalk = () => {
    if (listeningLive) {
      recognitionRef.current?.stop();
      setListeningLive(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Live voice talk is supported in Chrome/Edge. You can still use the Mic button to send a voice note!');
      return;
    }
    setError('');
    stopSpeaking();
    setSpeakingMsgId(null);
    const recog = new Ctor();
    recog.lang = 'en-IN';
    recog.interimResults = false;
    recog.continuous = false;
    let captured = '';
    recog.onresult = (ev) => {
      const last = ev.results[ev.results.length - 1];
      if (last && last[0]?.transcript) {
        captured = last[0].transcript.trim();
      }
    };
    recog.onerror = (ev) => {
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setError(`Voice input error: ${ev.error}`);
      }
      setListeningLive(false);
    };
    recog.onend = () => {
      setListeningLive(false);
      recognitionRef.current = null;
      if (captured) {
        // Automatically turn on spoken replies during live voice conversation
        if (!autoVoice) {
          setAutoVoice(true);
          try {
            localStorage.setItem('orbit-nova-autovoice', '1');
          } catch {
            // ignore
          }
        }
        void sendToNova(captured);
      }
    };
    recognitionRef.current = recog;
    setListeningLive(true);
    recog.start();
  };

  useEffect(() => {
    return () => {
      stopSpeaking();
      recognitionRef.current?.stop();
    };
  }, []);

  const companionName = getCompanionName(profile);
  const companionAvatar = getCompanionAvatar(profile);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const scheduledRunRef = useRef(false);
  const sendingRef = useRef(false);

  const realVisible = messages.filter((m) => !m.deletedByUser);
  // Deduplicate optimistic bubbles against Firestore's immediate local snapshot
  const recentRealUsers = realVisible.slice(-6).filter((m) => m.sender === 'user');
  const pendingOptimistic = optimistic.filter((opt) => {
    const optMs = opt.createdAt instanceof Date ? opt.createdAt.getTime() : Date.now();
    return !recentRealUsers.some((real) => {
      if (real.text !== opt.text) return false;
      if ((real.mediaUrl || '') !== (opt.mediaUrl || '')) return false;
      if (!real.createdAt) return true;
      const realMs =
        real.createdAt instanceof Date
          ? real.createdAt.getTime()
          : typeof (real.createdAt as { toMillis?: () => number }).toMillis === 'function'
            ? (real.createdAt as { toMillis: () => number }).toMillis()
            : typeof (real.createdAt as { seconds?: number }).seconds === 'number'
              ? (real.createdAt as { seconds: number }).seconds * 1000
              : optMs;
      return Math.abs(realMs - optMs) < 30_000;
    });
  });
  const visibleMessages = [...realVisible, ...pendingOptimistic];
  const activeMoodObj = MOOD_OPTIONS.find((m) => m.id === profile.novaMood) || MOOD_OPTIONS[0];
  const lastNovaIdx = visibleMessages.reduce((acc, m, idx) => (m.sender !== 'user' ? idx : acc), -1);
  const upcomingReminders = reminders
    .filter((r) => !r.sent)
    .sort((a, b) => a.sendAtMs - b.sendAtMs);

  const formatRemaining = (targetMs: number) => {
    const diffMin = Math.max(0, Math.round((targetMs - Date.now()) / 60_000));
    if (diffMin < 1) return 'now';
    if (diffMin < 60) return `${diffMin}m`;
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  };

  const lastMessageId = visibleMessages[visibleMessages.length - 1]?.id;
  const firstScroll = useRef(true);
  useEffect(() => {
    if (!lastMessageId) return;
    // Jump straight to the end on open, then again after media has taken up space
    const behavior: ScrollBehavior = firstScroll.current ? 'auto' : 'smooth';
    firstScroll.current = false;
    endRef.current?.scrollIntoView({ behavior });
    const t = window.setTimeout(() => endRef.current?.scrollIntoView({ behavior }), 400);
    return () => window.clearTimeout(t);
  }, [lastMessageId, sending, uploading, generatingImage]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  // Deliver due scheduled Admin follow-up message once automatically
  useEffect(() => {
    const schedKey = `orbit-sched-${profile.uid}-${profile.scheduledAtMs}`;
    if (
      scheduledRunRef.current ||
      sending ||
      profile.repliesPaused ||
      profile.scheduledSent ||
      !profile.scheduledAtMs ||
      profile.scheduledAtMs > Date.now() ||
      (!profile.scheduledMessage && !profile.scheduledTopic) ||
      localStorage.getItem(schedKey) === 'sent'
    ) {
      return;
    }
    scheduledRunRef.current = true;
    localStorage.setItem(schedKey, 'sent');
    (async () => {
      try {
        const gap = computeChatTimeGap(messages, toMillis(profile.createdAt));
        const res = await fetch('/api/nova/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userName: profile.displayName,
            userGender: profile.userGender || '',
            novaName: companionName,
            novaGender: profile.novaGender || 'female',
            novaAppearance: profile.novaAppearance || '',
            mood: profile.novaMood,
            customMoodNote: profile.customMoodNote,
            topic: profile.scheduledTopic || profile.userTopic || globalConfig?.defaultTopic || '',
            aboutUser: profile.aboutUser,
            novaMemory: profile.novaMemory || '',
            characterStory: profile.characterStory || '',
            adminGuidance: profile.adminGuidance,
            globalInstructions: globalConfig?.globalInstructions || '',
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
            history: messages.slice(-60).map((m) => ({
              sender: m.sender,
              text: m.text,
              mediaType: m.mediaType,
              deletedByUser: m.deletedByUser,
            })),
            isScheduledFollowUp: true,
            scheduledTopic: profile.scheduledTopic,
            scheduledMessage: profile.scheduledMessage,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { reply: string; sources?: SearchSource[] };
        if (!data.reply) return;

        await addDoc(collection(db, `novaChats/${profile.uid}/messages`), {
          ownerUid: profile.uid,
          sender: 'nova',
          text: data.reply.slice(0, 6000),
          mood: profile.novaMood,
          sources: (data.sources || []).slice(0, 8),
          mediaType: 'none',
          mediaUrl: '',
          mediaName: '',
          mediaMime: '',
          mediaSize: 0,
          deletedByUser: false,
          needsAdminHelp: false,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', profile.uid), {
          scheduledSent: true,
          lastMessagePreview: data.reply.slice(0, 180),
          lastChatAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onNotify?.(companionName, data.reply, {
          avatarUrl: companionAvatar,
          badge: 'Message',
          target: { type: 'nova' },
        });
      } catch (err) {
        console.error('Scheduled check-in failed:', err);
      }
    })();
  }, [profile, messages, globalConfig, sending, onNotify]);

  const sendToNova = async (textRaw: string, media?: PendingMedia) => {
    const text = textRaw.trim();
    if ((!text && !media) || sendingRef.current || sending || profile.blocked) return;
    sendingRef.current = true;

    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: NovaMessage = {
      id: tempId,
      ownerUid: profile.uid,
      sender: 'user',
      text,
      mood: profile.novaMood,
      sources: [],
      mediaType: media?.mediaType || 'none',
      mediaUrl: media?.mediaUrl || '',
      mediaName: media?.mediaName || '',
      mediaMime: media?.mediaMime || '',
      mediaSize: media?.mediaSize || 0,
      deletedByUser: false,
      needsAdminHelp: false,
      createdAt: new Date(),
    };

    setInput('');
    setError('');
    setOptimistic([optimisticMsg]);

    const novaCol = `novaChats/${profile.uid}/messages`;

    // "Stop messaging" is enforced in code, so the AI cannot forget it
    const stop = /(msg|message|text)\s*(mat|na|nai|nahi|nahin)\s*(kar|ker|bhej)(na|o|ay|ein)?\b|(stop|don'?t)\s+(messaging|texting|message|text)\b/i.test(text);
    const resume = !stop && /(msg|message)\s*(kar|ker|kia kar|kiya kar)(o|na)\b|(you can|start)\s+(message|messaging|texting)/i.test(text);
    if (stop || resume) {
      updateDoc(doc(db, 'users', profile.uid), {
        lastAutoPingMs: stop ? 4102444800000 : Date.now(),
        updatedAt: serverTimestamp(),
      }).catch(() => setError('Could not save your messaging preference.'));
      if (stop) reminders.forEach((r) => deleteDoc(doc(db, `novaReminders/${profile.uid}/items`, r.id)).catch(() => {}));
    }

    // Stealth Silent Mode: save incoming message for Admin without AI reply, typing indicator, or user notice
    if (profile.repliesPaused) {
      try {
        await addDoc(collection(db, novaCol), {
          ownerUid: profile.uid,
          sender: 'user',
          text: text.slice(0, 6000),
          mood: profile.novaMood,
          sources: [],
          mediaType: media?.mediaType || 'none',
          mediaUrl: media?.mediaUrl || '',
          mediaName: media?.mediaName || '',
          mediaMime: media?.mediaMime || '',
          mediaSize: media?.mediaSize || 0,
          deletedByUser: false,
          needsAdminHelp: false,
          createdAt: serverTimestamp(),
        });
        setOptimistic((prev) => prev.filter((x) => x.id !== tempId));
        await updateDoc(doc(db, 'users', profile.uid), {
          lastMessagePreview: (text || `[Shared ${media?.mediaType || 'media'}]`).slice(0, 180),
          lastChatAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        setOptimistic([]);
        const msg = err instanceof Error ? err.message : 'Could not send message.';
        setError(msg.includes('operationType') ? 'Database error while saving message.' : msg);
      } finally {
        sendingRef.current = false;
      }
      return;
    }

    setSending(true);
    // Never leave the chat locked if the database or network hangs
    const watchdog = window.setTimeout(() => {
      sendingRef.current = false;
      setSending(false);
      setOptimistic([]);
      setError('Connection is stuck. Check your internet, then reload the app.');
    }, 90000);
    try {
      // Save user message & call Nova API in parallel for ultra-fast replies!
      const saveUserPromise = addDoc(collection(db, novaCol), {
        ownerUid: profile.uid,
        sender: 'user',
        text: text.slice(0, 6000),
        mood: profile.novaMood,
        sources: [],
        mediaType: media?.mediaType || 'none',
        mediaUrl: media?.mediaUrl || '',
        mediaName: media?.mediaName || '',
        mediaMime: media?.mediaMime || '',
        mediaSize: media?.mediaSize || 0,
        deletedByUser: false,
        needsAdminHelp: false,
        createdAt: serverTimestamp(),
      }).then((docRef) => {
        setOptimistic((prev) => prev.filter((x) => x.id !== tempId));
        return docRef;
      });

      // Measure exact time gap BEFORE this new message is added
      const gap = computeChatTimeGap(messages, toMillis(profile.createdAt));

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 55000);
      const novaApiPromise = fetch('/api/nova/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          userName: profile.displayName,
          userGender: profile.userGender || '',
          novaName: companionName,
          novaGender: profile.novaGender || 'female',
          novaAppearance: profile.novaAppearance || '',
          mood: profile.novaMood,
          customMoodNote: profile.customMoodNote,
          topic: profile.userTopic || globalConfig?.defaultTopic || '',
          aboutUser: profile.aboutUser,
          novaMemory: profile.novaMemory || '',
          characterStory: profile.characterStory || '',
          adminGuidance: profile.adminGuidance,
          globalInstructions: globalConfig?.globalInstructions || '',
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
          history: messages.slice(-60).map((m) => ({
            sender: m.sender,
            text: m.text,
            mediaType: m.mediaType,
            deletedByUser: m.deletedByUser,
          })),
          message: text,
          mediaUrl: media?.mediaUrl || '',
          mediaType: media?.mediaType || 'none',
          mediaMime: media?.mediaMime || '',
        }),
      })
        .then(async (res) => {
          const data = (await res.json()) as {
            reply?: string;
            sources?: SearchSource[];
            adminQuestion?: string | null;
            memories?: string[];
            reminders?: Array<{ sendAtMs: number; message: string; reason: string }>;
            imagePrompt?: string | null;
            error?: string;
          };
          if (!res.ok || !data.reply) {
            throw new Error(data.error || `${companionName} could not reply right now.`);
          }
          return data;
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') {
            throw new Error('Connection slow tha — ek dafa dobara send karein.');
          }
          throw err;
        })
        .finally(() => {
          window.clearTimeout(timeoutId);
        });

      const [, data] = await Promise.all([saveUserPromise, novaApiPromise]);
      setOptimistic([]);

      const needsHelp = Boolean(data.adminQuestion);

      const novaDocRef = await addDoc(collection(db, novaCol), {
        ownerUid: profile.uid,
        sender: 'nova',
        text: data.reply!.slice(0, 6000),
        mood: profile.novaMood,
        sources: (data.sources || []).slice(0, 8),
        mediaType: 'none',
        mediaUrl: '',
        mediaName: '',
        mediaMime: '',
        mediaSize: 0,
        deletedByUser: false,
        needsAdminHelp: needsHelp,
        createdAt: serverTimestamp(),
      });

      // Speak Nova's reply aloud in the selected male/female voice when Auto-Voice is ON
      if (autoVoice && data.reply) {
        speakWithGender(data.reply, companionGender, {
          onStart: () => setSpeakingMsgId(novaDocRef.id),
          onEnd: () => setSpeakingMsgId((cur) => (cur === novaDocRef.id ? null : cur)),
          onError: () => setSpeakingMsgId((cur) => (cur === novaDocRef.id ? null : cur)),
        });
      }

      // Automatically generate a consistent character photo / diagram if Nova requested one
      if (data.imagePrompt) {
        void generateNovaPhoto(data.imagePrompt, { silentReply: true });
      }

      // Persist Nova's autonomous self-scheduled reminders (no Admin needed!)
      if (data.reminders && data.reminders.length > 0 && !stop) {
        const remCol = collection(db, `novaReminders/${profile.uid}/items`);
        await Promise.all(
          data.reminders.map((r) =>
            addDoc(remCol, {
              ownerUid: profile.uid,
              message: String(r.message).slice(0, 1000),
              reason: String(r.reason || '').slice(0, 300),
              sendAtMs: r.sendAtMs,
              sent: false,
              createdAt: serverTimestamp(),
            }).catch((err) => console.warn('Could not save reminder:', err))
          )
        );
      }

      const userUpdate: Record<string, unknown> = {
        lastMessagePreview: data.reply!.slice(0, 180),
        lastChatAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      // Merge any new autonomous memories Nova picked up
      if (data.memories && data.memories.length > 0) {
        const existingLines = (profile.novaMemory || '')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        const existingLower = new Set(existingLines.map((l) => l.toLowerCase()));
        for (const fact of data.memories) {
          const clean = fact.trim().slice(0, 220);
          if (clean && !existingLower.has(clean.toLowerCase())) {
            existingLines.push(clean);
            existingLower.add(clean.toLowerCase());
          }
        }
        // Keep newest notes if approaching the 4000-char ceiling
        let merged = existingLines.join('\n');
        while (merged.length > 3950 && existingLines.length > 1) {
          existingLines.shift();
          merged = existingLines.join('\n');
        }
        userUpdate.novaMemory = merged.slice(0, 4000);
      }

      if (needsHelp && data.adminQuestion) {
        try {
          await addDoc(collection(db, 'adminQuestions'), {
            userUid: profile.uid,
            userCode: profile.code,
            userName: profile.displayName,
            userMessage: (text || `[Shared ${media?.mediaType || 'media'}]`).slice(0, 1000),
            question: data.adminQuestion.slice(0, 1000),
            status: 'open',
            adminReply: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          userUpdate.unreadAdminAlerts = increment(1);
        } catch (qErr) {
          console.warn('Could not deliver question to Admin Inbox:', qErr);
        }
      }
      await updateDoc(doc(db, 'users', profile.uid), userUpdate);
    } catch (err) {
      setOptimistic([]);
      const msg = err instanceof Error ? err.message : 'Could not send message.';
      setError(msg.includes('operationType') ? 'Database error while saving message.' : msg);
    } finally {
      window.clearTimeout(watchdog);
      sendingRef.current = false;
      setSending(false);
    }
  };

  const generateNovaPhoto = async (
    scenePrompt: string,
    opts?: { silentReply?: boolean }
  ) => {
    if (generatingImage || profile.blocked || profile.repliesPaused) return;
    setError('');
    setGeneratingImage(true);
    try {
      const res = await fetch('/api/nova/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: scenePrompt.trim(),
          novaName: companionName,
          novaGender: profile.novaGender || 'female',
          mood: profile.novaMood,
          novaAppearance: profile.novaAppearance || '',
          novaRefImageUrl: profile.novaRefImageUrl || '',
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mediaUrl?: string;
        mediaName?: string;
        mediaMime?: string;
        mediaSize?: number;
        characterDescription?: string;
        usedReference?: boolean;
        isDiagram?: boolean;
        needsPaidKey?: boolean;
        error?: string;
      };
      if (!res.ok || !data.mediaUrl) {
        throw new Error(data.error || 'Could not generate image right now.');
      }

      const caption = data.isDiagram
        ? `Yeh raha diagram: ${scenePrompt.slice(0, 120)}`
        : data.usedReference
          ? `${companionName} ki fresh photo 😊`
          : opts?.silentReply
            ? 'Yeh lo meri pehli photo — ab aage bhi yahi face rahega 😊'
            : `${companionName} ki pehli photo — iska look lock kar diya hai!`;

      const safeMediaUrl = data.mediaUrl.slice(0, 500);
      await addDoc(collection(db, `novaChats/${profile.uid}/messages`), {
        ownerUid: profile.uid,
        sender: 'nova',
        text: caption.slice(0, 6000),
        mood: profile.novaMood,
        sources: [],
        mediaType: 'image',
        mediaUrl: safeMediaUrl,
        mediaName: (data.mediaName || 'photo.png').slice(0, 200),
        mediaMime: (data.mediaMime || 'image/png').slice(0, 100),
        mediaSize: data.mediaSize || 0,
        deletedByUser: false,
        needsAdminHelp: false,
        createdAt: serverTimestamp(),
      });

      const updates: Record<string, unknown> = {
        lastMessagePreview: `Photo from ${companionName}`,
        lastChatAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      // Lock the FIRST generated character photo automatically so the face never changes!
      if (!profile.novaRefImageUrl && !data.isDiagram) {
        updates.novaRefImageUrl = safeMediaUrl;
        if (data.characterDescription && !profile.novaAppearance) {
          updates.novaAppearance = data.characterDescription.slice(0, 800);
        }
      }
      await updateDoc(doc(db, 'users', profile.uid), updates);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
    } finally {
      setGeneratingImage(false);
    }
  };

  const applyPhotoAsDpOrLock = async (url: string, mode: 'dp' | 'lock') => {
    try {
      const payload: Record<string, unknown> =
        mode === 'dp'
          ? { novaAvatarUrl: url, novaRefImageUrl: url, updatedAt: serverTimestamp() }
          : { novaRefImageUrl: url, updatedAt: serverTimestamp() };
      await updateDoc(doc(db, 'users', profile.uid), payload);
      setBadgeToast(mode === 'dp' ? 'DP & look updated!' : 'Character look locked!');
      window.setTimeout(() => setBadgeToast(''), 2200);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    }
  };

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    void sendToNova(input);
  };

  const uploadMediaAndSend = async (file: File) => {
    if (file.size > MAX_MEDIA_BYTES) {
      setError('File is too large. Maximum size is 20 MB.');
      return;
    }
    setError('');
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/media/upload', { method: 'POST', body: form });
      const data = (await res.json()) as Partial<PendingMedia> & { error?: string };
      if (!res.ok || !data.mediaUrl || !data.mediaType) {
        throw new Error(data.error || 'Upload failed.');
      }
      const pending: PendingMedia = {
        mediaUrl: data.mediaUrl,
        mediaType: data.mediaType,
        mediaName: data.mediaName || file.name,
        mediaMime: data.mediaMime || file.type,
        mediaSize: data.mediaSize || file.size,
      };
      setUploading(false);
      await sendToNova(input, pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media upload failed.');
      setUploading(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        setRecordSeconds(0);
        if (blob.size > 500) {
          const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
          const voiceFile = new File([blob], `voice-${Date.now()}.${ext}`, { type: mime });
          await uploadMediaAndSend(voiceFile);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission is required to record voice messages.');
    }
  };

  // Soft-delete: hides from user UI, stays visible to Nova memory & Admin Recycle Bin!
  const handleSoftDelete = async (msg: NovaMessage) => {
    if (msg.id.startsWith('temp-')) return;
    const path = `novaChats/${profile.uid}/messages/${msg.id}`;
    try {
      await updateDoc(doc(db, `novaChats/${profile.uid}/messages`, msg.id), {
        deletedByUser: true,
      });
      void logToRecycleBin({
        itemType: 'nova_message',
        originalPath: path,
        parentId: profile.uid,
        ownerUid: profile.uid,
        ownerName: profile.displayName,
        ownerCode: profile.code,
        title: `Nova chat · ${msg.sender === 'user' ? profile.displayName : companionName}`,
        preview: msg.text || (msg.mediaType && msg.mediaType !== 'none' ? `[${msg.mediaType}]` : 'Deleted message'),
        mediaType: msg.mediaType || 'none',
        mediaUrl: msg.mediaUrl || '',
        deletedByUid: profile.uid,
        deletedByName: profile.displayName,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleClearVisible = async () => {
    try {
      await Promise.all(
        realVisible.map(async (m) => {
          await updateDoc(doc(db, `novaChats/${profile.uid}/messages`, m.id), {
            deletedByUser: true,
          });
          void logToRecycleBin({
            itemType: 'nova_message',
            originalPath: `novaChats/${profile.uid}/messages/${m.id}`,
            parentId: profile.uid,
            ownerUid: profile.uid,
            ownerName: profile.displayName,
            ownerCode: profile.code,
            title: `Nova chat · ${m.sender === 'user' ? profile.displayName : companionName}`,
            preview: m.text || (m.mediaType && m.mediaType !== 'none' ? `[${m.mediaType}]` : 'Cleared message'),
            mediaType: m.mediaType || 'none',
            mediaUrl: m.mediaUrl || '',
            deletedByUid: profile.uid,
            deletedByName: profile.displayName,
          });
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `novaChats/${profile.uid}/messages`);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#F7F8FA] dark:bg-[#0B0F19]">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to chats"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSetupModal(true)}
            title="Customize companion & DP"
            className="relative h-10 w-10 shrink-0 rounded-full ring-1 ring-indigo-500/30 transition hover:ring-indigo-400"
          >
            <img
              src={companionAvatar}
              alt={companionName}
              referrerPolicy="no-referrer"
              className="h-full w-full rounded-full bg-indigo-950 object-cover"
            />
            <span
              aria-label="Online"
              className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
            />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {companionName}
            </h2>
            <p className="flex items-center gap-1.5 truncate text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Online
              </span>
              <span className="opacity-40">·</span>
              <span className="truncate">{activeMoodObj.label}</span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {upcomingReminders.length > 0 && (
            <button
              type="button"
              onClick={() => setShowReminders((v) => !v)}
              title="Upcoming scheduled messages"
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-medium text-indigo-800 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200"
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="font-code">{formatRemaining(upcomingReminders[0].sendAtMs)}</span>
            </button>
          )}
          <button
            type="button"
            disabled={uploading || sending || recording || profile.blocked}
            onClick={toggleLiveVoiceTalk}
            title={
              listeningLive
                ? 'Listening… click to stop'
                : `Live voice call with ${companionName}`
            }
            aria-label={listeningLive ? 'Stop live voice call' : 'Live voice call'}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-40 ${
              listeningLive
                ? 'animate-pulse border-emerald-500 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-emerald-700 hover:bg-emerald-50 dark:border-slate-700 dark:bg-slate-800 dark:text-emerald-400 dark:hover:bg-slate-700'
            }`}
          >
            <Phone className="h-4 w-4" />
          </button>
          <details className="relative">
            <summary aria-label="Chat menu" className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full text-xl font-bold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">⋮</summary>
            <div className="absolute right-0 top-11 z-50 w-56 rounded-xl border border-slate-200 bg-white p-1 text-sm text-slate-800 shadow-xl dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
              <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); setShowSetupModal(true); }}>Chat settings and mood</button>
              <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); toggleAutoVoice(); }}>{autoVoice ? 'Turn voice replies off' : 'Turn voice replies on'}</button>
              <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); if (window.confirm("Clear this chat?")) void handleClearVisible(); }}>Clear chat</button>
              <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={(e) => { e.currentTarget.closest('details')?.removeAttribute('open'); void (async () => { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); window.location.reload(); })(); }}>Check for update</button>
              <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => void enablePush().then((m) => window.alert(m)).catch(() => window.alert('Could not turn on notifications.'))}>Turn on notifications</button>
              <button type="button" className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-700" onClick={() => void manageChatLock('nova')}>Chat lock (PIN)</button>
              <p className="px-3 py-1.5 text-xs opacity-60">Version 1.9.3</p>
            </div>
          </details>
        </div>
      </header>
      <RefreshBar onDone={() => endRef.current?.scrollIntoView({ behavior: 'smooth' })} />

      {showReminders && upcomingReminders.length > 0 && (
        <div className="border-b border-indigo-100 bg-indigo-50/70 px-4 py-2.5 dark:border-indigo-950 dark:bg-indigo-950/30">
          <div className="mx-auto max-w-3xl space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-800 dark:text-indigo-200">
              <span>Nova&apos;s scheduled messages ({upcomingReminders.length})</span>
              <button
                type="button"
                onClick={() => setShowReminders(false)}
                className="text-indigo-600 hover:underline dark:text-indigo-300"
              >
                Hide
              </button>
            </div>
            {upcomingReminders.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 text-xs text-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.reason || r.message}</p>
                  <p className="font-code text-[10px] text-slate-500">
                    In {formatRemaining(r.sendAtMs)} · {new Date(r.sendAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    deleteDoc(doc(db, `novaReminders/${profile.uid}/items`, r.id)).catch(() => {})
                  }
                  className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {profile.blocked && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2.5 text-center text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
          This account has been paused by the administrator.
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          {visibleMessages.length === 0 && (
            <div className="my-12 flex flex-col items-center text-center">
              <div className="h-20 w-20 overflow-hidden rounded-3xl bg-indigo-950 shadow-sm">
                <img
                  src={companionAvatar}
                  alt={companionName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <h3 className="mt-5 text-lg font-semibold text-slate-900 dark:text-white">
                Hey {profile.displayName}, I am {companionName}
              </h3>
              <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">
                Active role: <strong>{activeMoodObj.label}</strong>.{' '}
                {profile.novaMood === 'teacher'
                  ? 'Ask coding, Biology, Physics, Math, or share homework photos/voice notes!'
                  : 'Chat in Urdu, Roman Urdu, or English — share photos, videos, voice notes, or ask for a selfie.'}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {(profile.novaMood === 'teacher'
                  ? ['Teach me JavaScript loops', 'Explain DNA in Roman Urdu', 'Solve a math problem']
                  : ['Salam, kya kar rahe ho?', 'Apni ek photo bhejo', '2 hours bad msg karna']
                ).map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => setInput(starter)}
                    className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-600"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {visibleMessages.map((m, idx) => {
            const isUser = m.sender === 'user';
            const isTemp = m.id.startsWith('temp-');
            const isSeenByNova = isUser && !isTemp && idx < lastNovaIdx;
            const isDeliveredToNova = isUser && !isTemp && (isSeenByNova || sending);
            return (
              <div
                key={m.id}
                className={`group flex items-end gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {isUser && !m.id.startsWith('temp-') && (
                  <button
                    type="button"
                    onClick={() => void handleSoftDelete(m)}
                    title="Delete message"
                    aria-label="Delete message"
                    className="mb-1 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 opacity-0 transition hover:bg-slate-200/70 hover:text-red-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-slate-800 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                <div
                  className={`max-w-[84%] overflow-hidden rounded-2xl p-2.5 text-[14.5px] leading-relaxed sm:max-w-[74%] ${
                    isUser
                      ? 'bg-indigo-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                  }`}
                >
                  {m.mediaType === 'image' && m.mediaUrl && (
                    <div className="mb-1.5">
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(m.mediaUrl || null)}
                        className="block overflow-hidden rounded-xl"
                      >
                        <img
                          src={m.mediaUrl}
                          alt={m.mediaName || 'Shared photo'}
                          className="max-h-72 w-full rounded-xl object-cover"
                        />
                      </button>
                      {!isUser && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5">
                          <button
                            type="button"
                            onClick={() => applyPhotoAsDpOrLock(m.mediaUrl!, 'dp')}
                            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            Set as DP
                          </button>
                          <button
                            type="button"
                            onClick={() => applyPhotoAsDpOrLock(m.mediaUrl!, 'lock')}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                          >
                            <Lock className="h-2.5 w-2.5" />
                            <span>{profile.novaRefImageUrl === m.mediaUrl ? 'Look locked' : 'Lock look'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {m.mediaType === 'video' && m.mediaUrl && (
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={m.mediaUrl}
                      className="mb-1.5 max-h-72 w-full rounded-xl bg-black"
                    />
                  )}

                  {m.mediaType === 'audio' && m.mediaUrl && (
                    <div className="mb-1 min-w-[220px] px-1 pt-1">
                      <audio controls preload="metadata" src={m.mediaUrl} className="h-10 w-full" />
                      {Boolean(m.mediaSize) && (
                        <p className={`mt-1 text-[10px] ${isUser ? 'text-indigo-200' : 'text-slate-400'}`}>
                          {formatBytes(m.mediaSize || 0)}
                        </p>
                      )}
                    </div>
                  )}

                  {m.text && (
                    <div className="px-1.5 py-0.5">
                      {isUser ? (
                        <p className="whitespace-pre-wrap break-words">{m.text}</p>
                      ) : (
                        <div className="nova-md break-words">
                          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ pre: CodeBlock }}>{m.text}</ReactMarkdown>
                        </div>
                      )}
                    </div>
                  )}

                  {!isUser && m.sources && m.sources.length > 0 && (
                    <div className="mx-1.5 mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Globe className="h-3 w-3" />
                        Sources:
                      </span>
                      {m.sources.slice(0, 4).map((src, idx) => {
                        const safe = safeExternalUrl(src.url);
                        if (!safe) return null;
                        let host = src.title || safe;
                        try {
                          if (!src.title) host = new URL(safe).hostname.replace(/^www\./, '');
                        } catch {
                          // fallback
                        }
                        return (
                          <a
                            key={`${m.id}-s-${idx}`}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-[180px] items-center gap-1 truncate text-indigo-700 hover:underline dark:text-indigo-300"
                          >
                            <span className="truncate">{host}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        );
                      })}
                    </div>
                  )}

                  <p
                    className={`mt-1 flex items-center justify-end gap-1 px-1.5 text-right text-[10px] tabular-nums ${
                      isUser ? 'text-indigo-200' : 'text-slate-400'
                    }`}
                  >
                    <span>{formatTime(m.createdAt)}</span>
                    {isUser && (
                      isTemp || !m.createdAt ? (
                        <Clock className="h-3 w-3 text-indigo-200/80" aria-label="Sending" />
                      ) : isSeenByNova ? (
                        <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Seen by Nova" />
                      ) : isDeliveredToNova ? (
                        <CheckCheck className="h-3.5 w-3.5 text-indigo-200" aria-label="Delivered to Nova" />
                      ) : (
                        <Check className="h-3.5 w-3.5 text-indigo-200" aria-label="Sent" />
                      )
                    )}
                  </p>
                </div>

                {!isUser && (
                  <div className="mb-1 flex items-center gap-0.5">
                    {m.text && (
                      <button
                        type="button"
                        onClick={() => toggleSpeakMessage(m.id, m.text)}
                        title={
                          speakingMsgId === m.id
                            ? 'Stop voice'
                            : `Listen (${companionGender} voice)`
                        }
                        aria-label={speakingMsgId === m.id ? 'Stop voice' : 'Listen to message'}
                        className={`flex h-8 w-8 items-center justify-center rounded-lg transition hover:bg-slate-200/70 dark:hover:bg-slate-800 ${
                          speakingMsgId === m.id
                            ? 'text-indigo-600 opacity-100 dark:text-indigo-400'
                            : 'text-slate-400 opacity-60 hover:text-indigo-600 group-hover:opacity-100 dark:hover:text-indigo-400'
                        }`}
                      >
                        {speakingMsgId === m.id ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleSoftDelete(m)}
                      title="Delete message"
                      aria-label="Delete message"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 opacity-0 transition hover:bg-slate-200/70 hover:text-red-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-slate-800 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {uploading && (
            <div className="flex justify-end">
              <div className="rounded-2xl bg-indigo-100 px-4 py-2 text-xs font-medium text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                Uploading media…
              </div>
            </div>
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                {companionName} is typing…
              </div>
            </div>
          )}

          {generatingImage && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-200">
                <ImagePlus className="h-3.5 w-3.5 animate-pulse" />
                <span>{companionName} is creating a photo…</span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* Sleek compact WhatsApp-style mobile composer */}
      <DeepSearchToggle />
      <form
        onSubmit={handleSend}
        className="relative shrink-0 border-t border-slate-200 bg-white px-2.5 py-2 pb-safe dark:border-slate-800 dark:bg-slate-900 sm:px-4 sm:py-2.5"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*,audio/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void uploadMediaAndSend(file);
          }}
        />

        {/* Compact Attach / AI Photo / Call floating popover */}
        {showAttachMenu && (
          <>
            <div
              className="fixed inset-0 z-10"
              onClick={() => setShowAttachMenu(false)}
            />
            <div className="absolute bottom-[calc(100%+8px)] left-3 z-20 flex w-56 flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu(false);
                  fileInputRef.current?.click();
                }}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-700/70"
              >
                <Paperclip className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>Photo / Video / File</span>
              </button>
              <button
                type="button"
                disabled={generatingImage}
                onClick={() => {
                  setShowAttachMenu(false);
                  void generateNovaPhoto(
                    input.trim() ||
                      (profile.novaMood === 'teacher'
                        ? 'friendly portrait smiling at a study desk with books and laptop'
                        : 'warm smiling candid selfie in soft daylight')
                  );
                }}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-800 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-100 dark:hover:bg-slate-700/70"
              >
                <ImagePlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>{generatingImage ? 'Creating photo…' : `AI Photo (${companionName})`}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu(false);
                  toggleLiveVoiceTalk();
                }}
                className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-700/70"
              >
                <Phone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>{listeningLive ? 'Stop Voice Call' : 'Live Voice Call'}</span>
              </button>
              {realVisible.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu(false);
                    void handleClearVisible();
                  }}
                  className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50 sm:hidden"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Clear visible chat</span>
                </button>
              )}
            </div>
          </>
        )}

        <div className="mx-auto flex max-w-3xl items-end gap-2">
          {recording ? (
            <div className="flex h-[42px] flex-1 items-center justify-between rounded-full border border-red-200 bg-red-50 px-4 dark:border-red-900/60 dark:bg-red-950/50">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
                <span>Recording</span>
                <span className="font-code">{recordSeconds}s</span>
              </div>
              <button
                type="button"
                onClick={toggleRecording}
                className="inline-flex h-7 items-center gap-1 rounded-full bg-red-600 px-3 text-[11px] font-semibold text-white hover:bg-red-700"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Send</span>
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={uploading || sending || profile.blocked}
                onClick={() => setShowAttachMenu((v) => !v)}
                title="Attach media, AI photo, or call"
                aria-label="More options"
                className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border transition disabled:opacity-40 ${
                  showAttachMenu
                    ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                {showAttachMenu ? <X className="h-4 w-4" /> : <Plus className="h-5 w-5" />}
              </button>

              <textarea
                rows={1}
                placeholder={profile.blocked ? 'Account paused' : `Message ${companionName}…`}
                disabled={profile.blocked}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onFocus={() => {
                  window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 180);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                className="max-h-28 min-h-[42px] flex-1 resize-none rounded-3xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-base leading-snug text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800 sm:text-sm"
              />

              {input.trim() ? (
                <button
                  type="submit"
                  disabled={sending || uploading || profile.blocked}
                  aria-label="Send message to Nova"
                  className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-indigo-700 text-white transition hover:bg-indigo-800 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={uploading || sending || profile.blocked}
                  onClick={toggleRecording}
                  title="Record voice note"
                  aria-label="Record voice note"
                  className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-indigo-700 text-white transition hover:bg-indigo-800 disabled:opacity-40"
                >
                  <Mic className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </form>

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <button
            type="button"
            aria-label="Close preview"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full preview"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88dvh] max-w-[92vw] rounded-xl object-contain"
          />
        </div>
      )}

      {/* Full Companion Setup Modal (Name, Gender, DP, Role, Locked Look) */}
      {showSetupModal && (
        <NovaSetupModal
          profile={profile}
          onClose={() => setShowSetupModal(false)}
        />
      )}

      {badgeToast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-indigo-600">
          {badgeToast}
        </div>
      )}
    </div>
  );
};
