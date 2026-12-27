import { useId } from 'react'
type Tool = 'pen' | 'marker' | 'erase' | 'pencil' | 'ball'
export function PenTip({ kind, color }: { kind: Tool; color: string }) {
  const id = useId()
  const steel = 'url(#' + id + '-steel)'
  const gloss = 'url(#' + id + '-gloss)'
  return (
    <svg className="pen-tip" viewBox="0 0 32 48" aria-hidden="true" color={color}>
      <defs>
        <linearGradient id={id + '-steel'}>
          <stop stopColor="#8e99a7" />
          <stop offset=".28" stopColor="#fff" />
          <stop offset=".61" stopColor="#e1e6ee" />
          <stop offset=".92" stopColor="#a9b3c2" />
          <stop offset="1" stopColor="#d5dae2" />
        </linearGradient>
        <linearGradient id={id + '-gloss'}>
          <stop stopOpacity=".28" />
          <stop offset=".24" stopColor="#fff" stopOpacity=".38" />
          <stop offset=".51" stopColor="#fff" stopOpacity="0" />
          <stop offset=".92" stopOpacity=".2" />
          <stop offset="1" stopColor="#fff" stopOpacity=".14" />
        </linearGradient>
      </defs>
      {kind === 'pencil' ? (
        <>
          <path d="M6 23 16 2l10 21v27H6Z" fill="#e7c2a0" />
          <path d="m16 2 4 8h-8Z" fill="currentColor" />
          <path d="M6 23l5-3 5 3 5-3 5 3v27H6Z" fill="currentColor" />
          <path d="M11 20l5 3 5-3v30H11Z" fill="#fff4" />
          <path d="M6 23 16 2l10 21v27H6Z" fill={gloss} />
        </>
      ) : kind === 'ball' ? (
        <>
          <path d="M14 6h4l6 15H8Z" fill={steel} stroke="#7a858f" strokeWidth=".7" />
          <circle cx="16" cy="5" r="2.1" fill="currentColor" />
          <path d="M7 19h18v31H7Z" fill="currentColor" />
          <path d="M7 19h18v31H7Z" fill={gloss} />
          <path d="M7 24h18v2H7zM7 30h18v2H7zM7 36h18v2H7z" fill={steel} />
        </>
      ) : kind === 'pen' ? (
        <>
          <path
            d="M15 2h2q2 9 8 15l-3 11H10L7 17q6-6 8-15Z"
            fill={steel}
            stroke="#707887"
            strokeWidth=".85"
          />
          <path d="m10 17 6 6 6-6M16 2v12" fill="none" stroke="#454f60" strokeWidth="1.2" />
          <circle cx="16" cy="14" r="2" fill="#3a4151" />
          <rect x="6" y="26" width="20" height="24" rx="3" fill="currentColor" />
          <rect x="6" y="26" width="20" height="24" rx="3" fill={gloss} />
          <path d="M6 29h20v2H6zM6 34h20v1H6z" fill={steel} />
        </>
      ) : kind === 'marker' ? (
        <>
          <path d="M9 19V10L23 4v15Z" fill="currentColor" />
          <path d="M9 19V10L23 4v15Z" fill={gloss} />
          <path d="m9 10 14-6v3l-14 6Z" fill="#fff" opacity=".35" />
          <path d="M7 16h18v5l4 7v22H3V28l4-7Z" fill={steel} stroke="#919bad" strokeWidth=".7" />
          <path d="M3 29h26v6H3Z" fill="currentColor" />
          <path d="M3 29h26v6H3Z" fill={gloss} />
          <path d="M7 20h18" stroke="#69758b" strokeWidth="1" />
        </>
      ) : (
        <>
          <rect x="4" y="9" width="24" height="39" rx="5" fill="currentColor" />
          <rect x="4" y="9" width="24" height="39" rx="5" fill={gloss} />
          <path d="M4 26h24v23H4Z" fill={steel} stroke="#8e96a4" strokeWidth=".7" />
          <path d="M4 28h24M4 31h24M4 34h24" stroke="#566787" strokeWidth="1" opacity=".6" />
        </>
      )}
    </svg>
  )
}
