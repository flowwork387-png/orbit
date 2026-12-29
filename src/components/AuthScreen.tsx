import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, Moon, ShieldCheck, Sun, User } from 'lucide-react';
import { NOVA_AVATAR_URL } from '../lib/constants';
import { PWAInstallButton } from './PWAInstallButton';
import { StatusLights } from './StatusLights';

interface AuthScreenProps {
  dark: boolean;
  onToggleTheme: () => void;
  onGoogleSignIn: () => Promise<void>;
  onCredentialLogin: (username: string, password: string) => Promise<void>;
  onCredentialSignup: (displayName: string, username: string, password: string) => Promise<string>;
  firebaseOk: boolean | null;
  apiOk: boolean | null;
  apiLabel?: string;
  onRefreshStatus?: () => void;
  error: string;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  dark,
  onToggleTheme,
  onGoogleSignIn,
  onCredentialLogin,
  onCredentialSignup,
  firebaseOk,
  apiOk,
  apiLabel,
  onRefreshStatus,
  error,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localInfo, setLocalInfo] = useState('');

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    setLocalError('');
    setLocalInfo('');
  };

  const handleGoogle = async () => {
    setLocalError('');
    setLocalInfo('');
    setBusy(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setLocalInfo('');
    if (!username.trim() || !password) {
      setLocalError('Enter your username and password.');
      return;
    }
    setBusy(true);
    try {
      await onCredentialLogin(username.trim(), password);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Invalid username or password.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    setLocalInfo('');
    if (displayName.trim().length < 2) {
      setLocalError('Enter your name (at least 2 characters).');
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,28}$/.test(username.trim())) {
      setLocalError('Username must be 3–28 letters, numbers, dots, or underscores.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const msg = await onCredentialSignup(displayName.trim(), username.trim(), password);
      setLocalInfo(msg);
      setConfirmPassword('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const shownError = localError || error;

  return (
    <div className="min-h-dvh bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B0F19] dark:text-slate-100">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5">
        <span className="whitespace-nowrap text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Orbit
        </span>
        <div className="flex items-center gap-2.5">
          <StatusLights
            firebaseOk={firebaseOk}
            apiOk={apiOk}
            apiLabel={apiLabel}
            onRefresh={onRefreshStatus}
          />
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl items-stretch gap-8 px-6 pb-12 pt-4 lg:grid-cols-12 lg:pt-10">
        {/* Left brand showcase */}
        <section className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-[#181B2E] p-8 text-white dark:border-slate-800 lg:col-span-7 lg:p-12">
          <div>
            <p className="text-xs font-medium tracking-wide text-indigo-200">
              Private Messaging · Nova AI Companion
            </p>
            <h1 className="mt-4 max-w-xl text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
              Connect by Orbit code, talk freely with Nova.
            </h1>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-slate-300">
              Sign in to get your unique searchable code for private photo, video, and voice chats—plus a warm, human-like companion who remembers your vibe and follows up right on time.
            </p>
          </div>

          <div className="mt-10 flex flex-col gap-6 sm:flex-row sm:items-center">
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-indigo-950/80 ring-1 ring-white/15">
              <img
                src={NOVA_AVATAR_URL}
                alt="Nova companion visual"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="grid flex-1 gap-3 text-sm text-slate-200 sm:grid-cols-2">
              <div className="border-t border-white/10 pt-3">
                <p className="font-medium text-white">Searchable codes</p>
                <p className="mt-1 text-xs text-slate-300">Share your ORB code to chat with photos, video, and voice notes.</p>
              </div>
              <div className="border-t border-white/10 pt-3">
                <p className="font-medium text-white">Adaptive moods</p>
                <p className="mt-1 text-xs text-slate-300">Friend, bestie, wife, husband, mentor, or custom bond.</p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Sign in / Sign up card */}
        <section className="flex flex-col justify-center rounded-3xl border border-slate-200 bg-white p-7 dark:border-slate-800 dark:bg-slate-900 sm:p-9 lg:col-span-5">
          {/* Clean mode switcher */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
                mode === 'signin'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
                mode === 'signup'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Sign up
            </button>
          </div>

          <h2 className="mt-5 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {mode === 'signin' ? 'Sign in to Orbit' : 'Create your Orbit account'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {mode === 'signin'
              ? 'Use your username and password (admin logs in directly without email), or continue with Google.'
              : 'Pick a username and password, or create your account directly with Google.'}
          </p>

          {mode === 'signin' ? (
            <form onSubmit={handleLogin} className="mt-5 space-y-3.5">
              <div>
                <label htmlFor="orbit-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Username
                </label>
                <div className="relative mt-1.5">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="orbit-username"
                    type="text"
                    autoComplete="username"
                    placeholder="Enter username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="orbit-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="orbit-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
              >
                <span>{busy ? 'Signing in…' : 'Sign in'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignup} className="mt-5 space-y-3">
              <div>
                <label htmlFor="orbit-signup-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Full name
                </label>
                <div className="relative mt-1">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="orbit-signup-name"
                    type="text"
                    autoComplete="name"
                    placeholder="Your display name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="orbit-signup-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Username
                </label>
                <div className="relative mt-1">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="orbit-signup-username"
                    type="text"
                    autoComplete="username"
                    placeholder="Choose a username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="orbit-signup-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="orbit-signup-password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="6+ characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="orbit-signup-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Confirm
                  </label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="orbit-signup-confirm"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Repeat password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500 dark:focus:bg-slate-800"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
              >
                <span>{busy ? 'Creating account…' : 'Create account'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span className="text-[11px] font-medium text-slate-400">or</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-5 text-sm font-medium text-slate-900 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
          >
            <span>Continue with Google</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          {localInfo && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{localInfo}</span>
            </div>
          )}

          {shownError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              {shownError}
            </div>
          )}

          <div className="mt-5 flex items-start gap-2.5 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <p>
              {mode === 'signin'
                ? 'New here? Switch to Sign up or click Continue with Google. Admin accounts sign in directly with username & password.'
                : 'Already have a Google account? Just click Continue with Google to jump straight in.'}
            </p>
          </div>

          <div className="mt-4">
            <PWAInstallButton />
          </div>
          <p className="mt-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
            Developed by Nexora Developer
          </p>
        </section>
      </main>
    </div>
  );
};
