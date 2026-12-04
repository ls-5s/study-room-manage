<script setup lang="ts">
import type { StudentReservationCard } from '../../types/student-ai'
import {
  formatTimeRange,
  reservationStatusLabels,
  reservationStatusTagType,
} from '../../utils/reservation'
defineProps<{ reservation: StudentReservationCard }>()
</script>

<template>
  <article class="reservation-card">
    <div class="reservation-heading">
      <strong>{{ reservation.roomName }} · {{ reservation.seatNo }} 号</strong>
      <el-tag :type="reservationStatusTagType(reservation.status)" size="small">{{
        reservationStatusLabels[reservation.status]
      }}</el-tag>
    </div>
    <p class="reservation-copy">
      {{ reservation.reserveDate }} · {{ formatTimeRange(reservation.startAt, reservation.endAt) }}
    </p>
    <p class="reservation-copy">{{ reservation.explanation }}</p>
    <RouterLink
      :to="{ name: 'reservation-detail', params: { id: reservation.id } }"
      class="reservation-link"
      >查看预约详情 →</RouterLink
    >
  </article>
</template>

<style scoped>
.reservation-card {
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-raised);
}
.reservation-heading {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}
.reservation-copy {
  color: var(--text-secondary);
  margin: 10px 0;
  font-size: 0.875rem;
}
.reservation-link {
  color: var(--accent);
  font-size: 0.875rem;
}
</style>
