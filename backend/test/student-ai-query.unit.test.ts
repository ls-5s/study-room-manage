import assert from 'node:assert/strict';
import test from 'node:test';
import type { StudentContext, StudentQuery } from '../src/student-ai/contracts.js';
import {
  StudentBusinessQueries,
  parseStudentQuery,
  studentQueryTool,
} from '../src/student-ai/query.js';
import type { StudyRoomService } from '../src/services/study-room.service.js';
import type {
  ReservationDetailView,
  ReservationService,
  ReservationSummaryView,
} from '../src/services/reservation.service.js';
import type { ViolationService, ViolationView } from '../src/services/violation.service.js';
import type { OperationalSettingsService } from '../src/services/operational-settings.service.js';
import { OPERATIONAL_SETTINGS_DEFAULTS } from '../src/services/operational-settings.service.js';
import { HttpError } from '../src/middleware/errors.js';
import { OUTAGE_CANCELLATION_REASON } from '../src/lib/reservation-status.js';

const now = new Date('2026-12-02T01:00:00Z'); // Shanghai 09:00.
const slot = (id = '11', startTime = '10:00', endTime = '12:00') => ({
  id,
  label: `${startTime}-${endTime}`,
  startTime,
  endTime,
  status: 'active',
  bookableFrom: '2026-12-01',
});
const room = (id = '1', name = '一号自习室') => ({
  id,
  name,
  location: `${id}楼`,
  status: 'open',
  bookableFrom: '2026-12-01',
  description: null,
  grid: { rows: 1, columns: 6 },
  seatCount: 6,
  bookableSeatCount: 6,
  date: '2026-12-02',
  timeSlots: [slot()],
  layoutElements: [],
});
const reservation = (
  id = '81',
  status: ReservationSummaryView['status'] = 'pending',
): ReservationSummaryView => ({
  id,
  roomId: '1',
  roomName: '一号自习室',
  roomLocation: '1楼',
  seatId: '1',
  seatNo: 'A1',
  reserveDate: '2026-12-02',
  startAt: '2026-12-02T10:00:00+08:00',
  endAt: '2026-12-02T12:00:00+08:00',
  status,
  checkInWindow: { openAt: '2026-12-02T09:30:00+08:00', deadline: '2026-12-02T10:15:00+08:00' },
});

function fixture() {
  const data = {
    requestedDate: '2026-12-02',
    rooms: [room()],
    reservations: [] as ReservationSummaryView[],
    violations: [] as ViolationView[],
    detailOverrides: new Map<string, Partial<ReservationDetailView>>(),
    eligibility: { allowed: true, reasons: [] as string[], dailyLimit: 2, activeCount: 0 },
    restrictionUntil: null as string | null,
    violationCount: 0,
    settings: structuredClone(OPERATIONAL_SETTINGS_DEFAULTS),
    actors: [] as { id: string; role: string }[],
    intervals: [] as ({ startAt: Date; endAt: Date } | undefined)[],
    pages: [] as number[],
    violationPages: [] as number[],
    seatsRead: 0,
    details: [] as string[],
  };
  const rooms = {
    async listPublicRooms(filter: { page: number; date?: string }) {
      assert.equal(
        filter.date,
        data.requestedDate,
        'inventory listing must use the requested business date',
      );
      data.pages.push(filter.page);
      const items = data.rooms.slice((filter.page - 1) * 2, filter.page * 2);
      return { items, page: filter.page, pageSize: 2, total: data.rooms.length };
    },
    async getPublicRoom(id: string) {
      return data.rooms.find((r) => r.id === id)!;
    },
    async getPublicSeats(id: string, date: string, slotId: string) {
      data.seatsRead++;
      const actual = data.rooms.find((r) => r.id === id)!.timeSlots.find((s) => s.id === slotId)!;
      return {
        roomId: id,
        date,
        slot: {
          id: slotId,
          label: actual.label,
          startAt: `${date}T${actual.startTime}:00+08:00`,
          endAt: `${date}T${actual.endTime}:00+08:00`,
        },
        availableSeatCount: 6,
        seats: Array.from({ length: 6 }, (_, i) => ({
          id: `${id}${i + 1}`,
          seatNo: `A${i + 1}`,
          row: 1,
          column: i + 1,
          status: 'available',
          disabledReason: null,
          positionX: (i + 1) / 7,
          positionY: 0.5,
        })),
      };
    },
  };
  const reservations = {
    async checkEligibility(
      actor: { id: string; role: string },
      _date: string,
      interval?: { startAt: Date; endAt: Date },
    ) {
      data.actors.push(actor);
      data.intervals.push(interval);
      return data.eligibility;
    },
    async listMine(
      actor: { id: string; role: string },
      filter: { page: number; pageSize: number; dateFrom?: string },
    ) {
      data.actors.push(actor);
      const filtered = data.reservations.filter(
        (r) => !filter.dateFrom || r.reserveDate === filter.dateFrom,
      );
      return {
        items: filtered.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize),
        page: filter.page,
        pageSize: filter.pageSize,
        total: filtered.length,
      };
    },
    async getDetail(actor: { id: string; role: string }, id: string) {
      data.actors.push(actor);
      data.details.push(id);
      if (id === '999') throw new HttpError(403, 'FORBIDDEN', '无权访问该预约');
      return {
        ...data.reservations.find((r) => r.id === id)!,
        slotId: '11',
        checkIn: null,
        cancelReason: null,
        cancelledAt: null,
        timeline: [],
        ...data.detailOverrides.get(id),
      };
    },
  };
  const violations = {
    async listMine(owner: string, filter: { page: number }) {
      assert.equal(owner, '7');
      data.violationPages.push(filter.page);
      return {
        items: data.violations.slice(filter.page - 1, filter.page),
        total: data.violations.length,
        page: filter.page,
        pageSize: 1,
        summary: {
          activeCount: data.violationCount,
          threshold: 3,
          restrictionDays: 7,
          restrictionUntil: data.restrictionUntil,
        },
      };
    },
  };
  const service = new StudentBusinessQueries({
    rooms: rooms as unknown as StudyRoomService,
    reservations: reservations as unknown as ReservationService,
    violations: violations as unknown as ViolationService,
    settings: { getAll: async () => data.settings } as unknown as OperationalSettingsService,
    now: () => now,
  });
  const execute = (query: unknown, context: StudentContext = {}) =>
    service.execute('7', query, context, new AbortController().signal);
  return { data, service, execute };
}

test('strict parser rejects unknown keys, identity injection and malformed fields', () => {
  for (const key of ['userId', 'owner', 'domain', 'sql', 'choiceId', '__proto__']) {
    assert.throws(() => parseStudentQuery(JSON.parse(`{"intent":"rules","${key}":"1"}`)));
  }
  for (const input of [
    null,
    [],
    'rules',
    { intent: 'delete' },
    { intent: 'find_seats', date: '2026-02-30' },
    { intent: 'find_seats', nearWindow: 'true' },
    { intent: 'find_seats', startTime: '24:00', endTime: '25:00' },
    { intent: 'find_seats', startTime: '12:00', endTime: '10:00' },
    { intent: 'reservations', reservationId: '1 OR 1=1' },
  ])
    assert.throws(() => parseStudentQuery(input));
  assert.equal(studentQueryTool.function.name, 'student_query');
  assert.equal(studentQueryTool.function.parameters.additionalProperties, false);
});

test('serialized tool patterns accept normal dates, ids and times and reject malformed values', () => {
  const schema = JSON.parse(JSON.stringify(studentQueryTool.function.parameters)) as {
    properties: Record<string, { pattern?: string }>;
  };
  const cases = [
    {
      field: 'date',
      valid: ['2026-12-02', '2027-01-01'],
      invalid: ['2026/12/02', '2026-1-02', String.raw`\dddd-\dd-\dd`],
    },
    {
      field: 'roomId',
      valid: ['1', '12345678901234567890'],
      invalid: ['1 OR 1=1', '123456789012345678901', String.raw`\d`],
    },
    { field: 'slotId', valid: ['11'], invalid: ['slot11', String.raw`\d`] },
    { field: 'reservationId', valid: ['81'], invalid: ['-1', String.raw`\d`] },
    {
      field: 'startTime',
      valid: ['00:00', '10:00', '23:59'],
      invalid: ['24:00', '10:60', '9:00', String.raw`1\d:0\d`],
    },
    {
      field: 'endTime',
      valid: ['00:00', '12:00', '23:59'],
      invalid: ['24:00', '12:60', '9:00', String.raw`1\d:0\d`],
    },
  ];
  for (const { field, valid, invalid } of cases) {
    const pattern = new RegExp(schema.properties[field]!.pattern!);
    for (const value of valid) {
      assert(pattern.test(value), `${field} schema must accept ${value}`);
      assert.doesNotThrow(() => parseStudentQuery({ intent: 'rules', [field]: value }));
    }
    for (const value of invalid) {
      assert(!pattern.test(value), `${field} schema must reject ${value}`);
      assert.throws(() => parseStudentQuery({ intent: 'rules', [field]: value }));
    }
  }
});

test('first search requires an explicit date without reading inventory', async () => {
  const f = fixture();
  const result = await f.execute({ intent: 'find_seats', period: 'morning' });
  assert(result.clarification);
  assert.match(result.answer, /日期/);
  assert.equal(f.data.pages.length, 0);
});

test('missing time offers actual future slots and stores server generated choices', async () => {
  const f = fixture();
  f.data.rooms[0]!.timeSlots.unshift(slot('10', '08:00', '10:00'));
  const result = await f.execute({ intent: 'find_seats', date: '2026-12-02' });
  assert.equal(result.clarification?.options.length, 1);
  assert.equal(result.clarification?.options[0]!.query.slotId, '11');
  assert.deepEqual(result.context.pendingChoices, result.clarification?.options);
  assert.equal(result.candidates.length, 0);
  assert.match(result.clarification!.options[0]!.id, /^[a-zA-Z0-9-]+$/);
});

test('exact times take precedence globally while covering slots require confirmation', async () => {
  const f = fixture();
  f.data.rooms.push({ ...room('2'), timeSlots: [slot('22', '10:30', '11:30')] });
  const exact = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    startTime: '10:30',
    endTime: '11:30',
  });
  assert(exact.candidates.length);
  assert(exact.candidates.every((c) => c.roomId === '2'));
  assert(!exact.clarification);
  const covering = await f.execute({
    intent: 'find_seats',
    roomId: '1',
    date: '2026-12-02',
    startTime: '10:30',
    endTime: '11:30',
  });
  assert.equal(covering.candidates.length, 0);
  assert.equal(covering.clarification?.options[0]!.query.startTime, '10:00');
  const confirmed = await f.execute(covering.clarification!.options[0]!.query, covering.context);
  assert.equal(confirmed.candidates[0]!.startAt, '2026-12-02T10:00:00+08:00');
});

test('period ambiguity selects real slots rather than inventing a period interval', async () => {
  const f = fixture();
  f.data.rooms[0]!.timeSlots.push(slot('12', '09:30', '10:30'));
  const result = await f.execute({ intent: 'find_seats', date: '2026-12-02', period: 'morning' });
  assert.equal(result.clarification?.options.length, 2);
  assert.equal(result.candidates.length, 0);
});

test('all room pages are searched and candidates alternate rooms with a limit of three', async () => {
  const f = fixture();
  f.data.rooms.push(room('2'), room('3'), room('4'));
  const result = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    startTime: '10:00',
    endTime: '12:00',
    keyword: '自习室',
  });
  assert.deepEqual(f.data.pages, [1, 2]);
  assert.deepEqual(
    result.candidates.map((c) => c.roomId),
    ['1', '2', '3'],
  );
  assert.equal(result.candidates[0]!.id, '1:11:11:2026-12-02');
  assert.equal(result.facts.summary, result.answer);
});

test('duplicate exact names require room clarification with distinct server identities', async () => {
  const f = fixture();
  f.data.rooms.push(room('2'));
  const result = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    keyword: '一号自习室',
    startTime: '10:00',
    endTime: '12:00',
  });
  assert.equal(result.clarification?.options.length, 2);
  assert.equal(result.candidates.length, 0);
  assert.notEqual(result.clarification!.options[0]!.id, result.clarification!.options[1]!.id);
});

test('next inherits the search but excludes prior candidates and changed dates clear slot confirmation', async () => {
  const f = fixture();
  const first = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    roomId: '1',
    slotId: '11',
  });
  assert.equal(first.candidates.length, 3);
  const next = await f.execute({ intent: 'find_seats', next: true }, first.context);
  assert.equal(next.candidates.length, 3);
  assert(next.candidates.every((c) => !first.candidates.some((p) => p.id === c.id)));
  const date = await f.execute({ intent: 'find_seats', date: '2026-12-03' }, first.context);
  assert(date.clarification);
  assert.equal(date.context.query?.slotId, undefined);
});

test('past/outside booking dates and denied eligibility never produce candidates', async () => {
  const f = fixture();
  for (const date of ['2026-12-01', '2026-12-09']) {
    const result = await f.execute({ intent: 'find_seats', date, slotId: '11' });
    assert.equal(result.candidates.length, 0);
    assert.match(result.answer, /2026-12-02.*2026-12-08/);
  }
  f.data.eligibility = {
    allowed: false,
    reasons: ['当日预约已达上限'],
    dailyLimit: 2,
    activeCount: 2,
  };
  const result = await f.execute({ intent: 'find_seats', date: '2026-12-02', slotId: '11' });
  assert.equal(result.candidates.length, 0);
  assert.match(result.answer, /当日预约已达上限/);
  assert(f.data.actors.every((a) => a.id === '7' && a.role === 'student'));
});

test('eligibility checks the actual slot interval for overlap before reading seats', async () => {
  const f = fixture();
  await f.execute({ intent: 'find_seats', date: '2026-12-02', slotId: '11' });
  const interval = f.data.intervals.find(Boolean)!;
  assert.equal(interval.startAt.toISOString(), '2026-12-02T02:00:00.000Z');
  assert.equal(interval.endAt.toISOString(), '2026-12-02T04:00:00.000Z');
});

test('strict positions request consent and missing annotations and unsupported preferences are explicit', async () => {
  const f = fixture();
  const q: StudentQuery = {
    intent: 'find_seats',
    date: '2026-12-02',
    slotId: '11',
    nearWindow: true,
    strictPosition: true,
  };
  const strict = await f.execute(q);
  assert(strict.clarification);
  assert.equal(strict.candidates.length, 0);
  assert(strict.clarification!.options.some((c) => c.query.acceptRelative));
  const accepted = await f.execute({ ...q, acceptRelative: true });
  assert.match(accepted.answer, /窗.*标注|标注.*窗/);
  const unsupported = await f.execute({
    ...q,
    acceptRelative: true,
    unsupportedPreference: '插座、安静',
  });
  assert.match(unsupported.answer, /插座/);
  assert.equal(unsupported.candidates.length, 0);
  assert(unsupported.clarification);
});

test('eligibility without a date reports owner restrictions without inventing a date', async () => {
  const f = fixture();
  f.data.restrictionUntil = '2026-12-04T10:00:00+08:00';
  f.data.violationCount = 3;
  const result = await f.execute({ intent: 'eligibility' });
  assert.match(result.answer, /2026-12-04/);
  assert.equal(f.data.intervals.length, 0);
  assert.equal(result.context.query?.date, undefined);
});

test('rules combine live settings and code-defined checkin windows', async () => {
  const f = fixture();
  Object.assign(f.data.settings.reservation, { advanceDays: 3, dailyLimit: 5 });
  const result = await f.execute({ intent: 'rules' });
  assert.match(result.answer, /3.*天/);
  assert.match(result.answer, /5.*次/);
  assert.match(result.answer, /30.*分钟/);
  assert.match(result.answer, /15.*分钟/);
  assert.equal(result.facts.summary, result.answer);
  assert(!JSON.stringify(result).includes('https://'));
});

test('reservation selection is owner scoped and distinguishes checkin states', async () => {
  const f = fixture();
  f.data.reservations.push(reservation(), reservation('82', 'checked_in'));
  const result = await f.execute({ intent: 'reservations' });
  assert.equal(result.clarification?.options.length, 2);
  const detail = await f.execute({ intent: 'reservations', reservationId: '81' });
  assert.match(detail.reservations[0]!.explanation, /尚未.*签到|未到.*签到/);
  assert.deepEqual(f.data.details, ['81']);
  assert(f.data.actors.every((a) => a.id === '7' && a.role === 'student'));
  await assert.rejects(
    f.execute({ intent: 'reservations', reservationId: '999' }),
    (e: unknown) => e instanceof HttpError && e.statusCode === 403,
  );
});

test('aborted execution stops before service calls', async () => {
  const f = fixture();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(f.service.execute('7', { intent: 'rules' }, {}, controller.signal));
  assert.equal(f.data.pages.length, 0);
});

test('choosing the offered relaxation actually removes the unsupported condition from context', async () => {
  const f = fixture();
  const result = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    slotId: '11',
    unsupportedPreference: '安静',
  });
  const accepted = await f.execute(result.clarification!.options[0]!.query, result.context);
  assert.equal(accepted.context.query?.unsupportedPreference, undefined);
  assert.equal(accepted.candidates.length, 3);
});

test('interval overlap refusal prevents seat inventory reads', async () => {
  const f = fixture();
  const denied = new StudentBusinessQueries({
    rooms: {
      getPublicRoom: async () => room(),
      getPublicSeats: async () => {
        throw new Error('must not read seats');
      },
    } as unknown as StudyRoomService,
    reservations: {
      checkEligibility: async (_actor: unknown, _date: string, interval?: unknown) => ({
        allowed: !interval,
        reasons: interval ? ['所选时段与已有预约重叠'] : [],
        dailyLimit: 2,
        activeCount: 1,
      }),
    } as unknown as ReservationService,
    violations: {} as ViolationService,
    settings: { getAll: async () => f.data.settings } as unknown as OperationalSettingsService,
    now: () => now,
  });
  const result = await denied.execute(
    '7',
    { intent: 'find_seats', roomId: '1', slotId: '11', date: '2026-12-02' },
    {},
    new AbortController().signal,
  );
  assert.equal(result.candidates.length, 0);
  assert.match(result.answer, /重叠/);
});

test('closed rooms cannot become candidates or trigger seat inventory reads', async () => {
  const f = fixture();
  f.data.rooms[0]!.status = 'closed';
  const closed = await f.execute({
    intent: 'find_seats',
    roomId: '1',
    slotId: '11',
    date: '2026-12-02',
  });
  assert.equal(closed.candidates.length, 0);
  assert.equal(f.data.seatsRead, 0);
});

test('a partial requested time only offers actual slots matching that boundary', async () => {
  const f = fixture();
  f.data.rooms[0]!.timeSlots.push(slot('12', '14:00', '16:00'));
  const result = await f.execute({ intent: 'find_seats', date: '2026-12-02', startTime: '14:00' });
  assert.deepEqual(
    result.clarification!.options.map((o) => o.query.slotId),
    ['12'],
  );
});

test('reservation windows distinguish open, expired pending and terminal statuses', async () => {
  const f = fixture();
  f.data.reservations.push(reservation());
  const at = (instant: string) =>
    new StudentBusinessQueries({
      rooms: {} as StudyRoomService,
      reservations: {
        getDetail: async () => ({
          ...f.data.reservations[0]!,
          slotId: '11',
          checkIn: null,
          cancelReason: null,
          cancelledAt: null,
          timeline: [],
        }),
      } as unknown as ReservationService,
      violations: {} as ViolationService,
      settings: { getAll: async () => f.data.settings } as unknown as OperationalSettingsService,
      now: () => new Date(instant),
    }).execute(
      '7',
      { intent: 'reservations', reservationId: '81' },
      {},
      new AbortController().signal,
    );
  assert.match((await at('2026-12-02T09:30:00+08:00')).answer, /当前处于签到窗口/);
  assert.match((await at('2026-12-02T10:15:00+08:00')).answer, /当前处于签到窗口/);
  const expired = await at('2026-12-02T10:16:00+08:00');
  assert.match(expired.answer, /等待状态任务处理/);
  assert.equal(expired.reservations[0]!.status, 'pending');
  f.data.reservations[0]!.status = 'checked_in';
  assert.match((await at('2026-12-02T10:16:00+08:00')).answer, /已经签到/);
  f.data.reservations[0]!.status = 'cancelled';
  assert.match((await at('2026-12-02T10:16:00+08:00')).answer, /已取消/);
});

test('eligibility with a room and slot resolves the actual interval instead of omitting overlap checks', async () => {
  const f = fixture();
  const result = await f.execute({
    intent: 'eligibility',
    date: '2026-12-02',
    roomId: '1',
    slotId: '11',
  });
  assert.equal(f.data.intervals[0]?.startAt.toISOString(), '2026-12-02T02:00:00.000Z');
  assert.match(result.answer, /时间范围未发现已有预约重叠/);
});

test('a period with only one real slot still requires explicit slot selection', async () => {
  const f = fixture();
  f.data.rooms[0]!.timeSlots = [slot('12', '14:00', '16:00')];
  const result = await f.execute({ intent: 'find_seats', date: '2026-12-02', period: 'afternoon' });
  assert.equal(result.candidates.length, 0);
  assert.equal(result.clarification?.options.length, 1);
  assert.equal(result.clarification!.options[0]!.query.slotId, '12');
  const selected = await f.execute(result.clarification!.options[0]!.query, result.context);
  assert.equal(selected.candidates.length, 3);
});

test('own violation history includes paginated no-shows and distinguishes active from revoked records', async () => {
  const f = fixture();
  f.data.violationCount = 1;
  const base: ViolationView = {
    id: '91',
    type: 'no_show',
    status: 'active',
    reason: '预约后未在规定时间签到',
    occurredAt: '2026-12-01T10:16:00+08:00',
    resolvedAt: null,
    resolutionReason: null,
    roomName: '一号自习室',
    seatNo: 'A1',
    reserveDate: '2026-12-01',
    startAt: '2026-12-01T10:00:00+08:00',
    endAt: '2026-12-01T12:00:00+08:00',
  };
  f.data.violations.push(base, {
    ...base,
    id: '92',
    seatNo: 'A2',
    status: 'revoked',
    resolvedAt: '2026-12-02T08:00:00+08:00',
    resolutionReason: '核实为签到设备异常',
  });
  const result = await f.execute({ intent: 'eligibility' });
  assert.deepEqual(f.data.violationPages, [1, 2]);
  assert.match(result.answer, /91.*未签到.*生效/);
  assert.match(result.answer, /92.*未签到.*已撤销/);
  assert.match(result.answer, /2026-12-01.*一号自习室.*A1/);
  assert.match(result.answer, /2026-12-02 08:00.*核实为签到设备异常/);
  assert.equal(result.facts.violationRecordCount, 2);
  const records = JSON.parse(String(result.facts.violationRecords)) as ViolationView[];
  assert.equal(records[1]!.status, 'revoked');
  assert.equal(records[1]!.resolutionReason, '核实为签到设备异常');
  assert.equal(result.facts.violationCount, 1);
});

test('system outage cancellation uses owned detail reason and timeline and never claims a no-show violation', async () => {
  const f = fixture();
  f.data.reservations.push(reservation('81', 'cancelled'));
  f.data.detailOverrides.set('81', {
    cancelReason: OUTAGE_CANCELLATION_REASON,
    cancelledAt: '2026-12-02T11:00:00+08:00',
    timeline: [
      {
        fromStatus: 'pending',
        toStatus: 'cancelled',
        actorType: 'system',
        reason: OUTAGE_CANCELLATION_REASON,
        occurredAt: '2026-12-02T11:00:00+08:00',
      },
    ],
  });
  const result = await f.execute({ intent: 'reservations', reservationId: '81' });
  assert.match(result.answer, /系统.*取消.*不计违约/);
  assert.match(result.answer, /签到服务中断/);
  assert.equal(result.facts.cancelReason, OUTAGE_CANCELLATION_REASON);
  assert.equal(result.facts.cancellationKind, 'system_outage');
  const soleMatch = await f.execute({ intent: 'reservations', date: '2026-12-02' });
  assert.match(soleMatch.answer, /不计违约/);
  assert.deepEqual(f.data.details, ['81', '81']);
});

test('ordinary cancellation exposes its actual reason without classifying it as an outage', async () => {
  const f = fixture();
  f.data.reservations.push(reservation('81', 'cancelled'));
  f.data.detailOverrides.set('81', {
    cancelReason: '临时有课',
    cancelledAt: '2026-12-02T08:30:00+08:00',
  });
  const result = await f.execute({ intent: 'reservations', reservationId: '81' });
  assert.match(result.answer, /临时有课/);
  assert.equal(result.facts.cancelReason, '临时有课');
  assert.notEqual(result.facts.cancellationKind, 'system_outage');
});

test('clearFields only accepts a nonempty unique list of supported condition names', () => {
  const names = [
    'date',
    'keyword',
    'roomId',
    'slotId',
    'startTime',
    'endTime',
    'period',
    'nearWindow',
    'awayFromDoor',
    'strictPosition',
    'acceptRelative',
    'reservationId',
    'unsupportedPreference',
  ];
  assert.deepEqual(parseStudentQuery({ intent: 'find_seats', clearFields: names }), {
    intent: 'find_seats',
    clearFields: names,
  });
  for (const clearFields of [
    null,
    'keyword',
    [],
    ['keyword', 'keyword'],
    ['userId'],
    ['owner'],
    ['domain'],
    ['sql'],
    ['intent'],
    ['next'],
    ['clearFields'],
    [1],
    [{}],
  ]) {
    assert.throws(() => parseStudentQuery({ intent: 'find_seats', clearFields }));
  }
  assert.throws(() =>
    parseStudentQuery({
      intent: 'find_seats',
      clearFields: ['keyword'],
      keyword: '图书馆',
    }),
  );
  const schema = studentQueryTool.function.parameters as {
    properties: Record<
      string,
      { type?: string; items?: { enum: string[] }; uniqueItems?: boolean }
    >;
  };
  assert.equal(schema.properties.clearFields?.type, 'array');
  assert.deepEqual(schema.properties.clearFields?.items?.enum, names);
  assert.equal(schema.properties.clearFields?.uniqueItems, true);
});

test('library afternoon -> selected slot -> next -> all rooms clears location once and preserves date/time/preferences', async () => {
  const f = fixture();
  f.data.requestedDate = '2026-12-03';
  f.data.rooms = [room('1', '图书馆3F301'), room('2', '教学楼自习室')];
  f.data.rooms[0]!.timeSlots = [slot('11', '14:00', '16:00')];
  f.data.rooms[1]!.timeSlots = [slot('21', '14:00', '16:00')];
  const first = await f.execute({
    intent: 'find_seats',
    date: '2026-12-03',
    keyword: '图书馆',
    period: 'afternoon',
    nearWindow: true,
  });
  const selected = await f.execute(first.clarification!.options[0]!.query, first.context);
  const next = await f.execute({ intent: 'find_seats', next: true }, selected.context);
  const broadened = await f.execute(
    {
      intent: 'find_seats',
      clearFields: ['keyword'],
      startTime: '14:00',
      endTime: '16:00',
    },
    next.context,
  );
  assert.equal(broadened.context.query?.keyword, undefined);
  assert.equal(broadened.context.query?.roomId, undefined);
  assert.equal(broadened.context.query?.slotId, undefined);
  assert.equal(broadened.context.query?.clearFields, undefined);
  assert.equal(broadened.context.query?.date, '2026-12-03');
  assert.equal(broadened.context.query?.nearWindow, true);
  assert.deepEqual(new Set(broadened.candidates.map((c) => c.roomId)), new Set(['1', '2']));
  assert(
    broadened.candidates.every(
      (c) => c.startAt.includes('T14:00:00') && c.endAt.includes('T16:00:00'),
    ),
  );
  const narrowedAgain = await f.execute(
    { intent: 'find_seats', keyword: '教学楼' },
    broadened.context,
  );
  const continued = await f.execute({ intent: 'find_seats', next: true }, narrowedAgain.context);
  assert.equal(continued.context.query?.keyword, '教学楼');
  assert(continued.candidates.every((c) => c.roomId === '2'));
  assert.equal(continued.candidates.length, 3);
});

test('removing a confirmed time lists actual slots while retaining the date and room', async () => {
  const f = fixture();
  f.data.rooms[0]!.timeSlots.push(slot('12', '14:00', '16:00'));
  const selected = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    keyword: '一号',
    roomId: '1',
    slotId: '11',
    startTime: '10:00',
    endTime: '12:00',
    nearWindow: true,
  });
  const unrestricted = await f.execute(
    {
      intent: 'find_seats',
      clearFields: ['startTime', 'endTime', 'period'],
    },
    selected.context,
  );
  assert.equal(unrestricted.context.query?.slotId, undefined);
  assert.equal(unrestricted.context.query?.roomId, '1');
  assert.equal(unrestricted.context.query?.nearWindow, true);
  assert.equal(unrestricted.candidates.length, 0);
  assert.deepEqual(
    unrestricted.clarification?.options.map((o) => o.query.slotId),
    ['11', '12'],
  );
  assert(unrestricted.clarification?.options.every((o) => o.query.clearFields === undefined));
  const chosen = await f.execute(
    unrestricted.clarification!.options[1]!.query,
    unrestricted.context,
  );
  assert.equal(chosen.candidates[0]?.slotId, '12');
});

test('clearing one time boundary invalidates a confirmed slot and allows a new start', async () => {
  const f = fixture();
  f.data.rooms[0]!.timeSlots.push(slot('12', '14:00', '16:00'));
  const result = await f.execute(
    {
      intent: 'find_seats',
      clearFields: ['endTime'],
      startTime: '14:00',
    },
    {
      query: {
        intent: 'find_seats',
        date: '2026-12-02',
        roomId: '1',
        slotId: '11',
        startTime: '10:00',
        endTime: '12:00',
      },
    },
  );
  assert.equal(result.context.query?.endTime, undefined);
  assert.deepEqual(
    result.clarification?.options.map((o) => o.query.slotId),
    ['12'],
  );
});

test('clearing location rechecks availability and does not preserve an incompatible slot id', async () => {
  const f = fixture();
  f.data.rooms = [room(), room('2', '二号自习室')];
  f.data.rooms[1]!.timeSlots = [slot('21', '14:00', '16:00')];
  const result = await f.execute(
    { intent: 'find_seats', clearFields: ['keyword'] },
    {
      query: {
        intent: 'find_seats',
        date: '2026-12-02',
        keyword: '一号',
        roomId: '1',
        slotId: '11',
      },
    },
  );
  assert.deepEqual(
    result.clarification?.options.map((o) => o.query.slotId),
    ['11', '21'],
  );
  assert.equal(result.context.query?.date, '2026-12-02');
  f.data.eligibility = {
    allowed: false,
    reasons: ['已达到预约上限'],
    dailyLimit: 2,
    activeCount: 2,
  };
  const denied = await f.execute({ intent: 'find_seats', clearFields: ['roomId'] }, result.context);
  assert.equal(denied.candidates.length, 0);
  assert.match(denied.answer, /预约上限/);
});

test('clearing positional and unsupported preferences does not resurrect them on follow-ups', async () => {
  const f = fixture();
  const blocked = await f.execute({
    intent: 'find_seats',
    date: '2026-12-02',
    unsupportedPreference: '安静',
    nearWindow: true,
    strictPosition: true,
    acceptRelative: true,
  });
  const relaxed = await f.execute(
    {
      intent: 'find_seats',
      clearFields: ['unsupportedPreference', 'nearWindow'],
      period: 'afternoon',
    },
    blocked.context,
  );
  assert.equal(relaxed.context.query?.unsupportedPreference, undefined);
  assert.equal(relaxed.context.query?.nearWindow, undefined);
  assert.equal(relaxed.context.query?.strictPosition, undefined);
  assert.equal(relaxed.context.query?.acceptRelative, undefined);
  assert.doesNotMatch(relaxed.answer, /安静|是否接受/);
  const strictAgain = await f.execute(
    { intent: 'find_seats', nearWindow: true, strictPosition: true },
    relaxed.context,
  );
  assert.match(strictAgain.answer, /是否接受相对排序/);
});

test('clearing a reservation target or changing its location/time selects the matching owned record', async () => {
  const f = fixture();
  f.data.reservations = [
    reservation(),
    {
      ...reservation('82'),
      roomId: '2',
      roomName: '二号自习室',
      roomLocation: '2楼',
      startAt: '2026-12-02T14:00:00+08:00',
      endAt: '2026-12-02T16:00:00+08:00',
    },
  ];
  const selected = await f.execute({
    intent: 'reservations',
    date: '2026-12-02',
    reservationId: '81',
  });
  for (const input of [
    { intent: 'reservations', keyword: '二号' },
    { intent: 'reservations', roomId: '2' },
    { intent: 'reservations', startTime: '14:00', endTime: '16:00' },
    { intent: 'reservations', period: 'afternoon' },
    { intent: 'reservations', clearFields: ['reservationId'], period: 'afternoon' },
  ]) {
    const result = await f.execute(input, selected.context);
    assert.deepEqual(
      result.reservations.map((r) => r.id),
      ['82'],
    );
    assert.equal(result.context.query?.reservationId, undefined);
  }
  assert(f.data.actors.every((a) => a.id === '7' && a.role === 'student'));
});

test('own reservation periods exclude morning records and clearing the period restores all matches', async () => {
  const f = fixture();
  f.data.reservations = [
    reservation(),
    {
      ...reservation('82'),
      startAt: '2026-12-02T14:00:00+08:00',
      endAt: '2026-12-02T16:00:00+08:00',
    },
  ];
  const result = await f.execute({
    intent: 'reservations',
    date: '2026-12-02',
    period: 'afternoon',
  });
  assert.deepEqual(
    result.reservations.map((r) => r.id),
    ['82'],
  );
  const all = await f.execute({ intent: 'reservations', clearFields: ['period'] }, result.context);
  assert.deepEqual(
    all.reservations.map((r) => r.id),
    ['81', '82'],
  );
});
