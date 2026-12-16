export type Provider = 'adot' | 'eeum' | 'talktalk'
export type Fact = {
  id: string
  key: string
  value: string
  topic: string
  sourceId: string
  threadId: string
  created: number
  excluded?: boolean
}
export type Intent =
  | 'transport'
  | 'summary'
  | 'translation'
  | 'math'
  | 'coding'
  | 'schedule'
  | 'train'
  | 'travel'
  | 'benefit'
  | 'phone'
  | 'writing'
  | 'job'
  | 'general'
  | 'memory'
  | 'action'
export type Plan = {
  intent: Intent
  provider: Provider
  alternatives: Provider[]
  reason: string
  topic?: string
  decision?: string
  remember: Fact[]
  recall: Fact[]
  prompt: string
  clarification?: string
}
export type Query = {
  text: string
  id: string
  threadId: string
  now: number
  facts: Fact[]
  previous?: { text: string; answer: string; plan: Plan }
}
export type GatewayResult = { ok: true; text: string } | { ok: false; error: string; retryable: boolean }
