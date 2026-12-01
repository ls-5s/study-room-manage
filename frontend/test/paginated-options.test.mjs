import assert from 'node:assert/strict'
import test from 'node:test'
import { loadPaginatedOptions } from '../src/utils/paginated-options.ts'

test('房间超过一百个时，旧房间仍进入选择器，保留全部状态', async () => {
  const rooms = Array.from({ length: 203 }, (_, index) => ({
    id: String(203 - index),
    status: index % 2 ? 'disabled' : 'open',
  }))
  const calls = []
  const options = await loadPaginatedOptions(async (page, pageSize) => {
    calls.push(page)
    return { items: rooms.slice((page - 1) * pageSize, page * pageSize), total: rooms.length }
  })
  assert.deepEqual(options, rooms)
  assert.equal(options.at(-1).id, '1')
  assert.deepEqual(calls, [1, 2, 3])
})

test('后续分页失败时抛出错误，重试重新读取完整列表', async () => {
  const rooms = Array.from({ length: 101 }, (_, index) => ({ id: String(index) }))
  await assert.rejects(loadPaginatedOptions(async (page) => {
    if (page === 2) throw new Error('请求失败')
    return { items: rooms.slice(0, 100), total: 101 }
  }), /请求失败/)
  const retried = await loadPaginatedOptions(async (page, size) => ({
    items: rooms.slice((page - 1) * size, page * size), total: rooms.length,
  }))
  assert.deepEqual(retried, rooms)
})

test('空结果停止读取，翻页重复 ID 不产生重复选项', async () => {
  let calls = 0
  assert.deepEqual(await loadPaginatedOptions(async () => {
    calls += 1
    return { items: [], total: 0 }
  }), [])
  assert.equal(calls, 1)
  const first = Array.from({ length: 100 }, (_, index) => ({ id: String(index) }))
  const result = await loadPaginatedOptions(async (page) => ({
    items: page === 1 ? first : [{ id: '99' }, { id: '100' }], total: 102,
  }))
  assert.equal(result.length, 101)
  assert.equal(result.at(-1).id, '100')
})
