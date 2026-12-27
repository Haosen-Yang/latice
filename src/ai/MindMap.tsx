import { uiText } from '../i18n'
import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { Source } from './sources'
import type { Learning } from './learning'
import './mind-map.css'

type Branch = { id: number; label: string; children: Branch[]; source?: Source; detail?: string }
function tree(set: Learning, sources: Source[]) {
  const roots: Branch[] = []
  const nodes: Branch[] = []
  const groups = new Map<string, Branch>()
  const grouped = !set.items.some((item) => item.parent)
  for (const [i, item] of set.items.entries()) {
    const source = sources.find((s) => s.id === item.source)!
    const branch: Branch = { id: i + 1, label: item.prompt, detail: item.detail, source, children: [] }
    nodes.push(branch)
    if (grouped) {
      let category = groups.get(source.bookId)
      if (!category) {
        category = { id: -1 - groups.size, label: '《' + source.title + '》', children: [] }
        groups.set(source.bookId, category)
        roots.push(category)
      }
      category.children.push(branch)
    } else if (item.parent && item.parent <= i) nodes[item.parent - 1].children.push(branch)
    else roots.push(branch)
  }
  return roots
}
export default function MindMap({
  set,
  sources,
  jump,
}: {
  set: Learning
  sources: Source[]
  jump: (s: Source) => void
}) {
  const roots = tree(set, sources)
  const ids = new Set([0, ...set.items.map((_, i) => i + 1), ...roots.map((r) => r.id)])
  const [open, setOpen] = useState(
    () => new Set([0, ...roots.filter((node) => node.children.length).map((node) => node.id)]),
  )
  const toggle = (id: number) => {
    const next = new Set(open)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpen(next)
  }
  function branches(items: Branch[]): React.ReactNode {
    if (!items.length) return null
    return (
      <ul>
        {items.map((branch) => {
          const { id, label, source, detail, children } = branch
          const active = open.has(id)
          return (
            <li key={id}>
              <button type="button" className="map-topic" aria-expanded={active} onClick={() => toggle(id)}>
                <span>{label}</span>
                {children.length > 0 && <small>{children.length} {uiText('项')}</small>}
                {active ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              {active && (
                <>
                  {source && (
                    <div className="map-caption">
                      <p>{detail}</p>
                      <button className="study-origin" onClick={() => jump(source)}>
                        <span>
                          [{source.id}] 《{source.title}》 · {source.label}
                        </span>
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  )}
                  {branches(children)}
                </>
              )}
            </li>
          )
        })}
      </ul>
    )
  }
  return (
    <div className="ai-map" role="group" aria-label={uiText('知识导图')}>
      <button type="button" className="map-root" aria-expanded={open.has(0)} onClick={() => toggle(0)}>
        {set.title}
        {open.has(0) ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
      </button>
      {open.has(0) && branches(roots)}
      <button
        className="map-all"
        type="button"
        onClick={() => setOpen(open.size === ids.size ? new Set([0]) : ids)}
      >
        {open.size === ids.size ? uiText('收起全部分支') : uiText('展开全部分支')}
      </button>
    </div>
  )
}
