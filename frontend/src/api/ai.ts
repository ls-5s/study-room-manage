import type { AxiosRequestConfig } from 'axios'
import type { ApiResponse } from '../types/api'
import type {
  AiStatus,
  AiConversationSummary,
  AiConversation,
  AiConversationPage,
  AiMessagePage,
  AiTask,
  AiReport,
  AiEvidencePage,
} from '../types/ai'
import { apiBaseUrl, envelopeData, request, RequestError } from '../utils/request'
import { clearAuthToken, getAuthToken } from '../utils/auth-session'
import { readSse } from '../utils/sse'

const root = '/admin/ai'
const segment = encodeURIComponent
export async function streamAiTask(
  id: string,
  receive: (event: string, data: unknown) => void,
  signal: AbortSignal,
): Promise<void> {
  const token = getAuthToken()
  const idle = new AbortController()
  const combined = AbortSignal.any([signal, idle.signal])
  let timer: ReturnType<typeof setTimeout>
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => idle.abort(), 35_000)
  }
  touch()
  try {
    const response = await fetch(apiBaseUrl + root + '/tasks/' + segment(id) + '/events', {
      headers: {
        Accept: 'text/event-stream',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      signal: combined,
    })
    if (!response.ok) {
      if (response.status === 401) {
        clearAuthToken()
        window.location.assign(
          '/login?redirect=' +
            encodeURIComponent(window.location.pathname + window.location.search),
        )
      }
      throw new RequestError('http', { httpStatus: response.status })
    }
    if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body)
      throw new Error('实时响应格式异常')
    await readSse(
      response.body,
      (event, data) => {
        touch()
        receive(event, data)
      },
      combined,
    )
  } finally {
    clearTimeout(timer!)
  }
}
function config(
  signal?: AbortSignal,
  params?: Record<string, string | number>,
): AxiosRequestConfig {
  return { ...(signal ? { signal } : {}), ...(params ? { params } : {}) }
}

export async function getAiStatus(signal?: AbortSignal): Promise<AiStatus> {
  return envelopeData(await request.get<ApiResponse<AiStatus>>(`${root}/status`, config(signal)))
}
export async function createAiConversation(signal?: AbortSignal): Promise<AiConversationSummary> {
  return envelopeData(
    await request.post<ApiResponse<AiConversationSummary>>(
      `${root}/conversations`,
      {},
      config(signal),
    ),
  )
}
export async function getAiConversations(
  page: number,
  pageSize: number,
  search: string,
  signal?: AbortSignal,
): Promise<AiConversationPage> {
  return envelopeData(
    await request.get<ApiResponse<AiConversationPage>>(
      `${root}/conversations`,
      config(signal, { page, pageSize, search }),
    ),
  )
}
export async function getAiConversation(id: string, signal?: AbortSignal): Promise<AiConversation> {
  return envelopeData(
    await request.get<ApiResponse<AiConversation>>(
      `${root}/conversations/${segment(id)}`,
      config(signal),
    ),
  )
}
export async function getAiMessages(
  id: string,
  page: number,
  pageSize: number,
  signal?: AbortSignal,
): Promise<AiMessagePage> {
  return envelopeData(
    await request.get<ApiResponse<AiMessagePage>>(
      `${root}/conversations/${segment(id)}/messages`,
      config(signal, { page, pageSize }),
    ),
  )
}
export async function sendAiMessage(
  id: string,
  content: string,
  requestId: string,
  signal?: AbortSignal,
): Promise<AiTask> {
  return envelopeData(
    await request.post<ApiResponse<AiTask>>(
      `${root}/conversations/${segment(id)}/messages`,
      { content, requestId },
      config(signal),
    ),
  )
}
export async function getAiTask(id: string, signal?: AbortSignal): Promise<AiTask> {
  return envelopeData(
    await request.get<ApiResponse<AiTask>>(`${root}/tasks/${segment(id)}`, config(signal)),
  )
}
export async function cancelAiTask(id: string, signal?: AbortSignal): Promise<AiTask> {
  return envelopeData(
    await request.post<ApiResponse<AiTask>>(
      `${root}/tasks/${segment(id)}/cancel`,
      {},
      config(signal),
    ),
  )
}
export async function getAiReport(id: string, signal?: AbortSignal): Promise<AiReport> {
  return envelopeData(
    await request.get<ApiResponse<AiReport>>(`${root}/reports/${segment(id)}`, config(signal)),
  )
}
export async function getAiEvidence(
  reportId: string,
  evidenceId: string,
  page: number,
  pageSize: number,
  signal?: AbortSignal,
): Promise<AiEvidencePage> {
  return envelopeData(
    await request.get<ApiResponse<AiEvidencePage>>(
      `${root}/reports/${segment(reportId)}/evidence/${segment(evidenceId)}`,
      config(signal, { page, pageSize }),
    ),
  )
}
export async function deleteAiConversation(
  id: string,
  signal?: AbortSignal,
): Promise<{ deleted: true }> {
  return envelopeData(
    await request.delete<ApiResponse<{ deleted: true }>>(
      `${root}/conversations/${segment(id)}`,
      config(signal),
    ),
  )
}
export async function deleteAiReport(id: string, signal?: AbortSignal): Promise<{ deleted: true }> {
  return envelopeData(
    await request.delete<ApiResponse<{ deleted: true }>>(
      `${root}/reports/${segment(id)}`,
      config(signal),
    ),
  )
}
