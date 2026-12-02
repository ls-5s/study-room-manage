import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { AiModel } from '../src/ai/contracts.js';
import type {
  StudentContext,
  StudentResult,
  StudentStore,
  StudentTask,
} from '../src/student-ai/contracts.js';
import { StudentAiService } from '../src/student-ai/service.js';
import { DeepSeekModel } from '../src/ai/model.js';

const config = {
  apiKey: 'unit-test',
  baseUrl: 'https://example.invalid',
  model: 'test',
  perMinute: 5,
  maxActiveTasks: 1,
};
function fixture(model: AiModel, timeoutMs = 1000) {
  const tasks = new Map<string, StudentTask>();
  let context: StudentContext = {};
  const id = randomUUID();
  const now = new Date().toISOString();
  const store = {
    recoverExpired: async () => {},
    conversation: async () => ({
      id,
      title: '自习助手',
      context,
      activeTaskId: null,
      createdAt: now,
      updatedAt: now,
    }),
    messages: async () => ({ items: [], total: 0, page: 1, pageSize: 20 }),
    enqueue: async (_owner, _id, _content, requestId) => {
      const old = [...tasks.values()].find((task) => task.messageId === requestId);
      if (old) return old;
      const task: StudentTask = {
        id: randomUUID(),
        conversationId: id,
        messageId: requestId,
        state: 'queued',
        progress: '',
        result: null,
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      };
      tasks.set(task.id, task);
      return task;
    },
    task: async (_owner, taskId) => tasks.get(taskId)!,
    claim: async (_owner, taskId) => {
      const task = tasks.get(taskId)!;
      if (task.state !== 'queued') return false;
      task.state = 'running';
      return true;
    },
    finish: async (_owner, taskId, _execution, state, result, error) => {
      const task = tasks.get(taskId)!;
      if (task.state !== 'running') return;
      Object.assign(task, {
        state,
        result,
        errorCode: error?.code ?? null,
        errorMessage: error?.message ?? null,
      });
      if (result) context = result.context;
    },
    cancel: async (_owner, taskId) => {
      const task = tasks.get(taskId)!;
      task.state = 'cancelled';
      return task;
    },
  } satisfies Partial<StudentStore>;
  const calls: { owner: string; query: unknown }[] = [];
  const service = new StudentAiService(
    store as StudentStore,
    model,
    {
      execute: async (owner, query) => {
        calls.push({ owner, query });
        return {
          answer: '按当前规则查询。',
          context: {},
          generatedAt: now,
          facts: {},
          candidates: [],
          reservations: [],
          links: [],
        } satisfies StudentResult;
      },
    },
    config,
    undefined,
    timeoutMs,
  );
  return {
    store,
    tasks,
    service,
    id,
    calls,
    setContext: (value: StudentContext) => {
      context = value;
    },
  };
}
const toolModel = (name = 'student_query', args: unknown = { intent: 'rules' }): AiModel => ({
  complete: async () => ({
    message: {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 't', type: 'function', function: { name, arguments: JSON.stringify(args) } },
      ],
    },
    usage: { promptTokens: 0, completionTokens: 0 },
  }),
});
async function settled(tasks: Map<string, StudentTask>) {
  for (let i = 0; i < 100; i++) {
    const task = [...tasks.values()][0];
    if (task && !['queued', 'running'].includes(task.state)) return task;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail('task did not settle');
}
test('student model interprets intent while trusted owner and server result drive the reply', async () => {
  const f = fixture(toolModel());
  try {
    const requestId = randomUUID();
    await f.service.submit('student-1', f.id, '规则', requestId, async () => {});
    assert.equal((await settled(f.tasks)).state, 'completed');
    assert.equal(f.calls[0]?.owner, 'student-1');
    await f.service.submit('student-1', f.id, '规则', requestId, async () => {});
    assert.equal(f.calls.length, 1);
  } finally {
    await f.service.stop();
  }
});
test('admin tool names and arbitrary model prose cannot become student responses', async () => {
  for (const model of [
    toolModel('query_business'),
    {
      complete: async () => ({
        message: { role: 'assistant' as const, content: '已经替你预约成功' },
        usage: { promptTokens: 0, completionTokens: 0 },
      }),
    },
  ]) {
    const f = fixture(model);
    try {
      await f.service.submit('s', f.id, '预约', randomUUID(), async () => {});
      assert.equal((await settled(f.tasks)).state, 'failed');
      assert.equal(f.calls.length, 0);
    } finally {
      await f.service.stop();
    }
  }
});
test('student provider requests the required tool and permits one safe format repair', async () => {
  let body: Record<string, unknown> = {};
  const model = new DeepSeekModel(
    config,
    (async (_url, options) => {
      body = JSON.parse(String(options?.body)) as Record<string, unknown>;
      return Response.json({
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              content: null,
              tool_calls: [
                {
                  id: 't',
                  type: 'function',
                  function: { name: 'student_query', arguments: '{"intent":"rules"}' },
                },
              ],
            },
          },
        ],
      });
    }) as typeof fetch,
    { requiredTool: 'student_query' },
  );
  await model.complete([], [], new AbortController().signal);
  assert.deepEqual(body.tool_choice, { type: 'function', function: { name: 'student_query' } });
  let attempts = 0;
  const f = fixture({
    complete: async (...args) => {
      if (++attempts === 1)
        return {
          message: { role: 'assistant', content: '未经核验的业务结论' },
          usage: { promptTokens: 0, completionTokens: 0 },
        };
      return toolModel().complete(...args);
    },
  });
  try {
    await f.service.submit('s', f.id, '规则', randomUUID(), async () => {});
    assert.equal((await settled(f.tasks)).state, 'completed');
    assert.equal(attempts, 2);
    assert.equal(f.calls.length, 1);
  } finally {
    await f.service.stop();
  }
});
test('model identity injection fails validation before any business query', async () => {
  const f = fixture(
    toolModel('student_query', { intent: 'reservations', userId: 'another-student' }),
  );
  try {
    await f.service.submit('s', f.id, '查看另一人的预约', randomUUID(), async () => {});
    assert.equal((await settled(f.tasks)).state, 'failed');
    assert.equal(f.calls.length, 0);
  } finally {
    await f.service.stop();
  }
});

test('a current location correction reaches the model and controlled clearFields reach the executor', async () => {
  const correction = '不要限定图书馆了，所有自习室都可以，还是明天下午两点到四点';
  const query = {
    intent: 'find_seats',
    clearFields: ['keyword'],
    startTime: '14:00',
    endTime: '16:00',
  };
  const f = fixture({
    complete: async (messages, tools, signal) => {
      assert.equal(messages.at(-1)?.role, 'user');
      assert.equal(messages.at(-1)?.content, correction);
      assert(messages.some((m) => m.role === 'system' && m.content?.includes('图书馆')));
      const schema = tools[0]!.function.parameters as { properties: Record<string, unknown> };
      assert(schema.properties.clearFields);
      return toolModel('student_query', query).complete(messages, tools, signal);
    },
  });
  f.setContext({
    query: {
      intent: 'find_seats',
      date: '2026-12-03',
      keyword: '图书馆',
      roomId: '1',
      slotId: '11',
      nearWindow: true,
      startTime: '14:00',
      endTime: '16:00',
    },
  });
  try {
    await f.service.submit('student-1', f.id, correction, randomUUID(), async () => {});
    assert.equal((await settled(f.tasks)).state, 'completed');
    assert.deepEqual(f.calls, [{ owner: 'student-1', query }]);
  } finally {
    await f.service.stop();
  }
});
test('choice ids resolve only from the owned conversation context', async () => {
  const f = fixture({
    complete: async () => {
      throw new Error('choice must not call model');
    },
  });
  f.setContext({
    pendingChoices: [{ id: 'safe-choice', label: '规则', query: { intent: 'rules' } }],
  });
  try {
    await assert.rejects(
      f.service.submit('s', f.id, '选择', randomUUID(), async () => {}, 'forged-choice'),
      /选项/,
    );
    await f.service.submit('s', f.id, '规则', randomUUID(), async () => {}, 'safe-choice');
    assert.equal((await settled(f.tasks)).state, 'completed');
    assert.deepEqual(f.calls[0]?.query, { intent: 'rules' });
  } finally {
    await f.service.stop();
  }
});
test('a consumed choice can replay a request on a middle history page', async () => {
  const f = fixture(toolModel());
  try {
    const requestId = randomUUID();
    const task = await f.service.submit('s', f.id, '规则', requestId, async () => {});
    await settled(f.tasks);
    const readPages: number[] = [];
    const store = f.store as StudentStore;
    store.messages = async (_owner, id, page, pageSize) => {
      readPages.push(page);
      const message = {
        id: task.messageId,
        conversationId: id,
        content: '规则',
        requestId,
        createdAt: task.createdAt,
        task,
      };
      return {
        items: page === 2 ? [message] : [{ ...message, requestId: randomUUID() }],
        total: 201,
        page,
        pageSize,
      };
    };
    const replay = await f.service.submit(
      's',
      f.id,
      '规则',
      requestId,
      async () => {},
      'consumed-choice',
    );
    assert.equal(replay.id, task.id);
    assert.deepEqual(readPages, [1, 2]);
    assert.equal(f.calls.length, 1);
  } finally {
    await f.service.stop();
  }
});
test('cancellation and timeout prevent late model results from publishing', async () => {
  let resolve!: (value: Awaited<ReturnType<AiModel['complete']>>) => void;
  const f = fixture({
    complete: () =>
      new Promise((done) => {
        resolve = done;
      }),
  });
  try {
    const task = await f.service.submit('s', f.id, '查询', randomUUID(), async () => {});
    await new Promise((done) => setTimeout(done, 5));
    await f.service.cancel('s', task.id);
    resolve(await toolModel().complete([], [], new AbortController().signal));
    await new Promise((done) => setTimeout(done, 5));
    assert.equal(f.tasks.get(task.id)?.state, 'cancelled');
    assert.equal(f.calls.length, 0);
  } finally {
    await f.service.stop();
  }
  const slow = fixture({ complete: () => new Promise(() => {}) }, 10);
  try {
    await slow.service.submit('s', slow.id, '查询', randomUUID(), async () => {});
    assert.equal((await settled(slow.tasks)).errorCode, 'AI_TIMEOUT');
  } finally {
    await slow.service.stop();
  }
});
