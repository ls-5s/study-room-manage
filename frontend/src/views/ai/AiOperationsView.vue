<script setup lang="ts">
import { ChatDotRound, Clock, RefreshRight } from '@element-plus/icons-vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { createAiConversation, deleteAiConversation, getAiStatus } from '../../api/ai'
import AiComposer from '../../components/ai/AiComposer.vue'
import AiHistoryDrawer from '../../components/ai/AiHistoryDrawer.vue'
import AiMessageList from '../../components/ai/AiMessageList.vue'
import AiReportPanel from '../../components/ai/AiReportPanel.vue'
import AiPartialResult from '../../components/ai/AiPartialResult.vue'
import AiTaskStatus from '../../components/ai/AiTaskStatus.vue'
import { useAiConversation } from '../../composables/useAiConversation'
import { useAiHistory } from '../../composables/useAiHistory'
import { useAiReport } from '../../composables/useAiReport'
import type { AiConversationSummary, AiStatus } from '../../types/ai'

const route = useRoute()
const router = useRouter()
const selectedId = computed(() =>
  typeof route.query.conversation === 'string' ? route.query.conversation : null,
)
const status = shallowRef<AiStatus | null>(null)
const statusLoading = shallowRef(false)
const statusError = shallowRef('')
const enabled = computed(() => status.value?.enabled === true)
const history = useAiHistory()
const conversation = useAiConversation(selectedId, enabled)
const reports = useAiReport(selectedId)
const drawerOpen = shallowRef(false)
const narrow = shallowRef(window.matchMedia('(max-width: 1150px)').matches)
const creating = shallowRef(false)
const removing = shallowRef(false)
const actionError = shallowRef('')
const draftFailure = shallowRef('')
const screenQuery = window.matchMedia('(max-width: 1150px)')
let statusController: AbortController | undefined
let createController: AbortController | undefined
let deleteController: AbortController | undefined
let statusSequence = 0
let alive = true
const activeTask = conversation.tasks.task
const conversationScroll = shallowRef<HTMLElement | null>(null)
watch(
  () => conversation.messages.value.at(-1)?.id,
  async () => {
    await nextTick()
    const element = conversationScroll.value
    if (element) element.scrollTop = element.scrollHeight
  },
)
watch(
  () => conversation.tasks.draft.value,
  async () => {
    const element = conversationScroll.value
    const nearBottom =
      element && element.scrollHeight - element.scrollTop - element.clientHeight < 100
    await nextTick()
    if (element && nearBottom) element.scrollTop = element.scrollHeight
  },
)
const composerDisabled = computed(
  () =>
    !enabled.value ||
    creating.value ||
    removing.value ||
    conversation.busy.value ||
    Boolean(selectedId.value && !conversation.conversation.value),
)
const pending = computed(() => creating.value || conversation.sending.value)
const clarification = computed(() =>
  activeTask.value?.state === 'needs_clarification'
    ? activeTask.value.result.clarification
    : undefined,
)
const examples = [
  '分析最近七天的座位利用率和签到情况',
  '哪些自习室近期失约较多？',
  '查看待处理反馈，归纳常见问题',
]
const capabilities = computed(() => {
  const labels: Record<string, string> = {
    users: '用户',
    rooms: '自习室',
    seats: '座位',
    slots: '时段',
    availability: '可用性',
    reservations: '预约',
    violations: '违约',
    feedback: '反馈',
    statistics: '统计',
    system: '系统',
    settings: '设置',
    audit: '审计',
  }
  return status.value?.capabilities.map((item) => labels[item] ?? item).join(' · ') ?? ''
})

async function loadStatus() {
  const current = ++statusSequence
  statusController?.abort()
  statusController = new AbortController()
  statusLoading.value = true
  statusError.value = ''
  try {
    const value = await getAiStatus(statusController.signal)
    if (alive && current === statusSequence) status.value = value
  } catch (cause) {
    if (alive && current === statusSequence) {
      status.value = null
      statusError.value = cause instanceof Error ? cause.message : 'AI 状态读取失败'
    }
  } finally {
    if (alive && current === statusSequence) statusLoading.value = false
  }
}
async function select(id: string | null) {
  drawerOpen.value = false
  const query = { ...route.query }
  if (id) query.conversation = id
  else delete query.conversation
  await router.replace({ query })
}
async function submit(question: string) {
  if (composerDisabled.value || !question.trim()) return
  draftFailure.value = question
  actionError.value = ''
  if (!selectedId.value) {
    creating.value = true
    createController = new AbortController()
    const source = selectedId.value
    try {
      const item = await createAiConversation(createController.signal)
      if (!alive || selectedId.value !== source) return
      await select(item.id)
      await nextTick()
      await conversation.refresh()
    } catch (cause) {
      if (alive) actionError.value = cause instanceof Error ? cause.message : '新建会话失败'
      return
    } finally {
      if (alive) creating.value = false
    }
  }
  if (!alive || !enabled.value) return
  reports.clear()
  const success = await conversation.send(question)
  if (success) {
    draftFailure.value = ''
    await history.refresh()
  }
}
async function removeConversation(item: AiConversationSummary) {
  if (removing.value) return
  try {
    await ElMessageBox.confirm(`删除“${item.title || '未命名会话'}”及其消息和报告？`, '删除会话', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '保留',
    })
  } catch {
    return
  }
  if (!alive) return
  removing.value = true
  actionError.value = ''
  deleteController = new AbortController()
  try {
    await deleteAiConversation(item.id, deleteController.signal)
    if (!alive) return
    if (selectedId.value === item.id) await select(null)
    await history.refresh()
    ElMessage.success('会话已删除')
  } catch (cause) {
    if (alive) actionError.value = cause instanceof Error ? cause.message : '删除会话失败'
  } finally {
    if (alive) removing.value = false
  }
}
async function removeReport() {
  const id = reports.report.value?.id
  if (!id) return
  try {
    await ElMessageBox.confirm('删除这份报告及其证据快照？会话中的问题会保留。', '删除报告', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '保留',
    })
  } catch {
    return
  }
  if (!alive || reports.report.value?.id !== id) return
  if (await reports.remove()) {
    await conversation.refresh()
    ElMessage.success('报告已删除')
  }
}
function syncScreen(event: MediaQueryListEvent) {
  narrow.value = event.matches
  if (!event.matches) drawerOpen.value = false
}
watch(selectedId, () => {
  actionError.value = ''
  draftFailure.value = ''
})
watch(
  () =>
    activeTask.value &&
    [activeTask.value.id, activeTask.value.state, activeTask.value.reportId].join(':'),
  () => {
    const task = activeTask.value
    if (task?.state === 'completed' && task.reportId) {
      void history.refresh()
    }
  },
)
onMounted(() => {
  screenQuery.addEventListener('change', syncScreen)
  void loadStatus()
})
onBeforeUnmount(() => {
  alive = false
  ++statusSequence
  screenQuery.removeEventListener('change', syncScreen)
  statusController?.abort()
  createController?.abort()
  deleteController?.abort()
})
</script>

<template>
  <section class="ai-page" aria-label="AI 运营分析工作区">
    <div v-if="!narrow" class="ai-sidebar">
      <AiHistoryDrawer
        v-model:search="history.search.value"
        :items="history.items.value"
        :selected-id="selectedId"
        :loading="history.loading.value"
        :error="history.error.value"
        @create="select(null)"
        @select="select"
        @delete="removeConversation"
        @retry="history.refresh"
      />
      <div class="sidebar-note">
        <span class="status-dot" :class="{ ready: enabled }" />只读分析 · 数据有据可查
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
          <h1>
            {{
              history.items.value.find((item) => item.id === selectedId)?.title ||
              conversation.conversation.value?.title ||
              'AI 运营分析'
            }}
          </h1>
        </div>
        <div class="service-actions">
          <span class="service-status" role="status"
            ><span class="status-dot" :class="{ ready: enabled }" /><span class="service-model" :title="status?.model">{{
              statusLoading ? '检查服务中' : enabled ? status?.model || 'AI 已就绪' : 'AI 未启用'
            }}</span></span
          >
          <el-button
            :icon="RefreshRight"
            text
            circle
            :loading="statusLoading"
            aria-label="刷新 AI 服务状态"
            @click="loadStatus"
          />
          <el-button v-if="narrow" text @click="select(null)">新会话</el-button>
        </div>
      </header>
      <div
        ref="conversationScroll"
        class="conversation-scroll"
        tabindex="0"
        aria-label="运营分析对话内容"
      >
        <div
          class="conversation-content"
          :class="{ 'is-empty': !conversation.messages.value.length && !selectedId }"
        >
          <el-alert
            v-if="actionError"
            :title="actionError"
            type="error"
            :closable="false"
            show-icon
          />
          <div v-if="conversation.error.value" class="error-panel" role="alert">
            <span>{{ conversation.error.value }}</span>
            <el-button link type="primary" @click="conversation.refresh">重新加载会话</el-button>
            <span v-if="conversation.uncertain.value">发送结果尚未确认，加载会话后可继续。</span>
          </div>
          <div
            v-if="conversation.loading.value"
            class="loading-panel"
            role="status"
            aria-live="polite"
          >
            <el-skeleton :rows="3" animated />
          </div>
          <div v-else-if="!conversation.messages.value.length && !selectedId" class="welcome-panel">
            <div class="welcome-mark" aria-hidden="true">
              <el-icon :size="25"><ChatDotRound /></el-icon>
            </div>
            <h2>今天想了解哪些运营情况？</h2>
            <p>从一个问题开始，让每个判断都有数据依据。</p>
            <div class="example-list">
              <el-button
                v-for="example in examples"
                :key="example"
                :disabled="composerDisabled"
                @click="submit(example)"
                >{{ example }}</el-button
              >
            </div>
            <small v-if="capabilities" class="capabilities">可查询：{{ capabilities }}</small>
          </div>
          <AiMessageList
            :messages="conversation.messages.value"
            :page="conversation.page.value"
            :page-size="conversation.pageSize"
            :total="conversation.total.value"
            :disabled="composerDisabled"
            :selected-report-id="reports.selectedId.value"
            :active-message-id="
              activeTask?.state === 'completed' ? null : (activeTask?.messageId ?? null)
            "
            @report="reports.open"
            @retry="submit"
            @page="conversation.changePage"
            @task="(id) => selectedId && conversation.tasks.follow(selectedId, id)"
          >
            <template #default="{ message }">
              <AiTaskStatus
                v-if="activeTask?.messageId === message.id && activeTask.state !== 'completed'"
                :task="activeTask"
                :error="conversation.tasks.error.value"
                :cancelling="conversation.tasks.cancelling.value"
                @cancel="conversation.tasks.cancel"
                @retry="conversation.tasks.retry"
              />
              <section
                v-if="
                  activeTask?.messageId === message.id &&
                  conversation.tasks.draft.value &&
                  activeTask.state !== 'completed'
                "
                class="stream-preview"
                aria-label="AI 实时回复"
                aria-live="polite"
                :aria-busy="conversation.tasks.active.value"
              >
                <small>{{
                  conversation.tasks.active.value
                    ? '正在生成 · 内容待完整报告确认'
                    : '部分结果 · 完整报告未生成'
                }}</small>
                <p>{{ conversation.tasks.draft.value }}</p>
              </section>
              <AiPartialResult
                v-if="
                  activeTask?.messageId === message.id &&
                  ['failed', 'cancelled', 'needs_clarification'].includes(activeTask.state) &&
                  activeTask.result.evidence.length
                "
                :evidence="activeTask.result.evidence"
              />
              <div
                v-if="activeTask?.messageId === message.id && clarification"
                class="clarification-panel"
                role="status"
                aria-live="polite"
              >
                <h3>需要你补充一点信息</h3>
                <p>{{ clarification.question }}</p>
                <div class="clarification-options">
                  <el-button
                    v-for="option in clarification.options"
                    :key="option"
                    :disabled="composerDisabled"
                    @click="submit(option)"
                    >{{ option }}</el-button
                  >
                </div>
                <small>也可以在下方直接补充。</small>
              </div>
              <div
                v-if="message.reportId === reports.selectedId.value && reports.loading.value"
                class="loading-panel"
                role="status"
                aria-live="polite"
              >
                <el-skeleton :rows="6" animated />
              </div>
              <div
                v-if="message.reportId === reports.selectedId.value && reports.error.value"
                class="error-panel"
                role="alert"
              >
                <span>{{ reports.error.value }}</span
                ><el-button
                  v-if="reports.selectedId.value"
                  link
                  type="primary"
                  @click="reports.open(reports.selectedId.value)"
                  >重试读取报告</el-button
                >
              </div>
              <AiReportPanel
                v-if="reports.report.value?.messageId === message.id"
                :report="reports.report.value"
                :deleting="reports.deleting.value"
                :can-retry="!composerDisabled"
                @retry="submit"
                @delete="removeReport"
                @close="reports.clear"
              />
            </template>
          </AiMessageList>
          <div v-if="draftFailure && !pending && !conversation.uncertain.value" class="retry-panel">
            <span>上次问题：{{ draftFailure }}</span>
            <el-button
              link
              type="primary"
              :disabled="composerDisabled"
              @click="submit(draftFailure)"
              >重新发送</el-button
            >
          </div>
        </div>
      </div>
      <div class="composer-dock">
        <p v-if="statusError" class="service-notice error-notice" role="alert">{{ statusError }}</p>
        <p v-else-if="status && !enabled" class="service-notice">
          AI 服务尚未配置，暂时无法提问。历史会话和报告仍可查看。
        </p>
        <AiComposer
          :key="selectedId || 'new'"
          :disabled="
            !enabled ||
            creating ||
            removing ||
            Boolean(selectedId && !conversation.conversation.value)
          "
          :active="conversation.busy.value"
          :disabled-reason="
            statusLoading
              ? '正在连接 AI 服务…'
              : statusError
                ? 'AI 服务状态获取失败，请刷新重试'
                : status && !enabled
                  ? 'AI 服务未启用，历史记录仍可查看'
                  : '正在加载会话…'
          "
          :model="status?.model || ''"
          @submit="submit"
        />
        <p class="composer-disclaimer">AI 分析仅供参考，请结合业务数据核实。</p>
      </div>
    </div>
    <el-drawer
      v-model="drawerOpen"
      title="会话历史"
      direction="ltr"
      size="min(88vw, 300px)"
      destroy-on-close
    >
      <AiHistoryDrawer
        v-model:search="history.search.value"
        :items="history.items.value"
        :selected-id="selectedId"
        :loading="history.loading.value"
        :error="history.error.value"
        @create="select(null)"
        @select="select"
        @delete="removeConversation"
        @retry="history.refresh"
      />
    </el-drawer>
  </section>
</template>

<style scoped>
.ai-page {
  display: grid;
  min-width: 0;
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
  gap: 7px;
  align-items: center;
  margin-top: auto;
  padding: 12px 8px 0;
  color: var(--text-muted);
  font-size: 11px;
  border-top: 1px solid var(--border);
}
.ai-main {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  min-width: 0;
  min-height: 0;
}
.conversation-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 62px;
  gap: 12px;
  padding: 10px 28px;
}
.conversation-title,
.service-actions {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 8px;
}
.conversation-title h1 {
  margin: 0;
  overflow: hidden;
  color: var(--text);
  font-size: 15px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.conversation-title {
  flex: 1;
}
.service-actions {
  flex-shrink: 1;
  gap: 4px;
}
.service-status {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 7px;
  color: var(--text-muted);
  font-size: 12px;
}
.service-model {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.status-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--text-muted);
}
.status-dot.ready {
  background: var(--status-ok);
}
.conversation-scroll {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.stream-preview {
  padding: 16px 20px;
  border-radius: 16px;
  background: var(--surface);
}
.stream-preview small {
  color: var(--text-muted);
}
.stream-preview p {
  margin: 10px 0 0;
  line-height: 1.8;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.conversation-scroll:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.conversation-content {
  display: flex;
  flex-direction: column;
  gap: 20px;
  width: min(100%, 900px);
  min-height: 100%;
  margin: 0 auto;
  padding: 20px 28px 36px;
}
.conversation-content.is-empty {
  justify-content: center;
}
.welcome-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 20px 0 56px;
  text-align: center;
}
.welcome-mark {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  margin-bottom: 22px;
  color: var(--accent);
}
.welcome-panel h2 {
  margin: 0;
  color: var(--text);
  font-size: clamp(22px, 2.3vw, 30px);
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1.5;
}
.welcome-panel p {
  margin: 14px 0 30px;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.8;
}
.example-list {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  max-width: 650px;
}
.example-list :deep(.el-button) {
  height: auto;
  margin: 0;
  padding: 10px 16px;
  border-radius: 20px;
  background: transparent;
  line-height: 1.6;
  white-space: normal;
  font-size: 13px;
}
.capabilities {
  max-width: 560px;
  margin-top: 24px;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.9;
}
.composer-dock {
  width: min(100%, 900px);
  margin: 0 auto;
  padding: 8px 28px max(14px, env(safe-area-inset-bottom));
}
.composer-disclaimer {
  margin: 10px 0 0;
  color: var(--text-muted);
  font-size: 11px;
  text-align: center;
}
.service-notice {
  margin: 0 4px 10px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}
.error-notice {
  color: var(--status-bad);
}
.error-panel,
.retry-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  color: var(--status-bad);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.retry-panel {
  color: var(--text-secondary);
}
.loading-panel,
.clarification-panel {
  padding: 18px;
}
.clarification-panel {
  border-left: 2px solid var(--accent);
}
.clarification-panel h3 {
  margin: 0;
  font-size: 15px;
}
.clarification-panel p {
  color: var(--text-secondary);
  line-height: 1.7;
}
.clarification-panel small {
  display: block;
  margin-top: 12px;
  color: var(--text-muted);
}
.clarification-options {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.clarification-options :deep(.el-button) {
  height: auto;
  margin: 0;
  white-space: normal;
  line-height: 1.5;
}
@media (max-width: 1100px) {
  .ai-page {
    grid-template-columns: 220px minmax(0, 1fr);
  }
}
@media (max-width: 1150px) {
  .ai-page {
    grid-template-columns: minmax(0, 1fr);
  }
  .conversation-heading {
    min-height: 54px;
    padding: 8px 14px;
  }
  .conversation-content {
    padding: 16px 18px 24px;
  }
  .composer-dock {
    padding-inline: 16px;
  }
  .welcome-panel {
    padding-bottom: 20px;
  }
  .welcome-panel p {
    font-size: 13px;
  }
}
@media (max-height: 650px) {
  .welcome-panel {
    padding-block: 8px;
  }
  .welcome-mark {
    margin-bottom: 6px;
  }
  .welcome-panel p {
    margin: 8px 0 16px;
  }
  .capabilities {
    margin-top: 12px;
  }
}
</style>
