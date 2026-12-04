import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, RequestHandler, Response, Router } from 'express';
import { createReservationRouter } from '../src/routes/reservation.routes.js';
import { createViolationRouter } from '../src/routes/violation.routes.js';
import { requireRole } from '../src/middleware/authorize.js';
import { HttpError } from '../src/middleware/errors.js';

const pass: RequestHandler = (_request, _response, next) => next();
const authenticate = requireRole('student', 'admin', 'super_admin');
const reached: RequestHandler = (_request, response) => response.end();
const reservations = createReservationRouter({
  authenticate,
  createLimiter: pass,
  cancelLimiter: pass,
  reservations: {
    create: reached,
    listMine: reached,
    getOne: reached,
    cancel: reached,
    listAdmin: reached,
  },
  checkIns: { checkIn: reached, manualCheckIn: reached, issueCode: reached },
});
const violations = createViolationRouter({
  authenticate,
  requireAdmin: requireRole('admin', 'super_admin'),
  controller: {
    listMine: reached,
    listAdmin: reached,
    revoke: reached,
    getRules: reached,
    updateRules: reached,
  },
});

async function invoke(router: Router, method: string, url: string, role?: string) {
  return new Promise<number>((resolve, reject) => {
    const request = {
      method,
      url,
      headers: {},
      params: {},
      query: {},
      body: { roomId: '1', seatId: '1', slotId: '1', reserveDate: '2026-12-01' },
      ...(role ? { auth: { user: { id: '1', role } } } : {}),
    } as unknown as Request;
    const response = { end: () => resolve(200) } as unknown as Response;
    router(request, response, (error?: unknown) => {
      if (error instanceof HttpError) resolve(error.statusCode);
      else reject(error ?? new Error('Route was not reached'));
    });
  });
}

for (const role of ['admin', 'super_admin']) {
  test(`${role} cannot use student reservation creation or personal lists`, async () => {
    assert.equal(await invoke(reservations, 'POST', '/reservations', role), 403);
    assert.equal(await invoke(reservations, 'GET', '/me/reservations', role), 403);
    assert.equal(await invoke(violations, 'GET', '/me/violations', role), 403);
    assert.equal(await invoke(reservations, 'POST', '/reservations/1/check-in', role), 403);
  });
}

test('student lists stay available and anonymous personal lists remain unauthorized', async () => {
  for (const [router, path] of [
    [reservations, '/me/reservations'],
    [violations, '/me/violations'],
  ] as const) {
    assert.equal(await invoke(router, 'GET', path, 'student'), 200);
    assert.equal(await invoke(router, 'GET', path), 401);
  }
});

test('administrators retain reservation detail access', async () => {
  for (const role of ['admin', 'super_admin']) {
    assert.equal(await invoke(reservations, 'GET', '/reservations/1', role), 200);
  }
});
