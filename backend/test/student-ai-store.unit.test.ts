import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryTypes, type Sequelize } from 'sequelize';
import type { AiTaskState } from '../src/ai/contracts.js';
import { HttpError } from '../src/middleware/errors.js';
import { migrations } from '../src/migrations/index.js';
import { createStudentAiMigration } from '../src/migrations/018-create-student-ai.js';
import type { StudentResult, StudentStore } from '../src/student-ai/contracts.js';
import { SqlStudentStore } from '../src/student-ai/store.js';

type Row = Record<string, unknown>;
interface Call {
  sql: string;
  params: Row;
  type: unknown;
  transaction: unknown;
}
interface Step {
  sql: RegExp;
  rows?: Row[];
  affected?: number;
  check?: (call: Call) => void;
  respond?: (call: Call) => unknown;
}

// Fail closed: every database call must match the next expected operation.
// Tests inspect bound values, transaction identity, lock order and CAS predicates.
function fixture(steps: Step[]) {
  const remaining = [...steps];
  const calls: Call[] = [];
  const transaction = {};
  let inTransaction = false;
  let commits = 0;
  let rollbacks = 0;
  const db = {
    async transaction<T>(run: (value: unknown) => Promise<T>) {
      assert.equal(inTransaction, false);
      inTransaction = true;
      try {
        const result = await run(transaction);
        commits++;
        return result;
      } catch (error) {
        rollbacks++;
        throw error;
      } finally {
        inTransaction = false;
      }
    },
    async query(
      sql: string,
      options: { replacements: Row; type?: unknown; transaction?: unknown },
    ) {
      const call = {
        sql: sql.replace(/\s+/g, ' ').trim(),
        params: options.replacements,
        type: options.type,
        transaction: options.transaction,
      };
      calls.push(call);
      const step = remaining.shift();
      assert.ok(step, `Unexpected query: ${call.sql}`);
      assert.match(call.sql, step.sql);
      assert.equal(options.transaction, inTransaction ? transaction : undefined);
      for (const value of Object.values(options.replacements))
        assert.equal(value instanceof Date, false, 'dates must use UTC text replacements');
      step.check?.(call);
      if (step.respond) return step.respond(call);
      return options.type === QueryTypes.SELECT
        ? (step.rows ?? [])
        : [undefined, step.affected ?? 1];
    },
  };
  const store: StudentStore = new SqlStudentStore(db as unknown as Sequelize);
  return {
    store,
    calls,
    transaction,
    get commits() {
      return commits;
    },
    get rollbacks() {
      return rollbacks;
    },
    done() {
      assert.equal(remaining.length, 0, 'all expected database calls were made');
    },
  };
}

const now = new Date('2026-12-02T03:00:00.000Z');
const stamp = '2026-12-02 03:00:00.000';
const taskRow = (state: AiTaskState = 'queued'): Row => ({
  id: 'task',
  conversation_id: 'conversation',
  message_id: 'message',
  state,
  progress: 'progress',
  result_json: null,
  error_code: null,
  error_message: null,
  execution_id: state === 'running' ? 'execution' : null,
  lease_until: new Date(now.getTime() + 95_000),
  created_at: now,
  updated_at: now,
});
const conversationRow: Row = {
  id: 'conversation',
  user_id: '7',
  title: '我的查询',
  context_json: '{}',
  active_task_id: 'task',
  created_at: now,
  updated_at: now,
};
const result: StudentResult = {
  answer: '找到可预约座位',
  generatedAt: now.toISOString(),
  context: { query: { intent: 'find_seats', nearWindow: true }, recentCandidateIds: ['seat-1'] },
  facts: { available: 1 },
  candidates: [],
  reservations: [],
  links: [{ label: '预约', path: '/home' }],
};
const ownerLock = (allowed = true): Step => ({
  sql: /^SELECT id FROM users WHERE id=:owner AND status='active' AND role='student' FOR UPDATE$/,
  rows: allowed ? [{ id: '7' }] : [],
  check: ({ params }) => assert.equal(params.owner, '7'),
});
const conversationLock = (found = true): Step => ({
  sql: /^SELECT id FROM student_ai_conversations WHERE id=:id AND user_id=:owner FOR UPDATE$/,
  rows: found ? [{ id: 'conversation' }] : [],
  check: ({ params }) => assert.deepEqual(params, { id: 'conversation', owner: '7' }),
});
const taskLocks = (row: Row = taskRow()): Step[] => [
  {
    sql: /^SELECT t.conversation_id FROM student_ai_tasks t JOIN student_ai_conversations c .*WHERE t.id=:id AND c.user_id=:owner$/,
    rows: [{ conversation_id: 'conversation' }],
    check: ({ params }) => assert.deepEqual(params, { id: 'task', owner: '7' }),
  },
  conversationLock(),
  {
    sql: /^SELECT \* FROM student_ai_tasks WHERE id=:id AND conversation_id=:conversationId FOR UPDATE$/,
    rows: [row],
    check: ({ params }) => assert.deepEqual(params, { id: 'task', conversationId: 'conversation' }),
  },
];
const duplicate = (rows: Row[] = []): Step => ({
  sql: /^SELECT t\.\*,m.content AS request_content FROM student_ai_tasks t JOIN student_ai_messages m .*WHERE m.conversation_id=:id AND m.request_id=:requestId FOR UPDATE$/,
  rows: rows.map((row) => ({ ...row, request_content: '重试内容' })),
  check: ({ params }) =>
    assert.deepEqual(params, { id: 'conversation', requestId: 'request-ID-Exact' }),
});
const busy = (rows: Row[] = []): Step => ({
  sql: /^SELECT t.id FROM student_ai_tasks t JOIN student_ai_conversations c .*WHERE c.user_id=:owner AND t.state IN \('queued','running'\) ORDER BY t.conversation_id,t.id FOR UPDATE$/,
  rows,
  check: ({ params }) => assert.deepEqual(params, { owner: '7' }),
});
const recent = (total: number): Step => ({
  sql: /^SELECT COUNT\(\*\) AS total FROM student_ai_messages m JOIN student_ai_conversations c .*WHERE c.user_id=:owner AND m.created_at>=:since$/,
  rows: [{ total }],
  check: ({ params }) => assert.deepEqual(params, { owner: '7', since: '2026-12-02 02:59:00.000' }),
});
const isHttpError = (status: number, code: string) => (error: unknown) =>
  error instanceof HttpError && error.statusCode === status && error.code === code;

test('migration 018 registers exactly three independent student tables and reverses dependency order', async () => {
  const up: string[] = [];
  const down: string[] = [];
  await createStudentAiMigration.up(async (sql) => {
    up.push(sql);
  });
  await createStudentAiMigration.down(async (sql) => {
    down.push(sql);
  });
  assert.deepEqual(
    up.map((sql) => sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/)?.[1]),
    ['student_ai_conversations', 'student_ai_messages', 'student_ai_tasks'],
  );
  assert.match(up[0]!, /context_json JSON NOT NULL/);
  assert.match(up[1]!, /UNIQUE KEY \w+ \(conversation_id, request_id\)/);
  assert.match(up[2]!, /query_json JSON NULL, result_json JSON NULL/);
  assert.match(up[2]!, /UNIQUE KEY \w+ \(message_id\)/);
  for (const sql of up) {
    assert.doesNotMatch(sql, /CASCADE|ai_reports|REFERENCES ai_/);
    assert.ok((sql.match(/FOREIGN KEY/g) ?? []).length > 0);
    assert.equal(
      (sql.match(/FOREIGN KEY/g) ?? []).length,
      (sql.match(/ON DELETE RESTRICT/g) ?? []).length,
    );
  }
  assert.deepEqual(down, [
    'DROP TABLE IF EXISTS student_ai_tasks',
    'DROP TABLE IF EXISTS student_ai_messages',
    'DROP TABLE IF EXISTS student_ai_conversations',
  ]);
  assert.equal(migrations.filter((migration) => migration.id === '018').length, 1);
  assert.equal(migrations.at(-1), createStudentAiMigration);
});

test('create conversation locks and validates the active student before writing', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const f = fixture([
    ownerLock(),
    {
      sql: /^INSERT INTO student_ai_conversations /,
      check: ({ params }) => {
        assert.equal(params.owner, '7');
        assert.equal(params.context, '{}');
        assert.equal(params.now, stamp);
        assert.match(String(params.id), /^[0-9a-f-]{36}$/);
      },
    },
  ]);
  const created = await f.store.createConversation('7');
  assert.deepEqual(created.context, {});
  assert.equal(created.activeTaskId, null);
  assert.equal(created.createdAt, now.toISOString());
  assert.equal(f.commits, 1);
  f.done();
});

test('all user mutations reject inactive or nonstudent owners before accessing student records', async (t) => {
  const mutations: [string, (store: StudentStore) => Promise<unknown>][] = [
    ['create', (store) => store.createConversation('7')],
    ['enqueue', (store) => store.enqueue('7', 'conversation', '问题', 'request-ID-Exact', 5)],
    ['claim', (store) => store.claim('7', 'task', 'execution')],
    ['finish', (store) => store.finish('7', 'task', 'execution', 'completed', result)],
    ['cancel', (store) => store.cancel('7', 'task')],
    ['delete', (store) => store.deleteConversation('7', 'conversation')],
  ];
  for (const [name, mutate] of mutations)
    await t.test(name, async () => {
      const f = fixture([ownerLock(false)]);
      await assert.rejects(mutate(f.store), isHttpError(403, 'FORBIDDEN'));
      assert.equal(f.rollbacks, 1);
      f.done();
    });
});

test('conversation and task reads bind owner scope and decode native or text JSON', async () => {
  const f = fixture([
    {
      sql: /FROM student_ai_conversations c WHERE c.id=:id AND c.user_id=:owner$/,
      rows: [{ ...conversationRow, context_json: JSON.stringify(result.context) }],
    },
    {
      sql: /^SELECT t\.\* .*WHERE t.id=:id AND c.user_id=:owner$/,
      rows: [{ ...taskRow('completed'), result_json: result }],
    },
    {
      sql: /^SELECT t\.\* .*WHERE t.id=:id AND c.user_id=:owner$/,
      rows: [{ ...taskRow('completed'), result_json: JSON.stringify(result) }],
    },
  ]);
  assert.deepEqual((await f.store.conversation('7', 'conversation')).context, result.context);
  for (let i = 0; i < 2; i++) assert.deepEqual((await f.store.task('7', 'task')).result, result);
  for (const call of f.calls) assert.equal(call.params.owner, '7');
  f.done();
});

test('foreign or missing conversations and tasks are not readable', async (t) => {
  for (const [name, read] of [
    ['conversation', (store: StudentStore) => store.conversation('other-owner', 'conversation')],
    ['messages', (store: StudentStore) => store.messages('other-owner', 'conversation', 1, 100)],
    ['task', (store: StudentStore) => store.task('other-owner', 'task')],
  ] as const)
    await t.test(name, async () => {
      const f = fixture([
        {
          sql: /(?:c.user_id|user_id)=:owner/,
          rows: [],
          check: ({ params }) => assert.equal(params.owner, 'other-owner'),
        },
      ]);
      await assert.rejects(read(f.store), isHttpError(404, 'NOT_FOUND'));
      f.done();
    });
});

test('conversation pagination scopes totals, uses stable order and exposes active task', async () => {
  const f = fixture([
    {
      sql: /WHERE c.user_id=:owner ORDER BY c.updated_at DESC,c.id ASC LIMIT :limit OFFSET :offset$/,
      rows: [conversationRow],
      check: ({ params }) => assert.deepEqual(params, { owner: '7', limit: 3, offset: 6 }),
    },
    {
      sql: /^SELECT COUNT\(\*\) AS total FROM student_ai_conversations WHERE user_id=:owner$/,
      rows: [{ total: '8' }],
    },
  ]);
  const page = await f.store.conversations('7', 3, 3);
  assert.equal(page.items[0]?.activeTaskId, 'task');
  assert.equal(page.total, 8);
  assert.equal(page.page, 3);
  assert.equal(page.pageSize, 3);
  f.done();
});

test('messages return chronological pages, exact request IDs and embedded nullable task results', async () => {
  const readPage = (page: number): Step[] => [
    {
      sql: /FROM student_ai_conversations c WHERE c.id=:id AND c.user_id=:owner$/,
      rows: [conversationRow],
    },
    {
      sql: /^SELECT t\.\*,m.id AS source_message_id.*WHERE c.id=:id AND c.user_id=:owner ORDER BY m.created_at ASC,m.id ASC LIMIT :limit OFFSET :offset$/,
      rows:
        page === 1
          ? [
              {
                ...taskRow(),
                source_message_id: 'message',
                content: '找座位',
                request_id: 'request-ID-Exact',
                message_created_at: now,
              },
            ]
          : [],
      check: ({ params }) =>
        assert.deepEqual(params, {
          id: 'conversation',
          owner: '7',
          limit: 100,
          offset: (page - 1) * 100,
        }),
    },
    {
      sql: /^SELECT COUNT\(\*\) AS total FROM student_ai_messages m JOIN student_ai_conversations c .*WHERE c.id=:id AND c.user_id=:owner$/,
      rows: [{ total: 101 }],
    },
  ];
  const f = fixture([...readPage(1), ...readPage(3)]);
  const page = await f.store.messages('7', 'conversation', 1, 100);
  assert.equal(page.items[0]?.requestId, 'request-ID-Exact');
  assert.equal(page.items[0]?.id, 'message');
  assert.equal(page.items[0]?.task.id, 'task');
  assert.equal(page.items[0]?.task.result, null);
  assert.equal(page.total, 101);
  assert.equal(page.pageSize, 100);
  const beyond = await f.store.messages('7', 'conversation', 3, 100);
  assert.deepEqual(beyond.items, []);
  assert.equal(beyond.total, 101);
  assert.equal(beyond.page, 3);
  f.done();
});

test('enqueue idempotence precedes all active and minute limits, including terminal retries', async (t) => {
  for (const state of [
    'queued',
    'running',
    'completed',
    'needs_clarification',
    'cancelled',
    'failed',
  ] as const)
    await t.test(state, async () => {
      const row = { ...taskRow(state), result_json: state === 'completed' ? result : null };
      const f = fixture([ownerLock(), conversationLock(), duplicate([row])]);
      const original = await f.store.enqueue(
        '7',
        'conversation',
        '重试内容',
        'request-ID-Exact',
        1,
      );
      assert.equal(original.id, 'task');
      assert.equal(original.state, state);
      assert.deepEqual(original.result, row.result_json);
      assert.equal(
        f.calls.length,
        3,
        'retry must neither check limits nor create another message/task',
      );
      f.done();
    });
});

test('enqueue rejects inaccessible conversations before idempotence or insert', async () => {
  const f = fixture([ownerLock(), conversationLock(false)]);
  await assert.rejects(
    f.store.enqueue('7', 'conversation', '问题', 'request-ID-Exact', 5),
    isHttpError(404, 'NOT_FOUND'),
  );
  f.done();
});

test('a request ID is bound to its exact original content even after task completion', async (t) => {
  for (const content of ['不同的问题', '重试内容 ', ' 重试内容', '重试内容\n', '重試內容'])
    await t.test(JSON.stringify(content), async () => {
      const f = fixture([ownerLock(), conversationLock(), duplicate([taskRow('completed')])]);
      await assert.rejects(
        f.store.enqueue('7', 'conversation', content, 'request-ID-Exact', 1),
        isHttpError(409, 'CONFLICT'),
      );
      assert.equal(f.rollbacks, 1);
      assert.equal(f.calls.length, 3, 'conflicting retries must not reach limits or writes');
      f.done();
    });
});

test('one active task anywhere under the same owner prevents a new enqueue', async () => {
  const f = fixture([
    ownerLock(),
    conversationLock(),
    duplicate(),
    busy([{ id: 'task-in-other-conversation' }]),
  ]);
  await assert.rejects(
    f.store.enqueue('7', 'conversation', '问题', 'request-ID-Exact', 5),
    isHttpError(429, 'RATE_LIMITED'),
  );
  assert.equal(f.rollbacks, 1);
  f.done();
});

test('enqueue uses the supplied per-minute config across all owner conversations', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const f = fixture([ownerLock(), conversationLock(), duplicate(), busy(), recent(2)]);
  await assert.rejects(
    f.store.enqueue('7', 'conversation', '问题', 'request-ID-Exact', 2),
    isHttpError(429, 'RATE_LIMITED'),
  );
  f.done();
});

test('new enqueue atomically inserts linked message/task with null result and UTC timestamps', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  let messageId: unknown;
  let taskId: unknown;
  const f = fixture([
    ownerLock(),
    conversationLock(),
    duplicate(),
    busy(),
    recent(1),
    {
      sql: /^INSERT INTO student_ai_messages .*VALUES \(:messageId,:id,:content,:requestId,:now\)$/,
      check: ({ params }) => {
        assert.equal(params.content, '找靠窗座位');
        assert.equal(params.requestId, 'request-ID-Exact');
        assert.equal(params.now, stamp);
        messageId = params.messageId;
      },
    },
    {
      sql: /^INSERT INTO student_ai_tasks .*VALUES \(:taskId,:id,:messageId,'queued',:progress,NULL,NULL,:now,:now\)$/,
      check: ({ params }) => {
        assert.equal(params.messageId, messageId);
        assert.equal(params.now, stamp);
        taskId = params.taskId;
      },
    },
    {
      sql: /^UPDATE student_ai_conversations SET title=IF\(title=:defaultTitle,:title,title\),updated_at=:now WHERE id=:id AND user_id=:owner$/,
      check: ({ params }) => assert.equal(params.title, '找靠窗座位'),
    },
  ]);
  const created = await f.store.enqueue('7', 'conversation', '找靠窗座位', 'request-ID-Exact', 2);
  assert.equal(created.id, taskId);
  assert.equal(created.messageId, messageId);
  assert.equal(created.result, null);
  assert.equal(created.state, 'queued');
  assert.equal(f.commits, 1);
  f.done();
});

test('claim locks owner then conversation then task and grants exactly 95 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const f = fixture([
    ownerLock(),
    ...taskLocks(),
    {
      sql: /^UPDATE student_ai_tasks SET state='failed'.*WHERE id=:id AND state='queued' AND created_at < :queuedBefore$/,
      affected: 0,
    },
    {
      sql: /^UPDATE student_ai_tasks SET state='running'.*WHERE id=:id AND state='queued' AND created_at>=:queuedBefore$/,
      check: ({ params, type }) => {
        assert.equal(type, QueryTypes.UPDATE);
        assert.equal(params.executionId, 'execution');
        assert.equal(params.lease, '2026-12-02 03:01:35.000');
        assert.equal(params.queuedBefore, '2026-12-02 02:58:25.000');
        assert.equal(params.now, stamp);
      },
    },
  ]);
  assert.equal(await f.store.claim('7', 'task', 'execution'), true);
  f.done();
});

test('claim fails stale queued work rather than replaying it', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const f = fixture([
    ownerLock(),
    ...taskLocks({ ...taskRow(), created_at: new Date(now.getTime() - 95_001) }),
    {
      sql: /^UPDATE student_ai_tasks SET state='failed'.*result_json=NULL,execution_id=NULL,lease_until=NULL.*WHERE id=:id AND state='queued' AND created_at < :queuedBefore$/,
      check: ({ params }) => assert.equal(params.queuedBefore, '2026-12-02 02:58:25.000'),
    },
    { sql: /WHERE id=:id AND state='queued' AND created_at>=:queuedBefore$/, affected: 0 },
  ]);
  assert.equal(await f.store.claim('7', 'task', 'execution'), false);
  f.done();
});

test('claim cannot reclaim running or terminal tasks', async (t) => {
  for (const state of [
    'running',
    'completed',
    'needs_clarification',
    'failed',
    'cancelled',
  ] as const)
    await t.test(state, async () => {
      const f = fixture([ownerLock(), ...taskLocks(taskRow(state))]);
      assert.equal(await f.store.claim('7', 'task', 'another-execution'), false);
      f.done();
    });
});

function finishUpdate(affected: number, check?: (call: Call) => void): Step {
  return {
    sql: /^UPDATE student_ai_tasks SET state=:state,progress=:progress,result_json=:result,query_json=:query,.*execution_id=NULL,lease_until=NULL,updated_at=:now WHERE id=:id AND state='running' AND execution_id=:executionId AND lease_until > :now$/,
    affected,
    check: (call) => {
      assert.equal(call.type, QueryTypes.UPDATE);
      assert.equal(call.params.id, 'task');
      assert.equal(call.params.executionId, 'execution');
      check?.(call);
    },
  };
}

test('successful completed and clarification finishes persist JSON and context only after CAS', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  for (const state of ['completed', 'needs_clarification'] as const)
    await t.test(state, async () => {
      const f = fixture([
        ownerLock(),
        ...taskLocks(taskRow('running')),
        finishUpdate(1, ({ params }) => {
          assert.equal(params.state, state);
          assert.equal(params.now, stamp);
          assert.deepEqual(JSON.parse(String(params.result)), result);
          assert.deepEqual(JSON.parse(String(params.query)), result.context.query);
        }),
        {
          sql: /^UPDATE student_ai_conversations SET context_json=:context,updated_at=:now WHERE id=:id AND user_id=:owner$/,
          check: ({ params }) => {
            assert.equal(params.id, 'conversation');
            assert.equal(params.owner, '7');
            assert.deepEqual(JSON.parse(String(params.context)), result.context);
          },
        },
      ]);
      await f.store.finish('7', 'task', 'execution', state, result);
      assert.equal(f.commits, 1);
      f.done();
    });
});

test('stale workers cannot persist result or context after cancellation, expiry or execution change', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const cases: [string, Row][] = [
    ['cancelled', taskRow('cancelled')],
    ['finished', taskRow('completed')],
    ['wrong execution', { ...taskRow('running'), execution_id: 'new-execution' }],
    ['lease expired', { ...taskRow('running'), lease_until: new Date(now.getTime() - 1) }],
    ['lease expires exactly now', { ...taskRow('running'), lease_until: now }],
  ];
  for (const [name, row] of cases)
    await t.test(name, async () => {
      const update = finishUpdate(0);
      update.respond = ({ sql, params }) => {
        // Emulate the SQL CAS, including all three required predicates.
        assert.match(sql, /state='running'/);
        assert.match(sql, /execution_id=:executionId/);
        assert.match(sql, /lease_until > :now/);
        const lease = new Date(row.lease_until as Date).getTime();
        const expected =
          row.state === 'running' &&
          row.execution_id === params.executionId &&
          lease > now.getTime();
        return [undefined, expected ? 1 : 0];
      };
      const f = fixture([ownerLock(), ...taskLocks(row), update]);
      await f.store.finish('7', 'task', 'execution', 'completed', result);
      assert.equal(
        f.calls.some((call) => call.sql.startsWith('UPDATE student_ai_conversations')),
        false,
      );
      f.done();
    });
});

test('failed or cancelled finishes discard supplied unverified result and never update context', async (t) => {
  for (const state of ['failed', 'cancelled'] as const)
    await t.test(state, async () => {
      const f = fixture([
        ownerLock(),
        ...taskLocks(taskRow('running')),
        finishUpdate(1, ({ params }) => {
          assert.equal(params.result, null);
          assert.equal(params.query, null);
          assert.equal(params.code, state === 'failed' ? 'AI_INTERRUPTED' : null);
          assert.equal(params.message, state === 'failed' ? '查询中断' : null);
        }),
      ]);
      await f.store.finish('7', 'task', 'execution', state, result, {
        code: 'AI_INTERRUPTED',
        message: '查询中断',
      });
      f.done();
    });
});

test('finish accepts null failed results and rejects nonterminal or empty successful results', async (t) => {
  const f = fixture([
    ownerLock(),
    ...taskLocks(taskRow('running')),
    finishUpdate(1, ({ params }) => assert.equal(params.result, null)),
  ]);
  await f.store.finish('7', 'task', 'execution', 'failed', null);
  f.done();
  for (const [state, value] of [
    ['queued', result],
    ['running', result],
    ['completed', null],
    ['needs_clarification', null],
  ] as const)
    await t.test(state, async () => {
      const invalid = fixture([ownerLock(), ...taskLocks(taskRow('running'))]);
      await assert.rejects(
        invalid.store.finish('7', 'task', 'execution', state, value),
        isHttpError(400, 'BAD_REQUEST'),
      );
      assert.equal(invalid.rollbacks, 1);
      invalid.done();
    });
});

test('cancel clears partial result, execution and lease under the same lock order', async (t) => {
  for (const state of ['queued', 'running'] as const)
    await t.test(state, async () => {
      const f = fixture([
        ownerLock(),
        ...taskLocks({ ...taskRow(state), result_json: result }),
        {
          sql: /^UPDATE student_ai_tasks SET state='cancelled',progress=:progress,query_json=NULL,result_json=NULL, error_code=NULL,error_message=NULL,execution_id=NULL,lease_until=NULL,updated_at=:now WHERE id=:id AND state IN \('queued','running'\)$/,
        },
      ]);
      const cancelled = await f.store.cancel('7', 'task');
      assert.equal(cancelled.state, 'cancelled');
      assert.equal(cancelled.result, null);
      assert.equal(cancelled.errorCode, null);
      f.done();
    });
});

test('cancel is idempotent on terminal tasks and preserves already verified results', async (t) => {
  for (const state of ['completed', 'needs_clarification', 'failed', 'cancelled'] as const)
    await t.test(state, async () => {
      const verified = state === 'completed' || state === 'needs_clarification' ? result : null;
      const f = fixture([ownerLock(), ...taskLocks({ ...taskRow(state), result_json: verified })]);
      const unchanged = await f.store.cancel('7', 'task');
      assert.equal(unchanged.state, state);
      assert.deepEqual(unchanged.result, verified);
      f.done();
    });
});

test('task mutations cannot locate another owner task; claim/finish no-op and cancel returns 404', async (t) => {
  const missing = (): Step[] => [
    ownerLock(),
    { sql: /SELECT t.conversation_id .*WHERE t.id=:id AND c.user_id=:owner$/, rows: [] },
  ];
  await t.test('claim', async () => {
    const f = fixture(missing());
    assert.equal(await f.store.claim('7', 'task', 'execution'), false);
    f.done();
  });
  await t.test('finish', async () => {
    const f = fixture(missing());
    await f.store.finish('7', 'task', 'execution', 'completed', result);
    f.done();
  });
  await t.test('cancel', async () => {
    const f = fixture(missing());
    await assert.rejects(f.store.cancel('7', 'task'), isHttpError(404, 'NOT_FOUND'));
    f.done();
  });
});

test('delete rejects busy conversations and inaccessible conversations without deleting dependencies', async (t) => {
  await t.test('busy', async () => {
    const f = fixture([
      ownerLock(),
      conversationLock(),
      {
        sql: /^SELECT id FROM student_ai_tasks WHERE conversation_id=:id AND state IN \('queued','running'\) ORDER BY id FOR UPDATE$/,
        rows: [{ id: 'task' }],
      },
    ]);
    await assert.rejects(
      f.store.deleteConversation('7', 'conversation'),
      isHttpError(409, 'CONFLICT'),
    );
    f.done();
  });
  await t.test('foreign', async () => {
    const f = fixture([ownerLock(), conversationLock(false)]);
    await assert.rejects(
      f.store.deleteConversation('7', 'conversation'),
      isHttpError(404, 'NOT_FOUND'),
    );
    f.done();
  });
});

test('delete locks owner/conversation/tasks then deletes tasks, messages and conversation atomically', async () => {
  const f = fixture([
    ownerLock(),
    conversationLock(),
    { sql: /^SELECT id FROM student_ai_tasks .*FOR UPDATE$/, rows: [] },
    { sql: /^DELETE FROM student_ai_tasks WHERE conversation_id=:id$/ },
    { sql: /^DELETE FROM student_ai_messages WHERE conversation_id=:id$/ },
    { sql: /^DELETE FROM student_ai_conversations WHERE id=:id AND user_id=:owner$/ },
  ]);
  await f.store.deleteConversation('7', 'conversation');
  assert.equal(f.commits, 1);
  f.done();
});

test('recovery fails only queued work older than 95s and running leases at or before now, clearing results', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const f = fixture([
    {
      sql: /^UPDATE student_ai_tasks SET state='failed'.*error_code='AI_INTERRUPTED'.*query_json=NULL,result_json=NULL,execution_id=NULL,lease_until=NULL,updated_at=:now WHERE \(state='running' AND lease_until <= :now\) OR \(state='queued' AND created_at < :queuedBefore\)$/,
      check: ({ params }) => {
        assert.deepEqual(params, { now: stamp, queuedBefore: '2026-12-02 02:58:25.000' });
      },
    },
  ]);
  await f.store.recoverExpired();
  assert.equal(
    f.calls.length,
    1,
    'recovery must not schedule/replay work or modify conversation context',
  );
  f.done();
});

const recoverySql =
  /^UPDATE student_ai_tasks SET state='failed'.*query_json=NULL,result_json=NULL,execution_id=NULL,lease_until=NULL,updated_at=:now WHERE \(state='running' AND lease_until <= :now\) OR \(state='queued' AND created_at < :queuedBefore\)$/;
const recoveryError = (error: unknown): Step => ({
  sql: recoverySql,
  respond: () => {
    throw error;
  },
});

test('recovery retries only lock conflicts, including Sequelize wrapped MySQL errors', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const conflicts = [
    { code: 'ER_LOCK_DEADLOCK' },
    { code: 'ER_LOCK_WAIT_TIMEOUT' },
    { original: { code: 'ER_LOCK_DEADLOCK' } },
    { parent: { code: 'ER_LOCK_WAIT_TIMEOUT' } },
    { original: { errno: 1213 } },
    { parent: { errno: 1205 } },
  ];
  for (const error of conflicts)
    await t.test(JSON.stringify(error), async () => {
      const f = fixture([recoveryError(error), { sql: recoverySql }]);
      await f.store.recoverExpired();
      assert.equal(f.calls.length, 2);
      assert.deepEqual(f.calls[0]?.params, { now: stamp, queuedBefore: '2026-12-02 02:58:25.000' });
      assert.deepEqual(
        f.calls[1]?.params,
        f.calls[0]?.params,
        'retry must preserve the original expiry cutoff',
      );
      assert.equal(f.commits, 0, 'retry must not enqueue, claim or replay work in a transaction');
      f.done();
    });
});

test('recovery succeeds on the third attempt with short jitter and without replaying tasks', async (t) => {
  const timer = t.mock.method(globalThis, 'setTimeout');
  const f = fixture([
    recoveryError({ original: { code: 'ER_LOCK_DEADLOCK' } }),
    recoveryError({ original: { code: 'ER_LOCK_WAIT_TIMEOUT' } }),
    { sql: recoverySql },
  ]);
  await f.store.recoverExpired();
  assert.equal(f.calls.length, 3);
  for (const call of f.calls) {
    assert.equal(call.sql, f.calls[0]?.sql);
    assert.deepEqual(call.params, f.calls[0]?.params);
    assert.equal(call.transaction, undefined);
  }
  const delays = timer.mock.calls.map((call) => call.arguments[1]);
  assert.equal(delays.length, 2);
  assert.ok(delays[0]! >= 10 && delays[0]! < 30);
  assert.ok(delays[1]! >= 20 && delays[1]! < 40);
  f.done();
});

test('recovery stops after three total attempts and rethrows the last lock error unchanged', async () => {
  const lastError = Object.assign(new Error('lock conflict'), {
    original: { code: 'ER_LOCK_DEADLOCK' },
  });
  const f = fixture([
    recoveryError({ original: { code: 'ER_LOCK_WAIT_TIMEOUT' } }),
    recoveryError({ code: 'ER_LOCK_DEADLOCK' }),
    recoveryError(lastError),
  ]);
  await assert.rejects(f.store.recoverExpired(), (error: unknown) => error === lastError);
  assert.equal(f.calls.length, 3);
  f.done();
});

test('recovery immediately propagates non-lock database errors without retrying', async (t) => {
  for (const error of [
    { original: { code: 'ER_BAD_FIELD_ERROR', errno: 1054 } },
    { parent: { code: 'ER_NO_SUCH_TABLE' } },
    { code: 'ECONNRESET' },
    { original: { errno: 1062 } },
    new Error('ER_LOCK_DEADLOCK in a message is not a MySQL lock error code'),
    null,
  ])
    await t.test(JSON.stringify(error), async () => {
      const f = fixture([recoveryError(error)]);
      await assert.rejects(f.store.recoverExpired(), (caught: unknown) => caught === error);
      assert.equal(f.calls.length, 1);
      f.done();
    });
});

test('recovery does not swallow or retry a different database error after a deadlock', async () => {
  const nonLockError = Object.assign(new Error('lost database connection'), { code: 'ECONNRESET' });
  const f = fixture([
    recoveryError({ original: { code: 'ER_LOCK_DEADLOCK' } }),
    recoveryError(nonLockError),
  ]);
  await assert.rejects(f.store.recoverExpired(), (error: unknown) => error === nonLockError);
  assert.equal(f.calls.length, 2);
  f.done();
});
