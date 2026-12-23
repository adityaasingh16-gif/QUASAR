import { parseRevisionRows } from './revisionRows';
import { parseAdminUserRows } from './adminUserRows';

import { apiUrl } from './campusApi';

export type AdminRole =
  | 'super_admin'
  | 'campus_editor'
  | 'event_manager'
  | 'facilities_ops'
  | 'viewer';

export type AdminPermission =
  | 'room:metadata:write'
  | 'room:availability:write'
  | 'floor_asset:review:write'
  | 'floor_asset:read'
  | 'events:write'
  | 'conditions:write'
  | 'audit:read'
  | 'revisions:read'
  | 'users:read'
  | 'users:write';

const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<AdminPermission>> = {
  super_admin: new Set<AdminPermission>([
    'room:metadata:write',
    'room:availability:write',
    'floor_asset:review:write',
    'floor_asset:read',
    'events:write',
    'conditions:write',
    'audit:read',
    'revisions:read',
    'users:read',
    'users:write',
  ]),
  campus_editor: new Set<AdminPermission>([
    'room:metadata:write',
    'room:availability:write',
    'floor_asset:review:write',
    'floor_asset:read',
    'events:write',
    'conditions:write',
    'revisions:read',
  ]),
  event_manager: new Set<AdminPermission>([
    'events:write',
    'revisions:read',
  ]),
  facilities_ops: new Set<AdminPermission>([
    'room:availability:write',
    'conditions:write',
    'revisions:read',
  ]),
  viewer: new Set<AdminPermission>([
    'floor_asset:read',
    'revisions:read',
  ]),
};

export function hasAdminPermission(role: AdminRole | string, perm: AdminPermission): boolean {
  const set = ROLE_PERMISSIONS[role as AdminRole];
  return set ? set.has(perm) : false;
}

export type AdminTabId = 'overview' | 'conditions' | 'announcements' | 'events' | 'audit' | 'users';

export function visibleAdminTabs(role: AdminRole | string): AdminTabId[] {
  const tabs: AdminTabId[] = [];
  if (hasAdminPermission(role, 'revisions:read')) tabs.push('overview');
  if (hasAdminPermission(role, 'conditions:write')) {
    tabs.push('conditions', 'announcements');
  }
  if (hasAdminPermission(role, 'events:write')) tabs.push('events');
  if (hasAdminPermission(role, 'audit:read')) tabs.push('audit');
  if (hasAdminPermission(role, 'users:read')) tabs.push('users');
  return tabs;
}

export class AdminApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

let memoryCsrfToken = '';

export function readCsrfCookie(cookieHeader?: string): string {
  const raw = cookieHeader ?? (typeof document !== 'undefined' ? document.cookie : '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === 'quasar_csrf') {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return cookieHeader === undefined ? memoryCsrfToken : '';
}

async function adminRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    ifMatchVersion?: number;
    csrfToken?: string;
  } = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = options.csrfToken ?? readCsrfCookie();
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  if (options.ifMatchVersion !== undefined) {
    headers['If-Match'] = `"${options.ifMatchVersion}"`;
  }

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const nextCsrf = res.headers?.get?.('X-CSRF-Token');
  if (nextCsrf) {
    memoryCsrfToken = nextCsrf;
  }

  if (res.status === 204) {
    if (path === '/auth/logout') memoryCsrfToken = '';
    return undefined as T;
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string } } | null)?.error;
    const fallbackMessage = res.status === 404 && path.startsWith('/auth/')
      ? 'Administrator authentication is not enabled on the backend (SESSION_HMAC_KEY is not configured).'
      : `Request failed (${res.status})`;
    throw new AdminApiError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      res.status === 404 && path.startsWith('/auth/') ? fallbackMessage : (err?.message ?? fallbackMessage),
    );
  }

  return json as T;
}

export interface AuthUserDto {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions?: AdminPermission[];
}

export interface AuthResponseDto {
  user: AuthUserDto;
}

export interface AdminIdentity {
  userId: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
}

const VALID_ROLES = new Set<AdminRole>([
  'super_admin',
  'campus_editor',
  'event_manager',
  'facilities_ops',
  'viewer',
]);

export function normalizeAuthResponse(payload: unknown): AdminIdentity {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AdminApiError(502, 'INVALID_RESPONSE', 'Unexpected authentication response');
  }
  const user = (payload as { user?: unknown }).user;
  if (!user || typeof user !== 'object' || Array.isArray(user)) {
    throw new AdminApiError(502, 'INVALID_RESPONSE', 'Unexpected authentication response');
  }
  const u = user as Record<string, unknown>;
  if (
    typeof u.id !== 'string' || !u.id.trim() ||
    typeof u.email !== 'string' || !u.email.trim() ||
    typeof u.displayName !== 'string' || !u.displayName.trim() ||
    typeof u.role !== 'string' || !VALID_ROLES.has(u.role as AdminRole)
  ) {
    throw new AdminApiError(502, 'INVALID_RESPONSE', 'Unexpected authentication response');
  }
  if (u.permissions !== undefined && (!Array.isArray(u.permissions) || u.permissions.some((p) => typeof p !== 'string'))) {
    throw new AdminApiError(502, 'INVALID_RESPONSE', 'Unexpected authentication response');
  }
  return {
    userId: u.id,
    email: u.email,
    displayName: u.displayName,
    role: u.role as AdminRole,
    permissions: (u.permissions as AdminPermission[] | undefined) ?? [],
  };
}

export interface RevisionRow {
  domain: string;
  revision: string;
  updated_at: string;
}

export interface AnalyticsSummary {
  totalEvents: number;
  byEventName: Array<{ event_name: string; count: number }>;
  researchObservationsCount: number;
  usabilityTestsCount: number;
  usabilityPassRate: number | null;
}

export interface AdminConditionRow {
  id: string;
  event_id: string | null;
  condition_type: string;
  room_id: string | null;
  title: string;
  status: string;
  effective_start: string;
  effective_end: string;
  version: number;
}

export interface AdminAnnouncementRow {
  id: string;
  title: string;
  body: string;
  severity: string;
  floor_level: number | null;
  status: string;
  effective_start: string;
  effective_end: string;
  version: number;
}

export interface AdminEventRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
  version: number;
}

export interface AuditLogEntry {
  id: string;
  actor_admin_id: string;
  domain: string;
  entity_type: string;
  entity_id: string;
  action: string;
  revision: string;
  created_at: string;
}

export interface AdminUserEntry {
  id: string;
  email: string;
  display_name: string;
  role: AdminRole;
  is_active: boolean;
  version: number;
}

export const fetchCurrentAdmin = async (): Promise<AdminIdentity> =>
  normalizeAuthResponse(await adminRequest<AuthResponseDto>('/auth/me'));

export const loginAdmin = async (email: string, password: string): Promise<AdminIdentity> =>
  normalizeAuthResponse(await adminRequest<AuthResponseDto>('/auth/login', { method: 'POST', body: { email, password } }));

export const logoutAdmin = () =>
  adminRequest<void>('/auth/logout', { method: 'POST' });

export const fetchRevisions = async () =>
  parseRevisionRows(await adminRequest<unknown>('/admin/revisions'));

export const fetchAnalyticsSummary = () =>
  adminRequest<AnalyticsSummary>('/admin/analytics/summary');

export const fetchAuditLogs = (page = 1, limit = 25) =>
  adminRequest<{ items: AuditLogEntry[]; total: number; page: number; limit: number }>(
    `/admin/audit-logs?page=${page}&limit=${limit}`,
  );

export const fetchAdminConditions = () =>
  adminRequest<{ items: AdminConditionRow[] }>('/admin/conditions');

export const createAdminCondition = (input: {
  conditionType: string;
  roomId?: string | null;
  title: string;
  reason?: string | null;
  effectiveStart: string;
  effectiveEnd: string;
}) => adminRequest<{ id: string }>('/admin/conditions', { method: 'POST', body: input });

export const cancelAdminCondition = (id: string, version: number) =>
  adminRequest<{ id: string; status: string; version: number }>(
    `/admin/conditions/${encodeURIComponent(id)}/cancel`,
    { method: 'PATCH', ifMatchVersion: version },
  );

export const fetchAdminAnnouncements = () =>
  adminRequest<{ items: AdminAnnouncementRow[] }>('/admin/announcements');

export const createAdminAnnouncement = (input: {
  title: string;
  body: string;
  severity: string;
  floorLevel?: number | null;
  effectiveStart: string;
  effectiveEnd: string;
}) => adminRequest<{ id: string }>('/admin/announcements', { method: 'POST', body: input });

export const cancelAdminAnnouncement = (id: string, version: number) =>
  adminRequest<{ id: string; status: string; version: number }>(
    `/admin/announcements/${encodeURIComponent(id)}/cancel`,
    { method: 'PATCH', ifMatchVersion: version },
  );

export const fetchAdminEvents = () =>
  adminRequest<{ items: AdminEventRow[] }>('/events');

export const createAdminEvent = (input: {
  title: string;
  description?: string | null;
  startsAt: string;
  endsAt: string;
}) => adminRequest<{ event: AdminEventRow }>('/admin/events', { method: 'POST', body: input });

export const updateAdminEventStatus = (id: string, version: number, status: string) =>
  adminRequest<{ id: string; status: string; version: number }>(
    `/admin/events/${encodeURIComponent(id)}/status`,
    { method: 'PATCH', body: { status }, ifMatchVersion: version },
  );

export const fetchAdminUsers = async () =>
  parseAdminUserRows(await adminRequest<unknown>('/admin/users'));

export const updateAdminUserAccess = (id: string, version: number, role: AdminRole, isActive: boolean) =>
  adminRequest<{ id: string; role: AdminRole; isActive: boolean; version: number }>(
    `/admin/users/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: { role, isActive }, ifMatchVersion: version },
  );
