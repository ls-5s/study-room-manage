<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { Delete } from '@element-plus/icons-vue'
import StatisticsChart from '../statistics/StatisticsChart.vue'
import { useChartTheme } from '../../composables/useChartTheme'
import type { AiReport } from '../../types/ai'
import AiEvidenceTable from './AiEvidenceTable.vue'
import { aiDomainLabels, aiFieldLabel } from './format'
import { hasAiChart, aiChartOption } from './chart'

const props = defineProps<{ report: AiReport; deleting: boolean; canRetry: boolean }>()
const emit = defineEmits<{ retry: [question: string]; delete: []; close: [] }>()
const colors = useChartTheme()
const selectedId = shallowRef(props.report.evidence[0]?.id ?? '')
const expanded = shallowRef(false)
watch(
  () => props.report.id,
  () => {
    selectedId.value = props.report.evidence[0]?.id ?? ''
    expanded.value = false
  },
)
watch(selectedId, () => {
  expanded.value = false
})
const evidence = computed(() => props.report.evidence.find((item) => item.id === selectedId.value))
const preview = computed(() => {
  const item = evidence.value
  if (!item?.chart) return undefined
  return {
    ...item,
    rows: item.rows.slice(0, 5),
    chart: {
      ...item.chart,
      categoryKey: item.columns.some((column) => column.key === 'groupLabel')
        ? 'groupLabel'
        : item.chart.categoryKey,
      valueKeys: item.chart.valueKeys.slice(0, 1),
    },
  }
})
const period = computed(() => {
  const filters = evidence.value?.query.filters
  return filters?.dateFrom && filters.dateTo
    ? `${filters.dateFrom} 至 ${filters.dateTo}`
    : evidence.value?.dataKind === 'current'
      ? '查询时的当前数据'
      : '未限定日期'
})
const rateNote = computed(() => {
  const metric = evidence.value?.query.metric
  if (metric === 'noShowCount' || metric === 'noShowRate')
    return '失约率 = 失约 ÷ 已结算预约，待签到和取消不计入。'
  if (metric === 'signInRate') return '签到率 = 已签到 ÷ 已结算预约，待签到和取消不计入。'
  if (metric === 'utilizationRate') return '利用率按预约占用时长计算，不代表实际在场人数。'
  return ''
})
const unfinished = computed(() => {
  const item = evidence.value
  if (!item) return false
  return (
    item.query.filters.dateTo ===
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(
      new Date(item.generatedAt),
    )
  )
})
const incomplete = computed(() =>
  evidence.value?.facts.some(
    (fact) =>
      ['missingDays', 'pendingDays'].includes(fact.key) &&
      typeof fact.value === 'number' &&
      fact.value > 0,
  ),
)
function label(index: number) {
  const query = props.report.evidence[index]!.query
  const name = aiDomainLabels[query.domain]
  const detail = query.groupBy
    ? `按${aiFieldLabel(query.groupBy)}`
    : query.mode === 'list'
      ? '明细'
      : query.metric && query.metric !== 'count'
        ? aiFieldLabel(query.metric)
        : '总数'
  return `${name} · ${detail}${query.comparePrevious ? ' · 上期对比' : ''}`
}
</script>

<template>
  <article class="report-panel" aria-label="相关数据">
    <header class="report-heading">
      <div>
        <strong>相关数据</strong>
        <p class="report-meta">
          {{ period }} · {{ new Date(props.report.generatedAt).toLocaleString('zh-CN') }} 生成
        </p>
      </div>
      <div class="report-actions">
        <el-button link @click="emit('close')">收起数据</el-button>
        <el-button
          link
          type="danger"
          :icon="Delete"
          :loading="props.deleting"
          aria-label="删除报告"
          @click="emit('delete')"
        />
      </div>
    </header>
    <div
      v-if="props.report.evidence.length > 1"
      class="data-tabs"
      role="group"
      aria-label="切换相关数据"
    >
      <el-button
        v-for="(item, index) in props.report.evidence"
        :key="item.id"
        :type="selectedId === item.id ? 'primary' : 'default'"
        :plain="selectedId !== item.id"
        size="small"
        :aria-pressed="selectedId === item.id"
        @click="selectedId = item.id"
        >{{ label(index) }}</el-button
      >
    </div>
    <template v-if="evidence">
      <template v-if="preview && hasAiChart(preview)">
        <StatisticsChart
          :key="evidence.id"
          :option="aiChartOption(preview, colors)"
          :label="`${aiFieldLabel(evidence.query.metric || 'count')}统计图`"
          height="240px"
        />
        <small v-if="evidence.total > preview.rows.length" class="muted"
          >图中展示前 {{ preview.rows.length }} 项，共
          {{ evidence.total }} 项，完整结果可展开明细。</small
        >
      </template>
      <p v-if="rateNote || unfinished || incomplete" class="data-note">
        {{ rateNote }}<span v-if="unfinished">生成时当天的数据尚未结束。</span
        ><span v-if="incomplete">部分日期数据缺失或尚未结算。</span>
      </p>
      <el-button
        v-if="preview && hasAiChart(preview)"
        class="details-toggle"
        link
        type="primary"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
        >{{ expanded ? '收起明细' : '展开明细' }}</el-button
      >
      <AiEvidenceTable
        v-if="expanded || !preview || !hasAiChart(preview)"
        :key="`${props.report.id}-${evidence.id}`"
        :report-id="props.report.id"
        :evidence="evidence"
      />
    </template>
  </article>
</template>

<style scoped>
.report-panel {
  display: grid;
  min-width: 0;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
}
.report-heading,
.report-actions {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.report-heading strong {
  color: var(--text);
  font-size: 14px;
}
.report-meta,
.muted,
.data-note {
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.7;
}
.report-actions {
  flex-shrink: 0;
  align-items: center;
}
.data-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.data-tabs :deep(.el-button) {
  margin: 0;
}
.details-toggle {
  justify-self: start;
}
@media (max-width: 640px) {
  .report-heading {
    flex-wrap: wrap;
  }
}
</style>
