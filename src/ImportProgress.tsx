import { useLayoutEffect, useRef } from 'react'
import { ArrowRight, FolderOpen, LoaderCircle, RotateCw, X } from 'lucide-react'
import { Drawer } from './Drawer'
import { uiText } from './i18n'
import { extensions } from './library'
import './import-progress.css'

export type LibraryTask =
  | { kind: 'open'; name: string }
  | { kind: 'import'; name: string; index: number; total: number; stopping?: boolean }

export type ImportReport = {
  added: number
  existing: number
  failed: { file: File; reason: string; retryable: boolean }[]
  pending: File[]
}

export function LibraryProgress({ task, cancel }: { task: LibraryTask; cancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[role=status]')?.focus({ preventScroll: true })
    return () => dialog.close()
  }, [])
  const opening = task.kind === 'open'
  const stopping = !opening && task.stopping
  const label = opening ? uiText('正在打开') : stopping ? uiText('正在停止…') : uiText('正在导入')
  return (
    <dialog
      ref={ref}
      className="busy library-progress"
      data-opening={opening}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <section>
        <LoaderCircle className="spin" size={20} aria-hidden="true" />
        <span role="status" tabIndex={-1} aria-live="polite" aria-atomic="true">
          <strong>
            {label}
            {!opening && task.total > 1 && (
              <small>
                {task.index} / {task.total}
              </small>
            )}
          </strong>
          <bdi dir="auto">{task.name}</bdi>
        </span>
        <button
          type="button"
          disabled={stopping}
          onClick={cancel}
          aria-label={opening ? uiText('取消打开') : uiText('停止导入')}
        >
          <X size={18} />
        </button>
      </section>
    </dialog>
  )
}

export function ImportResults({
  result,
  close,
  retry,
}: {
  result: ImportReport
  close: () => void
  retry: (files: File[]) => void
}) {
  const { added, existing, failed, pending } = result
  const stopped = pending.length > 0
  const title = stopped
    ? uiText('已停止导入')
    : added || existing
      ? uiText('部分文件未导入')
      : uiText('未能导入')
  const remaining = [...pending, ...failed.filter((f) => f.retryable).map((f) => f.file)]
  const picker = useRef<HTMLInputElement>(null)
  return (
    <Drawer kind="import-results" short title={title} close={close} done>
      <div className="import-results">
        {(added > 0 || existing > 0 || stopped) && (
          <p>
            {[
              added > 0 && uiText('新导入') + ' ' + added,
              existing > 0 && uiText('书库已有') + ' ' + existing,
              stopped && uiText('待导入') + ' ' + pending.length,
            ]
              .filter(Boolean)
              .join('  ·  ')}
          </p>
        )}
        {failed.length > 0 && (
          <ul>
            {failed.map(({ file, reason }, index) => (
              <li key={index}>
                <bdi dir="auto" title={file.name}>
                  {file.name}
                </bdi>
                <span>{uiText(reason)}</span>
              </li>
            ))}
          </ul>
        )}
        {remaining.length ? (
          <button type="button" onClick={() => retry(remaining)}>
            {stopped ? <ArrowRight size={18} /> : <RotateCw size={17} />}
            {stopped ? uiText('继续导入') : uiText('重试失败的文件')}
          </button>
        ) : (
          <>
            <input
              hidden
              ref={picker}
              type="file"
              multiple
              accept={extensions.map((ext) => '.' + ext).join(',')}
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files ?? [])
                if (files.length) retry(files)
                e.currentTarget.value = ''
              }}
            />
            <button type="button" onClick={() => picker.current?.click()}>
              <FolderOpen size={18} />
              {uiText('重新选择')}
            </button>
          </>
        )}
      </div>
    </Drawer>
  )
}
