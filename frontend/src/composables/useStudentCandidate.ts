import { onBeforeUnmount, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { getSeatMap, getStudyRoom } from '../api/study-room'
import type { StudentCandidate } from '../types/student-ai'
import { candidateUnavailable, studentCandidateRoute } from '../utils/student-ai'
import { RequestError } from '../utils/request'

export function useStudentCandidate() {
  const router = useRouter()
  const checking = shallowRef(false)
  const outdated = shallowRef('')
  const error = shallowRef('')
  const controller = new AbortController()
  async function open(candidate: StudentCandidate, action: 'detail' | 'confirm') {
    if (checking.value) return
    checking.value = true
    error.value = ''
    try {
      const [room, map] = await Promise.all([
        getStudyRoom(candidate.roomId, candidate.date, controller.signal),
        getSeatMap(candidate.roomId, candidate.date, candidate.slotId, controller.signal),
      ])
      if (controller.signal.aborted) return
      outdated.value = candidateUnavailable(candidate, room, map)
      if (!outdated.value) await router.push(studentCandidateRoute(candidate, action))
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof RequestError && [404, 409, 422].includes(cause.httpStatus ?? 0))
          outdated.value = '座位或时段已经变更，请重新查询。'
        else error.value = cause instanceof Error ? cause.message : '暂时无法核对座位，请重试'
      }
    } finally {
      checking.value = false
    }
  }
  onBeforeUnmount(() => controller.abort())
  return { checking, outdated, error, open }
}
