import type { Provider } from './types'

const key = 'moa-preview-logs-v1'
const retention = 7 * 24 * 60 * 60_000
const providers = new Set(['adot', 'eeum', 'talktalk', 'none'])
export const eventLabels = {
  NETWORK: '네트워크 연결 실패',
  PROVIDER: '서비스 처리 실패',
  ROUTING: '자동 배정 실패',
  STORAGE: '기기 저장 실패',
  CLIENT: '앱 처리 오류',
  LOCAL: '로컬 AI 오류',
} as const

export type Code = keyof typeof eventLabels
type Entry = { time: number; code: Code; provider: Provider | 'none' }

// Store only error categories, never prompts, responses, identifiers or exception text.
function isCode(code: unknown): code is Code {
  return typeof code === 'string' && Object.hasOwn(eventLabels, code)
}

function valid(row: unknown): row is Entry {
  if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== 3)
    return false
  const { time, code, provider } = row as Entry
  return Number.isSafeInteger(time) && time > 0 && isCode(code) && providers.has(provider)
}

// Keep unsaved events separate. Retrying a write must not restore rows deleted in another tab.
let pending: Entry[] = []
let deleting = false

function read(now: number) {
  const recent = (row: Entry) => row.time > now - retention && row.time <= now
  pending = pending.filter(recent)
  let raw: string | null
  try {
    raw = deleting ? null : localStorage.getItem(key)
  } catch {
    return { history: pending.slice().reverse(), temporary: true }
  }
  let data: unknown
  try {
    data = raw === null ? [] : JSON.parse(raw)
  } catch {
    data = null
  }
  const rows = Array.isArray(data) ? data.filter(valid).filter(recent) : []
  const changed = deleting || pending.length > 0 || !Array.isArray(data) || data.length !== rows.length
  const history = rows.concat(pending).sort((a, b) => a.time - b.time)
  if (changed) {
    try {
      if (history.length) localStorage.setItem(key, JSON.stringify(history))
      else {
        localStorage.removeItem(key)
        if (localStorage.getItem(key) !== null) return { history, temporary: true }
      }
      pending = []
      deleting = false
    } catch {
      return { history: history.reverse(), temporary: true }
    }
  }
  return { history: history.reverse(), temporary: false }
}

export function logEvent(code: Code, provider?: Provider): void {
  if (!isCode(code) || (provider !== undefined && !providers.has(provider))) return
  const time = Date.now()
  pending.push({ time, code, provider: provider ?? 'none' })
  read(time)
}

export function clearDiagnostics(): boolean {
  pending = []
  deleting = true
  return !read(Date.now()).temporary
}

export function pruneDiagnostics(): void {
  read(Date.now())
}

export function diagnostics() {
  return read(Date.now())
}
