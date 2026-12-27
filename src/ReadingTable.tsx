import { uiText } from './i18n'
import { useLayoutEffect, useRef, useState } from 'react'
import { Copy, Minus, Plus } from 'lucide-react'
import { Drawer } from './Drawer'

// Use the existing, sanitized EPUB/DOCX table. Cloning preserves spans,
// inline formulae, and image captions without touching the reader's offsets.
export function ReadingTable({
  source,
  close,
  notify,
}: {
  source: HTMLTableElement
  close: () => void
  notify: (s: string) => void
}) {
  const view = useRef<HTMLDivElement>(null)
  const [size, set] = useState(16)
  const [fit, wrap] = useState(false)
  useLayoutEffect(() => {
    const table = source.cloneNode(true) as HTMLTableElement
    table.removeAttribute('id')
    table.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
    const element = view.current!
    element.replaceChildren(table)
    return () => element.replaceChildren()
  }, [source])
  async function copy() {
    try {
      const data = Array.from(source.rows, (r) =>
        Array.from(r.cells, (c) => (c.textContent ?? '').trim().replace(/\s+/g, ' ')).join('\t'),
      ).join('\n')
      await navigator.clipboard.writeText(data)
      notify(uiText('已复制表格'))
    } catch {
      notify(uiText('请长按表格选择要复制的内容'))
    }
  }
  return (
    <Drawer
      title={uiText('查看表格')}
      heading={source.caption?.textContent?.trim() || uiText('表格')}
      kind="reading-table"
      close={close}
    >
      <div className="matrix-tools">
        <button aria-label={uiText('缩小表格文字')} onClick={() => set(size - 2)} disabled={size <= 12}>
          <Minus />
        </button>
        <button aria-label={uiText('还原表格文字')} onClick={() => set(16)}>
          {size}
        </button>
        <button aria-label={uiText('放大表格文字')} onClick={() => set(size + 2)} disabled={size >= 32}>
          <Plus />
        </button>
        <button aria-pressed={fit} onClick={() => wrap(!fit)}>
          {fit ? uiText('展开列宽') : uiText('适应宽度')}
        </button>
        <button aria-label={uiText('复制表格')} onClick={() => void copy()}>
          <Copy />
        </button>
      </div>
      <div className="matrix-view" ref={view} style={{ fontSize: size }} data-fit={fit} />
    </Drawer>
  )
}
