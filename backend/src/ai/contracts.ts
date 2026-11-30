export type AiDomain =
  | 'users'
  | 'rooms'
  | 'seats'
  | 'slots'
  | 'availability'
  | 'reservations'
  | 'violations'
  | 'feedback'
  | 'statistics'
  | 'system'
  | 'settings'
  | 'audit';
export type AiScalar = string | number | boolean | null;
export interface AiFilters {
  dateFrom?: string;
  dateTo?: string;
  roomId?: string;
  userId?: string;
  seatId?: string;
  slotId?: string;
  keyword?: string;
  status?: string;
  role?: string;
  type?: string;
  checkInState?: string;
}
export interface AiQuery {
  domain: AiDomain;
  filters: AiFilters;
  mode: 'list' | 'aggregate';
  groupBy?: string;
  metric?: string;
  order?: 'asc' | 'desc';
  limit?: number;
  comparePrevious?: boolean;
  inheritContext?: boolean;
  usePreviousUsers?: boolean;
}
export interface AiUserSelection {
  domain: 'users' | 'reservations' | 'violations' | 'feedback';
  filters: AiFilters;
  cutoff: string;
}
export interface AiContext {
  lastQuery?: AiQuery;
  userSelection?: AiUserSelection;
}
export interface AiFact {
  key: string;
  label: string;
  value: AiScalar;
  unit?: string;
}
export interface AiEvidence {
  id: string;
  tool: string;
  query: AiQuery;
  dataKind: 'current' | 'history' | 'snapshot';
  generatedAt: string;
  cutoff: string;
  columns: { key: string; label: string }[];
  rows: Record<string, AiScalar>[];
  total: number;
  truncated: boolean;
  facts: AiFact[];
  limitations: string[];
  chart?: { type: 'bar' | 'line'; categoryKey: string; valueKeys: string[] };
  userSelection?: AiUserSelection;
}
export interface AiStatement {
  text: string;
  evidenceIds: string[];
}
export interface AiNarrative {
  title: string;
  answer?: AiStatement[];
  findings: AiStatement[];
  hypotheses: AiStatement[];
  suggestions: AiStatement[];
  limitations: string[];
}
export type AiTaskState =
  'queued' | 'running' | 'needs_clarification' | 'completed' | 'failed' | 'cancelled';
export interface AiTaskResult {
  evidence: AiEvidence[];
  partialAnswer?: string;
  context?: AiContext;
  clarification?: { question: string; options: string[] };
}
export interface AiTool {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}
export interface AiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: AiToolCall[];
  tool_call_id?: string;
}
export interface AiModelResult {
  message: AiChatMessage;
  usage: { promptTokens: number; completionTokens: number };
}
export interface AiModel {
  complete(
    messages: AiChatMessage[],
    tools: AiTool[],
    signal: AbortSignal,
    onToolDelta?: (call: AiToolCall) => void,
  ): Promise<AiModelResult>;
}
export interface AiQueryExecutor {
  execute(
    input: unknown,
    context: AiContext,
    evidenceId: string,
    signal: AbortSignal,
  ): Promise<AiEvidence>;
}
export const AI_CAPABILITIES: readonly AiDomain[] = [
  'users',
  'rooms',
  'seats',
  'slots',
  'availability',
  'reservations',
  'violations',
  'feedback',
  'statistics',
  'system',
  'settings',
  'audit',
];
