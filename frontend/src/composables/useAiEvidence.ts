import { onBeforeUnmount, shallowRef, watch, type Ref } from 'vue'
import { getAiEvidence } from '../api/ai'
import type { AiEvidencePage } from '../types/ai'

export function useAiEvidence(reportId: Readonly<Ref<string>>, evidenceId: Readonly<Ref<string>>) {
  const page = shallowRef(1)
  const pageSize = 20
  const data = shallowRef<AiEvidencePage | null>(null)
  const loading = shallowRef(false)
  const error = shallowRef('')
  let controller: AbortController | undefined
  let sequence = 0

  async function load() {
    const current = ++sequence
    controller?.abort()
    controller = new AbortController()
    loading.value = true
    error.value = ''
    data.value = null
    try {
      const value = await getAiEvidence(
        reportId.value,
        evidenceId.value,
        page.value,
        pageSize,
        controller.signal,
      )
      if (current === sequence) data.value = value
    } catch (cause) {
      if (current === sequence)
        error.value = cause instanceof Error ? cause.message : '证据加载失败'
    } finally {
      if (current === sequence) loading.value = false
    }
  }
  watch(
    [reportId, evidenceId],
    () => {
      if (page.value !== 1) page.value = 1
      else void load()
    },
    { immediate: true },
  )
  watch(page, () => {
    void load()
  })
  onBeforeUnmount(() => {
    ++sequence
    controller?.abort()
  })
  return { page, pageSize, data, loading, error, load }
}
