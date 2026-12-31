import { uiText } from './i18n'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ChevronLeft, X, Check } from 'lucide-react'
import { android } from './android'
import { useSheetDrag } from './sheet-drag'

export function Drawer({
  title,
  heading,
  children,
  close,
  short = false,
  action,
  done = false,
  popover = false,
  kind,
  origin,
  back,
}: {
  title: string
  heading?: string
  children: ReactNode
  short?: boolean
  action?: ReactNode
  done?: boolean
  popover?: boolean
  kind?: string
  origin?: DOMRect
  back?: () => void
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const drag = useSheetDrag(ref, close, popover)
  useLayoutEffect(() => {
    if (!origin || !android) return
    const sheet = ref.current!
    const position = () => {
      const above = origin.top > innerHeight - origin.bottom
      const gap = above ? origin.top : innerHeight - origin.bottom
      if (innerHeight < 480 || gap < 256 || origin.top > innerHeight || origin.left > innerWidth) {
        delete sheet.dataset.anchored
        return
      }
      const w = Math.min(innerWidth - 24, 410)
      const x = Math.max(12, Math.min(innerWidth - 12 - w, origin.left + origin.width / 2 - w / 2))
      sheet.dataset.anchored = above ? 'above' : 'below'
      sheet.style.setProperty('--ref-x', Math.round(x) + 'px')
      sheet.style.setProperty(
        '--ref-y',
        Math.round((above ? innerHeight - origin.top : origin.bottom) + 12) + 'px',
      )
      sheet.style.setProperty('--ref-space', Math.floor(gap - 42) + 'px')
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [origin])
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    if (document.activeElement === dialog.querySelector('header button, .phone-head button')) {
      dialog.querySelector('h2')?.focus({ preventScroll: true })
    }
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      data-kind={kind}
      className={popover ? 'sheet short menu-popover' : short ? 'sheet short' : 'sheet'}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet-inside">
        {android && !popover ? (
          <div className="phone-head" data-editor={!!action} {...drag}>
            {back && (
              <button type="button" className="back-level" aria-label={uiText('返回上一级')} onClick={back}>
                <ChevronLeft />
              </button>
            )}
            {action && !back && (
              <button type="button" className="phone-close" title={uiText('关闭')} aria-label={uiText('关闭')} onClick={close}>
                <X />
              </button>
            )}
            <h2 className="cut" tabIndex={-1}>
              {heading || title}
            </h2>
            {action || (
              <button
                type="button"
                className={done ? 'phone-done' : 'phone-close'}
                title={done ? uiText('完成') : uiText('关闭')}
                aria-label={done ? uiText('完成') : uiText('关闭')}
                onClick={close}
              >
                {done ? <Check /> : <X />}
              </button>
            )}
          </div>
        ) : (
          <header className={action ? 'with-action' : undefined} {...drag}>
            {back && (
              <button type="button" className="back-level" aria-label={uiText('返回上一级')} onClick={back}>
                <ChevronLeft size={24} />
              </button>
            )}
            <h2 tabIndex={-1}>{title}</h2>
            <button
              type="button"
              className={done ? 'finish-action' : 'icon dismiss'}
              data-cancel={uiText('取消')}
              title={uiText('关闭')}
              onClick={close}
            >
              {done ? uiText('完成') : <X />}
            </button>
            {action}
          </header>
        )}
        <div
          className="sheet-body"
          onScroll={(e) =>
            e.currentTarget.previousElementSibling?.toggleAttribute(
              'data-scrolled',
              e.currentTarget.scrollTop > 0,
            )
          }
        >
          {children}
        </div>
      </div>
    </dialog>
  )
}
