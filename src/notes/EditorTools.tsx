import { uiText } from '../i18n'
import { useMemo, useState, useLayoutEffect, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronDown,
  ChevronUp,
  Replace,
  Rows3,
  CalendarClock,
  Copy,
  Search,
  Pin,
  PinOff,
  Trash2,
  X,
  Image as ImageIcon,
  NotebookPen,
  SquarePen,
  Undo2,
  ArchiveRestore,
} from 'lucide-react'
import { Drawer } from '../Panels'
import { findText, replaceText } from './documentText'
import { taskCounts } from './writingText'
import { composing } from '../keyboard'

// Select a match in the native editor so the OS can scroll the caret into view.
export function TextSearch({
  value,
  change,
  editor,
  close,
}: {
  value: string
  change: (next: string) => void
  editor: RefObject<HTMLTextAreaElement | null>
  close: () => void
}) {
  const [term, setTerm] = useState('')
  const [replacement, replace] = useState('')
  const [cursor, move] = useState(0)
  const matches = useMemo(() => findText(value, term), [value, term])
  const idx = cursor < matches.length ? cursor : 0
  const match = matches[idx]
  function focus(index: number) {
    if (!matches.length) return
    const n = (index + matches.length) % matches.length
    move(n)
    const target = matches[n]
    editor.current?.focus()
    editor.current?.setSelectionRange(target.at, target.end)
  }
  useLayoutEffect(() => {
    if (match) editor.current?.setSelectionRange(match.at, match.end)
  }, [editor, match])
  function apply(all = false) {
    if (!match) return
    const next = replaceText(value, all ? matches : [match], replacement)
    change(next)
    const following = findText(next, term).findIndex((m) => m.at >= match.at + replacement.length)
    move(following < 0 || all ? 0 : following)
  }
  return (
    <div
      className="en-search"
      onKeyDown={(e) => {
        if (composing(e.nativeEvent)) return
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
          e.preventDefault()
          focus(idx + (e.shiftKey ? -1 : 0))
        }
      }}
    >
      <div>
        <Search size={19} />
        <input
          aria-label={uiText('查找正文')}
          placeholder={uiText('查找正文')}
          autoFocus
          value={term}
          onChange={(e) => {
            setTerm(e.target.value)
            move(0)
          }}
        />
        <small role="status">{term && (matches.length ? idx + 1 + ' / ' + matches.length : uiText('无结果'))}</small>
        <button aria-label={uiText('上一个匹配')} disabled={!match} onClick={() => focus(idx - 1)}>
          <ChevronUp />
        </button>
        <button aria-label={uiText('下一个匹配')} disabled={!match} onClick={() => focus(idx + 1)}>
          <ChevronDown />
        </button>
        <button aria-label={uiText('关闭查找')} onClick={close}>
          <X />
        </button>
      </div>
      <div>
        <Replace size={19} />
        <input
          aria-label={uiText('替换内容')}
          placeholder={uiText('替换为')}
          value={replacement}
          onChange={(e) => replace(e.target.value)}
        />
        <button disabled={!match} onClick={() => apply()}>
          {uiText('替换')}
        </button>
        <button disabled={!match} onClick={() => apply(true)}>
          {uiText('全部替换')}
        </button>
      </div>
      {match && (
        <p className="en-match">
          {match.at > 8 && '…'}
          {value.slice(Math.max(0, match.at - 8), match.at)}
          <mark>{value.slice(match.at, match.end)}</mark>
          {value.slice(match.end, match.end + 18)}
        </p>
      )}
    </div>
  )
}

type Props = {
  arrange?: () => void
  position?: () => void
  scan?: () => void
  versions?: () => void
  close: () => void
  existing: boolean
  content: boolean
  text: string
  pinned?: boolean
  pin: () => void
  find: () => void
  today: () => void
  again: () => void
  canClear: boolean
  clear: () => void
  recover?: () => void
  defer: () => void
  discard: () => void
  notify: (s: string) => void
}
export function NoteMenu(props: Props) {
  const { close, text, existing, pinned } = props
  const tasks = taskCounts(text)
  const [confirm, ask] = useState(false)
  const [warning, report] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      close()
      props.notify('已复制文字')
    } catch {
      report('无法访问剪贴板，请长按正文复制。')
    }
  }
  function run(action: () => void) {
    close()
    action()
  }
  return createPortal(
    <div onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      <Drawer
        kind="editor-menu"
        title={confirm ? uiText('放弃修改？') : uiText('笔记选项')}
        short
        close={close}
        back={confirm ? () => ask(false) : undefined}
      >
        <div className="en-menu">
          {confirm ? (
            <>
              <p>
                {existing ? uiText('会清除本条草稿，保留上次保存的笔记。') : uiText('会删除当前草稿，其他笔记不会受影响。')}
              </p>
              <button className="en-destructive" onClick={() => run(props.discard)}>
                <Trash2 />
                {uiText('确认放弃')}
              </button>
              <button onClick={close}>
                <NotebookPen />
                {uiText('继续编辑')}
              </button>
            </>
          ) : (
            <>
              <p>
                {Array.from(text.replace(/\s/g, '')).length} {uiText('字符')}
                {tasks.total > 0 ? uiText(' · 已完成 ') + tasks.done + ' / ' + tasks.total + uiText(' 项') : ''}
              </p>
              <button onClick={() => run(props.pin)}>
                {pinned ? <PinOff /> : <Pin />}
                {pinned ? uiText('取消置顶') : uiText('置顶笔记')}
              </button>
              {props.arrange && (
                <button onClick={() => run(props.arrange!)}>
                  <Rows3 />
                  {uiText('图文排版')}
                </button>
              )}
              {props.position && (
                <button onClick={() => run(props.position!)}>
                  <ImageIcon />
                  {uiText('在手写页放置图片')}
                </button>
              )}
              {props.scan && (
                <button onClick={() => run(props.scan!)}>
                  <NotebookPen />
                  {uiText('识别图片与手写')}
                </button>
              )}
              {props.versions && (
                <button onClick={() => run(props.versions!)}>
                  <CalendarClock />
                  {uiText('版本历史')}
                </button>
              )}
              <button onClick={() => run(props.find)}>
                <Search />
                {uiText('查找与替换')}
              </button>
              <button onClick={() => run(props.today)}>
                <CalendarClock />
                {uiText('插入日期和时间')}
              </button>
              <button onClick={copy} disabled={!text}>
                <Copy />
                {uiText('复制全部文字')}
              </button>
              {warning && <p role="alert">{uiText(warning)}</p>}
              {!existing && (
                <button disabled={!props.content} onClick={() => run(props.again)}>
                  <SquarePen />
                  {uiText('存后新建')}
                </button>
              )}
              <button onClick={() => run(props.defer)}>
                <NotebookPen />
                {uiText('暂存草稿并退出')}
              </button>
              {props.recover ? (
                <button onClick={() => run(props.recover!)}>
                  <Undo2 />
                  {uiText('撤销清空')}
                </button>
              ) : (
                props.canClear && (
                  <button onClick={() => run(props.clear)}>
                    <ArchiveRestore />
                    {uiText('清空草稿')}
                  </button>
                )
              )}
              <button className="en-destructive" onClick={() => ask(true)}>
                <Trash2 />
                {uiText('放弃修改')}
              </button>
            </>
          )}
        </div>
      </Drawer>
    </div>,
    document.body,
  )
}
