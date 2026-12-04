import type { AiScalar, AiTaskState } from '../ai/contracts.js';
import type { ReservationSummaryView } from '../services/reservation.service.js';

export type StudentIntent = 'find_seats' | 'reservations' | 'eligibility' | 'rules';
export type StudentRuleTopic =
  | 'overview'
  | 'capabilities'
  | 'unsupported'
  | 'booking'
  | 'booking_confirmation'
  | 'booking_limits'
  | 'cancellation'
  | 'system_cancellation'
  | 'privacy'
  | 'time_range'
  | 'check_in'
  | 'violations'
  | 'seat_preferences';
export type StudentClearField =
  | 'date'
  | 'keyword'
  | 'roomId'
  | 'slotId'
  | 'startTime'
  | 'endTime'
  | 'period'
  | 'nearWindow'
  | 'awayFromDoor'
  | 'strictPosition'
  | 'acceptRelative'
  | 'reservationId'
  | 'unsupportedPreference';
export interface StudentQuery {
  intent: StudentIntent;
  /** Rules only; resolved afresh for each question rather than inherited. */
  ruleTopic?: StudentRuleTopic;
  /** Hypothetical check-in/cancellation time: negative before start, positive after. */
  minutesFromStart?: number;
  /** One-shot edits; consumed before saving context or generating choices. */
  clearFields?: StudentClearField[];
  date?: string;
  keyword?: string;
  roomId?: string;
  slotId?: string;
  startTime?: string;
  endTime?: string;
  period?: 'morning' | 'afternoon' | 'evening';
  nearWindow?: boolean;
  awayFromDoor?: boolean;
  strictPosition?: boolean;
  acceptRelative?: boolean;
  next?: boolean;
  reservationId?: string;
  unsupportedPreference?: string;
}
export interface StudentContext {
  query?: StudentQuery;
  recentCandidateIds?: string[];
  pendingChoices?: StudentChoice[];
}
export interface StudentChoice {
  id: string;
  label: string;
  query: StudentQuery;
}
export interface StudentCandidate {
  id: string;
  roomId: string;
  roomName: string;
  roomLocation: string;
  seatId: string;
  seatNo: string;
  slotId: string;
  date: string;
  startAt: string;
  endAt: string;
  reasons: string[];
  limitations: string[];
}
export interface StudentReservationCard extends ReservationSummaryView {
  explanation: string;
}
export interface StudentResult {
  answer: string;
  generatedAt: string;
  context: StudentContext;
  facts: Record<string, AiScalar>;
  clarification?: { question: string; options: StudentChoice[] };
  candidates: StudentCandidate[];
  reservations: StudentReservationCard[];
  links: { label: string; path: '/home' | '/reservations' | '/violations' | '/feedback' }[];
}
export interface StudentQueryExecutor {
  execute(
    owner: string,
    input: unknown,
    context: StudentContext,
    signal: AbortSignal,
  ): Promise<StudentResult>;
}
export interface StudentConversation {
  id: string;
  title: string;
  context: StudentContext;
  activeTaskId: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface StudentTask {
  id: string;
  conversationId: string;
  messageId: string;
  state: AiTaskState;
  progress: string;
  result: StudentResult | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface StudentMessage {
  id: string;
  conversationId: string;
  content: string;
  requestId: string;
  createdAt: string;
  task: StudentTask;
}
export interface StudentPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface StudentStore {
  createConversation(owner: string): Promise<StudentConversation>;
  conversation(owner: string, id: string): Promise<StudentConversation>;
  conversations(
    owner: string,
    page: number,
    pageSize: number,
  ): Promise<StudentPage<StudentConversation>>;
  messages(
    owner: string,
    id: string,
    page: number,
    pageSize: number,
  ): Promise<StudentPage<StudentMessage>>;
  enqueue(
    owner: string,
    id: string,
    content: string,
    requestId: string,
    perMinute: number,
  ): Promise<StudentTask>;
  task(owner: string, id: string): Promise<StudentTask>;
  claim(owner: string, id: string, executionId: string): Promise<boolean>;
  finish(
    owner: string,
    id: string,
    executionId: string,
    state: AiTaskState,
    result: StudentResult | null,
    error?: { code: string; message: string },
  ): Promise<void>;
  cancel(owner: string, id: string): Promise<StudentTask>;
  deleteConversation(owner: string, id: string): Promise<void>;
  recoverExpired(): Promise<void>;
}
