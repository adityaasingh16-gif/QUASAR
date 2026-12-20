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

/**
 * Authoritative Phase 4/5 RBAC permission matrix (aligned with docs/SECURITY_PLAN.md §2).
 * Default policy is deny.
 */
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
    'audit:read',
    'revisions:read',
  ]),
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && value in ROLE_PERMISSIONS;
}

export function hasPermission(role: AdminRole, permission: AdminPermission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function permissionsForRole(role: AdminRole): AdminPermission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}
