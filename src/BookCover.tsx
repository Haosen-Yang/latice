import type { Book } from './library'
import { ModernCover } from './Design'
export const covers = ['#3b574e', '#99513a', '#3d4e63', '#867450', '#625361']
export function Cover({ book: b, variant = 'edition' }: { book: Book; variant?: string }) {
  const num = b.jacket ? undefined : b.example
  return (
    <span className="cover" aria-hidden="true">
      {num !== undefined && variant === 'modern' ? (
        <ModernCover book={b} />
      ) : num !== undefined ? (
        <span
          className={variant === 'classic' ? 'painting' : 'painting edition'}
          style={{ backgroundPosition: (num % 3) * 50 + '% ' + Math.floor(num / 3) * 100 + '%' }}
        />
      ) : b.jacket || b.cover ? (
        <img alt="" decoding="async" loading="lazy" src={b.jacket || b.cover} />
      ) : (
        <span className="binding" style={{ backgroundColor: covers[b.id.charCodeAt(3) % covers.length] }}>
          <small>{b.format}</small>
          <b>{b.title}</b>
          <i aria-hidden="true" />
        </span>
      )}
    </span>
  )
}
