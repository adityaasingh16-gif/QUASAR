import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lock, LogOut, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { VppcoeEmblem } from './BrandAssets';
import { RevisionList } from './RevisionList';
import { AdminUsersListState } from './AdminUsersListState';
import { campusLocalInput, campusTimeWindow, formatCampusTime } from '../data/campusTime';
import {
  AdminApiError,
  cancelAdminAnnouncement,
  cancelAdminCondition,
  createAdminAnnouncement,
  createAdminEvent,
  createAdminCondition,
  fetchAdminAnnouncements,
  fetchAdminConditions,
  fetchAdminEvents,
  fetchAdminUsers,
  fetchAnalyticsSummary,
  fetchAuditLogs,
  fetchCurrentAdmin,
  fetchRevisions,
  hasAdminPermission,
  loginAdmin,
  logoutAdmin,
  updateAdminEventStatus,
  updateAdminUserAccess,
  visibleAdminTabs,
  type AdminAnnouncementRow,
  type AdminConditionRow,
  type AdminEventRow,
  type AdminIdentity,
  type AdminRole,
  type AdminTabId,
  type AdminUserEntry,
  type AnalyticsSummary,
  type AuditLogEntry,
  type RevisionRow,
} from '../data/adminApi';

const TAB_LABELS: Record<AdminTabId, string> = {
  overview: 'Revisions & Analytics',
  conditions: 'Conditions',
  announcements: 'Announcements',
  events: 'Events',
  audit: 'Audit Logs',
  users: 'Admin Users',
};

const defaultWindow = () => {
  const now = new Date();
  const end = new Date(now.getTime() + 2 * 3600_000);
  return {
    start: campusLocalInput(now),
    end: campusLocalInput(end),
  };
};

export function AdminDashboardPage() {
  const [admin, setAdmin] = useState<AdminIdentity | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [authError, setAuthError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submittingAuth, setSubmittingAuth] = useState(false);

  const [tab, setTab] = useState<AdminTabId>('overview');
  const [loadingData, setLoadingData] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionNotice, setActionNotice] = useState('');

  const [revisions, setRevisions] = useState<RevisionRow[] | null>(null);
  const [revisionsError, setRevisionsError] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [analyticsError, setAnalyticsError] = useState('');
  const [conditions, setConditions] = useState<AdminConditionRow[]>([]);
  const [announcements, setAnnouncements] = useState<AdminAnnouncementRow[]>([]);
  const [events, setEvents] = useState<AdminEventRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [users, setUsers] = useState<AdminUserEntry[] | null>(null);
  const [usersError, setUsersError] = useState('');

  const win = defaultWindow();
  const [condTitle, setCondTitle] = useState('');
  const [condRoomId, setCondRoomId] = useState('F0-012');
  const [condStart, setCondStart] = useState(win.start);
  const [condEnd, setCondEnd] = useState(win.end);

  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSeverity, setAnnSeverity] = useState('info');
  const [annStart, setAnnStart] = useState(win.start);
  const [annEnd, setAnnEnd] = useState(win.end);

  const [evtTitle, setEvtTitle] = useState('');
  const [evtDesc, setEvtDesc] = useState('');
  const [evtStart, setEvtStart] = useState(win.start);
  const [evtEnd, setEvtEnd] = useState(win.end);

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof AdminApiError) {
      if (err.status === 401) {
        setAdmin(null);
        setAuthError('Session expired or unauthenticated. Please sign in.');
        return;
      }
      if (err.status === 403) {
        setActionError(`Unauthorized (403): ${err.message}`);
        return;
      }
      setActionError(`${err.code}: ${err.message}`);
      return;
    }
    setActionError(err instanceof Error ? err.message : fallback);
  }, []);

  const loadTabData = useCallback(async (currentAdmin: AdminIdentity, targetTab: AdminTabId) => {
    setLoadingData(true);
    setActionError('');
    try {
      if (targetTab === 'overview') {
        setRevisions(null);
        setRevisionsError('');
        setAnalytics(null);
        setAnalyticsError('');
        await Promise.all([
          fetchRevisions().catch(err => {
            setRevisionsError(err instanceof Error ? err.message : 'Could not load revisions.');
            throw err;
          }).then(setRevisions),
          fetchAnalyticsSummary().then(setAnalytics).catch(err => {
            setAnalyticsError(err instanceof Error ? err.message : 'Could not load analytics.');
          }),
        ]);
      } else if (targetTab === 'conditions') {
        const res = await fetchAdminConditions();
        setConditions(res.items);
      } else if (targetTab === 'announcements') {
        const res = await fetchAdminAnnouncements();
        setAnnouncements(res.items);
      } else if (targetTab === 'events') {
        const res = await fetchAdminEvents();
        setEvents(res.items);
      } else if (targetTab === 'audit') {
        const res = await fetchAuditLogs(1, 25);
        setAuditLogs(res.items);
      } else if (targetTab === 'users') {
        setUsers(null);
        setUsersError('');
        try {
          setUsers(await fetchAdminUsers());
        } catch (err) {
          setUsersError(err instanceof Error ? err.message : 'Could not load administrators.');
          throw err;
        }
      }
    } catch (err) {
      handleApiError(err, 'Failed to load administrative data.');
    } finally {
      setLoadingData(false);
    }
  }, [handleApiError]);

  useEffect(() => {
    let active = true;
    fetchCurrentAdmin()
      .then((identity) => {
        if (!active) return;
        setAdmin(identity);
        const tabs = visibleAdminTabs(identity.role);
        const initialTab = tabs[0] ?? 'overview';
        setTab(initialTab);
        void loadTabData(identity, initialTab);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof AdminApiError && err.status !== 401) {
          setAuthError(err.message);
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => { active = false; };
  }, [loadTabData]);

  const onLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setSubmittingAuth(true);
    try {
      const identity = await loginAdmin(email.trim(), password);
      setPassword('');
      setAdmin(identity);
      const tabs = visibleAdminTabs(identity.role);
      const initialTab = tabs[0] ?? 'overview';
      setTab(initialTab);
      await loadTabData(identity, initialTab);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmittingAuth(false);
    }
  };

  const onLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setActionError('');
    setActionNotice('');
    try {
      await logoutAdmin();
      setAdmin(null);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        setAdmin(null);
        setAuthError('Session expired. Please sign in.');
      } else {
        handleApiError(err, 'Sign out failed. Please try again.');
      }
    } finally {
      setLoggingOut(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="max-w-3xl mx-auto px-6 py-16 text-center text-sm text-slate-400" role="status">
        Checking administrator session…
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="max-w-md mx-auto px-4 sm:px-6 py-10 sm:py-16">
        <div className="rounded-2xl border border-white/10 bg-[#0B101B] p-6 sm:p-7 space-y-5 shadow-2xl shadow-black/40">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white/5 border border-white/10 p-1.5 grid place-items-center shrink-0">
              <VppcoeEmblem className="w-full h-full" />
            </div>
            <div>
              <div className="text-[10px] font-mono tracking-widest text-orange-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3" />
                VPPCOE&amp;VA · QUASAR ADMIN
              </div>
              <h1 className="text-xl font-bold text-white">Administrator Sign In</h1>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Sign in with a provisioned PostgreSQL administrator account. Sessions use HttpOnly HMAC cookies and CSRF protection.
          </p>
          {authError && (
            <div role="alert" className="p-3 rounded-lg bg-rose-500/10 border border-rose-400/25 text-xs text-rose-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}
          <form onSubmit={onLogin} className="space-y-3">
            <label className="block text-xs text-slate-400">
              Email
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-orange-500"
              />
            </label>
            <label className="block text-xs text-slate-400">
              Password
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-sm text-white focus:outline-none focus:border-orange-500"
              />
            </label>
            <button
              type="submit"
              disabled={submittingAuth}
              className="w-full py-2.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              {submittingAuth ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const tabs = visibleAdminTabs(admin.role);

  return (
    <div className="max-w-[1280px] mx-auto px-6 py-8 space-y-6 text-slate-100">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-[#0B101B] border border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-400/15 border border-cyan-400/30 grid place-items-center text-cyan-300">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] font-mono tracking-widest text-cyan-300 uppercase">{admin.role}</div>
            <h1 className="text-xl font-bold text-white">{admin.displayName}</h1>
            <div className="text-xs text-slate-400">{admin.email}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTabData(admin, tab)}
            disabled={loadingData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void onLogout()}
            disabled={loggingOut}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 border border-rose-400/30 text-xs text-rose-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {loggingOut ? 'Signing Out…' : 'Sign Out'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Admin sections">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => {
              setTab(t);
              setActionNotice('');
              void loadTabData(admin, t);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              tab === t
                ? 'bg-orange-500 text-slate-950 border-orange-400'
                : 'bg-[#0B101B] text-slate-300 border-white/10 hover:border-white/25'
            }`}
          >
            {TAB_LABELS[t]}
          </button>
        ))}
      </div>

      {actionError && (
        <div role="alert" className="p-3 rounded-lg bg-rose-500/10 border border-rose-400/25 text-xs text-rose-200">
          {actionError}
        </div>
      )}
      {actionNotice && (
        <div role="status" className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-200">
          {actionNotice}
        </div>
      )}

      {tab === 'overview' && (
        <div className="grid lg:grid-cols-2 gap-5">
          <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
            <h2 className="text-base font-bold">Domain Revisions</h2>
            <RevisionList rows={revisions} error={revisionsError} loading={loadingData}
              onRetry={() => { if (admin) void loadTabData(admin, 'overview'); }} />
          </section>
          <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
            <h2 className="text-base font-bold">Analytics & Research Summary</h2>
            {analytics ? (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#070A10] border border-white/8">
                  <div className="text-slate-400">Analytics Events</div>
                  <div className="text-2xl font-bold mt-1">{analytics.totalEvents}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#070A10] border border-white/8">
                  <div className="text-slate-400">Research Observations</div>
                  <div className="text-2xl font-bold mt-1">{analytics.researchObservationsCount}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#070A10] border border-white/8">
                  <div className="text-slate-400">Usability Sessions</div>
                  <div className="text-2xl font-bold mt-1">{analytics.usabilityTestsCount}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#070A10] border border-white/8">
                  <div className="text-slate-400">Usability Pass Rate</div>
                  <div className="text-2xl font-bold mt-1">
                    {analytics.usabilityPassRate === null ? '—' : `${analytics.usabilityPassRate}%`}
                  </div>
                </div>
              </div>
            ) : analyticsError ? (
              <p role="alert" className="text-xs text-rose-200">{analyticsError}{' '}
                <button className="underline" onClick={() => { if (admin) void loadTabData(admin, 'overview'); }}>Retry</button>
              </p>
            ) : (
              <p role="status" className="text-xs text-slate-400">Loading analytics summary…</p>
            )}
          </section>
        </div>
      )}

      {tab === 'conditions' && hasAdminPermission(admin.role, 'conditions:write') && (
        <div className="grid lg:grid-cols-[360px_1fr] gap-5">
          <form
            className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setActionError('');
              setActionNotice('');
              try {
                const res = await createAdminCondition({
                  conditionType: 'closure',
                  roomId: condRoomId.trim(),
                  title: condTitle.trim(),
                  ...campusTimeWindow(condStart, condEnd),
                });
                setCondTitle('');
                setActionNotice(`Created temporary condition ${res.id}.`);
                await loadTabData(admin, 'conditions');
              } catch (err) {
                handleApiError(err, 'Could not create condition.');
              }
            }}
          >
            <h2 className="text-base font-bold">New Room Closure</h2>
            <label className="block text-xs text-slate-400">
              Room ID
              <input required value={condRoomId} onChange={(e) => setCondRoomId(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              Title
              <input required value={condTitle} onChange={(e) => setCondTitle(e.target.value)} placeholder="Maintenance closure" className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              Start (Asia/Kolkata)
              <input type="datetime-local" required value={condStart} onChange={(e) => setCondStart(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              End (Asia/Kolkata)
              <input type="datetime-local" required value={condEnd} onChange={(e) => setCondEnd(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <button type="submit" className="w-full py-2 rounded-lg bg-orange-500 text-slate-950 text-xs font-semibold cursor-pointer">Create Closure</button>
          </form>
          <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
            <h2 className="text-base font-bold">Temporary Conditions ({conditions.length})</h2>
            <div className="space-y-2 max-h-96 overflow-auto">
              {conditions.map((c) => (
                <div key={c.id} className="p-3 rounded-lg bg-[#070A10] border border-white/8 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{c.title}</div>
                    <div className="text-[11px] font-mono text-slate-400">{c.condition_type} · {c.status} · v{c.version}</div>
                    <div className="text-[11px] text-slate-400">{formatCampusTime(c.effective_start)} – {formatCampusTime(c.effective_end)} IST</div>
                  </div>
                  {(c.status === 'scheduled' || c.status === 'active') && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await cancelAdminCondition(c.id, c.version);
                          setActionNotice(`Cancelled condition ${c.id}.`);
                          await loadTabData(admin, 'conditions');
                        } catch (err) {
                          handleApiError(err, 'Cancel failed.');
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-200 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'announcements' && hasAdminPermission(admin.role, 'conditions:write') && (
        <div className="grid lg:grid-cols-[360px_1fr] gap-5">
          <form
            className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setActionError('');
              setActionNotice('');
              try {
                const res = await createAdminAnnouncement({
                  title: annTitle.trim(),
                  body: annBody.trim(),
                  severity: annSeverity,
                  ...campusTimeWindow(annStart, annEnd),
                });
                setAnnTitle('');
                setAnnBody('');
                setActionNotice(`Published announcement ${res.id}.`);
                await loadTabData(admin, 'announcements');
              } catch (err) {
                handleApiError(err, 'Could not create announcement.');
              }
            }}
          >
            <h2 className="text-base font-bold">New Announcement</h2>
            <label className="block text-xs text-slate-400">
              Title
              <input required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              Body
              <textarea required rows={3} value={annBody} onChange={(e) => setAnnBody(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              Severity
              <select value={annSeverity} onChange={(e) => setAnnSeverity(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white">
                <option value="info">info</option>
                <option value="notice">notice</option>
                <option value="warning">warning</option>
                <option value="urgent">urgent</option>
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              Start (Asia/Kolkata)
              <input type="datetime-local" required value={annStart} onChange={(e) => setAnnStart(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              End (Asia/Kolkata)
              <input type="datetime-local" required value={annEnd} onChange={(e) => setAnnEnd(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <button type="submit" className="w-full py-2 rounded-lg bg-orange-500 text-slate-950 text-xs font-semibold cursor-pointer">Publish</button>
          </form>
          <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
            <h2 className="text-base font-bold">Announcements ({announcements.length})</h2>
            <div className="space-y-2 max-h-96 overflow-auto">
              {announcements.map((a) => (
                <div key={a.id} className="p-3 rounded-lg bg-[#070A10] border border-white/8 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{a.title}</div>
                    <div className="text-[11px] font-mono text-slate-400">{a.severity} · {a.status} · v{a.version}</div>
                  </div>
                  {(a.status === 'scheduled' || a.status === 'active') && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await cancelAdminAnnouncement(a.id, a.version);
                          setActionNotice(`Cancelled announcement ${a.id}.`);
                          await loadTabData(admin, 'announcements');
                        } catch (err) {
                          handleApiError(err, 'Cancel failed.');
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-200 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'events' && hasAdminPermission(admin.role, 'events:write') && (
        <div className="grid lg:grid-cols-[360px_1fr] gap-5">
          <form
            className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setActionError('');
              setActionNotice('');
              try {
                const res = await createAdminEvent({
                  title: evtTitle.trim(),
                  description: evtDesc.trim() || null,
                  startsAt: campusTimeWindow(evtStart, evtEnd).effectiveStart,
                  endsAt: campusTimeWindow(evtStart, evtEnd).effectiveEnd,
                });
                setEvtTitle('');
                setEvtDesc('');
                setActionNotice(`Created event ${res.event.id}.`);
                await loadTabData(admin, 'events');
              } catch (err) {
                handleApiError(err, 'Could not create event.');
              }
            }}
          >
            <h2 className="text-base font-bold">Create Campus Event</h2>
            <label className="block text-xs text-slate-400">
              Title
              <input required value={evtTitle} onChange={(e) => setEvtTitle(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              Description
              <textarea rows={2} value={evtDesc} onChange={(e) => setEvtDesc(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              Start (Asia/Kolkata)
              <input type="datetime-local" required value={evtStart} onChange={(e) => setEvtStart(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <label className="block text-xs text-slate-400">
              End (Asia/Kolkata)
              <input type="datetime-local" required value={evtEnd} onChange={(e) => setEvtEnd(e.target.value)} className="mt-1 w-full rounded-lg bg-[#070A10] border border-white/15 px-3 py-2 text-xs text-white" />
            </label>
            <button type="submit" className="w-full py-2 rounded-lg bg-orange-500 text-slate-950 text-xs font-semibold cursor-pointer">Create Event</button>
          </form>
          <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
            <h2 className="text-base font-bold">Campus Events ({events.length})</h2>
            <div className="space-y-2 max-h-96 overflow-auto">
              {events.map((ev) => (
                <div key={ev.id} className="p-3 rounded-lg bg-[#070A10] border border-white/8 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">{ev.title}</div>
                    <div className="text-[11px] font-mono text-slate-400">{ev.status} · v{ev.version}</div>
                  </div>
                  {(ev.status === 'scheduled' || ev.status === 'active') && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await updateAdminEventStatus(ev.id, ev.version, 'cancelled');
                          setActionNotice(`Cancelled event ${ev.id}.`);
                          await loadTabData(admin, 'events');
                        } catch (err) {
                          handleApiError(err, 'Cancel failed.');
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-200 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'audit' && hasAdminPermission(admin.role, 'audit:read') && (
        <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
          <h2 className="text-base font-bold">Recent Audit Log Entries</h2>
          <div className="divide-y divide-white/8 max-h-96 overflow-auto">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-cyan-300">{log.domain}.{log.action}</span>
                <span className="text-slate-300">{log.entity_type}:{log.entity_id} (rev {log.revision})</span>
                <span className="text-slate-500">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'users' && hasAdminPermission(admin.role, 'users:read') && (
        <section className="rounded-2xl border border-white/10 bg-[#0B101B] p-5 space-y-3">
          <h2 className="text-base font-bold">Administrator Accounts {users && `(${users.length})`}</h2>
          <AdminUsersListState count={users?.length ?? null} error={usersError} loading={loadingData}
            onRetry={() => void loadTabData(admin, 'users')}>
            {users?.map((u) => (
              <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-white">{u.display_name}</div>
                  <div className="text-slate-400">{u.email} · {u.role} · {u.is_active ? 'active' : 'disabled'} · v{u.version}</div>
                </div>
                {hasAdminPermission(admin.role, 'users:write') && u.id !== admin.userId && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await updateAdminUserAccess(u.id, u.version, u.role as AdminRole, !u.is_active);
                        setActionNotice(`${u.is_active ? 'Disabled' : 'Enabled'} ${u.email}.`);
                        await loadTabData(admin, 'users');
                      } catch (err) {
                        handleApiError(err, 'User update failed.');
                      }
                    }}
                    className="px-3 py-1 rounded bg-white/10 hover:bg-white/15 text-slate-200 cursor-pointer"
                  >
                    {u.is_active ? 'Disable' : 'Enable'}
                  </button>
                )}
              </div>
            ))}
          </AdminUsersListState>
        </section>
      )}
    </div>
  );
}
