import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutElementName, placePlanLabels } from '../src/utils/study-room-labels.ts'

const element = (type, extra = {}) => ({
  id: type,
  type,
  x: 0.5,
  y: 0.5,
  width: 0.2,
  height: 0.04,
  rotation: 0,
  ...extra,
})
const overlaps = (a, b) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y

test('所有物件都有中文默认名称，优先使用非空自定义名称', () => {
  for (const [type, name] of Object.entries({
    wall: '墙体',
    door: '门',
    window: '窗',
    table: '阅览桌',
    shelf: '书架',
    board: '白板',
    service: '服务台',
    zone: '区域',
    aisle: '过道',
    label: '文字',
  })) {
    assert.equal(layoutElementName(element(type, { label: '  ' })), name)
    assert.equal(layoutElementName(element(type, { label: '  自定义名字  ' })), '自定义名字')
  }
})

test('每个物件只生成一个名称，家具名留在内部，长名称限制宽度', () => {
  const labels = placePlanLabels(
    [
      element('table', { label: '一个很长的阅览桌名称' }),
      element('zone'),
      element('aisle'),
      element('shelf', { x: 0.8, width: 0.03, height: 0.3 }),
    ],
    [],
    { width: 1000, height: 600 },
    [],
  )
  assert.equal(labels.length, 4)
  const table = labels.find((label) => label.id === 'element-table')
  assert.equal(table.text, '一个很长的阅览桌名称')
  assert.equal(table.x, 500)
  assert.equal(table.y, 300)
  assert.ok(table.width <= 192)
  assert.equal(labels.find((label) => label.id === 'element-shelf').rotation, -90)
})

test('仅显示指定座位编号，避开桌面和椅子，且不改变原始数据', () => {
  const elements = [element('table')]
  const seats = [
    { id: 'a', seatNo: 'A-01', positionX: 0.5, positionY: 0.55, rotation: 0 },
    { id: 'b', seatNo: 'A-02', positionX: 0.54, positionY: 0.55, rotation: 0 },
  ]
  const original = JSON.stringify({ elements, seats })
  const labels = placePlanLabels(elements, seats, { width: 1000, height: 600 }, ['a'])
  const callout = labels.find((label) => label.type === 'seat')
  assert.equal(labels.filter((label) => label.type === 'seat').length, 1)
  assert.equal(callout.text, 'A-01')
  const rectangle = {
    x: callout.x - callout.width / 2,
    y: callout.y - callout.height / 2,
    width: callout.width,
    height: callout.height,
  }
  assert.equal(overlaps(rectangle, { x: 400, y: 288, width: 200, height: 24 }), false)
  // Regular chairs at this displayed size occupy 33⅓ × 29⅙ pixels.
  assert.equal(overlaps(rectangle, { x: 483.33, y: 308.125, width: 33.34, height: 29.17 }), false)
  assert.equal(JSON.stringify({ elements, seats }), original)
})

test('窄画布、旋转物件和边缘座位的标签保持在画布内', () => {
  for (const size of [
    { width: 620, height: 388 },
    { width: 1500, height: 1125 },
  ]) {
    const labels = placePlanLabels(
      [element('window', { x: 0.98, rotation: 90 })],
      [{ id: 'edge', seatNo: 'S-100', positionX: 0.02, positionY: 0.02, rotation: -90 }],
      size,
      ['edge'],
    )
    for (const label of labels) {
      assert.ok(label.x - label.width / 2 >= 0)
      assert.ok(label.x + label.width / 2 <= size.width)
      assert.ok(label.y >= label.height / 2 && label.y <= size.height - label.height / 2)
    }
  }
})

test('白板内部已经被椅子占满时，将名称移到旁边并标出引线', () => {
  const labels = placePlanLabels(
    [element('board', { width: 0.05, height: 0.02 })],
    [
      { id: 'a', seatNo: 'A-01', positionX: 0.49, positionY: 0.51, rotation: 0 },
      { id: 'b', seatNo: 'A-02', positionX: 0.51, positionY: 0.51, rotation: 0 },
    ],
    { width: 1000, height: 600 },
    [],
  )
  const board = labels[0]
  assert.deepEqual(board.anchor, { x: 500, y: 300 })
  for (const x of [474, 494])
    assert.equal(
      overlaps(
        {
          x: board.x - board.width / 2,
          y: board.y - board.height / 2,
          width: board.width,
          height: board.height,
        },
        { x, y: 285, width: 32, height: 28 },
      ),
      false,
    )
})

test('缩小、原尺寸及放大时，编号避开旋转后的椅子轮廓', () => {
  const cases = [
    { width: 480, height: 360, rotation: 90, chair: { x: 236.5, y: 172, width: 14, height: 16 } },
    { width: 960, height: 600, rotation: -90, chair: { x: 459, y: 284, width: 28, height: 32 } },
    { width: 1920, height: 1200, rotation: 0, chair: { x: 928, y: 558, width: 64, height: 56 } },
  ]
  for (const { width, height, rotation, chair } of cases) {
    const [label] = placePlanLabels(
      [],
      [{ id: 's', seatNo: 'S-001', positionX: 0.5, positionY: 0.5, rotation }],
      { width, height },
      ['s'],
    )
    assert.equal(
      overlaps(
        {
          x: label.x - label.width / 2,
          y: label.y - label.height / 2,
          width: label.width,
          height: label.height,
        },
        chair,
      ),
      false,
    )
  }
})
