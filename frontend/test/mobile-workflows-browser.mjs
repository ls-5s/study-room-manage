import assert from 'node:assert/strict'
import console from 'node:console'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

/* global document, sessionStorage, fetch, AbortSignal */

// Real local UI writes are deliberately opt-in, before loading accounts or Playwright.
if (process.env.MOBILE_QA_WRITE !== '1') {
  console.log(
    'No writes performed. PowerShell: $env:MOBILE_QA_WRITE="1"; node frontend/test/mobile-workflows-browser.mjs',
  )
  process.exit(0)
}

const origin = 'http://localhost:43081'
const apiOrigin = 'http://127.0.0.1:43080/api/v1'
const runId = new Date().toISOString().replace(/[:.]/g, '-')
const output = fileURLToPath(new URL('../../output/mobile-qa-20261203/workflows/', import.meta.url))
const runOutput = `${output}/${runId}`
const marker = `移动端工作流 QA ${runId}（临时说明）`
const cancelReason = `移动端工作流 QA ${runId} 自动取消`
const manifest = {
  runId,
  startedAt: new Date().toISOString(),
  viewport: { width: 320, height: 900, touch: true },
  services: { frontend: origin, backend: apiOrigin },
  responseMocks: false,
  descriptionRequestNarrowing: true,
  steps: [],
  writes: [],
  blockedWrites: [],
  pageErrors: [],
  screenshots: [],
  gaps: [],
  cleanup: {},
}
const tokens = {}
const secrets = []
const pages = {}
const loginCounts = {}
let browser
let baselineRoom
let temporaryDescription
let baselineReservations = new Set()
let tuple
let reservationId
let createAttempts = 0
let roomPatchAttempts = 0
let currentStep = 'initialization'

function safeError(error) {
  let message = `${error?.name || 'Error'}: ${String(error?.message || error).split('\n')[0]}`
  for (const secret of secrets) if (secret) message = message.split(secret).join('[redacted]')
  return message.slice(0, 400)
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function unchangedRoom(room) {
  // These are all the persisted detail fields other than description (no timestamps).
  const rest = { ...room }
  delete rest.description
  delete rest.autoClosed
  return rest
}

async function api(role, path, method = 'GET', body) {
  assert.ok(tokens[role], 'Authenticated session required')
  if (method !== 'GET') {
    const cancel =
      role === 'secondStudent' &&
      reservationId &&
      method === 'POST' &&
      path === `/reservations/${reservationId}/cancel` &&
      body.reason === cancelReason
    const restore =
      role === 'admin' &&
      baselineRoom &&
      method === 'PATCH' &&
      path === '/admin/study-rooms/3' &&
      Object.keys(body).length === 1 &&
      body.description === baselineRoom.description
    assert.ok(cancel || restore, 'API cleanup attempted an unauthorized write')
  }
  const response = await fetch(`${apiOrigin}${path}`, {
    method,
    headers: { Authorization: `Bearer ${tokens[role]}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  })
  if (method !== 'GET')
    manifest.writes.push({
      source: 'finally-api',
      method,
      path,
      fields: Object.keys(body),
      status: response.status,
    })
  assert.ok(response.ok, `API ${method} ${path.split('?')[0]} HTTP ${response.status}`)
  const envelope = await response.json()
  assert.ok(envelope.data !== undefined, 'API response missing data')
  return envelope.data
}

async function ownReservations() {
  const items = []
  for (let page = 1; page <= 100; page++) {
    const result = await api(
      'secondStudent',
      `/me/reservations?page=${page}&pageSize=100&dateFrom=${tuple.reserveDate}&dateTo=${tuple.reserveDate}`,
    )
    items.push(...result.items)
    if (items.length >= result.total || result.items.length === 0) return items
  }
  throw new Error('Reservation pagination exceeded safety bound')
}

async function checkResponse(response) {
  assert.ok(response.ok(), `UI request HTTP ${response.status()}`)
  const envelope = await response.json()
  assert.ok(envelope.data !== undefined, 'UI response missing data')
  return envelope.data
}

async function responseAfter(page, predicate, action) {
  // Attach rejection handlers to both promises immediately, so timeouts still run finally.
  const [response] = await Promise.all([page.waitForResponse(predicate), action()])
  return checkResponse(response)
}

async function step(name, action) {
  currentStep = name
  const started = Date.now()
  try {
    await action()
    manifest.steps.push({ name, status: 'passed', durationMs: Date.now() - started })
    console.log(`PASS ${name}`)
    return true
  } catch (error) {
    manifest.steps.push({
      name,
      status: 'failed',
      durationMs: Date.now() - started,
      error: safeError(error),
    })
    console.log(`FAIL ${name}: ${safeError(error)}`)
    for (const [role, page] of Object.entries(pages)) {
      try {
        const path = `${runOutput}/failure-${name}-${role}.png`
        await page.screenshot({ path, fullPage: true, timeout: 5000 })
        manifest.screenshots.push({ name: `failure-${name}-${role}`, path })
      } catch {
        /* Evidence failure must not interrupt cleanup. */
      }
    }
    return false
  }
}

async function evidence(page, name) {
  const path = `${runOutput}/${name}.png`
  await page.screenshot({ path, fullPage: true })
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
  }))
  manifest.screenshots.push({ name, path, ...dimensions })
  assert.equal(dimensions.viewport, 320, 'Expected 320px viewport')
  assert.equal(dimensions.documentWidth, 320, 'Document must not overflow horizontally')
}

async function installWriteGuard(context, role) {
  await context.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const method = request.method()
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return route.continue()
    const path = new URL(request.url()).pathname.replace(/^\/api\/v1/, '')
    try {
      const body = request.postDataJSON()
      if (method === 'POST' && path === '/auth/login') {
        loginCounts[role] = (loginCounts[role] || 0) + 1
        assert.equal(loginCounts[role], 1, 'Only one login per account is allowed')
        return route.continue()
      }
      let wireBody = body
      if (role === 'secondStudent' && method === 'POST' && path === '/reservations') {
        assert.ok(tuple, 'Seat must be selected through UI first')
        assert.deepEqual(body, tuple, 'Reservation must match the selected test tuple')
        assert.equal(++createAttempts, 1, 'Only one reservation creation is allowed')
      } else if (
        role === 'secondStudent' &&
        method === 'POST' &&
        reservationId &&
        path === `/reservations/${reservationId}/cancel`
      ) {
        assert.equal(body.reason, cancelReason, 'Only the test cancellation reason is allowed')
        assert.deepEqual(Object.keys(body), ['reason'])
      } else if (role === 'admin' && method === 'PATCH' && path === '/admin/study-rooms/3') {
        assert.ok(baselineRoom, 'Room baseline required before editing')
        assert.ok(++roomPatchAttempts <= 2, 'Only description edit and UI restoration are allowed')
        assert.deepEqual(Object.keys(body).sort(), [
          'description',
          'gridColumns',
          'gridRows',
          'location',
          'name',
          'status',
        ])
        assert.equal(body.name, baselineRoom.name)
        assert.equal(body.location, baselineRoom.location)
        assert.equal(body.gridRows, baselineRoom.grid.rows)
        assert.equal(body.gridColumns, baselineRoom.grid.columns)
        assert.equal(body.status, 'closed')
        assert.equal(
          body.description,
          roomPatchAttempts === 1 ? temporaryDescription : baselineRoom.description,
        )
        // The live form sends all basic fields; forward only the authorized field.
        wireBody = { description: body.description }
      } else throw new Error('Write outside the authorized workflow')
      const audit = { source: 'touch-ui', role, method, path, fields: Object.keys(wireBody) }
      manifest.writes.push(audit)
      // Forward to the real service, capturing the ID before the UI receives success.
      const response = await route.fetch({
        postData: JSON.stringify(wireBody),
        maxRetries: 0,
        timeout: 20000,
      })
      audit.status = response.status()
      if (path === '/reservations' && response.ok()) {
        const envelope = await response.json()
        if (envelope.data?.id) reservationId = String(envelope.data.id)
      }
      return route.fulfill({ response })
    } catch (error) {
      manifest.blockedWrites.push({ role, method, path, error: safeError(error) })
      return route.abort('blockedbyclient')
    }
  })
}

async function login(role, account) {
  const context = await browser.newContext({
    viewport: { width: 320, height: 900 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
  })
  context.setDefaultTimeout(15000)
  await installWriteGuard(context, role)
  const page = await context.newPage()
  pages[role] = page
  page.on('pageerror', (error) => manifest.pageErrors.push({ role, error: safeError(error) }))
  await page.goto(`${origin}/login`)
  await page.getByLabel('用户名', { exact: true }).fill(account.username)
  await page.getByLabel('密码', { exact: true }).fill(account.password)
  await page.getByRole('button', { name: '登录', exact: true }).tap()
  await page.waitForURL((url) => !url.pathname.includes('login'))
  tokens[role] = await page.evaluate(() => sessionStorage.getItem('study-room-access-token'))
  assert.ok(tokens[role], 'UI login did not create a session')
  secrets.push(tokens[role])
}

async function studentWorkflow() {
  const page = pages.secondStudent
  // Tomorrow in the application's business timezone keeps the reservation cancellable.
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  const reserveDate = date.toISOString().slice(0, 10)
  tuple = { roomId: '2', reserveDate }
  baselineReservations = new Set((await ownReservations()).map((item) => String(item.id)))
  await page.goto(`${origin}/study-rooms/2?date=${reserveDate}`)
  await page.locator('.plan-seat:not(:disabled)').first().waitFor()
  await page.getByRole('button', { name: '全屏展示', exact: true }).tap()
  const fullscreen = page.locator('.room-plan-fullscreen')
  const seat = fullscreen.locator('.plan-seat:not(:disabled)').first()
  const zoom = fullscreen.getByRole('button', { name: '放大平面图', exact: true })
  await seat.waitFor()
  await page.waitForTimeout(200)
  for (let attempt = 0; attempt < 60; attempt++) {
    const bounds = await seat.boundingBox()
    if (bounds?.width >= 24 && bounds?.height >= 24) break
    assert.ok(await zoom.isEnabled(), 'Seat zoom exhausted before reaching touch target size')
    await zoom.tap()
  }
  const bounds = await seat.boundingBox()
  assert.ok(
    bounds.width >= 24 && bounds.height >= 24,
    'Seat must provide at least a 24px touch target',
  )
  manifest.seatTouchTarget = { width: bounds.width, height: bounds.height }
  await seat.scrollIntoViewIfNeeded()
  await seat.tap()
  await evidence(page, '01-selected-seat')
  await fullscreen.getByRole('button', { name: '完成选座', exact: true }).tap()
  await fullscreen.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: '前往预约', exact: true }).tap()
  await page.waitForURL('**/reservations/confirm?**')
  const query = new URL(page.url()).searchParams
  tuple = {
    roomId: query.get('roomId'),
    slotId: query.get('slotId'),
    seatId: query.get('seatId'),
    reserveDate: query.get('date'),
  }
  assert.equal(tuple.roomId, '2')
  assert.equal(tuple.reserveDate, reserveDate)
  assert.ok(tuple.slotId && tuple.seatId)
  manifest.testTuple = tuple
  await evidence(page, '02-confirmation')
  const created = await responseAfter(
    page,
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/reservations',
    () => page.getByRole('button', { name: '提交预约', exact: true }).tap(),
  )
  reservationId = String(created.id)
  manifest.reservationId = reservationId
  assert.equal(created.replayed, false, 'Must create a fresh test reservation')
  assert.ok(!baselineReservations.has(reservationId), 'Must not reuse an existing reservation')
  await page.getByRole('button', { name: '查看预约详情', exact: true }).tap()
  await page.waitForURL(`${origin}/reservations/${reservationId}`)
  await page.getByText(`预约详情 · 编号 ${reservationId}`, { exact: true }).waitFor()
  await evidence(page, '03-reservation-detail')
  await page.getByRole('button', { name: '取消预约', exact: true }).tap()
  await page.getByPlaceholder('取消原因（可选）', { exact: true }).fill(cancelReason)
  const cancelled = await responseAfter(
    page,
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/reservations/${reservationId}/cancel`,
    () => page.getByRole('button', { name: '确认取消', exact: true }).tap(),
  )
  assert.equal(cancelled.status, 'cancelled')
  await page
    .locator('.el-alert')
    .filter({ hasText: `预约已取消：${cancelReason}` })
    .waitFor()
  assert.equal((await api('secondStudent', `/reservations/${reservationId}`)).status, 'cancelled')
  await evidence(page, '04-student-cancelled')
  manifest.studentCancellation = 'touch-ui-verified'
}

async function adminReservationWorkflow(account) {
  assert.ok(reservationId, 'No test reservation available to query')
  const page = pages.admin
  await page.goto(`${origin}/admin/reservations`)
  await page.getByPlaceholder('精确学号', { exact: true }).fill(account.studentNo)
  await page.getByLabel('按自习室筛选', { exact: true }).selectOption(tuple.roomId)
  const result = await responseAfter(
    page,
    (response) => {
      const url = new URL(response.url())
      return (
        url.pathname === '/api/v1/admin/reservations' &&
        url.searchParams.get('studentNo') === account.studentNo &&
        url.searchParams.get('roomId') === tuple.roomId
      )
    },
    () => page.getByRole('button', { name: '查询', exact: true }).tap(),
  )
  const index = result.items.findIndex((item) => String(item.id) === reservationId)
  assert.ok(index >= 0, 'Exact test reservation must appear in the filtered first page')
  const row = page.locator('.el-table__body-wrapper tbody tr').nth(index)
  await row.getByRole('button', { name: '详情', exact: true }).tap()
  const drawer = page.getByRole('dialog', { name: '预约详情', exact: true })
  await drawer.getByText(reservationId, { exact: true }).waitFor()
  await drawer.getByText('已取消', { exact: true }).waitFor()
  await evidence(page, '05-admin-reservation-detail')
  manifest.adminQuery = {
    reservationId,
    status: 'cancelled',
    matchedBy: 'student-number-and-room-ui-filters',
  }
}

async function roomDescriptionWorkflow() {
  const page = pages.admin
  baselineRoom = await api('admin', '/admin/study-rooms/3')
  assert.equal(baselineRoom.status, 'closed', 'Only closed room3 may be edited')
  assert.equal(
    (baselineRoom.description ?? '').trim() || null,
    baselineRoom.description,
    'Original description must round-trip through the existing form without normalization',
  )
  temporaryDescription = `${(baselineRoom.description || '').slice(0, 400)}\n${marker}`.trim()
  manifest.room3 = {
    descriptionBeforeHash: hash(baselineRoom.description),
    otherFieldsBeforeHash: hash(unchangedRoom(baselineRoom)),
  }
  await page.goto(`${origin}/admin/study-rooms`)
  // Query through the visible mobile controls before editing the test room.
  const filterSubmit = page.locator('.filters button[type="submit"]')
  await filterSubmit.waitFor({ state: 'visible' })
  await page.getByRole('textbox', { name: '搜索名称或位置', exact: true }).fill(baselineRoom.name)
  await responseAfter(
    page,
    (response) =>
      new URL(response.url()).pathname === '/api/v1/admin/study-rooms' &&
      new URL(response.url()).searchParams.get('keyword') === baselineRoom.name,
    () => filterSubmit.tap(),
  )
  const card = page
    .locator('.room-card')
    .filter({ has: page.getByRole('heading', { name: baselineRoom.name, exact: true }) })
  await card.waitFor()
  assert.equal(await card.count(), 1, 'Room3 card must be unambiguous')
  for (const [index, description] of [temporaryDescription, baselineRoom.description].entries()) {
    await card.getByRole('button', { name: '编辑基本信息', exact: true }).tap()
    const dialog = page.getByRole('dialog', { name: '编辑自习室', exact: true })
    const textarea = dialog
      .locator('.el-form-item')
      .filter({ hasText: '使用说明' })
      .locator('textarea')
    await textarea.fill(description ?? '')
    await responseAfter(
      page,
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === '/api/v1/admin/study-rooms/3',
      () => dialog.getByRole('button', { name: '保存', exact: true }).tap(),
    )
    await dialog.waitFor({ state: 'hidden' })
    const saved = await api('admin', '/admin/study-rooms/3')
    assert.equal(saved.description, description)
    assert.deepEqual(
      unchangedRoom(saved),
      unchangedRoom(baselineRoom),
      'Only description may change',
    )
    // Reopen the actual form to prove the persisted text is visible at 320px.
    await card.getByRole('button', { name: '编辑基本信息', exact: true }).tap()
    assert.equal(await textarea.inputValue(), description ?? '')
    await evidence(
      page,
      index === 0 ? '06-room3-temporary-description' : '07-room3-restored-description',
    )
    await dialog.getByRole('button', { name: '取消', exact: true }).tap()
    await dialog.waitFor({ state: 'hidden' })
  }
  manifest.room3.uiRestored = true
}

async function feedbackReadOnly() {
  const ticket = await api('secondStudent', '/me/feedback-tickets/2')
  assert.equal(ticket.status, 'resolved', 'Existing feedback2 must be resolved')
  const page = pages.secondStudent
  await page.goto(`${origin}/feedback`)
  await page.getByRole('tab', { name: '我的反馈', exact: true }).tap()
  const row = page
    .locator('.ticket-table tbody tr')
    .filter({ has: page.getByText('#2', { exact: true }) })
  await row.getByRole('button', { name: '详情', exact: true }).tap()
  const drawer = page.getByRole('dialog', { name: '我的反馈详情', exact: true })
  await drawer.getByText('工单 #2', { exact: true }).waitFor()
  await drawer.getByText('已解决', { exact: true }).waitFor()
  await drawer.getByRole('heading', { name: '管理员处理结果', exact: true }).waitFor()
  await evidence(page, '08-existing-feedback2-resolved')
  manifest.feedback = { id: '2', status: 'resolved', readOnly: true }
}

async function cleanupReservation() {
  if (!tokens.secondStudent || !createAttempts) {
    manifest.cleanup.reservation = { verified: true, state: 'not-created' }
    return
  }
  // Recover an ID if the service committed but navigation/response delivery failed.
  if (!reservationId) {
    const candidates = (await ownReservations()).filter(
      (item) =>
        !baselineReservations.has(String(item.id)) &&
        String(item.roomId) === tuple.roomId &&
        String(item.seatId) === tuple.seatId &&
        item.reserveDate === tuple.reserveDate,
    )
    assert.ok(
      candidates.length <= 1,
      'Ambiguous creation recovery; refusing to cancel unrelated reservations',
    )
    if (candidates[0]) {
      const detail = await api('secondStudent', `/reservations/${candidates[0].id}`)
      assert.equal(String(detail.slotId), tuple.slotId)
      reservationId = String(detail.id)
    }
  }
  if (!reservationId) {
    manifest.cleanup.reservation = { verified: true, state: 'creation-not-committed' }
    return
  }
  manifest.reservationId = reservationId
  assert.ok(
    !baselineReservations.has(reservationId),
    'Cleanup must not touch an existing reservation',
  )
  const detail = await api('secondStudent', `/reservations/${reservationId}`)
  assert.equal(String(detail.roomId), tuple.roomId)
  assert.equal(String(detail.seatId), tuple.seatId)
  assert.equal(String(detail.slotId), tuple.slotId)
  assert.equal(detail.reserveDate, tuple.reserveDate)
  const fallbackUsed = detail.status === 'pending'
  if (fallbackUsed)
    await api('secondStudent', `/reservations/${reservationId}/cancel`, 'POST', {
      reason: cancelReason,
    })
  const final = await api('secondStudent', `/reservations/${reservationId}`)
  assert.equal(final.status, 'cancelled', 'Test reservation must end cancelled')
  manifest.cleanup.reservation = {
    verified: true,
    id: reservationId,
    state: final.status,
    status: final.status,
    fallbackUsed,
  }
}

async function cleanupRoom() {
  if (!baselineRoom) {
    manifest.cleanup.room3 = { verified: true, state: 'not-touched' }
    return
  }
  const current = await api('admin', '/admin/study-rooms/3')
  const fallbackUsed = current.description !== baselineRoom.description
  if (fallbackUsed) {
    assert.equal(
      current.description,
      temporaryDescription,
      'Room description changed outside this run; refusing to overwrite it',
    )
    await api('admin', '/admin/study-rooms/3', 'PATCH', { description: baselineRoom.description })
  }
  const final = await api('admin', '/admin/study-rooms/3')
  assert.equal(final.description, baselineRoom.description)
  assert.deepEqual(unchangedRoom(final), unchangedRoom(baselineRoom))
  manifest.cleanup.room3 = {
    verified: true,
    state: 'original-description-restored',
    status: final.status,
    descriptionRestored: true,
    otherFieldsUnchanged: true,
    changedOtherFields: [],
    comparedOtherFields: Object.keys(unchangedRoom(baselineRoom)).sort(),
    fallbackUsed,
    descriptionAfterHash: hash(final.description),
    otherFieldsAfterHash: hash(unchangedRoom(final)),
  }
}

await mkdir(runOutput, { recursive: true })
try {
  const accounts = JSON.parse(
    await readFile(
      new URL('../../output/qa-human-20261203/local-accounts.json', import.meta.url),
      'utf8',
    ),
  )
  for (const account of [accounts.secondStudent, accounts.admin]) {
    assert.ok(account?.username && account?.password, 'Required local account is missing')
    secrets.push(account.username, account.password, account.studentNo)
  }
  const require = createRequire(import.meta.url)
  const { chromium } = require(
    process.env.MOBILE_QA_PLAYWRIGHT ||
      'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright',
  )
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.MOBILE_QA_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  })
  await login('secondStudent', accounts.secondStudent)
  await login('admin', accounts.admin)
  await step('student-seat-create-detail-cancel', studentWorkflow)
  await step('admin-query-exact-test-reservation', () =>
    adminReservationWorkflow(accounts.secondStudent),
  )
  await step('closed-room3-description-edit-and-ui-restore', roomDescriptionWorkflow)
  await step('read-existing-feedback2-resolved', feedbackReadOnly)
} catch (error) {
  manifest.steps.push({ name: currentStep, status: 'failed', error: safeError(error) })
} finally {
  // Independent cleanup ensures a reservation failure cannot skip room restoration.
  for (const [name, action] of [
    ['reservation', cleanupReservation],
    ['room3', cleanupRoom],
  ]) {
    try {
      await action()
    } catch (error) {
      manifest.cleanup[name] = { verified: false, error: safeError(error) }
    }
  }
  if (browser) {
    try {
      await browser.close()
    } catch (error) {
      manifest.browserCloseError = safeError(error)
    }
  }
  manifest.finishedAt = new Date().toISOString()
  manifest.passed =
    manifest.steps.length === 4 &&
    manifest.steps.every((item) => item.status === 'passed') &&
    Object.values(manifest.cleanup).every((item) => item.verified) &&
    manifest.blockedWrites.length === 0 &&
    manifest.pageErrors.length === 0
  const serialized = `${JSON.stringify(manifest, null, 2)}\n`
  await writeFile(`${runOutput}/manifest.json`, serialized)
  await writeFile(`${output}/manifest.json`, serialized)
  console.log(
    JSON.stringify(
      {
        passed: manifest.passed,
        steps: manifest.steps.map(({ name, status }) => ({ name, status })),
        reservationId,
        cleanup: manifest.cleanup,
        manifest: `${output}/manifest.json`,
      },
      null,
      2,
    ),
  )
  if (!manifest.passed) process.exitCode = 1
}
