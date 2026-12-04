import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { AiModel } from '../src/ai/contracts.js';
import type {
  StudentContext,
  StudentChoice,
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

const pendingChoices: StudentChoice[] = [
  ['12:00', '14:00', '41'],
  ['14:00', '16:00', '73'],
  ['15:00', '17:00', '28'],
  ['16:00', '18:00', '96'],
].map(([startTime, endTime, slotId], index) => ({
  id: `server-choice-${index + 1}`,
  label: `图书馆 · 二楼（${startTime}-${endTime}）`,
  query: {
    intent: 'find_seats',
    date: '2026-12-03',
    keyword: '图书馆',
    nearWindow: true,
    roomId: '7',
    slotId,
    startTime,
    endTime,
  },
}));

function withPendingChoices(f: ReturnType<typeof fixture>) {
  f.setContext({
    query: {
      intent: 'find_seats',
      date: '2026-12-03',
      keyword: '图书馆',
      nearWindow: true,
      period: 'afternoon',
    },
    pendingChoices,
  });
}

for (const [content, slotId, startTime, endTime] of [
  ['就第一个吧', '41', '12:00', '14:00'],
  ['第二个', '73', '14:00', '16:00'],
  ['就下午两点那个', '73', '14:00', '16:00'],
]) {
  test(`a plain selection "${content}" executes the owned server choice and replays once`, async () => {
    const f = fixture({
      complete: async () => {
        throw new Error('an unambiguous plain choice needs no model interpretation');
      },
    });
    withPendingChoices(f);
    try {
      const requestId = randomUUID();
      const task = await f.service.submit('student-1', f.id, content!, requestId, async () => {});
      assert.equal((await settled(f.tasks)).state, 'completed');
      const replay = await f.service.submit('student-1', f.id, content!, requestId, async () => {});
      assert.equal(replay.id, task.id);
      assert.deepEqual(f.calls, [
        {
          owner: 'student-1',
          query: {
            intent: 'find_seats',
            date: '2026-12-03',
            keyword: '图书馆',
            nearWindow: true,
            roomId: '7',
            slotId,
            startTime,
            endTime,
          },
        },
      ]);
    } finally {
      await f.service.stop();
    }
  });
}

for (const [content, query] of [
  ['第一个，不过改成后天', { ...pendingChoices[0]!.query, date: '2026-12-04' }],
  [
    '第二个，但不要求靠窗了',
    {
      ...pendingChoices[1]!.query,
      nearWindow: false,
    },
  ],
  [
    '就下午两点那个，但所有自习室都可以',
    {
      intent: 'find_seats',
      clearFields: ['keyword', 'roomId'],
      startTime: '14:00',
      endTime: '16:00',
    },
  ],
] as const) {
  test(`a selection with corrections "${content}" reaches the parser with current real options`, async () => {
    let modelCalls = 0;
    const f = fixture({
      complete: async (messages, tools, signal) => {
        modelCalls++;
        assert.equal(messages.at(-1)?.content, content);
        // The parser must receive every label AND its actual server query, not just the question.
        for (const option of pendingChoices)
          assert(messages.some((message) => message.content?.includes(JSON.stringify(option))));
        return toolModel('student_query', query).complete(messages, tools, signal);
      },
    });
    withPendingChoices(f);
    try {
      await f.service.submit('student-1', f.id, content, randomUUID(), async () => {});
      assert.equal((await settled(f.tasks)).state, 'completed');
      assert.equal(modelCalls, 1);
      assert.deepEqual(f.calls, [{ owner: 'student-1', query }]);
    } finally {
      await f.service.stop();
    }
  });
}

test('historical clarification includes its options but cannot authorize a stale slot id', async () => {
  const stale = {
    id: 'old-choice',
    label: '旧时段 10:00-12:00',
    query: {
      intent: 'find_seats',
      roomId: '7',
      slotId: '999',
      startTime: '10:00',
      endTime: '12:00',
    },
  };
  const clarification = { question: '请选择实际开放时段', options: [stale] };
  const f = fixture({
    complete: async (messages, tools, signal) => {
      assert(
        messages.some(
          (message) =>
            message.role === 'assistant' && message.content?.includes(JSON.stringify(stale)),
        ),
      );
      return toolModel('student_query', stale.query).complete(messages, tools, signal);
    },
  });
  withPendingChoices(f);
  const store = f.store as StudentStore;
  store.messages = async (_owner, conversationId, page, pageSize) => ({
    items: [
      {
        id: 'old-message',
        conversationId,
        content: '找座',
        requestId: randomUUID(),
        createdAt: new Date().toISOString(),
        task: { result: { clarification } } as StudentTask,
      },
    ],
    total: 1,
    page,
    pageSize,
  });
  try {
    await f.service.submit('student-1', f.id, '还是旧的那个', randomUUID(), async () => {});
    assert.equal((await settled(f.tasks)).errorCode, 'AI_INVALID_RESPONSE');
    assert.equal(f.calls.length, 0);
  } finally {
    await f.service.stop();
  }
});

test('an invented model slot is rejected before execution and can be repaired with a real choice', async () => {
  for (const repair of [false, true]) {
    let attempts = 0;
    const f = fixture({
      complete: async (...args) => {
        const query =
          repair && attempts++ > 0
            ? pendingChoices[1]!.query
            : { ...pendingChoices[1]!.query, slotId: '999' };
        return toolModel('student_query', query).complete(...args);
      },
    });
    withPendingChoices(f);
    try {
      await f.service.submit('student-1', f.id, '十四点的那个时段', randomUUID(), async () => {});
      const task = await settled(f.tasks);
      assert.equal(task.state, repair ? 'completed' : 'failed');
      assert.deepEqual(
        f.calls,
        repair ? [{ owner: 'student-1', query: pendingChoices[1]!.query }] : [],
      );
    } finally {
      await f.service.stop();
    }
  }
});

for (const content of ['第五个', '不要第一个', '上午十四点那个', '第一个，时间改成三点']) {
  test(`"${content}" cannot silently execute a plain choice`, async () => {
    let modelCalls = 0;
    const query = { intent: 'find_seats', startTime: '15:00' };
    const f = fixture({
      complete: async (...args) => {
        modelCalls++;
        assert.equal(args[0].at(-1)?.content, content);
        return toolModel('student_query', query).complete(...args);
      },
    });
    withPendingChoices(f);
    try {
      await f.service.submit('student-1', f.id, content, randomUUID(), async () => {});
      assert.equal((await settled(f.tasks)).state, 'completed');
      assert.equal(modelCalls, 1);
      assert.deepEqual(f.calls, [{ owner: 'student-1', query }]);
    } finally {
      await f.service.stop();
    }
  });
}

test('equal start times in different rooms cannot pick the first room silently', async () => {
  let modelCalls = 0;
  const query = { intent: 'find_seats', startTime: '14:00' };
  const f = fixture({
    complete: async (...args) => {
      modelCalls++;
      return toolModel('student_query', query).complete(...args);
    },
  });
  f.setContext({
    pendingChoices: [
      pendingChoices[1]!,
      {
        id: 'other-room-choice',
        label: '另一图书馆（14:00-16:00）',
        query: { ...pendingChoices[1]!.query, roomId: '8', slotId: '74' },
      },
    ],
  });
  try {
    await f.service.submit('student-1', f.id, '就下午两点那个', randomUUID(), async () => {});
    assert.equal((await settled(f.tasks)).state, 'completed');
    assert.equal(modelCalls, 1);
    assert.deepEqual(f.calls, [{ owner: 'student-1', query }]);
  } finally {
    await f.service.stop();
  }
});

test('a plain choice still passes through parseStudentQuery before execution', async () => {
  const f = fixture({
    complete: async () => {
      throw new Error('not a model request');
    },
  });
  f.setContext({
    pendingChoices: [
      {
        id: 'invalid-choice',
        label: '损坏的时段',
        query: { intent: 'find_seats', slotId: 'not-a-server-id' },
      },
    ],
  });
  try {
    await f.service.submit('student-1', f.id, '第一个', randomUUID(), async () => {});
    assert.equal((await settled(f.tasks)).errorCode, 'VALIDATION_ERROR');
    assert.equal(f.calls.length, 0);
  } finally {
    await f.service.stop();
  }
});

test('the model can reuse a confirmed slot but cannot pair it with a fabricated room', async () => {
  for (const roomId of ['7', '8']) {
    const query = { ...pendingChoices[1]!.query, roomId };
    const f = fixture(toolModel('student_query', query));
    f.setContext({ query: pendingChoices[1]!.query });
    try {
      await f.service.submit('student-1', f.id, '还是那个时间', randomUUID(), async () => {});
      assert.equal((await settled(f.tasks)).state, roomId === '7' ? 'completed' : 'failed');
      assert.deepEqual(f.calls, roomId === '7' ? [{ owner: 'student-1', query }] : []);
    } finally {
      await f.service.stop();
    }
  }
});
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
