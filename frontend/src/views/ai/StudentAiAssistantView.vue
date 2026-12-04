<script setup lang="ts">
import { computed, watch } from 'vue'
import StudentAiWorkspace from '../../components/student-ai/StudentAiWorkspace.vue'
import { useAuthStore } from '../../stores/auth'
import { clearStudentSnapshot } from '../../utils/student-ai'

const auth = useAuthStore()
const owner = computed(() =>
  auth.currentUser?.role === 'student' && auth.token ? auth.currentUser.id : null,
)
// Remount the whole workspace synchronously on account/session changes. Every
// request, observer, message, rule result and local draft belongs to that instance.
watch(
  () => [owner.value, auth.token] as const,
  ([, token], [previousOwner, previousToken]) => {
    if (previousOwner && (previousOwner !== owner.value || previousToken !== token))
      clearStudentSnapshot(previousOwner)
  },
  { flush: 'sync' },
)
</script>

<template>
  <StudentAiWorkspace v-if="owner" :key="`${owner}:${auth.token}`" :owner="owner" />
</template>
