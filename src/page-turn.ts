import { useLayoutEffect, useRef } from "react";
import { android } from "./android";
import { editing } from "./keyboard";
import { composeFade, composeTurn, seamStyle, turnProgress, turnVelocity } from "./turn-compositor";
import type { Prefs } from "./Panels";

declare global {
  interface Window {
    LaticeReading?: {
      retryLabel?: () => string;
      systemLanguage?: () => string;
      systemDark?: () => boolean;
      language?: () => string;
      setLanguage?: (value: string) => boolean;
      lowMemory?: () => boolean;
      freeSpace?: () => number;
      runtimeInfo?: () => string;
      showDownloads?: () => void;
      takeInterruptedBook?: () => string;
      openedBook?: (id: string) => void;
      beginIntro?: (dark: boolean) => boolean;
      endIntro?: (animate: boolean) => boolean;
      beginBook?: (
        ticket: number,
        rgb: number,
        x: number,
        y: number,
        width: number,
        height: number,
        duration: number,
      ) => void;
      finishBook?: (ticket: number, painted: boolean) => void;
      tint?: (color: number) => void;
      fullscreen?: (enabled: boolean) => void;
      pageVelocity?: (dx: number, elapsed: number, width: number, fallback: number) => number;
      stylusButton?: (x: number, y: number, when: number) => number;
      tick?: () => void;
      apply: (volume: boolean, awake: boolean, brightness: number, swipe?: boolean) => void;
    };
    laticeVolume?: (step: number) => void;
  }
}

// Only the horizontal position matters, including in scrolling mode.
export function tapDirection(x: number) {
  if (x < 1 / 3) return -1;
  if (x > 2 / 3) return 1;
  return 0;
}

// A fixed page represents the end of its interval. A flowing chapter has a
// position within the interval, including its last line at the end of a book.
export function seekPosition(ratio: number, count: number, paged: boolean) {
  const raw = Math.max(0, Math.min(1, ratio)) * count;
  // A slider can reach an exact boundary such as 29 / 100. Floating-point
  // multiplication may put it just inside the adjacent chapter or PDF page.
  const nearest = Math.round(raw);
  const scaled = Math.abs(raw - nearest) <= Number.EPSILON * raw ? nearest : raw;
  if (paged) return { chapter: Math.max(0, Math.ceil(scaled) - 1), ratio: 0 };
  const chapter = Math.min(count - 1, Math.floor(scaled));
  return { chapter, ratio: scaled - chapter };
}

// One complete column per screen. Keep the gap in sync with the CSS column gap.
const gutter = 32;
// CSS columns advance along the inline axis, top-to-bottom in vertical books.
export const stride = (flow: HTMLElement) =>
  (flow.dataset.vertical
    ? (flow.firstElementChild?.clientHeight ?? flow.clientHeight)
    : flow.clientWidth) + gutter;
export const lastPage = (flow: HTMLElement, pitch = stride(flow)) => {
  const article = flow.firstElementChild ?? flow;
  const length = flow.dataset.vertical
    ? article.scrollHeight
    : article.scrollWidth;
  return Math.max(0, Math.round((length + gutter) / pitch) - 1);
};
export function revealPage(view: HTMLElement, rect: DOMRect) {
  const flow = view.querySelector<HTMLElement>(
    ':scope > .flow[data-pages="true"]',
  );
  if (!flow) return false;
  if (flow.dataset.vertical) {
    const top = flow.firstElementChild!.getBoundingClientRect().top;
    const pitch = stride(flow);
    flow.scrollTop =
      Math.max(0, Math.floor((rect.top - top + 1) / pitch)) * pitch;
    flow.dispatchEvent(new Event("scroll"));
    return true;
  }
  const bounds = flow.getBoundingClientRect();
  const dx =
    flow.dataset.reverse === "true"
      ? bounds.right - rect.right
      : rect.left - bounds.left;
  const index = Math.floor((dx + Math.abs(flow.scrollLeft) + 1) / stride(flow));
  flow.scrollLeft = pageX(flow, Math.max(0, index));
  flow.dispatchEvent(new Event("scroll"));
  return true;
}

const reduced = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
export const pageX = (flow: HTMLElement, index: number, pitch = stride(flow)) =>
  index * pitch * (flow.dataset.reverse === "true" ? -1 : 1);

export type SwipeSample = { down: number; time: number; lastX: number; speed: number };

// DOM timestamps and coordinates are kept in ms and CSS px. Never subtract
// a WebView timestamp from Android uptime, even after a background resume.
export function sampleSwipe(s: SwipeSample, x: number, time: number) {
  const dt = time - s.time;
  if (dt > 0) {
    const v = (s.lastX - x) / dt;
    const mix = dt > 65 || !s.speed || v * s.speed < 0 ? 1 : dt / (dt + 16);
    s.speed += (v - s.speed) * mix;
  }
  s.time = time;
  s.lastX = x;
}

export function releaseVelocity(s: SwipeSample, x: number, time: number, dx: number, dy: number) {
  const delay = time - s.time;
  if (delay < 0 || Math.abs(dx) < Math.max(14, Math.abs(dy) * 1.3)) return 0;
  // UP can contain the last reversal even when Android sent no final MOVE.
  const finalStep = s.lastX - x;
  const lateMove = delay < 85 && Math.abs(finalStep) > 2;
  if (lateMove) {
    if (delay === 0 && finalStep * dx < 0) return 0;
    sampleSwipe(s, x, time);
  }
  // A stale DOM sample must not override fresher Android MOVE history.
  // When both streams have paused, the native tracker returns this zero.
  const local = delay < 85 ? s.speed : 0;
  const v = window.LaticeReading?.pageVelocity?.(dx, time - s.down, window.innerWidth, local);
  if (v === undefined || !Number.isFinite(v)) return local;
  // Android may be the only stream that saw the finger pull back between
  // DOM events. Don't restore the old forward momentum at the same point.
  if (v * dx < 0 && !lateMove) return v;
  // A short reversal can be more recent than the tracker's history window.
  const reversed = local * v < 0 || (v === 0 && local * dx < 0);
  return reversed && Math.abs(local) > 0.18 ? local : v;
}

// A slow, deliberate pull needs some distance. A short flick can use its momentum.
// Do not count a diagonal pan or a quick reversal back towards the starting point.
export function releasedPage(
  dx: number,
  dy: number,
  velocity: number,
  width: number,
  peak = dx,
) {
  const travel = Math.abs(dx);
  // Honour a pull-back even when the finger pauses before lift-off.
  if (
    peak * dx > 0 &&
    velocity * dx <= 0 &&
    Math.abs(peak - dx) > Math.max(35, width * 0.08) &&
    travel < Math.abs(peak) * 0.66
  )
    return 0;
  if (travel < 14 || travel < Math.abs(dy) * 1.3) return 0;
  const projected = dx + Math.max(-1.8, Math.min(1.8, velocity)) * 70;
  return Math.abs(projected) >= Math.min(76, width * 0.2) && dx * projected > 0
    ? Math.sign(dx)
    : 0;
}

type Axis = "scrollLeft" | "scrollTop";
type Flight = { node: HTMLElement; axis: Axis; to: number; velocity?: number };

// Drag the clipped viewport directly. After release, compose ordinary chapters
// and keep very long, fragmented layouts on the bounded scroll path.
export class PageMotion {
  private frame = 0;
  private flushDrag?: () => void;
  private spareUntil = 0;
  private flight?: Flight;
  private composed?: ReturnType<typeof composeTurn | typeof composeFade>;
  private settled = new Set<() => void>();
  private holdTimer = 0;
  private edge?: HTMLElement;
  private entrance?: Animation;
  private pulled?: HTMLElement;
  private bend = 0;
  private dragState?: { pitch: number; from: number; dx: number; fade: number; axis: Axis; factor: number };

  get moving() {
    return !!this.flight;
  }

  onRest(callback: () => void) {
    this.settled.add(callback);
    return () => { this.settled.delete(callback); };
  }

  // The viewport already points at the committed page beneath the animation.
  // Rebase once, exactly where the finger caught the paper, before dragging
  // or retargeting. Reading scrollLeft alone would jump to the destination.
  private catchPage() {
    if (!this.composed || !this.flight) return;
    const visible = this.composed.visible();
    this.composed.cancel();
    this.composed = undefined;
    if ("opacity" in visible) {
      this.flight.node.style.opacity = String(visible.opacity);
      return;
    }
    const { position, speed, pitch, sign } = visible;
    this.flight.node.scrollLeft = position;
    this.flight.velocity = speed;
    this.shade(position, pitch, sign);
  }

  // Keep the visible position under the new finger from touch-down, not
  // from the first touchmove (which can arrive several frames later).
  // A missed gesture must never leave the viewport between two columns.
  hold(flow: HTMLElement, p: Prefs, pitch: number) {
    const move = this.flight;
    if (
      !move ||
      move.node !== flow ||
      (!this.frame && !this.composed) ||
      this.dragState ||
      this.holdTimer
    )
      return;
    this.catchPage();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.holdTimer = window.setTimeout(() => {
      this.holdTimer = 0;
      if (this.flight === move)
        this.travel(flow, move.axis, move.to, p, 0, pitch);
    }, 145);
  }

  stop(finish = true) {
    const committed = this.composed?.committed;
    if (!finish) this.catchPage();
    this.composed?.cancel();
    this.composed = undefined;
    if (this.holdTimer) clearTimeout(this.holdTimer);
    this.holdTimer = 0;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.dragState = undefined;
    this.flushDrag = undefined;
    this.bend = 0;
    this.entrance?.cancel();
    this.entrance = undefined;
    if (this.pulled) this.pulled.style.removeProperty("transform");
    if (this.edge) this.edge.hidden = true;
    this.edge = this.pulled = undefined;
    const move = this.flight;
    if (!move) return;
    if (finish && !committed) move.node[move.axis] = move.to;
    move.node.style.removeProperty("opacity");
    this.flight = undefined;
    for (const ready of this.settled) ready();
  }

  private prepareEdge(node: HTMLElement, effect: Prefs["turnEffect"]) {
    const edge = node.nextElementSibling as HTMLElement | null;
    if (
      !edge ||
      effect === "fade" ||
      this.spareUntil > performance.now() ||
      (android && node.ownerDocument.documentElement.dataset.limited)
    )
      return;
    this.edge = edge;
    if (edge.dataset.paper !== effect) edge.dataset.paper = effect;
    edge.hidden = false;
  }

  private shade(offset: number, pitch: number, sign: number) {
    const edge = this.edge;
    if (!edge) return;
    const phase = Math.abs(offset / pitch) % 1;
    const style = seamStyle(phase, pitch, sign, this.bend, edge.dataset.paper === "cover");
    edge.style.transform = style.transform;
    edge.style.opacity = style.opacity;
  }

  drag(
    flow: HTMLElement,
    dx: number,
    p: Prefs,
    index: number,
    last: number,
    measuredPitch?: number,
    grip = 0.5,
  ) {
    if (p.turnEffect === "none") return;
    // Sample geometry once. Touch events can arrive faster than display frames.
    if (!this.dragState || this.flight?.node !== flow) {
      if (reduced()) return;
      this.catchPage();
      const pitch = measuredPitch ?? stride(flow);
      const axis = flow.dataset.vertical ? "scrollTop" : "scrollLeft";
      const origin = pageX(flow, index, pitch);
      const from = this.flight?.node === flow ? flow[axis] : origin;
      const fade =
        p.turnEffect === "fade" ? Number(flow.style.opacity || 1) : 1;
      this.stop(false);
      if (fade < 1) flow.style.opacity = String(fade);
      const factor = axis === "scrollTop"
        ? pitch / Math.max(1, flow.clientWidth) * (p.reverseSwipe ? -1 : 1)
        : 1;
      this.dragState = { pitch, from, dx, fade, factor, axis };
      this.flight = { node: flow, axis, to: origin };
      if (axis === "scrollLeft") this.prepareEdge(flow, p.turnEffect);
      this.shade(from, pitch, p.reverseSwipe ? -1 : 1);
    }
    const drag = this.dragState;
    this.bend = Math.sign(dx) * (0.5 - Math.max(0, Math.min(1, grip))) * 1.6;
    drag.dx = dx * drag.factor;
    if (this.frame) return;
    this.flushDrag = () => {
      this.frame = 0;
      this.flushDrag = undefined;
      const { pitch, from, dx } = drag;
      const sign = flow.dataset.reverse === "true" ? -1 : 1;
      const raw = (from + Math.max(-pitch, Math.min(pitch, dx))) * sign;
      const bounded = Math.max(0, Math.min(last * pitch, raw));
      const overshoot = (raw - bounded) * sign;
      if (overshoot) {
        this.pulled = flow;
        const d = -Math.sign(overshoot) * Math.min(32, Math.abs(overshoot) ** 0.67);
        flow.style.transform = drag.axis === "scrollLeft"
          ? "translate3d(" + d + "px,0,0)"
          : "translate3d(0," + d + "px,0)";
      } else if (this.pulled) {
        this.pulled.style.removeProperty("transform");
        this.pulled = undefined;
      }
      const dest = bounded * sign;
      if (p.turnEffect === "fade") {
        flow.style.opacity = String(
          drag.fade * (1 - Math.min(0.8, Math.abs(dest - from) / pitch)),
        );
        return;
      }
      flow[drag.axis] = dest;
      this.shade(dest, pitch, sign);
    };
    this.frame = requestAnimationFrame(this.flushDrag);
  }

  // Retarget from the visible position. Read geometry before touching the
  // previous animation's styles, and never during the animation loop.
  travel(
    node: HTMLElement,
    axis: Axis,
    target: number,
    p: Prefs,
    speed = 0,
    measuredPitch?: number,
  ) {
    this.catchPage();
    // A fast lift may precede the first vsync or the last direction change.
    // Consume exactly that pending sample before handing off to inertia.
    if (this.flushDrag && this.flight?.node === node) {
      cancelAnimationFrame(this.frame);
      this.flushDrag();
    }
    const pull = this.pulled?.style.transform;
    const opacity = Number(node.style.opacity || 1);
    const from = node[axis];
    const pitch =
      measuredPitch ??
      (axis === "scrollLeft"
        ? (this.dragState?.pitch ?? stride(node))
        : node.clientHeight);
    const span = Math.abs(target - from);
    const animated = p.turnEffect !== "none" && !reduced();
    const bend = this.bend;
    // Remember signed velocity at hand-off. Carrying the previous magnitude
    // into a reversal causes the first frame to lurch in the new direction.
    const carry = this.flight?.node === node && this.flight.axis === axis
        ? this.flight.velocity : undefined;
    const released = !!this.dragState;
    const incoming = released ? speed * (this.dragState?.factor ?? 1) : carry;
    const towards = (incoming ?? 0) * Math.sign(target - from);
    this.stop(false);
    if (pull && animated)
      this.animate(
        node,
        [{ transform: pull }, { transform: "none" }],
        Math.min(p.turnSpeed, 156),
      );
    if (!animated || (span < 0.5 && opacity === 1)) {
      node[axis] = target;
      return;
    }
    const fade = p.turnEffect === "fade";
    const horizontal = axis === "scrollLeft";
    const sign = p.reverseSwipe ? -1 : 1;
    const distance = Math.min(1, span / Math.max(1, pitch));
    const duration = Math.max(
      72,
      (p.turnSpeed *
        (this.spareUntil > performance.now() ? 0.78 : 1) *
        Math.max(fade ? 0.48 : 0.3, Math.sqrt(distance))) /
        (1 + Math.min(1.2, Math.max(0, released ? towards : Math.abs(speed))) * 0.32),
    );
    this.flight = { node, axis, to: target };
    if (horizontal && !fade) {
      this.bend = bend || Math.sign(target - from) * -0.32;
      this.prepareEdge(node, p.turnEffect);
      this.shade(from, pitch, sign);
    }
    if (fade) node.style.opacity = String(opacity);
    // A monotone cubic ends at rest. Match the incoming tangential speed where
    // possible, but never overshoot or continue moving away from the target.
    const slope = incoming === undefined
      ? horizontal ? 1.84 : 1.7
      : Math.max(towards < 0 ? 0.46 : 0.88, Math.min(2.85, towards * duration / Math.max(1, span)));
    if (horizontal && !pull) {
      const move = this.flight;
      const finish = () => { if (this.flight === move) this.stop(); };
      if (fade) this.composed = composeFade(node, target, opacity, duration, span >= 0.5, finish);
      else if (this.edge)
        this.composed = composeTurn(node, this.edge, from, target, duration, slope, pitch, sign, this.bend, finish);
      if (this.composed) return;
    }
    let swapped = false;
    const start = performance.now();
    let prior = start,
      stalls = 0;
    let shortest = 16.7;
    const draw = (time: number) => {
      // Repeated missed frames are a better signal than a device model.
      // Keep the same page destination, finger tracking and reversible easing.
      const gap = time - prior;
      if (prior !== start && gap >= 7.6) shortest = Math.min(shortest, gap);
      if (gap > Math.max(18, shortest * 1.75) && ++stalls === 2) {
        this.spareUntil = time + 2800;
        if (this.edge) this.edge.hidden = true;
        this.edge = undefined;
      }
      prior = time;
      // A touchend can land just after the vsync timestamp passed to rAF.
      // Sample the actual first draw rather than spending a frame at rest.
      const t = (Math.max(time, performance.now()) - start) / duration;
      if (t >= 1) return this.stop(!swapped);
      const ease = turnProgress(t, slope);
      if (fade) {
        // Keep ink visible at the swap, even if a frame lands exactly on it.
        const dim = 0.18;
        const alpha =
          span < 0.5
            ? opacity + (1 - opacity) * ease
            : t < 0.4
              ? opacity + (dim - opacity) * (t / 0.4)
              : dim + (1 - dim) * ((t - 0.4) / 0.6);
        node.style.opacity = String(alpha);
        if (t >= 0.4 && !swapped) {
          node[axis] = target;
          swapped = true;
        }
      } else {
        const offset = from + (target - from) * ease;
        if (this.flight) this.flight.velocity =
          (target - from) / duration * turnVelocity(t, slope);
        node[axis] = offset;
        if (horizontal) this.shade(offset, pitch, sign);
      }
      this.frame = requestAnimationFrame(draw);
    };
    this.frame = requestAnimationFrame(draw);
  }

  private animate(node: HTMLElement, frames: Keyframe[], duration: number) {
    this.entrance = node.animate(frames, {
      id: "latice-turn",
      duration,
      easing: "cubic-bezier(.2,.68,.25,1)",
    });
  }

  // Only animate the clipped viewport after the next chapter/PDF is ready.
  // Keep paper and text legible, including during a rapid chapter reversal.
  arrive(view: HTMLElement, direction: number, p: Prefs) {
    this.stop();
    if (p.turnEffect === "none" || reduced()) return;
    const vertical = p.turnAxis === "vertical";
    const fade = p.turnEffect === "fade";
    const delta =
      direction *
      (p.turnEffect === "cover" ? 38 : 26) *
      (p.reverseSwipe && !vertical ? -1 : 1);
    const offset = vertical
      ? "translate3d(0," + delta + "px,0)"
      : "translate3d(" + delta + "px,0,0)";
    this.animate(
      view,
      fade
        ? [{ opacity: 0.32 }, { opacity: 1 }]
        : [
            { opacity: 0.89, transform: offset },
            { opacity: 1, transform: "none" },
          ],
      p.turnSpeed,
    );
  }
}

function applyControls(volume: boolean, awake: boolean, brightness: number, swipe: boolean) {
  const host = window.LaticeReading;
  // A host without VelocityTracker still uses the three-argument bridge.
  if (host?.pageVelocity) host.apply(volume, awake, brightness, swipe);
  else host?.apply(volume, awake, brightness);
}

export function useAndroidReader(
  p: Prefs,
  disabled: boolean,
  turn: (step: number) => void,
) {
  const live = useRef(turn);
  live.current = turn;
  useLayoutEffect(() => {
    if (!android) return;
    const reading = () =>
      !disabled &&
      !document.hidden &&
      !editing(document.activeElement) &&
      !document.querySelector('dialog[open],.moyu-pdf[data-inking="true"]');
    const apply = () => {
      const active = reading();
      applyControls(p.volumeTurn && active, p.keepAwake, p.brightness, p.turnAxis === "horizontal" && active);
    };
    window.laticeVolume = (step) => {
      if (p.volumeTurn && reading() && Math.abs(step) === 1)
        live.current(p.volumeReverse ? -step : step);
    };
    const observer = new MutationObserver(apply);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-inking", "open"],
    });
    document.addEventListener("focusin", apply);
    document.addEventListener("focusout", apply);
    document.addEventListener("visibilitychange", apply);
    apply();
    return () => {
      delete window.laticeVolume;
      observer.disconnect();
      document.removeEventListener("focusin", apply);
      document.removeEventListener("focusout", apply);
      document.removeEventListener("visibilitychange", apply);
    };
  }, [p.volumeTurn, p.volumeReverse, p.keepAwake, p.brightness, p.turnAxis, disabled]);
  useLayoutEffect(
    () => () => {
      if (android) applyControls(false, false, -1, false);
    },
    [],
  );
}
