<script setup lang="ts">
import { computed, shallowRef, toRef } from 'vue'
import { useStudentAiConversation } from '../../composables/useStudentAiConversation'
import type { StudentChoice } from '../../types/student-ai'
import { studentContextChips } from '../../utils/student-ai'
import StudentAiResult from './StudentAiResult.vue'

const { owner, selectedId, enabled } = defineProps<{
  owner: string
  selectedId: string | null
  enabled: boolean
}>()
const emit = defineEmits<{ create: []; updated: [] }>()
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
const canSubmit = computed(
  () => enabled && Boolean(conversation.value) && !busy.value && Boolean(draft.value.trim()),
)
const suggestions = ['帮我找座', '查看今天预约', '为什么无法预约']
async function submit(content = draft.value, choice?: StudentChoice) {
  const original = draft.value
  if (await send(content, choice)) {
    if (draft.value === original) draft.value = ''
    emit('updated')
  }
}
function choose(choice: StudentChoice) {
  void submit(choice.label, choice)
}
async function retryOriginal() {
  if (await retryPending()) {
    draft.value = ''
    emit('updated')
  }
}
</script>

<template>
  <section class="ai-thread" aria-labelledby="conversation-title">
    <header class="thread-heading">
      <h2 id="conversation-title" class="thread-title">
        {{ conversation?.title || '自习安排，聊一聊' }}
      </h2>
      <el-button
        v-if="selectedId"
        size="small"
        :loading="loading"
        :disabled="sending"
        @click="refresh()"
        >刷新记录</el-button
      >
    </header>
    <div v-if="chips.length" class="context-chips" aria-label="当前查询条件">
      <span class="context-label">当前条件</span
      ><el-tag v-for="chip in chips" :key="chip" size="small" effect="plain">{{ chip }}</el-tag>
    </div>
    <div v-if="!selectedId" class="thread-empty">
      <p class="empty-title">从一句话开始安排自习</p>
      <p class="empty-copy">
        告诉我日期、时段和座位偏好，也可以查询自己的预约。最终预约由你在确认页提交。
      </p>
      <el-button type="primary" plain @click="emit('create')">开始新对话</el-button>
    </div>
    <p v-else-if="loading && !messages.length" class="thread-note" role="status">正在恢复对话…</p>
    <div v-else-if="conversation && !messages.length" class="thread-empty">
      <p class="empty-title">今天想在哪里专注？</p>
      <div class="suggestions">
        <el-button
          v-for="suggestion in suggestions"
          :key="suggestion"
          plain
          :disabled="!enabled || busy"
          @click="draft = suggestion"
          >{{ suggestion }}</el-button
        >
      </div>
    </div>
    <ol class="message-list" aria-label="对话消息">
      <li v-for="message in messages" :key="message.id" class="message-pair">
        <div class="user-message">
          <span class="speaker-label">你</span>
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
          <p v-else-if="message.task.state === 'cancelled'" class="thread-note">已停止本次查询。</p>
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
    <form v-if="selectedId" class="composer" @submit.prevent="submit()">
      <label for="student-ai-message" class="composer-label">你的问题</label>
      <el-input
        id="student-ai-message"
        v-model="draft"
        type="textarea"
        :rows="3"
        maxlength="2000"
        show-word-limit
        resize="vertical"
        placeholder="例如：明天下午有靠窗、远离门口的座位吗？"
        :disabled="!enabled || busy"
        @keydown.ctrl.enter.prevent="submit()"
        @keydown.meta.enter.prevent="submit()"
      />
      <div class="composer-footer">
        <small class="thread-note">Ctrl / ⌘ + Enter 发送 · 查询条件由系统解析</small
        ><el-button type="primary" native-type="submit" :disabled="!canSubmit" :loading="sending"
          >发送</el-button
        >
      </div>
    </form>
  </section>
</template>

<style scoped>
.ai-thread {
  min-width: 0;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--surface);
  display: grid;
  gap: 20px;
  align-content: start;
}
.thread-heading,
.composer-footer,
.task-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.thread-title {
  margin: 0;
  font-size: 1.15rem;
  overflow-wrap: anywhere;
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
.thread-empty {
  padding: 32px 0;
  text-align: center;
}
.empty-title {
  margin: 0 0 12px;
  font-size: 1.25rem;
  font-weight: 500;
  color: var(--text);
}
.empty-copy {
  max-width: 480px;
  margin: 0 auto 20px;
  color: var(--text-secondary);
  line-height: 1.8;
}
.suggestions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.suggestions :deep(.el-button) {
  margin: 0;
  height: auto;
  min-height: 34px;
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
  max-width: 90%;
  border-radius: var(--radius-md);
  padding: 12px 16px;
  background: color-mix(in srgb, var(--accent) 9%, var(--surface));
}
.user-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 6px 0 0;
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
.composer {
  display: grid;
  gap: 10px;
  padding-top: 20px;
  border-top: 1px solid var(--border);
}
.composer-label {
  font-size: 0.875rem;
  color: var(--text-secondary);
}
.message-pagination {
  justify-content: center;
  flex-wrap: wrap;
}
@media (max-width: 600px) {
  .ai-thread {
    padding: 16px;
  }
  .composer-footer {
    align-items: flex-end;
  }
  .thread-heading {
    align-items: flex-start;
  }
}
</style>
