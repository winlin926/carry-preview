import { randomBytes } from 'node:crypto'
import {
  appendFileSync, existsSync, mkdirSync, realpathSync, statSync, readFileSync, renameSync, rmSync, watch, writeFileSync,
} from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { AckRecord, EventRecord, FeedbackRecord, SessionRecord, StateFile } from './types.js'

export const STATE_DIR_NAME = '.mobile-review'

/** Append-only event log plus the run state the MCP process reads. */
export class Store {
  readonly eventsPath: string
  readonly statePath: string

  constructor(readonly dir: string) {
    this.eventsPath = join(dir, 'events.jsonl')
    this.statePath = join(dir, 'state.json')
    mkdirSync(dir, { recursive: true })
    const ignore = join(dir, '.gitignore')
    // The log lives inside the user's project; keep it out of their commits without touching their .gitignore.
    if (!existsSync(ignore)) {
      try {
        writeFileSync(ignore, '*\n', { flag: 'wx' })
      } catch (error) {
        // Another CLI or MCP process can create the same folder concurrently.
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }

  append(record: EventRecord): void {
    appendFileSync(this.eventsPath, JSON.stringify(record) + '\n')
  }

  writeState(state: StateFile): void {
    const temporaryPath = this.statePath + '.' + process.pid + '.' + randomBytes(8).toString('hex') + '.tmp'
    try {
      writeFileSync(temporaryPath, JSON.stringify(state), { flag: 'wx' })
      renameSync(temporaryPath, this.statePath)
    } finally {
      rmSync(temporaryPath, { force: true })
    }
  }

  readState(): StateFile | undefined {
    try {
      return JSON.parse(readFileSync(this.statePath, 'utf8')) as StateFile
    } catch {
      return undefined
    }
  }

  // Ignore incomplete lines left by interrupted writes.
  readAll(): EventRecord[] {
    if (!existsSync(this.eventsPath)) return []
    const records: EventRecord[] = []
    for (const line of readFileSync(this.eventsPath, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try {
        const record = JSON.parse(line) as EventRecord
        if (record?.type) records.push(record)
      } catch {
        continue
      }
    }
    return records
  }

  snapshot(): { items: FeedbackRecord[]; acks: Map<string, AckRecord> } {
    const items: FeedbackRecord[] = []
    const acks = new Map<string, AckRecord>()
    for (const record of this.readAll()) {
      if (record.type === 'feedback') items.push(record)
      else if (record.type === 'ack') acks.set(record.id, record)
    }
    return { items, acks }
  }

  feedback(): { items: FeedbackRecord[]; resolved: Set<string> } {
    const { items, acks } = this.snapshot()
    return { items, resolved: new Set(acks.keys()) }
  }

  resolveFeedback(ids: string[], summary?: string): number {
    const { items, resolved } = this.feedback()
    const known = new Set(items.map((item) => item.id))
    const fresh = [...new Set(ids)].filter((id) => known.has(id) && !resolved.has(id))
    for (const id of fresh) this.ack(id, summary)
    return fresh.length
  }

  ack(id: string, summary?: string): void {
    const note = summary?.trim().slice(0, 500)
    this.append({ type: 'ack', id, at: Date.now(), by: 'mcp', ...(note ? { summary: note } : {}) } satisfies AckRecord)
  }

  session(record: Omit<SessionRecord, 'type' | 'at'>): void {
    this.append({ type: 'session', at: Date.now(), ...record })
  }
}

/** Watch events.jsonl for appends from this or other processes; 1s stat polling is the fallback. */
export function watchEvents(dir: string, onChange: () => void): () => void {
  const file = join(dir, 'events.jsonl')
  const current = () => {
    try {
      const info = statSync(file)
      return info.mtimeMs + ':' + info.size
    } catch {
      return ''
    }
  }
  let disposed = false
  let signature = current()
  let timer: NodeJS.Timeout | undefined
  const trigger = () => {
    if (disposed || timer) return
    timer = setTimeout(() => {
      timer = undefined
      if (!disposed) onChange()
    }, 40)
    timer.unref?.()
  }
  let watcher: FSWatcher | undefined
  try {
    watcher = watch(dir, (_event, filename) => {
      if (filename && String(filename) !== 'events.jsonl') return
      signature = current()
      trigger()
    })
    watcher.on('error', () => {})
  } catch {
    watcher = undefined
  }
  const poll = setInterval(() => {
    const next = current()
    if (next === signature) return
    signature = next
    trigger()
  }, 1000)
  poll.unref?.()
  return () => {
    disposed = true
    clearTimeout(timer)
    clearInterval(poll)
    watcher?.close()
  }
}

/** Walk up from a start directory looking for a run state; MOBILE_REVIEW_DIR wins when set. */
export function findStateDir(start = process.cwd()): string | undefined {
  const explicit = process.env.MOBILE_REVIEW_DIR
  if (explicit) return explicit
  let dir = resolve(start)
  for (let depth = 0; depth < 8; depth++) {
    const candidate = join(dir, STATE_DIR_NAME)
    if (existsSync(join(candidate, 'state.json'))) return candidate
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return undefined
}

export function stateDirectory(projectDir?: string): string {
  if (projectDir === undefined) return resolve(findStateDir() ?? STATE_DIR_NAME)
  const path = realpathSync.native(projectDir)
  if (!statSync(path).isDirectory()) throw new Error('项目路径必须是目录。')
  return join(path, STATE_DIR_NAME)
}
