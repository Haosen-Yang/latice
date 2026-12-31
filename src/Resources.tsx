import { uiText } from './i18n'
import { useRef, useState } from 'react'
import { ImagePlus, FileType2, LoaderCircle, X, Check, Plus, Trash2 } from 'lucide-react'
import {
  setResource,
  useAppearance,
  useResourceStatus,
  importFonts,
  removeFont,
  preferFont,
  type ResourceKind,
} from './appearance'
import './resources.css'

type Props = {
  kind: ResourceKind
  onReady: () => void
  onClear: () => void
  selectedFont?: string
  onSelect?: (id: string) => void
}

function FontControl({ onReady, onClear, selectedFont, onSelect }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [confirm, setConfirm] = useState('')
  const { fontId, fonts } = useAppearance(selectedFont)
  const { busy, error } = useResourceStatus('font')
  const active = selectedFont !== undefined || !onSelect ? fontId : undefined

  function choose(id: string) {
    setConfirm('')
    if (onSelect) onSelect(id)
    else {
      preferFont(id)
      onReady()
    }
  }
  async function add(files: File[]) {
    const id = await importFonts(files)
    if (id) choose(id)
  }
  async function remove(id: string) {
    setConfirm('')
    if (!(await removeFont(id)) || active !== id) return
    const next = fonts.find((item) => item.id !== id)
    if (next) choose(next.id)
    else onClear()
  }

  return (
    <div className="local-fonts">
      <input
        type="file"
        hidden
        ref={input}
        multiple
        accept=".ttf,.otf,.woff,.woff2"
        aria-label={uiText('选择本地字体')}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          if (files.length) void add(files)
        }}
      />
      <div className="row">
        {fonts.length > 0 && (
          <b>
            {uiText('我的字体')} <small>{fonts.length}</small>
          </b>
        )}
        <button
          type="button"
          className={fonts.length ? 'text-btn' : 'secondary full'}
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? (
            <LoaderCircle className="spin" size={16} />
          ) : fonts.length ? (
            <Plus size={16} />
          ) : (
            <FileType2 size={16} />
          )}
          {busy ? uiText('正在载入…') : fonts.length ? uiText('添加字体') : uiText('导入本地字体')}
        </button>
      </div>
      {fonts.length > 0 && (
        <div className="font-files">
          {fonts.map(({ id, name }) => (
            <div key={id} className="font-file">
              <button
                type="button"
                className="font-select"
                title={name}
                disabled={busy}
                aria-pressed={id === active}
                onClick={() => choose(id)}
              >
                <span className="cut">{name.replace(/\.(?:ttf|otf|woff2?)$/i, '')}</span>
                {id === active && <Check size={16} />}
              </button>
              {confirm === id ? (
                <div className="inline">
                  <button
                    type="button"
                    className="text-btn remove"
                    onClick={() => void remove(id)}
                    disabled={busy}
                  >
                    {uiText('确认删除')}
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label={uiText('取消删除')}
                    onClick={() => setConfirm('')}
                  >
                    <X />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="icon"
                  aria-label={uiText('删除字体 ') + name}
                  title={uiText('删除字体 ') + name}
                  onClick={() => setConfirm(id)}
                  disabled={busy}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {uiText(error)}
        </p>
      )}
    </div>
  )
}

export function ResourceControl(props: Props) {
  return props.kind === 'font' ? <FontControl {...props} /> : <ImageControl {...props} />
}

function ImageControl({ onReady, onClear }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const { imageName: name } = useAppearance()
  const { busy, error } = useResourceStatus('image')
  async function change(file: File | null) {
    if (await setResource('image', file)) (file ? onReady : onClear)()
  }
  return (
    <>
      <div className="row" style={{ gap: 10 }}>
        <input
          type="file"
          hidden
          ref={input}
          accept=".jpg,.jpeg,.png,.webp,.avif,.bmp,.gif,.heic,.heif"
          aria-label={uiText('选择本地背景图')}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void change(file)
          }}
        />
        <button
          type="button"
          className={'secondary inline' + (name ? '' : ' full')}
          aria-label={busy ? uiText('正在载入…') : name ? uiText('更换') : uiText('选择本地背景图')}
          disabled={busy}
          onClick={() => input.current?.click()}
          style={{ flexShrink: 0 }}
        >
          {busy ? <LoaderCircle className="spin" size={16} /> : <ImagePlus size={16} />}
          {busy ? uiText('正在载入…') : name ? uiText('更换') : uiText('导入')}
        </button>
        {name && (
          <>
            <span className="hint cut" title={name} style={{ flex: 1, minWidth: 0, margin: 0 }}>
              {name}
            </span>
            <button
              type="button"
              className="text-btn inline"
              disabled={busy}
              aria-label={uiText('清除本地背景图')}
              onClick={() => void change(null)}
              style={{ flexShrink: 0 }}
            >
              <X size={15} />
              {uiText('清除')}
            </button>
          </>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {uiText(error)}
        </p>
      )}
    </>
  )
}
