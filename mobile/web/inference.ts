import { Wllama } from '@wllama/wllama'
import type { GatewayResult } from '../../src/lib/types'

let active: Promise<Wllama> | undefined
async function initialize() {
  const response = await fetch(new URL('./qwen.gguf', document.baseURI), { cache: 'no-store' })
  if (!response.ok) throw new Error('missing-model')
  const gguf = await response.blob()
  if (gguf.size !== 396705472) throw new Error('incomplete-model')
  const model = new Wllama(
    { default: new URL('./wllama.wasm', document.baseURI).href },
    { suppressNativeLog: true },
  )
  try {
    await model.loadModel([gguf], {
      n_ctx: 2048,
      n_threads: 1,
      n_gpu_layers: 0,
      n_parallel: 1,
      n_batch: 128,
      n_ubatch: 128,
      reasoning: false,
      warmup: false,
    })
    return model
  } catch (error) {
    await model.exit().catch(() => {})
    throw error
  }
}

const rules =
  '너는 모아야. 한국어로 짧고 정확하게 대답해. 앞에서 받은 조건을 지켜. 인터넷과 실시간 조회, 예약, 전화는 할 수 없어. 모르면 확인이 필요하다고 말해.'
export async function answer(
  prompt: string,
  signal: AbortSignal,
  progress: (partial: string) => void,
): Promise<GatewayResult> {
  const failure = (error: string): GatewayResult => ({ ok: false, error, retryable: false })
  if (prompt.length > 1600)
    return failure('기기 내 모델은 짧은 질문에 적합해요. 첨부한 기억까지 1,600자 이내로 줄여 주세요.')
  try {
    signal.throwIfAborted()
    let text = ''
    if (window.MoaAndroid) {
      if (window.MoaAndroid.hasLocalModel?.() !== true)
        return failure('이 빌드에는 기기 AI 모델이 없어요. 연습 모드로 바꿔 주세요.')
      active ??= initialize().catch((e) => {
        active = undefined
        throw e
      })
      const model = await active
      signal.throwIfAborted()
      const stream = await model.createChatCompletion({
        stream: true,
        messages: [
          { role: 'system', content: rules },
          { role: 'user', content: prompt + ' /no_think' },
        ],
        temperature: 0.25,
        max_tokens: 160,
        top_p: 0.9,
        chat_template_kwargs: { enable_thinking: false },
        abortSignal: signal,
      })
      for await (const chunk of stream) {
        signal.throwIfAborted()
        const delta = chunk.choices[0]?.delta?.content
        if (!delta) continue
        text += delta
        progress(text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').trim())
      }
    } else {
      const native = window.webkit?.messageHandlers?.moaAi
      if (!native) return failure('이 기기의 자체 모델이 준비되지 않았어요.')
      text = await native.postMessage(prompt)
    }
    signal.throwIfAborted()
    text = text.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').trim()
    return text
      ? { ok: true, text }
      : failure('기기 내 모델의 응답이 비었어요. 질문을 짧게 바꿔 보세요.')
  } catch {
    signal.throwIfAborted()
    return failure('기기에서 답변을 만들 수 없어요. 앱을 다시 열거나 연습 모드로 전환해 주세요.')
  }
}
