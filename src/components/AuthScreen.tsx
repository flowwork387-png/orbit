import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  Moon,
  MoreVertical,
  Share,
  ShieldCheck,
  Smartphone,
  Sun,
  User,
} from 'lucide-react';
import { NOVA_AVATAR_URL } from '../lib/constants';
import { usePWAInstall } from '../hooks/usePWAInstall';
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
  const { isInstallable, isInstalled, isIOS, isMobile, install } = usePWAInstall();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [localError, setLocalError] = useState('');
  const [localInfo, setLocalInfo] = useState('');

  // On mobile browsers (NOT installed standalone PWA), show ONLY the Install App screen — no Sign-In option!
  if (isMobile && !isInstalled) {
    return (
      <div className="flex min-h-dvh flex-col bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B0F19] dark:text-slate-100">
        <header className="flex items-center justify-between px-5 py-4">
          <span className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            Orbit
          </span>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-6 pb-10 text-center">
          <div className="relative h-24 w-24 overflow-hidden rounded-3xl bg-[#181B2E] shadow-xl ring-4 ring-indigo-500/20">
            <img
              src={NOVA_AVATAR_URL}
              alt="Orbit App"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>

          <h1 className="mt-6 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Install Orbit App
          </h1>
          <p className="mt-2.5 max-w-xs text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Mobile browser par sign-in nahi hai — pehle <strong>Orbit app install</strong> karein, phir apni home screen se open kar ke sign in karein.
          </p>

          {isInstallable && (
            <button
              type="button"
              disabled={installing}
              onClick={async () => {
                setInstalling(true);
                try {
                  await install();
                } finally {
                  setInstalling(false);
                }
              }}
              className="mt-6 flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-2xl bg-indigo-700 px-6 text-sm font-semibold text-white shadow-lg shadow-indigo-700/25 transition hover:bg-indigo-800 disabled:opacity-60"
            >
              <Download className="h-5 w-5" />
              <span>{installing ? 'Installing…' : 'Install Orbit App'}</span>
            </button>
          )}

          <div className="mt-6 w-full rounded-2xl border border-slate-200 bg-white p-5 text-left dark:border-slate-800 dark:bg-slate-900">
            <p className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
              <Smartphone className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>{isIOS ? 'How to install on iPhone' : 'How to install on Android'}</span>
            </p>
            <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {isIOS ? (
                <>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      1
                    </span>
                    <span>
                      Tap the <Share className="inline h-3.5 w-3.5 text-indigo-600" /> <strong>Share</strong> button in Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      2
                    </span>
                    <span>
                      Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      3
                    </span>
                    <span>
                      Open <strong>Orbit</strong> from your home screen to sign in.
                    </span>
                  </li>
                </>
              ) : (
                <>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      1
                    </span>
                    <span>
                      Tap <strong>Install Orbit App</strong> above — or tap the{' '}
                      <MoreVertical className="inline h-3.5 w-3.5 text-indigo-600" /> menu in Chrome.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      2
                    </span>
                    <span>
                      Select <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                      3
                    </span>
                    <span>
                      Open <strong>Orbit</strong> from your app drawer/home screen to sign in &amp; get live notifications!
                    </span>
                  </li>
                </>
              )}
            </ol>
          </div>

          <p className="mt-6 text-[11px] text-slate-400 dark:text-slate-500">
            Developed by Nexora Developer
          </p>
        </main>
      </div>
    );
  }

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
    <div className="flex min-h-dvh flex-col bg-[#F7F8FA] text-[#0F172A] dark:bg-[#0B0F19] dark:text-slate-100">
      <header className="mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-4 px-5 py-3.5 sm:px-6 sm:py-4">
        <div className="flex items-center gap-2.5">
          <img
            src={NOVA_AVATAR_URL}
            alt="Orbit"
            referrerPolicy="no-referrer"
            className="h-7 w-7 rounded-lg object-cover ring-1 ring-indigo-500/20"
          />
          <span className="whitespace-nowrap text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            Orbit
          </span>
        </div>
        <div className="flex items-center gap-2">
          <StatusLights
            firebaseOk={firebaseOk}
            apiOk={apiOk}
            apiLabel={apiLabel}
            onRefresh={onRefreshStatus}
          />
          {!isInstalled && <PWAInstallButton compact />}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Sign-In card FIRST on mobile/PWA (order-1), side-by-side balanced on desktop (lg:grid-cols-12) */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-5 px-4 pb-8 pt-1 sm:px-6 lg:grid-cols-12 lg:gap-8 lg:pb-10 lg:pt-4">
        {/* Sign in / Sign up card (first above the fold on mobile/PWA, right on desktop) */}
        <section className="order-1 flex flex-col justify-center rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8 lg:order-2 lg:col-span-5">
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

          <h2 className="mt-4 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {mode === 'signin' ? 'Sign in to Orbit' : 'Create your Orbit account'}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {mode === 'signin'
              ? 'Use your username & password (admin signs in directly), or continue with Google.'
              : 'Pick a username & password, or start directly with Google.'}
          </p>

          {mode === 'signin' ? (
            <form onSubmit={handleLogin} className="mt-4 space-y-3">
              <div>
                <label htmlFor="orbit-username" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Username
                </label>
                <div className="relative mt-1">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="orbit-username"
                    type="text"
                    autoComplete="username"
                    placeholder="Enter username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="orbit-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Password
                </label>
                <div className="relative mt-1">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="orbit-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
              >
                <span>{busy ? 'Signing in…' : 'Sign in'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignup} className="mt-4 space-y-3">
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500"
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
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500"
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
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500"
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
                      className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-400 dark:focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 px-5 text-sm font-medium text-white transition hover:bg-indigo-800 disabled:opacity-60"
              >
                <span>{busy ? 'Creating account…' : 'Create account'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span className="text-[11px] font-medium text-slate-400">or</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogle}
            className="flex min-h-[46px] w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-5 text-sm font-medium text-slate-900 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
          >
            <span>Continue with Google</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          {localInfo && (
            <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{localInfo}</span>
            </div>
          )}

          {shownError && (
            <div className="mt-3.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              {shownError}
            </div>
          )}

          <div className="mt-4 flex items-start gap-2 border-t border-slate-100 pt-3.5 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <p>
              {mode === 'signin'
                ? 'Admin logs in directly with username & password. New users can sign up or continue with Google.'
                : 'Already have a Google account? Tap Continue with Google to jump straight in.'}
            </p>
          </div>
          <p className="mt-3 text-center text-[11px] text-slate-400 dark:text-slate-500">
            Developed by Nexora Developer
          </p>
        </section>

        {/* Brand showcase (left on desktop, neatly below sign-in on mobile/PWA) */}
        <section className="order-2 flex flex-col justify-between rounded-3xl border border-slate-200 bg-[#181B2E] p-7 text-white dark:border-slate-800 sm:p-9 lg:order-1 lg:col-span-7 lg:min-h-[540px] lg:p-11">
          <div>
            <p className="text-xs font-medium tracking-wide text-indigo-200">
              Private Messaging · Nova AI Companion
            </p>
            <h1 className="mt-3 max-w-xl text-balance text-2xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
              Connect by Orbit code, talk freely with Nova.
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              Get your unique searchable code for private photo, video, and voice chats—plus a warm, living AI companion who remembers you, notices time gaps, and texts right on time.
            </p>
          </div>

          <div className="mt-7 flex flex-col gap-5 sm:flex-row sm:items-center lg:mt-10">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-indigo-950/80 ring-1 ring-white/15 sm:h-24 sm:w-24">
              <img
                src={NOVA_AVATAR_URL}
                alt="Nova companion visual"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="grid flex-1 gap-3 text-sm text-slate-200 sm:grid-cols-2">
              <div className="border-t border-white/10 pt-3">
                <p className="font-medium text-white">Live online presence</p>
                <p className="mt-1 text-xs text-slate-300">See who is online with green signals and instant pop-up alerts.</p>
              </div>
              <div className="border-t border-white/10 pt-3">
                <p className="font-medium text-white">Adaptive character brain</p>
                <p className="mt-1 text-xs text-slate-300">Custom stories, voice replies, photos, and proactive check-ins.</p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
