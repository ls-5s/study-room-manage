<script setup lang="ts">
import type { AiMessage } from '../../types/ai'
import { formatDateTime } from '../../utils/reservation'

const props = defineProps<{
  messages: AiMessage[]
  page: number
  pageSize: number
  total: number
  disabled: boolean
  selectedReportId: string | null
  activeMessageId: string | null
}>()
const emit = defineEmits<{
  report: [id: string]
  retry: [question: string]
  page: [value: number]
  task: [id: string]
}>()
</script>

<template>
  <section class="message-list" aria-label="会话消息">
    <div v-for="message in props.messages" :key="message.id" class="message-turn">
      <article class="message">
        <header class="message-header">
          <span>提问</span
          ><time :datetime="message.createdAt">{{ formatDateTime(message.createdAt) }}</time>
        </header>
        <p class="message-content">{{ message.content }}</p>
        <div class="message-actions">
          <el-button v-if="!props.disabled" link @click="emit('retry', message.content)"
            >重新提问</el-button
          >
        </div>
      </article>
      <section
        v-if="message.reply && message.id !== props.activeMessageId"
        class="assistant-reply"
        aria-label="AI 回复"
      >
        <template v-if="message.reply.narrative">
          <p
            v-for="(finding, index) in message.reply.narrative.answer ??
            message.reply.narrative.findings.slice(0, 2)"
            :key="index"
          >
            {{ finding.text }}
          </p>
          <el-button
            v-if="message.reportId && message.reportId !== props.selectedReportId"
            link
            type="primary"
            @click="emit('report', message.reportId)"
            >查看数据</el-button
          >
        </template>
        <template v-else-if="message.reply.clarification">
          <p>{{ message.reply.clarification.question }}</p>
          <el-button
            v-for="option in message.reply.clarification.options"
            :key="option"
            :disabled="props.disabled"
            @click="emit('retry', option)"
            >{{ option }}</el-button
          >
        </template>
        <p v-else-if="message.reply.state === 'failed'" class="reply-error">
          {{ message.reply.errorMessage || '本轮分析失败，可以重新提问。' }}
        </p>
        <p v-else-if="message.reply.state === 'cancelled'">本轮分析已取消。</p>
        <p v-else-if="message.reply.state === 'completed'">这份报告已删除。</p>
        <template v-if="message.reply.partialAnswer && !message.reply.narrative">
          <small>部分结果 · 完整报告未生成</small>
          <p>{{ message.reply.partialAnswer }}</p>
        </template>
        <el-button
          v-if="message.taskId && ['failed', 'cancelled'].includes(message.reply.state)"
          link
          type="primary"
          @click="emit('task', message.taskId)"
          >查看已查询数据</el-button
        >
      </section>
      <slot :message="message" />
    </div>
    <el-pagination
      v-if="props.total > props.pageSize"
      background
      layout="prev, pager, next"
      :current-page="props.page"
      :page-size="props.pageSize"
      :total="props.total"
      :pager-count="5"
      @current-change="emit('page', $event)"
    />
  </section>
</template>

<style scoped>
.message-list {
  display: grid;
  min-width: 0;
  gap: 12px;
}
.message {
  width: min(85%, 680px);
  justify-self: end;
  padding: 14px 20px;
  border-radius: 20px 20px 4px 20px;
  background: var(--surface);
}
.message-turn {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.assistant-reply {
  padding: 8px 4px 18px;
  color: var(--text);
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.assistant-reply h3 {
  margin: 0;
  font-size: 15px;
}
.assistant-reply p {
  margin: 8px 0;
  white-space: pre-wrap;
}
.reply-error {
  color: var(--status-bad);
}
.message-header,
.message-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.message-header {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.message-content {
  margin: 8px 0;
  color: var(--text);
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message-actions {
  justify-content: flex-end;
}
.message-list :deep(.el-pagination) {
  justify-content: center;
}
@media (max-width: 600px) {
  .message {
    width: 95%;
    padding: 12px 16px;
  }
}
</style>
