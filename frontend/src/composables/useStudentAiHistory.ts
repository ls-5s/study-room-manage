import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import {
  createStudentConversation,
  deleteStudentConversation,
  getStudentConversations,
} from '../api/student-ai'
import type { StudentConversation } from '../types/student-ai'
import { readStudentSnapshot, writeStudentSnapshot } from '../utils/student-ai'

export function useStudentAiHistory(owner: string) {
  const items = shallowRef<StudentConversation[]>([])
  const selectedId = shallowRef<string | null>(readStudentSnapshot(owner).selectedId)
  const loading = shallowRef(false)
  const mutating = shallowRef(false)
  const error = shallowRef('')
  const total = shallowRef(0)
  const page = shallowRef(0)
  const hasMore = computed(() => items.value.length < total.value)
  const lifetime = new AbortController()
  let readController: AbortController | undefined
  let sequence = 0

  function select(id: string | null) {
    selectedId.value = id
  }
  async function load(reset = false) {
    if (loading.value && !reset) return
    const current = ++sequence
    readController?.abort()
    readController = new AbortController()
    const signal = AbortSignal.any([lifetime.signal, readController.signal])
    loading.value = true
    error.value = ''
    try {
      const result = await getStudentConversations(reset ? 1 : page.value + 1, 20, signal)
      if (current !== sequence || lifetime.signal.aborted) return
      items.value = reset
        ? result.items
        : [...new Map([...items.value, ...result.items].map((item) => [item.id, item])).values()]
      page.value = result.page
      total.value = result.total
    } catch (cause) {
      if (current === sequence && !signal.aborted)
        error.value = cause instanceof Error ? cause.message : '历史记录加载失败'
    } finally {
      if (current === sequence) loading.value = false
    }
  }
  async function create() {
    if (mutating.value) return
    mutating.value = true
    error.value = ''
    try {
      const value = await createStudentConversation(lifetime.signal)
      if (lifetime.signal.aborted) return
      select(value.id)
      void load(true)
      return value.id
    } catch (cause) {
      if (!lifetime.signal.aborted)
        error.value = cause instanceof Error ? cause.message : '创建对话失败'
    } finally {
      mutating.value = false
    }
  }
  async function remove(id: string) {
    if (mutating.value) return
    mutating.value = true
    error.value = ''
    try {
      await deleteStudentConversation(id, lifetime.signal)
      if (lifetime.signal.aborted) return
      if (selectedId.value === id) select(null)
      const snapshot = readStudentSnapshot(owner)
      delete snapshot.pending[id]
      writeStudentSnapshot(owner, snapshot)
      await load(true)
    } catch (cause) {
      if (!lifetime.signal.aborted)
        error.value = cause instanceof Error ? cause.message : '删除失败'
    } finally {
      mutating.value = false
    }
  }
  watch(
    selectedId,
    (id) => writeStudentSnapshot(owner, { ...readStudentSnapshot(owner), selectedId: id }),
    { flush: 'sync' },
  )
  void load(true)
  onBeforeUnmount(() => {
    ++sequence
    lifetime.abort()
    readController?.abort()
  })
  return { items, selectedId, loading, mutating, error, hasMore, select, load, create, remove }
}
