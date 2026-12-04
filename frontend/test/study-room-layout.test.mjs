import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampSeatPosition,
  clampZoom,
  createLayoutElement,
  createLayoutElementFromDrag,
  generateSeatGrid,
  generateSeatGridInBounds,
  generateTableGroupInBounds,
  isSeatInsideAisle,
  nextSeatNumber,
  pointerToSeatPosition,
  seatDensity,
  seatCapacityScale,
  seatRotationForLayout,
  zoomAroundPoint,
} from '../src/utils/study-room-layout.ts'

test('500 座椅子尺寸适配桌间距，同时保持 200 座及以下原有尺寸', () => {
  assert.equal(seatCapacityScale(40), 1)
  assert.equal(seatCapacityScale(200), 1)
  assert.ok(24 * seatCapacityScale(500) / 960 < 0.018)
  assert.ok(21 * seatCapacityScale(500) / 600 < 0.03)
  assert.ok(seatCapacityScale(500) >= 0.6)
})

test('横向阅览桌两侧椅子相向摆放，靠窗单侧座位朝向窗台', () => {
  const table = { id: 'table', type: 'table', x: 0.5, y: 0.5, width: 0.1, height: 0.02, rotation: 0 }
  assert.equal(seatRotationForLayout({ x: 0.48, y: 0.48 }, [table]), 0)
  assert.equal(seatRotationForLayout({ x: 0.48, y: 0.52 }, [table]), 180)
})

test('长桌两端的椅子按桌面边缘归属，不误认下一排桌子的中心', () => {
  const tables = [
    { id: 'counter', type: 'table', x: 0.165, y: 0.061, width: 0.19, height: 0.022, rotation: 0 },
    { id: 'reading', type: 'table', x: 0.105, y: 0.166, width: 0.078, height: 0.024, rotation: 0 },
  ]
  assert.equal(seatRotationForLayout({ x: 0.0795, y: 0.085 }, tables), 180)
  const rotated = { id: 'rotated', type: 'table', x: 0.5, y: 0.5, width: 0.2, height: 0.02, rotation: 90 }
  assert.equal(seatRotationForLayout({ x: 0.52, y: 0.5 }, [rotated]), 90)
})

test('指针位置按底图实际显示区域换算成归一化坐标', () => {
  assert.deepEqual(
    pointerToSeatPosition(
      { left: 100, top: 50, width: 400, height: 200 },
      { clientX: 300, clientY: 150 },
    ),
    { x: 0.5, y: 0.5 },
  )
})

test('画布点位吸附到千分之五网格', () => {
  assert.deepEqual(
    pointerToSeatPosition(
      { left: 0, top: 0, width: 1000, height: 1000 },
      { clientX: 503, clientY: 497 },
    ),
    { x: 0.505, y: 0.495 },
  )
})

test('座位点位保留在底图安全边距内', () => {
  assert.deepEqual(clampSeatPosition({ x: 0.001, y: 0.999 }), { x: 0.02, y: 0.98 })
  assert.deepEqual(clampSeatPosition({ x: 0.4, y: 0.6 }), { x: 0.4, y: 0.6 })
})

test('新增座位编号沿用前缀并跳过已占用序号', () => {
  assert.equal(nextSeatNumber([], 'S'), 'S-01')
  assert.equal(nextSeatNumber(['S-01', 'S-03', '自定义'], 'S'), 'S-04')
})

test('建筑工具创建可直接编辑的默认元素', () => {
  assert.deepEqual(createLayoutElement('wall', { x: 0.4, y: 0.3 }, 'wall-1'), {
    id: 'wall-1',
    type: 'wall',
    x: 0.4,
    y: 0.3,
    width: 0.18,
    height: 0.012,
    rotation: 0,
    label: null,
  })
  assert.equal(createLayoutElement('door', { x: 0.5, y: 0.6 }, 'door-1').label, '门')
  assert.equal(createLayoutElement('window', { x: 0.5, y: 0.1 }, 'window-1').label, '窗')
  assert.equal(createLayoutElement('table', { x: 0.3, y: 0.4 }, 'table-1').label, '阅览桌')
  assert.equal(createLayoutElement('shelf', { x: 0.7, y: 0.4 }, 'shelf-1').label, '书架')
})

test('按住拖动可以按方向和长度绘制墙体', () => {
  assert.deepEqual(
    createLayoutElementFromDrag(
      'wall',
      { x: 0.2, y: 0.4 },
      { x: 0.5, y: 0.4 },
      'wall-drag',
    ),
    {
      id: 'wall-drag',
      type: 'wall',
      x: 0.35,
      y: 0.4,
      width: 0.3,
      height: 0.012,
      rotation: 0,
      label: null,
    },
  )
})

test('画布缩放限制在百分之五十到百分之三百并按十个百分点步进', () => {
  assert.equal(clampZoom(0.21), 0.5)
  assert.equal(clampZoom(1.04), 1)
  assert.equal(clampZoom(3.6), 3)
})

test('座位中心进入过道时会被前端拦截', () => {
  const elements = [
    {
      id: 'aisle',
      type: 'aisle',
      x: 0.5,
      y: 0.5,
      width: 0.3,
      height: 0.15,
      rotation: 0,
      label: '主过道',
    },
  ]
  assert.equal(isSeatInsideAisle({ x: 0.54, y: 0.52 }, elements), true)
  assert.equal(isSeatInsideAisle({ x: 0.8, y: 0.5 }, elements), false)
})

test('区域类元素按拖拽框生成水平矩形而不是旋转线条', () => {
  assert.deepEqual(
    createLayoutElementFromDrag(
      'zone',
      { x: 0.2, y: 0.2 },
      { x: 0.5, y: 0.4 },
      'zone-1',
    ),
    {
      id: 'zone-1',
      type: 'zone',
      x: 0.35,
      y: 0.3,
      width: 0.3,
      height: 0.2,
      rotation: 0,
      label: '区域',
    },
  )
})

test('线条类元素旋转角度吸附到十五度刻度', () => {
  const element = createLayoutElementFromDrag(
    'window',
    { x: 0.2, y: 0.2 },
    { x: 0.5, y: 0.21 },
    'window-snap',
  )
  assert.equal(element.rotation, 0)
})

test('批量座位按行列间距生成并延续现有编号', () => {
  const seats = generateSeatGrid(
    { x: 0.2, y: 0.3 },
    { rows: 2, columns: 3, rowGap: 0.08, columnGap: 0.05, prefix: 'S' },
    ['S-01', 'S-02'],
  )
  assert.equal(seats.length, 6)
  assert.deepEqual(
    seats.map((seat) => [seat.seatNo, seat.positionX, seat.positionY]),
    [
      ['S-03', 0.2, 0.3],
      ['S-04', 0.25, 0.3],
      ['S-05', 0.3, 0.3],
      ['S-06', 0.2, 0.38],
      ['S-07', 0.25, 0.38],
      ['S-08', 0.3, 0.38],
    ],
  )
})

test('框选区域批量排座会自动铺满边界并连续编号', () => {
  const seats = generateSeatGridInBounds(
    { x: 0.2, y: 0.2 },
    { x: 0.5, y: 0.6 },
    { rows: 2, columns: 3, prefix: 'S' },
    ['S-01'],
  )
  assert.equal(seats.length, 6)
  assert.deepEqual(
    seats.map((seat) => [seat.positionX, seat.positionY]),
    [
      [0.2, 0.2],
      [0.35, 0.2],
      [0.5, 0.2],
      [0.2, 0.6],
      [0.35, 0.6],
      [0.5, 0.6],
    ],
  )
  assert.deepEqual(
    seats.map((seat) => seat.seatNo),
    ['S-02', 'S-03', 'S-04', 'S-05', 'S-06', 'S-07'],
  )
})

test('座位数量进入紧凑和密集显示模式', () => {
  assert.equal(seatDensity(40), 'regular')
  assert.equal(seatDensity(41), 'compact')
  assert.equal(seatDensity(80), 'compact')
  assert.equal(seatDensity(81), 'dense')
})

test('缩放围绕指针位置并限制在可操作范围内', () => {
  assert.deepEqual(zoomAroundPoint(1, 0.1, { x: 0.75, y: 0.25 }), {
    zoom: 1.1,
    anchor: { x: 0.75, y: 0.25 },
  })
  assert.equal(zoomAroundPoint(3, 0.1, { x: 0.5, y: 0.5 }).zoom, 3)
  assert.equal(zoomAroundPoint(0.5, -0.1, { x: 0.5, y: 0.5 }).zoom, 0.5)
})

test('横向桌组一次生成桌子和两侧座位', () => {
  const group = generateTableGroupInBounds(
    { x: 0.2, y: 0.2 },
    { x: 0.6, y: 0.5 },
    { orientation: 'horizontal', seatsPerSide: 3, prefix: 'A' },
    ['A-02'],
    'table-group-1',
  )
  assert.equal(group.table.type, 'table')
  assert.equal(group.table.width, 0.288)
  assert.equal(group.table.height, 0.06)
  assert.equal(group.seats.length, 6)
  assert.deepEqual(
    group.seats.map((seat) => seat.seatNo),
    ['A-03', 'A-04', 'A-05', 'A-06', 'A-07', 'A-08'],
  )
  assert.ok(group.seats.slice(0, 3).every((seat) => seat.positionY < group.table.y))
  assert.ok(group.seats.slice(3).every((seat) => seat.positionY > group.table.y))
})

test('竖向桌组沿桌子两侧生成且不超出归一化画布', () => {
  const group = generateTableGroupInBounds(
    { x: 0.74, y: 0.18 },
    { x: 0.9, y: 0.5 },
    { orientation: 'vertical', seatsPerSide: 3, prefix: 'B' },
    [],
    'table-group-2',
  )
  assert.equal(group.seats.length, 6)
  assert.equal(group.table.height, 0.2304)
  assert.ok(group.seats.slice(0, 3).every((seat) => seat.positionX < group.table.x))
  assert.ok(group.seats.slice(3).every((seat) => seat.positionX > group.table.x))
  assert.ok(
    group.seats.every(
      (seat) =>
        seat.positionX >= 0.02 &&
        seat.positionX <= 0.98 &&
        seat.positionY >= 0.02 &&
        seat.positionY <= 0.98,
    ),
  )
})

test('竖向长桌两侧的椅子朝向桌子', () => {
  const elements = [
    {
      id: 'vertical-table',
      type: 'table',
      x: 0.5,
      y: 0.5,
      width: 0.05,
      height: 0.16,
      rotation: 0,
      label: null,
    },
  ]
  assert.equal(seatRotationForLayout({ x: 0.45, y: 0.5 }, elements), -90)
  assert.equal(seatRotationForLayout({ x: 0.55, y: 0.5 }, elements), 90)
})
