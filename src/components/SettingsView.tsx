import { ReplySetup } from '../nx';
import React, { useRef, useState } from 'react';
import { Bell, Camera, Check, Copy, KeyRound, LogOut, Moon, Sparkles, Sun } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  getCompanionAvatar,
  getCompanionName,
  MAX_MEDIA_BYTES,
  MOOD_OPTIONS,
} from '../lib/constants';
import { PWAInstallButton } from './PWAInstallButton';
import { NovaSetupModal } from './NovaSetupModal';
import type { UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  dark: boolean;
  onToggleTheme: () => void;
  notificationPermission: NotificationPermission;
  notificationsSupported: boolean;
  onEnableNotifications: () => Promise<NotificationPermission>;
  onTestNotification: () => void;
  onSignOut: () => Promise<void>;
}

export const SettingsView: React.FC<Props> = ({
  profile,
  dark,
  onToggleTheme,
  notificationPermission,
  notificationsSupported,
  onEnableNotifications,
  onTestNotification,
  onSignOut,
}) => {
  const [name, setName] = useState(profile.displayName);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [nameErr, setNameErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [uploadingDp, setUploadingDp] = useState(false);
  const [dpErr, setDpErr] = useState('');
  const [showCompanionSetup, setShowCompanionSetup] = useState(false);
  const dpFileRef = useRef<HTMLInputElement>(null);

  // Optional username & password setup after Google verification
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [credBusy, setCredBusy] = useState(false);
  const [credMsg, setCredMsg] = useState('');
  const [credErr, setCredErr] = useState('');

  const handleUploadMyDp = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setDpErr('Please pick a photo (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setDpErr('Image is too large. Max 20 MB.');
      return;
    }
    setDpErr('');
    setUploadingDp(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/media/upload', { method: 'POST', body: form });
      const data = (await res.json()) as { mediaUrl?: string; error?: string };
      if (!res.ok || !data.mediaUrl) {
        throw new Error(data.error || 'Could not upload DP.');
      }
      await updateDoc(doc(db, 'users', profile.uid), {
        photoURL: data.mediaUrl,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'userDirectory', profile.code), {
        photoURL: data.mediaUrl,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setDpErr(err instanceof Error ? err.message : 'DP upload failed.');
    } finally {
      setUploadingDp(false);
      if (dpFileRef.current) dpFileRef.current.value = '';
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(profile.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim().slice(0, 40);
    if (!cleaned) return;
    setSaving(true);
    setSaved(false);
    setNameErr('');
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        displayName: cleaned,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'userDirectory', profile.code), {
        displayName: cleaned,
        updatedAt: serverTimestamp(),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setNameErr(err instanceof Error ? err.message : 'Could not save display name.');
      console.error('Save name error:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredErr('');
    setCredMsg('');
    if (!username.trim() || password.length < 6) {
      setCredErr('Enter a username (3+ chars) and password (6+ chars).');
      return;
    }
    setCredBusy(true);
    try {
      const res = await fetch('/api/auth/set-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: profile.uid,
          email: profile.email,
          username: username.trim().toLowerCase(),
          password,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; username?: string; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not save credentials.');
      }
      setCredMsg(`Saved! You can now sign in with username "${data.username}".`);
      setPassword('');
    } catch (err) {
      setCredErr(err instanceof Error ? err.message : 'Could not save credentials.');
    } finally {
      setCredBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F7F8FA] p-5 dark:bg-[#0B0F19] sm:p-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Settings
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage your Orbit profile, login details, notifications, and app installation.
          </p>
        </div>

        {/* Shareable code */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Your searchable Orbit code
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <span className="font-code text-2xl font-semibold tracking-tight text-indigo-700 dark:text-indigo-300">
              {profile.code}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs font-medium text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy code'}</span>
            </button>
          </div>
        </section>

        {/* Profile DP & display name */}
        <form
          onSubmit={handleSaveName}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative">
              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-base font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                {profile.photoURL ? (
                  <img
                    src={profile.photoURL}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  profile.displayName.slice(0, 2).toUpperCase()
                )}
              </div>
              <input
                ref={dpFileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadMyDp(file);
                }}
              />
              <button
                type="button"
                disabled={uploadingDp}
                onClick={() => dpFileRef.current?.click()}
                title="Change my DP"
                className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-indigo-700 text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Your profile photo &amp; name
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {uploadingDp ? 'Uploading DP…' : 'Tap the camera icon to change your DP anytime.'}
              </p>
              {dpErr && <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{dpErr}</p>}
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="profile-name"
              type="text"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
            />
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] rounded-xl bg-indigo-700 px-5 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
            >
              {saving ? 'Saving…' : saved ? 'Saved' : 'Save name'}
            </button>
          </div>
          {nameErr && <p className="text-xs font-medium text-red-600 dark:text-red-400">{nameErr}</p>}
        </form>

        {/* Companion Customization (GF/BF/Friend/Teacher + DP + Character Lock) */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3.5">
            <img
              src={getCompanionAvatar(profile)}
              alt={getCompanionName(profile)}
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-2xl object-cover ring-1 ring-indigo-500/30"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {getCompanionName(profile)} ·{' '}
                {(MOOD_OPTIONS.find((m) => m.id === profile.novaMood) || MOOD_OPTIONS[0]).label}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Change companion DP, gender, role, or locked look.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowCompanionSetup(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-indigo-700 px-4 text-xs font-medium text-white transition hover:bg-indigo-800"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Customize</span>
          </button>
        </section>

        {/* Set Username & Password (normal login) */}
        <form
          onSubmit={handleSaveCredentials}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-medium text-slate-900 dark:text-white">
              Username &amp; password login
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Save a username and password so you can sign in normally after your Google verification.
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              autoComplete="username"
              placeholder="Choose username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Password (min 6 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none focus:border-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          {credErr && <p className="text-xs font-medium text-red-600 dark:text-red-400">{credErr}</p>}
          {credMsg && <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{credMsg}</p>}
          <button
            type="submit"
            disabled={credBusy}
            className="min-h-[42px] rounded-xl bg-slate-900 px-5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-indigo-700 dark:hover:bg-indigo-800"
          >
            {credBusy ? 'Saving…' : 'Save login details'}
          </button>
        </form>

        {/* Notifications & appearance */}
        <section className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex items-start gap-3">
              <Bell className="mt-0.5 h-5 w-5 text-slate-600 dark:text-slate-300" />
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Notifications</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {!notificationsSupported
                    ? 'Not supported in this browser'
                    : notificationPermission === 'granted'
                      ? 'Enabled for new chats and Nova replies'
                      : notificationPermission === 'denied'
                        ? 'Blocked in browser settings'
                        : 'Allow alerts when messages arrive'}
                </p>
              </div>
            </div>
            {notificationsSupported && notificationPermission === 'granted' ? (
              <button
                type="button"
                onClick={onTestNotification}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Send test alert
              </button>
            ) : notificationsSupported && notificationPermission === 'default' ? (
              <button
                type="button"
                onClick={onEnableNotifications}
                className="min-h-[40px] rounded-xl bg-indigo-700 px-4 text-xs font-medium text-white hover:bg-indigo-800"
              >
                Enable alerts
              </button>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3 p-5">
            <div className="flex items-center gap-3">
              {dark ? <Moon className="h-5 w-5 text-slate-300" /> : <Sun className="h-5 w-5 text-slate-600" />}
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Appearance</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {dark ? 'Dark mode' : 'Light mode'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Switch to {dark ? 'light' : 'dark'}
            </button>
          </div>
        </section>

        <ReplySetup />

        {/* PWA Install */}
        <PWAInstallButton />

        {/* Sign out */}
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-medium text-red-700 transition hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign out</span>
        </button>

        <p className="pt-2 text-center text-xs text-slate-400 dark:text-slate-500">
          Orbit &amp; Nova · Developed by Nexora Developer
        </p>
      </div>

      {showCompanionSetup && (
        <NovaSetupModal
          profile={profile}
          onClose={() => setShowCompanionSetup(false)}
        />
      )}
    </div>
  );
};
