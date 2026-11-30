import { onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'
import { deleteAiReport, getAiReport } from '../api/ai'
import type { AiReport } from '../types/ai'

export function useAiReport(conversationId: Readonly<Ref<string | null>>) {
  const report = shallowRef<AiReport | null>(null)
  const selectedId = shallowRef<string | null>(null)
  const loading = shallowRef(false)
  const deleting = shallowRef(false)
  const error = shallowRef('')
  let controller: AbortController | undefined
  let mutation: AbortController | undefined
  let sequence = 0
  let epoch = 0

  function clear() {
    ++sequence
    ++epoch
    controller?.abort()
    mutation?.abort()
    report.value = null
    selectedId.value = null
    loading.value = false
    deleting.value = false
    error.value = ''
  }
  async function open(id: string) {
    if (deleting.value) return
    const owner = conversationId.value
    const current = ++sequence
    controller?.abort()
    controller = new AbortController()
    selectedId.value = id
    report.value = null
    error.value = ''
    loading.value = true
    try {
      const value = await getAiReport(id, controller.signal)
      if (current !== sequence || owner !== conversationId.value) return
      if (value.conversationId !== owner) throw new Error('报告不属于当前会话')
      report.value = value
    } catch (cause) {
      if (current === sequence)
        error.value = cause instanceof Error ? cause.message : '报告读取失败'
    } finally {
      if (current === sequence) loading.value = false
    }
  }
  function accept(value: AiReport) {
    if (value.conversationId !== conversationId.value) return
    ++sequence
    controller?.abort()
    selectedId.value = value.id
    report.value = value
    loading.value = false
    error.value = ''
  }
  async function remove(): Promise<boolean> {
    if (!report.value || deleting.value) return false
    const id = report.value.id
    const current = epoch
    deleting.value = true
    mutation = new AbortController()
    try {
      await deleteAiReport(id, mutation.signal)
      if (current !== epoch) return false
      clear()
      return true
    } catch (cause) {
      if (current === epoch) error.value = cause instanceof Error ? cause.message : '报告删除失败'
      return false
    } finally {
      if (current === epoch) deleting.value = false
    }
  }
  watch(conversationId, clear)
  onBeforeUnmount(clear)
  return { report, selectedId, loading, deleting, error, open, accept, remove, clear }
}
