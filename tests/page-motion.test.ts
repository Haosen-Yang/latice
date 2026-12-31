import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PageMotion,
  pageX,
  releasedPage,
  seekPosition,
  lastPage,
  stride,
} from "../src/page-turn";
import type { Prefs } from "../src/Panels";

const prefs = { turnSpeed: 215, turnEffect: "slide" } as Prefs;

function screen(reduced = false) {
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0,
    clock = 0;
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("performance", { now: () => clock });
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    pending.set(++id, fn);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (n: number) => pending.delete(n));
  const flow = {
    clientWidth: 316,
    scrollLeft: 0,
    dataset: { reverse: "false" },
    style: { removeProperty() {} },
  } as unknown as HTMLElement;
  return {
    flow,
    pending,
    frame(ms: number) {
      clock += ms;
      const callbacks = [...pending.values()];
      pending.clear();
      for (const fn of callbacks) fn(clock);
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("安卓翻页", () => {
  it("快速连续点按平滑衔接，反向时第一帧制动且不越过目标", () => {
    const {flow,frame,pending} = screen();
    const motion = new PageMotion();
    motion.travel(flow,"scrollLeft",348,prefs);
    frame(48);
    const pos=flow.scrollLeft;
    frame(8);
    const delta=flow.scrollLeft-pos;
    const before=flow.scrollLeft;
    motion.travel(flow,"scrollLeft",696,prefs);
    frame(8);
    const continued=flow.scrollLeft-before;
    expect(continued).toBeGreaterThan(delta*.7);
    expect(continued).toBeLessThan(delta*1.4);
    const turn=flow.scrollLeft;
    motion.travel(flow,"scrollLeft",0,prefs);
    frame(8);
    expect(flow.scrollLeft).toBeLessThan(turn);
    expect(turn-flow.scrollLeft).toBeLessThan(delta);
    let visible=flow.scrollLeft;
    for(let i=0;i<32;i++){
      frame(8);
      expect(flow.scrollLeft).toBeLessThanOrEqual(visible);
      expect(flow.scrollLeft).toBeGreaterThanOrEqual(0);
      visible=flow.scrollLeft;
    }
    expect(visible).toBe(0);
    expect(pending.size).toBe(0);
  });
  it("同一帧内抬手或折返时，松手动画继承最后一次触摸", () => {
    const {flow, frame, pending} = screen();
    const motion = new PageMotion();
    motion.drag(flow, 82, prefs, 0, 4, 348);
    motion.drag(flow, 106, prefs, 0, 4, 348);
    motion.travel(flow, "scrollLeft", 348, prefs, 1.2, 348);
    expect(flow.scrollLeft).toBe(106);
    expect(pending.size).toBe(1);
    frame(8);
    const latest = flow.scrollLeft;
    motion.drag(flow, -52, prefs, 1, 4, 348);
    motion.travel(flow, "scrollLeft", 0, prefs, -0.7, 348);
    expect(flow.scrollLeft).toBeCloseTo(latest - 52);
    expect(pending.size).toBe(1);
    frame(230);
    expect(flow.scrollLeft).toBe(0);
    expect(pending.size).toBe(0);
  });
  it("手势中断不在下一页回放残留位移", () => {
    const {flow, frame, pending} = screen();
    const motion = new PageMotion();
    motion.drag(flow, 132, prefs, 0, 4, 348);
    motion.stop(false);
    motion.travel(flow, "scrollLeft", 348, prefs, 0, 348);
    expect(flow.scrollLeft).toBe(0);
    frame(230);
    expect(flow.scrollLeft).toBe(348);
    expect(pending.size).toBe(0);
  });
  it("竖排拖动只取一次视口宽度，多次移动仍然共用一帧", () => {
    const {flow,frame,pending} = screen();
    const motion = new PageMotion();
    let reads=0;
    flow.dataset.vertical="vertical-rl";
    flow.scrollTop=0;
    Object.defineProperty(flow, "clientWidth", {get:()=>{reads++;return 300}});
    for(let dx=10;dx<=130;dx+=10)motion.drag(flow,dx,prefs,0,4,600);
    expect(reads).toBe(1);
    expect(pending.size).toBe(1);
    frame(16);
    expect(flow.scrollTop).toBe(260);
  });
  it("进度预览和落点一致，固定页用页尾，流式正文保留章内比例", () => {
    expect(seekPosition(0, 12, true)).toEqual({ chapter: 0, ratio: 0 });
    expect(seekPosition(0.25, 12, true)).toEqual({ chapter: 2, ratio: 0 });
    expect(seekPosition(0.25, 12, false)).toEqual({ chapter: 3, ratio: 0 });
    expect(seekPosition(0.5, 3, false)).toEqual({ chapter: 1, ratio: 0.5 });
    expect(seekPosition(1, 1, false)).toEqual({ chapter: 0, ratio: 1 });
    expect(seekPosition(1, 3, true)).toEqual({ chapter: 2, ratio: 0 });
    expect(seekPosition(0.29, 100, false)).toEqual({ chapter: 29, ratio: 0 });
    expect(seekPosition(0.07, 100, true)).toEqual({ chapter: 6, ratio: 0 });
    expect(seekPosition(0.2899, 100, false).chapter).toBe(28);
    expect(seekPosition(0.0701, 100, true).chapter).toBe(7);
  });
  it("覆页折痕随握点变化，取消手势后平滑复位", () => {
    const { flow, frame, pending } = screen();
    const motion = new PageMotion();
    const edge = { hidden: true, style: { transform: "" }, dataset: {} };
    Object.defineProperty(flow, "nextElementSibling", { value: edge });
    const paper = { ...prefs, turnEffect: "cover" };
    motion.drag(flow, 156, paper, 0, 4, 348, 0.2);
    frame(16);
    expect(edge.style.transform).toContain("skewX(0.");
    motion.drag(flow, 156, paper, 0, 4, 348, 0.8);
    frame(16);
    expect(edge.style.transform).toContain("skewX(-0.");
    motion.travel(flow, "scrollLeft", 0, paper);
    frame(16);
    expect(flow.scrollLeft).toBeGreaterThan(0);
    expect(flow.scrollLeft).toBeLessThan(156);
    frame(215);
    expect(flow.scrollLeft).toBe(0);
    expect(edge.hidden).toBe(true);
    expect(pending.size).toBe(0);
  });
  it("区分短促轻扫、停留、折返和斜向滚动", () => {
    expect(releasedPage(34, 1, 0.8, 360)).toBe(1);
    expect(releasedPage(-94, 15, 0, 360)).toBe(-1);
    expect(releasedPage(34, 1, 0, 360)).toBe(0);
    expect(releasedPage(95, 1, -1, 360)).toBe(0);
    expect(releasedPage(98, 96, 0, 360)).toBe(0);
  });
  it("拖动跟随手指，取消后退回原页，反向排版保持同一页码", () => {
    const { flow, frame, pending } = screen();
    const m = new PageMotion();
    flow.dataset.reverse = "true";
    flow.scrollLeft = pageX(flow, 1);
    m.drag(flow, -88, { ...prefs, reverseSwipe: true }, 1, 8);
    frame(16);
    expect(flow.scrollLeft).toBe(-436);
    m.stop();
    expect(flow.scrollLeft).toBe(-348);
    expect(pending.size).toBe(0);
  });
  it("翻页途中再次按住，从手指触碰的位置接着拖，不跳到目标页", () => {
    const { flow, frame, pending } = screen();
    const m = new PageMotion();
    vi.stubGlobal("window", { setTimeout: () => 19 });
    m.travel(flow, "scrollLeft", 348, prefs);
    frame(55);
    const position = flow.scrollLeft;
    m.hold(flow, prefs, 348);
    frame(75);
    expect(flow.scrollLeft).toBe(position);
    expect(pending.size).toBe(0);
    m.drag(flow, -42, prefs, 1, 3, 348);
    frame(16);
    expect(flow.scrollLeft).toBeCloseTo(position - 42);
    m.stop();
    expect(flow.scrollLeft).toBe(348);
  });
  it("重新按下后未发生拖动会自动完成翻页", () => {
    const { flow, frame } = screen();
    const m = new PageMotion();
    let release = () => {};
    vi.stubGlobal("window", {
      setTimeout(fn: () => void) {
        release = fn;
        return 7;
      },
    });
    m.travel(flow, "scrollLeft", 348, prefs);
    frame(45);
    m.hold(flow, prefs, 348);
    release();
    frame(260);
    expect(flow.scrollLeft).toBe(348);
    expect(m.moving).toBe(false);
  });
  it("连续点按从当前画面接力，第一帧不跳到旧目标", () => {
    const { flow, frame, pending } = screen();
    const m = new PageMotion();
    m.travel(flow, "scrollLeft", pageX(flow, 1), prefs);
    frame(40);
    const mid = flow.scrollLeft;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(348);
    m.travel(flow, "scrollLeft", pageX(flow, 2), prefs);
    expect(flow.scrollLeft).toBe(mid);
    expect(pending.size).toBe(1);
    frame(216);
    expect(flow.scrollLeft).toBe(696);
    expect(m.moving).toBe(false);
  });
  it("减少动态效果时不保留拖动帧或过渡动画", () => {
    const { flow, pending } = screen(true);
    const m = new PageMotion();
    m.drag(flow, 120, prefs, 0, 8);
    expect(flow.scrollLeft).toBe(0);
    m.travel(flow, "scrollLeft", 348, prefs);
    expect(flow.scrollLeft).toBe(348);
    expect(pending.size).toBe(0);
  });
  it("只在拖动开始读取列宽，多次触摸更新合用一帧，交接松手动画时不跳页", () => {
    const { flow, frame, pending } = screen();
    const motion = new PageMotion();
    const getWidth = vi.fn(() => 316);
    Object.defineProperty(flow, "clientWidth", { get: getWidth });
    const edge = { hidden: true, style: {}, dataset: {} };
    Object.defineProperty(flow, "nextElementSibling", { value: edge });
    const paper = { ...prefs, turnEffect: "cover" };
    for (const dx of [20, 32, 60, 132]) motion.drag(flow, dx, paper, 0, 4);
    expect(pending.size).toBe(1);
    expect([...pending.keys()]).toEqual([1]);
    frame(16);
    expect(flow.scrollLeft).toBe(132);
    expect(edge.hidden).toBe(false);
    expect(edge.dataset).toMatchObject({ paper: "cover" });
    motion.travel(flow, "scrollLeft", 348, paper);
    frame(16);
    expect(flow.scrollLeft).toBeGreaterThan(132);
    frame(220);
    expect(edge.hidden).toBe(true);
    expect(flow.scrollLeft).toBe(348);
    expect(getWidth).toHaveBeenCalledTimes(1);
  });
  it("翻页途中反向拖动从可见位置起步，取消时回到已提交页", () => {
    const { flow, frame, pending } = screen();
    const motion = new PageMotion();
    motion.travel(flow, "scrollLeft", 348, prefs);
    frame(52);
    const visible = flow.scrollLeft;
    motion.drag(flow, -33, prefs, 1, 4);
    frame(16);
    expect(flow.scrollLeft).toBeCloseTo(visible - 33);
    motion.stop();
    expect(flow.scrollLeft).toBe(348);
    expect(pending.size).toBe(0);
  });
  it("滚动中连续反向，不重播前一个目标，触摸接管时停在当前行", () => {
    const { flow, frame, pending } = screen();
    Object.defineProperty(flow, "clientHeight", { value: 760 });
    flow.scrollTop = 330;
    const motion = new PageMotion();
    motion.travel(flow, "scrollTop", 1000, prefs);
    frame(88);
    const visible = flow.scrollTop;
    motion.travel(flow, "scrollTop", 330, prefs);
    expect(flow.scrollTop).toBe(visible);
    frame(20);
    expect(flow.scrollTop).toBeLessThan(visible);
    const interrupted = flow.scrollTop;
    motion.stop(false);
    frame(300);
    expect(flow.scrollTop).toBe(interrupted);
    expect(pending.size).toBe(0);
  });
  it("淡化只切换一次内容，跨章入场可替换且遵守减少动态", () => {
    const { flow, frame } = screen();
    const set = vi.fn();
    Object.defineProperty(flow, "scrollLeft", { get: () => 0, set });
    const motion = new PageMotion();
    motion.travel(flow, "scrollLeft", 348, { ...prefs, turnEffect: "fade" });
    for (let i = 0; i < 20; i++) frame(16);
    expect(set).toHaveBeenCalledExactlyOnceWith(348);
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }));
    Object.defineProperty(flow, "animate", { value: animate });
    motion.arrive(flow, 1, { ...prefs, reverseSwipe: true });
    motion.arrive(flow, 1, {
      ...prefs,
      reverseSwipe: true,
      turnAxis: "vertical",
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenLastCalledWith(
      [
        expect.objectContaining({
          transform: expect.stringMatching(/^translate3d\(0,\d+px/),
        }),
        expect.anything(),
      ],
      expect.objectContaining({ duration: 215 }),
    );
    vi.stubGlobal("document", { hidden: true });
    motion.arrive(flow, -1, prefs);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(animate).toHaveBeenCalledTimes(2);
  });
  it("首翻复用排版阶段的列宽与纸页图层，不在手势中重新测量", () => {
    const { flow, frame } = screen();
    const motion = new PageMotion();
    const getWidth = vi.fn(() => 316);
    const writePaper = vi.fn();
    Object.defineProperty(flow, "clientWidth", { get: getWidth });
    const edge = {
      hidden: true,
      style: {},
      dataset: Object.defineProperty({}, "paper", {
        get: () => "slide",
        set: writePaper,
      }),
    };
    Object.defineProperty(flow, "nextElementSibling", { value: edge });
    Object.defineProperty(flow, "scrollWidth", { value: 1708 });
    const pitch = stride(flow);
    expect(lastPage(flow, pitch)).toBe(4);
    motion.travel(flow, "scrollLeft", pageX(flow, 1, pitch), prefs, 0, pitch);
    frame(16);
    expect(flow.scrollLeft).toBeGreaterThan(0);
    motion.drag(flow, -12, prefs, 1, 4, pitch);
    frame(16);
    motion.travel(flow, "scrollLeft", pageX(flow, 0, pitch), prefs, 0, pitch);
    frame(240);
    expect(getWidth).toHaveBeenCalledTimes(1);
    expect(writePaper).not.toHaveBeenCalled();
    expect(flow.scrollLeft).toBe(0);
    expect(edge.hidden).toBe(true);
  });
  it("触摸恰好发生在垂直同步之后，首个 RAF 时刻早于事件时仍会移动", () => {
    const { flow, pending } = screen();
    const motion = new PageMotion();
    let now = 101;
    vi.stubGlobal("performance", { now: () => now });
    motion.travel(flow, "scrollLeft", 348, prefs);
    now = 106;
    const draw = [...pending.values()][0];
    pending.clear();
    draw(100);
    expect(flow.scrollLeft).toBeGreaterThan(0);
    expect(flow.scrollLeft).toBeLessThan(30);
    motion.stop();
    expect(flow.scrollLeft).toBe(348);
    expect(pending.size).toBe(0);
  });
});
