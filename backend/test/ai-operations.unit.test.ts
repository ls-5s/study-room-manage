import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { readAiConfig } from '../src/ai/config.js';
import type {
  AiChatMessage,
  AiContext,
  AiEvidence,
  AiModel,
  AiModelResult,
  AiQueryExecutor,
  AiTaskResult,
  AiTaskState,
} from '../src/ai/contracts.js';
import { AiFailure, DeepSeekModel } from '../src/ai/model.js';
import { validateNarrative } from '../src/ai/report.js';
import { createAiRouter } from '../src/ai/routes.js';
import {
  AiOperationsService,
  modelEvidence,
  requestsAuditByOperator,
  scopeQuestionRoom,
} from '../src/ai/service.js';
import type { AiConversation, AiMessage, AiReport, AiStore, AiTask } from '../src/ai/store.js';
import { HttpError, errorHandler } from '../src/middleware/errors.js';
import { requireRole } from '../src/middleware/authorize.js';
import { createLogger } from '../src/lib/logger.js';
import { sseData } from '../src/ai/stream.js';

const config = { ...readAiConfig({}), apiKey: 'test-secret' };
test('SSE enforces ownership and replays large completed reports through done without rerunning the model', async () => {
  const large = () => ({
    ...structuredClone(sample),
    rows: Array.from({ length: 20 }, () => ({ description: '证据文本'.repeat(1000) })),
  });
  const { store, service, calls } = setup(
    [call('query_business', sample.query), call('submit_report', narrative())],
    { execute: async () => large() },
  );
  const task = await service.submit(
    '1',
    store.conversationData.id,
    '查询',
    randomUUID(),
    async () => {},
  );
  await settle(store);
  const app = express();
  app.use(
    createAiRouter({
      service,
      store,
      authenticate: (request, _response, next) => {
        if (!request.header('authorization'))
          return next(new HttpError(401, 'UNAUTHORIZED', '未登录'));
        request.auth = {
          sessionId: 's',
          user: {
            id: request.header('x-owner') || '1',
            username: 'test',
            displayName: 'test',
            status: 'active',
            role: 'admin',
          },
        };
        next();
      },
      requireAdmin: requireRole('admin', 'super_admin'),
      authorize: async () => {},
    }),
  );
  app.use(errorHandler(createLogger({ sink: () => {} })));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/admin/ai/tasks/' + task.id + '/events';
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal(
      (await fetch(url, { headers: { authorization: 'Bearer test', 'x-owner': '2' } })).status,
      404,
    );
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(url, { headers: { authorization: 'Bearer test' } });
      assert.ok(response.headers.get('content-type')!.includes('text/event-stream'));
      const frames = [];
      for await (const data of sseData(response.body!)) frames.push(JSON.parse(data));
      assert.ok(
        frames.some((frame) => frame.narrative?.findings?.[0]?.text === '本期预约为 6次。'),
      );
      assert.ok(frames.some((frame) => frame.state === 'completed'));
      assert.equal(frames.at(-1).taskId, task.id);
    }
    assert.equal(calls(), 2);
  } finally {
    await service.stop();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});
const now = new Date().toISOString();
const sample: AiEvidence = {
  id: 'E1',
  tool: 'query_business',
  query: { domain: 'reservations', mode: 'aggregate', filters: {} },
  dataKind: 'history',
  generatedAt: now,
  cutoff: now,
  columns: [{ key: 'count', label: '数量' }],
  rows: [{ count: 6 }],
  total: 6,
  truncated: false,
  facts: [{ key: 'total', label: '预约总量', value: 6, unit: '次' }],
  limitations: ['今天尚未结束'],
};
const narrative = () => ({
  title: '预约情况分析',
  findings: [{ text: '本期预约为 {{E1.total}}。', evidenceIds: ['E1'] }],
  hypotheses: [],
  suggestions: [],
  limitations: [],
});

test('操作者审计请求明确说明查询边界，不伪装成针对当前用户的零结果', async () => {
  const question =
    '请查当前登录管理员本人最近七天有权限查看的操作审计记录，按操作类型汇总数量，只列本人记录，不要查其他用户。';
  assert.equal(requestsAuditByOperator(question), true);
  assert.equal(requestsAuditByOperator('查询针对当前登录管理员本人账号的管理变更审计记录'), false);

  const { store, service, calls } = setup([], {
    execute: async () => {
      throw new Error('不应查询被操作用户审计');
    },
  });
  try {
    await service.submit('1', store.conversationData.id, question, randomUUID(), async () => {});
    const task = await settle(store);
    assert.equal(task.state, 'needs_clarification');
    assert.equal(calls(), 0);
    assert.deepEqual(task.result.evidence, []);
    assert.match(task.result.clarification?.question ?? '', /不能按操作者筛选/);
  } finally {
    await service.stop();
  }
});

test('局部房间问题不会漏掉关键词筛选，全校问题不被缩小范围', async () => {
  const question = '最近七天图书馆哪个自习室失约最多？';
  const query = {
    domain: 'violations',
    mode: 'aggregate',
    filters: { dateFrom: '2026-11-25', dateTo: '2026-12-01' },
    groupBy: 'room',
    metric: 'count',
  };
  assert.deepEqual(scopeQuestionRoom(question, query), {
    ...query,
    filters: { ...query.filters, keyword: '图书馆' },
  });
  assert.equal(
    scopeQuestionRoom('现在所有自习室分别有多少座位？', { ...query, domain: 'seats' }),
    undefined,
  );
  assert.equal(
    (
      scopeQuestionRoom(question, { ...query, filters: { ...query.filters, roomId: '12' } }) as
        typeof query | undefined
    )?.filters.keyword,
    '图书馆',
  );
  assert.equal(
    (
      scopeQuestionRoom(question, {
        ...query,
        filters: { ...query.filters, keyword: '教学楼' },
      }) as typeof query | undefined
    )?.filters.keyword,
    '图书馆',
  );

  let received: unknown;
  const { store, service } = setup(
    [call('query_business', query), call('submit_report', narrative())],
    {
      execute: async (input) => {
        received = input;
        return structuredClone(sample);
      },
    },
  );
  try {
    await service.submit('1', store.conversationData.id, question, randomUUID(), async () => {});
    assert.equal((await settle(store)).state, 'completed');
    assert.deepEqual((received as typeof query).filters, {
      ...query.filters,
      keyword: '图书馆',
    });
  } finally {
    await service.stop();
  }
});

const call = (name: string, args: unknown): AiModelResult => ({
  message: {
    role: 'assistant',
    content: null,
    tool_calls: [
      { id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } },
    ],
  },
  usage: { promptTokens: 10, completionTokens: 5 },
});

class MemoryStore implements AiStore {
  conversationData: AiConversation = {
    id: randomUUID(),
    userId: '1',
    title: '测试会话',
    context: {},
    activeTaskId: null,
    createdAt: now,
    updatedAt: now,
  };
  taskData: AiTask | undefined;
  messageData: AiMessage | undefined;
  reportData: AiReport | undefined;
  executions = 0;
  executionId: string | undefined;
  private check(owner: string) {
    if (owner !== this.conversationData.userId) throw new HttpError(404, 'NOT_FOUND', '不存在');
  }
  async createConversation(owner: string) {
    this.check(owner);
    return this.conversationData;
  }
  async conversation(owner: string) {
    this.check(owner);
    return this.conversationData;
  }
  async conversations(owner: string, page: number, pageSize: number) {
    this.check(owner);
    return { items: [this.conversationData], total: 1, page, pageSize };
  }
  async messages(owner: string, _id: string, page: number, pageSize: number) {
    this.check(owner);
    return {
      items: this.messageData ? [this.messageData] : [],
      total: this.messageData ? 1 : 0,
      page,
      pageSize,
    };
  }
  async enqueue(owner: string, conversationId: string, content: string) {
    this.check(owner);
    if (this.taskData) return this.taskData;
    const messageId = randomUUID();
    const id = randomUUID();
    this.messageData = {
      id: messageId,
      conversationId,
      content,
      taskId: id,
      reportId: null,
      createdAt: now,
    };
    this.taskData = {
      id,
      conversationId,
      messageId,
      state: 'queued',
      progress: '',
      errorCode: null,
      errorMessage: null,
      reportId: null,
      result: { evidence: [] },
      createdAt: now,
      updatedAt: now,
    };
    return this.taskData;
  }
  async task(owner: string) {
    this.check(owner);
    assert.ok(this.taskData);
    return this.taskData;
  }
  async claim(_owner: string, _id: string, executionId: string) {
    if (this.taskData?.state !== 'queued') return false;
    this.executionId = executionId;
    this.taskData.state = 'running';
    this.executions++;
    return true;
  }
  async progress(_id: string, executionId: string, progress: string, result: AiTaskResult) {
    if (this.taskData?.state === 'running' && executionId === this.executionId) {
      this.taskData.progress = progress;
      this.taskData.result = structuredClone(result);
    }
  }
  async finish(
    _owner: string,
    _id: string,
    executionId: string,
    state: AiTaskState,
    result: AiTaskResult,
    report?: AiReport,
    error?: { code: string; message: string },
  ) {
    if (this.taskData?.state !== 'running' || executionId !== this.executionId) return;
    this.taskData.state = state;
    this.taskData.result = result;
    this.taskData.errorCode = error?.code ?? null;
    this.taskData.errorMessage = error?.message ?? null;
    if (report) {
      this.reportData = report;
      this.taskData.reportId = report.id;
      this.conversationData.context = report.context;
    }
  }
  async cancel(owner: string) {
    const task = await this.task(owner);
    if (['queued', 'running'].includes(task.state)) task.state = 'cancelled';
    return task;
  }
  async report(owner: string) {
    this.check(owner);
    assert.ok(this.reportData);
    return this.reportData;
  }
  async deleteConversation(owner: string) {
    this.check(owner);
    if (this.taskData && ['queued', 'running'].includes(this.taskData.state))
      throw new HttpError(409, 'CONFLICT', '请先取消');
  }
  async deleteReport(owner: string) {
    this.check(owner);
    this.reportData = undefined;
  }
  async recoverExpired() {}
}
const tool = {
  type: 'function' as const,
  function: { name: 'query_business', description: '', parameters: {} },
};
const executor: AiQueryExecutor = { execute: async () => structuredClone(sample) };
function setup(replies: AiModelResult[], query: AiQueryExecutor = executor) {
  const store = new MemoryStore();
  let calls = 0;
  const seen: AiChatMessage[][] = [];
  const model: AiModel = {
    complete: async (messages) => {
      seen.push(structuredClone(messages));
      const reply = replies[calls++];
      if (!reply) throw new AiFailure('AI_PROVIDER_ERROR', '测试模型不可用');
      return reply;
    },
  };
  const service = new AiOperationsService(store, model, query, tool, config);
  return { store, service, seen, calls: () => calls };
}
async function settle(store: MemoryStore) {
  const deadline = Date.now() + 2000;
  while (!store.taskData || ['queued', 'running'].includes(store.taskData.state)) {
    if (Date.now() > deadline) throw new Error('任务未结束');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return store.taskData;
}
test('AI 配置默认禁用，地址与限额有校验', () => {
  assert.equal(readAiConfig({}).apiKey, '');
  assert.equal(readAiConfig({}).model, 'deepseek-flash');
  assert.throws(() => readAiConfig({ AI_BASE_URL: 'file:///secret' }));
  assert.throws(() => readAiConfig({ AI_REQUESTS_PER_MINUTE: '0' }));
  assert.throws(() => readAiConfig({ AI_BASE_URL: 'https://user:pass@host' }));
});
test('报告引用后端数值并保留数据限制', () => {
  const result = validateNarrative(narrative(), [sample]);
  assert.equal(result.findings[0]?.text, '本期预约为 6次。');
  assert.ok(result.limitations.includes('今天尚未结束'));
});

test('对话简短答复独立保存，使用同样的证据和数字校验，兼容旧报告', () => {
  const value = {
    ...narrative(),
    answer: [{ text: '预约共 {{E1.total}}。', evidenceIds: ['E1'] }],
  };
  assert.equal(validateNarrative(value, [sample]).answer?.[0]?.text, '预约共 6次。');
  assert.equal(validateNarrative(narrative(), [sample]).answer, undefined);
  for (const text of ['预约共 999 次', '{{E9.total}}', '{{E1.unknown}}', '设施问题导致失约']) {
    assert.throws(() =>
      validateNarrative({ ...value, answer: [{ text, evidenceIds: ['E1'] }] }, [sample]),
    );
  }
  assert.throws(() =>
    validateNarrative({ ...value, answer: [{ text: '缺少依据', evidenceIds: [] }] }, [sample]),
  );
  assert.throws(() => validateNarrative({ ...value, answer: [] }, [sample]));
  assert.throws(() =>
    validateNarrative({ ...value, answer: Array(3).fill(value.answer[0]) }, [sample]),
  );
});

test('模型只提交直接答复即可完成，附加分析不再是必填项', () => {
  const result = validateNarrative(
    { title: '预约情况', answer: [{ text: '预约共 {{E1.total}}。', evidenceIds: ['E1'] }] },
    [sample],
  );
  assert.equal(result.answer?.[0]?.text, '预约共 6次。');
  assert.deepEqual(result.findings, result.answer);
  assert.deepEqual(result.hypotheses, []);
  assert.deepEqual(result.suggestions, []);
  assert.ok(result.limitations.includes('今天尚未结束'));
});

test('报告标题允许包含用户查询中的时间数字，答复正文仍校验事实引用', () => {
  const result = validateNarrative(
    {
      title: '19:00–21:00 可预约情况',
      answer: [{ text: '预约共 {{E1.total}}。', evidenceIds: ['E1'] }],
    },
    [sample],
  );
  assert.equal(result.title, '19:00–21:00 可预约情况');
  assert.equal(result.answer?.[0]?.text, '预约共 6次。');
  assert.throws(
    () =>
      validateNarrative({ ...result, answer: [{ text: '预约共 999 次', evidenceIds: ['E1'] }] }, [
        sample,
      ]),
    /正文中的数字必须引用后端指标/,
  );
});

test('格式修正提示指出答复字段，不接受没有证据引用的字符串段落', () => {
  assert.throws(
    () => validateNarrative({ title: '预约情况', answer: ['预约情况如下'] }, [sample]),
    /answer\[0\].*text.*evidenceIds/,
  );
});

test('指标路径误填证据编号时明确反馈，并在有限修正后保留原始查询完成报告', async () => {
  const invalid = {
    title: '预约情况',
    answer: [{ text: '预约共 {{E1.total}}。', evidenceIds: ['E1.total'] }],
  };
  assert.throws(
    () => validateNarrative(invalid, [sample]),
    /answer\[0\].evidenceIds.*E1.*收到：E1.total/,
  );
  const { store, service, seen, calls } = setup([
    call('query_business', sample.query),
    call('submit_report', invalid),
    call('submit_report', {
      title: '预约情况',
      answer: [{ text: '预约共 {{E1.total}}。', evidenceIds: ['E1'] }],
    }),
  ]);
  await service.submit('1', store.conversationData.id, '预约总量', randomUUID(), async () => {});
  assert.equal((await settle(store)).state, 'completed');
  assert.equal(calls(), 3);
  assert.equal(store.reportData?.narrative.answer?.[0]?.text, '预约共 6次。');
  const feedback = seen[2]?.findLast((message) => message.role === 'tool');
  assert.ok(feedback?.content);
  const correction = JSON.parse(feedback.content);
  assert.match(correction.error, /收到：E1.total/);
  assert.deepEqual(correction.availableMetrics, [{ evidenceId: 'E1', keys: ['total'] }]);
  assert.match(correction.instruction, /不要写指标路径/);
  await service.stop();
});

test('任务完成后保留独立简短答复及详细发现，不用完整报告替换对话', async () => {
  const value = {
    ...narrative(),
    answer: [{ text: '预约共 {{E1.total}}。', evidenceIds: ['E1'] }],
  };
  const { store, service } = setup([
    call('query_business', sample.query),
    call('submit_report', value),
  ]);
  await service.submit('1', store.conversationData.id, '预约总量', randomUUID(), async () => {});
  assert.equal((await settle(store)).state, 'completed');
  assert.equal(store.reportData?.narrative.answer?.[0]?.text, '预约共 6次。');
  assert.equal(store.reportData?.narrative.findings[0]?.text, '本期预约为 6次。');
  await service.stop();
});
test('拒绝字面数字、未知证据和未知事实', () => {
  for (const text of ['有 999 次预约', '{{E9.total}}', '{{E1.unknown}}']) {
    const value = narrative();
    value.findings[0]!.text = text;
    assert.throws(() => validateNarrative(value, [sample]));
  }
});
test('拒绝没有证据的报告和因果断言', () => {
  assert.throws(() => validateNarrative(narrative(), []));
  const value = narrative();
  value.findings[0]!.text = '设施故障导致失约增加';
  assert.throws(() => validateNarrative(value, [sample]));
});

test('待核实假设可以表达可能原因，但不能以假设字段规避确定性因果校验', () => {
  const value = {
    ...narrative(),
    hypotheses: [{ text: '可能是时段分布变化导致，需核实。', evidenceIds: ['E1'] }],
  };
  assert.equal(validateNarrative(value, [sample]).hypotheses.length, 1);
  value.hypotheses[0]!.text = '时段变化导致失约增加。';
  assert.throws(() => validateNarrative(value, [sample]));
  value.hypotheses[0]!.text = '可能是时段变化。设施故障导致失约增加。';
  assert.throws(() => validateNarrative(value, [sample]));
  value.hypotheses[0]!.text = '可能已经证明了设施问题。';
  assert.throws(() => validateNarrative(value, [sample]));
});

test('比较报告格式化上期比例并去掉模型重复添加的单位', () => {
  const evidence = {
    ...sample,
    facts: [
      { key: 'previous', label: '上期比例', value: 0.1231, unit: 'ratio' },
      { key: 'delta', label: '比例差', value: 0.2486, unit: 'ratio' },
      { key: 'percentagePoints', label: '变化', value: 24.86, unit: 'percentagePoints' },
    ],
  };
  const value = narrative();
  value.findings[0]!.text =
    '上期 {{E1.previous}}%，增加 {{E1.delta}}；上升 {{E1.percentagePoints}} 个百分点。';
  assert.equal(
    validateNarrative(value, [evidence]).findings[0]?.text,
    '上期 12.31%，增加 24.86 个百分点；上升 24.86 个百分点。',
  );
});

test('名称内的已知数字和遗漏的来源可以绑定，但未知数值仍拒绝', () => {
  const evidence = {
    ...sample,
    id: 'E2',
    facts: [{ key: 'roomName', label: '名称', value: '教学楼 A203 自习室' }],
  };
  const value = narrative();
  value.findings[0]!.text = '{{E2.roomName}}：本期预约为 {{E1.total}}。';
  assert.deepEqual(validateNarrative(value, [sample, evidence]).findings[0]?.evidenceIds, [
    'E1',
    'E2',
  ]);
  value.findings[0]!.text = '教学楼 A203 自习室预约 {{E1.total}}。';
  value.findings[0]!.evidenceIds = ['E1', 'E2'];
  assert.match(validateNarrative(value, [sample, evidence]).findings[0]!.text, /A203/);
  value.findings[0]!.text = '教学楼 A204 自习室预约 {{E1.total}}。';
  assert.throws(() => validateNarrative(value, [sample, evidence]));
});
test('模型只接收有限明细，隐藏联系方式与账号字段', () => {
  const value = {
    ...sample,
    rows: Array.from({ length: 40 }, () => ({
      display_name: '某学生',
      student_no: 'S1',
      phone: '13800000000',
      email: 'a@b.com',
      description: '联系13800000000，a@b.com',
      user_id: '7',
    })),
  };
  const clean = modelEvidence(value);
  assert.equal(clean.rows.length, 20);
  assert.equal(clean.rows[0]?.user_id, '7');
  assert.equal(clean.rows[0]?.display_name, undefined);
  assert.doesNotMatch(JSON.stringify(clean.rows), /13800000000|a@b.com/);
});

test('用户姓名留在后端事实中，模型仅接收编号化标签，答复引用时补回姓名', () => {
  const evidence: AiEvidence = {
    ...sample,
    query: { domain: 'violations', mode: 'aggregate', groupBy: 'user', filters: {} },
    rows: [{ groupKey: '169', groupLabel: '测试学生甲', restrictionActive: true }],
    facts: [
      { key: 'row1_groupLabel', label: '姓名', value: '测试学生甲' },
      { key: 'row1_restrictionActive', label: '当前预约限制', value: true },
      { key: 'row1_restrictionUntil', label: '限制截止', value: '2026-12-07T00:15:00.000Z' },
    ],
  };
  const safe = modelEvidence(evidence);
  assert.equal(safe.rows[0]?.groupLabel, '用户#169');
  assert.equal(safe.facts[0]?.value, '用户#169');
  assert.doesNotMatch(JSON.stringify(safe), /测试学生甲/);
  const answer = validateNarrative(
    {
      title: '违约排名',
      answer: [
        {
          text: '{{E1.row1_groupLabel}}，当前预约限制中：{{E1.row1_restrictionActive}}，截至{{E1.row1_restrictionUntil}}。',
          evidenceIds: ['E1'],
        },
      ],
    },
    [evidence],
  );
  assert.match(answer.answer![0]!.text, /测试学生甲/);
  assert.match(answer.answer![0]!.text, /预约限制中：是/);
  assert.match(answer.answer![0]!.text, /2026\/12\/07 08:15/);
});
test('模型调用关闭思考且不记录或回传密钥', async () => {
  let payload: Record<string, unknown> = {};
  const model = new DeepSeekModel(config, (async (_url, options) => {
    payload = JSON.parse(String(options?.body));
    return new Response(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              tool_calls: call('ask_clarification', { question: '请选择', options: [] }).message
                .tool_calls,
            },
          },
        ],
        usage: { prompt_tokens: 2, completion_tokens: 3 },
      }),
    );
  }) as typeof fetch);
  const result = await model.complete(
    [{ role: 'user', content: '你好' }],
    [tool],
    new AbortController().signal,
  );
  assert.deepEqual(payload.thinking, { type: 'disabled' });
  assert.doesNotMatch(JSON.stringify(result), /test-secret/);
  assert.equal(result.usage.promptTokens, 2);
});
test('模型空响应与截断响应不能作为报告', async () => {
  for (const body of [
    { choices: [{ message: { content: '' } }] },
    { choices: [{ finish_reason: 'length', message: { content: '{}' } }] },
  ]) {
    const model = new DeepSeekModel(
      config,
      (async () => new Response(JSON.stringify(body))) as typeof fetch,
    );
    await assert.rejects(() => model.complete([], [], new AbortController().signal), AiFailure);
  }
});
test('服务错误不泄露供应商响应内容', async () => {
  const model = new DeepSeekModel(
    config,
    (async () => new Response('secret-provider-trace', { status: 401 })) as typeof fetch,
  );
  await assert.rejects(
    () => model.complete([], [], new AbortController().signal),
    (error: unknown) => error instanceof AiFailure && !error.message.includes('secret-provider'),
  );
});
test('查询、证据与报告成功保存，带上下文和用量', async () => {
  const { store, service } = setup([
    call('query_business', sample.query),
    call('submit_report', narrative()),
  ]);
  await service.submit(
    '1',
    store.conversationData.id,
    '最近预约情况',
    randomUUID(),
    async () => {},
  );
  assert.equal((await settle(store)).state, 'completed');
  assert.equal(store.reportData?.narrative.findings[0]?.text, '本期预约为 6次。');
  assert.equal(store.conversationData.context.lastQuery?.domain, 'reservations');
  assert.equal(store.reportData?.usage.promptTokens, 20);
});
test('重复提交不会重复执行同一个任务', async () => {
  const { store, service } = setup([
    call('query_business', sample.query),
    call('submit_report', narrative()),
  ]);
  const requestId = randomUUID();
  await Promise.all([
    service.submit('1', store.conversationData.id, '预约', requestId, async () => {}),
    service.submit('1', store.conversationData.id, '预约', requestId, async () => {}),
  ]);
  await settle(store);
  assert.equal(store.executions, 1);
});
test('上下文送入工具执行器，完整集合条件不依赖第一页', async () => {
  const context: AiContext = {
    userSelection: { domain: 'violations', filters: { status: 'active' }, cutoff: now },
  };
  const query: AiQueryExecutor = {
    execute: async (_input, received) => {
      assert.deepEqual(received.userSelection, context.userSelection);
      return structuredClone(sample);
    },
  };
  const { store, service } = setup(
    [call('query_business', { usePreviousUsers: true }), call('submit_report', narrative())],
    query,
  );
  store.conversationData.context = context;
  await service.submit(
    '1',
    store.conversationData.id,
    '这些人的预约',
    randomUUID(),
    async () => {},
  );
  await settle(store);
  assert.equal(store.taskData?.state, 'completed');
});
test('澄清问题不伪造已完成报告', async () => {
  const { store, service } = setup([
    call('ask_clarification', { question: '请选择未签到类型', options: ['窗口内', '已经失约'] }),
  ]);
  await service.submit('1', store.conversationData.id, '未签到', randomUUID(), async () => {});
  assert.equal((await settle(store)).state, 'needs_clarification');
  assert.equal(store.reportData, undefined);
});
test('重名对象进入澄清而不是选择第一个', async () => {
  const query: AiQueryExecutor = {
    execute: async () => {
      throw Object.assign(new Error('请选择用户'), { options: ['用户甲', '用户乙'] });
    },
  };
  const { store, service } = setup([call('query_business', {})], query);
  await service.submit(
    '1',
    store.conversationData.id,
    '查询同名用户',
    randomUUID(),
    async () => {},
  );
  assert.equal((await settle(store)).state, 'needs_clarification');
  assert.equal(store.taskData?.result.clarification?.options.length, 2);
});
test('取消运行任务后不能写入完成报告', async () => {
  let release: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const query: AiQueryExecutor = {
    execute: async () => {
      await wait;
      return structuredClone(sample);
    },
  };
  const { store, service } = setup([call('query_business', {})], query);
  const task = await service.submit(
    '1',
    store.conversationData.id,
    '查询',
    randomUUID(),
    async () => {},
  );
  await new Promise((resolve) => setTimeout(resolve, 10));
  await service.cancel('1', task.id);
  release();
  await service.stop();
  assert.equal(store.taskData?.state, 'cancelled');
  assert.equal(store.reportData, undefined);
});
test('权限在工具调用前后重新检查，撤销后停止', async () => {
  let checks = 0;
  const { store, service } = setup([
    call('query_business', {}),
    call('submit_report', narrative()),
  ]);
  await service.submit('1', store.conversationData.id, '查询', randomUUID(), async () => {
    if (++checks >= 4) throw new Error('revoked');
  });
  assert.equal((await settle(store)).state, 'failed');
  assert.equal(store.reportData, undefined);
});
test('模型格式错误只允许有限修正', async () => {
  const bad = call('submit_report', { title: '错误' });
  const { store, service, calls } = setup([bad, bad, bad]);
  await service.submit('1', store.conversationData.id, '查询', randomUUID(), async () => {});
  assert.equal((await settle(store)).state, 'failed');
  assert.equal(calls(), 2);
});
test('保存的明细证据总量不超过五百，汇总保持全量', async () => {
  let index = 0;
  const query: AiQueryExecutor = {
    execute: async () => ({
      ...structuredClone(sample),
      id: `E${++index}`,
      total: 1000,
      rows: Array.from({ length: 400 }, () => ({ count: 1 })),
    }),
  };
  const { store, service } = setup(
    [call('query_business', {}), call('query_business', {}), call('submit_report', narrative())],
    query,
  );
  await service.submit('1', store.conversationData.id, '查询', randomUUID(), async () => {});
  await settle(store);
  assert.equal(
    store.reportData?.evidence.reduce((sum, entry) => sum + entry.rows.length, 0),
    500,
  );
  assert.equal(store.reportData?.evidence[1]?.total, 1000);
  assert.equal(store.reportData?.evidence[1]?.truncated, true);
});
test('未配置服务不能执行新分析', async () => {
  const store = new MemoryStore();
  const model: AiModel = {
    complete: async () => {
      throw new Error('不应调用');
    },
  };
  const service = new AiOperationsService(store, model, executor, tool, readAiConfig({}));
  await assert.rejects(
    () => service.submit('1', store.conversationData.id, '查询', randomUUID(), async () => {}),
    HttpError,
  );
  assert.equal(service.status().enabled, false);
  assert.equal(store.taskData, undefined);
});
test('HTTP 接口要求登录和管理员权限，并隔离他人会话', async () => {
  const { store, service } = setup([]);
  const app = express();
  app.use(express.json());
  app.use(
    createAiRouter({
      service,
      store,
      authenticate: (request, _response, next) => {
        const role = request.header('x-test-role');
        if (!role) return next(new HttpError(401, 'UNAUTHORIZED', '未登录'));
        request.auth = {
          sessionId: 's',
          user: {
            id: request.header('x-test-user') || '1',
            username: 'test',
            displayName: 'test',
            status: 'active',
            role: role === 'student' ? 'student' : 'admin',
          },
        };
        next();
      },
      requireAdmin: requireRole('admin', 'super_admin'),
      authorize: async () => {},
    }),
  );
  app.use(errorHandler(createLogger({ sink: () => {} })));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}/admin/ai`;
  try {
    assert.equal((await fetch(`${base}/status`)).status, 401);
    assert.equal(
      (await fetch(`${base}/status`, { headers: { 'x-test-role': 'student' } })).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${base}/conversations/${store.conversationData.id}`, {
          headers: { 'x-test-role': 'admin', 'x-test-user': '2' },
        })
      ).status,
      404,
    );
    assert.equal(
      (await fetch(`${base}/status`, { headers: { 'x-test-role': 'admin' } })).status,
      200,
    );
    for (const query of ['', '?search=', '?search=%20%20', '?search=%E8%BF%90%E8%90%A5']) {
      const response = await fetch(`${base}/conversations${query}`, {
        headers: { 'x-test-role': 'admin' },
      });
      assert.equal(response.status, 200, `历史列表应允许空搜索：${query}`);
      const body = (await response.json()) as { data: { total: number } };
      assert.equal(body.data.total, 1);
    }
    assert.equal(
      (
        await fetch(`${base}/conversations?search=${'x'.repeat(121)}`, {
          headers: { 'x-test-role': 'admin' },
        })
      ).status,
      422,
    );
    assert.equal(
      (await fetch(`${base}/conversations/not-an-id`, { headers: { 'x-test-role': 'admin' } }))
        .status,
      400,
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  }
});
