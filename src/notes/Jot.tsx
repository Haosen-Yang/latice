import { uiText } from '../i18n'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpCircle, ListChecks, SquarePen } from 'lucide-react'
import { appendMark, errorMessage, notebook, type Book } from '../library'
import { command, composing } from '../keyboard'
import { noteTitle } from './organize'

// Keep unfinished text separate from the full editor and from other notebooks.
export function Jot({
  folder,
  tasksOnly,
  update,
}: {
  folder?: string
  tasksOnly: boolean
  update: (book: Book) => void
}) {
  const storage = 'latice-jot/' + (tasksOnly ? 'tasks' : 'folder/' + (folder || ''))
  const [text, setText] = useState(() => localStorage.getItem(storage) || '')
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  const [saved, setSaved] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const writing = useRef(false)
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 1800)
    return () => clearTimeout(timer)
  }, [saved])
  useLayoutEffect(() => {
    const field = input.current!
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 'px'
  }, [text])
  function change(next: string) {
    setSaved(false)
    report('')
    setText(next)
    try {
      if (next) localStorage.setItem(storage, next)
      else localStorage.removeItem(storage)
    } catch {
      report('无法暂存，请先保存这条笔记。')
    }
  }
  async function save() {
    if (writing.current || !text.trim()) return
    writing.current = true
    setBusy(true)
    const note = tasksOnly
      ? text
          .trim()
          .split(/\n+/)
          .map((line) => '- [ ] ' + line.trim())
          .join('\n')
      : text.trim()
    try {
      const next = await appendMark(notebook, {
        id: Date.now(),
        at: { chapter: 0, ratio: 0, percent: 0 },
        label: noteTitle(note, false),
        quote: '',
        note,
        folder,
      })
      update(next)
      change('')
      setSaved(true)
    } catch (e) {
      report(errorMessage(e))
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  return (
    <div className="nt-jot">
      <label>
        {tasksOnly ? <ListChecks size={21} /> : <SquarePen size={20} />}
        <textarea
          ref={input}
          rows={1}
          enterKeyHint="done"
          aria-label={tasksOnly ? uiText('快速添加待办') : uiText('快速记笔记')}
          placeholder={saved ? uiText('已保存，继续记…') : tasksOnly ? uiText('添加待办，每行一项') : uiText('随手记一笔…')}
          value={text}
          readOnly={busy}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (composing(e.nativeEvent)) return
            if ((e.key === 'Enter' && !e.shiftKey) || command(e.nativeEvent, 's')) {
              e.preventDefault()
              if (!e.repeat) void save()
            }
          }}
        />
      </label>
      {text.trim() && (
        <button
          type="button"
          aria-label={tasksOnly ? uiText('添加待办') : uiText('保存随手记')}
          disabled={busy}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void save()}
        >
          <ArrowUpCircle size={29} fill="currentColor" stroke="var(--phone-paper)" strokeWidth={1.55} />
        </button>
      )}
      {error && <p role="alert">{uiText(error)}</p>}
    </div>
  )
}
