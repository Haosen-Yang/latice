import { uiText } from '../i18n'
import { useRef, useState } from 'react'
import type { Undo } from './operations'
import { People } from './People'
import { includeRelations } from './relations'
import { Timeline, CompareGrid, WebCheck } from './ReviewTools'
import { comparisonNote, eventNote, comparison } from './story'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  NotebookPen,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react'
import { openWebSource } from '../ai-network'
import { answerWithLinks, engines, sourceUrl } from './web'
import type { Prefs } from '../Panels'
import type { Source } from './sources'
import { evidenceCheck } from './traces'
import { sourceText } from './web-evidence'
import { type Action, type Turn, themeNames } from './agent'
import { StudyMaterial, UsageDetails } from './StudyMaterial'
import { learningNote, referencedNote } from './learning'

type Jump = (s: Source) => void
function Cite({ source, jump }: { source: Source; jump: Jump }) {
  return (
    <button
      className="ai-cite"
      aria-label={uiText('查看引用 ') + source.id + '，' + source.label}
      title={source.label + ' · ' + (source.quote || source.note)}
      onClick={() => jump(source)}
    >
      {source.id}
    </button>
  )
}
export function answerText(text: string, format: (value: string) => React.ReactNode = (value) => value) {
  return text.split(/(\*\*[^*\n]+\*\*|^#{1,4} .+$)/gm).map((x, i) => {
    if (x.startsWith('**') && x.endsWith('**')) return <b key={i}>{format(x.slice(2, -2))}</b>
    if (/^#{1,4} /.test(x)) return <b key={i}>{format(x.replace(/^#+ /, ''))}</b>
    return format(x)
  })
}
function Response({ turn, jump }: { turn: Turn; jump: Jump }) {
  const cited = new Set<number>()
  const websites = new Set<number>()
  const withCitations = (text: string) =>
    text.split(/(\[网?\d{1,6}\])/g).map((x, i) => {
      if (!/^\[网?\d+\]$/.test(x)) return x
      const web = x.startsWith('[网')
      const index = Number(x.slice(web ? 2 : 1, -1))
      const site = web && turn.web?.sources[index - 1]
      const url = site && sourceUrl(site.url)
      if (url) {
        websites.add(index)
        return (
          <button
            key={i}
            className="ai-cite ai-web-cite"
            aria-label={uiText('打开网页引用 ') + index + '，' + url.hostname}
            title={url.hostname}
            onClick={() => openWebSource(url.href)}
          >
            {uiText('网')}{index}
          </button>
        )
      }
      const source = !web && turn.sources[index - 1]
      if (!source)
        return (
          <small key={i} className="ai-unverified">
            {x} {uiText('未核实')}
          </small>
        )
      cited.add(source.id)
      return <Cite key={i} source={source} jump={jump} />
    })
  const content = answerText(turn.answer, withCitations)
  const list = cited.size ? turn.sources.filter((s) => cited.has(s.id)) : turn.sources
  const citedBooks = new Set(turn.sources.filter((s) => cited.has(s.id)).map((s) => s.bookId)).size
  const cautions = evidenceCheck(
    turn.answer,
    turn.sources.map((s) => s.text + ' ' + (s.note || '')),
    turn.web?.sources.map(sourceText) ?? [],
  )
  return (
    <>
      <div className="answer">{content}</div>
      {!!cautions.length && (
        <div className="answer-check" role="note">
          {cautions.join('　')}
        </div>
      )}
      {!!turn.relations?.length && <People edges={turn.relations} sources={turn.sources} jump={jump} />}
      {turn.web && (
        <>
          <small className="source-distinction">{uiText('[数字] 可回到书中，[网数字] 可打开网页。')}</small>
          <WebCheck answer={turn.answer} web={turn.web} />
        </>
      )}
      {turn.web && (
        <details className="ai-refs ai-web-refs">
          <summary>
            {engines[turn.web.engine]} ·{' '}
            {websites.size ? uiText('网页引用 ') + websites.size + uiText(' 处') : uiText('回答未标明网页出处')}
          </summary>
          <small>{uiText('检索词')}　{turn.web.query}</small>
          {turn.web.sources.map((place, i) => {
            const url = sourceUrl(place.url)
            return (
              url && (
                <button key={url.href} onClick={() => openWebSource(url.href)}>
                  <strong className="cut">
                    {uiText('网')}{i + 1}　{place.title}
                  </strong>
                  <small>
                    {url.hostname} {place.date} {websites.has(i + 1) ? uiText(' · 已引用') : ''}
                    <ArrowUpRight size={14} />
                  </small>
                  {place.passages?.length ? (
                    place.passages.map((p) => (
                      <span className="a7-article" key={p.number}>
                        <small>{uiText('正文节选 · 第')} {p.number} {uiText('段')}</small>
                        {p.text}
                      </span>
                    ))
                  ) : (
                    <span>{uiText('摘要')}　{place.text}</span>
                  )}
                </button>
              )
            )
          })}
        </details>
      )}
      {turn.report?.scope === 'library' && turn.report.books > 1 && citedBooks < turn.report.books && (
        <small className="ai-unverified">
          {uiText('回答标注了')} {citedBooks} / {turn.report.books} {uiText('本书的出处，未标注的内容请再核对。')}
        </small>
      )}
      {list.length > 0 && (
        <details className="ai-refs">
          <summary>
            {cited.size ? uiText('查看引用') : uiText('参考片段，回答未标出处')} · {list.length}
          </summary>
          {list.map((s) => (
            <button key={s.id} onClick={() => jump(s)}>
              <strong className="cut">
                {s.id}　{s.title} · {s.label}
              </strong>
              <span>{s.note ? uiText('笔记 · ') + s.note : s.text}</span>
            </button>
          ))}
        </details>
      )}
    </>
  )
}
const labels = { size: '字号', line: '行距', theme: '背景', margin: '左右留白' }
function preview(patch: Partial<Prefs>) {
  return Object.entries(patch)
    .map(([k, v]) => labels[k as keyof typeof labels] + ' ' + (k === 'theme' ? themeNames[Number(v)] : v))
    .join('　')
}

type ResultProps = {
  pinControl?: React.ReactNode
  retry: (text: string) => void
  turn: Turn
  jump: Jump
  confirm: (action: Action) => Promise<void | Undo>
  change: (turn: Turn) => void
  disabled: boolean
  own?: boolean
  looseNote?: () => void
  saved?: boolean
}
export function Result({
  turn,
  retry,
  jump,
  confirm,
  change,
  disabled,
  own,
  looseNote,
  saved,
  pinControl,
}: ResultProps) {
  const [copied, copy] = useState(false)
  const [error, setError] = useState('')
  const [busy, wait] = useState(false)
  const receipts = useRef(new Map<string, Undo>())
  async function undo(a: Action, card?: number) {
    const key = turn.actions.indexOf(a) + ':' + (card ?? '')
    const receipt = receipts.current.get(key)
    if (!receipt || busy || disabled) return
    setError('')
    wait(true)
    try {
      await receipt()
      receipts.current.delete(key)
      if (a.kind === 'note' && a.learning && card !== undefined)
        replace(a, {
          ...a,
          learning: {
            ...a.learning,
            items: a.learning.items.map((x, j) => (j === card ? { ...x, saved: false } : x)),
          },
        })
      else replace(a, { ...a, status: undefined })
    } catch (e) {
      setError(e instanceof Error ? e.message : '未能撤销。')
    } finally {
      wait(false)
    }
  }
  function replace(action: Action, next: Action) {
    change({ ...turn, actions: turn.actions.map((a) => (a === action ? next : a)) })
  }
  async function apply(a: Action) {
    setError('')
    wait(true)
    try {
      const undo = await confirm(a)
      if (undo) receipts.current.set(turn.actions.indexOf(a) + ':', undo)
      replace(a, { ...a, status: 'saved' })
    } catch (e) {
      setError(e instanceof Error ? e.message : '未能保存。')
    } finally {
      wait(false)
    }
  }
  async function saveCard(a: Extract<Action, { kind: 'note' }>, i: number) {
    const set = a.learning!
    const item = set.items[i]
    if (item.saved || busy || disabled) return
    setError('')
    wait(true)
    try {
      const undo = await confirm({
        kind: 'card',
        source: turn.sources.find((s) => s.id === item.source)!,
        question: item.prompt,
        answer: item.detail,
      })
      if (undo) receipts.current.set(turn.actions.indexOf(a) + ':' + i, undo)
      replace(a, {
        ...a,
        learning: { ...set, items: set.items.map((x, j) => (j === i ? { ...x, saved: true } : x)) },
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法保存复习卡。')
    } finally {
      wait(false)
    }
  }
  const anchor = turn.sources.find((s) => turn.answer.includes('[' + s.id + ']')) || turn.sources[0]
  return (
    <div className="ai-turn">
      <div className="ai-question" data-long={turn.question.length > 22}>
        {turn.question}
      </div>
      <UsageDetails turn={turn} />
      <Response turn={turn} jump={jump} />
      {!!turn.trail?.length && (
        <Timeline
          events={turn.trail}
          sources={turn.sources}
          jump={jump}
          disabled={busy || disabled}
          draft={
            turn.actions.some((a) => a.kind === 'note' && !a.table && !a.learning && a.status !== 'dismissed')
              ? undefined
              : (items) => {
                  const source = turn.sources.find((s) => s.id === items[0]?.source)
                  if (source)
                    change({
                      ...turn,
                      actions: [
                        ...turn.actions,
                        {
                          kind: 'note',
                          source: { ...source, offset: items[0].offset, quote: items[0].quote },
                          note: eventNote(items, turn.sources),
                        },
                      ],
                    })
                }
          }
        />
      )}

      {turn.actions.map((a, i) => (
        <div className="ai-action" key={i}>
          <strong className="inline">
            {a.kind === 'layout' ? <SlidersHorizontal size={16} /> : <NotebookPen size={16} />}
            {a.kind === 'layout'
              ? uiText('排版建议 · ') + (own ? uiText('仅本书') : uiText('全局设置'))
              : a.kind === 'card'
                ? uiText('复习卡')
                : a.learning
                  ? a.learning.kind === 'quiz'
                    ? uiText('自测练习')
                    : uiText('知识提纲')
                  : a.table
                    ? uiText('对照表草稿')
                    : a.note
                      ? uiText('笔记草稿')
                      : uiText('添加书签')}
          </strong>
          {a.kind === 'layout' ? (
            <p>{preview(a.patch)}</p>
          ) : (
            <>
              <button
                className="ai-from"
                title={a.source.title + ' · ' + a.source.label}
                onClick={() => jump(a.source)}
              >
                <span className="cut">
                  {a.kind === 'note' && a.learning ? uiText('保存到 ') : ''}[{a.source.id}] {a.source.title} ·{' '}
                  {a.source.label}
                </span>
                <ChevronRight size={17} />
              </button>
              {a.kind === 'note' && !!a.links?.length && (
                <label className="a7-links">
                  <input
                    type="checkbox"
                    checked={!a.detached}
                    disabled={busy || disabled || !!a.status}
                    onChange={(e) => replace(a, { ...a, detached: !e.target.checked })}
                  />
                  {uiText('关联')} {a.links.length} {uiText('条原笔记，保留原文')}
                </label>
              )}
              {a.kind === 'card' ? (
                <>
                  {a.status ? (
                    <p>{a.question}</p>
                  ) : (
                    <textarea
                      className="field"
                      aria-label={uiText('修改卡片问题')}
                      rows={2}
                      value={a.question}
                      maxLength={500}
                      onChange={(e) => replace(a, { ...a, question: e.target.value })}
                    />
                  )}
                  <details>
                    <summary>{uiText('揭晓答案')}</summary>
                    {a.status ? (
                      <p>{a.answer}</p>
                    ) : (
                      <textarea
                        className="field"
                        aria-label={uiText('修改卡片答案')}
                        rows={4}
                        value={a.answer}
                        maxLength={1500}
                        onChange={(e) => replace(a, { ...a, answer: e.target.value })}
                      />
                    )}
                  </details>
                </>
              ) : a.table ? (
                <CompareGrid
                  table={a.table}
                  sources={turn.sources}
                  jump={jump}
                  disabled={busy || disabled || !!a.status}
                  update={(table) =>
                    replace(a, {
                      ...a,
                      table,
                      source: turn.sources.find((s) => s.id === table.rows[0].source) || a.source,
                      note: comparisonNote(table, turn.sources),
                    })
                  }
                />
              ) : a.learning ? (
                <StudyMaterial
                  set={a.learning}
                  preferMap={/导图|mind\s*map/i.test(turn.question)}
                  sources={turn.sources}
                  jump={jump}
                  change={(learning) =>
                    replace(a, { ...a, learning, note: learningNote(learning, turn.sources) })
                  }
                  disabled={disabled || busy || a.status === 'dismissed'}
                  readonly={!!a.status}
                  saveCard={(j) => void saveCard(a, j)}
                  undoCard={(j) => (receipts.current.has(i + ':' + j) ? () => void undo(a, j) : undefined)}
                />
              ) : a.status ? (
                <p>{a.note}</p>
              ) : (
                <textarea
                  className="field"
                  aria-label={uiText('修改 AI 笔记')}
                  placeholder={uiText('留空保存书签')}
                  rows={a.note ? 4 : 2}
                  value={a.note}
                  onChange={(e) => replace(a, { ...a, note: e.target.value })}
                />
              )}
            </>
          )}
          {a.status ? (
            <small className="inline">
              {a.status === 'saved' ? (
                <>
                  <Check size={17} />
                  {a.kind === 'layout' ? uiText('已应用') : uiText('已保存到书签笔记')}
                  {receipts.current.has(i + ':') && (
                    <button className="a7-undo" disabled={disabled || busy} onClick={() => void undo(a)}>
                      {a.kind === 'layout' ? uiText('撤销排版') : uiText('撤销保存')}
                    </button>
                  )}
                </>
              ) : (
                uiText('已忽略')
              )}
            </small>
          ) : (
            <div className="inline">
              <button
                disabled={
                  busy ||
                  disabled ||
                  (a.kind === 'card' && (!a.answer.trim() || !a.question.trim())) ||
                  (a.kind === 'note' && !!a.table && !comparison(a.table, turn.sources))
                }
                className="primary"
                onClick={() => apply(a)}
              >
                {a.kind === 'layout'
                  ? uiText('确认应用')
                  : a.kind === 'card'
                    ? uiText('保存为问答笔记')
                    : a.table
                      ? uiText('保存表格笔记')
                      : a.learning
                        ? uiText('整份存为笔记')
                        : uiText('确认保存')}
              </button>
              <button
                disabled={busy || disabled}
                className="secondary"
                onClick={() => replace(a, { ...a, status: 'dismissed' })}
              >
                {uiText('忽略')}
              </button>
            </div>
          )}
        </div>
      ))}
      {error && <p className="error">{uiText(error)}</p>}
      <div className="ai-turn-actions inline">
        <button
          className="inline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                answerWithLinks(includeRelations(turn.answer, turn.relations), turn.web),
              )
              copy(true)
            } catch {
              setError('浏览器未允许复制，请长按或选中文本后复制。')
            }
          }}
        >
          {copied ? <Check size={17} /> : <Copy size={17} />} {copied ? uiText('已复制') : uiText('复制')}
        </button>
        {!anchor && looseNote && (
          <button className="inline" disabled={disabled || busy || saved} onClick={looseNote}>
            {saved ? <Check size={17} /> : <NotebookPen size={17} />}
            {saved ? uiText('已存笔记') : uiText('转为笔记')}
          </button>
        )}
        {anchor && !turn.actions.some((a) => a.kind === 'note' && a.status !== 'dismissed') && (
          <button
            className="inline"
            disabled={disabled || busy}
            onClick={() =>
              change({
                ...turn,
                actions: [
                  ...turn.actions,
                  {
                    kind: 'note',
                    source: anchor,
                    note: referencedNote(
                      answerWithLinks(includeRelations(turn.answer, turn.relations), turn.web),
                      turn.sources,
                    ),
                  },
                ],
              })
            }
          >
            <NotebookPen size={17} />
            {uiText('转为笔记')}
          </button>
        )}
        <button
          className="inline"
          title={uiText('重新填写问题')}
          disabled={disabled}
          onClick={() => retry(turn.question)}
        >
          <RotateCcw size={17} />
          {uiText('再问')}
        </button>
        {pinControl}
      </div>
    </div>
  )
}
