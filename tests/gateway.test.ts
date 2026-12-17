import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { test, type TestContext } from 'node:test'
import { configuredProviders, gateway } from '../src/lib/gateway.ts'
import type { Provider } from '../src/lib/types.ts'

const healthy = { service: 'moa', status: 'ok', harnesses: { mirrorMode: 'off' } }
const reply = (provider: Provider, content = '합성 답변') => ({
  provider,
  choices: [{ message: { role: 'assistant', content } }],
})

function isolate(t: TestContext) {
  for (const name of ['MOA_PREVIEW_GATEWAY_URL', 'MOA_PREVIEW_GATEWAY_KEY', 'MOA_PREVIEW_PROVIDERS']) {
    const old = process.env[name]
    delete process.env[name]
    t.after(() => {
      if (old === undefined) delete process.env[name]
      else process.env[name] = old
    })
  }
}

async function local(
  t: TestContext,
  respond: (req: IncomingMessage, res: ServerResponse, body: string) => void,
) {
  isolate(t)
  const paths: string[] = []
  const server = createServer(async (req, res) => {
    paths.push(`${req.method} ${req.url}`)
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    res.setHeader('Content-Type', 'application/json')
    respond(req, res, Buffer.concat(chunks).toString('utf8'))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  process.env.MOA_PREVIEW_GATEWAY_URL = `http://localhost:${addr.port}/v1/`
  process.env.MOA_PREVIEW_PROVIDERS = 'adot,eeum,talktalk'
  return paths
}

test('explicit loopback URL and provider allowlist are both required', async (t) => {
  isolate(t)
  assert.deepEqual(configuredProviders(), [])
  process.env.MOA_PREVIEW_PROVIDERS = 'adot, unknown,eeum,adot'
  for (const url of [
    'https://example.invalid',
    'http://localhost.example.invalid',
    'http://127.0.0.1@localhost',
    'http://localhost/other/../v1',
    'file:///v1',
    'http://[::2]',
    'http://localhost:0',
    'http://localhost:65536',
    'http://127.0.0.1/v1?debug=1',
    'http://localhost/#test',
  ]) {
    process.env.MOA_PREVIEW_GATEWAY_URL = url
    assert.deepEqual(configuredProviders(), [])
  }
  for (const url of ['http://127.0.0.1:8700', 'https://[::1]/v1']) {
    process.env.MOA_PREVIEW_GATEWAY_URL = url
    assert.deepEqual(configuredProviders(), ['adot', 'eeum'])
  }
  assert.equal((await gateway('talktalk', '허용 안 됨')).ok, false)
  delete process.env.MOA_PREVIEW_PROVIDERS
  assert.deepEqual(configuredProviders(), [])
  assert.equal((await gateway('adot', '허용 안 됨')).ok, false)
})

test('sends one message, pins each service, isolates sessions and limits credentials to POST', async (t) => {
  const ids = new Set<string>()
  const models = { adot: 'skt/adot-all', eeum: 'daum/eeumcube', talktalk: 'kakao/talktalk' }
  const paths = await local(t, (req, res, body) => {
    assert.equal(req.headers.cookie, undefined)
    if (req.url === '/v1/health') {
      assert.equal(req.headers.authorization, undefined)
      assert.equal(body, '')
      res.end(JSON.stringify(healthy))
      return
    }
    const provider = req.headers['x-modutomation-account'] as Provider
    assert.equal(req.headers['x-modutomation-no-fallback'], 'true')
    assert.equal(req.headers.authorization, 'Bearer synthetic-test-only')
    const data = JSON.parse(body)
    assert.equal(typeof data.session_id, 'string')
    ids.add(data.session_id)
    assert.deepEqual(data, {
      model: models[provider],
      session_id: data.session_id,
      stream: false,
      provider: { order: [provider], allow_fallbacks: false },
      messages: [{ role: 'user', content: '부산 여행 4명' }],
    })
    res.setHeader('X-Modu-Provider', provider)
    res.end(JSON.stringify({ ...reply(provider), session_id: data.session_id, diagnostic: 'private' }))
  })
  process.env.MOA_PREVIEW_GATEWAY_KEY = 'synthetic-test-only'
  for (const provider of ['adot', 'eeum', 'talktalk', 'adot'] as const) {
    assert.deepEqual(await gateway(provider, '부산 여행 4명'), { ok: true, text: '합성 답변' })
  }
  assert.equal(ids.size, 4)
  assert.deepEqual(paths, Array(4).fill(['GET /v1/health', 'POST /v1/chat/completions']).flat())
})

test('legacy gateway id modutomation is still accepted', async (t) => {
  const paths = await local(t, (req, res) => {
    if (req.url === '/v1/health') {
      res.end(JSON.stringify({ ...healthy, service: 'modutomation' }))
      return
    }
    res.end(JSON.stringify(reply('adot')))
  })
  assert.deepEqual(await gateway('adot', '질문'), { ok: true, text: '합성 답변' })
  assert.deepEqual(paths, ['GET /v1/health', 'POST /v1/chat/completions'])
})

test('unknown mirroring settings or active harness stop before sending the question', async (t) => {
  let health: unknown = { ...healthy, harnesses: { mirrorMode: 'native' } }
  const paths = await local(t, (_req, res) => res.end(JSON.stringify(health)))
  assert.equal((await gateway('adot', '질문')).ok, false)
  health = { status: 'ok' }
  assert.equal((await gateway('adot', '질문')).ok, false)
  assert.deepEqual(paths, ['GET /v1/health', 'GET /v1/health'])
})

test('no retries or redirect following, no upstream error leaks', async (t) => {
  let status = 401
  const paths = await local(t, (req, res) => {
    if (req.method === 'GET') return res.end(JSON.stringify(healthy))
    assert.equal(req.headers.authorization, undefined)
    res.writeHead(status, { Location: '/not-allowed' })
    res.end('private-upstream-error')
  })
  for (status of [307, 400, 401, 403, 409, 429, 500, 502, 503, 504]) {
    const result = await gateway('eeum', '질문')
    assert.ok(!result.ok)
    assert.equal(result.retryable, status === 502 || status === 503)
    assert.doesNotMatch(result.error, /private-upstream-error/)
  }
  assert.equal(paths.length, 20)
  assert.ok(!paths.some((path) => path.includes('not-allowed')))
})

test('rejects cross-provider, mirrored, malformed, oversized or secret-bearing replies', async (t) => {
  const variants: Array<[string, Record<string, string>]> = [
    [JSON.stringify(reply('eeum')), {}],
    [JSON.stringify(reply('adot')), { 'X-Modu-Provider': 'eeum' }],
    [JSON.stringify(reply('adot')), { 'X-Modu-Fallback-Used': 'true' }],
    [JSON.stringify(reply('adot')), { 'X-Modu-Harness-Synced': 'example' }],
    [JSON.stringify({ ...reply('adot'), session_id: 'wrong' }), {}],
    [JSON.stringify(reply('adot', 'synthetic-test-only')), {}],
    [JSON.stringify(reply('adot', '  ')), {}],
    [JSON.stringify(reply('adot', 'a'.repeat(1_048_576))), {}],
    ['not-json', {}],
  ]
  const paths = await local(t, (req, res) => {
    if (req.method === 'GET') return res.end(JSON.stringify(healthy))
    const [body, headers] = variants.shift()!
    res.writeHead(200, headers)
    res.end(body)
  })
  process.env.MOA_PREVIEW_GATEWAY_KEY = 'synthetic-test-only'
  const count = variants.length
  for (let i = 0; i < count; ++i) {
    const result = await gateway('adot', '질문')
    assert.ok(!result.ok && !result.retryable)
    assert.doesNotMatch(result.error, /synthetic-test-only/)
  }
  assert.equal(paths.length, 2 * count)
})

test('abort and timeout stop during body transfer and never retry', async (t) => {
  const controller = new AbortController()
  const paths = await local(t, (req, res) => {
    if (req.method === 'GET') return res.end(JSON.stringify(healthy))
    res.write('{"partial":')
    controller.abort()
  })
  const aborted = await gateway('adot', '도중 취소', controller.signal)
  assert.ok(!aborted.ok && !aborted.retryable)
  assert.match(aborted.error, /중지/)
  assert.equal((await gateway('adot', '이미 취소', controller.signal)).ok, false)
  assert.equal(paths.length, 2)
  const timedOut = await gateway('adot', '시간 초과', AbortSignal.timeout(150))
  assert.ok(!timedOut.ok && !timedOut.retryable)
  assert.match(timedOut.error, /시간/)
  assert.equal(paths.length, 4)
})
