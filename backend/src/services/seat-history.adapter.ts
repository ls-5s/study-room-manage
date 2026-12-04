import type { FeedbackModels } from '../models/feedback-models.js';
import type { ReservationModels } from '../models/reservation-models.js';
import type { SeatHistoryPort } from './study-room.service.js';

export class SeatHistoryAdapter implements SeatHistoryPort {
  constructor(
    private readonly reservations: Pick<ReservationModels, 'Reservation'>,
    private readonly feedback: Pick<FeedbackModels, 'FeedbackTicket'>,
  ) {}

  async hasSeatHistory(seatId: string): Promise<boolean> {
    const [reservationCount, feedbackCount] = await Promise.all([
      this.reservations.Reservation.count({ where: { seat_id: seatId } }),
      this.feedback.FeedbackTicket.count({ where: { seat_id: seatId } }),
    ]);
    return reservationCount > 0 || feedbackCount > 0;
  }
}
