import 'server-only'
export { configuredProviders, gateway } from '../gateway'
export { routeWithDsh } from '../../../integrations/dsh/runtime'

const LOCAL = 'http://127.0.0.1:11434/api'
const model = 'qwen3:8b'

export async function hasLocal() {
  if (process.env.MOA_PREVIEW_LOCAL_AI !== 'on') return false
  try {
    const response = await fetch(LOCAL + '/tags', {
      signal: AbortSignal.timeout(1000),
      redirect: 'error',
      cache: 'no-store',
    })
    return response.ok && (await response.json()).models.some((m: { name: string }) => m.name === model)
  } catch {
    return false
  }
}

export async function localAnswer(prompt: string, signal: AbortSignal) {
  const response = await fetch(LOCAL + '/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(75_000)]),
    redirect: 'error',
    cache: 'no-store',
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      options: { num_predict: 640, temperature: 0.35 },
      messages: [
        {
          role: 'system',
          content:
            '너는 모아의 로컬 AI야. 한국어로 정중하고 간결하게 답해. 첫 문장에 결론을 쓰고 8줄 이내로 정리해. 외부 인터넷, 시간표, 실시간 정보, 통화나 예약 서비스에 연결되지 않았어. 실제 조회나 예약, 발신, 전송을 한 것처럼 꾸미거나 가짜 링크와 시각·운임을 쓰지 마. 조건에 맞는지 확인하고, 불확실한 정보는 확인이 필요하다고 말해. 비 오는 날에는 실내 시설 위주로 추천하고 바닷가 물놀이처럼 날씨의 영향을 받는 활동은 피해야 해. 예약 제한이나 요금은 추측하지 마.',
        },
        { role: 'user', content: prompt },
      ],
    }),
  })
  const text = response.ok && (await response.json()).message?.content
  if (typeof text !== 'string' || !text.trim()) throw new Error('empty-response')
  return text.trim()
}
