import type { Intent, Provider } from './types.ts'

// 2026-12-16, 10 questions per field. Unrounded totals, out of 600.
// A batch result is an initial estimate, not an availability guarantee.
export const benchmark = {
  travel: { label: '여행', eeum: 590, talktalk: 520, adot: 510 },
  transport: { label: '교통', eeum: 480, talktalk: 600, adot: 495 },
  job: { label: '취업', eeum: 520, talktalk: 435, adot: 480 },
  writing: { label: '글쓰기', eeum: 485, talktalk: 550, adot: 525 },
  summary: { label: '문서 요약', eeum: 555, talktalk: 485, adot: 490 },
  translation: { label: '번역', eeum: 480, talktalk: 525, adot: 485 },
  math: { label: '생활 계산', eeum: 600, talktalk: 560, adot: 600 },
  benefit: { label: '공공서비스', eeum: 570, talktalk: 555, adot: 465 },
  coding: { label: '코딩', eeum: 510, talktalk: 580, adot: 470 },
  schedule: { label: '일정 관리', eeum: 445, talktalk: 540, adot: 400 },
} as const
export type Field = keyof typeof benchmark
export const fields = Object.keys(benchmark) as Field[]

export function fieldOf(intent: Intent): Field | undefined {
  if (intent === 'train') return 'transport'
  return Object.hasOwn(benchmark, intent) ? (intent as Field) : undefined
}

export type Route = [Provider, Provider[], string]
export function seededRoute(field: Field, reason: string, eligible?: Provider[]): Route {
  // Stable tie on arithmetic goes to Adot. A grade never expands eligibility.
  const candidates: Provider[] = eligible ? [...eligible] : ['adot', 'eeum', 'talktalk']
  const [first, ...rest] = candidates.sort((a, b) => benchmark[field][b] - benchmark[field][a])
  return [first, rest, reason]
}
