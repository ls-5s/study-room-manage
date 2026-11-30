import { computed, onBeforeUnmount, shallowRef } from 'vue'
import { cancelAiTask, streamAiTask } from '../api/ai'
import { RequestError } from '../utils/request'
import type { AiReport, AiTask } from '../types/ai'

export function isAiTaskActive(task: AiTask | null): boolean {
  return task?.state === 'queued' || task?.state === 'running'
}

// Only observe the selected conversation. Leaving it stops local requests, while the
// server task remains recoverable through activeTaskId when the user returns.
export function useAiTask() {
  const task = shallowRef<AiTask | null>(null)
  const error = shallowRef('')
  const loading = shallowRef(false)
  const cancelling = shallowRef(false)
  const draft = shallowRef('')
  const streamedReport = shallowRef<AiReport | null>(null)
  const active = computed(() => isAiTaskActive(task.value))
  const cache = new Map<string, AiTask>()
  let owner = ''
  let taskId = ''
  let sequence = 0
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let reconnects = 0

  function stop() {
    ++sequence
    clearTimeout(timer)
    controller?.abort()
    loading.value = false
    cancelling.value = false
  }
  function reset() {
    stop()
    owner = ''
    taskId = ''
    task.value = null
    error.value = ''
    draft.value = ''
    streamedReport.value = null
  }
  function publish(value: AiTask) {
    cache.set(value.conversationId, value)
    task.value = value
  }
  async function connect() {
    if (!taskId || !owner) return
    const current = ++sequence
    controller?.abort()
    controller = new AbortController()
    loading.value = true
    try {
      let done = false
      await streamAiTask(
        taskId,
        (event, data) => {
          if (current !== sequence) return
          if (event === 'task') {
            const value = data as AiTask
            if (value.conversationId !== owner || value.id !== taskId) return
            publish(value)
            error.value = ''
            loading.value = false
            reconnects = 0
            if (!isAiTaskActive(value)) draft.value = value.result.partialAnswer ?? ''
          } else if (event === 'draft') {
            draft.value = (data as { text: string }).text
          } else if (event === 'report') {
            const value = data as AiReport
            if (value.conversationId === owner) streamedReport.value = value
          } else if (event === 'done') done = true
          else if (event === 'stream_error') {
            const value = data as { message: string; retryable: boolean }
            throw value.retryable
              ? new Error(value.message)
              : new RequestError('http', { message: value.message, httpStatus: 403 })
          }
        },
        controller.signal,
      )
      if (current === sequence && !done && (!task.value || isAiTaskActive(task.value)))
        throw new Error('实时连接中断，正在恢复')
    } catch (cause) {
      if (current !== sequence) return
      // A terminal task is authoritative, including when the connection closes
      // before done arrives. The report can be fetched through its persisted ID.
      if (task.value && !isAiTaskActive(task.value)) {
        error.value = ''
        return
      }
      error.value = cause instanceof Error ? cause.message : '实时连接中断，正在恢复'
      // Reconnect only the observer. Never resubmit a question or duplicate model calls.
      if (!(cause instanceof RequestError && [401, 403, 404].includes(cause.httpStatus ?? 0)))
        timer = setTimeout(
          () => {
            void connect()
          },
          Math.min(1000 * 2 ** reconnects++, 15_000),
        )
    } finally {
      if (current === sequence) loading.value = false
    }
  }
  function follow(conversationId: string, id: string, initial?: AiTask) {
    stop()
    owner = conversationId
    taskId = id
    const previous = cache.get(conversationId)
    task.value = initial ?? (previous?.id === id ? previous : null)
    error.value = ''
    draft.value = ''
    streamedReport.value = null
    reconnects = 0
    if (initial) cache.set(conversationId, initial)
    void connect()
  }
  function retry() {
    clearTimeout(timer)
    void connect()
  }
  async function cancel() {
    if (!task.value || !active.value || cancelling.value) return
    const id = task.value.id
    stop()
    const current = sequence
    cancelling.value = true
    controller = new AbortController()
    try {
      const value = await cancelAiTask(id, controller.signal)
      if (current !== sequence || value.conversationId !== owner) return
      publish(value)
      error.value = ''
      draft.value = value.result.partialAnswer ?? ''
      if (isAiTaskActive(value))
        timer = setTimeout(() => {
          void connect()
        }, 1800)
    } catch (cause) {
      if (current !== sequence) return
      error.value = cause instanceof Error ? cause.message : '取消失败，可重试'
      timer = setTimeout(() => {
        void connect()
      }, 1800)
    } finally {
      if (current === sequence) cancelling.value = false
    }
  }
  onBeforeUnmount(reset)
  return {
    task,
    active,
    error,
    loading,
    cancelling,
    draft,
    streamedReport,
    follow,
    reset,
    retry,
    cancel,
  }
}
