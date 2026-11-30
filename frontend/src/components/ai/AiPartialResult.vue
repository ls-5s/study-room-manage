<script setup lang="ts">
import type { AiEvidence } from '../../types/ai'
import { aiDomainLabels, aiFieldLabel, formatAiCell } from './format'

defineProps<{ evidence: AiEvidence[] }>()
</script>

<template>
  <details class="partial-results" aria-label="已查询的业务数据">
    <summary>查看已查询数据</summary>
    <p>以下为已保存的查询结果，完整分析尚未生成。</p>
    <details v-for="item in evidence" :key="item.id">
      <summary>{{ aiDomainLabels[item.query.domain] }} · {{ item.id }} · 截止 {{ new Date(item.cutoff).toLocaleString('zh-CN') }}</summary>
      <el-table :data="item.rows" size="small" max-height="320" aria-label="已查询数据预览">
        <el-table-column v-for="column in item.columns" :key="column.key" :label="aiFieldLabel(column.key, column.label)" min-width="130">
          <template #default="{ row }">{{ formatAiCell(column.key, row[column.key], item.query.metric, item.query.domain) }}</template>
        </el-table-column>
      </el-table>
      <small>匹配 {{ item.total }} 行 · 当前预览 {{ item.rows.length }} 行{{ item.truncated || item.total > item.rows.length ? '（已截断）' : '' }}</small>
    </details>
  </details>
</template>

<style scoped>
.partial-results { padding: 12px 16px; border: 1px solid var(--border); border-radius: var(--radius-md); color: var(--text); }
.partial-results h3, .partial-results p { margin: 0; }
.partial-results p, .partial-results small { color: var(--text-muted); font-size: 0.8rem; line-height: 1.7; overflow-wrap: anywhere; }
.partial-results details { margin-top: 12px; }
.partial-results summary { cursor: pointer; margin-bottom: 10px; }
</style>
