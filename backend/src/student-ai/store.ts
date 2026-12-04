import { randomInt, randomUUID } from 'node:crypto';
import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import type { AiTaskState } from '../ai/contracts.js';
import { utcReplacements } from '../ai/sql-time.js';
import { HttpError } from '../middleware/errors.js';
import type {
  StudentConversation,
  StudentMessage,
  StudentResult,
  StudentStore,
  StudentTask,
} from './contracts.js';

type Row = Record<string, unknown>;
const leaseMs = 95_000;
const defaultTitle = '新的学习助手会话';
const active = "('queued','running')";
const iso = (value: unknown) => new Date(value as string | Date).toISOString();
function recoveryLockConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const wrapped = error as { original?: unknown; parent?: unknown };
  return [error, wrapped.original, wrapped.parent].some((source) => {
    if (!source || typeof source !== 'object') return false;
    const { code, errno } = source as { code?: unknown; errno?: unknown };
    return (
      code === 'ER_LOCK_DEADLOCK' ||
      code === 'ER_LOCK_WAIT_TIMEOUT' ||
      errno === 1213 ||
      errno === 1205
    );
  });
}
function json<T>(value: unknown): T {
  return (typeof value === 'string' ? JSON.parse(value) : value) as T;
}
function conversation(row: Row): StudentConversation {
  return {
    id: String(row.id),
    title: String(row.title),
    context: json(row.context_json),
    activeTaskId: row.active_task_id ? String(row.active_task_id) : null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
function task(row: Row): StudentTask {
  return {
    id: String(row.id),
    conversationId: String(row.conversation_id),
    messageId: String(row.message_id),
    state: row.state as AiTaskState,
    progress: String(row.progress),
    result: row.result_json == null ? null : json(row.result_json),
    errorCode: row.error_code == null ? null : String(row.error_code),
    errorMessage: row.error_message == null ? null : String(row.error_message),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}
const conversationSelect = `SELECT c.*, (SELECT t.id FROM student_ai_tasks t
  WHERE t.conversation_id=c.id AND t.state IN ${active} LIMIT 1) AS active_task_id
  FROM student_ai_conversations c`;
const taskSelect = 'SELECT t.* FROM student_ai_tasks t';
const labels: Record<AiTaskState, string> = {
  queued: '等待开始查询',
  running: '正在理解问题',
  completed: '查询完成',
  needs_clarification: '需要补充信息',
  failed: '查询失败',
  cancelled: '已取消',
};

export class SqlStudentStore implements StudentStore {
  constructor(private readonly db: Sequelize) {}

  private select(sql: string, replacements: Row, transaction?: Transaction) {
    return this.db.query<Row>(sql, {
      type: QueryTypes.SELECT,
      replacements: utcReplacements(replacements),
      ...(transaction ? { transaction } : {}),
    });
  }

  private write(sql: string, replacements: Row, transaction?: Transaction) {
    return this.db.query(sql, {
      replacements: utcReplacements(replacements),
      ...(transaction ? { transaction } : {}),
    });
  }

  private async update(sql: string, replacements: Row, transaction: Transaction) {
    const [, affected] = await this.db.query(sql, {
      type: QueryTypes.UPDATE,
      replacements: utcReplacements(replacements),
      transaction,
    });
    return affected;
  }

  private async lockOwner(owner: string, transaction: Transaction) {
    const rows = await this.select(
      "SELECT id FROM users WHERE id=:owner AND status='active' AND role='student' FOR UPDATE",
      { owner },
      transaction,
    );
    if (!rows.length) throw new HttpError(403, 'FORBIDDEN', '学生权限已失效');
  }

  private async lockConversation(owner: string, id: string, transaction: Transaction) {
    const rows = await this.select(
      'SELECT id FROM student_ai_conversations WHERE id=:id AND user_id=:owner FOR UPDATE',
      { id, owner },
      transaction,
    );
    if (!rows.length) throw new HttpError(404, 'NOT_FOUND', '会话不存在或无权访问');
  }

  // Locate without a lock, then lock owner -> conversation -> task on every mutation.
  // The caller already holds the owner lock, so its conversations cannot be deleted meanwhile.
  private async lockTask(owner: string, id: string, transaction: Transaction) {
    const locations = await this.select(
      `SELECT t.conversation_id FROM student_ai_tasks t
       JOIN student_ai_conversations c ON c.id=t.conversation_id
       WHERE t.id=:id AND c.user_id=:owner`,
      { id, owner },
      transaction,
    );
    if (!locations[0]) return undefined;
    const conversationId = String(locations[0].conversation_id);
    await this.lockConversation(owner, conversationId, transaction);
    const rows = await this.select(
      'SELECT * FROM student_ai_tasks WHERE id=:id AND conversation_id=:conversationId FOR UPDATE',
      { id, conversationId },
      transaction,
    );
    return rows[0];
  }

  async createConversation(owner: string) {
    return this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const id = randomUUID();
      const now = new Date();
      await this.write(
        `INSERT INTO student_ai_conversations (id,user_id,title,context_json,created_at,updated_at)
         VALUES (:id,:owner,:title,:context,:now,:now)`,
        { id, owner, title: defaultTitle, context: '{}', now },
        transaction,
      );
      return conversation({
        id,
        title: defaultTitle,
        context_json: {},
        created_at: now,
        updated_at: now,
      });
    });
  }

  async conversation(owner: string, id: string) {
    const rows = await this.select(`${conversationSelect} WHERE c.id=:id AND c.user_id=:owner`, {
      id,
      owner,
    });
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', '会话不存在或无权访问');
    return conversation(rows[0]);
  }

  async conversations(owner: string, page: number, pageSize: number) {
    const params = { owner, limit: pageSize, offset: (page - 1) * pageSize };
    const rows = await this.select(
      `${conversationSelect} WHERE c.user_id=:owner ORDER BY c.updated_at DESC,c.id ASC LIMIT :limit OFFSET :offset`,
      params,
    );
    const counts = await this.select(
      'SELECT COUNT(*) AS total FROM student_ai_conversations WHERE user_id=:owner',
      params,
    );
    return { items: rows.map(conversation), total: Number(counts[0]?.total ?? 0), page, pageSize };
  }

  async messages(owner: string, id: string, page: number, pageSize: number) {
    await this.conversation(owner, id);
    const params = { owner, id, limit: pageSize, offset: (page - 1) * pageSize };
    const rows = await this.select(
      `SELECT t.*,m.id AS source_message_id,m.content,m.request_id,m.created_at AS message_created_at
       FROM student_ai_messages m
       JOIN student_ai_conversations c ON c.id=m.conversation_id
       JOIN student_ai_tasks t ON t.message_id=m.id AND t.conversation_id=c.id
       WHERE c.id=:id AND c.user_id=:owner
       ORDER BY m.created_at ASC,m.id ASC LIMIT :limit OFFSET :offset`,
      params,
    );
    const counts = await this.select(
      `SELECT COUNT(*) AS total FROM student_ai_messages m
       JOIN student_ai_conversations c ON c.id=m.conversation_id WHERE c.id=:id AND c.user_id=:owner`,
      params,
    );
    return {
      items: rows.map((row): StudentMessage => ({
        id: String(row.source_message_id),
        conversationId: id,
        content: String(row.content),
        requestId: String(row.request_id),
        createdAt: iso(row.message_created_at),
        task: task(row),
      })),
      total: Number(counts[0]?.total ?? 0),
      page,
      pageSize,
    };
  }

  async enqueue(owner: string, id: string, content: string, requestId: string, perMinute: number) {
    return this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      await this.lockConversation(owner, id, transaction);
      // A retry always returns its original task, including after it becomes terminal.
      const duplicate = await this.select(
        `SELECT t.*,m.content AS request_content FROM student_ai_tasks t JOIN student_ai_messages m ON m.id=t.message_id
         WHERE m.conversation_id=:id AND m.request_id=:requestId FOR UPDATE`,
        { id, requestId },
        transaction,
      );
      if (duplicate[0]) {
        if (duplicate[0].request_content !== content) {
          throw new HttpError(409, 'CONFLICT', '请求编号已用于其他内容');
        }
        return task(duplicate[0]);
      }
      const busy = await this.select(
        `SELECT t.id FROM student_ai_tasks t JOIN student_ai_conversations c ON c.id=t.conversation_id
         WHERE c.user_id=:owner AND t.state IN ${active} ORDER BY t.conversation_id,t.id FOR UPDATE`,
        { owner },
        transaction,
      );
      if (busy.length)
        throw new HttpError(429, 'RATE_LIMITED', '已有查询任务正在执行，请等待完成或先取消');
      const now = new Date();
      const recent = await this.select(
        `SELECT COUNT(*) AS total FROM student_ai_messages m JOIN student_ai_conversations c ON c.id=m.conversation_id
         WHERE c.user_id=:owner AND m.created_at>=:since`,
        { owner, since: new Date(now.getTime() - 60_000) },
        transaction,
      );
      if (Number(recent[0]?.total ?? 0) >= perMinute)
        throw new HttpError(429, 'RATE_LIMITED', '查询提交过于频繁，请一分钟后重试');
      const messageId = randomUUID();
      const taskId = randomUUID();
      await this.write(
        `INSERT INTO student_ai_messages (id,conversation_id,content,request_id,created_at)
         VALUES (:messageId,:id,:content,:requestId,:now)`,
        { messageId, id, content, requestId, now },
        transaction,
      );
      await this.write(
        `INSERT INTO student_ai_tasks (id,conversation_id,message_id,state,progress,query_json,result_json,created_at,updated_at)
         VALUES (:taskId,:id,:messageId,'queued',:progress,NULL,NULL,:now,:now)`,
        { taskId, id, messageId, progress: labels.queued, now },
        transaction,
      );
      await this.write(
        `UPDATE student_ai_conversations SET title=IF(title=:defaultTitle,:title,title),updated_at=:now
         WHERE id=:id AND user_id=:owner`,
        { id, owner, defaultTitle, title: content.slice(0, 100), now },
        transaction,
      );
      return task({
        id: taskId,
        conversation_id: id,
        message_id: messageId,
        state: 'queued',
        progress: labels.queued,
        result_json: null,
        created_at: now,
        updated_at: now,
      });
    });
  }

  async task(owner: string, id: string) {
    const rows = await this.select(
      `${taskSelect} JOIN student_ai_conversations c ON c.id=t.conversation_id WHERE t.id=:id AND c.user_id=:owner`,
      { id, owner },
    );
    if (!rows[0]) throw new HttpError(404, 'NOT_FOUND', '查询任务不存在或无权访问');
    return task(rows[0]);
  }

  async claim(owner: string, id: string, executionId: string) {
    return this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const row = await this.lockTask(owner, id, transaction);
      if (!row || row.state !== 'queued') return false;
      const now = new Date();
      const queuedBefore = new Date(now.getTime() - leaseMs);
      // Old queued work must fail, never restart after an outage.
      await this.write(
        `${expiredUpdate} WHERE id=:id AND state='queued' AND created_at < :queuedBefore`,
        { id, now, queuedBefore },
        transaction,
      );
      const affected = await this.update(
        `UPDATE student_ai_tasks SET state='running',progress=:progress,execution_id=:executionId,
         lease_until=:lease,updated_at=:now WHERE id=:id AND state='queued' AND created_at>=:queuedBefore`,
        {
          id,
          progress: labels.running,
          executionId,
          lease: new Date(now.getTime() + leaseMs),
          now,
          queuedBefore,
        },
        transaction,
      );
      return affected === 1;
    });
  }

  async finish(
    owner: string,
    id: string,
    executionId: string,
    state: AiTaskState,
    result: StudentResult | null,
    error?: { code: string; message: string },
  ) {
    await this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const row = await this.lockTask(owner, id, transaction);
      if (!row) return;
      if (state === 'queued' || state === 'running')
        throw new HttpError(400, 'BAD_REQUEST', '只能保存终态查询结果');
      const verified = state === 'completed' || state === 'needs_clarification';
      if (verified && !result) throw new HttpError(400, 'BAD_REQUEST', '查询结果不能为空');
      const now = new Date();
      const affected = await this.update(
        `UPDATE student_ai_tasks SET state=:state,progress=:progress,result_json=:result,query_json=:query,
         error_code=:code,error_message=:message,execution_id=NULL,lease_until=NULL,updated_at=:now
         WHERE id=:id AND state='running' AND execution_id=:executionId AND lease_until > :now`,
        {
          id,
          executionId,
          state,
          progress: labels[state],
          result: verified ? JSON.stringify(result) : null,
          query: verified && result?.context.query ? JSON.stringify(result.context.query) : null,
          code: state === 'failed' ? (error?.code ?? null) : null,
          message: state === 'failed' ? (error?.message ?? null) : null,
          now,
        },
        transaction,
      );
      if (affected === 1 && verified && result) {
        await this.write(
          'UPDATE student_ai_conversations SET context_json=:context,updated_at=:now WHERE id=:id AND user_id=:owner',
          { id: String(row.conversation_id), owner, context: JSON.stringify(result.context), now },
          transaction,
        );
      }
    });
  }

  async cancel(owner: string, id: string) {
    return this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      const row = await this.lockTask(owner, id, transaction);
      if (!row) throw new HttpError(404, 'NOT_FOUND', '查询任务不存在或无权访问');
      if (row.state !== 'queued' && row.state !== 'running') return task(row);
      const now = new Date();
      await this.write(
        `UPDATE student_ai_tasks SET state='cancelled',progress=:progress,query_json=NULL,result_json=NULL,
         error_code=NULL,error_message=NULL,execution_id=NULL,lease_until=NULL,updated_at=:now
         WHERE id=:id AND state IN ${active}`,
        { id, progress: labels.cancelled, now },
        transaction,
      );
      return task({
        ...row,
        state: 'cancelled',
        progress: labels.cancelled,
        result_json: null,
        error_code: null,
        error_message: null,
        updated_at: now,
      });
    });
  }

  async deleteConversation(owner: string, id: string) {
    await this.db.transaction(async (transaction) => {
      await this.lockOwner(owner, transaction);
      await this.lockConversation(owner, id, transaction);
      const busy = await this.select(
        `SELECT id FROM student_ai_tasks WHERE conversation_id=:id AND state IN ${active} ORDER BY id FOR UPDATE`,
        { id },
        transaction,
      );
      if (busy.length) throw new HttpError(409, 'CONFLICT', '请先取消会话中的活动任务');
      for (const table of ['student_ai_tasks', 'student_ai_messages']) {
        await this.write(`DELETE FROM ${table} WHERE conversation_id=:id`, { id }, transaction);
      }
      await this.write(
        'DELETE FROM student_ai_conversations WHERE id=:id AND user_id=:owner',
        { id, owner },
        transaction,
      );
    });
  }

  async recoverExpired() {
    const now = new Date();
    // Concurrent recovery/claim/finish may collide on the task state indexes.
    // Retry only this idempotent autocommit statement, never replay a task.
    for (let attempt = 1; ; attempt++) {
      try {
        await this.write(
          `${expiredUpdate} WHERE (state='running' AND lease_until <= :now)
           OR (state='queued' AND created_at < :queuedBefore)`,
          { now, queuedBefore: new Date(now.getTime() - leaseMs) },
        );
        return;
      } catch (error) {
        // Three total attempts; keep the original cutoff and propagate the last error.
        if (attempt >= 3 || !recoveryLockConflict(error)) throw error;
        await new Promise<void>((resolve) => setTimeout(resolve, 10 * attempt + randomInt(0, 20)));
      }
    }
  }
}

const expiredUpdate = `UPDATE student_ai_tasks SET state='failed',progress='执行已中断',
  error_code='AI_INTERRUPTED',error_message='服务重启或任务租约过期，请重新查询',
  query_json=NULL,result_json=NULL,execution_id=NULL,lease_until=NULL,updated_at=:now`;
