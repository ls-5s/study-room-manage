import assert from 'node:assert/strict';
import test from 'node:test';
import { ViolationService } from '../src/services/violation.service.js';
import type { ViolationModels } from '../src/models/violation-models.js';
import type { SettingsService } from '../src/services/settings.service.js';

// Consistent reads can retain a snapshot established before waiting for the user lock.
// Locking reads must observe the committed state after that lock is acquired.
function fixture() {
  const now = new Date();
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  let userLocked = false;
  let savedTransaction: unknown;
  const user = {
    id: '7',
    violation_count: 0,
    restriction_started_at: null as Date | null,
    restriction_until: null as Date | null,
    save: async (options?: { transaction?: unknown }) => {
      savedTransaction = options?.transaction;
    },
  };
  let activeRows = [
    { id: '1', occurred_at: now },
    { id: '2', occurred_at: now },
  ];
  const sequelize = {
    transaction: async (run: (value: typeof transaction) => Promise<unknown>) => run(transaction),
  };
  const models = {
    User: {
      sequelize,
      findAll: async () => [{ id: user.id }],
      findByPk: async (_id: string, options?: { lock?: string; transaction?: unknown }) => {
        userLocked = options?.lock === transaction.LOCK.UPDATE;
        if (userLocked) assert.equal(options?.transaction, transaction);
        return user;
      },
    },
    Reservation: {
      findByPk: async () => ({
        id: '8',
        user_id: user.id,
        status: 'no_show',
        check_in_deadline: now,
      }),
    },
    Violation: {
      sequelize,
      findByPk: async () => ({ id: '3', user_id: user.id, status: 'active', occurred_at: now }),
      create: async () => {
        activeRows = [...activeRows, { id: '3', occurred_at: now }];
      },
      update: async () => {
        activeRows = activeRows.slice(1);
        return [1];
      },
      count: async () => 2, // An obsolete consistent-read snapshot.
      findOne: async () => activeRows[0],
      findAll: async (options: { transaction?: unknown; lock?: string }) => {
        assert.equal(userLocked, true, 'user lock precedes violation current read');
        assert.equal(options.transaction, transaction);
        assert.equal(options.lock, transaction.LOCK.UPDATE);
        return activeRows;
      },
    },
    AuditLog: { create: async () => {} },
  } as unknown as ViolationModels;
  const settings = {
    getJson: async (key: string) => (key.endsWith('threshold') ? 3 : 7),
  } as unknown as SettingsService;
  const service = new ViolationService(models, settings, { now: () => now });
  return { service, user, transaction, getSavedTransaction: () => savedTransaction };
}

test('parallel no-show accounting uses current violations after the user lock', async () => {
  const { service, user } = fixture();
  await service.createFromNoShow('8');
  assert.equal(user.violation_count, 3);
  assert.ok(user.restriction_until);
});

test('parallel revocation does not restore a violation from an earlier snapshot', async () => {
  const { service, user } = fixture();
  await service.revoke('9', '3', 'concurrent revocation');
  assert.equal(user.violation_count, 1);
  assert.equal(user.restriction_until, null);
});

test('reconciliation locks the user and saves its count in the same transaction', async () => {
  const { service, user, transaction, getSavedTransaction } = fixture();
  const result = await service.reconcile();
  assert.deepEqual(result, { scanned: 1, fixed: 1 });
  assert.equal(user.violation_count, 2);
  assert.equal(getSavedTransaction(), transaction);
});
