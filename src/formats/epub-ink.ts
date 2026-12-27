// Accept plain colour literals only. The browser never receives a publisher's
// stylesheet. The chapter contains only canonical six-digit sRGB attributes.
const common: Record<string, string> = {
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  maroon: '#800000',
  navy: '#000080',
  teal: '#008080',
  purple: '#800080',
  orange: '#ffa500',
  yellow: '#ffff00',
  brown: '#a52a2a',
  olive: '#808000',
  lime: '#00ff00',
  aqua: '#00ffff',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  crimson: '#dc143c',
  darkred: '#8b0000',
  darkblue: '#00008b',
}
const known = new Map<string, string>()
let context: CanvasRenderingContext2D | null | undefined

export function publisherInk(raw: string) {
  if (raw.length > 90) return ''
  const color = raw.trim().toLowerCase()
  if (!color || /^(?:black|white|transparent|currentcolor|inherit|unset|initial|revert)$/.test(color))
    return ''
  if (known.has(color)) return known.get(color)!
  let hex = ''
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(color)) {
    const expanded = color.length <= 5 ? color.replace(/[\da-f]/g, '$&$&') : color
    if (expanded.slice(7) !== '00') hex = expanded.slice(0, 7)
  } else if (Object.hasOwn(common, color)) hex = common[color]
  else if (/^(?:rgb|hsl)a?\([\d.%+\- ,/]+\)$/.test(color)) {
    const style = document.createElement('span').style
    style.color = color
    const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(style.color)
    if (rgb && rgb[4] !== '0')
      hex =
        '#' +
        rgb
          .slice(1, 4)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('')
  } else if (/^[a-z]{3,24}$/.test(color) && typeof CanvasRenderingContext2D !== 'undefined') {
    if (context === undefined) context = document.createElement('canvas').getContext('2d')
    if (context) {
      context.fillStyle = '#010101'
      context.fillStyle = color
      if (/^#[\da-f]{6}$/i.test(context.fillStyle)) hex = context.fillStyle
    }
  }
  // Let the user's text colour replace the black/grey defaults so dark mode
  // and custom ink keep working even on books that colour every paragraph.
  if (hex) {
    const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
    if (Math.max(...channels) - Math.min(...channels) < 8) hex = ''
  }
  if (known.size < 512) known.set(color, hex)
  return hex
}
