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

test('500席总览隐藏重复建筑名称，入口与设施名称保留，聚焦时显示建筑名称', () => {
  const seats = Array.from({ length: 500 }, (_, i) => ({
    id: String(i), seatNo: `S-${i}`, positionX: 0.05 + (i % 25) * 0.035,
    positionY: 0.1 + Math.floor(i / 25) * 0.04, rotation: 0,
  }))
  const elements = [
    element('wall', { label: '隔墙' }),
    element('door', { label: '房门' }),
    element('door', { id: 'entry', label: '西侧主入口' }),
    element('service', { label: '借还服务' }),
    element('zone', { label: '综合阅览区' }),
  ]
  const overview = placePlanLabels(elements, seats, { width: 960, height: 600 }, [])
  assert.deepEqual(overview.map(l => l.text).sort(), ['借还服务', '综合阅览区', '西侧主入口'].sort())
  const focused = placePlanLabels(elements, seats, { width: 960, height: 600 }, [], ['wall', 'door'])
  assert.ok(focused.some(l => l.text === '隔墙'))
  assert.ok(focused.some(l => l.text === '房门'))
})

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

test('密集桌椅旁的家具名称固定在所属物件中心，不漂到过道', () => {
  const seats = [0.45, 0.475, 0.5, 0.525, 0.55].flatMap((x, index) => [
    { id: `top-${index}`, seatNo: `T-${index}`, positionX: x, positionY: 0.47, rotation: 180 },
    { id: `bottom-${index}`, seatNo: `B-${index}`, positionX: x, positionY: 0.53, rotation: 0 },
  ])
  for (const type of ['table', 'service', 'shelf']) {
    const [label] = placePlanLabels(
      [element(type, { width: 0.13, height: 0.025 })],
      seats,
      { width: 880, height: 660 },
      [],
    )
    assert.equal(label.x, 440)
    assert.equal(label.y, 330)
    assert.equal(label.anchor, undefined)
  }
})

test('薄家具及旋转书架的名称随尺寸缩放或截断，始终留在物件内', () => {
  for (const size of [
    { width: 360, height: 225 },
    { width: 880, height: 660 },
    { width: 1600, height: 1000 },
  ]) {
    for (const furniture of [
      element('table', { width: 0.058, height: 0.025, label: '很长的阅览桌名称' }),
      element('shelf', { width: 0.012, height: 0.14, rotation: 30, label: '文学书架' }),
      element('service', { width: 0.13, height: 0.03, label: '借阅服务台' }),
    ]) {
      const [label] = placePlanLabels([furniture], [], size, [])
      const vertical = furniture.height * size.height > furniture.width * size.width
      const length = vertical ? furniture.height * size.height : furniture.width * size.width
      const thickness = vertical ? furniture.width * size.width : furniture.height * size.height
      assert.equal(label.x, furniture.x * size.width)
      assert.equal(label.y, furniture.y * size.height)
      assert.equal(label.rotation, furniture.rotation + (vertical ? -90 : 0))
      assert.ok(label.width <= length)
      assert.ok(label.height <= thickness)
      assert.ok(label.fontSize > 0 && label.fontSize <= label.height)
      assert.equal(label.anchor, undefined)
    }
  }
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
      const angle = label.rotation * Math.PI / 180
      const width = Math.abs(label.width * Math.cos(angle)) + Math.abs(label.height * Math.sin(angle))
      const height = Math.abs(label.width * Math.sin(angle)) + Math.abs(label.height * Math.cos(angle))
      assert.ok(label.x - width / 2 >= 0)
      assert.ok(label.x + width / 2 <= size.width)
      assert.ok(label.y >= height / 2 && label.y <= size.height - height / 2)
    }
  }
})

test('白板名称固定在白板表面，附近椅子不能把名称推到其他房间', () => {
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
  assert.equal(board.x, 500)
  assert.equal(board.y, 300)
  assert.equal(board.anchor, undefined)
  assert.ok(board.height <= 12)
})

test('拥挤区域的分区名固定顶部，窗名贴窗边，不被座位推离所属物件', () => {
  const seats = Array.from({ length: 500 }, (_, i) => ({
    id: String(i), seatNo: `S-${i}`, positionX: 0.05 + (i % 25) * 0.035,
    positionY: 0.1 + Math.floor(i / 25) * 0.04, rotation: 0,
  }))
  const labels = placePlanLabels([
    element('zone', { x: 0.27, y: 0.33, width: 0.42, height: 0.44 }),
    element('window', { y: 0.04, width: 0.17, height: 0.008, label: '北窗' }),
    element('aisle', { x: 0.5, y: 0.33, width: 0.035, height: 0.47 }),
  ], seats, { width: 960, height: 600 }, [])
  const zone = labels.find(l => l.type === 'zone')
  assert.equal(zone.x, 0.27 * 960)
  assert.ok(zone.y >= 66 && zone.y + zone.height / 2 < 85)
  const window = labels.find(l => l.type === 'window')
  assert.equal(window.x, 480)
  assert.ok(window.y + window.height / 2 < 24)
  const aisle = labels.find(l => l.type === 'aisle')
  assert.equal(aisle.x, 480)
  assert.equal(aisle.y, 198)
  assert.equal(aisle.rotation, -90)
})

test('研习走廊名称沿自身通道让开房门标题，不覆盖中间研习室名称', () => {
  const labels = placePlanLabels([
    element('aisle', { x: 0.6725, y: 0.625, width: 0.595, height: 0.026, label: '研习前厅' }),
    ...[0.49, 0.675, 0.86].map((x, i) => element('zone', {
      id: `room-${i}`, x, y: 0.6975, width: 0.17, height: 0.115, label: `研习${i + 1}室 · 10席`,
    })),
  ], [], { width: 960, height: 600 }, [])
  const aisle = labels.find(l => l.type === 'aisle')
  assert.equal(aisle.y, 375)
  for (const zone of labels.filter(l => l.type === 'zone')) {
    assert.ok(Math.abs(aisle.x - zone.x) >= (aisle.width + zone.width) / 2 ||
      Math.abs(aisle.y - zone.y) >= (aisle.height + zone.height) / 2)
  }
  assert.ok(aisle.x - aisle.width / 2 >= 0.375 * 960)
  assert.ok(aisle.x + aisle.width / 2 <= 0.97 * 960)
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
