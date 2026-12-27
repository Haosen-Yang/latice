import { uiText, interfaceLocale } from '../i18n'
import { android } from '../android'
import { useEffect, useState, type ReactNode } from 'react'
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Search,
  MessagesSquare,
  TextQuote,
  Pencil,
  Plus,
  Share,
  Trash2,
} from 'lucide-react'
import { answerText } from './Results'
import { saveFile } from '../harmony/platform'
import { readJson } from '../library'
import { erase, listChats, markdown, newId, pin, type Chat } from './history'

function Back({ children, back }: { children: ReactNode; back: () => void }) {
  return (
    <button className={android ? 'inline ai-back back-level' : 'inline ai-back'} onClick={back}>
      <ChevronLeft size={18} />
      {children}
    </button>
  )
}

function Delete({ name, remove }: { name: string; remove: () => void }) {
  const [asking, ask] = useState(false)
  return asking ? (
    <div className="inline ai-confirm">
      <button onClick={() => ask(false)}>{uiText('取消')}</button>
      <button className="ai-delete" onClick={remove}>
        {uiText('确认')}{name}
      </button>
    </div>
  ) : (
    <button className="inline ai-delete" aria-label={name} title={name} onClick={() => ask(true)}>
      <Trash2 size={19} /> <span>{name}</span>
    </button>
  )
}

type HistoryProps = {
  context?: string
  current?: Chat
  back: () => void
  resume: (chat: Chat) => void
  updated: () => void
}
export function Conversations({ context, current, back, resume, updated }: HistoryProps) {
  const [rows, list] = useState<Chat[]>()
  const [selected, open] = useState<Chat>()
  const [saving, save] = useState(false)
  const [error, report] = useState('')
  const [filter, limit] = useState<'here' | 'all' | 'saved'>(context ? 'here' : 'all')
  const here = filter === 'here'
  const [query, search] = useState('')
  useEffect(() => {
    listChats().then(list, () => report('无法读取本机对话，请检查浏览器的存储权限。'))
  }, [])
  const term = query.trim().toLowerCase()
  const filtered = rows?.filter(
    (row) =>
      (!here || row.context === context) &&
      (filter !== 'saved' || row.saved) &&
      (!term ||
        row.label.toLowerCase().includes(term) ||
        row.turns.some(
          (t) => t.question.toLowerCase().includes(term) || t.answer.toLowerCase().includes(term),
        )),
  )
  async function remove() {
    try {
      await erase(selected)
      list(selected ? rows!.filter((r) => r.id !== selected.id) : [])
      updated()
      report('')
      open(undefined)
    } catch {
      report('未能删除，请检查本机存储。')
    }
  }
  async function retain(chat: Chat) {
    save(true)
    try {
      const next = await pin(chat)
      list(rows!.map((r) => (r.id === chat.id ? next : r)))
      open(next)
      updated()
      report('')
    } catch {
      report('未能保留对话，请检查可用空间或重新打开对话记录。')
    } finally {
      save(false)
    }
  }
  function download(chat: Chat) {
    const name = '阅读对话-' + chat.time + '.md'
    saveFile(name, new Blob([markdown(chat)], { type: 'text/markdown;charset=utf-8' }))
  }
  if (selected)
    return (
      <div className="ai-collection ai-detail">
        <div className="row">
          <Back
            back={() => {
              open(undefined)
              report('')
            }}
          >
            {uiText('对话记录')}
          </Back>
          <button className="inline" onClick={() => download(selected)}>
            <Share size={17} />
            {uiText('导出 Markdown')}
          </button>
        </div>
        <h3>{selected.label}</h3>
        <p className="hint">
          {selected.provider} · {new Date(selected.time).toLocaleString(interfaceLocale())}
        </p>
        <div className="ai-session-menu">
          {selected.saved ? (
            <span className="inline">
              <Bookmark size={16} fill="currentColor" />
              {uiText('已保留在本机')}
            </span>
          ) : (
            <button className="inline" disabled={saving} onClick={() => retain(selected)}>
              <Bookmark size={16} />
              {uiText('保留在本机')}
            </button>
          )}
          <Delete name="删除对话" remove={remove} />
        </div>
        <p className="hint">{uiText('保留后，问答、引用片段和后续追问会以明文保存在本机。导出包含问答及引用。')}</p>
        {context === selected.context ? (
          <button className="primary" onClick={() => resume(selected)}>
            {uiText('继续对话')}
          </button>
        ) : (
          <p className="hint">
            {context
              ? uiText('切回原书、相同范围、笔记权限和模型后可续问。')
              : uiText('应用对应接口设置后，回到相同范围即可续问。')}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {uiText(error)}
          </p>
        )}
        {selected.turns.map((t, i) => (
          <section key={i} className="ai-snapshot">
            <strong>{t.question}</strong>
            <p>{answerText(t.answer)}</p>
            {t.sources
              .filter((s) => t.answer.includes('[' + s.id + ']'))
              .map((s) => (
                <details key={s.id}>
                  <summary>
                    [{s.id}] {s.title} · {s.label}
                  </summary>
                  <p>{s.note || s.text}</p>
                </details>
              ))}
          </section>
        ))}
      </div>
    )
  return (
    <div className="ai-collection">
      <div className="row">
        <Back back={back}>{uiText('返回')}</Back>
        {!!rows?.length && <Delete name="清空全部对话" remove={remove} />}
      </div>
      <label className="ai-find">
        <Search size={18} />
        <input
          type="search"
          aria-label={uiText('搜索对话')}
          placeholder={uiText('搜索书名、问题或回答')}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      {(!!context || android) && (
        <div className="choices">
          {!!context && (
            <button aria-pressed={here} className={here ? 'chosen' : ''} onClick={() => limit('here')}>
              {uiText('当前范围')}
            </button>
          )}
          <button
            aria-pressed={filter === 'all'}
            className={filter === 'all' ? 'chosen' : ''}
            onClick={() => limit('all')}
          >
            {uiText('全部对话')}
          </button>
          {android && (
            <button
              aria-pressed={filter === 'saved'}
              className={filter === 'saved' ? 'chosen' : ''}
              onClick={() => limit('saved')}
            >
              {uiText('已保留')}
            </button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="error">
          {uiText(error)}
        </p>
      )}
      {filtered?.map((r) => (
        <button className="ai-collection-row" key={r.id} onClick={() => open(r)}>
          <span>
            <strong className="cut">{r.turns[0].question}</strong>
            <small className="cut">{r.label}</small>
            <small>
              {r.id === current?.id ? uiText('当前 · ') : ''}
              {r.turns.length} {uiText('轮 ·')} {new Date(r.time).toLocaleDateString(interfaceLocale())}
            </small>
          </span>
          {r.saved && <Bookmark size={15} fill="currentColor" aria-label={uiText('已保留')} />}
          <ChevronRight size={16} />
        </button>
      ))}
      {filtered?.length === 0 && (
        <div className="ai-empty">
          <MessagesSquare />
          <strong>{term ? uiText('没有匹配的对话') : filter === 'saved' ? uiText('还没有保留的对话') : uiText('还没有对话')}</strong>
        </div>
      )}
      <p className="hint">
        {uiText('默认仅保留本页最近 20 段对话。打开记录可导出或选择「保留在本机」，刷新后仍可查看。')}
      </p>
    </div>
  )
}

type Prompt = { id: string; name: string; text: string }
const promptKey = 'moyu-my-prompts'
export function Templates({
  back,
  fill,
  draft,
}: {
  back: () => void
  fill?: (text: string) => void
  draft: string
}) {
  const [items, list] = useState(() => readJson<Prompt[]>(promptKey, []))
  const [editing, edit] = useState<Prompt>()
  const [error, report] = useState('')
  function save(next?: Prompt) {
    const all = readJson<Prompt[]>(promptKey, []).filter((item) => item.id !== editing?.id)
    if (next) all.unshift({ ...next, name: next.name.trim(), text: next.text.trim() })
    try {
      localStorage.setItem(promptKey, JSON.stringify(all))
      list(all)
      edit(undefined)
      report('')
    } catch {
      report('保存失败，请检查可用空间。')
    }
  }
  if (editing)
    return (
      <div className="ai-collection">
        <div className="row">
          <Back
            back={() => {
              edit(undefined)
              report('')
            }}
          >
            {uiText('取消')}
          </Back>
          <button
            className="text-btn"
            disabled={!editing.name.trim() || !editing.text.trim()}
            onClick={() => save(editing)}
          >
            {uiText('保存提示词')}
          </button>
        </div>
        <label>
          {uiText('名称')}
          <input
            className="field"
            maxLength={40}
            placeholder={uiText('如 论文速读')}
            value={editing.name}
            onChange={(e) => edit({ ...editing, name: e.target.value })}
          />
        </label>
        <label>
          {uiText('提示词')}
          <textarea
            className="field"
            rows={7}
            maxLength={6000}
            placeholder={uiText('如 总结研究问题、方法、证据和局限，各附一处原文。')}
            value={editing.text}
            onChange={(e) => edit({ ...editing, text: e.target.value })}
          />
        </label>
        {android && <span className="ai-char-count">{editing.text.length} / 6000</span>}
        <p className="hint">{uiText('提示词以明文保存在本机，所有书共用。请勿填入密钥或敏感信息。')}</p>
        {error && (
          <p className="error" role="alert">
            {uiText(error)}
          </p>
        )}
        {items.some((i) => i.id === editing.id) && <Delete name="删除提示词" remove={() => save()} />}
      </div>
    )
  return (
    <div className="ai-collection">
      <div className="row">
        <Back back={back}>{uiText('返回')}</Back>
        <button className="inline" onClick={() => edit({ id: newId(), name: '', text: draft })}>
          <Plus size={17} />
          {uiText('新建提示词')}
        </button>
      </div>
      <p className="hint">
        {fill ? uiText('点选后填入提问框，确认内容和范围后再发送。') : uiText('应用接口设置后，可在提问框中使用提示词。')}
        {draft && uiText('新建时会预填当前问题。')}
      </p>
      {android && !items.length && !draft && (
        <div className="ai-examples">
          <h3>{uiText('从示例开始')}</h3>
          {[
            ['精读一段', '解释这段话的核心观点，指出其中最容易被误解的地方，并引用原文。'],
            ['梳理论证', '列出作者的主要论点和论据，区分事实、假设和推论。'],
            ['读后自测', '围绕刚读的内容提出三个问题，等我作答再给出反馈。'],
          ].map(([name, text]) => (
            <button
              key={name}
              className="ai-collection-row"
              onClick={() => edit({ id: newId(), name, text })}
            >
              <span>
                <strong>{name}</strong>
                <small className="cut">{text}</small>
              </span>
              <ChevronRight size={17} />
            </button>
          ))}
        </div>
      )}
      {!items.length && (!android || draft) && (
        <div className="ai-empty">
          <TextQuote />
          <strong>{uiText('还没有提示词')}</strong>
          <p className="hint">{uiText('把常问的问题存下来，下次读书可以直接用。')}</p>
        </div>
      )}
      {items.map((item) => (
        <div className="ai-prompt-row" key={item.id}>
          <button className="ai-collection-row" onClick={() => (fill ? fill(item.text) : edit(item))}>
            <span>
              <strong className="cut">{item.name}</strong>
              <small className="cut">{item.text}</small>
            </span>
          </button>
          <button className="icon" title={uiText('编辑提示词「') + item.name + '」'} onClick={() => edit(item)}>
            <Pencil size={17} />
          </button>
        </div>
      ))}
    </div>
  )
}
