import { uiText } from '../i18n'
import { useState } from 'react'
import {
  FolderCog,
  Search,
  Trash2,
  Check,
  Link2,
  Image,
  PenLine,
  CalendarDays,
  ListChecks,
  Pin,
} from 'lucide-react'
import { Drawer } from '../Drawer'
import { smartMatches, type Rule } from './smart'
import type { Book } from '../library'
import type { Entry } from './review'

const types = [
  ['pen', '含手写', PenLine],
  ['photo', '含图片', Image],
  ['task', '未完成待办', ListChecks],
  ['linked', '有关联', Link2],
  ['recent', '近七天编辑', CalendarDays],
  ['pin', '已置顶', Pin],
] as const

export function SmartEditor({
  initial,
  rules,
  all,
  books,
  save,
  close,
  back,
}: {
  initial: Rule
  rules: Rule[]
  all: Entry[]
  books: readonly Book[]
  save: (updated: Rule[], name?: string) => void
  close: () => void
  back: () => void
}) {
  const [name, rename] = useState(initial.name)
  const [query, search] = useState(initial.query)
  const [chosen, choose] = useState(initial.types)
  const draft = { name: name.trim(), query: query.trim(), types: chosen }
  const existing = rules.some((r) => r !== initial && r.name === draft.name)
  const valid = draft.name && (draft.query || draft.types.length) && !existing
  const count = smartMatches(all, books, draft).length
  function submit() {
    if (!valid) return
    save(initial.name ? rules.map((r) => (r === initial ? draft : r)) : [...rules, draft], draft.name)
  }
  return (
    <Drawer
      kind="notebook"
      short
      title={initial.name ? uiText('编辑智能笔记本') : uiText('新建智能笔记本')}
      close={close}
      back={back}
      action={
        <button
          type="button"
          aria-label={uiText('保存智能笔记本')}
          className="note-save"
          disabled={!valid}
          onClick={submit}
        >
          <Check />
        </button>
      }
    >
      <form
        className="nt-lines nt-smart"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <label className="nt-name">
          <FolderCog />
          <input
            aria-label={uiText('智能笔记本名称')}
            autoFocus
            placeholder={uiText('名称')}
            maxLength={40}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <label className="nt-name">
          <Search />
          <input
            type="search"
            aria-label={uiText('智能笔记本关键词')}
            placeholder={uiText('关键词或 #标签，空格分隔')}
            maxLength={120}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {existing && <p role="alert">{uiText('请换一个名称。')}</p>}
        <h3>{uiText('同时满足 ·')} {count} {uiText('条')}</h3>
        {types.map(([type, label, Icon]) => (
          <button
            type="button"
            key={type}
            aria-pressed={chosen.includes(type)}
            onClick={() =>
              choose(chosen.includes(type) ? chosen.filter((t) => t !== type) : [...chosen, type])
            }
          >
            <Icon />
            {uiText(label)}
            {chosen.includes(type) && <Check className="nt-check" />}
          </button>
        ))}
        <p>{uiText('输入关键词或选择条件，自动归集匹配的笔记。规则保存在本机，原笔记位置不变。')}</p>
        {!!initial.name && (
          <button
            type="button"
            className="nt-danger"
            onClick={() => save(rules.filter((r) => r !== initial))}
          >
            <Trash2 />
            {uiText('移除规则，保留笔记')}
          </button>
        )}
      </form>
    </Drawer>
  )
}
