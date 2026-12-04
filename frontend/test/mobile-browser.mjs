/* global document, sessionStorage, localStorage, getComputedStyle, fetch */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, URL, URLSearchParams } from 'node:url'
import process from 'node:process'
import console from 'node:console'

// Run against the local test system. Credentials and browser paths stay outside Git.
// MOBILE_QA_ACCOUNTS: JSON with { student: {username,password}, admin: {username,password} }.
// MOBILE_QA_PLAYWRIGHT: optional installed Playwright package path; supports bundled CJS.
const require = createRequire(import.meta.url)
const playwright = require(process.env.MOBILE_QA_PLAYWRIGHT || 'playwright')
const origin = process.env.MOBILE_QA_ORIGIN || 'http://localhost:43081'
const apiOrigin = process.env.MOBILE_QA_API || 'http://127.0.0.1:43080/api/v1'
const output = fileURLToPath(new URL('../../output/mobile-qa-20261203/', import.meta.url))
const accounts = JSON.parse(
  await readFile(
    process.env.MOBILE_QA_ACCOUNTS ||
      new URL('../../output/qa-human-20261203/local-accounts.json', import.meta.url),
    'utf8',
  ),
)
const engine = process.env.MOBILE_QA_ENGINE || 'chromium'
const widths = (process.env.MOBILE_QA_WIDTHS || '320,375,390,430,768,1440').split(',').map(Number)
const themes = (process.env.MOBILE_QA_THEMES || 'light,dark').split(',')
const routeFilter = process.env.MOBILE_QA_ROUTE_FILTER || ''
const reportKey = (process.env.MOBILE_QA_REPORT_KEY || '').replace(/[^\w-]/g, '')
const results = []
const exceptions = []
let executionError
await mkdir(output, { recursive: true })

async function api(path, token, body) {
  const response = await fetch(apiOrigin + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const result = await response.json()
  assert.ok(response.ok, `${path}: HTTP ${response.status} ${result.message}`)
  return result.data
}

const tokens = {}
for (const role of ['student', 'admin']) {
  const { username, password } = accounts[role]
  tokens[role] = (await api('/auth/login', null, { username, password })).token
}
const rooms = await api('/study-rooms?page=1&pageSize=100')
const room = rooms.items.find((item) => item.seatCount < 200) || rooms.items[0]
const largeRoom = rooms.items.find((item) => item.seatCount >= 500) || rooms.items[0]
assert.ok(room && largeRoom, 'At least one open study room is required')
const tomorrow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(
  new Date(Date.now() + 86400000),
)
const roomDetail = await api(`/study-rooms/${room.id}?date=${tomorrow}`)
const slot = roomDetail.timeSlots.find((item) => item.status === 'active')
assert.ok(slot, 'An active slot tomorrow is required')
const map = await api(`/study-rooms/${room.id}/seats?date=${tomorrow}&slotId=${slot.id}`)
const seat = map.seats.find((item) => item.status === 'available')
assert.ok(seat, 'An available seat tomorrow is required')
const reservationPage = await api('/me/reservations?page=1&pageSize=1', tokens.student)
const reservationId = reservationPage.items[0]?.id
const confirmation =
  '/reservations/confirm?' +
  new URLSearchParams({ roomId: room.id, slotId: slot.id, seatId: seat.id, date: tomorrow })
const routes = {
  guest: ['/login', '/register', '/home', `/study-rooms/${largeRoom.id}`, '/mobile-qa-missing'],
  student: [
    '/home',
    `/study-rooms/${room.id}?date=${tomorrow}&slotId=${slot.id}`,
    confirmation,
    '/profile',
    '/reservations',
    ...(reservationId ? [`/reservations/${reservationId}`] : []),
    '/violations',
    '/feedback',
    '/ai-assistant',
    '/403',
  ],
  admin: [
    '/profile',
    '/admin/dashboard',
    '/admin/users',
    '/admin/study-rooms',
    `/admin/study-rooms/${largeRoom.id}/layout`,
    '/admin/reservations',
    '/admin/reservations/check-in-code',
    '/admin/violations',
    '/admin/feedback',
    '/admin/reports',
    '/admin/ai-operations',
    '/admin/system',
    '/admin/design-system',
  ],
}

// Inspect descendants too: app-shell clips overflow, so root.scrollWidth alone misses bugs.
function inspectLayout() {
  const width = document.documentElement.clientWidth
  function allowedOverflow(element) {
    if (element.closest('[aria-hidden="true"], .workspace-atmosphere, .el-table__header-wrapper'))
      return true
    for (
      let parent = element.parentElement;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      const style = getComputedStyle(parent)
      if (
        ['auto', 'scroll'].includes(style.overflowX) &&
        parent.scrollWidth > parent.clientWidth + 1
      )
        return true
    }
    return false
  }
  const clipped = [...document.querySelectorAll('body *')]
    .filter((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return (
        rect.width &&
        rect.height &&
        style.visibility !== 'hidden' &&
        !allowedOverflow(element) &&
        (rect.left < -2 || rect.right > width + 2)
      )
    })
    .slice(0, 12)
    .map((element) => ({
      tag: element.tagName,
      className: typeof element.className === 'string' ? element.className : 'svg',
      text: element.textContent?.trim().slice(0, 60),
      left: Math.round(element.getBoundingClientRect().left),
      right: Math.round(element.getBoundingClientRect().right),
    }))
  return { viewport: width, scrollWidth: document.documentElement.scrollWidth, clipped }
}

async function settled(page) {
  await page.locator('#main-content, #auth-content').waitFor()
  await page.waitForFunction(
    () =>
      getComputedStyle(document.body).margin === '0px' &&
      getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim(),
  )
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page
    .locator('.el-loading-mask:visible')
    .first()
    .waitFor({ state: 'hidden', timeout: 10000 })
    .catch(() => {})
  await page.waitForTimeout(120)
}

async function record(page, label, details = {}) {
  const layout = await page.evaluate(inspectLayout)
  const passed = layout.scrollWidth <= layout.viewport + 1 && layout.clipped.length === 0
  const result = { label, ...details, passed, ...layout }
  results.push(result)
  if (!passed || details.screenshot) {
    const filename =
      `${engine}-${label}-${details.width || page.viewportSize().width}-${details.theme || 'interaction'}`.replace(
        /[^\w-]/g,
        '_',
      ) + '.png'
    await page.screenshot({ path: output + filename, fullPage: true })
    result.screenshot = filename
  }
  if (!passed) console.log('FAIL', label, JSON.stringify(layout.clipped.slice(0, 3)))
  return result
}

async function checkReachable(locator) {
  await locator.scrollIntoViewIfNeeded()
  await locator.click({ trial: true })
  const rect = await locator.boundingBox()
  assert.ok(rect && rect.x >= -1 && rect.y >= -1, 'Control must scroll into the viewport')
}

const browser = await playwright[engine].launch({
  headless: true,
  ...(process.env.MOBILE_QA_BROWSER ? { executablePath: process.env.MOBILE_QA_BROWSER } : {}),
})

async function makeContext(role, width, height, theme) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 900,
    hasTouch: width < 900,
    reducedMotion: 'reduce',
    colorScheme: theme,
  })
  context.setDefaultTimeout(10000)
  await context.addInitScript(
    ({ token, theme }) => {
      if (token) sessionStorage.setItem('study-room-access-token', token)
      localStorage.setItem('study-room-theme', theme)
    },
    { token: tokens[role] || null, theme },
  )
  return context
}

try {
  for (const role of process.env.MOBILE_QA_SKIP_MATRIX ? [] : Object.keys(routes)) {
    const selectedRoutes = routes[role].filter((route) => route.startsWith(routeFilter))
    if (!selectedRoutes.length) continue
    for (const width of widths) {
      for (const theme of themes) {
        const context = await makeContext(role, width, width === 1440 ? 900 : 844, theme)
        const page = await context.newPage()
        page.on('pageerror', (error) =>
          exceptions.push({ role, width, theme, message: error.message }),
        )
        for (const route of selectedRoutes) {
          await page.goto(origin + route)
          await settled(page)
          assert.equal(
            new URL(page.url()).pathname,
            new URL(origin + route).pathname,
            `Unexpected redirect: ${route}`,
          )
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
          await record(page, `${role}-${new URL(origin + route).pathname}`, {
            width,
            theme,
            screenshot: width === 390 && theme === 'light',
          })
        }
        await context.close()
        console.log(`Checked ${role} ${width}px ${theme}`)
      }
    }
  }

  // Small-screen overlays and horizontal-phone controls require interaction checks.
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    const context = await makeContext('admin', width, height, 'light')
    const page = await context.newPage()
    await page.goto(origin + '/admin/users')
    await settled(page)
    await page.getByRole('button', { name: '打开导航菜单' }).click()
    await page.locator('.mobile-navigation-drawer').waitFor()
    await page.waitForTimeout(350)
    await record(page, 'navigation-drawer')
    await checkReachable(
      page.locator('.mobile-navigation-drawer').getByRole('menuitem', { name: '设计系统' }),
    )
    await page.locator('.mobile-navigation-drawer .el-drawer__close-btn').click()
    await page.locator('.mobile-navigation-drawer').waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '新建管理员', exact: true }).click()
    const dialog = page.locator('.el-dialog:visible')
    await dialog.waitFor()
    await page.waitForTimeout(350)
    const rect = await dialog.boundingBox()
    assert.ok(
      rect.x >= 0 && rect.x + rect.width <= width + 1 && rect.y + rect.height <= height + 1,
      'Dialog must fit the viewport',
    )
    await dialog.getByRole('button', { name: '创建管理员', exact: true }).click()
    await dialog.locator('.el-form-item__error').first().waitFor()
    assert.ok(
      (await dialog.locator('.el-form-item__error').count()) >= 4,
      'Empty form must show validation errors',
    )
    await checkReachable(dialog.getByRole('button', { name: '取消', exact: true }))
    await record(page, 'admin-form-validation')
    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await page.goto(origin + '/admin/reports')
    await settled(page)
    await page.locator('.el-date-editor input').first().click()
    const calendar = page.locator('.el-picker-panel:visible')
    await calendar.waitFor()
    await page.waitForTimeout(350)
    const calendarRect = await calendar.boundingBox()
    assert.ok(
      calendarRect.x >= 0 && calendarRect.x + calendarRect.width <= width + 2,
      'Calendar must fit horizontally',
    )
    assert.ok(
      calendarRect.y >= 0 && calendarRect.y + calendarRect.height <= height + 2,
      'Calendar must fit vertically',
    )
    assert.ok(
      await calendar.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      'Calendar content must not be clipped',
    )
    const days = calendar.locator('.available:not(.disabled) .el-date-table-cell')
    await days.first().click()
    await days.nth(3).click()
    await calendar.waitFor({ state: 'hidden' })
    await record(page, 'date-range-selection')
    const scroller = page.locator('.el-table__body-wrapper .el-scrollbar__wrap').first()
    if (await scroller.count()) {
      const scroll = await scroller.evaluate((e) => {
        e.scrollLeft = e.scrollWidth
        return { left: e.scrollLeft, width: e.scrollWidth, client: e.clientWidth }
      })
      if (scroll.width > scroll.client + 1)
        assert.ok(scroll.left > 0, 'Wide tables must scroll inside their container')
    }
    await context.close()
  }

  // Deterministic failure/empty/long-text states use clearly labelled API fixtures.
  const context = await makeContext('student', 320, 568, 'dark')
  const page = await context.newPage()
  await page.route('**/api/v1/me/reservations?**', (route) =>
    route.fulfill({
      status: 503,
      json: { code: 'QA_UNAVAILABLE', message: '移动端验收：临时加载失败，请稍后重试', data: null },
    }),
  )
  await page.goto(origin + '/reservations')
  await settled(page)
  await page.getByText('移动端验收：临时加载失败，请稍后重试').waitFor()
  await checkReachable(page.getByRole('button', { name: '重试', exact: true }))
  await record(page, 'fixture-reservation-load-failure')
  await page.unroute('**/api/v1/me/reservations?**')
  await page.route('**/api/v1/me/reservations?**', (route) =>
    route.fulfill({
      json: {
        code: 'OK',
        message: 'QA fixture',
        data: { items: [], total: 0, page: 1, pageSize: 6 },
      },
    }),
  )
  await page.reload()
  await settled(page)
  await page.getByText('暂无符合条件的预约').waitFor()
  await record(page, 'fixture-empty-reservations')
  if (reservationId) {
    const pending = await api(`/reservations/${reservationId}`, tokens.student)
    pending.status = 'pending'
    pending.checkIn = null
    pending.checkInWindow = {
      openAt: new Date(Date.now() - 60000).toISOString(),
      deadline: new Date(Date.now() + 600000).toISOString(),
    }
    await page.route(`**/api/v1/reservations/${reservationId}`, (route) =>
      route.fulfill({ json: { code: 'OK', message: 'QA fixture', data: pending } }),
    )
    await page.goto(origin + `/reservations/${reservationId}`)
    await settled(page)
    await page.getByRole('button', { name: '扫一扫', exact: true }).click()
    await page.locator('.qr-scanner').waitFor()
    await record(page, 'fixture-pending-reservation-scanner')
    await checkReachable(page.getByRole('button', { name: '上传二维码图片', exact: true }))
    await checkReachable(page.getByRole('button', { name: '提交签到', exact: true }))
  }

  await context.close()

  const aiContext = await makeContext('admin', 320, 568, 'dark')
  const aiPage = await aiContext.newPage()
  await aiPage.route('**/api/v1/admin/ai/status', async (route) => {
    const response = await route.fetch()
    const result = await response.json()
    result.data.model =
      'a-very-long-provider-model-deployment-name-for-mobile-regression-2026'.repeat(3)
    await route.fulfill({ json: result })
  })
  await aiPage.goto(origin + '/admin/ai-operations')
  await settled(aiPage)
  await aiPage.getByRole('textbox', { name: '输入运营问题' }).fill('移动端长文本验证'.repeat(100))
  await checkReachable(aiPage.getByRole('button', { name: '发送问题', exact: true }))
  await record(aiPage, 'fixture-ai-long-model-and-input')
  await aiPage.getByRole('button', { name: '打开会话历史' }).click()
  await aiPage.locator('.el-drawer:visible').waitFor()
  await aiPage.waitForTimeout(350)
  await record(aiPage, 'ai-history-drawer')
  await aiContext.close()
} catch (error) {
  executionError = error
} finally {
  await browser.close()
  const failures = results.filter((result) => !result.passed)
  await writeFile(
    output +
      `${engine}${routeFilter ? '-targeted' : ''}${reportKey ? '-' + reportKey : ''}-results.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        engine,
        origin,
        widths,
        themes,
        routeFilter,
        mode: 'real local API; fixture-labelled states are intercepted; no business writes',
        total: results.length,
        passed: results.length - failures.length,
        failures: failures.length,
        executionError: executionError?.message || null,
        exceptions,
        results,
      },
      null,
      2,
    ),
  )
  console.log(
    JSON.stringify({
      total: results.length,
      failures: failures.length,
      exceptions: exceptions.length,
    }),
  )
}
if (executionError) throw executionError
assert.equal(
  results.filter((result) => !result.passed).length,
  0,
  'Mobile layout checks failed; inspect the results and screenshots',
)
assert.deepEqual(exceptions, [], 'Browser exceptions occurred')
