import type { AiContext, AiDomain, AiFilters, AiQuery, AiTool } from './contracts.js';
import { AI_CAPABILITIES } from './contracts.js';
import { addBusinessDays, isValidBusinessDate, toBusinessDate } from '../lib/study-room-time.js';
import { HttpError } from '../middleware/errors.js';

export class QueryClarification extends Error {
  constructor(
    message: string,
    readonly options: string[],
  ) {
    super(message);
    this.name = 'QueryClarification';
  }
}

const dates = ['dateFrom', 'dateTo'];
const people = ['userId', 'role'];
const resources = ['roomId', 'seatId', 'slotId'];
export const queryRules: Record<AiDomain, { filters: string[]; groups: string[]; metrics: string[]; statuses: string[] }> = {
  users: {
    filters: [...dates, ...people, 'keyword', 'status'],
    groups: ['role', 'status', 'day'],
    metrics: ['count', 'distinctUsers'],
    statuses: ['active', 'disabled'],
  },
  rooms: {
    filters: ['roomId', 'keyword', 'status'],
    groups: ['status'],
    metrics: ['count'],
    statuses: ['open', 'closed', 'disabled'],
  },
  seats: {
    filters: ['roomId', 'seatId', 'keyword', 'status'],
    groups: ['room', 'status'],
    metrics: ['count'],
    statuses: ['available', 'maintenance', 'disabled'],
  },
  slots: {
    filters: ['roomId', 'slotId', 'keyword', 'status'],
    groups: ['room', 'status'],
    metrics: ['count'],
    statuses: ['active', 'inactive'],
  },
  availability: {
    filters: [...dates, ...resources, 'keyword', 'status'],
    groups: ['status', 'room'],
    metrics: ['count', 'bookableCount', 'reservedCount', 'maintenanceCount', 'disabledCount', 'availabilityRate'],
    statuses: ['available', 'reserved', 'maintenance', 'disabled'],
  },
  reservations: {
    filters: [...dates, ...people, ...resources, 'keyword', 'status', 'checkInState'],
    groups: ['day', 'user', 'room', 'seat', 'slot', 'status'],
    metrics: ['count', 'distinctUsers', 'checkedInCount', 'noShowCount', 'settledReservationCount', 'signInRate', 'noShowRate', 'outageCancelledCount', 'reservationCount'],
    statuses: ['pending', 'checked_in', 'completed', 'cancelled', 'no_show'],
  },
  violations: {
    filters: [...dates, ...people, ...resources, 'keyword', 'status', 'type'],
    groups: ['day', 'user', 'room', 'seat', 'slot', 'status', 'type'],
    metrics: ['count', 'distinctUsers'],
    statuses: ['active', 'revoked'],
  },
  feedback: {
    filters: [...dates, ...people, 'roomId', 'seatId', 'keyword', 'status', 'type'],
    groups: ['day', 'user', 'room', 'seat', 'status', 'type'],
    metrics: ['count', 'distinctUsers', 'resolvedRate'],
    statuses: ['pending', 'processing', 'resolved', 'rejected'],
  },
  statistics: {
    filters: [...dates, 'roomId', 'keyword'],
    groups: ['day', 'room', 'slot'],
    metrics: ['reservationCount', 'checkedInCount', 'noShowCount', 'outageCancelledCount', 'settledReservationCount', 'availableSeatMinutes', 'usedSeatMinutes', 'signInRate', 'noShowRate', 'utilizationRate'],
    statuses: [],
  },
  system: { filters: [], groups: [], metrics: ['count'], statuses: [] },
  settings: { filters: [], groups: [], metrics: ['count'], statuses: [] },
  audit: {
    filters: [...dates, 'userId', 'keyword'],
    groups: ['day', 'action'],
    metrics: ['count'],
    statuses: [],
  },
};

export function queryValidationError(field: string, message: string): never {
  throw new HttpError(422, 'VALIDATION_ERROR', message, { fields: { [field]: message } });
}
function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return queryValidationError(field, '必须提供普通对象');
  }
  return value as Record<string, unknown>;
}
const topKeys = ['domain', 'filters', 'mode', 'groupBy', 'metric', 'order', 'limit', 'comparePrevious', 'inheritContext', 'usePreviousUsers'];
const historical = ['reservations', 'violations', 'feedback', 'statistics', 'audit'];
export function parseBusinessQuery(input: unknown, context: AiContext = {}, now = new Date()): AiQuery {
  const raw = object(input, 'query');
  for (const key of Object.keys(raw)) if (!topKeys.includes(key)) queryValidationError(key, '未知查询字段，禁止提供 SQL');
  if (typeof raw.domain !== 'string' || !AI_CAPABILITIES.includes(raw.domain as AiDomain)) queryValidationError('domain', '未知业务模块');
  const domain = raw.domain as AiDomain;
  const rule = queryRules[domain];
  for (const flag of ['inheritContext', 'usePreviousUsers', 'comparePrevious']) {
    if (raw[flag] !== undefined && typeof raw[flag] !== 'boolean') queryValidationError(flag, '必须为布尔值');
  }
  const filters: Record<string, unknown> = {};
  if (raw.inheritContext === true && context.lastQuery) {
    const previous = parseBusinessQuery({ ...context.lastQuery, inheritContext: false, usePreviousUsers: false }, {}, now);
    for (const [key, value] of Object.entries(previous.filters)) {
      if (rule.filters.includes(key) && (previous.domain === domain || [...dates, ...resources, 'userId'].includes(key))) filters[key] = value;
    }
  }
  const explicit = object(raw.filters ?? {}, 'filters');
  // A new range replaces the inherited pair, so a half-range cannot silently retain an old endpoint.
  if ('dateFrom' in explicit || 'dateTo' in explicit) {
    delete filters.dateFrom;
    delete filters.dateTo;
  }
  Object.assign(filters, explicit);
  for (const [key, value] of Object.entries(filters)) {
    if (!rule.filters.includes(key)) queryValidationError(`filters.${key}`, `${domain} 不支持该筛选字段`);
    if (typeof value !== 'string' || !value.trim() || value.length > 128) queryValidationError(`filters.${key}`, '筛选值必须为 1-128 字符的字符串');
    filters[key] = value.trim();
    if (/;|--|\/\*|\*\/|\b(select|insert|update|delete|drop|union|alter|truncate|exec|sleep)\b/i.test(value)) queryValidationError(`filters.${key}`, '不接受 SQL 或 SQL 片段');
    if (key.endsWith('Id') && !/^[1-9]\d{0,19}$/.test(value)) queryValidationError(`filters.${key}`, 'ID 必须为正整数字符串');
  }
  if (filters.status && !rule.statuses.includes(String(filters.status))) queryValidationError('filters.status', '该模块不支持此状态');
  if (filters.role && !['student', 'admin', 'super_admin'].includes(String(filters.role))) queryValidationError('filters.role', '未知用户角色');
  if (filters.type && !(domain === 'violations' ? ['no_show'] : ['occupied_seat', 'equipment', 'environment', 'other']).includes(String(filters.type))) queryValidationError('filters.type', '未知业务类型');
  if (filters.checkInState && !['checked_in', 'not_checked_in'].includes(String(filters.checkInState))) queryValidationError('filters.checkInState', '签到状态必须为 checked_in 或 not_checked_in');
  const today = toBusinessDate(now);
  if (historical.includes(domain) && !filters.dateFrom && !filters.dateTo) {
    filters.dateFrom = addBusinessDays(today, -6);
    filters.dateTo = today;
  }
  if (domain === 'availability' && !filters.dateFrom && !filters.dateTo) {
    filters.dateFrom = today;
    filters.dateTo = today;
  }
  if (!!filters.dateFrom !== !!filters.dateTo) queryValidationError('filters.dateFrom', '开始日期和结束日期必须同时提供');
  if (filters.dateFrom && filters.dateTo) {
    const from = String(filters.dateFrom),
      to = String(filters.dateTo);
    if (!isValidBusinessDate(from) || !isValidBusinessDate(to)) queryValidationError('filters.dateFrom', '日期必须为有效 YYYY-MM-DD');
    if (from > to || (Date.parse(to) - Date.parse(from)) / 86400000 >= 366) queryValidationError('filters.dateTo', '范围必须有序且不超过 366 天');
    if (domain !== 'availability' && to > today) queryValidationError('filters.dateTo', '日期不能晚于上海今天');
    if (domain === 'availability' && (from !== to || from < today)) queryValidationError('filters.dateFrom', '实时可用性仅支持今天或预约窗口内的单日');
  }
  if (raw.mode !== 'list' && raw.mode !== 'aggregate') queryValidationError('mode', 'mode 必须为 list 或 aggregate');
  if (raw.groupBy !== undefined && (typeof raw.groupBy !== 'string' || !rule.groups.includes(raw.groupBy))) queryValidationError('groupBy', '不支持的分组维度');
  if (raw.mode === 'list' && raw.groupBy !== undefined) queryValidationError('groupBy', '明细模式不能分组');
  if (raw.metric !== undefined && (typeof raw.metric !== 'string' || !rule.metrics.includes(raw.metric))) queryValidationError('metric', '不支持的指标');
  if (raw.order !== undefined && raw.order !== 'asc' && raw.order !== 'desc') queryValidationError('order', '排序必须为 asc 或 desc');
  if (raw.limit !== undefined && (typeof raw.limit !== 'number' || !Number.isInteger(raw.limit) || raw.limit < 1 || raw.limit > 500)) queryValidationError('limit', 'limit 必须为 1-500 的整数');
  if (raw.comparePrevious && !historical.includes(domain)) queryValidationError('comparePrevious', '当前状态不能伪作历史环比；请查询 statistics 或业务事件');
  if (raw.usePreviousUsers && !['users', 'reservations', 'violations', 'feedback'].includes(domain)) queryValidationError('usePreviousUsers', '此模块不支持用户集合筛选');
  if (raw.usePreviousUsers && !context.userSelection) throw new QueryClarification('没有上一批用户，请先查询用户、预约、违约或反馈。', ['先查询来源用户集合']);
  if (raw.groupBy === 'day' && !filters.dateFrom) queryValidationError('groupBy', '按日分组需提供注册日期范围');
  const query: AiQuery = {
    domain,
    filters: filters as AiFilters,
    mode: raw.mode,
    limit: (raw.limit as number | undefined) ?? 500,
    order: raw.order === 'asc' ? 'asc' : 'desc',
    metric: (raw.metric as string | undefined) ?? (domain === 'statistics' ? 'reservationCount' : 'count'),
  };
  if (raw.groupBy !== undefined) query.groupBy = raw.groupBy as string;
  if (raw.comparePrevious !== undefined) query.comparePrevious = raw.comparePrevious as boolean;
  if (raw.inheritContext !== undefined) query.inheritContext = raw.inheritContext as boolean;
  if (raw.usePreviousUsers !== undefined) query.usePreviousUsers = raw.usePreviousUsers as boolean;
  return query;
}

export function previousQueryPeriod(filters: AiFilters): AiFilters {
  const { dateFrom, dateTo } = filters;
  if (!dateFrom || !dateTo) return queryValidationError('comparePrevious', '比较需要日期范围');
  const length = Math.round((Date.parse(dateTo) - Date.parse(dateFrom)) / 86400000) + 1;
  return {
    ...filters,
    dateFrom: addBusinessDays(dateFrom, -length),
    dateTo: addBusinessDays(dateFrom, -1),
  };
}

const stringFilter = { type: 'string', minLength: 1, maxLength: 128 };
export const queryBusinessTool: AiTool = {
  type: 'function',
  function: {
    name: 'query_business',
    description: '只读业务查询。状态只能放 filters.status，不得放顶层。各域允许的筛选、分组、指标、状态：' + JSON.stringify(queryRules) + '。seats 按 room 分组同时返回 count、availableCount、maintenanceCount、disabledCount，无需按房间或状态逐次调用。日期为 Asia/Shanghai，历史默认含今天最近7天。count 是匹配行数；statistics 使用快照业务指标和完整性；比率分母为零返回 null。用户以 ID 表示。keyword 只定位用户或房间，歧义需澄清。usePreviousUsers 使用完整来源筛选与截止时间。当前状态不可环比。availability 需 roomId/slotId，默认今天；同时返回 bookableCount（正常且未占用）、reservedCount（正常且被时间重叠的 pending/checked_in 预约占用）、maintenanceCount、disabledCount，零占用明确返回0，不是缺失；facts 按完整匹配集合计算，状态筛选会缩小该集合。明细/排名最多500条；模型应只接收前20条，facts 始终覆盖全集。',
    // Keep a conventional object schema for ordinary (non-strict) tool calling.
    // Domain-specific validation remains authoritative in parseBusinessQuery.
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['domain', 'mode', 'filters'],
      properties: {
        domain: { type: 'string', enum: AI_CAPABILITIES },
        mode: { type: 'string', enum: ['list', 'aggregate'] },
        filters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            dateFrom: {
              type: 'string',
              description: '开始日期，YYYY-MM-DD，必须与 dateTo 同时给出；不指定时省略两者。',
            },
            dateTo: { type: 'string', description: '结束日期，YYYY-MM-DD，含当天。' },
            ...Object.fromEntries(['userId', 'roomId', 'seatId', 'slotId'].map((key) => [key, { type: 'string', description: '正整数对象编号，以字符串传入。' }])),
            keyword: {
              ...stringFilter,
              description: '姓名、学号或房间名称定位；保留用户给出的完整名称，不能缩成地点或部分名称；匹配多个对象将要求选择。',
            },
            status: {
              type: 'string',
              enum: [...new Set(Object.values(queryRules).flatMap((rule) => rule.statuses))],
            },
            role: { type: 'string', enum: ['student', 'admin', 'super_admin'] },
            checkInState: { type: 'string', enum: ['checked_in', 'not_checked_in'] },
            type: {
              type: 'string',
              enum: ['no_show', 'occupied_seat', 'equipment', 'environment', 'other'],
            },
          },
        },
        groupBy: {
          type: 'string',
          enum: [...new Set(Object.values(queryRules).flatMap((rule) => rule.groups))],
          description: '仅 aggregate 可用；房间为 room，不能写 roomId。不分组则省略。',
        },
        metric: {
          type: 'string',
          enum: [...new Set(Object.values(queryRules).flatMap((rule) => rule.metrics))],
        },
        order: { type: 'string', enum: ['asc', 'desc'] },
        limit: { type: 'integer', minimum: 1, maximum: 500 },
        comparePrevious: {
          type: 'boolean',
          description: '后端计算紧邻的等长上期，仅历史事件或统计支持。',
        },
        inheritContext: {
          type: 'boolean',
          description: '继承上轮相关筛选；明确给出的新条件覆盖旧条件。',
        },
        usePreviousUsers: { type: 'boolean', description: '使用上次完整用户筛选集合。' },
      },
    },
  },
};
