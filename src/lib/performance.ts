import { generalTopic, routes } from './intelligence.ts'
import { benchmark, fieldOf } from './benchmark.ts'
import { checkMath } from './check-math.ts'
import { checkTime } from './check-time.ts'
import type { Turn } from './chat.ts'
import type { Intent, Plan, Provider } from './types.ts'

export type Rating = 0 | 30 | 60
export type Check = { status: 'match' | 'mismatch'; expected: string; detail: string }
export type Assessment = { rating?: Rating; check?: Check }
export type RecordedAnswer = Assessment & { answer: string }

export function verifyAnswer(question: string, answer: string, intent: Intent): Check | undefined {
  if (!question.trim() || !answer.trim() || question.length > 4000 || answer.length > 8000) return
  // A translation, a code example or quoted text can contain numbers without asking for a calculation.
  if (!['schedule', 'math', 'general', 'transport', 'travel'].includes(intent)) return
  return checkTime(question, answer) ?? checkMath(question, answer)
}

export function assess(turn: Turn, answer: string): Assessment {
  return { check: verifyAnswer(turn.text, answer, turn.plan.intent) }
}

export function points(review?: Assessment): Rating | undefined {
  if (review?.rating === 0 || review?.rating === 30 || review?.rating === 60) return review.rating
  if (review?.check?.status === 'match') return 60
  if (review?.check?.status === 'mismatch') return 0
}

export function eligible(t: Turn) {
  return (
    !t.internal &&
    !t.plan.clarification &&
    t.status === 'done' &&
    !['memory', 'phone', 'action'].includes(t.plan.intent)
  )
}

// Called inside the same optimistic IndexedDB transaction as any other chat edit.
// No side table: changing a vote replaces it and deleting a thread removes its influence.
export function rateAnswer(t: Turn, rating: Rating, recorded = false): Turn {
  if (!eligible(t) || ![0, 30, 60].includes(rating)) return t
  const old = recorded ? t.recorded : t.assessment
  if (!old || (!recorded && (t.mode === 'demo' || t.preparedOnly))) return t
  const next = old.rating === rating ? undefined : rating
  if (recorded && t.recorded) return { ...t, recorded: { ...t.recorded, rating: next } }
  return { ...t, assessment: { ...old, rating: next } }
}

export function recordAnswer(t: Turn, text: string): Turn {
  if (!eligible(t) || t.mode === 'gateway' || !t.plan.prompt || text.length > 8000) return t
  const answer = text.trim()
  if (answer === t.recorded?.answer) return t
  return { ...t, recorded: answer ? { answer, ...assess(t, answer) } : undefined }
}

type Stat = { total: number; graded: number; answers: number; delivered: number; outages: number }
function empty(): Stat {
  return { total: 0, graded: 0, answers: 0, delivered: 0, outages: 0 }
}
export function scorecard(items: Turn[], intent: Intent, topic?: string) {
  const field = fieldOf(intent)
  const same = (other: Intent) => (field ? fieldOf(other) === field : other === intent)
  const stats = { eeum: empty(), talktalk: empty(), adot: empty(), local: empty() }
  function add(row: Stat, review: Assessment) {
    row.answers++
    const score = points(review)
    if (score !== undefined) {
      row.graded++
      row.total += score
    }
  }
  for (const t of items) {
    if (!same(t.plan.intent) || t.internal || t.status === 'stopped') continue
    if (intent === 'general' && topic && (t.plan.topic ?? generalTopic(t.text)) !== topic) continue
    if (t.mode === 'gateway' && (t.status === 'failed' || t.status === 'done')) {
      for (const p of t.outages ?? []) stats[p].outages++
    }
    if (!eligible(t)) continue
    if (t.mode === 'gateway') {
      const served = t.attempts.at(-1)
      if (served && t.assessment) {
        stats[served].delivered++
        add(stats[served], t.assessment)
      }
    } else {
      if (t.mode === 'local' && !t.preparedOnly && t.assessment) add(stats.local, t.assessment)
      if (t.recorded?.answer) add(stats[t.plan.provider], t.recorded)
    }
  }
  function provider(p: Provider) {
    const stat = stats[p]
    // No benchmark for general conversation. Separate each everyday topic, with a neutral prior.
    const base = field ? benchmark[field][p] / 10 : 30
    const quality = (base * 10 + stat.total) / (10 + stat.graded)
    // Only explicit retryable service outages affect reachability. Never infer poor
    // quality from a cancellation, an authentication error or a missing rating.
    const delivery = (10 + stat.delivered) / (10 + stat.delivered + stat.outages)
    return { ...stat, base, quality, rank: quality * delivery }
  }
  return {
    label: field ? benchmark[field].label : (topic ?? '일반 질문'),
    field,
    provider,
    local: stats.local,
  }
}

// Use one draw per turn. Reopening a confirmation must not change its destination.
function draw(seed: string) {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619)
  return (hash >>> 0) / 4294967296
}

export function personalize(plan: Plan, items: Turn[], allowed?: Provider[], seed = ''): Plan {
  if (plan.clarification || ['memory', 'phone', 'action'].includes(plan.intent)) return plan
  const table = scorecard(items, plan.intent, plan.topic)
  const overall = plan.intent === 'general' ? scorecard(items, 'general') : table
  const order = [plan.provider, ...plan.alternatives]
  const ok = (p: Provider) => !allowed || allowed.includes(p)
  const stats = table.provider
  const baseOrder = [routes[plan.intent][0], ...routes[plan.intent][1]]
  const offset = plan.intent === 'general' && seed ? Math.floor(draw(seed) * baseOrder.length) : 0
  const fallback = (p: Provider) => (baseOrder.indexOf(p) + offset) % baseOrder.length
  order.sort(
    (a, b) =>
      Number(ok(b)) - Number(ok(a)) ||
      stats(b).rank - stats(a).rank ||
      stats(a).graded - stats(b).graded ||
      stats(a).answers - stats(b).answers ||
      overall.provider(a).answers - overall.provider(b).answers ||
      fallback(a) - fallback(b),
  )
  const eligible = order.filter(ok)
  const leading = stats(order[0])
  const tied = eligible.filter((p) => stats(p).rank === leading.rank)
  let reason = '배정 점수가 가장 높아요'
  if (eligible.length === 1) reason = '이 질문을 맡을 수 있는 유일한 연결이에요'
  else if (tied.length > 1) {
    reason = tied.some((p) => stats(p).graded > leading.graded)
      ? '동점이라 평가가 적은 곳을 골랐어요'
      : tied.some(
            (p) =>
              stats(p).answers > leading.answers ||
              overall.provider(p).answers > overall.provider(order[0]).answers,
          )
        ? '동점이라 답변 기록이 적은 곳을 골랐어요'
        : '동점인 후보 중 한 곳을 골랐어요'
  } else if (seed && leading.graded > 0) {
    // Permit occasional comparisons only among close, less-sampled alternatives.
    // No extra call, and never explore an unavailable provider or a restricted rail query.
    const next = eligible
      .slice(1)
      .filter((p) => leading.rank - stats(p).rank <= 3 && stats(p).graded < leading.graded)
    if (next.length && plan.intent !== 'train') {
      const probability = Math.min(0.12, 0.12 / (1 + (leading.rank - stats(next[0]).rank)))
      if (draw('compare:' + seed) < probability) {
        const other = next[Math.floor(draw('pick:' + seed) * next.length)]
        order.splice(order.indexOf(other), 1)
        order.unshift(other)
        reason = '점수 차가 작아 평가가 적은 후보를 비교해요'
      }
    }
  }
  const chosen = stats(order[0])
  const decision =
    table.label + ' · ' + chosen.rank.toFixed(1) + '점 · 평가 ' + chosen.graded + '건. ' + reason + '.'
  return { ...plan, provider: order[0], alternatives: order.slice(1), decision }
}
