import { strict as assert } from 'node:assert'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

// Use a disposable, isolated browser context for every viewport.
const origin = 'http://127.0.0.1:' + Number(process.env.MOA_TEST_PORT || 3628)
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
})
await mkdir('.local', { recursive: true })

async function check(width, height) {
  const mobile = width <= 820
  const context = await browser.newContext({
    isMobile: mobile,
    hasTouch: mobile,
    viewport: { width, height },
  })
  // An unrelated browser extension must not opt the preview in to message delivery.
  await context.addInitScript(() => {
    window.bridgeCalls = 0
    window.addEventListener('message', (event) => {
      if (event.data?.source === 'moa-web') window.bridgeCalls++
    })
  })
  const errors = []
  const p = await context.newPage()
  p.setDefaultTimeout(5500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const req = route.request()
    if (new URL(req.url()).origin !== origin || req.method() === 'POST') {
      errors.push('unexpected request')
      return route.abort()
    }
    return route.continue()
  })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const field = p.getByRole('textbox', { name: '질문', exact: true })
  const send = async (text) => {
    const index = await p.locator('article .answer').count()
    if (text) await field.fill(text)
    if (mobile) await btn('보내기').click()
    else await field.press('Enter')
    await p.locator('article .answer').nth(index).waitFor()
    return p.locator('article .answer').last().textContent()
  }
  const next = async () => {
    await btn('새 대화').click()
    await p.locator('h1').waitFor()
  }
  const menu = async () => {
    if (mobile) await btn('메뉴').click()
  }
  const checkBounds = async () => {
    const spill = await p.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'main,section,form,.samples,dialog[open],.panelContent,.responseActions',
        ),
      )
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.className),
    )
    assert.deepEqual(spill, [])
  }
  await p.goto(origin, { waitUntil: 'networkidle' })
  await p.locator('.mode.demo').waitFor()
  if (width === 390) {
    const other = await context.newPage()
    await other.goto(origin, { waitUntil: 'networkidle' })
    await other.evaluate(() => {
      // Simulate exhausted storage for this disposable tab only.
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('Mock quota', 'QuotaExceededError')
      }
    })
    const draft = '저장이 안 되면 남겨 둘 질문'
    await other.getByRole('textbox', { name: '질문' }).fill(draft)
    await other.getByRole('button', { name: '보내기' }).click()
    await other.getByText(/질문을 저장하지 못해/).waitFor()
    assert.equal(await other.getByRole('textbox', { name: '질문' }).inputValue(), draft)
    assert.equal(await other.getByRole('article').count(), 0)
    await other.close()
  }
  await checkBounds()
  assert.ok(await btn('보내기').isDisabled())
  await btn('자동 배정').click()
  await checkBounds()
  await p.keyboard.press('Escape')
  await btn('여행 계획').click()
  assert.match(await field.inputValue(), /세 명/)
  assert.match(await send(), /3명/)
  assert.match(await p.locator('.link').textContent(), /이음큐브/)
  assert.match(await send('네 명으로 바꿔'), /4명/)
  await next()
  await send('나는 녹차를 좋아해. 기억해 줘.')
  await next()
  await btn('기차 찾기').click()
  assert.match(await send(), /4명/)
  await checkBounds()
  assert.match(await p.locator('.link').textContent(), /톡톡박사/)
  await p.locator('.link').click()
  assert.match(await p.locator('pre').textContent(), /4명/)
  assert.doesNotMatch(await p.locator('pre').textContent(), /3명|녹차|비가/)
  await checkBounds()
  await btn('닫기').click()
  await p.reload({ waitUntil: 'networkidle' })
  await p.locator('.memo').filter({ hasText: '5개' }).click()
  await checkBounds()
  await p.screenshot({ path: '.local/vault-' + width + '.png' })
  await btn('인원 공유 제외').click()
  await btn('인원 다시 사용').waitFor()
  const downloaded = p.waitForEvent('download')
  await btn('기록 내보내기').click()
  const file = await downloaded
  const { items } = JSON.parse(await readFile(await file.path(), 'utf8'))
  assert.equal(items.length, 4)
  assert.equal(items[1].plan.remember[0].excluded, true)
  await btn('닫기').click()
  await btn('기차 찾기').click()
  assert.doesNotMatch(await send(), /3명|4명/)
  await p.locator('.link').click()
  assert.doesNotMatch(await p.locator('pre').textContent(), /인원|[34]명/)
  await btn('닫기').click()
  await menu()
  await checkBounds()
  if (mobile) await p.getByRole('button', { name: /^대화 검색/ }).click()
  else await p.keyboard.press('Control+k')
  await p.getByRole('textbox', { name: '대화 검색어' }).fill('네 명으로')
  await p.locator('.searchResult').click()
  await p.locator('article').nth(1).waitFor()
  await menu()
  await p.locator('.historyRow.current .remove:visible').click()
  await btn('취소').click()
  await menu()
  await p.locator('.historyRow.current .remove:visible').click()
  await btn('삭제').click()
  await p.locator('h1').waitFor()
  await p.locator('.memo').filter({ hasText: '1개' }).click()
  await p.locator('.memory').filter({ hasText: '녹차' }).waitFor()
  await btn('전체 삭제').click()
  // A failed log deletion must not be reported as a successful full reset.
  const failure = width === 390 ? 'moa-preview-logs-v1' : ''
  await p.evaluate((block) => {
    localStorage.setItem(
      'moa-preview-logs-v1',
      JSON.stringify([{ time: Date.now(), code: 'STORAGE', provider: 'none' }]),
    )
    const remove = Storage.prototype.removeItem
    Storage.prototype.removeItem = function (key) {
      if (key === block) throw new DOMException('fixture', 'InvalidStateError')
      return remove.call(this, key)
    }
  }, failure)
  await btn('삭제').click()
  await p.locator('.memo').filter({ hasText: '자동 기억' }).waitFor()
  const label = await p.locator('.toast').innerText()
  if (failure) {
    assert.match(label, /확인하지 못했어요/)
    assert.ok(label.includes('기기 로그'))
    assert.ok(!label.includes('모두 삭제했어요'))
  } else assert.match(label, /모두 삭제했어요/)
  assert.deepEqual(
    await p.evaluate(() => ['moa-preview-logs-v1'].filter((k) => localStorage.getItem(k) !== null)),
    failure ? [failure] : [],
  )
  await p.reload({ waitUntil: 'networkidle' })
  await menu()
  await p.locator('.emptyHistory:visible').waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS', width, height, '기억 정정, 재시작, 제외, 내보내기, 검색, 개별 및 전체 삭제')
  assert.equal(await p.evaluate(() => window.bridgeCalls), 0)
  await context.close()
}
try {
  for (const [width, height] of [
    [390, 844],
    [360, 800],
    [768, 1024],
    [320, 568],
    [1440, 900],
  ])
    await check(width, height)
  const url = origin + '/api/chat'
  assert.equal((await fetch(url)).status, 403)
  const headers = { 'X-Moa': '1', origin, 'Content-Type': 'application/json' }
  const post = async (extra) =>
    fetch(url, { method: 'POST', headers: { ...headers, ...extra }, body: '{}' })
  assert.equal((await post({})).status, 403)
  const valid = await fetch(url, { headers })
  assert.deepEqual(await valid.json(), { providers: [], local: false })
  const cookie = valid.headers.get('set-cookie').split(';')[0]
  assert.equal((await post({ cookie, origin: 'https://unrelated.invalid' })).status, 403)
  assert.equal((await post({ cookie })).status, 400)
  const dispatch = async (body) =>
    fetch(url, { method: 'POST', headers: { ...headers, cookie }, body: JSON.stringify(body) })
  const blocked = await dispatch({ mode: 'gateway', provider: 'eeum', prompt: 'test' })
  assert.equal(blocked.status, 403)
  const req = { mode: 'route', intent: 'train' }
  assert.equal((await dispatch({ ...req, prompt: '원문은 허용하지 않음' })).status, 400)
  assert.equal((await dispatch({ ...req, intent: '__proto__' })).status, 400)
  assert.deepEqual(await (await dispatch(req)).json(), {
    engine: 'dsh',
    provider: 'talktalk',
    alternatives: ['adot'],
  })
  console.log('PASS · 출처, 헤더, 세션, 요청 형식')
} finally {
  await browser.close()
}
