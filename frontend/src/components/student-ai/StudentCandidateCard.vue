<script setup lang="ts">
import type { StudentCandidate } from '../../types/student-ai'
import { useStudentCandidate } from '../../composables/useStudentCandidate'
import { formatTimeRange } from '../../utils/reservation'

const {
  candidate,
  disabled = false,
  requeryDisabled = false,
} = defineProps<{
  candidate: StudentCandidate
  disabled?: boolean
  requeryDisabled?: boolean
}>()
const emit = defineEmits<{ requery: [content: string] }>()
const { checking, outdated, error, open } = useStudentCandidate()
function requery() {
  emit(
    'requery',
    `请重新查询 ${candidate.date} ${formatTimeRange(candidate.startAt, candidate.endAt)} ${candidate.roomName} 的可用座位`,
  )
}
</script>

<template>
  <article class="candidate-card">
    <div class="candidate-heading">
      <h4 class="candidate-title">{{ candidate.roomName }}</h4>
      <el-tag effect="plain">{{ candidate.seatNo }} 号座位</el-tag>
    </div>
    <p class="candidate-location">{{ candidate.roomLocation }}</p>
    <p class="candidate-time">
      {{ candidate.date }} · {{ formatTimeRange(candidate.startAt, candidate.endAt) }}
    </p>
    <ul v-if="candidate.reasons.length" class="candidate-notes">
      <li v-for="(reason, index) in candidate.reasons" :key="index">{{ reason }}</li>
    </ul>
    <p
      v-for="(limitation, index) in candidate.limitations"
      :key="index"
      class="candidate-limitation"
    >
      {{ limitation }}
    </p>
    <p v-if="outdated" class="candidate-warning" role="status">推荐已过期：{{ outdated }}</p>
    <p v-if="error" class="candidate-warning" role="alert">{{ error }}</p>
    <div class="candidate-actions">
      <template v-if="!outdated">
        <el-button
          size="small"
          :loading="checking"
          :disabled="disabled"
          @click="open(candidate, 'detail')"
          >查看座位图</el-button
        >
        <el-button
          size="small"
          type="primary"
          :loading="checking"
          :disabled="disabled"
          @click="open(candidate, 'confirm')"
          >核对并预约</el-button
        >
      </template>
      <el-button
        v-else
        size="small"
        type="primary"
        plain
        :disabled="disabled || requeryDisabled"
        @click="requery"
        >重新查询</el-button
      >
    </div>
    <small class="candidate-footnote">操作前核对实时状态，预约需在确认页提交。</small>
  </article>
</template>

<style scoped>
.candidate-card {
  display: grid;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-raised);
  min-width: 0;
}
.candidate-heading,
.candidate-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.candidate-heading {
  justify-content: space-between;
}
.candidate-title {
  margin: 0;
  color: var(--text);
  font-size: 1rem;
}
.candidate-location,
.candidate-time,
.candidate-limitation,
.candidate-warning {
  margin: 0;
  font-size: 0.85rem;
}
.candidate-location,
.candidate-limitation,
.candidate-footnote {
  color: var(--text-muted);
}
.candidate-notes {
  margin: 0;
  padding-left: 18px;
  font-size: 0.85rem;
  color: var(--text-secondary);
}
.candidate-warning {
  color: var(--el-color-warning);
}
.candidate-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.candidate-footnote {
  font-size: 0.75rem;
}
</style>
