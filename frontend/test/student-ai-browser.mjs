import assert from 'node:assert/strict'
/* global document, sessionStorage, getComputedStyle, window */
import { fileURLToPath, URL } from 'node:url'
import { createRequire } from 'node:module'
import process from 'node:process'
import console from 'node:console'
import { mkdir } from 'node:fs/promises'
import { preview } from 'vite'

// Use an installed Playwright package, including the desktop bundled runtime.
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.STUDENT_AI_PLAYWRIGHT || 'playwright')
const root = fileURLToPath(new URL('..', import.meta.url))
const server = await preview({
  root,
  preview: { host: '127.0.0.1', port: 43189, strictPort: true },
})
const browser = await chromium.launch({
  headless: true,
  ...(process.env.STUDENT_AI_BROWSER ? { executablePath: process.env.STUDENT_AI_BROWSER } : {}),
})
const output =
  process.env.STUDENT_AI_OUTPUT ||
  fileURLToPath(new URL('../../output/playwright/student-ai/', import.meta.url))
await mkdir(output, { recursive: true })
const origin = 'http://127.0.0.1:43189'
const profile = {
  id: 'student1',
  studentNo: '20260001',
  username: 'student',
  displayName: '测试同学',
  role: 'student',
  status: 'active',
  restrictionUntil: null,
  email: null,
  phone: null,
  avatarUrl: null,
  violationCount: 0,
}
const date = '2099-12-03'
const stamp = '2026-12-02T10:00:00+08:00'
const options = [
  {
    id: 'actual-afternoon-slot',
    label: '下午 14:00–18:00',
    query: { intent: 'find_seats', date, slotId: 'slot1' },
  },
]
const candidate = {
  id: 'candidate1',
  roomId: 'room1',
  roomName: '图书馆阅览室',
  roomLocation: '图书馆二楼',
  seatId: 'seat1',
  seatNo: 'A01',
  slotId: 'slot1',
  date,
  startAt: `${date}T14:00:00+08:00`,
  endAt: `${date}T18:00:00+08:00`,
  reasons: ['靠窗，远离门口'],
  limitations: ['以实时座位状态为准'],
}
const result = {
  answer:
    '找到了适合你的座位。<script>不应执行</script>' +
    '移动端长消息验收：请核对日期、时段及座位状态，以确认页为准。'.repeat(80),
  generatedAt: stamp,
  context: { query: options[0].query, pendingChoices: options },
  facts: {},
  clarification: { question: '请选择实际开放时段', options },
  candidates: Array.from({ length: 4 }, (_, i) => ({
    ...candidate,
    id: `candidate${i}`,
    seatNo: `A0${i + 1}`,
  })),
  reservations: [
    {
      id: 'reservation1',
      roomId: 'room1',
      roomName: candidate.roomName,
      roomLocation: candidate.roomLocation,
      seatId: 'seat1',
      seatNo: 'A01',
      reserveDate: date,
      startAt: candidate.startAt,
      endAt: candidate.endAt,
      status: 'pending',
      checkInWindow: { openAt: candidate.startAt, deadline: candidate.endAt },
      explanation: '请按时签到',
    },
  ],
  links: [{ label: '手动找座位', path: '/home' }],
}
const makeTask = (state = 'needs_clarification') => ({
  id: 'task1',
  conversationId: 'conversation1',
  messageId: 'message1',
  state,
  progress: state === 'running' ? '正在查询座位' : '',
  result: state === 'running' ? null : result,
  errorCode: null,
  errorMessage: null,
  createdAt: stamp,
  updatedAt: stamp,
})
const calls = []
let enabled = true
let active = false
let outdated = false
let sseCalls = 0
let taskReads = 0
let historical = false
let failSubmission = false
let retriedSubmission = null
const context = await browser.newContext()
await context.addInitScript(() =>
  sessionStorage.setItem('study-room-access-token', 'fixture-token'),
)
await context.route('**/api/v1/**', async (route) => {
  const request = route.request()
  const url = new URL(request.url())
  const path = url.pathname.replace('/api/v1', '')
  const body = request.postDataJSON()
  calls.push({ method: request.method(), path, body })
  const fulfill = (data) => route.fulfill({ json: { code: 'OK', message: '', data } })
  if (path === '/me') return fulfill(profile)
  if (path === '/student/ai/status')
    return fulfill({
      enabled,
      model: 'study-assistant-model-with-a-long-deployment-name-2026-12-02',
      capabilities: [],
    })
  if (path === '/student/ai/rules')
    return fulfill({
      ...result,
      answer: '系统规则：每人每日最多预约两次，请按时签到。',
      candidates: [],
      reservations: [],
      clarification: undefined,
    })
  if (path.endsWith('/events')) {
    sseCalls++
    return route.fulfill({ contentType: 'text/event-stream', body: '' })
  }
  if (path === '/student/ai/tasks/task1') {
    taskReads++
    if (sseCalls) active = false
    return fulfill(makeTask(active ? 'running' : 'needs_clarification'))
  }
  if (path === '/student/ai/tasks/task1/cancel') {
    active = false
    return fulfill(makeTask('cancelled'))
  }
  const conversation = {
    id: 'conversation1',
    title: '明天下午靠窗的座位',
    context: result.context,
    activeTaskId: active ? 'task1' : null,
    createdAt: stamp,
    updatedAt: stamp,
  }
  if (path === '/student/ai/conversations')
    return fulfill(
      request.method() === 'POST'
        ? conversation
        : { items: [conversation], total: 1, page: 1, pageSize: 20 },
    )
  if (path === '/student/ai/conversations/conversation1')
    return fulfill(request.method() === 'DELETE' ? { deleted: true } : conversation)
  if (path === '/student/ai/conversations/conversation1/messages')
    if (request.method() === 'POST' && failSubmission) {
      retriedSubmission = body
      return route.abort('failed')
    } else
      return fulfill(
        request.method() === 'POST'
          ? makeTask('completed')
          : {
              items: [
                {
                  id: 'message1',
                  conversationId: 'conversation1',
                  content: '明天下午找靠窗座位',
                  requestId: 'request1',
                  createdAt: stamp,
                  task: makeTask(active ? 'running' : 'needs_clarification'),
                },
                ...(historical
                  ? [
                      {
                        id: 'message2',
                        conversationId: 'conversation1',
                        content: '再查一次',
                        requestId: 'request2',
                        createdAt: stamp,
                        task: {
                          ...makeTask(),
                          id: 'task2',
                          messageId: 'message2',
                          result: {
                            ...result,
                            answer: '请选择实际开放时段',
                            candidates: [],
                            reservations: [],
                          },
                        },
                      },
                    ]
                  : []),
              ],
              total: historical ? 2 : 1,
              page: 1,
              pageSize: 20,
            },
      )
  if (path === '/study-rooms/room1')
    return fulfill({
      id: 'room1',
      name: candidate.roomName,
      location: candidate.roomLocation,
      date,
      status: 'open',
      bookableFrom: '2026-01-01',
      description: '',
      grid: { rows: 2, columns: 2 },
      seatCount: 1,
      bookableSeatCount: 1,
      timeSlots: [
        {
          id: 'slot1',
          label: '下午',
          startTime: '14:00',
          endTime: '18:00',
          status: 'active',
          bookableFrom: '2026-01-01',
        },
      ],
      layoutElements: [],
    })
  if (path === '/study-rooms/room1/seats')
    return fulfill({
      roomId: 'room1',
      date,
      slot: { id: 'slot1', label: '下午', startAt: candidate.startAt, endAt: candidate.endAt },
      seats: [
        {
          id: 'seat1',
          seatNo: 'A01',
          row: 1,
          column: 1,
          positionX: 10,
          positionY: 10,
          status: outdated ? 'reserved' : 'available',
          disabledReason: null,
        },
      ],
      availableSeatCount: outdated ? 0 : 1,
    })
  if (path === '/auth/logout') return fulfill({})
  if (path === '/system/public-config') return fulfill({ bookingWindowDays: 7 })
  if (path === '/study-rooms') return fulfill({ items: [], total: 0, page: 1, pageSize: 9 })
  return fulfill({ items: [], total: 0, page: 1, pageSize: 20 })
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
try {
  await page.goto(origin + '/ai-assistant')
  await page.waitForLoadState('networkidle')
  console.log((await page.locator('main').innerText()).slice(0, 700))
  for (const size of [
    { width: 1440, height: 900 },
    { width: 768, height: 900 },
    { width: 430, height: 844 },
    { width: 390, height: 568 },
    { width: 375, height: 740 },
    { width: 844, height: 390 },
    { width: 320, height: 568 },
  ]) {
    await page.setViewportSize(size)
    await page.locator('.conversation-scroll').evaluate((element) => {
      element.scrollTop = 0
    })
    await page.waitForTimeout(100)
    const layout = await page.evaluate(() => {
      const bounds = (selector) => {
        const rect = document.querySelector(selector).getBoundingClientRect()
        return { top: rect.top, bottom: rect.bottom, right: rect.right }
      }
      return {
        viewport: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
        height: window.innerHeight,
        welcome: bounds('.welcome-panel'),
        scrollArea: bounds('.conversation-scroll'),
        composer: bounds('.composer'),
        send: bounds('[aria-label="发送问题"]'),
      }
    })
    assert.ok(layout.scroll <= layout.viewport + 1, JSON.stringify(layout))
    assert.ok(layout.composer.bottom <= layout.height, JSON.stringify(layout))
    assert.ok(layout.send.right <= layout.viewport, JSON.stringify(layout))
    assert.ok(layout.welcome.top >= layout.scrollArea.top, JSON.stringify(layout))
    await page.locator('.suggestions button').last().scrollIntoViewIfNeeded()
    const suggestion = await page.locator('.suggestions').boundingBox()
    assert.ok(
      suggestion.y + suggestion.height <= layout.scrollArea.bottom + 1,
      JSON.stringify(layout),
    )
    await page.screenshot({ path: `${output}/empty-${size.width}.png` })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const historySearch = page.getByRole('textbox', { name: '搜索已加载的会话标题' })
  await historySearch.fill('不存在的会话')
  await page.getByText('已加载的会话中没有匹配结果', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^明天下午靠窗的座位/ }).count(), 0)
  await historySearch.fill('靠窗')
  await page.getByRole('button', { name: /^明天下午靠窗的座位/ }).waitFor()
  await page.screenshot({ path: `${output}/empty-desktop.png` })
  await page.getByRole('button', { name: '切换到深色主题', exact: true }).click()
  await page.screenshot({ path: `${output}/empty-dark.png`, animations: 'disabled' })
  await page.getByRole('button', { name: '切换到浅色主题', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  const input = page.getByRole('textbox', { name: '输入自习问题' })
  await input.fill('尚未发送的草稿')
  await page.getByRole('button', { name: '打开会话历史', exact: true }).click()
  const historyDrawer = page.getByRole('dialog', { name: '会话历史' })
  await historyDrawer.waitFor()
  await historyDrawer.getByRole('textbox', { name: '搜索已加载的会话标题' }).fill('靠窗')
  await historyDrawer.getByRole('button', { name: /^明天下午靠窗的座位/ }).hover()
  await page.screenshot({ path: `${output}/history-mobile.png` })
  await page.keyboard.press('Escape')
  await historyDrawer.waitFor({ state: 'hidden' })
  assert.equal(await input.inputValue(), '尚未发送的草稿')
  await input.fill('')
  await page.setViewportSize({ width: 1440, height: 900 })
  console.log('PASS empty workspace at short/mobile sizes, long model name and history search')
  console.log('PASS mobile history search and draft preserved when drawer closes')
  await page.getByRole('button', { name: /^明天下午靠窗的座位/ }).click()
  await page.getByText('请选择实际开放时段', { exact: true }).waitFor()
  assert.equal(await page.locator('.candidate-card').count(), 3)
  assert.equal(await page.locator('.answer-text script').count(), 0)
  assert.equal(
    await page.locator('.reservation-link').getAttribute('href'),
    '/reservations/reservation1',
  )

  for (const width of [1440, 768, 430, 390, 375, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({ path: `${output}/${width}.png`, fullPage: true })
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
      columns: getComputedStyle(document.querySelector('.ai-columns')).gridTemplateColumns,
      cards: [...document.querySelectorAll('.candidate-card')].map((el) => ({
        x: el.getBoundingClientRect().x,
        right: el.getBoundingClientRect().right,
      })),
    }))
    assert.ok(
      dimensions.scroll <= dimensions.viewport + 1,
      `horizontal overflow at ${width}: ${JSON.stringify(dimensions)}`,
    )
    assert.ok(
      dimensions.cards.every((card) => card.x >= 0 && card.right <= width + 1),
      `candidate outside viewport at ${width}`,
    )
    console.log(`PASS layout ${width}px`, JSON.stringify(dimensions))
  }
  const choiceRequest = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/messages'),
    { timeout: 5000 },
  )
  await page.getByRole('button', { name: '下午 14:00–18:00', exact: true }).click()
  await (await choiceRequest).response()
  await page.waitForLoadState('networkidle')
  const sent = calls.filter((call) => call.method === 'POST' && call.path.endsWith('/messages'))
  assert.equal(sent.length, 1)
  assert.equal(sent[0].body.content, options[0].label)
  assert.equal(sent[0].body.choiceId, options[0].id)
  assert.ok(sent[0].body.requestId)
  assert.ok(!('query' in sent[0].body))
  console.log('PASS clarification payload')

  outdated = true
  await page.getByRole('button', { name: '核对并预约', exact: true }).first().click()
  await page.getByText(/推荐已过期/).waitFor()
  assert.ok(page.url().endsWith('/ai-assistant'))
  assert.ok(calls.some((call) => call.path === '/study-rooms/room1'))
  assert.ok(calls.some((call) => call.path === '/study-rooms/room1/seats'))
  assert.equal(await page.getByRole('button', { name: '重新查询', exact: true }).count(), 1)
  console.log('PASS stale candidate blocks navigation and offers requery')

  active = true
  sseCalls = 0
  await page.reload()
  await page.getByText('请选择实际开放时段', { exact: true }).waitFor()
  assert.ok(taskReads >= 2)
  assert.ok(sseCalls >= 1)
  assert.equal(
    calls.filter((call) => call.method === 'POST' && call.path.endsWith('/messages')).length,
    1,
  )
  console.log('PASS persisted active task and early SSE close recovery')

  failSubmission = true
  const failingRequest = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/messages'),
  )
  await page.getByRole('button', { name: '下午 14:00–18:00', exact: true }).click()
  await failingRequest
  await page.getByRole('button', { name: '重试原请求', exact: true }).waitFor()
  const originalSubmission = { ...retriedSubmission }
  failSubmission = false
  const retryRequest = page.waitForRequest(
    (request) => request.method() === 'POST' && request.url().endsWith('/messages'),
  )
  await page.getByRole('button', { name: '重试原请求', exact: true }).click()
  assert.deepEqual((await retryRequest).postDataJSON(), originalSubmission)
  await page.locator('.pending-panel').waitFor({ state: 'hidden' })
  console.log('PASS manual retry uses original idempotency key and choice')

  historical = true
  outdated = false
  await page.reload()
  await page.locator('.message-pair').nth(1).waitFor()
  assert.equal(await page.getByText('请选择实际开放时段', { exact: true }).count(), 2)
  assert.equal(
    await page.getByRole('button', { name: '下午 14:00–18:00', exact: true }).first().isDisabled(),
    true,
  )
  assert.equal(
    await page.getByRole('button', { name: '下午 14:00–18:00', exact: true }).last().isEnabled(),
    true,
  )
  assert.equal(
    await page.getByRole('button', { name: '核对并预约', exact: true }).first().isEnabled(),
    true,
  )
  console.log(
    'PASS historical candidates remain actionable; only latest choices enabled; duplicate question removed',
  )

  enabled = false
  await page.goto(origin + '/ai-assistant?rules=1')
  const rulesContent = page.getByText('系统规则：每人每日最多预约两次，请按时签到。', {
    exact: true,
  })
  const manualStatus = page.getByText('手动服务可用', { exact: true })
  const manualEntry = page.getByRole('navigation', { name: '手动服务入口' }).getByRole('link', {
    name: '手动找座位',
    exact: true,
  })
  // Rules and status load independently; either response may arrive first.
  await Promise.all([
    rulesContent.waitFor({ state: 'visible' }),
    manualStatus.waitFor({ state: 'visible' }),
    manualEntry.waitFor({ state: 'visible' }),
    page.locator('.message-pair').nth(1).waitFor({ state: 'visible' }),
  ])
  assert.ok(await rulesContent.isVisible())
  assert.ok(await manualStatus.isVisible())
  assert.ok(await manualEntry.isVisible())
  await page.screenshot({ path: `${output}/rules-unconfigured.png`, fullPage: true })
  console.log('PASS rules and manual fallback without model')
  assert.equal(
    await page.getByRole('button', { name: '核对并预约', exact: true }).first().isEnabled(),
    true,
  )
  assert.equal(
    await page.getByRole('button', { name: '查看座位图', exact: true }).first().isEnabled(),
    true,
  )
  outdated = true
  await page.getByRole('button', { name: '核对并预约', exact: true }).first().click()
  await page.getByText(/推荐已过期/).waitFor()
  console.log('PASS historical candidates verify availability even without model')

  await page.getByRole('button', { name: '退出', exact: true }).click()
  await page.waitForURL('**/login')
  assert.equal(await page.evaluate(() => sessionStorage.getItem('student-ai:student1')), null)
  assert.equal(errors.length, 0, errors.join('\n'))
  console.log('PASS logout clears account state; no browser exceptions')
} finally {
  if (errors.length) console.log('Browser errors', errors)
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}
