import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Mic,
  Paperclip,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatBytes, formatTime, MAX_MEDIA_BYTES } from '../lib/constants';
import type { DirectChat, DirectMessage, UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  chat: DirectChat;
  messages: DirectMessage[];
  onBack?: () => void;
}

export const DirectChatView: React.FC<Props> = ({
  profile,
  chat,
  messages,
  onBack,
}) => {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);

  const otherUid = chat.participants.find((id) => id !== profile.uid) || '';
  const otherName = chat.participantNames[otherUid] || 'Orbit User';
  const otherCode = chat.participantCodes[otherUid] || '';
  const otherPhoto = chat.participantPhotos[otherUid] || '';

  const visibleMessages = messages.filter((m) => !m.deletedBy?.includes(profile.uid));

  const markedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length]);

  // Mark incoming messages as delivered and seen when this chat is open & visible
  useEffect(() => {
    const markReceipts = () => {
      if (document.hidden) return;
      for (const m of messages) {
        if (m.senderId === profile.uid) continue;
        const alreadyDelivered = m.deliveredTo?.includes(profile.uid);
        const alreadySeen = m.seenBy?.includes(profile.uid);
        if (alreadyDelivered && alreadySeen) continue;
        if (markedIdsRef.current.has(m.id)) continue;
        markedIdsRef.current.add(m.id);
        updateDoc(doc(db, `directChats/${chat.id}/messages`, m.id), {
          deliveredTo: arrayUnion(profile.uid),
          seenBy: arrayUnion(profile.uid),
        }).catch(() => {
          markedIdsRef.current.delete(m.id);
        });
      }
    };
    markReceipts();
    document.addEventListener('visibilitychange', markReceipts);
    return () => document.removeEventListener('visibilitychange', markReceipts);
  }, [messages, chat.id, profile.uid]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const sendMessageRecord = async (payload: {
    text: string;
    mediaType: 'none' | 'image' | 'video' | 'audio';
    mediaUrl: string;
    mediaName: string;
    mediaMime: string;
    mediaSize: number;
  }) => {
    const colPath = `directChats/${chat.id}/messages`;
    try {
      await addDoc(collection(db, colPath), {
        senderId: profile.uid,
        senderCode: profile.code,
        senderName: profile.displayName,
        text: payload.text.slice(0, 2000),
        mediaType: payload.mediaType,
        mediaUrl: payload.mediaUrl,
        mediaName: payload.mediaName.slice(0, 200),
        mediaMime: payload.mediaMime.slice(0, 100),
        mediaSize: payload.mediaSize,
        deletedBy: [],
        deliveredTo: [],
        seenBy: [],
        createdAt: serverTimestamp(),
      });

      const preview =
        payload.mediaType === 'image'
          ? 'Photo'
          : payload.mediaType === 'video'
            ? 'Video'
            : payload.mediaType === 'audio'
              ? 'Voice message'
              : payload.text;

      await updateDoc(doc(db, 'directChats', chat.id), {
        lastMessageText: preview.slice(0, 200),
        lastMessageSenderId: profile.uid,
        lastMessageType: payload.mediaType === 'none' ? 'text' : payload.mediaType,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, colPath);
    }
  };

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || sendingRef.current || sending || profile.blocked) return;
    sendingRef.current = true;
    setInput('');
    setError('');
    setSending(true);
    try {
      await sendMessageRecord({
        text,
        mediaType: 'none',
        mediaUrl: '',
        mediaName: '',
        mediaMime: '',
        mediaSize: 0,
      });
    } catch {
      setError('Could not send message.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const uploadMediaFile = async (file: File) => {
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
      const data = (await res.json()) as {
        mediaUrl?: string;
        mediaType?: 'image' | 'video' | 'audio';
        mediaName?: string;
        mediaMime?: string;
        mediaSize?: number;
        error?: string;
      };
      if (!res.ok || !data.mediaUrl || !data.mediaType) {
        throw new Error(data.error || 'Upload failed.');
      }
      await sendMessageRecord({
        text: '',
        mediaType: data.mediaType,
        mediaUrl: data.mediaUrl,
        mediaName: data.mediaName || file.name,
        mediaMime: data.mediaMime || file.type,
        mediaSize: data.mediaSize || file.size,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setUploading(false);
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
          await uploadMediaFile(voiceFile);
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

  const handleDeleteForMe = async (msgId: string) => {
    const msgPath = `directChats/${chat.id}/messages/${msgId}`;
    try {
      await updateDoc(doc(db, `directChats/${chat.id}/messages`, msgId), {
        deletedBy: arrayUnion(profile.uid),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, msgPath);
    }
  };

  return (
    <div className="flex h-full flex-col bg-[#F7F8FA] dark:bg-[#0B0F19]">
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
          <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-sm font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {otherPhoto ? (
              <img src={otherPhoto} alt={otherName} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            ) : (
              otherName.slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {otherName}
            </h2>
            <p className="font-code truncate text-[11px] text-slate-500 dark:text-slate-400">
              {otherCode}
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          {visibleMessages.length === 0 && (
            <p className="my-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Say hello to {otherName} or share a photo, video, or voice message.
            </p>
          )}

          {visibleMessages.map((m) => {
            const mine = m.senderId === profile.uid;
            return (
              <div
                key={m.id}
                className={`group flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
              >
                {mine && (
                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(m.id)}
                    title="Delete for me"
                    aria-label="Delete message for me"
                    className="mb-1 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 opacity-0 transition hover:bg-slate-200/70 hover:text-red-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                <div
                  className={`max-w-[84%] overflow-hidden rounded-2xl p-2.5 text-[14.5px] sm:max-w-[72%] ${
                    mine
                      ? 'bg-indigo-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                  }`}
                >
                  {m.mediaType === 'image' && m.mediaUrl && (
                    <button
                      type="button"
                      onClick={() => setLightboxUrl(m.mediaUrl)}
                      className="block overflow-hidden rounded-xl"
                    >
                      <img
                        src={m.mediaUrl}
                        alt={m.mediaName || 'Shared photo'}
                        className="max-h-72 w-full rounded-xl object-cover"
                      />
                    </button>
                  )}

                  {m.mediaType === 'video' && m.mediaUrl && (
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={m.mediaUrl}
                      className="max-h-72 w-full rounded-xl bg-black"
                    />
                  )}

                  {m.mediaType === 'audio' && m.mediaUrl && (
                    <div className="min-w-[220px] px-1 pt-1">
                      <audio controls preload="metadata" src={m.mediaUrl} className="h-10 w-full" />
                      {m.mediaSize > 0 && (
                        <p className={`mt-1 text-[10px] ${mine ? 'text-indigo-200' : 'text-slate-400'}`}>
                          {formatBytes(m.mediaSize)}
                        </p>
                      )}
                    </div>
                  )}

                  {m.text && (
                    <p className="whitespace-pre-wrap break-words px-1.5 py-0.5 leading-relaxed">
                      {m.text}
                    </p>
                  )}

                  <p className={`mt-1 flex items-center justify-end gap-1 px-1 text-right text-[10px] tabular-nums ${mine ? 'text-indigo-200' : 'text-slate-400'}`}>
                    <span>{formatTime(m.createdAt)}</span>
                    {mine && (
                      !m.createdAt ? (
                        <Clock className="h-3 w-3 text-indigo-200/80" aria-label="Sending" />
                      ) : m.seenBy?.includes(otherUid) ? (
                        <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Seen" />
                      ) : m.deliveredTo?.includes(otherUid) ? (
                        <CheckCheck className="h-3.5 w-3.5 text-indigo-200" aria-label="Delivered" />
                      ) : (
                        <Check className="h-3.5 w-3.5 text-indigo-200" aria-label="Sent" />
                      )
                    )}
                  </p>
                </div>

                {!mine && (
                  <button
                    type="button"
                    onClick={() => handleDeleteForMe(m.id)}
                    title="Delete for me"
                    aria-label="Delete message for me"
                    className="mb-1 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 opacity-0 transition hover:bg-slate-200/70 hover:text-red-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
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

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* Rich media composer (photos, videos, audio voice notes) */}
      <form
        onSubmit={handleSendText}
        className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 pb-safe dark:border-slate-800 dark:bg-slate-900"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*,audio/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) uploadMediaFile(file);
          }}
        />
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <button
            type="button"
            disabled={uploading || recording || profile.blocked}
            onClick={() => fileInputRef.current?.click()}
            title="Attach photo, video, or audio"
            aria-label="Attach photo, video, or audio"
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={uploading || profile.blocked}
            onClick={toggleRecording}
            title={recording ? 'Stop & send voice note' : 'Record voice note'}
            aria-label={recording ? 'Stop recording' : 'Record voice note'}
            className={`flex h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-2xl px-3.5 text-xs font-medium transition disabled:opacity-40 ${
              recording
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {recording ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                <span className="font-code">{recordSeconds}s</span>
              </>
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>

          <textarea
            rows={1}
            placeholder={recording ? 'Recording voice note…' : 'Message…'}
            disabled={profile.blocked || recording}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendText();
              }
            }}
            className="max-h-32 min-h-[46px] flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
          />

          <button
            type="submit"
            disabled={!input.trim() || sending || recording || profile.blocked}
            aria-label="Send message"
            className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-2xl bg-indigo-700 text-white transition hover:bg-indigo-800 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>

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
    </div>
  );
};
