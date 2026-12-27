// The filled versions keep their internal marks cut out at small tab sizes.
const forms = {
  person: (
    <>
      <circle cx="12" cy="7.35" r="4.25" />
      <path d="M3.6 19.5c0-3.4 3.85-5.55 8.4-5.55s8.4 2.15 8.4 5.55q0 1.35-1.5 1.35H5.1q-1.5 0-1.5-1.35Z" />
    </>
  ),
  home: <path d="M2.1 10.6 10.7 3q1.3-1.2 2.6 0l8.6 7.6M4.25 9.5V20q0 1 1 1H10v-6.7h4V21h4.75q1 0 1-1V9.5" />,
  shelf: (
    <path d="M3 4.6Q3 3.5 4.1 3.5h2.3q1.1 0 1.1 1.1v14.8q0 1.1-1.1 1.1H4.1Q3 20.5 3 19.4zM3 7.8h4.5M3 16.5h4.5M11 4v16M14.1 5.1l3.1-.8q.8-.2 1 .7l3.2 13.5q.2.8-.6 1l-3.1.7q-.8.2-1-.6L13.5 6.2q-.2-.9.6-1.1Z" />
  ),
  recent: <path d="M3 4.5V10h5.5M3.2 9.8a9.2 9.2 0 1 1 .8 6.8M12 6.8V12l3.5 2.1" />,
  heart: (
    <path d="M12 20.7C9.5 19 2 14.4 2 8.4c0-5.4 6.4-7.3 10-2.6 3.6-4.7 10-2.8 10 2.6 0 6-7.5 10.6-10 12.3Z" />
  ),
  notes: (
    <path d="M5 6.5a3.5 3.5 0 0 1 3.5-3.6h8.8a3.5 3.5 0 0 1 3.5 3.6v11a3.5 3.5 0 0 1-3.5 3.6H8.5A3.5 3.5 0 0 1 5 17.5zM2.6 8h4M2.6 12h4m-4 4h4M11 8h5.5M11 12h4" />
  ),
  nib: (
    <>
      <path d="M3.1 20.8 5.4 11q.2-1 1.3-1.5l7.5-3.2 3.5 3.5-3.2 7.5q-.4 1-1.5 1.3zM4 20l5.5-5.5M14.2 6.3l3.3-3.5q.7-.7 1.4 0l2.3 2.3q.7.7 0 1.4l-3.5 3.3" />
      <circle cx="10.6" cy="13.4" r="1.4" />
    </>
  ),
  newNote: (
    <path d="M12.5 3.4H7.2q-4 0-4 4v9.4q0 4 4 4h9.4q4 0 4-4v-5.3M9.3 11.9l9-9a1.8 1.8 0 0 1 2.6 2.6l-9 9-3.8 1.2zM16.8 4.6l2.5 2.5" />
  ),
  add: <path d="M12 3v18M3 12h18" />,
  search: (
    <>
      <circle cx="10.4" cy="10.4" r="7.6" />
      <path d="m16 16 5.2 5.2" />
    </>
  ),
  menu: (
    <g stroke="none" fill="currentColor">
      {[7, 17].map((x) => [7, 17].map((y) => <circle key={x + '-' + y} cx={x} cy={y} r="1.92" />))}
    </g>
  ),
  more: (
    <g fill="currentColor" stroke="none">
      {[4.2, 12, 19.8].map((x) => (
        <circle key={x} cx={x} cy="12" r="1.85" />
      ))}
    </g>
  ),
  appearance: (
    <>
      <circle cx="12" cy="12" r="9.2" />
      <path fill="currentColor" stroke="none" d="M12 2.8a9.2 9.2 0 0 0 0 18.4Z" />
    </>
  ),
  bookmark: <path d="M5.5 6q0-3 3-3h7q3 0 3 3v14.2q0 1-.85.42L12 16.7l-5.65 3.92q-.85.58-.85-.42Z" />,
  chapters: (
    <>
      <path d="M8.7 5h12M8.7 12h12M8.7 19h12" />
      <path strokeWidth="2.65" d="M3.65 5h.1M3.65 12h.1M3.65 19h.1" />
    </>
  ),
  assistant: (
    <>
      <path d="M12 3C6.2 3 2 6.6 2 11.3q0 4 3.7 6.45L5 21.3l5.1-1.88c6.38.93 11.9-2.77 11.9-8.12C22 6.6 17.8 3 12 3Z" />
      <path d="M8.5 10v1.5q0 1.5-1.1 2.1M14.8 10v1.5q0 1.5-1.1 2.1" strokeWidth="2.3" />
    </>
  ),
  focus: (
    <path d="M3.3 9V5.6q0-2.3 2.3-2.3H9m6 0h3.4q2.3 0 2.3 2.3V9M3.3 15v3.4q0 2.3 2.3 2.3H9m6 0h3.4q2.3 0 2.3-2.3V15" />
  ),
  grid: (
    <>
      {[3, 14].map((x) =>
        [3, 14].map((y) => <rect key={x + '-' + y} x={x} y={y} width="7" height="7" rx="1.5" />),
      )}
    </>
  ),
  rows: <path d="M3.5 5h2m4.5 0h11M3.5 12h2m4.5 0h11M3.5 19h2m4.5 0h11" strokeWidth="2.1" />,
  sort: <path d="M7 3.5v17m-4-4 4 4 4-4M11.5 5H21m-9.5 5h7m-7 5H16" />,
}
const filled = {
  person: (
    <>
      <circle cx="12" cy="7.1" r="4.9" />
      <path d="M2.6 19.6c0-4.05 4.25-6.44 9.4-6.44s9.4 2.39 9.4 6.44q0 1.95-2.1 1.95H4.7q-2.1 0-2.1-1.95Z" />
    </>
  ),
  home: (
    <path d="M1.4 10.8 10.5 2.6q1.5-1.3 3 0l9.1 8.2q1.2 1.4-.85 1.4h-1.3v7.3q0 2-2 2H14v-7h-4v7H5.55q-2 0-2-2v-7.3h-1.3q-2.05 0-.85-1.4Z" />
  ),
  shelf: (
    <path
      fillRule="evenodd"
      d="M2 4.8q0-2 2-2h2q2 0 2 2v14.4q0 2-2 2H4q-2 0-2-2zM3.5 7v1.6h3V7zM3.5 16v1.6h3V16zM10 4.2q0-1.4 1.4-1.4t1.4 1.4v15.6q0 1.4-1.4 1.4T10 19.8zM14.2 5q-.3-1.3 1-1.6l2.2-.5q1.3-.3 1.6 1l3.4 14.9q.3 1.3-1 1.6l-2.2.5q-1.3.3-1.6-1z"
    />
  ),
  recent: (
    <path
      fillRule="evenodd"
      d="M12 1.9a10.1 10.1 0 1 0 0 20.2 10.1 10.1 0 1 0 0-20.2ZM11 6.5a1 1 0 0 1 2 0v5l3 1.8a1 1 0 0 1-1 1.7l-3.5-2.1a1 1 0 0 1-.5-.9Z"
    />
  ),
  notes: (
    <path
      fillRule="evenodd"
      d="M4 6q0-4 4-4h9.4q4 0 4 4v12q0 4-4 4H8q-4 0-4-4v-1H2a1 1 0 0 1 0-2h2v-2H2a1 1 0 0 1 0-2h2V9H2a1 1 0 0 1 0-2h2ZM10 7v1.8h7V7zm0 4v1.8h5V11z"
    />
  ),
  heart: forms.heart,
  bookmark: forms.bookmark,
  grid: forms.grid,
}
export type GlyphName = keyof typeof forms
export function Glyph({
  name,
  solid = false,
  size = 22,
}: {
  name: GlyphName
  solid?: boolean
  size?: number
}) {
  const ink = solid ? filled[name as keyof typeof filled] : null
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={ink ? 'currentColor' : 'none'}
      stroke={ink ? 'none' : 'currentColor'}
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ink || forms[name]}
    </svg>
  )
}
