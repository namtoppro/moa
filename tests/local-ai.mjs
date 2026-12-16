// Optional live generation on the loopback model. Always use a fresh test profile.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
const site = 'http://127.0.0.1:' + Number(process.env.MOA_TEST_PORT || 3628)
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
})
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const calls = [],
    decisions = []
  await p.route('**/*', (route) => {
    const r = route.request()
    if (new URL(r.url()).origin !== site) return route.abort()
    if (r.method() === 'POST') {
      const data = r.postDataJSON()
      if (data.mode === 'route') {
        decisions.push(data)
        return route.continue()
      }
      calls.push(data)
      if (data.mode !== 'local') return route.abort()
    }
    return route.continue()
  })
  await p.goto(site)
  await p.locator('.mode.local').waitFor({ timeout: 5000 })
  const send = async (text) => {
    const next = (await p.locator('.answer').count()) + 1
    await p.getByRole('textbox', { name: '질문' }).fill(text)
    await p.getByRole('button', { name: '보내기' }).click()
    await p
      .locator('.answer')
      .nth(next - 1)
      .waitFor({ timeout: 85000 })
    const reply = await p.locator('.answer').last().textContent()
    console.log(reply)
    await p
      .locator('.responseActions [aria-label="답변 복사"]')
      .nth(next - 1)
      .waitFor({ timeout: 2000 })
    return reply
  }
  await send(
    '내년 1월 16일 서울에서 부산으로 세 명이 여행 가. 비가 와도 갈 만한 실내 전시관 두 곳을 추천해 줘.',
  )
  await send('네 명으로 바꿔')
  await p.getByRole('button', { name: '새 대화' }).click()
  const conditions = await send('그 부산 여행, 아침 기차 두 편만 찾아줘.')
  assert.match(conditions, /서울 → 부산 · 4명/)
  assert.doesNotMatch(conditions, /\d+:\d+|3명|세 명|비가/)
  assert.deepEqual(
    calls.map((c) => c.provider),
    ['eeum'],
  )
  await mkdir('.local', { recursive: true })
  await p.screenshot({ path: '.local/answer.png' })
  await p.locator('.responseActions .link').click()
  await p.screenshot({ path: '.local/detail.png' })
  await p.getByRole('button', { name: '닫기' }).click()
  await send('그 부산 여행 숙소를 어떻게 고르면 좋을까?')
  assert.match(calls[1].prompt, /4명/)
  assert.doesNotMatch(calls[1].prompt, /3명|세 명|비가/)
  assert.deepEqual(
    decisions,
    ['travel', 'train', 'travel'].map((intent) => ({ mode: 'route', intent })),
  )
  console.log(
    'PASS · local requests',
    calls.map((c) => c.provider),
    calls[1].prompt,
  )
} finally {
  await browser.close()
}
