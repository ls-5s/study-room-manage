import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createRenderer, shallowRef, nextTick } from 'vue'

test('学生助手 API 和恢复流程', async (t) => {
  const storage = new Map()
  const sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  }
  globalThis.window = {
    sessionStorage,
    location: { pathname: '/ai-assistant', search: '', assign: () => {} },
  }
  globalThis.sessionStorage = sessionStorage
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-student-ai-test',
    root: fileURLToPath(new globalThis.URL('..', import.meta.url)),
    server: { middlewareMode: true, watch: null },
    appType: 'custom',
  })
  const api = await server.ssrLoadModule('/src/api/student-ai.ts')
  const { request } = await server.ssrLoadModule('/src/utils/request.ts')
  const { useStudentAiTask } = await server.ssrLoadModule('/src/composables/useStudentAiTask.ts')
  const { useStudentAiConversation } = await server.ssrLoadModule(
    '/src/composables/useStudentAiConversation.ts',
  )
  const { useStudentAiHistory } = await server.ssrLoadModule(
    '/src/composables/useStudentAiHistory.ts',
  )
  const { writeStudentSnapshot, readStudentSnapshot } = await server.ssrLoadModule(
    '/src/utils/student-ai.ts',
  )
  const { RequestError } = await server.ssrLoadModule('/src/utils/request.ts')
  const originalFetch = globalThis.fetch
  const renderer = createRenderer({
    createComment: () => ({}),
    createText: () => ({}),
    createElement: () => ({}),
    insert: () => {},
    remove: () => {},
    setText: () => {},
    setElementText: () => {},
    patchProp: () => {},
    parentNode: () => null,
    nextSibling: () => null,
  })
  const mount = (setup) => {
    let value
    const app = renderer.createApp({
      setup() {
        value = setup()
        return () => null
      },
    })
    app.mount({})
    return { value, unmount: () => app.unmount() }
  }
  const flush = async () => {
    for (let i = 0; i < 12; i++) {
      await nextTick()
      await nextTurn()
    }
  }
  const task = (state = 'running') => ({
    id: 'task1',
    conversationId: 'conversation1',
    messageId: 'message1',
    state,
    progress: '',
    result: null,
    errorCode: null,
    errorMessage: null,
    createdAt: '2026-12-02T10:00:00+08:00',
    updatedAt: '2026-12-02T10:00:00+08:00',
  })
  const conversation = (activeTaskId = null) => ({
    id: 'conversation1',
    title: '找座位',
    context: {},
    activeTaskId,
    createdAt: '',
    updatedAt: '',
  })
  let calls = []
  let handler = () => null
  request.defaults.adapter = async (config) => {
    calls.push({
      method: config.method,
      url: config.url,
      data: config.data ? JSON.parse(config.data) : undefined,
      params: config.params,
      signal: config.signal,
    })
    const data = await handler(config)
    return {
      data: { code: 'OK', message: '', data },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  t.after(async () => {
    globalThis.fetch = originalFetch
    delete globalThis.window
    delete globalThis.sessionStorage
    await server.close()
  })

  await t.test(
    '澄清只发送 label/choiceId/requestId，丢弃客户端 query，GET 分页及规则不依赖模型',
    async () => {
      calls = []
      handler = () => task()
      await api.sendStudentMessage('conversation/1', {
        content: '实际时段 14:00–18:00',
        requestId: 'request1',
        choiceId: 'slot-choice',
        query: { intent: 'rules' },
      })
      assert.equal(calls[0].url, '/student/ai/conversations/conversation%2F1/messages')
      assert.deepEqual(calls[0].data, {
        content: '实际时段 14:00–18:00',
        requestId: 'request1',
        choiceId: 'slot-choice',
      })
      await api.getStudentConversations(3, 20)
      await api.getStudentMessages('conversation1', 4, 20)
      await api.getStudentRules()
      assert.deepEqual(calls[1].params, { page: 3, pageSize: 20 })
      assert.deepEqual(calls[2].params, { page: 4, pageSize: 20 })
      assert.equal(calls[3].url, '/student/ai/rules')
      assert.equal(calls[3].method, 'get')
    },
  )

  await t.test('SSE 认证使用现有会话，处理分块 task/done，不生成草稿', async () => {
    storage.set('study-room-access-token', 'student-token')
    const events = []
    let fetchOptions
    globalThis.fetch = async (url, options) => {
      fetchOptions = { url, ...options }
      const text = `event: task\ndata: ${JSON.stringify(task('completed'))}\n\nevent: done\ndata: {"taskId":"task1"}\n\n`
      return new globalThis.Response(
        new globalThis.ReadableStream({
          start(controller) {
            controller.enqueue(new globalThis.TextEncoder().encode(text.slice(0, 33)))
            controller.enqueue(new globalThis.TextEncoder().encode(text.slice(33)))
            controller.close()
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      )
    }
    await api.streamStudentTask(
      'task1',
      (event, data) => events.push([event, data]),
      new globalThis.AbortController().signal,
    )
    assert.equal(fetchOptions.headers.Authorization, 'Bearer student-token')
    assert.equal(fetchOptions.url, '/api/v1/student/ai/tasks/task1/events')
    assert.deepEqual(
      events.map(([event]) => event),
      ['task', 'done'],
    )
  })

  await t.test('SSE 提前 EOF 或提前 done 均重试 GET；不会重发消息 POST', async (sub) => {
    for (const earlyDone of [false, true]) {
      calls = []
      let gets = 0
      handler = () => task(++gets === 1 ? 'running' : 'completed')
      globalThis.fetch = async () =>
        new globalThis.Response(earlyDone ? 'event: done\ndata: {}\n\n' : '', {
          headers: { 'Content-Type': 'text/event-stream' },
        })
      sub.mock.timers.enable({ apis: ['setTimeout'] })
      const mounted = mount(useStudentAiTask)
      mounted.value.follow('conversation1', 'task1')
      await flush()
      assert.equal(mounted.value.active.value, true)
      assert.equal(mounted.value.reconnecting.value, true)
      sub.mock.timers.tick(1000)
      await flush()
      assert.equal(mounted.value.task.value.state, 'completed')
      assert.ok(calls.length >= 2)
      assert.ok(
        calls.every((call) => call.method === 'get' && call.url === '/student/ai/tasks/task1'),
      )
      mounted.unmount()
      sub.mock.timers.reset()
    }
  })

  await t.test('恢复持久化 activeTaskId，历史消息读取末页且可翻回第一页', async () => {
    calls = []
    handler = (config) => {
      if (config.url.endsWith('/messages'))
        return { items: [], total: 41, page: config.params.page, pageSize: 20 }
      if (config.url.includes('/tasks/')) return task('completed')
      return conversation('task1')
    }
    const mounted = mount(() =>
      useStudentAiConversation('restore-owner', shallowRef('conversation1'), shallowRef(true)),
    )
    await flush()
    assert.ok(calls.some((call) => call.url === '/student/ai/tasks/task1'))
    assert.ok(calls.some((call) => call.params?.page === 3))
    await mounted.value.refresh(1)
    assert.equal(mounted.value.page.value, 1)
    mounted.unmount()
  })

  await t.test('任务结束通知会话历史刷新，澄清、完成、失败和停止均清除处理中状态', async () => {
    for (const state of ['needs_clarification', 'completed', 'failed', 'cancelled']) {
      let current = task('running')
      let settled = 0
      let push
      handler = (config) => {
        if (config.url.includes('/tasks/')) return current
        if (config.url.endsWith('/messages')) return { items: [], total: 0, page: 1, pageSize: 20 }
        return conversation(current.state === 'running' ? 'task1' : null)
      }
      globalThis.fetch = async (_url, options) =>
        new globalThis.Response(
          new globalThis.ReadableStream({
            start(controller) {
              push = (value) => {
                current = value
                controller.enqueue(
                  new globalThis.TextEncoder().encode(
                    `event: task\ndata: ${JSON.stringify(value)}\n\n`,
                  ),
                )
              }
              options.signal.addEventListener('abort', () => controller.close(), { once: true })
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        )
      const mounted = mount(() =>
        useStudentAiConversation(
          'history-settled-owner',
          shallowRef('conversation1'),
          shallowRef(true),
          () => settled++,
        ),
      )
      try {
        await flush()
        assert.equal(mounted.value.busy.value, true)
        assert.equal(settled, 0)
        push(task(state))
        await flush()
        assert.equal(mounted.value.busy.value, false)
        assert.equal(settled, 1, `${state} must refresh the conversation history`)
      } finally {
        mounted.unmount()
      }
    }
  })

  await t.test('停止任务发送取消操作并中止 SSE；终态之后不再重连或提交消息', async (sub) => {
    calls = []
    handler = (config) => (config.url.endsWith('/cancel') ? task('cancelled') : task('running'))
    let streamCancelled = false
    globalThis.fetch = async () =>
      new globalThis.Response(
        new globalThis.ReadableStream({
          start(controller) {
            controller.enqueue(
              new globalThis.TextEncoder().encode(
                `event: task\ndata: ${JSON.stringify(task())}\n\n`,
              ),
            )
          },
          cancel() {
            streamCancelled = true
          },
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      )
    sub.mock.timers.enable({ apis: ['setTimeout'] })
    const mounted = mount(useStudentAiTask)
    mounted.value.follow('conversation1', 'task1')
    await flush()
    await mounted.value.cancel()
    await flush()
    assert.equal(mounted.value.task.value.state, 'cancelled')
    assert.equal(mounted.value.active.value, false)
    assert.equal(streamCancelled, true)
    const count = calls.length
    sub.mock.timers.tick(30_000)
    await flush()
    assert.equal(calls.length, count)
    assert.deepEqual(
      calls.filter((call) => call.method === 'post').map((call) => call.url),
      ['/student/ai/tasks/task1/cancel'],
    )
    mounted.unmount()
    sub.mock.timers.reset()
  })

  await t.test('发送被限流后核对记录仍保留错误提示，允许稍后重新发送', async () => {
    calls = []
    handler = (config) => {
      if (config.method === 'post')
        throw new RequestError('business', {
          httpStatus: 429,
          message: '查询提交过于频繁，请一分钟后重试',
        })
      if (config.url.endsWith('/messages')) return { items: [], total: 0, page: 1, pageSize: 20 }
      return conversation()
    }
    const mounted = mount(() =>
      useStudentAiConversation('limited-owner', shallowRef('conversation1'), shallowRef(true)),
    )
    await flush()
    assert.equal(await mounted.value.send('明天下午还有座吗'), false)
    assert.match(mounted.value.error.value, /过于频繁.*一分钟/)
    assert.equal(mounted.value.pending.value, null)
    assert.equal(mounted.value.busy.value, false)
    assert.equal(calls.filter((call) => call.method === 'post').length, 1)
    mounted.unmount()
  })

  await t.test('不确定发送持久保留同一幂等编号；GET 全分页核对找到任务后解除阻塞', async () => {
    calls = []
    let accepted = false
    let requestId = ''
    handler = (config) => {
      if (config.method === 'post') {
        requestId = JSON.parse(config.data).requestId
        throw new RequestError('timeout')
      }
      if (config.url.endsWith('/messages'))
        return {
          items:
            accepted && config.params.page === 1
              ? [
                  {
                    id: 'message1',
                    conversationId: 'conversation1',
                    requestId,
                    content: '下午',
                    task: task('completed'),
                  },
                ]
              : [],
          total: accepted ? 21 : 0,
          page: config.params.page,
          pageSize: 20,
        }
      return conversation()
    }
    const mounted = mount(() =>
      useStudentAiConversation('uncertain-owner', shallowRef('conversation1'), shallowRef(true)),
    )
    await flush()
    await mounted.value.send('下午', {
      id: 'choice-actual-slot',
      label: '14:00–18:00',
      query: { intent: 'find_seats' },
    })
    assert.equal(mounted.value.pending.value.requestId, requestId)
    assert.equal(readStudentSnapshot('uncertain-owner').pending.conversation1.requestId, requestId)
    await mounted.value.refresh()
    assert.equal(mounted.value.pending.value.requestId, requestId)
    accepted = true
    await mounted.value.retryPending()
    assert.equal(mounted.value.pending.value, null)
    assert.equal(calls.filter((call) => call.method === 'post').length, 1)
    assert.deepEqual(calls.find((call) => call.method === 'post').data, {
      content: '14:00–18:00',
      requestId,
      choiceId: 'choice-actual-slot',
    })
    mounted.unmount()
  })

  await t.test(
    '请求未到后端可由用户显式重试原请求，跨刷新保留 content/choiceId/requestId，绝不自动重发',
    async () => {
      calls = []
      let attempts = 0
      let accepted = false
      let original
      handler = (config) => {
        if (config.method === 'post') {
          attempts++
          const body = JSON.parse(config.data)
          original ??= body
          assert.deepEqual(body, original)
          if (attempts < 3) throw new RequestError('network')
          accepted = true
          return task('completed')
        }
        if (config.url.endsWith('/messages'))
          return {
            items: accepted
              ? [
                  {
                    id: 'message1',
                    conversationId: 'conversation1',
                    content: original.content,
                    requestId: original.requestId,
                    task: task('completed'),
                  },
                ]
              : [],
            total: accepted ? 1 : 0,
            page: 1,
            pageSize: 20,
          }
        return conversation()
      }
      const first = mount(() =>
        useStudentAiConversation(
          'manual-retry-owner',
          shallowRef('conversation1'),
          shallowRef(true),
        ),
      )
      await flush()
      await first.value.send('选下午', {
        id: 'actual-slot1',
        label: '下午 14:00–18:00',
        query: { intent: 'find_seats' },
      })
      await first.value.refresh()
      assert.equal(attempts, 1)
      assert.equal(first.value.busy.value, true)
      first.unmount()
      const restored = mount(() =>
        useStudentAiConversation(
          'manual-retry-owner',
          shallowRef('conversation1'),
          shallowRef(true),
        ),
      )
      await flush()
      assert.equal(attempts, 1)
      assert.deepEqual(restored.value.pending.value, original)
      assert.equal(await restored.value.retryPending(), false)
      assert.equal(attempts, 2)
      assert.deepEqual(restored.value.pending.value, original)
      assert.equal(await restored.value.retryPending(), true)
      await flush()
      assert.equal(attempts, 3)
      assert.equal(restored.value.pending.value, null)
      assert.equal(restored.value.busy.value, false)
      assert.equal(restored.value.messages.value.length, 1)
      restored.unmount()
    },
  )

  await t.test('历史记录继续请求下一页，账号组件卸载中止请求并拒绝迟到响应', async () => {
    calls = []
    handler = (config) => ({
      items: [{ ...conversation(), id: `conversation${config.params.page}` }],
      total: 2,
      page: config.params.page,
      pageSize: 1,
    })
    const mounted = mount(() => useStudentAiHistory('history-owner'))
    await flush()
    await mounted.value.load()
    assert.equal(mounted.value.items.value.length, 2)
    assert.ok(calls.some((call) => call.params.page === 2))
    let resolve
    handler = () =>
      new Promise((done) => {
        resolve = done
      })
    const reading = mounted.value.load(true)
    await flush()
    const last = calls.at(-1)
    mounted.unmount()
    assert.equal(last.signal.aborted, true)
    resolve({ items: [], total: 0, page: 1, pageSize: 20 })
    await reading
    assert.equal(mounted.value.items.value.length, 2)
    writeStudentSnapshot('history-owner', { selectedId: null, pending: {} })
  })
})
