// All arithmetic is in local clock minutes. Never infer today's date, DST or a travel time.
type Result = { status: 'match' | 'mismatch'; expected: string; detail: string }
const day = 24 * 60
const pad = (n: number) => String(n).padStart(2, '0')
function clock(minutes: number) {
  const time = (minutes + day) % day
  return pad(Math.floor(time / 60)) + ':' + pad(time % 60)
}
const result = (ok: boolean, expected: string, detail: string): Result => ({
  status: ok ? 'match' : 'mismatch',
  expected,
  detail,
})

// Replacing each clock with a marker keeps 14시 35분 distinct from a duration of 35 minutes.
function parseClocks(text: string) {
  const times: number[] = []
  let valid = true
  // A shorthand such as 9~12시 omits the first 시.
  const shape = text
    .replace(/(?<![:\d])(\d{1,2})~(?=\d{1,2}시(?!간))/g, '$1시~')
    .replace(
      /(오전|오후)?(\d{1,2})(?::(\d{2})|시(?!간)(?:(\d{1,2})분|반)?)/g,
      (raw, meridiem, hour, colon, minute) => {
        let h = Number(hour)
        const m = Number(colon ?? minute ?? (raw.endsWith('반') ? 30 : 0))
        if (h > 23 || m >= 60 || (meridiem && (h < 1 || h > 12))) valid = false
        if (meridiem) h = (h % 12) + (meridiem === '오후' ? 12 : 0)
        times.push(h * 60 + m)
        return '@'
      },
    )
  if (valid && !/@[:\d]|\d@/.test(shape)) return { shape, times }
}

function dayIndex(label: string) {
  if (/어제|전날/.test(label)) return -1
  return /내일|다음날|익일/.test(label) ? 1 : 0
}

const range = /@(?:[~–-]|부터)@/
function compareTime(
  answer: string,
  start: number,
  detail: string,
  end?: number,
  requireDay = false,
): Result | undefined {
  if (start <= -day || start >= 2 * day) return
  const offset = start < 0 ? '어제' : start >= day ? '내일' : ''
  const expected =
    (offset ? offset + ' ' : '') + clock(start) + (end === undefined ? '' : '~' + clock(end))
  if (
    /아니|아닌|말고|아닙|불확실|다를|틀린|틀렸|대신|지않|새벽|저녁|밤|오답|예시|예를들어|모호|없|않|불가|모르|제외|또는|혹은|이나|거나|아마|쯤|정도|전후|이전|이후|전까지|지금/.test(
      answer,
    )
  )
    return
  const parsed = parseClocks(answer)
  if (!parsed || /\d|[@](?:보다|전|후|뒤|이상|이하|초과|미만)/.test(parsed.shape)) return
  const { times, shape } = parsed
  if (times.length !== 1 && !(end !== undefined && times.length === 2 && range.test(shape))) return
  const labels = shape.match(/어제|전날|내일|다음날|익일|오늘|당일/g) ?? []
  if (labels.length > 1 || (requireDay && !labels.length)) return
  // If the question asks only for a clock reading, 00:10 is sufficient when crossing midnight.
  const relative = labels[0] ? dayIndex(labels[0]) : Math.floor(start / day)
  const actual = times[0] + day * relative
  if (Math.abs(actual - start) === 720 && !/오전|오후/.test(answer)) return
  return result(actual === start && (times.length === 1 || times[1] === end), expected, detail)
}

function weekday(q: string, answer: string) {
  const days = '일월화수목금토'
  const match = q.match(/([일월화수목금토])요일\D{0,12}(\d{1,5})일(뒤|후|전)/)
  if (
    !match ||
    !/무슨요일|어떤요일|요일은|요일이/.test(q) ||
    /영업일|평일|주말|포함|공휴일/.test(q) ||
    /\d/.test(q.replace(match[0], '')) ||
    q.match(/[일월화수목금토]요일/g)?.length !== 1
  )
    return
  const actual = answer.match(
    /^(?:정답은?|답은?)?([일월화수목금토])요일(?:이야|이에요|입니다|이죠)?[.!]?$/,
  )
  if (!actual) return
  const distance = (Number(match[2]) % 7) * (match[3] === '전' ? -1 : 1)
  const expected = days[(days.indexOf(match[1]) + distance + 7) % 7] + '요일'
  return result(actual[1] + '요일' === expected, expected, '7일마다 같은 요일이 돌아와요.')
}

// Only compare explicitly stated, fixed offsets and identical local working hours.
// Neither names nor offsets come from a remote timezone service.
function offsetMeeting(q: string, answer: string) {
  const rangeTimes = parseClocks(q)
  const given = parseClocks(answer)
  if (!rangeTimes || rangeTimes.times.length !== 2 || !given || given.times.length !== 2) return
  const offsets = rangeTimes.shape.match(
    /^([가-힣A-Za-z]{1,12})[은는]기준시보다(\d{1,2})시간,(?:가상)?(?:도시)?([가-힣A-Za-z]{1,12})[은는](?:기준시보다)?(\d{1,2})시간(빨라|빠르|느려|느리)/,
  )
  const meeting = rangeTimes.shape.match(/(\d{1,3})분회의(?:를)?가장늦[^\d@]{0,24}시작(?:시간|시각)/)
  if (
    !offsets ||
    !meeting ||
    !/(?:모두|공통)현지@[~–-]@에만근무/.test(rangeTimes.shape) ||
    /제외|휴식|방해|휴일|이전|이후|쉬는|점심/.test(q) ||
    rangeTimes.shape.match(/\d+/g)?.length !== 3
  )
    return
  const [, first, left, second, right, direction] = offsets
  const len = Number(meeting[1])
  const [open, close] = rangeTimes.times
  const difference = (Number(left) - Number(right)) * 60 * (direction.startsWith('느') ? -1 : 1)
  if (first === second || +left > 14 || +right > 14 || !len || close - open - Math.abs(difference) < len)
    return
  const pair = given.shape.match(
    /^(?:도시)?([가-힣A-Za-z]{1,12}?)[:：은는]?@(?:[,·/]|이고|이며)?(?:도시)?([가-힣A-Za-z]{1,12}?)[:：은는]?@(?:입니다|이에요|이야)?[.!]?$/,
  )
  if (!pair) return
  const [a, b] = given.times
  const time1 = close - len + Math.min(0, difference)
  const time2 = time1 - difference
  if (!(pair[1] === first && pair[2] === second) && !(pair[1] === second && pair[2] === first)) return
  const correct = pair[1] === first ? a === time1 && b === time2 : a === time2 && b === time1
  return result(
    correct,
    clock(time1) + ' · ' + clock(time2),
    '질문에 나온 도시 순서로, 공통 근무 종료 시각에서 회의 시간을 뺐어요.',
  )
}

// Blocks are half-open, so a task may end exactly when a blocked interval starts.
function latestStart(lengths: number[], from: number, to: number, deadline: number) {
  let cursor = deadline
  for (const length of lengths.slice().reverse()) {
    if (cursor > from && cursor - length < to) cursor = from
    cursor -= length
  }
  return cursor
}

export function checkTime(question: string, answer: string): Result | undefined {
  if (
    typeof question !== 'string' ||
    typeof answer !== 'string' ||
    question.length > 600 ||
    answer.length > 1500 ||
    /[@#]/.test(question + answer)
  )
    return
  const q = question.replace(/\s+/g, '')
  const a = answer.replace(/[\s*`]/g, '').replace(/^(?:정답|답|결론)[:：]/, '')
  if (
    /[ap]\.?m\.?|utc|gmt|kst/i.test(q + a) ||
    /번역|요약|영어|시차|시간대|반복|매시간|마다|초뒤|초후|약속변경|정정|또는|혹은|최대|최소|모레|그제/.test(
      q,
    )
  )
    return
  if (/현지|기준시/.test(q)) return offsetMeeting(q, a)
  if (/요일/.test(q)) return weekday(q, a)
  if (
    /밤[01]?\d시|저녁|아침|낮|정오|자정|새벽|출발지를|실시간|열차|버스|시외|기차|추천|예약|해외|걸릴까|맞[아니]|정도|쯤|안에|[?？].+?[?？]/.test(
      q,
    )
  )
    return
  const parsed = parseClocks(q)
  if (
    !parsed ||
    /@(?:뒤|후|전)|(?:내일|다음날|어제|전날|익일|당일)(?:은|는|에|아침|밤)?@/.test(parsed.shape)
  )
    return
  const { times } = parsed
  const lengths: number[] = []
  const shape = parsed.shape.replace(
    /(\d{1,2})시간(?:(\d{1,3})분|반)?|(\d{1,4})분(?!의)/g,
    (raw, h, m, minutes) => {
      lengths.push(Number(h ?? 0) * 60 + Number(minutes ?? m ?? (raw.endsWith('반') ? 30 : 0)))
      return '#'
    },
  )
  if (!times.length || /\d|시간반|분의|각각/.test(shape) || lengths.some((n) => n <= 0 || n >= day))
    return
  const [start, finish, deadline] = times
  const span = lengths.reduce((sum, n) => sum + n, 0)
  if (
    times.length === 3 &&
    lengths.length >= 2 &&
    /순서대로|차례대로|순차/.test(shape) &&
    /중단불가|중단할수없|나눌수없/.test(shape) &&
    /가장늦|최대한늦/.test(shape) &&
    /@[~–-]@[^@]*(?:금지|할수없|불가|쉬어야)[^@]*@/.test(shape) &&
    !/연속|쉬지않고|대기불가/.test(shape) &&
    start < finish &&
    finish <= deadline
  ) {
    const latest = latestStart(lengths, start, finish, deadline)
    if (latest < 0) return
    const detail = '마감부터 각 단계를 역산하고 금지 구간과 겹친 단계는 그 전에 끝내요.'
    if (/^불가(?:능)?(?:해요|합니다|이다|해)?(?:$|[.(])/.test(a) && !/아니|않|하지만|정정/.test(a))
      return result(false, clock(latest), detail)
    return compareTime(a, latest, detail)
  }
  if (
    times.length >= 4 &&
    times.length % 2 === 0 &&
    /회의|통화|공통|가능한/.test(shape) &&
    (shape.match(/@(?:[~–-]|부터)@/g) ?? []).length === times.length / 2
  ) {
    const slots = times.filter((_, i) => i % 2 === 0).map((from, i) => ({ from, to: times[2 * i + 1] }))
    if (slots.some((s) => s.from >= s.to)) return
    if (
      !lengths.length &&
      /공통|같이가능|모두가능|겹치/.test(shape) &&
      !/겹치지|불가능|안되는|피해/.test(shape)
    ) {
      const from = Math.max(...slots.map((s) => s.from))
      const to = Math.min(...slots.map((s) => s.to))
      if (from < to && range.test(parseClocks(a)?.shape ?? ''))
        return compareTime(a, from, '가장 늦게 시작하고 가장 일찍 끝나는 공통 구간이에요.', to)
    }
    if (
      lengths.length === 1 &&
      /회의/.test(shape) &&
      /@부터@사이/.test(shape) &&
      /가장빠른|가장이른/.test(shape) &&
      /@[~–-]@[^@]*@부터@사이[^@]*$/.test(shape)
    ) {
      const window = slots.pop()!
      let candidate = window.from
      for (const block of slots.sort((l, r) => l.from - r.from)) {
        if (candidate + span <= block.from) break
        candidate = Math.max(candidate, block.to)
      }
      if (candidate + span <= window.to)
        return compareTime(
          a,
          candidate,
          '회의를 피해 필요한 시간이 연속으로 비는 첫 구간이에요.',
          candidate + span,
        )
    }
    return
  }
  if (
    times.length !== 1 ||
    !lengths.length ||
    lengths.length > 3 ||
    span >= day ||
    !/몇시|시각|시간은|언제|종료|도착시간|끝나|출발시간|계산|[?？]|[+-]#/.test(shape)
  )
    return
  if (
    /동시|병렬|겹치|제외|빼고|간격|중복|연기|시차|불가|줄이|단축|배속|지연|#(?:이내|이상|이하|마다|씩)|아니|않|말고|걸렸|이미|남았|남은|방금|과거|이후|이전/.test(
      shape,
    )
  )
    return
  const requireDay = /오늘인지|내일인지|며칠|어느날|날짜|다음날인지/.test(shape)
  const compareShift = (time: number, detail: string) =>
    compareTime(a, time, detail, undefined, requireDay)
  const departure = /몇시에?출발|출발(?:시각|시간|해야)|언제출발/.test(shape)
  const before = /#전|@-#|#(?:을|를)?빼/.test(shape)
  const after = /#뒤|#후|@\+#|#(?:을|를)?더하/.test(shape)
  if (departure && /도착|시작/.test(shape) && /이동|소요|걸리|거리/.test(shape) && !after) {
    return compareShift(start - span, '도착 목표에서 이동 시간과 여유 ' + span + '분을 뺐어요.')
  }
  if (lengths.length === 1 && before && !after && !/이동|걸리|소요/.test(shape))
    return compareShift(start - span, '기준 시각에서 ' + span + '분을 뺐어요.')
  if (
    !before &&
    !departure &&
    (after || /@(?:부터|에)?(?:시작|출발)|@부터#|@에#.*(?:걸리|소요|시작)/.test(shape)) &&
    /끝|종료|다음|도착|몇시|시각|시간은|언제|[+-]#/.test(shape) &&
    (lengths.length === 1 || (/쉬|휴식/.test(shape) && /다음|끝|종료/.test(shape)))
  )
    return compareShift(start + span, '시작 시각에 ' + span + '분을 더했어요.')
}
