<script setup lang="ts">
import { Top } from '@element-plus/icons-vue'
import { computed, shallowRef } from 'vue'

const props = defineProps<{
  disabled: boolean
  active: boolean
  model?: string
  disabledReason?: string
}>()
const emit = defineEmits<{ submit: [value: string] }>()
const content = shallowRef('')
const canSend = computed(() => !props.disabled && !props.active && content.value.trim().length > 0)
function submit() {
  if (!canSend.value) return
  const value = content.value.trim()
  content.value = ''
  emit('submit', value)
}
</script>

<template>
  <form class="composer" aria-label="AI 提问输入" @submit.prevent="submit">
    <el-input
      v-model="content"
      type="textarea"
      :autosize="{ minRows: 2, maxRows: 5 }"
      resize="none"
      :disabled="props.disabled || props.active"
      :placeholder="
        props.active
          ? '当前会话正在处理任务…'
          : props.disabled
            ? props.disabledReason || '正在加载会话…'
            : '发送运营问题，例如：最近七天哪个自习室失约最多？'
      "
      aria-label="输入运营问题"
      @keydown.ctrl.enter.prevent="submit"
      @keydown.meta.enter.prevent="submit"
    />
    <div class="composer-footer">
      <span class="composer-mode"
        >运营分析<span class="mode-divider">·</span>{{ props.model || 'AI 助手' }}</span
      >
      <div class="send-actions">
        <span class="composer-hint">Ctrl / ⌘ + Enter</span>
        <el-button
          type="primary"
          :icon="Top"
          circle
          :disabled="!canSend"
          native-type="submit"
          aria-label="发送问题"
        />
      </div>
    </div>
  </form>
</template>

<style scoped>
.composer {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding: 16px 18px 12px;
  border: 1px solid var(--border-strong);
  border-radius: 22px;
  background: var(--surface);
  transition: border-color 160ms ease;
}
.composer:focus-within {
  border-color: var(--accent);
}
.composer :deep(.el-textarea__inner) {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  font-size: 14px;
  line-height: 1.8;
}
.composer :deep(.el-textarea.is-disabled .el-textarea__inner) {
  background: transparent;
}
.send-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 12px;
}
.composer-mode {
  min-width: 0;
  overflow: hidden;
  color: var(--text-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mode-divider {
  margin: 0 8px;
  color: var(--text-muted);
}
.composer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-100);
}
.composer-hint {
  color: var(--text-muted);
  font-size: 0.75rem;
}
@media (max-width: 480px) {
  .composer-hint {
    display: none;
  }
  .composer {
    padding: 14px;
    border-radius: 18px;
  }
}
</style>
