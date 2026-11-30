import type { Paginated } from './api'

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
  | 'audit'
export type AiScalar = string | number | boolean | null
export interface AiFilters {
  dateFrom?: string
  dateTo?: string
  roomId?: string
  userId?: string
  seatId?: string
  slotId?: string
  keyword?: string
  status?: string
  role?: string
  type?: string
  checkInState?: string
}
export interface AiQuery {
  domain: AiDomain
  filters: AiFilters
  mode: 'list' | 'aggregate'
  groupBy?: string
  metric?: string
  order?: 'asc' | 'desc'
  limit?: number
  comparePrevious?: boolean
  inheritContext?: boolean
  usePreviousUsers?: boolean
}
export interface AiUserSelection {
  domain: 'users' | 'reservations' | 'violations' | 'feedback'
  filters: AiFilters
  cutoff: string
}
export interface AiContext {
  lastQuery?: AiQuery
  userSelection?: AiUserSelection
}
export interface AiFact {
  key: string
  label: string
  value: AiScalar
  unit?: string
}
export interface AiEvidence {
  id: string
  tool: string
  query: AiQuery
  dataKind: 'current' | 'history' | 'snapshot'
  generatedAt: string
  cutoff: string
  columns: { key: string; label: string }[]
  rows: Record<string, AiScalar>[]
  total: number
  truncated: boolean
  facts: AiFact[]
  limitations: string[]
  chart?: { type: 'bar' | 'line'; categoryKey: string; valueKeys: string[] }
  userSelection?: AiUserSelection
}
export interface AiStatement {
  text: string
  evidenceIds: string[]
}
export interface AiNarrative {
  title: string
  answer?: AiStatement[]
  findings: AiStatement[]
  hypotheses: AiStatement[]
  suggestions: AiStatement[]
  limitations: string[]
}
export type AiTaskState =
  'queued' | 'running' | 'needs_clarification' | 'completed' | 'failed' | 'cancelled'
export interface AiTask {
  id: string
  conversationId: string
  messageId: string
  state: AiTaskState
  progress: string
  errorCode: string | null
  errorMessage: string | null
  reportId: string | null
  result: {
    evidence: AiEvidence[]
    partialAnswer?: string
    clarification?: { question: string; options: string[] }
  }
  createdAt: string
  updatedAt: string
}
export interface AiStatus {
  enabled: boolean
  model: string
  capabilities: string[]
}
export interface AiConversationSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}
export interface AiConversation extends AiConversationSummary {
  context: AiContext
  activeTaskId: string | null
}
export interface AiMessage {
  id: string
  conversationId: string
  content: string
  createdAt: string
  taskId: string | null
  reportId: string | null
  reply?: {
    state: AiTaskState
    errorMessage: string | null
    partialAnswer?: string
    clarification?: { question: string; options: string[] }
    narrative?: AiNarrative
    generatedAt?: string
  }
}
export interface AiReport {
  id: string
  conversationId: string
  messageId: string
  question: string
  model: string
  generatedAt: string
  narrative: AiNarrative
  evidence: AiEvidence[]
  context: AiContext
  usage: { promptTokens: number; completionTokens: number }
}
export interface AiEvidencePage extends AiEvidence {
  page: number
  pageSize: number
  matchedTotal: number
}
export type AiConversationPage = Paginated<AiConversationSummary>
export type AiMessagePage = Paginated<AiMessage>
