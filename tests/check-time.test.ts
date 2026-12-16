import assert from 'node:assert/strict'
import test from 'node:test'
import { checkTime } from '../src/lib/check-time.ts'

test('시간과 분을 함께 계산하고 답에 쓴 시각을 비교한다', () => {
  const question = '14시 35분부터 55분 수업을 듣고 10분 쉬어. 다음 수업은 몇 시에 시작해?'
  assert.equal(checkTime(question, '오후 3시 40분이에요.')?.status, 'match')
  assert.equal(checkTime(question, '15:30')?.expected, '15:40')
  assert.equal(checkTime(question, '15:30')?.status, 'mismatch')
  assert.equal(checkTime('오전 11시 반에서 1시간 반 후 몇 시야?', '오후 1시')?.status, 'match')
  assert.equal(checkTime('오후 12시에서 95분 빼면 몇 시야?', '오전 10시 25분')?.status, 'match')
  assert.equal(checkTime('17:48 + 23분', '18:11')?.status, 'match')
})

test('출발과 도착 목표, 자정 전후와 날짜 변경을 구별한다', () => {
  const departure =
    '공연은 19시 20분 시작이고 15분 전에 도착하고 싶어. 이동이 42분 걸리면 늦어도 몇 시에 출발해야 해?'
  assert.equal(checkTime(departure, '18:23')?.status, 'match')
  assert.equal(checkTime(departure, '18:38')?.status, 'mismatch')
  const overnight =
    '밤 23시 45분에 시작해서 1시간 50분 걸리는 작업이 있어. 종료가 오늘인지 내일인지, 종료 시각도 알려줘.'
  assert.equal(checkTime(overnight, '다음 날 01:35')?.status, 'match')
  assert.equal(checkTime(overnight, '오늘 01:35')?.status, 'mismatch')
  assert.equal(checkTime(overnight, '01:35'), undefined)
  assert.equal(checkTime('23:50에서 20분 뒤면 몇 시야?', '00:10')?.status, 'match')
  assert.equal(checkTime('내일 오전 10시에서 30분 후 몇 시?', '내일 10:30'), undefined)
  assert.equal(checkTime('오전 10시에서 30분 후 몇 시?', '10:30 PM'), undefined)
  assert.equal(checkTime('출발이 15시인데 30분 전은 몇 시야?', '14:30')?.status, 'match')
  assert.equal(checkTime('00:12에서 20분 전은 몇 시야?', '전날 23시 52분')?.status, 'match')
})

test('요일 문제에서 평일이나 공휴일 등 추가 조건을 임의로 적용하지 않는다', () => {
  const question = '오늘이 수요일이야. 오늘을 제외하고 9일 뒤가 무슨 요일인지 한 단어로 답해줘.'
  assert.equal(checkTime(question, '금요일')?.status, 'match')
  assert.equal(checkTime(question, '토요일')?.expected, '금요일')
  assert.equal(checkTime('월요일에서 3일 전은 무슨 요일?', '금요일입니다.')?.status, 'match')
  assert.equal(checkTime('주말 빼고 수요일에서 9일 뒤는 무슨 요일?', '금요일'), undefined)
})

test('세 명의 공통 시간은 구간 전체를 대조하고 회의가 끝나야 통화할 수 있다', () => {
  const meeting =
    '회의 가능 시간은 가가 9~12시, 나가 10~14시, 다가 11~13시야. 세 명이 같이 가능한 전체 구간은?'
  assert.equal(checkTime(meeting, '11:00~12:00')?.status, 'match')
  assert.equal(checkTime(meeting, '11:00~13:00')?.status, 'mismatch')
  assert.equal(checkTime(meeting, '11:00'), undefined)
  const call =
    '회의가 9:10~9:45와 10:10~10:30에 있어. 9시부터 11시 사이에 끊김 없는 30분 통화가 가능한 가장 빠른 시간은?'
  assert.equal(checkTime(call, '10:30')?.status, 'match')
  assert.equal(checkTime(call, '9:45~10:15')?.status, 'mismatch')
  assert.equal(checkTime(call.replace('30분 통화', '25분 통화'), '09:45~10:10')?.status, 'match')
})

test('중단할 수 없는 단계가 금지 구간에 걸리면 앞 구간으로 옮긴다', () => {
  const question =
    '모임 준비에 장보기 20분, 요리 35분, 상차림 10분이 순서대로 필요해. 17:00~17:30에는 어떤 단계도 할 수 없고 각 단계는 중단 불가야. 18시에 끝내려면 가장 늦은 시작은?'
  const checked = checkTime(question, '불가능 (총 65분 필요하나 실제 작업 가능 시간은 30분뿐)')
  assert.equal(checked?.status, 'mismatch')
  assert.equal(checked?.expected, '16:05')
  assert.equal(checkTime(question, '16:05')?.status, 'match')
  assert.equal(checkTime(question.replace('35분', '20분'), '16:40')?.status, 'match')
  assert.equal(checkTime(question.replace('18시', '19시'), '17:55')?.status, 'match')
  assert.equal(checkTime(question.replace('중단 불가', '중단 가능'), '16:05'), undefined)
})

test('애매한 시간, 추가 조건, 중간값 나열, 잘못된 단위와 너무 긴 입력은 보류한다', () => {
  const q = '14:30에서 45분 후 몇 시야?'
  for (const a of [
    '14:30에서 45분 더하면 15:15',
    '15:15 또는 15:20',
    '15:15가 아닙니다.',
    '15:15:30',
    '015:15',
    '15:75',
    '15:15가 아니에요',
    '모르겠어요',
    '15:15' + '.'.repeat(1500),
  ]) {
    assert.equal(checkTime(q, a), undefined, a)
  }
  for (const text of [
    '25:05에서 45분 후 몇 시야?',
    '오후 16시에서 30분 뒤 몇 시야?',
    '저녁 7시에서 45분 후 몇 시야?',
    '14:30에서 45분 후 몇 시야? 영어로 번역해 줘',
    '매일 14:30에서 45분 뒤 몇 시야? 3번 반복해.',
    '13시부터 동시에 20분과 15분 걸려. 몇 시에 끝나?',
    '분'.repeat(600) + q,
  ]) {
    assert.equal(checkTime(text, '15:15'), undefined, text)
  }
  assert.equal(
    checkTime('비공개문구 14:30에서 45분 후 몇 시야?', '15:15')?.detail.includes('비공개문구'),
    false,
  )
})

test('명시된 시차와 두 지역 근무 시간을 함께 검산하고 지역 이름을 남기지 않는다', () => {
  const q =
    '서울은 기준시보다 9시간, 가상 도시 A는 2시간 빨라. 두 곳 모두 현지 09:00~18:00에만 근무해. 월요일에 90분 회의를 가장 늦게 열려면 각 도시 시작 시각은?'
  assert.equal(checkTime(q, '서울 16:30, 도시 A 09:30')?.status, 'match')
  assert.equal(checkTime(q, '서울 16:30, A 07:30')?.expected, '16:30 · 09:30')
  assert.equal(checkTime(q, 'A 09:30, 서울 16:30')?.status, 'match')
  assert.equal(checkTime(q.replace('90분', '60분'), '서울 17시, A 10시')?.status, 'match')
  assert.equal(checkTime(q, '서울 16:30'), undefined)
  assert.equal(checkTime(q.replace('90분', '130분'), '서울 15:50, A 08:50'), undefined)
  assert.equal(checkTime(q.replace('9시간', '9시간 15분'), '서울 16:30, A 09:30'), undefined)
})
