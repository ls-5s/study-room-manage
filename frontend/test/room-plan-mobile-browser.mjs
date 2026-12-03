import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'
import { setTimeout as delay } from 'node:timers/promises'

/* global document, window, Event, sessionStorage */

// Run against the existing local services. Credentials and session state stay in memory.
const require = createRequire(import.meta.url)
const { chromium } = require(
  process.env.ROOM_PLAN_PLAYWRIGHT ||
    'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright',
)
const origin = process.env.ROOM_PLAN_ORIGIN || 'http://localhost:43081'
const output = fileURLToPath(new URL('../../output/mobile-qa-20261203/editor/', import.meta.url))
const accounts = JSON.parse(
  await readFile(
    new URL('../../output/qa-human-20261203/local-accounts.json', import.meta.url),
    'utf8',
  ),
)
await mkdir(output, { recursive: true })
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.ROOM_PLAN_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
})
const results = []
const errors = []
const blockedWrites = []

async function newContext(width, session) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    isMobile: width <= 768,
    hasTouch: width <= 768,
    deviceScaleFactor: 1,
  })
  if (session)
    await context.addInitScript(
      ({ entries, origin }) => {
        if (window.location.origin === origin) {
          for (const [key, value] of entries) sessionStorage.setItem(key, value)
        }
      },
      { entries: session, origin },
    )
  await context.route('**/api/v1/admin/study-rooms/**', async (route) => {
    if (route.request().method() !== 'GET') {
      blockedWrites.push({ method: route.request().method(), url: route.request().url() })
      return route.abort()
    }
    return route.continue()
  })
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
  return context
}

async function login(account) {
  const context = await newContext(390)
  const page = await context.newPage()
  await page.goto(`${origin}/login`)
  await page.getByLabel('用户名', { exact: true }).fill(account.username)
  await page.getByLabel('密码', { exact: true }).fill(account.password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL((url) => !url.pathname.includes('login'))
  const state = await page.evaluate(() => Object.entries(sessionStorage))
  await context.close()
  return state
}

async function screenshot(page, name) {
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true })
}

async function touch(cdp, type, x, y) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }],
  })
  // CDP may acknowledge before Chromium dispatches a coalesced pointermove.
  await delay(40)
}

async function editor(width, state) {
  const context = await newContext(width, state)
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await page.goto(`${origin}/admin/study-rooms/3/layout`)
  const seat = page.locator('.layout-seat').first()
  await seat.waitFor()
  await page.waitForTimeout(250)
  assert.equal(await page.locator('.layout-seat').count(), 24)
  const initial = await seat.getAttribute('style')
  const viewport = page.locator('.canvas-viewport')
  const stage = page.locator('.layout-stage')
  assert.ok(
    (await stage.boundingBox()).width <= (await viewport.boundingBox()).width,
    'Fit canvas must fit its viewport',
  )
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  await screenshot(page, `after-editor-${width}`)

  if (width <= 768) {
    for (let i = 0; i < 10; i++)
      await page.getByRole('button', { name: '放大画布', exact: true }).tap()
    const panStart = await viewport.evaluate((el) => el.scrollLeft)
    const box = await viewport.boundingBox()
    await touch(cdp, 'touchStart', box.x + box.width - 30, box.y + 50)
    for (let i = 1; i <= 5; i++) {
      await touch(cdp, 'touchMove', box.x + box.width - 30 - i * 16, box.y + 50)
    }
    await touch(cdp, 'touchEnd')
    assert.ok(
      (await viewport.evaluate((el) => el.scrollLeft)) > panStart,
      'Blank canvas must pan with a finger',
    )
    await page.reload()
    await seat.waitFor()
  }

  await seat.scrollIntoViewIfNeeded()
  // Reload resets zoom; wait for ResizeObserver to settle the fitted geometry.
  await page.waitForTimeout(250)
  const box = await seat.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await touch(cdp, 'touchStart', x, y)
  await touch(cdp, 'touchMove', x + 24, y + 18)
  await touch(cdp, 'touchCancel')
  const cancelled = await seat.getAttribute('style')
  assert.notEqual(cancelled, initial, 'Touch drag must move the seat')
  await page.mouse.move(200, 480)
  assert.equal(await seat.getAttribute('style'), cancelled, 'Cancelled touch must stop dragging')
  await touch(cdp, 'touchStart', x + 24, y + 18)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await touch(cdp, 'touchEnd')
  await page.mouse.move(190, 470)
  assert.equal(await seat.getAttribute('style'), cancelled, 'Window blur must stop dragging')
  await page.locator('#seat-number').scrollIntoViewIfNeeded()
  assert.ok(await page.getByLabel('座位编号', { exact: true }).isVisible())
  await screenshot(page, `after-editor-inspector-${width}`)
  await page.getByRole('button', { name: '收起属性栏', exact: true }).click()
  assert.equal(
    await page.getByRole('button', { name: '展开属性栏' }).getAttribute('aria-expanded'),
    'false',
  )
  assert.equal(
    await page
      .locator('.inspector-tabs button')
      .first()
      .evaluate((el) => {
        el.focus()
        return document.activeElement === el
      }),
    false,
    'Collapsed inspector must not receive focus',
  )
  await page.reload()
  await seat.waitFor()
  assert.equal(await seat.getAttribute('style'), initial, 'Reload must discard the draft')

  // Read the actual 500-seat room; never save a layout.
  await page.goto(`${origin}/admin/study-rooms/1/layout`)
  await page.locator('.layout-seat').first().waitFor()
  const headingRight = await page
    .locator('.heading-copy h1')
    .evaluate((el) => el.getBoundingClientRect().right)
  assert.ok(headingRight <= width, `Room heading must fit: ${headingRight} > ${width}`)
  for (let i = 0; i < 90; i++) {
    const size = await page.locator('.layout-seat').first().boundingBox()
    if (Math.min(size.width, size.height) >= 24) break
    await page.getByRole('button', { name: '放大画布', exact: true }).click()
  }
  const target = await page.locator('.layout-seat').first().boundingBox()
  assert.ok(Math.min(target.width, target.height) >= 24, 'Dense editor can zoom to a 24px target')
  await screenshot(page, `after-editor-500-zoom-${width}`)
  results.push({
    kind: 'editor',
    width,
    room3: 'fit, pan, drag/cancel/blur, inspector, discard passed',
    denseSeatTarget: { width: target.width, height: target.height },
  })
  await context.close()
}

async function publicPlan(width, state) {
  const context = await newContext(width, state)
  const page = await context.newPage()
  for (const roomId of [1, 2]) {
    await page.goto(`${origin}/study-rooms/${roomId}`)
    await page.locator('.plan-seat').first().waitFor()
    assert.equal(await page.locator('.plan-seat').count(), roomId === 1 ? 500 : 108)
    await screenshot(page, `after-public-room${roomId}-${width}`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
    await page.getByRole('button', { name: '全屏展示', exact: true }).click()
    const dialog = page.locator('.room-plan-fullscreen')
    await dialog.locator('.public-stage').waitFor()
    await page.waitForTimeout(400)
    const zoomIn = page.getByRole('button', { name: '放大平面图', exact: true })
    for (let i = 0; i < 80 && (await zoomIn.isEnabled()); i++) await zoomIn.click()
    await page.waitForTimeout(200)
    assert.equal(await zoomIn.isEnabled(), false, 'Zoom must have a bounded upper limit')
    const target = await dialog.locator('.plan-seat').first().boundingBox()
    assert.ok(
      Math.min(target.width, target.height) >= 24,
      'Fullscreen can zoom to a 24px seat target',
    )
    if (width <= 768) {
      const zoomButton = await zoomIn.boundingBox()
      if (Math.min(zoomButton.width, zoomButton.height) < 44)
        console.log(
          'touch button diagnostic',
          await zoomIn.evaluate((el) => ({
            coarse: window.matchMedia('(pointer: coarse)').matches,
            minHeight: window.getComputedStyle(el).minHeight,
            width: window.innerWidth,
            classes: el.className,
          })),
        )
      assert.ok(
        Math.min(zoomButton.width, zoomButton.height) >= 44,
        `Touch zoom button must be 44px: ${JSON.stringify(zoomButton)}`,
      )
    }
    // Tap actual seats at the four map edges after scrolling each into view.
    const seats = dialog.locator('.plan-seat:not(:disabled)')
    const edges = await seats.evaluateAll((elements) => {
      const positions = elements.map((el, index) => ({
        index,
        x: parseFloat(el.style.left),
        y: parseFloat(el.style.top),
      }))
      return [
        ...new Set([
          positions.reduce((a, b) => (a.x < b.x ? a : b)).index,
          positions.reduce((a, b) => (a.x > b.x ? a : b)).index,
          positions.reduce((a, b) => (a.y < b.y ? a : b)).index,
          positions.reduce((a, b) => (a.y > b.y ? a : b)).index,
        ]),
      ]
    })
    for (const index of edges) {
      const seat = seats.nth(index)
      await seat.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
      if (width <= 768) await seat.tap()
      else await seat.click()
      assert.ok((await seat.getAttribute('class')).includes('selected'))
    }
    await screenshot(page, `after-fullscreen-room${roomId}-${width}`)
    await page.getByRole('button', { name: '适应全图', exact: true }).click()
    assert.equal(await page.locator('.fullscreen-tools output').innerText(), '100%')
    assert.ok(
      (await dialog.locator('.public-stage').boundingBox()).width <=
        (await page.locator('.fullscreen-content').boundingBox()).width,
    )
    await page.getByRole('button', { name: '完成选座', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '全屏展示', exact: true }).click()
    await dialog.waitFor()
    assert.equal(await page.locator('.fullscreen-tools output').innerText(), '100%')
    await page.getByRole('button', { name: '退出全屏', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    results.push({
      kind: 'public',
      width,
      roomId,
      seats: roomId === 1 ? 500 : 108,
      seatTarget: { width: target.width, height: target.height },
      edgeSelections: edges.length,
      fullscreen: 'bounded zoom, four edges, fit/reset/reopen/exit passed',
    })
  }
  await page.goto(`${origin}/study-rooms/3`)
  await page.getByText('自习室不存在或暂不可预约', { exact: true }).waitFor()
  assert.equal(await page.locator('.plan-seat').count(), 0)
  await screenshot(page, `after-public-closed-${width}`)
  results.push({
    kind: 'closed-room',
    width,
    text: 'closed room unavailable to students; no selectable seats',
  })
  await context.close()
}

try {
  const adminState = await login(accounts.admin)
  const studentState = await login(accounts.student)
  for (const width of [320, 390, 768, 1440]) {
    await editor(width, adminState)
    await publicPlan(width, studentState)
    console.log(`room plans/editor ${width}px passed`)
  }
  assert.deepEqual(blockedWrites, [], 'No backend layout mutations may be attempted')
  assert.deepEqual(errors, [], 'No browser page errors')
} finally {
  await writeFile(
    `${output}/results.json`,
    JSON.stringify(
      { realBackend: true, mockedRoutes: false, results, errors, blockedWrites },
      null,
      2,
    ),
  )
  await browser.close()
}
