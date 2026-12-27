import { uiText } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { around, type Word, type WordResult } from './word-lookup'
import { ArrowRightLeft, ChevronRight, Copy, NotebookPen, Search } from 'lucide-react'
import type { Content } from './library'
import { Drawer } from './Drawer'
import { hanCharacters, lookup, completeSlice, chineseGloss, type HanEntry } from './hanzi'
import { scanChapters, type Match } from './Find'

function Senses({ word }: { word: Word }) {
  if (!word.senses.length) return null
  return (
    <div className="han-senses">
      <p>{word.senses[0]}</p>
      {word.senses.length > 1 && (
        <details key={word.term}>
          <summary>{uiText('另有')} {word.senses.length - 1} {uiText('个义项')}</summary>
          {word.senses.slice(1).map((line, i) => (
            <p key={i}>
              {i + 2}. {line}
            </p>
          ))}
        </details>
      )}
      <small>{uiText('维基词典 ·')} {word.head}</small>
    </div>
  )
}

export default function HanziSheet({
  value,
  source,
  offset,
  content,
  jump,
  close,
  save,
}: {
  value: string
  source?: HTMLElement | null
  offset?: number
  content: Content
  jump: (hit: Match) => void
  close: () => void
  save: (note: string) => Promise<void>
}) {
  const excerpt = completeSlice(value, 0, 2500)
  const list = Array.from(new Set(hanCharacters(completeSlice(excerpt, 0, 100))))
  const [target, select] = useState(list[0] || '')
  const [entry, show] = useState<HanEntry>()
  const [view] = useState(() => around(source ?? null, offset, completeSlice(value, 0, 100)))
  const [words, display] = useState<WordResult>()
  const dictionary = useRef<Worker | null>(null)
  const ticket = useRef(0)
  useEffect(() => {
    if (!target) return
    const seq = ++ticket.current
    function failed() {
      if (ticket.current !== seq) return
      dictionary.current?.terminate()
      dictionary.current = null
      display({ target, partial: true })
    }
    try {
      const worker = (dictionary.current ??= new Worker(new URL('./word-lookup.worker.ts', import.meta.url), {
        type: 'module',
      }))
      worker.onmessage = ({ data }) => {
        if (data.seq === ticket.current) display(data)
      }
      worker.onerror = failed
      worker.postMessage({ ...view, target, seq })
    } catch {
      failed()
    }
  }, [target, view])
  const [examples, results] = useState<Match[]>()
  const [query, search] = useState('')
  const [fail, error] = useState(false)
  const [message, report] = useState('')
  const [busy, wait] = useState(false)
  const [version, setVersion] = useState<'text' | 'cn' | 'tw'>('text')
  const [variants, write] = useState({ text: excerpt, cn: '', tw: '' })
  const conversion = useRef<Worker | null>(null)
  const [reload, retry] = useState(0)
  const status = useRef<HTMLSpanElement>(null)
  useEffect(
    () => () => {
      conversion.current?.terminate()
      dictionary.current?.terminate()
    },
    [],
  )
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => report(''), 2600)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    let current = true
    error(false)
    show(undefined)
    results(undefined)
    search('')
    if (target)
      void lookup(target).then(
        (data) => {
          if (current) show(data)
        },
        () => {
          if (current) error(true)
        },
      )
    return () => {
      current = false
    }
  }, [target, reload])
  useEffect(() => {
    if (!query) return
    let stopped = false
    results(undefined)
    void scanChapters(content, query.toLowerCase(), 30, () => stopped).then(
      (hits) => {
        if (!stopped) results(hits)
      },
      () => {
        if (!stopped) {
          report('未能读取原文')
          search('')
        }
      },
    )
    return () => {
      stopped = true
    }
  }, [query, content])
  function convert(to: typeof version) {
    setVersion(to)
    if (variants[to]) return
    function failed() {
      conversion.current?.terminate()
      conversion.current = null
      report('繁简转换暂不可用')
      setVersion('text')
    }
    try {
      if (!conversion.current) {
        const worker = new Worker(new URL('./han-convert.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (e: MessageEvent<{ target: string; text: string }>) =>
          write((old) => ({ ...old, [e.data.target]: e.data.text }))
        worker.onerror = failed
        conversion.current = worker
      }
      conversion.current.postMessage({ text: excerpt, target: to })
    } catch {
      failed()
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(variants[version])
      report('已复制' + (version === 'text' ? '选文' : version === 'cn' ? '简体' : '繁体'))
    } catch {
      report('请长按文字复制')
    }
  }
  const data = entry?.glyph === target ? entry : undefined
  const word = words?.target === target ? words.entry : undefined
  const single = words?.target === target ? words.single : undefined
  const gloss = (value.length <= 6 && target === list[0] && chineseGloss[value]) || chineseGloss[target]
  const old = data?.ancient
    ? '《说文解字》' + (data.head ? '「' + data.head + '」' : '') + '　' + data.ancient
    : ''
  async function remember(phrase?: Word) {
    if (!data || busy) return
    const body = (
      phrase
        ? [
            phrase.term + '　' + phrase.sounds.join(' / ') + (phrase.inferred ? '（推读）' : ''),
            ...phrase.senses,
            phrase.senses.length ? '来源　维基词典「' + phrase.head + '」 · CC BY-SA 4.0' : '',
            '#生词',
          ]
        : [
            target + '　' + data.sound,
            gloss || single?.senses[0],
            !gloss && single?.senses[0] ? '来源　维基词典「' + single.head + '」 · CC BY-SA 4.0' : '',
            old,
            !gloss && !old && !single?.senses.length ? data.definition : '',
            '#生字',
          ]
    )
      .filter(Boolean)
      .join('\n')
    wait(true)
    try {
      await save(body)
    } catch {
      report('笔记未保存，可重试')
      wait(false)
    }
  }
  return (
    <Drawer title={uiText('离线查字')} kind="dictionary" close={close} short>
      <section className="han-sheet">
        {list.length > 1 && (
          <div className="han-strip" role="group" aria-label={uiText('选择单字')}>
            {list.map((g) => (
              <button type="button" key={g} aria-pressed={target === g} onClick={() => select(g)}>
                {g}
              </button>
            ))}
          </div>
        )}
        {!target ? (
          <p>{uiText('选文中没有汉字')}</p>
        ) : fail ? (
          <button onClick={() => retry((n) => n + 1)}>{uiText('字表读取失败，轻点重试')}</button>
        ) : !data ? (
          <div className="han-line" role="status">
            {uiText('正在查字…')}
          </div>
        ) : (
          <>
            {word && (
              <section className="han-word" aria-label={uiText('词组释义')}>
                <div className="word-heading">
                  <div>
                    <strong lang="zh-CN">{word.term}</strong>
                    {word.sounds.length > 0 && (
                      <div>
                        {word.sounds.join(' / ')}
                        {word.inferred && <small> {uiText('· 推读')}</small>}
                      </div>
                    )}
                  </div>
                  <button aria-label={uiText('记入生词笔记')} onClick={() => void remember(word)} disabled={busy}>
                    <NotebookPen size={20} />
                  </button>
                </div>
                <Senses word={word} />
                {!word.senses.length && <small>{uiText('词典暂无释义，可查看下方单字。')}</small>}
              </section>
            )}
            <div className="han-line">
              <strong lang="zh-CN">{target}</strong>
              <div>
                <b>{data.sound || uiText('暂缺可靠读音')}</b>
                <small>
                  {[
                    data.radical && data.radical + '部',
                    data.strokes && data.strokes + ' 画',
                    'U+' + target.codePointAt(0)!.toString(16).toUpperCase(),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <button aria-label={uiText('记入生字笔记')} onClick={() => void remember()} disabled={busy}>
                <NotebookPen size={20} />
              </button>
            </div>
            {gloss && <p>{gloss}</p>}
            {!gloss && single && <Senses word={single} />}
            {old && (
              <p className="han-old" lang="zh-Hant">
                {old}
              </p>
            )}
            {data.definition && !gloss && !single?.senses.length && (
              <p lang="en" className="han-translation">
                {data.definition}
              </p>
            )}
            {!old && !gloss && !data.definition && !single?.senses.length && words?.target === target && (
              <p className="han-translation">{uiText('暂无释义，可查本书中的用法。')}</p>
            )}
            {data.fanqie && !data.sound && (
              <p>
                {uiText('反切')}　
                {data.fanqie
                  .split(' ')
                  .map((f) => f + '切')
                  .join('、')}
              </p>
            )}
            {data.forms.length > 0 && (
              <div className="han-forms">
                <small>{uiText('相关字形')}</small>
                {data.forms.map((g) => (
                  <button key={g} aria-label={uiText('查看') + g} onClick={() => select(g)}>
                    {g}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {words?.target === target && words.partial && (
          <small role="status">{uiText('词组查询暂不可用，仍可查单字。')}</small>
        )}
        <div className="han-versions">
          <ArrowRightLeft size={17} />
          {(['text', 'cn', 'tw'] as const).map((id, i) => (
            <button key={id} aria-pressed={version === id} onClick={() => convert(id)}>
              {['原文', '简体', '繁体'][i]}
            </button>
          ))}
          <button aria-label={uiText('复制转换结果')} disabled={!variants[version]} onClick={() => void copy()}>
            <Copy size={17} />
          </button>
        </div>
        <blockquote>{!variants[version] ? uiText('转换中…') : variants[version]}</blockquote>
        <div className="han-examples">
          {word && (
            <button
              aria-expanded={query === word.term}
              onClick={() => search(query === word.term ? '' : word.term)}
            >
              <Search size={17} />
              <span>{uiText('在本书中查「')}{word.term}」</span>
              <ChevronRight size={16} />
            </button>
          )}
          <button aria-expanded={query === target} onClick={() => search(query === target ? '' : target)}>
            <Search size={17} />
            <span>{uiText('在本书中查「')}{target}」</span>
            <ChevronRight size={16} />
          </button>
          {query &&
            (examples ? (
              <>
                <small>
                  {examples.length === 30
                    ? uiText('显示前 30 处')
                    : examples.length
                      ? uiText('找到 ') + examples.length + uiText(' 处')
                      : uiText('本书没有匹配的文字')}
                </small>
                {examples.map((hit, i) => (
                  <button key={i} className="han-hit" onClick={() => jump(hit)}>
                    <small>{hit.title}</small>
                    <span>
                      {hit.before}
                      <mark>{hit.quote}</mark>
                      {hit.after}
                    </span>
                  </button>
                ))}
              </>
            ) : (
              <small role="status">{uiText('正在搜索…')}</small>
            ))}
        </div>
        <span role="status" ref={status}>
          {uiText(message)}
        </span>
        <details>
          <summary>{uiText('字表与用法')}</summary>
          <p>
            {uiText('优先查询选中的词，选单字可联查原文中的词组。词组读音取自 phrase-pinyin-data。标有「推读」的读音由 pinyin-pro 推断，古音、人名与地名可能不同。')}
          </p>
          <p>
            {uiText('中文词义来自中文维基词典贡献者，经 Wiktextract 和 koreader-dicts 整理，并转换为简体。词义沿用 CC BY-SA 4.0 许可，详见「关于 latice」。')}
          </p>
          <p>
            {uiText('读音来自 Unicode Unihan 17.0 和 pinyin-data 0.16.2。多音字请结合原文判断。部首和笔画采用字表首列数据，异体写法可能不同。')}
          </p>
          <p>
            {uiText('古义摘自许慎《说文解字》，电子资料由 shuowenjiezi/shuowen 项目整理。英文释义来自 Unihan。简繁转换使用 OpenCC-JS，仅转换所选文字，不修改原书或标记。')}
          </p>
        </details>
      </section>
    </Drawer>
  )
}
