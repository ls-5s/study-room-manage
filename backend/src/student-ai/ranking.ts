import type { LayoutElementInput } from '../lib/study-room-layout.js';

/** Layout coordinates are normalized; distances are measured on the actual 4:3 canvas. */
const WIDTH = 1200;
const HEIGHT = 900;
const POSITION_WEIGHT = { nearWindow: 1, awayFromDoor: 1 } as const;

export interface RankingSeat {
  id: string;
  seatNo: string;
  status: string;
  positionX?: number;
  positionY?: number;
}

export interface PositionPreferences {
  nearWindow?: boolean;
  awayFromDoor?: boolean;
}

export function stableCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function distanceToElement(
  point: { x: number; y: number },
  element: LayoutElementInput,
): number {
  const radians = (element.rotation * Math.PI) / 180;
  const dx = (point.x - element.x) * WIDTH;
  const dy = (point.y - element.y) * HEIGHT;
  const x = Math.abs(dx * Math.cos(radians) + dy * Math.sin(radians));
  const y = Math.abs(-dx * Math.sin(radians) + dy * Math.cos(radians));
  const halfWidth = (element.width * WIDTH) / 2;
  const halfHeight = (element.height * HEIGHT) / 2;
  const outsideX = Math.max(x - halfWidth, 0);
  const outsideY = Math.max(y - halfHeight, 0);
  if (outsideX || outsideY) return Math.hypot(outsideX, outsideY);
  return Math.max(0, Math.min(halfWidth - x, halfHeight - y));
}

function validCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function validElement(value: unknown): value is LayoutElementInput {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    (e.type === 'window' || e.type === 'door') &&
    validCoordinate(e.x) &&
    validCoordinate(e.y) &&
    typeof e.width === 'number' &&
    e.width > 0 &&
    e.width <= 1 &&
    typeof e.height === 'number' &&
    e.height > 0 &&
    e.height <= 1 &&
    typeof e.rotation === 'number' &&
    Number.isFinite(e.rotation)
  );
}

/** Equal distances share an average ordinal rank; physical scales never mix between rooms. */
function normalizedRanks(distances: Map<string, number>, ascending: boolean): Map<string, number> {
  const values = [...distances].sort(
    (a, b) => (ascending ? a[1] - b[1] : b[1] - a[1]) || stableCompare(a[0], b[0]),
  );
  const ranks = new Map<string, number>();
  for (let start = 0; start < values.length;) {
    let end = start + 1;
    while (end < values.length && Math.abs(values[end]![1] - values[start]![1]) < 1e-8) end++;
    const rank = values.length === 1 ? 1 : 1 - (start + end - 1) / 2 / (values.length - 1);
    for (let i = start; i < end; i++) ranks.set(values[i]![0], rank);
    start = end;
  }
  return ranks;
}

export function rankSeats<T extends RankingSeat>(
  input: readonly T[],
  annotations: readonly unknown[],
  preferences: PositionPreferences,
): { seats: (T & { score: number; reasons: string[] })[]; limitations: string[] } {
  const seats = input.filter((s) => s.status === 'available');
  const positioned = seats.filter(
    (s) => validCoordinate(s.positionX) && validCoordinate(s.positionY),
  );
  const elements = annotations.filter(validElement);
  const limitations: string[] = [];
  const criteria: { ranks: Map<string, number>; weight: number; reason: string }[] = [];
  for (const [enabled, type, weight, reason, missing] of [
    [
      preferences.nearWindow,
      'window',
      POSITION_WEIGHT.nearWindow,
      '按本室座位到窗边界的相对距离排序（相对靠窗）',
      '未提供有效窗户标注，无法判断靠窗',
    ],
    [
      preferences.awayFromDoor,
      'door',
      POSITION_WEIGHT.awayFromDoor,
      '按本室座位到最近门边界的相对距离排序（相对远离门）',
      '未提供有效门标注，无法判断远离门',
    ],
  ] as const) {
    if (!enabled) continue;
    const matching = elements.filter((e) => e.type === type);
    if (!matching.length) {
      limitations.push(missing);
      continue;
    }
    const distances = new Map(
      positioned.map((s) => [
        s.id,
        Math.min(
          ...matching.map((e) => distanceToElement({ x: s.positionX!, y: s.positionY! }, e)),
        ),
      ]),
    );
    criteria.push({ ranks: normalizedRanks(distances, type === 'window'), weight, reason });
  }
  if ((preferences.nearWindow || preferences.awayFromDoor) && positioned.length < seats.length) {
    limitations.push('部分座位缺少有效坐标，不能确认其位置偏好');
  }
  if (criteria.length)
    limitations.push('位置仅为本室相对排序，不保证绝对靠窗或最远离门；不代表真实噪声水平');
  const totalWeight = criteria.reduce((sum, c) => sum + c.weight, 0);
  const ranked = seats
    .map((seat) => ({
      ...seat,
      score: totalWeight
        ? criteria.reduce((sum, c) => sum + (c.ranks.get(seat.id) ?? -1) * c.weight, 0) /
          totalWeight
        : 0,
      reasons: criteria.filter((c) => c.ranks.has(seat.id)).map((c) => c.reason),
    }))
    .sort(
      (a, b) => b.score - a.score || stableCompare(a.seatNo, b.seatNo) || stableCompare(a.id, b.id),
    );
  return { seats: ranked, limitations };
}

export function roundRobin<T>(groups: readonly (readonly T[])[], limit: number): T[] {
  const result: T[] = [];
  for (let offset = 0; result.length < limit; offset++) {
    let found = false;
    for (const group of groups) {
      if (offset < group.length) {
        result.push(group[offset]!);
        found = true;
      }
      if (result.length >= limit) break;
    }
    if (!found) break;
  }
  return result;
}
