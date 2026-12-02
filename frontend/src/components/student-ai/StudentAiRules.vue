<script setup lang="ts">
import { onBeforeUnmount, shallowRef } from 'vue'
import { getStudentRules } from '../../api/student-ai'
import type { StudentResult } from '../../types/student-ai'
import StudentAiResult from './StudentAiResult.vue'

const result = shallowRef<StudentResult | null>(null)
const loading = shallowRef(false)
const error = shallowRef('')
let controller: AbortController | undefined
let sequence = 0
async function load() {
  const current = ++sequence
  controller?.abort()
  controller = new AbortController()
  loading.value = true
  error.value = ''
  try {
    const value = await getStudentRules(controller.signal)
    if (current === sequence) result.value = value
  } catch (cause) {
    if (current === sequence) error.value = cause instanceof Error ? cause.message : '规则加载失败'
  } finally {
    if (current === sequence) loading.value = false
  }
}
void load()
onBeforeUnmount(() => {
  ++sequence
  controller?.abort()
})
</script>

<template>
  <section class="rules-panel" aria-labelledby="student-rules-title">
    <div class="rules-heading">
      <h2 id="student-rules-title" class="rules-title">预约与签到规则</h2>
      <el-tag size="small" type="info">系统规则 · 无需 AI</el-tag>
    </div>
    <p v-if="loading" role="status">正在读取当前规则…</p>
    <p v-if="error" role="alert">
      {{ error }} <el-button link type="primary" @click="load">重新加载</el-button>
    </p>
    <StudentAiResult v-if="result" :result="result" disabled />
    <div class="rules-links">
      <RouterLink to="/home">手动找座位 →</RouterLink
      ><RouterLink to="/reservations">管理我的预约 →</RouterLink>
    </div>
  </section>
</template>

<style scoped>
.rules-panel {
  padding: 20px;
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--radius-lg);
  display: grid;
  gap: 16px;
}
.rules-heading,
.rules-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.rules-title {
  margin: 0;
  font-size: 1rem;
}
.rules-links a {
  color: var(--accent);
  font-size: 0.875rem;
}
</style>
