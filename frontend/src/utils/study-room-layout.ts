import type {
  LayoutElementInput,
  LayoutElementType,
  SeatDensity,
  TableGroupPlacement,
} from '../types/study-room'

export interface SeatPosition {
  x: number
  y: number
}

export interface LayoutRectangle {
  left: number
  top: number
  width: number
  height: number
}

export interface SeatGridOptions {
  rows: number
  columns: number
  rowGap: number
  columnGap: number
  prefix: string
}

export interface GeneratedSeat {
  seatNo: string
  positionX: number
  positionY: number
  status: 'available'
  remark: null
}

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.round(Math.min(3, Math.max(0.5, value)) * 10) / 10
}

export function seatDensity(count: number): SeatDensity {
  if (count > 80) return 'dense'
  if (count > 40) return 'compact'
  return 'regular'
}

export function seatCapacityScale(count: number): number {
  return count > 200 ? Math.max(0.6, (200 / count) ** 0.6) : 1
}

export function zoomAroundPoint(
  currentZoom: number,
  delta: number,
  pointer: SeatPosition,
): { zoom: number; anchor: SeatPosition } {
  return {
    zoom: clampZoom(currentZoom + delta),
    anchor: clampSeatPosition(pointer),
  }
}

function roundPosition(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value))
}

export function clampSeatPosition(
  position: SeatPosition,
  minimum = 0.02,
  maximum = 0.98,
): SeatPosition {
  return {
    x: roundPosition(clamp(position.x, minimum, maximum)),
    y: roundPosition(clamp(position.y, minimum, maximum)),
  }
}

export function pointerToSeatPosition(
  rectangle: LayoutRectangle,
  pointer: { clientX: number; clientY: number },
): SeatPosition {
  if (rectangle.width <= 0 || rectangle.height <= 0) return { x: 0.5, y: 0.5 }
  const raw = {
    x: (pointer.clientX - rectangle.left) / rectangle.width,
    y: (pointer.clientY - rectangle.top) / rectangle.height,
  }
  return clampSeatPosition({
    x: Math.round(raw.x / 0.005) * 0.005,
    y: Math.round(raw.y / 0.005) * 0.005,
  })
}

export function nextSeatNumber(seatNumbers: readonly string[], prefix = 'S'): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const expression = new RegExp(`^${escaped}-(\\d+)$`, 'i')
  let maximum = 0
  for (const seatNumber of seatNumbers) {
    const match = expression.exec(seatNumber.trim())
    if (match) maximum = Math.max(maximum, Number(match[1]))
  }
  return `${prefix}-${String(maximum + 1).padStart(2, '0')}`
}

export function generateSeatGrid(
  origin: SeatPosition,
  options: SeatGridOptions,
  existingNumbers: readonly string[],
): GeneratedSeat[] {
  const firstNumber = Number(nextSeatNumber(existingNumbers, options.prefix).slice(options.prefix.length + 1))
  const seats = []
  for (let row = 0; row < options.rows; row += 1) {
    for (let column = 0; column < options.columns; column += 1) {
      const position = clampSeatPosition({
        x: origin.x + column * options.columnGap,
        y: origin.y + row * options.rowGap,
      })
      seats.push({
        seatNo: `${options.prefix}-${String(firstNumber + seats.length).padStart(2, '0')}`,
        positionX: position.x,
        positionY: position.y,
        status: 'available' as const,
        remark: null,
      })
    }
  }
  return seats
}

export function generateSeatGridInBounds(
  first: SeatPosition,
  second: SeatPosition,
  options: Pick<SeatGridOptions, 'rows' | 'columns' | 'prefix'>,
  existingNumbers: readonly string[],
) {
  const left = Math.min(first.x, second.x)
  const right = Math.max(first.x, second.x)
  const top = Math.min(first.y, second.y)
  const bottom = Math.max(first.y, second.y)
  return generateSeatGrid(
    { x: left, y: top },
    {
      ...options,
      columnGap: options.columns > 1 ? (right - left) / (options.columns - 1) : 0,
      rowGap: options.rows > 1 ? (bottom - top) / (options.rows - 1) : 0,
    },
    existingNumbers,
  )
}

export function generateTableGroupInBounds(
  first: SeatPosition,
  second: SeatPosition,
  options: TableGroupPlacement,
  existingNumbers: readonly string[],
  tableId: string,
): { table: LayoutElementInput; seats: GeneratedSeat[] } {
  const left = Math.min(first.x, second.x)
  const right = Math.max(first.x, second.x)
  const top = Math.min(first.y, second.y)
  const bottom = Math.max(first.y, second.y)
  const width = Math.max(0.004, right - left)
  const height = Math.max(0.004, bottom - top)
  const center = { x: (left + right) / 2, y: (top + bottom) / 2 }
  const seatsPerSide = Math.max(1, Math.min(6, Math.round(options.seatsPerSide)))
  const horizontal = options.orientation === 'horizontal'
  const tableWidth = horizontal
    ? Math.max(0.04, width * 0.72)
    : Math.max(0.035, Math.min(0.075, width * 0.38))
  const tableHeight = horizontal
    ? Math.max(0.025, Math.min(0.07, height * 0.2))
    : Math.max(0.04, height * 0.72)
  const seatOffset = horizontal
    ? Math.max(0.024, Math.min(0.042, (height - tableHeight) / 2 - 0.006))
    : Math.max(0.024, Math.min(0.04, (width - tableWidth) / 2 - 0.006))
  const firstNumber = Number(
    nextSeatNumber(existingNumbers, options.prefix).slice(options.prefix.length + 1),
  )
  const seats: GeneratedSeat[] = []
  const sides = horizontal
    ? [
        { x: 0, y: -seatOffset },
        { x: 0, y: seatOffset },
      ]
    : [
        { x: -seatOffset, y: 0 },
        { x: seatOffset, y: 0 },
      ]

  for (const side of sides) {
    for (let index = 0; index < seatsPerSide; index += 1) {
      const spread =
        seatsPerSide === 1
          ? 0
          : ((index + 0.5) / seatsPerSide - 0.5) * (horizontal ? tableWidth : tableHeight)
      const position = clampSeatPosition({
        x: center.x + side.x + (horizontal ? spread : 0),
        y: center.y + side.y + (horizontal ? 0 : spread),
      })
      seats.push({
        seatNo: `${options.prefix}-${String(firstNumber + seats.length).padStart(2, '0')}`,
        positionX: position.x,
        positionY: position.y,
        status: 'available',
        remark: null,
      })
    }
  }

  return {
    table: {
      id: tableId,
      type: 'table',
      x: roundPosition(center.x),
      y: roundPosition(center.y),
      width: roundPosition(tableWidth),
      height: roundPosition(tableHeight),
      rotation: 0,
      label: null,
    },
    seats,
  }
}


export function createLayoutElement(
  type: LayoutElementType,
  position: SeatPosition,
  id: string,
): LayoutElementInput {
  const definitions: Record<
    LayoutElementType,
    Pick<LayoutElementInput, 'width' | 'height' | 'label'>
  > = {
    wall: { width: 0.18, height: 0.012, label: null },
    door: { width: 0.05, height: 0.028, label: '门' },
    window: { width: 0.12, height: 0.02, label: '窗' },
    label: { width: 0.08, height: 0.032, label: '文字' },
    aisle: { width: 0.28, height: 0.1, label: '过道' },
    zone: { width: 0.3, height: 0.24, label: '区域' },
    board: { width: 0.18, height: 0.035, label: '白板' },
    service: { width: 0.16, height: 0.07, label: '服务台' },
    table: { width: 0.2, height: 0.08, label: '阅览桌' },
    shelf: { width: 0.16, height: 0.05, label: '书架' },
  }
  const clamped = clampSeatPosition(position)
  return {
    id,
    type,
    x: clamped.x,
    y: clamped.y,
    ...definitions[type],
    rotation: 0,
  }
}

export function createLayoutElementFromDrag(
  type: LayoutElementType,
  start: SeatPosition,
  end: SeatPosition,
  id: string,
  roomAspectRatio = 1.6,
): LayoutElementInput {
  const rectangleTools = new Set<LayoutElementType>([
    'aisle',
    'zone',
    'board',
    'service',
    'table',
    'shelf',
  ])
  if (rectangleTools.has(type)) {
    const width = Math.abs(end.x - start.x)
    const height = Math.abs(end.y - start.y)
    if (Math.max(width, height) < 0.012) return createLayoutElement(type, end, id)
    return {
      ...createLayoutElement(
        type,
        { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
        id,
      ),
      width: roundPosition(Math.max(0.004, width)),
      height: roundPosition(Math.max(0.004, height)),
      rotation: 0,
    }
  }
  const deltaX = end.x - start.x
  const deltaY = (end.y - start.y) * roomAspectRatio
  const distance = Math.hypot(deltaX, deltaY)
  if (distance < 0.012) return createLayoutElement(type, end, id)
  const base = createLayoutElement(type, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }, id)
  const angle = (Math.atan2(deltaY, deltaX) * 180) / Math.PI
  return {
    ...base,
    x: roundPosition((start.x + end.x) / 2),
    y: roundPosition((start.y + end.y) / 2),
    width: roundPosition(Math.max(0.004, distance)),
    rotation: Math.round(angle / 15) * 15,
  }
}

function elementContainsPoint(
  element: LayoutElementInput,
  point: SeatPosition,
  margin = 0.008,
  roomAspectRatio = 1.6,
): boolean {
  const deltaX = (point.x - element.x) * roomAspectRatio
  const deltaY = point.y - element.y
  const radians = (-element.rotation * Math.PI) / 180
  const localX = deltaX * Math.cos(radians) - deltaY * Math.sin(radians)
  const localY = deltaX * Math.sin(radians) + deltaY * Math.cos(radians)
  return (
    Math.abs(localX) <= (element.width * roomAspectRatio) / 2 + margin &&
    Math.abs(localY) <= element.height / 2 + margin
  )
}

export function isSeatInsideAisle(
  position: SeatPosition,
  elements: readonly LayoutElementInput[],
): boolean {
  return elements.some(
    (element) => element.type === 'aisle' && elementContainsPoint(element, position),
  )
}

export function seatRotationForLayout(
  position: SeatPosition,
  elements: readonly LayoutElementInput[],
): number {
  let nearest: LayoutElementInput | null = null
  let nearestDistance = Number.POSITIVE_INFINITY
  let localX = 0
  let localY = 0
  for (const element of elements) {
    if (element.type !== 'table') continue
    const dx = (position.x - element.x) * 1.6
    const dy = position.y - element.y
    const angle = element.rotation * Math.PI / 180
    const x = dx * Math.cos(angle) + dy * Math.sin(angle)
    const y = -dx * Math.sin(angle) + dy * Math.cos(angle)
    // Edge distance keeps seats at a long counter attached to that counter,
    // even when another desk's center happens to be closer.
    const distance = Math.hypot(
      Math.max(0, Math.abs(x) - element.width * 0.8),
      Math.max(0, Math.abs(y) - element.height / 2),
    )
    if (distance > 0.07) continue
    if (distance < nearestDistance) {
      nearest = element
      nearestDistance = distance
      localX = x
      localY = y
    }
  }
  if (!nearest) return 0
  if (nearest.height <= nearest.width * 1.6) return nearest.rotation + (localY < 0 ? 0 : 180)
  return nearest.rotation + (localX < 0 ? -90 : 90)
}
