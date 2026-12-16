import { currentFacts, planQuery } from '../../src/lib/intelligence.ts'
import type { Fact, Query } from '../../src/lib/types.ts'

// DeepSeek Harness raw ToolDefinition. No import of the full agent runtime.
export const name = 'modu-router'
export const inject = ['tools']

const maxQuestion = 4000
const maxHistory = 8

function message(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > maxQuestion) {
    throw new TypeError('각 발화는 1~4000자의 문자열이어야 합니다.')
  }
  return raw.trim()
}

function parseInput(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'text' && key !== 'history')
  ) {
    throw new TypeError('text와 선택 항목 history만 허용합니다.')
  }
  const args = value as Record<string, unknown>
  const history = args.history === undefined ? [] : args.history
  if (!Array.isArray(history) || history.length > maxHistory) {
    throw new TypeError('history에는 이전 발화 8개까지 입력할 수 있습니다.')
  }
  return { text: message(args.text), history: history.map(message) }
}

const routeTool = {
  name: 'modu_route',
  description:
    '한국어 요청을 처리할 AI 한 곳을 로컬에서 추천합니다. history에는 필요할 때 이전 사용자 발화만 시간순으로 넣으세요. 업체에 요청을 보내거나 행동을 실행하지 않습니다.',
  parameters: {
    type: 'object',
    properties: {
      text: { type: 'string', description: '현재 질문', minLength: 1, maxLength: maxQuestion },
      history: {
        type: 'array',
        maxItems: maxHistory,
        items: { type: 'string', minLength: 1, maxLength: maxQuestion },
      },
    },
    required: ['text'],
    additionalProperties: false,
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        intent: { type: 'string' },
        provider: { type: 'string' },
        status: { type: 'string' },
        contextCount: { type: 'integer' },
      },
      additionalProperties: false,
      required: ['intent', 'provider', 'status', 'contextCount'],
    },
    render(_args: unknown, value: unknown) {
      return [{ type: 'text' as const, text: JSON.stringify(value) }]
    },
  },
  async execute(args: unknown, exec: { signal: AbortSignal }) {
    exec.signal.throwIfAborted()
    const { text, history } = parseInput(args)
    const now = Date.now()
    let facts: Fact[] = []
    let previous: Query['previous']
    // Reconstruct only this invocation's supplied context. Never share state
    // between tool calls, even when the host serves several conversations.
    for (const [index, input] of history.entries()) {
      const plan = planQuery({
        text: input,
        id: 'history-' + index,
        threadId: 'dsh',
        now: now - history.length + index,
        facts,
        previous,
      })
      facts = currentFacts([...facts, ...plan.remember])
      previous = { text: input, answer: '', plan }
    }
    const plan = planQuery({ text, id: 'current', threadId: 'dsh', now, facts, previous })
    const status =
      plan.intent === 'phone' || plan.intent === 'action'
        ? 'unsupported'
        : plan.clarification
          ? 'clarify'
          : plan.intent === 'memory'
            ? 'local'
            : 'suggestion'
    // Never echo the prompt, personal facts or conversation IDs to the host.
    return {
      intent: plan.intent,
      provider: status === 'suggestion' ? plan.provider : '',
      status,
      contextCount: plan.recall.length,
    }
  },
}

export function apply(ctx: { tools: { register(tool: typeof routeTool): unknown } }) {
  ctx.tools.register(routeTool)
}
