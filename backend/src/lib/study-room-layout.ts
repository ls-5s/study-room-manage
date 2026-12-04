const MAX_GRID_SIZE = 50;

export interface LogicalSeatPosition {
  row: number;
  column: number;
}

export interface AllocatedSeatPosition extends LogicalSeatPosition {
  gridRows: number;
  gridColumns: number;
}

export type LayoutElementType =
  | 'wall'
  | 'door'
  | 'window'
  | 'label'
  | 'aisle'
  | 'zone'
  | 'board'
  | 'service'
  | 'table'
  | 'shelf';

export interface LayoutElementInput {
  id: string;
  type: LayoutElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  label?: string | null;
}

export function normalizeSeatPosition(value: number, field: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${field} 必须是 0 到 1 之间的数值`);
  }
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function seedSeatPosition(
  row: number,
  column: number,
  gridRows: number,
  gridColumns: number,
): { x: number; y: number } {
  return {
    x: normalizeSeatPosition((column - 0.5) / gridColumns, 'positionX'),
    y: normalizeSeatPosition((row - 0.5) / gridRows, 'positionY'),
  };
}

export function nextLogicalSeatPosition(
  occupied: readonly LogicalSeatPosition[],
  gridRows: number,
  gridColumns: number,
): AllocatedSeatPosition | null {
  const used = new Set(occupied.map((seat) => `${seat.row}:${seat.column}`));
  for (let row = 1; row <= MAX_GRID_SIZE; row += 1) {
    for (let column = 1; column <= MAX_GRID_SIZE; column += 1) {
      if (used.has(`${row}:${column}`)) continue;
      return {
        row,
        column,
        gridRows: Math.max(gridRows, row),
        gridColumns: Math.max(gridColumns, column),
      };
    }
  }
  return null;
}

export function normalizeLayoutElements(input: unknown): LayoutElementInput[] {
  if (!Array.isArray(input) || input.length > 200) {
    throw new Error('平面元素格式无效或超过 200 个');
  }
  const ids = new Set<string>();
  return input.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('平面元素格式无效');
    const value = item as Record<string, unknown>;
    const id = typeof value.id === 'string' ? value.id.trim() : '';
    if (id.length < 1 || id.length > 64 || ids.has(id)) {
      throw new Error('平面元素标识无效或重复');
    }
    ids.add(id);
    const type = value.type;
    if (
      ![
        'wall',
        'door',
        'window',
        'label',
        'aisle',
        'zone',
        'board',
        'service',
        'table',
        'shelf',
      ].includes(String(type))
    ) {
      throw new Error('平面元素类型无效');
    }
    const x = normalizeSeatPosition(Number(value.x), 'x');
    const y = normalizeSeatPosition(Number(value.y), 'y');
    const width = Number(value.width);
    const height = Number(value.height);
    const rotation = Number(value.rotation);
    if (!Number.isFinite(width) || width < 0.004 || width > 1) {
      throw new Error('平面元素宽度必须在 0.004 到 1 之间');
    }
    if (!Number.isFinite(height) || height < 0.004 || height > 1) {
      throw new Error('平面元素高度必须在 0.004 到 1 之间');
    }
    if (!Number.isFinite(rotation) || rotation < -180 || rotation > 180) {
      throw new Error('平面元素角度必须在 -180 到 180 之间');
    }
    const label =
      value.label === undefined || value.label === null
        ? null
        : typeof value.label === 'string'
          ? value.label.trim().slice(0, 40) || null
          : (() => {
              throw new Error('平面元素文字格式无效');
            })();
    return {
      id,
      type: type as LayoutElementType,
      x: Math.round(x * 1_000_000) / 1_000_000,
      y: Math.round(y * 1_000_000) / 1_000_000,
      width: Math.round(width * 1_000_000) / 1_000_000,
      height: Math.round(height * 1_000_000) / 1_000_000,
      rotation: Math.round(rotation * 10) / 10,
      label,
    };
  });
}

export function layoutElementContainsPoint(
  element: LayoutElementInput,
  point: { x: number; y: number },
  margin = 0,
  roomAspectRatio = 1.6,
): boolean {
  const deltaX = (point.x - element.x) * roomAspectRatio;
  const deltaY = point.y - element.y;
  const radians = (-element.rotation * Math.PI) / 180;
  const localX = deltaX * Math.cos(radians) - deltaY * Math.sin(radians);
  const localY = deltaX * Math.sin(radians) + deltaY * Math.cos(radians);
  const halfWidth = (element.width * roomAspectRatio) / 2 + margin;
  const halfHeight = element.height / 2 + margin;
  return Math.abs(localX) <= halfWidth && Math.abs(localY) <= halfHeight;
}
