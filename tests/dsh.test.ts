import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject, name } from '../integrations/dsh/plugin.ts'
import { planQuery } from '../src/lib/intelligence.ts'

function fakeHost() {
  type Tool = Parameters<Parameters<typeof apply>[0]['tools']['register']>[0]
  const tools: Tool[] = []
  apply({
    tools: {
      register(tool) {
        tools.push(tool)
      },
    },
  })
  assert.equal(name, 'modu-router')
  assert.deepEqual(inject, ['tools'])
  assert.equal(tools.length, 1)
  const tool = tools[0]
  assert.equal(tool.name, 'modu_route')
  assert.equal(tool.parameters.additionalProperties, false)
  return tool
}

const exec = { signal: new AbortController().signal }

test('dsh tool uses the application router and discloses no message text', async () => {
  const tool = fakeHost()
  const text = '서울에서 부산까지 아침 KTX 두 편만 찾아줘'
  const plan = planQuery({ text, id: 't', threadId: 'a', now: Date.now(), facts: [] })
  const result = await tool.execute({ text }, exec)
  assert.equal(result.intent, 'train')
  assert.equal(result.provider, plan.provider)
  assert.equal(result.status, 'suggestion')
  assert.deepEqual(Object.keys(result).sort(), [...tool.output.schema.required].sort())
  const blocks = tool.output.render({ text }, result)
  assert.deepEqual(blocks, [{ type: 'text', text: JSON.stringify(result) }])
  assert.doesNotMatch(blocks[0].text, /부산|서울|KTX/)
})

test('dsh explicit history stays local to one invocation', async () => {
  const tool = fakeHost()
  const history = ['내년 1월 16일 서울에서 부산 가. 세 명이야.', '네 명으로 바꿔']
  const text = '그 부산 여행 아침 기차 두 편만 찾아줘'
  const result = await tool.execute({ text, history }, exec)
  assert.ok(result.contextCount > 0)
  assert.doesNotMatch(JSON.stringify(result), /4명|부산|서울/)
  assert.equal((await tool.execute({ text }, exec)).contextCount, 0)
})

test('dsh refuses unknown fields, invalid requests and cancellation', async () => {
  const tool = fakeHost()
  for (const args of [
    null,
    { text: ' ' },
    { text: 'a'.repeat(4001) },
    { text: 'a', history: [false] },
    { text: 'a', history: Array(9).fill('b') },
    { text: 'a', provider: 'adot' },
  ]) {
    await assert.rejects(tool.execute(args, exec), TypeError)
  }
  await assert.rejects(tool.execute({ text: '안녕' }, { signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
})

test('dsh has no provider for execution and personal memory requests', async () => {
  const tool = fakeHost()
  const blocked = await tool.execute({ text: '식당에 전화해 줘' }, exec)
  const memory = await tool.execute({ text: '내 이름은 민정이야. 기억해 줘.' }, exec)
  assert.equal(blocked.status, 'unsupported')
  assert.equal(blocked.provider, '')
  assert.equal(memory.status, 'local')
  assert.equal(memory.provider, '')
})
