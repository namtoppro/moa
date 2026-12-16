import assert from 'node:assert/strict'
import test from 'node:test'
import ToolsService from '@deepseek-ai/dsh-tools'
import { routeWithDsh } from '../integrations/dsh/runtime.ts'
import { routes } from '../src/lib/intelligence.ts'
import type { Intent } from '../src/lib/types.ts'

test('the official DSH tool pipeline receives only a classified intent', async (t) => {
  const execute = t.mock.method(ToolsService.prototype, 'execute')
  const result = await routeWithDsh('train')
  assert.deepEqual(result, { provider: 'talktalk', alternatives: ['adot'] })
  assert.equal(execute.mock.callCount(), 1)
  const [batch] = execute.mock.calls[0].arguments
  assert.deepEqual(Object.keys(batch).sort(), ['calls', 'signal'])
  assert.equal(batch.calls.length, 1)
  assert.equal(batch.calls[0].name, 'modu_dispatch')
  assert.deepEqual(JSON.parse(batch.calls[0].arguments), { intent: 'train' })
})

test('parallel DSH assignments preserve route priority and isolate mutable results', async () => {
  const intents = Object.keys(routes) as Intent[]
  const results = await Promise.all(intents.map((intent) => routeWithDsh(intent)))
  for (const [index, intent] of intents.entries()) {
    const [provider, alternatives] = routes[intent]
    assert.deepEqual(results[index], { provider, alternatives })
    assert.notStrictEqual(results[index].alternatives, alternatives)
  }
  const first = await routeWithDsh('general')
  first.alternatives.reverse()
  assert.deepEqual((await routeWithDsh('general')).alternatives, ['talktalk', 'adot'])
})

test('invalid or private payloads never reach DSH', async (t) => {
  const execute = t.mock.method(ToolsService.prototype, 'execute')
  for (const value of [
    '__proto__',
    'constructor',
    '부산행 기차',
    { intent: 'train', text: '개인 발화' },
    null,
  ]) {
    await assert.rejects(routeWithDsh(value as Intent), TypeError)
  }
  assert.equal(execute.mock.callCount(), 0)
})

test('a missing execution result cannot silently turn into a service assignment', async (t) => {
  t.mock.method(ToolsService.prototype, 'execute', async () => ({
    results: [],
    additionalContexts: [],
    concluded: false,
  }))
  await assert.rejects(routeWithDsh('train'), /DSH/)
})
