import assert from 'node:assert/strict'
import test from 'node:test'
import { reservationSelectionIssue } from '../src/utils/reservation-selection.ts'

const slot = { status: 'active', startTime: '14:00' }
const now = new Date('2026-12-02T04:00:00Z')
test('available recommendation becomes invalid when reserved, disabled or started', () => {
  assert.equal(reservationSelectionIssue('2026-12-02', slot, { status: 'available' }, now), '')
  assert.match(
    reservationSelectionIssue('2026-12-02', slot, { status: 'reserved' }, now),
    /不可预约/,
  )
  assert.match(
    reservationSelectionIssue(
      '2026-12-02',
      { ...slot, status: 'inactive' },
      { status: 'available' },
      now,
    ),
    /时段/,
  )
  assert.match(
    reservationSelectionIssue(
      '2026-12-02',
      slot,
      { status: 'available' },
      new Date('2026-12-02T06:00:00Z'),
    ),
    /开始/,
  )
  assert.match(reservationSelectionIssue('2026-12-02', slot, undefined, now), /座位/)
  assert.match(reservationSelectionIssue('invalid', slot, { status: 'available' }, now), /日期/)
  assert.match(reservationSelectionIssue('2027-02-31', slot, { status: 'available' }, now), /日期/)
})
