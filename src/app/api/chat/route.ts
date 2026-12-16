import { randomBytes } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { configuredProviders, gateway, hasLocal, localAnswer, routeWithDsh } from '../../../lib/ai'
import { routes } from '../../../lib/intelligence'
import type { Intent, Provider } from '../../../lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const sessions = new Map<string, number>()
let active = 0,
  day = '',
  daily = 0
const result = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  })

function localRequest(req: NextRequest) {
  const host = req.headers.get('host') || ''
  const origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  return (
    /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(host) &&
    (!site || site === 'same-origin') &&
    (req.method === 'GET' ? !origin || origin === 'http://' + host : origin === 'http://' + host)
  )
}

export async function GET(req: NextRequest) {
  if (!localRequest(req) || req.headers.get('x-moa') !== '1') return result({}, 403)
  const now = Date.now()
  for (const [id, expiry] of sessions) if (expiry < now || sessions.size >= 128) sessions.delete(id)
  const previous = req.cookies.get('moa-preview-local')?.value
  const id = previous && sessions.has(previous) ? previous : randomBytes(24).toString('hex')
  sessions.set(id, now + 12 * 3600_000)
  const response = result({ providers: configuredProviders(), local: await hasLocal() })
  response.cookies.set('moa-preview-local', id, {
    httpOnly: true,
    path: '/api/chat',
    sameSite: 'strict',
    maxAge: 43200,
  })
  return response
}

export async function POST(req: NextRequest) {
  const error = (message: string, status = 400) =>
    result({ ok: false, error: message, retryable: false }, status)
  if (
    !localRequest(req) ||
    req.headers.get('x-moa') !== '1' ||
    (sessions.get(req.cookies.get('moa-preview-local')?.value || '') ?? 0) <= Date.now()
  ) {
    return error('로컬 연결을 새로고침해 주세요.', 403)
  }
  const size = Number(req.headers.get('content-length') || Infinity)
  if (size > 32000 || !req.headers.get('content-type')?.startsWith('application/json'))
    return error('요청 형식을 확인해 주세요.')
  const data = await req.json().catch(() => null)
  const { prompt, provider, mode, intent } = data || {}
  if (mode === 'route') {
    if (
      typeof intent !== 'string' ||
      !Object.hasOwn(routes, intent) ||
      Object.keys(data).length !== 2 ||
      ['memory', 'phone', 'action'].includes(intent)
    )
      return error('처리할 수 없는 분류예요.')
    try {
      const choice = await routeWithDsh(intent as Intent)
      return result({ engine: 'dsh', provider: choice.provider, alternatives: choice.alternatives })
    } catch {
      return error('배정 모듈을 사용할 수 없어요.', 503)
    }
  }
  if (
    typeof prompt !== 'string' ||
    prompt.length > 6000 ||
    !prompt.trim() ||
    !['adot', 'eeum', 'talktalk'].includes(provider) ||
    !['local', 'gateway'].includes(mode)
  )
    return error('잘못된 요청이에요.')
  if (mode === 'gateway' && !configuredProviders().includes(provider))
    return error('현재 연결할 수 없는 서비스예요.', 403)
  if (mode === 'local' && !(await hasLocal()))
    return error('로컬 AI가 꺼져 있어요. 연결 설정을 확인해 주세요.', 503)
  const today = new Date().toISOString().slice(0, 10)
  if (day !== today) {
    day = today
    daily = 0
  }
  if (active >= 2 || daily >= 200)
    return error('로컬 실행 한도에 도달했어요. 잠시 후 다시 시도해 주세요.', 429)
  daily++
  active++
  try {
    if (mode === 'gateway') return result(await gateway(provider as Provider, prompt, req.signal))
    return result({ ok: true, text: await localAnswer(prompt, req.signal) })
  } catch {
    return error('로컬 연결이 끊겼거나 응답 시간이 지났어요.', 502)
  } finally {
    active--
  }
}
