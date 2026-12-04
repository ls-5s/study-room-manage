import type { LayoutElementInput } from '../types/study-room'
import { seatCapacityScale } from './study-room-layout.ts'

const names: Record<LayoutElementInput['type'], string> = {
  wall: '墙体',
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

export function layoutElementName(element: LayoutElementInput): string {
  return element.label?.trim() || names[element.type]
}

export interface PlanLabelSeat {
  id: string
  seatNo: string
  positionX: number
  positionY: number
  rotation: number
  warning?: boolean
  restored?: boolean
}

interface Size {
  width: number
  height: number
}
interface Rectangle extends Size {
  x: number
  y: number
}
export interface PlanLabel {
  id: string
  type: LayoutElementInput['type'] | 'seat'
  text: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  fontSize?: number
  warning?: boolean
  restored?: boolean
  anchor?: { x: number; y: number }
}

const insideTypes = new Set(['table', 'service', 'board', 'shelf', 'label'])

export function planDisplayMetrics(width: number) {
  const fontSize = Math.max(6, Math.min(10, width / 77.5))
  return {
    seatScale: Math.max(0.25, Math.min(3, width / 960)),
    fontSize,
    labelHeight: fontSize + 4,
  }
}

function rotatedBounds(x: number, y: number, width: number, height: number, rotation: number) {
  const angle = (rotation * Math.PI) / 180
  const w = Math.abs(width * Math.cos(angle)) + Math.abs(height * Math.sin(angle))
  const h = Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle))
  return { x: x - w / 2, y: y - h / 2, width: w, height: h }
}

function intersection(a: Rectangle, b: Rectangle) {
  return (
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  )
}

function textWidth(text: string, fontSize: number) {
  // Conservative glyph widths, including padding and border.
  return Math.min(
    164,
    [...text].reduce(
      (width, char) => width + fontSize * (char.codePointAt(0)! > 255 ? 1 : 0.6),
      12,
    ),
  )
}

function labelBounds(label: PlanLabel): Rectangle {
  return rotatedBounds(label.x, label.y, label.width, label.height, label.rotation)
}

function findSpace(
  anchor: Rectangle,
  width: number,
  height: number,
  size: Size,
  obstacles: Rectangle[],
) {
  const candidates: Rectangle[] = []
  const centerX = anchor.x + anchor.width / 2
  const centerY = anchor.y + anchor.height / 2
  for (const gap of [4, 12, 24, 40, 64, 96]) {
    for (const shift of [0, -width / 2, width / 2]) {
      candidates.push(
        { x: centerX - width / 2 + shift, y: anchor.y - height - gap, width, height },
        { x: centerX - width / 2 + shift, y: anchor.y + anchor.height + gap, width, height },
        { x: anchor.x - width - gap, y: centerY - height / 2 + shift, width, height },
        { x: anchor.x + anchor.width + gap, y: centerY - height / 2 + shift, width, height },
      )
    }
  }
  let best = { x: 2, y: 2, width, height }
  let bestScore = Infinity
  for (const candidate of candidates) {
    candidate.x = Math.max(2, Math.min(size.width - width - 2, candidate.x))
    candidate.y = Math.max(2, Math.min(size.height - height - 2, candidate.y))
    const overlap = obstacles.reduce((sum, obstacle) => sum + intersection(candidate, obstacle), 0)
    const distance = Math.hypot(
      candidate.x + width / 2 - centerX,
      candidate.y + height / 2 - centerY,
    )
    const score = overlap * 1000 + distance
    if (score < bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return { x: best.x + width / 2, y: best.y + height / 2 }
}

/** Labels are calculated in displayed pixels, independently of the rotated hit targets. */
export function placePlanLabels(
  elements: LayoutElementInput[],
  seats: PlanLabelSeat[],
  size: Size,
  visibleSeatIds: string[],
  visibleElementIds: string[] = [],
): PlanLabel[] {
  if (size.width < 20 || size.height < 20) return []
  const { seatScale: baseSeatScale, fontSize, labelHeight } = planDisplayMetrics(size.width)
  const seatScale = baseSeatScale * seatCapacityScale(seats.length)
  const dense = seats.length > 80
  const compact = seats.length > 40
  const icon = dense
    ? { width: 24, height: 21, buttonHeight: 32 }
    : compact
      ? { width: 28, height: 25, buttonHeight: 38 }
      : { width: 32, height: 28, buttonHeight: 42 }
  const chairs = new Map(
    seats.map((seat) => {
      const angle = (seat.rotation * Math.PI) / 180
      const offset = ((icon.height - icon.buttonHeight) * seatScale) / 2
      return [
        seat.id,
        rotatedBounds(
          seat.positionX * size.width - offset * Math.sin(angle),
          seat.positionY * size.height + offset * Math.cos(angle),
          icon.width * seatScale,
          icon.height * seatScale,
          seat.rotation,
        ),
      ]
    }),
  )
  const bodies = new Map(
    elements.map((element) => [
      element.id,
      rotatedBounds(
        element.x * size.width,
        element.y * size.height,
        element.width * size.width,
        element.height * size.height,
        element.rotation,
      ),
    ]),
  )
  const obstacles = [
    ...chairs.values(),
    ...elements
      .filter((element) => !['zone', 'aisle'].includes(element.type))
      .map((element) => bodies.get(element.id)!),
  ]
  const labels: PlanLabel[] = []
  const priority = (type: LayoutElementInput['type']) =>
    insideTypes.has(type) ? 0 : type === 'zone' ? 1 : type === 'aisle' ? 3 : 2
  // Room titles own their doorway caption space; passages can move their names
  // along their own centerline, while staying attached to the same passage.
  for (const element of [...elements].sort(
    (a, b) => priority(a.type) - priority(b.type),
  )) {
    const text = layoutElementName(element)
    if (seats.length > 200 && !visibleElementIds.includes(element.id) && (
      element.type === 'wall' || (element.type === 'door' && ['门', '房门'].includes(text))
    )) continue
    const label: PlanLabel = {
      id: `element-${element.id}`,
      type: element.type,
      text,
      x: element.x * size.width,
      y: element.y * size.height,
      width: Math.min(textWidth(text, fontSize), size.width - 4),
      height: labelHeight,
      rotation: 0,
    }
    if (insideTypes.has(element.type)) {
      const vertical = element.height * size.height > element.width * size.width
      label.rotation = element.rotation + (vertical ? -90 : 0)
      const available = vertical ? element.height * size.height : element.width * size.width
      const thickness = vertical ? element.width * size.width : element.height * size.height
      // An object's name belongs to its surface, even in a crowded plan.
      label.width = Math.max(1, Math.min(label.width, available - 4))
      label.height = Math.max(1, Math.min(labelHeight, thickness - 2))
      label.fontSize = Math.max(1, Math.min(fontSize, label.height - 2))
    } else if (element.type === 'zone') {
      const bounds = bodies.get(element.id)!
      label.fontSize = Math.min(fontSize, size.width / 120)
      label.height = label.fontSize + 4
      label.width = Math.max(1, Math.min(textWidth(text, label.fontSize), bounds.width - 8))
      // Small enclosed rooms and shallow counter zones use the space directly
      // above their top edge. Large reading zones reserve an internal header.
      const above = bounds.height < size.height * 0.17
      label.y = bounds.y + (above ? -label.height / 2 - 3 : label.height / 2)
      label.y = Math.max(label.height / 2 + 2, label.y)
    } else if (element.type === 'aisle') {
      const vertical = element.height * size.height > element.width * size.width
      const length = vertical ? element.height * size.height : element.width * size.width
      const thickness = vertical ? element.width * size.width : element.height * size.height
      label.rotation = element.rotation + (vertical ? -90 : 0)
      label.width = Math.max(1, Math.min(label.width, length - 4))
      label.height = Math.max(1, Math.min(label.height, thickness - 2))
      label.fontSize = Math.max(1, Math.min(fontSize, label.height - 2))
      const travel = Math.max(0, length - label.width - 6)
      const angle = label.rotation * Math.PI / 180
      for (const shift of [0, -0.25, 0.25, -0.4, 0.4, -0.5, 0.5]) {
        const candidate = {
          ...label,
          x: element.x * size.width + shift * travel * Math.cos(angle),
          y: element.y * size.height + shift * travel * Math.sin(angle),
        }
        if (obstacles.every(obstacle => intersection(labelBounds(candidate), obstacle) < 0.01)) {
          Object.assign(label, candidate)
          break
        }
      }
    } else {
      const bounds = bodies.get(element.id)!
      if (element.type === 'window' && bounds.height > bounds.width) {
        label.rotation = -90
        label.width = Math.min(label.width, bounds.height)
        label.x = element.x > 0.5
          ? bounds.x + bounds.width + label.height / 2 + 3
          : bounds.x - label.height / 2 - 3
        label.x = Math.max(label.height / 2 + 2, Math.min(size.width - label.height / 2 - 2, label.x))
        label.y = Math.max(label.width / 2 + 2, Math.min(size.height - label.width / 2 - 2, label.y))
      } else {
        // Architectural captions stay adjacent to their own structure, never
        // migrate across chairs to an unrelated room looking for free space.
        label.y = element.type === 'window' && element.y > 0.5
          ? bounds.y + bounds.height + label.height / 2 + 3
          : bounds.y - label.height / 2 - 3
        label.x = Math.max(label.width / 2 + 2, Math.min(size.width - label.width / 2 - 2, label.x))
        label.y = Math.max(label.height / 2 + 2, Math.min(size.height - label.height / 2 - 2, label.y))
      }
    }
    labels.push(label)
    obstacles.push(labelBounds(label))
  }
  const visible = new Set(visibleSeatIds)
  for (const seat of seats) {
    if (!visible.has(seat.id)) continue
    const chair = chairs.get(seat.id)!
    const width = Math.min(textWidth(seat.seatNo, fontSize), size.width - 4)
    const label: PlanLabel = {
      id: `seat-${seat.id}`,
      type: 'seat',
      text: seat.seatNo,
      width,
      height: labelHeight,
      rotation: 0,
      ...findSpace(chair, width, labelHeight, size, obstacles),
      warning: seat.warning ?? false,
      restored: seat.restored ?? false,
      anchor: { x: chair.x + chair.width / 2, y: chair.y + chair.height / 2 },
    }
    labels.push(label)
    obstacles.push(labelBounds(label))
  }
  return labels
}
