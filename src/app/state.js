// 应用状态：默认值、预设、序列化（localStorage + URL 分享）
import { EASINGS } from './anim.js';
import { RESERVED_NAMES, CONST_NAMES, paramNameOk } from '../lib/expr.js';
import { EXTRA_PRESETS } from './presets-extra.js';
import { EXTRA_PRESETS2 } from './presets-extra2.js';
import { EXTRA_PRESETS3 } from './presets-extra3.js';
import { PRESET_CATS } from './preset-cats.js';

let _uid = 1;
export function uid() { return 'p' + Date.now().toString(36) + (_uid++); }

const EASING_IDS = Object.keys(EASINGS);

export const TAU = Math.PI * 2;

// 动画设置的默认值（预设之间切换时整体重置，避免残留）
// loop: loop|pingpong；reverse: 倒放（时间轴反向展开，波形形状不变）
const ANIM_DEFAULTS = { playing: false, progress: 0, duration: 6, easing: 'linear', loop: 'loop', reverse: false };

// 2D 可视窗口的出厂默认（defaultState / resetView / 切换坐标系共用，改默认只动这一处）
export const DEFAULT_VIEW2D = { xMin: -10, xMax: 10, yMin: -6, yMax: 6, autoY: true };

// 3D 可视窗口的出厂默认：x/y 是曲面的采样域，z 留 null = 按数据自适应
// （defaultState / resetView 共用，改默认只动这一处）
export const DEFAULT_VIEW3D = { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null };

// 3D 的相机与渲染开关的出厂默认（defaultState / applyPreset 共用一份）：
// 视角、缩放、高度拉伸、网格/着色开关、自动旋转、网格密度。
// 这些是「上一张曲面的状态」——预设 = 全新状态，不该把用户在 A 预设里
// 拖过的视角带到 B 预设上（而且它们进存档与分享链接，接收方拿到的是
// 分享者临时的相机角度）。
export const DEFAULT_VIEW3D_CAM = {
  res: 36, yaw: 0.7, pitch: 0.5, zoom: 1,
  shade: true, wire: true, colorZ: true, autorotate: false, zRatio: 1,
};

// 3D 自动旋转角速度（rad/s）：main.js 屏幕循环与 export.js 逐帧回放共用，导出成片与屏幕同转速
export const ROT_SPEED = 0.24;

const TRACE_MODES = new Set(['off', 'fade', 'keep']);
const KIND_IDS = new Set(['cartesian', 'polar', 'parametric', 'surface']);

// 数值字段白名单清洗：非有限数一律拒绝（分享链接/本地存档可能被手改或损坏）
// 上限取 1e12：既能挡掉 1e300 这种荒谬值，又不会把 1e10 这种（虽少见但合法的）
// 显示范围悄悄缩成 1e9，让用户看到的画面跟自己设的不一样
function num(v, fallback, { min = -1e12, max = 1e12 } = {}) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
function bool(v) { return v === true; }
// 数值范围四元组：非法时整组回退默认（只收 min<max 的合法区间）
function span(raw, lo, hi) {
  const a = num(raw?.[0], lo), b = num(raw?.[1], hi);
  return b > a ? [a, b] : [lo, hi];
}

// ---------- 「重置视图」的还原目标（viewBase） ----------
// 还原目标 = 当前这条公式/预设自带的显示范围：预设的窗口是按公式的尺度挑的
// （阻尼振荡 x∈[-1,12]、玫瑰线 ±1.15、高斯丘 x/y ±4），拿通用出厂值重置会把
// 曲线缩成中间一小团。每一项都可以为 null（= 用出厂默认）。
const BASE_KEYS_2D = ['xMin', 'xMax', 'yMin', 'yMax'];
const BASE_KEYS_3D = ['xMin', 'xMax', 'yMin', 'yMax'];
// 只留「有限数值」的字段：还原目标里出现 NaN/字符串会让 Object.assign 把
// 显示范围写成垃圾值（xMin = "abc" → 整块画面空白）。autoY 不收：
// 那是用户自己的开关，由 resetView 单独保留。
function pickBase(src, keys) {
  if (!src || typeof src !== 'object') return null;
  const o = {};
  for (const k of keys) {
    const v = src[k];
    if (typeof v === 'number' && Number.isFinite(v)) o[k] = Math.min(1e12, Math.max(-1e12, v));
  }
  return Object.keys(o).length ? o : null;
}
// t 区间：两个有限数且首尾有序才收（t 起点 ≥ 终点 = 曲线画不出来）
function pickBaseT(raw) {
  if (!Array.isArray(raw) || raw.length !== 2) return null;
  const a = raw[0], b = raw[1];
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (b <= a) return null;
  return [Math.min(1e12, Math.max(-1e12, a)), Math.min(1e12, Math.max(-1e12, b))];
}
// 公式一改就作废还原目标：新公式的尺度跟旧预设无关，旧的窗口只会把它裁掉
export function clearViewBase(state) {
  state.viewBase = { v2: null, v3: null, t: null };
  return state;
}
// 还原目标的快照（三项全空 → null，序列化时就不写这个键）
function baseSnapshot(base) {
  const v2 = pickBase(base?.v2, BASE_KEYS_2D);
  const v3 = pickBase(base?.v3, BASE_KEYS_3D);
  const t = pickBaseT(base?.t);
  if (!v2 && !v3 && !t) return null;
  return { v2, v3, t };
}

export function defaultState() {
  return {
    version: 1,
    theme: 'dark',            // 'light' | 'dark'（默认深色；旧存档的 'auto' 读侧清为默认）
    kind: 'cartesian',        // 'cartesian' | 'polar' | 'parametric' | 'surface'
    plots: [{ id: uid(), text: '', text2: '', visible: true }],
    // null 原型：公式里合法出现 __proto__ / constructor 这类符号名时，
    // 普通对象上 `if (!paramCfg[name])` 读到原型恒为真 → 参数永不创建、
    // 求值恒 NaN，曲线整条空白且无任何报错
    paramCfg: Object.create(null), // name → { v, min, max, step, animOn, phase }
    // 切到参数方程/曲面时暂存的多余曲线（serialize 传入后写入存档 pk 字段）
    parkedPlots: null,
    // 暂存曲线所属的坐标系：暂存曲线是用「切走之前」的那套解析规则写的，
    // 用当前坐标系重新解析会得到完全不同的参数集（见 model.js 的 syncParams）
    parkedKind: null,
    anim: { ...ANIM_DEFAULTS },
    view2d: { ...DEFAULT_VIEW2D, tMin: 0, tMax: TAU },
    view3d: { ...DEFAULT_VIEW3D, ...DEFAULT_VIEW3D_CAM },
    // 「重置视图」的还原目标：当前这条公式/预设自带的显示范围。
    // 预设的窗口是按公式的尺度挑的（阻尼振荡 x∈[-1,12]、玫瑰线 ±1.15、
    // 高斯丘 x/y ±4），拿通用出厂值重置会把它们缩成中间一小团。
    // null = 该项没有自带范围，用出厂默认；公式一改就作废（见 clearViewBase）。
    viewBase: { v2: null, v3: null, t: null },
    // lineWidth 必须落在样式页滑块的步进格上（min 1、step 0.2）：2.25 会让
    // 滑块实际值与状态值不一致，且读数 toFixed(1) 显示 2.3 与滑块的 2.2 打架
    style: { grid: true, minor: true, labels: true, lineWidth: 2.2, equalAspect: false, trace: 'off', legend: true },
  };
}

export function defaultParamCfg() {
  return { v: 1, min: -5, max: 5, step: 0.01, animOn: false, phase: 0 };
}

// 把参数值对齐到滑块的步长网格（以 min 为原点、步长 step）。
//
// 为什么必须对齐：<input type=range> 会把滑块位置吸附到这个网格上，
// 而数值框能填任意数。值不在网格上时，同一个参数就有三个数：
// 滑块显示 0.36、数值框显示 0.355、真实取值 0.355 —— 用户「碰一下滑块」
// 就把值悄悄改掉了（他并没有打算改这个参数）。§130 把这条契约立在了
// 「手动输入」这一条路径上；这里补齐其余所有写入路径（复位 / 改范围 /
// 改步长 / 载入预设 / 读存档与分享链接）。
//
// 网格不总是包含区间端点（max=0.25、step=0.1 时最后一个网格点是 0.2），
// 所以对齐后还要夹回区间内 —— 夹的是「网格点序号」，不是数值，
// 否则又会把值放回网格外。
//
// opts.clamp === false 时不夹回区间（手动输入路径用：用户填了区间外的值，
// 面板会把区间撑开，那时要保留「值在区间外」的事实）。
export function snapParamValue(cfg, v, opts = {}) {
  if (!Number.isFinite(v)) return v;
  const min = Number.isFinite(cfg?.min) ? cfg.min : 0;
  const max = Number.isFinite(cfg?.max) ? cfg.max : min + 1;
  const step = Number.isFinite(cfg?.step) && cfg.step > 0 ? cfg.step : 1;
  let n = Math.round((v - min) / step);
  if (opts.clamp !== false) {
    const nMax = Math.max(0, Math.floor((max - min) / step + 1e-9));
    if (n < 0) n = 0;
    if (n > nMax) n = nMax;
  }
  // 抹掉浮点尾差（-3 + 336×0.01 = 0.36000000000000004）。
  // toFixed(12) 的精度只在 |x| ≥ 1e-12 时可信：min ∈ (0, 1e-12) 时网格首点
  // （min + 0·step = min）会被舍成 0，落到 min 之下 —— 滑块钉在 min、数值框
  // 显示 0、真实取值被 clamp 成 min，「三个数」再次不一致（本函数要消灭的正是它）。
  // 这类亚 1e-12 的下界允许面板手填（闸门只拦 ±1e12），所以夹回区间；
  // clamp:false（手动输入路径）要保留「值在区间外」的事实给面板撑开区间，不夹。
  const snapped = Number((min + n * step).toFixed(12));
  if (opts.clamp === false) return snapped;
  if (snapped < min) return min;
  if (snapped > max) return max;
  return snapped;
}


// 预设例子（均为 LaTeX 输入，展示识别能力）
// 这一份只是总表的前半截（常用函数 / 机器学习 / 数学与定理 / 概率与统计 /
// 物理 / 信号与波动 / 计算机科学 / 特殊函数与分段 / 经典曲线 / 3D 曲面）；
// 基础函数 / 微积分 / 化学与生物 / 经济与金融，以及给已有分类补的条目，
// 在 presets-extra.js 里 —— 两份合起来才是总表（见文件末尾的合并与重排）。
//
// cat 是画廊里的分类标签，完整清单与显示顺序见 src/app/preset-cats.js 的
// PRESET_CATS（画廊的分组顺序 = 预设数组里的分块顺序，两边共用一份）。
// 同一分类内的顺序 = 数组里的先后（按「基础 → 进阶」排好，别随手插队）。
// 加新预设务必：① 公式能在目标坐标系编译
// （回归测试全量跑一遍）；② 等比例轴预设（curves）的视图在「动画参数取到上限」时
// 仍包住整条曲线（仿 tests/regression.test.mjs §12 的采样法验证），否则动画一播
// 花瓣就被裁掉；③ 3D 预设的曲面在采样域角落不能取到 1e-6 量级的「数学上为 0 但
// 浮点上非 0」的值（§89 通用断言会抓 z 轴刻度上的科学计数法残渣）——
// 需要时像「双峰丘」那样加一个常数底座把底部抬起来。
// ④ yClip: true = 这条预设的 y 窗口是「故意」只收一段的（渐近线、泰勒级数发散、
// Γ 的极点、阶乘的暴涨）：曲线冲出画面正是该例子的看点，不算缺陷，
// 但要显式标出来（tests/preset-audit.mjs 据此跳过这类窗口检查）。
export const PRESETS = [
  // ---------- 常用函数（直角坐标） ----------
  {
    id: 'gauss', title: '高斯函数', cat: 'views', kind: 'cartesian',
    texts: ['\\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}'],
    params: { mu: { v: 0, min: -4, max: 4, animOn: true }, sigma: { v: 0.7, min: 0.15, max: 2.5 } },
    anim: { duration: 5 },
    view: { xMin: -6, xMax: 6 },
  },
  {
    id: 'sigmoid', title: 'Sigmoid 函数', cat: 'views', kind: 'cartesian',
    texts: ['\\frac{1}{1 + e^{-k x}}'],
    params: { k: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -8, xMax: 8 },
  },
  {
    id: 'logistic', title: 'Logistic 增长', cat: 'views', kind: 'cartesian',
    texts: ['\\frac{L}{1 + A e^{-k x}}'],
    params: { L: { v: 5, min: 0.5, max: 10 }, A: { v: 8, min: 1, max: 40 }, k: { v: 1.2, min: 0.1, max: 6, animOn: true } },
    anim: { duration: 5 },
    view: { xMin: -12, xMax: 12 },
  },
  {
    id: 'catenary', title: '悬链线', cat: 'views', kind: 'cartesian',
    texts: ['a\\cosh\\left(\\frac{x}{a}\\right)'],
    // a 的范围收到 0.6~1.6 并让它参与动画：
    // a = 0.4 时 x/a 达 6.5，画面上只剩近乎垂直的一小段（y 冲到 133）；
    // a = 2.5 时 x/a 只有 ±1.04，又是底部一小截，都看不出「悬链」
    params: { a: { v: 1, min: 0.6, max: 1.6, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -2.6, xMax: 2.6 },
  },
  {
    id: 'sinc', title: 'Sinc 函数', cat: 'views', kind: 'cartesian',
    // x = 0 处原式是 0/0（画出来是峰顶上有个洞），用 cases 补成 a ——
    // 采样点数为奇数时 x=0 正好落在采样点上，洞会露出来
    texts: ['\\begin{cases} a & \\text{若 } x = 0 \\\\ \\frac{\\sin(a x)}{x} & \\text{否则} \\end{cases}'],
    params: { a: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -12, xMax: 12 },
  },
  {
    id: 'damped', title: '阻尼振荡', cat: 'views', kind: 'cartesian',
    texts: ['A e^{-a x} \\sin(\\omega x)'],
    // A 的范围收到 ±1.4：包络 A·e^{-a x} 在 x=0 处最大，等于 |A|，
    // 窗口固定在 ±1.4，A 再大就把曲线推出画面了（拖滑块时看不见）
    params: { A: { v: 1, min: -1.4, max: 1.4 }, a: { v: 0.35, min: 0, max: 1.5 }, omega: { v: 7, min: 1, max: 20, animOn: true } },
    anim: { duration: 7, easing: 'linear', loop: 'pingpong' },
    // x 从 0 起：e^{-a x} 在 x<0 时是 e^{a|x|}（越往回越大），
    // 阻尼振子往回看是发散的，负半轴本来就不该画
    view: { xMin: 0, xMax: 10, yMin: -1.45, yMax: 1.45, autoY: false },
  },
  {
    id: 'wavelet', title: '波包', cat: 'views', kind: 'cartesian',
    texts: ['\\sin(a x) e^{-x^2 / 4}'],
    params: { a: { v: 4, min: 1, max: 10, animOn: true } },
    anim: { duration: 7, loop: 'pingpong' },
    view: { xMin: -9, xMax: 9, yMin: -1.1, yMax: 1.1, autoY: false },
  },
  {
    id: 'chirp', title: '线性啁啾', cat: 'views', kind: 'cartesian',
    texts: ['\\sin\\left(x^2 / 8\\right)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -14, xMax: 14, yMin: -1.2, yMax: 1.2, autoY: false },
  },
  {
    id: 'bimodal', title: '双峰混合', cat: 'views', kind: 'cartesian',
    texts: ['e^{-x^2} + b e^{-(x - 2)^2}'],
    params: { b: { v: 0.55, min: 0, max: 1.5, animOn: true } },
    anim: { duration: 6, loop: 'pingpong' },
    view: { xMin: -4, xMax: 6 },
  },
  {
    id: 'sech-deriv', title: '孤立波', cat: 'views', kind: 'cartesian',
    texts: ['\\frac{k}{\\cosh^2\\left(k x / 2\\right)}'],
    params: { k: { v: 1, min: 0.3, max: 3, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -6, xMax: 6 },
  },
  // ---------- 机器学习（直角坐标 / 参数方程 / 3D 曲面） ----------
  {
    id: 'ml-act-family', title: '常用激活函数对比', cat: 'ml', kind: 'cartesian',
    // 深度网络里最常见的六条激活曲线：ReLU / Leaky ReLU / ELU / GELU /
    // Swish(SiLU) / Softplus。x 较大时它们都近似 y = x，差别全在负半轴与原点附近
    texts: [
      '\\max(0, x)',
      '\\max(\\alpha x, x)',
      '\\max(0, x) + \\min(0, e^{x} - 1)',
      'x \\frac{1 + \\operatorname{erf}(x / \\sqrt{2})}{2}',
      'x \\frac{1}{1 + e^{-x}}',
      '\\ln(1 + e^{x})',
    ],
    // α 是 Leaky ReLU 的负半轴斜率：它平时取 0.01，但在整幅画面里
    // 与 ReLU 几乎重合（x=-4 时只差 0.04），所以给它一根能拨的滑块
    params: { alpha: { v: 0.1, min: 0.01, max: 0.25, animOn: true } },
    anim: { duration: 8 },
    // 负半轴最深的是 ELU（-0.98），正半轴最高的是 Softplus（4.02）
    view: { xMin: -4, xMax: 4, yMin: -1.05, yMax: 4.1, autoY: false },
  },
  {
    id: 'ml-act-smooth', title: '饱和激活函数对比', cat: 'ml', kind: 'cartesian',
    // Sigmoid 与 tanh：k 决定饱和速度，k 大了就是典型的 S 形。
    // 注意两者在原点的斜率并不相同（sigmoid 是 k/4，tanh 是 k）——
    // 形状像，但不是同一个函数的两种写法
    texts: ['\\frac{1}{1 + e^{-k x}}', '\\tanh(k x)'],
    params: { k: { v: 1, min: 0.3, max: 5, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -4, xMax: 4, yMin: -1.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'ml-softmax', title: 'Softmax 与温度', cat: 'ml', kind: 'cartesian',
    // 两个 logit 相差 2x 时 softmax 的分配；温度 T 越低越「自信」（趋近 0/1）
    texts: ['\\frac{1}{1 + e^{-2x/T}}', '\\frac{1}{1 + e^{2x/T}}'],
    params: { T: { v: 1, min: 0.2, max: 3, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -6, xMax: 6, yMin: -0.03, yMax: 1.03, autoY: false },
  },
  {
    id: 'ml-loss-margin', title: '分类损失对比（间隔）', cat: 'ml', kind: 'cartesian',
    // 间隔 m = y·f(x)：m>0 即预测正确。0-1 损失、hinge、交叉熵三条曲线
    // 说明「同样判对的样本，置信度不同会罚得差多少」
    texts: [
      '\\begin{cases} 0 & \\text{若 } x > 0 \\\\ 1 & \\text{否则} \\end{cases}',
      '\\max(0, 1 - x)',
      '\\ln(1 + e^{-x})',
    ],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -2, xMax: 4, yMin: -0.05, yMax: 3.1, autoY: false },
  },
  {
    id: 'ml-loss-huber', title: 'Huber 损失与平方、绝对损失', cat: 'ml', kind: 'cartesian',
    // 残差 x：平方损失处处光滑但 outlier 主导，绝对损失抗噪却在 0 处不可导，
    // Huber 取两者的折中（阈值 δ）。
    // 平方损失写成 ½x²（教科书里梯度下降常用的那个带 1/2 的版本）：
    // 这样 Huber 在 |x| ≤ δ 与它完全重合，|x| > δ 才切到线性
    texts: [
      '0.5 x^{2}',
      '\\left|x\\right|',
      '\\begin{cases} 0.5 x^{2} & \\text{若 } x^{2} \\le \\delta^{2} \\\\ \\left|x\\right| - \\frac{\\delta}{2} & \\text{否则} \\end{cases}',
    ],
    params: { delta: { v: 1, min: 0.2, max: 3, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -3, xMax: 3, yMin: -0.05, yMax: 4.8, autoY: false },
  },
  {
    id: 'ml-threshold', title: '阈值、精确率、召回率与 F1', cat: 'ml', kind: 'cartesian',
    // 模型：正例 100 个、负例 100·r 个（r = 类别不平衡程度，默认 10），
    // 阈值 θ = x。正例的分数均匀铺在 [0,1] 里，负例的分数集中在低分端：
    //   TP = 100(1−θ)、FP = 100·r·(1−θ)²、FN = 100θ
    // 于是精确率 = TP/(TP+FP) = 1/(1 + r(1−θ))（随 θ 上升），
    // 召回率 = TP/100 = 1−θ（随 θ 下降），
    // F1 = 2TP/(2TP + FP + FN) = 2(1−θ)/(2(1−θ) + r(1−θ)² + θ)。
    // 阈值抬高 → 召回掉、精确率涨，正是「精确率-召回率权衡」
    texts: [
      '\\frac{1}{1 + r (1 - x)}',
      '1 - x',
      '\\frac{2 (1 - x)}{2 (1 - x) + r (1 - x)^{2} + x}',
    ],
    params: { r: { v: 10, min: 1, max: 50, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 1, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'ml-roc', title: 'ROC 曲线', cat: 'ml', kind: 'parametric',
    // FPR = t，TPR = t^b：b=1 是随机猜测的对角线，b<1 越弯越好
    // （b 的上限收到 1：b>1 时曲线跑到对角线下方，AUC < 0.5，
    //  那不是一条可能出现的 ROC）
    texts: ['t', 't^{b}'],
    params: { b: { v: 0.5, min: 0.15, max: 1, animOn: true } },
    anim: { duration: 7 },
    tDomain: [0, 1],
    view: { xMin: 0, xMax: 1, yMin: 0, yMax: 1 },
  },
  {
    id: 'ml-saturation', title: '梯度消失（sigmoid 的导数）', cat: 'ml', kind: 'cartesian',
    // 三条 sigmoid 的导数（都按各自的峰值归一化到 1，所以能画在一起比）：
    //   σ'(kx) = k/(4cosh²(kx/2))，除掉峰值 k/4 后就是 1/cosh²(kx/2)
    // 输入尺度 k 一大，同一个 |x| 处导数就趋近 0 —— 梯度消失的直观来源。
    // （此前画的是 sigmoid 本身，标题说的「梯度消失」在图上根本看不到）
    texts: ['\\frac{1}{\\cosh^{2}(x / 2)}', '\\frac{1}{\\cosh^{2}(5 x / 2)}', '\\frac{1}{\\cosh^{2}(x / 10)}'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -4, xMax: 4, yMin: -0.03, yMax: 1.03, autoY: false },
  },
  {
    id: 'ml-lr-schedule', title: '学习率退火（余弦）', cat: 'ml', kind: 'cartesian',
    // η/2·(1+cos(π·min(t/T,1)))：从 η 退火到 0（min 夹住 t/T，
    // 让训练步数超过 T 之后保持 0，而不是继续来回摆）
    texts: ['\\frac{\\eta}{2} (1 + \\cos(\\pi \\min(x / T, 1)))'],
    params: { eta: { v: 0.1, min: 0.01, max: 0.5 }, T: { v: 20, min: 5, max: 40, animOn: true } },
    anim: { duration: 8 },
    // T 的上限收到 40（与 x 窗口同宽）：T > 40 时 min(x/T,1) 在窗口里
    // 永远取不到 1，曲线降不到 0，「退火到 0」这个看点被裁在画面外。
    // T 的初值是 20，余弦正好占满窗口的一半，后半程是一条 y=0 的平线
    // y 交给 autoY：η 的初值 0.1，窗口按 0.55 开的话曲线只占底部两成
    view: { xMin: 0, xMax: 40 },
  },
  {
    id: 'ml-ridge', title: 'L2 正则化（岭回归）', cat: 'ml', kind: 'cartesian',
    // 目标函数 J(w) = ½(w-w₀)² + λw²：λ 越大，最优解被拉得越靠近 0
    // （偏差-方差权衡里「收缩」的那一半）
    texts: ['\\frac{1}{2} (x - w_0)^{2} + \\lambda x^{2}'],
    params: { w_0: { v: 1, min: -2, max: 2 }, lambda: { v: 1, min: 0, max: 10, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'ml-kernel', title: 'RBF 核相似度', cat: 'ml', kind: 'cartesian',
    // 高斯核 k(d) = exp(-d²/2σ²) 与指数核 k(d) = exp(-|d|/σ)：
    // 两条共用同一个带宽 σ，才好比较「同样的 σ 下谁更平坦」；
    // σ 越小越「挑剔」（只认几乎相同的样本）
    texts: ['e^{-x^{2} / (2 \\sigma^{2})}', 'e^{-\\left|x\\right| / \\sigma}'],
    params: { sigma: { v: 1, min: 0.3, max: 3, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -5, xMax: 5, yMin: -0.03, yMax: 1.05, autoY: false },
  },
  {
    id: 'ml-logreg', title: '逻辑回归概率面（3D）', cat: 'ml', kind: 'surface',
    // σ(w·x + b·y)：决策面在三维里被压成一张概率曲面，
    // 0.5 的那条等高线其实是直线 w·x + b·y = 0（从原点出发的那个平面），
    // 两端趋于 0 / 1
    texts: ['\\frac{1}{1 + e^{-(w x + b y)}}'],
    params: { w: { v: 1, min: 0.2, max: 3, animOn: true }, b: { v: 1, min: 0.2, max: 3 } },
    anim: { duration: 7 },
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  // ---------- 数学与定理（直角坐标） ----------
  {
    id: 'hyperbolic', title: '双曲函数', cat: 'math', kind: 'cartesian',
    texts: ['\\sinh(x)', '\\cosh(x)', '\\tanh(x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -2.5, xMax: 2.5, yMin: -7, yMax: 7, autoY: false },
  },
  {
    id: 'erf', title: '误差函数与正态 CDF', cat: 'math', kind: 'cartesian',
    // erf(x) = 2Φ(x√2) − 1：第二条是标准正态的 CDF Φ(x)，
    // 与第一条摆在一起才看得出「误差函数就是正态 CDF 的另一种写法」
    texts: ['\\operatorname{erf}(a x)', '\\frac{1}{2}(1 + \\operatorname{erf}(x / \\sqrt{2}))'],
    params: { a: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'delta-gauss', title: 'δ 函数的高斯近似', cat: 'math', kind: 'cartesian',
    // δ 的三种高斯近似：a/√π·e^{−a²x²}（a = 1, 2, 4）——
    // 三条都按「面积为 1」归一化，a 越大峰越高、越窄
    texts: ['\\frac{1}{\\sqrt{\\pi}} e^{-x^{2}}', '\\frac{2}{\\sqrt{\\pi}} e^{-4 x^{2}}', '\\frac{4}{\\sqrt{\\pi}} e^{-16 x^{2}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1.5, xMax: 1.5, yMin: -0.2, yMax: 2.5, autoY: false },
  },
  {
    id: 'dirichlet-kernel', title: '狄利克雷核', cat: 'math', kind: 'cartesian',
    // D₆(x) = 1 + 2Σcos(kx)：主瓣高 13、宽度只有 2π/13 ≈ 0.48。
    // x 窗口收到 ±1.5：开到 ±15 的话主瓣细成一根针，
    // 「主瓣高、旁瓣迅速衰减」这个特征完全看不出来
    texts: ['1 + 2\\cos(x) + 2\\cos(2x) + 2\\cos(3x) + 2\\cos(4x) + 2\\cos(5x) + 2\\cos(6x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1.5, xMax: 1.5, yMin: -3.2, yMax: 14, autoY: false },
  },
  {
    id: 'fib-binet', title: '斐波那契通项公式', cat: 'math', kind: 'cartesian',
    // 邦内公式的第二根是负数 (1-√5)/2：负底数的非整数次幂在实数域是 NaN，
    // 整条曲线会静默变成空白。写成 |ψ|^x·cos(πx)（整数 x 上与 ψ^x 完全等价）
    // 才能在实数域连续画出来。
    texts: ['\\frac{\\left(\\frac{1 + \\sqrt{5}}{2}\\right)^{x} - \\left(\\frac{\\sqrt{5} - 1}{2}\\right)^{x} \\cos(\\pi x)}{\\sqrt{5}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 25, yMin: -2000, yMax: 80000, autoY: false },
  },
  {
    id: 'chebyshev', title: '切比雪夫多项式', cat: 'math', kind: 'cartesian',
    // T₃ 与 T₅：同一族里放两条，才看得出「次数越高波越多」
    texts: ['4 x^{3} - 3 x', '16 x^{5} - 20 x^{3} + 5 x'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1, xMax: 1, yMin: -1.15, yMax: 1.15, autoY: false },
  },
  {
    id: 'legendre', title: '勒让德多项式', cat: 'math', kind: 'cartesian',
    texts: ['\\frac{1}{2}\\left(3 x^{2} - 1\\right)', '\\frac{1}{2}\\left(5 x^{3} - 3 x\\right)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1.02, xMax: 1.02, yMin: -1.15, yMax: 1.15, autoY: false },
  },
  {
    id: 'hermite', title: '埃尔米特多项式', cat: 'math', kind: 'cartesian',
    // 用的是物理学家约定（H₂ = 4x²−2、H₄ = 16x⁴−48x²+12）；
    // 概率学家约定（He₂ = x²−1）是另一个族，别对着书核错
    texts: ['4 x^{2} - 2', '16 x^{4} - 48 x^{2} + 12'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1.4, xMax: 1.4, yMin: -26, yMax: 13, autoY: false },
  },
  {
    id: 'laguerre', title: '拉盖尔多项式', cat: 'math', kind: 'cartesian',
    texts: ['1 - 2 x + \\frac{x^{2}}{2}', '1 - 3 x + \\frac{3 x^{2}}{2} - \\frac{x^{3}}{6}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 4, yMin: -1.5, yMax: 3.5, autoY: false },
  },
  {
    id: 'prime-thm', title: '素数定理近似 π(x)', cat: 'math', kind: 'cartesian',
    texts: ['\\frac{x}{\\ln(x)}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 2, xMax: 120, yMin: -1, yMax: 30, autoY: false },
  },
  // ---------- 概率与统计（直角坐标） ----------
  {
    id: 'prob-normal', title: '标准正态分布', cat: 'prob', kind: 'cartesian',
    // 概率密度 φ(x) 与累积分布 Φ(x)：曲线下的面积就是概率
    texts: ['\\frac{1}{\\sqrt{2\\pi}} e^{-x^{2}/2}', '\\frac{1}{2} (1 + \\operatorname{erf}(x / \\sqrt{2}))'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'prob-poisson', title: '泊松分布', cat: 'prob', kind: 'cartesian',
    // P(X=k) = e^{-λ}λ^k/k!：λ 是均值，也是方差
    texts: ['\\frac{e^{-\\lambda} \\lambda^{x}}{x!}'],
    params: { lambda: { v: 3, min: 1, max: 10, animOn: true } },
    anim: { duration: 7 },
    // λ=1 时 P(0)=P(1)=0.368 是最高点；λ=10 时峰值降到 0.13 并右移到 k≈10
    view: { xMin: 0, xMax: 12, yMin: -0.005, yMax: 0.45, autoY: false },
  },
  {
    id: 'prob-exponential', title: '指数分布', cat: 'prob', kind: 'cartesian',
    // f(t) = λe^{-λt}：等待下一次事件的时间，无记忆性
    texts: ['\\lambda e^{-\\lambda x}'],
    params: { lambda: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 8, yMin: -0.05, yMax: 4.2, autoY: false },
  },
  {
    id: 'prob-beta', title: 'Beta 分布', cat: 'prob', kind: 'cartesian',
    // B(a,b) = Γ(a)Γ(b)/Γ(a+b) 的归一化版本；a=b 是对称的，
    // a、b 一大一小就偏向区间的一端
    texts: ['\\frac{\\Gamma(a + b)}{\\Gamma(a) \\Gamma(b)} x^{a - 1} (1 - x)^{b - 1}'],
    params: { a: { v: 2, min: 0.5, max: 6, animOn: true }, b: { v: 3, min: 0.5, max: 6 } },
    anim: { duration: 7 },
    // y 交给 autoY：a、b 往两端走时端点处会冲到 8.65，写死窗口的话
    // 初值（a=2、b=3，峰值 1.78）只占画面底部一小条
    view: { xMin: 0.02, xMax: 0.98 },
  },
  {
    id: 'prob-chi2', title: '卡方分布', cat: 'prob', kind: 'cartesian',
    // k 个标准正态的平方和：f(x) = x^{k/2-1}e^{-x/2} / (2^{k/2}Γ(k/2))
    texts: ['\\frac{x^{k/2 - 1} e^{-x/2}}{2^{k/2} \\Gamma(k/2)}'],
    params: { k: { v: 2, min: 1, max: 8, animOn: true } },
    anim: { duration: 7 },
    // y 交给 autoY：k=1 时密度在原点发散（x=0.1 处就到 1.2），k=8 时峰值不到 0.03，
    // 写死窗口的话只有 k=1 那一档好看，其余全是贴地的线
    view: { xMin: 0.1, xMax: 20 },
  },
  {
    id: 'prob-clt', title: '均匀和与正态近似', cat: 'prob', kind: 'cartesian',
    // 两个 U(0,1) 之和的累积分布（分段抛物线）与其正态近似 N(1, 1/6)：
    // 这正是中心极限定理的起点 —— 但 n = 2 恰恰是最不像正态的一端，
    // 加的项越多，和的分布才越贴近正态。
    // CDF 在 x ≥ 2 处恒为 1 —— 少写那一支的话，抛物线会在 x > 2 处往回掉
    texts: [
      '\\begin{cases} 0 & \\text{若 } x < 0 \\\\ \\frac{x^{2}}{2} & \\text{若 } x < 1 \\\\ 1 - \\frac{(2 - x)^{2}}{2} & \\text{若 } x < 2 \\\\ 1 & \\text{否则} \\end{cases}',
      '\\frac{1}{2} (1 + \\operatorname{erf}((x - 1) \\sqrt{3}))',
    ],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1, xMax: 3, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'binary-entropy', title: '二元熵与困惑度', cat: 'prob', kind: 'cartesian',
    // H(p) = -p log₂p - (1-p)log₂(1-p)，困惑度 = 2^H（上限 2）——
    // 分类器有多「难猜」的两个刻度
    // 第二条 1/(x^x (1-x)^(1-x)) = e^{H(自然对数)} = 2^{H(比特)}，
    // 峰值恰为 2（p = 0.5 时 H = 1 bit）。注释里若写 e^H 指的是自然对数口径的 H，
    // 与上面按比特定义的 H 混用会读成「上限 e」
    texts: ['-x \\log_{2}(x) - (1 - x)\\log_{2}(1 - x)', '\\frac{1}{x^{x} (1 - x)^{1 - x}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0.02, xMax: 0.98, yMin: -0.05, yMax: 2.1, autoY: false },
  },
  // ---------- 物理（直角坐标 / 参数方程） ----------
  {
    id: 'radioactive', title: '放射性衰变', cat: 'physics', kind: 'cartesian',
    // T 是半衰期：半衰期翻倍，剩余量就变成 1/4
    // 公式要写成 2^(−x/T) 而不是 e^(−x/T)：后者的时间常数是「平均寿命」
    // （x = T 时剩 1/e ≈ 0.37，不是 0.5），与注释说的半衰期对不上
    // 参数不能叫 tau —— tau 是内置常量（2π），同名的话滑块拨了没反应
    texts: ['2^{-x/T}'],
    params: { T: { v: 3, min: 0.5, max: 10, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 20, yMin: -0.05, yMax: 1.1, autoY: false },
  },
  {
    id: 'fermi-dirac', title: '费米-狄拉克分布', cat: 'physics', kind: 'cartesian',
    texts: ['\\frac{1}{e^{x/T} + 1}'],
    params: { T: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -8, xMax: 8, yMin: -0.05, yMax: 1.1, autoY: false },
  },
  {
    id: 'boltzmann', title: '玻尔兹曼因子', cat: 'physics', kind: 'cartesian',
    texts: ['e^{-x/T}'],
    params: { T: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 10, yMin: -0.05, yMax: 1.1, autoY: false },
  },
  {
    id: 'bose-einstein', title: '玻色-爱因斯坦分布', cat: 'physics', kind: 'cartesian',
    texts: ['\\frac{1}{e^{x/T} - 1}'],
    // y 交给 autoY：T 取上限 2 时 x=0.4 处 1/(e^{x/T}-1) 已到 4.5，
    // 写死那个窗口的话初值 T=1（峰值 2.04）只占画面高度的一半
    params: { T: { v: 1, min: 0.5, max: 2, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.4, xMax: 10 },
  },
  {
    id: 'maxwell-speed', title: '麦克斯韦速率分布', cat: 'physics', kind: 'cartesian',
    // 只画分布的「形状」（比例）：完整密度还要乘上前因子
    // 4π(m/2πkT)^{3/2}，那个因子只与温度有关、不影响形状
    texts: ['x^{2} e^{-x^{2}/(2T)}'],
    // T 取上限 4 时峰值 x^2 e^{-x^2/8} 在 x=2.83 处到 2.94；
    // T 取下限 0.2 时峰值只有 0.147 —— 写死 y 窗口的话低 T 时
    // 曲线会被压成贴地的一条线，所以 y 交给 autoY
    params: { T: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 6 },
  },
  {
    id: 'bohr-levels', title: '玻尔氢原子能级', cat: 'physics', kind: 'cartesian',
    // E_n = −13.6/n² eV，能级是「离散」的：所以用 ceil(x) 把 x 段成台阶，
    // 而不是画一条连续曲线 −13.6/x²（那条会让人以为能级连续）
    texts: ['-\\frac{13.6}{\\lceil x \\rceil^{2}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 1, xMax: 10, yMin: -14, yMax: 0.5, autoY: false },
  },
  {
    id: 'photoelectric', title: '光电效应', cat: 'physics', kind: 'cartesian',
    // 光电子最大初动能 K_max = max(hν − W, 0)：x 是光子能量（eV），W 是逸出功。
    // 低于阈值时根本没有电子被射出，动能取 0（此前写成 x − W，
    // 会画出负动能 —— 那段其实什么也没发生）
    texts: ['\\max(x - W, 0)'],
    params: { W: { v: 2, min: 0.5, max: 5, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 8, yMin: -0.5, yMax: 8, autoY: false },
  },
  {
    id: 'relativity', title: '洛伦兹因子与相对论动能', cat: 'physics', kind: 'cartesian',
    // 第一条是洛伦兹因子 γ = 1/√(1−v²/c²)（x 是 v/c）；
    // 第二条是 γ−1 —— 那是「每单位静能 mc² 的动能」，
    // 真正的动能要再乘上 mc²（例如电子 mc² = 0.511 MeV）
    texts: ['\\frac{1}{\\sqrt{1 - x^{2}}}', '\\frac{1}{\\sqrt{1 - x^{2}}} - 1'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 0.95, yMin: -0.1, yMax: 4.5, autoY: false },
  },
  {
    id: 'shm-phase', title: '简谐振动相图', cat: 'physics', kind: 'parametric',
    texts: ['\\cos(t)', '\\sin(t)'],
    params: {},
    anim: { duration: 8 },
    tDomain: [0, TAU],
    view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 },
  },
  {
    id: 'underdamped', title: '欠阻尼受迫叠加', cat: 'physics', kind: 'cartesian',
    texts: ['e^{-a x} \\sin(f x) + \\sin(x)'],
    params: { a: { v: 0.2, min: 0, max: 0.6, animOn: true }, f: { v: 8, min: 1, max: 16 } },
    anim: { duration: 8, easing: 'linear' },
    // 窗口从 x=0 起：阻尼瞬态只在 t ≥ 0 存在，
    // 负时间上 e^{-a x} 是指数增长（物理上是假的）
    view: { xMin: 0, xMax: 24, yMin: -2.2, yMax: 2.2, autoY: false },
  },
  {
    id: 'sat-exp', title: '饱和充电曲线', cat: 'physics', kind: 'cartesian',
    texts: ['1 - e^{-k x}'],
    params: { k: { v: 0.6, min: 0.1, max: 2.5, animOn: true } },
    anim: { duration: 6 },
    // 充电曲线的定义域是 t ≥ 0；带上负 t 会让 1-e^{-kt} 甩到 -11（k 取上限时）
    view: { xMin: 0, xMax: 8, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'kepler-3', title: '开普勒第三定律', cat: 'physics', kind: 'cartesian',
    // T² ∝ a³ ⇒ T = K·a^{3/2}，K = 2π/√μ 与中心天体质量有关：
    // 同一个太阳的行星共用一个 K，换一颗恒星就得换 K
    texts: ['K x^{3/2}'],
    params: { K: { v: 1, min: 0.3, max: 2, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: 0.5, xMax: 12 },
  },
  {
    id: 'gravity-potential', title: '引力势与平方反比', cat: 'physics', kind: 'cartesian',
    texts: ['-\\frac{1}{x}', '-\\frac{1}{x^{2}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0.3, xMax: 5, yMin: -12, yMax: 0.2, autoY: false },
  },
  // ---------- 信号与波动（直角坐标） ----------
  {
    id: 'fourier', title: '方波傅里叶叠加', cat: 'signals', kind: 'cartesian',
    // 参考线是理想方波 (π/4)·sign(sin x)：峰高 π/4 ≈ 0.785
    // 此前第二条画的是常数 π/4 —— 那是方波的「峰高」，
    // 不是它的形状：照着看会以为级数收敛到一条水平线
    // （实际是 ±π/4 交替的方波，级数只在跳变处有吉布斯振荡）
    texts: [
      '\\sin(x)+\\frac{\\sin(3x)}{3}+\\frac{\\sin(5x)}{5}+\\frac{\\sin(7x)}{7}+\\frac{\\sin(9x)}{9}',
      '\\frac{\\pi}{4}\\operatorname{sign}(\\sin(x))',
    ],
    params: {},
    view: { xMin: -7, xMax: 7 },
  },
  {
    id: 'triangle-fs', title: '三角波傅里叶叠加', cat: 'signals', kind: 'cartesian',
    // 参考线是理想三角波 (π/4)·arcsin(sin x)：峰高 π²/8 ≈ 1.234
    // 此前第二条画的是常数 π²/8 —— 那是三角波的「峰高」，
    // 不是它的形状：照着看会以为级数收敛到一条水平线（实际逐点都差着形状）
    texts: [
      '\\sin(x) - \\frac{\\sin(3x)}{9} + \\frac{\\sin(5x)}{25} - \\frac{\\sin(7x)}{49} + \\frac{\\sin(9x)}{81}',
      '\\frac{\\pi}{4}\\arcsin(\\sin(x))',
    ],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -7, xMax: 7, yMin: -1.5, yMax: 1.5, autoY: false },
  },
  {
    id: 'sawtooth-fs', title: '锯齿波傅里叶叠加', cat: 'signals', kind: 'cartesian',
    // 参考线是周期化的锯齿：x/2 − π·round(x/2π)
    // 级数 Σ(−1)^(n+1)·sin(nx)/n 只在 |x| < π 上等于 x/2；在 π 之外它收敛到
    // 周期延拓的锯齿（每过一个周期整体下移 π）。直接画 x/2 的话，
    // |x| > π 的那一段参考线与级数完全对不上（x = 5 处级数是 −0.64，x/2 却是 2.5）
    texts: [
      '\\sin(x) - \\frac{\\sin(2x)}{2} + \\frac{\\sin(3x)}{3} - \\frac{\\sin(4x)}{4} + \\frac{\\sin(5x)}{5}',
      '\\frac{x}{2} - \\pi \\operatorname{round}(\\frac{x}{2 \\pi})',
    ],
    params: {},
    anim: { duration: 6 },
    // y 窗口要包住理想锯齿（取值恒在 ±π/2 ≈ ±1.57 以内，5 项部分和的
    // 过冲峰值实测 1.583），原来的 ±3.7 让两条曲线只占画面中间四成
    view: { xMin: -7, xMax: 7, yMin: -1.9, yMax: 1.9, autoY: false },
  },
  {
    id: 'fourier-n', title: '方波傅里叶级数（基频缩放）', cat: 'signals', kind: 'cartesian',
    // 同一个方波级数，但基频换成 k：周期 2π/k。
    // （此前标题写「截断傅里叶级数」，可 k 动的是频率、不是项数 ——
//  真正的「截断」要能改项数，而引擎不支持 \sum 求和）
    texts: ['\\sin(k x) + \\frac{\\sin(3 k x)}{3} + \\frac{\\sin(5 k x)}{5} + \\frac{\\sin(7 k x)}{7} + \\frac{\\sin(9 k x)}{9}'],
    params: { k: { v: 1, min: 0.5, max: 3, animOn: true } },
    anim: { duration: 8, easing: 'linear' },
    view: { xMin: -7, xMax: 7 },
  },
  {
    id: 'sine-sum', title: '拍频（双波叠加）', cat: 'signals', kind: 'cartesian',
    texts: ['\\sin(x)+\\sin(f x)'],
    params: { f: { v: 1.15, min: 0.8, max: 3, animOn: true } },
    anim: { duration: 9 },
    view: { xMin: -20, xMax: 20 },
  },
  {
    id: 'am-wave', title: '调幅波', cat: 'signals', kind: 'cartesian',
    // 载波 sin(x)（频率 1）被频率 f 的包络调制：
    // 调幅的前提是载波频率远高于调制频率，所以 f 收在 1 以下
    // （此前 f 是 1~15，比载波还高，看起来像「用高频去调制低频」）
    texts: ['\\left(1 + m \\sin(f x)\\right) \\sin(x)'],
    params: { m: { v: 0.6, min: 0, max: 1.5, animOn: true }, f: { v: 0.4, min: 0.15, max: 0.8 } },
    anim: { duration: 7 },
    view: { xMin: -21, xMax: 21, yMin: -2.6, yMax: 2.6, autoY: false },
  },
  {
    id: 'sinc-pow2', title: '衍射强度', cat: 'signals', kind: 'cartesian',
    // x = 0 处原式是 0/0（中央主极大被挖了个洞），用 cases 补成 1 ——
    // 采样点正好落在 x = 0 时，那个洞会露出来
    texts: ['\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{\\sin^2(x)}{x^2} & \\text{否则} \\end{cases}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -14, xMax: 14, yMin: -0.15, yMax: 1.1, autoY: false },
  },
  {
    id: 'pulse-train', title: '多缝干涉包络', cat: 'signals', kind: 'cartesian',
    // m 条缝的阵列因子是 sin(Nβ)/(N sin β)：分母的 β 与分子的 Nβ 必须是同一个 β。
    // 这里分母写的是 sin(x/2)（β = x/2），分子就该是 sin(m·x/2)；
    // 此前分子写成 sin(m·x)，相当于分子的 β 是分母的两倍，
    // 条纹密度翻了一倍（m=6 时主极大之间本该 5 个极小，实测 11 个）
    // x = 0 处原式是 0/0（中央主极大被挖了个洞），用 cases 补成 1
    // （极限值：分子分母的 N 抵消，剩下的 β 比值为 1）
    texts: ['\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\left|\\frac{\\sin(m x / 2)}{m \\sin(x / 2)}\\right| & \\text{否则} \\end{cases}'],
    params: { m: { v: 6, min: 2, max: 12, animOn: true } },
    anim: { duration: 9, easing: 'linear' },
    // 阵列因子的峰值恒为 1（分母的 N 抵消分子的 N），窗口按它取
    view: { xMin: -25, xMax: 25, yMin: -0.1, yMax: 1.1, autoY: false },
  },
  // ---------- 计算机科学（直角坐标） ----------
  {
    id: 'complexity', title: '算法复杂度对比', cat: 'cs', kind: 'cartesian',
    // 二次 / n log n / 指数：指数那条要到 x ≈ 43 才追上 x²，
    // 所以窗口开到 44 —— 只到 32 的话指数曲线全程在下面，
    // 「指数增长压过多项式」这个看点反而看不到
    texts: ['x^{2}', 'x\\log_{2}(x)', '2^{x/4}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 1, xMax: 44, yMin: -50, yMax: 2200, autoY: false },
  },
  {
    id: 'quicksort-ops', title: '快速排序比较次数', cat: 'cs', kind: 'cartesian',
    // 快排的平均比较次数 ≈ 1.39·n·log₂n（Knuth，即 2n ln n）
    texts: ['1.39 x\\log_{2}(x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 2, xMax: 64, yMin: -10, yMax: 560, autoY: false },
  },
  {
    id: 'inversions', title: '逆序对期望', cat: 'cs', kind: 'cartesian',
    texts: ['\\frac{x(x - 1)}{4}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 50, yMin: -15, yMax: 640, autoY: false },
  },
  {
    id: 'complete-graph', title: '完全图边数', cat: 'cs', kind: 'cartesian',
    texts: ['\\frac{x(x - 1)}{2}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 40, yMin: -20, yMax: 800, autoY: false },
  },
  {
    id: 'shuffle-expected', title: '洗牌期望移动次数', cat: 'cs', kind: 'cartesian',
    texts: ['x - \\ln(x) - 0.5772'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 1, xMax: 60, yMin: -1, yMax: 58, autoY: false },
  },
  {
    id: 'birthday', title: '生日悖论碰撞概率', cat: 'cs', kind: 'cartesian',
    texts: ['1 - e^{-x^{2}/(2N)}'],
    params: { N: { v: 365, min: 30, max: 2000, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 60, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'bloom', title: '布隆过滤器误判率', cat: 'cs', kind: 'cartesian',
    // 误判率 = (1 − e^{−kx/m})^k：位数组 m 固定，k 个哈希函数。
    // 动的是 k（哈希函数个数）：它决定误判率先降后升，
    // 对固定的元素数 x，最优 k ≈ (m/x)·ln2 —— 这才是这条曲线的好看点。
    // （此前动的是 m，而 m 变化只是把整条曲线同比缩放，看不出什么）
    texts: ['\\left(1 - e^{-k x/m}\\right)^{k}'],
    params: { k: { v: 10, min: 3, max: 20, animOn: true }, m: { v: 1000, min: 100, max: 5000 } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 400, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'tcp-congestion', title: 'TCP 慢启动与拥塞避免', cat: 'cs', kind: 'cartesian',
    // 慢启动阶段每 RTT 翻倍（2^x），越过门限 s 后每 RTT 只加 1（2^s + x − s）：
    // 指数段接线性段，两段在 x = s 处连续。
    // （此前慢启动段是线性的、拥塞避免段斜率 1/2，两段的特征都反了）
    texts: ['\\begin{cases} 2^{x} & \\text{若 } x \\le s \\\\ 2^{s} + (x - s) & \\text{否则} \\end{cases}'],
    // s（慢启动门限）取上限 6 时，x=64 处的窗口值是 2⁶ + 58 = 122
    params: { s: { v: 4, min: 2, max: 6, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 64, yMin: -2, yMax: 130, autoY: false },
  },
  // ---------- 特殊函数与分段（直角坐标） ----------
  {
    id: 'piecewise', title: '分段函数', cat: 'special', kind: 'cartesian',
    texts: ['\\begin{cases} x^2 & \\text{若 } x < 0 \\\\ \\sin(x) & \\text{否则} \\end{cases}'],
    params: {},
    anim: { duration: 6 },
    // 左支是 x^2：x=-4 时已到 16，窗口按 x ∈ [-2.5, 8] 取（x^2 ≤ 6.25）
    view: { xMin: -2.5, xMax: 8, yMin: -1.6, yMax: 6.6, autoY: false },
  },
  {
    id: 'abs-sin', title: '全波整流', cat: 'special', kind: 'cartesian',
    texts: ['\\left|\\sin(k x)\\right|'],
    params: { k: { v: 1, min: 0.2, max: 4, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -7, xMax: 7, yMin: -0.2, yMax: 1.3, autoY: false },
  },
  {
    id: 'staircase', title: '阶梯波', cat: 'special', kind: 'cartesian',
    // 台阶高度 = floor(x)，每个台阶的末尾 20% 宽度内用一条斜边升到下一级
    // （min/max 夹出这段过渡），其余是水平的台面 —— 读起来就是一级级的台阶
    //
    // 此前写 floor(x) + sin(πx)/2 + 0.5：那个正弦项在每个整数区间里
    // 一会儿正一会儿负（相邻格子的符号相反），画出来是一串交替上下的鼓包，
    // 既不是台阶，台阶高度也不是 floor(x)（整数处取到的是 n + 0.5）
    texts: ['\\lfloor x \\rfloor + \\min(1, \\max(0, (x - \\lfloor x \\rfloor - 0.8) \\cdot 5))'],
    params: {},
    anim: { duration: 6 },
    // 台阶高度就是 floor(x)：x ∈ [-5.5, 5.5] 上值域是整数 −6…5
    // （floor(−5.5) = −6；而 x = 5.5 处爬坡刚开始，最大只到 5）
    view: { xMin: -5.5, xMax: 5.5, yMin: -6.5, yMax: 6, autoY: false },
  },
  {
    id: 'sawtooth-floor', title: '小数部分', cat: 'special', kind: 'cartesian',
    texts: ['x - \\lfloor x \\rfloor'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -2.5, xMax: 3.5, yMin: -0.2, yMax: 1.2, autoY: false },
  },
  // ---------- 经典曲线（极坐标 / 参数方程） ----------
  {
    id: 'lissajous', title: 'Lissajous 曲线', cat: 'curves', kind: 'parametric',
    texts: ['\\sin(a t + \\delta)', '\\sin(b t)'],
    params: { a: { v: 3, min: 1, max: 9 }, b: { v: 4, min: 1, max: 9 }, delta: { v: 0, min: 0, max: TAU, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, TAU],
    view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 },
  },
  {
    id: 'cardioid', title: '心形线', cat: 'curves', kind: 'polar',
    // 心形线（cardioid）：r = a(1 + cos θ)，a 只是整体缩放，
    // 形状始终是心形（θ=π 处 r=0，尖点指向左）
    // 此前写的是 1 + a·cos θ：那是蚶线（limaçon）的一族 ——
    // 两个系数不相等时就不是心形了，a > 1 还会多出一个内环
    // （蚶线族另有一条预设：limacon）
    texts: ['a (1 + \\cos(\\theta))'],
    params: { a: { v: 1, min: 0.2, max: 1.2, animOn: true } },
    anim: { duration: 6 },
    tDomain: [0, TAU],
    // 曲线范围 x ∈ [-0.3, 2.4]、y ∈ [-1.56, 1.56]（a 取上限 1.2 时）
    view: { xMin: -0.5, xMax: 2.6, yMin: -1.8, yMax: 1.8 },
  },
  {
    id: 'rose', title: '玫瑰线', cat: 'curves', kind: 'polar',
    texts: ['\\cos(k \\theta)'],
    params: { k: { v: 4, min: 1, max: 9, animOn: true } },
    anim: { duration: 10 },
    tDomain: [0, TAU],
    view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 },
  },
  {
    id: 'astroid', title: '星形线', cat: 'curves', kind: 'parametric',
    texts: ['a\\cos^3(t)', 'a\\sin^3(t)'],
    params: { a: { v: 1, min: 0.4, max: 1.4, animOn: true } },
    anim: { duration: 6, loop: 'pingpong' },
    tDomain: [0, TAU],
    // ±1.5：星形线的半径就是 a（初值 1，上限 1.4），±2.2 的窗口里
    // 它只占中间一半，看着像一颗小菱形
    view: { xMin: -1.5, xMax: 1.5, yMin: -1.5, yMax: 1.5 },
  },
  {
    id: 'lemniscate', title: '双纽线', cat: 'curves', kind: 'polar',
    texts: ['a\\sqrt{\\cos(2\\theta)}'],
    params: { a: { v: 1, min: 0.3, max: 1.4, animOn: true } },
    anim: { duration: 6, loop: 'pingpong' },
    tDomain: [0, TAU],
    // y 窗口收到 ±0.6：双纽线的 y 极值只有 ±0.354a（a=1.4 时 ±0.5），
    // 原来的 ±1 让曲线只占画面高度的四分之一
    view: { xMin: -1.6, xMax: 1.6, yMin: -0.6, yMax: 0.6 },
  },
  {
    id: 'cycloid', title: '摆线', cat: 'curves', kind: 'parametric',
    texts: ['t - \\sin(t)', '1 - \\cos(t)'],
    params: {},
    tDomain: [0, TAU],
    // 不等比例：一个拱宽 6.28、高 2，本来就是宽扁的形状，
    // 等比例会把窗口撑成正方形，拱缩成中间一条扁带
    equalAspect: false,
    view: { xMin: -0.5, xMax: 7, yMin: -0.35, yMax: 2.35 },
  },
  {
    id: 'trefoil', title: '三叶结', cat: 'curves', kind: 'parametric',
    // 三叶结的投影要用频率对 (1, 2)：x = sin t + b·sin 2t、y = cos t − b·cos 2t
    // 用 3t 得到的是四重对称的曲线（四个交点、四瓣），不是三叶
    // b 要够大（≳0.6）才出现交点 —— 交点正是「结」的标志
    texts: ['\\sin(t) + b\\sin(2t)', '\\cos(t) - b\\cos(2t)'],
    params: { b: { v: 2, min: 1.4, max: 2.5, animOn: true } },
    anim: { duration: 7, loop: 'pingpong' },
    tDomain: [0, TAU],
    // b 取上限 2.5 时曲线张到 ±3.23（x）与 -3.5~2.55（y），窗口按它包住
    view: { xMin: -3.4, xMax: 3.4, yMin: -3.7, yMax: 2.75 },
  },
  {
    id: 'spiral', title: '阿基米德螺线', cat: 'curves', kind: 'polar',
    texts: ['a \\theta'],
    // a 的上限收到 0.36：θ 走到 8π 时 r = a·8π，a=1 时是 25，
    // 早就冲出了 ±9.2 的窗口（滑块一拨到底曲线就没了）。
    // a 参与动画：螺距的变化是这条曲线唯一能动的量
    params: { a: { v: 0.35, min: 0.05, max: 0.36, animOn: true } },
    anim: { duration: 7 },
    tDomain: [0, 8 * Math.PI],
    view: { xMin: -9.2, xMax: 9.2, yMin: -9.2, yMax: 9.2 },
  },
  {
    id: 'log-spiral', title: '对数螺线', cat: 'curves', kind: 'polar',
    texts: ['e^{a \\theta}'],
    // a 的上限收到 0.15：θ 走到 4π 时 r = e^{4πa}，a=0.35 时是 81，
    // 远远超出 ±7.2 的窗口（曲线整个跑到画面外）
    params: { a: { v: 0.15, min: 0.05, max: 0.15, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, 4 * Math.PI],
    view: { xMin: -7.2, xMax: 7.2, yMin: -7.2, yMax: 7.2 },
  },
  {
    id: 'limacon', title: '蚶线', cat: 'curves', kind: 'polar',
    texts: ['2 + a\\cos(\\theta)'],
    params: { a: { v: 1.4, min: 0.4, max: 2, animOn: true } },
    anim: { duration: 6, loop: 'pingpong' },
    tDomain: [0, TAU],
    view: { xMin: -1.6, xMax: 4.6, yMin: -3.3, yMax: 3.3 },
  },
  {
    id: 'spiral-rose', title: '螺旋玫瑰', cat: 'curves', kind: 'polar',
    texts: ['e^{a \\theta} \\cos(k \\theta)'],
    // a 的上限收到 0.09：r ≤ e^{4πa}，a=0.1 时是 3.5，已经超出 ±3.3 的窗口，
    // 初值也会把外圈切掉一截
    params: { a: { v: 0.08, min: 0.02, max: 0.09 }, k: { v: 5, min: 1, max: 9, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, 4 * Math.PI],
    view: { xMin: -3.3, xMax: 3.3, yMin: -3.3, yMax: 3.3 },
  },
  {
    id: 'flower-abs', title: '绝对值花瓣', cat: 'curves', kind: 'polar',
    texts: ['\\left|\\sin(k \\theta)\\right|'],
    params: { k: { v: 5, min: 1, max: 9, animOn: true } },
    anim: { duration: 10 },
    tDomain: [0, TAU],
    view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 },
  },
  {
    id: 'butterfly', title: '蝴蝶曲线（极坐标）', cat: 'curves', kind: 'polar',
    texts: ['e^{\\sin \\theta} - 2\\cos(4\\theta) + \\sin^5\\left(\\frac{2\\theta - \\pi}{15}\\right)'],
    params: {},
    // θ 收到 12π：这条曲线的周期是 15π/2 的整数倍关系，经典画法是 0 ≤ θ ≤ 12π，
    // 取到 24π 只是把同一段轨迹多描一遍
    tDomain: [0, 12 * Math.PI],
    view: { xMin: -3.9, xMax: 3.9, yMin: -2.65, yMax: 4.02 },
  },
  {
    id: 'param-butterfly', title: '蝴蝶曲线（参数方程）', cat: 'curves', kind: 'parametric',
    texts: ['\\sin(t)(e^{\\cos t} - 2\\cos(4t) - \\sin^5\\left(\\frac{t}{12}\\right))', '\\cos(t)(e^{\\cos t} - 2\\cos(4t) - \\sin^5\\left(\\frac{t}{12}\\right))'],
    params: {},
    anim: { duration: 9 },
    tDomain: [0, TAU * 12],
    // 曲线实际张到 x ≈ ±3.65、y ≈ ±4.0：窗口开到 ±3.8 / ±4.6，
    // 否则左右两只翅膀各被切掉 0.35
    view: { xMin: -3.8, xMax: 3.8, yMin: -4.6, yMax: 4.6 },
  },
  {
    id: 'epicycloid', title: '外摆线', cat: 'curves', kind: 'parametric',
    // 外摆线：半径 r 的圆在半径 R 的圆外滚动，描点画在滚动圆的圆周上。
    // 标准的参数式（固定外半径 A = R + r，尖点数 n = R/r）：
    //   x = A·cos t − r·cos((n+1)·t)，其中 r = A/(n+1)
    //   y = A·sin t − r·sin((n+1)·t)
    // n 必须是整数（否则尖点数不是整数，曲线闭不上），所以用 step: 1 的滑块。
    // 固定 A 的好处：拨 n 时曲线大小不变，只是尖点数从 1 变到 6
    //
    // 此前写的是 a·cos t + h·cos(a/b·t)：h 与 b 彼此独立，
    // 于是描点不在滚动圆周上（h ≠ b），曲线画不出外摆线该有的尖点
    // （实测 40 万个采样点里一个尖点都没有）
    texts: [
      'A \\cos(t) - \\frac{A}{n + 1}\\cos((n + 1) t)',
      'A \\sin(t) - \\frac{A}{n + 1}\\sin((n + 1) t)',
    ],
    params: {
      n: { v: 3, min: 1, max: 6, step: 1, animOn: true },
      A: { v: 4, min: 1, max: 4 },
    },
    anim: { duration: 8 },
    // 周期就是 2π（cos t 与 cos((n+1)t) 的公共周期），描三遍是多余的
    tDomain: [0, TAU],
    // 曲线最大半径 A + A/(n+1) ≤ 5（A=4、n=1 时），窗口按它包住
    // （A 的上限收到 4：上限 8 时半径会到 12，直接冲出窗口）
    view: { xMin: -6.3, xMax: 6.3, yMin: -6.3, yMax: 6.3 },
  },
  {
    id: 'involute', title: '圆的渐开线', cat: 'curves', kind: 'parametric',
    texts: ['a(\\cos(t) + t\\sin(t))', 'a(\\sin(t) - t\\cos(t))'],
    // a 的上限收到 1：曲线的最大半径约 a√(1+t²)，t=4π 时是 12.6a，
    // a=2 时是 25.3，早就冲出 ±14.2 的窗口了
    params: { a: { v: 1, min: 0.4, max: 1, animOn: true } },
    anim: { duration: 7 },
    tDomain: [0, 4 * Math.PI],
    view: { xMin: -14.2, xMax: 14.2, yMin: -14.2, yMax: 14.2 },
  },
  {
    id: 'hypotrochoid-deep', title: '内旋轮线变体', cat: 'curves', kind: 'parametric',
    texts: ['\\cos(a t) + c\\cos(b t)', '\\sin(a t) - c\\sin(b t)'],
    params: { a: { v: 1, min: 1, max: 5 }, b: { v: 6, min: 2, max: 12, animOn: true }, c: { v: 0.4, min: 0.1, max: 0.6 } },
    anim: { duration: 8 },
    // 周期就是 2π，描两遍是多余的
    tDomain: [0, TAU],
    // c 的上限收到 0.6：半径上界是 1 + c，c=1 时是 2.0，滑块一拨就出窗
    view: { xMin: -1.6, xMax: 1.6, yMin: -1.6, yMax: 1.6 },
  },
  {
    id: 'bezier-cubic', title: '三次贝塞尔曲线', cat: 'curves', kind: 'parametric',
    texts: ['3\\left(1 - t\\right)^{2} t + 9\\left(1 - t\\right) t^{2} + 4 t^{3}',
      '6\\left(1 - t\\right)^{2} t - 3\\left(1 - t\\right) t^{2} + t^{3}'],
    params: {},
    anim: { duration: 8 },
    tDomain: [0, 1],
    // 这条贝塞尔本来就是宽扁的（x∈[0,4]、y∈[0,1]），不等比例才填得满画面
    equalAspect: false,
    view: { xMin: -0.3, xMax: 4.3, yMin: -0.3, yMax: 1.3 },
  },
  {
    id: 'kepler-orbit', title: '开普勒轨道（极坐标）', cat: 'curves', kind: 'polar',
    // 轨道方程 r = p/(1 + e·cosθ)，p 是半通径（semi-latus rectum）。
    // 写成 a(1−e²)/(1 + e·cosθ) 时，a 才是半长轴（semi-major axis）：
    // 近点 a(1−e)、远点 a(1+e)，两者中点正好是 a。
    // 此前写 a/(1 + e·cosθ) 时 a 只是半通径，实际半长轴是 a/(1−e²)
    // （e = 0.5 时是 1.333 而不是 1 —— 滑块上的数与轨道大小对不上）
    texts: ['\\frac{a (1 - ecc^{2})}{1 + ecc\\cos(\\theta)}'],
    params: { a: { v: 1, min: 0.6, max: 1.2 }, ecc: { v: 0.5, min: 0.3, max: 0.6, animOn: true } },
    anim: { duration: 8, loop: 'pingpong' },
    tDomain: [0, TAU],
    // 窗口收到轨道实际所在的位置（椭圆偏在 -x 一侧，太阳在焦点即原点）：
    // 原来 ±3.4 的窗口里，轨道只占中间三分之一
    view: { xMin: -2.2, xMax: 1.2, yMin: -1.1, yMax: 1.1 },
  },
  {
    id: 'reciprocal-spiral', title: '倒数螺线', cat: 'curves', kind: 'polar',
    texts: ['\\frac{1}{a \\theta}'],
    // a 的下限 0.8：r = 1/(aθ) 随 θ 迅速变小，θ 起点越靠前，外圈就越大
    params: { a: { v: 1, min: 0.8, max: 2 } },
    anim: { duration: 8 },
    // θ 从 1 开始：θ=0.25 时外圈半径 4，而内圈的圈半径只有 0.04 ——
    // 外圈把画面撑满，内圈缩成一个点，看着只有一小截钩子。
    // 从 θ=1 起，外圈半径 1，七八圈螺纹都落在同一个尺度上，整条螺线填满画面
    tDomain: [1, 8 * Math.PI],
    view: { xMin: -1.35, xMax: 1.35, yMin: -1.35, yMax: 1.35 },
  },
  {
    id: 'fermat-spiral', title: '费马螺线', cat: 'curves', kind: 'polar',
    texts: ['a \\theta^{2}'],
    // a 的上限 0.06：r = aθ² 在 θ=3π 处最大，a=0.1 时外圈半径 8.88，
    // 窗口要开到 ±9.2，曲线（初值 a=0.05 时半径 4.44）只占中间一小块
    params: { a: { v: 0.05, min: 0.02, max: 0.06 } },
    anim: { duration: 8 },
    tDomain: [0, 3 * Math.PI],
    view: { xMin: -5.6, xMax: 5.6, yMin: -5.6, yMax: 5.6 },
  },
  // ---------- 3D 曲面 ----------
  {
    id: 'gauss3d', title: '高斯丘（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['a e^{-(x^2 + y^2) / (2 s^2)}'],
    params: { a: { v: 2, min: 0.2, max: 4 }, s: { v: 1, min: 0.3, max: 2.5, animOn: true } },
    anim: { duration: 6, loop: 'pingpong' },
    view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 },
  },
  {
    id: 'surface-wave', title: '波面（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['a \\cos\\left(k \\sqrt{x^2 + y^2}\\right)'],
    params: { a: { v: 1, min: -2, max: 2 }, k: { v: 4, min: 0, max: 10, animOn: true } },
    anim: { duration: 6 },
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'monkey', title: '猴鞍面（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['x^3 - 3 x y^2'],
    params: {},
    view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 },
  },
  {
    id: 'saddle2', title: '双曲抛物面（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['x^2 - y^2'],
    params: {},
    view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 },
  },
  {
    id: 'mexican-hat', title: '墨西哥帽（3D）', cat: 'surfaces', kind: 'surface',
    // 原点处原式是 sin(0)/0 = NaN（帽顶被挖了个洞），用 cases 补成极限值 k
    texts: ['\\begin{cases} k & \\text{若 } x = 0 \\land y = 0 \\\\ \\sin\\left(k \\sqrt{x^2 + y^2}\\right) / \\sqrt{x^2 + y^2} & \\text{否则} \\end{cases}'],
    params: { k: { v: 6, min: 2, max: 12, animOn: true } },
    anim: { duration: 7 },
    // 采样域收到 ±2：k=6 时第一圈零点在 r=0.52，±8 的域里挤了十几圈环，
    // 帽顶（正中间那一顶）根本看不见
    view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 },
  },
  {
    id: 'paraboloid', title: '旋转抛物面（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['(x^2 + y^2) / 4'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'ripple', title: '水波纹（3D）', cat: 'surfaces', kind: 'surface',
    // 波纹的疏密由 k 决定（k 是波数），振幅由 a 决定。
    // 此前 k 被写死成 1、动画又只动 a，播放时只有波高在变
    texts: ['a \\sin\\left(k \\sqrt{x^2 + y^2}\\right)'],
    params: { a: { v: 1, min: 0.2, max: 2 }, k: { v: 1, min: 0.3, max: 3, animOn: true } },
    anim: { duration: 6 },
    view3: { xMin: -3 * Math.PI, xMax: 3 * Math.PI, yMin: -3 * Math.PI, yMax: 3 * Math.PI },
  },
  {
    id: 'mixwave', title: '交叉波纹（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['\\sin(x + y) + \\cos(x - y)'],
    params: {},
    view3: { xMin: -Math.PI, xMax: Math.PI, yMin: -Math.PI, yMax: Math.PI },
  },
  {
    id: 'wave-interf', title: '双源干涉（3D）', cat: 'surfaces', kind: 'surface',
    // 两个点源到各点的距离决定相位：条纹随 d 移动
    // （此前两条都除了一个 k：波高会随 k 反向变化，
    //  「条纹变密」和「整体变扁」互相抵消掉了）
    texts: ['\\sin\\left(k \\sqrt{(x - d)^2 + y^2}\\right) + \\sin\\left(k \\sqrt{(x + d)^2 + y^2}\\right)'],
    params: { k: { v: 2, min: 0.5, max: 6, animOn: true }, d: { v: 4, min: 1, max: 8 } },
    anim: { duration: 8 },
    view3: { xMin: -3 * Math.PI, xMax: 3 * Math.PI, yMin: -3 * Math.PI, yMax: 3 * Math.PI },
  },
  {
    id: 'saddle-sin', title: '正弦鞍纹（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['\\sin(x) \\cos(y)'],
    params: {},
    view3: { xMin: -Math.PI, xMax: Math.PI, yMin: -Math.PI, yMax: Math.PI },
  },
  {
    id: 'gauss-ripple', title: '高斯波脊（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['a \\cos(k x) e^{-y^2 / 2}'],
    params: { a: { v: 1, min: 0.2, max: 2 }, k: { v: 3, min: 0.5, max: 8, animOn: true } },
    anim: { duration: 7, loop: 'pingpong' },
    view3: { xMin: -4, xMax: 4, yMin: -3, yMax: 3 },
  },
  {
    id: 'volcano', title: '火山口（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['\\left(x^2 + y^2\\right) e^{-(x^2 + y^2)}'],
    params: {},
    view3: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5 },
  },
  {
    id: 'bumps', title: '双峰丘（3D）', cat: 'surfaces', kind: 'surface',
    // 两个峰的宽度要一致（都是 σ=1 的高斯），否则第二个峰尖得像是笔误
    texts: ['a e^{-(x^2 + y^2) / 2} + 0.7 e^{-((x - 2)^2 + (y - 1)^2) / 2} + 0.2'],
    params: { a: { v: 1, min: 0.2, max: 2, animOn: true } },
    anim: { duration: 6, loop: 'pingpong' },
    view3: { xMin: -3, xMax: 4, yMin: -3, yMax: 3 },
  },
  {
    id: 'double-well', title: '量子双阱势（3D）', cat: 'surfaces', kind: 'surface',
    // 双阱势 V(x) = (x² − 1)²：两个极小点在 x = ±1（阱底），
    // x = 0 处是势垒（垒顶），粒子要从一个阱跳到另一个阱得越过它
    // 此前写的是 2 − (x² − 1)²：那是把双阱上下翻过来的「双峰」
    // （x=0 变成阱底、x=±1 变成垒顶），与「双阱」正好相反
    texts: ['(x^{2} - 1)^{2}'],
    params: {},
    view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 },
  },
  {
    id: 'spiral-surface', title: '螺旋面（3D）', cat: 'surfaces', kind: 'surface',
    // 经典的螺旋面（helicoid）：z = a·θ，θ = atan2(y, x)。
    // atan2 沿负 x 轴跳变 2π，所以那里有一圈「接缝」（立体图形里常见）。
    // 此前写的是 x·atan2(y,x)：那是「螺旋坡面」，不是螺旋面
    texts: ['1.5 \\operatorname{atan2}(y, x)'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'gravity-well-3d', title: '引力势阱（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['-\\frac{1}{\\sqrt{x^{2} + y^{2}} + 1}'],
    params: {},
    view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 },
  },
];

// 第二批预设（基础函数 / 微积分 / 化学与生物 / 经济与金融，以及数学·物理·
// 经典曲线·3D 曲面·计算机科学·分段与特殊 的补充）放在 presets-extra.js ——
// 数据量已经够大，单独成文件不必让 state.js 继续膨胀。
PRESETS.push(...EXTRA_PRESETS);

// 第三批预设（圆锥曲线、链式法则、概率分布族、采样混叠、排队论、能斯特、
// CAPM/Black-Scholes、多普勒、超椭圆、椭球面等）放在 presets-extra2.js。
PRESETS.push(...EXTRA_PRESETS2);

// 第四批预设（几何级数、Stirling、差商、帕累托、贝叶斯、阿姆达尔、
// 菲利普斯、康普顿、L1 正则化、单叶双曲面等）放在 presets-extra3.js。
PRESETS.push(...EXTRA_PRESETS3);

// 按分类表把总表重排成「一个分类一整块、块的顺序 = 分类表顺序」：
// 画廊的分组渲染直接用数组顺序，数组乱了就等于画廊乱序
// （tests/regression.test.mjs §179 把这条约定钉住了）。
// 表里没有的 cat 排到最后 —— 画廊里落进「其他」组，不会丢。
//
// 组内再按分类表里的 order 排一次：那份清单是组内的完整编排次序
// （最常用的排最前，其余按主题聚拢、从基础到进阶）。
// 编排次序写在表里而不是数据文件里 —— 改次序不必去动预设数据，
// 「某条该排第几」也有一处能看的地方。
{
  const rank = new Map(PRESET_CATS.map((c, i) => [c.id, i]));
  const order = (p) => (rank.has(p.cat) ? rank.get(p.cat) : Number.MAX_SAFE_INTEGER);
  // order 里的名次：id 在全表唯一，直接编一套全局号即可
  // （同分类的先比，跨分类时分类序已经先决出胜负，这里的号只在同分类内起作用）
  const seq = new Map();
  for (const c of PRESET_CATS) (c.order || []).forEach((id, i) => seq.set(id, i));
  const seqOf = (p) => (seq.has(p.id) ? seq.get(p.id) : Number.MAX_SAFE_INTEGER);
  // 最后的平手用原始次序分胜负（sort 虽稳定，但显式写出来更不容易被后来人改坏）
  const born = new Map(PRESETS.map((p, i) => [p.id, i]));
  const tie = (a, b) => (born.get(a.id) ?? 0) - (born.get(b.id) ?? 0);
  PRESETS.sort((a, b) => order(a) - order(b) || seqOf(a) - seqOf(b) || tie(a, b));
}

export function applyPreset(state, preset) {
  state.kind = preset.kind;
  state.plots = preset.texts.map((t) => ({ id: uid(), text: t, text2: '', visible: true }));
  if (preset.kind === 'parametric') {
    state.plots = [{ id: uid(), text: preset.texts[0], text2: preset.texts[1], visible: true }];
  }
  state.paramCfg = Object.create(null); // 理由同 defaultState：防 __proto__ 等原型键吞掉参数
  for (const [name, cfg] of Object.entries(preset.params || {})) {
    const c = { ...defaultParamCfg(), ...cfg };
    // 预设的初值必须落在自己的区间内：值在区间外时，开/关动画会给出两个不同的
    // 取值（computeValues 的夹取规则），曲线在勾选瞬间跳一下
    if (c.min > c.max) { const t = c.min; c.min = c.max; c.max = t; }
    c.v = Math.min(c.max, Math.max(c.min, c.v));
    // 预设的初值也必须落在滑块的步长网格上（否则滑块显示的数与真实取值不同）
    c.v = snapParamValue(c, c.v);
    state.paramCfg[name] = c;
  }
  // 动画设置整体重置后再套用预设，避免上一个预设的循环模式/缓动残留
  Object.assign(state.anim, ANIM_DEFAULTS, preset.anim || {}, { playing: false, progress: 0 });
  Object.assign(state.view2d, preset.view || {});
  // 预设若给出了明确的 y 显示范围，就不再自动缩放；只给了 x 范围时仍需自动适配 y，
  // 否则会沿用上一个预设的 y 范围，导致曲线被裁到画面外
  const hasYRange = !!preset.view && (preset.view.yMin !== undefined || preset.view.yMax !== undefined);
  state.view2d.autoY = !hasYRange;
  if (preset.tDomain) { state.view2d.tMin = preset.tDomain[0]; state.view2d.tMax = preset.tDomain[1]; }
  else { state.view2d.tMin = 0; state.view2d.tMax = TAU; }
  // 相机与渲染开关一并回到出厂：视角 / 缩放 / 高度拉伸 / 网格与着色开关 /
  // 自动旋转都是「上一张曲面的状态」，预设换了一张曲面就该重来
  // （否则在 A 预设里手动打开自动旋转，载入 B 预设后它还在转）。
  Object.assign(state.view3d, DEFAULT_VIEW3D_CAM, preset.view3 || {});
  // 预设自带的窗口 = 「重置视图」的还原目标（见 defaultState 里的 viewBase）
  state.viewBase = {
    v2: preset.view ? pickBase(preset.view, BASE_KEYS_2D) : null,
    v3: preset.view3 ? pickBase(preset.view3, BASE_KEYS_3D) : null,
    t: preset.tDomain ? pickBaseT(preset.tDomain) : null,
  };
  // 3D 的 z 窗口是「上一个曲面的数据范围」，不是通用设置：预设换了一张曲面，
  // 留着它就把新曲面按旧范围裁。高斯丘的 z∈[0,1] 带到猴鞍面（z∈[-16,16]）
  // 上，整片鞍面被削成一块平板（画面里是一堆断茬）。
  // 预设 = 全新状态（见本函数开头），z 窗口一并归零、回到自适应。
  state.view3d.zMin = null;
  state.view3d.zMax = null;
  // 等比例轴由坐标系类型决定，避免上一个预设的影响。
  // 例外：预设可以写 equalAspect: false —— 有些参数曲线天生是「宽而扁」的
  // （摆线一个拱是 6.28 × 2），等比例会把窗口撑成方的，曲线缩成中间一条扁带
  state.style.equalAspect = preset.equalAspect ?? (preset.kind === 'polar' || preset.kind === 'parametric');
  // 预设 = 全新状态：切类型时暂存的曲线一并作废。saveLocal 的 pk 兜底读的是
  // state.parkedPlots，不清则「预设 → 刷新」会复活一批已被丢弃的旧曲线
  state.parkedPlots = null;
  state.parkedKind = null;
  return state;
}

// 「此类型只显示第一条曲线」的坐标系（规则曾散写三处：park/按钮隐藏/添加守卫）
export const SINGLE_PLOT_KINDS = new Set(['parametric', 'surface']);

// 分享还原专用整状态合并：wireViewPanel 等在绑定时一次性捕获 view2d/view3d/
// style/anim 的引用，整替换子对象会让所有控件从此写进孤儿对象（applyPreset
// 原地 assign 正是同一条契约）。plots/paramCfg/parkedPlots 的消费方每次现取
// 引用（ParamPanel 靠对象身份比对重建滑块），可安全整体换置。
export function mergeShareState(target, src) {
  target.kind = src.kind;
  target.theme = src.theme;
  target.plots = src.plots;
  target.paramCfg = src.paramCfg;
  target.parkedPlots = src.parkedPlots ?? null;
  target.parkedKind = src.parkedKind ?? null;
  Object.assign(target.view2d, src.view2d);
  Object.assign(target.view3d, src.view3d);
  // 还原目标一起还原：分享链接里带着预设的窗口，接收方按「重置视图」
  // 得到的画面才跟分享者一致（否则退回到通用出厂值）
  if (src.viewBase) {
    target.viewBase = {
      v2: src.viewBase.v2 ?? null, v3: src.viewBase.v3 ?? null, t: src.viewBase.t ?? null,
    };
  }
  Object.assign(target.style, src.style);
  Object.assign(target.anim, src.anim);
  return target;
}

// 撤销/重做用：把一份序列化快照原地写回 state。
// 必须「原地合并」而不是整体替换 state：wireViewPanel 等在绑定时一次性捕获
// view2d/view3d/style/anim 的引用，整体换子对象会让所有控件从此写进孤儿对象
// （与 mergeShareState 同一契约）。plots/paramCfg 每次现取引用，可安全整体换置。
export function applySnapshot(state, raw) {
  const d = deserialize(raw);
  state.kind = d.kind;
  state.theme = d.theme;
  state.plots = d.plots;
  state.paramCfg = d.paramCfg;
  state.parkedPlots = d.parkedPlots ?? null;
  state.parkedKind = d.parkedKind ?? null;
  Object.assign(state.view2d, d.view2d);
  Object.assign(state.view3d, d.view3d);
  // 撤销/重做回到某一步时，那一步的还原目标也要一起回去
  // （否则「撤销回预设那一步」之后按重置，窗口却回不到预设自带的范围）
  state.viewBase = { v2: d.viewBase?.v2 ?? null, v3: d.viewBase?.v3 ?? null, t: d.viewBase?.t ?? null };
  Object.assign(state.style, d.style);
  Object.assign(state.anim, d.anim);
  return state;
}

// ---------- 序列化 ----------
// 曲线条目写侧规则（pl/pk 共用；两块曾各自演化，截断与色槽漂移过一次）
function plotEntry(p) {
  return [String(p.text ?? '').slice(0, MAX_TEXT_LEN), String(p.text2 ?? '').slice(0, MAX_TEXT_LEN), p.visible ? 1 : 0,
    Number.isInteger(p.colorIdx) && p.colorIdx >= 0 && p.colorIdx < 64 ? p.colorIdx : null];
}
// 读侧「这条曲线还有没有信息」：可见位存在，或文本非空。
// pl 与 pk 共用同一条判定：写侧永远发 4 项（第 3 项就是可见位），
// 所以「既无可见位又无文本」的条目只可能来自损坏/手改的存档 —— 丢掉它。
// 「用户清空了文本」的曲线（有可见位）两边都保留：中间的空曲线若被过滤，
// 后续曲线的位置和颜色槽位会整体前移，与「原样还原」的承诺不符。
function hasPlotInfo(p) {
  return p[2] !== undefined || !!String(p[0] ?? '').trim() || !!String(p[1] ?? '').trim();
}
// 视图数值写侧同夹 ±1e12（与读侧 num 成对）：autoFit 能合法产出超限窗口
// （x² 之类），原样写会让「存进去的」和「刷新后看到的」分家；布尔/空值原样过
function clampViewNums(o) {
  const r = {};
  for (const [k, val] of Object.entries(o)) r[k] = typeof val === 'number' ? Math.min(1e12, Math.max(-1e12, val)) : val;
  return r;
}
export function serialize(state, parked = null) {
  // 暂存曲线（切坐标系时收起的那些）的写侧统一在这里兜底：
  // 以前只有 saveLocal 做了兜底，encodeShareUrl 直接 serialize(state) 就没有 pk
  // 字段 → 「切到参数方程再分享」接收方永远拿不到那几条曲线，而同一用户自己的
  // 本地存档却还在（两路不对称＝看着好好的，链接一分享就丢数据）
  let pkSrc = parked ?? (Array.isArray(state.parkedPlots)
    ? { plots: state.parkedPlots, kind: state.parkedKind ?? null }
    : null);
  // 单曲线坐标系（参数方程 / 3D 曲面）一次只画一条曲线：多余的曲线按写侧
  // 同一规则进暂存位（读侧同一规则 → 存档往返对称，§108 的锁依赖这一点）。
  // 正常流程走不到这个状态（添加/复制在这些坐标系下是关的，切换坐标系时会暂存），
  // 只可能是手改过的存档或分享链接 —— 读侧据此把多余的曲线收进暂存位。
  let plSrc = state.plots.slice(0, 12);
  if (SINGLE_PLOT_KINDS.has(state.kind) && plSrc.length > 1) {
    const extra = plSrc.slice(1);
    plSrc = plSrc.slice(0, 1);
    pkSrc = pkSrc && Array.isArray(pkSrc.plots) && pkSrc.plots.length
      ? { plots: pkSrc.plots.concat(extra), kind: pkSrc.kind ?? null }
      : { plots: extra, kind: state.kind };
  }
  const out = {
    v: state.version,
    th: state.theme,   // 只写 'light' | 'dark'；读侧把旧值 'auto' 清洗为默认深色
    k: state.kind,
    // 每条曲线：[文本, 文本2, 是否可见, 颜色槽位]
    // 颜色槽位是用户点色块设出来的，属于真实状态，必须一起存档/分享，
    // 否则刷新页面或打开分享链接后颜色就悄悄变回默认
    // 写侧与读侧同限 12（读侧 slice(0,12)）：添加按钮已在 UI 封顶，这里兜住历史脏数据
    // 文本写侧同截 4000（读侧规则）：只截读侧会「存得下 6000、刷新悄悄变 4000」
    pl: plSrc.map(plotEntry),
    pc: serializeParams(state.paramCfg),
    an: [state.anim.duration, state.anim.easing, state.anim.loop, state.anim.reverse ? 1 : 0],
    // 数值同夹 ±1e12、且不落活引用（序列化快照不该被后续拖动改写）
    v2: clampViewNums(state.view2d),
    v3: clampViewNums(state.view3d),
    // 样式同样要快照：state.style 是活对象，直接挂上去等于把「序列化结果」
    // 变成 state 的别名——此后任何一次拖线宽/切网格都会改写已经取出的快照，
    // 与上面「序列化快照不该被后续拖动改写」的自述相悖。
    st: { ...state.style },
  };
  // 「重置视图」的还原目标（预设自带的窗口）也得进存档/分享链接：
  // 否则刷新一次、或把链接发给别人之后「重置视图」就退回到通用出厂值 ——
  // 同一份内容，行为前后不一致。三项全空时不写这个键（分享链接长度敏感）
  const vb = baseSnapshot(state.viewBase);
  if (vb) out.vb = vb;
  // 切到参数方程/曲面时「暂存」的多余曲线：不进存档的话，刷新后再切回来就永久丢了
  if (pkSrc && Array.isArray(pkSrc.plots) && pkSrc.plots.length) {
    out.pk = pkSrc.plots.slice(0, 12).map(plotEntry);
    // 暂存曲线所属的坐标系：读侧要用它重新解析（当前坐标系下这些曲线的
    // 自变量/参数完全不同）。缺省（旧存档）时读侧回退当前坐标系。
    if (KIND_IDS.has(pkSrc.kind)) out.pkKind = pkSrc.kind;
  }
  return out;
}

// 只序列化参数的公开字段：_anchor 等运行时状态不进存档/分享链接
function serializeParams(paramCfg) {
  // null 原型：paramCfg 允许 __proto__ 作参数名，普通 {} 上 out['__proto__']=cfg
  // 会命中原型 setter——参数被静默吞掉，存档/分享链接里整个消失
  const out = Object.create(null);
  for (const [name, cfg] of Object.entries(paramCfg || {})) {
    out[name] = {
      // 值先对齐到滑块的步长网格再写出去：写侧与读侧（deserialize）同规则，
      // 存档往返才逐字段一致（§108 的对称性锁）。值本来就在网格上时是恒等变换。
      v: snapParamValue(cfg, cfg.v), min: cfg.min, max: cfg.max, step: cfg.step,
      animOn: cfg.animOn, phase: cfg.phase,
    };
  }
  return out;
}

// 布尔字段的清洗：只接受真正的布尔，其余回退默认
const STYLE_BOOLS = ['grid', 'minor', 'labels', 'legend', 'equalAspect'];
const V3_BOOLS = ['shade', 'wire', 'colorZ', 'autorotate'];

export function deserialize(raw) {
  const s = defaultState();
  try {
    if (!raw || typeof raw !== 'object') return s;
    // 版本迁移缝：来自未来版本的存档（字段结构未知）宁可回落默认状态，
    // 也不要半相半猜——写侧 version 一直为 1，这里只防「升级后旧版再打开」
    // 数字先行归一再比较：否则 v:'2'（手改/篡改存档）绕过守卫，按 v1 语义猜着解析
    if (raw.v !== undefined && !(Number(raw.v) <= 1)) return s;
    // 旧存档/分享链接里的 'auto'（跟随系统档）已移除：非法值与 'auto' 一律落默认深色
    if (raw.th === 'light' || raw.th === 'dark') s.theme = raw.th;
    if (KIND_IDS.has(raw.k)) s.kind = raw.k;
    if (Array.isArray(raw.pl)) {
      const plots = raw.pl
        // 只剔除结构非法/无任何信息的项（非数组、连可见位都没有的残缺项）；
        // 「用户清空了文本」的曲线（有 visible 位）原样保留——中间的空曲线若被过滤，
        // 后续曲线的位置和颜色槽位会整体前移，与「原样还原」的承诺不符
        .filter((p) => Array.isArray(p) && hasPlotInfo(p))
        .slice(0, 12) // 防御性上限，防止异常数据撑爆面板
        .map((p) => ({
          id: uid(),
          text: String(p[0] ?? '').slice(0, MAX_TEXT_LEN),
          text2: String(p[1] ?? '').slice(0, MAX_TEXT_LEN),
          // 写侧发的是 0/1；布尔 false 手改进来的话 `false !== 0` 会被判「可见」——两种假都要认
          visible: !(p[2] === 0 || p[2] === false || p[2] === null),
          // 颜色槽位（旧存档没有这一项时留空 → 用默认槽位）
          ...(Number.isInteger(p[3]) && p[3] >= 0 && p[3] < 64 ? { colorIdx: p[3] } : {}),
        }));
      if (plots.length) s.plots = plots;
    }
    // 暂存曲线（与 pl 同构；仅 localStorage 存档带这一项，分享链接不需要）
    if (Array.isArray(raw.pk)) {
      const pk = raw.pk
        // 与 pl 用同一条过滤规则：残缺项（既无可见位又无文本）两边都丢掉。
        // 以前 pk 只过滤「不是数组」，于是 pk:[[]] 这种坏数据能凭空复活一条
        // 空曲线——它还占掉 12 条里的一个名额，切回原坐标系时多出一行空公式。
        .filter((p) => Array.isArray(p) && hasPlotInfo(p))
        .slice(0, 12)
        .map((p) => ({
          id: uid(),
          text: String(p[0] ?? '').slice(0, MAX_TEXT_LEN),
          text2: String(p[1] ?? '').slice(0, MAX_TEXT_LEN),
          visible: !(p[2] === 0 || p[2] === false || p[2] === null),
          ...(Number.isInteger(p[3]) && p[3] >= 0 && p[3] < 64 ? { colorIdx: p[3] } : {}),
        }));
      if (pk.length) s.parkedPlots = pk;
    }
    // 暂存曲线所属的坐标系（写侧 pkKind）：只在合法坐标系 id 时采信
    if (KIND_IDS.has(raw.pkKind)) s.parkedKind = raw.pkKind;
    if (raw.pc && typeof raw.pc === 'object') {
      // 参数名直接进参数面板的 KaTeX（\mathit{…}）：篡改过的存档塞
      // `x}\ \text{…}` 就能在面板里排版出任意文字。解析器产生的名字
      // 只会是字母/下划线开头 + 字母数字下划线（math.js 允许希腊字母），
      // 按同一套判定过滤（paramNameOk：字符集 + 长度上限），其余键整条丢弃。
      // 保留名闸延伸到位：解析期拒绝 __proto__/constructor，存档读侧却放行
      // 建档——幽灵滑块白占 48 名额且永不参与求值（名单与 expr.js 同源）
      //
      // 顺序有讲究：先按名字过滤，再取前 48 个。反过来的话，一个塞了 48 个
      // 非法名的坏存档能把名额占满，把后面那个唯一合法的参数挤掉
      // （用户看到「参数没了」，而存档里明明写着）。
      // 常量名（pi / e / i / tau…）也要挡：解析期它们是常量、永远不是参数，
      // 存档里却有 —— 那是幽灵滑块（面板上多一根永不参与求值的滑块）。
      const entries = Object.entries(raw.pc)
        .filter(([name]) => paramNameOk(name) && !RESERVED_NAMES.has(name) && !CONST_NAMES.has(name))
        .slice(0, 48);
      for (const [name, cfg] of entries) {
        if (typeof cfg !== 'object' || cfg === null) continue;
        const c = { ...defaultParamCfg() };
        c.v = num(cfg.v, c.v);
        let mn = num(cfg.min, c.min), mx = num(cfg.max, c.max);
        if (!(mx > mn)) { mn = c.min; mx = c.max; }           // min>=max 的存档不可信，整组回退
        c.min = mn; c.max = mx;
        c.v = Math.min(mx, Math.max(mn, c.v));
        c.step = num(cfg.step, c.step, { min: 1e-6, max: 10 });
        // 值必须落在滑块的步长网格上：存档/分享链接里的值可以不在网格上
        // （手填的 0.355 + step 0.02），而滑块会把位置吸附到网格 —— 刷新后
        // 滑块显示 0.36、数值框显示 0.355、真实取值 0.355，「碰一下滑块」
        // 就把值改了。读侧对齐一次，三者恒等（§132）。
        c.v = snapParamValue(c, c.v);
        c.animOn = bool(cfg.animOn);
        c.phase = num(cfg.phase, 0, { min: 0, max: 0.99 });
        // 不截名字长度（写侧建档不截）：截了会让「长名参数」刷新后裂成新旧
        // 两个参数（旧值丢失、多一根永不被用的滑块）。长度闸在解析期与这里
        // 同一处（paramNameOk），超长名字在解析期就被明确拒绝，不会出现
        // 「解析放行 → 存档丢名」。
        //
        // 参数名兼容：unicode γ 现在归一成 ASCII 名 gamma（与 \gamma 同名），
        // 而基线版本存档里的参数名就是「γ」——不并过去的话老草稿 / 老分享链接
        // 刷新后 γ 会变成孤儿（公式重新解析出 gamma，旧值的滑块消失）。
        //
        // 并名冲突：老存档里 γ 与 gamma 可能是两个不同的参数（那时 gamma 被
        // 当函数），现在两者都归到 gamma —— 直接覆盖就是「值张冠李戴」，
        // 而且留下哪一个取决于 JSON 的键序，用户无从预期。规矩定死：
        // 本名（gamma）优先，老写法（γ）只在没有本名时补位。
        const canonical = String(name) === 'γ' ? 'gamma' : String(name);
        if (canonical !== String(name) && s.paramCfg[canonical]) continue;  // 本名已占位：老写法让位
        s.paramCfg[canonical] = c;
      }
    }
    if (Array.isArray(raw.an)) {
      const [d, e, l, r] = raw.an;
      const dd = num(d, NaN, { min: 0.5, max: 60 });
      if (Number.isFinite(dd)) s.anim.duration = dd;
      if (EASING_IDS.includes(e)) s.anim.easing = e;
      if (l === 'loop' || l === 'pingpong') s.anim.loop = l;
      // 倒放位是后加的第 4 项：旧存档只有 3 项 → 保持默认「正放」，不误读
      if (r === 1 || r === true) s.anim.reverse = true;
    }
    // 还原目标（存档/分享链接里的 vb）：字段逐个校验，非法项直接不收
    if (raw.vb && typeof raw.vb === 'object') {
      s.viewBase = {
        v2: pickBase(raw.vb.v2, BASE_KEYS_2D),
        v3: pickBase(raw.vb.v3, BASE_KEYS_3D),
        t: pickBaseT(raw.vb.t),
      };
    }
    if (raw.v2 && typeof raw.v2 === 'object') {
      const [x0, x1] = span([raw.v2.xMin, raw.v2.xMax], s.view2d.xMin, s.view2d.xMax);
      const [y0, y1] = span([raw.v2.yMin, raw.v2.yMax], s.view2d.yMin, s.view2d.yMax);
      const [t0, t1] = span([raw.v2.tMin, raw.v2.tMax], s.view2d.tMin, s.view2d.tMax);
      Object.assign(s.view2d, { xMin: x0, xMax: x1, yMin: y0, yMax: y1, tMin: t0, tMax: t1 });
      // 缺字段时保留默认值（默认是自动适配），不要一律当成 false
      s.view2d.autoY = raw.v2.autoY === undefined ? s.view2d.autoY : bool(raw.v2.autoY);
    }
    if (raw.v3 && typeof raw.v3 === 'object') {
      const [x0, x1] = span([raw.v3.xMin, raw.v3.xMax], s.view3d.xMin, s.view3d.xMax);
      const [y0, y1] = span([raw.v3.yMin, raw.v3.yMax], s.view3d.yMin, s.view3d.yMax);
      Object.assign(s.view3d, {
        xMin: x0, xMax: x1, yMin: y0, yMax: y1,
        res: num(raw.v3.res, s.view3d.res, { min: 8, max: 90 }),
        yaw: num(raw.v3.yaw, s.view3d.yaw, { min: -1e4, max: 1e4 }),
        pitch: num(raw.v3.pitch, s.view3d.pitch, { min: -1.45, max: 1.45 }),
        zoom: num(raw.v3.zoom, s.view3d.zoom, { min: 0.2, max: 6 }),
        zRatio: num(raw.v3.zRatio, s.view3d.zRatio, { min: 0.2, max: 3 }),
      });
      for (const key of ['zMin', 'zMax']) {
        const val = raw.v3[key];
        // 与 num() 同量级闸门（±1e12）：其它所有范围字段都夹，z 不能漏——
        // 1e20 的 zMin 当场生效、刷新却被别处夹掉的话，「设的」和「看到的」就分家
        if (val === null || val === undefined) { s.view3d[key] = null; continue; }
        const zn = parseFloat(val);
        s.view3d[key] = Number.isFinite(zn) && Math.abs(zn) <= 1e12 ? zn : null;
      }
      // 整组有序性：zMin ≥ zMax 的反转对（2D 四元组有 span() 闸，z 这里曾漏）
      // 会被原样建档——渲染端有 zMax>zMin 守卫退回自适应窗口，但 z 输入框
      // 显示的是反转对：画面用自适应、「设的」与「看到的」分家。反转即双侧
      // 作废回「自动」，与 UI 输入路径（panels.js 的 zMin<zMax 守卫）同语义。
      if (s.view3d.zMin != null && s.view3d.zMax != null && s.view3d.zMin >= s.view3d.zMax) {
        s.view3d.zMin = null;
        s.view3d.zMax = null;
      }
      for (const key of V3_BOOLS) s.view3d[key] = raw.v3[key] === undefined ? s.view3d[key] : bool(raw.v3[key]);
    }
    if (raw.st && typeof raw.st === 'object') {
      s.style.lineWidth = num(raw.st.lineWidth, s.style.lineWidth, { min: 1, max: 6 });
      if (TRACE_MODES.has(raw.st.trace)) s.style.trace = raw.st.trace;
      for (const key of STYLE_BOOLS) s.style[key] = raw.st[key] === undefined ? s.style[key] : bool(raw.st[key]);
    }
  } catch { return defaultState(); }
  // 单曲线坐标系（参数方程 / 3D 曲面）一次只画一条曲线。
  // 写侧靠 setKind 把多余的曲线暂存（parkedPlots + parkedKind）；读侧此前
  // 把它们原样留在 plots 里 —— 参数方程下画布会多画一条（面板也跟着多一行，
  // 与「此类型只显示第一条」的承诺不符），3D 曲面下更糟：render3d 只画第一条，
  // 多出来的那条彻底隐形，却把它的参数留成了面板上的幽灵滑块。
  // 正常流程走不到这个状态（添加/复制按钮在这些坐标系下是关的，切换坐标系时
  // 多余曲线会被暂存），所以只可能是手改过的存档或分享链接 —— 读侧按写侧
  // 同一规则收口：不丢数据（暂存起来，切回直角/极坐标自动恢复）。
  if (SINGLE_PLOT_KINDS.has(s.kind) && s.plots.length > 1) {
    const extra = s.plots.slice(1);
    s.plots = s.plots.slice(0, 1);
    if (!s.parkedPlots?.length) {
      // 暂存曲线记着自己的坐标系（写侧 setKind 的规矩）：
      // 切回直角/极坐标时按原坐标系还原，而不是按当前坐标系重解析
      s.parkedPlots = extra;
      s.parkedKind = s.kind;
    } else {
      // 存档里已经有一组暂存曲线（正常存档该有的样子：切到参数方程时收起的
      // 直角坐标曲线）：那组保留自己的坐标系，多出来的这几条并进去 ——
      // 暂存位只有一组，切回时统一按那一组的坐标系还原
      s.parkedPlots = s.parkedPlots.concat(extra).slice(0, 12);
    }
  }
  return s;
}

// 「这是不是一个本项目的状态载荷」：分享链接/存档被截断或篡改后，
// JSON.parse 可能得到 null / {} / [] 这种「解析成功但什么都不是」的东西。
// deserialize 对它们一律回退默认状态 —— 那是给「存档里本来就是空的」用的，
// 但分享链接那边就分不清了：decodeShareUrl 返回一个「合法的对象」→
// 上层以为链接有效 → 用户自己的本地草稿被静默忽略（页面显示空白应用，
// 之后随便改一下就把草稿覆盖掉），而且不提示「链接已损坏」。
// 所以另开一个入口：认不出载荷就返回 null，让调用方走「损坏」那条路。
const STATE_FIELDS = ['v', 'th', 'k', 'pl', 'pc', 'an', 'v2', 'v3', 'st', 'pk', 'pkKind'];
export function deserializeOrNull(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!STATE_FIELDS.some((f) => raw[f] !== undefined)) return null;
  // 版本守卫与 deserialize 同规：未来版本的存档「不是本项目能认的载荷」，
  // 与其半相半猜地回落默认，不如当成损坏（调用方会提示 + 回落本地草稿）
  if (raw.v !== undefined && !(Number(raw.v) <= 1)) return null;
  return deserialize(raw);
}

// 与 expr.js 的 MAX_LEN 对齐：公式能画到 4000 字，存档就不该在 500 字处截断
// （否则刷新页面后公式被悄悄剪短，图形也跟着变了）
const MAX_TEXT_LEN = 4000;
const STORAGE_KEY = 'formula-animation-lab:state:v1';
// 项目改名前用的 key：老用户的草稿还在这里。读侧碰到新 key 为空时顺手搬一次，
// 搬完删掉旧 key（写失败就留着，下次启动还能搬）。
const LEGACY_STORAGE_KEY = 'formula-animate:state:v1';

// parked 参数曾是「只被调用方传、被签名吞掉」的死参：serialize 只认第二参数，
// 于是 pk 字段从未进过 localStorage——「切类型暂存的曲线刷新后还在」整体失效。
// 现在两路都认：显式传入优先，否则读 state.parkedPlots（main.js 两处都在维护）
export function saveLocal(state, parked = null) {
  // 兜底分支也要带上坐标系：暂存曲线是用「切走之前」那套规则写的，
  // 只存曲线不存坐标系的话，读侧会按当前坐标系重新解析（参数集整个不同）。
  const pk = parked?.plots?.length
    ? parked
    : (state.parkedPlots?.length
      ? { plots: state.parkedPlots, kind: state.parkedKind ?? null }
      : null);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(state, pk)));
    return true;
  } catch { return false; /* 配额或隐私模式——调用方据此提示用户 */ }
}

export function loadLocal() {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // 改名迁移：新 key 空但旧 key 有值 → 把旧草稿搬到新 key 再读
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        try {
          localStorage.setItem(STORAGE_KEY, legacy);
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch { /* 配额/隐私模式：仍按旧值读 */ }
        raw = legacy;
      }
    }
    return raw ? deserializeOrNull(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function encodeShareUrl(state, parked = null) {
  // 暂存曲线（切坐标系时收起的那些）必须一起分享出去：serialize 支持第二参数，
  // 但这里以前不传 —— 于是「切到参数方程再分享」的接收方永远拿不到那几条曲线，
  // 而同一用户自己的本地存档却还在（两路不对称＝看着好好的，链接一分享就丢数据）
  const json = JSON.stringify(serialize(state, parked));
  const b64 = btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // 保留 location.search：share() 会把它 replaceState 进地址栏，丢了就抹掉部署路径上的 query
  //
  // file:// 下 location.origin 是字符串 "null"（不是空串）—— 直接拼会得到
  // 「null/C:/path/index.html#s=…」，那不是 URL，接收方打不开。
  // 那种情况下退回 href 里的协议+路径部分（本地文件仍是可打开的 file:// 链接）。
  const origin = location.origin && location.origin !== 'null' ? location.origin : null;
  const base = origin
    ? `${origin}${location.pathname}${location.search}`
    : location.href.split('#')[0].split('?')[0];
  return `${base}#s=${b64}`;
}

// 分享链接的长度提醒阈值：微信/Slack/邮件客户端对 URL 长度各有上限
// （常见在 2000 字符附近就开始截断），被截断的链接在对方那边会直接变成
// 「链接已损坏」，看起来像是分享功能坏了，而不是链接太长。
// 不拦（长链接在浏览器地址栏、压缩器里照样能用），但要提醒一句。
export const SHARE_URL_WARN_LEN = 2000;

export function shareUrlWarning(url) {
  const n = typeof url === 'string' ? url.length : 0;
  if (n <= SHARE_URL_WARN_LEN) return null;
  return `链接有 ${n} 个字符，部分聊天软件会截断长链接 —— 对方打开可能提示「链接已损坏」。`
    + '可以减少曲线条数、或只分享其中几条再分享。';
}

export function decodeShareUrl() {
  const m = /^#s=([A-Za-z0-9\-_]+)$/.exec(location.hash || '');
  if (!m) return null;
  try {
    let b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const json = decodeURIComponent(escape(atob(b64)));
    return deserializeOrNull(JSON.parse(json));
  } catch { return null; }
}

// 「看起来是分享链接、但解码不出去」时的提示文案。
// 除载荷本身损坏外还有一个常见原因：聊天软件/二维码会把跳转参数追加到 URL
// 尾巴上（#s=…&from=group 之类），而载荷 hash 必须是整段 #s=<base64url>。
// 此时链接内容其实是完好的 —— 把这条写出来，用户才知道去哪里复制干净的链接，
// 而不是以为「分享功能坏了」或「公式有问题」。
export function badShareMessage() {
  if (!/^#s=/.test(location.hash || '')) return null;
  const m = /^#s=([A-Za-z0-9\-_]+)&/.exec(location.hash || '');
  if (m) {
    return '分享链接后带有追加的内容（如 &from=…），无法直接还原 —— 请把链接里 #s= 之后、'
      + '第一个 & 之前的部分保留，删掉 & 起的尾巴后再试';
  }
  return '分享链接已损坏或被截断，未能还原';
}
