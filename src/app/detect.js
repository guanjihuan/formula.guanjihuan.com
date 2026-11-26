// 视图判定：一条公式能画成哪几种坐标系
//
// 四种坐标系其实是同一条公式的四种读法：
//   直角坐标 y=f(x) · 极坐标 r=f(θ) · 参数方程 (x,y)(t) · 3D 曲面 z=f(x,y)
// 区别只在「哪些符号是自变量、哪些是参数」。判据只有一条：
//   这条公式用到的自由符号里，有没有当前坐标系的自变量。
//
// 判定靠「把公式按另一种坐标系解析一次」——不重写解析器，只换 kind：
// expr.js 已经把每个坐标系的独立变量/输出名/θ 归属都定好了
// （θ 在极坐标与参数方程里折成 t，在直角坐标与曲面里自成一格 theta），
// 于是「这条公式在极坐标下用不用得到 t」直接看解析结果里的自由符号即可。
import { compilePlot, freeSymbols, splitLines } from './model.js';

export const VIEW_KINDS = ['cartesian', 'polar', 'parametric', 'surface'];

export const VIEW_LABEL = {
  cartesian: '直角坐标', polar: '极坐标', parametric: '参数方程', surface: '3D 曲面',
};

// 每个坐标系的自变量名字（θ 在两种归属下的两种写法都在列）
const INDEP_NAMES = {
  cartesian: ['x'],
  polar: ['t', 'theta'],
  parametric: ['t', 'theta'],
  surface: ['x', 'y'],
};

// 一次只画一条曲线的坐标系：多曲线时它们画不出来（多余曲线会被暂存）
const SINGLE = new Set(['parametric', 'surface']);

// 「公式里写了 θ」——θ 是极坐标/参数方程的自变量，
// 写成 t 时却常常只是个普通参数名（时间 t），两者不能一视同仁
const THETA_RE = /(\\theta|\\vartheta|\btheta\b|\bvartheta\b|[θϑ])/i;

// 「别的坐标系的自变量」分两类，处理方式不同：
//   · x / y（直角坐标与曲面的自变量）：出现在别的坐标系里就是**误读** ——
//     极坐标下写 r=sin(x)（x 沦为参数）画的是常值圆，那不是用户要的图。
//     所以这种一律判为「不适用」。
//   · t / theta（极坐标与参数方程的自变量）：它们出现在直角坐标/曲面里时
//     通常只是根滑块（θ 在直角坐标下本来就是一根滑块），不是误读 ——
//     只有当极坐标/参数方程**也读得通**这条公式时才算误读（那时用户
//     想要的是那张极坐标图）。
const XY_VARS = new Set(['x', 'y']);
const T_VARS = new Set(['t', 'theta']);

// 这个坐标系画一条曲线的前提：公式真的用到了它的自变量。
// 少了自变量多数时候不是「画不出来」，而是「画出来是另一回事」：
// 极坐标下写 r=sin(x)（x 沦为参数）画的是常值圆 —— 那不是用户要的图，
// 所以这里判为「不适用」，视图选择器就不该把它列成可用项。
//
// 但「公式压根不用自变量」是另一回事：常数函数（y = 3、y = a、r = 1）
// 与「θ 在直角坐标下当滑块」（y = sin(theta)）都是**能画**的 ——
// 以前一律判成「哪个坐标系都画不出来」，用户看到的是
// 「公式里没有 x」这种指不到问题的提示，图也画不出来。
// 判据见 decideApplicable。
function evalKindRaw(plots, kind) {
  const out = { compiles: true, syms: new Set(), params: new Set(), noSelfT: false };
  if (SINGLE.has(kind) && plots.length > 1) {
    out.compiles = false;
    out.why = '这种坐标系一次只画一条曲线';
    return out;
  }
  for (const p of plots) {
    const c = compilePlot(p, kind);
    if (!c.ok) {
      out.compiles = false;
      out.why = c.error?.msg || '这条式子画不出来';
      out.error = c.error;
      return out;
    }
    for (const r of c.results) {
      const rs = freeSymbols(r);
      for (const s of rs) out.syms.add(s);
      for (const q of (r.params || [])) out.params.add(q);
      if (kind === 'parametric' && !rs.has('t')) {
        // 参数方程的两式都要有自变量 t，否则画出来的是一条常值直线
        out.noSelfT = true;
        out.why = '参数方程的两式里都要用到自变量 t';
        return out;
      }
    }
  }
  return out;
}

// 这个坐标系到底适不适用（raw 是各坐标系各自的解析结果，all 是全部）。
// 返回 how 字段说明「为什么适用」，给切换提示用：
//   own   用到了本坐标系的自变量
//   param 用到的是别的坐标系的自变量（θ/t），但那套读法不成立 → 在这里是根滑块
//   const 与自变量无关（常数函数）→ 画成常数曲线
// 每个坐标系**必须**用到的自变量（曲面要 x 与 y 两个；参数方程另有
// 「两式都要有 t」的检查）。与 INDEP_NAMES 的区别：后者是「这个坐标系
// 认哪些自变量名」（含 theta 的两种写法），这里是「缺了就画不出来」。
const REQ_SELF = { cartesian: ['x'], polar: ['t'], surface: ['x', 'y'] };

function decideApplicable(raw, kind, all) {
  const r = raw[kind];
  if (!r.compiles) return { applicable: false, why: r.why, error: r.error };
  if (r.noSelfT) return { applicable: false, why: r.why, syms: r.syms, params: r.params };
  const req = REQ_SELF[kind] || [];
  const missing = req.filter((v) => !r.syms.has(v));
  if (!missing.length) return { applicable: true, syms: r.syms, params: r.params, how: 'own' };
  const missText = `公式里没有 ${req.join('、')}`;
  // 用到了本坐标系的部分自变量但不齐全（曲面只用了 x 没有 y）→ 画不出这个坐标系
  if (req.some((v) => r.syms.has(v))) {
    return { applicable: false, why: missText, syms: r.syms, params: r.params };
  }
  // 一个自变量都没用到：分两种情况
  // 出现了别的坐标系的 x/y → 误读，不适用
  if ([...r.syms].some((s) => XY_VARS.has(s) && !(INDEP_NAMES[kind] || []).includes(s))) {
    return { applicable: false, why: missText, syms: r.syms, params: r.params };
  }
  // 出现了 t/theta：极坐标/参数方程读得通吗？读得通就是误读（用户要那张极坐标图）
  const hasT = [...r.syms].some((s) => T_VARS.has(s));
  if (hasT) {
    const rival = ['polar', 'parametric'].some((k) => all[k].compiles && !all[k].noSelfT
      && (INDEP_NAMES[k] || []).some((v) => r.syms.has(v)));
    if (rival) return { applicable: false, why: missText, syms: r.syms, params: r.params };
    return { applicable: true, syms: r.syms, params: r.params, how: 'param' };
  }
  // 与自变量无关：常数函数（y = 3 / y = a / r = 1）—— 能画，只是画成常数曲线
  return { applicable: true, syms: r.syms, params: r.params, how: 'const' };
}

// 判定结果
//   applicable         当前公式「画得出」的坐标系集合
//   recommended        最贴切的那个（自动切换的目标）
//   reason             为什么是它（切换时的提示文案）
//   currentApplicable  当前所在的坐标系还在不在 applicable 里
export function detectViews(state) {
  const all = state.plots || [];
  const vis = all.filter((p) => p && p.visible !== false);
  const withText = vis.filter((p) => (p.text || '').trim() || (p.text2 || '').trim());
  if (!withText.length) {
    // 没有可判定的公式：保持现状，别把用户的视图换掉
    return { applicable: new Set(), recommended: null, reason: '', currentApplicable: true, perKind: {}, empty: true };
  }
  const raw = {};
  for (const k of VIEW_KINDS) raw[k] = evalKindRaw(withText, k);
  const perKind = {};
  for (const k of VIEW_KINDS) perKind[k] = decideApplicable(raw, k, raw);
  const applicable = new Set(VIEW_KINDS.filter((k) => perKind[k].applicable));

  const twoLine = withText.some((p) => splitLines(p.text).length >= 2);
  const thetaish = withText.some((p) => THETA_RE.test(p.text || ''));

  let recommended = null, reason = '';
  const howOf = (k) => perKind[k]?.how;
  const CONST_WHY = '公式与自变量无关（画成一条常数曲线）';
  const PARAM_WHY = '公式里的 θ / t 在这里是一根滑块（不是极坐标的自变量）';
  if (applicable.has('parametric')) {
    recommended = 'parametric';
    reason = twoLine ? '公式写了两行：第一行 x(t)、第二行 y(t)' : '公式是一对参数式';
  } else if (applicable.has('surface')) {
    recommended = 'surface';
    reason = '公式用到了两个自变量 x、y';
  } else if (applicable.has('polar') && (thetaish || !applicable.has('cartesian'))) {
    recommended = 'polar';
    reason = howOf('polar') === 'own'
      ? (thetaish ? '公式里写的是 θ（极坐标的自变量）' : '公式里没有 x，只有 t')
      : howOf('polar') === 'param' ? PARAM_WHY : CONST_WHY;
  } else if (applicable.has('cartesian')) {
    recommended = 'cartesian';
    reason = howOf('cartesian') === 'own' ? '公式用到了自变量 x'
      : howOf('cartesian') === 'param' ? PARAM_WHY : CONST_WHY;
  } else if (applicable.has('polar')) {
    recommended = 'polar';
    reason = howOf('polar') === 'own' ? '公式用到了自变量 t'
      : howOf('polar') === 'param' ? PARAM_WHY : CONST_WHY;
  }

  const current = state.kind;
  return {
    applicable,
    recommended,
    reason,
    twoLine,
    currentApplicable: applicable.has(current),
    perKind,
    empty: false,
  };
}

// 当前视图是不是在「曲解」这条公式：
// 推荐视图的自变量，在当前视图里被降级成了参数（公式里的 x、y、θ 之类
// 明明是这道题的自变量，当前视图却把它当滑块）。
// 只有这种情况才值得自动换视图 —— 否则「当前视图还画得出来」就够了。
export function demotesCurrent(state, det) {
  const cur = state.kind;
  const rec = det.recommended;
  if (!rec || rec === cur) return false;
  const info = det.perKind?.[cur];
  if (!info || !info.syms) return false;
  const curNames = new Set(INDEP_NAMES[cur] || []);
  return (INDEP_NAMES[rec] || []).some((n) => !curNames.has(n) && info.syms.has(n));
}

// 切换的两种力度：
//   force = 当前视图根本画不出这条公式（必须换）
//   软切换 = 当前视图还画得出来，但把公式的自变量降级成了参数（建议换）
export function decideSwitch(state, det) {
  if (det.empty || !det.recommended) return { action: 'keep', det };
  if (!det.currentApplicable) return { action: 'switch', force: true, det };
  // 两行式（两式都带自变量 t）：写两行就是要画一对参数式，
  // 当前视图把它们当成一条式子读（极坐标下 r=cos(t)·sin(t)）——那是误读。
  // 长 LaTeX 公式换行排版不算两式：那种情况下参数方程并不适用（见 evalKind）。
  if (det.twoLine && det.applicable.has('parametric') && state.kind !== 'parametric') {
    return { action: 'switch', force: false, det };
  }
  if (demotesCurrent(state, det)) return { action: 'switch', force: false, det };
  return { action: 'keep', det };
}
