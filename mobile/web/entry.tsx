import { createRoot } from 'react-dom/client'
import { routeWithDsh } from '../../integrations/dsh/runtime'
import { answer } from './inference'
import type {} from '../../src/lib/phone'

declare global {
  interface Window {
    MoaAndroid?: {
      exportVault(json: string): void
      copyText(text: string): void
      hasLocalModel(): boolean
    }
    webkit?: {
      messageHandlers?: {
        moaExport?: { postMessage(json: string): void }
        moaAi?: { postMessage(prompt: string): Promise<string> }
      }
    }
  }
}

// Secure custom schemes may omit randomUUID even when getRandomValues is available.
if (!crypto.randomUUID)
  Object.defineProperty(crypto, 'randomUUID', {
    value: () => {
      const bytes = crypto.getRandomValues(new Uint8Array(16))
      bytes[6] = (bytes[6] & 15) | 64
      bytes[8] = (bytes[8] & 63) | 128
      return Array.from(
        bytes,
        (b, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + b.toString(16).padStart(2, '0'),
      ).join('')
    },
  })
const ios = window.webkit?.messageHandlers
window.moaPhone = {
  model:
    window.MoaAndroid?.hasLocalModel?.() === true
      ? 'Qwen3 0.6B'
      : ios?.moaAi
        ? 'Apple 온디바이스 모델'
        : '',
  route: routeWithDsh,
  answer,
  exportVault(json) {
    if (window.MoaAndroid) window.MoaAndroid.exportVault(json)
    else if (ios?.moaExport) ios.moaExport.postMessage(json)
    else return false
    return true
  },
  async copy(text) {
    if (window.MoaAndroid) window.MoaAndroid.copyText(text)
    else if (navigator.clipboard) await navigator.clipboard.writeText(text)
    else {
      const box = document.createElement('textarea')
      box.value = text
      document.body.append(box)
      box.focus()
      box.select()
      const copied = document.execCommand('copy')
      box.remove()
      if (!copied) throw new Error('copy')
    }
  },
}
// The shared page detects the transport when its module is first evaluated.
void import('../../src/app/page').then(({ default: Home }) => {
  createRoot(document.getElementById('app')!).render(<Home />)
})
