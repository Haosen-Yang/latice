import { useState } from 'react'
import { Check, ChevronRight, Globe } from 'lucide-react'
import { Drawer } from '../Drawer'
import { languages, chooseLanguage, useLocale, uiText, type LanguageChoice } from './index'
import './language.css'

export function LanguageRow({ personal = false }: { personal?: boolean }) {
  const [show, open] = useState(false)
  const [error, fail] = useState(false)
  const { active, preference, device } = useLocale()
  const label = uiText('界面语言')
  function select(value: LanguageChoice) {
    fail(false)
    void chooseLanguage(value).catch(() => fail(true))
  }
  return (
    <>
      <button
        className={personal ? 'personal-row language-row' : 'language-row'}
        type="button"
        aria-label={label}
        data-action="language"
        aria-haspopup="dialog"
        onClick={() => open(true)}
      >
        <Globe aria-hidden="true" />
        <span>{label}</span>
        <small>{preference === 'system' ? uiText('跟随系统') : languages[active]}</small>
        <ChevronRight aria-hidden="true" />
      </button>
      {show && (
        <Drawer kind="language" title={label} close={() => open(false)} done>
          <div className="language-options" role="group" aria-label={label}>
            {(['system', ...Object.keys(languages)] as LanguageChoice[]).map((tag) => (
              <button
                type="button"
                key={tag}
                data-language={tag}
                aria-pressed={preference === tag}
                onClick={() => select(tag)}
              >
                {tag === 'system' ? (
                  <span>
                    {uiText('跟随系统')}
                    <small lang={device}>{languages[device]}</small>
                  </span>
                ) : (
                  <span lang={tag}>{languages[tag]}</span>
                )}
                {preference === tag && <Check size={19} strokeWidth={2.4} aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="hint" role={error ? 'alert' : undefined}>
            {uiText(error ? '未能更改语言，请重试' : '只更改界面语言，书籍和笔记保留原文。')}
          </p>
        </Drawer>
      )}
    </>
  )
}
