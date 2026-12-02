import assert from 'node:assert/strict';
import test from 'node:test';
import { distanceToElement, rankSeats, roundRobin } from '../src/student-ai/ranking.js';

const element = (
  type: 'window' | 'door',
  x: number,
  y: number,
  width = 0.02,
  height = 0.2,
  rotation = 0,
) => ({ id: type, type, x, y, width, height, rotation });
const seat = (id: string, x: number, y = 0.5) => ({
  id,
  seatNo: id,
  status: 'available',
  positionX: x,
  positionY: y,
});

test('distance uses rotated rectangle boundary in a 1200 by 900 canvas', () => {
  const rectangle = element('window', 0.5, 0.5, 0.2, 0.1, 90);
  assert(Math.abs(distanceToElement({ x: 0.6, y: 0.5 }, rectangle) - 75) < 1e-8);
  assert.equal(distanceToElement({ x: 0.5, y: 0.5 }, rectangle), 45);
  assert(distanceToElement({ x: 0.5375, y: 0.5 }, rectangle) < 1e-8);
});

test('window and door preferences combine normalized ordinal ranks within a room', () => {
  const result = rankSeats(
    [seat('A', 0.1), seat('B', 0.3), seat('C', 0.9)],
    [element('window', 0, 0.5), element('door', 0.2, 0.5)],
    { nearWindow: true, awayFromDoor: true },
  );
  assert.deepEqual(
    result.seats.map((s) => s.id),
    ['A', 'C', 'B'],
  );
  assert(result.seats[0]!.reasons.some((r) => r.includes('相对')));
});

test('ties stay tied and use stable seat numbering independent of input ordering', () => {
  const result = rankSeats([seat('B', 0.2), seat('A', 0.2)], [element('window', 0, 0.5)], {
    nearWindow: true,
  });
  assert.deepEqual(
    result.seats.map((s) => s.id),
    ['A', 'B'],
  );
  assert.equal(result.seats[0]!.score, result.seats[1]!.score);
});

test('missing annotations and coordinates are disclosed rather than invented', () => {
  const result = rankSeats([{ id: 'A', seatNo: 'A', status: 'available' }], [], {
    nearWindow: true,
    awayFromDoor: true,
  });
  assert(result.limitations.some((r) => r.includes('窗')));
  assert(result.limitations.some((r) => r.includes('门')));
  assert(result.limitations.some((r) => r.includes('坐标')));
  assert(!result.seats[0]!.reasons.some((r) => r.includes('靠窗')));
});

test('unavailable seats are excluded and round robin provides room diversity', () => {
  const ranked = rankSeats([seat('A', 0.1), { ...seat('B', 0.2), status: 'reserved' }], [], {});
  assert.deepEqual(
    ranked.seats.map((s) => s.id),
    ['A'],
  );
  assert.deepEqual(roundRobin([['A1', 'A2', 'A3'], ['B1', 'B2'], ['C1']], 3), ['A1', 'B1', 'C1']);
});

test('distance uses the nearest of multiple annotations and never promotes unknown coordinates', () => {
  const result = rankSeats(
    [seat('A', 0.5), seat('B', 0.9), { id: 'C', seatNo: 'C', status: 'available' }],
    [element('window', 0, 0.5), { ...element('window', 1, 0.5), id: 'w2' }],
    { nearWindow: true },
  );
  assert.deepEqual(
    result.seats.map((s) => s.id),
    ['B', 'A', 'C'],
  );
  assert.equal(result.seats[2]!.reasons.length, 0);
});
