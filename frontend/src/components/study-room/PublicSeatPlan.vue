<script setup lang="ts">
import { computed } from 'vue'
import type { LayoutElementInput, SeatMapSeat } from '../../types/study-room'
import { seatDensity, seatRotationForLayout } from '../../utils/study-room-layout'
import { seatStatusLabels } from '../../utils/study-room'

const props = defineProps<{
  elements: LayoutElementInput[]
  seats: SeatMapSeat[]
  selectedId: string
}>()

const emit = defineEmits<{
  select: [seat: SeatMapSeat]
}>()

const elementLabels: Record<LayoutElementInput['type'], string> = {
  wall: '',
  door: '门',
  window: '窗',
  label: '文字',
  aisle: '过道',
  zone: '区域',
  board: '白板',
  service: '服务台',
  table: '阅览桌',
  shelf: '书架',
}

function isSelectable(seat: SeatMapSeat) {
  return seat.status === 'available'
}

const density = computed(() => seatDensity(props.seats.length))
const zones = computed(() => props.elements.filter((element) => element.type === 'zone'))
const seatRotations = computed(
  () =>
    new Map(
      props.seats.map((seat) => [
        seat.id,
        seatRotationForLayout(
          { x: seat.positionX, y: seat.positionY },
          props.elements,
        ),
      ]),
    ),
)
</script>

<template>
  <div class="public-plan-wrap">
    <div class="public-stage" :class="`is-${density}`">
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
        aria-hidden="true"
      >
        <span v-if="element.type !== 'wall'" class="element-label">
          {{ element.label || elementLabels[element.type] }}
        </span>
      </div>

      <span
        v-for="zone in zones"
        :key="`caption-${zone.id}`"
        class="zone-caption"
        :style="{
          left: `${zone.x * 100}%`,
          top: `${(zone.y - zone.height / 2) * 100}%`,
        }"
      >
        {{ zone.label || '区域' }}
      </span>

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
        :title="seat.disabledReason || seatStatusLabels[seat.status]"
        @click="isSelectable(seat) && emit('select', seat)"
      >
        <svg class="seat-shape" viewBox="0 0 32 28" aria-hidden="true">
          <rect class="seat-back" x="6" y="3" width="20" height="5" rx="2" />
          <rect class="seat-cushion" x="5" y="10" width="22" height="14" rx="4" />
          <path class="seat-legs" d="M8 24v2M24 24v2" />
        </svg>
        <span class="seat-label">{{ seat.seatNo }}</span>
      </button>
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
  position: relative;
  width: min(100%, 960px);
  margin: 0 auto;
  aspect-ratio: 1.6;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  background-color: #f7f8f7;
  background-image:
    linear-gradient(rgb(28 52 61 / 7%) 1px, transparent 1px),
    linear-gradient(90deg, rgb(28 52 61 / 7%) 1px, transparent 1px),
    linear-gradient(rgb(28 52 61 / 3%) 1px, transparent 1px),
    linear-gradient(90deg, rgb(28 52 61 / 3%) 1px, transparent 1px);
  background-position: -1px -1px;
  background-size:
    64px 64px,
    64px 64px,
    16px 16px,
    16px 16px;
  box-shadow:
    0 1px 1px rgb(0 0 0 / 5%),
    0 18px 42px rgb(0 0 0 / 10%);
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
  min-width: 6px;
  min-height: 6px;
  place-items: center;
  pointer-events: none;
}

.element-wall {
  border-radius: 2px;
  background: #6f7477;
}

.element-aisle {
  z-index: 1;
  border: 2px dashed #707672;
  border-radius: 8px;
  background:
    repeating-linear-gradient(
      135deg,
      rgb(95 103 99 / 16%) 0 5px,
      transparent 5px 12px
    ),
    rgb(235 238 232 / 88%);
}

.element-zone {
  z-index: 1;
  border: 2px dashed #5f7a69;
  border-radius: 12px;
  background: rgb(218 237 224 / 42%);
}

.element-window {
  border: 1.5px solid #5d7f8c;
  border-radius: 3px;
  background:
    repeating-linear-gradient(
      90deg,
      rgb(111 169 190 / 34%) 0 7px,
      transparent 7px 12px
    ),
    #edf7fa;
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
  border: 3px solid #6e7774;
  border-radius: 3px;
  color: #415d4e;
  background: #eef5f0;
}

.element-service {
  border: 2px solid #8a6f4d;
  border-radius: 8px;
  color: #654b2e;
  background:
    linear-gradient(180deg, #faf6ee 0 68%, #e4d6bf 68% 100%);
}

.element-table {
  border: 2px solid #9b7b56;
  border-radius: 12px;
  color: #674b2e;
  background:
    linear-gradient(180deg, #fbf6ed 0 70%, #e8dcc8 70% 100%);
  box-shadow: inset 0 0 0 4px rgb(255 255 255 / 42%);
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

.element-label {
  padding: 3px 6px;
  border: 1px solid currentColor;
  border-radius: 6px;
  background: rgb(255 255 255 / 90%);
  font-size: 9px;
  font-weight: 600;
  line-height: 1;
  opacity: 0;
  white-space: nowrap;
}

.element-aisle .element-label {
  position: absolute;
  top: 8px;
  left: 10px;
  border-style: dashed;
  opacity: 1;
}

.element-aisle .element-label {
  color: #59605c;
  border-style: dashed;
}

.element-zone .element-label {
  display: none;
}

.zone-caption {
  position: absolute;
  z-index: 5;
  padding: 3px 7px;
  border: 1px dashed #5f7a69;
  border-radius: 6px;
  color: #365843;
  background: rgb(247 250 247 / 96%);
  box-shadow: 0 2px 7px rgb(0 0 0 / 8%);
  font-size: 9px;
  font-weight: 700;
  line-height: 1.1;
  pointer-events: none;
  transform: translate(-50%, calc(-100% - 4px));
  white-space: nowrap;
}

.element-door .element-label,
.element-window .element-label {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
}

.element-door .element-label {
  color: #774936;
}

.element-window .element-label {
  color: #315b6a;
}

.element-board .element-label {
  color: #415d4e;
}

.element-service .element-label {
  color: #654b2e;
}

.element-table .element-label {
  color: #674b2e;
}

.element-shelf .element-label {
  position: absolute;
  top: 50%;
  left: 50%;
  width: max-content;
  padding: 2px 4px;
  color: #4f432f;
  background: rgb(247 241 232 / 94%);
  line-height: 1.35;
  opacity: 1;
  transform: translate(-50%, -50%);
}

.element-shelf.is-vertical .element-label {
  padding: 4px 2px;
  text-orientation: upright;
  writing-mode: vertical-rl;
}

.plan-seat {
  --seat-fill: #edf0ee;
  --seat-border: #929e9b;
  --seat-back: #b8c1bf;
  position: absolute;
  z-index: 4;
  width: 36px;
  height: 42px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  transform: translate(-50%, -50%) rotate(var(--seat-rotation, 0deg));
}

.public-stage.is-compact .plan-seat {
  width: 32px;
  height: 38px;
}

.public-stage.is-dense .plan-seat {
  width: 26px;
  height: 32px;
}

.seat-shape {
  position: absolute;
  top: 0;
  left: 50%;
  width: 32px;
  height: 28px;
  overflow: visible;
  transform: translateX(-50%);
}

.public-stage.is-compact .seat-shape {
  width: 28px;
  height: 25px;
}

.public-stage.is-dense .seat-shape {
  width: 24px;
  height: 21px;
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

.seat-label {
  position: absolute;
  top: 28px;
  left: 50%;
  display: grid;
  min-width: 30px;
  height: 14px;
  place-items: center;
  padding: 0 3px;
  border-radius: 5px;
  color: #566063;
  background: color-mix(in srgb, var(--seat-fill) 72%, white);
  font-size: 8.5px;
  font-weight: 600;
  white-space: nowrap;
  transform: translateX(-50%);
  transition:
    opacity 120ms ease,
    transform 120ms ease;
}

.public-stage.is-compact .seat-label,
.public-stage.is-dense .seat-label {
  opacity: 0;
  transform: translate(-50%, 4px);
}

.public-stage.is-compact .plan-seat:hover:not(:disabled) .seat-label,
.public-stage.is-compact .plan-seat:focus-visible .seat-label,
.public-stage.is-compact .plan-seat.selected .seat-label,
.public-stage.is-dense .plan-seat:hover:not(:disabled) .seat-label,
.public-stage.is-dense .plan-seat:focus-visible .seat-label,
.public-stage.is-dense .plan-seat.selected .seat-label {
  opacity: 1;
  transform: translateX(-50%);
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
