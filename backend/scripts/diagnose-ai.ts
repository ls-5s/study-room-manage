import { createDatabase } from '../src/config/database.js';
import { loadRuntimeConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { SqlAiStore } from '../src/ai/store.js';
import type { AiOperationsService } from '../src/ai/service.js';
import { QueryTypes } from 'sequelize';
import { randomUUID } from 'node:crypto';
import { createLogger } from '../src/lib/logger.js';

const config = loadRuntimeConfig();
const db = createDatabase(config.database);
const logger = createLogger({ sink: (_level, line) => {
  if (line.includes('ai.')) process.stdout.write(line + '\n');
} });
const app = createApp({ database: db, auth: config.auth, ai: config.ai, jobsEnabled: false, logger });
const service = app.locals.aiOperations as AiOperationsService;
const store = new SqlAiStore(db.sequelize);
try {
  const admins = await db.sequelize.query<{ id: string }>(
    "SELECT CAST(id AS CHAR) AS id FROM users WHERE role='super_admin' AND status='active' ORDER BY id LIMIT 1",
    { type: QueryTypes.SELECT },
  );
  const owner = admins[0]?.id;
  if (!owner) throw new Error('No active administrator');
  const conversation = await store.createConversation(owner);
  const question = process.argv[2] || '最近七天哪个自习室失约最多？';
  const task = await service.submit(owner, conversation.id, question, randomUUID(), async () => {});
  let result = await store.task(owner, task.id);
  while (result.state === 'queued' || result.state === 'running') {
    await new Promise(resolve => setTimeout(resolve, 500));
    result = await store.task(owner, task.id);
  }
  console.log(JSON.stringify({ state: result.state, errorCode: result.errorCode, error: result.errorMessage, evidence: result.result.evidence.map(e => ({ id: e.id, query: e.query, facts: e.facts.length })), clarification: result.result.clarification }));
  if (result.reportId) {
    const report = await store.report(owner, result.reportId);
    console.log(JSON.stringify({ title: report.narrative.title, findings: report.narrative.findings, usage: report.usage }));
  }
  await store.deleteConversation(owner, conversation.id);
} finally {
  await service.stop();
  await db.close();
}
