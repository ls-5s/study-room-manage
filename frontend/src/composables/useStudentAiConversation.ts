import { computed, onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'
import { getStudentConversation, getStudentMessages, sendStudentMessage } from '../api/student-ai'
import type {
  StudentChoice,
  StudentConversation,
  StudentMessage,
  StudentSubmission,
} from '../types/student-ai'
import { RequestError } from '../utils/request'
import { isStudentTaskActive, readStudentSnapshot, writeStudentSnapshot } from '../utils/student-ai'
import { useStudentAiTask } from './useStudentAiTask'

export function useStudentAiConversation(
  owner: string,
  selectedId: Readonly<Ref<string | null>>,
  enabled: Readonly<Ref<boolean>>,
  onSettled?: () => void,
) {
  const conversation = shallowRef<StudentConversation | null>(null)
  const messages = shallowRef<StudentMessage[]>([])
  const loading = shallowRef(false)
  const sending = shallowRef(false)
  const error = shallowRef('')
  const pending = shallowRef<StudentSubmission | null>(null)
  const page = shallowRef(1)
  const total = shallowRef(0)
  const pageSize = 20
  const tasks = useStudentAiTask()
  const busy = computed(
    () =>
      loading.value ||
      sending.value ||
      Boolean(pending.value) ||
      tasks.active.value ||
      Boolean(conversation.value?.activeTaskId),
  )
  let epoch = 0
  let controller = new AbortController()
  let readController: AbortController | undefined
  let readSequence = 0

  function savePending(value: StudentSubmission | null) {
    const id = selectedId.value
    pending.value = value
    if (!id) return
    const snapshot = readStudentSnapshot(owner)
    if (value) snapshot.pending[id] = value
    else delete snapshot.pending[id]
    writeStudentSnapshot(owner, snapshot)
  }
  async function refresh(targetPage?: number) {
    const id = selectedId.value
    if (!id || sending.value) return
    const currentEpoch = epoch
    const sequence = ++readSequence
    readController?.abort()
    readController = new AbortController()
    const signal = AbortSignal.any([controller.signal, readController.signal])
    const valid = () => currentEpoch === epoch && sequence === readSequence && !signal.aborted
    loading.value = true
    error.value = ''
    try {
      const value = await getStudentConversation(id, signal)
      let result = await getStudentMessages(id, targetPage ?? 1, pageSize, signal)
      if (!valid()) return
      if (targetPage === undefined && result.total > pageSize)
        result = await getStudentMessages(id, Math.ceil(result.total / pageSize), pageSize, signal)
      if (!valid()) return
      // A timed-out submission may already have finished. Search all chronological
      // pages by requestId before allowing another submission; never POST on recovery.
      if (pending.value) {
        const requestId = pending.value.requestId
        let found = result.items.find((item) => item.requestId === requestId)
        for (let next = 1; !found && next <= Math.ceil(result.total / pageSize); next++) {
          if (next === result.page) continue
          const older = await getStudentMessages(id, next, pageSize, signal)
          if (!valid()) return
          found = older.items.find((item) => item.requestId === requestId)
        }
        if (found) {
          savePending(null)
          if (isStudentTaskActive(found.task)) tasks.follow(id, found.task.id, found.task)
        }
      }
      if (!valid()) return
      conversation.value = value
      messages.value = result.items
      total.value = result.total
      page.value = result.page
      if (value.activeTaskId && tasks.task.value?.id !== value.activeTaskId)
        tasks.follow(id, value.activeTaskId)
      else if (!value.activeTaskId && !tasks.active.value) {
        const last = result.items.at(-1)?.task
        if (last && isStudentTaskActive(last)) tasks.follow(id, last.id, last)
      }
    } catch (cause) {
      if (valid()) error.value = cause instanceof Error ? cause.message : '对话加载失败'
    } finally {
      if (valid()) loading.value = false
    }
  }
  async function send(content: string, choice?: StudentChoice): Promise<boolean> {
    const id = selectedId.value
    const text = choice ? choice.label : content.trim()
    if (!id || !text || !enabled.value || busy.value || conversation.value?.id !== id) return false
    const submission: StudentSubmission = {
      content: text,
      requestId: crypto.randomUUID(),
      ...(choice ? { choiceId: choice.id } : {}),
    }
    return postSubmission(submission)
  }
  async function retryPending(): Promise<boolean> {
    const original = pending.value
    const currentEpoch = epoch
    if (
      !original ||
      !enabled.value ||
      sending.value ||
      loading.value ||
      tasks.active.value ||
      conversation.value?.activeTaskId
    )
      return false
    // This POST is only reachable by a deliberate user action. Reconcile first:
    // the previous attempt may have been accepted since the last GET.
    await refresh()
    if (
      currentEpoch !== epoch ||
      error.value ||
      pending.value?.requestId !== original.requestId ||
      sending.value ||
      tasks.active.value ||
      conversation.value?.activeTaskId
    )
      return false
    return postSubmission(original)
  }
  async function postSubmission(submission: StudentSubmission): Promise<boolean> {
    const id = selectedId.value
    if (!id || conversation.value?.id !== id) return false
    const currentEpoch = epoch
    // Persist before the POST. Aborting a request does not prove it was rejected.
    savePending(submission)
    sending.value = true
    error.value = ''
    let accepted = false
    let submissionError = ''
    try {
      const value = await sendStudentMessage(id, submission, controller.signal)
      if (currentEpoch !== epoch) return false
      savePending(null)
      conversation.value = {
        ...conversation.value!,
        activeTaskId: isStudentTaskActive(value) ? value.id : null,
      }
      messages.value = [
        ...messages.value,
        {
          id: value.messageId,
          conversationId: id,
          content: submission.content,
          requestId: submission.requestId,
          createdAt: value.createdAt,
          task: value,
        },
      ]
      tasks.follow(id, value.id, value)
      accepted = true
    } catch (cause) {
      if (currentEpoch !== epoch) return false
      submissionError = cause instanceof Error ? cause.message : '发送结果待确认'
      error.value = submissionError
      if (
        cause instanceof RequestError &&
        cause.httpStatus &&
        cause.httpStatus >= 400 &&
        cause.httpStatus < 500 &&
        cause.httpStatus !== 408
      )
        savePending(null)
    } finally {
      if (currentEpoch === epoch) sending.value = false
    }
    if (currentEpoch === epoch) {
      await refresh()
      if (currentEpoch === epoch && submissionError) error.value = submissionError
    }
    return accepted
  }
  watch(tasks.task, (value) => {
    if (!value || value.conversationId !== selectedId.value) return
    messages.value = messages.value.map((item) =>
      item.task.id === value.id ? { ...item, task: value } : item,
    )
    if (!isStudentTaskActive(value) && conversation.value) {
      conversation.value = {
        ...conversation.value,
        activeTaskId: null,
        context: value.result?.context ?? conversation.value.context,
      }
      void refresh(page.value)
      onSettled?.()
    }
  })
  watch(
    selectedId,
    () => {
      ++epoch
      ++readSequence
      controller.abort()
      readController?.abort()
      controller = new AbortController()
      tasks.reset()
      conversation.value = null
      messages.value = []
      loading.value = false
      sending.value = false
      error.value = ''
      total.value = 0
      page.value = 1
      pending.value = selectedId.value
        ? (readStudentSnapshot(owner).pending[selectedId.value] ?? null)
        : null
      void refresh()
    },
    { immediate: true, flush: 'sync' },
  )
  onBeforeUnmount(() => {
    ++epoch
    ++readSequence
    controller.abort()
    readController?.abort()
  })
  return {
    conversation,
    messages,
    loading,
    sending,
    error,
    pending,
    page,
    total,
    pageSize,
    busy,
    tasks,
    refresh,
    send,
    retryPending,
  }
}
