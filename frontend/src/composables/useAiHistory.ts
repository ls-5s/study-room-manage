import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { getAiConversations } from '../api/ai'
import type { AiConversationSummary } from '../types/ai'

export function useAiHistory() {
  const items = shallowRef<AiConversationSummary[]>([])
  const search = shallowRef('')
  const loading = shallowRef(false)
  const error = shallowRef('')
  let controller: AbortController | undefined
  let sequence = 0
  let debounce: ReturnType<typeof setTimeout> | undefined

  async function refresh() {
    clearTimeout(debounce)
    const current = ++sequence
    controller?.abort()
    controller = new AbortController()
    loading.value = true
    error.value = ''
    try {
      const conversations: AiConversationSummary[] = []
      const query = search.value.trim()
      const signal = controller.signal
      for (let page = 1; ; page += 1) {
        const result = await getAiConversations(page, 100, query, signal)
        if (current !== sequence) return
        conversations.push(...result.items)
        if (!result.items.length || conversations.length >= result.total) break
      }
      items.value = conversations
    } catch (cause) {
      if (current === sequence)
        error.value = cause instanceof Error ? cause.message : '会话记录加载失败'
    } finally {
      if (current === sequence) loading.value = false
    }
  }

  watch(
    search,
    () => {
      ++sequence
      controller?.abort()
      items.value = []
      loading.value = true
      error.value = ''
      clearTimeout(debounce)
      debounce = setTimeout(() => void refresh(), 300)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    ++sequence
    clearTimeout(debounce)
    controller?.abort()
  })

  return { items, search, loading, error, refresh }
}
