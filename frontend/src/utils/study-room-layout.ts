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

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.round(Math.min(3, Math.max(0.5, value)) * 10) / 10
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
import type { LayoutElementInput, LayoutElementType } from '../types/study-room'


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
