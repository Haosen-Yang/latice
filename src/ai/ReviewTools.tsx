import { uiText } from '../i18n'
import { useState } from 'react'
import { ChevronRight, Trash2, Plus, PenLine } from 'lucide-react'
import type { Comparison, EventAnchor } from './story'
import { extendedTrail, timePhrase } from './story'
import type { Source } from './sources'
import type { WebResult } from './web'
import { checkWeb } from './corroboration'
import { citedStatements } from './web-evidence'

export function WebCheck({ answer, web }: { answer: string; web: WebResult }) {
  const result = checkWeb(answer, web.sources)
  const articles = web.sources.filter((s) => s.passages?.length).length
  const statements = citedStatements(answer, web.sources)
  const mismatch = statements.filter((s) => s.missing.length).length
  return (
    <div className="ax-check">
      <span>
        {web.articles
          ? uiText('正文 ') + articles + uiText(' 篇') + (articles < web.sources.length ? uiText(' · 其余仅有摘要') : '')
          : uiText('摘要来自 ') + result.sites + uiText(' 个不同站点')}{' '}
        {uiText('· 已引')} {result.used} {uiText('个站点')}
      </span>
      {result.cautions.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <small>
        {articles ? uiText('只核对了服务商返回的正文节选与摘要。') : uiText('只比对了检索摘要。')}{uiText('站点不同也可能引用同一来源。')}
      </small>
      {!!statements.length && (
        <details className="a7-statements">
          <summary>
            {uiText('核对引用 ·')} {statements.length} {uiText('条')}{mismatch ? '，' + mismatch + uiText(' 条须复核') : ''}
          </summary>
          {statements.map((s, i) => (
            <div key={i}>
              <p>{s.statement}</p>
              <small>
                {s.refs
                  .map((n) => '[网' + n + '] ' + (web.sources[n - 1].passages ? '正文' : '摘要'))
                  .join('　')}
              </small>
              {s.missing.length ? (
                <p>{uiText('未找到原句或数字')}　{s.missing.join('、')}</p>
              ) : s.hits.length ? (
                <p>{uiText('引语见')} {s.hits.map((h) => '[网' + h.ref + '] 第 ' + h.number + ' 段').join('、')}</p>
              ) : null}
            </div>
          ))}
          <small>{uiText('仅检查引语与数值是否出现，语境和事实仍需自行核实。')}</small>
        </details>
      )}
    </div>
  )
}

export function Timeline({
  events,
  sources,
  jump,
  draft,
  disabled,
}: {
  events: EventAnchor[]
  sources: Source[]
  jump: (s: Source) => void
  draft?: (items: EventAnchor[]) => void
  disabled: boolean
}) {
  const [actor, focus] = useState('')
  const [all, expand] = useState(false)
  const [include, setInclude] = useState(false)
  const complete = extendedTrail(events, sources)
  const active = include ? complete : events
  const names = [...new Set(active.map((e) => e.subject))]
  const filtered = actor ? active.filter((e) => e.subject === actor) : active
  const rows = all ? filtered : filtered.slice(0, 5)
  return (
    <section className="ax-timeline" aria-label={uiText('原文轨迹')}>
      <div className="ax-line-title">
        <strong>{actor || (names.length === 1 ? names[0] : uiText('原文轨迹'))}</strong>
        {draft && (
          <button type="button" disabled={disabled} onClick={() => draft(filtered)}>
            <PenLine size={15} />
            {uiText('整理成笔记')}
          </button>
        )}
      </div>
      {names.length > 1 && (
        <div className="people-rail" role="group" aria-label={uiText('筛选轨迹')}>
          {['', ...names].map((name) => (
            <button
              key={name}
              aria-pressed={name === actor}
              onClick={() => {
                focus(name)
                expand(false)
              }}
            >
              {name || uiText('全部')}
            </button>
          ))}
        </div>
      )}
      <small>{filtered.length} {uiText('条 · 按原文位置排列 · 点引文回到书中')}</small>
      {complete.length > events.length && (
        <button
          className="ax-show-more"
          aria-pressed={include}
          onClick={() => {
            setInclude(!include)
            expand(false)
          }}
        >
          {include ? uiText('仅看已整理的轨迹') : uiText('补看同名原文 ') + (complete.length - events.length) + uiText(' 处')}
        </button>
      )}
      {include && <small>{uiText('同名线索只来自本轮片段，可能指向不同的人。')}</small>}
      <ol>
        {rows.map((event) => {
          const source = sources.find((s) => s.id === event.source)
          if (!source) return null
          return (
            <li key={event.subject + '-' + event.source + '-' + event.offset}>
              <button
                aria-label={uiText('查看轨迹原文 ') + event.source + '，' + event.title}
                onClick={() => jump({ ...source, quote: event.quote, offset: event.offset })}
              >
                <span>
                  <small className="cut">
                    {timePhrase(event.quote) && timePhrase(event.quote) + ' · '}
                    {source.title} · {source.label} [{event.source}]
                  </small>
                  {event.title !== '原文线索' && <b>{event.title}</b>}
                  <span>「{event.quote}」</span>
                </span>
                <ChevronRight size={16} />
              </button>
            </li>
          )
        })}
      </ol>
      {filtered.length > 5 && (
        <button className="ax-show-more" onClick={() => expand(!all)}>
          {all ? uiText('收起') : uiText('展开全部 ') + filtered.length + uiText(' 条')}
        </button>
      )}
    </section>
  )
}

type GridProps = {
  table: Comparison
  sources: Source[]
  jump: (s: Source) => void
  update: (next: Comparison) => void
  disabled: boolean
}
export function CompareGrid({ table, sources, jump, update, disabled }: GridProps) {
  const [edit, change] = useState(false)
  const [active, pick] = useState(0)
  const index = Math.min(active, table.rows.length - 1)
  const row = table.rows[index]
  const editing = !disabled && edit
  function setRow(patch: Partial<Comparison['rows'][number]>) {
    update({ ...table, rows: table.rows.map((r, i) => (i === index ? { ...r, ...patch } : r)) })
  }
  return (
    <section className="ax-grid">
      <div className="ax-line-title">
        <strong>{table.title}</strong>
        {!disabled && <button onClick={() => change(!edit)}>{editing ? uiText('收起编辑') : uiText('编辑表格')}</button>}
      </div>
      {editing ? (
        <div className="ax-grid-edit">
          <label>
            {uiText('标题')}
            <input
              value={table.title}
              maxLength={80}
              onChange={(e) => update({ ...table, title: e.target.value })}
            />
          </label>
          <label>
            {uiText('当前行')}
            <select value={index} onChange={(e) => pick(Number(e.target.value))}>
              {table.rows.map((r, i) => (
                <option key={i} value={i}>
                  {uiText('第')} {i + 1} {uiText('行 ·')} {r.cells[0].slice(0, 16)}
                </option>
              ))}
            </select>
          </label>
          {table.columns.map((label, i) => (
            <div key={i} className="ax-grid-cell">
              <input
                aria-label={uiText('第 ') + (i + 1) + uiText(' 列标题')}
                maxLength={28}
                value={label}
                onChange={(e) =>
                  update({ ...table, columns: table.columns.map((v, j) => (i === j ? e.target.value : v)) })
                }
              />
              <textarea
                aria-label={uiText('第 ') + (index + 1) + uiText(' 行 ') + uiText(label)}
                rows={2}
                maxLength={220}
                value={row.cells[i]}
                onChange={(e) => setRow({ cells: row.cells.map((c, j) => (i === j ? e.target.value : c)) })}
              />
            </div>
          ))}
          <label>
            {uiText('出处')}
            <select value={row.source} onChange={(e) => setRow({ source: Number(e.target.value) })}>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.id}] {s.title} · {s.label}
                </option>
              ))}
            </select>
          </label>
          <div className="ax-line-title">
            <button
              disabled={table.rows.length >= 18}
              onClick={() => {
                pick(table.rows.length)
                update({
                  ...table,
                  rows: [...table.rows, { source: row.source, cells: table.columns.map(() => '') }],
                })
              }}
            >
              <Plus size={16} />
              {uiText('增行')}
            </button>
            <button
              disabled={table.rows.length <= 1}
              onClick={() => update({ ...table, rows: table.rows.filter((_, i) => i !== index) })}
            >
              <Trash2 size={16} />
              {uiText('删行')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ax-table-scroll">
            <table>
              <thead>
                <tr>
                  {table.columns.map((c, i) => (
                    <th key={i}>{c}</th>
                  ))}
                  <th>{uiText('出处')}</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => {
                  const s = sources.find((x) => x.id === r.source)
                  return (
                    <tr key={i}>
                      {r.cells.map((c, j) => (
                        <td key={j}>{c}</td>
                      ))}
                      <td>
                        {s && (
                          <button aria-label={uiText('查看表格原文 ') + r.source} onClick={() => jump(s)}>
                            [{r.source}]
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <small>{uiText('左右滑动看全表。保存后可以继续编辑 Markdown。')}</small>
        </>
      )}
    </section>
  )
}
