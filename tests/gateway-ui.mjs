// Run after a production build with `node tests/gateway-ui.mjs`.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { chromium } from 'playwright'

const host = '127.0.0.1'
const servers = []
async function listen(handler) {
  const server = createServer(handler)
  servers.push(server)
  server.listen(0, host)
  await once(server, 'listening')
  return `http://${host}:${server.address().port}`
}

const paths = []
const calls = []
const answers = {
  eeum: '모의 여행 답변 · 해양박물관과 영화의전당',
  adot: '모의 열차 답변 · 네 명의 오전 일정',
}
const models = { eeum: 'daum/eeumcube', talktalk: 'kakao/talktalk', adot: 'skt/adot-all' }
const operatorKey = 'synthetic-ui-only'

async function mock(req, res) {
  paths.push(`${req.method} ${req.url}`)
  res.setHeader('Content-Type', 'application/json')
  if (req.method === 'GET' && req.url === '/v1/health') {
    return res.end(
      JSON.stringify({ service: 'modutomation', status: 'ok', harnesses: { mirrorMode: 'off' } }),
    )
  }
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return res.writeHead(404).end()
  if (req.headers.authorization !== `Bearer ${operatorKey}`) return res.writeHead(401).end()
  const provider = req.headers['x-modutomation-account']
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = JSON.parse(Buffer.concat(chunks).toString())
  calls.push({ provider, body, pinned: req.headers['x-modutomation-no-fallback'] })
  if (provider === 'talktalk') return res.writeHead(503).end('synthetic failure')
  res.setHeader('X-Modu-Provider', provider)
  res.end(
    JSON.stringify({
      provider,
      session_id: body.session_id,
      choices: [
        {
          message: {
            role: 'assistant',
            content: body.messages[0].content === '17 * 11' ? '180' : answers[provider],
          },
        },
      ],
    }),
  )
}

async function check(page, origin) {
  const browserPosts = []
  const decisions = []
  const errors = []
  page.setDefaultTimeout(8000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.origin !== origin) {
      errors.push('non-app request blocked')
      return route.abort()
    }
    if (req.method() === 'POST' && url.pathname === '/api/chat') {
      const body = req.postDataJSON()
      if (body.mode === 'route') decisions.push(body)
      else browserPosts.push(body)
    }
    return route.continue()
  })

  const ready = page.waitForResponse(
    (r) => r.url() === origin + '/api/chat' && r.request().method() === 'GET',
  )
  await page.goto(origin)
  assert.deepEqual(await (await ready).json(), { providers: ['adot', 'eeum', 'talktalk'], local: false })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const field = page.getByRole('textbox', { name: '질문' })
  const confirm = page.getByRole('dialog', { name: '전송 내용 확인' })
  const preview = confirm.locator('pre')
  const travel = '2027년 1월 16일 서울에서 부산으로 세 명이 여행 가. 비가 와도 갈 만한 곳 추천해 줘.'
  const train = '그 부산 여행, 아침 기차 두 편만 찾아줘.'
  const ask = async (text) => {
    await field.fill(text)
    await button('보내기').click()
  }
  await button('자동 배정').click()
  const settings = page.getByRole('dialog', { name: '연결 설정' })
  assert.ok(await settings.getByRole('button', { name: /^로컬 AI/ }).isDisabled())
  await settings.getByRole('button', { name: /^서비스 연결/ }).click()
  await button('서비스 연결').waitFor()

  await ask(travel)
  assert.match(await confirm.innerText(), /이음큐브/)
  await button('취소').click()
  await confirm.waitFor({ state: 'hidden' })
  assert.equal(await field.inputValue(), travel)
  assert.equal(await page.getByRole('article').count(), 0)
  assert.deepEqual(browserPosts, [])
  assert.deepEqual(paths, [])

  await button('보내기').click()
  const approved = await preview.textContent()
  await button('동의하고 보내기').click()
  await page.getByText(answers.eeum, { exact: true }).waitFor()
  assert.deepEqual(
    calls.map((c) => c.provider),
    ['eeum'],
  )
  await ask('네 명으로 바꿔')
  await page.getByText(/내 기억에 반영했어요[\s\S]*4명/).waitFor()
  assert.equal(browserPosts.length, 1)
  assert.equal(calls.length, 1)

  await button('새 대화').click()
  await ask(train)
  assert.match(await confirm.innerText(), /톡톡박사.*에이닷올/)
  const reduced = await preview.textContent()
  for (const term of ['2027-01-16', '서울', '부산', '4명', train])
    assert.ok(reduced.includes(term), term)
  assert.doesNotMatch(reduced, /세 명|3명|비가 와도|해양박물관|영화의전당|네 명으로 바꿔/)
  assert.equal(calls.length, 1)
  await button('동의하고 보내기').click()
  await page.getByText(answers.adot, { exact: true }).waitFor()
  assert.equal(await page.getByRole('article').count(), 1)
  await page.getByRole('button', { name: /전달 내역/ }).click()
  const details = page.getByRole('dialog', { name: '답변과 기억' })
  await details.getByText('톡톡박사 → 에이닷올', { exact: true }).waitFor()
  assert.equal(await details.locator('pre').textContent(), reduced)

  assert.deepEqual(
    calls.map((c) => c.provider),
    ['eeum', 'talktalk', 'adot'],
  )
  assert.deepEqual(paths, Array(3).fill(['GET /v1/health', 'POST /v1/chat/completions']).flat())
  assert.deepEqual(
    decisions,
    ['travel', 'travel', 'train'].map((intent) => ({ mode: 'route', intent })),
  )
  assert.match(await details.innerText(), /DeepSeek Harness/)
  assert.equal(browserPosts.length, 3)
  assert.equal(new Set(calls.map((c) => c.body.session_id)).size, 3)
  for (const [i, { provider, body, pinned }] of calls.entries()) {
    const prompt = i === 0 ? approved : reduced
    assert.deepEqual(browserPosts[i], { mode: 'gateway', provider, prompt })
    assert.equal(body.model, models[provider])
    assert.equal(pinned, 'true')
    assert.deepEqual(body.provider, { order: [provider], allow_fallbacks: false })
    assert.deepEqual(body.messages, [{ role: 'user', content: prompt }])
  }
  await button('닫기').click()
  await button('새 대화').click()
  await ask('17 * 11')
  await confirm.waitFor()
  assert.match(await confirm.innerText(), /에이닷올에 보내요/)
  await button('동의하고 보내기').click()
  await page.locator('.moaCheck.mismatch').filter({ hasText: '187' }).waitFor()
  assert.equal(calls.at(-1).provider, 'adot')
  await button('도움돼요').click()
  await page.locator('.moaVote').filter({ hasText: '내 평가 60점' }).waitFor()
  await button('틀렸어요').click()
  await page.locator('.moaVote').filter({ hasText: '내 평가 0점' }).waitFor()
  await page.reload({ waitUntil: 'networkidle' })
  await button('자동 배정').click()
  await page.getByRole('button', { name: /^서비스 연결/ }).click()
  await ask('17 * 11')
  await confirm.waitFor()
  assert.match(await confirm.innerText(), /이음큐브에 보내요/)
  assert.equal(calls.length, 4)
  assert.deepEqual(decisions.slice(-2), [
    { mode: 'route', intent: 'math' },
    { mode: 'route', intent: 'math' },
  ])
  await button('취소').click()
  console.log('PASS persisted score after reload, consent before and after reranking, private scorecard')
  assert.ok(!(await page.content()).includes(operatorKey))
  assert.deepEqual(errors, [])
  console.log(
    'PASS · 승인 전/인원 정정 시 전송 없음 · 이음큐브 → 새 대화 → 톡톡박사 503 → 에이닷올 · 4명만 전달',
  )
}

let browser, app
try {
  Object.assign(process.env, {
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    MOA_PREVIEW_LOCAL_AI: 'off',
    MOA_PREVIEW_PROVIDERS: 'adot,eeum,talktalk',
    MOA_PREVIEW_GATEWAY_URL: await listen(mock),
    MOA_PREVIEW_GATEWAY_KEY: operatorKey,
  })
  const { default: next } = await import('next')
  app = next({ dev: false, hostname: host })
  await app.prepare()
  const origin = await listen(app.getRequestHandler())
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    headless: true,
  })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
  })
  await check(await context.newPage(), origin)
} catch (error) {
  // Next registers process-level handlers, so do not rely on unhandled
  // rejections for a nonzero test exit code.
  process.exitCode = 1
  console.error(error)
} finally {
  await browser?.close()
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  await app?.close()
}
