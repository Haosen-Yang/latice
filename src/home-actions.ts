import { useEffectEvent, useLayoutEffect } from 'react'
import { android } from './android'

type HomeAction = 'resume' | 'note' | 'ink'
type Shortcuts = {
  takeHomeAction?: () => string
  homeActionUnavailable?: (empty: boolean) => void
}

// Read once the shelf and progress are ready. Take the pending action only
// in the foreground, since onNewIntent can precede the WebView's onResume.
export function useHomeAction(loaded: boolean, handle: (action: HomeAction) => 'busy' | 'empty' | void) {
  const receive = useEffectEvent(() => {
    if (document.hidden) return
    const host = window.LaticeReading as Shortcuts | undefined
    const action = host?.takeHomeAction?.()
    if (action !== 'resume' && action !== 'note' && action !== 'ink') return
    const reason = handle(action)
    if (reason) host?.homeActionUnavailable?.(reason === 'empty')
  })
  useLayoutEffect(() => {
    if (!android || !loaded) return
    receive()
    window.addEventListener('latice-quick', receive)
    document.addEventListener('visibilitychange', receive)
    return () => {
      window.removeEventListener('latice-quick', receive)
      document.removeEventListener('visibilitychange', receive)
    }
  }, [loaded])
}
