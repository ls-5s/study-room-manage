/* global document, sessionStorage, localStorage, getComputedStyle, fetch */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'

// Read-only interactions against local real services. Empty forms never submit valid data.
const require = createRequire(import.meta.url)
const pw = require(process.env.MOBILE_QA_PLAYWRIGHT || 'playwright')
const origin = process.env.MOBILE_QA_ORIGIN || 'http://localhost:43081'
const api = process.env.MOBILE_QA_API || 'http://127.0.0.1:43080/api/v1'
const output = fileURLToPath(new URL('../../output/mobile-qa-20261203/overlays/', import.meta.url))
const accounts = JSON.parse(
  await readFile(
    process.env.MOBILE_QA_ACCOUNTS ||
      new URL('../../output/qa-human-20261203/local-accounts.json', import.meta.url),
    'utf8',
  ),
)
const tokens = {}
for (const role of ['student', 'admin']) {
  const response = await fetch(api + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(accounts[role]),
  })
  assert.ok(response.ok)
  tokens[role] = (await response.json()).data.token
}
const engine = process.env.MOBILE_QA_ENGINE || 'chromium'
const browser = await pw[engine].launch({
  headless: true,
  ...(process.env.MOBILE_QA_BROWSER ? { executablePath: process.env.MOBILE_QA_BROWSER } : {}),
})
const results = []
const exceptions = []
let failure
await mkdir(output, { recursive: true })

async function settle(page) {
  await page.locator('#main-content, #auth-content').waitFor()
  await page.waitForFunction(() => getComputedStyle(document.body).margin === '0px')
  await page.locator('.el-loading-mask:visible').first().waitFor({ state: 'hidden' })
  await page.waitForTimeout(350)
}

async function check(page, label, overlay) {
  await page.waitForTimeout(350)
  const size = page.viewportSize()
  if (overlay) {
    let rect = await overlay.boundingBox()
    // WebKit can expose a drawer before its entrance transform is removed.
    for (
      let attempt = 0;
      attempt < 20 && rect && (rect.x < -1 || rect.x + rect.width > size.width + 1);
      attempt++
    ) {
      await page.waitForTimeout(100)
      rect = await overlay.boundingBox()
    }
    assert.ok(
      rect &&
        rect.x >= -1 &&
        rect.y >= -1 &&
        rect.x + rect.width <= size.width + 1 &&
        rect.y + rect.height <= size.height + 1,
      `${label}: overlay outside viewport ${JSON.stringify(rect)}`,
    )
    const footer = overlay.locator('.el-dialog__footer button, .el-drawer__footer button').last()
    if (await footer.count()) {
      await footer.scrollIntoViewIfNeeded()
      await footer.click({ trial: true })
    }
  }
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }))
  assert.ok(dimensions.scroll <= dimensions.width + 1, `${label}: page overflow`)
  const file = `${engine}-${size.width}-${label}.png`
  await page.screenshot({ path: output + file, fullPage: !overlay })
  results.push({
    label,
    ...size,
    theme: await page.locator('html').getAttribute('data-theme'),
    passed: true,
    screenshot: file,
  })
}

async function closeDrawer(page) {
  const drawer = page.locator('.el-drawer:visible').last()
  await drawer.locator('.el-drawer__close-btn').click()
  await drawer.waitFor({ state: 'hidden' })
}

try {
  for (const width of (process.env.MOBILE_QA_OVERLAY_WIDTHS || '320,390,844')
    .split(',')
    .map(Number)) {
    const context = await browser.newContext({
      viewport: { width, height: width === 844 ? 390 : 740 },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'reduce',
    })
    context.setDefaultTimeout(7000)
    await context.addInitScript((token) => {
      sessionStorage.setItem('study-room-access-token', token)
      localStorage.setItem('study-room-theme', 'dark')
    }, tokens.admin)
    const page = await context.newPage()
    page.on('pageerror', (error) => exceptions.push(error.message))
    await page.goto(origin + '/admin/users')
    await settle(page)
    await page
      .getByRole('button', { name: /^(查看详情|详情)$/ })
      .first()
      .click()
    await page.getByRole('dialog', { name: '用户详情', exact: true }).waitFor()
    await check(page, 'user-detail', page.locator('.el-drawer:visible'))
    await closeDrawer(page)
    // Open account status confirmation without changing any account.
    const statusButton = page
      .getByRole('button', { name: /^(停用账号|停用)$/ })
      .filter({ hasNot: page.locator('[disabled]') })
    for (const button of await statusButton.all()) {
      if (await button.isEnabled()) {
        await button.click()
        break
      }
    }
    const statusDialog = page.locator('.el-dialog:visible')
    await statusDialog.waitFor()
    await check(page, 'user-status-confirmation', statusDialog)
    await statusDialog.getByRole('button', { name: '取消', exact: true }).click()
    await statusDialog.waitFor({ state: 'hidden' })

    await page.goto(origin + '/admin/study-rooms')
    await settle(page)
    await page
      .getByRole('textbox', { name: '搜索名称或位置', exact: true })
      .fill('移动端不存在的自习室')
    await page.getByRole('button', { name: '查询', exact: true }).click()
    await page.getByText('暂无符合条件的自习室', { exact: true }).waitFor()
    await check(page, 'room-filter-empty')
    await page.getByRole('button', { name: '重置筛选', exact: true }).click()
    await settle(page)
    await check(page, 'room-filter-reset')
    await page.getByRole('button', { name: '新增自习室', exact: true }).first().click()
    const roomDialog = page.locator('.el-dialog:visible')
    await roomDialog.getByRole('button', { name: '保存', exact: true }).click()
    await roomDialog.locator('.el-form-item__error').first().waitFor()
    await check(page, 'room-create-validation', roomDialog)
    await roomDialog.getByRole('button', { name: '取消', exact: true }).click()
    await roomDialog.waitFor({ state: 'hidden' })
    await page.getByRole('button', { name: '开放时段', exact: true }).first().click()
    const slotDrawer = page.locator('.el-drawer:visible')
    await slotDrawer.getByRole('button', { name: '新增时段', exact: true }).waitFor()
    await check(page, 'time-slot-drawer', slotDrawer)
    await slotDrawer.getByRole('button', { name: '新增时段', exact: true }).click()
    const slotDialog = page.locator('.el-dialog:visible')
    await slotDialog.getByRole('button', { name: '保存', exact: true }).click()
    await slotDialog.locator('.el-form-item__error').first().waitFor()
    await check(page, 'time-slot-validation', slotDialog)
    await slotDialog.getByRole('combobox').first().click()
    await page.locator('.el-select-dropdown:visible').waitFor()
    await check(page, 'time-options')
    await page.keyboard.press('Escape')
    await slotDialog.getByRole('button', { name: '取消', exact: true }).click()
    await slotDialog.waitFor({ state: 'hidden' })
    await closeDrawer(page)

    for (const [route, button, baseTitle] of [
      ['/admin/reservations', '详情', 'reservation-detail'],
      ['/admin/violations', '详情', 'violation-detail'],
      ['/admin/feedback', '处理', 'feedback-detail'],
    ]) {
      await page.goto(origin + route)
      await settle(page)
      let title = baseTitle
      if (
        route === '/admin/violations' &&
        (await page.getByRole('button', { name: button, exact: true }).count()) === 0
      ) {
        title = 'fixture-' + baseTitle
        // The real local database has no violations. Add a labelled read-only fixture
        // for the detail drawer, long explanation and multi-page UI only.
        await page.route('**/api/v1/admin/violations?**', (request) =>
          request.fulfill({
            json: {
              code: 'OK',
              message: 'QA fixture',
              data: {
                summary: {
                  activeCount: 0,
                  threshold: 3,
                  restrictionDays: 7,
                  restrictionUntil: null,
                },
                items: [
                  {
                    id: 'qa-mobile-violation',
                    type: 'no_show',
                    status: 'revoked',
                    reason: '移动端模拟长说明'.repeat(80),
                    occurredAt: '2026-12-03T08:00:00+08:00',
                    resolvedAt: null,
                    resolutionReason: null,
                    roomName: '移动端模拟房间',
                    seatNo: 'QA-01',
                    reserveDate: '2026-12-03',
                    startAt: '2026-12-03T08:00:00+08:00',
                    endAt: '2026-12-03T10:00:00+08:00',
                    student: {
                      id: 'qa-student',
                      studentNo: 'QA0001',
                      displayName: '模拟测试学生',
                      username: 'qa-only',
                    },
                    resolvedBy: null,
                  },
                ],
                page: Number(new URL(request.request().url()).searchParams.get('page') || 1),
                pageSize: 10,
                total: 41,
              },
            },
          }),
        )
        await page.reload()
        await settle(page)
      }
      await page.getByRole('button', { name: button, exact: true }).first().click()
      const drawer = page.locator('.el-drawer:visible')
      await drawer.waitFor()
      await check(page, title, drawer)
      await closeDrawer(page)
      if (title.startsWith('fixture-')) {
        const request = page.waitForRequest(
          (r) =>
            r.url().includes('/admin/violations?') &&
            new URL(r.url()).searchParams.get('page') === '2',
        )
        await page.locator('.el-pagination .btn-next').click()
        await request
        await settle(page)
        await check(page, 'fixture-pagination-next')
      }
      const query = page.getByRole('button', { name: '查询', exact: true })
      await query.click()
      await settle(page)
      await page.getByRole('button', { name: '重置', exact: true }).click()
      await settle(page)
      await check(page, title + '-filters')
    }
    await page.goto(origin + '/profile')
    await settle(page)
    await page.getByRole('tab', { name: '修改密码', exact: true }).click()
    await page.getByRole('button', { name: '更新密码', exact: true }).click()
    await page.locator('.el-form-item__error').first().waitFor()
    await check(page, 'password-validation')
    await context.close()
    const guest = await browser.newContext({
      viewport: { width, height: width === 844 ? 390 : 740 },
      isMobile: true,
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    guest.setDefaultTimeout(7000)
    const auth = await guest.newPage()
    auth.on('pageerror', (error) => exceptions.push(error.message))
    await auth.goto(origin + '/login')
    await settle(auth)
    await auth.getByRole('button', { name: '登录', exact: true }).click()
    await auth.locator('.el-form-item__error').first().waitFor()
    await check(auth, 'login-validation')
    await auth.goto(origin + '/register')
    await settle(auth)
    await auth.getByRole('button', { name: '创建账号', exact: true }).click()
    await auth.locator('.el-form-item__error').first().waitFor()
    await check(auth, 'register-validation')
    await guest.close()
    console.log(`PASS overlays ${width}px`)
  }
} catch (error) {
  failure = error
} finally {
  await browser.close()
  await writeFile(
    output + `${engine}-results.json`,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        mode: 'real local API; fixture-labelled violation data supplements empty local database; no business writes',
        total: results.length,
        exceptions,
        failure: failure?.message || null,
        results,
      },
      null,
      2,
    ),
  )
}
if (failure) throw failure
assert.deepEqual(exceptions, [], 'Browser exceptions occurred')
console.log(`PASS ${results.length} overlay checks`)
