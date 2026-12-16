'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import {
  ArrowUp,
  ArrowUpRight,
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Clipboard,
  Clock3,
  Database,
  Eye,
  EyeOff,
  Feather,
  History,
  Layers3,
  Laptop,
  LockKeyhole,
  Menu,
  MessageCircle,
  Monitor,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  X,
  MapPinned,
  BriefcaseBusiness,
  ShieldCheck,
  PanelLeft,
  CircleCheck,
  BookOpen,
  Send,
  TrainFront,
} from 'lucide-react'
import {
  erase,
  latest,
  localReply,
  names,
  providers,
  targets,
  title,
  changeSharing,
  type Mode,
  type Turn,
} from '../lib/chat'
import { Feedback, ScoreSettings, ScoreTable, RecordService } from './scoring'
import { phone } from '../lib/phone'
import { clearDiagnostics } from '../lib/diagnostics'
import { Diagnostics } from './diagnostics'
import { modeNames, useChat } from '../lib/use-chat'
import type { Provider } from '../lib/types'

type Panel =
  'diagnostics' | 'search' | 'vault' | 'settings' | 'details' | 'delete' | 'clear' | 'send' | 'sidebar'
const samples = [
  {
    name: '여행 계획',
    icon: MapPinned,
    prompt:
      '내년 1월 16일 서울에서 부산으로 세 명이 여행 가. 비가 와도 갈 만한 실내 전시관 두 곳을 추천해 줘.',
  },
  { name: '기차 찾기', icon: TrainFront, prompt: '그 부산 여행, 아침 기차 두 편만 찾아줘.' },
  {
    name: '문장 다듬기',
    icon: Feather,
    prompt: '내일 회의를 오후 3시로 옮기자는 메시지를 정중하게 다듬어 줘.',
  },
  {
    name: '면접 준비',
    icon: BriefcaseBusiness,
    prompt: '이직 면접에서 자주 묻는 질문 세 가지를 알려줘.',
  },
]
const company = { adot: 'SKT', eeum: 'KT', talktalk: '카카오' }
function Logo({ size = 36 }: { size?: number }) {
  return <Image src="/moa.svg" width={size} height={size} draggable={false} alt="" unoptimized />
}
function ProviderTag({ id }: { id: Provider }) {
  return (
    <span className={'provider ' + id}>
      <i />
      {names[id]}
    </span>
  )
}
function Modal({
  name,
  onClose,
  children,
  side = false,
}: {
  name: string
  onClose: () => void
  children: ReactNode
  side?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input[aria-label="대화 검색어"]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={side ? 'drawer' : ''}
      aria-label={name}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="surface">
        {!side && (
          <header>
            <h2>{name}</h2>
            <button className="icon" aria-label="닫기" onClick={onClose}>
              <X />
            </button>
          </header>
        )}
        {children}
      </div>
    </dialog>
  )
}
function exportVault(items: Turn[]) {
  const serialized = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), items }, null, 2)
  if (phone?.exportVault(serialized)) return
  const file = new Blob([serialized], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'moa-' + new Date().toISOString().slice(0, 10) + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 500)
}
function Answer({ answer }: { answer: string }) {
  return (
    <div className="answer">
      {answer
        .split(/(\*\*[^*\n]+\*\*)/g)
        .map((v, i) =>
          v.startsWith('**') && v.endsWith('**') ? <strong key={i}>{v.slice(2, -2)}</strong> : v,
        )}
    </div>
  )
}

const panelNames: Record<Panel, string> = {
  search: '대화 검색',
  vault: '내 볼트',
  settings: '연결 설정',
  diagnostics: '기기 오류 기록',
  details: '답변과 기억',
  delete: '대화를 삭제할까요?',
  clear: '모든 기록을 삭제할까요?',
  send: '전송 내용 확인',
  sidebar: '메뉴',
}
export default function Home() {
  const chat = useChat()
  const { items, thread, setThread, mode, connection, ready, busy, notice, say, edit, choose } = chat
  const [draft, setDraft] = useState('')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [pending, setPending] = useState<Turn | null>(null)
  const confirmation = useRef(0)
  const [collapsed, setCollapsed] = useState(false)
  const [searchMemory, setSearchMemory] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!phone) return
    window.moaBack = () => {
      if (!panel) return false
      confirmation.current++
      setPanel(null)
      setPending(null)
      return true
    }
    return () => {
      delete window.moaBack
    }
  }, [panel])
  const active = items.filter((t) => t.threadId === thread)
  const lastStatus = active.at(-1)?.status
  const memories = latest(items).reverse()
  const threads = Array.from(
    new Set(
      items
        .slice()
        .reverse()
        .map((t) => t.threadId),
    ),
  ).map((id) => items.find((t) => t.threadId === id)!)
  const present = active.length > 0
  const detail = items.find((t) => t.id === selected)
  const lower = (text: string) => text.normalize().toLocaleLowerCase().trim()
  const hits = items
    .filter((t) =>
      lower(t.text + ' ' + t.answer + ' ' + (t.recorded?.answer ?? '')).includes(lower(search)),
    )
    .reverse()
  const matches = memories.filter((f) => lower(f.topic + f.key + f.value).includes(lower(searchMemory)))
  const external = connection.providers
  const candidates = (turn: Turn) => targets(turn.plan, external)
  const providerList = pending ? candidates(pending) : []
  const show = (name: Panel, id = '') => {
    setSelected(id)
    setSearch('')
    setSearchMemory('')
    setPanel(name)
  }
  const close = () => {
    confirmation.current++
    setPanel(null)
    setPending(null)
  }
  const focus = () => requestAnimationFrame(() => field.current?.focus())
  const switchTo = (id: string, turnId?: string) => {
    if (busy) return
    setThread(id)
    setDraft('')
    close()
    if (turnId)
      window.setTimeout(
        () => document.getElementById('q-' + turnId)?.scrollIntoView({ block: 'start' }),
        80,
      )
    else focus()
  }
  function fill(text: string) {
    setDraft(text)
    focus()
  }
  useEffect(() => {
    const el = field.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 170) + 'px'
    }
  }, [draft, present])
  useEffect(() => {
    const box = scroll.current
    if (box) box.scrollTop = box.scrollHeight
  }, [active.length, lastStatus, thread])
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !busy && !panel) {
        e.preventDefault()
        setSearch('')
        setPanel('search')
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [panel, busy])
  async function submit(text = draft) {
    if (!ready || busy || !text.trim()) return
    const turn = await chat.newQuestion(text.trim())
    if (!turn) return
    if (mode === 'gateway' && !localReply(turn) && candidates(turn).length) {
      setPending(turn)
      setPanel('send')
      return
    }
    void chat.send(turn, () => setDraft((v) => (v.trim() === turn.text ? '' : v)))
  }
  async function confirmSend() {
    if (!pending || busy) return
    const serial = ++confirmation.current
    const updated = await chat.newQuestion(pending.text, pending)
    if (serial !== confirmation.current || !updated) return
    if (
      updated.plan.prompt !== pending.plan.prompt ||
      updated.plan.intent !== pending.plan.intent ||
      updated.mode !== pending.mode ||
      candidates(updated).join() !== providerList.join()
    ) {
      close()
      say('기억이나 배정이 바뀌었어요. 다시 확인하고 보내 주세요.')
      return
    }
    void chat.send(updated, () => setDraft(''))
    close()
  }
  async function remove(all: boolean) {
    if (busy) return
    const ok = await edit((old) => (all ? [] : erase(old, selected)), all ? '' : '대화를 삭제했어요.')
    if (all) {
      const cleared = clearDiagnostics()
      const failed = [!ok && '대화와 기억', !cleared && '기기 로그'].filter(Boolean)
      say(
        failed.length
          ? failed.join(', ') + ' 삭제를 확인하지 못했어요. 기기 저장소를 확인해 주세요.'
          : '기록을 모두 삭제했어요.',
      )
    }
    if (ok && (all || selected === thread)) switchTo('')
    else if (ok || all) close()
  }
  const sidebar = (
    <>
      <div className="branding">
        <button className="brand" onClick={() => switchTo('')} disabled={busy}>
          <Logo size={33} />
          모아
        </button>
        <button className="icon desktop" aria-label="메뉴 접기" onClick={() => setCollapsed(true)}>
          <PanelLeft />
        </button>
        <button className="icon mobile" aria-label="메뉴 닫기" onClick={close}>
          <X />
        </button>
      </div>
      <button className="new" onClick={() => switchTo('')} disabled={busy}>
        <Plus />새 대화
      </button>
      <nav>
        <button onClick={() => show('search')} disabled={busy}>
          <Search />
          대화 검색
          <kbd className="desktop" aria-hidden="true">
            ⌘ K
          </kbd>
        </button>
        <button onClick={() => show('vault')}>
          <Layers3 />내 볼트{memories.length > 0 && <small>{memories.length}</small>}
        </button>
      </nav>
      <div className="recents">최근 대화</div>
      <div className="history">
        {!threads.length && (
          <div className="emptyHistory">
            <MessageCircle />
            아직 대화가 없어요
          </div>
        )}
        {threads.map((t) => (
          <div key={t.threadId} className={'historyRow ' + (thread === t.threadId ? 'current' : '')}>
            <button className="go" disabled={busy} onClick={() => switchTo(t.threadId)}>
              {title(t.text)}
            </button>
            <button
              className="icon remove"
              title="대화 삭제"
              aria-label="대화 삭제"
              disabled={busy}
              onClick={() => show('delete', t.threadId)}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </div>
      <div className="bottomNav">
        <button onClick={() => show('settings')} className="profile">
          <span className="avatar">
            <Laptop />
          </span>
          <span>
            이 기기<small>{modeNames[mode]}</small>
          </span>
          <Settings2 className="gear" />
        </button>
      </div>
    </>
  )
  const composer = (
    <div className={'composerWrap ' + (present ? 'docked' : '')}>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <textarea
          aria-label="질문"
          ref={field}
          rows={1}
          value={draft}
          maxLength={4000}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={present ? '이어서 질문해 보세요' : '무엇이든 물어보세요'}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.keyCode !== 229 &&
              !matchMedia('(pointer: coarse)').matches
            ) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="actions">
          <button type="button" className="memo" onClick={() => show('vault')} title="내 볼트 열기">
            <Layers3 size={16} /> {memories.length ? '기억 ' + memories.length + '개' : '자동 기억'}
            <ChevronRight size={14} />
          </button>
          <span className="grow" />
          {draft.length > 3500 && <small>{draft.length}/4000</small>}
          {busy ? (
            <button type="button" className="send stop" aria-label="답변 중지" onClick={chat.stop}>
              <Square fill="currentColor" size={15} />
            </button>
          ) : (
            <button
              className="send"
              disabled={!ready || !draft.trim()}
              type="submit"
              aria-label="보내기"
            >
              <ArrowUp size={22} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </form>
    </div>
  )

  return (
    <main className={collapsed ? 'shell collapsed' : 'shell'}>
      {!collapsed && <aside className="rail desktop">{sidebar}</aside>}
      <section className="mainArea">
        <header className="top">
          <button className="mobile icon" aria-label="메뉴" onClick={() => show('sidebar')}>
            <Menu />
          </button>
          {collapsed && (
            <button className="desktop icon" aria-label="메뉴 열기" onClick={() => setCollapsed(false)}>
              <PanelLeft />
            </button>
          )}
          <button className="auto" onClick={() => show('settings')}>
            <Sparkles size={17} />
            자동 배정
            <ChevronDown size={15} />
          </button>
          <span className="grow" />
          <button className={'mode ' + mode} onClick={() => show('settings')}>
            <i />
            {modeNames[mode]}
          </button>
          <button
            className="icon mobile"
            aria-label="새 대화"
            disabled={busy}
            onClick={() => switchTo('')}
          >
            <Plus />
          </button>
        </header>
        {!present ? (
          <div className="emptyStage">
            <div className="welcome">
              <div className="heroMark">
                <Logo size={92} />
              </div>
              <h1>무엇을 도와드릴까요?</h1>
              <p className="subtitle">질문에 맞는 AI를 찾고, 대화의 맥락을 기억해요.</p>
              {composer}
              <div className="samples">
                {samples.map(({ icon: I, name, prompt }) => (
                  <button key={name} onClick={() => fill(prompt)}>
                    <I strokeWidth={1.8} />
                    {name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            <section className="scroll" aria-label="대화" ref={scroll}>
              <div className="conversation">
                {active.map((t) => {
                  const loading = t.status === 'pending' && busy && t.id === items.at(-1)?.id
                  const failed = !loading && t.status !== 'done'
                  return (
                    <article key={t.id} id={'q-' + t.id}>
                      <div className="question">{t.text}</div>
                      <div className="reply">
                        <div className="speaker">
                          <Logo size={26} />
                          <b>모아</b>
                          <span>
                            {t.internal
                              ? '내 볼트'
                              : t.preparedOnly
                                ? '조회 조건 정리'
                                : t.mode === 'local'
                                  ? phone?.model || 'Qwen3 · 이 기기'
                                  : t.mode === 'demo'
                                    ? '연습 답변'
                                    : t.attempts.length
                                      ? names[t.attempts.at(-1)!]
                                      : '서비스 확인'}
                          </span>
                        </div>
                        {loading && t.answer ? (
                          <div className="partial" aria-label="답변 작성 중">
                            <Answer answer={t.answer} />
                          </div>
                        ) : loading ? (
                          <div role="status" className="thinking">
                            <i />
                            <i />
                            <i />
                            {phone && t.mode === 'local'
                              ? '폰에서 답변을 준비해요. 잠시 기다려 주세요.'
                              : '답변을 준비하고 있어요'}
                          </div>
                        ) : (
                          <Answer
                            answer={
                              t.status === 'pending'
                                ? '완료 전에 연결이 끊겼어요. 질문은 남아 있어요.'
                                : t.answer
                            }
                          />
                        )}
                        {!loading && <Feedback turn={t} busy={busy} edit={edit} />}
                        {!loading && (
                          <div className="responseActions">
                            <button className="link" onClick={() => show('details', t.id)}>
                              {t.internal ? (
                                <Layers3 size={15} />
                              ) : (
                                <ProviderTag id={t.attempts.at(-1) ?? t.plan.provider} />
                              )}
                              {t.internal
                                ? t.plan.clarification
                                  ? '처리 이유'
                                  : '기억 확인'
                                : t.mode !== 'gateway'
                                  ? '배정 근거'
                                  : '전달 내역'}
                              {t.plan.recall.length > 0 ? ' · 기억 ' + t.plan.recall.length + '개' : ''}
                              <ChevronRight size={14} />
                            </button>
                            {failed ? (
                              <button
                                className="icon"
                                aria-label="질문 다시 입력"
                                title="질문 다시 입력"
                                disabled={busy}
                                onClick={() => fill(t.text)}
                              >
                                <RefreshCw />
                              </button>
                            ) : (
                              <button
                                className="icon"
                                aria-label="답변 복사"
                                title="답변 복사"
                                onClick={() =>
                                  (phone
                                    ? phone.copy(t.answer)
                                    : navigator.clipboard.writeText(t.answer)
                                  )
                                    .then(() => say('답변을 복사했어요.'))
                                    .catch(() => say('복사할 수 없어요.'))
                                }
                              >
                                <Clipboard />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>
            {composer}
          </>
        )}
        <footer>
          <LockKeyhole size={12} />
          {mode === 'demo'
            ? '연습용 예시 답변 · 외부 전송 없음'
            : mode === 'local'
              ? phone
                ? '폰에서 생성한 답변은 부정확할 수 있어요.'
                : '이 기기의 Qwen3가 답해요 · 3사 전송 없음'
              : '전송 전에 내용과 대상을 확인해요'}
        </footer>
      </section>
      {panel && (
        <Modal name={panelNames[panel]} onClose={close} side={panel === 'sidebar'} key={panel}>
          {panel === 'sidebar' ? (
            <div className="rail">{sidebar}</div>
          ) : (
            <div className="panelContent">
              {panel === 'search' && (
                <>
                  <label className="search">
                    <Search />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="질문이나 답변 검색"
                      aria-label="대화 검색어"
                    />
                    {search && (
                      <button className="icon" aria-label="검색어 지우기" onClick={() => setSearch('')}>
                        <X />
                      </button>
                    )}
                  </label>
                  <p className="label" aria-live="polite">
                    {search ? '검색 결과 ' + hits.length + '개' : '모든 대화'}
                  </p>
                  {hits.map((t) => (
                    <button
                      key={t.id}
                      className="searchResult"
                      onClick={() => switchTo(t.threadId, t.id)}
                    >
                      <History />
                      <span>
                        {title(t.text)}
                        <small>{title(t.answer)}</small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
                  {!hits.length && (
                    <p className="emptyText">
                      {search ? '검색 결과가 없어요.' : '질문을 보내면 여기에 대화가 쌓여요.'}
                    </p>
                  )}
                </>
              )}
              {panel === 'vault' && (
                <>
                  <p className="desc">
                    전체 대화는 {phone ? '이 앱' : '이 브라우저'}에 자동 저장돼요. 새 질문에 필요한
                    기억만 꺼내 쓰고, 눈 모양을 누르면 다음 질문에서 해당 기억을 제외해요. 직접 추가할
                    때는 ‘기억해 줘, 프로젝트 이름: 모아’처럼 말해 주세요.
                  </p>
                  {memories.length > 4 && (
                    <label className="search">
                      <Search />
                      <input
                        aria-label="기억 검색"
                        placeholder="기억 검색"
                        value={searchMemory}
                        onChange={(e) => setSearchMemory(e.target.value)}
                      />
                    </label>
                  )}
                  <p className="label">현재 기억 {matches.length}개</p>
                  {!matches.length && (
                    <div className="emptyText">
                      <BookOpen />{' '}
                      {memories.length ? '일치하는 기억이 없어요.' : '여행 조건이나 선호를 말해 보세요.'}
                    </div>
                  )}
                  {matches.map((f) => (
                    <div className={'memory ' + (f.excluded ? 'off' : '')} key={f.id}>
                      <button
                        disabled={busy}
                        className="origin"
                        onClick={() => switchTo(f.threadId, f.sourceId)}
                      >
                        <small>
                          {f.topic} · {f.key} {f.excluded ? ' · 사용 안 함' : ''}
                        </small>
                        {f.value}
                        <ArrowUpRight size={14} />
                      </button>
                      <button
                        className="icon"
                        disabled={busy}
                        aria-label={f.key + (f.excluded ? ' 다시 사용' : ' 공유 제외')}
                        onClick={() =>
                          edit(
                            (old) => changeSharing(old, f),
                            f.excluded ? '다음 질문부터 다시 사용해요.' : '다음 질문부터 제외해요.',
                          )
                        }
                      >
                        {f.excluded ? <EyeOff /> : <Eye />}
                      </button>
                    </div>
                  ))}
                  <p className="hint">
                    <Database />
                    대화 {threads.length}개 · 질문 {items.length}개 · 기기 내 보관
                  </p>
                  <div className="buttons">
                    <button disabled={!items.length || busy} onClick={() => exportVault(items)}>
                      <ArrowDownToLine />
                      기록 내보내기
                    </button>
                    <button
                      disabled={!items.length || busy}
                      className="danger"
                      onClick={() => show('clear')}
                    >
                      <Trash2 />
                      전체 삭제
                    </button>
                  </div>
                </>
              )}
              {panel === 'diagnostics' && <Diagnostics />}
              {panel === 'settings' && (
                <>
                  <div className="serviceTools">
                    <button className="reportEntry" disabled={busy} onClick={() => show('diagnostics')}>
                      <div>
                        <strong>기기 오류 기록</strong>
                        <small>최근 7일 · 이 기기에서만 보관</small>
                      </div>
                      <ChevronRight size={17} />
                    </button>
                  </div>
                  <p className="desc">
                    {phone
                      ? '폰 안에서 DeepSeek Harness가 질문에 맞는 서비스를 골라요. 지금은 외부에 연결하지 않고 이 기기에서만 처리해요.'
                      : 'DeepSeek Harness가 질문 분야와 내 평가를 바탕으로 서비스를 골라요. 연습 모드에서는 브라우저가 같은 규칙을 실행해요.'}
                  </p>
                  {((phone ? ['local', 'demo'] : ['demo', 'local', 'gateway']) as Mode[]).map((m) => {
                    const enabled =
                      m === 'demo' || (m === 'local' ? connection.local : external.length > 0)
                    return (
                      <button
                        key={m}
                        disabled={busy || !enabled}
                        aria-pressed={m === mode}
                        className={'choice ' + (mode === m ? 'chosen' : '')}
                        onClick={() => {
                          choose(m)
                          close()
                        }}
                      >
                        {m === 'demo' ? <Sparkles /> : m === 'local' ? <Monitor /> : <Send />}
                        <span>
                          {modeNames[m]}
                          <small>
                            {m === 'demo'
                              ? '예시 답변으로 자동 배정과 기억을 연습해요.'
                              : m === 'local'
                                ? connection.local
                                  ? phone
                                    ? phone.model +
                                      '로 답해요. 첫 답변은 시간이 걸리고 부정확할 수 있어요.'
                                    : 'Ollama · Qwen3 8B가 이 기기에서 답해요.'
                                  : phone
                                    ? '사용 가능한 기기 내 모델이 없어요.'
                                    : '이 기기에서 Qwen3 8B를 찾지 못했어요.'
                                : external.length
                                  ? '전송 시마다 질문과 업체를 확인해요.'
                                  : '설정된 로컬 게이트웨이가 없어요.'}
                          </small>
                        </span>
                        {mode === m && <CircleCheck />}
                      </button>
                    )
                  })}
                  {!phone && external.length > 0 && (
                    <>
                      <p className="label">로컬 게이트웨이 설정</p>
                      {providers.map((p) => (
                        <div className="connection" key={p}>
                          <ProviderTag id={p} />
                          <small>{company[p]}</small>
                          <span>{external.includes(p) ? '설정됨 · 호출 시 확인' : '미연결'}</span>
                        </div>
                      ))}
                    </>
                  )}
                  <ScoreSettings items={items} />
                  <p className="hint">
                    <ShieldCheck />
                    모아 개발자 프리뷰예요. 공용 기기에서는 사용 후 내 볼트에서 기록을 삭제해 주세요.
                  </p>
                </>
              )}
              {panel === 'details' && detail && (
                <>
                  <p className="desc">{detail.plan.reason}</p>
                  {detail.plan.decision && !detail.internal && (
                    <p className="decision">{detail.plan.decision}</p>
                  )}
                  {detail.routing === 'dsh' && (
                    <>
                      <p className="label">자동 배정</p>
                      <p className="detailStatus">
                        DeepSeek Harness · {names[detail.plan.provider]} 우선
                        {detail.mode === 'local' ? ' (업체 미전송)' : ''}
                      </p>
                    </>
                  )}
                  <p className="label">답변 처리</p>
                  <p className="detailStatus">
                    {detail.internal
                      ? '기기에서 처리'
                      : detail.preparedOnly
                        ? '로컬에서 조건만 정리 · 실시간 조회 없음'
                        : detail.mode === 'gateway'
                          ? detail.attempts.map((p) => names[p]).join(' → ') || '시도 없음'
                          : detail.mode === 'local'
                            ? (phone?.model || '로컬 Qwen3') + ' · 외부 업체 전송 없음'
                            : '연습 모드 · 외부 전송 없음'}
                  </p>
                  {!detail.internal && (
                    <>
                      <ScoreTable
                        intent={detail.plan.intent}
                        selected={detail.attempts.at(-1) ?? detail.plan.provider}
                        topic={detail.plan.topic}
                        items={items}
                      />
                      <RecordService key={detail.id} turn={detail} edit={edit} busy={busy} />
                    </>
                  )}
                  <p className="label">이번에 기록한 기억</p>
                  <p className="detailStatus">
                    {detail.plan.remember.map((f) => f.key + ' ' + f.value).join(' · ') || '없음'}
                  </p>
                  <p className="label">이전 대화에서 가져온 기억</p>
                  {detail.plan.recall.length ? (
                    detail.plan.recall.map((f) => (
                      <button
                        key={f.id}
                        disabled={busy}
                        className="searchResult"
                        onClick={() => switchTo(f.threadId, f.sourceId)}
                      >
                        <Clock3 />
                        <span>
                          {f.key} {f.value}
                          <small>{f.topic}에서 원문 보기</small>
                        </span>
                        <ArrowUpRight />
                      </button>
                    ))
                  ) : (
                    <p className="detailStatus">없음</p>
                  )}
                  {detail.plan.prompt && !detail.internal && (
                    <>
                      <p className="label">
                        {detail.preparedOnly
                          ? '정리한 검색 요청'
                          : detail.mode === 'demo'
                            ? '연습용 입력'
                            : '요청에 사용한 내용'}
                      </p>
                      <pre>{detail.plan.prompt}</pre>
                    </>
                  )}
                </>
              )}
              {panel === 'send' && pending && (
                <>
                  <p className="desc">
                    아래 내용을 {names[providerList[0]]}에 보내요.{' '}
                    {providerList.length > 1
                      ? '일시 장애가 나면 ' + names[providerList[1]] + '에도 한 번 보낼 수 있어요.'
                      : ''}
                  </p>
                  {pending.plan.decision && <p className="decision">{pending.plan.decision}</p>}
                  <pre>{pending.plan.prompt}</pre>
                  <p className="hint">
                    로컬 게이트웨이와 연결한 서비스에도 기록이 남을 수 있어요. 비밀번호나 인증 정보가
                    없는지 확인해 주세요.
                  </p>
                  <div className="buttons">
                    <button onClick={close}>취소</button>
                    <button className="primary" disabled={busy} onClick={confirmSend}>
                      <Check />
                      동의하고 보내기
                    </button>
                  </div>
                </>
              )}
              {(panel === 'delete' || panel === 'clear') && (
                <>
                  <p className="desc">
                    {panel === 'clear'
                      ? (phone ? '이 앱' : '이 브라우저') +
                        '에 저장한 대화, 기억, 평가와 기기 로그를 지워요.'
                      : '이 대화 및 이 대화에서 만든 기억과 이를 사용한 관련 답변을 지워요.'}{' '}
                    삭제 후 복구할 수 없어요. 외부 서비스에 이미 전달된 내용은 남을 수 있어요.
                  </p>
                  <div className="buttons">
                    <button onClick={close}>취소</button>
                    <button className="red" onClick={() => remove(panel === 'clear')}>
                      <Trash2 />
                      삭제
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </main>
  )
}
