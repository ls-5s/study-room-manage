<script setup lang="ts">
import { RefreshRight, VideoPause } from '@element-plus/icons-vue'
import type { AiTask } from '../../types/ai'

const props = defineProps<{ task: AiTask | null; error: string; cancelling: boolean }>()
const emit = defineEmits<{ cancel: []; retry: [] }>()

const labels: Record<AiTask['state'], string> = {
  queued: '排队中',
  running: '分析中',
  needs_clarification: '需要补充信息',
  completed: '已完成',
  failed: '处理失败',
  cancelled: '已取消',
}
</script>

<template>
  <section v-if="props.task || props.error" class="task-status" role="status" aria-live="polite">
    <div class="task-copy">
      <el-tag
        v-if="props.task"
        :type="
          props.task.state === 'completed'
            ? 'success'
            : props.task.state === 'failed' || props.task.state === 'cancelled'
              ? 'danger'
              : 'warning'
        "
        size="small"
      >
        {{ props.task.state === 'failed' && props.task.result.evidence.length ? '报告未完成' : labels[props.task.state] }}
      </el-tag>
      <el-tag v-if="props.task?.result.evidence.length && props.task.state !== 'completed'" type="success" size="small">数据查询成功</el-tag>
      <span
        v-if="props.task && (props.task.state === 'queued' || props.task.state === 'running')"
        >{{ props.task.progress }}</span
      >
      <span v-if="props.error" class="task-error">{{ props.error }}</span>
    </div>
    <div class="task-actions">
      <el-button
        v-if="props.task && (props.task.state === 'queued' || props.task.state === 'running')"
        link
        type="warning"
        :icon="VideoPause"
        :loading="props.cancelling"
        @click="emit('cancel')"
        >取消任务</el-button
      >
      <el-button v-if="props.error" link type="primary" :icon="RefreshRight" @click="emit('retry')"
        >重试状态</el-button
      >
      <span v-if="props.task?.state === 'failed'" class="task-error">{{
        props.task.result.evidence.length
          ? '已查到业务数据，完整分析报告未生成。可以查看下方结果或重新提问。'
          : props.task.errorMessage || '任务失败，未生成报告。'
      }}</span>
      <span v-if="props.task?.state === 'cancelled'" class="task-muted"
        >任务已取消，未生成报告。</span
      >
    </div>
  </section>
</template>

<style scoped>
.task-status {
  display: grid;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--surface-muted) 72%, transparent);
}
.task-copy,
.task-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.task-copy {
  justify-content: space-between;
  color: var(--text-secondary);
  font-size: 0.8rem;
}
.task-error {
  color: var(--status-bad);
}
.task-muted {
  color: var(--text-muted);
  font-size: 0.8rem;
}
</style>
