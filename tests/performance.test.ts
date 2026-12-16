import test from 'node:test'
import assert from 'node:assert/strict'
import { benchmark, fields } from '../src/lib/benchmark.ts'
import { prepare, dispatch, erase, providers, targets, type Mode, type Turn } from '../src/lib/chat.ts'
import {
  rateAnswer,
  recordAnswer,
  points,
  scorecard,
  personalize,
  verifyAnswer,
} from '../src/lib/performance.ts'
import { routeWithDsh } from '../integrations/dsh/runtime.ts'
import { routes } from '../src/lib/intelligence.ts'
import type { GatewayResult } from '../src/lib/types.ts'

const question = '12500 * 3 + 500은 얼마야?'
async function ask(mode: Mode, responses: GatewayResult[], text = question, items: Turn[] = []) {
  const turn = prepare(items, 'A', text, mode)
  return dispatch(
    turn,
    providers,
    new AbortController().signal,
    async () => {},
    async () => responses.shift()!,
  )
}
const ok = (text: string) => ({ ok: true as const, text })
const outage = { ok: false as const, error: '일시 오류', retryable: true }
const stats = (...items: Turn[]) => scorecard(items, 'math')
test('DSH uses the ten measured fields and the 300 original grades as priors', async () => {
  assert.equal(fields.length, 10)
  assert.deepEqual(
    providers.map((p) => fields.reduce((s, f) => s + benchmark[f][p], 0)),
    [4920, 5235, 5350],
  )
  const expected = [
    'eeum',
    'talktalk',
    'eeum',
    'talktalk',
    'eeum',
    'talktalk',
    'adot',
    'eeum',
    'talktalk',
    'talktalk',
  ]
  for (const [i, f] of fields.entries()) {
    const { provider, alternatives } = await routeWithDsh(f)
    assert.equal(provider, expected[i], f)
    assert.deepEqual(new Set([provider, ...alternatives]), new Set(providers))
    assert.equal(benchmark[f][provider], Math.max(...providers.map((p) => benchmark[f][p])))
  }
})
test('a wrong amount changes the next provider, a changed rating replaces it and deletion undoes it', async () => {
  const bad = await ask('gateway', [ok('37,500')])
  assert.equal(bad.assessment?.check?.status, 'mismatch')
  assert.equal(points(bad.assessment), 0)
  assert.equal(prepare([bad], 'B', question, 'gateway').plan.provider, 'eeum')
  const rated = rateAnswer(bad, 60)
  assert.equal(stats(rated).provider('adot').graded, 1)
  assert.equal(stats(rated).provider('adot').rank, 60)
  // Both have 60 points. Eeum has fewer personal evaluations.
  assert.equal(prepare([rated], 'B', question, 'gateway').plan.provider, 'eeum')
  assert.equal(points(rateAnswer(rated, 60).assessment), 0)
  assert.equal(stats(rateAnswer(rated, 30)).provider('adot').total, 30)
  assert.equal(prepare(erase([bad], 'A'), 'B', question, 'gateway').plan.provider, 'adot')
  assert.equal(prepare([bad], 'B', '파이썬으로 정렬', 'gateway').plan.provider, 'talktalk')
  assert.equal(prepare([], 'other', question, 'gateway').plan.provider, 'adot')
})
test('fallback credits the responding service, tracks only retryable outages and enforces the allowlist', async () => {
  const t = await ask('gateway', [outage, ok('38,000')])
  assert.deepEqual(t.attempts, ['adot', 'eeum'])
  assert.equal(stats(t).provider('adot').graded, 0)
  assert.equal(stats(t).provider('adot').outages, 1)
  assert.equal(stats(t).provider('eeum').total, 60)
  const next = personalize(t.plan, [t], ['talktalk', 'adot'])
  assert.deepEqual(targets(next, ['adot', 'talktalk']), ['talktalk', 'adot'])
  assert.equal(targets(next, []).length, 0)
  const denied = await ask('gateway', [{ ...outage, retryable: false }])
  assert.deepEqual(stats(denied).provider('adot'), stats().provider('adot'))
  assert.deepEqual(stats({ ...t, status: 'stopped' }).provider('adot'), stats().provider('adot'))
  assert.deepEqual(routes.train[1], ['adot'])
})
test('manual ratings, local AI, demo, unavailable answers and imported responses stay separate', async () => {
  const demo = await ask('demo', [])
  const local = rateAnswer(await ask('local', [ok('0')]), 0)
  assert.equal(stats(local, demo).provider('adot').graded, 0)
  assert.equal(stats(local, demo).local.graded, 1)
  const imported = recordAnswer(local, '37,500')
  assert.equal(stats(imported).provider('adot').total, 0)
  assert.equal(stats(imported).provider('adot').graded, 1)
  const corrected = recordAnswer(rateAnswer(imported, 30, true), '38,000')
  assert.equal(stats(corrected).provider('adot').total, 60)
  assert.equal(stats(corrected).local.total, 0)
  assert.equal(stats(recordAnswer(corrected, '')).provider('adot').graded, 0)
  const unscored = await ask('gateway', [ok('잘 모르겠어요')])
  assert.equal(stats(unscored).provider('adot').answers, 1)
  assert.equal(stats(unscored).provider('adot').graded, 0)
  assert.equal(recordAnswer(unscored, '42'), unscored)
  const memory = await ask('demo', [], '기억해 줘, 팀 이름: 모아')
  assert.equal(recordAnswer(memory, '새 답'), memory)
  assert.equal(verifyAnswer('2+2', '5', 'translation'), undefined)
})
test('test cases from all three services are checked without a second provider call', async () => {
  const d = await ask(
    'gateway',
    [
      ok(
        '불가능 (총 65분 필요하나 17:00~17:30 금지 구간 때문에 18:00까지 실제 작업 가능 시간은 30분뿐)',
      ),
    ],
    '모임 준비에 장보기 20분, 요리 35분, 상차림 10분이 순서대로 필요해. 17:00~17:30에는 어떤 단계도 할 수 없고 각 단계는 중단 불가야. 18시에 끝내려면 가장 늦은 시작은?',
  )
  assert.equal(d.plan.intent, 'schedule')
  assert.equal(d.assessment?.check?.expected, '16:05')
  assert.equal(d.assessment?.check?.status, 'mismatch')
  assert.deepEqual(d.attempts, ['talktalk'])
  const q =
    '개당 700원인 펜이 필요해. 8개들이 한 팩은 4,800원이고 낱개와 섞어 살 수 있어. 정확히 19개 사는 최소 금액과 구성은?'
  const m = await ask('gateway', [ok('10,500원, 8개 팩 2개와 낱개 3개')], q)
  assert.equal(m.assessment?.check?.expected, '11,700원')
})
test('attribution is stripped when deletion invalidates a dependent answer', async () => {
  const src = await ask('demo', [], '기억해 줘, 프로젝트 이름: 모아')
  const other = prepare([src], 'B', '프로젝트 이름을 써 줘', 'demo')
  assert.equal(other.plan.recall.length, 1)
  const imported = recordAnswer({ ...other, status: 'done' }, '붙여 넣은 개인 답변')
  const [remaining] = erase([src, rateAnswer(imported, 60, true)], 'A')
  assert.equal(remaining.internal, true)
  assert.equal(remaining.recorded, undefined)
  assert.equal(JSON.stringify(remaining).includes('개인 답변'), false)
})
test('live rail constraints also apply to summaries and translations, unrelated source text stays private', async () => {
  for (const q of ['KTX 실시간 잔여석을 조회해서 요약해줘', '내일 KTX 시간표와 요금을 영어로 알려줘']) {
    const t = await ask('local', [], q)
    assert.ok(t.preparedOnly)
    assert.equal(t.plan.intent, 'train')
  }
  const last = await ask('local', [ok('무관한 답변')], '2+2')
  assert.doesNotMatch(
    prepare([last], 'A', '영어로 번역해줘. 나는 오늘 수영했어.', 'gateway').plan.prompt,
    /무관한/,
  )
  assert.match(prepare([last], 'A', '영어로 번역해줘', 'gateway').plan.prompt, /무관한/)
  assert.equal(
    verifyAnswer('한 개에 2000원인 사과 3개 사고 두 개 환불하면 총 얼마?', '2,000원', 'math'),
    undefined,
  )
  assert.equal(
    verifyAnswer('개당 800원인 펜 5개를 사면 얼마야?', '4000원보다 더 비쌉니다.', 'math'),
    undefined,
  )
})
