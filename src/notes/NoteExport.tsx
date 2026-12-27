import { uiText } from '../i18n'
import { useRef, useState } from 'react'
import { Check, FileText, BookOpen, FileCode2 } from 'lucide-react'
import { Drawer } from '../Drawer'
import { saveFile } from '../harmony/platform'
import { errorMessage, type Book } from '../library'
import type { Entry } from './review'
import { documentParts, type PrintOptions } from './note-document'
import './note-export.css'

const formats = [
  ['docx', FileText, 'Word 文档', '可继续编辑文字、表格和公式'],
  ['pdf', BookOpen, 'PDF 文档', '支持搜索、复制正文与打印'],
  ['md', FileCode2, 'Markdown', '纯文本源码，配图直接嵌入'],
] as const

export function NoteExport({
  entries,
  books,
  markdown,
  close,
}: {
  entries: Entry[]
  books: Book[]
  markdown: (items: Entry[]) => Promise<void>
  close: () => void
}) {
  const [format, choose] = useState<'pdf' | 'docx' | 'md'>('docx')
  const [busy, wait] = useState(false)
  const [message, report] = useState('')
  const [options, set] = useState<PrintOptions>({ quote: true, ink: true, photos: true })
  const stop = useRef(false)
  const choices = [
    ['quote', '原文摘录', entries.some(({ mark }) => mark.quote)],
    ['photos', '正文配图', entries.some(({ mark }) => mark.photos?.length)],
    [
      'ink',
      '手写页面与识别文字',
      entries.some(({ mark }) => mark.ink?.length || mark.sheets?.some((s) => s.photo || s.transcript)),
    ],
  ] as const
  function leave() {
    if (!busy) close()
  }
  async function print() {
    if (busy) return
    stop.current = false
    wait(true)
    report('')
    const title = entries.length === 1 ? entries[0].mark.label : 'latice 笔记'
    const filename = Array.from(title.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || '笔记')
      .slice(0, 56)
      .join('')
    try {
      if (format === 'md') {
        await markdown(
          entries.map((entry) => ({
            ...entry,
            mark: {
              ...entry.mark,
              quote: options.quote ? entry.mark.quote : '',
              ink: options.ink ? entry.mark.ink : undefined,
              sheets: options.ink ? entry.mark.sheets : undefined,
              photos: options.photos ? entry.mark.photos : undefined,
            },
          })),
        )
      } else {
        async function* pages() {
          for (const [i, entry] of entries.entries()) {
            report('正在排版  ' + (i + 1) + ' / ' + entries.length)
            for await (const part of documentParts([entry], books, options)) {
              if (stop.current) throw Error('已停止导出。')
              yield part
            }
          }
          report('正在生成文件…')
        }
        const bytes =
          format === 'pdf'
            ? await (await import('./note-pdf')).pdfBytes(pages())
            : await (await import('./note-word')).wordBytes(pages())
        const type =
          format === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        if (stop.current) throw Error('已停止导出。')
        saveFile(filename + '.' + format, new Blob([new Uint8Array(bytes)], { type }))
      }
      close()
    } catch (error) {
      report(errorMessage(error))
      wait(false)
    }
  }
  return (
    <Drawer kind="note-export" title={uiText('导出笔记')} short close={leave}>
      <div className="jn-export">
        {formats.map(([type, Icon, name, hint]) => (
          <button
            key={type}
            type="button"
            disabled={busy}
            aria-label={name}
            aria-pressed={format === type}
            onClick={() => {
              choose(type)
              report('')
            }}
          >
            <Icon />
            <span>
              {name}
              <small>{uiText(hint)}</small>
            </span>
            {format === type && <Check />}
          </button>
        ))}
        {choices.map(
          ([key, label, show]) =>
            show && (
              <label key={key}>
                {uiText(label)}
                <input
                  disabled={busy}
                  type="checkbox"
                  checked={options[key]}
                  onChange={(e) => set({ ...options, [key]: e.target.checked })}
                />
              </label>
            ),
        )}
        {message && <p role="status">{uiText(message)}</p>}
        <button
          type="button"
          className="jn-save"
          onClick={() => (busy ? (stop.current = true) : void print())}
          disabled={busy && format === 'md'}
        >
          {busy ? uiText('停止导出') : uiText('导出 ') + entries.length + uiText(' 条笔记')}
        </button>
      </div>
    </Drawer>
  )
}
