// Android may suspend the WebView without dispatching pointercancel. Finish
// the current nib stroke *before* QuickNote flushes its debounced draft.
export function listenForInkInterruption(interrupt: () => void) {
  const hidden = () => {
    if (document.hidden) interrupt()
  }
  window.addEventListener('pagehide', interrupt, true)
  document.addEventListener('visibilitychange', hidden, true)
  return () => {
    window.removeEventListener('pagehide', interrupt, true)
    document.removeEventListener('visibilitychange', hidden, true)
  }
}
