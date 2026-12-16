/** Pure view-state rules for the dashboard, kept outside the component so `node --test` can cover them. */

export function statusOf(config, dashboard, loadError) {
  if (config.mcpMode === 'paused') return { dot: 'warning', key: 'status.paused', reconnect: false }
  if (!dashboard) return { dot: loadError ? 'error' : 'ongoing', key: loadError ? 'status.error' : 'status.loading', reconnect: false }
  const state = dashboard.mcp && dashboard.mcp.state
  if (state === 'connecting' || state === 'reconnecting') return { dot: 'ongoing', key: 'status.loading', reconnect: false }
  if (state === 'disabled') return { dot: 'warning', key: 'status.paused', reconnect: false }
  if (state !== 'connected') return { dot: 'error', key: 'status.error', reconnect: true }
  const count = Array.isArray(dashboard.previews) ? dashboard.previews.length : 0
  if (count === 0) return { dot: 'idle', key: 'status.notStarted', reconnect: false }
  return {
    dot: 'done',
    key: count === 1 ? 'status.runningOne' : 'status.runningMany',
    params: { n: count },
    reconnect: false,
  }
}

export function statusLabel(t, status) {
  return status.params ? t(status.key, status.params) : t(status.key)
}

export function notesView(feedback, filterProject, tab) {
  const scoped = filterProject === 'all' ? feedback : feedback.filter(item => item.projectDir === filterProject)
  const pending = scoped.filter(item => !item.resolved)
  const single = feedback.length <= 1
  const visible = single ? scoped : tab === 'pending' ? pending : scoped
  const showFilters = !single
  const showEmptyPending = !single && tab === 'pending' && pending.length === 0 && scoped.length > 0
  return {
    scoped,
    pending,
    visible,
    showFilters,
    showProjectFilter: showFilters && new Set(feedback.map(item => item.projectDir)).size > 1,
    showEmptyPending,
    showEmpty: visible.length === 0 && !showEmptyPending,
  }
}

export function guidePrompt(t, skillMode) {
  return t(skillMode === 'manual' ? 'guide.promptManual' : 'guide.prompt')
}
