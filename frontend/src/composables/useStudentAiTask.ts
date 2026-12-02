import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { cancelStudentTask, getStudentTask, streamStudentTask } from '../api/student-ai'
import type { StudentTask } from '../types/student-ai'
import { isStudentTaskActive } from '../utils/student-ai'
import { RequestError } from '../utils/request'

export function useStudentAiTask() {
  const task = shallowRef<StudentTask | null>(null)
  const error = shallowRef('')
  const reconnecting = shallowRef(false)
  const cancelling = shallowRef(false)
  const observingId = shallowRef('')
  const active = computed(
    () => Boolean(observingId.value) && (!task.value || isStudentTaskActive(task.value)),
  )
  let conversationId = ''
  let generation = 0
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempts = 0

  function disconnect() {
    ++generation
    clearTimeout(timer)
    controller?.abort()
    cancelling.value = false
  }
  function reset() {
    disconnect()
    observingId.value = ''
    conversationId = ''
    task.value = null
    error.value = ''
    reconnecting.value = false
  }
  function accept(value: StudentTask) {
    if (value.id !== observingId.value || value.conversationId !== conversationId) return
    task.value = value
    error.value = ''
    reconnecting.value = false
  }
  function schedule() {
    clearTimeout(timer)
    if (!active.value) return
    reconnecting.value = true
    timer = setTimeout(() => void connect(), Math.min(1_000 * 2 ** attempts++, 15_000))
  }
  async function connect() {
    if (!observingId.value) return
    disconnect()
    const current = generation
    const id = observingId.value
    controller = new AbortController()
    const signal = controller.signal
    let retryable = true
    try {
      // GET is authoritative on every recovery, even after a clean SSE EOF/done.
      const value = await getStudentTask(id, signal)
      if (current !== generation) return
      accept(value)
      if (!active.value) return
      await streamStudentTask(
        id,
        (event, data) => {
          if (current !== generation || event !== 'task') return
          const next = data as StudentTask
          accept(next)
          if (!active.value) controller?.abort()
        },
        signal,
      )
    } catch (cause) {
      if (current !== generation || !active.value) return
      error.value = cause instanceof Error ? cause.message : '连接中断，正在查询任务进度'
      if (cause instanceof RequestError && [401, 403, 404].includes(cause.httpStatus ?? 0)) {
        retryable = false
        reconnecting.value = false
        return
      }
    } finally {
      if (current === generation && active.value && retryable) schedule()
    }
  }
  function follow(owner: string, id: string, initial?: StudentTask) {
    reset()
    conversationId = owner
    observingId.value = id
    task.value = initial ?? null
    attempts = 0
    if (active.value) void connect()
  }
  async function cancel() {
    if (!observingId.value || !active.value || cancelling.value) return
    disconnect()
    const current = generation
    controller = new AbortController()
    cancelling.value = true
    try {
      const value = await cancelStudentTask(observingId.value, controller.signal)
      if (current === generation) accept(value)
    } catch (cause) {
      if (current === generation)
        error.value = cause instanceof Error ? cause.message : '停止结果待确认，正在核对'
    } finally {
      if (current === generation) {
        cancelling.value = false
        if (active.value) schedule()
      }
    }
  }
  function retry() {
    attempts = 0
    void connect()
  }
  onBeforeUnmount(reset)
  return { task, active, error, reconnecting, cancelling, follow, reset, retry, cancel }
}
