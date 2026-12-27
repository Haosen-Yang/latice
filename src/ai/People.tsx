import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { Source } from './sources'
import type { Relation } from './relations'

export function People({
  edges,
  sources,
  jump,
}: {
  edges: Relation[]
  sources: Source[]
  jump: (s: Source) => void
}) {
  const [chosen, select] = useState<string>()
  const people = [...new Set(edges.flatMap((e) => [e.from, e.to]))]
  const ties = (person: string) => edges.filter((e) => person === e.from || person === e.to)
  people.sort((a, b) => ties(b).length - ties(a).length)
  const focus = chosen && people.includes(chosen) ? chosen : people[0]
  if (!focus) return null
  const contacts = ties(focus)
  return (
    <section className="people-map" aria-label="人物关系图">
      <div className="people-title">
        <strong>人物关系</strong>
        <span>{people.length} 人</span>
      </div>
      <div className="people-rail" role="group" aria-label="选择中心人物">
        {people.map((name) => (
          <button
            key={name}
            aria-pressed={focus === name}
            onClick={(e) => {
              select(name)
              e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' })
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="people-tree">
        <b>{focus}</b>
        <div>
          {contacts.map(({ from, to, relation, source }, index) => {
            const remote = focus === from ? to : from
            const evidence = sources.find((s) => s.id === source)
            return (
              <div className="people-tie" key={index}>
                <button onClick={() => select(remote)} aria-label={'以' + remote + '为中心'}>
                  {remote}
                </button>
                {evidence && (
                  <button
                    onClick={() => jump(evidence)}
                    aria-label={from + '到' + to + '，' + relation + '，查看引用 ' + source}
                  >
                    <span>
                      {from === focus ? '→ ' : '← '}
                      {relation}　[{source}]
                    </span>
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <small>点人名切换视角，点关系查看原文。</small>
    </section>
  )
}
