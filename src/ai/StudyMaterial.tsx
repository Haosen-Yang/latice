import { lazy, Suspense, useState } from 'react'
import { price } from './pricing'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Turn } from './agent'
import type { Learning } from './learning'
import type { Source } from './sources'
import './learning.css'
const MindMap = lazy(() => import('./MindMap'))

const scopes = {
  selection: '选中文字',
  chapter: '当前章节或页',
  through: '已读范围',
  book: '本书',
  library: '已选图书',
  none: '仅问题',
}
export function UsageDetails({ turn }: { turn: Turn }) {
  const info = turn.report
  if (!info && !turn.steps.length) return null
  const values = info?.usage || []
  const total = values.reduce((sum, v) => sum + v.total, 0)
  const byBook = new Map<string, { title: string; passages: number; notes: number; cited: number }>()
  for (const source of turn.sources) {
    const row = byBook.get(source.bookId) || { title: source.title, passages: 0, notes: 0, cited: 0 }
    if (source.note) row.notes++
    else row.passages++
    if (turn.answer.includes('[' + source.id + ']')) row.cited++
    byBook.set(source.bookId, row)
  }
  const partial = values.length !== turn.calls
  return (
    <details className="ai-log ai-audit">
      <summary>
        {turn.steps.length ? turn.steps.length + ' 个步骤 · ' : ''}
        {turn.web ? '搜索 1 次 · ' + turn.calls + ' 次模型请求' : turn.calls + ' 次请求'}
        {values.length > 0 ? ' · ' + (partial ? '已报告 ' : '') + total.toLocaleString() + ' tokens' : ''}
        {info?.cost ? ' · ' + price(info.cost) : ''}
      </summary>
      {info && (
        <>
          <div>
            <strong>发送范围</strong>
            {scopes[info.scope]}
            {info.scope === 'library' ? ' ' + info.books + ' 本' : ''}
            {info.withNotes ? ' · 可查笔记' : ''}
            {info.history ? ' · 含最近 ' + info.history + ' 轮问答' : ''}
          </div>
          {[...byBook].map(([id, b]) => (
            <div key={id}>
              <span>{info.scope === 'selection' ? '选中片段' : '《' + b.title + '》'}</span>原文 {b.passages}{' '}
              段{b.notes ? ' · 笔记 ' + b.notes + ' 条' : ''} · 回答标注 {b.cited} 处
            </div>
          ))}
          {byBook.size > 0 && (
            <small>按本轮提供给模型的不同片段统计。引用编号仅表示出处，仍需核对原文。</small>
          )}
        </>
      )}
      {turn.steps.length > 0 && <strong>执行记录</strong>}
      {turn.steps.map((s, i) => (
        <div key={i}>
          {i + 1}. {s}
        </div>
      ))}
      {info && (
        <>
          <strong>模型用量</strong>
          {info.model && <div>{info.model}</div>}
          {values.length === 0 ? (
            <div>接口未返回用量</div>
          ) : (
            <>
              <div>
                {partial ? '有 ' + (turn.calls - values.length) + ' 次未返回用量，已报告 ' : '共 '}
                {total.toLocaleString()} tokens
              </div>
              {values.every((v) => v.input !== undefined && v.output !== undefined) && (
                <div>
                  输入 {values.reduce((s, v) => s + v.input!, 0).toLocaleString()} · 输出{' '}
                  {values.reduce((s, v) => s + v.output!, 0).toLocaleString()}
                </div>
              )}
            </>
          )}
          {info.cost && <div>模型费用{price(info.cost)}，按填写的单价估算，未含搜索费用和折扣。</div>}
          <small>仅统计接口返回值，费用以服务商账单为准。</small>
        </>
      )}
    </details>
  )
}

export function StudyMaterial({
  set,
  sources,
  jump,
  change,
  disabled,
  saveCard,
  undoCard,
  readonly,
  preferMap,
}: {
  set: Learning
  sources: Source[]
  jump: (s: Source) => void
  change: (set: Learning) => void
  disabled: boolean
  saveCard: (i: number) => void
  undoCard?: (i: number) => (() => void) | undefined
  readonly: boolean
  preferMap: boolean
}) {
  const [index, select] = useState(0)
  const [map, showMap] = useState(preferMap)
  const [shown, reveal] = useState(false)
  const answer = set.items[index]
  const quiz = set.kind === 'quiz'
  const source = sources.find((s) => s.id === answer.source)!
  const known = set.items.filter((i) => i.grade === 'known').length
  const again = set.items.filter((i) => i.grade === 'again').length
  const move = (i: number) => {
    select(i)
    reveal(false)
  }
  function grade(value: 'known' | 'again') {
    const items = set.items.map((x, i) => (i === index ? { ...x, grade: value } : x))
    change({ ...set, items })
    const next = items.findIndex((x) => !x.grade)
    if (next >= 0) move(next)
  }
  function reference(s: Source) {
    return (
      <button className="study-origin" onClick={() => jump(s)}>
        <span>
          [{s.id}] 《{s.title}》 · {s.label}
        </span>
        <ChevronRight size={15} />
      </button>
    )
  }
  return (
    <section className="ai-material" aria-label={quiz ? '自测题' : '知识提纲'}>
      {!quiz && (
        <div className="study-view" role="group" aria-label="提纲视图">
          <button aria-pressed={!map} onClick={() => showMap(false)}>
            文字提纲
          </button>
          <button aria-pressed={map} onClick={() => showMap(true)}>
            思维导图
          </button>
        </div>
      )}
      {(quiz || !map) && <h4>{set.title}</h4>}
      {!quiz && map ? (
        <Suspense fallback={<p>正在绘制导图…</p>}>
          <MindMap set={set} sources={sources} jump={jump} />
        </Suspense>
      ) : !quiz ? (
        set.items.map((x, i) => (
          <section key={i}>
            <b>
              {i + 1}. {x.prompt}
            </b>
            <p>{x.detail}</p>
            {reference(sources.find((s) => s.id === x.source)!)}
          </section>
        ))
      ) : (
        <>
          <div className="study-pages">
            <button aria-label="上一题" disabled={index === 0} onClick={() => move(index - 1)}>
              <ChevronLeft size={19} />
            </button>
            <span aria-live="polite">
              第 {index + 1} / {set.items.length} 题
            </span>
            <button
              aria-label="下一题"
              disabled={index === set.items.length - 1}
              onClick={() => move(index + 1)}
            >
              <ChevronRight size={19} />
            </button>
          </div>
          <p className="study-question">{answer.prompt}</p>
          <button className="study-toggle" aria-expanded={shown} onClick={() => reveal(!shown)}>
            {shown ? '收起答案' : '查看答案与解析'}
          </button>
          {shown && (
            <>
              <p>{answer.detail}</p>
              {reference(source)}
              {!readonly && (
                <div className="study-mark">
                  <button
                    disabled={disabled}
                    aria-pressed={answer.grade === 'again'}
                    onClick={() => grade('again')}
                  >
                    待复习
                  </button>
                  <button
                    disabled={disabled}
                    aria-pressed={answer.grade === 'known'}
                    onClick={() => grade('known')}
                  >
                    已掌握
                  </button>
                </div>
              )}
              <button
                className="study-toggle"
                disabled={disabled || answer.saved}
                onClick={() => saveCard(index)}
              >
                {answer.saved ? '已加入复习' : '将这道题存为复习卡'}
              </button>
              {answer.saved && undoCard?.(index) && (
                <button className="a7-undo" disabled={disabled} onClick={undoCard(index)}>
                  撤销这张复习卡
                </button>
              )}
            </>
          )}
          <div className="study-progress">
            <span>
              已掌握 {known} · 待复习 {again}
            </span>
            {again > 0 && (
              <button onClick={() => move(set.items.findIndex((x) => x.grade === 'again'))}>
                重练薄弱题
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
