import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changeSharing,
  dispatch,
  erase,
  latest,
  prepare,
  providers,
  type Turn,
} from '../src/lib/chat.ts'
import type { GatewayResult, Provider } from '../src/lib/types.ts'

const first = '2027년 1월 16일 서울에서 부산으로 세 명이 여행 가.'
const followUp = '그 부산 여행 아침 기차 두 편만 찾아줘'
const outage: GatewayResult = { ok: false, retryable: true, error: '일시 장애' }
const success: GatewayResult = { ok: true, text: '테스트 답변' }

// A successful local history is separate from the mock provider's calls.
function history() {
  const turns: Turn[] = []
  function add(text: string, thread = 'trip', answer = '연습 답변') {
    const turn = prepare(turns, thread, text, 'demo', Date.UTC(2026, 11, 16) + turns.length)
    turns.push({ ...turn, answer, status: 'done' })
  }
  return { turns, add }
}

async function send(turn: Turn, results: GatewayResult[], allowed: Provider[] = providers) {
  const events: string[] = []
  const prompts: string[] = []
  const signal = new AbortController().signal
  const result = await dispatch(
    turn,
    allowed,
    signal,
    async (attempts) => {
      events.push('save ' + attempts.join(','))
    },
    async (provider, prompt, requestSignal) => {
      assert.equal(requestSignal, signal)
      events.push('send ' + provider)
      prompts.push(prompt)
      const next = results[prompts.length - 1]
      assert.ok(next, '계획에 없던 요청이 발생함')
      return next
    },
  )
  return { result, events, prompts }
}

test('열차 요청은 허용된 담당 업체 한 곳에서 응답하면 바로 종료한다', async () => {
  const turn = prepare([], 'rail', followUp, 'gateway')
  assert.equal(turn.status, 'pending')
  assert.deepEqual(turn.attempts, [])
  const { result, events } = await send(turn, [success])
  assert.deepEqual(events, ['save talktalk', 'send talktalk'])
  assert.deepEqual(result.attempts, ['talktalk'])
  assert.equal(result.status, 'done')
  assert.equal(result.answer, '테스트 답변')
  const limited = await send(turn, [success], ['eeum', 'adot'])
  assert.deepEqual(limited.result.attempts, ['adot'])
  const disconnected = await send(turn, [], ['eeum'])
  assert.deepEqual(disconnected.events, [])
  assert.equal(disconnected.result.status, 'failed')
  assert.equal(disconnected.result.text, followUp)
})

test('선행 시도를 기록한 뒤 일시 장애가 발생하면 순차로 한 곳에만 다시 보낸다', async () => {
  const turn = prepare([], 'chat', '달이 둥글게 보이는 이유는?', 'gateway')
  const { result, events } = await send(turn, [outage, success])
  const {
    provider: first,
    alternatives: [second],
  } = turn.plan
  assert.notEqual(first, second)
  assert.deepEqual(events, [
    'save ' + first,
    'send ' + first,
    'save ' + first + ',' + second,
    'send ' + second,
  ])
  assert.equal(result.status, 'done')
  assert.deepEqual(result.attempts, [first, second])
  const bothFailed = await send(turn, [outage, outage])
  assert.equal(bothFailed.result.status, 'failed')
  assert.equal(bothFailed.result.attempts.length, 2)
  assert.equal(bothFailed.result.text, turn.text)
  const denied = await send(turn, [{ ok: false, retryable: false, error: '권한 없음' }])
  assert.deepEqual(denied.result.attempts, [first])
  assert.equal(denied.result.answer, '권한 없음')
})

test('저장이 실패하거나 이전 요청 중 취소하면 추가로 전송하지 않는다', async () => {
  const turn = prepare([], 'rail', followUp, 'gateway')
  const controller = new AbortController()
  await assert.rejects(
    dispatch(
      turn,
      providers,
      controller.signal,
      async () => {
        throw new Error('저장 실패')
      },
      async () => assert.fail('저장 전에 전송됨'),
    ),
    /저장 실패/,
  )
  const attempts: Provider[] = []
  await assert.rejects(
    dispatch(
      turn,
      providers,
      controller.signal,
      async () => {},
      async (p) => {
        attempts.push(p)
        controller.abort()
        return outage
      },
    ),
    { name: 'AbortError' },
  )
  assert.deepEqual(attempts, ['talktalk'])
})

test('다른 대화의 최신 인원만 전달하고 공유 제외와 복원을 다음 요청에 반영한다', async () => {
  const { turns, add } = history()
  add(first)
  add('네 명으로 바꿔')
  add('가족끼리 보고 싶은 영화는 뭘까?', 'movie')
  const count = latest(turns).find((f) => f.key === '인원')
  assert.ok(count)
  assert.equal(count.sourceId, turns[1].id)
  const query = (items: Turn[]) => prepare(items, 'rail', followUp, 'gateway')
  const initial = await send(query(turns), [outage, success])
  assert.deepEqual(initial.result.attempts, ['talktalk', 'adot'])
  for (const prompt of initial.prompts) {
    assert.match(prompt, /서울/)
    assert.match(prompt, /2027-01-16/)
    assert.match(prompt, /4명/)
    assert.doesNotMatch(prompt, /3명|세 명|영화|연습 답변/)
  }
  const hidden = changeSharing(turns, count)
  const excluded = latest(hidden).find((f) => f.key === '인원')
  assert.ok(excluded?.excluded)
  const after = await send(query(hidden), [success])
  assert.doesNotMatch(after.prompts[0], /인원|[34]명|세 명/)
  assert.match(after.prompts[0], /서울/)
  assert.match(query(changeSharing(hidden, excluded)).plan.prompt, /4명/)
  assert.equal(count.excluded, undefined)
})

test('내 기억 정정, 외부 행동 요청, 연습 모드는 업체를 호출하지 않는다', async () => {
  const { turns, add } = history()
  add(first)
  for (const text of ['네 명으로 변경해줘', '기차표 예매해 줘', '매장에 전화해줘']) {
    const { result, events } = await send(prepare(turns, 'trip', text, 'gateway'), [])
    assert.equal(result.internal, true)
    assert.equal(result.status, 'done')
    assert.deepEqual(events, [])
  }
  assert.deepEqual((await send(prepare(turns, 'demo', followUp, 'demo'), [])).events, [])
})

test('로컬 모델이 실패해도 연결된 외부 업체로 질문을 넘기지 않는다', async () => {
  const turn = prepare([], 'work', '면접에서 준비할 질문 세 개만 알려 줘.', 'local')
  const { result, prompts } = await send(turn, [outage])
  assert.equal(result.status, 'failed')
  assert.equal(result.mode, 'local')
  assert.deepEqual(result.attempts, [])
  assert.deepEqual(prompts, [turn.text])
})

test('원문 삭제 시 관련 복사본만 지우고 별개 대화와 그 직전 답변은 유지한다', () => {
  const { turns, add } = history()
  add(first)
  add(followUp, 'rail', '서울에서 3명 출발')
  add('달이 왜 둥글까?', 'moon', '달은 구형입니다.')
  add('이걸 영어로 번역해줘', 'moon', 'The moon is spherical.')
  assert.match(turns[3].plan.prompt, /^직전 답변:/)
  const after = erase(turns, 'trip')
  assert.deepEqual(
    after.map((t) => t.id),
    turns.slice(1).map((t) => t.id),
  )
  assert.deepEqual(after[0].plan.recall, [])
  assert.equal(after[0].plan.prompt, '')
  assert.doesNotMatch(after[0].answer, /서울|3명/)
  assert.deepEqual(after.slice(1), turns.slice(2))
  assert.deepEqual(prepare(after, 'next', followUp, 'gateway').plan.recall, [])
})

test('정정한 대화를 삭제해도 같은 주제의 과거 인원이 다시 전달되지 않는다', () => {
  const { turns, add } = history()
  add(first)
  add('그 부산 여행 인원은 4명으로 바꿔', 'correction')
  add(followUp, 'rail', '서울에서 4명 출발')
  assert.match(turns[2].plan.prompt, /4명/)
  const after = erase(turns, 'correction')
  assert.equal(after[0].text, first)
  const next = prepare(after, 'next', followUp, 'gateway')
  assert.match(next.plan.prompt, /서울/)
  assert.doesNotMatch(next.plan.prompt, /[34]명/)
  assert.doesNotMatch(after[1].answer, /4명/)
})

test('여행 원문을 지우면 새 대화에서 유추한 여행 이름과 인원도 남지 않는다', () => {
  const { turns, add } = history()
  add(first)
  add('네 명으로 바꿔', 'correction', '부산 여행 · 인원 4명')
  add('그날 아침 열차 두 편만 찾아줘', 'rail', '서울에서 부산까지 4명')
  add('내년 2월 11일 전주에서 강릉으로 7명 여행', 'other')
  assert.equal(turns[1].plan.remember[0]?.topic, '부산 여행')
  assert.match(turns[2].plan.prompt, /4명/)
  const after = erase(turns, 'trip')
  assert.equal(after[0].text, '네 명으로 바꿔')
  assert.equal(after[1].text, '그날 아침 열차 두 편만 찾아줘')
  assert.doesNotMatch(JSON.stringify(after), /부산|서울|4명|2027-01-16/)
  assert.deepEqual(after[2], turns[3])
  assert.deepEqual(latest(after), turns[3].plan.remember)
})

test('로컬 모드의 열차 질문은 시각을 생성하지 않고 수정된 조건만 정리한다', async () => {
  const { turns, add } = history()
  add(first)
  add('네 명으로 바꿔')
  const { result, events } = await send(prepare(turns, 'rail', followUp, 'local'), [])
  assert.equal(result.preparedOnly, true)
  assert.deepEqual(events, [])
  assert.match(result.answer, /2027-01-16 · 서울 → 부산 · 4명/)
  assert.doesNotMatch(result.answer, /\d+:\d+|3명/)
})
