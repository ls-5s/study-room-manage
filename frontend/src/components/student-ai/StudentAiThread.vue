<script setup lang="ts">
import { ChatDotRound } from '@element-plus/icons-vue'
import { computed, nextTick, onBeforeUnmount, shallowRef, toRef, watch } from 'vue'
import StudentAiComposer from './StudentAiComposer.vue'
import { useStudentAiConversation } from '../../composables/useStudentAiConversation'
import type { StudentChoice } from '../../types/student-ai'
import { studentContextChips } from '../../utils/student-ai'
import { formatDateTime } from '../../utils/reservation'
import StudentAiResult from './StudentAiResult.vue'

const { owner, selectedId, enabled, creating, ensureConversation, rulesVisible } = defineProps<{
  owner: string
  selectedId: string | null
  enabled: boolean
  model: string
  creating: boolean
  ensureConversation: () => Promise<string | undefined>
  serviceNotice: string
  rulesVisible: boolean
}>()
const emit = defineEmits<{ updated: [] }>()
const {
  conversation,
  messages,
  loading,
  sending,
  error,
  pending,
  page,
  total,
  pageSize,
  busy,
  tasks,
  refresh,
  send,
  retryPending,
} = useStudentAiConversation(
  owner,
  toRef(() => selectedId),
  toRef(() => enabled),
  () => emit('updated'),
)
const { task, active, error: taskError, reconnecting, cancelling, retry, cancel } = tasks
const draft = shallowRef('')
const chips = computed(() => studentContextChips(conversation.value?.context))
const choiceIds = computed(
  () => conversation.value?.context.pendingChoices?.map((choice) => choice.id) ?? [],
)
const latestMessageId = computed(() =>
  page.value === Math.max(1, Math.ceil(total.value / pageSize))
    ? messages.value.at(-1)?.id
    : undefined,
)
const drafts = new Map<string, string>()
const conversationScroll = shallowRef<HTMLElement | null>(null)
let alive = true
onBeforeUnmount(() => {
  alive = false
  drafts.clear()
})
watch(
  () => selectedId,
  (id, previous) => {
    drafts.set(previous ?? 'new', draft.value)
    draft.value = drafts.get(id ?? 'new') ?? ''
  },
  { flush: 'sync' },
)
watch(
  () => [messages.value.at(-1)?.id, messages.value.at(-1)?.task.state, selectedId],
  async () => {
    await nextTick()
    const element = conversationScroll.value
    if (element) element.scrollTop = element.scrollHeight
  },
)
watch(
  () => rulesVisible,
  async (visible) => {
    if (!visible) return
    await nextTick()
    conversationScroll.value?.scrollTo({ top: 0 })
  },
)
const suggestions = ['帮我找座', '查看今天预约', '为什么无法预约']
async function submit(content = draft.value, choice?: StudentChoice) {
  if (!enabled || creating || busy.value || !content.trim()) return
  const original = draft.value
  const fromDraft = !choice && content.trim() === original.trim()
  if (!selectedId) {
    const id = await ensureConversation()
    await nextTick()
    if (!alive || !id || selectedId !== id) return
    if (fromDraft) draft.value = original
    await refresh()
    if (!alive || selectedId !== id) return
  }
  if (!alive) return
  const target = selectedId
  if (await send(content, choice)) {
    if (!alive || selectedId !== target) return
    if (fromDraft) {
      if (draft.value === original) draft.value = ''
      drafts.delete('new')
    }
    emit('updated')
  }
}
function choose(choice: StudentChoice) {
  void submit(choice.label, choice)
}
async function retryOriginal() {
  const pendingContent = pending.value?.content
  if (await retryPending()) {
    if (draft.value.trim() === pendingContent) draft.value = ''
    emit('updated')
  }
}
</script>

<template>
  <section class="ai-thread" aria-label="学生自习对话">
    <div
      ref="conversationScroll"
      class="conversation-scroll"
      tabindex="0"
      aria-label="学生自习对话内容"
    >
      <div
        class="conversation-content"
        :class="{ 'is-empty': !messages.length && !loading && !rulesVisible }"
      >
        <slot name="rules" />
        <div v-if="chips.length" class="context-chips" aria-label="当前查询条件">
          <span class="context-label">当前条件</span
          ><el-tag v-for="chip in chips" :key="chip" size="small" effect="plain">{{ chip }}</el-tag>
        </div>
        <p v-if="loading && !messages.length" class="thread-note" role="status">正在恢复对话…</p>
        <div v-else-if="!messages.length" class="welcome-panel">
          <div class="welcome-mark" aria-hidden="true">
            <el-icon :size="25"><ChatDotRound /></el-icon>
          </div>
          <h2>今天想在哪里专注？</h2>
          <p>找座位、查预约，或了解预约与签到规则。<br />说说你的安排，最终预约由你确认。</p>
          <div class="suggestions">
            <el-button
              v-for="suggestion in suggestions"
              :key="suggestion"
              :disabled="!enabled || busy || creating"
              @click="submit(suggestion)"
              >{{ suggestion }}</el-button
            >
          </div>
        </div>
        <ol v-if="messages.length" class="message-list" aria-label="对话消息">
          <li v-for="message in messages" :key="message.id" class="message-pair">
            <div class="user-message">
              <header class="message-header">
                <span>提问</span>
                <time :datetime="message.createdAt">{{ formatDateTime(message.createdAt) }}</time>
              </header>
              <p class="user-text">{{ message.content }}</p>
            </div>
            <div class="assistant-message">
              <span class="speaker-label">自习助手</span>
              <StudentAiResult
                v-if="message.task.result"
                :result="message.task.result"
                :disabled="busy"
                :choice-disabled="!enabled || message.id !== latestMessageId"
                :requery-disabled="!enabled"
                :choice-ids="choiceIds"
                @choose="choose"
                @requery="submit($event)"
              />
              <p v-else-if="message.task.state === 'failed'" class="message-error" role="alert">
                {{ message.task.errorMessage || '这次查询未完成，可以重新提问。' }}
              </p>
              <p v-else-if="message.task.state === 'cancelled'" class="thread-note">
                已停止本次查询。
              </p>
              <p v-else class="thread-note">
                {{
                  message.task.progress ||
                  (message.task.state === 'completed' ? '本次查询没有可展示的结果。' : '正在处理…')
                }}
              </p>
            </div>
          </li>
        </ol>
        <el-pagination
          v-if="total > pageSize"
          class="message-pagination"
          :current-page="page"
          :page-size="pageSize"
          :total="total"
          :disabled="loading || sending"
          layout="prev, pager, next"
          aria-label="消息历史分页"
          @current-change="refresh($event)"
        />
        <div v-if="active" class="task-panel" role="status" aria-live="polite">
          <span
            >{{ task?.progress || '正在读取任务进度…'
            }}<small v-if="reconnecting"> · 连接恢复中，将自动查询进度</small></span
          >
          <el-button size="small" :loading="cancelling" @click="cancel">停止</el-button>
        </div>
        <p v-if="taskError" class="message-error" role="alert">
          {{ taskError }} <el-button link type="primary" @click="retry">重新连接</el-button>
        </p>
        <p v-if="error" class="message-error" role="alert">
          {{ error }}
          <el-button v-if="selectedId" link type="primary" :disabled="sending" @click="refresh()"
            >重新查询记录</el-button
          >
        </p>
        <div v-if="pending && !sending" class="pending-panel" role="status">
          <p class="pending-copy">
            “{{
              pending.content
            }}”的发送结果还未确认。可先核对记录；若仍未收到，可使用原请求编号重试同一个问题。
          </p>
          <el-button size="small" :loading="loading" @click="refresh()">核对发送结果</el-button>
          <el-button
            size="small"
            type="primary"
            plain
            :disabled="!enabled || loading || active || Boolean(conversation?.activeTaskId)"
            @click="retryOriginal"
            >重试原请求</el-button
          >
        </div>
      </div>
    </div>
    <div class="composer-dock">
      <p v-if="serviceNotice" class="service-notice" role="status">{{ serviceNotice }}</p>
      <StudentAiComposer
        v-model="draft"
        :disabled="!enabled || creating || Boolean(selectedId && !conversation)"
        :active="busy"
        :model="model"
        :disabled-reason="
          !enabled
            ? 'AI 服务未启用，仍可查看规则和历史记录'
            : creating
              ? '正在创建会话…'
              : '正在恢复对话…'
        "
        @submit="submit"
      />
      <div class="composer-meta">
        <p class="composer-disclaimer">查询结果以实时状态为准，预约由你确认。</p>
        <slot name="links" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.conversation-scroll {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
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

.ai-thread {
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
}
.task-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.context-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.context-label,
.speaker-label {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.suggestions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
.suggestions :deep(.el-button) {
  margin: 0;
  height: auto;
  min-height: 34px;
  padding: 10px 16px;
  border-radius: 20px;
  background: transparent;
  font-size: 13px;
  line-height: 1.6;
  white-space: normal;
}
.message-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 28px;
}
.message-pair {
  display: grid;
  gap: 18px;
  min-width: 0;
}
.user-message {
  justify-self: end;
  width: min(85%, 680px);
  border-radius: 20px 20px 4px 20px;
  padding: 14px 20px;
  background: var(--surface);
}
.message-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 8px;
  color: var(--text-muted);
  font-size: 12px;
}
.user-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 8px 0;
  line-height: 1.7;
}
.assistant-message {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.thread-note {
  color: var(--text-muted);
  margin: 0;
  font-size: 0.8rem;
  line-height: 1.7;
}
.message-error {
  margin: 0;
  font-size: 0.875rem;
  color: var(--el-color-danger);
  overflow-wrap: anywhere;
}
.task-panel,
.pending-panel {
  background: var(--surface-raised);
  padding: 14px;
  border-radius: var(--radius-md);
  font-size: 0.85rem;
  color: var(--text-secondary);
}
.pending-copy {
  margin: 0 0 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message-pagination {
  justify-content: center;
  flex-wrap: wrap;
}
.composer-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 4px 18px;
  margin-top: 10px;
}
.composer-meta .composer-disclaimer {
  margin: 0;
  line-height: 1.6;
}
@media (max-width: 1150px) {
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
@media (max-width: 600px) {
  .user-message {
    width: 95%;
    padding: 12px 16px;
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
}
</style>
