// 动画时间轴：进度 → 参数值
import { clamp } from '../render/util.js';

export const EASINGS = {
  linear: { label: '线性', fn: (t) => t },
  easeInOut: { label: '缓入缓出', fn: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) },
  sine: { label: '正弦往复', fn: (t) => (1 - Math.cos(t * Math.PI)) / 2 },
};

// 动画语义（与「参数」页说明一致）：
//   循环往复：在 [下限, 上限] 之间连续往返（三角波），一个周期 = 一次往返
//   单程折返：只在「当前值 ↔ 上限」之间往返
// 两者都从参数的当前值 v 出发（循环往复通过隐含相位实现），所以预设与用户
// 拖动滑块后的初值都会被尊重，且全程连续无跳变。
//
// 时间原点（anchor）：动画波形相对「用户最后一次手动设定该参数值时的进度」展开。
// 于是「原点处恰好取到当前值」（相位为 0 时）—— 播放中拖动滑块也不会让曲线跳变，
// 而播放/拖动时间轴都只是在这个原点两侧连续推移。
// 相位不为 0 的原点处取值 = waveform(相位)：与滑块值相差一个固定、与进度无关的
// 偏移量（README「动画模型」的约定语义，tests 固定）。
function frac(x) { const r = x % 1; return r < 0 ? r + 1 : r; }

// 三角波：0 → 1 → 0
function tri(p) { return p < 0.5 ? p * 2 : 2 - p * 2; }
// 缓动的反函数（二分，缓动函数单调递增）
function easeInv(fn, t) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (fn(m) < t) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

// 参数动画的时间原点：用户最后一次手动设定该参数值（或启用动画）时的进度。
// 缺省视为 0（从动画起点出发）。存放在 paramCfg 的 _anchor 字段，
// 属于运行时状态，不参与序列化。
// 注意：相位把整条波形沿时间轴平移（多参数错相的机制本身），
// 因此原点处取值 = waveform(相位)，相位不为 0 时与滑块值相差一个固定偏移——
// 这是 README「动画模型」里明示的语义，由 tests/app.test 与 regression 固定。
export function anchorOf(cfg) {
  return Number.isFinite(cfg?._anchor) ? cfg._anchor : 0;
}
export function setAnchor(cfg, progress) {
  if (!cfg) return;
  cfg._anchor = Number.isFinite(progress) ? progress : 0;
}
export function clearAnchors(state) {
  for (const cfg of Object.values(state.paramCfg || {})) delete cfg._anchor;
}

// ---------- 波形（取值的形状） ----------
// 两种循环模式写成同一个式子，形状突变时才能用同一套代码反解新的时间原点：
//   value = base + amp * ease(tri(frac(P + phase + p0)))
//   P = rev * (progress - anchor)  相对时间原点推进的时间（倒放时整体取反）
//   tri：三角波 0 → 1 → 0（frac<0.5 上升，[0.5,1) 下降）
//   循环往复：base=min, amp=span, p0=隐含相位（使原点处恰为 v）
//   单程折返：base=v,   amp=max-v, p0=0（v → 上限 → v）
// shape = { easing, loop, reverse }；cfg 需要 { v, min, max, phase }
function waveSpec(shape, cfg) {
  const min = Math.min(cfg.min, cfg.max);
  const max = Math.max(cfg.min, cfg.max);
  // 无论开没开动画都夹到 [min, max]：夹取规则不一致时，「勾选动画」与
  // 「取消动画」会给出两个不同的取值（曲线在勾选瞬间跳一下），
  // 而 v 落在区间外只可能来自预设/存档——写侧已统一夹好，这里是兜底
  const v = clamp(cfg.v, min, max);
  const span = max - min;
  const ease = (EASINGS[shape.easing] || EASINGS.linear).fn;
  const rev = shape.reverse ? -1 : 1;
  const phase = cfg.phase || 0;
  // 区间塌成一点（min===max）：波形无从展开，取值恒为 v
  if (!(span > 0)) return { base: v, amp: 0, ease, phase, p0: 0, rev };
  // 「单程折返」在当前值已经等于上限时会退化成「v + (max - v)·u ≡ max」：
  // 时间轴在走而曲线纹丝不动，看起来像坏了。此时退回整区间往返。
  //
  // 注意这条分支的取值范围是 [v, max]（底端是滑块值），比「循环往复」的
  // [min, max] 窄。于是从「循环往复」切到「单程折返」时，若切换瞬间的取值
  // x 落在 v 下面，新波形根本取不到 x —— 只能取最近的边界 v（solveAnchor
  // 里把 s 夹到 0 就是这个意思），画面上会跳一下。
  // 这不是反解原点算错了，而是两种模式的取值范围本来就不同：
  // 换句话说，「循环往复 → 单程折返」这一次切换不可能同时满足
  // 「取值连续」与「原点处取值 = 滑块值」，代码保住了后者（形态学约定）。
  if (shape.loop === 'pingpong' && v < max) return { base: v, amp: max - v, ease, phase, p0: 0, rev };
  // 在 [min, max] 内往返，且原点处恰为 v：
  // 先求出使 tri(p0) 满足 ease(tri(p0)) = (v-min)/span 的隐含相位 p0。
  // p0 只取决于 (缓动, v, min, max)，与进度无关 → 缓存，避免 60fps × N 参数 × 40 次二分
  const key = `${shape.easing}|${v}|${min}|${max}`;
  let p0;
  if (cfg._p0 && cfg._p0.k === key) p0 = cfg._p0.v;
  else {
    p0 = easeInv(ease, (v - min) / span) / 2;
    cfg._p0 = { k: key, v: p0 }; // 运行时缓存，不参与序列化
  }
  return { base: min, amp: span, ease, phase, p0, rev };
}

// 波形在某个进度上的取值
function waveValue(spec, anchor, progress) {
  if (!(spec.amp > 0)) return spec.base;
  const P = spec.rev * (progress - anchor);
  const u = tri(frac(P + spec.phase + spec.p0));
  return spec.base + spec.amp * spec.ease(u);
}

// 计算一帧所有参数的实际值
export function computeValues(state, progress) {
  // null 原型：普通对象上 values['__proto__'] = 1.3 会被 __proto__ setter 吞掉
  // （赋非对象值静默无效）→ __proto__ 这类合法符号名的参数永远进不了求值作用域
  const values = Object.create(null);
  const shape = { easing: state.anim.easing, loop: state.anim.loop, reverse: state.anim.reverse };
  for (const [name, cfg] of Object.entries(state.paramCfg)) {
    if (!cfg.animOn) {
      const min = Math.min(cfg.min, cfg.max), max = Math.max(cfg.min, cfg.max);
      values[name] = clamp(cfg.v, min, max);
      continue;
    }
    const spec = waveSpec(shape, cfg);
    values[name] = waveValue(spec, anchorOf(cfg), progress);
  }
  return values;
}

// ---------- 形状突变时的「时间原点重解」 ----------
// 换缓动 / 换循环模式 / 开倒放 / 改上下限都会改变取值波形。若只是把时间原点
// 挪到当前进度，波形会从「滑块值」重新展开（原点处的取值恒为滑块值），
// 曲线在切换瞬间会猛地跳一下（实测阻尼振荡预设上跳 9.6）。
//
// 正确做法：先算出旧波形在当前进度的取值 x，再反解出一个新的时间原点，
// 使新波形在同一进度上正好取到 x —— 切换瞬间曲线连续，运动方向也不变。
// （倒放是「时间方向翻转」：锚点解出来正好是旧原点的镜像，
//   于是取值连续而运动方向翻转，正是「倒放」该有的样子。）
//
// waveSnapshot：改形状之前拍一张快照（形状 + 每个参数的原点与取值区间）
export function waveSnapshot(state) {
  const params = Object.create(null);
  for (const [name, cfg] of Object.entries(state.paramCfg || {})) {
    if (!cfg) continue;
    params[name] = {
      v: cfg.v, min: cfg.min, max: cfg.max, phase: cfg.phase || 0,
      anchor: anchorOf(cfg),
    };
  }
  return {
    easing: state.anim.easing,
    loop: state.anim.loop,
    reverse: !!state.anim.reverse,
    params,
  };
}

// 反解新原点：新波形在 progress 处取到 x，且三角波的「半支」不变
// （半支决定取值的升降方向：换缓动/换循环模式时保持方向，
//   倒放时时间方向翻转 → 运动方向随之翻转，见 §97 回归锁）
function solveAnchor(oldSpec, newSpec, oldAnchor, progress, x) {
  if (!(newSpec.amp > 0)) return progress; // 区间塌成一点：只能取当前值
  let s = (x - newSpec.base) / newSpec.amp;
  if (!(s >= 0)) s = 0; else if (s > 1) s = 1; // 新波形够不到的值只能取边界
  const t = easeInv(newSpec.ease, s);
  const fOld = frac(oldSpec.rev * (progress - oldAnchor) + oldSpec.phase + oldSpec.p0);
  // 三角波：frac<0.5 上升，[0.5,1) 下降。取同一半支 → 运动方向不变
  const fNew = fOld < 0.5 ? t / 2 : 1 - t / 2;
  // frac(rev*(progress - A) + phase + p0) = fNew  →  A = progress - rev*(fNew - phase - p0)
  return frac(progress - newSpec.rev * (fNew - newSpec.phase - newSpec.p0));
}

// 把形状突变「翻译」成新的时间原点：切换瞬间的取值保持不变
// names 为空 → 处理全部参数（缓动/循环模式/倒放这类全局变化）；
// 给出 names → 只处理这几个参数（改单个参数的上下限时用，
// 否则改 A 的范围会连带把 B、C 的原点也挪走，白白改掉它们的运动轨迹）
export function morphAnchors(state, snap, names = null) {
  if (!snap) return;
  const progress = state.anim.progress;
  const shape = { easing: state.anim.easing, loop: state.anim.loop, reverse: state.anim.reverse };
  const list = names || Object.keys(state.paramCfg || {});
  for (const name of list) {
    const cfg = state.paramCfg?.[name];
    if (!cfg || !cfg.animOn) continue;
    const old = snap.params?.[name];
    if (!old) continue;
    const oldSpec = waveSpec(snap, old);
    const newSpec = waveSpec(shape, cfg);
    const x = waveValue(oldSpec, old.anchor, progress);
    setAnchor(cfg, solveAnchor(oldSpec, newSpec, old.anchor, progress, x));
  }
}

// 单个参数的形状突变（改上下限）
export function morphAnchor(state, name, snap) {
  morphAnchors(state, snap, [name]);
}
