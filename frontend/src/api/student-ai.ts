import type { ApiResponse } from '../types/api'
import type {
  StudentAiStatus,
  StudentConversation,
  StudentMessage,
  StudentPage,
  StudentResult,
  StudentSubmission,
  StudentTask,
} from '../types/student-ai'
import { apiBaseUrl, envelopeData, request, RequestError } from '../utils/request'
import { clearAuthToken, getAuthToken } from '../utils/auth-session'
import { readSse } from '../utils/sse'

const config = (signal?: AbortSignal) => (signal ? { signal } : {})

const root = '/student/ai'
const segment = encodeURIComponent
export async function getStudentAiStatus(signal?: AbortSignal): Promise<StudentAiStatus> {
  return envelopeData(
    await request.get<ApiResponse<StudentAiStatus>>(`${root}/status`, config(signal)),
  )
}
export async function getStudentRules(signal?: AbortSignal): Promise<StudentResult> {
  return envelopeData(
    await request.get<ApiResponse<StudentResult>>(`${root}/rules`, config(signal)),
  )
}
export async function createStudentConversation(
  signal?: AbortSignal,
): Promise<StudentConversation> {
  return envelopeData(
    await request.post<ApiResponse<StudentConversation>>(
      `${root}/conversations`,
      {},
      config(signal),
    ),
  )
}
export async function getStudentConversations(
  page: number,
  pageSize: number,
  signal?: AbortSignal,
): Promise<StudentPage<StudentConversation>> {
  return envelopeData(
    await request.get<ApiResponse<StudentPage<StudentConversation>>>(`${root}/conversations`, {
      params: { page, pageSize },
      ...config(signal),
    }),
  )
}
export async function getStudentConversation(
  id: string,
  signal?: AbortSignal,
): Promise<StudentConversation> {
  return envelopeData(
    await request.get<ApiResponse<StudentConversation>>(
      `${root}/conversations/${segment(id)}`,
      config(signal),
    ),
  )
}
export async function getStudentMessages(
  id: string,
  page: number,
  pageSize: number,
  signal?: AbortSignal,
): Promise<StudentPage<StudentMessage>> {
  return envelopeData(
    await request.get<ApiResponse<StudentPage<StudentMessage>>>(
      `${root}/conversations/${segment(id)}/messages`,
      { params: { page, pageSize }, ...config(signal) },
    ),
  )
}
export function studentSubmissionBody(input: StudentSubmission): StudentSubmission {
  // Choices are resolved by the server; never forward a query or arbitrary properties.
  return {
    content: input.content,
    requestId: input.requestId,
    ...(input.choiceId ? { choiceId: input.choiceId } : {}),
  }
}
export async function sendStudentMessage(
  id: string,
  input: StudentSubmission,
  signal?: AbortSignal,
): Promise<StudentTask> {
  return envelopeData(
    await request.post<ApiResponse<StudentTask>>(
      `${root}/conversations/${segment(id)}/messages`,
      studentSubmissionBody(input),
      config(signal),
    ),
  )
}
export async function getStudentTask(id: string, signal?: AbortSignal): Promise<StudentTask> {
  return envelopeData(
    await request.get<ApiResponse<StudentTask>>(`${root}/tasks/${segment(id)}`, config(signal)),
  )
}
export async function cancelStudentTask(id: string, signal?: AbortSignal): Promise<StudentTask> {
  return envelopeData(
    await request.post<ApiResponse<StudentTask>>(
      `${root}/tasks/${segment(id)}/cancel`,
      {},
      config(signal),
    ),
  )
}
export async function deleteStudentConversation(id: string, signal?: AbortSignal): Promise<void> {
  await request.delete(`${root}/conversations/${segment(id)}`, config(signal))
}
export async function streamStudentTask(
  id: string,
  receive: (event: string, data: unknown) => void,
  signal: AbortSignal,
): Promise<void> {
  const token = getAuthToken()
  const idle = new AbortController()
  const combined = AbortSignal.any([signal, idle.signal])
  let timer: ReturnType<typeof setTimeout> | undefined
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => idle.abort(), 35_000)
  }
  touch()
  try {
    const response = await fetch(`${apiBaseUrl}${root}/tasks/${segment(id)}/events`, {
      headers: {
        Accept: 'text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: combined,
    })
    combined.throwIfAborted()
    if (!response.ok) {
      if (response.status === 401 && token === getAuthToken()) {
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
    clearTimeout(timer)
  }
}
