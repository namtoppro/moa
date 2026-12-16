import type { GatewayResult, Intent, Provider } from './types'

type Phone = {
  model: string
  route(intent: Intent): Promise<{ provider: Provider; alternatives: Provider[] }>
  answer(
    prompt: string,
    signal: AbortSignal,
    progress: (partial: string) => void,
  ): Promise<GatewayResult>
  exportVault(json: string): boolean
  copy(text: string): Promise<void>
}
declare global {
  interface Window {
    moaPhone?: Phone
    moaBack?: () => boolean
  }
}
export const phone = typeof window === 'undefined' ? undefined : window.moaPhone
