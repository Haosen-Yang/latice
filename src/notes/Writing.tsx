import { uiText } from '../i18n'
import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import {
  Bold,
  Check,
  Code,
  Ellipsis,
  Eye,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  AlignLeft,
  Rows3,
  Quote,
  Strikethrough,
  Highlighter,
  TextCursorInput,
  Underline,
  Type,
} from 'lucide-react'
import { appleKeyboard, composing } from '../keyboard'
import { continueList, formatText, noteLines, templates, shortcuts, keyboardFormat } from './writingText'
import { liveEditor, focusText } from './LiveText'
import { PhotoStrip } from './Photos'
import type { Article } from './paragraphs'
import './writing.css'
import { Table2, Sigma } from 'lucide-react'
import { InsertBlock } from './InsertBlock'
import { FormulaView } from './FormulaView'
import { blockFor, findTables, formulas, writeBlock, type NoteBlock } from './study-blocks'
import './study-blocks.css'

export { taskCounts } from './writingText'

// A small set of text-only Markdown spans. HTML, URLs and images are inert, even in imported notes.
function highlight(s: string, term: string) {
  if (!term) return s
  const result: ReactNode[] = []
  const lower = s.toLowerCase()
  let cursor = 0
  for (let index = lower.indexOf(term); index !== -1; index = lower.indexOf(term, cursor)) {
    result.push(s.slice(cursor, index), <mark key={index}>{s.slice(index, index + term.length)}</mark>)
    cursor = index + term.length
  }
  return result.length ? [...result, s.slice(cursor)] : s
}

function rich(s: string, term: string, withMath = true): ReactNode {
  const result: ReactNode[] = []
  let cursor = 0
  if (withMath) {
    const matches = formulas(s)
    if (matches.length) {
      for (const m of matches) {
        result.push(
          rich(s.slice(cursor, m.from), term, false),
          <FormulaView key={m.from} source={m.source} />,
        )
        cursor = m.to
      }
      result.push(rich(s.slice(cursor), term, false))
      return result
    }
  }
  for (const part of s.matchAll(/(`|\*\*\*|\*\*|\*|~~|==|\+\+)(.+?)\1/g)) {
    const content = highlight(part[2], term)
    const tag = part[1]
    result.push(
      highlight(s.slice(cursor, part.index), term),
      tag === '`' ? (
        <code key={part.index}>{content}</code>
      ) : tag === '++' ? (
        <u key={part.index}>{content}</u>
      ) : tag === '==' ? (
        <mark key={part.index}>{content}</mark>
      ) : tag === '~~' ? (
        <del key={part.index}>{content}</del>
      ) : tag === '*' ? (
        <em key={part.index}>{content}</em>
      ) : (
        <strong key={part.index}>{tag === '***' ? <em>{content}</em> : content}</strong>
      ),
    )
    cursor = part.index! + part[0].length
  }
  result.push(highlight(s.slice(cursor), term))
  return result
}

export function Written({
  text,
  term = '',
  photos,
  photoLines,
  photoSizes,
  onTask,
  onBlock,
  limit,
}: {
  text: string
  photos?: string[]
  photoLines?: number[]
  photoSizes?: number[]
  term?: string
  onTask?: (text: string) => void
  onBlock?: (b: NoteBlock) => void
  limit?: number
}) {
  const query = term.toLowerCase()
  const shortened = limit !== undefined && text.length > limit
  const body = shortened ? text.slice(0, limit).replace(/[\ud800-\udbff]$/, '') : text
  const rows: number[] = []
  const tables = findTables(body)
  let skip = -1
  const rendered = Array.from(
    noteLines(body),
    ({ offset, row, prefix, code, indent, checkbox, done, text: line }) => {
      if (photos?.length) rows.push(row)
      if (row <= skip) return <span key={offset} hidden />
      const table = tables.get(row)
      if (table) {
        skip = table.last
        return (
          <span key={offset} className="jn-figure">
            <span role="table" className="jn-table">
              {table.data.rows.map((cells, i) => (
                <span key={i} role="row">
                  {cells.map((cell, j) => (
                    <span
                      key={j}
                      role={i ? 'cell' : 'columnheader'}
                      style={{ textAlign: table.data.align[j] }}
                    >
                      {rich(cell, query)}
                    </span>
                  ))}
                </span>
              ))}
            </span>
            {onBlock && (
              <button type="button" onClick={() => onBlock(table)}>
                {uiText('编辑表格')}
              </button>
            )}
          </span>
        )
      }
      if (!code && !prefix && line.startsWith('$$')) {
        const math = formulas(line, offset)[0]
        if (math && !math.inline && math.to === offset + line.length)
          return (
            <span key={offset} className="jn-figure">
              <span className="jn-equation">
                <FormulaView source={math.source} />
              </span>
              {onBlock && (
                <button type="button" onClick={() => onBlock(math)}>
                  {uiText('编辑公式')}
                </button>
              )}
            </span>
          )
      }
      if (!code && !prefix && /^-{3,}$/.test(line.trim()))
        return <span key={offset} role="separator" className="wt-divider" />
      const content = code ? highlight(line, query) : rich(line, query)
      if (checkbox !== undefined) {
        return (
          <span
            key={offset}
            style={indent ? { marginInlineStart: indent + 'em' } : undefined}
            className="wt-task"
            data-done={done}
          >
            <button
              type="button"
              role="checkbox"
              aria-checked={done}
              aria-label={line || uiText('待办事项')}
              disabled={!onTask}
              onClick={(e) => {
                e.stopPropagation()
                onTask?.(text.slice(0, checkbox) + (done ? ' ' : 'x') + text.slice(checkbox + 1))
              }}
            >
              <span>{done && <Check size={13} strokeWidth={3.2} />}</span>
            </button>
            <span>{content}</span>
          </span>
        )
      }
      if (prefix.startsWith('#'))
        return (
          <strong key={offset} className="wt-heading" data-level={prefix.length}>
            {content}
          </strong>
        )
      if (code)
        return (
          <code key={offset} className="wt-source">
            {content}
          </code>
        )
      if (prefix === '>')
        return (
          <span key={offset} className="wt-quote">
            {content}
          </span>
        )
      if (prefix)
        return (
          <span
            key={offset}
            style={indent ? { marginInlineStart: indent + 'em' } : undefined}
            className="wt-bullet"
          >
            <span>{/^[-*+]$/.test(prefix) ? '•' : prefix}</span>
            <span>{content}</span>
          </span>
        )
      return <span key={offset}>{content || <br />}</span>
    },
  )
  if (photos?.length) {
    if (!body) rendered.length = 0
    for (let index = photos.length - 1; index >= 0; index--) {
      const at = rows.findIndex((row) => row >= (photoLines?.[index] ?? Infinity))
      rendered.splice(
        at < 0 ? rows.length : at,
        0,
        <PhotoStrip key={'image' + index} photos={photos} inline={index} size={photoSizes?.[index]} />,
      )
    }
  }
  return (
    <span className="written">
      {rendered}
      {shortened && '…'}
    </span>
  )
}

const actions = [
  ['title', '标题', Type],
  ['bold', '加粗', Bold],
  ['task', '待办清单', ListChecks],
  ['list', '无序列表', List],
  ['quote', '引用', Quote],
  ['code', '行内代码', Code],
  ['italic', '斜体', Italic],
  ['numbered', '有序列表', ListOrdered],
  ['strike', '删除线', Strikethrough],
  ['body', '正文', AlignLeft],
  ['divider', '分隔线', Minus],
  ['highlight', '高亮', Highlighter],
  ['underline', '下划线', Underline],
] as const

export function WritingTools({
  editor,
  value,
  change,
  children,
  mobile,
}: {
  editor: RefObject<HTMLTextAreaElement | null>
  value: string
  change: (value: string) => void
  children?: ReactNode
  mobile?: Pick<Article, 'title' | 'photos' | 'photoLines' | 'photoSizes'> & {
    preview: boolean
    live?: boolean
    toggleLive?: () => void
    showPreview: (v: boolean) => void
    arrange: () => void
  }
}) {
  const [more, expand] = useState(false)
  const [localPreview, localShow] = useState(false)
  const preview = mobile?.preview ?? localPreview
  const show = mobile?.showPreview ?? localShow
  const readable = !!(value || mobile?.photos?.length || mobile?.title)
  const reading = preview && readable
  const [pending, insert] = useState<{ text: string; block: NoteBlock; field?: HTMLTextAreaElement }>()
  function openBlock(kind: NoteBlock['kind']) {
    const field = editor.current
    if (!field || field.readOnly || field.disabled) return
    const { value: text, selectionStart: a, selectionEnd: b } = field
    let block: NoteBlock
    try {
      block = blockFor(text, a, b, kind)
    } catch (error) {
      if (error instanceof RangeError) {
        window.alert(error.message)
        return
      }
      throw error
    }
    if (block.kind === 'table' && (block.data.rows.length > 200 || block.data.align.length > 20)) {
      window.alert(uiText('这张表较大，可在正文直接编辑。表格编辑支持 200 行、20 列。'))
      return
    }
    expand(false)
    insert({ text, block, field })
  }
  function applyBlock(block: NoteBlock) {
    if (!pending) return
    const { field, text } = pending
    const next = writeBlock(text, block)
    insert(undefined)
    if (!field) {
      change(next.value)
      return
    }
    const live = liveEditor(field)
    if (live) {
      live.commit(next.value, next.at)
      return
    }
    // While the block drawer is modal, the underlying textarea is inert.
    // Commit directly so typing never lands in the last focused table cell.
    change(next.value)
    requestAnimationFrame(() => {
      if (field.isConnected) focusText(field, next.at)
    })
  }
  useEffect(() => {
    if (!readable) show(false)
  }, [readable])

  function edit(action: string) {
    const field = editor.current
    if (!field || field.disabled || field.readOnly) return
    const live = liveEditor(field)
    if (live) {
      expand(false)
      live.edit(action)
      return true
    }
    const { value: current, selectionStart: a, selectionEnd: b } = field
    const next = action === 'enter' ? continueList(current, a) : formatText(current, a, b, action)
    if (!next) return
    expand(false)
    field.focus({ preventScroll: true })
    field.setSelectionRange(next.from, next.to)
    // Native insertions participate in the platform's textarea undo history.
    if (!document.execCommand?.('insertText', false, next.insert)) {
      const after = current.slice(0, next.from) + next.insert + current.slice(next.to)
      change(after)
    }
    field.setSelectionRange(next.start, next.end)
    return true
  }

  useEffect(() => {
    const field = editor.current
    if (!field) return
    // The active paragraph can change without rerendering this toolbar.
    const root = field.closest<HTMLElement>('.quick-note') ?? field
    let lineBreak = false
    function handle(e: KeyboardEvent) {
      const current = editor.current
      if (!current || e.target !== current) return
      lineBreak = e.key === 'Enter' && e.shiftKey
      const action = keyboardFormat(e, current.value, current.selectionStart, current.selectionEnd)
      if (action) {
        e.preventDefault()
        edit(action)
      } else if (
        e.key === 'Enter' &&
        !e.defaultPrevented &&
        !composing(e) &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        current.selectionStart === current.selectionEnd &&
        edit('enter')
      )
        e.preventDefault()
    }
    function softEnter(event: Event) {
      const e = event as InputEvent,
        current = editor.current
      if (
        !current ||
        e.target !== current ||
        !e.cancelable ||
        e.isComposing ||
        e.defaultPrevented ||
        lineBreak
      )
        return
      if (
        (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') &&
        current.selectionStart === current.selectionEnd &&
        edit('enter')
      )
        e.preventDefault()
    }
    root.addEventListener('keydown', handle)
    root.addEventListener('beforeinput', softEnter)
    return () => {
      root.removeEventListener('keydown', handle)
      root.removeEventListener('beforeinput', softEnter)
    }
  })

  function tool([id, name, Icon]: (typeof actions)[number], i: number, named = false) {
    const key = shortcuts[id]
    return (
      <button
        key={id}
        type="button"
        data-tool={i}
        title={name + (key ? ' (' + (appleKeyboard ? '⌘' : 'Ctrl + ') + key.toUpperCase() + ')' : '')}
        aria-label={name}
        aria-keyshortcuts={key ? 'Control+' + key + ' Meta+' + key : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => edit(id)}
      >
        <Icon size={19} />
        {named && <span>{name}</span>}
      </button>
    )
  }

  return (
    <div className="writing" data-preview={reading}>
      {pending && <InsertBlock initial={pending.block} close={() => insert(undefined)} apply={applyBlock} />}
      <div className="writing-bar" role="group" aria-label={uiText('书写格式')}>
        {reading ? (
          <span>{Array.from(value.replace(/\s/g, '')).length} {uiText('字符')}</span>
        ) : mobile ? (
          <>
            <button
              type="button"
              aria-label={uiText('更多格式与模板')}
              title={uiText('更多格式与模板')}
              aria-expanded={more}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => expand(!more)}
            >
              <span className="en-aa">Aa</span>
            </button>
            {tool(actions[2], 2)}
          </>
        ) : (
          actions.slice(0, 6).map((a, i) => tool(a, i))
        )}
        <div className="writing-extra">{children}</div>
        {!reading && !mobile && (
          <button
            type="button"
            title={uiText('更多格式与模板')}
            aria-label={uiText('更多格式与模板')}
            aria-expanded={more}
            onClick={() => expand(!more)}
          >
            <Ellipsis size={21} />
          </button>
        )}
        <button
          type="button"
          aria-label={reading ? uiText('继续编辑') : uiText('预览笔记')}
          title={reading ? uiText('继续编辑') : uiText('预览笔记')}
          aria-pressed={reading}
          disabled={!readable}
          onClick={() => {
            show(!reading)
            expand(false)
            if (reading)
              requestAnimationFrame(() => {
                if (editor.current) focusText(editor.current)
              })
          }}
        >
          {reading ? uiText('编辑') : <Eye size={20} />}
        </button>
      </div>
      {more && (
        <div className="writing-options">
          <div role="group" aria-label={uiText('其他格式')}>
            {mobile?.toggleLive && (
              <button
                type="button"
                data-tool="live"
                aria-pressed={mobile.live}
                aria-label={uiText('实时排版')}
                aria-keyshortcuts="Control+/ Meta+/"
                title={appleKeyboard ? '⌘/' : 'Ctrl + /'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  expand(false)
                  mobile.toggleLive!()
                }}
              >
                {mobile.live ? <Check /> : <TextCursorInput />}
                <span>{mobile.live ? uiText('纯文本') : uiText('实时排版')}</span>
              </button>
            )}
            {actions.map((a, i) => tool(a, i, !!mobile))}
            <button
              type="button"
              data-tool="table"
              aria-label={uiText('表格')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => openBlock('table')}
            >
              <Table2 size={18} />
              <span>{uiText('表格')}</span>
            </button>
            <button
              type="button"
              data-tool="formula"
              aria-label={uiText('公式')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => openBlock('formula')}
            >
              <Sigma size={18} />
              <span>{uiText('公式')}</span>
            </button>
            {mobile && (
              <button
                type="button"
                data-tool="arrange"
                onClick={() => {
                  expand(false)
                  mobile.arrange()
                }}
              >
                <Rows3 size={18} />
                <span>{uiText('图文排版')}</span>
              </button>
            )}
          </div>
          <div role="group" aria-label={uiText('插入模板')}>
            {Object.keys(templates).map((name) => (
              <button
                type="button"
                key={name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => edit(name)}
              >
                {name}
              </button>
            ))}
          </div>
          {mobile && editor.current?.hasAttribute('data-keyboard') && (
            <small className="jn-keys">{uiText('Tab 缩进　Alt ↵ 勾选')}　{appleKeyboard ? '⌘' : 'Ctrl'} {uiText('/ 切换排版')}</small>
          )}
        </div>
      )}
      {reading && (
        <div className="writing-preview">
          {mobile?.title && <h3 className="en-preview-title">{mobile.title}</h3>}
          <Written
            text={value}
            onTask={change}
            onBlock={(block) => {
              if (block.kind === 'table' && (block.data.rows.length > 200 || block.data.align.length > 20)) {
                window.alert(uiText('这张表较大，请回到正文直接编辑。'))
                return
              }
              insert({ block, text: value })
            }}
            photos={mobile?.photos}
            photoLines={mobile?.photoLines}
            photoSizes={mobile?.photoSizes}
          />
        </div>
      )}
    </div>
  )
}
