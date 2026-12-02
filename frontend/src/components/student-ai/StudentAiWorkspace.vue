<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { getStudentAiStatus } from '../../api/student-ai'
import { useStudentAiHistory } from '../../composables/useStudentAiHistory'
import type { StudentAiStatus } from '../../types/student-ai'
import StudentAiHistory from './StudentAiHistory.vue'
import StudentAiRules from './StudentAiRules.vue'
import StudentAiThread from './StudentAiThread.vue'

const { owner } = defineProps<{ owner: string }>()
const route = useRoute()
const router = useRouter()
const status = shallowRef<StudentAiStatus | null>(null)
const statusLoading = shallowRef(false)
const statusError = shallowRef('')
const rulesVisible = computed(() => route.query.rules === '1')
const enabled = computed(() => Boolean(status.value?.enabled))
const { items, selectedId, loading, mutating, error, hasMore, select, load, create, remove } =
  useStudentAiHistory(owner)
let statusController: AbortController | undefined
let sequence = 0
async function loadStatus() {
  const current = ++sequence
  statusController?.abort()
  statusController = new AbortController()
  statusLoading.value = true
  statusError.value = ''
  try {
    const value = await getStudentAiStatus(statusController.signal)
    if (current === sequence) status.value = value
  } catch (cause) {
    if (current === sequence) {
      status.value = null
      statusError.value = cause instanceof Error ? cause.message : '无法读取助手状态'
    }
  } finally {
    if (current === sequence) statusLoading.value = false
  }
}
function showRules() {
  void router.replace({ query: { ...route.query, rules: rulesVisible.value ? undefined : '1' } })
}
void loadStatus()
onBeforeUnmount(() => {
  ++sequence
  statusController?.abort()
})
</script>

<template>
  <section class="student-ai-page page-shell" aria-labelledby="student-ai-title">
    <header class="ai-hero page-hero">
      <div class="page-hero-copy">
        <p class="ai-eyebrow">学生服务 / AI 自习助手</p>
        <h1 id="student-ai-title" class="ai-title">把时间留给专注</h1>
        <p class="ai-summary">找座位、查预约、了解签到规则。说说你的安排，我们一起确认。</p>
      </div>
      <el-tag :type="enabled ? 'success' : 'info'" effect="plain">{{
        statusLoading ? '检查服务中' : enabled ? '助手已就绪' : '手动服务可用'
      }}</el-tag>
    </header>
    <nav class="manual-links" aria-label="手动服务入口">
      <RouterLink to="/home">手动找座位 →</RouterLink
      ><RouterLink to="/reservations">我的预约 →</RouterLink
      ><RouterLink to="/ai-assistant?rules=1">查看预约规则 →</RouterLink>
      <el-button size="small" plain @click="showRules">{{
        rulesVisible ? '收起规则' : '读取最新规则'
      }}</el-button>
    </nav>
    <div v-if="!enabled && !statusLoading" class="service-notice" role="status">
      <span>{{
        statusError || 'AI 助手暂未配置。你仍可手动找座位、管理预约和查看系统规则。'
      }}</span>
      <el-button link type="primary" :loading="statusLoading" @click="loadStatus"
        >重新检查</el-button
      >
    </div>
    <StudentAiRules v-if="rulesVisible" />
    <div class="ai-columns">
      <StudentAiHistory
        :items="items"
        :selected-id="selectedId"
        :loading="loading"
        :mutating="mutating"
        :error="error"
        :has-more="hasMore"
        @select="select"
        @create="create"
        @remove="remove"
        @more="load()"
        @retry="load(true)"
      />
      <StudentAiThread
        :key="selectedId ?? 'new'"
        :owner="owner"
        :selected-id="selectedId"
        :enabled="enabled"
        @create="create"
        @updated="load(true)"
      />
    </div>
  </section>
</template>

<style scoped>
.student-ai-page {
  display: grid;
  gap: 20px;
}
.ai-hero {
  gap: 20px;
}
.ai-eyebrow {
  color: var(--accent);
  margin: 0 0 8px;
  font-size: 0.75rem;
}
.ai-title {
  margin: 0;
  color: var(--text);
  font-size: clamp(1.8rem, 3vw, 2.5rem);
  letter-spacing: -0.035em;
  font-weight: 600;
}
.ai-summary {
  margin: 12px 0 0;
  color: var(--text-secondary);
  line-height: 1.8;
}
.manual-links {
  display: flex;
  align-items: center;
  gap: 14px 24px;
  flex-wrap: wrap;
}
.manual-links a {
  color: var(--accent);
  font-size: 0.875rem;
}
.service-notice {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  padding: 14px 18px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  font-size: 0.875rem;
}
.ai-columns {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
@media (max-width: 1000px) {
  .ai-columns {
    grid-template-columns: 220px minmax(0, 1fr);
  }
}
@media (max-width: 800px) {
  .ai-columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .ai-hero {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
