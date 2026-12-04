import assert from 'node:assert/strict';
import test from 'node:test';
import { createGrandLibraryLayout } from '../src/lib/grand-library-layout.js';
import { layoutElementContainsPoint, normalizeLayoutElements } from '../src/lib/study-room-layout.js';

test('500-seat library has unique seats and the advertised capacity in every zone', () => {
  const { seats, elements } = createGrandLibraryLayout();
  assert.equal(seats.length, 500);
  assert.equal(new Set(seats.map(s => s.seatNo)).size, 500);
  assert.deepEqual(Object.fromEntries(['ZH', 'JY', 'QK', 'KC', 'YX'].map(prefix => [prefix, seats.filter(s => s.seatPrefix === prefix).length])), {
    ZH: 192, JY: 144, QK: 64, KC: 40, YX: 60,
  });
  assert.ok(elements.length <= 200);
  assert.equal(normalizeLayoutElements(elements).length, elements.length);
});

test('every seat belongs to one reading zone and stays clear of aisles and furniture', () => {
  const { seats, elements } = createGrandLibraryLayout();
  assert.equal(seats.length, 500);
  for (const seat of seats) {
    const point = { x: seat.positionX, y: seat.positionY };
    assert.ok(point.x > 0.04 && point.x < 0.96 && point.y > 0.04 && point.y < 0.96, seat.seatNo);
    assert.equal(elements.filter(e => e.type === 'zone' && layoutElementContainsPoint(e, point)).length, 1, seat.seatNo);
    for (const item of elements.filter(e => !['zone', 'label', 'door', 'window'].includes(e.type))) {
      assert.equal(layoutElementContainsPoint(item, point, item.type === 'aisle' ? 0.006 : 0), false, `${seat.seatNo} overlaps ${item.id}`);
    }
  }
  // Use the displayed glyph bounds, including its offset inside the hit target
  // and orientation towards the nearest table; center-distance tests miss the
  // outward-facing chair backs between consecutive desk rows.
  const tables = elements.filter(e => e.type === 'table');
  const chairs = seats.map(seat => {
    const distance = (table: typeof tables[number]) => Math.hypot(
      Math.max(0, Math.abs(table.x - seat.positionX) * 1.6 - table.width * 0.8),
      Math.max(0, Math.abs(table.y - seat.positionY) - table.height / 2),
    );
    const table = [...tables].sort((a, b) => distance(a) - distance(b))[0]!;
    const vertical = table.height * 600 > table.width * 960;
    const side = vertical ? Math.sign(seat.positionX - table.x) : Math.sign(seat.positionY - table.y);
    const width = (vertical ? 21 : 24) * 0.6;
    const height = (vertical ? 24 : 21) * 0.6;
    return { seatNo: seat.seatNo,
      x: seat.positionX * 960 + (vertical ? side * 3.3 : 0),
      y: seat.positionY * 600 + (vertical ? 0 : side * 3.3), width, height };
  });
  for (const chair of chairs) {
    for (const item of elements.filter(e => ['table', 'shelf', 'board', 'wall', 'service', 'aisle'].includes(e.type))) {
      assert.ok(Math.abs(chair.x - item.x * 960) >= (chair.width + item.width * 960) / 2 - 1e-6 ||
        Math.abs(chair.y - item.y * 600) >= (chair.height + item.height * 600) / 2 - 1e-6,
      `${chair.seatNo} glyph overlaps ${item.id}`);
    }
  }
  for (let i = 0; i < seats.length; i++) {
    for (let j = i + 1; j < seats.length; j++) {
      const a = chairs[i]!;
      const b = chairs[j]!;
      assert.ok(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 - 1e-6 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2 - 1e-6,
        `${seats[i]!.seatNo} overlaps ${seats[j]!.seatNo}`);
    }
  }
});

test('six study rooms each have ten seats, a door, and a whiteboard', () => {
  const { seats, elements } = createGrandLibraryLayout();
  const rooms = elements.filter(e => e.type === 'zone' && e.id.startsWith('study-room-'));
  assert.equal(rooms.length, 6);
  for (const room of rooms) {
    assert.equal(seats.filter(s => layoutElementContainsPoint(room, { x: s.positionX, y: s.positionY })).length, 10);
    assert.equal(elements.filter(e => e.type === 'door' && e.id === `${room.id}-door`).length, 1);
    assert.equal(elements.filter(e => e.type === 'board' && e.id === `${room.id}-board`).length, 1);
  }
  const aisles = elements.filter(e => e.type === 'aisle');
  const connected = new Set([aisles[0]!.id]);
  for (let pass = 0; pass < aisles.length; pass++) {
    for (const a of aisles) for (const b of aisles) {
      if (connected.has(a.id) && Math.abs(a.x - b.x) <= (a.width + b.width) / 2 && Math.abs(a.y - b.y) <= (a.height + b.height) / 2) connected.add(b.id);
    }
  }
  assert.equal(connected.size, aisles.length, 'all marked passages connect to the entrance spine');
});
