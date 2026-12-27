import { uiText } from '../i18n'
import { ChevronDown, Check } from 'lucide-react'
import { useState } from 'react'
import type { Config } from './agent'
import type { Engine } from './web'
import type { Rates } from './pricing'

export type Connected = { config: Config; key: string; engine: Engine; searchKey: string }
export type Tariff = { input: string; output: string; currency: Rates['currency'] }

export function draftRates(config: Config): Tariff {
  return {
    input: config.rates?.input?.toString() || '',
    output: config.rates?.output?.toString() || '',
    currency: config.rates?.currency || '¥',
  }
}
export function parseRates(tariff: Tariff): Rates | undefined {
  const { input, output, currency } = tariff
  if (!input.trim() && !output.trim()) return
  if (![input, output].every((s) => /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim()) && Number(s) <= 1000000000))
    throw Error('请同时填写输入和输出单价，或将两项留空。')
  return { input: Number(input), output: Number(output), currency }
}
export function ModelList({
  list,
  config,
  select,
}: {
  list: Connected[]
  config: Config
  select: (profile: Connected) => void
}) {
  if (!list.length) return null
  return (
    <section className="ax-models">
      <div className="ai-section-title">
        <h3>{uiText('本次已连接')}</h3>
      </div>
      {list.map((profile) => {
        const { url, model } = profile.config
        const picked = url === config.url && model === config.model
        return (
          <button
            key={JSON.stringify([url, model])}
            type="button"
            aria-pressed={picked}
            aria-label={uiText('选择模型 ') + model + '，' + new URL(url).hostname}
            onClick={() => select(profile)}
          >
            <span>
              <b className="cut">{model}</b>
              <small className="cut">{url}</small>
            </span>
            {picked && <Check size={17} />}
          </button>
        )
      })}
      <p className="hint">{uiText('选择后点右上角确认。模型间的对话互相独立，密钥只保留到本次退出。')}</p>
    </section>
  )
}

type Props = {
  config: Config
  configure: (c: Config) => void
  rates: Tariff
  change: (next: Tariff) => void
  preference: string
  write: (s: string) => void
}
export function AnswerSettings({ config, configure, rates, change, preference, write }: Props) {
  const [showPrice, expand] = useState(!!config.rates)
  return (
    <section className="ax-answer-settings">
      <div className="ai-section-title">
        <h3>{uiText('回答与用量')}</h3>
      </div>
      <div className="ai-cells">
        <label className="scope">
          {uiText('流式回答')}
          <input
            type="checkbox"
            checked={config.stream !== false}
            onChange={(e) => configure({ ...config, stream: e.target.checked })}
          />
        </label>
        {!config.simple && (
          <label className="ai-choice">
            <span>{uiText('每轮模型请求')}</span>
            <select
              aria-label={uiText('每轮最多请求次数')}
              value={config.rounds || 4}
              onChange={(e) => configure({ ...config, rounds: Number(e.target.value) })}
            >
              {[2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {uiText('最多')} {n} {uiText('次')}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
        )}
        <button type="button" aria-expanded={showPrice} onClick={() => expand(!showPrice)}>
          {uiText('估算费用')}<small>{rates.input && rates.output ? uiText('已设置') : uiText('可选')}</small>
          <ChevronDown size={16} />
        </button>
      </div>
      {showPrice && (
        <div className="ax-rate-box">
          <small>{uiText('按服务商每百万 tokens 单价填写。估算不含搜索、缓存和优惠，以账单为准。')}</small>
          <div className="ai-cells">
            <label className="ai-choice">
              <span>{uiText('币种')}</span>
              <select
                aria-label={uiText('币种')}
                value={rates.currency}
                onChange={(e) => change({ ...rates, currency: e.target.value as Rates['currency'] })}
              >
                <option value="¥">{uiText('人民币')}</option>
                <option value="$">{uiText('美元')}</option>
              </select>
              <ChevronDown size={16} />
            </label>
            {(['input', 'output'] as const).map((field) => (
              <label key={field}>
                <span>{field === 'input' ? uiText('输入单价') : uiText('输出单价')}</span>
                <input
                  inputMode="decimal"
                  value={rates[field]}
                  placeholder={uiText('留空不估算')}
                  maxLength={15}
                  onChange={(e) => change({ ...rates, [field]: e.target.value })}
                />
              </label>
            ))}
          </div>
        </div>
      )}
      <p className="hint">{uiText('接口不支持流式回答时可关闭。超过请求上限后，助手仅用已有资料作答。')}</p>
      <div className="ai-section-title">
        <h3>{uiText('阅读偏好')}</h3>
        <small>{uiText('可选')}</small>
      </div>
      <textarea
        aria-label={uiText('阅读偏好')}
        maxLength={500}
        rows={3}
        value={preference}
        onChange={(e) => write(e.target.value)}
        placeholder={uiText('例如，讲古文时先逐句释义，再介绍典故。')}
      />
      <p className="hint">{uiText('以明文保存在本机。仅在「全书」或「对读」中手动勾选后发送。不要填写密钥。')}</p>
    </section>
  )
}
