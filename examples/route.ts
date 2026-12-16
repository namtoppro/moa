// One synthetic classification. No account, gateway, Ollama or model weights required.
import { routeWithDsh } from '../integrations/dsh/runtime.ts'
import { names, prepare } from '../src/lib/chat.ts'

const { plan } = prepare([], 'example', '서울에서 부산까지 아침 KTX 두 편만 찾아줘', 'demo')
const { provider, alternatives } = await routeWithDsh(plan.intent)
console.log({
  intent: plan.intent,
  recommended: names[provider],
  alternatives: alternatives.map((id) => names[id]),
})
