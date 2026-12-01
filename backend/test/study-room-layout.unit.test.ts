import assert from 'node:assert/strict';
import test from 'node:test';
import { StudyRoomService } from '../src/services/study-room.service.js';
import type { LayoutSeatInput } from '../src/services/study-room.service.js';
import type { StudyRoomModels } from '../src/models/study-room-models.js';
import { HttpError } from '../src/middleware/errors.js';

const now = new Date('2026-12-01T08:00:00Z');
const aisle = { id: 'aisle', type: 'aisle', x: 0.5, y: 0.5, width: 0.1, height: 0.1, rotation: 0 };
const inputSeat = (seatNo: string, id?: string): LayoutSeatInput => ({
  ...(id ? { id } : {}), seatNo, positionX: 0.5, positionY: 0.5, status: 'available',
});

interface SeatFixture {
  id: string;
  seat_no: string;
  row_no: number;
  column_no: number;
  position_x: number;
  position_y: number;
  archived_at: Date | null;
  status: string;
  bookable_from: string;
  remark: string | null;
  save(): Promise<void>;
  update(fields: Partial<SeatFixture>): Promise<void>;
  destroy(): Promise<void>;
}

// Persistence and availability are ports here. The HTTP suite in output/qa-study-room-20261201/
// layout/layout-api.ts separately verifies real MySQL constraints, transactions and authentication.
function fixture(active: number, archived = 0, history = false, reserved = false) {
  const persisted = new Map<string, string>();
  const rows: SeatFixture[] = [];
  let sequence = 0;
  function row(fields: Partial<SeatFixture> = {}): SeatFixture {
    const id = String(++sequence);
    const seat: SeatFixture = {
      id, seat_no: `S${id}`, row_no: Math.floor((sequence - 1) / 50) + 1,
      column_no: ((sequence - 1) % 50) + 1, position_x: 0.5, position_y: 0.5,
      archived_at: null, status: 'available', bookable_from: '2026-12-01', remark: null,
      async save() {
        assert(![...persisted].some(([other, number]) => other !== id && number === seat.seat_no), 'database unique seat number');
        persisted.set(id, seat.seat_no);
      },
      async update(values) { Object.assign(seat, values); await seat.save(); },
      async destroy() { rows.splice(rows.indexOf(seat), 1); persisted.delete(id); },
      ...fields,
    };
    rows.push(seat); persisted.set(id, seat.seat_no); return seat;
  }
  for (let i = 0; i < active + archived; i += 1) {
    row(i >= active ? { archived_at: now, status: 'disabled' } : {});
  }
  const room = {
    id: '1', name: 'layout fixture', location: 'test', status: 'closed',
    bookable_from: '2026-12-01', grid_rows: 50, grid_columns: 50,
    layout_version: 0, layout_elements_json: [], async save() {},
  };
  const models = {
    StudyRoom: { findByPk: async () => room, sequelize: { transaction: async (fn: (t: unknown) => Promise<unknown>) => fn({ LOCK: { UPDATE: 'UPDATE' } }) } },
    Seat: { findAll: async () => rows, count: async () => rows.filter(s => !s.archived_at).length, create: async (fields: Partial<SeatFixture>) => row(fields) },
    RoomTimeSlot: { findAll: async () => [] },
    AuditLog: { create: async () => undefined },
  } as unknown as StudyRoomModels;
  const service = new StudyRoomService(models, {
    findReservedSeatIds: async () => new Set<string>(),
    countPendingReservations: async () => 0,
    countActiveReservations: async () => reserved ? 1 : 0,
  }, () => now, null, { hasSeatHistory: async () => history });
  const save = (changes: { upserts?: LayoutSeatInput[]; removeIds?: string[]; restoreIds?: string[]; elements?: unknown }) => service.saveLayout('1', '1', { version: room.layout_version, upserts: [], elements: [], ...changes });
  return { save, rows, room, row };
}

test('layout excludes removed seats when checking aisles', async () => {
  const f = fixture(1);
  const result = await f.save({ removeIds: ['1'], elements: [aisle] });
  assert.equal(result.summary.deleted, 1);
  assert.equal(result.room.seatCount, 0);
});

test('layout includes restored seats when checking aisles', async () => {
  const f = fixture(0, 1);
  await assert.rejects(f.save({ restoreIds: ['1'], elements: [aisle] }), (e: unknown) => e instanceof HttpError && e.statusCode === 422);
});

test('layout allows replacing one of 500 active seats', async () => {
  const f = fixture(500);
  const result = await f.save({ removeIds: ['1'], upserts: [inputSeat('NEW')] });
  assert.equal(result.room.seatCount, 500);
  assert.equal(result.summary.created, 1);
  assert.equal(result.summary.deleted, 1);
});

test('layout includes restorations in the 500 seat limit', async () => {
  const f = fixture(500, 1);
  await assert.rejects(f.save({ restoreIds: ['501'] }), (e: unknown) => e instanceof HttpError && e.statusCode === 422);
});

test('layout sums new and restored seats before capacity validation', async () => {
  const f = fixture(499, 1);
  await assert.rejects(f.save({ restoreIds: ['500'], upserts: [inputSeat('NEW')] }), (e: unknown) => e instanceof HttpError && e.statusCode === 422);
});

test('layout allows a removal and restoration at capacity', async () => {
  const f = fixture(500, 1);
  const result = await f.save({ removeIds: ['1'], restoreIds: ['501'] });
  assert.equal(result.room.seatCount, 500);
  assert.equal(f.rows.find(s => s.id === '501')!.bookable_from, '2026-12-02');
});

test('layout swaps two seat numbers while preserving identities', async () => {
  const f = fixture(2);
  await f.save({ upserts: [inputSeat('S2', '1'), inputSeat('S1', '2')] });
  assert.deepEqual(f.rows.map(s => [s.id, s.seat_no]), [['1', 'S2'], ['2', 'S1']]);
});

test('layout cycles three numbers even when a temporary candidate is occupied', async () => {
  const f = fixture(3);
  f.row({ seat_no: '~1:0' });
  await f.save({ upserts: [inputSeat('S2', '1'), inputSeat('S3', '2'), inputSeat('S1', '3')] });
  assert.deepEqual(f.rows.map(s => s.seat_no), ['S2', 'S3', 'S1', '~1:0']);
});

test('layout frees a deleted seat number before creating its replacement', async () => {
  const f = fixture(1);
  await f.save({ removeIds: ['1'], upserts: [inputSeat('S1')] });
  assert.deepEqual(f.rows.map(s => [s.id, s.seat_no]), [['2', 'S1']]);
});

test('layout retains archived seat identity and number', async () => {
  const f = fixture(1, 0, true);
  const result = await f.save({ removeIds: ['1'] });
  assert.equal(result.summary.archived, 1);
  assert.equal(f.rows[0]!.seat_no, 'S1');
  assert(f.rows[0]!.archived_at);
});

test('layout rejects overlapping upsert and remove IDs', async () => {
  const f = fixture(1);
  await assert.rejects(f.save({ removeIds: ['1'], upserts: [inputSeat('NEW', '1')] }), (e: unknown) => e instanceof HttpError && e.statusCode === 422);
});

test('layout keeps active reservation rename protection before temporary renames', async () => {
  const f = fixture(2, 0, false, true);
  await assert.rejects(f.save({ upserts: [inputSeat('S2', '1'), inputSeat('S1', '2')] }), (e: unknown) => e instanceof HttpError && e.statusCode === 409);
  assert.deepEqual(f.rows.map(s => s.seat_no), ['S1', 'S2']);
});

test('layout reuses a physically deleted cell at the logical grid limit', async () => {
  const f = fixture(1, 2499);
  const result = await f.save({ removeIds: ['1'], upserts: [inputSeat('NEW')] });
  assert.equal(result.summary.created, 1);
  const replacement = f.rows.find(s => s.seat_no === 'NEW')!;
  assert.equal(replacement.row_no, 1);
  assert.equal(replacement.column_no, 1);
});

test('layout retains archived cells at the logical grid limit', async () => {
  const f = fixture(0, 2500);
  await assert.rejects(f.save({ upserts: [inputSeat('NEW')] }), (e: unknown) => e instanceof HttpError && e.statusCode === 409);
});
