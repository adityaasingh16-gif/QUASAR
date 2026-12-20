import { hasPermission, isAdminRole, type AdminRole } from '../security/rbac';
import type { AuthenticatedAdmin } from './auth';

export class AdminError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface AuditLogRow {
  id: string;
  actor_admin_id: string;
  domain: string;
  entity_type: string;
  entity_id: string;
  action: string;
  revision: string;
  details: unknown;
  created_at: Date;
}

export interface AdminUserPublicRow {
  id: string;
  email: string;
  display_name: string;
  role: AdminRole;
  is_active: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  last_login_at: Date | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

export interface RevisionRow {
  domain: string;
  revision: string;
  updated_at: Date;
}

export interface FloorAssetVariantRow {
  floor_id: string;
  variant: string;
  asset_id: string;
  source_name: string;
}

export interface FloorAssetReviewRow {
  id: string;
  floor_id: string;
  variant: string;
  embedded_sha256: string;
  overlay_sha256: string;
  reviewer_admin_id: string;
  reviewed_at: Date;
  visual_result: string;
  corner_alignment: string;
  decision: string;
  rationale: string;
  evidence_ref: string;
}

export interface AdminRepository {
  setRoomAvailability(actorId: string, roomId: string, expectedVersion: number, status: string): Promise<number>;
  updateRoomMetadata(
    actorId: string,
    roomId: string,
    expectedVersion: number,
    input: { name: string; isVisitorVisible: boolean; status: string; note: string | null },
  ): Promise<number>;
  listAuditLogs(page: number, limit: number): Promise<{ items: AuditLogRow[]; total: number }>;
  listRevisions(): Promise<RevisionRow[]>;
  listAdminUsers(): Promise<AdminUserPublicRow[]>;
  updateAdminUserAccess(
    actorId: string,
    targetUserId: string,
    expectedVersion: number,
    input: { role: AdminRole; isActive: boolean },
  ): Promise<number>;
  listFloorAssets(): Promise<{
    variants: FloorAssetVariantRow[];
    reviews: FloorAssetReviewRow[];
    selections: Array<{ floor_id: string; variant: string; review_id: string; selected_at: Date }>;
  }>;
  recordFloorAssetReview(
    actorId: string,
    input: {
      floorId: string;
      variant: 'embedded_registered' | 'overlay_sheet';
      embeddedSha256: string;
      overlaySha256: string;
      visualResult: 'pass' | 'fail';
      cornerAlignment: 'pass' | 'fail';
      decision: 'approved' | 'rejected';
      rationale: string;
      evidenceRef: string;
    },
  ): Promise<string>;
}

const VALID_AVAILABILITY = new Set(['open', 'restricted', 'closed', 'maintenance']);
const VALID_ROOM_STATUS = new Set(['cross-checked', 'drawing-only', 'conflict', 'surveyed']);
const SHA256_RE = /^[0-9a-f]{64}$/;

export function parseIfMatchVersion(header: string | undefined): number {
  if (!header) {
    throw new AdminError(400, 'VALIDATION_ERROR', 'If-Match version header is required');
  }
  const cleaned = header.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1');
  if (!/^[1-9]\d*$/.test(cleaned)) {
    throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid If-Match version');
  }
  const version = Number(cleaned);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid If-Match version');
  }
  return version;
}

function extractPgSqlState(error: unknown): string | undefined {
  const err = error as {
    code?: string;
    cause?: { code?: string; originalCode?: string };
    meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string; code?: string } } };
    message?: string;
  };
  const direct = err?.meta?.driverAdapterError?.cause?.originalCode
    ?? err?.meta?.driverAdapterError?.cause?.code
    ?? err?.meta?.code
    ?? err?.cause?.originalCode
    ?? err?.cause?.code;
  if (direct) return direct;
  if (err?.code && err.code !== 'P2010') return err.code;
  const match = typeof err?.message === 'string' ? err.message.match(/Code:\s*`([0-9A-Z]{5})`/) : null;
  return match?.[1];
}

function mapPgError(error: unknown): never {
  if (error instanceof AdminError) throw error;
  const code = extractPgSqlState(error);
  if (code === '40001') {
    throw new AdminError(409, 'VERSION_CONFLICT', 'Resource does not exist or version is stale');
  }
  if (code === '42501') {
    throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
  }
  throw error;
}

export function createAdminService(repo: AdminRepository) {
  return {
    async setRoomAvailability(
      actor: AuthenticatedAdmin,
      roomId: string,
      expectedVersion: number,
      availability: string,
    ) {
      if (!hasPermission(actor.role, 'room:availability:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (!VALID_AVAILABILITY.has(availability)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid room availability');
      }
      try {
        const version = await repo.setRoomAvailability(actor.userId, roomId, expectedVersion, availability);
        return { id: roomId, availability, version };
      } catch (error) {
        mapPgError(error);
      }
    },

    async updateRoomMetadata(
      actor: AuthenticatedAdmin,
      roomId: string,
      expectedVersion: number,
      input: { name: string; isVisitorVisible: boolean; status: string; note: string | null },
    ) {
      if (!hasPermission(actor.role, 'room:metadata:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 200) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid room name');
      }
      if (typeof input.isVisitorVisible !== 'boolean') {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid isVisitorVisible');
      }
      if (!VALID_ROOM_STATUS.has(input.status)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid room status');
      }
      if (input.note !== null && (typeof input.note !== 'string' || input.note.length > 2000)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid room note');
      }
      try {
        const version = await repo.updateRoomMetadata(actor.userId, roomId, expectedVersion, {
          name: input.name.trim(),
          isVisitorVisible: input.isVisitorVisible,
          status: input.status,
          note: input.note,
        });
        return { id: roomId, ...input, name: input.name.trim(), version };
      } catch (error) {
        mapPgError(error);
      }
    },

    async listAuditLogs(actor: AuthenticatedAdmin, page: number, limit: number) {
      if (!hasPermission(actor.role, 'audit:read')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      const { items, total } = await repo.listAuditLogs(page, limit);
      return { items, page, limit, total };
    },

    async listRevisions(actor: AuthenticatedAdmin) {
      if (!hasPermission(actor.role, 'revisions:read')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      return { items: await repo.listRevisions() };
    },

    async listAdminUsers(actor: AuthenticatedAdmin) {
      if (!hasPermission(actor.role, 'users:read')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      return { items: await repo.listAdminUsers() };
    },

    async updateAdminUserAccess(
      actor: AuthenticatedAdmin,
      targetUserId: string,
      expectedVersion: number,
      input: { role: string; isActive: boolean },
    ) {
      if (!hasPermission(actor.role, 'users:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (!isAdminRole(input.role)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid role');
      }
      if (typeof input.isActive !== 'boolean') {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid isActive');
      }
      try {
        const version = await repo.updateAdminUserAccess(actor.userId, targetUserId, expectedVersion, {
          role: input.role,
          isActive: input.isActive,
        });
        return { id: targetUserId, role: input.role, isActive: input.isActive, version };
      } catch (error) {
        mapPgError(error);
      }
    },

    async listFloorAssets(actor: AuthenticatedAdmin) {
      if (!hasPermission(actor.role, 'floor_asset:read')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      return repo.listFloorAssets();
    },

    async recordFloorAssetReview(
      actor: AuthenticatedAdmin,
      input: {
        floorId: string;
        variant: string;
        embeddedSha256: string;
        overlaySha256: string;
        visualResult: string;
        cornerAlignment: string;
        decision: string;
        rationale: string;
        evidenceRef: string;
      },
    ) {
      if (!hasPermission(actor.role, 'floor_asset:review:write')) {
        throw new AdminError(403, 'FORBIDDEN', 'Insufficient privileges');
      }
      if (!['embedded_registered', 'overlay_sheet'].includes(input.variant)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid asset variant');
      }
      if (!SHA256_RE.test(input.embeddedSha256) || !SHA256_RE.test(input.overlaySha256)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid SHA-256 hash');
      }
      if (!['pass', 'fail'].includes(input.visualResult) || !['pass', 'fail'].includes(input.cornerAlignment)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid review result');
      }
      if (!['approved', 'rejected'].includes(input.decision)) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Invalid review decision');
      }
      if (input.decision === 'approved' && (input.visualResult !== 'pass' || input.cornerAlignment !== 'pass')) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Approved review requires visual and corner alignment pass');
      }
      if (!input.rationale?.trim() || !input.evidenceRef?.trim()) {
        throw new AdminError(400, 'VALIDATION_ERROR', 'Rationale and evidenceRef are required');
      }
      try {
        const id = await repo.recordFloorAssetReview(actor.userId, {
          floorId: input.floorId,
          variant: input.variant as 'embedded_registered' | 'overlay_sheet',
          embeddedSha256: input.embeddedSha256,
          overlaySha256: input.overlaySha256,
          visualResult: input.visualResult as 'pass' | 'fail',
          cornerAlignment: input.cornerAlignment as 'pass' | 'fail',
          decision: input.decision as 'approved' | 'rejected',
          rationale: input.rationale.trim(),
          evidenceRef: input.evidenceRef.trim(),
        });
        return { id };
      } catch (error) {
        mapPgError(error);
      }
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;
