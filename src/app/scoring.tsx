import { useState } from 'react'
import { CircleCheck, TriangleAlert, ChartNoAxesColumn, ChevronRight } from 'lucide-react'
import { benchmark, fields, type Field } from '../lib/benchmark'
import { names, type Turn } from '../lib/chat'
import {
  eligible,
  points,
  rateAnswer,
  recordAnswer,
  scorecard,
  type Assessment,
  type Rating,
} from '../lib/performance'
import type { Intent, Provider } from '../lib/types'
import { routes } from '../lib/intelligence'

type Edit = (change: (items: Turn[]) => Turn[], success: string) => Promise<boolean>
type Props = { turn: Turn; edit: Edit; busy: boolean }

export function Verify({ review }: { review: Assessment }) {
  const c = review.check
  if (!c) return null
  const same = c.status === 'match'
  return (
    <div className={'moaCheck ' + c.status}>
      {same ? <CircleCheck size={17} /> : <TriangleAlert size={17} />}
      <span>
        <strong>
          {same ? '검산 일치' : '계산을 확인해 주세요'} · {c.expected}
        </strong>
        <small>{c.detail}</small>
      </span>
    </div>
  )
}

export function Feedback({ turn, edit, busy, recorded = false }: Props & { recorded?: boolean }) {
  const review = recorded ? turn.recorded : turn.assessment
  if (!review || !eligible(turn)) return null
  const owner = recorded
    ? names[turn.plan.provider]
    : turn.mode === 'local'
      ? '기기 AI'
      : names[turn.attempts.at(-1)!]
  const score = points(review)
  const vote = (rating: Rating) =>
    edit(
      (list) => list.map((t) => (t.id === turn.id ? rateAnswer(t, rating, recorded) : t)),
      review.rating === rating ? '내 평가를 취소했어요.' : owner + ' 평가를 저장했어요.',
    )
  return (
    <>
      <Verify review={review} />
      <div className="moaVote" role="group" aria-label={owner + ' 답변 평가'}>
        <span>
          {owner} ·{' '}
          {score === undefined
            ? '미평가'
            : (review.rating === undefined ? '검산 ' : '내 평가 ') + score + '점'}
        </span>
        <div>
          {(
            [
              [60, '도움돼요'],
              [30, '아쉬워요'],
              [0, '틀렸어요'],
            ] as const
          ).map(([v, label]) => (
            <button
              type="button"
              key={v}
              disabled={busy}
              aria-pressed={review.rating === v}
              onClick={() => void vote(v)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

export function ScoreTable({
  items,
  intent,
  topic,
  selected,
}: {
  items: Turn[]
  intent: Intent
  topic?: string
  selected?: Provider
}) {
  const table = scorecard(items, intent, topic)
  const [first, others] = routes[intent]
  const order = [first, ...others]
    .map((p) => ({ p, ...table.provider(p) }))
    .sort((a, b) => b.rank - a.rank || Number(b.p === selected) - Number(a.p === selected))
  const local = table.local
  return (
    <div className="moaTable">
      <h3>
        <ChartNoAxesColumn size={17} />
        {table.label} · 현재 점수
      </h3>
      <table>
        <thead>
          <tr>
            <th>서비스</th>
            <th>초기</th>
            <th>내 채점</th>
            <th>배정 점수</th>
          </tr>
        </thead>
        <tbody>
          {order.map(({ p, base, graded, rank }) => (
            <tr key={p} className={(selected ?? order[0].p) === p ? 'scoreEmphasis' : undefined}>
              <th>{names[p]}</th>
              <td>{base.toFixed(1)}</td>
              <td>{graded}건</td>
              <td>{rank.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {table.field ? '분야별 10문항을 초기값으로 써요.' : '일반 질문은 모두 30점에서 시작해요.'} 채점한
        답변을 한 건씩 더해 평균을 내고, 일시 장애가 있으면 배정 점수를 낮춰요.
      </p>
      {local.answers > 0 && (
        <p>
          기기 AI 별도 기록 · 답변 {local.answers}건 · 채점 {local.graded}건
          {local.graded ? ' · 평균 ' + (local.total / local.graded).toFixed(1) + '점' : ''}
        </p>
      )}
    </div>
  )
}

export function ScoreSettings({ items }: { items: Turn[] }) {
  const [field, select] = useState<Field>('schedule')
  return (
    <details className="moaScores">
      <summary>
        <ChartNoAxesColumn size={18} />
        분야별 점수와 평가 기준
        <ChevronRight size={16} />
      </summary>
      <select
        value={field}
        aria-label="점수 조회 분야"
        onChange={(e) => select(e.target.value as Field)}
      >
        {fields.map((f) => (
          <option key={f} value={f}>
            {benchmark[f].label}
          </option>
        ))}
      </select>
      <ScoreTable intent={field} items={items} />
      <p>도움돼요 60점 · 아쉬워요 30점 · 틀렸어요 0점. 같은 버튼을 다시 누르면 취소돼요.</p>
      <p>
        숫자와 시간을 확실히 비교할 수 있을 때만 일치 60점, 불일치 0점으로 기록해요. 내 평가가 있으면 그
        점수만 써요. 미평가는 평균에서 빼요.
      </p>
      <p>
        점수는 이 기기의 대화에 저장돼요. 연습 답변은 제외하고 기기 AI는 따로 집계해요. 대화를 지우면 그
        평가도 사라져요.
      </p>
    </details>
  )
}

export function RecordService({ turn, edit, busy }: Props) {
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(false)
  if (!eligible(turn) || turn.mode === 'gateway' || !turn.plan.prompt) return null
  const provider = names[turn.plan.provider]
  const save = async (value: string) => {
    const ok = await edit(
      (list) => list.map((t) => (t.id === turn.id ? recordAnswer(t, value) : t)),
      value ? '공식 답변을 이 기기에 기록했어요.' : '공식 답변과 평가를 지웠어요.',
    )
    if (ok) {
      setText('')
      setEditing(false)
    }
  }
  return (
    <div className="moaRecord">
      {turn.recorded && (
        <>
          <p className="label">{provider} · 직접 기록한 답변</p>
          <div className="pastedAnswer">{turn.recorded.answer}</div>
          <Feedback turn={turn} edit={edit} busy={busy} recorded />
        </>
      )}
      {editing ? (
        <>
          <p>
            {provider}에서 이 질문에 받은 답변만 붙여 넣으세요. 원문과 평가를 이 기기에 저장하며 다른
            곳에 보내지 않아요.
          </p>
          <textarea
            aria-label={provider + ' 공식 답변'}
            placeholder="답변 붙여넣기"
            value={text}
            rows={4}
            maxLength={8000}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="buttons">
            <button onClick={() => setEditing(false)}>취소</button>
            <button className="primary" disabled={busy || !text.trim()} onClick={() => void save(text)}>
              기록하고 검산
            </button>
          </div>
        </>
      ) : (
        <>
          <button
            className="recordButton"
            disabled={busy}
            onClick={() => {
              setText(turn.recorded?.answer ?? '')
              setEditing(true)
            }}
          >
            {provider} 답변 {turn.recorded ? '수정' : '직접 기록'} <ChevronRight size={15} />
          </button>
          {turn.recorded && (
            <button className="dropAnswer" disabled={busy} onClick={() => void save('')}>
              기록 삭제
            </button>
          )}
        </>
      )}
    </div>
  )
}
