import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addBusinessDays,
  assertTimeRange,
  formatSeatNumber,
  isValidBusinessDate,
  nextBusinessDate,
  toBusinessDate,
  validateBookableDate,
} from '../src/lib/study-room-time.js';
import {
  nextLogicalSeatPosition,
  layoutElementContainsPoint,
  normalizeLayoutElements,
  normalizeSeatPosition,
  seedSeatPosition,
} from '../src/lib/study-room-layout.js';
import { createLibraryStudyRoomLayout } from '../src/lib/library-study-room-layout.js';
import { resolveSeatAvailability } from '../src/services/study-room.service.js';

test('上海业务日期在 UTC 日期边界仍然正确', () => {
  assert.equal(toBusinessDate(new Date('2026-11-10T15:59:00.000Z')), '2026-11-10');
  assert.equal(toBusinessDate(new Date('2026-11-10T16:00:00.000Z')), '2026-11-11');
});

test('业务日期加减和七日预约窗口正确', () => {
  assert.equal(addBusinessDays('2026-11-11', 1), '2026-11-12');
  assert.equal(addBusinessDays('2026-12-31', 1), '2027-01-01');
  assert.equal(isValidBusinessDate('2026-02-29'), false);
  const range = validateBookableDate('2026-11-17', new Date('2026-11-11T02:00:00.000Z'));
  assert.equal(range.lastDate, '2026-11-17');
  assert.throws(() => validateBookableDate('2026-11-18', new Date('2026-11-11T02:00:00.000Z')));
});

test('新建资源默认从下一个业务日生效', () => {
  assert.equal(nextBusinessDate(new Date('2026-11-11T15:59:00.000Z')), '2026-11-12');
  assert.equal(nextBusinessDate(new Date('2026-11-11T16:00:00.000Z')), '2026-11-13');
});

test('时段长度和顺序校验正确', () => {
  assert.equal(assertTimeRange('08:00', '10:00'), 120);
  assert.throws(() => assertTimeRange('10:00', '08:00'));
  assert.throws(() => assertTimeRange('08:00', '08:29'));
  assert.throws(() => assertTimeRange('08:00', '12:01'));
});

test('座位编号超过九十九后自然扩展为三位', () => {
  assert.equal(formatSeatNumber('A', 1), 'A-01');
  assert.equal(formatSeatNumber('A', 99), 'A-99');
  assert.equal(formatSeatNumber('A', 100), 'A-100');
});

test('预约端口返回的座位标识覆盖静态可用状态', () => {
  const seats = [
    {
      id: '1',
      seat_no: 'A-01',
      row_no: 1,
      column_no: 1,
      position_x: 0.2,
      position_y: 0.3,
      status: 'available' as const,
      remark: null,
    },
    {
      id: '2',
      seat_no: 'A-02',
      row_no: 1,
      column_no: 2,
      position_x: 0.6,
      position_y: 0.3,
      status: 'maintenance' as const,
      remark: '维修',
    },
  ];
  const result = resolveSeatAvailability(seats, new Set(['1']));
  assert.equal(result[0]?.status, 'reserved');
  assert.equal(result[1]?.status, 'maintenance');
  assert.equal(result[1]?.disabledReason, '维修');
  assert.equal(result[0]?.positionX, 0.2);
  assert.equal(result[1]?.positionX, 0.6);
});

test('底图座位坐标只接受零到一之间的归一化值', () => {
  assert.deepEqual(normalizeSeatPosition(0.25, 'positionX'), 0.25);
  assert.deepEqual(normalizeSeatPosition(1, 'positionY'), 1);
  assert.throws(() => normalizeSeatPosition(-0.01, 'positionX'));
  assert.throws(() => normalizeSeatPosition(1.01, 'positionY'));
  assert.throws(() => normalizeSeatPosition(Number.NaN, 'positionX'));
});

test('旧网格座位按单元格中心换算成底图坐标', () => {
  assert.deepEqual(seedSeatPosition(1, 1, 8, 10), { x: 0.05, y: 0.0625 });
  assert.deepEqual(seedSeatPosition(8, 10, 8, 10), { x: 0.95, y: 0.9375 });
});

test('新座位复用首个空闲逻辑格并在必要时扩展网格', () => {
  assert.deepEqual(
    nextLogicalSeatPosition([{ row: 1, column: 1 }, { row: 1, column: 2 }], 2, 2),
    { row: 1, column: 3, gridRows: 2, gridColumns: 3 },
  );
  assert.deepEqual(nextLogicalSeatPosition([], 1, 1), {
    row: 1,
    column: 1,
    gridRows: 1,
    gridColumns: 1,
  });
  assert.deepEqual(
    nextLogicalSeatPosition(
      Array.from({ length: 2_500 }, (_, index) => ({
        row: Math.floor(index / 50) + 1,
        column: (index % 50) + 1,
      })),
      50,
      50,
    ),
    null,
  );
});

test('建筑元素校验类型、位置和尺寸并保留稳定标识', () => {
  assert.deepEqual(
    normalizeLayoutElements([
      {
        id: 'wall-1',
        type: 'wall',
        x: 0.1,
        y: 0.2,
        width: 0.3,
        height: 0.02,
        rotation: 90,
        label: null,
      },
    ]),
    [
      {
        id: 'wall-1',
        type: 'wall',
        x: 0.1,
        y: 0.2,
        width: 0.3,
        height: 0.02,
        rotation: 90,
        label: null,
      },
    ],
  );
  assert.throws(() =>
    normalizeLayoutElements([
      { id: 'bad', type: 'chair', x: 0.5, y: 0.5, width: 0.1, height: 0.1, rotation: 0 },
    ]),
  );
});

test('过道区域能判断座位是否侵入并支持旋转矩形', () => {
  const aisle = {
    id: 'aisle-1',
    type: 'aisle' as const,
    x: 0.5,
    y: 0.5,
    width: 0.4,
    height: 0.2,
    rotation: 0,
    label: '主过道',
  };
  assert.equal(layoutElementContainsPoint(aisle, { x: 0.55, y: 0.55 }), true);
  assert.equal(layoutElementContainsPoint(aisle, { x: 0.8, y: 0.5 }), false);
  assert.equal(
    layoutElementContainsPoint({ ...aisle, rotation: 90 }, { x: 0.55, y: 0.65 }),
    true,
  );
});

test('图书馆示例包含 108 个座位、19 张桌子和真实分区', () => {
  const layout = createLibraryStudyRoomLayout();
  assert.equal(layout.seats.length, 108);
  assert.equal(layout.elements.length, 43);
  assert.equal(layout.elements.filter((element) => element.type === 'table').length, 19);
  assert.equal(layout.elements.filter((element) => element.type === 'zone').length, 6);
  assert.equal(layout.elements.filter((element) => element.type === 'aisle').length, 3);
  assert.equal(layout.seats.filter((seat) => seat.seatPrefix === 'AD').length, 24);
  assert.equal(layout.seats.filter((seat) => seat.seatPrefix === 'QZ').length, 36);
  assert.equal(layout.seats.filter((seat) => seat.seatPrefix === 'GR').length, 18);
  assert.equal(layout.seats.filter((seat) => seat.seatPrefix === 'CH').length, 12);
  assert.equal(layout.seats.filter((seat) => seat.seatPrefix === 'PJ').length, 18);
  assert.equal(new Set(layout.seats.map((seat) => seat.seatNo)).size, 108);
});

test('图书馆示例座位不会落入过道', () => {
  const layout = createLibraryStudyRoomLayout();
  const aisles = layout.elements.filter((element) => element.type === 'aisle');
  const conflicts = layout.seats.filter((seat) =>
    aisles.some((aisle) =>
      layoutElementContainsPoint(aisle, { x: seat.positionX, y: seat.positionY }, 0.006),
    ),
  );
  assert.deepEqual(conflicts, []);
});

test('图书馆示例座位全部位于墙体内侧', () => {
  const layout = createLibraryStudyRoomLayout();
  assert.deepEqual(
    layout.seats.filter(
      (seat) =>
        seat.positionX < 0.04 ||
        seat.positionX > 0.96 ||
        seat.positionY < 0.04 ||
        seat.positionY > 0.96,
    ),
    [],
  );
});
