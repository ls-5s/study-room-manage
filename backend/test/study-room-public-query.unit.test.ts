import assert from 'node:assert/strict';
import test from 'node:test';
import { Op } from 'sequelize';
import { HttpError } from '../src/middleware/errors.js';
import type { StudyRoomModels } from '../src/models/study-room-models.js';
import { StudyRoomService, type PublicRoomFilter } from '../src/services/study-room.service.js';
import type { OperationalSettingsService } from '../src/services/operational-settings.service.js';
import { OPERATIONAL_SETTINGS_DEFAULTS } from '../src/services/operational-settings.service.js';

type Where = Record<string | symbol, unknown>;
interface Read {
  where: Where;
  offset?: number;
  limit?: number;
}

function fixture(advanceDays = 7) {
  const rooms = [
    { id: '1', name: 'A 今天开放', status: 'open', bookable_from: '2026-12-01' },
    { id: '2', name: 'B 未来开放', status: 'open', bookable_from: '2026-12-03' },
    { id: '3', name: 'C 后天开放', status: 'open', bookable_from: '2026-12-04' },
    { id: '4', name: 'D 关闭房间', status: 'closed', bookable_from: '2026-12-01' },
  ].map((r) => ({
    ...r,
    location: '图书馆二楼',
    description: null,
    grid_rows: 2,
    grid_columns: 2,
  }));
  const seats = [
    { id: '11', room_id: '1', status: 'available', bookable_from: '2026-12-01', archived_at: null },
    { id: '21', room_id: '2', status: 'available', bookable_from: '2026-12-03', archived_at: null },
    { id: '22', room_id: '2', status: 'available', bookable_from: '2026-12-04', archived_at: null },
    {
      id: '23',
      room_id: '2',
      status: 'maintenance',
      bookable_from: '2026-12-03',
      archived_at: null,
    },
    {
      id: '24',
      room_id: '2',
      status: 'available',
      bookable_from: '2026-12-03',
      archived_at: new Date(),
    },
  ];
  const slots = [
    {
      id: '201',
      room_id: '2',
      label: '上午',
      start_time: '10:00',
      end_time: '12:00',
      status: 'active',
      bookable_from: '2026-12-03',
    },
  ];
  const upperDate = (where: Where) =>
    (where.bookable_from as Record<symbol, string> | undefined)?.[Op.lte];
  const selectRooms = (where: Where) =>
    rooms.filter((room) => {
      const maximum = upperDate(where);
      const alternatives = where[Op.or] as Where[] | undefined;
      return (
        room.status === where.status &&
        (!maximum || room.bookable_from <= maximum) &&
        (!alternatives ||
          alternatives.some((condition) =>
            Object.entries(condition).some(([key, match]) => {
              const pattern = String((match as Record<symbol, unknown>)[Op.like]).slice(1, -1);
              return String(room[key as 'name' | 'location']).includes(pattern);
            }),
          ))
      );
    });
  const models = {
    StudyRoom: {
      async findAndCountAll({ where, offset = 0, limit = 100 }: Read) {
        const matches = selectRooms(where);
        return { rows: matches.slice(offset, offset + limit), count: matches.length };
      },
      async findAll({ where }: Read) {
        return selectRooms(where);
      },
    },
    Seat: {
      async count({ where }: Read) {
        return seats.filter((s) => s.room_id === where.room_id && s.archived_at === null).length;
      },
      async findAll({ where }: Read) {
        const maximum = upperDate(where);
        return seats.filter(
          (s) =>
            s.room_id === where.room_id &&
            s.archived_at === null &&
            (!where.status || s.status === where.status) &&
            (!maximum || s.bookable_from <= maximum),
        );
      },
    },
    RoomTimeSlot: {
      async findOne({ where }: Read) {
        const maximum = upperDate(where);
        return (
          slots.find(
            (s) =>
              s.room_id === where.room_id &&
              s.status === where.status &&
              s.start_time === where.start_time &&
              s.end_time === where.end_time &&
              (!maximum || s.bookable_from <= maximum),
          ) ?? null
        );
      },
    },
  } as unknown as StudyRoomModels;
  const settings = {
    getAll: async () => ({
      ...OPERATIONAL_SETTINGS_DEFAULTS,
      reservation: { ...OPERATIONAL_SETTINGS_DEFAULTS.reservation, advanceDays },
    }),
  } as OperationalSettingsService;
  return new StudyRoomService(models, undefined, () => new Date('2026-12-02T01:00:00Z'), settings);
}

test('date-only public pagination includes future-effective rooms and counts seats at the target date', async () => {
  const service = fixture();
  const first = await service.listPublicRooms({ date: '2026-12-03', page: 1, pageSize: 1 });
  const second = await service.listPublicRooms({ date: '2026-12-03', page: 2, pageSize: 1 });
  assert.equal(first.total, 2);
  assert.deepEqual(
    first.items.map((r) => r.id),
    ['1'],
  );
  assert.equal(second.total, 2);
  assert.deepEqual(
    second.items.map((r) => r.id),
    ['2'],
  );
  assert.equal(second.items[0]!.seatCount, 3);
  assert.equal(second.items[0]!.bookableSeatCount, 1);
  assert.equal(second.page, 2);
  assert.equal(second.pageSize, 1);
  const later = await service.listPublicRooms({
    date: '2026-12-04',
    keyword: '未来',
    page: 1,
    pageSize: 10,
  });
  assert.deepEqual(
    later.items.map((r) => r.id),
    ['2'],
  );
  assert.equal(later.items[0]!.bookableSeatCount, 2);
});

test('public listing without date still uses Shanghai today', async () => {
  const result = await fixture().listPublicRooms({ page: 1, pageSize: 10 });
  assert.deepEqual(
    result.items.map((r) => r.id),
    ['1'],
  );
  assert.equal(result.total, 1);
});

test('time filters require both boundaries and a date', async () => {
  const service = fixture();
  const partials: Partial<PublicRoomFilter>[] = [
    { startTime: '10:00' },
    { endTime: '12:00' },
    { startTime: '10:00', endTime: '12:00' },
    { date: '2026-12-03', startTime: '10:00' },
    { date: '2026-12-03', endTime: '12:00' },
    { date: '2026-12-03', startTime: '', endTime: '12:00' },
    { date: '2026-12-03', startTime: '10:00', endTime: '' },
  ];
  for (const partial of partials)
    await assert.rejects(
      service.listPublicRooms({ page: 1, pageSize: 10, ...partial }),
      (error: unknown) => error instanceof HttpError && error.statusCode === 422,
    );
});

test('date-only listing validates the dynamic booking window and calendar dates', async () => {
  const service = fixture(2);
  for (const date of ['2026-12-01', '2026-12-04', '2026-02-30', '']) {
    await assert.rejects(
      service.listPublicRooms({ date, page: 1, pageSize: 10 }),
      (error: unknown) => error instanceof HttpError && error.statusCode === 422,
    );
  }
  const result = await service.listPublicRooms({ date: '2026-12-03', page: 1, pageSize: 10 });
  assert.deepEqual(
    result.items.map((r) => r.id),
    ['1', '2'],
  );
});

test('full date and exact-time filters keep matching real slots and computing availability', async () => {
  const result = await fixture().listPublicRooms({
    date: '2026-12-03',
    startTime: '10:00',
    endTime: '12:00',
    page: 1,
    pageSize: 10,
  });
  assert.equal(result.total, 1);
  assert.equal(result.items[0]!.id, '2');
  assert.equal(result.items[0]!.bookableSeatCount, 1);
  assert.equal('matchedSlot' in result.items[0]! && result.items[0]!.matchedSlot.id, '201');
  assert.equal('availableSeatCount' in result.items[0]! && result.items[0]!.availableSeatCount, 1);
});
