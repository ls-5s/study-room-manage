import type {
  StudentCandidate,
  StudentContext,
  StudentSubmission,
  StudentTask,
} from '../types/student-ai'
import type { SeatMapResult, StudyRoomDetail } from '../types/study-room'

export function isStudentTaskActive(task: Pick<StudentTask, 'state'> | null): boolean {
  return task?.state === 'queued' || task?.state === 'running'
}
export function studentContextChips(context?: StudentContext): string[] {
  const query = context?.query
  if (!query) return []
  const intents = {
    find_seats: '找座位',
    reservations: '查预约',
    eligibility: '预约资格',
    rules: '预约规则',
  }
  const periods = { morning: '上午', afternoon: '下午', evening: '晚上' }
  return [
    intents[query.intent],
    query.date,
    query.keyword,
    query.period ? periods[query.period] : '',
    query.startTime && query.endTime ? `${query.startTime}–${query.endTime}` : '',
    query.nearWindow ? '靠窗' : '',
    query.awayFromDoor ? '远离门口' : '',
    query.strictPosition ? '严格位置偏好' : '',
    query.acceptRelative ? '接受相对位置' : '',
  ].filter((item): item is string => Boolean(item))
}
export function studentCandidateRoute(candidate: StudentCandidate, action: 'detail' | 'confirm') {
  const query = {
    date: candidate.date,
    slotId: candidate.slotId,
    seatId: candidate.seatId,
    from: 'student-ai',
  }
  return action === 'detail'
    ? { name: 'study-room-detail', params: { id: candidate.roomId }, query }
    : { name: 'reservation-confirm', query: { ...query, roomId: candidate.roomId } }
}
export function studentEntryNavigation(query: { from?: unknown }): {
  path: '/ai-assistant' | '/home'
  label: string
  query: { from?: 'student-ai' }
} {
  return query.from === 'student-ai'
    ? { path: '/ai-assistant', label: '返回 AI 对话', query: { from: 'student-ai' } }
    : { path: '/home', label: '返回自习室列表', query: {} }
}
export function candidateUnavailable(
  candidate: StudentCandidate,
  room: StudyRoomDetail,
  map: SeatMapResult,
  now = new Date(),
): string {
  const start = Date.parse(candidate.startAt)
  const slot = room.timeSlots.find((item) => item.id === candidate.slotId)
  if (!Number.isFinite(start) || start <= now.getTime()) return '该时段已经开始，推荐已过期。'
  if (
    room.id !== candidate.roomId ||
    room.date !== candidate.date ||
    room.status !== 'open' ||
    room.bookableFrom > candidate.date
  )
    return '该自习室当前不可预约，推荐已过期。'
  if (
    !slot ||
    slot.status !== 'active' ||
    slot.bookableFrom > candidate.date ||
    map.roomId !== candidate.roomId ||
    map.date !== candidate.date ||
    map.slot.id !== candidate.slotId ||
    Date.parse(map.slot.startAt) !== start ||
    Date.parse(map.slot.endAt) !== Date.parse(candidate.endAt)
  )
    return '开放时段已经变更，请重新查询。'
  if (
    Date.parse(map.slot.startAt) <= now.getTime() ||
    !map.seats.some((seat) => seat.id === candidate.seatId && seat.status === 'available')
  )
    return '该座位当前已不可用，请重新查询。'
  return ''
}

interface StudentSnapshot {
  selectedId: string | null
  pending: Record<string, StudentSubmission>
}
const snapshotKey = (owner: string) => `student-ai:${owner}`
export function readStudentSnapshot(owner: string): StudentSnapshot {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(snapshotKey(owner)) ?? 'null',
    ) as StudentSnapshot | null
    if (
      value &&
      (typeof value.selectedId === 'string' || value.selectedId === null) &&
      value.pending &&
      typeof value.pending === 'object'
    )
      return value
  } catch {
    /* Storage is optional. */
  }
  return { selectedId: null, pending: {} }
}
export function writeStudentSnapshot(owner: string, value: StudentSnapshot): void {
  try {
    sessionStorage.setItem(snapshotKey(owner), JSON.stringify(value))
  } catch {
    /* Keep the live session usable. */
  }
}
export function clearStudentSnapshot(owner: string): void {
  try {
    sessionStorage.removeItem(snapshotKey(owner))
  } catch {
    /* Storage is optional. */
  }
}
