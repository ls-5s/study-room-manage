import { Router } from 'express';
import type { RequestHandler } from 'express';
import { requireRole } from '../middleware/authorize.js';
import type { createReservationController } from '../controllers/reservation.controller.js';
import type { createCheckInController } from '../controllers/check-in.controller.js';
import {
  cancelReservationValidation,
  checkInValidation,
  createReservationValidation,
} from '../validators/reservation.validator.js';

interface ReservationRouterDependencies {
  reservations: ReturnType<typeof createReservationController>;
  checkIns: ReturnType<typeof createCheckInController>;
  authenticate: RequestHandler;
  createLimiter: RequestHandler;
  cancelLimiter: RequestHandler;
}

export function createReservationRouter(dependencies: ReservationRouterDependencies) {
  const router = Router();
  const studentGuard = [dependencies.authenticate, requireRole('student')];
  router.post(
    '/reservations',
    ...studentGuard,
    dependencies.createLimiter,
    ...createReservationValidation,
    dependencies.reservations.create,
  );
  router.get('/me/reservations', ...studentGuard, dependencies.reservations.listMine);
  router.get('/reservations/:id', dependencies.authenticate, dependencies.reservations.getOne);
  router.post(
    '/reservations/:id/cancel',
    dependencies.authenticate,
    dependencies.cancelLimiter,
    ...cancelReservationValidation,
    dependencies.reservations.cancel,
  );
  router.post(
    '/reservations/:id/check-in',
    ...studentGuard,
    ...checkInValidation,
    dependencies.checkIns.checkIn,
  );
  return router;
}
