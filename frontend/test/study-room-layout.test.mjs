import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampSeatPosition,
  clampZoom,
  createLayoutElement,
  createLayoutElementFromDrag,
  isSeatInsideAisle,
  nextSeatNumber,
  pointerToSeatPosition,
} from '../src/utils/study-room-layout.ts'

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
