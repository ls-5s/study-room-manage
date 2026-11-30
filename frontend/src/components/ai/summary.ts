import type { AiEvidence, AiFact, AiQuery } from '../../types/ai'
import { aiDomainLabels, aiFieldLabel, formatAiFact } from './format'

// Row references and query bookkeeping are evidence, not overview metrics.
const businessMetrics = new Set([
  'count',
  'reservationCount',
  'checkedInCount',
  'settledReservationCount',
  'cancelledCount',
  'outageCancelledCount',
  'noShowCount',
  'completedCount',
  'signInRate',
  'noShowRate',
  'utilizationRate',
  'availabilityRate',
  'availableCount',
  'maintenanceCount',
  'disabledCount',
  'distinctUsers',
  'distinctRooms',
  'previous',
  'percentagePoints',
  'percentageChange',
])
const countLabels: Record<string, string> = {
  users: '用户数',
  rooms: '自习室数',
  seats: '座位数',
  slots: '开放时段数',
  availability: '查询座位数',
  reservations: '预约记录数',
  violations: '违约记录数',
  feedback: '反馈工单数',
  audit: '审计记录数',
}
const countTotals: Record<string, string> = {
  users: '用户总数',
  rooms: '自习室总数',
  seats: '座位总数',
  slots: '开放时段总数',
}
function filtersKey(query: AiQuery): string {
  return JSON.stringify(
    Object.entries(query.filters)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  )
}
function metricLabel(fact: AiFact, query: AiQuery): string {
  if (fact.key === 'count') {
    const filtered = Object.values(query.filters).some(
      (value) => value !== undefined && value !== '',
    )
    return (!filtered && countTotals[query.domain]) || countLabels[query.domain] || '匹配记录数'
  }
  if (fact.key === 'previous') return `上期${aiFieldLabel(query.metric || 'count')}`
  return aiFieldLabel(fact.key, fact.label)
}
export function aiSummaryCards(evidence: AiEvidence[]) {
  const seen = new Set<string>()
  const candidates = evidence.flatMap((item) =>
    item.facts
      .filter((fact) => {
        if (!businessMetrics.has(fact.key)) return false
        if (fact.value !== null && typeof fact.value !== 'number') return false
        if (fact.key === 'distinctUsers' && item.query.domain === 'users') return false
        // Do not repeat an existing room total as another tool's room coverage.
        if (
          fact.key === 'distinctRooms' &&
          evidence.some(
            (other) =>
              other.query.domain === 'rooms' &&
              filtersKey(other.query) === filtersKey(item.query) &&
              other.facts.some((value) => value.key === 'count' && value.value === fact.value),
          )
        )
          return false
        const key = JSON.stringify([
          item.query.domain,
          filtersKey(item.query),
          item.cutoff,
          fact.key,
          fact.value,
        ])
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map((fact) => ({
        ...fact,
        evidenceId: item.id,
        label: metricLabel(fact, item.query),
        formatted: formatAiFact(fact, item.query.metric),
        source: aiDomainLabels[item.query.domain],
        // Each query's main metric comes first; one tool must not crowd out others.
        priority: fact.key === (item.query.metric || 'count') ? 0 : 1,
      })),
  )
  return candidates.sort((a, b) => a.priority - b.priority)
}
