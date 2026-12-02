import assert from 'node:assert/strict';
import test from 'node:test';
import { sseData, completedStatements } from '../src/ai/stream.js';
import { DeepSeekModel } from '../src/ai/model.js';
import { readAiConfig } from '../src/ai/config.js';

const nl = String.fromCharCode(10);
const frame = (data: unknown) =>
  'data: ' + (typeof data === 'string' ? data : JSON.stringify(data)) + nl + nl;
function stream(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let index = 0; index < bytes.length; index += 3)
        controller.enqueue(bytes.slice(index, index + 3));
      controller.close();
    },
  });
}
test('SSE handles split UTF-8, CRLF, comments and multiple events', async () => {
  const text = ':heartbeat' + nl + nl + frame({ text: '中文证据' }) + frame('[DONE]');
  const values = [];
  for await (const data of sseData(stream(text.split(nl).join(String.fromCharCode(13) + nl))))
    values.push(data);
  assert.deepEqual(values, [JSON.stringify({ text: '中文证据' }), '[DONE]']);
});
test('SSE rejects an incomplete final frame', async () => {
  await assert.rejects(async () => {
    for await (const data of sseData(stream('data: {'))) void data;
  });
});
test('partial report statements preserve braces inside strings and reject unfinished objects', () => {
  const statement = { text: '预约 {{E1.total}}，含引号 " 与括号 }', evidenceIds: ['E1'] };
  const prefix = '{"findings":[' + JSON.stringify(statement) + ',{"text":"unfinished';
  assert.deepEqual(completedStatements(prefix, 'findings'), [statement]);
  assert.deepEqual(completedStatements(prefix, 'hypotheses'), []);
});
test('provider stream merges tool argument deltas and token usage', async () => {
  let payload: Record<string, unknown> = {};
  let previews = 0;
  const chunks = [
    {
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: 'call-one',
                type: 'function',
                function: { name: 'ask_clarification', arguments: '{"question":' },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          delta: { tool_calls: [{ index: 0, function: { arguments: '"请选择","options":[]}' } }] },
          finish_reason: 'tool_calls',
        },
      ],
    },
    { choices: [], usage: { prompt_tokens: 7, completion_tokens: 9 } },
  ];
  const model = new DeepSeekModel({ ...readAiConfig({}), apiKey: 'mock' }, (async (
    _url,
    options,
  ) => {
    payload = JSON.parse(String(options?.body));
    return new Response(stream(chunks.map(frame).join('') + frame('[DONE]')), {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  }) as typeof fetch);
  const result = await model.complete([], [], new AbortController().signal, () => previews++);
  assert.equal(payload.stream, true);
  assert.equal(previews, 2);
  assert.equal(result.message.tool_calls?.[0]?.function.name, 'ask_clarification');
  assert.deepEqual(JSON.parse(result.message.tool_calls![0]!.function.arguments), {
    question: '请选择',
    options: [],
  });
  assert.deepEqual(result.usage, { promptTokens: 7, completionTokens: 9 });
});
test('provider stream missing DONE or truncated output fails without a report', async () => {
  for (const text of [
    frame({ choices: [{ delta: { content: 'partial' }, finish_reason: 'stop' }] }),
    frame({ choices: [{ delta: {}, finish_reason: 'length' }] }) + frame('[DONE]'),
  ]) {
    const model = new DeepSeekModel(
      { ...readAiConfig({}), apiKey: 'mock' },
      (async () =>
        new Response(stream(text), {
          headers: { 'Content-Type': 'text/event-stream' },
        })) as typeof fetch,
    );
    await assert.rejects(() => model.complete([], [], new AbortController().signal));
  }
});

test('valid tool calls beyond the query budget report a budget error rather than malformed data', async () => {
  const text = frame({
    choices: [{ delta: { tool_calls: [{
      index: 7, id: 'call-eight', type: 'function',
      function: { name: 'query_business', arguments: '{}' },
    }] }, finish_reason: 'tool_calls' }],
  }) + frame('[DONE]');
  const model = new DeepSeekModel(
    { ...readAiConfig({}), apiKey: 'mock' },
    (async () => new Response(stream(text), {
      headers: { 'Content-Type': 'text/event-stream' },
    })) as typeof fetch,
  );
  await assert.rejects(
    () => model.complete([], [], new AbortController().signal),
    (error: unknown) => error instanceof Error && 'code' in error && error.code === 'AI_BUDGET_EXCEEDED',
  );
});
