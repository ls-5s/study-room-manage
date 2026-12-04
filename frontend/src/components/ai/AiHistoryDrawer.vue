<script setup lang="ts">
import { Delete, Plus, RefreshRight, Search } from '@element-plus/icons-vue'
import type { AiConversationSummary } from '../../types/ai'

const props = defineProps<{
  items: AiConversationSummary[]
  selectedId: string | null
  search: string
  loading: boolean
  error: string
}>()
const emit = defineEmits<{
  'update:search': [value: string]
  select: [id: string]
  create: []
  delete: [item: AiConversationSummary]
  retry: []
}>()

function dateLabel(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}
</script>

<template>
  <aside class="history-panel" aria-label="AI 会话历史">
    <div class="history-heading">
      <div>
        <h2>运营助手</h2>
      </div>
      <el-button text :icon="Plus" aria-label="新建会话" @click="emit('create')">新会话</el-button>
    </div>
    <el-input
      :model-value="props.search"
      class="history-search"
      clearable
      placeholder="搜索会话标题"
      :prefix-icon="Search"
      aria-label="搜索会话标题"
      @update:model-value="emit('update:search', $event)"
    />
    <p v-if="props.error" class="inline-error" role="alert">
      {{ props.error }}
      <el-button
        link
        type="primary"
        :icon="RefreshRight"
        aria-label="重试加载会话"
        @click="emit('retry')"
        >重试</el-button
      >
    </p>
    <p class="history-label">最近会话</p>
    <div v-loading="props.loading" class="history-list">
      <div
        v-for="item in props.items"
        :key="item.id"
        class="history-item"
        :class="{ selected: item.id === props.selectedId }"
      >
        <button
          type="button"
          class="history-item-main"
          :title="item.title || '未命名会话'"
          :aria-current="item.id === props.selectedId ? 'page' : undefined"
          @click="emit('select', item.id)"
        >
          <strong>{{ item.title || '未命名会话' }}</strong>
          <small>{{ dateLabel(item.updatedAt) }}</small>
        </button>
        <el-button
          text
          :icon="Delete"
          :aria-label="`删除会话 ${item.title}`"
          @click="emit('delete', item)"
        />
      </div>
      <p v-if="!props.loading && !props.items.length" class="history-empty">
        {{ props.search ? '没有找到相关会话' : '还没有会话，从右侧提问开始' }}
      </p>
    </div>
  </aside>
</template>

<style scoped>
.history-panel {
  display: flex;
  flex: 1;
  height: 100%;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 16px;
}
.history-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-100);
}
.history-heading h2 {
  margin: 0;
  color: var(--text);
  font-size: 15px;
  font-weight: 600;
}
.history-search {
  width: 100%;
}
.history-search :deep(.el-input__wrapper) {
  border-radius: 8px;
  background: var(--surface-muted);
  box-shadow: none;
}
.history-search :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1px var(--accent) inset;
}
.history-label {
  margin: 6px 8px -6px;
  color: var(--text-muted);
  font-size: 11px;
}
.history-empty {
  margin: 8px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.8;
}
.history-list {
  display: grid;
  flex: 1;
  min-height: 0;
  gap: 6px;
  align-content: start;
  overflow-y: auto;
  scrollbar-width: none;
}
.history-list::-webkit-scrollbar {
  display: none;
}
.history-item {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text);
  cursor: pointer;
  text-align: left;
}
.history-item:hover,
.history-item.selected {
  border-color: var(--border);
  background: var(--surface-muted);
}
.history-item-main {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  text-align: left;
  font: inherit;
}
.history-item strong {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.history-item small {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.history-item > :deep(.el-button) {
  opacity: 0;
}
.history-item:hover > :deep(.el-button),
.history-item:focus-within > :deep(.el-button) {
  opacity: 1;
}
@media (hover: none) {
  .history-item > :deep(.el-button) {
    opacity: 1;
  }
}
.inline-error {
  margin: 0;
  color: var(--status-bad);
  font-size: 0.8rem;
  line-height: 1.5;
}
</style>
