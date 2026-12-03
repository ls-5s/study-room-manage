<script setup lang="ts">
import {
  Aim,
  ArrowLeft,
  Check,
  CopyDocument,
  Delete,
  Expand,
  Fold,
  FullScreen,
  Grid,
  RefreshLeft,
  RefreshRight,
  ZoomIn,
  ZoomOut,
} from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { onBeforeRouteLeave, RouterLink, useRoute } from 'vue-router'
import { getAdminStudyRoom, getGrandLibraryTemplate, saveRoomLayout } from '../../api/admin-room'
import LayoutToolIcon from '../../components/study-room/LayoutToolIcon.vue'
import RoomLayoutCanvas from '../../components/study-room/RoomLayoutCanvas.vue'
import LayoutSeatBatchDialog from '../../components/study-room/LayoutSeatBatchDialog.vue'
import SeatTableGroupDialog from '../../components/study-room/SeatTableGroupDialog.vue'
import type {
  AdminStudyRoomDetail,
  LayoutDraftSeat,
  LayoutElementInput,
  LayoutElementType,
  LayoutSeatInput,
  Seat,
  SeatBatchPlacement,
  SeatStaticStatus,
  TableGroupPlacement,
} from '../../types/study-room'
import {
  clampSeatPosition,
  generateSeatGridInBounds,
  generateTableGroupInBounds,
  isSeatInsideAisle,
  nextSeatNumber,
} from '../../utils/study-room-layout'
import { roomStatusLabels, roomStatusTagType, staticSeatStatusLabels } from '../../utils/study-room'
import { RequestError } from '../../utils/request'

type ToolMode = 'select' | 'seat' | 'batch' | 'table-group' | LayoutElementType
type SelectedItem = { kind: 'seat' | 'element'; id: string } | null

interface EditorSnapshot {
  seats: LayoutDraftSeat[]
  elements: LayoutElementInput[]
  restoreIds: string[]
}

const elementNames: Record<LayoutElementType, string> = {
  wall: '墙体',
  door: '门',
  window: '窗',
  label: '文字标识',
  aisle: '过道',
  zone: '分区区域',
  board: '白板 / 黑板',
  service: '服务台',
  table: '阅览桌',
  shelf: '书架',
}

const route = useRoute()
const roomId = computed(() => String(route.params.id))
const room = shallowRef<AdminStudyRoomDetail | null>(null)
const seats = shallowRef<LayoutDraftSeat[]>([])
const elements = shallowRef<LayoutElementInput[]>([])
const archivedSeats = shallowRef<Seat[]>([])
const restoreIds = shallowRef<string[]>([])
const selected = shallowRef<SelectedItem>(null)
const mode = ref<ToolMode>('select')
const inspectorTab = ref<'properties' | 'archive'>('properties')
const inspectorOpen = ref(window.innerWidth > 900)
const batchDialogOpen = ref(false)
const tableGroupDialogOpen = ref(false)
const batchConfig = shallowRef<SeatBatchPlacement>({ rows: 4, columns: 6, prefix: 'S' })
const tableGroupConfig = shallowRef<TableGroupPlacement>({
  orientation: 'horizontal',
  seatsPerSide: 3,
  prefix: 'T',
})
const zoom = ref(1)
const loading = shallowRef(true)
const saving = shallowRef(false)
const loadingTemplate = shallowRef(false)
const canApplyTemplate = computed(() =>
  seats.value.length === 0 && elements.value.length === 0 && archivedSeats.value.length === 0,
)
const canRefreshLibraryTemplate = computed(() =>
  room.value?.name === '中央图书馆 · 500席综合阅览中心' &&
  room.value?.location === '中央图书馆 5F · 综合阅览层' &&
  seats.value.length === 500 && archivedSeats.value.length === 0,
)
const error = shallowRef('')
const dirty = shallowRef(false)
const undoStack = shallowRef<EditorSnapshot[]>([])
const redoStack = shallowRef<EditorSnapshot[]>([])
let temporarySequence = 0
let dragSnapshot: EditorSnapshot | null = null

const selectedSeat = computed(() =>
  selected.value?.kind === 'seat'
    ? (seats.value.find((seat) => seat.clientId === selected.value?.id) ?? null)
    : null,
)
const selectedElement = computed(() =>
  selected.value?.kind === 'element'
    ? (elements.value.find((element) => element.id === selected.value?.id) ?? null)
    : null,
)
const activeCount = computed(() => seats.value.length)
const availableCount = computed(
  () => seats.value.filter((seat) => seat.status === 'available').length,
)
const maintenanceCount = computed(
  () => seats.value.filter((seat) => seat.status === 'maintenance').length,
)
const disabledCount = computed(
  () => seats.value.filter((seat) => seat.status === 'disabled').length,
)
const canUndo = computed(() => undoStack.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)
const hasPendingRestore = computed(() => restoreIds.value.length > 0)
const aisleConflictCount = computed(
  () =>
    seats.value.filter((seat) =>
      isSeatInsideAisle({ x: seat.positionX, y: seat.positionY }, elements.value),
    ).length,
)
const selectedName = computed(() =>
  selectedSeat.value?.seatNo ?? (selectedElement.value ? elementNames[selectedElement.value.type] : ''),
)

function cloneSeats(source: readonly LayoutDraftSeat[]): LayoutDraftSeat[] {
  return source.map((seat) => ({ ...seat }))
}

function cloneElements(source: readonly LayoutElementInput[]): LayoutElementInput[] {
  return source.map((element) => ({ ...element }))
}

function snapshot(): EditorSnapshot {
  return {
    seats: cloneSeats(seats.value),
    elements: cloneElements(elements.value),
    restoreIds: [...restoreIds.value],
  }
}

function pushUndo(value: EditorSnapshot) {
  undoStack.value = [...undoStack.value.slice(-39), value]
  redoStack.value = []
  dirty.value = true
}

function rememberState() {
  pushUndo(snapshot())
}

function applySnapshot(value: EditorSnapshot) {
  seats.value = cloneSeats(value.seats)
  elements.value = cloneElements(value.elements)
  restoreIds.value = [...value.restoreIds]
  if (
    selected.value?.kind === 'seat' &&
    !seats.value.some((seat) => seat.clientId === selected.value?.id)
  ) {
    selected.value = null
  }
  if (
    selected.value?.kind === 'element' &&
    !elements.value.some((element) => element.id === selected.value?.id)
  ) {
    selected.value = null
  }
}

function undo() {
  const previous = undoStack.value.at(-1)
  if (!previous) return
  redoStack.value = [...redoStack.value, snapshot()]
  undoStack.value = undoStack.value.slice(0, -1)
  applySnapshot(previous)
  dirty.value = true
}

function redo() {
  const next = redoStack.value.at(-1)
  if (!next) return
  undoStack.value = [...undoStack.value, snapshot()]
  redoStack.value = redoStack.value.slice(0, -1)
  applySnapshot(next)
  dirty.value = true
}

function normalizeDraftSeat(seat: Seat): LayoutDraftSeat {
  return {
    id: seat.id,
    clientId: `seat-${seat.id}`,
    seatNo: seat.seatNo,
    positionX: seat.positionX,
    positionY: seat.positionY,
    status: seat.status,
    remark: seat.remark,
  }
}

function applyRoom(nextRoom: AdminStudyRoomDetail) {
  room.value = nextRoom
  seats.value = nextRoom.seats.filter((seat) => !seat.archivedAt).map(normalizeDraftSeat)
  elements.value = cloneElements(nextRoom.layoutElements)
  archivedSeats.value = nextRoom.seats.filter((seat) => Boolean(seat.archivedAt))
  restoreIds.value = []
  selected.value = null
  undoStack.value = []
  redoStack.value = []
  dirty.value = false
}

async function loadRoom() {
  loading.value = true
  error.value = ''
  try {
    applyRoom(await getAdminStudyRoom(roomId.value))
  } catch (cause) {
    room.value = null
    error.value = cause instanceof RequestError ? cause.message : '自习室布局加载失败'
  } finally {
    loading.value = false
  }
}

function selectSeat(seat: LayoutDraftSeat | null) {
  selected.value = seat ? { kind: 'seat', id: seat.clientId } : null
  if (seat) {
    inspectorTab.value = 'properties'
    inspectorOpen.value = true
  }
}

function selectElement(element: LayoutElementInput | null) {
  selected.value = element ? { kind: 'element', id: element.id } : null
  if (element) {
    inspectorTab.value = 'properties'
    inspectorOpen.value = true
  }
}

function addSeat(position: { x: number; y: number }) {
  if (seats.value.length >= 500) {
    ElMessage.warning('单个自习室最多保存 500 个座位')
    return
  }
  if (isSeatInsideAisle(position, elements.value)) {
    ElMessage.warning('过道区域不能放置座位')
    return
  }
  rememberState()
  const clientId = `new-${Date.now()}-${temporarySequence++}`
  const seat: LayoutDraftSeat = {
    clientId,
    seatNo: nextSeatNumber(
      seats.value.map((item) => item.seatNo),
      'S',
    ),
    positionX: position.x,
    positionY: position.y,
    status: 'available',
    remark: null,
  }
  seats.value = [...seats.value, seat]
  selected.value = { kind: 'seat', id: clientId }
  inspectorTab.value = 'properties'
  inspectorOpen.value = true
}

function configureBatch(config: SeatBatchPlacement) {
  batchConfig.value = config
  batchDialogOpen.value = false
  changeMode('batch')
}

async function applyLibraryTemplate() {
  if ((!canApplyTemplate.value && !canRefreshLibraryTemplate.value) || loadingTemplate.value) return
  loadingTemplate.value = true
  try {
    const template = await getGrandLibraryTemplate()
    if (!canApplyTemplate.value && !canRefreshLibraryTemplate.value) return
    const existing = new Map(seats.value.map(seat => [seat.seatNo, seat]))
    if (existing.size && template.seats.some(seat => !existing.has(seat.seatNo))) {
      ElMessage.warning('座位编号已调整，请保留当前布局并手动编辑')
      return
    }
    rememberState()
    const timestamp = Date.now()
    seats.value = template.seats.map((seat, index) => ({
      ...existing.get(seat.seatNo),
      seatNo: seat.seatNo,
      positionX: seat.positionX,
      positionY: seat.positionY,
      status: existing.get(seat.seatNo)?.status ?? seat.status,
      remark: existing.get(seat.seatNo)?.remark ?? seat.remark ?? null,
      clientId: existing.get(seat.seatNo)?.clientId ?? `new-${timestamp}-${index}`,
    }))
    elements.value = cloneElements(template.elements)
    selected.value = null
    changeMode('select')
    zoom.value = 1
    inspectorOpen.value = false
    ElMessage.success('已生成 500 席图书馆布局，可逐个编辑；点击保存布局后生效')
  } catch (cause) {
    ElMessage.error(cause instanceof RequestError ? cause.message : '图书馆示例加载失败')
  } finally {
    loadingTemplate.value = false
  }
}

function configureTableGroup(config: TableGroupPlacement) {
  tableGroupConfig.value = config
  tableGroupDialogOpen.value = false
  changeMode('table-group')
}

function addSeatBatch(area: {
  start: { x: number; y: number }
  end: { x: number; y: number }
}) {
  const generated = generateSeatGridInBounds(
    area.start,
    area.end,
    batchConfig.value,
    seats.value.map((seat) => seat.seatNo),
  )
  const conflicts = generated.filter((seat) =>
    isSeatInsideAisle({ x: seat.positionX, y: seat.positionY }, elements.value),
  )
  if (conflicts.length > 0) {
    ElMessage.warning(`有 ${conflicts.length} 个座位落入过道，请重新框选`)
    return
  }
  if (seats.value.length + generated.length > 500) {
    ElMessage.warning('单个自习室最多保存 500 个座位')
    return
  }
  rememberState()
  const timestamp = Date.now()
  const nextSeats = generated.map((seat, index) => ({
    ...seat,
    clientId: `new-${timestamp}-${temporarySequence++}-${index}`,
  }))
  seats.value = [...seats.value, ...nextSeats]
  selected.value = null
  ElMessage.success(`已批量生成 ${nextSeats.length} 个座位，可继续框选下一组`)
}

function addTableGroup(area: {
  start: { x: number; y: number }
  end: { x: number; y: number }
}) {
  if (elements.value.length >= 200) {
    ElMessage.warning('单个自习室最多保存 200 个平面元素')
    return
  }
  const generated = generateTableGroupInBounds(
    area.start,
    area.end,
    tableGroupConfig.value,
    seats.value.map((seat) => seat.seatNo),
    `table-${Date.now()}-${temporarySequence++}`,
  )
  const conflicts = generated.seats.filter((seat) =>
    isSeatInsideAisle({ x: seat.positionX, y: seat.positionY }, elements.value),
  )
  if (conflicts.length > 0) {
    ElMessage.warning(`有 ${conflicts.length} 个座位落入过道，请重新框选桌组`)
    return
  }
  if (seats.value.length + generated.seats.length > 500) {
    ElMessage.warning('单个自习室最多保存 500 个座位')
    return
  }
  rememberState()
  const timestamp = Date.now()
  const nextSeats = generated.seats.map((seat, index) => ({
    ...seat,
    clientId: `new-${timestamp}-${temporarySequence++}-${index}`,
  }))
  elements.value = [...elements.value, generated.table]
  seats.value = [...seats.value, ...nextSeats]
  selected.value = { kind: 'element', id: generated.table.id }
  inspectorTab.value = 'properties'
  inspectorOpen.value = true
  ElMessage.success(`已生成桌组：1 张桌子、${nextSeats.length} 个座位`)
}

function addElement(element: LayoutElementInput) {
  if (elements.value.length >= 200) {
    ElMessage.warning('单个自习室最多保存 200 个平面元素')
    return
  }
  rememberState()
  const nextElement = { ...element, id: `${element.type}-${Date.now()}-${temporarySequence++}` }
  elements.value = [...elements.value, nextElement]
  selected.value = { kind: 'element', id: nextElement.id }
  inspectorTab.value = 'properties'
  inspectorOpen.value = true
}

function beginDrag() {
  dragSnapshot = snapshot()
}

function moveSeat(payload: { id: string; position: { x: number; y: number } }) {
  const position = clampSeatPosition(payload.position)
  if (isSeatInsideAisle(position, elements.value)) return
  if (dragSnapshot) {
    pushUndo(dragSnapshot)
    dragSnapshot = null
  }
  seats.value = seats.value.map((seat) =>
    seat.clientId === payload.id
      ? { ...seat, positionX: position.x, positionY: position.y }
      : seat,
  )
}

function moveElement(payload: { id: string; position: { x: number; y: number } }) {
  if (dragSnapshot) {
    pushUndo(dragSnapshot)
    dragSnapshot = null
  }
  const position = clampSeatPosition(payload.position)
  elements.value = elements.value.map((element) =>
    element.id === payload.id ? { ...element, x: position.x, y: position.y } : element,
  )
}

function editStart() {
  rememberState()
}

function updateSeat<K extends keyof LayoutDraftSeat>(key: K, value: LayoutDraftSeat[K]) {
  if (!selectedSeat.value) return
  seats.value = seats.value.map((seat) =>
    seat.clientId === selectedSeat.value?.clientId ? { ...seat, [key]: value } : seat,
  )
  dirty.value = true
}

function updateSeatPosition(axis: 'positionX' | 'positionY', value: number | undefined) {
  if (value === undefined || !Number.isFinite(value) || !selectedSeat.value) return
  const bounded = clampSeatPosition({
    x: axis === 'positionX' ? value : selectedSeat.value.positionX,
    y: axis === 'positionY' ? value : selectedSeat.value.positionY,
  })
  if (isSeatInsideAisle(bounded, elements.value)) {
    ElMessage.warning('座位不能移入过道区域')
    return
  }
  updateSeat(axis, axis === 'positionX' ? bounded.x : bounded.y)
}

function updateElement<K extends keyof LayoutElementInput>(
  key: K,
  value: LayoutElementInput[K],
) {
  if (!selectedElement.value) return
  elements.value = elements.value.map((element) =>
    element.id === selectedElement.value?.id ? { ...element, [key]: value } : element,
  )
  dirty.value = true
}

function updateElementPosition(axis: 'x' | 'y', value: number | undefined) {
  if (value === undefined || !Number.isFinite(value) || !selectedElement.value) return
  const bounded = clampSeatPosition({
    x: axis === 'x' ? value : selectedElement.value.x,
    y: axis === 'y' ? value : selectedElement.value.y,
  })
  updateElement(axis, axis === 'x' ? bounded.x : bounded.y)
}

function updateElementBox(
  key: 'width' | 'height' | 'rotation',
  value: number | undefined,
) {
  if (value === undefined || !Number.isFinite(value)) return
  if (key === 'rotation') {
    updateElement(key, Math.max(-180, Math.min(180, value)))
  } else {
    updateElement(key, Math.max(0.004, Math.min(1, value)))
  }
}

function deleteSelected() {
  if (selectedSeat.value) {
    const target = selectedSeat.value
    if (target.pendingRestore && target.id) {
      restoreIds.value = restoreIds.value.filter((id) => id !== target.id)
      archivedSeats.value = [
        ...archivedSeats.value,
        room.value!.seats.find((seat) => seat.id === target.id)!,
      ]
      seats.value = seats.value.filter((seat) => seat.clientId !== target.clientId)
      selected.value = null
      dirty.value = true
      return
    }
    rememberState()
    seats.value = seats.value.filter((seat) => seat.clientId !== target.clientId)
    selected.value = null
    return
  }
  if (selectedElement.value) {
    rememberState()
    elements.value = elements.value.filter((item) => item.id !== selectedElement.value?.id)
    selected.value = null
  }
}

function duplicateSelected() {
  if (selectedSeat.value) {
    if (seats.value.length >= 500) {
      ElMessage.warning('单个自习室最多保存 500 个座位')
      return
    }
    const source = selectedSeat.value
    const position = clampSeatPosition({
      x: source.positionX + 0.025,
      y: source.positionY + 0.025,
    })
    if (isSeatInsideAisle(position, elements.value)) return
    rememberState()
    const clientId = `new-${Date.now()}-${temporarySequence++}`
    seats.value = [
      ...seats.value,
      {
        clientId,
        seatNo: nextSeatNumber(
          seats.value.map((seat) => seat.seatNo),
          'S',
        ),
        positionX: position.x,
        positionY: position.y,
        status: source.status,
        remark: source.remark ?? null,
      },
    ]
    selected.value = { kind: 'seat', id: clientId }
    return
  }
  if (selectedElement.value) {
    if (elements.value.length >= 200) {
      ElMessage.warning('单个自习室最多保存 200 个平面元素')
      return
    }
    const source = selectedElement.value
    rememberState()
    const position = clampSeatPosition({ x: source.x + 0.025, y: source.y + 0.025 })
    const duplicate = {
      ...source,
      id: `${source.type}-${Date.now()}-${temporarySequence++}`,
      x: position.x,
      y: position.y,
    }
    elements.value = [...elements.value, duplicate]
    selected.value = { kind: 'element', id: duplicate.id }
  }
}

function nudgeSelected(deltaX: number, deltaY: number) {
  if (selectedSeat.value) {
    const position = clampSeatPosition({
      x: selectedSeat.value.positionX + deltaX,
      y: selectedSeat.value.positionY + deltaY,
    })
    if (isSeatInsideAisle(position, elements.value)) {
      ElMessage.warning('座位不能移入过道区域')
      return
    }
    rememberState()
    seats.value = seats.value.map((seat) =>
      seat.clientId === selectedSeat.value?.clientId
        ? { ...seat, positionX: position.x, positionY: position.y }
        : seat,
    )
  } else if (selectedElement.value) {
    const position = clampSeatPosition({
      x: selectedElement.value.x + deltaX,
      y: selectedElement.value.y + deltaY,
    })
    rememberState()
    elements.value = elements.value.map((element) =>
      element.id === selectedElement.value?.id
        ? { ...element, x: position.x, y: position.y }
        : element,
    )
  }
}

function restoreArchived(seat: Seat) {
  if (restoreIds.value.includes(seat.id)) return
  if (seats.value.length >= 500) {
    ElMessage.warning('单个自习室最多保存 500 个座位')
    return
  }
  if (isSeatInsideAisle({ x: seat.positionX, y: seat.positionY }, elements.value)) {
    ElMessage.warning('该座位原始位置位于过道内，请先调整过道区域')
    return
  }
  rememberState()
  restoreIds.value = [...restoreIds.value, seat.id]
  archivedSeats.value = archivedSeats.value.filter((item) => item.id !== seat.id)
  const restored: LayoutDraftSeat = {
    ...normalizeDraftSeat(seat),
    status: 'available',
    pendingRestore: true,
  }
  seats.value = [...seats.value, restored]
  selected.value = { kind: 'seat', id: restored.clientId }
  inspectorTab.value = 'properties'
}

function changeMode(nextMode: ToolMode) {
  mode.value = nextMode
  if (nextMode !== 'select') selected.value = null
}

function zoomBy(delta: number) {
  zoom.value = Math.round(Math.min(10, Math.max(0.5, zoom.value + delta)) * 10) / 10
}

async function saveLayout() {
  const currentRoom = room.value
  if (!currentRoom || saving.value) return
  const invalidMaintenance = seats.value.find(
    (seat) => seat.status === 'maintenance' && !seat.remark?.trim(),
  )
  if (invalidMaintenance) {
    selected.value = { kind: 'seat', id: invalidMaintenance.clientId }
    inspectorTab.value = 'properties'
    ElMessage.warning('维修座位需要填写说明')
    return
  }
  const aisleConflict = seats.value.find((seat) =>
    isSeatInsideAisle({ x: seat.positionX, y: seat.positionY }, elements.value),
  )
  if (aisleConflict) {
    selected.value = { kind: 'seat', id: aisleConflict.clientId }
    inspectorTab.value = 'properties'
    inspectorOpen.value = true
    ElMessage.warning(`座位 ${aisleConflict.seatNo} 位于过道内，请先调整位置`)
    return
  }
  const currentPersistedIds = new Set(
    seats.value.filter((seat) => seat.id).map((seat) => seat.id!),
  )
  const removeIds = currentRoom.seats
    .filter((seat) => !seat.archivedAt && !currentPersistedIds.has(seat.id))
    .map((seat) => seat.id)
  const upserts: LayoutSeatInput[] = seats.value
    .filter((seat) => !seat.pendingRestore)
    .map((seat) => ({
      ...(seat.id ? { id: seat.id } : {}),
      seatNo: seat.seatNo.trim(),
      positionX: seat.positionX,
      positionY: seat.positionY,
      status: seat.status,
      remark: seat.remark?.trim() || null,
    }))

  saving.value = true
  try {
    const result = await saveRoomLayout(roomId.value, {
      version: currentRoom.layoutVersion,
      upserts,
      removeIds,
      restoreIds: restoreIds.value,
      elements: elements.value,
    })
    applyRoom(result.room)
    ElMessage.success('平面布局已保存')
  } catch (cause) {
    ElMessage.error(cause instanceof RequestError ? cause.message : '平面布局保存失败')
  } finally {
    saving.value = false
  }
}

function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  const editing =
    target?.matches('input, textarea, select, [contenteditable="true"]') ?? false
  const command = event.ctrlKey || event.metaKey
  if (command && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if (command && event.key.toLowerCase() === 'y') {
    event.preventDefault()
    redo()
    return
  }
  if (!editing && (event.key === '+' || event.key === '=')) {
    event.preventDefault()
    zoomBy(0.1)
    return
  }
  if (!editing && event.key === '-') {
    event.preventDefault()
    zoomBy(-0.1)
    return
  }
  if (!editing && event.key === '0') {
    event.preventDefault()
    zoom.value = 1
    return
  }
  if (!editing && event.key === 'Escape') {
    event.preventDefault()
    changeMode('select')
    return
  }
  if (editing || !selected.value) return
  if (command && event.key.toLowerCase() === 'd') {
    event.preventDefault()
    duplicateSelected()
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteSelected()
    return
  }
  const step = event.shiftKey ? 0.02 : 0.005
  const deltas: Partial<Record<string, [number, number]>> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }
  const delta = deltas[event.key]
  if (delta) {
    event.preventDefault()
    nudgeSelected(delta[0], delta[1])
  }
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
  event.returnValue = ''
}

onBeforeRouteLeave(async () => {
  if (!dirty.value) return true
  try {
    await ElMessageBox.confirm('当前平面布局还有未保存修改，确定离开吗？', '未保存修改', {
      type: 'warning',
      confirmButtonText: '离开',
      cancelButtonText: '继续编辑',
    })
    return true
  } catch {
    return false
  }
})

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', beforeUnload)
  void loadRoom()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', beforeUnload)
})

watch(
  () => mode.value,
  () => {
    if (mode.value !== 'select') selected.value = null
  },
)
</script>

<template>
  <section class="layout-workspace" aria-labelledby="layout-title">
    <header class="layout-header">
      <div class="layout-heading">
        <RouterLink class="back-link" to="/admin/study-rooms">
          <el-icon><ArrowLeft /></el-icon>
          返回
        </RouterLink>
        <div class="heading-copy">
          <h1 id="layout-title">{{ room?.name || '平面布局' }}</h1>
          <p v-if="room">
            {{ room.location }}
            <el-tag :type="roomStatusTagType(room.status)" size="small" effect="plain">
              {{ roomStatusLabels[room.status] }}
            </el-tag>
          </p>
        </div>
      </div>
      <div class="header-actions">
        <el-button
          v-if="canApplyTemplate || canRefreshLibraryTemplate"
          :loading="loadingTemplate"
          @click="applyLibraryTemplate"
        >
          {{ canApplyTemplate ? '500席图书馆示例' : '更新图书馆示例布局' }}
        </el-button>
        <span class="save-state" :class="{ dirty }">
          <i aria-hidden="true" />
          {{ saving ? '正在保存' : dirty ? '有未保存修改' : '已保存' }}
        </span>
        <el-button
          type="primary"
          :icon="Check"
          :loading="saving"
          :disabled="!dirty"
          @click="saveLayout"
        >
          保存布局
        </el-button>
        <el-button
          :icon="inspectorOpen ? Fold : Expand"
          :aria-label="inspectorOpen ? '收起属性栏' : '展开属性栏'"
          :title="inspectorOpen ? '收起属性栏' : '展开属性栏'"
          :aria-expanded="inspectorOpen"
          aria-controls="layout-inspector"
          @click="inspectorOpen = !inspectorOpen"
        />
      </div>
    </header>

    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon>
      <template #default>
        <el-button link type="primary" @click="loadRoom">重新加载</el-button>
      </template>
    </el-alert>

    <div v-loading="loading" class="editor-shell">
      <template v-if="room">
        <div class="editor-toolbar" aria-label="平面编辑工具">
          <div class="tool-group compact">
            <button
              type="button"
              class="icon-tool"
              :disabled="!canUndo"
              title="撤销 Ctrl+Z"
              aria-label="撤销"
              @click="undo"
            >
              <el-icon><RefreshLeft /></el-icon>
            </button>
            <button
              type="button"
              class="icon-tool"
              :disabled="!canRedo"
              title="重做 Ctrl+Y"
              aria-label="重做"
              @click="redo"
            >
              <el-icon><RefreshRight /></el-icon>
            </button>
            <button
              type="button"
              class="icon-tool"
              :disabled="!selected"
              title="复制 Ctrl+D"
              aria-label="复制"
              @click="duplicateSelected"
            >
              <el-icon><CopyDocument /></el-icon>
            </button>
            <button
              type="button"
              class="icon-tool danger"
              :disabled="!selected"
              title="删除 Delete"
              aria-label="删除"
              @click="deleteSelected"
            >
              <el-icon><Delete /></el-icon>
            </button>
          </div>
          <div class="tool-divider" />
          <div class="tool-group compact">
            <button
              type="button"
              class="icon-tool"
              aria-label="适应页面"
              title="适应页面 (0)"
              @click="zoom = 1"
            >
              <el-icon><FullScreen /></el-icon>
            </button>
            <button
              type="button"
              class="icon-tool zoom-action"
              aria-label="缩小画布"
              title="缩小画布 (-)"
              @click="zoomBy(-0.1)"
            >
              <el-icon><ZoomOut /></el-icon>
              <span>缩小</span>
            </button>
            <button
              type="button"
              class="zoom-value"
              title="恢复 100% 缩放"
              @click="zoom = 1"
            >
              {{ Math.round(zoom * 100) }}%
            </button>
            <button
              type="button"
              class="icon-tool zoom-action"
              aria-label="放大画布"
              title="放大画布 (+)"
              @click="zoomBy(0.1)"
            >
              <el-icon><ZoomIn /></el-icon>
              <span>放大</span>
            </button>
          </div>
          <p class="toolbar-hint">
            {{
              mode === 'select'
                ? '拖动物件定位，右侧精确调整'
                : mode === 'seat'
                  ? '在画布空位点击添加座位'
                  : mode === 'batch'
                    ? `拖拽区域批量生成 ${batchConfig.rows} × ${batchConfig.columns} 个座位`
                    : mode === 'table-group'
                      ? `拖拽放置${tableGroupConfig.orientation === 'horizontal' ? '横向' : '纵向'}桌组，每侧 ${tableGroupConfig.seatsPerSide} 座`
                      : `在画布上拖拽绘制${elementNames[mode]}`
            }}
          </p>
        </div>

        <div class="editor-body" :class="{ 'inspector-collapsed': !inspectorOpen }">
          <nav class="tool-rail" aria-label="平面绘制工具">
            <button
              type="button"
              class="tool-button tool-select"
              :class="{ active: mode === 'select' }"
              :aria-pressed="mode === 'select'"
              title="选择或拖动物件"
              @click="changeMode('select')"
            >
              <el-icon><Aim /></el-icon>
              <span>选择</span>
            </button>
            <button
              type="button"
              class="tool-button tool-seat"
              :class="{ active: mode === 'seat' }"
              :aria-pressed="mode === 'seat'"
              title="点击画布添加座位"
              @click="changeMode('seat')"
            >
              <LayoutToolIcon type="seat" />
              <span>座位</span>
            </button>
            <button
              type="button"
              class="tool-button tool-batch"
              :class="{ active: mode === 'batch' }"
              :aria-pressed="mode === 'batch'"
              title="设置行列后框选区域批量生成座位"
              @click="batchDialogOpen = true"
            >
              <el-icon><Grid /></el-icon>
              <span>批量</span>
            </button>
            <button
              type="button"
              class="tool-button tool-table-group"
              :class="{ active: mode === 'table-group' }"
              :aria-pressed="mode === 'table-group'"
              title="框选生成阅览桌和两侧座位"
              @click="tableGroupDialogOpen = true"
            >
              <LayoutToolIcon type="table-group" />
              <span>桌组</span>
            </button>
            <p class="tool-section-label">家具</p>
            <button
              type="button"
              class="tool-button tool-table"
              :class="{ active: mode === 'table' }"
              :aria-pressed="mode === 'table'"
              title="拖拽添加阅览桌或书桌"
              @click="changeMode('table')"
            >
              <LayoutToolIcon type="table" />
              <span>阅览桌</span>
            </button>
            <button
              type="button"
              class="tool-button tool-shelf"
              :class="{ active: mode === 'shelf' }"
              :aria-pressed="mode === 'shelf'"
              title="拖拽添加书架或书柜"
              @click="changeMode('shelf')"
            >
              <LayoutToolIcon type="shelf" />
              <span>书架</span>
            </button>
            <p class="tool-section-label">建筑</p>
            <button
              type="button"
              class="tool-button tool-wall"
              :class="{ active: mode === 'wall' }"
              :aria-pressed="mode === 'wall'"
              title="按住并拖拽绘制墙体"
              @click="changeMode('wall')"
            >
              <LayoutToolIcon type="wall" />
              <span>墙体</span>
            </button>
            <button
              type="button"
              class="tool-button tool-door"
              :class="{ active: mode === 'door' }"
              :aria-pressed="mode === 'door'"
              title="按住并拖拽绘制门"
              @click="changeMode('door')"
            >
              <LayoutToolIcon type="door" />
              <span>门</span>
            </button>
            <button
              type="button"
              class="tool-button tool-window"
              :class="{ active: mode === 'window' }"
              :aria-pressed="mode === 'window'"
              title="按住并拖拽绘制窗"
              @click="changeMode('window')"
            >
              <LayoutToolIcon type="window" />
              <span>窗</span>
            </button>
            <button
              type="button"
              class="tool-button tool-board"
              :class="{ active: mode === 'board' }"
              :aria-pressed="mode === 'board'"
              title="按住并拖拽绘制白板或黑板"
              @click="changeMode('board')"
            >
              <LayoutToolIcon type="board" />
              <span>白板</span>
            </button>
            <p class="tool-section-label">分区</p>
            <button
              type="button"
              class="tool-button tool-aisle"
              :class="{ active: mode === 'aisle' }"
              :aria-pressed="mode === 'aisle'"
              title="拖拽规划不可放座的过道"
              @click="changeMode('aisle')"
            >
              <LayoutToolIcon type="aisle" />
              <span>过道</span>
            </button>
            <button
              type="button"
              class="tool-button tool-zone"
              :class="{ active: mode === 'zone' }"
              :aria-pressed="mode === 'zone'"
              title="拖拽创建沉浸区、讨论区等分区"
              @click="changeMode('zone')"
            >
              <LayoutToolIcon type="zone" />
              <span>区域</span>
            </button>
            <p class="tool-section-label">辅助</p>
            <button
              type="button"
              class="tool-button tool-service"
              :class="{ active: mode === 'service' }"
              :aria-pressed="mode === 'service'"
              title="拖拽添加前台或服务台"
              @click="changeMode('service')"
            >
              <LayoutToolIcon type="service" />
              <span>服务台</span>
            </button>
            <button
              type="button"
              class="tool-button tool-label"
              :class="{ active: mode === 'label' }"
              :aria-pressed="mode === 'label'"
              title="拖拽添加文字标识"
              @click="changeMode('label')"
            >
              <LayoutToolIcon type="label" />
              <span>文字</span>
            </button>
          </nav>
          <main class="canvas-area">
            <RoomLayoutCanvas
              :seats="seats"
              :elements="elements"
              :selected="selected"
              :mode="mode"
              :zoom="zoom"
              :batch-config="batchConfig"
              :table-group-config="tableGroupConfig"
              @select-seat="selectSeat"
              @select-element="selectElement"
              @add-seat="addSeat"
              @add-element="addElement"
              @batch-area="addSeatBatch"
              @table-group-area="addTableGroup"
              @drag-start="beginDrag"
              @move-seat="moveSeat"
              @move-element="moveElement"
              @zoom-delta="zoomBy"
            />
            <footer class="canvas-status" aria-label="平面统计">
              <span><strong>{{ activeCount }}</strong> 座位</span>
              <span class="available"><i />可用 {{ availableCount }}</span>
              <span class="maintenance"><i />维修 {{ maintenanceCount }}</span>
              <span class="disabled"><i />停用 {{ disabledCount }}</span>
              <span>{{ elements.length }} 个平面元素</span>
              <span v-if="aisleConflictCount" class="aisle-warning">
                {{ aisleConflictCount }} 个座位位于过道内
              </span>
              <span v-if="hasPendingRestore">待恢复 {{ restoreIds.length }}</span>
            </footer>
          </main>

          <aside
            id="layout-inspector"
            class="inspector"
            aria-label="布局属性"
            :inert="!inspectorOpen"
          >
            <div class="inspector-tabs">
              <button
                type="button"
                :class="{ active: inspectorTab === 'properties' }"
                @click="inspectorTab = 'properties'"
              >
                属性
              </button>
              <button
                type="button"
                :class="{ active: inspectorTab === 'archive' }"
                @click="inspectorTab = 'archive'"
              >
                已归档 {{ archivedSeats.length }}
              </button>
            </div>

            <template v-if="inspectorTab === 'properties'">
              <div v-if="selectedSeat" class="inspector-content">
                <div class="selected-heading">
                  <span class="seat-preview" :class="`status-${selectedSeat.status}`" />
                  <div>
                    <strong>{{ selectedName }}</strong>
                    <small>座位 · {{ staticSeatStatusLabels[selectedSeat.status] }}</small>
                  </div>
                </div>
                <div class="field-group">
                  <label for="seat-number">座位编号</label>
                  <el-input
                    id="seat-number"
                    :model-value="selectedSeat.seatNo"
                    maxlength="32"
                    @focus="editStart"
                    @update:model-value="updateSeat('seatNo', $event)"
                  />
                </div>
                <div class="position-fields">
                  <div class="field-group">
                    <label for="seat-x">横向位置 %</label>
                    <el-input-number
                      id="seat-x"
                      :model-value="Math.round(selectedSeat.positionX * 1000) / 10"
                      :min="2"
                      :max="98"
                      :step="0.5"
                      :precision="1"
                      controls-position="right"
                      @focus="editStart"
                      @update:model-value="updateSeatPosition('positionX', Number($event) / 100)"
                    />
                  </div>
                  <div class="field-group">
                    <label for="seat-y">纵向位置 %</label>
                    <el-input-number
                      id="seat-y"
                      :model-value="Math.round(selectedSeat.positionY * 1000) / 10"
                      :min="2"
                      :max="98"
                      :step="0.5"
                      :precision="1"
                      controls-position="right"
                      @focus="editStart"
                      @update:model-value="updateSeatPosition('positionY', Number($event) / 100)"
                    />
                  </div>
                </div>
                <div class="field-group">
                  <label for="seat-status">静态状态</label>
                  <select
                    id="seat-status"
                    :value="selectedSeat.status"
                    class="native-select"
                    @focus="editStart"
                    @change="updateSeat('status', ($event.target as HTMLSelectElement).value as SeatStaticStatus)"
                  >
                    <option value="available">可用</option>
                    <option value="maintenance">维修</option>
                    <option value="disabled">停用</option>
                  </select>
                </div>
                <div class="field-group">
                  <label for="seat-remark">备注</label>
                  <el-input
                    id="seat-remark"
                    :model-value="selectedSeat.remark ?? ''"
                    type="textarea"
                    :rows="3"
                    maxlength="255"
                    show-word-limit
                    :placeholder="selectedSeat.status === 'maintenance' ? '维修座位必填' : '可选'"
                    @focus="editStart"
                    @update:model-value="updateSeat('remark', $event || null)"
                  />
                </div>
                <div class="inspector-actions">
                  <el-button :icon="CopyDocument" @click="duplicateSelected">复制</el-button>
                  <el-button type="danger" plain :icon="Delete" @click="deleteSelected">
                    移除
                  </el-button>
                </div>
                <p v-if="selectedSeat.pendingRestore" class="restore-note">
                  该座位将在保存后恢复并重新进入可预约状态。
                </p>
              </div>

              <div v-else-if="selectedElement" class="inspector-content">
                <div class="selected-heading">
                  <span class="element-preview" :class="`element-${selectedElement.type}`" />
                  <div>
                    <strong>{{ selectedName }}</strong>
                    <small>平面元素</small>
                  </div>
                </div>
                <div class="position-fields">
                  <div class="field-group">
                    <label for="element-x">横向位置 %</label>
                    <el-input-number
                      id="element-x"
                      :model-value="Math.round(selectedElement.x * 1000) / 10"
                      :min="2"
                      :max="98"
                      :step="0.5"
                      :precision="1"
                      controls-position="right"
                      @focus="editStart"
                      @update:model-value="updateElementPosition('x', Number($event) / 100)"
                    />
                  </div>
                  <div class="field-group">
                    <label for="element-y">纵向位置 %</label>
                    <el-input-number
                      id="element-y"
                      :model-value="Math.round(selectedElement.y * 1000) / 10"
                      :min="2"
                      :max="98"
                      :step="0.5"
                      :precision="1"
                      controls-position="right"
                      @focus="editStart"
                      @update:model-value="updateElementPosition('y', Number($event) / 100)"
                    />
                  </div>
                </div>
                <div class="position-fields">
                  <div class="field-group">
                    <label for="element-width">宽度 %</label>
                    <el-input-number
                      id="element-width"
                      :model-value="Math.round(selectedElement.width * 1000) / 10"
                      :min="0.4"
                      :max="100"
                      :step="0.5"
                      :precision="1"
                      controls-position="right"
                      @focus="editStart"
                      @update:model-value="updateElementBox('width', Number($event) / 100)"
                    />
                  </div>
                  <div class="field-group">
                    <label for="element-height">厚度 %</label>
                    <el-input-number
                      id="element-height"
                      :model-value="Math.round(selectedElement.height * 1000) / 10"
                      :min="0.4"
                      :max="100"
                      :step="0.5"
                      :precision="1"
                      controls-position="right"
                      @focus="editStart"
                      @update:model-value="updateElementBox('height', Number($event) / 100)"
                    />
                  </div>
                </div>
                <div class="field-group">
                  <label for="element-rotation">旋转角度</label>
                  <el-input-number
                    id="element-rotation"
                    :model-value="selectedElement.rotation"
                    :min="-180"
                    :max="180"
                    :step="15"
                    controls-position="right"
                    @focus="editStart"
                    @update:model-value="updateElementBox('rotation', Number($event))"
                  />
                  <div class="rotation-presets">
                    <button type="button" @click="updateElement('rotation', 0)">0°</button>
                    <button type="button" @click="updateElement('rotation', 45)">45°</button>
                    <button type="button" @click="updateElement('rotation', 90)">90°</button>
                  </div>
                </div>
                <div class="field-group">
                  <label for="element-label">显示文字</label>
                  <el-input
                    id="element-label"
                    :model-value="selectedElement.label ?? ''"
                    maxlength="40"
                    show-word-limit
                    placeholder="例如：入口、讲台、服务台"
                    @focus="editStart"
                    @update:model-value="updateElement('label', $event || null)"
                  />
                </div>
                <div class="inspector-actions">
                  <el-button :icon="CopyDocument" @click="duplicateSelected">复制</el-button>
                  <el-button type="danger" plain :icon="Delete" @click="deleteSelected">
                    删除
                  </el-button>
                </div>
              </div>

              <div v-else class="inspector-empty">
                <el-icon><Aim /></el-icon>
                <h2>选择一个对象</h2>
                <p>点击画布中的座位、墙体、门窗或文字，可以编辑位置和尺寸。</p>
                <dl>
                  <div><dt>拖动</dt><dd>自由移动</dd></div>
                  <div><dt>方向键</dt><dd>微调 0.5%</dd></div>
                  <div><dt>Shift + 方向键</dt><dd>移动 2%</dd></div>
                  <div><dt>Delete</dt><dd>删除选中对象</dd></div>
                </dl>
              </div>
            </template>

            <template v-else>
              <div v-if="archivedSeats.length" class="archive-list">
                <p>已归档座位不再出现在学生端网格中，历史预约和反馈仍会保留。</p>
                <article v-for="seat in archivedSeats" :key="seat.id" class="archive-row">
                  <div>
                    <strong>{{ seat.seatNo }}</strong>
                    <small>{{ seat.remark || '已归档' }}</small>
                  </div>
                  <el-button size="small" @click="restoreArchived(seat)">恢复</el-button>
                </article>
              </div>
              <div v-else class="inspector-empty compact">
                <el-icon><Check /></el-icon>
                <h2>暂无归档座位</h2>
                <p>已有历史记录的座位被移除后会保存在这里。</p>
              </div>
            </template>
          </aside>
        </div>
      </template>
    </div>
    <LayoutSeatBatchDialog v-model="batchDialogOpen" @apply="configureBatch" />
    <SeatTableGroupDialog v-model="tableGroupDialogOpen" @apply="configureTableGroup" />
  </section>
</template>

<style scoped>
.layout-workspace {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  color: var(--text);
  background: var(--canvas);
}

.layout-header {
  display: flex;
  flex-shrink: 0;
  min-height: 72px;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-glass);
  backdrop-filter: blur(24px) saturate(118%);
}

.layout-heading,
.header-actions,
.tool-group,
.selected-heading,
.rotation-presets {
  display: flex;
  align-items: center;
}

.layout-heading {
  min-width: 0;
  max-width: 100%;
  gap: 18px;
}

.back-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
  text-decoration: none;
}

.back-link:hover {
  color: var(--accent);
}

.heading-copy {
  min-width: 0;
  max-width: 100%;
}

.heading-copy h1 {
  margin: 0;
  overflow: hidden;
  font-size: 1.35rem;
  font-weight: 600;
  letter-spacing: -0.025em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.heading-copy p {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.header-actions {
  gap: 12px;
  flex-shrink: 0;
}

.save-state {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.save-state i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--status-ok);
}

.save-state.dirty i {
  background: var(--status-warn);
}

.editor-shell {
  display: grid;
  flex: 1;
  min-height: 0;
  grid-template-rows: 50px minmax(0, 1fr);
}

.editor-toolbar {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
  padding: 7px 16px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface) 86%, transparent);
}

.tool-group {
  gap: 4px;
  flex-shrink: 0;
}

.tool-group.compact {
  gap: 3px;
}

.tool-button,
.icon-tool,
.zoom-value {
  height: 34px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
}

.tool-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  padding: 0 9px;
  font-size: 0.76rem;
  font-weight: 500;
  white-space: nowrap;
}

.icon-tool {
  display: grid;
  width: 34px;
  padding: 0;
  place-items: center;
  font-size: 16px;
}

.tool-button:hover:not(:disabled),
.icon-tool:hover:not(:disabled),
.zoom-value:hover {
  border-color: var(--border);
  color: var(--text);
  background: var(--surface-raised);
}

.tool-button.active {
  border-color: var(--border-strong);
  color: var(--text);
  background: var(--surface-raised);
  box-shadow: 0 1px 2px rgb(0 0 0 / 5%);
}

.tool-button.active :deep(.layout-tool-icon) {
  color: var(--accent);
}

.tool-rail {
  display: flex;
  min-height: 0;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 12px 7px;
  overflow-y: auto;
  border-right: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface) 94%, transparent);
}

.tool-rail .tool-button {
  width: 68px;
  min-height: 58px;
  flex-direction: column;
  justify-content: center;
  gap: 5px;
  padding: 6px 4px;
  border-color: transparent;
  border-radius: 10px;
  font-size: 0.68rem;
  color: var(--tool-color, var(--text-secondary));
}

.tool-section-label {
  width: 100%;
  margin: 5px 0 0;
  color: var(--text-muted);
  font-size: 0.61rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  line-height: 1;
  text-align: center;
}

.tool-section-label:first-of-type {
  margin-top: 2px;
}

.tool-rail .tool-button span {
  color: var(--text-secondary);
}

.tool-rail .tool-button:hover:not(:disabled) {
  border-color: var(--border);
  background: color-mix(in srgb, var(--tool-tint, var(--surface-raised)) 48%, var(--surface-raised));
}

.tool-rail .tool-button.active {
  border-color: color-mix(in srgb, var(--tool-color, var(--accent)) 42%, transparent);
  color: var(--tool-color, var(--accent));
  background: color-mix(in srgb, var(--tool-tint, var(--accent-50)) 70%, var(--surface-raised));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--tool-color, var(--accent)) 15%, transparent);
}

.tool-rail .tool-button.active span {
  color: var(--text);
  font-weight: 600;
}

.tool-rail :deep(.layout-tool-icon) {
  width: 32px;
  height: 32px;
  flex-basis: 32px;
  padding: 5px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--tool-color, var(--accent)) 11%, transparent);
}

.tool-rail .tool-select .el-icon {
  display: grid;
  width: 32px;
  height: 32px;
  place-items: center;
  border-radius: 8px;
  background: color-mix(in srgb, var(--tool-color) 11%, transparent);
  font-size: 20px;
}

.tool-select {
  --tool-color: #477f93;
  --tool-tint: var(--accent-50);
}

.tool-seat {
  --tool-color: #8b6847;
  --tool-tint: #f5eee6;
}

.tool-wall {
  --tool-color: #555f64;
  --tool-tint: #eef0f0;
}

.tool-door {
  --tool-color: #9d5e3e;
  --tool-tint: #fbefe8;
}

.tool-window {
  --tool-color: #397f99;
  --tool-tint: #eaf6fa;
}

.tool-label {
  --tool-color: #51637a;
  --tool-tint: #edf1f6;
}

.tool-aisle {
  --tool-color: #7b7667;
  --tool-tint: #f4f2eb;
}

.tool-zone {
  --tool-color: #5b7666;
  --tool-tint: #edf5ef;
}

.tool-board {
  --tool-color: #476d5b;
  --tool-tint: #eaf3ee;
}

.tool-service {
  --tool-color: #7c6547;
  --tool-tint: #f6f0e7;
}

.tool-table {
  --tool-color: #987248;
  --tool-tint: #f8f1e7;
}

.tool-table-group {
  --tool-color: #84603c;
  --tool-tint: #f7ede1;
}

.tool-shelf {
  --tool-color: #70553d;
  --tool-tint: #f4ede3;
}

.icon-tool.danger:not(:disabled):hover {
  color: var(--status-bad);
}

.tool-button:disabled,
.icon-tool:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.zoom-value {
  min-width: 56px;
  padding: 0 8px;
  color: var(--text-muted);
  font-size: 0.72rem;
  font-variant-numeric: tabular-nums;
}

.zoom-action {
  width: auto;
  min-width: 58px;
  grid-auto-flow: column;
  gap: 5px;
  padding: 0 8px;
  font-size: 0.7rem;
}

.zoom-action span {
  white-space: nowrap;
}

.tool-divider {
  width: 1px;
  height: 24px;
  background: var(--border);
}

.toolbar-hint {
  min-width: 0;
  margin: 0 0 0 auto;
  overflow: hidden;
  color: var(--text-muted);
  font-size: 0.72rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-body {
  display: grid;
  min-height: 0;
  grid-template-columns: 76px minmax(0, 1fr) 300px;
  transition: grid-template-columns 240ms var(--ease-out);
}

.editor-body.inspector-collapsed {
  grid-template-columns: 76px minmax(0, 1fr) 0;
}

.canvas-area {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.canvas-area :deep(.canvas-viewport) {
  height: calc(100% - 38px);
}

.canvas-status {
  position: absolute;
  z-index: 5;
  right: 20px;
  bottom: 11px;
  left: 20px;
  display: flex;
  align-items: center;
  gap: 15px;
  max-width: max-content;
  height: 34px;
  padding: 0 14px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  color: var(--text-muted);
  background: var(--surface-glass);
  box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
  backdrop-filter: blur(18px);
  font-size: 0.72rem;
}

.canvas-status strong {
  color: var(--text);
  font-weight: 600;
}

.canvas-status span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  white-space: nowrap;
}

.canvas-status i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}

.canvas-status .available i {
  background: var(--status-ok);
}

.canvas-status .maintenance i {
  background: #b99051;
}

.canvas-status .disabled i {
  background: var(--status-bad);
}

.canvas-status .aisle-warning {
  color: var(--status-bad);
  font-weight: 600;
}

.inspector {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border-left: 1px solid var(--border);
  background: color-mix(in srgb, var(--surface) 90%, transparent);
}

.editor-body.inspector-collapsed .inspector {
  border-left: 0;
  opacity: 0;
  pointer-events: none;
}

.inspector-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  padding: 10px 12px 0;
  border-bottom: 1px solid var(--border);
}

.inspector-tabs button {
  position: relative;
  height: 40px;
  border: 0;
  color: var(--text-muted);
  background: transparent;
  font-size: 0.78rem;
  cursor: pointer;
}

.inspector-tabs button.active {
  color: var(--text);
  font-weight: 600;
}

.inspector-tabs button.active::after {
  position: absolute;
  right: 18px;
  bottom: -1px;
  left: 18px;
  height: 2px;
  border-radius: 999px;
  background: var(--accent);
  content: '';
}

.inspector-content,
.archive-list {
  min-height: 0;
  flex: 1;
  padding: 20px;
  overflow: auto;
}

.selected-heading {
  gap: 12px;
  margin-bottom: 20px;
}

.seat-preview,
.element-preview {
  width: 34px;
  height: 26px;
  border: 1.5px solid #c8ccca;
  border-radius: 9px;
  background: #e9eae9;
  box-shadow: inset 0 0 0 3px #f4f4f3;
}

.seat-preview.status-maintenance {
  border-color: #bd9761;
  background: #f3e9d5;
}

.seat-preview.status-disabled {
  border-color: #c98680;
  background: #f2dedc;
}

.element-preview.element-wall {
  height: 10px;
  border-color: #6f7477;
  background: #6f7477;
}

.element-preview.element-door {
  border-color: #8a5d45;
  background: #fff8f1;
}

.element-preview.element-window {
  border-color: #5d7f8c;
  background: #edf7fa;
}

.element-preview.element-label {
  border-color: #7c8490;
  background: white;
}

.element-preview.element-aisle,
.element-preview.element-zone {
  border-style: dashed;
  border-color: #7b827c;
  background: #f3f4ef;
}

.element-preview.element-board {
  border-color: #476d5b;
  background: #e9f3ed;
}

.element-preview.element-service {
  border-color: #7c6547;
  background: #f6f0e7;
}

.element-preview.element-table {
  border-color: #9b7b56;
  background: #fbf6ed;
}

.element-preview.element-shelf {
  border-color: #715d48;
  background: repeating-linear-gradient(90deg, #e8d7bf 0 8px, #d8c2a3 8px 10px);
}

.selected-heading div {
  display: grid;
  gap: 3px;
}

.selected-heading strong {
  font-size: 0.94rem;
}

.selected-heading small {
  color: var(--text-muted);
  font-size: 0.72rem;
}

.field-group {
  display: grid;
  gap: 7px;
  margin-bottom: 16px;
}

.field-group label {
  color: var(--text-secondary);
  font-size: 0.75rem;
  font-weight: 500;
}

.position-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.position-fields :deep(.el-input-number) {
  width: 100%;
}

.native-select {
  width: 100%;
  height: 32px;
  padding: 0 34px 0 11px;
  border: 1px solid var(--control-border);
  border-radius: var(--el-border-radius-base);
  color: var(--text);
  background: var(--surface-raised);
}

.rotation-presets {
  gap: 5px;
}

.rotation-presets button {
  min-width: 38px;
  height: 25px;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text-muted);
  background: var(--surface-raised);
  font-size: 0.68rem;
  cursor: pointer;
}

.rotation-presets button:hover {
  color: var(--text);
  border-color: var(--border-strong);
}

.inspector-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 4px;
}

.restore-note {
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 8px;
  color: var(--status-ok);
  background: var(--status-ok-tint);
  font-size: 0.72rem;
  line-height: 1.6;
}

.inspector-empty {
  display: grid;
  flex: 1;
  place-content: center;
  padding: 28px;
  color: var(--text-muted);
  text-align: center;
}

.inspector-empty > .el-icon {
  margin-bottom: 14px;
  color: var(--accent);
  font-size: 30px;
}

.inspector-empty h2 {
  margin: 0;
  color: var(--text);
  font-size: 1.1rem;
  font-weight: 600;
}

.inspector-empty p {
  max-width: 460px;
  margin: 9px 0 20px;
  color: var(--text-muted);
  font-size: 0.82rem;
  line-height: 1.7;
}

.inspector-empty dl {
  display: grid;
  gap: 8px;
  width: 100%;
  margin: 8px 0 0;
  text-align: left;
}

.inspector-empty dl div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.inspector-empty dt {
  color: var(--text-secondary);
  font-size: 0.72rem;
}

.inspector-empty dd {
  margin: 0;
  font-size: 0.72rem;
}

.archive-list > p {
  margin: 0 0 16px;
  color: var(--text-muted);
  font-size: 0.75rem;
  line-height: 1.65;
}

.archive-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}

.archive-row div {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.archive-row strong {
  font-size: 0.82rem;
}

.archive-row small {
  overflow: hidden;
  color: var(--text-muted);
  font-size: 0.7rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1180px) {
  .editor-toolbar {
    overflow-x: auto;
  }

  .toolbar-hint {
    display: none;
  }
}

@media (max-width: 900px) {
  .editor-shell {
    grid-template-rows: 60px minmax(0, 1fr);
  }

  .editor-toolbar .icon-tool,
  .editor-toolbar .zoom-value {
    min-width: 44px;
    height: 44px;
  }

  .layout-header {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
    padding: 12px 16px;
  }

  .header-actions {
    width: 100%;
  }

  .save-state {
    margin-right: auto;
  }

  .editor-body {
    grid-template-columns: 76px minmax(0, 1fr);
    grid-template-rows: minmax(420px, 62vh) auto;
    overflow: auto;
  }

  .editor-body.inspector-collapsed {
    grid-template-columns: 76px minmax(0, 1fr);
  }

  .tool-rail {
    grid-row: 1;
    grid-column: 1;
    gap: 6px;
    padding: 8px 5px;
    overflow-x: hidden;
    overflow-y: auto;
    border-right: 1px solid var(--border);
    border-bottom: 0;
  }

  .tool-rail .tool-button {
    width: 64px;
    min-height: 60px;
    flex-shrink: 0;
  }

  .canvas-area {
    grid-row: 1;
    grid-column: 2;
    min-height: 420px;
  }

  .inspector {
    grid-row: 2;
    grid-column: 1 / -1;
    min-height: 420px;
    border-top: 1px solid var(--border);
    border-left: 0;
  }

  .editor-body.inspector-collapsed .inspector {
    display: none;
  }
}

@media (max-width: 600px) {
  .layout-heading {
    align-items: flex-start;
    flex-direction: column;
    gap: 8px;
  }

  .header-actions {
    flex-wrap: wrap;
  }

  .save-state {
    width: 100%;
  }

  .tool-divider {
    display: none;
  }

  .editor-toolbar {
    padding-inline: 10px;
  }

  .canvas-status {
    right: 10px;
    left: 10px;
    gap: 10px;
    overflow-x: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tool-button,
  .icon-tool,
  .zoom-value {
    transition: none;
  }
}
</style>
