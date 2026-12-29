import { useEffect, useRef, useState } from 'react'
import { BookOpen, LibraryBig } from 'lucide-react'
import { Drawer } from './Drawer'
import { uiText } from './i18n'

type FileBridge = {
  incomingDocuments: () => string
  finishIncoming: (ticket: number) => void
}
type Offer = [ticket: number, count: number, name: string]

export function IncomingBooks({
  blocked,
  upload,
  notify,
}: {
  blocked: boolean
  upload: (files: File[]) => void
  notify: (message: string) => void
}) {
  const host = window.LaticeReading as Partial<FileBridge> & typeof window.LaticeReading
  const [offer, show] = useState<Offer>()
  const input = useRef<HTMLInputElement>(null)
  const announced = useRef(0)
  useEffect(() => {
    if (!host?.incomingDocuments) return
    const refresh = () => {
      const value = host.incomingDocuments?.()
      show(value ? JSON.parse(value) : undefined)
    }
    refresh()
    window.addEventListener('latice-incoming', refresh)
    const resume = () => {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('latice-incoming', refresh)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [host])
  useEffect(() => {
    if (offer && blocked && announced.current !== offer[0]) {
      announced.current = offer[0]
      notify(uiText('已收到文件，返回书库后可确认导入。'))
    }
  }, [blocked, offer, notify])
  if (!offer || blocked) return null
  const [id, count, title] = offer
  const reselect = count === 0
  function finish() {
    host?.finishIncoming?.(id)
    const next = host?.incomingDocuments?.()
    show(next ? JSON.parse(next) : undefined)
  }
  return (
    <Drawer
      key={id}
      kind="open-incoming"
      title={count === 1 ? uiText('打开文件') : uiText('导入书籍')}
      short
      close={finish}
    >
      <div className="import-results">
        {!reselect && (
          <strong className="incoming-title">
            {count === 1 ? <BookOpen /> : <LibraryBig />}
            <bdi dir="auto">
              {count === 1 ? title || uiText('收到的文件') : uiText('待导入') + ' ' + count}
            </bdi>
          </strong>
        )}
        <p>
          {reselect
            ? uiText('没有收到文件的读取权限，请在系统文件选择器中重新选择。')
            : count === 1
              ? uiText('文件将存入本机书库。已有图书会从上次阅读的位置打开。')
              : uiText('文件将存入本机书库，已有图书会自动跳过。')}
        </p>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={reselect ? undefined : 'application/x-latice-incoming-' + id}
          onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? [])
            const current = host?.incomingDocuments?.()
            if (!selected.length || !current || JSON.parse(current)[0] !== id) return
            finish()
            upload(selected)
          }}
        />
        <button type="button" onClick={() => input.current?.click()}>
          {reselect ? uiText('重新选择') : count === 1 ? uiText('导入并打开') : uiText('导入书库')}
        </button>
      </div>
    </Drawer>
  )
}
