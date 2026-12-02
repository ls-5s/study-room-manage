import type { LayoutElementInput } from '../types/study-room'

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

function fitInside(
  label: PlanLabel,
  length: number,
  thickness: number,
  size: Size,
  obstacles: Rectangle[],
) {
  const angle = (label.rotation * Math.PI) / 180
  const along = Math.max(0, (length - label.width - 4) / 2)
  const across = Math.max(0, (thickness - label.height) / 2)
  for (const shift of [0, 0.5, -0.5, 1, -1]) {
    for (const offset of [0, across, -across]) {
      const candidate = {
        ...label,
        x: label.x + shift * along * Math.cos(angle) - offset * Math.sin(angle),
        y: label.y + shift * along * Math.sin(angle) + offset * Math.cos(angle),
      }
      const rectangle = labelBounds(candidate)
      if (
        rectangle.x >= 2 &&
        rectangle.y >= 2 &&
        rectangle.x + rectangle.width <= size.width - 2 &&
        rectangle.y + rectangle.height <= size.height - 2 &&
        obstacles.every((obstacle) => intersection(rectangle, obstacle) < 0.01)
      )
        return candidate
    }
  }
  return null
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
): PlanLabel[] {
  if (size.width < 20 || size.height < 20) return []
  const { seatScale, fontSize, labelHeight } = planDisplayMetrics(size.width)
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
  // Place furniture names first, then captions around architectural objects and zones.
  for (const element of [...elements].sort(
    (a, b) => Number(insideTypes.has(b.type)) - Number(insideTypes.has(a.type)),
  )) {
    const text = layoutElementName(element)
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
      label.width = Math.max(12, Math.min(label.width, available - 8))
      const thickness = vertical ? element.width * size.width : element.height * size.height
      const placement = fitInside(
        label,
        available,
        thickness,
        size,
        obstacles.filter((obstacle) => obstacle !== bodies.get(element.id)),
      )
      if (placement) Object.assign(label, placement)
      else {
        label.anchor = { x: label.x, y: label.y }
        label.rotation = 0
        label.width = Math.min(textWidth(text, fontSize), size.width - 4)
        Object.assign(
          label,
          findSpace(bodies.get(element.id)!, label.width, labelHeight, size, obstacles),
        )
      }
    } else {
      let anchor = bodies.get(element.id)!
      if (element.type === 'zone' || element.type === 'aisle') {
        // Use the top border as the caption anchor, not the whole empty region.
        anchor = { ...anchor, height: 0 }
      }
      Object.assign(label, findSpace(anchor, label.width, labelHeight, size, obstacles))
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
