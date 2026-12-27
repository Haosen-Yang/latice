import { uiText } from '../i18n'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlignCenter, AlignLeft, AlignRight, Minus, Plus } from 'lucide-react'
import { Drawer } from '../Drawer'
import { FormulaView } from './FormulaView'
import type { NoteBlock, Table } from './study-blocks'

const templates = [
  ['分数', '\\frac{a}{b}'],
  ['平方根', '\\sqrt{x}'],
  ['上标', 'x^2'],
  ['下标', 'x_{i}'],
  ['求和', '\\sum_{i=1}^{n}'],
  ['积分', '\\int_{a}^{b}'],
  ['圆周率', '\\pi'],
  ['无穷', '\\infty'],
  ['夹角', '\\theta'],
  ['不等于', '\\neq'],
]
function Grid({ data, update }: { data: Table; update: (data: Table) => void }) {
  const { rows, align } = data
  const [pos, select] = useState({ r: 0, c: 0 }),
    { r, c } = pos
  const grid = useRef<HTMLDivElement>(null)
  const width = align.length
  function goto(r: number, c: number, cols = width) {
    select({ r, c })
    requestAnimationFrame(() => grid.current?.querySelectorAll('input')[r * cols + c]?.focus())
  }
  function resize(axis: 'row' | 'col', add: boolean) {
    const row = axis === 'row',
      at = (row ? r : c) + Number(add)
    if (
      !add &&
      (row ? rows[r] : rows.map((cells) => cells[c])).some(Boolean) &&
      !window.confirm(uiText('删除这一') + (row ? uiText('行') : uiText('列')) + uiText('的内容？'))
    )
      return
    const cells = [...rows],
      columns = [...align]
    if (row) {
      if (add) cells.splice(at, 0, Array(width).fill(''))
      else cells.splice(at, 1)
    } else {
      if (add) columns.splice(at, 0, align[c])
      else columns.splice(at, 1)
      rows.forEach((line, i) => {
        cells[i] = [...line]
        if (add) cells[i].splice(at, 0, '')
        else cells[i].splice(at, 1)
      })
    }
    update({ rows: cells, align: columns })
    goto(row ? Math.min(at, cells.length - 1) : r, row ? c : Math.min(at, columns.length - 1), columns.length)
  }
  function write(i: number, j: number, values: string[][]) {
    const count = Math.max(width, ...values.map((line) => line.length + j))
    const cells = Array.from({ length: Math.max(rows.length, i + values.length) }, (_, r) => {
      if (count === width && rows[r] && (r < i || r >= i + values.length)) return rows[r]
      return Array.from({ length: count }, (_, c) => values[r - i]?.[c - j] ?? rows[r]?.[c] ?? '')
    })
    update({ rows: cells, align: Array.from({ length: count }, (_, i) => align[i] || 'left') })
  }
  return (
    <>
      <div className="jn-controls">
        {(
          [
            ['left', AlignLeft],
            ['center', AlignCenter],
            ['right', AlignRight],
          ] as const
        ).map(([a, Icon], i) => (
          <button
            key={a}
            type="button"
            aria-label={uiText('本列') + ['左对齐', '居中', '右对齐'][i]}
            aria-pressed={align[c] === a}
            onClick={() => update({ rows, align: align.map((v, i) => (i === c ? a : v)) })}
          >
            <Icon size={18} />
          </button>
        ))}
        <span />
        <button
          type="button"
          disabled={rows.length >= 200}
          onClick={() => resize('row', true)}
          aria-label={uiText('插入行')}
        >
          <Plus />{uiText('行')}
        </button>
        <button type="button" disabled={width >= 20} onClick={() => resize('col', true)} aria-label={uiText('插入列')}>
          <Plus />{uiText('列')}
        </button>
      </div>
      <div className="jn-scroll" ref={grid}>
        <div className="jn-grid" style={{ gridTemplateColumns: 'repeat(' + width + ',minmax(116px,1fr))' }}>
          {rows.map((cells, i) =>
            cells.map((value, j) => (
              <input
                key={i + '-' + j}
                type="text"
                aria-label={uiText('第 ') + (i + 1) + uiText(' 行第 ') + (j + 1) + uiText(' 列')}
                style={{ textAlign: align[j] }}
                data-heading={!i}
                placeholder={i ? '' : uiText('列名')}
                value={value}
                onFocus={() => select({ r: i, c: j })}
                onChange={(e) => write(i, j, [[e.target.value]])}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey) return
                  const enter = e.key === 'Enter',
                    tab = e.key === 'Tab' && !e.shiftKey && j === width - 1
                  if ((enter || tab) && i === rows.length - 1 && rows.length < 200) {
                    e.preventDefault()
                    resize('row', true)
                    if (tab) goto(i + 1, 0)
                  } else if (enter && i + 1 < rows.length) {
                    e.preventDefault()
                    goto(i + 1, j)
                  }
                }}
                onPaste={(e) => {
                  const s = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '')
                  if (!/[\t\n]/.test(s)) return
                  e.preventDefault()
                  const values = s.split('\n').map((line) => line.split('\t'))
                  if (i + values.length > 200 || values.some((cells) => j + cells.length > 20)) {
                    window.alert(uiText('一次可编辑 200 行、20 列。请分成几张表格粘贴。'))
                    return
                  }
                  write(i, j, values)
                }}
              />
            )),
          )}
        </div>
      </div>
      <div className="jn-controls">
        <small>
          {rows.length} {uiText('行 ×')} {width} {uiText('列')}
        </small>
        <span />
        <button
          type="button"
          disabled={rows.length <= 1}
          onClick={() => resize('row', false)}
          aria-label={uiText('删除行')}
        >
          <Minus />{uiText('行')}
        </button>
        <button type="button" disabled={width <= 1} onClick={() => resize('col', false)} aria-label={uiText('删除列')}>
          <Minus />{uiText('列')}
        </button>
      </div>
      <p>{uiText('首行为列名。可从电子表格粘贴多行，按 Tab 键移到下一格。')}</p>
    </>
  )
}

export function InsertBlock({
  initial,
  close,
  apply,
}: {
  initial: NoteBlock
  close: () => void
  apply: (b: NoteBlock) => void
}) {
  const [block, set] = useState(initial)
  const field = useRef<HTMLInputElement>(null)
  const formula = block.kind === 'formula'
  const invalid =
    formula && (!block.source.trim() || block.source.length > 1800 || /[$\r\n]/.test(block.source))
  function confirm() {
    if (!invalid) apply(block)
  }
  return createPortal(
    <div
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          confirm()
        }
      }}
    >
      <Drawer title={formula ? uiText('公式') : uiText('表格')} kind="note-block" short close={close}>
        <div className="jn-builder">
          {formula ? (
            <>
              <div className="jn-equation">
                {block.source ? <FormulaView source={block.source} /> : <span>{uiText('公式预览')}</span>}
              </div>
              <input
                type="text"
                className="jn-source"
                placeholder={uiText('例如 E=mc^2')}
                ref={field}
                value={block.source}
                aria-label={uiText('公式内容')}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                maxLength={1800}
                onChange={(e) => set({ ...block, source: e.target.value })}
              />
              <div className="jn-controls jn-samples">
                {templates.map(([label, source]) => (
                  <button
                    type="button"
                    key={label}
                    aria-label={uiText(label)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const el = field.current
                      if (!el) return
                      const { selectionStart: a, selectionEnd: b } = el,
                        from = a ?? block.source.length
                      set({
                        ...block,
                        source: block.source.slice(0, from) + source + block.source.slice(b ?? from),
                      })
                      el.focus()
                      requestAnimationFrame(() =>
                        el.setSelectionRange(from + source.length, from + source.length),
                      )
                    }}
                  >
                    <FormulaView source={source} />
                  </button>
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={block.inline}
                  onChange={(e) => set({ ...block, inline: e.target.checked })}
                />
                {uiText('与正文同行')}
              </label>
              <p>
                {invalid && block.source
                  ? uiText('使用单行公式，去掉两侧的 $ 符号，最多 1800 个字符。')
                  : uiText('支持常用 LaTeX 写法。可在上方修改字母和数字。')}
              </p>
            </>
          ) : (
            <Grid data={block.data} update={(data) => set({ ...block, data })} />
          )}
          <button type="button" className="jn-apply" disabled={invalid} onClick={confirm}>
            {uiText('应用')}{formula ? uiText('公式') : uiText('表格')}
          </button>
        </div>
      </Drawer>
    </div>,
    document.body,
  )
}
