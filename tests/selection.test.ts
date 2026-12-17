import test from 'node:test'
import assert from 'node:assert/strict'
import { prepare, providers, dispatch, type Turn } from '../src/lib/chat.ts'
import { personalize, scorecard, rateAnswer } from '../src/lib/performance.ts'

async function observe(items: Turn[], text: string, seed: string, rating?: 0 | 30 | 60) {
  const next = prepare(items, 'thread', text, 'gateway', Date.now(), seed)
  const done = await dispatch(
    next,
    providers,
    new AbortController().signal,
    async () => {},
    async () => ({ ok: true, text: '모의 답변' }),
  )
  return rating === undefined ? done : rateAnswer(done, rating)
}
test('equal unanswered topics share traffic, and rechecking a preview is stable', async () => {
  const items: Turn[] = []
  for (const [i, q] of [
    '오늘 날씨 어때?',
    '저녁 메뉴 추천해줘',
    '주말 영화 한 편 추천해줘',
    '갤럭시 배터리가 빨리 닳는 이유는?',
    '아이폰과 갤럭시 차이는?',
    '오늘 뉴스 알려줘',
  ].entries()) {
    const turn = await observe(items, q, 'audit-' + i)
    assert.equal(turn.plan.intent, 'general')
    assert.ok(turn.plan.topic)
    assert.match(turn.plan.decision!, /동점/)
    assert.equal(
      turn.plan.provider,
      prepare(items, 'thread', q, 'gateway', turn.created, turn.id).plan.provider,
    )
    items.push(turn)
  }
  assert.deepEqual(
    providers.map((p) => items.filter((t) => t.plan.provider === p).length),
    [2, 2, 2],
  )
})
test('ratings apply to the matching subject, eligibility is a hard constraint, and terminal failures stop fallback', async () => {
  const first = await observe([], '오늘 날씨 어때?', 'A', 60)
  // The turn id is also the exploration seed. Pin it so a close-alternative
  // draw cannot fail this check. The next test covers that draw.
  const next = prepare([first], 'other', '서울 날씨 어때?', 'gateway', Date.now(), 'same-topic')
  assert.equal(next.plan.provider, first.plan.provider)
  const film = prepare([first], 'other', '영화 추천해 줘', 'gateway')
  assert.notEqual(film.plan.topic, first.plan.topic)
  assert.equal(scorecard([first], 'general', film.plan.topic).provider(first.plan.provider).graded, 0)
  const eligible = providers.filter((p) => p !== first.plan.provider)
  const filtered = personalize(next.plan, [first], eligible, 'A')
  assert.ok(eligible.includes(filtered.provider))
  const actual: string[] = []
  await dispatch(
    { ...next, plan: filtered },
    eligible,
    new AbortController().signal,
    async () => {},
    async (p) => {
      actual.push(p)
      return { ok: false, error: '제공사 오류', retryable: false }
    },
  )
  assert.deepEqual(actual, [filtered.provider])
  const rerated = rateAnswer(first, 0)
  assert.notEqual(
    prepare([rerated], 'other', '내일 날씨 어때?', 'gateway', Date.now(), 'same-topic').plan.provider,
    first.plan.provider,
  )
})
test('slight learned lead allows occasional close alternatives without changing a confirmed request', async () => {
  const turn = await observe([], '오늘 뉴스 알려줘', 'graded', 60)
  const outcomes = new Map<string, number>()
  for (let i = 0; i < 1000; i++) {
    const route = personalize(turn.plan, [turn], providers, 'pg-' + i)
    outcomes.set(route.provider, 1 + (outcomes.get(route.provider) ?? 0))
  }
  assert.ok(outcomes.size > 1)
  assert.ok(outcomes.get(turn.plan.provider)! > 850)
})
