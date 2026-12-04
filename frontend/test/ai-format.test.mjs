import assert from 'node:assert/strict'
import test from 'node:test'
import { formatAiCell } from '../src/components/ai/format.ts'

test('违约证据的 active 显示有效，用户 active 仍显示正常', () => {
  assert.equal(formatAiCell('groupKey', 'active', 'count', 'violations'), '有效')
  assert.equal(formatAiCell('status', 'active', undefined, 'violations'), '有效')
  assert.equal(formatAiCell('groupKey', 'revoked', 'count', 'violations'), '已撤销')
  assert.equal(formatAiCell('status', 'active', undefined, 'users'), '正常')
  assert.equal(formatAiCell('accountStatus', 'active', undefined, 'violations'), '正常')
})
