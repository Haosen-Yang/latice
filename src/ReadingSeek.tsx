import { uiText } from './i18n'
import { useRef, useState, type CSSProperties } from "react";
import { percent } from "./library";

export type SeekProps = {
  position: number;
  seek: (value: number) => void;
  describe: (value: number) => string;
};

// The slider previews destinations locally. Only commit when a drag ends,
// so crossing 100 chapters cannot queue 100 layouts, saves or PDF renders.
export function ReadingSeek({
  position,
  seek,
  describe,
  compact,
}: SeekProps & { compact?: boolean }) {
  const held = useRef<number | null>(null);
  const pending = useRef<number | undefined>(undefined);
  const [preview, display] = useState<number>();
  const at = preview ?? position;
  const title = preview === undefined ? "" : describe(preview);
  function finish(pointerId: number, commit: boolean) {
    if (held.current !== pointerId) return;
    held.current = null;
    const next = pending.current;
    pending.current = undefined;
    display(undefined);
    if (commit && next !== undefined && next !== position) seek(next);
  }
  return (
    <>
      <input
        type="range"
        aria-label={compact ? uiText('全书进度') : uiText('阅读进度')}
        aria-valuetext={title ? title + " · " + percent(at) : percent(at)}
        min={0}
        max={10000}
        value={Math.round(at * 10000)}
        style={
          compact
            ? { backgroundSize: at * 100 + "% 4px,100% 4px" }
            : ({ "--read-progress": at * 100 + "%" } as CSSProperties)
        }
        onPointerDown={(e) => {
          if (e.isPrimary && !e.button) {
            held.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onChange={(e) => {
          const value = Number(e.target.value) / 10000;
          if (held.current === null) return seek(value);
          pending.current = value;
          display(value);
        }}
        onPointerUp={(e) => finish(e.pointerId, true)}
        onPointerCancel={(e) => finish(e.pointerId, false)}
        onLostPointerCapture={(e) => finish(e.pointerId, false)}
      />
      {title && (
        <output className="seek-preview" aria-hidden="true">
          <b className="cut">{title}</b>
          {percent(at)}
        </output>
      )}
    </>
  );
}
