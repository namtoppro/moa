import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { clearDiagnostics, diagnostics, logEvent, pruneDiagnostics } from '../src/lib/diagnostics.ts'

const now = Date.UTC(2026, 11, 16, 9)
function replace(t: TestContext, name: string, value: unknown) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, value })
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, name, saved)
    else Reflect.deleteProperty(globalThis, name)
  })
}

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now })
  const data = new Map<string, string>()
  const store = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
  }
  replace(t, 'localStorage', store)
  return { store, data }
}

test('a failed deletion stays visible and is retried when storage recovers', (t) => {
  const { store, data } = fixture(t)
  logEvent('NETWORK', 'adot')
  const remove = store.removeItem
  store.removeItem = () => {}
  assert.equal(clearDiagnostics(), false)
  assert.equal(diagnostics().temporary, true)
  assert.deepEqual(diagnostics().history, [])
  store.removeItem = remove
  pruneDiagnostics()
  assert.equal(diagnostics().temporary, false)
  assert.equal(data.has('moa-preview-logs-v1'), false)
})

test('a failed deletion cannot reintroduce cleared errors when a new error occurs', (t) => {
  const { store, data } = fixture(t)
  logEvent('CLIENT')
  const remove = store.removeItem
  store.removeItem = () => {
    throw Error('blocked')
  }
  assert.equal(clearDiagnostics(), false)
  store.removeItem = remove
  logEvent('STORAGE')
  assert.deepEqual(diagnostics().history, [{ time: now, code: 'STORAGE', provider: 'none' }])
  assert.doesNotMatch(data.get('moa-preview-logs-v1')!, /CLIENT/)
  assert.equal(clearDiagnostics(), true)
})

test('diagnostics never initiate network requests', (t) => {
  fixture(t)
  let requests = 0
  replace(t, 'fetch', () => {
    requests++
  })
  logEvent('NETWORK')
  diagnostics()
  pruneDiagnostics()
  clearDiagnostics()
  assert.equal(requests, 0)
})
