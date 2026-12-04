import { randomUUID } from 'node:crypto';
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { HttpError } from '../middleware/errors.js';
import { utcReplacements } from './sql-time.js';
import type { AiContext, AiEvidence, AiNarrative, AiTaskResult, AiTaskState } from './contracts.js';

export interface AiConversation { id: string; userId: string; title: string; context: AiContext; activeTaskId: string | null; createdAt: string; updatedAt: string; }
export interface AiMessage { id: string; conversationId: string; content: string; taskId: string | null; reportId: string | null; createdAt: string;
  reply?: { state: AiTaskState; errorMessage: string | null; partialAnswer?: string; clarification?: AiTaskResult['clarification']; narrative?: AiNarrative; generatedAt?: string };
}
export interface AiTask { id: string; conversationId: string; messageId: string; state: AiTaskState; progress: string; errorCode: string | null; errorMessage: string | null; reportId: string | null; result: AiTaskResult; createdAt: string; updatedAt: string; }
export interface AiReport { id: string; conversationId: string; messageId: string; question: string; model: string; generatedAt: string; narrative: AiNarrative; evidence: AiEvidence[]; context: AiContext; usage: { promptTokens: number; completionTokens: number }; }
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number; }
export interface AiStore {
  createConversation(owner: string): Promise<AiConversation>;
  conversations(owner: string, page: number, pageSize: number, search: string): Promise<Page<AiConversation>>;
  conversation(owner: string, id: string): Promise<AiConversation>;
  messages(owner: string, id: string, page: number, pageSize: number): Promise<Page<AiMessage>>;
  enqueue(owner: string, id: string, content: string, requestId: string, limits: { perMinute: number; maxActiveTasks: number }): Promise<AiTask>;
  task(owner: string, id: string): Promise<AiTask>;
  claim(owner: string, id: string, executionId: string): Promise<boolean>;
  progress(id: string, executionId: string, progress: string, result: AiTaskResult): Promise<void>;
  finish(owner: string, id: string, executionId: string, state: AiTaskState, result: AiTaskResult, report?: AiReport, error?: { code: string; message: string }): Promise<void>;
  cancel(owner: string, id: string): Promise<AiTask>;
  report(owner: string, id: string): Promise<AiReport>;
  deleteConversation(owner: string, id: string): Promise<void>;
  deleteReport(owner: string, id: string): Promise<void>;
  recoverExpired(): Promise<void>;
}

type Row = Record<string, unknown>;
const iso = (value: unknown) => new Date(value as string | Date).toISOString();
function json<T>(value: unknown): T { return (typeof value === 'string' ? JSON.parse(value) : value) as T; }
function conversation(row: Row): AiConversation {
  return { id: String(row.id), userId: String(row.user_id), title: String(row.title), context: json(row.context_json),
    activeTaskId: row.active_task_id ? String(row.active_task_id) : null, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}
function task(row: Row): AiTask {
  return { id: String(row.id), conversationId: String(row.conversation_id), messageId: String(row.message_id),
    state: row.state as AiTaskState, progress: String(row.progress), errorCode: row.error_code ? String(row.error_code) : null,
    errorMessage: row.error_message ? String(row.error_message) : null, reportId: row.report_id ? String(row.report_id) : null,
    result: json(row.result_json), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
}
const active = "('queued','running')";
const taskSelect = 'SELECT t.*, r.id AS report_id FROM ai_tasks t LEFT JOIN ai_reports r ON r.task_id=t.id';
const conversationSelect = `SELECT c.*, (SELECT t.id FROM ai_tasks t WHERE t.conversation_id=c.id AND t.state IN ${active} LIMIT 1) AS active_task_id FROM ai_conversations c`;

export class SqlAiStore implements AiStore {
  constructor(private readonly db: Sequelize) {}
  private select(sql: string, replacements: Record<string, unknown>, transaction?: Transaction) {
    return this.db.query<Row>(sql, { type: QueryTypes.SELECT, replacements: utcReplacements(replacements), ...(transaction ? { transaction } : {}) });
  }
  private write(sql: string, replacements: Record<string, unknown>, transaction?: Transaction) {
    return this.db.query(sql, { replacements: utcReplacements(replacements), ...(transaction ? { transaction } : {}) });
  }
  async conversation(owner: string, id: string) {
    const rows = await this.select(`${conversationSelect} WHERE c.id=:id AND c.user_id=:owner`, { id, owner });
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', '分析会话不存在或无权访问');
    return conversation(rows[0]);
  }
  async createConversation(owner: string) {
    const id = randomUUID(); const now = new Date();
    await this.write('INSERT INTO ai_conversations (id,user_id,title,context_json,created_at,updated_at) VALUES (:id,:owner,:title,:context,:now,:now)',
      { id, owner, title: '新的运营分析', context: '{}', now });
    return this.conversation(owner, id);
  }
  async conversations(owner: string, page: number, pageSize: number, search: string) {
    const params = { owner, search: `%${search.replace(/[\\%_]/g, '\\$&')}%`, offset: (page - 1) * pageSize, limit: pageSize };
    const rows = await this.select(`${conversationSelect} WHERE c.user_id=:owner AND c.title LIKE :search ORDER BY c.updated_at DESC,c.id LIMIT :limit OFFSET :offset`, params);
    const counts = await this.select('SELECT COUNT(*) AS total FROM ai_conversations WHERE user_id=:owner AND title LIKE :search', params);
    return { items: rows.map(conversation), total: Number(counts[0]?.total ?? 0), page, pageSize };
  }
  async messages(owner: string, id: string, page: number, pageSize: number) {
    await this.conversation(owner, id);
    const rows = await this.select(`SELECT m.*,t.id AS task_id,t.state AS task_state,t.error_message,t.result_json,r.id AS report_id,r.narrative_json,r.generated_at FROM ai_messages m
      LEFT JOIN ai_tasks t ON t.message_id=m.id LEFT JOIN ai_reports r ON r.message_id=m.id
      WHERE m.conversation_id=:id ORDER BY m.created_at ASC,m.id ASC LIMIT :limit OFFSET :offset`, { id, limit: pageSize, offset: (page - 1) * pageSize });
    const counts = await this.select('SELECT COUNT(*) AS total FROM ai_messages WHERE conversation_id=:id', { id });
    return { items: rows.map((row): AiMessage => ({ id: String(row.id), conversationId: id, content: String(row.content),
      taskId: row.task_id ? String(row.task_id) : null, reportId: row.report_id ? String(row.report_id) : null, createdAt: iso(row.created_at),
      ...(row.task_state ? { reply: { state: row.task_state as AiTaskState, errorMessage: row.error_message ? String(row.error_message) : null,
        ...(row.result_json ? { clarification: json<AiTaskResult>(row.result_json).clarification, partialAnswer: json<AiTaskResult>(row.result_json).partialAnswer } : {}),
        ...(row.narrative_json ? { narrative: json<AiNarrative>(row.narrative_json), generatedAt: iso(row.generated_at) } : {}),
      } } : {}),
    })), total: Number(counts[0]?.total ?? 0), page, pageSize };
  }
  private async lockOwner(owner: string, transaction: Transaction) {
    const rows = await this.select("SELECT id FROM users WHERE id=:owner AND status='active' AND role IN ('admin','super_admin') FOR UPDATE", { owner }, transaction);
    if (!rows.length) throw new HttpError(403, 'FORBIDDEN', '管理员权限已失效');
  }
  async enqueue(owner: string, id: string, content: string, requestId: string, limits: { perMinute: number; maxActiveTasks: number }) {
    const taskId = await this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const rows = await this.select('SELECT id FROM ai_conversations WHERE id=:id AND user_id=:owner FOR UPDATE', { id, owner }, transaction);
      if (!rows.length) throw new HttpError(404, 'NOT_FOUND', '分析会话不存在或无权访问');
      const duplicate = await this.select('SELECT t.id FROM ai_tasks t JOIN ai_messages m ON m.id=t.message_id WHERE m.conversation_id=:id AND m.request_id=:requestId', { id, requestId }, transaction);
      if (duplicate[0]) return String(duplicate[0].id);
      const busy = await this.select(`SELECT t.id FROM ai_tasks t JOIN ai_conversations c ON c.id=t.conversation_id WHERE c.user_id=:owner AND t.state IN ${active}`, { owner }, transaction);
      const conversationBusy = await this.select(`SELECT id FROM ai_tasks WHERE conversation_id=:id AND state IN ${active}`, { id }, transaction);
      if (conversationBusy.length) throw new HttpError(409, 'CONFLICT', '当前会话仍在分析，请等待完成或先取消');
      if (busy.length >= limits.maxActiveTasks) throw new HttpError(429, 'RATE_LIMITED', '活动分析任务已达到上限，请稍后重试');
      const recent = await this.select('SELECT COUNT(*) AS total FROM ai_messages m JOIN ai_conversations c ON c.id=m.conversation_id WHERE c.user_id=:owner AND m.created_at>=:since', { owner, since: new Date(Date.now() - 60_000) }, transaction);
      if (Number(recent[0]?.total ?? 0) >= limits.perMinute) throw new HttpError(429, 'RATE_LIMITED', '分析提交过于频繁，请一分钟后重试');
      const messageId = randomUUID(); const idTask = randomUUID(); const now = new Date();
      await this.write('INSERT INTO ai_messages (id,conversation_id,content,request_id,created_at) VALUES (:messageId,:id,:content,:requestId,:now)', { messageId, id, content, requestId, now }, transaction);
      await this.write("INSERT INTO ai_tasks (id,conversation_id,message_id,state,progress,result_json,created_at,updated_at) VALUES (:idTask,:id,:messageId,'queued','等待开始分析',:result,:now,:now)", { idTask, id, messageId, result: '{"evidence":[]}', now }, transaction);
      await this.write('UPDATE ai_conversations SET title=IF(title=:defaultTitle,:title,title),updated_at=:now WHERE id=:id', { defaultTitle: '新的运营分析', title: content.slice(0, 100), now, id }, transaction);
      return idTask;
    });
    return this.task(owner, taskId);
  }
  async task(owner: string, id: string) {
    const rows = await this.select(`${taskSelect} JOIN ai_conversations c ON c.id=t.conversation_id WHERE t.id=:id AND c.user_id=:owner`, { id, owner });
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', '分析任务不存在或无权访问');
    return task(rows[0]);
  }
  async claim(owner: string, id: string, executionId: string) {
    return this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const rows = await this.select("SELECT t.id FROM ai_tasks t JOIN ai_conversations c ON c.id=t.conversation_id WHERE t.id=:id AND c.user_id=:owner AND t.state='queued' FOR UPDATE", { id, owner }, transaction);
      if (!rows.length) return false;
      await this.write("UPDATE ai_tasks SET state='running',progress='正在理解问题',execution_id=:executionId,lease_until=:lease,updated_at=:now WHERE id=:id", { id, executionId, now: new Date(), lease: new Date(Date.now() + 95_000) }, transaction);
      return true;
    });
  }
  async progress(id: string, executionId: string, progress: string, result: AiTaskResult) {
    await this.write("UPDATE ai_tasks SET progress=:progress,result_json=:result,updated_at=:now WHERE id=:id AND execution_id=:executionId AND state='running' AND lease_until > :now", { id, executionId, progress, result: JSON.stringify(result), now: new Date() });
  }
  async finish(owner: string, id: string, executionId: string, state: AiTaskState, result: AiTaskResult, report?: AiReport, error?: { code: string; message: string }) {
    await this.db.transaction(async (transaction) => {
      // Finish and cancel use the same owner -> task locking order.
      await this.lockOwner(owner, transaction);
      const rows = await this.select("SELECT t.* FROM ai_tasks t JOIN ai_conversations c ON c.id=t.conversation_id WHERE t.id=:id AND c.user_id=:owner AND t.execution_id=:executionId AND t.state='running' AND t.lease_until > :now FOR UPDATE", { id, owner, executionId, now: new Date() }, transaction);
      if (!rows[0]) return;
      if (report) {
        await this.write(`INSERT INTO ai_reports (id,conversation_id,message_id,task_id,question,model,narrative_json,evidence_json,context_json,usage_json,generated_at)
          VALUES (:reportId,:conversationId,:messageId,:id,:question,:model,:narrative,:evidence,:context,:usage,:generatedAt)`, {
          id, reportId: report.id, conversationId: report.conversationId, messageId: report.messageId, question: report.question,
          model: report.model, narrative: JSON.stringify(report.narrative), evidence: JSON.stringify(report.evidence),
          context: JSON.stringify(report.context), usage: JSON.stringify(report.usage), generatedAt: new Date(report.generatedAt),
        }, transaction);
        await this.write('UPDATE ai_conversations SET context_json=:context,updated_at=:now WHERE id=:conversationId', { context: JSON.stringify(report.context), now: new Date(), conversationId: report.conversationId }, transaction);
      }
      if (!report && state === 'needs_clarification' && result.context) {
        await this.write('UPDATE ai_conversations SET context_json=:context,updated_at=:now WHERE id=:conversationId', { context: JSON.stringify(result.context), now: new Date(), conversationId: String(rows[0].conversation_id) }, transaction);
      }
      const labels: Record<AiTaskState, string> = { queued: '等待分析', running: '正在分析', needs_clarification: '需要补充信息', completed: '分析完成', failed: '分析失败', cancelled: '已取消' };
      await this.write('UPDATE ai_tasks SET state=:state,progress=:progress,result_json=:result,error_code=:code,error_message=:message,lease_until=NULL,updated_at=:now WHERE id=:id', {
        id, state, progress: labels[state], result: JSON.stringify(result), code: error?.code ?? null, message: error?.message ?? null, now: new Date(),
      }, transaction);
    });
  }
  async cancel(owner: string, id: string) {
    await this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const rows = await this.select('SELECT t.id FROM ai_tasks t JOIN ai_conversations c ON c.id=t.conversation_id WHERE t.id=:id AND c.user_id=:owner FOR UPDATE', { id, owner }, transaction);
      if (!rows.length) throw new HttpError(404, 'NOT_FOUND', '分析任务不存在或无权访问');
      await this.write(`UPDATE ai_tasks SET state='cancelled',progress='已取消',lease_until=NULL,updated_at=:now WHERE id=:id AND state IN ${active}`, { id, now: new Date() }, transaction);
    });
    return this.task(owner, id);
  }
  async report(owner: string, id: string): Promise<AiReport> {
    const rows = await this.select('SELECT r.* FROM ai_reports r JOIN ai_conversations c ON c.id=r.conversation_id WHERE r.id=:id AND c.user_id=:owner', { id, owner });
    const row = rows[0]; if (!row) throw new HttpError(404, 'NOT_FOUND', '报告不存在或无权访问');
    return { id, conversationId: String(row.conversation_id), messageId: String(row.message_id), question: String(row.question), model: String(row.model),
      generatedAt: iso(row.generated_at), narrative: json(row.narrative_json), evidence: json(row.evidence_json), context: json(row.context_json), usage: json(row.usage_json) };
  }
  async deleteConversation(owner: string, id: string) {
    await this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const rows = await this.select('SELECT id FROM ai_conversations WHERE id=:id AND user_id=:owner FOR UPDATE', { id, owner }, transaction);
      if (!rows.length) throw new HttpError(404, 'NOT_FOUND', '会话不存在或无权访问');
      const busy = await this.select(`SELECT id FROM ai_tasks WHERE conversation_id=:id AND state IN ${active}`, { id }, transaction);
      if (busy.length) throw new HttpError(409, 'CONFLICT', '请先取消会话中的活动任务');
      for (const table of ['ai_reports', 'ai_tasks', 'ai_messages']) await this.write(`DELETE FROM ${table} WHERE conversation_id=:id`, { id }, transaction);
      await this.write('DELETE FROM ai_conversations WHERE id=:id', { id }, transaction);
    });
  }
  async deleteReport(owner: string, id: string) {
    await this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const rows = await this.select('SELECT r.id,r.task_id FROM ai_reports r JOIN ai_conversations c ON c.id=r.conversation_id WHERE r.id=:id AND c.user_id=:owner FOR UPDATE', { id, owner }, transaction);
      if (!rows.length) throw new HttpError(404, 'NOT_FOUND', '报告不存在或无权访问');
      await this.write('DELETE FROM ai_reports WHERE id=:id', { id }, transaction);
      await this.write('UPDATE ai_tasks SET result_json=:result WHERE id=:taskId', { taskId: String(rows[0]!.task_id), result: '{"evidence":[]}' }, transaction);
    });
  }
  async recoverExpired() {
    // Do not interrupt another live execution. Queued tasks are never replayed on startup.
    await this.write(`UPDATE ai_tasks SET state='failed',progress='执行已中断',error_code='AI_INTERRUPTED',error_message='服务重启或任务租约过期，请重新查询',lease_until=NULL,updated_at=:now
      WHERE (state='running' AND lease_until <= :now) OR (state='queued' AND created_at < :queuedBefore)`, { now: new Date(), queuedBefore: new Date(Date.now() - 95_000) });
  }
}
