import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import {
  clearDiagnostics,
  diagnostics,
  logEvent,
  pruneDiagnostics,
  type Code,
} from '../src/lib/diagnostics.ts'

const now = Date.UTC(2026, 11, 16, 8)
const minute = 60_000
const week = 7 * 24 * 60 * minute
const key = 'moa-preview-logs-v1'

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now })
  const data = new Map([['unrelated', 'preserve']])
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, value: string) => {
      data.set(k, value)
    },
    removeItem: (k: string) => {
      data.delete(k)
    },
  }
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: store })
  t.after(() => {
    clearDiagnostics()
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return { store, data }
}

test('shows errors newest first and removes records at the seven-day boundary', (t) => {
  const { data } = fixture(t)
  logEvent('NETWORK', 'adot')
  t.mock.timers.tick(1)
  logEvent('ROUTING')
  t.mock.timers.tick(week - 1)
  logEvent('CLIENT')
  logEvent('DONE' as Code, 'eeum')
  logEvent('STOPPED' as Code)
  assert.deepEqual(diagnostics().history, [
    { time: now + week, code: 'CLIENT', provider: 'none' },
    { time: now + 1, code: 'ROUTING', provider: 'none' },
  ])
  assert.doesNotMatch(data.get(key)!, /NETWORK|DONE|STOPPED/)
  t.mock.timers.tick(1)
  pruneDiagnostics()
  assert.doesNotMatch(data.get(key)!, /ROUTING/)
  t.mock.timers.tick(week - 1)
  pruneDiagnostics()
  assert.deepEqual([...data.entries()], [['unrelated', 'preserve']])
})

test('never stores free text and drops tampered, future or malformed rows', (t) => {
  const { data } = fixture(t)
  const row = { time: now, code: 'PROVIDER', provider: 'talktalk' }
  data.set(
    key,
    JSON.stringify([
      row,
      { ...row, question: 'sensitive' },
      { ...row, time: now + 1 },
      { ...row, provider: 'foreign' },
      { ...row, code: 'toString' },
      null,
      {},
    ]),
  )
  logEvent('sensitive' as Code)
  logEvent('PROVIDER', 'foreign' as 'eeum')
  assert.deepEqual(diagnostics().history, [row])
  assert.equal(data.get(key), JSON.stringify([row]))
  data.set(key, 'not json')
  assert.deepEqual(diagnostics().history, [])
  assert.equal(data.has(key), false)
})

test('keeps repeated errors distinct and clears only the diagnostics key', (t) => {
  const { data } = fixture(t)
  logEvent('LOCAL')
  logEvent('LOCAL')
  assert.equal(diagnostics().history.length, 2)
  assert.equal(clearDiagnostics(), true)
  assert.deepEqual(diagnostics().history, [])
  assert.deepEqual([...data.entries()], [['unrelated', 'preserve']])
})

test('storage failure leaves only a temporary error code without breaking chat', (t) => {
  const { store } = fixture(t)
  const save = store.setItem
  store.setItem = () => {
    throw new Error('private storage error')
  }
  logEvent('STORAGE')
  assert.equal(diagnostics().temporary, true)
  assert.doesNotMatch(JSON.stringify(diagnostics()), /private/)
  store.setItem = save
  pruneDiagnostics()
  assert.equal(diagnostics().temporary, false)
  assert.equal(diagnostics().history.length, 1)
})

test('a failed read cannot overwrite persisted history, even when writes work', (t) => {
  const { store, data } = fixture(t)
  logEvent('CLIENT')
  const get = store.getItem
  store.getItem = () => {
    throw Error('blocked')
  }
  logEvent('NETWORK')
  assert.equal(diagnostics().temporary, true)
  assert.match(data.get(key)!, /CLIENT/)
  store.getItem = get
  pruneDiagnostics()
  assert.deepEqual(
    diagnostics().history.map((row) => row.code),
    ['NETWORK', 'CLIENT'],
  )
})

test('recovered storage does not restore expired errors or rows cleared in another tab', (t) => {
  const { store, data } = fixture(t)
  logEvent('CLIENT')
  const save = store.setItem
  store.setItem = () => {
    throw Error('full')
  }
  logEvent('NETWORK')
  data.delete(key)
  assert.deepEqual(
    diagnostics().history.map((row) => row.code),
    ['NETWORK'],
  )
  t.mock.timers.tick(week)
  store.setItem = save
  pruneDiagnostics()
  assert.deepEqual(diagnostics().history, [])
  assert.equal(data.has(key), false)
})
