import type { EChartsCoreOption } from 'echarts/core'
import type { AiEvidence } from '../../types/ai'
import { aiFieldLabel, formatAiCell, isAiRate } from './format'

export function hasAiChart(evidence: AiEvidence): boolean {
  const chart = evidence.chart
  const keys = new Set(evidence.columns.map((column) => column.key))
  return Boolean(
    chart &&
    ['bar', 'line'].includes(chart.type) &&
    keys.has(chart.categoryKey) &&
    chart.valueKeys.length > 0 &&
    chart.valueKeys.length <= 8 &&
    chart.valueKeys.every((key) => keys.has(key)) &&
    evidence.rows.length,
  )
}

export function aiChartOption(
  evidence: AiEvidence,
  colors: {
    primary: string
    success: string
    warning: string
    muted: string
    grid: string
    text: string
    tooltip: string
  },
): EChartsCoreOption {
  if (!hasAiChart(evidence)) return {}
  const chart = evidence.chart!
  const rateAxis = chart.valueKeys.every((key) => isAiRate(key))
  return {
    animation: false,
    aria: { enabled: true, description: '证据预览图。缺失值保留为空，不按零处理。' },
    color: [colors.primary, colors.success, colors.warning],
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      backgroundColor: colors.tooltip,
      borderColor: colors.grid,
      textStyle: { color: colors.text },
    },
    legend: { top: 0, textStyle: { color: colors.muted } },
    grid: { left: 10, right: 12, top: 36, bottom: 10, containLabel: true },
    xAxis: {
      type: 'category',
      data: evidence.rows.map((row) =>
        formatAiCell(
          chart.categoryKey,
          row[chart.categoryKey],
          evidence.query.metric,
          evidence.query.domain,
        ),
      ),
      axisLabel: { color: colors.muted, interval: 0, width: 115, overflow: 'truncate' },
      axisLine: { lineStyle: { color: colors.grid } },
    },
    yAxis: {
      type: 'value',
      axisLabel: { color: colors.muted, ...(rateAxis ? { formatter: '{value}%' } : {}) },
      splitLine: { lineStyle: { color: colors.grid } },
    },
    series: chart.valueKeys.map((key) => ({
      name: `${aiFieldLabel(key, evidence.columns.find((column) => column.key === key)?.label)}${isAiRate(key) ? '（%）' : ''}`,
      type: chart.type,
      connectNulls: false,
      data: evidence.rows.map((row) => {
        const value = row[key]
        return typeof value === 'number' && Number.isFinite(value)
          ? value * (isAiRate(key) ? 100 : 1)
          : null
      }),
    })),
  }
}
