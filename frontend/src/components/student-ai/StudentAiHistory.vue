<script setup lang="ts">
import type { StudentConversation } from '../../types/student-ai'
defineProps<{
  items: StudentConversation[]
  selectedId: string | null
  loading: boolean
  mutating: boolean
  error: string
  hasMore: boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  create: []
  remove: [id: string]
  more: []
  retry: []
}>()
</script>

<template>
  <aside class="ai-history" aria-label="对话历史">
    <div class="history-heading">
      <h2 class="history-title">我的对话</h2>
      <el-button size="small" type="primary" plain :loading="mutating" @click="emit('create')"
        >新对话</el-button
      >
    </div>
    <p v-if="error" class="history-error" role="alert">
      {{ error }} <el-button link type="primary" @click="emit('retry')">重试</el-button>
    </p>
    <ul class="history-list">
      <li
        v-for="item in items"
        :key="item.id"
        class="history-item"
        :class="{ selected: item.id === selectedId }"
      >
        <button
          class="history-select"
          :aria-current="item.id === selectedId ? 'true' : undefined"
          @click="emit('select', item.id)"
        >
          <span class="history-name">{{ item.title || '新对话' }}</span>
          <small class="history-date"
            >{{ item.updatedAt.slice(0, 10) }}<span v-if="item.activeTaskId"> · 处理中</span></small
          >
        </button>
        <el-popconfirm
          title="删除这段对话及其历史记录？"
          confirm-button-text="删除"
          cancel-button-text="保留"
          @confirm="emit('remove', item.id)"
        >
          <template #reference
            ><el-button
              link
              type="danger"
              size="small"
              :disabled="mutating"
              :aria-label="`删除对话：${item.title}`"
              >删除</el-button
            ></template
          >
        </el-popconfirm>
      </li>
    </ul>
    <p v-if="!items.length && !loading" class="history-empty">还没有对话，从一个问题开始。</p>
    <el-button v-if="hasMore" class="history-more" :loading="loading" @click="emit('more')"
      >加载更早的对话</el-button
    >
    <p v-else-if="loading" class="history-empty" role="status">正在加载历史记录…</p>
  </aside>
</template>

<style scoped>
.ai-history {
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--radius-lg);
  padding: 16px;
  align-self: start;
  min-width: 0;
}
.history-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.history-title {
  font-size: 1rem;
  margin: 0;
}
.history-list {
  padding: 0;
  margin: 16px 0;
  list-style: none;
  max-height: 520px;
  overflow-y: auto;
}
.history-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-sm);
}
.history-item.selected {
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
.history-select {
  flex: 1;
  display: grid;
  gap: 5px;
  text-align: left;
  min-width: 0;
  color: var(--text);
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 6px 0;
  font: inherit;
}
.history-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.875rem;
}
.history-date,
.history-empty {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.history-error {
  color: var(--el-color-danger);
  font-size: 0.85rem;
}
.history-more {
  width: 100%;
}
@media (max-width: 800px) {
  .history-list {
    max-height: 180px;
  }
}
</style>
