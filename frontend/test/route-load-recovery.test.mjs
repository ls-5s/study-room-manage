import assert from 'node:assert/strict'
import test from 'node:test'
import { installRouteLoadRecovery } from '../src/router/route-load-recovery.ts'

function setup(confirm = async () => true) {
  let onError
  const reloaded = []
  const prompts = []
  installRouteLoadRecovery(
    {
      onError(handler) {
        onError = handler
      },
      resolve(to) {
        return { href: to.fullPath }
      },
    },
    {
      async confirm() {
        prompts.push(true)
        return confirm()
      },
      reload(href) {
        reloaded.push(href)
      },
    },
  )
  return { fail: (...args) => onError(...args), reloaded, prompts }
}

test('failed route modules offer recovery to the intended URL including seat and date', async () => {
  for (const message of [
    'Failed to fetch dynamically imported module: http://localhost/view.vue',
    'Importing a module script failed.',
    'error loading dynamically imported module: https://example/view.js',
  ]) {
    const app = setup()
    const fullPath = '/reservations/confirm?roomId=2&seatId=525&date=2026-12-03'
    await app.fail(new TypeError(message), { fullPath })
    assert.deepEqual(app.reloaded, [fullPath])
  }
})

test('cancelled recovery keeps the current page and unrelated errors are not treated as module failures', async () => {
  const app = setup(async () => false)
  await app.fail(new TypeError('Failed to fetch dynamically imported module: view.vue'), {
    fullPath: '/next',
  })
  await app.fail(new TypeError('Cannot read properties of undefined'), { fullPath: '/next' })
  assert.equal(app.prompts.length, 1)
  assert.deepEqual(app.reloaded, [])
})

test('repeated navigation errors share one pending recovery prompt', async () => {
  let decide
  const app = setup(
    () =>
      new Promise((resolve) => {
        decide = resolve
      }),
  )
  const error = new TypeError('Failed to fetch dynamically imported module: view.vue')
  const first = app.fail(error, { fullPath: '/first' })
  await app.fail(error, { fullPath: '/second' })
  assert.equal(app.prompts.length, 1)
  decide(true)
  await first
  assert.deepEqual(app.reloaded, ['/first'])
})
