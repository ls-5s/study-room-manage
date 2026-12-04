<script setup lang="ts">
import { Clock, RefreshRight } from '@element-plus/icons-vue'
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
const drawerOpen = shallowRef(false)
const screenQuery = window.matchMedia('(max-width: 1150px)')
const narrow = shallowRef(screenQuery.matches)
function syncScreen(event: MediaQueryListEvent) {
  narrow.value = event.matches
  if (!event.matches) drawerOpen.value = false
}
screenQuery.addEventListener('change', syncScreen)
const { items, selectedId, loading, mutating, error, hasMore, select, load, create, remove } =
  useStudentAiHistory(owner)
function selectConversation(id: string | null) {
  drawerOpen.value = false
  select(id)
}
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
  screenQuery.removeEventListener('change', syncScreen)
})
</script>

<template>
  <section class="student-ai-page ai-columns" aria-label="学生 AI 自习助手工作区">
    <div v-if="!narrow" class="ai-sidebar">
      <StudentAiHistory
        :items="items"
        :selected-id="selectedId"
        :loading="loading"
        :mutating="mutating"
        :error="error"
        :has-more="hasMore"
        @select="selectConversation"
        @create="selectConversation(null)"
        @remove="remove"
        @more="load()"
        @retry="load(true)"
      />
      <div class="sidebar-note">
        <span class="status-dot" :class="{ ready: enabled }" />查询实时信息 · 预约由你确认
      </div>
    </div>
    <div class="ai-main">
      <header class="conversation-heading">
        <div class="conversation-title">
          <el-button
            v-if="narrow"
            :icon="Clock"
            text
            aria-label="打开会话历史"
            @click="drawerOpen = true"
          />
          <h1
            id="student-ai-title"
            :title="items.find((item) => item.id === selectedId)?.title || 'AI 自习助手'"
          >
            {{ items.find((item) => item.id === selectedId)?.title || 'AI 自习助手' }}
          </h1>
        </div>
        <div class="service-actions">
          <span class="service-status" role="status" :title="enabled ? status?.model : undefined"
            ><span class="status-dot" :class="{ ready: enabled }" />{{
              statusLoading ? '检查服务中' : enabled ? '助手已就绪' : '手动服务可用'
            }}</span
          >
          <el-button
            :icon="RefreshRight"
            text
            circle
            :loading="statusLoading"
            aria-label="刷新 AI 服务状态"
            @click="loadStatus"
          />
          <el-button v-if="narrow" text :disabled="mutating" @click="selectConversation(null)"
            >新会话</el-button
          >
        </div>
      </header>
      <StudentAiThread
        :owner="owner"
        :selected-id="selectedId"
        :enabled="enabled"
        :model="status?.model || ''"
        :creating="mutating"
        :ensure-conversation="create"
        :rules-visible="rulesVisible"
        :service-notice="
          error ||
          statusError ||
          (!enabled && !statusLoading
            ? 'AI 助手暂未配置。你仍可手动找座位、管理预约和查看系统规则。'
            : '')
        "
        @updated="load(true)"
      >
        <template #rules><StudentAiRules v-if="rulesVisible" /></template>
        <template #links>
          <nav class="manual-links" aria-label="手动服务入口">
            <RouterLink to="/home">手动找座位</RouterLink>
            <RouterLink to="/reservations">我的预约</RouterLink>
            <el-button link @click="showRules">{{
              rulesVisible ? '收起规则' : '查看预约规则'
            }}</el-button>
          </nav>
        </template>
      </StudentAiThread>
    </div>
    <el-drawer
      v-model="drawerOpen"
      title="会话历史"
      direction="ltr"
      size="min(88vw, 300px)"
      destroy-on-close
    >
      <StudentAiHistory
        :items="items"
        :selected-id="selectedId"
        :loading="loading"
        :mutating="mutating"
        :error="error"
        :has-more="hasMore"
        @select="selectConversation"
        @create="selectConversation(null)"
        @remove="remove"
        @more="load()"
        @retry="load(true)"
      />
    </el-drawer>
  </section>
</template>

<style scoped>
.student-ai-page {
  display: grid;
  grid-template-columns: 244px minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  background: var(--canvas);
}
.ai-sidebar {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  padding: 24px 14px 16px;
  border-right: 1px solid var(--border);
  background: var(--surface);
}
.sidebar-note {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: auto;
  padding: 12px 8px 0;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 11px;
}
.ai-main {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-width: 0;
  min-height: 0;
}
.conversation-heading,
.conversation-title,
.service-actions {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 8px;
}
.conversation-heading {
  justify-content: space-between;
  min-height: 62px;
  padding: 10px 28px;
  gap: 12px;
}
.conversation-title h1 {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.service-actions {
  flex-shrink: 0;
  gap: 4px;
}
.service-status {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--text-muted);
  font-size: 12px;
}
.status-dot {
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--text-muted);
}
.status-dot.ready {
  background: var(--status-ok);
}
@media (max-width: 1150px) {
  .student-ai-page {
    grid-template-columns: minmax(0, 1fr);
  }
  .conversation-heading {
    min-height: 54px;
    padding: 8px 14px;
  }
}
.manual-links {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px 16px;
  flex-wrap: wrap;
}
.manual-links a,
.manual-links :deep(.el-button) {
  color: var(--accent);
  font-size: 12px;
}
.manual-links a {
  text-decoration: none;
}
.manual-links a:hover {
  text-decoration: underline;
}
@media (max-width: 480px) {
  .conversation-heading {
    flex-wrap: wrap;
    gap: 4px 8px;
    padding-inline: 12px;
  }
  .conversation-title {
    flex: 1;
  }
  .service-status {
    font-size: 11px;
  }
}
</style>
