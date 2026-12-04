import type { Migration } from './types.js';

const suffix = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

export const createStudentAiMigration: Migration = {
  id: '018',
  name: 'create-student-ai',
  async up(execute) {
    await execute(`CREATE TABLE IF NOT EXISTS student_ai_conversations (
      id CHAR(36) NOT NULL PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(120) NOT NULL, context_json JSON NOT NULL,
      created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
      KEY idx_student_ai_conversation_owner (user_id, updated_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT
    ) ${suffix}`);
    await execute(`CREATE TABLE IF NOT EXISTS student_ai_messages (
      id CHAR(36) NOT NULL PRIMARY KEY, conversation_id CHAR(36) NOT NULL,
      content TEXT NOT NULL, request_id CHAR(36) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      UNIQUE KEY uk_student_ai_message_request (conversation_id, request_id),
      KEY idx_student_ai_message_conversation (conversation_id, created_at),
      FOREIGN KEY (conversation_id) REFERENCES student_ai_conversations(id) ON DELETE RESTRICT
    ) ${suffix}`);
    await execute(`CREATE TABLE IF NOT EXISTS student_ai_tasks (
      id CHAR(36) NOT NULL PRIMARY KEY, conversation_id CHAR(36) NOT NULL,
      message_id CHAR(36) NOT NULL, state VARCHAR(24) NOT NULL, progress VARCHAR(160) NOT NULL,
      execution_id CHAR(36) NULL, lease_until DATETIME(3) NULL,
      error_code VARCHAR(64) NULL, error_message VARCHAR(300) NULL,
      query_json JSON NULL, result_json JSON NULL,
      created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
      UNIQUE KEY uk_student_ai_task_message (message_id),
      KEY idx_student_ai_task_conversation (conversation_id, state),
      KEY idx_student_ai_task_state (state, lease_until),
      KEY idx_student_ai_task_queued (state, created_at),
      FOREIGN KEY (conversation_id) REFERENCES student_ai_conversations(id) ON DELETE RESTRICT,
      FOREIGN KEY (message_id) REFERENCES student_ai_messages(id) ON DELETE RESTRICT
    ) ${suffix}`);
  },
  async down(execute) {
    for (const table of ['student_ai_tasks', 'student_ai_messages', 'student_ai_conversations']) {
      await execute(`DROP TABLE IF EXISTS ${table}`);
    }
  },
};
