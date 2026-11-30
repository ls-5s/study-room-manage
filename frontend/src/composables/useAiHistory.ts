import { onBeforeUnmount, shallowRef, watch } from 'vue'
import { getAiConversations } from '../api/ai'
import type { AiConversationSummary } from '../types/ai'

export function useAiHistory() {
  const items = shallowRef<AiConversationSummary[]>([])
  const search = shallowRef('')
  const page = shallowRef(1)
  const pageSize = 12
  const total = shallowRef(0)
  const loading = shallowRef(false)
  const error = shallowRef('')
  let controller: AbortController | undefined
  let sequence = 0
  let debounce: ReturnType<typeof setTimeout> | undefined

  async function refresh() {
    const current = ++sequence
    controller?.abort()
    controller = new AbortController()
    loading.value = true
    error.value = ''
    try {
      const result = await getAiConversations(
        page.value,
        pageSize,
        search.value.trim(),
        controller.signal,
      )
      if (current !== sequence) return
      items.value = result.items
      total.value = result.total
      if (page.value > 1 && !result.items.length) page.value -= 1
    } catch (cause) {
      if (current === sequence)
        error.value = cause instanceof Error ? cause.message : '会话记录加载失败'
    } finally {
      if (current === sequence) loading.value = false
    }
  }

  watch(search, () => {
    ++sequence
    controller?.abort()
    items.value = []
    total.value = 0
    clearTimeout(debounce)
    debounce = setTimeout(() => {
      if (page.value === 1) void refresh()
      else page.value = 1
    }, 300)
  })
  watch(
    page,
    () => {
      void refresh()
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    ++sequence
    clearTimeout(debounce)
    controller?.abort()
  })

  return { items, search, page, pageSize, total, loading, error, refresh }
}
