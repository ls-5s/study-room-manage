<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type {
  LayoutDraftSeat,
  LayoutElementInput,
  LayoutElementType,
  SeatBatchPlacement,
  TableGroupPlacement,
} from '../../types/study-room'
import {
  createLayoutElementFromDrag,
  generateTableGroupInBounds,
  isSeatInsideAisle,
  pointerToSeatPosition,
  seatDensity,
  seatRotationForLayout,
  zoomAroundPoint,
} from '../../utils/study-room-layout'
import { staticSeatStatusLabels } from '../../utils/study-room'

type ToolMode = 'select' | 'seat' | 'batch' | 'table-group' | LayoutElementType
type Selection = { kind: 'seat' | 'element'; id: string } | null

const props = defineProps<{
  seats: LayoutDraftSeat[]
  elements: LayoutElementInput[]
  selected: Selection
  mode: ToolMode
  zoom: number
  batchConfig: SeatBatchPlacement
  tableGroupConfig: TableGroupPlacement
}>()

const emit = defineEmits<{
  'select-seat': [seat: LayoutDraftSeat | null]
  'select-element': [element: LayoutElementInput | null]
  'add-seat': [position: { x: number; y: number }]
  'add-element': [element: LayoutElementInput]
  'batch-area': [area: { start: { x: number; y: number }; end: { x: number; y: number } }]
  'table-group-area': [area: {
    start: { x: number; y: number }
    end: { x: number; y: number }
  }]
  'drag-start': []
  'move-seat': [payload: { id: string; position: { x: number; y: number } }]
  'move-element': [payload: { id: string; position: { x: number; y: number } }]
  'zoom-delta': [delta: number]
}>()

const viewport = ref<HTMLElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const viewportSize = reactive({ width: 1, height: 1 })
let resizeObserver: ResizeObserver | undefined
let resizeFrame = 0
let drag:
  | {
      kind: 'seat' | 'element'
      id: string
    }
  | undefined
let suppressClick = false
const drawing = ref<{
  type: 'batch' | 'table-group' | LayoutElementType
  start: { x: number; y: number }
  end: { x: number; y: number }
} | null>(null)
let pendingZoomFocus:
  | {
      anchor: { x: number; y: number }
      offsetX: number
      offsetY: number
    }
  | undefined

const ASPECT_RATIO = 1.6
const fitWidth = computed(() => Math.max(320, viewportSize.width - 24))
const fitHeight = computed(() => Math.max(240, viewportSize.height - 24))
const baseScale = computed(() =>
  Math.max(0.2, Math.min(fitWidth.value / 1200, fitHeight.value / 900)),
)
const density = computed(() => seatDensity(props.seats.length))
const zones = computed(() => props.elements.filter((element) => element.type === 'zone'))
const seatRotations = computed(
  () =>
    new Map(
      props.seats.map((seat) => [
        seat.clientId,
        seatRotationForLayout(
          { x: seat.positionX, y: seat.positionY },
          props.elements,
        ),
      ]),
    ),
)
const stageStyle = computed(() => ({
  width: `${Math.round(1200 * baseScale.value * props.zoom)}px`,
  height: `${Math.round(900 * baseScale.value * props.zoom)}px`,
  aspectRatio: String(ASPECT_RATIO),
}))
const drawingPreview = computed(() =>
  drawing.value
    ? drawing.value.type === 'batch' || drawing.value.type === 'table-group'
      ? {
          id: 'drawing-preview',
          type: drawing.value.type,
          x: (drawing.value.start.x + drawing.value.end.x) / 2,
          y: (drawing.value.start.y + drawing.value.end.y) / 2,
          width: Math.abs(drawing.value.end.x - drawing.value.start.x),
          height: Math.abs(drawing.value.end.y - drawing.value.start.y),
          rotation: 0,
          label: null,
        }
      : createLayoutElementFromDrag(
          drawing.value.type,
          drawing.value.start,
          drawing.value.end,
          'drawing-preview',
          ASPECT_RATIO,
        )
    : null,
)
const batchGhostCells = computed(() => {
  const current = drawing.value
  if (!current || current.type !== 'batch') return []
  const left = Math.min(current.start.x, current.end.x)
  const right = Math.max(current.start.x, current.end.x)
  const top = Math.min(current.start.y, current.end.y)
  const bottom = Math.max(current.start.y, current.end.y)
  const width = Math.max(0.004, right - left)
  const height = Math.max(0.004, bottom - top)
  const cells = []
  for (let row = 0; row < props.batchConfig.rows; row += 1) {
    for (let column = 0; column < props.batchConfig.columns; column += 1) {
      const x =
        left +
        (props.batchConfig.columns === 1
          ? width / 2
          : (column / (props.batchConfig.columns - 1)) * width)
      const y =
        top +
        (props.batchConfig.rows === 1 ? height / 2 : (row / (props.batchConfig.rows - 1)) * height)
      cells.push({
        id: `${row}-${column}`,
        left: ((x - left) / width) * 100,
        top: ((y - top) / height) * 100,
        conflict: isSeatInsideAisle({ x, y }, props.elements),
      })
    }
  }
  return cells
})
const tableGroupPreview = computed(() => {
  const current = drawing.value
  if (!current || current.type !== 'table-group') return null
  const left = Math.min(current.start.x, current.end.x)
  const right = Math.max(current.start.x, current.end.x)
  const top = Math.min(current.start.y, current.end.y)
  const bottom = Math.max(current.start.y, current.end.y)
  const width = Math.max(0.004, right - left)
  const height = Math.max(0.004, bottom - top)
  const group = generateTableGroupInBounds(
    current.start,
    current.end,
    props.tableGroupConfig,
    [],
    'table-group-preview',
  )
  return {
    table: {
      left: ((group.table.x - left) / width) * 100,
      top: ((group.table.y - top) / height) * 100,
      width: (group.table.width / width) * 100,
      height: (group.table.height / height) * 100,
    },
    seats: group.seats.map((seat, index) => ({
      id: `preview-seat-${index}`,
      left: ((seat.positionX - left) / width) * 100,
      top: ((seat.positionY - top) / height) * 100,
      conflict: isSeatInsideAisle({ x: seat.positionX, y: seat.positionY }, props.elements),
    })),
  }
})
const aisleConflictIds = computed(
  () =>
    new Set(
      props.seats
        .filter((seat) =>
          isSeatInsideAisle(
            { x: seat.positionX, y: seat.positionY },
            props.elements,
          ),
        )
        .map((seat) => seat.clientId),
    ),
)

function updateViewportSize() {
  const element = viewport.value
  if (!element) return
  viewportSize.width = Math.max(1, element.clientWidth)
  viewportSize.height = Math.max(1, element.clientHeight)
}

function scheduleViewportSize() {
  window.cancelAnimationFrame(resizeFrame)
  resizeFrame = window.requestAnimationFrame(updateViewportSize)
}

function pointerPosition(event: PointerEvent | MouseEvent) {
  const rectangle = stage.value?.getBoundingClientRect()
  return rectangle
    ? pointerToSeatPosition(rectangle, { clientX: event.clientX, clientY: event.clientY })
    : { x: 0.5, y: 0.5 }
}

function handleStagePointerDown(event: PointerEvent) {
  if (event.target !== event.currentTarget) return
  if (drawing.value) cancelDrawing()
  const position = pointerPosition(event)
  if (props.mode === 'select') {
    emit('select-seat', null)
    emit('select-element', null)
    return
  }
  if (props.mode === 'seat') {
    emit('add-seat', position)
    return
  }
  drawing.value = { type: props.mode, start: position, end: position }
  window.addEventListener('pointermove', handleDrawMove)
  window.addEventListener('pointerup', finishDrawing, { once: true })
  window.addEventListener('pointercancel', cancelDrawing, { once: true })
  window.addEventListener('blur', cancelDrawing, { once: true })
}

function handleDrawMove(event: PointerEvent) {
  if (!drawing.value) return
  if (event.buttons === 0) {
    finishDrawing()
    return
  }
  drawing.value = { ...drawing.value, end: pointerPosition(event) }
}

function finishDrawing() {
  const current = drawing.value
  drawing.value = null
  clearDrawingListeners()
  if (!current) return
  if (current.type === 'batch') {
    emit('batch-area', { start: current.start, end: current.end })
    return
  }
  if (current.type === 'table-group') {
    emit('table-group-area', { start: current.start, end: current.end })
    return
  }
  emit(
    'add-element',
    createLayoutElementFromDrag(
      current.type,
      current.start,
      current.end,
      `${current.type}-${Date.now()}-${Math.round(current.end.x * 100000)}`,
      ASPECT_RATIO,
    ),
  )
}

function cancelDrawing() {
  drawing.value = null
  clearDrawingListeners()
}

function clearDrawingListeners() {
  window.removeEventListener('pointermove', handleDrawMove)
  window.removeEventListener('pointerup', finishDrawing)
  window.removeEventListener('pointercancel', cancelDrawing)
  window.removeEventListener('blur', cancelDrawing)
}

function startDrag(event: PointerEvent, kind: 'seat' | 'element', id: string) {
  if (event.button !== 0 || props.mode !== 'select') return
  event.preventDefault()
  event.stopPropagation()
  drag = { kind, id }
  suppressClick = false
  emit('drag-start')
  window.addEventListener('pointermove', handleDragMove)
  window.addEventListener('pointerup', endDrag, { once: true })
}

function handleSeatPointerDown(event: PointerEvent, seat: LayoutDraftSeat) {
  event.stopPropagation()
  emit('select-seat', seat)
  startDrag(event, 'seat', seat.clientId)
}

function handleElementPointerDown(event: PointerEvent, element: LayoutElementInput) {
  event.stopPropagation()
  emit('select-element', element)
  startDrag(event, 'element', element.id)
}

function handleDragMove(event: PointerEvent) {
  if (!drag) return
  suppressClick = true
  const position = pointerPosition(event)
  if (drag.kind === 'seat') {
    emit('move-seat', { id: drag.id, position })
  } else {
    emit('move-element', { id: drag.id, position })
  }
}

function handleWheel(event: WheelEvent) {
  if (!event.ctrlKey) return
  event.preventDefault()
  const viewportRect = viewport.value?.getBoundingClientRect()
  const anchor = pointerPosition(event)
  const result = zoomAroundPoint(props.zoom, event.deltaY > 0 ? -0.1 : 0.1, anchor)
  if (result.zoom === props.zoom || !viewportRect) return
  pendingZoomFocus = {
    anchor: result.anchor,
    offsetX: event.clientX - viewportRect.left,
    offsetY: event.clientY - viewportRect.top,
  }
  emit('zoom-delta', result.zoom - props.zoom)
}

function endDrag() {
  drag = undefined
  window.removeEventListener('pointermove', handleDragMove)
  if (suppressClick) {
    window.setTimeout(() => {
      suppressClick = false
    }, 0)
  }
}

function selectSeat(seat: LayoutDraftSeat) {
  if (suppressClick) return
  emit('select-seat', seat)
}

function selectElement(element: LayoutElementInput) {
  if (suppressClick) return
  emit('select-element', element)
}

function isSelected(kind: 'seat' | 'element', id: string) {
  return props.selected?.kind === kind && props.selected.id === id
}

function elementLabel(element: LayoutElementInput) {
  if (element.label) return element.label
  if (element.type === 'wall') return '墙'
  if (element.type === 'window') return '窗'
  if (element.type === 'door') return '门'
  return ''
}

watch(
  () => props.zoom,
  async (next, previous) => {
    const element = viewport.value
    if (!element || !previous || next === previous) return
    const viewportRect = element.getBoundingClientRect()
    const stageRect = stage.value?.getBoundingClientRect()
    const focus =
      pendingZoomFocus ??
      (stageRect
        ? {
            anchor: pointerToSeatPosition(stageRect, {
              clientX: viewportRect.left + viewportRect.width / 2,
              clientY: viewportRect.top + viewportRect.height / 2,
            }),
            offsetX: viewportRect.width / 2,
            offsetY: viewportRect.height / 2,
          }
        : undefined)
    pendingZoomFocus = undefined
    if (!focus) return
    await nextTick()
    const nextStageRect = stage.value?.getBoundingClientRect()
    const nextViewportRect = element.getBoundingClientRect()
    if (!nextStageRect) return
    const targetX =
      nextStageRect.left - nextViewportRect.left + focus.anchor.x * nextStageRect.width
    const targetY =
      nextStageRect.top - nextViewportRect.top + focus.anchor.y * nextStageRect.height
    element.scrollLeft += targetX - focus.offsetX
    element.scrollTop += targetY - focus.offsetY
  },
)

onMounted(() => {
  updateViewportSize()
  if (viewport.value) {
    resizeObserver = new ResizeObserver(scheduleViewportSize)
    resizeObserver.observe(viewport.value)
    viewport.value.addEventListener('wheel', handleWheel, { passive: false })
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  window.cancelAnimationFrame(resizeFrame)
  window.removeEventListener('pointermove', handleDragMove)
  viewport.value?.removeEventListener('wheel', handleWheel)
  clearDrawingListeners()
})

watch(
  () => props.mode,
  (next, previous) => {
    if (next !== previous && drawing.value) cancelDrawing()
  },
)
</script>

<template>
  <div ref="viewport" class="canvas-viewport">
    <div
      ref="stage"
      class="layout-stage"
      :class="[`is-${mode}`, `is-${density}`, { 'is-zoomed': zoom >= 1.5 }]"
      :style="stageStyle"
      @pointerdown="handleStagePointerDown"
    >
      <div class="blueprint-origin" aria-hidden="true">
        <span />
        <span />
      </div>
      <div class="room-boundary" aria-hidden="true" />

      <div
        v-if="drawingPreview"
        class="layout-element drawing-preview"
        :class="`element-${drawingPreview.type}`"
        :style="{
          left: `${drawingPreview.x * 100}%`,
          top: `${drawingPreview.y * 100}%`,
          width: `${drawingPreview.width * 100}%`,
          height: `${drawingPreview.height * 100}%`,
          transform: `translate(-50%, -50%) rotate(${drawingPreview.rotation}deg)`,
        }"
      >
        <span v-if="drawingPreview.type === 'batch'" class="batch-preview-label">
          {{ batchConfig.rows }} × {{ batchConfig.columns }}
          <small>{{ batchConfig.rows * batchConfig.columns }} 个座位</small>
        </span>
        <span
          v-for="cell in batchGhostCells"
          :key="cell.id"
          class="batch-ghost-seat"
          :class="{ conflict: cell.conflict }"
          :style="{ left: `${cell.left}%`, top: `${cell.top}%` }"
        />
        <template v-if="tableGroupPreview">
          <span
            class="table-group-ghost-table"
            :style="{
              left: `${tableGroupPreview.table.left}%`,
              top: `${tableGroupPreview.table.top}%`,
              width: `${tableGroupPreview.table.width}%`,
              height: `${tableGroupPreview.table.height}%`,
            }"
          />
          <span
            v-for="seat in tableGroupPreview.seats"
            :key="seat.id"
            class="batch-ghost-seat"
            :class="{ conflict: seat.conflict }"
            :style="{ left: `${seat.left}%`, top: `${seat.top}%` }"
          />
        </template>
      </div>

      <button
        v-for="element in elements"
        :key="element.id"
        type="button"
        class="layout-element"
        :class="[
          `element-${element.type}`,
          {
            selected: isSelected('element', element.id),
            'is-vertical': element.height > element.width,
          },
        ]"
        :style="{
          left: `${element.x * 100}%`,
          top: `${element.y * 100}%`,
          width: `${element.width * 100}%`,
          height: `${element.height * 100}%`,
          transform: `translate(-50%, -50%) rotate(${element.rotation}deg)`,
        }"
        :aria-label="`${elementLabel(element)}，可拖动`"
        @pointerdown="handleElementPointerDown($event, element)"
        @click.stop="selectElement(element)"
      >
        <span v-if="element.type !== 'wall'" class="element-label">{{ elementLabel(element) }}</span>
      </button>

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
        :key="seat.clientId"
        type="button"
        class="layout-seat"
        :class="[
          `status-${seat.status}`,
          {
            selected: isSelected('seat', seat.clientId),
            restored: seat.pendingRestore,
            'in-aisle': aisleConflictIds.has(seat.clientId),
          },
        ]"
        :style="{
          left: `${seat.positionX * 100}%`,
          top: `${seat.positionY * 100}%`,
          '--seat-rotation': `${seatRotations.get(seat.clientId) ?? 0}deg`,
        }"
        :aria-label="`${seat.seatNo}，${staticSeatStatusLabels[seat.status]}${aisleConflictIds.has(seat.clientId) ? '，位于过道内' : ''}`"
        :title="
          aisleConflictIds.has(seat.clientId)
            ? '座位位于过道内'
            : seat.remark || staticSeatStatusLabels[seat.status]
        "
        @pointerdown="handleSeatPointerDown($event, seat)"
        @click.stop="selectSeat(seat)"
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
.canvas-viewport {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  background:
    radial-gradient(circle at 50% 38%, rgb(255 255 255 / 6%), transparent 55%),
    var(--canvas);
  scrollbar-color: var(--border-strong) transparent;
}

.layout-stage {
  position: relative;
  margin: 12px auto;
  overflow: hidden;
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  background-color: #f7f8f7;
  background-image:
    linear-gradient(rgb(28 52 61 / 8%) 1px, transparent 1px),
    linear-gradient(90deg, rgb(28 52 61 / 8%) 1px, transparent 1px),
    linear-gradient(rgb(28 52 61 / 3%) 1px, transparent 1px),
    linear-gradient(90deg, rgb(28 52 61 / 3%) 1px, transparent 1px);
  background-position: -1px -1px;
  background-size:
    64px 64px,
    64px 64px,
    16px 16px,
    16px 16px;
  box-shadow:
    0 1px 1px rgb(0 0 0 / 6%),
    0 24px 64px rgb(0 0 0 / 18%);
  cursor: default;
  touch-action: none;
}

.layout-stage::after {
  position: absolute;
  z-index: 0;
  inset: 18px;
  border: 1px dashed rgb(47 107 126 / 30%);
  border-radius: 10px;
  content: '';
  pointer-events: none;
}

.layout-stage:not(.is-select) {
  cursor: crosshair;
}

.layout-stage:not(.is-select) .layout-element,
.layout-stage:not(.is-select) .layout-seat {
  pointer-events: none;
}

.blueprint-origin {
  position: absolute;
  z-index: 1;
  top: 18px;
  left: 18px;
  width: 28px;
  height: 28px;
  border-top: 1px solid rgb(47 107 126 / 60%);
  border-left: 1px solid rgb(47 107 126 / 60%);
  pointer-events: none;
}

.blueprint-origin span {
  position: absolute;
  background: rgb(47 107 126 / 35%);
}

.blueprint-origin span:first-child {
  top: 7px;
  left: 0;
  width: 10px;
  height: 1px;
}

.blueprint-origin span:last-child {
  top: 0;
  left: 7px;
  width: 1px;
  height: 10px;
}

.room-boundary {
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

.layout-element {
  position: absolute;
  z-index: 3;
  display: grid;
  min-width: 10px;
  min-height: 10px;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: grab;
  transform-origin: center;
}

.drawing-preview {
  z-index: 2;
  overflow: visible;
  opacity: 0.72;
  pointer-events: none;
}

.drawing-preview.element-batch,
.drawing-preview.element-table-group {
  border: 2px dashed var(--accent);
  border-radius: 10px;
  background: color-mix(in srgb, var(--accent-50) 72%, transparent);
}

.batch-preview-label {
  position: absolute;
  top: -32px;
  left: 50%;
  display: grid;
  min-width: max-content;
  place-items: center;
  gap: 1px;
  padding: 5px 8px;
  border-radius: 7px;
  color: white;
  background: var(--accent);
  font-size: 10px;
  font-weight: 700;
  line-height: 1.1;
  transform: translateX(-50%);
}

.batch-preview-label small {
  font-size: 8px;
  font-weight: 500;
  opacity: 0.82;
}

.batch-ghost-seat {
  position: absolute;
  width: 13px;
  height: 14px;
  border: 1.5px solid color-mix(in srgb, var(--accent) 70%, #28464f);
  border-radius: 4px 4px 3px 3px;
  background: rgb(255 255 255 / 78%);
  transform: translate(-50%, -50%) rotate(var(--seat-rotation, 0deg));
}

.batch-ghost-seat.conflict {
  border-color: var(--status-bad);
  background: var(--status-bad-tint);
}

.table-group-ghost-table {
  position: absolute;
  border: 2px solid #9b7b56;
  border-radius: 7px;
  background: #fbf6ed;
  transform: translate(-50%, -50%);
}

.layout-element:active {
  cursor: grabbing;
}

.layout-element::before {
  position: absolute;
  inset: -7px;
  content: '';
}

.layout-element.selected {
  z-index: 4;
  outline: 2px solid var(--accent);
  outline-offset: 5px;
}

.element-wall {
  border-radius: 2px;
  background: #6f7477;
  box-shadow: inset 0 1px rgb(255 255 255 / 25%);
}

.element-window {
  overflow: hidden;
  border: 1.5px solid #5d7f8c;
  border-radius: 3px;
  color: #315b6a;
  background:
    repeating-linear-gradient(
      90deg,
      rgb(111 169 190 / 34%) 0 7px,
      transparent 7px 12px
    ),
    #edf7fa;
}

.element-door {
  overflow: visible;
  border-top: 2px solid #8a5d45;
  border-left: 2px solid #8a5d45;
  border-radius: 5px 0 0;
  color: #6c4632;
  background: transparent;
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

.element-board {
  overflow: visible;
  border: 3px solid #6e7774;
  border-radius: 3px;
  color: #415d4e;
  background: #eef5f0;
  box-shadow: 0 3px 8px rgb(0 0 0 / 12%);
}

.element-service {
  overflow: visible;
  border: 2px solid #8a6f4d;
  border-radius: 8px;
  color: #654b2e;
  background:
    linear-gradient(180deg, #faf6ee 0 68%, #e4d6bf 68% 100%);
  box-shadow: 0 3px 8px rgb(0 0 0 / 10%);
}

.element-table {
  overflow: visible;
  border: 2px solid #9b7b56;
  border-radius: 12px;
  color: #674b2e;
  background:
    linear-gradient(180deg, #fbf6ed 0 70%, #e8dcc8 70% 100%);
  box-shadow:
    inset 0 0 0 4px rgb(255 255 255 / 42%),
    0 3px 9px rgb(0 0 0 / 12%);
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
  box-shadow: 0 3px 8px rgb(0 0 0 / 13%);
}

.element-label {
  border: 1px solid #7c8490;
  border-radius: 6px;
  color: #46505c;
  background: #ffffff;
  font-size: 9px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

.element-shelf .element-label {
  position: absolute;
  top: 50%;
  left: 50%;
  width: max-content;
  padding: 2px 4px;
  line-height: 1.35;
  opacity: 1;
  transform: translate(-50%, -50%);
}

.element-shelf.is-vertical .element-label {
  padding: 4px 2px;
  text-orientation: upright;
  writing-mode: vertical-rl;
}

.element-label {
  padding: 3px 5px;
  opacity: 0;
  transition: opacity 120ms ease;
}

.layout-element.element-zone .element-label,
.layout-element.element-aisle .element-label,
.layout-element:hover .element-label,
.layout-element:focus-visible .element-label,
.layout-element.selected .element-label {
  opacity: 1;
}

.element-wall .element-label {
  display: none;
}

.element-door .element-label,
.element-window .element-label {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  padding: 2px 5px;
  border-color: currentColor;
  background: color-mix(in srgb, #f7f8f7 92%, transparent);
  transform: translateX(-50%);
}

.element-zone .element-label {
  display: none;
}

.element-aisle .element-label {
  border-style: dashed;
  color: #505954;
  background: rgb(249 250 247 / 96%);
}

.zone-caption {
  position: absolute;
  z-index: 6;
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

.element-board .element-label,
.element-service .element-label,
.element-table .element-label,
.element-shelf .element-label {
  white-space: nowrap;
}

.layout-seat {
  --seat-fill: #edf0ee;
  --seat-border: #929e9b;
  --seat-back: #b8c1bf;
  position: absolute;
  z-index: 3;
  width: 36px;
  height: 42px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: grab;
  transform: translate(-50%, -50%) rotate(var(--seat-rotation, 0deg));
}

.layout-stage.is-compact .layout-seat {
  width: 32px;
  height: 38px;
}

.layout-stage.is-dense .layout-seat {
  width: 26px;
  height: 32px;
}

.layout-seat:active {
  cursor: grabbing;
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

.layout-stage.is-compact .seat-shape {
  width: 28px;
  height: 25px;
}

.layout-stage.is-dense .seat-shape {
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
  overflow: hidden;
  padding: 0 3px;
  border-radius: 5px;
  color: #566063;
  background: color-mix(in srgb, var(--seat-fill) 72%, white);
  font-size: 8.5px;
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  transform: translateX(-50%);
  transition:
    opacity 120ms ease,
    transform 120ms ease;
}

.layout-stage.is-compact .seat-label,
.layout-stage.is-dense .seat-label {
  opacity: 0;
  transform: translate(-50%, 4px);
}

.layout-stage.is-compact .layout-seat:hover .seat-label,
.layout-stage.is-compact .layout-seat:focus-visible .seat-label,
.layout-stage.is-compact .layout-seat.selected .seat-label,
.layout-stage.is-dense .layout-seat:hover .seat-label,
.layout-stage.is-dense .layout-seat:focus-visible .seat-label,
.layout-stage.is-dense .layout-seat.selected .seat-label,
.layout-stage.is-zoomed .seat-label {
  opacity: 1;
  transform: translateX(-50%);
}

.layout-seat:hover .seat-cushion,
.layout-seat:focus-visible .seat-cushion {
  stroke: var(--accent);
  stroke-width: 2.5;
}

.layout-seat.selected {
  z-index: 5;
}

.layout-seat.selected .seat-cushion,
.layout-seat.selected .seat-arm {
  stroke: var(--accent);
  stroke-width: 2.8;
}

.layout-seat.in-aisle .seat-label {
  color: var(--status-bad);
  background: var(--status-bad-tint);
}

.layout-seat.in-aisle .seat-cushion {
  stroke: var(--status-bad);
  stroke-width: 2.5;
  stroke-dasharray: 4 2;
}

.layout-seat.restored .seat-label::after {
  position: absolute;
  top: -5px;
  right: -5px;
  width: 8px;
  height: 8px;
  border: 2px solid white;
  border-radius: 50%;
  background: var(--status-ok);
  content: '';
}

.layout-seat.status-available {
  --seat-fill: #edf0ee;
  --seat-border: #929e9b;
  --seat-back: #b8c1bf;
}

.layout-seat.status-maintenance {
  --seat-fill: #f3e9d5;
  --seat-border: #bd9761;
  --seat-back: #7b5c34;
  color: #704d1e;
}

.layout-seat.status-disabled {
  --seat-fill: #f2dedc;
  --seat-border: #c98680;
  --seat-back: #89514d;
  color: #74352f;
}

@media (max-width: 900px) {
  .layout-stage {
    margin: 8px auto;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .layout-seat:hover:not(:active) {
    transform: translate(-50%, calc(-50% - 1px)) rotate(var(--seat-rotation, 0deg));
  }
}
</style>
