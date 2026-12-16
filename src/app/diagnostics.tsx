import { useEffect, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { names } from '../lib/chat'
import { clearDiagnostics, diagnostics, eventLabels } from '../lib/diagnostics'

const services = { ...names, none: '모아' }
const stamp = new Intl.DateTimeFormat('ko-KR', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function Diagnostics() {
  const [{ history, temporary }, setView] = useState(diagnostics)
  const [confirm, setConfirm] = useState(false)
  const [visible, setVisible] = useState(8)
  const [notice, setNotice] = useState('')
  const section = useRef<HTMLElement>(null)

  useEffect(() => {
    section.current?.closest('dialog')?.scrollTo(0, 0)
    if (confirm) return
    const refresh = () => setView(diagnostics())
    const timer = window.setInterval(refresh, 15_000)
    window.addEventListener('storage', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('storage', refresh)
    }
  }, [confirm])

  function clear() {
    const removed = clearDiagnostics()
    setNotice(removed ? '기기 로그를 삭제했어요.' : '기기 로그 삭제를 확인하지 못했어요.')
    setVisible(8)
    setView(diagnostics())
    setConfirm(false)
  }

  if (confirm)
    return (
      <section ref={section} className="diagnostics">
        <p className="desc">이 기기의 오류 기록을 모두 지울까요? 대화와 평가는 그대로 남아요.</p>
        <div className="buttons">
          <button onClick={() => setConfirm(false)}>취소</button>
          <button className="red" onClick={clear}>
            로그 삭제
          </button>
        </div>
      </section>
    )

  return (
    <section ref={section} className="diagnostics">
      <div className="diagHeading">
        <h3>최근 7일 · {history.length}건</h3>
        {(history.length > 0 || temporary) && (
          <button onClick={() => setConfirm(true)}>
            <Trash2 size={14} />
            로그 삭제
          </button>
        )}
      </div>
      <p className="diagNote">
        오류 유형과 서비스, 발생 시각만 이 기기에 저장해요. 모아를 사용할 때 7일이 지난 기록을 지워요.
      </p>
      {notice && (
        <p role="status" className="diagNote">
          {notice}
        </p>
      )}
      {temporary && (
        <p className="diagNote danger" role="alert">
          기기 저장소를 확인할 수 없어요. 일부 기록이 보이지 않거나 앱을 닫으면 사라질 수 있어요.
        </p>
      )}
      {!history.length && !temporary && !notice && <p className="diagNote">기록된 오류가 없어요.</p>}
      <ul>
        {history.slice(0, visible).map(({ time, provider, code }, i) => (
          <li key={time + '-' + i}>
            <div>
              <strong>{eventLabels[code]}</strong>
              <small>{services[provider]}</small>
            </div>
            <time dateTime={new Date(time).toISOString()}>{stamp.format(time)}</time>
          </li>
        ))}
      </ul>
      {visible < history.length && (
        <button className="diagMore" onClick={() => setVisible((n) => n + 16)}>
          이전 기록 더 보기
        </button>
      )}
    </section>
  )
}
