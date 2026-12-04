<script setup lang="ts">
import { Delete, Plus, Search } from '@element-plus/icons-vue'
import { computed, shallowRef } from 'vue'
import type { StudentConversation } from '../../types/student-ai'
const props = defineProps<{
  items: StudentConversation[]
  selectedId: string | null
  loading: boolean
  mutating: boolean
  error: string
  hasMore: boolean
}>()
const search = shallowRef('')
const filteredItems = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return props.items.filter((item) =>
    (item.title || '新对话').toLocaleLowerCase().includes(keyword),
  )
})
const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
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
      <h2 class="history-title">自习助手</h2>
      <el-button
        text
        :icon="Plus"
        :disabled="mutating"
        aria-label="新建会话"
        @click="emit('create')"
        >新会话</el-button
      >
    </div>
    <el-input
      v-model="search"
      class="history-search"
      clearable
      placeholder="搜索会话标题"
      :prefix-icon="Search"
      aria-label="搜索已加载的会话标题"
    />
    <p v-if="error" class="history-error" role="alert">
      {{ error }} <el-button link type="primary" @click="emit('retry')">重试</el-button>
    </p>
    <p class="history-label">最近会话</p>
    <ul class="history-list" :aria-busy="loading">
      <li
        v-for="item in filteredItems"
        :key="item.id"
        class="history-item"
        :class="{ selected: item.id === selectedId }"
      >
        <button
          type="button"
          class="history-select"
          :disabled="mutating"
          :title="item.title || '新对话'"
          :aria-current="item.id === selectedId ? 'page' : undefined"
          @click="emit('select', item.id)"
        >
          <span class="history-name">{{ item.title || '新对话' }}</span>
          <small class="history-date">
            <time :datetime="item.updatedAt">{{
              dateFormatter.format(new Date(item.updatedAt))
            }}</time
            ><span v-if="item.activeTaskId"> · 处理中</span>
          </small>
        </button>
        <el-popconfirm
          title="删除这段对话及其历史记录？"
          confirm-button-text="删除"
          cancel-button-text="保留"
          @confirm="emit('remove', item.id)"
        >
          <template #reference
            ><el-button
              text
              :icon="Delete"
              :disabled="mutating"
              :aria-label="`删除对话：${item.title}`"
          /></template>
        </el-popconfirm>
      </li>
      <li v-if="!filteredItems.length && !loading" class="history-empty">
        {{ search.trim() ? '已加载的会话中没有匹配结果' : '还没有对话，从一个问题开始。' }}
      </li>
    </ul>
    <el-button v-if="hasMore" class="history-more" :loading="loading" @click="emit('more')"
      >加载更早的对话</el-button
    >
    <p v-else-if="loading" class="history-empty" role="status">正在加载历史记录…</p>
  </aside>
</template>

<style scoped>
.ai-history {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  gap: 16px;
  height: 100%;
}
.history-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.history-title {
  font-size: 15px;
  font-weight: 600;
  margin: 0;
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
.history-list {
  display: grid;
  padding: 0;
  margin: 0;
  list-style: none;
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
  align-items: center;
  gap: 8px;
  padding: 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
}
.history-item:hover,
.history-item.selected {
  border-color: var(--border);
  background: var(--surface-muted);
}
.history-select {
  flex: 1;
  display: grid;
  gap: 4px;
  text-align: left;
  min-width: 0;
  color: var(--text);
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 0;
  font: inherit;
}
.history-name {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 0.875rem;
  font-weight: 600;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.history-date,
.history-empty {
  color: var(--text-muted);
  font-size: 0.75rem;
}
.history-empty {
  margin: 8px;
  line-height: 1.8;
}
.history-select:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 3px;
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
.history-error {
  color: var(--el-color-danger);
  font-size: 0.85rem;
}
.history-more {
  width: 100%;
}
</style>
