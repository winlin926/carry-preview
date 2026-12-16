import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronUpOutlineRegular,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  IconRefreshOutlineRegular,
  PathLabel,
  SegmentedControl,
  StateDot,
  Tag,
  relativeTime,
  writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { guidePrompt, notesView, statusLabel, statusOf } from './panel-model.js'

const DEFAULTS = { defaultTunnel: 'off', skillMode: 'all', customInstructions: '', mcpMode: 'connector' }
const TUNNELS = ['off', 'auto', 'tailscale', 'cloudflare']
const SKILL_MODES = ['all', 'manual', 'off']
const MCP_MODES = ['connector', 'silent', 'paused']
const MAX_INSTRUCTIONS = 2000

function messageOf(error) {
  return error && error.message ? error.message : String(error)
}

function relativeLabel(t, at, now) {
  const value = relativeTime(at || 0, now)
  return t('time.' + value.unit, { n: value.n })
}

function aiPrompt(t, item) {
  const params = {
    project: item.projectName,
    selector: (item.target && item.target.selector) || (item.target && item.target.tag) || 'element',
    w: (item.viewport && item.viewport.w) || 0,
    h: (item.viewport && item.viewport.h) || 0,
    safe: (item.viewport && item.viewport.safeArea && item.viewport.safeArea.b) || 0,
  }
  if (!item.note) return t('copyPromptNoNote', params)
  return t('copyPrompt', { ...params, note: JSON.stringify(item.note) })
}

function PreviewRow({ preview, t, busyKey, copiedKey, onOpen, onCopy, onStop }) {
  const tag = preview.mode === 'public'
    ? { tone: 'warning', key: 'preview.public' }
    : preview.mode === 'lan'
      ? { tone: 'success', key: 'preview.lan' }
      : { tone: 'neutral', key: 'preview.local' }
  const stopping = busyKey === 'stop:' + preview.projectDir
  const copied = copiedKey === 'preview:' + preview.projectDir
  return (
    <div className="mr-previewRow" data-mobile-review-preview={preview.projectDir}>
      <div className="mr-previewMain">
        <div className="mr-previewTitle">
          <span className="mr-title">{preview.name}</span>
          <Tag tone={tag.tone}>{t(tag.key)}</Tag>
          {preview.external ? <Tag tone="neutral">{t('preview.external')}</Tag> : null}
          <span className="mr-tertiary">:{preview.port}</span>
        </div>
        <PathLabel path={preview.projectDir} />
        {preview.warning ? <span className="mr-tertiary">{preview.warning}</span> : null}
      </div>
      <div className="mr-actions">
        <Button size="sm" variant="outline" onClick={() => onOpen(preview)}>{t('preview.openQr')}</Button>
        <Button
          size="sm"
          variant="outline"
          icon={<IconCopyOutlineRegular size={13} />}
          disabled={!preview.url}
          onClick={() => onCopy(preview)}
        >
          {copied ? t('preview.copied') : t('preview.copyLink')}
        </Button>
        <Button size="sm" variant="outline" disabled={stopping} onClick={() => onStop(preview)}>
          {stopping ? t('preview.stopping') : t('preview.stop')}
        </Button>
      </div>
    </div>
  )
}

function NoteRow({ item, t, now, open, copied, busy, onToggle, onCopy, onResolve }) {
  const target = item.target || {}
  const rect = item.rect || {}
  const viewport = item.viewport || {}
  const safe = viewport.safeArea || {}
  const visual = viewport.visual
  const consoleEntries = item.console || []
  const networkEntries = item.network || []
  const errors = consoleEntries.filter(entry => entry.level === 'error').length
  const warns = consoleEntries.filter(entry => entry.level !== 'error').length
  return (
    <div className="mr-noteRow" data-mobile-review-note={item.id}>
      <div className="mr-noteMain">
        <Tag tone={item.resolved ? 'neutral' : 'warning'}>{item.resolved ? t('note.resolved') : t('note.pending')}</Tag>
        <div className="mr-noteContent">
          <span className={item.note ? 'mr-noteText' : 'mr-noteText mr-placeholder'}>
            {item.note || t('note.noText')}
          </span>
          <div className="mr-noteMeta">
            {target.selector ? <code className="mr-mono">{target.selector}</code> : null}
            <span className="mr-tertiary">{relativeLabel(t, item.at, now)}</span>
            {item.projectName ? <span className="mr-tertiary">{item.projectName}</span> : null}
          </div>
        </div>
        <div className="mr-noteActions">
          {item.resolved ? null : (
            <>
              <Button
                size="sm"
                variant="ghost"
                icon={<IconCopyOutlineRegular size={13} />}
                onClick={() => onCopy(item)}
              >
                {copied ? t('preview.copied') : t('note.copyForAi')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                icon={<IconCheckOutlineRegular size={13} />}
                disabled={busy}
                onClick={() => onResolve(item)}
              >
                {t('note.resolve')}
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open}
            icon={open ? <IconChevronUpOutlineRegular size={13} /> : <IconChevronDownOutlineRegular size={13} />}
            onClick={() => onToggle(item.id)}
          >
            {t('note.details')}
          </Button>
        </div>
      </div>
      {open ? (
        <div className="mr-detail">
          {item.url ? (
            <div className="mr-detailLine">
              <span className="mr-detailLabel">{t('note.details.url')}</span>
              <span>{item.url}</span>
            </div>
          ) : null}
          <div className="mr-detailLine">
            <span className="mr-detailLabel">{t('note.details.element')}</span>
            <code className="mr-mono">{target.tag || 'element'}</code>
            {target.text ? <span>{target.text}</span> : null}
          </div>
          {target.outerHTML ? <code className="mr-mono">{target.outerHTML}</code> : null}
          <div className="mr-detailLine">
            <span className="mr-detailLabel">{t('note.details.rect')}</span>
            <span>{rect.w || 0}×{rect.h || 0} @ ({rect.x || 0}, {rect.y || 0})</span>
          </div>
          <div className="mr-detailLine">
            <span className="mr-detailLabel">{t('note.details.viewport')}</span>
            <span>{viewport.w || 0}×{viewport.h || 0} · DPR {viewport.dpr || 0}</span>
          </div>
          <div className="mr-detailLine">
            <span className="mr-detailLabel">{t('note.details.safeArea')}</span>
            <span>T {safe.t || 0} · R {safe.r || 0} · B {safe.b || 0} · L {safe.l || 0}px</span>
          </div>
          {visual ? (
            <div className="mr-detailLine">
              <span className="mr-detailLabel">{t('note.details.visual')}</span>
              <span>{visual.w || 0}×{visual.h || 0} · offsetTop {visual.offsetTop || 0} · scale {visual.scale || 1}</span>
            </div>
          ) : null}
          <div className="mr-detailLine">
            <span className="mr-detailLabel">{t('note.details.console')}</span>
            <span>{t('note.details.consoleCount', { errors, warns })}</span>
          </div>
          {consoleEntries.length ? (
            <ul className="mr-detailList">
              {consoleEntries.map((entry, index) => (
                <li className="mr-detailItem" key={index}>
                  <Tag tone={entry.level === 'error' ? 'danger' : 'warning'}>{entry.level || 'log'}</Tag>
                  <span>{entry.text}</span>
                </li>
              ))}
            </ul>
          ) : <span className="mr-tertiary">{t('note.details.noConsole')}</span>}
          <div className="mr-detailLine">
            <span className="mr-detailLabel">{t('note.details.network')}</span>
            <span>{networkEntries.length}</span>
          </div>
          {networkEntries.length ? (
            <ul className="mr-detailList">
              {networkEntries.map((entry, index) => (
                <li className="mr-detailItem" key={index}>
                  <Tag tone="danger">{entry.status || 'ERR'}</Tag>
                  <span>{entry.method} {entry.url}</span>
                </li>
              ))}
            </ul>
          ) : <span className="mr-tertiary">{t('note.details.noNetwork')}</span>}
        </div>
      ) : null}
    </div>
  )
}

function Guide({ t, prompt, manual, copied, onCopy }) {
  return (
    <section className="mr-guide" data-mobile-review-guide aria-label={t('guide.title')}>
      <div className="mr-guideTitle">{t('guide.title')}</div>
      <ol className="mr-guideSteps">
        <li className="mr-guideStep">
          <span className="mr-stepNo" aria-hidden="true">1</span>
          <div className="mr-stepBody">
            <span className="mr-stepTitle">{t('guide.step1')}</span>
            <div className="mr-promptRow">
              <code className="mr-prompt">{prompt}</code>
              <Button
                size="sm"
                variant="primary"
                icon={<IconCopyOutlineRegular size={13} />}
                onClick={() => onCopy()}
              >
                {copied ? t('preview.copied') : t('guide.copy')}
              </Button>
            </div>
            {manual ? <span className="mr-guideHint">{t('guide.manualHint')}</span> : null}
            {copied ? <span className="mr-guideHint" role="status">{t('guide.copiedHint')}</span> : null}
          </div>
        </li>
        <li className="mr-guideStep">
          <span className="mr-stepNo" aria-hidden="true">2</span>
          <div className="mr-stepBody">
            <span className="mr-stepTitle">{t('guide.step2')}</span>
          </div>
        </li>
        <li className="mr-guideStep">
          <span className="mr-stepNo" aria-hidden="true">3</span>
          <div className="mr-stepBody">
            <span className="mr-stepTitle">{t('guide.step3')}</span>
          </div>
        </li>
      </ol>
    </section>
  )
}

export function MobileReviewPanel(props) {
  const { t, useConfigForm } = props
  const configSnapshot = useConfigForm(snapshot => snapshot)
  const config = { ...DEFAULTS, ...(configSnapshot && configSnapshot.value ? configSnapshot.value : {}) }
  const [dashboard, setDashboard] = useState(undefined)
  const [loadError, setLoadError] = useState('')
  const [openPreviews, setOpenPreviews] = useState(true)
  const [openPrefs, setOpenPrefs] = useState(false)
  const [openAdvanced, setOpenAdvanced] = useState(false)
  const [openRules, setOpenRules] = useState(false)
  const [filterProject, setFilterProject] = useState('all')
  const [tab, setTab] = useState('pending')
  const [expanded, setExpanded] = useState(() => new Set())
  const [notice, setNotice] = useState('')
  const [busyKey, setBusyKey] = useState(null)
  const [copiedKey, setCopiedKey] = useState(null)
  const [draft, setDraft] = useState(null)
  const [savedHint, setSavedHint] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const requestSeq = useRef(0)
  const savedCustom = config.customInstructions || ''
  const draftValue = draft === null ? savedCustom : draft
  const customDirty = draft !== null && draft !== savedCustom
  const customBusy = busyKey === 'config:customInstructions'
  const configBusy = typeof busyKey === 'string' && busyKey.startsWith('config:')
  const formDisabled = !configSnapshot || configSnapshot.status !== 'ready' || !configSnapshot.writable || busyKey === 'reset'
  const hasUserOverrides = Boolean(configSnapshot && configSnapshot.user && typeof configSnapshot.user === 'object' &&
    Object.keys(configSnapshot.user).length > 0)
  const canReset = hasUserOverrides || customDirty

  const refresh = useCallback(async () => {
    if (typeof props.loadDashboard !== 'function') return
    const seq = ++requestSeq.current
    try {
      const next = await props.loadDashboard()
      if (requestSeq.current !== seq) return
      setDashboard(next)
      setLoadError('')
    } catch (error) {
      if (requestSeq.current !== seq) return
      setLoadError(messageOf(error))
    }
  }, [props.loadDashboard])

  useEffect(() => {
    setNow(Date.now())
    void refresh()
    const timer = window.setInterval(() => {
      if (document.hidden) return
      setNow(Date.now())
      void refresh()
    }, 5000)
    const onFocus = () => {
      setNow(Date.now())
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      requestSeq.current += 1
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh])

  const flashCopied = useCallback(key => {
    setCopiedKey(key)
    window.setTimeout(() => {
      setCopiedKey(current => current === key ? null : current)
    }, 2000)
  }, [])

  const copy = useCallback(async (key, text) => {
    if (await writeClipboard(text)) flashCopied(key)
  }, [flashCopied])

  const saveField = useCallback(async (field, value) => {
    const key = 'config:' + field
    setBusyKey(key)
    try {
      const ok = await props.setConfig(field, value)
      if (!ok) setNotice(t('prefs.saveFailed'))
      else {
        setNotice('')
        window.setTimeout(() => { void refresh() }, 350)
      }
      return ok
    } catch (error) {
      setNotice(t('prefs.saveFailed'))
      return false
    } finally {
      setBusyKey(current => current === key ? null : current)
    }
  }, [props.setConfig, refresh, t])

  const resolveIds = useCallback(async (projectDir, ids) => {
    if (!ids.length) return
    const key = 'resolve:' + projectDir
    setBusyKey(key)
    try {
      await props.resolveFeedback(projectDir, ids)
      setNotice('')
      await refresh()
    } catch (error) {
      setNotice(messageOf(error))
    } finally {
      setBusyKey(current => current === key ? null : current)
    }
  }, [props.resolveFeedback, refresh])

  const stopPreview = useCallback(async projectDir => {
    const key = 'stop:' + projectDir
    setBusyKey(key)
    try {
      const result = await props.stopPreview(projectDir)
      if (result && result.external) setNotice(t('preview.externalStopNotice'))
      else {
        setNotice('')
        await refresh()
      }
    } catch (error) {
      setNotice(t('preview.stopFailed'))
    } finally {
      setBusyKey(current => current === key ? null : current)
    }
  }, [props.stopPreview, refresh, t])

  const reconnect = useCallback(async () => {
    const key = 'reconnect'
    setBusyKey(key)
    try {
      await props.reconnect()
      await refresh()
    } catch (error) {
      setLoadError(messageOf(error))
    } finally {
      setBusyKey(current => current === key ? null : current)
    }
  }, [props.reconnect, refresh])

  const resetDefaults = useCallback(async () => {
    if (formDisabled || !canReset) return
    const key = 'reset'
    setSavedHint(false)
    setBusyKey(key)
    try {
      const ok = await props.resetConfig()
      if (!ok) setNotice(t('prefs.rules.resetFailed'))
      else {
        setNotice('')
        setDraft(null)
        await refresh()
      }
    } catch (error) {
      setNotice(t('prefs.rules.resetFailed'))
    } finally {
      setBusyKey(current => current === key ? null : current)
    }
  }, [canReset, formDisabled, props.resetConfig, refresh, t])

  const previews = (dashboard && dashboard.previews) || []
  const feedback = (dashboard && dashboard.feedback) || []
  const pendingAll = feedback.filter(item => !item.resolved)
  const status = statusOf(config, dashboard, loadError)
  const aiOff = config.skillMode === 'off'
  const prompt = guidePrompt(t, config.skillMode)

  const projectOptions = useMemo(() => {
    const seen = new Map()
    for (const item of feedback) if (!seen.has(item.projectDir)) seen.set(item.projectDir, item.projectName)
    return [...seen.entries()].map(([projectDir, name]) => ({ projectDir, name }))
  }, [feedback])

  useEffect(() => {
    if (filterProject !== 'all' && !projectOptions.some(item => item.projectDir === filterProject)) {
      setFilterProject('all')
    }
  }, [filterProject, projectOptions])

  const view = notesView(feedback, filterProject, tab)
  const { scoped, pending: pendingScoped, visible: visibleFeedback } = view

  const applyCustom = useCallback(async () => {
    if (!customDirty || formDisabled) return
    const ok = await saveField('customInstructions', draftValue.slice(0, MAX_INSTRUCTIONS))
    if (ok) {
      setDraft(null)
      setSavedHint(true)
      window.setTimeout(() => setSavedHint(false), 2000)
    }
  }, [customDirty, draftValue, formDisabled, saveField])

  const resolveAll = useCallback(async () => {
    const groups = new Map()
    for (const item of pendingScoped) {
      const ids = groups.get(item.projectDir) || []
      ids.push(item.id)
      groups.set(item.projectDir, ids)
    }
    if (!groups.size) return
    const key = 'resolve-all'
    setBusyKey(key)
    try {
      for (const [projectDir, ids] of groups) await props.resolveFeedback(projectDir, ids)
      setNotice('')
      await refresh()
    } catch (error) {
      setNotice(messageOf(error))
    } finally {
      setBusyKey(current => current === key ? null : current)
    }
  }, [pendingScoped, props.resolveFeedback, refresh])

  const toggleExpanded = useCallback(id => {
    setExpanded(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const settingsUnavailable = configSnapshot && configSnapshot.status === 'unavailable'
  const rulesPrompt = dashboard && dashboard.prompt ? dashboard.prompt : ''
  const rulesSkill = dashboard && dashboard.skillContent ? dashboard.skillContent : ''

  return (
    <div className="mr-root" data-mobile-review-panel>
      {aiOff ? (
        <div className="mr-alert" role="alert" data-mobile-review-ai-off>
          <div className="mr-alertMain">
            <span className="mr-alertTitle">{t('aiOff.title')}</span>
            <span className="mr-desc">{t('aiOff.desc')}</span>
          </div>
          <Button
            className="mr-alertAction"
            size="sm"
            variant="primary"
            disabled={formDisabled || busyKey === 'config:skillMode'}
            onClick={() => void saveField('skillMode', 'all')}
          >
            {busyKey === 'config:skillMode' ? t('aiOff.enabling') : t('aiOff.enable')}
          </Button>
        </div>
      ) : null}
      <section className="mr-card">
        <div className={openPreviews ? 'mr-cardHead' : 'mr-cardHead mr-collapsed'}>
          <Button
            size="sm"
            variant="ghost"
            className="mr-iconButton"
            aria-expanded={openPreviews}
            aria-label={openPreviews ? t('collapse') : t('expand')}
            icon={openPreviews ? <IconChevronUpOutlineRegular size={14} /> : <IconChevronDownOutlineRegular size={14} />}
            onClick={() => setOpenPreviews(value => !value)}
          />
          <h3 className="mr-cardTitle">{t('card.previews')}</h3>
          <span className="mr-tertiary mr-grow">
            {t('summary', { previews: previews.length, pending: pendingAll.length })}
          </span>
          <Button
            size="sm"
            variant="ghost"
            icon={<IconRefreshOutlineRegular size={14} />}
            aria-label={t('refresh')}
            title={t('refresh')}
            onClick={() => { setNow(Date.now()); void refresh() }}
          />
        </div>
        {openPreviews ? (
          <div className="mr-cardBody">
            {notice ? (
              <div className="mr-notice" role="status">
                <span>{notice}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('collapse')}
                  icon={<IconCloseOutlineRegular size={12} />}
                  onClick={() => setNotice('')}
                />
              </div>
            ) : null}
            {loadError ? (
              <div className="mr-notice" role="alert">{t('error.load', { message: loadError })}</div>
            ) : null}
            <div className="mr-statusRow">
              <StateDot state={status.dot} />
              <span className="mr-desc">{statusLabel(t, status)}</span>
              <span className="mr-grow" />
              {status.reconnect ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyKey === 'reconnect'}
                  onClick={() => void reconnect()}
                >
                  {busyKey === 'reconnect' ? t('reconnecting') : t('reconnect')}
                </Button>
              ) : null}
            </div>
            {previews.length === 0 && config.mcpMode !== 'paused' ? (
              <Guide
                t={t}
                prompt={prompt}
                manual={config.skillMode === 'manual'}
                copied={copiedKey === 'guide:prompt'}
                onCopy={() => void copy('guide:prompt', prompt)}
              />
            ) : null}
            {previews.map(preview => (
              <PreviewRow
                key={preview.projectDir}
                preview={preview}
                t={t}
                busyKey={busyKey}
                copiedKey={copiedKey}
                onOpen={item => { if (item.qrPage) window.open(item.qrPage, '_blank', 'noopener,noreferrer') }}
                onCopy={item => { if (item.url) void copy('preview:' + item.projectDir, item.url) }}
                onStop={item => void stopPreview(item.projectDir)}
              />
            ))}
            {feedback.length > 0 ? (
              <div className="mr-notes">
                {view.showFilters ? (
                  <div className="mr-filterBar">
                    {view.showProjectFilter ? (
                      <select
                        className="mr-select"
                        aria-label={t('notes.project')}
                        value={filterProject}
                        onChange={event => setFilterProject(event.target.value)}
                      >
                        <option value="all">{t('notes.allProjects')}</option>
                        {projectOptions.map(option => (
                          <option key={option.projectDir} value={option.projectDir}>{option.name}</option>
                        ))}
                      </select>
                    ) : null}
                    <SegmentedControl
                      id="mobile-review-notes-tab"
                      label={t('notes.title')}
                      value={tab}
                      options={[
                        { value: 'pending', label: t('notes.tab.pending', { n: pendingScoped.length }) },
                        { value: 'all', label: t('notes.tab.all', { n: scoped.length }) },
                      ]}
                      onChange={setTab}
                    />
                    <span className="mr-grow" />
                    {pendingScoped.length >= 2 ? (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<IconCheckOutlineRegular size={13} />}
                        disabled={busyKey === 'resolve-all'}
                        onClick={() => void resolveAll()}
                      >
                        {t('notes.resolveAll', { n: pendingScoped.length })}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
                {view.showEmptyPending ? (
                  <div className="mr-empty mr-emptyAction">
                    <span>{t('notes.noPending', { n: scoped.length })}</span>
                    <Button size="sm" variant="outline" onClick={() => setTab('all')}>
                      {t('notes.viewResolved')}
                    </Button>
                  </div>
                ) : view.showEmpty ? (
                  <div className="mr-empty">{t('notes.empty')}</div>
                ) : visibleFeedback.map(item => (
                  <NoteRow
                    key={item.id}
                    item={item}
                    t={t}
                    now={now}
                    open={expanded.has(item.id)}
                    copied={copiedKey === 'note:' + item.id}
                    busy={busyKey === 'resolve:' + item.projectDir || busyKey === 'resolve-all'}
                    onToggle={toggleExpanded}
                    onCopy={entry => void copy('note:' + entry.id, aiPrompt(t, entry))}
                    onResolve={entry => void resolveIds(entry.projectDir, [entry.id])}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="mr-card">
        <div className={openPrefs ? 'mr-cardHead' : 'mr-cardHead mr-collapsed'}>
          <Button
            size="sm"
            variant="ghost"
            className="mr-iconButton"
            aria-expanded={openPrefs}
            aria-label={openPrefs ? t('collapse') : t('expand')}
            icon={openPrefs ? <IconChevronUpOutlineRegular size={14} /> : <IconChevronDownOutlineRegular size={14} />}
            onClick={() => setOpenPrefs(value => !value)}
          />
          <h3 className="mr-cardTitle mr-grow">{t('card.preferences')}</h3>
        </div>
        {openPrefs ? (
          <div className="mr-cardBody">
            {settingsUnavailable ? <div className="mr-notice" role="alert">{t('settings.unavailable')}</div> : null}
            <div className="mr-row">
              <div className="mr-rowMain">
                <span className="mr-title">{t('prefs.defaultTunnel')}</span>
                <span className="mr-desc">{t('prefs.defaultTunnel.desc')}</span>
              </div>
              <div className="mr-control">
                <SegmentedControl
                  id="mobile-review-tunnel"
                  className="mr-segmented"
                  label={t('prefs.defaultTunnel')}
                  value={config.defaultTunnel}
                  options={TUNNELS.map(value => ({ value, label: t('prefs.tunnel.' + value) }))}
                  disabled={formDisabled || busyKey === 'config:defaultTunnel'}
                  onChange={next => void saveField('defaultTunnel', next)}
                />
              </div>
            </div>
            <div className="mr-row">
              <div className="mr-rowMain">
                <span className="mr-title">{t('prefs.skillMode')}</span>
                <span className="mr-desc">{t('prefs.skillMode.desc')}</span>
              </div>
              <div className="mr-control">
                <SegmentedControl
                  id="mobile-review-skill-mode"
                  className="mr-segmented"
                  label={t('prefs.skillMode')}
                  value={config.skillMode}
                  options={SKILL_MODES.map(value => ({ value, label: t('prefs.skill.' + value) }))}
                  disabled={formDisabled || busyKey === 'config:skillMode'}
                  onChange={next => void saveField('skillMode', next)}
                />
              </div>
            </div>
            <div className="mr-row" style={{ display: 'block' }}>
              <div className="mr-rowMain">
                <span className="mr-title">{t('prefs.custom')}</span>
                <span className="mr-desc">{t('prefs.custom.desc')}</span>
              </div>
              <textarea
                className="mr-textarea"
                style={{ marginTop: 8 }}
                aria-label={t('prefs.custom')}
                maxLength={MAX_INSTRUCTIONS}
                placeholder={t('prefs.custom.placeholder')}
                value={draftValue}
                disabled={formDisabled || customBusy}
                onChange={event => setDraft(event.target.value)}
              />
              <div className="mr-textareaFoot">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={formDisabled || !customDirty || customBusy}
                  onClick={() => void applyCustom()}
                >
                  {customBusy ? t('prefs.custom.applying') : t('prefs.custom.apply')}
                </Button>
                {customDirty ? <span className="mr-tertiary">{t('prefs.custom.unsaved')}</span> : null}
                {!customDirty && savedHint ? <span className="mr-tertiary">{t('prefs.custom.saved')}</span> : null}
                <span className="mr-grow" />
                <span className="mr-tertiary">{draftValue.length}/{MAX_INSTRUCTIONS}</span>
              </div>
            </div>
            <div className="mr-row" style={{ display: 'block' }}>
              <div className="mr-filterBar" style={{ paddingTop: 0 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={openAdvanced}
                  icon={openAdvanced ? <IconChevronUpOutlineRegular size={13} /> : <IconChevronDownOutlineRegular size={13} />}
                  onClick={() => setOpenAdvanced(value => !value)}
                >
                  {t('prefs.advanced')}
                </Button>
              </div>
              {openAdvanced ? (
                <div className="mr-advancedBody">
                  <div className="mr-row">
                    <div className="mr-rowMain">
                      <span className="mr-title">{t('prefs.mcpMode')}</span>
                      <span className="mr-desc">{t('prefs.mcpMode.desc')}</span>
                    </div>
                    <div className="mr-control">
                      <SegmentedControl
                        id="mobile-review-mcp-mode"
                        className="mr-segmented"
                        label={t('prefs.mcpMode')}
                        value={config.mcpMode}
                        options={MCP_MODES.map(value => ({ value, label: t('prefs.mcp.' + value) }))}
                        disabled={formDisabled || busyKey === 'config:mcpMode'}
                        onChange={next => void saveField('mcpMode', next)}
                      />
                    </div>
                  </div>
                  <div className="mr-row" style={{ display: 'block' }}>
                    <div className="mr-rowMain">
                      <span className="mr-title">{t('prefs.rules')}</span>
                      <span className="mr-desc">{t('prefs.rules.desc')}</span>
                    </div>
                    <div className="mr-filterBar" style={{ paddingBottom: 0 }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={openRules}
                        icon={openRules ? <IconChevronUpOutlineRegular size={13} /> : <IconChevronDownOutlineRegular size={13} />}
                        onClick={() => setOpenRules(value => !value)}
                      >
                        {openRules ? t('prefs.rules.hide') : t('prefs.rules.show')}
                      </Button>
                      <span className="mr-grow" />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={formDisabled || configBusy || !canReset}
                        onClick={() => void resetDefaults()}
                      >
                        {t('prefs.rules.reset')}
                      </Button>
                    </div>
                    {openRules ? (
                      <div>
                        {dashboard && dashboard.paused ? (
                          <p className="mr-rule">{t('prefs.rules.paused')}</p>
                        ) : (
                          <>
                            <div className="mr-ruleTitle">{t('prefs.rules.prompt')}</div>
                            <pre className="mr-rule">{rulesPrompt}</pre>
                            <div className="mr-ruleTitle">{t('prefs.rules.skill')}</div>
                            {rulesSkill
                              ? <pre className="mr-rule">{rulesSkill}</pre>
                              : <p className="mr-rule">{t('prefs.rules.skillOff')}</p>}
                          </>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
