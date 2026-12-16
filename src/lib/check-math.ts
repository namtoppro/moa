// Recompute only unambiguous results locally. Never execute answer or question text.
type Check = { status: 'match' | 'mismatch'; expected: string; detail: string }
const format = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 })
const limit = 999_999_999_999
const won = (n: number) => format.format(n) + '원'

function clean(text: string) {
  return text
    .trim()
    .replace(/[^\S\n]+/g, ' ')
    .replace(/더하기/g, '+')
    .replace(/빼기/g, '-')
    .replace(/곱하기|[×✕]/g, '*')
    .replace(/나누기/g, '/')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/(\d)\s*[xX]\s*(?=\d)/g, '$1*')
    .replace(/(?<![\d,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (s) => s.replaceAll(',', ''))
}

// Exact fractions avoid roundoff even for intermediate divisions. Skip rounded answers.
type Fraction = [bigint, bigint]
function calculate(text: string): number | undefined {
  if (text.length > 160 || !/^[\d\s.+*/()-]+$/.test(text) || !/[\d)]\s*[+*/-]/.test(text)) return
  const tokens = text.match(/\d+(?:\.\d+)?|\S/g) ?? []
  let i = 0
  function parse(level: number, depth: number): Fraction | undefined {
    if (depth > 12) return
    const negative = tokens[i] === '-'
    if (negative) i++
    const token = tokens[i++]
    let value: Fraction
    if (token === '(') {
      const inner = parse(0, depth + 1)
      if (!inner || tokens[i++] !== ')') return
      value = inner
    } else {
      if (!/^\d{1,12}(?:\.\d{1,6})?$/.test(token)) return
      value = [BigInt(token.replace('.', '')), 10n ** BigInt(token.split('.')[1]?.length ?? 0)]
    }
    let [n, d] = value
    if (negative) n = -n
    while (i < tokens.length) {
      const op = tokens[i]
      const priority = op === '*' || op === '/' ? 2 : op === '+' || op === '-' ? 1 : 0
      if (priority <= level) break
      i++
      const right = parse(priority, depth + 1)
      if (!right) return
      const [a, b] = right
      if (op === '*') {
        n *= a
        d *= b
      } else if (op === '/') {
        if (!a) return
        n *= b
        d *= a
      } else {
        n = n * b + (op === '+' ? a : -a) * d
        d *= b
      }
    }
    return [n, d]
  }
  const result = parse(0, 0)
  if (!result || i !== tokens.length) return
  const [n, d] = result
  if (n % d === 0n && Number.isSafeInteger(Number(n / d))) return Number(n / d)
  const scaled = n * 1_000_000n
  if (scaled % d || !Number.isSafeInteger(Number(scaled / d))) return
  return Number(scaled / d) / 1_000_000
}

function compare(expected: number, actual: number, detail: string, money = false): Check | undefined {
  if (Math.abs(expected) > limit || !Number.isFinite(actual)) return
  if (money && (!Number.isSafeInteger(expected) || expected < 0)) return
  const label = money ? won(expected) : format.format(expected)
  return {
    status: actual === expected ? 'match' : 'mismatch',
    expected: label,
    detail: detail + ' = ' + label,
  }
}

const scalar =
  /^(?:(?:정답|답|결과|계산\s*결과|합계|총액|총|거스름돈|최종\s*(?:금액|가격|결제액|답)|결제\s*금액|단가|개당)(?:은|는)?\s*[:：]?\s*)?(-?\d{1,12}(?:\.\d{1,6})?)\s*(원)?(?:입니다|이에요|예요|이야|이다|야)?[.!]?$/
function amounts(text: string) {
  return Array.from(
    text.matchAll(/(\d{1,12})\s*(만|천)?\s*원/g),
    ([, n, unit]) => Number(n) * (unit === '만' ? 10000 : unit === '천' ? 1000 : 1),
  )
}

function moneyCheck(q: string, answer: string): Check | undefined {
  if (
    !q.includes('원') ||
    /환불|환급|반품|교환|공제|기부|돌려|취소|덤으로|배송|적립|세금|부가세|쿠폰|수수료|이자|추가금|최대|이상|미만|반올림|버림|올림|환율|제외|선택|할증|인상|정가[가를는은]?\s*얼마|원가[가를는은]?\s*얼마|원래|적용하지|원\s*대신|거꾸로|무료|증정|취소|잘못|아니|않|개씩|나머지/.test(
      q,
    )
  )
    return
  const last = answer.split('\n').at(-1)?.trim()
  const final = last?.match(scalar) && /정답|답|거스름돈|합계|총액|최종|결제/.test(last) ? last : answer
  if (/\d[,.]\d|\d{13}|[+-]\s*\d|\d\s*[만천]\s*\d/.test(final) || /\d{13}|\d[,.]\d|[+-]\s*\d/.test(q))
    return
  if (
    /원\s*(?:에서|까지|중|보고|가량|쯤|씩\s*더|이나|을까)|[?？]|원짜리|보다|넘어|넘는|넘게|이내|미만|비싸|저렴|모자|달라|더\s*(?:많|적|비|싸|높|낮)/.test(
      final,
    )
  )
    return
  const prices = amounts(q)
  const replies = amounts(final)
  const direct = final.match(scalar)
  const actual = direct ? Number(direct[1]) : replies.length === 1 ? replies[0] : undefined
  if (actual === undefined || !prices.every((x) => Number.isSafeInteger(x) && x <= limit)) return
  const [price, other] = prices
  const counts = Array.from(q.matchAll(/(\d+)\s*(?:개|봉지|잔|장|병|권|대|명)/g), (m) => Number(m[1]))
  const rates = Array.from(q.matchAll(/(\d+)\s*%/g), (m) => Number(m[1]))
  const countable = q.replace(/(?<!\d)1\s*인당/g, '인당')
  if ((countable.match(/\d+/g) ?? []).length !== prices.length + counts.length + rates.length) return
  if (
    rates.length === 1 &&
    prices.length === 1 &&
    /^\d+\s*(?:만|천)?\s*원\s*의\s*\d+\s*%(?:는|가)?\s*(?:얼마(?:야|인가요)?|몇\s*원|계산해\s*줘)?[?？.]?$/.test(
      q,
    )
  ) {
    if (!Number.isSafeInteger(price * rates[0])) return
    return compare((price * rates[0]) / 100, actual, won(price) + ' × ' + rates[0] + '%', true)
  }
  if (rates.length) {
    if (
      prices.length !== 1 ||
      counts.length ||
      rates.length > 2 ||
      rates.some((n) => n > 100) ||
      !/할인|깎/.test(q)
    )
      return
    if (/할인(?:을|은|이)?\s*받은\s*(?:후|뒤)\s*\d|할인(?:한|된)\s*(?:가격|금액)?[은이]?\s*\d/.test(q))
      return
    if (rates.length === 2 && !/뒤|후|추가|더\s*깎/.test(q)) return
    const factor = rates.reduce((v, n) => v * (100 - n), 1)
    const scale = 100 ** rates.length
    if (/할인율|총\s*할인/.test(q) && !/최종|지불|결제/.test(q)) return
    if (price * scale > Number.MAX_SAFE_INTEGER) return
    const discountOnly = /할인(?:액|\s*금액|으로\s*절약)|얼마\s*(?:아끼|절약)/.test(q)
    if (discountOnly && /최종|결제|할인가/.test(q)) return
    const expected = (price * (discountOnly ? scale - factor : factor)) / scale
    const formula = won(price) + ' × ' + rates.map((r) => '(' + (100 - r) + '%)').join(' × ')
    const checked = compare(
      expected,
      actual,
      discountOnly ? won(price) + ' − (' + formula + ')' : formula,
      true,
    )
    if (checked?.status !== 'match' || !/할인율/.test(q)) return checked
    const stated = Array.from(final.matchAll(/(\d+(?:\.\d+)?)\s*%/g))
    if (stated.length !== 1) return
    const rate = ((scale - factor) * 100) / scale
    return {
      status: Number(stated[0][1]) === rate ? 'match' : 'mismatch',
      expected: checked.expected + ' · ' + rate + '% 할인',
      detail: checked.detail + ' (총 ' + rate + '% 할인)',
    }
  }
  if (
    prices.length === 1 &&
    counts.length === 1 &&
    counts[0] > 0 &&
    /(?:개당|한\s*개에|한\s*개는|단가|인당|한\s*(?:명|사람)당|각자|한\s*명씩)(?:은|는|가)?\s*(?:얼마|몇\s*원|계산|[?？])/.test(
      q,
    )
  ) {
    if (/개당\s*\d+|원씩|원짜리|한\s*개에\s*\d+|인당\s*\d+/.test(q)) return
    return compare(price / counts[0], actual, won(price) + ' ÷ ' + counts[0], true)
  }
  if (
    counts.length === 1 &&
    counts[0] > 0 &&
    prices.length === 1 &&
    /(?:개당|한\s*(?:개|봉지|잔|장|병|권|대|명)(?:에|당)?)\s*\d+|원(?:짜리|씩)/.test(q)
  ) {
    if (/나누|씩\s*내|평균|남은/.test(q)) return
    return compare(price * counts[0], actual, won(price) + ' × ' + counts[0], true)
  }
  if (
    prices.length === 2 &&
    counts.length === 1 &&
    /거스름돈|잔돈/.test(q) &&
    /개당|원짜리|원씩|한\s*(?:봉지|잔|개|장|병|권|대)/.test(q) &&
    /원[^\d]*\d+[^\d]*\d+[천만\s]*원\s*(?:을|를)?\s*(?:내|냈|지불)/.test(q)
  ) {
    return compare(
      other - price * counts[0],
      actual,
      won(other) + ' − ' + won(price) + ' × ' + counts[0],
      true,
    )
  }
  if (
    prices.length === 2 &&
    counts.length === 2 &&
    /개당/.test(q) &&
    /개들이/.test(q) &&
    /낱개/.test(q) &&
    /최소|최저/.test(q)
  ) {
    const [size, need] = counts
    if (
      !size ||
      !need ||
      !/개당[^\d]*\d+[만천\s]*원[^\d]+\d+\s*개들이[^\d]*\d+[만천\s]*원[^\d]+\d+\s*개/.test(q)
    )
      return
    const packs = other < price * size ? Math.floor(need / size) : 0
    const singles = need - packs * size
    return compare(
      other * packs + price * singles,
      actual,
      won(other) + ' × ' + packs + ' + ' + won(price) + ' × ' + singles,
      true,
    )
  }
}

export function checkMath(question: string, answer: string): Check | undefined {
  if (!question || !answer || question.length > 512 || answer.length > 2048) return
  const q = clean(question)
  const a = clean(answer)
    .replace(/(?<!\d)\*\*([^*\n]+)\*\*(?!\d)/g, '$1')
    .trim()
  if (
    /아니|아닌|아닐|아닙|아님|않|없|틀리|틀린|틀렸|잘못|오류|오답|예시|예를|정정|불가|또는|대략|약\s*\d|반올림|추정|혹은|말고|전후|이상|이하|미만|정도|초과|아마|모르|거의|[~≈<>]|\x60/.test(
      a,
    )
  )
    return
  if (!q || !a || /계산\s*예시|오답|틀린|틀리게|번역|인용|비밀번호|암호|카드번호/.test(q)) return
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(q)) return
  // Explicit line item times quantity plus one unconditional shipping charge.
  const shipped = q.match(
    /^(\d{1,12})\s*원\s*\*\s*(\d{1,6})\s*개(?:에|\s*\+)\s*배송비\s*(\d{1,12})\s*원(?:을|를)?\s*(?:더하면|합하면|포함)?\s*(?:총액은|합계는|총)?\s*(?:얼마(?:야|인가요)?|몇\s*원)?[?？.]?\s*(?:(?:금액|숫자)만\s*(?:답해|알려)\s*줘[.!]?)?$/,
  )
  const amount = a.match(scalar)
  if (shipped && amount) {
    const [, unit, count, shipping] = shipped.map(Number)
    if (!count) return
    return compare(
      unit * count + shipping,
      Number(amount[1]),
      won(unit) + ' × ' + count + ' + ' + won(shipping),
      true,
    )
  }
  const expression = q
    .replace(/^계산(?:해\s*줘)?\s*[:：]?\s*/, '')
    .replace(
      /\s*(?:은|는|이|가|의|=)?\s*(?:얼마(?:야|인가요)?|몇이야|값은|계산해\s*줘|구해\s*줘)?[?!.？]*$/,
      '',
    )
    .trim()
  const asMoney = /^\d+\s*(?:만|천)?\s*원(?:\s*[+-]\s*\d+\s*(?:만|천)?\s*원)+$/.test(expression)
  const expected = calculate(
    asMoney ? expression.replace(/\d+\s*(?:만|천)?\s*원/g, (m) => String(amounts(m)[0])) : expression,
  )
  // A correct intermediate equation is never enough to validate the final answer.
  let value = a
  for (const line of a.split('\n')) {
    const parts = line
      .trim()
      .replace(/^(?:계산|계산식|풀이)\s*[:：]\s*/, '')
      .split('=')
    if (parts.length !== 2) continue
    const actual = parts[1].trim().match(scalar)
    const result = calculate(parts[0])
    if (result === undefined || !actual) continue
    if (result !== Number(actual[1]))
      return compare(result, Number(actual[1]), parts[0].trim(), !!actual[2])
    if (!a.includes('\n')) value = parts[1].trim()
  }
  const last = value.split('\n').at(-1)?.trim() ?? ''
  const reply = last.match(scalar)
  if (expected !== undefined && reply && (!reply[2] || asMoney)) {
    if (value.includes('\n') && !/정답|답|결과|합계|총액|최종/.test(last)) return
    return compare(expected, Number(reply[1]), expression, asMoney)
  }
  return moneyCheck(q, value)
}
