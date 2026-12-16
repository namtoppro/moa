'use client'
import { useEffect, useRef, useState } from 'react'
import { type Connection, dispatch, localReply, type Mode, prepare, providers, type Turn } from './chat'
import { personalize } from './performance'
import { phone } from './phone'
import { logEvent, pruneDiagnostics } from './diagnostics'
import { vault } from './storage'
import type { GatewayResult } from './types'

export const modeNames = {
  demo: '연습 모드',
  local: phone ? '기기 AI' : '로컬 AI',
  gateway: '서비스 연결',
}
const initial: Connection = { local: false, providers: [] }
export function useChat() {
  const [items, setItems] = useState<Turn[]>([])
  const [thread, setThread] = useState('')
  const [connection, setConnection] = useState(initial)
  const [mode, setMode] = useState<Mode>('demo')
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const [notice, setNotice] = useState('')
  const rev = useRef(0)
  const ctl = useRef<AbortController | null>(null)
  const say = (text: string) => setNotice(text)
  function sync(snapshot: { items: Turn[]; revision: number }) {
    if (rev.current > snapshot.revision) return
    rev.current = snapshot.revision
    setItems(snapshot.items)
  }
  useEffect(() => {
    let active = true
    pruneDiagnostics()
    const prune = window.setInterval(() => pruneDiagnostics(), 60_000)
    const unexpected = () => logEvent('CLIENT')
    window.addEventListener('error', unexpected)
    window.addEventListener('unhandledrejection', unexpected)
    const read = () =>
      vault()
        .then((snapshot) => {
          if (active) {
            sync(snapshot)
            setReady(true)
          }
        })
        .catch(() => {
          logEvent('STORAGE')
          say('기기 보관함을 열 수 없어요. 브라우저 저장소 설정을 확인해 주세요.')
        })
    void read()
    function refresh() {
      if (!ctl.current) void read()
    }
    window.addEventListener('focus', refresh)
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('moa-preview-v1') : null
    channel?.addEventListener('message', refresh)
    function applyConnection(info: Connection) {
      if (!active) return
      setConnection(info)
      if (info.local && !ctl.current && !sessionStorage.getItem('moa-demo')) setMode('local')
    }
    if (phone) {
      const local = Boolean(phone.model)
      queueMicrotask(() => applyConnection({ local, providers: [] }))
    } else
      fetch('/api/chat', { headers: { 'X-Moa': '1' }, cache: 'no-store' })
        .then(async (r) => {
          if (r.ok && active) applyConnection(await r.json())
        })
        .catch(() => {})
    return () => {
      window.clearInterval(prune)
      window.removeEventListener('error', unexpected)
      window.removeEventListener('unhandledrejection', unexpected)
      active = false
      window.removeEventListener('focus', refresh)
      channel?.close()
    }
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3600)
    return () => clearTimeout(timer)
  }, [notice])
  async function persist(change: (items: Turn[]) => Turn[]) {
    const snapshot = await vault(change, rev.current).catch((error) => {
      logEvent('STORAGE')
      throw error
    })
    sync(snapshot)
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('moa-preview-v1')
      channel.postMessage('update')
      channel.close()
    }
  }
  async function edit(change: (items: Turn[]) => Turn[], success: string) {
    if (ctl.current) return false
    try {
      await persist(change)
      say(success)
      return true
    } catch {
      await vault()
        .then(sync)
        .catch(() => {})
      say('저장할 수 없어요. 다른 창의 변경이나 기기 용량을 확인해 주세요.')
      return false
    }
  }
  const choose = (m: Mode) => {
    if (ctl.current) return
    if (m === 'demo') sessionStorage.setItem('moa-demo', '1')
    else sessionStorage.removeItem('moa-demo')
    setMode(m)
  }
  async function newQuestion(text: string, preview?: Turn): Promise<Turn | undefined> {
    if (ctl.current || !ready) return
    const turn = prepare(
      items,
      preview?.threadId || thread || crypto.randomUUID(),
      text,
      mode,
      preview?.created,
      preview?.id,
    )
    if ((!phone && mode === 'demo') || localReply(turn)) return turn
    const abort = new AbortController()
    ctl.current = abort
    setBusy(true)
    try {
      const allowed = mode === 'gateway' ? connection.providers : undefined
      if (preview && preview.plan.intent === turn.plan.intent) {
        // Recheck live eligibility and local feedback using the original draw. Never send another routing request just to confirm.
        return {
          ...turn,
          routing: preview.routing,
          plan: personalize(turn.plan, items, allowed, turn.id),
        }
      }
      if (phone) {
        const choice = await phone.route(turn.plan.intent)
        abort.signal.throwIfAborted()
        return {
          ...turn,
          routing: 'dsh',
          plan: personalize({ ...turn.plan, ...choice }, items, allowed, turn.id),
        }
      }
      // Give the in-process Harness an intent only, without a prompt or any memory.
      const result = await fetch('/api/chat', {
        method: 'POST',
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(7000)]),
        headers: { 'Content-Type': 'application/json', 'X-Moa': '1' },
        body: JSON.stringify({ mode: 'route', intent: turn.plan.intent }),
      })
      const decision = await result.json()
      if (
        !result.ok ||
        decision.engine !== 'dsh' ||
        !providers.includes(decision.provider) ||
        !Array.isArray(decision.alternatives) ||
        !decision.alternatives.every((p: (typeof providers)[number]) => providers.includes(p))
      ) {
        throw new Error()
      }
      abort.signal.throwIfAborted()
      return {
        ...turn,
        routing: 'dsh',
        plan: personalize(
          { ...turn.plan, provider: decision.provider, alternatives: decision.alternatives },
          items,
          allowed,
          turn.id,
        ),
      }
    } catch {
      if (!abort.signal.aborted) logEvent('ROUTING')
      say(
        abort.signal.aborted
          ? '배정을 중지했어요.'
          : '자동 배정을 확인할 수 없어요. 질문을 보내지 않았어요. 새로고침해 주세요.',
      )
    } finally {
      ctl.current = null
      setBusy(false)
    }
  }
  async function send(turn: Turn, saved: () => void) {
    if (ctl.current || !ready || !turn.text.trim() || turn.text.length > 4000) return
    const abort = new AbortController()
    ctl.current = abort
    setBusy(true)
    let current = turn
    const update = async (t: Turn) => {
      current = t
      await persist((list) => list.map((x) => (x.id === t.id ? t : x)))
    }
    let stored = false
    try {
      await persist((list) => [...list, turn])
      stored = true
      setThread(turn.threadId)
      saved()
      const finished = await dispatch(
        turn,
        connection.providers,
        abort.signal,
        async (attempts) => {
          if (attempts.length) await update({ ...current, attempts })
        },
        async (provider, prompt, signal) => {
          if (turn.mode === 'gateway' && phone) throw new Error('unsupported on mobile')
          if (phone)
            return phone.answer(prompt, signal, (partial) => {
              if (signal.aborted) return
              current = { ...current, answer: partial }
              setItems((list) => list.map((x) => (x.id === turn.id ? current : x)))
            })
          const res = await fetch('/api/chat', {
            method: 'POST',
            signal,
            headers: { 'Content-Type': 'application/json', 'X-Moa': '1' },
            body: JSON.stringify({ provider, prompt, mode: turn.mode }),
          })
          const data: GatewayResult = await res.json()
          if (!res.ok && data.ok) throw new Error()
          return data
        },
      )
      if (!finished.internal && turn.mode !== 'demo' && !finished.preparedOnly) {
        const p = finished.attempts.at(-1)
        if (finished.status === 'failed') logEvent(turn.mode === 'local' ? 'LOCAL' : 'PROVIDER', p)
      }
      await update(finished)
    } catch {
      if (stored && current.status === 'pending') {
        const cancelled = abort.signal.aborted
        if (!cancelled) logEvent(turn.mode === 'local' ? 'LOCAL' : 'NETWORK', current.attempts.at(-1))
        await update({
          ...current,
          status: cancelled ? 'stopped' : 'failed',
          answer: cancelled
            ? [current.answer, '답변을 중지했어요.'].filter(Boolean).join('\n\n')
            : '연결이 끊어졌어요. 질문은 이 기기에 남아 있어요.',
        }).catch(() => say('답변 저장에 실패했어요. 저장소를 확인해 주세요.'))
      } else
        say(
          stored
            ? '답변을 저장하지 못했어요. 다른 창의 변경과 남은 공간을 확인해 주세요.'
            : '질문을 저장하지 못해 보내지 않았어요. 다른 창의 변경과 남은 공간을 확인해 주세요.',
        )
      await vault()
        .then(sync)
        .catch(() => {})
    } finally {
      ctl.current = null
      setBusy(false)
    }
  }
  return {
    items,
    thread,
    setThread,
    connection,
    mode,
    choose,
    ready,
    busy,
    notice,
    say,
    edit,
    newQuestion,
    send,
    stop: () => ctl.current?.abort(),
  }
}
