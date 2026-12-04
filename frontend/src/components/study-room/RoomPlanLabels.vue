<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import type { LayoutElementInput } from '../../types/study-room'
import {
  placePlanLabels,
  planDisplayMetrics,
  type PlanLabelSeat,
} from '../../utils/study-room-labels'

const props = defineProps<{
  elements: LayoutElementInput[]
  seats: PlanLabelSeat[]
  visibleSeatIds: string[]
  visibleElementIds?: string[]
}>()

const layer = ref<HTMLElement | null>(null)
const size = shallowRef({ width: 0, height: 0 })
let observer: ResizeObserver | undefined
let frame = 0
const labels = computed(() =>
  placePlanLabels(props.elements, props.seats, size.value, props.visibleSeatIds, props.visibleElementIds),
)
const callouts = computed(() => labels.value.filter((label) => label.anchor))
const metrics = computed(() => planDisplayMetrics(size.value.width))

function measure() {
  const element = layer.value
  if (element) size.value = { width: element.clientWidth, height: element.clientHeight }
}

onMounted(() => {
  measure()
  observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(measure)
  })
  if (layer.value) observer.observe(layer.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
})
</script>

<template>
  <div ref="layer" class="plan-labels" aria-hidden="true">
    <svg class="label-leaders" :viewBox="`0 0 ${size.width || 1} ${size.height || 1}`">
      <line
        v-for="label in callouts"
        :key="label.id"
        :x1="label.anchor!.x"
        :y1="label.anchor!.y"
        :x2="label.x"
        :y2="label.y"
      />
    </svg>
    <span
      v-for="label in labels"
      :key="label.id"
      class="plan-name"
      :class="[`name-${label.type}`, { warning: label.warning, restored: label.restored }]"
      :data-label-id="label.id"
      :title="label.text"
      :style="{
        left: `${label.x}px`,
        top: `${label.y}px`,
        width: `${label.width}px`,
        height: `${label.height}px`,
        fontSize: `${label.fontSize ?? metrics.fontSize}px`,
        lineHeight: `${label.height - 2}px`,
        transform: `translate(-50%, -50%) rotate(${label.rotation}deg)`,
      }"
    >
      {{ label.text }}
    </span>
  </div>
</template>

<style scoped>
.plan-labels,
.label-leaders {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.plan-labels {
  z-index: 6;
}
.label-leaders {
  stroke: #667c75;
  stroke-width: 1;
}
.plan-name {
  position: absolute;
  box-sizing: border-box;
  height: 16px;
  overflow: hidden;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 3px;
  color: #4e4437;
  background: rgb(251 248 241 / 94%);
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.name-zone,
.name-aisle {
  border-color: transparent;
  color: #365843;
  background: #f7faf7;
}
.name-zone {
  font-weight: 700;
}
.name-window {
  color: #315b6a;
  background: #edf7fa;
}
.name-wall,
.name-door {
  color: #535d60;
  background: #f7f8f7;
}
.name-board {
  color: #415d4e;
  background: #eef5f0;
}
.name-table,
.name-service,
.name-shelf,
.name-board {
  padding-inline: 2px;
  background: transparent;
}
.name-seat {
  z-index: 1;
  border-color: #667c75;
  color: #254a3c;
  background: #fff;
  box-shadow: 0 1px 3px rgb(0 0 0 / 12%);
}
.name-seat.warning {
  color: var(--status-bad);
  border-color: currentColor;
}
.name-seat.restored {
  border-color: var(--status-ok);
}
</style>
