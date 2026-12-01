import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryTypes, type Sequelize } from 'sequelize';
import { BusinessQueryExecutor, parseBusinessQuery, previousQueryPeriod, QueryClarification, queryBusinessTool } from '../src/ai/query-executor.js';
import type { AiContext, AiEvidence, AiQuery } from '../src/ai/contracts.js';
import type { StatisticsService, StatisticsTrend, StatisticsTrendItem } from '../src/services/statistics.service.js';
import type { SystemService } from '../src/services/system.service.js';

const now = new Date('2026-11-29T16:15:00.000Z'); // Shanghai November 30, UTC November 29.
const signal = () => new AbortController().signal;
interface Call {
  sql: string;
  options: { replacements: Record<string, unknown>; type: unknown; logging: unknown };
}
type Responder = (call: Call) => Record<string, unknown>[];
function harness(respond: Responder = () => [], trend?: (from: string, to: string, group: string, room?: string) => Promise<StatisticsTrend>) {
  const calls: Call[] = [];
  const sequelize = {
    query: async (sql: string, options: Call['options']) => {
      const call = { sql, options };
      calls.push(call);
      return respond(call);
    },
  } as unknown as Sequelize;
  const statistics = {
    trend:
      trend ??
      (async () => {
        throw new Error('unexpected statistics access');
      }),
    refreshCurrentDay: () => {
      throw new Error('write attempted');
    },
  } as unknown as StatisticsService;
  const system = {
    getSettings: async () => ({
      reservation: { advanceDays: 7, dailyLimit: 2, createPerMinute: 10, cancelPerMinute: 10 },
      feedback: { createPerMinute: 3, createPerHour: 10 },
      violation: { threshold: 3, restrictionDays: 7 },
      password: 'SECRET',
    }),
    status: async () => ({
      service: {
        version: '0.1.0',
        uptimeSeconds: 60,
        currentTime: now.toISOString(),
        businessDate: '2026-11-30',
        timezone: 'Asia/Shanghai',
        jobsEnabled: true,
      },
      database: { status: 'connected', latencyMs: 2, password: 'SECRET' },
      jobs: [
        {
          name: 'reservation-state',
          state: 'idle',
          consecutiveFailures: 0,
          lastStartedAt: null,
          lastFinishedAt: null,
          lastErrorName: 'SECRET',
        },
      ],
      requestId: 'SECRET',
    }),
  } as unknown as SystemService;
  return {
    executor: new BusinessQueryExecutor({ sequelize, statistics, system, now: () => now }),
    calls,
  };
}
function values(evidence: AiEvidence) {
  return Object.fromEntries(evidence.facts.map((fact) => [fact.key, fact.value]));
}
function aggregateRow(extra: Record<string, unknown> = {}) {
  return { _fact_count: '0', _total: '1', count: '0', ...extra };
}
function item(key: string, checked: number, missed: number, available: number, used: number): StatisticsTrendItem {
  return {
    key,
    label: 'PRIVATE_NAME',
    reservationCount: checked + missed + 2,
    checkedInCount: checked,
    noShowCount: missed,
    outageCancelledCount: 1,
    settledReservationCount: checked + missed,
    availableSeatMinutes: available,
    usedSeatMinutes: used,
    signInRate: checked / (checked + missed) || 0,
    noShowRate: missed / (checked + missed) || 0,
    utilizationRate: used / available || 0,
    hasSettledData: checked + missed > 0,
    hasUtilizationData: available > 0,
    hasData: true,
  };
}
function trend(items: StatisticsTrendItem[], from = '2026-11-24', to = '2026-11-30', missing: string[] = []): StatisticsTrend {
  return {
    dateFrom: from,
    dateTo: to,
    groupBy: 'room',
    timezone: 'Asia/Shanghai',
    generatedAt: now.toISOString(),
    items,
    coverage: {
      availableDates: missing.length === 7 ? [] : [to],
      missingDates: missing,
      pendingDates: [],
      isComplete: missing.length === 0,
    },
  };
}

test('strict input validation rejects unknown fields, SQL, unsupported dimensions, enums and limits before accessing DB', async () => {
  const { executor, calls } = harness();
  const invalid: unknown[] = [
    null,
    [],
    'SELECT 1',
    { domain: 'users', mode: 'aggregate', sql: 'SELECT 1' },
    { domain: 'users', mode: 'aggregate', filters: { email: 'private' } },
    {
      domain: 'users',
      mode: 'aggregate',
      filters: { keyword: "x' UNION SELECT password_hash FROM users --" },
    },
    { domain: 'users', mode: 'aggregate', groupBy: 'password_hash' },
    { domain: 'reservations', mode: 'aggregate', filters: { status: 'active' } },
    { domain: 'feedback', mode: 'aggregate', filters: { type: 'no_show' } },
    { domain: 'users', mode: 'aggregate', filters: { role: 'root' } },
    { domain: 'reservations', mode: 'list', filters: { checkInState: 'true' } },
    { domain: 'users', mode: 'list', limit: 501 },
    { domain: 'users', mode: 'list', limit: 1.5 },
    { domain: 'users', mode: 'list', comparePrevious: 'true' },
    { domain: 'users', mode: 'list', filters: { userId: '1 OR 1=1' } },
    { domain: 'settings', mode: 'aggregate', groupBy: 'status' },
    { domain: 'slots', mode: 'list', metric: 'utilizationRate' },
  ];
  for (const query of invalid) await assert.rejects(executor.execute(query, {}, 'e', signal()));
  assert.equal(calls.length, 0);
});

test('Shanghai defaults include today, leap days work, equal previous period handles year boundaries', () => {
  const query = parseBusinessQuery({ domain: 'reservations', mode: 'aggregate' }, {}, now);
  assert.deepEqual(query.filters, { dateFrom: '2026-11-24', dateTo: '2026-11-30' });
  assert.deepEqual(previousQueryPeriod(query.filters), {
    dateFrom: '2026-11-17',
    dateTo: '2026-11-23',
  });
  assert.deepEqual(previousQueryPeriod({ dateFrom: '2026-01-01', dateTo: '2026-01-03', userId: '99' }), { dateFrom: '2025-12-29', dateTo: '2025-12-31', userId: '99' });
  assert.doesNotThrow(() =>
    parseBusinessQuery(
      {
        domain: 'feedback',
        mode: 'list',
        filters: { dateFrom: '2024-02-29', dateTo: '2024-02-29' },
      },
      {},
      now,
    ),
  );
  for (const filters of [{ dateFrom: '2026-02-29', dateTo: '2026-03-01' }, { dateFrom: '2026-11-29' }, { dateFrom: '2026-11-30', dateTo: '2026-11-29' }, { dateFrom: '2026-11-30', dateTo: '2026-12-01' }, { dateFrom: '2025-01-01', dateTo: '2026-11-30' }]) assert.throws(() => parseBusinessQuery({ domain: 'reservations', mode: 'list', filters }, {}, now));
});

test('context inheritance preserves applicable filters and does not import domain-specific statuses', () => {
  const context: AiContext = {
    lastQuery: {
      domain: 'violations',
      mode: 'list',
      filters: {
        dateFrom: '2026-11-25',
        dateTo: '2026-11-27',
        userId: '2',
        roomId: '3',
        status: 'revoked',
        type: 'no_show',
      },
    },
  };
  assert.deepEqual(parseBusinessQuery({ domain: 'reservations', mode: 'list', inheritContext: true }, context, now).filters, { dateFrom: '2026-11-25', dateTo: '2026-11-27', userId: '2', roomId: '3' });
  assert.throws(() =>
    parseBusinessQuery(
      {
        domain: 'reservations',
        mode: 'list',
        inheritContext: true,
        filters: { dateFrom: '2026-11-28' },
      },
      context,
      now,
    ),
  );
  assert.deepEqual(parseBusinessQuery({ domain: 'users', mode: 'list' }, {}, now).filters, {});
  for (const domain of ['users', 'rooms', 'seats', 'slots', 'system', 'settings', 'availability']) assert.throws(() => parseBusinessQuery({ domain, mode: 'aggregate', comparePrevious: true }, {}, now));
});

test('SQL binds keyword including quotes, preserves huge IDs as strings, only SELECT and safe projected user data', async () => {
  const { executor, calls } = harness((call) =>
    call.sql.includes('display_name LIKE')
      ? [{ id: '18446744073709551615' }]
      : [
          aggregateRow({
            _fact_count: '1',
            _fact_distinctUsers: '1',
            distinctUsers: '1',
            count: '1',
          }),
        ],
  );
  const evidence = await executor.execute({ domain: 'users', mode: 'aggregate', filters: { keyword: "O'Brien" } }, {}, 'sql', signal());
  assert.equal(evidence.query.filters.userId, '18446744073709551615');
  assert.equal(calls[0]!.options.replacements.keyword, "%O'Brien%");
  assert.ok(calls.every((call) => !call.sql.includes("O'Brien")));
  assert.ok(calls.every((call) => /^(SELECT|WITH)\b/.test(call.sql) && call.options.type === QueryTypes.SELECT && call.options.logging === false));
  const finalSql = calls.at(-1)!.sql;
  assert.ok(!/password|email|phone|display_name|username/.test(finalSql));
  assert.ok(finalSql.includes('LEFT JOIN') && finalSql.includes('totals AS'));
  assert.equal(evidence.userSelection?.filters.userId, '18446744073709551615');
});

test('ambiguous users/rooms show safe names with explicit IDs and never silently choose a match', async () => {
  const { executor } = harness((call) => (call.sql.includes('display_name LIKE') ? [{ id: '1' }, { id: '2' }] : []));
  await assert.rejects(executor.execute({ domain: 'users', mode: 'list', filters: { keyword: '张' } }, {}, 'e', signal()), (error: unknown) => error instanceof QueryClarification && error.options.join(',') === 'userId=1,userId=2');
  const other = harness((call) =>
    call.sql.includes('location LIKE')
      ? [
          { id: '7', label: '图书馆三层自习室' },
          { id: '8', label: '图书馆静音区' },
        ]
      : [],
  );
  await assert.rejects(other.executor.execute({ domain: 'rooms', mode: 'list', filters: { keyword: '图书馆' } }, {}, 'e', signal()), (error: unknown) => error instanceof QueryClarification && error.options.join(',') === '图书馆三层自习室（roomId=7）,图书馆静音区（roomId=8）');
  await assert.rejects(harness().executor.execute({ domain: 'audit', mode: 'list', filters: { keyword: 'missing' } }, {}, 'e', signal()), QueryClarification);
});

test('完整房间名称优先于地点模糊匹配，同名房间仍需选择', async () => {
  const respond: Responder = (call) =>
    call.sql.includes('location LIKE')
      ? [
          { id: '31', label: '图书馆静音区', exactName: 0 },
          { id: '4', label: '图书馆三层自习室', exactName: 1 },
        ]
      : [aggregateRow()];
  const { executor } = harness(respond);
  const evidence = await executor.execute({ domain: 'slots', mode: 'list', filters: { keyword: '图书馆三层自习室' } }, {}, 'E1', signal());
  assert.equal(evidence.query.filters.roomId, '4');
  const duplicates = harness((call) =>
    call.sql.includes('location LIKE')
      ? [
          { id: '4', label: '同名房间', exactName: 1 },
          { id: '31', label: '同名房间', exactName: 1 },
        ]
      : [],
  );
  await assert.rejects(duplicates.executor.execute({ domain: 'rooms', mode: 'list', filters: { keyword: '同名房间' } }, {}, 'E1', signal()), QueryClarification);
});

test('full-set list facts and reusable source selection are independent of the 500-row display snapshot', async () => {
  const { executor, calls } = harness(() =>
    Array.from({ length: 500 }, (_, index) => ({
      _fact_count: '12001',
      _fact_distinctUsers: '9001',
      _total: '12001',
      id: String(index + 1),
      userId: String(index + 100),
      roomId: '3',
      seatId: '4',
      slotId: '5',
      date: '2026-11-30',
      status: 'completed',
    })),
  );
  const evidence = await executor.execute({ domain: 'reservations', mode: 'list', filters: { roomId: '3', status: 'completed' } }, {}, 'source', signal());
  assert.equal(evidence.rows.length, 500);
  assert.equal(evidence.total, 12001);
  assert.equal(values(evidence).distinctUsers, 9001);
  assert.equal(evidence.truncated, true);
  assert.deepEqual(evidence.userSelection, {
    domain: 'reservations',
    filters: { roomId: '3', status: 'completed', dateFrom: '2026-11-24', dateTo: '2026-11-30' },
    cutoff: now.toISOString(),
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0]!.sql, /LIMIT :rowLimit/);
  assert.equal(calls[0]!.options.replacements.rowLimit, 500);
  assert.ok(!JSON.stringify(evidence.userSelection).includes('100,101'));
});

test('cross-module previous users uses all source filters and cutoff in an unbounded parameterized subquery', async () => {
  const { executor, calls } = harness(() => [
    aggregateRow({
      _fact_count: '8000',
      _fact_distinctUsers: '6000',
      count: '8000',
      distinctUsers: '6000',
    }),
  ]);
  const context: AiContext = {
    userSelection: {
      domain: 'violations',
      filters: {
        status: 'active',
        roomId: '9',
        dateFrom: '2026-11-25',
        dateTo: '2026-11-28',
        type: 'no_show',
      },
      cutoff: '2026-11-29T00:00:00.000Z',
    },
  };
  const evidence = await executor.execute({ domain: 'users', mode: 'aggregate', usePreviousUsers: true, filters: { status: 'disabled' } }, context, 'cross', signal());
  const { sql, options } = calls[0]!;
  assert.match(sql, /b.id IN \(SELECT b.user_id FROM violations b INNER JOIN reservations br/);
  const subquery = sql.slice(sql.indexOf('b.id IN (SELECT'));
  assert.match(subquery, /br.room_id = :q_cohort_roomId/);
  assert.match(subquery, /b.occurred_at >= :q_cohort_from/);
  assert.equal(options.replacements.q_cohort_status, 'active');
  assert.equal(options.replacements.q_status, 'disabled');
  assert.equal(options.replacements.q_cohort_cutoff, '2026-11-29 00:00:00.000');
  assert.equal(options.replacements.q_cohort_from, '2026-11-24 16:00:00.000');
  assert.ok(!/IN \(['\d, ]+\)/.test(sql));
  assert.deepEqual(evidence.userSelection, context.userSelection);
  assert.equal(values(evidence).count, 8000);
  await assert.rejects(executor.execute({ domain: 'users', mode: 'list', usePreviousUsers: true }, {}, 'e', signal()), QueryClarification);
  await assert.rejects(executor.execute({ domain: 'users', mode: 'list', usePreviousUsers: true }, { userSelection: { ...context.userSelection!, cutoff: '2099-01-01T00:00:00Z' } }, 'e', signal()));
});

test('SQL aggregations rank the full groups before limiting; totals count the full filtered set', async () => {
  const { executor, calls } = harness(() => [
    {
      _fact_count: '20000',
      _fact_distinctUsers: '10000',
      _total: '9000',
      groupKey: '90',
      count: '99',
      distinctUsers: '1',
      ranking: '1',
    },
  ]);
  const evidence = await executor.execute({ domain: 'violations', mode: 'aggregate', groupBy: 'user', limit: 1 }, {}, 'ranks', signal());
  assert.equal(values(evidence).count, 20000);
  assert.equal(evidence.total, 9000);
  assert.equal(evidence.rows[0]!.rank, 1);
  assert.match(calls[0]!.sql, /RANK\(\) OVER \(ORDER BY `count` DESC\)/);
  assert.ok(calls[0]!.sql.indexOf('RANK()') < calls[0]!.sql.indexOf('LIMIT :rowLimit'));
});

test('reservation metric expressions match settled semantics, not all-record denominator', async () => {
  const { executor, calls } = harness(() => [aggregateRow({ _fact_signInRate: null, signInRate: null })]);
  const evidence = await executor.execute(
    {
      domain: 'reservations',
      mode: 'aggregate',
      metric: 'signInRate',
      filters: { checkInState: 'not_checked_in' },
    },
    {},
    'rates',
    signal(),
  );
  assert.equal(values(evidence).signInRate, null);
  assert.match(calls[0]!.sql, /NULLIF\(SUM\(status IN \('checked_in', 'completed', 'no_show'\)\), 0\)/);
  assert.match(calls[0]!.sql, /NOT EXISTS \(SELECT 1 FROM check_ins ci/);
  assert.ok(Object.values(calls[0]!.options.replacements).includes('签到服务中断期间到期，不计违约'));
});

test('违约用户排名携带所有已读用户的当前限制证据，不额外截成个别用户', async () => {
  const { executor, calls } = harness(() => [
    {
      _fact_count: '2',
      _total: '1',
      groupKey: '169',
      groupLabel: '学生甲',
      accountStatus: 'disabled',
      restrictionUntil: '2026-12-07T00:15:00.000Z',
      restrictionActive: 1,
      count: '2',
      ranking: '1',
    },
  ]);
  const evidence = await executor.execute(
    {
      domain: 'violations',
      mode: 'aggregate',
      groupBy: 'user',
      filters: { status: 'active', role: 'student' },
    },
    {},
    'E1',
    signal(),
  );
  assert.equal(evidence.rows[0]!.groupLabel, '学生甲');
  assert.equal(evidence.rows[0]!.restrictionActive, true);
  assert.equal(values(evidence).row1_restrictionActive, true);
  assert.match(calls[0]!.sql, /MAX\(`restrictionActive`\)/);
  assert.match(calls[0]!.sql, /restriction_until.*> :q_cutoff/);
  assert.doesNotMatch(calls[0]!.sql, /phone|student_no|password_hash/);
});

test('statistics reuses trend, sums full numerators/denominators before rates and exposes resource labels', async () => {
  const seen: unknown[][] = [];
  const { executor, calls } = harness(undefined, async (...args) => {
    seen.push(args);
    return trend([item('1', 9, 1, 100, 90), item('2', 1, 9, 900, 90)]);
  });
  const evidence = await executor.execute(
    {
      domain: 'statistics',
      mode: 'aggregate',
      groupBy: 'room',
      metric: 'utilizationRate',
      limit: 1,
      filters: { roomId: '7' },
    },
    {},
    'stats',
    signal(),
  );
  assert.equal(values(evidence).signInRate, 0.5);
  assert.equal(values(evidence).utilizationRate, 0.18);
  assert.equal(values(evidence).reservationCount, 24);
  assert.equal(evidence.rows.length, 1);
  assert.equal(evidence.total, 2);
  assert.equal(evidence.truncated, true);
  assert.equal(evidence.rows[0]!.groupKey, '1');
  assert.equal(evidence.rows[0]!.groupLabel, 'PRIVATE_NAME');
  assert.ok(evidence.facts.some((fact) => fact.key === 'row1_groupLabel' && fact.value === 'PRIVATE_NAME'));
  assert.deepEqual(seen[0], ['2026-11-24', '2026-11-30', 'room', '7']);
  assert.equal(calls.length, 0);
});

test('equal-period count deltas use percent; rate deltas use percentage points; zero baseline has no growth percent', async () => {
  const { executor } = harness((call) => [
    aggregateRow({
      _fact_count: String(call.options.replacements.q_from).startsWith('2026-11-23') ? '10' : '0',
      count: '10',
    }),
  ]);
  const counts = await executor.execute({ domain: 'feedback', mode: 'aggregate', comparePrevious: true }, {}, 'counts', signal());
  assert.equal(values(counts).previous, 0);
  assert.equal(values(counts).delta, 10);
  assert.equal(values(counts).percentageChange, null);
  assert.equal(values(counts).previousDateFrom, '2026-11-17');
  const stats = harness(undefined, async (from, to) => trend([from === '2026-11-24' ? item('1', 3, 1, 100, 75) : item('1', 1, 1, 100, 50)], from, to));
  const rates = await stats.executor.execute(
    {
      domain: 'statistics',
      mode: 'aggregate',
      groupBy: 'room',
      metric: 'signInRate',
      comparePrevious: true,
    },
    {},
    'rates',
    signal(),
  );
  assert.equal(values(rates).delta, 0.25);
  assert.equal(values(rates).percentagePoints, 25);
  assert.equal(values(rates).percentageChange, undefined);
  assert.equal(rates.rows[0]!.percentagePoints, 25);
  for (const key of ['previous', 'delta', 'row1_previous', 'row1_delta']) assert.equal(rates.facts.find((fact) => fact.key === key)?.unit, 'ratio', key);
  assert.equal(rates.facts.find((fact) => fact.key === 'row1_percentagePoints')?.unit, 'percentagePoints');
});

test('missing statistics data is not fabricated as zero and incomplete coverage suppresses comparisons', async () => {
  const { executor } = harness(undefined, async (from, to) => trend([item('1', 2, 1, 100, 20)], from, to, ['2026-11-24']));
  const evidence = await executor.execute(
    {
      domain: 'statistics',
      mode: 'aggregate',
      groupBy: 'room',
      comparePrevious: true,
      metric: 'reservationCount',
    },
    {},
    'coverage',
    signal(),
  );
  assert.equal(values(evidence).missingDays, 1);
  assert.equal(values(evidence).delta, null);
  assert.equal(values(evidence).percentageChange, null);
  assert.ok(evidence.limitations.some((text) => text.includes('缺失不补零')));
  const absent = harness(undefined, async () => trend([], undefined, undefined, Array(7).fill('2026-11-24')));
  assert.equal(values(await absent.executor.execute({ domain: 'statistics', mode: 'list' }, {}, 'absent', signal())).reservationCount, null);
  const empty = harness(undefined, async () => trend([item('1', 0, 0, 0, 0)]));
  const rates = values(await empty.executor.execute({ domain: 'statistics', mode: 'aggregate' }, {}, 'zero', signal()));
  assert.equal(rates.signInRate, null);
  assert.equal(rates.utilizationRate, null);
});

test('availability uses configured booking window, interval overlaps, current open resources and no writes', async () => {
  const { executor, calls } = harness(() => [aggregateRow({ _fact_availabilityRate: '0.8', availabilityRate: '0.8' })]);
  await assert.rejects(executor.execute({ domain: 'availability', mode: 'list' }, {}, 'need-ids', signal()), QueryClarification);
  const evidence = await executor.execute(
    {
      domain: 'availability',
      mode: 'aggregate',
      metric: 'availabilityRate',
      filters: { roomId: '3', slotId: '4' },
    },
    {},
    'available',
    signal(),
  );
  assert.equal(evidence.dataKind, 'current');
  assert.equal(calls[0]!.options.replacements.availabilityDate, '2026-11-30');
  assert.match(calls[0]!.sql, /ar.status IN \('pending', 'checked_in'\)/);
  assert.match(calls[0]!.sql, /ar.start_at < DATE_SUB\(TIMESTAMP\(:availabilityDate, ts.end_time\), INTERVAL 8 HOUR\)/);
  assert.match(calls[0]!.sql, /ar.end_at > DATE_SUB\(TIMESTAMP\(:availabilityDate, ts.start_time\), INTERVAL 8 HOUR\)/);
  assert.match(calls[0]!.sql, /rm.status = 'open'/);
  await assert.rejects(
    executor.execute(
      {
        domain: 'availability',
        mode: 'list',
        filters: { roomId: '3', slotId: '4', dateFrom: '2026-12-07', dateTo: '2026-12-07' },
      },
      {},
      'late',
      signal(),
    ),
  );
  assert.equal(calls.length, 1);
});

test('availability exposes full-set bookable and reserved counts even when no reserved group exists', async () => {
  for (const reservedCount of [0, 3]) {
    const bookableCount = 69 - reservedCount;
    const { executor, calls } = harness(() => [
      aggregateRow({
        _fact_count: '72',
        _fact_bookableCount: String(bookableCount),
        _fact_reservedCount: String(reservedCount),
        _fact_maintenanceCount: '2',
        _fact_disabledCount: '1',
        _total: reservedCount ? '4' : '3',
        groupKey: 'available',
        count: String(bookableCount),
        bookableCount: String(bookableCount),
        reservedCount: '0',
        maintenanceCount: '0',
        disabledCount: '0',
      }),
    ]);
    const evidence = await executor.execute(
      {
        domain: 'availability',
        mode: 'aggregate',
        groupBy: 'status',
        limit: 1,
        filters: { roomId: '4', slotId: '5' },
      },
      {},
      'E1',
      signal(),
    );
    assert.equal(values(evidence).reservedCount, reservedCount);
    assert.equal(values(evidence).bookableCount, bookableCount);
    assert.equal(values(evidence).maintenanceCount, 2);
    assert.equal(values(evidence).disabledCount, 1);
    assert.match(calls[0]!.sql, /COALESCE\(SUM\(status = 'reserved'\), 0\)/);
    assert.equal(evidence.rows.length, 1);
    assert.equal(evidence.truncated, true);
  }
});

test('audit exactly matches user resource scope, verifies target, never selects before/after JSON or reason', async () => {
  const { executor, calls } = harness((call) =>
    call.sql.startsWith('SELECT CAST(id')
      ? [{ id: '8' }]
      : [
          {
            _fact_count: '1',
            _total: '1',
            id: '1',
            userId: '8',
            operatorId: '2',
            action: 'user.disabled',
            before: 'SECRET',
            after: 'SECRET',
            reason: 'SECRET',
          },
        ],
  );
  await assert.rejects(executor.execute({ domain: 'audit', mode: 'list' }, {}, 'no-user', signal()), QueryClarification);
  const evidence = await executor.execute({ domain: 'audit', mode: 'list', filters: { userId: '8' } }, {}, 'audit', signal());
  assert.equal(calls.length, 2);
  assert.match(calls[1]!.sql, /b.resource_type = 'user'/);
  assert.match(calls[1]!.sql, /b.resource_id = :q_userId/);
  assert.doesNotMatch(calls[1]!.sql, /before_json|after_json|b.reason|request_id/);
  assert.equal(evidence.rows[0]!.before, '[REDACTED]');
  assert.equal(evidence.rows[0]!.after, '[REDACTED]');
  assert.ok(!JSON.stringify(evidence).includes('SECRET'));
  await assert.rejects(harness().executor.execute({ domain: 'audit', mode: 'list', filters: { userId: '8' } }, {}, 'not-found', signal()));
});

test('all 12 modules expose real read paths; system/settings only serialize enumerated safe fields', async () => {
  const { executor, calls } = harness(() => [aggregateRow()]);
  for (const domain of ['rooms', 'seats', 'slots', 'violations', 'feedback']) {
    const evidence = await executor.execute({ domain, mode: 'aggregate' }, {}, domain, signal());
    assert.equal(values(evidence).count, 0);
  }
  assert.ok(calls.some((call) => call.sql.includes('study_rooms b')));
  assert.ok(calls.some((call) => call.sql.includes('seats b')));
  assert.ok(calls.some((call) => call.sql.includes('room_time_slots b')));
  for (const domain of ['system', 'settings']) {
    const evidence = await executor.execute({ domain, mode: 'list' }, {}, domain, signal());
    assert.ok(evidence.rows.length >= 8);
    assert.equal(evidence.dataKind, 'current');
    assert.ok(!JSON.stringify(evidence).includes('SECRET'));
    if (domain === 'settings') {
      const settingsFacts = values(evidence);
      assert.equal(settingsFacts.reservationAdvanceDays, 7);
      assert.equal(settingsFacts.reservationDailyLimit, 2);
      assert.equal(settingsFacts.violationThreshold, 3);
      assert.equal(settingsFacts.violationRestrictionDays, 7);
    }
  }
  assert.equal(queryBusinessTool.function.name, 'query_business');
  const properties = queryBusinessTool.function.parameters.properties as Record<string, { enum?: unknown[] }>;
  assert.equal(properties.domain!.enum!.length, 12);
  assert.equal(queryBusinessTool.function.parameters.oneOf, undefined);
});

test('aborted requests stop before DB or service calls', async () => {
  const { executor, calls } = harness();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(executor.execute({ domain: 'users', mode: 'list' }, {}, 'cancelled', controller.signal), { name: 'AbortError' });
  assert.equal(calls.length, 0);
});

test('feedback details preserve issue text with redaction and count pending independently', async () => {
  const { executor, calls } = harness(() => [
    {
      _fact_count: '2',
      _fact_pendingCount: '0',
      _fact_processingCount: '1',
      _fact_resolvedCount: '1',
      _fact_rejectedCount: '0',
      _fact_resolvedRate: '0.5',
      _total: '2',
      id: '8',
      type: 'equipment',
      status: 'resolved',
      description: '插座损坏，联系13800000000 a@b.com，token=private-value',
      result: '已更换插座',
    },
  ]);
  const evidence = await executor.execute({ domain: 'feedback', mode: 'list', filters: { roomId: '31', type: 'equipment' } }, {}, 'E1', signal());
  assert.equal(values(evidence).pendingCount, 0);
  assert.equal(values(evidence).processingCount, 1);
  assert.match(calls[0]!.sql, /b.type = :q_type/);
  assert.equal(calls[0]!.options.replacements.q_type, 'equipment');
  assert.match(calls[0]!.sql, /b.description/);
  assert.match(String(evidence.rows[0]!.description), /插座损坏/);
  assert.doesNotMatch(JSON.stringify(evidence), /13800000000|a@b.com|private-value/);
  assert.equal(evidence.rows[0]!.result, '已更换插座');
});

test('validation accepts typed queries without changing contracts', () => {
  const query: AiQuery = {
    domain: 'feedback',
    filters: { status: 'resolved', type: 'equipment' },
    mode: 'aggregate',
    metric: 'resolvedRate',
    groupBy: 'room',
    order: 'asc',
    limit: 20,
  };
  assert.equal(parseBusinessQuery(query, {}, now).limit, 20);
});
