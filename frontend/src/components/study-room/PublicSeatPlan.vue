<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LayoutElementInput, SeatMapSeat } from '../../types/study-room'
import { seatCapacityScale, seatDensity, seatRotationForLayout } from '../../utils/study-room-layout'
import { seatStatusLabels } from '../../utils/study-room'
import { layoutElementName } from '../../utils/study-room-labels'
import RoomPlanLabels from './RoomPlanLabels.vue'

const props = defineProps<{
  elements: LayoutElementInput[]
  seats: SeatMapSeat[]
  selectedId: string
  expanded?: boolean
  viewportWidth?: number
}>()

const emit = defineEmits<{
  select: [seat: SeatMapSeat]
}>()

function isSelectable(seat: SeatMapSeat) {
  return seat.status === 'available'
}

const density = computed(() => seatDensity(props.seats.length))
const stageStyle = computed(() => ({
  '--seat-capacity-scale': seatCapacityScale(props.seats.length),
  ...(props.viewportWidth ? { width: `${props.viewportWidth}px`, minWidth: 0 } : {}),
}))
const hoveredSeatId = ref('')
const focusedSeatId = ref('')
const hoveredElementId = ref('')
const focusedElementId = ref('')
const visibleElementIds = computed(() => [hoveredElementId.value, focusedElementId.value].filter(Boolean))
const visibleSeatIds = computed(() =>
  [props.selectedId, hoveredSeatId.value, focusedSeatId.value].filter(Boolean),
)
const seatRotations = computed(
  () =>
    new Map(
      props.seats.map((seat) => [
        seat.id,
        seatRotationForLayout({ x: seat.positionX, y: seat.positionY }, props.elements),
      ]),
    ),
)
const labelSeats = computed(() =>
  props.seats.map((seat) => ({
    id: seat.id,
    seatNo: seat.seatNo,
    positionX: seat.positionX,
    positionY: seat.positionY,
    rotation: seatRotations.value.get(seat.id) ?? 0,
  })),
)
</script>

<template>
  <div class="public-plan-wrap" :class="{ expanded }">
    <div
      class="public-stage"
      :class="`is-${density}`"
      :style="stageStyle"
    >
      <div class="plan-boundary" aria-hidden="true" />
      <div
        v-for="element in elements"
        :key="element.id"
        class="plan-element"
        :class="[`element-${element.type}`, { 'is-vertical': element.height > element.width }]"
        :style="{
          left: `${element.x * 100}%`,
          top: `${element.y * 100}%`,
          width: `${element.width * 100}%`,
          height: `${element.height * 100}%`,
          transform: `translate(-50%, -50%) rotate(${element.rotation}deg)`,
        }"
        :title="layoutElementName(element)"
        role="img"
        :aria-label="layoutElementName(element)"
        :tabindex="['wall', 'door', 'window'].includes(element.type) ? 0 : undefined"
        @pointerenter="hoveredElementId = element.id"
        @pointerleave="hoveredElementId = ''"
        @focus="focusedElementId = element.id"
        @blur="focusedElementId = ''"
      />

      <button
        v-for="seat in seats"
        :key="seat.id"
        type="button"
        class="plan-seat"
        :class="[`status-${seat.status}`, { selected: seat.id === selectedId }]"
        :disabled="!isSelectable(seat)"
        :style="{
          left: `${seat.positionX * 100}%`,
          top: `${seat.positionY * 100}%`,
          '--seat-rotation': `${seatRotations.get(seat.id) ?? 0}deg`,
        }"
        :aria-label="`${seat.seatNo}，${seatStatusLabels[seat.status]}${seat.disabledReason ? `，${seat.disabledReason}` : ''}`"
        :title="`${seat.seatNo}，${seat.disabledReason || seatStatusLabels[seat.status]}`"
        @pointerenter="hoveredSeatId = seat.id"
        @pointerleave="hoveredSeatId = ''"
        @focus="focusedSeatId = seat.id"
        @blur="focusedSeatId = ''"
        @click="isSelectable(seat) && emit('select', seat)"
      >
        <svg class="seat-shape" viewBox="0 0 32 28" aria-hidden="true">
          <rect class="seat-back" x="6" y="3" width="20" height="5" rx="2" />
          <rect class="seat-cushion" x="5" y="10" width="22" height="14" rx="4" />
          <path class="seat-legs" d="M8 24v2M24 24v2" />
        </svg>
      </button>
      <RoomPlanLabels :elements="elements" :seats="labelSeats" :visible-seat-ids="visibleSeatIds" :visible-element-ids="visibleElementIds" />
    </div>
  </div>
</template>

<style scoped>
.public-plan-wrap {
  width: 100%;
  overflow-x: auto;
  padding-bottom: 4px;
}

.public-stage {
  container-type: inline-size;
  --seat-unit: calc(clamp(0.25px, 0.104166667cqw, 3px) * var(--seat-capacity-scale, 1));
  position: relative;
  width: min(100%, 960px);
  margin: 0 auto;
  aspect-ratio: 1.6;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  background-color: #f7f8f7;
  box-shadow:
    0 1px 1px rgb(0 0 0 / 5%),
    0 18px 42px rgb(0 0 0 / 10%);
}

.expanded .public-stage {
  width: min(100%, calc((100cqh - 8px) * 1.6));
}

.plan-boundary {
  position: absolute;
  z-index: 1;
  inset: 4%;
  border: 4px solid #a7aaac;
  border-radius: 8px;
  box-shadow:
    inset 0 0 0 1px #d8dadb,
    0 0 0 1px #d8dadb;
  pointer-events: none;
}

.plan-element {
  position: absolute;
  z-index: 2;
  display: grid;
  min-width: 0;
  min-height: 0;
  place-items: center;
  pointer-events: auto;
}

.element-wall {
  border-radius: 2px;
  background: #6f7477;
}

.element-aisle {
  z-index: 1;
  border: 1px dashed #adb8ae;
  border-radius: 3px;
  background: #e8ece6;
}

.element-zone {
  z-index: 1;
  border: 1px solid #b4c7ba;
  border-radius: 5px;
  background: rgb(218 237 224 / 24%);
}

.element-window {
  border: 1.5px solid #5d7f8c;
  border-radius: 3px;
  background:
    repeating-linear-gradient(90deg, rgb(111 169 190 / 34%) 0 7px, transparent 7px 12px), #edf7fa;
}

.element-door {
  border-top: 2px solid #8a5d45;
  border-left: 2px solid #8a5d45;
  border-radius: 5px 0 0;
}

.element-door::after {
  position: absolute;
  top: 0;
  right: 0;
  width: 72%;
  height: 72%;
  border-top: 2px solid #8a5d45;
  border-right: 2px solid #8a5d45;
  border-radius: 0 100% 0 0;
  content: '';
}

.element-board {
  border: 1px solid #6e7774;
  border-radius: 1px;
  color: #415d4e;
  background: #eef5f0;
}

.element-service {
  border: 1px solid #8a6f4d;
  border-radius: 4px;
  color: #654b2e;
  background: linear-gradient(180deg, #faf6ee 0 68%, #e4d6bf 68% 100%);
}

.element-table {
  border: 1px solid #9b7b56;
  border-radius: 3px;
  color: #674b2e;
  background: #f2e6d3;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 45%);
}

.element-shelf {
  overflow: visible;
  border: 2px solid #715d48;
  border-radius: 3px;
  color: #4f432f;
  background:
    repeating-linear-gradient(
      90deg,
      transparent 0 11%,
      rgb(119 91 61 / 23%) 11% 13%,
      transparent 13% 24%
    ),
    #e8d7bf;
}

.plan-seat {
  --seat-fill: #edf0ee;
  --seat-border: #929e9b;
  --seat-back: #b8c1bf;
  position: absolute;
  z-index: 4;
  width: calc(36 * var(--seat-unit));
  height: calc(42 * var(--seat-unit));
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  transform: translate(-50%, -50%) rotate(var(--seat-rotation, 0deg));
}

.public-stage.is-compact .plan-seat {
  width: calc(32 * var(--seat-unit));
  height: calc(38 * var(--seat-unit));
}

.public-stage.is-dense .plan-seat {
  width: calc(26 * var(--seat-unit));
  height: calc(32 * var(--seat-unit));
}

.seat-shape {
  position: absolute;
  top: 0;
  left: 50%;
  width: calc(32 * var(--seat-unit));
  height: calc(28 * var(--seat-unit));
  overflow: visible;
  transform: translateX(-50%);
}

.public-stage.is-compact .seat-shape {
  width: calc(28 * var(--seat-unit));
  height: calc(25 * var(--seat-unit));
}

.public-stage.is-dense .seat-shape {
  width: calc(24 * var(--seat-unit));
  height: calc(21 * var(--seat-unit));
}

.seat-back {
  fill: var(--seat-back);
  stroke: color-mix(in srgb, var(--seat-border) 70%, transparent);
  stroke-width: 1;
}

.seat-arm {
  display: none;
}

.seat-cushion {
  fill: var(--seat-fill);
  stroke: var(--seat-border);
  stroke-width: 1.5;
}

.seat-legs {
  fill: none;
  stroke: var(--seat-border);
  stroke-width: 2;
  stroke-linecap: round;
}

.plan-seat:hover:not(:disabled) .seat-cushion,
.plan-seat:focus-visible .seat-cushion {
  stroke: var(--accent);
  stroke-width: 2.5;
}

.plan-seat.selected .seat-cushion,
.plan-seat.selected .seat-arm {
  stroke: var(--accent);
  stroke-width: 2.8;
}

.status-reserved {
  --seat-fill: #f6edd9;
  --seat-border: #c7a363;
  --seat-back: #846c42;
}

.status-maintenance {
  --seat-fill: #f3e9d5;
  --seat-border: #bd9761;
  --seat-back: #7b5c34;
}

.status-disabled {
  --seat-fill: #f2dedc;
  --seat-border: #c98680;
  --seat-back: #89514d;
}

@media (max-width: 640px) {
  .public-stage {
    min-width: 620px;
  }
}
</style>
