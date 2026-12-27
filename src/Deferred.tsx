import { uiText } from './i18n'
import { Component, lazy, Suspense, useEffect, useState, type ReactNode, type ComponentType } from 'react'
// Keep styles in their original cascade before the phone theme. Split
// the editors from the shelf and warm the chunks after the first paint.
import './notes/scan.css'
import './notes/sheet-art.css'
import './notes/photos.css'
import './notes/links.css'
import './notes/notes.css'
import './notes/notebook.css'
import './notes/gallery.css'
import './notes/pen-tools.css'
import './notes/writing.css'
import './notes/paragraphs.css'
import './notes/review.css'
import './marks.css'
import './notes/in-place.css'
import './notes/editor.css'
import './notes/note-ease.css'
import './notes/mobile-ink.css'
import './ai/enhancements.css'
import './ai/mind-map.css'
import './ai/learning.css'
import './ai/ai.css'
import './export/extract.css'
import './dav.css'
import './reading-stats.css'
import './phone-stats.css'
function Pending() {
  const [slow, show] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => show(true), 180)
    return () => clearTimeout(timer)
  }, [])
  return slow ? (
    <span className="panel-wait" role="status">
      {uiText('正在打开…')}
    </span>
  ) : null
}
class PanelGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="panel-wait" role="alert">
        {uiText('此面板未能打开，请返回后重试')}
      </div>
    ) : (
      this.props.children
    )
  }
}
function deferred<P extends object>(load: () => Promise<ComponentType<P>>) {
  let ready: ComponentType<P> | undefined
  const warm = async () => ready ?? (ready = await load())
  const AsyncPanel = lazy(async () => ({ default: await warm() })) as ComponentType<P>
  function DeferredPanel(props: P) {
    // A parent's render must not replace the component type of a live form.
    const [View] = useState<ComponentType<P>>(() => ready ?? AsyncPanel)
    return (
      <PanelGuard>
        <Suspense fallback={<Pending />}>
          <View {...props} />
        </Suspense>
      </PanelGuard>
    )
  }
  return Object.assign(DeferredPanel, { warm })
}
export const QuickNote = deferred(() => import('./notes/QuickNote').then((m) => m.QuickNote))
export const Marks = deferred(() => import('./Marks').then((m) => m.Marks))
export const loadQuickNote = () => Promise.all([QuickNote.warm(), Marks.warm()])
export const MobileInk = deferred(() => import('./notes/MobileInk').then((m) => m.MobileInk))
export const Assistant = deferred(() => import('./ai/Assistant').then((m) => m.Assistant))
export const NoteHelp = deferred(() => import('./ai/NoteHelp').then((m) => m.NoteHelp))
export const Extract = deferred(() => import('./export/Extract').then((m) => m.Extract))
export const Devices = deferred(() => import('./Devices').then((m) => m.Devices))
export const ReadingStats = deferred(() => import('./ReadingStats').then((m) => m.ReadingStats))
export const WebDavSheet = deferred(() => import('./WebDavSheet').then((m) => m.WebDavSheet))
