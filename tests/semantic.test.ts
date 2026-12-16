import assert from 'node:assert/strict'
import test from 'node:test'
import { generalTopic, planQuery } from '../src/lib/intelligence.ts'
import type { Intent, Query } from '../src/lib/types.ts'

const context = { facts: [], threadId: 'sample', now: Date.UTC(2026, 11, 16) }
function previous(text: string): Query['previous'] {
  return { text, plan: planQuery({ ...context, id: '1', text }), answer: '미공유 내용' }
}

function ask(text: string, prior?: string) {
  return planQuery({ ...context, id: '2', text, previous: prior ? previous(prior) : undefined })
}

test('같은 의도는 업무 이름이 생략되거나 표현이 바뀌어도 구분한다', () => {
  const examples: [Intent, ...string[]][] = [
    ['math', '3의 제곱은?', '３ × ３은?', '각자 얼마씩 내면 돼?', '15를 3으로 나누면?'],
    ['summary', '이걸 한 문장으로 정리해줘', '이 글의 중요한 결론만 알려줘', '요점만 추려 줘'],
    ['translation', '일본말로 뭐라 해?', '원어민은 이럴 때 어떻게 말할까?'],
    ['coding', '문자열 배열에서 중복 제거하는 예제', 'GitHub API 호출 오류 원인이 뭘까?'],
    ['writing', '동료에게 전할 축하 인사말', '블로그 제목을 골라 줘'],
    ['job', '이직하려면 뭘 준비해야 해?', '연봉 협상 팁이 궁금해'],
    ['benefit', '등본 어디서 받지?', '실업 급여 수급 조건 알려 줘'],
    ['schedule', '두 약속이 겹치는데 도와줘', '미팅 가능한 시간대를 알려 줘'],
    ['travel', '주말에 어디 갈까?', '근교에 바람 쐬러 다녀올 곳'],
    ['transport', '집에서 공항 가는 법', '차 없이 터미널까지 어떻게 가?'],
  ]
  for (const [expected, ...queries] of examples) {
    for (const q of queries) assert.equal(ask(q).intent, expected, q)
  }
})

test('일상 질문의 세부 주제를 구별하고 약한 단서 하나로 전문 분야를 추정하지 않는다', () => {
  for (const [expected, ...queries] of [
    ['날씨·환경', '오늘 서울 날씨 어때?', '내일은 우산 챙겨야 해?', '비가 몇 시부터 와?'],
    ['음식·요리', '저녁 메뉴 추천해줘', '오늘 점심 뭐 먹지?'],
    ['IT·기기', '갤럭시 배터리가 빨리 닳는 이유는?', 'AI 에이전트가 뭐야?'],
    ['쇼핑·제품 비교', '아이폰과 갤럭시 차이 알려줘', '가성비 좋은 이어폰 골라 줘'],
    ['문화·콘텐츠', '요즘 볼만한 영화 추천해줘', '주말에 정주행할 드라마'],
    ['뉴스·시사', '오늘 뉴스 알려줘', '최근 주요 이슈는?'],
    ['지식·상식', '하늘이 파란 이유를 알려 줘', '강아지는 왜 꼬리를 흔들어?'],
    ['일반 질문', '안녕', '내일', '12345', '수업', '비교해 봐', '중요한 중요한 중요한'],
  ]) {
    for (const q of queries) {
      assert.equal(ask(q).intent, 'general', q)
      assert.equal(generalTopic(q), expected, q)
    }
  }
})

test('생략한 질문은 앞 분야를 잇고 새 주제와 새 대화는 분리한다', () => {
  const earlier = '곧 도착해를 영어로 번역해 줘'
  for (const q of ['다른 표현도 알려줘', '더 자연스럽게 바꿔줘', '그럼 조금 더 정중하게']) {
    const result = ask(q, earlier)
    assert.equal(result.intent, 'translation')
    assert.equal(result.prompt, q)
    assert.deepEqual(result.recall, [])
  }
  assert.equal(ask('다른 표현도 알려줘').intent, 'general')
  assert.equal(ask('그럼 오늘 뉴스는?', earlier).intent, 'general')
  assert.equal(ask('그럼 2의 제곱은?', earlier).intent, 'math')
  const weather = previous('오늘 우산 챙겨야 할까?')
  assert.equal(generalTopic('내일은?', weather), '날씨·환경')
  assert.equal(generalTopic('그럼 부산은?', weather), '날씨·환경')
  assert.equal(generalTopic('내일은?'), '일반 질문')
  assert.equal(generalTopic('그럼 내일 아침 뭐 먹지?', weather), '음식·요리')
  assert.equal(generalTopic('그럼 왜 지구가 둥글어?', weather), '지식·상식')
})

test('실행, 기억과 실시간 열차 제한은 유사도보다 우선한다', () => {
  for (const q of ['이 말 일본말로 바꿔서 보내줘', '주말에 떠날 곳 예약해 줘', '친구한테 전화해 줘']) {
    const plan = ask(q, '부산 여행지 추천해 줘')
    assert.ok(plan.clarification, q)
    assert.equal(plan.prompt, '')
  }
  assert.equal(ask('이직 준비 중이야. 기억해줘').intent, 'memory')
  const train = ask('실시간 KTX 잔여석을 조회해서 중요한 내용만 한 문장으로 정리해 줘')
  assert.equal(train.intent, 'train')
  assert.deepEqual([train.provider, ...train.alternatives], ['talktalk', 'adot'])
})
