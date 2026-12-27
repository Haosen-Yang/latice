import { Fragment, type ReactNode } from 'react'
import { parseFormula, type Formula } from './study-blocks'
function draw(node: Formula): ReactNode {
  switch (node.type) {
    case 'text':
      return node.value
    case 'row':
      return node.items.map((item, i) => <Fragment key={i}>{draw(item)}</Fragment>)
    case 'frac':
      return (
        <span className="jn-fraction">
          <span>{draw(node.num)}</span>
          <span>{draw(node.den)}</span>
        </span>
      )
    case 'root':
      return (
        <span className="jn-radical">
          √<span>{draw(node.body)}</span>
        </span>
      )
    case 'scripts':
      return (
        <>
          {draw(node.base)}
          <span className="jn-scripts" data-low={!node.sup}>
            {node.sup && <sup>{draw(node.sup)}</sup>}
            {node.sub && <sub>{draw(node.sub)}</sub>}
          </span>
        </>
      )
  }
}
export function FormulaView({ source }: { source: string }) {
  return (
    <span className="jn-expression" role="math" aria-label={source}>
      {draw(parseFormula(source))}
    </span>
  )
}
