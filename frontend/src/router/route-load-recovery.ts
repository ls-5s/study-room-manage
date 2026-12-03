import type { Router } from 'vue-router'

interface RecoveryActions {
  confirm: () => Promise<boolean>
  reload: (href: string) => void
}

export function installRouteLoadRecovery(
  router: Pick<Router, 'onError' | 'resolve'>,
  actions: RecoveryActions,
) {
  let prompting = false
  router.onError(async (error, to) => {
    if (
      prompting ||
      !(error instanceof Error) ||
      !/failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module/i.test(
        error.message,
      )
    )
      return

    prompting = true
    try {
      // Reopen the intended route so a failed seat-selection transition keeps its query.
      const href = router.resolve(to).href
      if (await actions.confirm()) actions.reload(href)
    } finally {
      prompting = false
    }
  })
}
