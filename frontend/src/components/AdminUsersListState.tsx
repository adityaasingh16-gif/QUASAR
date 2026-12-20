import type { ReactNode } from 'react';

export function AdminUsersListState({ count, error, loading, onRetry, children }: {
  count: number | null; error: string; loading: boolean; onRetry: () => void; children: ReactNode;
}) {
  if (error) return <p role="alert" className="text-xs text-rose-200">{error} {' '}
    <button className="underline" disabled={loading} onClick={onRetry}>Retry</button>
  </p>;
  if (count === null) return <p role="status" className="text-xs text-slate-400">Loading administrators…</p>;
  if (count === 0) return <p className="text-xs text-slate-400">No administrator accounts found.</p>;
  return <div className="divide-y divide-white/8">{children}</div>;
}
