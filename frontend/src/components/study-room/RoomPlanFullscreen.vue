<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { FullScreen, Minus, Plus } from '@element-plus/icons-vue'
import type { LayoutElementInput, SeatMapSeat } from '../../types/study-room'
import { seatStatusLabels } from '../../utils/study-room'
import { seatCapacityScale, seatDensity } from '../../utils/study-room-layout'
import PublicSeatPlan from './PublicSeatPlan.vue'

const props = defineProps<{
  title: string
  description: string
  elements: LayoutElementInput[]
  seats: SeatMapSeat[]
  selectedSeat: SeatMapSeat | null
}>()
const visible = defineModel<boolean>({ required: true })
const emit = defineEmits<{ select: [seat: SeatMapSeat] }>()
const statuses = ['available', 'reserved', 'maintenance', 'disabled'] as const
const viewport = ref<HTMLElement | null>(null)
const zoom = ref(1)
const fitWidth = ref(0)
const planWidth = computed(() => fitWidth.value * zoom.value)
// Keep dense rooms selectable on narrow screens without enlarging overlapping hit areas.
const maxZoom = computed(() => {
  const density = seatDensity(props.seats.length)
  const seatWidth = density === 'dense' ? 26 : density === 'compact' ? 32 : 36
  const targetWidth = (24 * 960) / (seatWidth * seatCapacityScale(props.seats.length))
  return Math.max(3, Math.ceil((targetWidth / Math.max(1, fitWidth.value)) * 10) / 10)
})
let resizeObserver: ResizeObserver | undefined

watch(visible, () => {
  zoom.value = 1
})

function observeViewport() {
  resizeObserver?.disconnect()
  const element = viewport.value
  if (!element) return
  const measure = () => {
    fitWidth.value = Math.max(
      1,
      Math.min(element.clientWidth - 2, (element.clientHeight - 6) * 1.6),
    )
  }
  measure()
  resizeObserver = new ResizeObserver(measure)
  resizeObserver.observe(element)
}

function stopObserving() {
  resizeObserver?.disconnect()
}

async function changeZoom(value: number, pointer?: { x: number; y: number }) {
  const element = viewport.value
  if (!element || !fitWidth.value) return
  const previousWidth = planWidth.value
  const previousHeight = previousWidth / 1.6
  const x = pointer?.x ?? element.clientWidth / 2
  const y = pointer?.y ?? element.clientHeight / 2
  const planX =
    (element.scrollLeft + x - Math.max(0, (element.clientWidth - previousWidth) / 2)) /
    previousWidth
  const planY =
    (element.scrollTop + y - Math.max(0, (element.clientHeight - previousHeight) / 2)) /
    previousHeight
  zoom.value = Math.max(1, Math.min(maxZoom.value, Math.round(value * 10) / 10))
  await nextTick()
  element.scrollLeft =
    planX * planWidth.value + Math.max(0, (element.clientWidth - planWidth.value) / 2) - x
  element.scrollTop =
    (planY * planWidth.value) / 1.6 +
    Math.max(0, (element.clientHeight - planWidth.value / 1.6) / 2) -
    y
}

function onWheel(event: WheelEvent) {
  if (!event.ctrlKey) return
  event.preventDefault()
  const bounds = viewport.value?.getBoundingClientRect()
  if (bounds)
    void changeZoom(zoom.value + (event.deltaY < 0 ? 0.2 : -0.2), {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    })
}

onBeforeUnmount(stopObserving)
</script>

<template>
  <el-dialog
    v-model="visible"
    fullscreen
    append-to-body
    destroy-on-close
    class="room-plan-fullscreen"
    modal-class="room-plan-fullscreen-mask"
    :title="`${title} · 座位平面图`"
    :show-close="false"
    :close-on-click-modal="false"
    :trap-focus="true"
    @opened="observeViewport"
    @closed="stopObserving"
  >
    <template #header="{ titleId, titleClass, close }">
      <div class="fullscreen-heading">
        <div>
          <h2 :id="titleId" :class="titleClass">{{ title }}</h2>
          <p>{{ description }}</p>
        </div>
        <el-button :icon="FullScreen" @click="close">退出全屏</el-button>
      </div>
    </template>
    <div class="fullscreen-legend" aria-label="座位状态图例">
      <span v-for="status in statuses" :key="status">
        <i :class="`status-${status}`" aria-hidden="true" />{{ seatStatusLabels[status] }}
      </span>
      <small>点击空闲座位进行选择</small>
    </div>
    <div class="fullscreen-tools" aria-label="平面图缩放控制">
      <el-button @click="changeZoom(1)">适应全图</el-button>
      <el-button
        :icon="Minus"
        :disabled="zoom <= 1"
        aria-label="缩小平面图"
        @click="changeZoom(zoom - 0.2)"
      />
      <output aria-live="polite">{{ Math.round(zoom * 100) }}%</output>
      <el-button
        :icon="Plus"
        :disabled="zoom >= maxZoom"
        aria-label="放大平面图"
        @click="changeZoom(zoom + 0.2)"
      />
      <small>放大后滚动查看，Ctrl + 滚轮缩放</small>
    </div>
    <div ref="viewport" class="fullscreen-content" @wheel="onWheel">
      <div class="fullscreen-canvas">
        <PublicSeatPlan
          expanded
          :viewport-width="planWidth"
          :elements="elements"
          :seats="seats"
          :selected-id="selectedSeat?.id ?? ''"
          @select="emit('select', $event)"
        />
      </div>
    </div>
    <template #footer>
      <div class="fullscreen-footer">
        <span v-if="selectedSeat"
          >已选择 <strong>{{ selectedSeat.seatNo }}</strong></span
        >
        <span v-else>尚未选择座位</span>
        <el-button type="primary" @click="visible = false">
          {{ selectedSeat ? '完成选座' : '返回' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
:global(.room-plan-fullscreen.el-dialog.is-fullscreen) {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  padding: 20px 24px;
  overflow: hidden;
  background: var(--surface, #fff);
}
:global(.el-overlay.room-plan-fullscreen-mask) {
  background: var(--surface, #fff);
  transition: none !important;
  animation: none !important;
}
:global(.room-plan-fullscreen-mask .el-overlay-dialog) {
  background: var(--surface, #fff);
}
:global(.room-plan-fullscreen > .el-dialog__body) {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding: 0;
}
.fullscreen-heading,
.fullscreen-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.fullscreen-heading h2 {
  margin: 0;
  font-size: 18px;
}
.fullscreen-heading p {
  margin: 6px 0 0;
  color: var(--text-muted);
  font-size: 12px;
}
.fullscreen-heading .el-button {
  flex-shrink: 0;
}
.fullscreen-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
  font-size: 12px;
}
.fullscreen-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.fullscreen-legend small {
  color: var(--text-muted);
}
.fullscreen-legend i {
  width: 12px;
  height: 12px;
  border: 1px solid;
  border-radius: 3px;
}
.status-available {
  color: #929e9b;
  background: #edf0ee;
}
.status-reserved {
  color: #c7a363;
  background: #f6edd9;
}
.status-maintenance {
  color: #bd9761;
  background: #f3e9d5;
}
.status-disabled {
  color: #c98680;
  background: #f2dedc;
}
.fullscreen-content {
  container-type: size;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.fullscreen-canvas {
  display: grid;
  width: max-content;
  min-width: 100%;
  min-height: 100%;
  place-items: center;
}
.fullscreen-tools {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.fullscreen-tools .el-button + .el-button {
  margin-left: 0;
}
.fullscreen-tools output {
  min-width: 44px;
  text-align: center;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.fullscreen-tools small {
  color: var(--text-muted);
  font-size: 12px;
}
.fullscreen-footer {
  padding-top: 14px;
  font-size: 14px;
}
.fullscreen-footer strong {
  margin-left: 6px;
  color: var(--accent);
}
@media (max-width: 640px) {
  :global(.room-plan-fullscreen.el-dialog.is-fullscreen) {
    padding: 14px 12px;
  }
  .fullscreen-heading h2 {
    font-size: 16px;
  }
  .fullscreen-tools small {
    display: none;
  }
}

@media (max-width: 900px), (pointer: coarse) {
  .fullscreen-heading .el-button,
  .fullscreen-tools .el-button,
  .fullscreen-footer .el-button {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
