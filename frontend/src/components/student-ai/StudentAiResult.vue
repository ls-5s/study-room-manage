<script setup lang="ts">
import { computed } from 'vue'
import type { StudentChoice, StudentResult } from '../../types/student-ai'
import { formatDateTime } from '../../utils/reservation'
import StudentCandidateCard from './StudentCandidateCard.vue'
import StudentReservationCard from './StudentReservationCard.vue'

const {
  result,
  disabled = false,
  choiceDisabled = false,
  requeryDisabled = false,
  choiceIds = [],
} = defineProps<{
  result: StudentResult
  disabled?: boolean
  choiceDisabled?: boolean
  requeryDisabled?: boolean
  choiceIds?: string[]
}>()
const emit = defineEmits<{ choose: [choice: StudentChoice]; requery: [content: string] }>()
const candidates = computed(() => result.candidates.slice(0, 3))
const showClarificationQuestion = computed(
  () => result.clarification?.question.trim() !== result.answer.trim(),
)
const links = computed(() =>
  result.links.filter((link) =>
    ['/home', '/reservations', '/violations', '/feedback'].includes(link.path),
  ),
)
</script>

<template>
  <div class="ai-result">
    <p class="answer-text">{{ result.answer }}</p>
    <div v-if="result.clarification" class="clarification">
      <p v-if="showClarificationQuestion" class="clarification-question">
        {{ result.clarification.question }}
      </p>
      <div class="choice-list">
        <el-button
          v-for="option in result.clarification.options"
          :key="option.id"
          size="small"
          plain
          :disabled="disabled || choiceDisabled || !choiceIds.includes(option.id)"
          @click="emit('choose', option)"
          >{{ option.label }}</el-button
        >
      </div>
    </div>
    <div v-if="candidates.length" class="candidate-list" aria-label="推荐座位">
      <StudentCandidateCard
        v-for="candidate in candidates"
        :key="candidate.id"
        :candidate="candidate"
        :disabled="disabled"
        :requery-disabled="requeryDisabled"
        @requery="emit('requery', $event)"
      />
    </div>
    <StudentReservationCard
      v-for="reservation in result.reservations"
      :key="reservation.id"
      :reservation="reservation"
    />
    <div v-if="links.length" class="result-links">
      <RouterLink v-for="link in links" :key="link.path" :to="link.path"
        >{{ link.label }} →</RouterLink
      >
    </div>
    <small class="result-time"
      >查询于 {{ formatDateTime(result.generatedAt) }} · 座位和预约状态可能变化</small
    >
  </div>
</template>

<style scoped>
.ai-result {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.answer-text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.85;
  color: var(--text);
}
.clarification-question {
  margin: 0 0 10px;
  color: var(--text-secondary);
}
.choice-list,
.result-links {
  display: flex;
  gap: 8px 14px;
  flex-wrap: wrap;
}
.choice-list :deep(.el-button) {
  margin: 0;
  height: auto;
  min-height: 30px;
  white-space: normal;
  text-align: left;
}
.candidate-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr));
  gap: 12px;
}
.result-links a {
  color: var(--accent);
  font-size: 0.875rem;
}
.result-time {
  color: var(--text-muted);
  font-size: 0.75rem;
}
</style>
