import type { Migration } from './types.js';

const suffix = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
export const createAiOperationsMigration: Migration = {
  id: '014', name: 'create-ai-operations',
  async up(execute) {
    await execute(`CREATE TABLE IF NOT EXISTS ai_conversations (
      id CHAR(36) NOT NULL PRIMARY KEY, user_id BIGINT UNSIGNED NOT NULL,
      title VARCHAR(120) NOT NULL, context_json JSON NOT NULL,
      created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
      KEY idx_ai_conversation_owner (user_id, updated_at),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT
    ) ${suffix}`);
    await execute(`CREATE TABLE IF NOT EXISTS ai_messages (
      id CHAR(36) NOT NULL PRIMARY KEY, conversation_id CHAR(36) NOT NULL,
      content TEXT NOT NULL, request_id CHAR(36) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      UNIQUE KEY uk_ai_message_request (conversation_id, request_id),
      KEY idx_ai_message_conversation (conversation_id, created_at),
      FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE RESTRICT
    ) ${suffix}`);
    await execute(`CREATE TABLE IF NOT EXISTS ai_tasks (
      id CHAR(36) NOT NULL PRIMARY KEY, conversation_id CHAR(36) NOT NULL,
      message_id CHAR(36) NOT NULL, state VARCHAR(24) NOT NULL, progress VARCHAR(160) NOT NULL,
      execution_id CHAR(36) NULL, lease_until DATETIME(3) NULL,
      error_code VARCHAR(64) NULL, error_message VARCHAR(300) NULL,
      result_json JSON NOT NULL, created_at DATETIME(3) NOT NULL, updated_at DATETIME(3) NOT NULL,
      UNIQUE KEY uk_ai_task_message (message_id), KEY idx_ai_task_state (state, lease_until),
      FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE RESTRICT,
      FOREIGN KEY (message_id) REFERENCES ai_messages(id) ON DELETE RESTRICT
    ) ${suffix}`);
    await execute(`CREATE TABLE IF NOT EXISTS ai_reports (
      id CHAR(36) NOT NULL PRIMARY KEY, conversation_id CHAR(36) NOT NULL,
      message_id CHAR(36) NOT NULL, task_id CHAR(36) NOT NULL,
      question TEXT NOT NULL, model VARCHAR(120) NOT NULL,
      narrative_json JSON NOT NULL, evidence_json JSON NOT NULL,
      context_json JSON NOT NULL, usage_json JSON NOT NULL, generated_at DATETIME(3) NOT NULL,
      UNIQUE KEY uk_ai_report_task (task_id), KEY idx_ai_report_conversation (conversation_id, generated_at),
      FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE RESTRICT,
      FOREIGN KEY (message_id) REFERENCES ai_messages(id) ON DELETE RESTRICT,
      FOREIGN KEY (task_id) REFERENCES ai_tasks(id) ON DELETE RESTRICT
    ) ${suffix}`);
  },
  async down(execute) {
    for (const table of ['ai_reports', 'ai_tasks', 'ai_messages', 'ai_conversations']) {
      await execute(`DROP TABLE IF EXISTS ${table}`);
    }
  },
};
