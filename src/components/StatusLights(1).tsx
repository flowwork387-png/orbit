import React from 'react';

interface StatusLightsProps {
  firebaseOk: boolean | null;
  apiOk: boolean | null;
  apiLabel?: string;
  onRefresh?: () => void;
}

export const StatusLights: React.FC<StatusLightsProps> = ({
  firebaseOk,
  apiOk,
  apiLabel,
  onRefresh,
}) => {
  const dotClass = (state: boolean | null) =>
    state === true
      ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.75)]'
      : state === false
        ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.75)]'
        : 'bg-amber-400 animate-pulse';

  const statusText = (name: string, state: boolean | null) =>
    state === true ? `${name}: OK` : state === false ? `${name}: Error` : `${name}: Checking…`;

  return (
    <button
      type="button"
      onClick={onRefresh}
      title={`${statusText('Firebase', firebaseOk)} · ${apiLabel || statusText('API', apiOk)}${onRefresh ? ' (Click to recheck)' : ''}`}
      aria-label={`${statusText('Firebase', firebaseOk)}, ${statusText('API', apiOk)}`}
      className="inline-flex shrink-0 items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold tracking-wide text-slate-600 transition hover:bg-slate-100 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      <span className="inline-flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${dotClass(firebaseOk)}`} />
        <span>DB</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={`h-2 w-2 rounded-full ${dotClass(apiOk)}`} />
        <span>API</span>
      </span>
    </button>
  );
};
