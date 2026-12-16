import { assess, personalize, type Assessment, type RecordedAnswer } from './performance.ts'
import { currentFacts, generalTopic, itinerary, planQuery } from './intelligence.ts'
import type { Fact, GatewayResult, Plan, Provider } from './types.ts'

export const names: Record<Provider, string> = {
  adot: '에이닷올',
  eeum: '이음큐브',
  talktalk: '톡톡박사',
}
export const providers: Provider[] = ['adot', 'eeum', 'talktalk']
export type Mode = 'demo' | 'local' | 'gateway'
export type Turn = {
  id: string
  threadId: string
  created: number
  text: string
  plan: Plan
  mode: Mode
  answer: string
  status: 'pending' | 'done' | 'failed' | 'stopped'
  attempts: Provider[]
  internal?: boolean
  preparedOnly?: boolean
  routing?: 'dsh'
  assessment?: Assessment
  recorded?: RecordedAnswer
  outages?: Provider[]
}
export type Connection = { local: boolean; providers: Provider[] }
export const latest = (items: Turn[]) => currentFacts(items.flatMap((t) => t.plan.remember))
export const title = (text: string) => (text.length > 36 ? text.slice(0, 35) + '…' : text)
export function prepare(
  items: Turn[],
  threadId: string,
  text: string,
  mode: Mode,
  now = Date.now(),
  id: string = crypto.randomUUID(),
): Turn {
  const previous = items.findLast((t) => t.threadId === threadId && t.status === 'done')
  const base = planQuery({ id, threadId, text, now, facts: latest(items), previous })
  if (base.intent === 'general') base.topic = generalTopic(text, previous)
  const plan = personalize(base, items, undefined, id)
  if (
    !plan.clarification &&
    previous &&
    !previous.internal &&
    (/^(?:이걸|이를|그걸|그거|(?:방금|이전)\s*(?:내용|글|답|거))/.test(text) ||
      /^(?:(?:좀\s*)?더\s*)?(?:짧게|길게|영어로|일본어로|중국어로|한국어로|한 줄로|다시)\s*(?:번역|요약|바꿔|옮겨|써|정리|말해)?\s*(?:해)?\s*(?:줘|주세요)?[.!?]*$/.test(
        text,
      )) &&
    ['general', 'writing', 'translation', 'summary'].includes(plan.intent) &&
    !plan.recall.length &&
    !previous.plan.recall.length &&
    !previous.plan.remember.length
  ) {
    plan.prompt = '직전 답변:\n' + previous.answer.slice(0, 1600) + '\n현재 요청: ' + text
  }
  return { id, threadId, text, created: now, mode, plan, answer: '', status: 'pending', attempts: [] }
}
export function localReply(turn: Turn) {
  const { plan } = turn
  if (plan.clarification) return plan.clarification
  if (plan.intent !== 'memory') return ''
  const facts = plan.remember.length ? plan.remember : plan.recall
  if (!facts.length)
    return '관련 기억을 찾지 못했어요. ‘기억해 줘, 프로젝트 이름: 모아’처럼 항목과 내용을 알려 주세요.'
  return (
    (plan.remember.length ? '내 기억에 반영했어요.' : '이전에 알려 주신 내용이에요.') +
    '\n' +
    facts.map((f) => f.topic + ' · ' + f.key + '  ' + f.value).join('\n')
  )
}
// Timetables require a live source. Never ask the local model to invent departures.
function trainConditions(turn: Turn) {
  const facts = [...turn.plan.recall, ...turn.plan.remember]
  const value = (key: string) => facts.find((f) => f.key === key && !f.excluded)?.value
  const { origin, destination } = itinerary(turn.text)
  const route = [
    origin || value('출발지') || '출발지 미정',
    destination || value('도착지') || '도착지 미정',
  ].join(' → ')
  const summary = [value('출발일'), route, value('인원'), turn.text.match(/아침|오전|오후|저녁|밤/)?.[0]]
  const guide = /srt/i.test(turn.text) ? 'SRT 앱' : '코레일톡 등 예매 앱'
  return (
    '실시간 시간표와 잔여석은 조회할 수 없어요. 검색할 조건을 정리했어요.\n\n**' +
    summary.filter(Boolean).join(' · ') +
    '**\n\n' +
    guide +
    '에서 이 조건으로 출발 시각과 좌석을 확인해 주세요.'
  )
}
export function demoAnswer(t: Turn) {
  const { intent, recall, remember } = t.plan
  const conditions = [...recall, ...remember].filter((f) => !f.excluded)
  const facts = conditions.map((f) => f.key + ' ' + f.value).join(' · ')
  const prefix = facts ? facts + '\n\n' : ''
  const busan = (t.text + ' ' + facts).includes('부산')
  const canned = {
    transport: '이용할 교통편과 이동 시간을 비교해 보세요. 연습 모드에서는 운행 정보를 조회하지 않아요.',
    translation:
      '원문과 대상 언어를 확인했어요. 실제 번역은 기기 AI나 연결된 서비스에서 받을 수 있어요.',
    summary: '핵심 내용과 후속 작업을 나눠 요약해 보세요. 지금은 연습 모드예요.',
    coding: '입력과 기대 결과를 짧은 예제로 준비해 보세요. 연습 모드에서는 코드를 실행하지 않아요.',
    math: '생활 계산으로 분류했어요. 연습 모드에서는 업체의 실제 답변을 배정 근거에 직접 기록해 검산할 수 있어요.',
    schedule:
      '일정 관리로 분류했어요. 연습 모드에서는 업체의 실제 답변을 배정 근거에 직접 기록해 검산할 수 있어요.',
    travel: busan
      ? '비 오는 날 부산에서 실내 일정을 짠다면 두 곳을 추천해요.\n\n1. 국립해양박물관에서 바다와 배에 관한 전시를 둘러보세요.\n2. 영화의전당에서 상영작을 골라 느긋하게 영화를 즐겨 보세요.\n\n방문 전 운영일과 상영 시간을 확인해 주세요.'
      : '실내 전시 한 곳과 가까운 식당을 묶고, 날씨가 좋을 때 걸을 수 있는 산책로를 후보로 더해 보세요. 출발지와 날짜를 알려 주시면 여행 조건을 기억할게요.',
    train:
      '이 조건으로 열차를 찾도록 질문을 정리했어요. 연습 모드에서는 실제 시간표와 잔여석을 조회하지 않아요. 코레일에서 해당 구간과 인원을 확인해 주세요.',
    benefit:
      '신청 자격을 살펴볼 때는 거주지, 연령, 모집 기간을 먼저 확인해 보세요. 연습 모드에서는 실제 수급 가능 여부를 판정하지 않아요.',
    writing:
      '회의 일정을 바꾸는 안내 문구 예시예요.\n\n“안녕하세요. 내일 회의를 오후 3시로 옮겨도 괜찮을까요? 어려우시면 편한 시간을 알려 주세요.”',
    job: '면접에서 자신의 역할을 구체적으로 설명할 수 있도록 세 가지 질문을 준비했어요.\n\n1. 최근 해결한 가장 어려운 문제는 무엇이었나요?\n2. 여러 해결책 중 하나를 선택한 기준은 무엇인가요?\n3. 결과를 어떻게 확인했고, 다시 한다면 무엇을 바꾸겠어요?',
    general:
      '이 화면에서는 질문에 맞는 서비스와 기억 전달 방식을 연습할 수 있어요. “내년 1월 16일 서울에서 부산으로 세 명이 여행 가”라고 입력하고 새 대화에서 기차를 찾아보세요.',
    memory: '기억을 확인했어요.',
    phone: '전화를 걸지 않았어요.',
    action: '외부 작업을 실행하지 않았어요.',
  }
  return prefix + canned[intent]
}
export function targets(plan: Plan, allowed: Provider[]) {
  return [plan.provider, ...plan.alternatives].filter((p) => allowed.includes(p)).slice(0, 2)
}
export async function dispatch(
  turn: Turn,
  allowed: Provider[],
  signal: AbortSignal,
  progress: (attempts: Provider[]) => Promise<void>,
  request: (provider: Provider, prompt: string, signal: AbortSignal) => Promise<GatewayResult>,
): Promise<Turn> {
  const internal = localReply(turn)
  if (internal) return { ...turn, internal: true, status: 'done', answer: internal }
  if (turn.mode === 'local' && turn.plan.intent === 'train') {
    return { ...turn, preparedOnly: true, status: 'done', answer: trainConditions(turn) }
  }
  if (turn.mode === 'demo') return { ...turn, status: 'done', answer: demoAnswer(turn) }
  if (turn.mode === 'gateway' && ['phone', 'action'].includes(turn.plan.intent)) {
    return {
      ...turn,
      internal: true,
      status: 'done',
      answer: '통화나 예약·결제 같은 작업은 자동 실행하지 않아요. 이용할 서비스에서 직접 확인해 주세요.',
    }
  }
  const options = turn.mode === 'local' ? [turn.plan.provider] : targets(turn.plan, allowed)
  const attempts: Provider[] = []
  const outages: Provider[] = []
  let answer = '지금 이 질문을 맡을 수 있는 서비스가 연결되지 않았어요.'
  for (const provider of options) {
    signal.throwIfAborted()
    if (turn.mode === 'gateway') attempts.push(provider)
    await progress([...attempts])
    signal.throwIfAborted()
    const result = await request(provider, turn.plan.prompt, signal)
    signal.throwIfAborted()
    if (result.ok)
      return {
        ...turn,
        attempts,
        outages,
        status: 'done',
        answer: result.text,
        assessment: assess(turn, result.text),
      }
    answer = result.error
    if (!result.retryable || turn.mode !== 'gateway') break
    outages.push(provider)
  }
  return { ...turn, attempts, outages, status: 'failed', answer }
}

export function changeSharing(items: Turn[], fact: Fact): Turn[] {
  return items.map((t) => ({
    ...t,
    plan: {
      ...t.plan,
      remember: t.plan.remember.map((f) =>
        f.topic === fact.topic && f.key === fact.key ? { ...f, excluded: !fact.excluded } : f,
      ),
    },
  }))
}
// Remove derivative copies and stale versions, not only the source conversation.
export function erase(items: Turn[], thread: string) {
  const removed = new Set(items.filter((t) => t.threadId === thread).map((t) => t.id))
  const sources = latest(items).filter((f) => removed.has(f.sourceId))
  const topics = new Set(sources.filter((f) => f.key === '도착지').map((f) => f.topic))
  const keys = new Set(sources.map((f) => f.topic + '|' + f.key))
  const stale = (f: Fact) => topics.has(f.topic) || keys.has(f.topic + '|' + f.key)
  const affectedThreads = new Set<string>()
  return items
    .filter((t) => !removed.has(t.id))
    .map((t) => {
      const remember = t.plan.remember.filter((f) => !stale(f))
      const affected =
        remember.length !== t.plan.remember.length ||
        t.plan.recall.some((f) => removed.has(f.sourceId) || stale(f)) ||
        (affectedThreads.has(t.threadId) &&
          (t.plan.prompt.startsWith('직전 답변:') || t.plan.prompt.includes('다시 조회할 열차 ')))
      if (t.status === 'done') {
        if (affected) affectedThreads.add(t.threadId)
        else affectedThreads.delete(t.threadId)
      }
      const plan = { ...t.plan, remember }
      if (!affected) return { ...t, plan }
      return {
        ...t,
        plan: { ...plan, prompt: '', recall: [] },
        answer: '연결된 기억이 삭제되어 관련 답변을 지웠어요.',
        internal: true,
        assessment: undefined,
        recorded: undefined,
        outages: undefined,
      }
    })
}
