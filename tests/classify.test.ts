import assert from 'node:assert/strict'
import test from 'node:test'
import { fieldOf } from '../src/lib/benchmark.ts'
import { planQuery } from '../src/lib/intelligence.ts'
import type { Intent } from '../src/lib/types.ts'

function ask(text: string, prior?: string) {
  const base = { threadId: 'sample', facts: [], now: Date.UTC(2026, 11, 16) }
  const previous = prior
    ? { text: prior, answer: '', plan: planQuery({ ...base, text: prior, id: '1' }) }
    : undefined
  return planQuery({ ...base, text, id: '2', previous })
}

test('생활 질문을 열 분야로 나누고 단서를 찾지 못하면 일반 질문으로 유지한다', () => {
  const examples: [Intent, string][] = [
    ['travel', '강릉 여행 일정을 추천해 줘'],
    ['transport', '집에서 지하철로 출근하면 몇 번 갈아타?'],
    ['job', '면접에 쓸 자기소개 초안을 고쳐 줘'],
    ['writing', '친구 생일에 줄 손편지 문구를 만들어 줘'],
    ['summary', '아래 회의록에서 중요한 내용 세 줄로 정리해 줘'],
    ['translation', '숙소에서 받은 안내문을 일본어로 옮겨 줘'],
    ['math', '12,500원짜리 두 개에 15%를 할인하면 얼마야?'],
    ['math', '17 × 28 + 45'],
    ['benefit', '주민센터에서 전입신고할 때 필요한 서류가 뭐야?'],
    ['coding', '파이썬으로 버스 요금을 계산하는 함수를 작성해 줘'],
    ['schedule', '오늘 오후에 45분 통화할 수 있는 시간은 언제야?'],
    ['general', '하늘이 파란 이유를 알려 줘'],
  ]
  for (const [expected, text] of examples) assert.equal(ask(text).intent, expected, text)
})

test('실시간 열차 조회와 주어진 교통 조건의 계산은 같은 분야의 다른 업무다', () => {
  const timetable = ask('내일 서울행 KTX 환승 시간표 보여 줘')
  const calculation = ask('기차에서 내려 환승까지 8분 걸려. 9시 도착하면 몇 시부터 탈 수 있지?')
  assert.equal(timetable.intent, 'train')
  assert.equal(calculation.intent, 'transport')
  assert.equal(fieldOf(timetable.intent), fieldOf(calculation.intent))
})

test('생략된 주제는 이어 쓰되 새 분야가 명시된 후속 질문은 새로 분류한다', () => {
  assert.equal(ask('그걸 더 자세히 알려 줘', '파이썬 정렬이 뭐야?').intent, 'coding')
  assert.equal(ask('그럼 2500원에 10% 할인은?', '회의 가능한 시간은?').intent, 'math')
  assert.equal(ask('그걸 요약해 줘', '주말 여행지 두 곳 추천').intent, 'summary')
})

test('외부 실행과 개인 기억은 분류 점수에 관계없이 업체 전송을 막는다', () => {
  for (const [intent, text] of [
    ['action', '청년 지원금 신청해 줘'],
    ['action', '식당 예약해 주세요'],
    ['action', '이걸 영어로 번역해서 보내 줘'],
    ['phone', '회의가 끝나면 매장에 전화해 줘'],
    ['phone', '통화 가능하면 통화 연결해 줘'],
  ]) {
    const plan = ask(text)
    assert.equal(plan.intent, intent)
    assert.ok(plan.clarification)
    assert.equal(plan.prompt, '')
  }
  assert.equal(ask('앞으로 영어로 대답해 줘').intent, 'memory')
  assert.equal(ask('내 면접 일정을 기억해 줘').intent, 'memory')
})
