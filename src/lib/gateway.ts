import { randomUUID } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { GatewayResult, Provider } from './types'

const models: Record<Provider, string> = {
  adot: 'skt/adot-all',
  eeum: 'daum/eeumcube',
  talktalk: 'kakao/talktalk',
}

// Only an operator-provided loopback origin. Pin localhost numerically so DNS
// cannot send the prompt or the operator credential outside this machine.
function origin(): URL | undefined {
  const value = process.env.MOA_PREVIEW_GATEWAY_URL?.trim()
  if (!value || !/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?(?:\/v1)?\/?$/i.test(value))
    return
  try {
    const url = new URL(value)
    if (url.port === '0') return
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1'
    return url
  } catch {
    return
  }
}

export function configuredProviders(): Provider[] {
  if (!origin()) return []
  const enabled = new Set(process.env.MOA_PREVIEW_PROVIDERS?.split(',').map((name) => name.trim()))
  return (Object.keys(models) as Provider[]).filter((name) => enabled.has(name))
}

class GatewayError extends Error {
  readonly retryable: boolean
  constructor(message: string, retryable = false) {
    super(message)
    this.retryable = retryable
  }
}

function statusError(status: number) {
  switch (status) {
    case 401:
    case 403:
      return new GatewayError('로컬 게이트웨이 인증 또는 서비스 이용 권한을 확인해 주세요.')
    case 429:
      return new GatewayError('서비스 이용 한도에 도달했어요.')
    case 502:
    case 503:
      return new GatewayError('선택한 서비스가 일시적으로 응답할 수 없어요.', true)
    case 409:
      return new GatewayError('이전 전송 상태를 확인해 주세요. 자동으로 다시 보내지 않았어요.')
    default:
      return new GatewayError('로컬 게이트웨이가 요청을 처리하지 못했어요.')
  }
}

type Health = { service?: string; status?: string; harnesses?: { mirrorMode?: string } }
type Reply = {
  provider?: string
  session_id?: string
  choices?: Array<{ message?: { content?: unknown } }>
}

// Native Node HTTP avoids provider SDK retries, redirect following and browser
// cookies. No upstream error body, diagnostics or headers reach the client.
function exchange(
  base: URL,
  signal: AbortSignal,
  key: string,
  chat?: {
    provider: Provider
    prompt: string
    sessionId: string
  },
) {
  const target = new URL(chat ? '/v1/chat/completions' : '/v1/health', base)
  const request = target.protocol === 'https:' ? httpsRequest : httpRequest
  const headers: Record<string, string> = { Accept: 'application/json' }
  let payload: string | undefined
  if (chat) {
    if (key) headers.Authorization = `Bearer ${key}`
    headers['Content-Type'] = 'application/json'
    headers['X-Modutomation-Account'] = chat.provider
    headers['X-Modutomation-No-Fallback'] = 'true'
    payload = JSON.stringify({
      model: models[chat.provider],
      provider: { order: [chat.provider], allow_fallbacks: false },
      session_id: chat.sessionId,
      stream: false,
      messages: [{ role: 'user', content: chat.prompt }],
    })
  }

  return new Promise<unknown>((resolve, reject) => {
    const req = request(
      target,
      { method: chat ? 'POST' : 'GET', headers, signal, agent: false },
      (res) => {
        const fail = (error: GatewayError) => {
          reject(error)
          res.destroy()
        }
        res.on('error', reject)
        if (res.statusCode !== 200) return fail(statusError(res.statusCode ?? 0))
        if (
          chat &&
          ((res.headers['x-modu-provider'] ?? chat.provider) !== chat.provider ||
            (res.headers['x-modutomation-account'] ?? chat.provider) !== chat.provider ||
            (res.headers['x-modu-session-id'] ?? chat.sessionId) !== chat.sessionId ||
            (res.headers['x-modu-fallback-used'] ?? 'false') !== 'false' ||
            res.headers['x-modu-harness-synced'])
        )
          return fail(new GatewayError('선택한 서비스 또는 기록 설정과 다른 응답을 차단했어요.'))

        const chunks: Buffer[] = []
        let length = 0
        res.on('data', (chunk: Buffer) => {
          length += chunk.length
          if (length > 1_048_576)
            return fail(new GatewayError('게이트웨이 응답 크기가 한도를 넘었어요.'))
          chunks.push(chunk)
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
          } catch {
            reject(new GatewayError('게이트웨이 응답 형식을 확인할 수 없어요.'))
          }
        })
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

export async function gateway(
  provider: Provider,
  prompt: string,
  signal?: AbortSignal,
): Promise<GatewayResult> {
  const base = origin()
  if (!base || !configuredProviders().includes(provider)) {
    return { ok: false, error: '연결이 허용된 로컬 서비스가 아니에요.', retryable: false }
  }
  if (!prompt.trim()) return { ok: false, error: '질문을 입력해 주세요.', retryable: false }
  const key = process.env.MOA_PREVIEW_GATEWAY_KEY?.trim() ?? ''
  const deadline = AbortSignal.timeout(45_000)
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline
  try {
    stop.throwIfAborted()
    // This read-only local check does not probe the providers. Refuse default
    // harness mirroring before any question leaves the app.
    const health = (await exchange(base, stop, key)) as Health | null
    // `moa` is the public name of a loopback gateway you run yourself.
    // `modutomation` is the earlier id and is still accepted. Neither name
    // is a product, host, or account.
    const service = health?.service
    if (
      (service !== 'moa' && service !== 'modutomation') ||
      health?.status !== 'ok' ||
      health?.harnesses?.mirrorMode !== 'off'
    ) {
      throw new GatewayError('로컬 게이트웨이의 하네스 기록이 꺼져 있는지 확인해 주세요.')
    }
    stop.throwIfAborted()
    // A new upstream session prevents implicit continuation. The gateway may
    // still retain the individual exchange in its own local database.
    const sessionId = randomUUID()
    const data = (await exchange(base, stop, key, { provider, prompt, sessionId })) as Reply | null
    if (
      data?.provider !== provider ||
      (data.session_id !== undefined && data.session_id !== sessionId)
    ) {
      throw new GatewayError('선택한 서비스의 응답인지 확인할 수 없어요.')
    }
    const text = data.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim() || (key && text.includes(key))) {
      throw new GatewayError('표시할 수 있는 답변을 받지 못했어요.')
    }
    return { ok: true, text }
  } catch (error) {
    if (stop.aborted) {
      const timeout = stop.reason?.name === 'TimeoutError'
      return {
        ok: false,
        error: timeout ? '게이트웨이 응답 시간이 초과됐어요.' : '전송을 중지했어요.',
        retryable: false,
      }
    }
    if (error instanceof GatewayError)
      return { ok: false, error: error.message, retryable: error.retryable }
    return { ok: false, error: '로컬 게이트웨이와의 연결을 확인해 주세요.', retryable: false }
  }
}
