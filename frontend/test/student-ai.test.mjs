import assert from 'node:assert/strict'
import test from 'node:test'
import * as studentAi from '../src/utils/student-ai.ts'
import {
  candidateUnavailable,
  isStudentTaskActive,
  studentCandidateRoute,
  studentContextChips,
  readStudentSnapshot,
  writeStudentSnapshot,
  clearStudentSnapshot,
} from '../src/utils/student-ai.ts'

const candidate = {
  id: 'c1',
  roomId: 'room/1',
  roomName: '阅览室',
  roomLocation: '一楼',
  seatId: 's1',
  seatNo: 'A01',
  slotId: 'slot1',
  date: '2026-12-03',
  startAt: '2026-12-03T08:00:00+08:00',
  endAt: '2026-12-03T12:00:00+08:00',
  reasons: [],
  limitations: [],
}
const room = {
  id: candidate.roomId,
  date: candidate.date,
  status: 'open',
  bookableFrom: '2026-01-01',
  timeSlots: [
    {
      id: 'slot1',
      status: 'active',
      bookableFrom: '2026-01-01',
      startTime: '08:00',
      endTime: '12:00',
    },
  ],
}
const map = {
  roomId: candidate.roomId,
  date: candidate.date,
  slot: { id: 'slot1', startAt: candidate.startAt, endAt: candidate.endAt },
  seats: [{ id: 's1', status: 'available' }],
}
const now = new Date('2026-12-02T12:00:00+08:00')

test('候选操作只用后端 ID 构建本地详情及确认路由，保留原日期时段座位', () => {
  assert.deepEqual(studentCandidateRoute(candidate, 'detail'), {
    name: 'study-room-detail',
    params: { id: 'room/1' },
    query: { date: candidate.date, slotId: 'slot1', seatId: 's1', from: 'student-ai' },
  })
  assert.deepEqual(studentCandidateRoute(candidate, 'confirm'), {
    name: 'reservation-confirm',
    query: {
      roomId: 'room/1',
      date: candidate.date,
      slotId: 'slot1',
      seatId: 's1',
      from: 'student-ai',
    },
  })
})

test('AI 推荐入口在详情与确认页保留来源，普通入口返回列表', () => {
  assert.equal(typeof studentAi.studentEntryNavigation, 'function')
  const { studentEntryNavigation } = studentAi
  const detail = studentCandidateRoute(candidate, 'detail')
  const navigation = studentEntryNavigation(detail.query)
  assert.equal(navigation.path, '/ai-assistant')
  assert.equal(navigation.label, '返回 AI 对话')
  assert.equal(
    studentEntryNavigation({ ...navigation.query, date: candidate.date }).path,
    '/ai-assistant',
  )
  for (const query of [
    {},
    { from: 'home' },
    { from: ['student-ai'] },
    { from: 'https://example.com' },
  ]) {
    assert.deepEqual(studentEntryNavigation(query), {
      path: '/home',
      label: '返回自习室列表',
      query: {},
    })
  }
})
test('候选必须匹配实时自习室、开放时段、日期和可用座位，无静默替代', () => {
  assert.equal(candidateUnavailable(candidate, room, map, now), '')
  assert.match(
    candidateUnavailable(
      candidate,
      room,
      {
        ...map,
        seats: [
          { id: 's1', status: 'reserved' },
          { id: 's2', status: 'available' },
        ],
      },
      now,
    ),
    /不可用/,
  )
  assert.match(candidateUnavailable(candidate, { ...room, status: 'closed' }, map, now), /过期/)
  assert.match(
    candidateUnavailable(
      candidate,
      room,
      { ...map, slot: { ...map.slot, startAt: '2026-12-03T09:00:00+08:00' } },
      now,
    ),
    /变更/,
  )
  assert.match(candidateUnavailable(candidate, { ...room, timeSlots: [] }, map, now), /变更/)
  assert.match(candidateUnavailable(candidate, room, { ...map, date: '2026-12-04' }, now), /变更/)
})
test('到达开始时间、无效时间、座位缺失都判为过期', () => {
  assert.match(candidateUnavailable(candidate, room, map, new Date(candidate.startAt)), /已经开始/)
  assert.match(candidateUnavailable({ ...candidate, startAt: 'bad' }, room, map, now), /过期/)
  assert.match(candidateUnavailable(candidate, room, { ...map, seats: [] }, now), /不可用/)
})
test('澄清为终态，等待用户选实际时段；只有 queued/running 继续观察', () => {
  for (const state of ['queued', 'running']) assert.equal(isStudentTaskActive({ state }), true)
  for (const state of ['completed', 'needs_clarification', 'failed', 'cancelled'])
    assert.equal(isStudentTaskActive({ state }), false)
  assert.equal(isStudentTaskActive(null), false)
  assert.deepEqual(
    studentContextChips({
      query: { intent: 'find_seats', date: '2026-12-03', period: 'afternoon', nearWindow: true },
    }),
    ['找座位', '2026-12-03', '下午', '靠窗'],
  )
})
test('按账号保存恢复会话及不确定请求编号，退出清理不影响其他账号', () => {
  const storage = new Map()
  globalThis.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  const snapshot = {
    selectedId: 'conversation1',
    pending: {
      conversation1: { requestId: 'original-request', content: '下午', choiceId: 'actual-slot-1' },
    },
  }
  writeStudentSnapshot('student1', snapshot)
  assert.deepEqual(readStudentSnapshot('student1'), snapshot)
  assert.deepEqual(readStudentSnapshot('student2'), { selectedId: null, pending: {} })
  writeStudentSnapshot('student2', { selectedId: 'conversation2', pending: {} })
  clearStudentSnapshot('student1')
  assert.equal(readStudentSnapshot('student1').selectedId, null)
  assert.equal(readStudentSnapshot('student2').selectedId, 'conversation2')
  delete globalThis.sessionStorage
})
