import { createClientContribution } from './remote.js'
import { MobileReviewPanel } from './panel.jsx'
import { NS, zh, en } from './locales.js'

export const inject = ['remote']

const RESET_FIELDS = ['defaultTunnel', 'skillMode', 'customInstructions', 'mcpMode']

function registerUi(ctx) {
  const remote = ctx.remote.mobileReview
  const form = ctx.configForms.get('mobile-review')

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'mobile-review dictionaries')

  async function loadDashboard() {
    const result = await remote.dashboard()
    if (!result.ok) throw result.error
    return result.value
  }

  const face = {
    hooks: { configForm: form },
    loadDashboard,
    setConfig: (field, value) => form.set(field, value),
    resetConfig: () => form.mutate(RESET_FIELDS.map(field => ({ op: 'unset', path: [field] }))),
    stopPreview: async projectDir => {
      const result = await remote.stopPreview({ projectDir })
      if (!result.ok) throw result.error
      return result.value
    },
    resolveFeedback: async (projectDir, ids) => {
      const result = await remote.resolveFeedback({ projectDir, ids })
      if (!result.ok) throw result.error
      return result.value
    },
    reconnect: async () => {
      const result = await remote.reconnectMcp()
      if (!result.ok) throw result.error
      return result.value
    },
  }

  ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
    name: 'plugins.bundle.config',
    key: 'dsh-mobile-review',
    locale: NS,
    inject: () => face,
  }, MobileReviewPanel))
}

export async function apply(ctx) {
  const disposeRemote = await ctx.remote.$mount(createClientContribution())
  const ui = ctx.inject(['remote.mobileReview', 'slots', 'locale', 'configForms'], registerUi)
  try {
    await ui
  } catch (error) {
    await ui.dispose()
    await disposeRemote()
    throw error
  }
  return async () => {
    await ui.dispose()
    await disposeRemote()
  }
}
