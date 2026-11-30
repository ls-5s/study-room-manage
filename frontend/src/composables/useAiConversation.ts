import { computed, onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'
import { getAiConversation, getAiMessages, sendAiMessage } from '../api/ai'
import type { AiConversation, AiMessage } from '../types/ai'
import { useAiTask } from './useAiTask'
import { RequestError } from '../utils/request'

export function useAiConversation(
  selectedId: Readonly<Ref<string | null>>,
  enabled: Readonly<Ref<boolean>>,
) {
  const conversation = shallowRef<AiConversation | null>(null)
  const messages = shallowRef<AiMessage[]>([])
  const page = shallowRef(1)
  const pageSize = 20
  const total = shallowRef(0)
  const loading = shallowRef(false)
  const sending = shallowRef(false)
  const error = shallowRef('')
  const uncertain = shallowRef(false)
  const failedQuestion = shallowRef('')
  const tasks = useAiTask()
  const busy = computed(
    () =>
      sending.value ||
      loading.value ||
      uncertain.value ||
      tasks.active.value ||
      Boolean(conversation.value?.activeTaskId && !tasks.task.value),
  )
  let epoch = 0
  let loadSequence = 0
  let messageSequence = 0
  let loadController: AbortController | undefined
  let messageController: AbortController | undefined
  let sendController: AbortController | undefined

  async function loadMessages(lastPage = false) {
    const id = selectedId.value
    if (!id) return
    const current = ++messageSequence
    const currentEpoch = epoch
    messageController?.abort()
    messageController = new AbortController()
    try {
      let result = await getAiMessages(
        id,
        lastPage ? 1 : page.value,
        pageSize,
        messageController.signal,
      )
      if (current !== messageSequence || currentEpoch !== epoch) return
      if (lastPage && result.total > pageSize) {
        result = await getAiMessages(
          id,
          Math.ceil(result.total / pageSize),
          pageSize,
          messageController.signal,
        )
      }
      if (current !== messageSequence || currentEpoch !== epoch) return
      messages.value = result.items
      total.value = result.total
      page.value = result.page
    } catch (cause) {
      if (current === messageSequence && currentEpoch === epoch)
        error.value = cause instanceof Error ? cause.message : '消息加载失败'
    }
  }

  async function refresh() {
    const id = selectedId.value
    if (!id) return
    const current = ++loadSequence
    const currentEpoch = epoch
    loadController?.abort()
    loadController = new AbortController()
    loading.value = true
    error.value = ''
    try {
      const value = await getAiConversation(id, loadController.signal)
      if (current !== loadSequence || currentEpoch !== epoch) return
      conversation.value = value
      uncertain.value = false
      if (value.activeTaskId) tasks.follow(id, value.activeTaskId)
      else if (tasks.active.value || tasks.error.value) tasks.reset()
      await loadMessages(true)
      if (current !== loadSequence || currentEpoch !== epoch) return
      const last = messages.value.at(-1)
      if (!value.activeTaskId && !tasks.task.value && last?.taskId && last.reply?.state !== 'completed')
        tasks.follow(id, last.taskId)
    } catch (cause) {
      if (current === loadSequence && currentEpoch === epoch)
        error.value = cause instanceof Error ? cause.message : '会话加载失败'
    } finally {
      if (current === loadSequence && currentEpoch === epoch) loading.value = false
    }
  }

  async function send(content: string): Promise<boolean> {
    const question = content.trim()
    const id = selectedId.value
    if (!question || !id || !enabled.value || busy.value || conversation.value?.id !== id)
      return false
    const currentEpoch = epoch
    sending.value = true
    error.value = ''
    failedQuestion.value = question
    sendController = new AbortController()
    try {
      // Each deliberate retry is a new attempt; the task endpoint deduplicates this UUID.
      const task = await sendAiMessage(id, question, crypto.randomUUID(), sendController.signal)
      if (currentEpoch !== epoch || selectedId.value !== id) return false
      conversation.value = { ...conversation.value, activeTaskId: task.id }
      tasks.follow(id, task.id, task)
      failedQuestion.value = ''
      await loadMessages(true)
      return true
    } catch (cause) {
      if (currentEpoch !== epoch) return false
      error.value = cause instanceof Error ? cause.message : '发送失败'
      // The server may have accepted a timed-out POST. Reconcile activeTaskId before
      // enabling another send, so retries cannot silently create concurrent work.
      uncertain.value = !(cause instanceof RequestError && cause.httpStatus && cause.httpStatus >= 400 && cause.httpStatus < 500)
      return false
    } finally {
      if (currentEpoch === epoch) sending.value = false
    }
  }

  watch(
    () => tasks.task.value,
    (task) => {
      if (!task || task.conversationId !== selectedId.value) return
      if (task.state !== 'queued' && task.state !== 'running') {
        if (conversation.value) conversation.value = { ...conversation.value, activeTaskId: null }
        void loadMessages(true)
      }
    },
  )
  watch(
    selectedId,
    () => {
      ++epoch
      ++loadSequence
      ++messageSequence
      loadController?.abort()
      messageController?.abort()
      sendController?.abort()
      tasks.reset()
      conversation.value = null
      messages.value = []
      total.value = 0
      page.value = 1
      loading.value = false
      sending.value = false
      uncertain.value = false
      failedQuestion.value = ''
      error.value = ''
      void refresh()
    },
    { immediate: true },
  )
  function changePage(value: number) {
    page.value = value
    void loadMessages()
  }
  onBeforeUnmount(() => {
    ++epoch
    ++loadSequence
    ++messageSequence
    loadController?.abort()
    messageController?.abort()
    sendController?.abort()
  })
  return {
    conversation,
    messages,
    page,
    pageSize,
    total,
    loading,
    sending,
    busy,
    error,
    uncertain,
    failedQuestion,
    tasks,
    refresh,
    send,
    changePage,
  }
}
