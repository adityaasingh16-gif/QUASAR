import type { createCampusClient } from './application';
import type { AdminRepository, AdminUserPublicRow, AuditLogRow, FloorAssetReviewRow, FloorAssetVariantRow, RevisionRow } from '../services/admin';
import type { AuthRepository, LoginUserRecord, SessionRecord } from '../services/auth';

type CampusClient = ReturnType<typeof createCampusClient>;

/**
 * PostgreSQL/Prisma adapter for Phase 4 authentication and administration.
 * Strictly invokes Q04 SECURITY DEFINER procedures for all writes and login lookup;
 * NEVER executes direct table DML or reads `admin_users.password_hash`.
 */
export function createPgAuthRepository(db: CampusClient): AuthRepository {
  return {
    async lookupLoginByEmail(email: string): Promise<LoginUserRecord | null> {
      const rows = await db.$queryRaw<LoginUserRecord[]>`
        SELECT id, email, display_name, password_hash, role, is_active, failed_login_count, locked_until
        FROM quasar.auth_lookup_login(${email})
      `;
      return rows[0] ?? null;
    },
    async recordLoginFailure(userId: string, threshold: number, lockMinutes: number): Promise<void> {
      await db.$executeRaw`
        SELECT quasar.auth_record_login_failure(${userId}, ${threshold}::integer, ${lockMinutes}::integer)
      `;
    },
    async createSession(input): Promise<string> {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.auth_create_session(
          ${input.userId}, ${input.keyId}, ${input.tokenHmac}::char(64),
          ${input.csrfHmac}::char(64), ${input.idleSeconds}::integer, ${input.absSeconds}::integer
        ) AS id
      `;
      return rows[0].id;
    },
    async findSessionByTokenHash(keyId: string, tokenHmac: string): Promise<SessionRecord | null> {
      const rows = await db.$queryRaw<SessionRecord[]>`
        SELECT s.id, s.user_id, s.token_key_id, s.token_hmac_sha256, s.csrf_hmac_sha256,
               s.idle_expires_at, s.expires_at, s.revoked_at,
               u.role, u.email, u.display_name, u.is_active
        FROM quasar.admin_sessions s
        JOIN quasar.admin_users u ON u.id = s.user_id
        WHERE s.token_key_id = ${keyId} AND s.token_hmac_sha256 = ${tokenHmac}::char(64)
        LIMIT 1
      `;
      return rows[0] ?? null;
    },
    async touchSession(sessionId: string, idleSeconds: number): Promise<void> {
      await db.$executeRaw`
        SELECT quasar.auth_touch_session(${sessionId}::uuid, ${idleSeconds}::integer)
      `;
    },
    async revokeSession(sessionId: string): Promise<void> {
      await db.$executeRaw`
        SELECT quasar.auth_revoke_session(${sessionId}::uuid)
      `;
    },
  };
}

export function createPgAdminRepository(db: CampusClient): AdminRepository {
  return {
    async setRoomAvailability(actorId, roomId, expectedVersion, status): Promise<number> {
      const rows = await db.$queryRaw<Array<{ version: number }>>`
        SELECT quasar.set_room_availability(${actorId}, ${roomId}, ${expectedVersion}::integer, ${status}) AS version
      `;
      return rows[0].version;
    },
    async updateRoomMetadata(actorId, roomId, expectedVersion, input): Promise<number> {
      const rows = await db.$queryRaw<Array<{ version: number }>>`
        SELECT quasar.update_room_metadata(
          ${actorId}, ${roomId}, ${expectedVersion}::integer,
          ${input.name}, ${input.isVisitorVisible}, ${input.status}, ${input.note}
        ) AS version
      `;
      return rows[0].version;
    },
    async listAuditLogs(page, limit) {
      const offset = (page - 1) * limit;
      const [items, totals] = await Promise.all([
        db.$queryRaw<Array<Omit<AuditLogRow, 'id' | 'revision'> & { id: bigint; revision: bigint }>>`
          SELECT id, actor_admin_id, domain, entity_type, entity_id, action, revision, details, created_at
          FROM quasar.audit_logs
          ORDER BY created_at DESC, id DESC
          LIMIT ${limit} OFFSET ${offset}
        `,
        db.$queryRaw<Array<{ total: bigint }>>`SELECT count(*) AS total FROM quasar.audit_logs`,
      ]);
      return {
        items: items.map(r => ({ ...r, id: r.id.toString(), revision: r.revision.toString() })),
        total: Number(totals[0].total),
      };
    },
    async listRevisions(): Promise<RevisionRow[]> {
      const rows = await db.$queryRaw<Array<{ domain: string; revision: bigint; updated_at: Date }>>`
        SELECT domain, revision, updated_at FROM quasar.data_revisions ORDER BY domain ASC
      `;
      return rows.map(r => ({ domain: r.domain, revision: r.revision.toString(), updated_at: r.updated_at }));
    },
    async listAdminUsers(): Promise<AdminUserPublicRow[]> {
      return db.$queryRaw<AdminUserPublicRow[]>`
        SELECT id, email, display_name, role, is_active, failed_login_count,
               locked_until, last_login_at, version, created_at, updated_at
        FROM quasar.admin_users
        ORDER BY email ASC
      `;
    },
    async updateAdminUserAccess(actorId, targetUserId, expectedVersion, input): Promise<number> {
      const rows = await db.$queryRaw<Array<{ version: number }>>`
        SELECT quasar.update_admin_user_access(
          ${actorId}, ${targetUserId}, ${expectedVersion}::integer, ${input.role}, ${input.isActive}
        ) AS version
      `;
      return rows[0].version;
    },
    async listFloorAssets() {
      const [variants, reviews, selections] = await Promise.all([
        db.$queryRaw<FloorAssetVariantRow[]>`
          SELECT floor_id, variant, asset_id, source_name
          FROM quasar.floor_asset_variants ORDER BY floor_id ASC, variant ASC
        `,
        db.$queryRaw<FloorAssetReviewRow[]>`
          SELECT id, floor_id, variant, embedded_sha256, overlay_sha256, reviewer_admin_id,
                 reviewed_at, visual_result, corner_alignment, decision, rationale, evidence_ref
          FROM quasar.floor_asset_reviews ORDER BY reviewed_at DESC
        `,
        db.$queryRaw<Array<{ floor_id: string; variant: string; review_id: string; selected_at: Date }>>`
          SELECT floor_id, variant, review_id, selected_at
          FROM quasar.floor_asset_selections ORDER BY floor_id ASC
        `,
      ]);
      return { variants, reviews, selections };
    },
    async recordFloorAssetReview(actorId, input): Promise<string> {
      const rows = await db.$queryRaw<Array<{ id: string }>>`
        SELECT quasar.record_floor_asset_review(
          ${actorId}, ${input.floorId}, ${input.variant},
          ${input.embeddedSha256}::char(64), ${input.overlaySha256}::char(64),
          ${input.visualResult}, ${input.cornerAlignment}, ${input.decision},
          ${input.rationale}, ${input.evidenceRef}
        ) AS id
      `;
      return rows[0].id;
    },
  };
}
