import type { RevisionRow } from '../data/adminApi';

export function RevisionList({ rows, error, loading, onRetry }: {
  rows: RevisionRow[] | null; error: string; loading: boolean; onRetry: () => void;
}) {
  if (error) return <p role="alert" className="text-xs text-rose-200">{error} {' '}
    <button className="underline" disabled={loading} onClick={onRetry}>Retry</button>
  </p>;
  if (rows === null) return <p role="status" className="text-xs text-slate-400">Loading revisions…</p>;
  if (!rows.length) return <p className="text-xs text-slate-400">No revisions available.</p>;
  return <div className="divide-y divide-white/8">{rows.map(r =>
    <div key={r.domain} className="py-2 flex items-center justify-between text-xs">
      <span className="font-mono text-cyan-300">{r.domain}</span>
      <span className="text-slate-300">rev {r.revision}</span>
    </div>,
  )}</div>;
}
