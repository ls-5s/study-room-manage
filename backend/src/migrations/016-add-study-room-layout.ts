import type { Migration } from './types.js';

export const addStudyRoomLayoutMigration: Migration = {
  id: '016',
  name: 'add-study-room-layout',
  async up(execute) {
    await execute(`
      ALTER TABLE study_rooms
        ADD COLUMN background_image_path VARCHAR(512) NULL AFTER description,
        ADD COLUMN background_mime_type VARCHAR(32) NULL AFTER background_image_path,
        ADD COLUMN background_width INT UNSIGNED NULL AFTER background_mime_type,
        ADD COLUMN background_height INT UNSIGNED NULL AFTER background_width,
        ADD COLUMN layout_version INT UNSIGNED NOT NULL DEFAULT 0 AFTER background_height
    `);
    await execute(`
      ALTER TABLE seats
        ADD COLUMN position_x DECIMAL(9, 6) NULL AFTER column_no,
        ADD COLUMN position_y DECIMAL(9, 6) NULL AFTER position_x,
        ADD COLUMN archived_at DATETIME NULL AFTER remark,
        ADD KEY seats_room_archived (room_id, archived_at)
    `);
    await execute(`
      UPDATE seats s
      INNER JOIN study_rooms r ON r.id = s.room_id
      SET
        s.position_x = ROUND((s.column_no - 0.5) / r.grid_columns, 6),
        s.position_y = ROUND((s.row_no - 0.5) / r.grid_rows, 6)
      WHERE s.position_x IS NULL OR s.position_y IS NULL
    `);
  },
  async down(execute) {
    await execute(`
      ALTER TABLE seats
        DROP INDEX seats_room_archived,
        DROP COLUMN archived_at,
        DROP COLUMN position_y,
        DROP COLUMN position_x
    `);
    await execute(`
      ALTER TABLE study_rooms
        DROP COLUMN layout_version,
        DROP COLUMN background_height,
        DROP COLUMN background_width,
        DROP COLUMN background_mime_type,
        DROP COLUMN background_image_path
    `);
  },
};
