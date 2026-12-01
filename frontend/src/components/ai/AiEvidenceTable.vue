<script setup lang="ts">
import { computed, toRef } from 'vue'
import { useAiEvidence } from '../../composables/useAiEvidence'
import type { AiEvidence } from '../../types/ai'
import { aiFieldLabel, formatAiCell } from './format'

const props = defineProps<{ reportId: string; evidence: AiEvidence }>()
const { page, pageSize, data, loading, error, load } = useAiEvidence(
  toRef(props, 'reportId'),
  computed(() => props.evidence.id),
)
const columns = computed(() => {
  const all = data.value?.columns ?? props.evidence.columns
  const keys = new Set(all.map((column) => column.key))
  const query = props.evidence.query
  let selected: string[]
  if (query.mode === 'aggregate') {
    const metric = query.metric || 'count'
    const companions: Record<string, string[]> = {
      noShowCount: ['noShowRate', 'settledReservationCount'],
      noShowRate: ['noShowCount', 'settledReservationCount'],
      signInRate: ['checkedInCount', 'settledReservationCount'],
      utilizationRate: ['reservationCount'],
    }
    if (metric === 'count' && query.domain === 'seats')
      companions.count = ['availableCount', 'maintenanceCount', 'disabledCount']
    if (query.domain === 'availability' && query.groupBy !== 'status')
      companions[metric] = ['bookableCount', 'reservedCount', 'maintenanceCount', 'disabledCount']
    if (query.domain === 'violations' && query.groupBy === 'user')
      companions[metric] = ['accountStatus', 'restrictionActive', 'restrictionUntil']
    selected = [
      keys.has('groupLabel') ? 'groupLabel' : 'groupKey',
      metric,
      ...(companions[metric] ?? []),
      ...(query.comparePrevious
        ? ['previous', 'delta', 'percentagePoints', 'percentageChange']
        : []),
    ]
  } else {
    const fields: Record<string, string[]> = {
      users: [
        'userLabel',
        'id',
        'role',
        'status',
        'violationCount',
        'restrictionActive',
        'restrictionUntil',
      ],
      rooms: ['name', 'status', 'bookableFrom'],
      seats: ['roomName', 'seatNo', 'status'],
      slots: ['roomName', 'startTime', 'endTime', 'status'],
      availability: ['roomName', 'seatNo', 'status'],
      reservations: ['date', 'roomName', 'userId', 'status', 'startAt', 'endAt'],
      violations: ['userId', 'roomName', 'type', 'status', 'occurredAt'],
      feedback: ['roomName', 'type', 'status', 'description', 'result', 'createdAt'],
      audit: ['userId', 'action', 'createdAt'],
    }
    selected = fields[query.domain] ?? all.map((column) => column.key)
  }
  const visible = [...new Set(selected)].filter((key) => keys.has(key))
  return (visible.length ? visible : all.map((column) => column.key)).slice(0, 7).map((key) => ({
    key,
    label:
      ['groupLabel', 'groupKey'].includes(key) && query.groupBy
        ? aiFieldLabel(query.groupBy)
        : aiFieldLabel(key, all.find((column) => column.key === key)?.label),
  }))
})
</script>

<template>
  <article class="evidence-card" aria-label="数据明细">
    <div v-if="error" role="alert" class="data-error">
      {{ error }} <el-button link type="primary" @click="load">重新加载</el-button>
    </div>
    <div v-loading="loading" class="evidence-table-wrap">
      <el-table
        :data="data?.rows ?? []"
        size="small"
        stripe
        max-height="300"
        aria-label="数据明细表"
      >
        <el-table-column
          v-for="column in columns"
          :key="column.key"
          :prop="column.key"
          :label="column.label"
          :min-width="column.key === 'description' || column.key === 'result' ? 220 : 120"
        >
          <template #default="scope">{{
            formatAiCell(
              column.key,
              scope.row[column.key],
              props.evidence.query.metric,
              props.evidence.query.domain,
            )
          }}</template>
        </el-table-column>
      </el-table>
    </div>
    <footer class="evidence-footer">
      <span v-if="data"
        >共 {{ data.matchedTotal }} 项<span v-if="data.truncated || data.matchedTotal > data.total"
          >，已保留 {{ data.total }} 项明细</span
        ></span
      >
      <span v-else-if="loading">正在加载</span>
      <el-pagination
        v-if="data && data.total > pageSize"
        v-model:current-page="page"
        background
        layout="prev, pager, next"
        :page-size="pageSize"
        :total="data.total"
        :pager-count="5"
        aria-label="数据明细分页"
      />
    </footer>
  </article>
</template>

<style scoped>
.evidence-card {
  display: grid;
  min-width: 0;
  gap: 10px;
}
.evidence-table-wrap {
  min-width: 0;
  overflow: hidden;
}
.evidence-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  color: var(--text-muted);
  font-size: 12px;
}
.evidence-footer :deep(.el-pagination) {
  margin-left: auto;
}
.data-error {
  color: var(--status-warn);
  font-size: 12px;
}
</style>
