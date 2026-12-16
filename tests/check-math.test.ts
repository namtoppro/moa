import assert from 'node:assert/strict'
import test from 'node:test'
import { checkMath } from '../src/lib/check-math.ts'

test('arithmetic uses precedence, exact decimal values and complete numbers', () => {
  for (const [question, answer] of [
    ['12500 * 3 + 500은 얼마야?', '38,000'],
    ['2 + 3 × 4 = ?', '정답은 **14**입니다.'],
    ['(13 - 3) ÷ 5 + -7', '-5'],
    ['10 - 2 - 3', '5'],
    ['12 곱하기 7 빼기 4는 얼마야?', '80'],
    ['1만 원 + 2,500원은 얼마야?', '12,500원'],
    ['10 ÷ 3 × 3', '10'],
    ['0.1 + 0.2', '0.3'],
    ['계산해줘: 4 x 15', '4 * 15 = 60'],
  ]) {
    assert.equal(checkMath(question, answer)?.status, 'match', question)
  }
  assert.equal(checkMath('2 + 2', '14')?.status, 'mismatch')
  assert.equal(checkMath('1 + 2', '-3')?.status, 'mismatch')
  assert.equal(checkMath('5*7', '35 + 2 = 37')?.status, 'mismatch')
  assert.equal(checkMath('5*7', '5 * 7 = 35\n답은 34입니다.')?.status, 'mismatch')
})

test('check individual equations, without treating a correct step as a final answer', () => {
  assert.equal(checkMath('총액을 계산해 줘', '계산식: 9,600 + 2,100 = 10,500원')?.expected, '11,700원')
  assert.equal(checkMath('총액을 계산해 줘', '9,600 + 2,100 = 11,700원'), undefined)
  assert.equal(
    checkMath('총액을 계산해 줘', '9,600 + 2,100 = 10,500원\n위 계산은 틀린 예시야.'),
    undefined,
  )
})

test('price, quantity and change use the amount actually paid', () => {
  assert.equal(checkMath('개당 1200원인 사탕을 3개 사면 총 얼마야?', '3,600원')?.status, 'match')
  const question = '한 봉지 850원인 과자 6개를 사서 6,000원을 내면 거스름돈은 얼마야?'
  assert.equal(checkMath(question, '거스름돈은 900원입니다.')?.status, 'match')
  assert.equal(checkMath(question, '5,100원')?.expected, '900원')
  assert.equal(checkMath(question, '900원 또는 5,100원'), undefined)
  assert.equal(checkMath(question, '900원이 아닙니다.'), undefined)
  assert.equal(checkMath(question, '1,900원')?.status, 'mismatch')
})

test('discount amount and final payment are different', () => {
  assert.equal(checkMath('5만 원에서 20% 할인하면 얼마야?', '4만원')?.status, 'match')
  assert.equal(checkMath('5만원의 20% 할인액은?', '10,000원')?.status, 'match')
  assert.equal(checkMath('12,000원의 25%는 얼마야?', '3,000원')?.status, 'match')
  const successive = '9만 원을 20% 할인한 뒤 할인된 금액의 10%를 더 깎으면 최종 금액과 총 할인율은?'
  assert.equal(checkMath(successive, '최종 64,800원, 총 할인율 28%')?.status, 'match')
  assert.equal(checkMath(successive, '64,800원, 할인율 30%')?.status, 'mismatch')
  assert.equal(checkMath(successive, '64,800원'), undefined)
  assert.equal(checkMath(successive, '63,000원')?.expected, '64,800원')
  assert.equal(checkMath('5만원을 20% 할인하고 배송비가 들면 얼마야?', '4만원'), undefined)
  assert.equal(checkMath('500원에서 150% 할인하면 얼마야?', '50원'), undefined)
})

test('minimum price mixes packs and singles and works when a pack is more expensive', () => {
  const question =
    '개당 700원인 펜이 필요해. 8개들이 한 팩은 4,800원이고 낱개와 섞어 살 수 있어. 정확히 19개 사는 최소 금액과 구성은?'
  assert.equal(checkMath(question, '10,500원, 8개 팩 2개와 낱개 3개')?.expected, '11,700원')
  assert.equal(checkMath(question, '두 팩과 낱개 3개로 11,700원')?.status, 'match')
  assert.equal(
    checkMath(question.replace('4,800', '6,000').replace('19개', '12개'), '8,400원')?.status,
    'match',
  )
})

test('reject invalid syntax, ambiguous answers, unsafe magnitudes and requests for rounding', () => {
  for (const question of [
    '2026-12-16',
    '10 / 0',
    '10 / 3',
    '2 ** 3',
    'process.exit() + 1',
    '2 + 3 = 5?',
    '1.2.3+4',
    '1,00 + 2',
    '1e9+1',
    '9'.repeat(25) + '*2',
    '('.repeat(16) + '1+2' + ')'.repeat(16),
    '1+'.repeat(300) + '1',
    '1/0+5',
  ])
    assert.equal(checkMath(question, '3'), undefined, question)
  for (const answer of [
    '확인할 수 없습니다.',
    '3 또는 7',
    '3이 아니라 4입니다.',
    '3이 아닙니다.',
    '약 3',
    '정답은 30 혹은 3',
    '3'.repeat(2100),
  ])
    assert.equal(checkMath('1 + 2', answer), undefined, answer)
})

test('distinguish unit cost from total and avoid competing or negated figures', () => {
  assert.equal(checkMath('3개에 12,000원이면 개당 얼마야?', '개당 4천원')?.status, 'match')
  assert.equal(checkMath('3개에 12,000원이면 개당 얼마야?', '36,000원')?.status, 'mismatch')
  assert.equal(checkMath('5명에 총 10만원인데 1인당 얼마야?', '20,000원')?.status, 'match')
  assert.equal(
    checkMath('개당 200원인 과자를 3개 사면?', '개당 200원\n합계는 600원입니다.')?.status,
    'match',
  )
  for (const a of [
    '600원이 아닌 것 같아요',
    '600원 이상',
    '600원 혹은 무료',
    '아마 600원',
    '1만 200원',
  ]) {
    assert.equal(checkMath('개당 200원인 과자를 3개 사면?', a), undefined, a)
  }
  assert.equal(checkMath('1+2', '9\n3'), undefined)
})

test('one unconditional shipping charge is counted once', () => {
  const q = '12,500원 × 3개에 배송비 500원을 더하면 얼마야? 금액만 답해 줘'
  assert.equal(checkMath(q, '38,000원')?.status, 'match')
  assert.equal(checkMath('2400원 × 4개 + 배송비 3000원', '12,500원')?.expected, '12,600원')
  assert.equal(checkMath(q + ' 단 3개 이상 무료배송', '38,000원'), undefined)
  assert.equal(checkMath(q, '38,000원 또는 37,500원'), undefined)
})
