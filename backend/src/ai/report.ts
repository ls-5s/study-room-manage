import type { AiEvidence, AiFact, AiNarrative, AiStatement, AiTool } from './contracts.js';

export function renderAiFact(fact: AiFact): string {
  if (fact.value === null) return '暂无可计算数据';
  if (typeof fact.value === 'boolean') return fact.value ? '是' : '否';
  if (
    typeof fact.value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(fact.value) &&
    Number.isFinite(Date.parse(fact.value))
  )
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(fact.value));
  if (typeof fact.value === 'number') {
    const rounded = (n: number) => String(Number(n.toFixed(2)));
    if (fact.unit === 'ratio')
      return rounded(fact.value * 100) + (/(?:^|_)delta$/.test(fact.key) ? ' 个百分点' : '%');
    if (fact.unit === 'percent' || fact.unit === '%') return rounded(fact.value) + '%';
    if (fact.unit === 'percentagePoints') return rounded(fact.value) + ' 个百分点';
  }
  return `${fact.value}${fact.unit ?? ''}`;
}

const statementSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    text: { type: 'string', description: '不填写任何字面数字；使用 {{E1.factKey}} 引用事实值。' },
    evidenceIds: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: '^E[1-9][0-9]*$' },
      description:
        '只填写本轮证据的 id，例如 ["E1","E2"]。不要填写 E1.row1_count、{{E1.count}} 或历史证据编号；指标路径仅用于 text 中的占位符。',
    },
  },
  required: ['text', 'evidenceIds'],
};

export const reportTool: AiTool = {
  type: 'function',
  function: {
    name: 'submit_report',
    description:
      '查询结束后提交简短答复，只回答用户要求，不附加整篇报告。只能引用本轮已取得的证据，数字使用事实占位符。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string' },
        answer: {
          type: 'array',
          minItems: 1,
          maxItems: 2,
          items: statementSchema,
          description:
            '简短答复，覆盖用户每一个要求，不附加假设、建议和无关排名。只问一个目标时只写一段。',
        },
      },
      required: ['title', 'answer'],
    },
  },
};

export const clarifyTool: AiTool = {
  type: 'function',
  function: {
    name: 'ask_clarification',
    description: '问题含糊、不支持，或需要选择重名对象时，说明原因并请求补充。不编造查询结果。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        question: { type: 'string' },
        options: { type: 'array', items: { type: 'string' }, maxItems: 6 },
      },
      required: ['question', 'options'],
    },
  },
};

function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new Error('结果必须为对象');
  return input as Record<string, unknown>;
}
function text(input: unknown, max = 1500): string {
  if (typeof input !== 'string' || !input.trim() || input.length > max)
    throw new Error('文本缺失或过长');
  return input.trim();
}

export function validateClarification(input: unknown) {
  const value = object(input);
  if (!Array.isArray(value.options) || value.options.length > 6) throw new Error('澄清选项无效');
  return {
    question: text(value.question, 600),
    options: value.options.map((item) => text(item, 200)),
  };
}

export function validateNarrative(input: unknown, evidence: AiEvidence[]): AiNarrative {
  if (!evidence.length) throw new Error('报告需要真实查询证据');
  const value = object(input);
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const render = (inputText: unknown, refs: string[], section = 'findings') => {
    let template = text(inputText);
    // Resource names and date/time strings can themselves contain digits.
    // Bind exact known string facts to evidence before validating numeric claims.
    const strings = evidence
      .filter((item) => refs.includes(item.id))
      .flatMap((item) =>
        item.facts
          .filter(
            (fact) =>
              typeof fact.value === 'string' &&
              /[0-9]/.test(fact.value) &&
              /[^0-9.]/.test(fact.value) &&
              fact.value.length >= 4,
          )
          .map((fact) => ({
            value: String(fact.value),
            reference: '{{' + item.id + '.' + fact.key + '}}',
          })),
      )
      .sort((a, b) => b.value.length - a.value.length);
    for (const fact of strings)
      template = template
        .split(/(\{\{[^}]+\}\})/g)
        .map((part) => (part.startsWith('{{') ? part : part.split(fact.value).join(fact.reference)))
        .join('');
    const without = template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
      const [id, key, extra] = path.split('.');
      if (
        !id ||
        !key ||
        extra ||
        !refs.includes(id) ||
        !byId.get(id)?.facts.some((fact) => fact.key === key)
      ) {
        const safePath = /^[A-Za-z][A-Za-z0-9_.]{0,100}$/.test(path) ? path : '[格式无效]';
        throw new Error(
          `指标引用无效：${safePath}。请只使用本轮 facts 中存在的 key，并在该段 evidenceIds 中包含相应证据编号。`,
        );
      }
      return '';
    });
    if (/\d|\{\{|\}\}/.test(without)) throw new Error('正文中的数字必须引用后端指标');
    // A qualified hypothesis/question is allowed outside findings; a categorical
    // causal assertion is still rejected, including in a hypotheses section.
    if (/证明了|根本原因|必然|确定是/.test(without))
      throw new Error('不能断言数据未证明的因果关系');
    for (const match of without.matchAll(/导致|原因是/g)) {
      const prefix =
        without
          .slice(0, match.index)
          .split(/[。！？；\n]/)
          .at(-1) ?? '';
      if (
        ['findings', 'answer'].includes(section) ||
        !/可能|或许|是否|待核实|需.{0,4}核实/.test(prefix)
      )
        throw new Error('不能断言数据未证明的因果关系');
    }
    return template.replace(
      /\{\{([^}]+)\}\}(\s*(?:个百分点|[%％]))?/g,
      (_match, path: string, suffix: string | undefined) => {
        const [id, key] = path.split('.');
        const fact = byId.get(id!)!.facts.find((item) => item.key === key)!;
        const rendered = renderAiFact(fact);
        const unitAlreadyRendered =
          typeof fact.value === 'number' &&
          ['ratio', 'percent', '%', 'percentagePoints'].includes(fact.unit ?? '');
        return rendered + (unitAlreadyRendered ? '' : (suffix ?? ''));
      },
    );
  };
  const section = (name: string): AiStatement[] => {
    const items = value[name];
    if (!Array.isArray(items) || items.length > 8) throw new Error('报告段落格式无效');
    return items.map((inputItem, index) => {
      if (!inputItem || typeof inputItem !== 'object' || Array.isArray(inputItem))
        throw new Error(
          name + '[' + index + '] 必须为含 text 和 evidenceIds 的对象，不能直接填写字符串。',
        );
      const item = object(inputItem);
      if (
        !Array.isArray(item.evidenceIds) ||
        !item.evidenceIds.length ||
        item.evidenceIds.some((id) => typeof id !== 'string' || !byId.has(id))
      )
        throw new Error(
          `${name}[${index}].evidenceIds 必须是本轮证据编号数组，可用编号：${[...byId.keys()].join('、')}；不要填写指标路径、历史证据编号或空数组。收到：${Array.isArray(item.evidenceIds) ? item.evidenceIds.map(id => typeof id === 'string' && /^[A-Za-z][A-Za-z0-9_.]{0,100}$/.test(id) ? id : '[格式无效]').join('、') : '[非数组]'}`,
        );
      const refs = [...(item.evidenceIds as string[])];
      // A valid metric reference unambiguously determines its source evidence.
      // Fill missing links without guessing or accepting unknown metrics.
      if (typeof item.text === 'string')
        for (const match of item.text.matchAll(/\{\{([A-Za-z][A-Za-z0-9]*)\.([A-Za-z0-9_]+)\}\}/g))
          if (
            byId.get(match[1]!)?.facts.some((fact) => fact.key === match[2]) &&
            !refs.includes(match[1]!)
          )
            refs.push(match[1]!);
      try {
        return { text: render(item.text, refs, name), evidenceIds: [...new Set(refs)] };
      } catch (error) {
        throw new Error(
          name + '[' + index + ']：' + (error instanceof Error ? error.message : '报告校验失败'),
          { cause: error },
        );
      }
    });
  };
  const limitations = value.limitations ?? [];
  if (!Array.isArray(limitations) || limitations.length > 10) throw new Error('数据限制格式无效');
  const title = text(value.title, 120);
  if (/\d/.test(title)) throw new Error('标题不应自行填写数字');
  const answer = value.answer === undefined ? undefined : section('answer');
  if (answer && (answer.length < 1 || answer.length > 2)) throw new Error('简短答复需要一到两段');
  const findings = value.findings === undefined ? (answer ?? []) : section('findings');
  if (!findings.length) throw new Error('报告至少需要一条有依据的发现');
  return {
    title,
    ...(answer ? { answer } : {}),
    findings,
    hypotheses: value.hypotheses === undefined ? [] : section('hypotheses'),
    suggestions: value.suggestions === undefined ? [] : section('suggestions'),
    limitations: [
      ...new Set([
        ...limitations.map((item) => render(item, [...byId.keys()])),
        ...evidence.flatMap((item) => item.limitations),
      ]),
    ],
  };
}
