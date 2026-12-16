import { seededRoute, type Route } from './benchmark.ts'
import { generalTopic as topicOf, semanticIntent } from './semantic.ts'
import type { Fact, Intent, Plan, Query } from './types'

// DSH sees only the intent. Personal reranking happens on the device after this step.
export const routes: Record<Intent, Route> = {
  train: seededRoute('transport', '실시간 열차 조회를 지원하는 후보만 비교해요.', ['talktalk', 'adot']),
  travel: seededRoute('travel', '여행지와 주변 생활 정보를 찾는 질문이에요.'),
  transport: seededRoute('transport', '이동 경로나 교통편에 관한 질문이에요.'),
  benefit: seededRoute('benefit', '공공서비스의 이용 조건을 확인하는 질문이에요.'),
  writing: seededRoute('writing', '글과 메시지를 작성하거나 다듬는 요청이에요.'),
  job: seededRoute('job', '채용 정보와 취업 준비에 관한 질문이에요.'),
  summary: seededRoute('summary', '자료에서 필요한 내용을 추려 정리해요.'),
  translation: seededRoute('translation', '다른 언어로 뜻과 말투를 옮기는 요청이에요.'),
  math: seededRoute('math', '금액이나 수량을 계산하는 질문이에요.'),
  coding: seededRoute('coding', '코드 작성이나 동작을 확인하는 질문이에요.'),
  schedule: seededRoute('schedule', '날짜와 시간을 계산하거나 일정을 조율해요.'),
  phone: ['adot', [], '전화로 확인할 내용을 정리할 수 있어요.'],
  general: ['eeum', ['talktalk', 'adot'], '일반 질문과 생활 정보 검색을 맡겨요.'],
  memory: ['eeum', [], '내 볼트에서 기억을 확인하고 정리해요.'],
  action: ['talktalk', [], '외부에서 실행하려면 별도 확인이 필요해요.'],
}

export function currentFacts(facts: Fact[]): Fact[] {
  const latest = new Map<string, Fact>()
  for (const fact of facts) {
    const key = JSON.stringify([fact.topic, fact.key])
    const old = latest.get(key)
    if (!old || old.created <= fact.created) latest.set(key, fact)
  }
  // 먼저 버전을 고른 뒤 공유 제한을 적용해야 과거 값이 되살아나지 않는다.
  return Array.from(latest.values())
}

const profile = '내 정보'
const notes = '직접 알려 준 기억'
// A short user-named fact can outlive a thread without forwarding the surrounding discussion.
function namedFact(text: string) {
  const match = text.match(
    /^(?:기억해\s*(?:줘|둬)?[.:：,]?\s*)?([가-힣A-Za-z0-9][가-힣A-Za-z0-9 ]{1,24}?)\s*[:：=]\s*([^\n]{1,100}?)\s*(?:[.,]?\s*기억해\s*(?:줘|둬)?[.!]?)?$/,
  )
  if (!match || !/기억해/.test(text)) return
  const [, rawKey, rawValue] = match
  if (
    /비밀번호|암호|인증|주민번호|카드번호|토큰|api\s*키|비밀|password|secret|token|api[ _-]?key/i.test(
      text,
    )
  )
    return
  const key = rawKey.trim().replace(/\s+/g, ' ')
  const value = rawValue.trim()
  if (key.length >= 2 && value && !value.includes('기억해')) return { key, value }
}
function mentions(text: string, key: string) {
  return text.toLowerCase().replace(/\s+/g, '').includes(key.toLowerCase().replace(/\s+/g, ''))
}

const cities =
  /서울|부산|대구|대전|광주|인천|울산|세종|수원|춘천|강릉|속초|원주|전주|여수|순천|목포|군산|광명|동대구|경주|포항|창원|천안|청주|제주|서귀포|안동|진주|익산|용산|청량리|수서|동해|평창|공주|오송/g
const train = /ktx|srt|열차|기차|승차권|기찻길|무궁화호|새마을호/i
const travel =
  /여행|관광|맛집|숙소|호텔|가볼|갈\s*만한|놀러|명소|가족끼리|나들이|여정|당일치기|\d+박\s*\d+일/
const change = /정정|수정|바[뀌꿔꿀]|변경|아니라|말고|늘었|줄었|고쳐/
const follow = /그날|그때|그\s*여행|저번|지난번|아까|다시|두\s*번째|첫\s*번째|그걸|이어서|그럼/
// This continuation only affects intent. It must not widen trip-memory recall.
const continuation =
  /다른\s*(?:표현|말투|예시|방법|버전|대안|예문|말로)|한\s*번\s*더|하나만?\s*더|[한두세네1-9]\s*줄(?:로|만)|(?:좀\s*)?더\s*(?:쉽게|구체적|길게|짧게|자세히|정중|공손|자연|간단|친근)|자연스럽게|격식\s*있게|또\s*어떤|그(?:거|건|것|게|렇게)|이\s*경우/
export function generalTopic(text: string, previous?: Query['previous']): string {
  const topic = topicOf(text)
  if (topic !== '일반 질문' || previous?.plan.intent !== 'general') return topic
  // Carry only a label across short follow-ups. A new thread has no previous turn.
  if (
    continuation.test(text) ||
    /^(?:그럼\s*)?(?:오늘|내일|모레|주말|[월화수목금토일]요일|다음\s*주|다른\s*거|다른\s*건|또)(?:[은는도요]|은요|는요)?[ .?!]*$/.test(
      text,
    ) ||
    /^그럼\s*[가-힣A-Za-z0-9]{1,12}[은는]요?[ ?.]*$/.test(text)
  )
    return previous.plan.topic ?? topicOf(previous.text)
  return topic
}

const numberWords: Record<string, number> = {
  한: 1,
  두: 2,
  세: 3,
  네: 4,
  다섯: 5,
  여섯: 6,
  일곱: 7,
  여덟: 8,
  아홉: 9,
  열: 10,
}

function people(text: string) {
  const matches = [
    ...text.matchAll(
      /(?:(?<![가-힣\d])(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)|(?<!\d)([1-9]\d?))\s*(?:명|인(?![가간증상]))/g,
    ),
  ]
  const count = matches.at(-1)?.[1] ?? matches.at(-1)?.[2]
  return count ? `${numberWords[count] ?? count}명` : undefined
}

function tripDate(text: string, now: number) {
  const today = new Date(now + 9 * 3600000)
  const match = text.match(
    /(?:(내년|올해|20\d{2})\s*(?:년|[./-])?\s*)?(\d{1,2})\s*(?:월\s*(\d{1,2})\s*일|[./-]\s*(\d{1,2})(?!\d))/,
  )
  if (!match) {
    const relative = text.match(/오늘|내일|모레/)?.[0]
    if (!relative) return
    today.setUTCDate(today.getUTCDate() + ['오늘', '내일', '모레'].indexOf(relative))
    return today.toISOString().slice(0, 10)
  }
  const year = Number(match[1]) || today.getUTCFullYear() + Number(match[1] === '내년')
  const month = Number(match[2])
  const day = Number(match[3] ?? match[4])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (month < 1 || month > 12 || date.getUTCDate() !== day) return
  return match[1] ? date.toISOString().slice(0, 10) : `${month}월 ${day}일`
}

export function itinerary(text: string) {
  const places = [...text.matchAll(cities)]
  const start = places.find((m) =>
    /^(역)?(에서|부터|\s*(출발|→|->))/.test(text.slice(m.index + m[0].length)),
  )
  const end = places.find((m) => m !== start)
  return { origin: start?.[0], destination: end?.[0] }
}

const personalFields: [string, RegExp, RegExp][] = [
  [
    '이름',
    /(?:내|제|나의)\s*이름(?:은|이|을)?\s+(?!뭐|무엇|기억|어떻게|알아|알려)([가-힣a-zA-Z]{2,12}?)(?:이라고|라고|이야|야|입니다|이에요|예요|[.!]|$)/,
    /(?:내|제|나의)\s*이름|자기소개/,
  ],
  [
    '선호 음료',
    /(?:나[는의]?|저는|내가|제가|난)\s*(?:따뜻한\s*|시원한\s*)?(아메리카노|라떼|커피|녹차|홍차|차|우유|콜라|주스)(?:을|를|가|이)?\s*(?:좋아|선호)/,
    /음료|카페|커피|마실|(?:^|\s)차를/,
  ],
  [
    '관심 직무',
    /(?:나는|난|저는|내가|제가|희망\s*직무는?)\s*([가-힣A-Za-z ]{1,16}?(?:개발자|엔지니어|디자이너|기획자|마케터|분석가|개발직))/,
    /취업|이력서|채용|직무|면접|자소서|구직|공고/,
  ],
  [
    '취미',
    /(?:내\s*취미는?|저는|나는|난)\s*(수영|등산|여행|독서|산책|영화|자전거|요리|운동|게임|축구|야구|낚시|러닝|달리기|캠핑)(?:을|를|이|가)?\s*(?:좋아|즐겨|입니다|야|이야|예요|이에요)/,
    /취미|여가|주말에\s*뭐/,
  ],
  [
    '답변 형식',
    /(?:앞으로|항상|답변은?|대답은?)\s*(짧게|간단히|간결하게|자세히|한국어로|영어로|존댓말로|반말로)/,
    /답변|대답|말투/,
  ],
]

function intentFor(text: string, previous: Intent | undefined, trip: boolean, update: boolean): Intent {
  // 통화 가능한 시각 계산과 실제 발신 요청을 구분한다. 실행 요청은 항상 배정 전에 막는다.
  if (
    /전화(?:를|로)?\s*(?:좀\s*|대신\s*)?(?:해|걸|하(?!면)|문의)|통화(?:를)?\s*(?:해|하자|연결|시작)|(?:식당|매장|예약).*물어봐/.test(
      text,
    ) ||
    (/통화/.test(text) && !/통화(?:가|할)?\s*(?:가능|시간|시각|수\s*있는\s*시간)|언제\s*통화/.test(text))
  )
    return 'phone'
  if (
    /(?:예약|결제|예매|취소|발급|전송|주문|송금|신청|공유)(?:을|를)?\s*(?:해(?!도)|하자|좀|부탁|진행)|보내\s*줘/.test(
      text,
    )
  )
    return 'action'
  if (
    /기억해\s*(?:줘|둬|놔|줄래|$)|기억하니|기억나|기억한|내\s*볼트|내\s*(?:이름|취미).{0,4}(뭐|알아)|몇\s*명이었/.test(
      text,
    ) ||
    (update && /(?:앞으로|항상|답변은?|대답은?)\s*(?:영어로|한국어로)/.test(text))
  )
    return 'memory'

  // 실시간 열차 조회 권한은 결과를 요약하거나 번역할 때도 필요하다.
  if (train.test(text) && /실시간|잔여석|조회|시간표.{0,25}(?:찾|보여|알려|검색)/.test(text))
    return 'train'

  // 원문에 나온 장소·시각보다 사용자가 요청한 변환 작업을 우선한다.
  if (
    /코드(?:를|로)?\s*(?:작성|수정|짜|만들|구현|리뷰|디버깅)|(?:함수|쿼리)(?:를)?\s*(?:작성|써|짜|구현)/.test(
      text,
    )
  )
    return 'coding'
  if (
    /번역|영작|통역|\btranslate\b/i.test(text) ||
    /(?:영어|일본어|중국어|한국어|독일어|프랑스어|스페인어|베트남어|외국어)(?:로|.{0,24}(?:옮|바꿔|표현|말해|써\s*줘))/.test(
      text,
    )
  )
    return 'translation'
  if (/요약|발췌|간추려|핵심만|줄여\s*줘/.test(text)) return 'summary'
  if (
    /파이썬|자바스크립트|타입스크립트|코딩|프로그래밍|디버깅|컴파일|정규식|알고리즘|쿼리|소스\s*코드|코드(?:를|로|에서|의|가|만|\s*오류)/.test(
      text,
    ) ||
    /\b(?:python|typescript|javascript|sql|java|rust|kotlin|swift|html|css|react|node\.js|js|ts)\b/i.test(
      text,
    )
  )
    return 'coding'
  if (/자소서|채용|취업|이력서|구직|구인|면접|일자리|자기소개서|직무|입사|지원서|인턴/.test(text))
    return 'job'
  if (
    /문서|보고서|회의록|메모|기사|안내|공지|후기|기록|본문|원문|다음\s*글/.test(text) &&
    /뽑아|추출|체크리스트|근거|만\s*보고|줄로\s*정리|내용.{0,10}정리|정리해/.test(text)
  )
    return 'summary'
  const inferred = semanticIntent(text)
  if (!update && inferred === 'translation') return inferred
  if (
    /hwp|한글\s*문서|다듬|초안|카톡|카카오톡|메일|문구|글쓰기|작성|써\s*줘|답장|편지|안내문|줄씩\s*쓰고/i.test(
      text,
    )
  )
    return 'writing'
  if (!update && inferred === 'summary') return inferred
  if (/문장으로/.test(text)) return 'writing'
  if (
    /공공|장학금|지원금|보조금|복지|혜택|지원\s*사업|연금|정부24|지원\s*제도|민원|주민센터|청년센터|구청|시청의|시립|국립|공립|도서관|주민등록|전입신고|여권|지역\s*주민/.test(
      text,
    ) ||
    (/공원|박물관|체육관|강좌|수영장/.test(text) &&
      /거주|수강|단체|운영|대관|폐쇄|휴관|정원|입장료/.test(text))
  )
    return 'benefit'
  // 주어진 조건으로 푸는 교통 문제는 시간표를 조회할 필요가 없다.
  if (train.test(text)) {
    const query = /시간표|실시간|잔여석|조회|찾아|보여/.test(text)
    return !query && /환승|통로|시속|걸리|걸려|소요|계산/.test(text) ? 'transport' : 'train'
  }
  if (
    /교통|버스|지하철|택시|환승|정거장|정류장|주차장|주차비|승강장|막차|첫차|통행료|도보|길찾기/.test(
      text,
    )
  )
    return 'transport'
  if (update && !/찾아|보여|알려|추천|골라|가볼|갈\s*만한/.test(text) && (change.test(text) || !trip))
    return 'memory'
  if (inferred === 'transport') return inferred
  if (trip || /숙박|조식|투어|관람|관광지|항공권|체크인|수하물/.test(text)) return 'travel'
  if (
    !inferred &&
    /몇\s*시|언제/.test(text) &&
    !/일정|회의|통화|출발|약속|공연/.test(text) &&
    generalTopic(text) === '날씨·환경'
  )
    return 'general'
  if (
    /일정|스케줄|시간표|회의|통화|시차|무슨\s*요일|몇\s*(?:시|분|요일)|언제\s*(?:시작|끝|마치|출발)|(?:시작|종료|완료|마감|출발|도착)\s*(?:시각|시간|요일|날짜)/.test(
      text,
    ) ||
    /근무\s*시간|영업일|며칠\s*(?:뒤|후|전)|\d{1,5}\s*(?:일|시간|분)\s*(?:뒤|후|전)|\d{1,2}:\d{2}|\d{1,2}\s*시.{0,40}\d{1,3}\s*분|\d{4}-\d{2}-\d{2}/.test(
      text,
    )
  )
    return 'schedule'
  if (
    /계산|합계|총액|거스름돈|할인|단가|부가세|정산|더치페이|비율|퍼센트|평균|곱하기|나누기|더하기|빼기/.test(
      text,
    ) ||
    /\d\s*(?:[조억만천백십]\s*원|원|%|[+\-*/×÷✕−^x]\s*[\d(])/i.test(text)
  )
    return 'math'
  if (
    inferred === 'writing' &&
    previous === 'translation' &&
    /^(?:(?:그럼|그걸|이걸|다시|조금|좀|더)\s*){0,4}(?:자연스럽게|공손하게|정중하게)/.test(text)
  )
    return previous
  if (inferred) return inferred
  if (!previous || previous === 'memory') return 'general'
  // A new explicit subject wins over conversational fillers like “그럼”.
  const topic = generalTopic(text)
  if (
    topic !== '일반 질문' &&
    topic !== '지식·상식' &&
    !(previous === 'travel' && /그날|그때|그\s*여행/.test(text))
  )
    return 'general'
  if (follow.test(text)) return previous
  if (continuation.test(text) && !['phone', 'action', 'train'].includes(previous)) return previous
  return 'general'
}

function candidateTopics(facts: Fact[], destination?: string) {
  return [
    ...new Set(
      facts
        .filter((f) => f.key === '도착지' && !f.excluded && (!destination || f.value === destination))
        .map((f) => f.topic),
    ),
  ]
}

function matchesDate(value: string, day: string) {
  return value === day || value.replace(/^\d{4}-0?(\d+)-0?(\d+)$/, '$1월 $2일') === day
}

// 이전 답변은 신뢰하지 않는다. 목록의 순번을 사용자가 직접 지정한 경우에만
// 형식이 제한된 열차 식별자를 가져온다. 요금, 시간, 좌석은 다시 조회해야 한다.
function selectedTrain(text: string, previous: Query['previous']) {
  if (previous?.plan.intent !== 'train') return
  const ordinal = text.match(/(첫|두|세|[1-9])\s*번(?:째)?/)?.[1]
  if (!ordinal) return
  const index = ordinal === '첫' ? 1 : (numberWords[ordinal] ?? Number(ordinal))
  const trains = previous.answer.match(/(?:KTX(?:[- ](?:산천|이음|청룡))?|SRT)\s*\d{1,4}(?!\d)/gi)
  return trains?.[index - 1]
}

export function planQuery(input: Query): Plan {
  const text = input.text.trim().normalize('NFC')
  const active = currentFacts(input.facts)
  const previous = input.previous
  const date = tripDate(text, input.now)
  const request =
    previous && previous.plan.clarification?.includes('출발일') && date
      ? `${previous.text}\n${text}`
      : text
  const { origin, destination } = itinerary(request)
  const count = people(request)
  const previousTopic =
    previous &&
    [...previous.plan.remember, ...previous.plan.recall].find(
      (f) => f.topic !== profile && f.topic !== notes,
    )?.topic
  const lastTrip =
    previousTopic ??
    active
      .filter((f) => f.threadId === input.threadId && f.topic !== profile && f.topic !== notes)
      .sort((a, b) => b.created - a.created)[0]?.topic
  const correction = Boolean(
    (count || date) &&
    (change.test(text) ||
      /^(아[, ]*)?(?:총\s*)?(?:\d+|[한두세네]|다섯|여섯|일곱|여덟|아홉|열)\s*명(?:이야|이에요|입니다|으로|[.! ]*$)/.test(
        text,
      )),
  )
  const trip =
    travel.test(request) ||
    Boolean(origin && destination) ||
    Boolean(
      destination &&
      (count || date) &&
      /(?:에|로|\s)\s*(?:가[.요자]|갈|떠나|가는|출발|가$)/.test(request),
    )
  const remember: Fact[] = []
  function record(topic: string, key: string, value?: string) {
    if (!value) return
    const prior = active.find((f) => f.topic === topic && f.key === key)
    if (value === prior?.value) return
    remember.push({
      id: `${input.id}:${key}`,
      sourceId: input.id,
      threadId: input.threadId,
      topic,
      key,
      value,
      created: input.now,
      ...(prior?.excluded ? { excluded: true } : {}),
    })
  }
  const saved = namedFact(text)
  if (saved && !/기억하지|저장하지/.test(text)) {
    record(notes, saved.key, saved.value)
    const [provider, alternatives, reason] = routes.memory
    const recall = remember.length
      ? []
      : active.filter((f) => f.topic === notes && f.key === saved.key && !f.excluded)
    return { intent: 'memory', provider, alternatives, reason, remember, recall, prompt: '' }
  }
  if (!/기억하지|저장하지|좋아하지\s*않|선호하지\s*않/.test(text)) {
    for (const [key, pattern] of personalFields) record(profile, key, pattern.exec(text)?.[1]?.trim())
  }
  const intent = intentFor(
    request.normalize('NFKC'),
    previous?.plan.intent,
    trip,
    correction || remember.length > 0,
  )
  const [provider, alternatives, reason] = routes[intent]
  const plan: Plan = {
    intent,
    provider,
    alternatives: [...alternatives],
    reason,
    remember,
    recall: [],
    prompt: request,
  }
  function clarify(message: string): Plan {
    return { ...plan, remember: [], recall: [], prompt: '', clarification: message }
  }
  if (intent === 'action')
    return clarify('예약이나 결제 등 외부 작업은 실행하지 않았어요. 필요한 정보를 먼저 조회해 주세요.')
  if (intent === 'phone')
    return clarify(
      '직접 전화를 걸 수는 없어요. 매장 이름과 원하는 날짜, 시각을 알려주면 문의할 문구를 준비할 수 있어요.',
    )

  const useTrip =
    trip ||
    intent === 'train' ||
    (intent === 'memory' && (correction || /여행|인원|몇\s*명/.test(request))) ||
    (intent === 'travel' && follow.test(text))
  let topic: string | undefined
  if (useTrip) {
    const candidates = candidateTopics(active, destination)
    const byDate =
      date && !change.test(text)
        ? candidates.filter((t) =>
            active.some(
              (f) =>
                f.topic === t &&
                f.key === '출발일' &&
                !f.excluded &&
                (matchesDate(f.value, date) || matchesDate(date, f.value)),
            ),
          )
        : candidates
    const choices =
      byDate.length || !date
        ? byDate
        : candidates.filter((t) => !active.some((f) => f.topic === t && f.key === '출발일'))
    if (lastTrip && choices.includes(lastTrip) && (!destination || choices.length === 1))
      topic = lastTrip
    else if (choices.length === 1 && (destination || correction || follow.test(request)))
      topic = choices[0]
    else if (choices.length > 1 && (destination || correction || follow.test(request))) {
      return clarify(`${destination ?? ''} 여행이 여러 건이에요. 어떤 출발일의 여행을 찾으세요?`.trim())
    }
    if (!topic && destination) {
      topic = `${destination} 여행`
      let serial = 1
      while (active.some((f) => f.topic === topic)) topic = `${destination} 여행 ${++serial}`
    }
    if (topic && !/기억하지|저장하지/.test(text)) {
      const prior = active.find((f) => f.topic === topic && f.key === '출발일')
      record(topic, '출발지', origin)
      record(topic, '도착지', destination)
      if (date && (!prior || !matchesDate(prior.value, date))) record(topic, '출발일', date)
      record(topic, '인원', count)
    }
  }
  const needed = new Set<string>()
  if (intent === 'train' || intent === 'memory') {
    if (!origin) needed.add('출발지')
    if (!destination) needed.add('도착지')
    if (!count) needed.add('인원')
    if (!date || !date.includes('-')) needed.add('출발일')
  } else if (intent === 'travel') {
    if (!destination) needed.add('도착지')
    if (!date && /날씨|그날|일정|휴무/.test(text)) needed.add('출발일')
    if (!count && /숙소|호텔|인원|예산/.test(text)) needed.add('인원')
  }
  plan.recall = active.filter((f) => {
    if (f.excluded || remember.some((r) => r.topic === f.topic && r.key === f.key)) return false
    if (f.topic === notes) return mentions(text, f.key)
    if (f.topic !== profile) return topic === f.topic && needed.has(f.key)
    return personalFields.some(([key, , relevant]) => f.key === key && relevant.test(text))
  })
  // Bound recall even when a long query names many user notes.
  plan.recall = plan.recall.slice(-12)
  const departure = plan.recall.find((f) => f.key === '출발일')?.value ?? date
  if (intent === 'train' && departure?.includes('월')) {
    return clarify('출발일의 연도와 월, 일을 모두 알려주세요.')
  }
  const context = plan.recall.map((f) => `${f.key} ${f.value}`)
  const selection = intent === 'train' && selectedTrain(text, previous)
  if (selection) context.push(`다시 조회할 열차 ${selection}`)
  if (context.length) plan.prompt = `참고할 조건: ${context.join(', ')}\n질문: ${request}`
  return plan
}
