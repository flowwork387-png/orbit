import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  Lock,
  RotateCcw,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_APPEARANCE_BY_GENDER,
  getCompanionAvatar,
  getCompanionName,
  MAX_MEDIA_BYTES,
  MOOD_OPTIONS,
} from '../lib/constants';
import type { CompanionGender, NovaMood, UserGender, UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  isOnboarding?: boolean;
  onClose?: () => void;
  onSaved?: () => void;
}

export const NovaSetupModal: React.FC<Props> = ({
  profile,
  isOnboarding = false,
  onClose,
  onSaved,
}) => {
  const [userGender, setUserGender] = useState<UserGender>(profile.userGender || '');
  const [mood, setMood] = useState<NovaMood>(profile.novaMood || 'friend');
  const [novaGender, setNovaGender] = useState<CompanionGender>(profile.novaGender || 'female');
  const [novaName, setNovaName] = useState(getCompanionName(profile));
  const [novaAvatarUrl, setNovaAvatarUrl] = useState(profile.novaAvatarUrl || '');
  const [novaRefImageUrl, setNovaRefImageUrl] = useState(profile.novaRefImageUrl || '');
  const [novaAppearance, setNovaAppearance] = useState(profile.novaAppearance || '');
  const [customMoodNote, setCustomMoodNote] = useState(profile.customMoodNote || '');

  const [uploadingDp, setUploadingDp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dpInputRef = useRef<HTMLInputElement>(null);

  const handleSelectRole = (nextMood: NovaMood) => {
    setMood(nextMood);
    const meta = MOOD_OPTIONS.find((m) => m.id === nextMood);
    if (meta?.suggestedGender) {
      setNovaGender(meta.suggestedGender);
    }
    if (isOnboarding && meta?.suggestedName && (!novaName.trim() || novaName === 'Nova')) {
      setNovaName(meta.suggestedName);
    }
  };

  const handleSelectUserGender = (g: UserGender) => {
    setUserGender(g);
    if (isOnboarding) {
      if (g === 'male' && (mood === 'friend' || mood === 'boyfriend' || mood === 'husband')) {
        setMood('girlfriend');
        setNovaGender('female');
        if (!novaName.trim() || novaName === 'Nova') setNovaName('Zara');
      } else if (g === 'female' && (mood === 'friend' || mood === 'girlfriend' || mood === 'wife')) {
        setMood('boyfriend');
        setNovaGender('male');
        if (!novaName.trim() || novaName === 'Nova') setNovaName('Hamza');
      }
    }
  };

  const handleUploadNovaDp = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Please pick a photo (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setError('Image is too large. Max 20 MB.');
      return;
    }
    setError('');
    setUploadingDp(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/media/upload', { method: 'POST', body: form });
      const data = (await res.json()) as { mediaUrl?: string; error?: string };
      if (!res.ok || !data.mediaUrl) {
        throw new Error(data.error || 'Could not upload DP.');
      }
      setNovaAvatarUrl(data.mediaUrl);
      // Lock the uploaded DP as reference face too so generated images stay consistent
      setNovaRefImageUrl(data.mediaUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingDp(false);
      if (dpInputRef.current) dpInputRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const cleanName = (novaName.trim() || 'Nova').slice(0, 32);
      const cleanAppearance = (
        novaAppearance.trim() || DEFAULT_APPEARANCE_BY_GENDER[novaGender]
      ).slice(0, 800);

      await updateDoc(doc(db, 'users', profile.uid), {
        userGender,
        onboardingComplete: true,
        novaMood: mood,
        novaGender,
        novaName: cleanName,
        novaAvatarUrl: novaAvatarUrl.slice(0, 500),
        novaRefImageUrl: novaRefImageUrl.slice(0, 500),
        novaAppearance: cleanAppearance,
        customMoodNote: customMoodNote.trim().slice(0, 300),
        updatedAt: serverTimestamp(),
      });
      onSaved?.();
      onClose?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
      setError('Could not save settings. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const previewAvatar = novaAvatarUrl || getCompanionAvatar(profile);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <form
        onSubmit={handleSave}
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {isOnboarding ? 'Set up your Orbit Companion' : 'Companion & Character Setup'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isOnboarding
                ? 'Choose your profile and build your ideal GF, BF, friend, or teacher.'
                : 'Change name, DP, gender, personality, or locked look anytime.'}
            </p>
          </div>
          {!isOnboarding && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close setup"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* 1. User gender */}
          <div>
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              I am
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'male', label: 'Male' },
                  { id: 'female', label: 'Female' },
                  { id: 'other', label: 'Other' },
                ] as Array<{ id: UserGender; label: string }>
              ).map((opt) => {
                const active = userGender === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectUserGender(opt.id)}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition ${
                      active
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    <User className="h-3.5 w-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Companion DP, Name & Gender */}
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:flex-row sm:items-center">
            <div className="relative mx-auto shrink-0 sm:mx-0">
              <div className="h-20 w-20 overflow-hidden rounded-2xl bg-indigo-950 ring-2 ring-indigo-500/30">
                <img
                  src={previewAvatar}
                  alt={novaName || 'Nova'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <input
                ref={dpInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadNovaDp(file);
                }}
              />
              <button
                type="button"
                disabled={uploadingDp}
                onClick={() => dpInputRef.current?.click()}
                title="Change companion DP & lock look"
                className="absolute -bottom-2 -right-2 flex h-8 w-8 items-center justify-center rounded-full bg-indigo-700 text-white shadow-md transition hover:bg-indigo-800 disabled:opacity-60"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5">
              <div>
                <label
                  htmlFor="nova-name-input"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Companion name
                </label>
                <input
                  id="nova-name-input"
                  type="text"
                  maxLength={32}
                  placeholder="e.g. Nova, Zara, Hamza, Prof. Ali"
                  value={novaName}
                  onChange={(e) => setNovaName(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                />
              </div>

              <div className="flex items-center gap-2">
                {(
                  [
                    { id: 'female', label: 'Female' },
                    { id: 'male', label: 'Male' },
                    { id: 'neutral', label: 'Neutral' },
                  ] as Array<{ id: CompanionGender; label: string }>
                ).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setNovaGender(g.id)}
                    className={`min-h-[34px] flex-1 rounded-lg border text-xs font-medium transition ${
                      novaGender === g.id
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
              {uploadingDp && (
                <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                  Uploading DP…
                </p>
              )}
            </div>
          </div>

          {/* 3. Relationship / Role picker */}
          <div>
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Choose personality / role
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {MOOD_OPTIONS.map((m) => {
                const active = mood === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectRole(m.id)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-100'
                        : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-xs font-semibold">{m.label}</p>
                      {active && <Check className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />}
                    </div>
                    <p className="mt-0.5 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
                      {m.tagline}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Locked Character Look (for consistent generated images) */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Consistent character face &amp; look</span>
              </div>
              {novaRefImageUrl && (
                <button
                  type="button"
                  onClick={() => setNovaRefImageUrl('')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset look</span>
                </button>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {novaRefImageUrl
                ? 'Reference photo is locked. Every future generated photo keeps this exact face until you reset or change it.'
                : 'Upload a DP above or ask for a first photo in chat — it auto-locks so every next photo matches the same person.'}
            </p>
            {novaRefImageUrl && (
              <div className="flex items-center gap-2.5">
                <img
                  src={novaRefImageUrl}
                  alt="Locked character reference"
                  className="h-12 w-12 rounded-xl object-cover ring-2 ring-emerald-500/40"
                />
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  Locked reference active
                </span>
              </div>
            )}
            <textarea
              rows={2}
              maxLength={800}
              placeholder="Optional look note (e.g., long black wavy hair, brown eyes, cute smile, casual pastel hoodie, Pakistani early-20s vibe)"
              value={novaAppearance}
              onChange={(e) => setNovaAppearance(e.target.value)}
              className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
            />
          </div>

          {/* 5. Custom vibe / subject instructions */}
          <div>
            <label
              htmlFor="custom-personality-note"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Custom personality / vibe note (optional)
            </label>
            <textarea
              id="custom-personality-note"
              rows={2}
              maxLength={300}
              placeholder={
                mood === 'teacher'
                  ? 'e.g. Teach me Python, React & Biology in simple Roman Urdu with examples'
                  : 'e.g. Talk sweetly in Roman Urdu, call me jaan/dost, care about my day…'
              }
              value={customMoodNote}
              onChange={(e) => setCustomMoodNote(e.target.value)}
              className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5 pb-safe dark:border-slate-800">
          {!isOnboarding && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving || uploadingDp}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-700 px-6 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60 sm:flex-initial"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {saving
                ? 'Saving…'
                : isOnboarding
                  ? `Start chatting with ${novaName.trim() || 'Nova'}`
                  : 'Save companion'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
