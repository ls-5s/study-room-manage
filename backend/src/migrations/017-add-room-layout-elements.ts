import type { Migration } from './types.js';

export const addRoomLayoutElementsMigration: Migration = {
  id: '017',
  name: 'add-room-layout-elements',
  async up(execute) {
    await execute(`
      ALTER TABLE study_rooms
        ADD COLUMN layout_elements_json JSON NULL AFTER layout_version
    `);
    await execute(`
      ALTER TABLE study_rooms
        DROP COLUMN background_image_path,
        DROP COLUMN background_mime_type,
        DROP COLUMN background_width,
        DROP COLUMN background_height
    `);
  },
  async down(execute) {
    await execute(`
      ALTER TABLE study_rooms
        ADD COLUMN background_image_path VARCHAR(512) NULL AFTER description,
        ADD COLUMN background_mime_type VARCHAR(32) NULL AFTER background_image_path,
        ADD COLUMN background_width INT UNSIGNED NULL AFTER background_mime_type,
        ADD COLUMN background_height INT UNSIGNED NULL AFTER background_width
    `);
    await execute('ALTER TABLE study_rooms DROP COLUMN layout_elements_json');
  },
};
