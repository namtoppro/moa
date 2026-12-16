import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createReadStream, statSync, existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { extname } from 'node:path'
import { chromium } from 'playwright'

const model = '.local/models/qwen.gguf'
const withModel = process.env.MOA_LIGHT !== '1' && existsSync(model)
const unexpected = []
await mkdir('.local', { recursive: true })
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.gguf': 'application/octet-stream',
}
const server = createServer((req, res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1)
  const path = file === 'qwen.gguf' ? model : 'dist/phone/' + file
  if (
    !/^[a-zA-Z0-9._-]+$/.test(file) ||
    !mime[extname(file)] ||
    (!withModel && ['qwen.gguf', 'wllama.wasm'].includes(file)) ||
    !existsSync(path)
  ) {
    unexpected.push(req.url)
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': mime[extname(file)], 'Content-Length': statSync(path).size })
  createReadStream(path).pipe(res)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = 'http://127.0.0.1:' + server.address().port
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
try {
  const context = await b.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
  })
  const p = await context.newPage()
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('requestfailed', (request) =>
    errors.push(request.resourceType() + ' ' + new URL(request.url()).pathname),
  )
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  p.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(0, 350))
  })
  await context.route('**/*', (route) => {
    const u = route.request().url()
    if (!u.startsWith(address + '/') && !u.startsWith('blob:')) {
      unexpected.push(u)
      return route.abort()
    }
    return route.continue()
  })
  await p.addInitScript((enabled) => {
    window.MoaAndroid = {
      hasLocalModel: () => enabled,
      copyText(text) {
        window.copied = text
      },
      exportVault(s) {
        window.fixture = JSON.parse(s)
      },
    }
  }, withModel)
  await p.goto(address, { waitUntil: 'networkidle' })
  assert.equal(await p.evaluate(() => Boolean(window.moaPhone.model)), withModel)
  if (!withModel) {
    const result = await p.evaluate(() =>
      window.moaPhone.answer('test', new AbortController().signal, () => {}),
    )
    assert.equal(result.ok, false)
    assert.equal(result.retryable, false)
  }
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const send = async (text, wait = 12000) => {
    const before = await p.locator('.reply > .answer').count()
    await p.getByRole('textbox', { name: '질문' }).fill(text)
    await btn('보내기').click()
    await p.locator('.reply > .answer').nth(before).waitFor({ timeout: wait })
    const answer = await p.locator('.reply > .answer').last().innerText()
    return answer
  }
  const next = async () => {
    await btn('새 대화').click()
    await p.locator('h1').waitFor()
  }
  await p.screenshot({ path: '.local/phone-start.png' })
  if (withModel) {
    await p.locator('.mode.local').waitFor()
    const text = await send('안녕하세요. 친구에게 보낼 짧은 생일 축하 한 문장을 써 줘.', 130000)
    await p.screenshot({ path: '.local/phone-ai.png' })
    assert.doesNotMatch(text, /만들 수 없어요|기기 내 모델의 응답이 비었|끊어졌|연결되지 않았/)
    assert.match(text, /[가-힣]/)
    await next()
  }
  await send('내년 1월 16일 서울에서 부산으로 세 명이 여행 가. 기억해줘')
  await send('네 명으로 바꿔')
  await p.reload({ waitUntil: 'networkidle' })
  await context.setOffline(true)
  await p.locator('.memo').filter({ hasText: '4개' }).waitFor()
  assert.match(await send('그 부산 여행, 아침 기차 두 편만 찾아줘'), /4명/)
  await btn('답변 복사').last().click()
  assert.match(await p.evaluate(() => window.copied), /4명/)
  await p.locator('.link').click()
  assert.match(await p.locator('dialog').innerText(), /DeepSeek Harness · 톡톡박사/)
  assert.doesNotMatch(await p.locator('pre').innerText(), /생일|3명/)
  await p.screenshot({ path: '.local/phone-memory.png' })
  assert.equal(await p.evaluate(() => window.moaBack()), true)
  await p.locator('.memo').click()
  await btn('인원 공유 제외').click()
  await btn('인원 다시 사용').waitFor()
  await btn('기록 내보내기').click()
  assert.equal(await p.evaluate(() => window.fixture.items.length), withModel ? 4 : 3)
  await btn('닫기').click()
  await next()
  assert.doesNotMatch(await send('그 부산 여행, 아침 기차 두 편만 찾아줘'), /[34]명/)
  await next()
  if (withModel) {
    await btn('자동 배정').click()
    await p.getByRole('button', { name: /^연습 모드/ }).click()
  }
  const query = '12500 * 3 + 500은 얼마야?'
  await send(query)
  const link = p.locator('.responseActions .link').last()
  assert.match(await link.innerText(), /에이닷올/)
  await link.click()
  await btn('에이닷올 답변 직접 기록').click()
  await p.getByRole('textbox', { name: '에이닷올 공식 답변' }).fill('37,500')
  await btn('기록하고 검산').click()
  await p.locator('.moaCheck.mismatch').filter({ hasText: '38,000' }).waitFor()
  await p.locator('.moaVote').filter({ hasText: '검산 0점' }).waitFor()
  await btn('도움돼요').click()
  await p.locator('.moaVote').filter({ hasText: '내 평가 60점' }).waitFor()
  await btn('도움돼요').click()
  await p.locator('.moaVote').filter({ hasText: '검산 0점' }).waitFor()
  await p.screenshot({ path: '.local/phone-scoring.png' })
  await btn('닫기').click()
  await next()
  await send(query)
  assert.match(await link.innerText(), /이음큐브/)
  await btn('자동 배정').click()
  await p.locator('.moaScores summary').click()
  await p.locator('select').selectOption('math')
  assert.match(await p.locator('.moaTable').innerText(), /54.55/)
  await btn('닫기').click()
  console.log('PASS offline scores, check, replace, undo, rerouting')
  assert.deepEqual(unexpected, [])
  assert.deepEqual(errors, [])
  console.log('PASS independent DSH + persistent memory + exclusion, no API, bundled LLM:', withModel)
} finally {
  await b.close()
  server.closeAllConnections()
  server.close()
}
