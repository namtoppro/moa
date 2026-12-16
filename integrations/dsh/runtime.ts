// Node-only host. The application classifies text before invoking this module.
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import ToolsService, { type ToolBatchInput, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { routes } from '../../src/lib/intelligence.ts'
import type { Intent, Plan, Provider } from '../../src/lib/types.ts'

type Assignment = Pick<Plan, 'provider' | 'alternatives'>
type CallId = ToolBatchInput['calls'][number]['id']
const providerSchema = {
  type: 'string' as const,
  enum: ['adot', 'eeum', 'talktalk'] satisfies Provider[],
}

function isIntent(value: unknown): value is Intent {
  return typeof value === 'string' && Object.hasOwn(routes, value)
}

const dispatch: ToolDefinition = {
  name: 'modu_dispatch',
  description: '요청 유형에 따라 담당 서비스와 대체 서비스 순서를 정합니다.',
  parameters: {
    type: 'object',
    properties: { intent: { type: 'string', enum: Object.keys(routes) } },
    required: ['intent'],
    additionalProperties: false,
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        provider: providerSchema,
        alternatives: { type: 'array', items: providerSchema },
      },
      required: ['provider', 'alternatives'],
      additionalProperties: false,
    },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  },
  async execute(args, exec) {
    exec.signal.throwIfAborted()
    if (
      !args ||
      typeof args !== 'object' ||
      Object.keys(args).length !== 1 ||
      !('intent' in args) ||
      !isIntent(args.intent)
    ) {
      throw new TypeError('요청 유형 한 개만 허용합니다.')
    }
    const [provider, alternatives] = routes[args.intent]
    return { provider, alternatives: [...alternatives] } satisfies Assignment
  },
}

/** A local assignment only. The caller enforces consent and availability. */
export async function routeWithDsh(intent: Intent): Promise<Assignment> {
  if (!isIntent(intent)) throw new TypeError('알 수 없는 요청 유형입니다.')
  const ctx = new Context()
  try {
    // ToolsService publishes tool declarations here. This host assembles no
    // model prompts and has no agent, persistent session, or provider client.
    ctx.provide('systemPrompt', { tools: () => () => undefined })
    await ctx.plugin(ToolsService)
    ctx.tools.setRoot(new NativeToolRegistry())
    ctx.tools.register(dispatch)
    const id = randomUUID() as CallId
    const batch = await ctx.tools.execute({
      calls: [{ type: 'tool-call', name: dispatch.name, id, arguments: JSON.stringify({ intent }) }],
      signal: new AbortController().signal,
    })
    const call = batch.results[0]
    if (!call || call.callId !== id || call.result.isError) {
      throw new Error('DSH가 담당 서비스를 배정하지 못했습니다.')
    }
    // DSH validates canonical values against dispatch.output.schema and freezes them.
    const { provider, alternatives } = call.result.value as Assignment
    return { provider, alternatives: [...alternatives] }
  } finally {
    await ctx.fiber.dispose()
  }
}
