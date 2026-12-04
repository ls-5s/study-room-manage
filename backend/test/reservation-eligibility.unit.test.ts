import assert from 'node:assert/strict';
import test from 'node:test';
import { Op } from 'sequelize';
import type { ReservationModels } from '../src/models/reservation-models.js';
import { ReservationService } from '../src/services/reservation.service.js';

test('eligibility checks the requested date and full overlapping interval without writing', async () => {
  const observed: Record<string, unknown>[] = [];
  const models = {
    User: { findByPk: async () => ({ id: '1', status: 'active' }) },
    Reservation: {
      count: async ({ where }: { where: Record<string, unknown> }) => {
        observed.push(where);
        return 1;
      },
      findOne: async ({ where }: { where: Record<string, unknown> }) => {
        observed.push(where);
        return { id: 'overlap' };
      },
    },
  } as unknown as ReservationModels;
  const service = new ReservationService(models, { now: () => new Date('2026-12-02T00:00:00Z') });
  const interval = {
    startAt: new Date('2026-12-03T02:00:00Z'),
    endAt: new Date('2026-12-03T04:00:00Z'),
  };
  const result = await service.checkEligibility(
    { id: '1', role: 'student' },
    '2026-12-03',
    interval,
  );
  assert.equal(result.allowed, false);
  assert.match(result.reasons.join(''), /重叠/);
  assert.equal(observed[0]?.reserve_date, '2026-12-03');
  const overlap = observed[1]!;
  assert.equal((overlap.start_at as Record<symbol, Date>)[Op.lt], interval.endAt);
  assert.equal((overlap.end_at as Record<symbol, Date>)[Op.gt], interval.startAt);
});
test('eligibility returns restriction and quota reasons and rejects past dates', async () => {
  const service = new ReservationService(
    {
      User: { findByPk: async () => ({ id: '1', status: 'active' }) },
      Reservation: { count: async () => 2 },
    } as unknown as ReservationModels,
    {
      now: () => new Date('2026-12-02T00:00:00Z'),
      policy: {
        assertCanReserve: () => {
          throw new Error('当前处于预约限制期');
        },
      },
    },
  );
  const result = await service.checkEligibility({ id: '1', role: 'student' }, '2026-12-03');
  assert.equal(result.reasons.length, 2);
  assert.equal(result.activeCount, 2);
  const past = await service.checkEligibility({ id: '1', role: 'student' }, '2026-12-01');
  assert.equal(past.allowed, false);
});
