import { QueryTypes, type Sequelize } from 'sequelize';
import { createAuditLogsMigration } from './002-create-audit-logs.js';
import { createAuthTablesMigration } from './001-create-auth-tables.js';
import { addSuperAdminRoleMigration } from './003-add-super-admin-role.js';
import { createStudyRoomTablesMigration } from './004-create-study-room-tables.js';
import { fixSeatBatchIndexMigration } from './005-fix-seat-batch-index.js';
import { createReservationTablesMigration } from './006-create-reservation-tables.js';
import { addRoomCheckInNonceMigration } from './007-add-room-check-in-nonce.js';
import { createSystemSettingsMigration } from './008-create-system-settings.js';
import { createViolationsMigration } from './009-create-violations.js';
import { createFeedbackTicketsMigration } from './010-create-feedback-tickets.js';
import { createStatisticsTablesMigration } from './011-create-statistics-tables.js';
import { seedOperationalSettingsMigration } from './012-seed-operational-settings.js';
import { sessionCreatedAtPrecisionMigration } from './013-session-created-at-precision.js';
import { createAiOperationsMigration } from './014-create-ai-operations.js';
import { addStudyRoomLayoutMigration } from './016-add-study-room-layout.js';
import { addRoomLayoutElementsMigration } from './017-add-room-layout-elements.js';
import { createStudentAiMigration } from './018-create-student-ai.js';
import type { Migration } from './types.js';
import type { MigrationSqlExecutor } from './types.js';

export const migrations: readonly Migration[] = [
  createAuthTablesMigration,
  createAuditLogsMigration,
  addSuperAdminRoleMigration,
  createStudyRoomTablesMigration,
  fixSeatBatchIndexMigration,
  createReservationTablesMigration,
  addRoomCheckInNonceMigration,
  createSystemSettingsMigration,
  createViolationsMigration,
  createFeedbackTicketsMigration,
  createStatisticsTablesMigration,
  seedOperationalSettingsMigration,
  sessionCreatedAtPrecisionMigration,
  createAiOperationsMigration,
  addStudyRoomLayoutMigration,
  addRoomLayoutElementsMigration,
  createStudentAiMigration,
];

export async function runMigrations(
  sequelize: Sequelize,
  executeAdmin: MigrationSqlExecutor,
): Promise<string[]> {
  await executeAdmin(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(32) NOT NULL PRIMARY KEY,
      name VARCHAR(128) NOT NULL,
      applied_at DATETIME NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const applied: string[] = [];
  for (const migration of migrations) {
    const rows = await sequelize.query<{ id: string }>(
      'SELECT id FROM schema_migrations WHERE id = :id LIMIT 1',
      { type: QueryTypes.SELECT, replacements: { id: migration.id } },
    );
    if (rows.length > 0) continue;

    await migration.up(executeAdmin);
    await sequelize.query(
      'INSERT INTO schema_migrations (id, name, applied_at) VALUES (:id, :name, :appliedAt)',
      {
        replacements: {
          id: migration.id,
          name: migration.name,
          appliedAt: new Date(),
        },
      },
    );
    applied.push(`${migration.id}-${migration.name}`);
  }

  return applied;
}
