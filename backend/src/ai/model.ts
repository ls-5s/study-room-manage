import type { AiChatMessage, AiModel, AiModelResult, AiTool, AiToolCall } from './contracts.js';
import type { AiConfig } from './config.js';
import { sseData } from './stream.js';

export class AiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AiFailure';
  }
}

export class DeepSeekModel implements AiModel {
  constructor(
    private readonly config: AiConfig,
    private readonly fetcher: typeof fetch = fetch,
    private readonly options: { requiredTool?: string } = {},
  ) {}

  async complete(
    messages: AiChatMessage[],
    tools: AiTool[],
    signal: AbortSignal,
    onToolDelta?: (call: AiToolCall) => void,
  ): Promise<AiModelResult> {
    if (!this.config.apiKey)
      throw new AiFailure('AI_NOT_CONFIGURED', 'AI 服务未启用，请配置后端模型密钥。');
    const timed = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    try {
      const response = await this.fetcher(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: timed,
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.model,
          messages,
          tools,
          tool_choice: this.options.requiredTool
            ? { type: 'function', function: { name: this.options.requiredTool } }
            : 'auto',
          thinking: { type: 'disabled' },
          stream: true,
          stream_options: { include_usage: true },
          temperature: 0.1,
          max_tokens: 3000,
        }),
      });
      if (!response.ok)
        throw new AiFailure(
          response.status === 429 ? 'AI_RATE_LIMITED' : 'AI_PROVIDER_ERROR',
          response.status === 429
            ? '模型服务请求频率受限，请稍后重新查询。'
            : '模型服务暂时不可用，请检查后端模型配置或稍后重试。',
        );
      if (response.headers.get('content-type')?.includes('text/event-stream')) {
        if (!response.body) throw new AiFailure('AI_INVALID_RESPONSE', '模型返回了空响应。');
        const calls = new Map<number, AiToolCall>();
        let content = '';
        let finished = false;
        let done = false;
        const usage = { promptTokens: 0, completionTokens: 0 };
        for await (const data of sseData(response.body)) {
          signal.throwIfAborted();
          if (data === '[DONE]') {
            done = true;
            break;
          }
          const chunk = JSON.parse(data) as {
            choices?: {
              finish_reason?: string | null;
              delta?: {
                content?: string;
                tool_calls?: {
                  index: number;
                  id?: string;
                  type?: string;
                  function?: { name?: string; arguments?: string };
                }[];
              };
            }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          if (chunk.usage) {
            usage.promptTokens = chunk.usage.prompt_tokens ?? 0;
            usage.completionTokens = chunk.usage.completion_tokens ?? 0;
          }
          const choice = chunk.choices?.[0];
          if (!choice) continue;
          if (choice.finish_reason === 'length' || choice.finish_reason === 'content_filter')
            throw new AiFailure('AI_INVALID_RESPONSE', '模型结果不完整，请缩小问题范围后重试。');
          if (choice.finish_reason) finished = true;
          if (typeof choice.delta?.content === 'string') content += choice.delta.content;
          for (const delta of choice.delta?.tool_calls ?? []) {
            if (
              !Number.isInteger(delta.index) ||
              delta.index < 0 ||
              (delta.type && delta.type !== 'function')
            )
              throw new AiFailure('AI_INVALID_RESPONSE', '模型工具调用格式不正确。');
            if (delta.index > 6)
              throw new AiFailure('AI_BUDGET_EXCEEDED', '查询步骤超过本轮上限，请拆分问题。');
            const call = calls.get(delta.index) ?? {
              id: '',
              type: 'function' as const,
              function: { name: '', arguments: '' },
            };
            if (delta.id) call.id += delta.id;
            if (delta.function?.name) call.function.name += delta.function.name;
            if (delta.function?.arguments) call.function.arguments += delta.function.arguments;
            if (call.id.length > 128 || call.function.arguments.length > 30_000)
              throw new AiFailure('AI_INVALID_RESPONSE', '模型工具参数格式不正确。');
            calls.set(delta.index, call);
            onToolDelta?.(call);
          }
        }
        const toolCalls = [...calls.values()];
        if (
          !done ||
          !finished ||
          toolCalls.some((call) => !call.id || !call.function.name) ||
          new Set(toolCalls.map((call) => call.id)).size !== toolCalls.length ||
          (!toolCalls.length && !content.trim())
        )
          throw new AiFailure('AI_INVALID_RESPONSE', '模型事件流不完整，请重新查询。');
        return {
          message: {
            role: 'assistant',
            content: content || null,
            ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
          },
          usage,
        };
      }
      // Compatibility with non-streaming provider proxies; output is still validated.
      const reader = response.body?.getReader();
      if (!reader) throw new AiFailure('AI_INVALID_RESPONSE', '模型返回了空响应。');
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 1_000_000)
            throw new AiFailure('AI_INVALID_RESPONSE', '模型响应过大，请缩小查询范围。');
          chunks.push(part.value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
        choices?: {
          finish_reason?: string;
          message?: { content?: unknown; tool_calls?: unknown };
        }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const choice = body.choices?.[0];
      if (!choice?.message || choice.finish_reason === 'length')
        throw new AiFailure('AI_INVALID_RESPONSE', '模型结果不完整，请缩小问题范围后重试。');
      const rawCalls = choice.message.tool_calls;
      let calls: AiToolCall[] | undefined;
      if (rawCalls !== undefined) {
        if (!Array.isArray(rawCalls))
          throw new AiFailure('AI_INVALID_RESPONSE', '模型工具调用格式不正确。');
        if (rawCalls.length > 7)
          throw new AiFailure('AI_BUDGET_EXCEEDED', '查询步骤超过本轮上限，请拆分问题。');
        calls = rawCalls.map((item: unknown) => {
          const call = item as Partial<AiToolCall>;
          if (
            !call ||
            typeof call.id !== 'string' ||
            call.id.length > 128 ||
            call.type !== 'function' ||
            typeof call.function?.name !== 'string' ||
            typeof call.function.arguments !== 'string' ||
            call.function.arguments.length > 30_000
          )
            throw new AiFailure('AI_INVALID_RESPONSE', '模型工具参数格式不正确。');
          return {
            id: call.id,
            type: 'function',
            function: { name: call.function.name, arguments: call.function.arguments },
          };
        });
        if (new Set(calls.map((call) => call.id)).size !== calls.length)
          throw new AiFailure('AI_INVALID_RESPONSE', '模型工具调用编号重复。');
      }
      const content = typeof choice.message.content === 'string' ? choice.message.content : null;
      if (!calls?.length && !content?.trim())
        throw new AiFailure('AI_INVALID_RESPONSE', '模型返回了空结果。');
      const tokens = (value: unknown) =>
        typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
      return {
        message: { role: 'assistant', content, ...(calls?.length ? { tool_calls: calls } : {}) },
        usage: {
          promptTokens: tokens(body.usage?.prompt_tokens),
          completionTokens: tokens(body.usage?.completion_tokens),
        },
      };
    } catch (error) {
      if (error instanceof AiFailure) throw error;
      if (signal.aborted) throw new AiFailure('AI_CANCELLED', '分析已取消或超过执行时限。');
      if (timed.aborted) throw new AiFailure('AI_TIMEOUT', '模型请求超时，请稍后重新查询。');
      throw new AiFailure('AI_PROVIDER_ERROR', '模型连接失败或响应格式异常，请稍后重试。');
    }
  }
}
