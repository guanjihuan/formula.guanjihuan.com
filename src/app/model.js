// 表达式编译缓存与参数集合同步
import { parseFormula, runtime } from '../lib/expr.js';
import { defaultParamCfg } from './state.js';
import { selectKth } from '../render/util.js';

const cache = new Map();
const CACHE_MAX = 300;

// 合法坐标系 id（与 state.js 的 KIND_IDS 同名单）：
// 暂存曲线所属的坐标系只能从这里取，别的值一律按当前坐标系处理
const PARKED_KINDS = new Set(['cartesian', 'polar', 'parametric', 'surface']);

export function parseCached(text, kind, role = '') {
  // role 进缓存键：参数方程的 x(t)/y(t) 两框角色不同，同样的文本在两个框里
  // 判据不同（谁是谁），共用一个缓存条目会把「填反了」的报错吞掉
  const key = `${kind}|${role}|${text}`;
  let r = cache.get(key);
  if (r !== undefined) {
    // 命中即续期（delete + set = 移到插入序末尾）：视图判定每次要按 4 个坐标系
    // 解析同一条公式，FIFO 不续期的话，连续打字几轮后当前公式的键会被判定
    // 产生的新键从头部挤掉 → 主路径 recompile 全量重解析（12 条长公式 ~30ms/次）。
    // LRU 化的代价是命中路径多两次 Map 操作（微秒级），值得。
    cache.delete(key);
    cache.set(key, r);
    return r;
  }
  r = parseFormula(text, { mode: 'auto', kind, role });
  if (cache.size >= CACHE_MAX) {
    // 淘汰最久未用的（插入序头部；命中会续期，头部就是最久没碰的）
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(key, r);
  return r;
}

// 一条曲线的文本可以写成两行（参数方程：第一行 x(t)、第二行 y(t)）。
// 拆行只认「非空行」：长 LaTeX 公式在输入框里换行排版时，空行不该算一式。
export function splitLines(text) {
  return String(text ?? '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length);
}
// 反过来：只画一式的坐标系（直角 / 极坐标 / 曲面）把换行折成空格 ——
// 一条式子里换行只是排版，不是两条式子。
export function mergeLines(text) {
  return String(text ?? '').replace(/\s*\r?\n\s*/g, ' ');
}

// 自由符号（不含函数名）：判定「这条公式用到了哪些变量」的唯一依据。
// 函数名（sin / cos …）在 AST 里也是 SymbolNode，但它们不是变量 ——
// 把 sin 当成「用到了 s、i、n」会让视图判定完全失准。
export function freeSymbols(result) {
  const out = new Set();
  const ast = result?.ast;
  if (!ast || typeof ast.traverse !== 'function') return out;
  ast.traverse((node, path, parent) => {
    if (!node || node.type !== 'SymbolNode') return;
    if (parent && parent.type === 'FunctionNode' && parent.fn === node) return;
    out.add(node.name);
  });
  return out;
}

// 参数方程的两式（统一输入框：第一行 x(t)、第二行 y(t)；
// 老结构/存档里是 text、text2 分开存）。
// 编译、图例标签、悬停读数都从这里取 —— 三处各写一遍「哪一行是哪一式」
// 必然会漂（两行写在 text 里时，图例会只显示第一式，还多一个逗号）。
export function paramExprs(plot) {
  let text = plot?.text || '';
  let text2 = plot?.text2 || '';
  const lines = splitLines(text);
  if (lines.length >= 2) {
    text = lines[0];
    // 第三行起折回 y 式（用户可能给 y(t) 换行排版），换行符本身也归一成空格
    text2 = mergeLines(lines.slice(1).join('\n'));
  }
  return [text, text2];
}

export function compilePlot(plot, kind) {
  const results = [];
  const mk = (text, role = '') => parseCached(text || '', kind, role);
  // 曲线文本可能缺失（存档/分享链接里的残缺条目）：统一兜成空串，
  // 否则 plot.text.trim() 直接抛 TypeError，整次重编译被打断
  let text = plot.text || '';
  let text2 = plot.text2 || '';
  if (kind === 'parametric') {
    // 统一输入框：两行式（第一行 x(t)、第二行 y(t)）直接写在同一个框里。
    // text2 里还有内容时说明是老结构（x、y 分列两栏），文本里已经写成两行时
    // 以文本为准 —— 用户刚敲的两行是最新的意图。
    [text, text2] = paramExprs(plot);
    // y 式里的换行只是排版（用户可能写了三行），折成空格再解析
    text2 = mergeLines(text2);
    // 两个框各有角色：x 框里的 y(t)=… / y 框里的 x(t)=… 是「填反了」，
    // 静默剥掉左端会画出镜像的曲线 —— 解析时按角色把住（见 expr.js 的 roleError）
    const rx = mk(text, 'x');
    const ry = mk(text2, 'y');
    results.push({ role: 'x', ...rx }, { role: 'y', ...ry });
    const hasX = !!text.trim(), hasY = !!text2.trim();
    let err = rx.error || ry.error;
    if (!err && hasX !== hasY) err = { msg: '参数方程需要同时填写 x(t) 与 y(t) 两式' };
    return { plot, kind, results, ok: rx.ok && ry.ok && hasX && hasY, error: err };
  }
  const flat = mergeLines(text);
  const r = mk(flat);
  // 两行式（第一行 x(t)、第二行 y(t)）在单式坐标系里折起来多半解析不过：
  // 与其甩一句「表达式意外结束」，不如说清这是两式写法、该切到哪个视图。
  // 只有「按参数方程解析两行都成立」时才这么说 —— 长 LaTeX 公式换行排版
  // 折起来照样能解析，不会被误判成两式。
  let error = text.trim() ? r.error : null;
  if (!r.ok) {
    const lines = splitLines(text);
    if (lines.length >= 2) {
      const px = parseCached(lines[0], 'parametric', 'x');
      const py = parseCached(lines.slice(1).join('\n'), 'parametric', 'y');
      if (px.ok && py.ok) {
        error = { msg: '这两行是两式写法：请切到「参数方程」视图（第一行 x(t)、第二行 y(t)）' };
      }
    }
  }
  return { plot, kind, results: [r], ok: r.ok && text.trim().length > 0, error };
}

export function compileAll(state) {
  return state.plots.map((p) => compilePlot(p, state.kind));
}

// 检测全部参数并与 paramCfg 同步。
// 关键约束：syncParams 永远只「新增」参数，不删除 —— 打字过程中公式会经历
// 各种中间状态（“A si”），若以中间状态为准清理旧参数，用户调好的滑块
// 范围/值会在每次按键时被重置。删除由调用方显式传入 prune=true 触发
// （清空全部、载入预设、删除曲线这类「结构变化」事件）。
export function syncParams(state, prune = false, compiled = null) {
  // compiled 可以由调用方传入已算好的结果：main.js 的 recompile 紧接着就要用
  // compileAll 的输出去渲染，再算一遍等于把每条曲线的解析结果对象复制一份
  // （每次击键 debounce 都会走这条路）。这里默认自己算，保持独立调用可用。
  compiled = compiled || compileAll(state);
  const detected = new Set();
  for (const c of compiled) {
    for (const r of c.results) {
      if (r.ok && r.params) for (const p of r.params) detected.add(p);
    }
  }
  // 暂存曲线(parked)是「切类型收起」而非删除：prune 时把它们用到的参数一并视作
  // detected，否则切走再切回，parked 曲线的滑块值/范围全被重置回默认。
  // 必须按「暂存曲线自己的坐标系」重新解析：暂存曲线是用切走之前的那套规则写的，
  // 用当前坐标系解析会得到完全不同的参数集——直角坐标的 t（真参数）会消失，
  // 当前坐标系的 x（自变量）会变成幽灵参数，用户调好的滑块值被连带删掉。
  if (prune && Array.isArray(state.parkedPlots)) {
    const pkKind = PARKED_KINDS.has(state.parkedKind) ? state.parkedKind : state.kind;
    for (const p of state.parkedPlots) {
      const c = compilePlot({ ...p, visible: true }, pkKind);
      for (const r of c.results) if (r.ok && r.params) for (const n of r.params) detected.add(n);
    }
  }
  // 先剪枝、再建档（§137）：
  // 48 个名额必须在剪完之后数。先数后剪的话，一个刚被检测到的新参数会被
  // 「剪枝前的 48 个旧参数」挡在门外——而剪枝紧接着就把那些不再使用的旧参数
  // 删掉，空出了名额，那个新参数却永远建不上档：面板里没有滑块，
  // 取值缺失 → 曲线整条 NaN（画不出来），要等下一次不剪枝的同步才自愈。
  if (prune) {
    for (const name of Object.keys(state.paramCfg)) {
      if (!detected.has(name)) delete state.paramCfg[name];
    }
  }
  // 参数数量上限（与 deserialize 的 pc 读取上限 48 对齐）：写侧曾经无限增长，
  // 塞满参数名的公式「保存得下、重读静默丢参数」。超限后多出的参数不再建档，
  // 由 main.js 在重编译时察觉「用到却无配置」并给节流提示
  for (const name of detected) {
    if (!state.paramCfg[name]) {
      if (Object.keys(state.paramCfg).length >= 48) continue;
      state.paramCfg[name] = { ...defaultParamCfg() };
    }
  }
  return [...detected].sort();
}

// 「当前画面上看得见的曲线」用到的参数名。
// 与 syncParams 返回的 detected 不同：detected 是「文档里出现过的参数」
// （含被隐藏的曲线、暂存的曲线——它们要留档，切回来时滑块值不能丢），
// 而这里只算真正画在屏幕上的曲线用到的参数。
//
// 为什么要分开：动画必须作用在看得见的曲线上。若把隐藏/暂存曲线的参数
// 也算「在用」，播放时会挑中一个屏幕上看不见的参数 → 时间轴在走、画面
// 纹丝不动，而且没有任何提示（这正是 play() 里要防的静默无效状态）。
export function visibleParamNames(compiled) {
  const s = new Set();
  for (const c of compiled || []) {
    if (!c || !c.ok || !c.plot || !c.plot.visible) continue;
    for (const r of c.results || []) {
      if (r && r.ok && r.params) for (const p of r.params) s.add(p);
    }
  }
  return s;
}


// 自动适配视图范围（基于当前参数值采样；直角坐标只调 y，极坐标/参数调 x 与 y）
// 采样区间始终取 state.view2d 里的「用户请求的窗口」，
// 不能用等比例轴撑大后的窗口来采样：撑大 → 曲线更高 → y 更大 → 窗口再撑大，
// 对 x² 这类无界曲线会形成正反馈，视图范围一轮轮爆掉。
//
// 窗口必须真的包住曲线：
// ① 窄特征（σ 很小的钟形曲线）只占采样点的百分之一二，纯分位数定界会把
//    峰顶直接削平——用户看到的是一条顶端被切掉的曲线，形状完全错了；
// ② 但渐近线（tan、1/x）的极点值是采样网格的产物（网格正好落在极点上时
//    能到 1e16），不能让它把窗口撑爆。
// 于是「核心区间（1%~99% 分位）+ 核心之外的样本逐一判定」：
// 核心外的样本若不是极点就纳入窗口（窄特征因此被完整框住），
// 是极点则剔除（窗口不会被 1e16 撑爆）。
// 极点判据：
//   • 两侧邻样本反号 —— 曲线从一侧冲到 ±∞ 后从另一侧折回（tan / 1/x / cot）。
//     有界的窄峰两侧同号、量级相当 → 判据不成立 → 一定被纳入窗口。
//   • 采样区间的端点样本只有一侧邻居，判不了反号，退而按「孤立尖峰」判：
//     比唯一的邻居大一个数量级 → 是极点采样值（窗口恰好卡在极点上时才会发生）。
//
// 逐条曲线单独定界再取并集：把多条曲线混在一个分位数里算，量级悬殊时
// 小的那条会被大的那条挤没（尖峰正好是最容易「挤没」的那种）。
const POLE_K = 4;      // 端点孤立尖峰判据：|y| > POLE_K × 相邻样本
const POLE_EPS = 1e-6; // 邻样本「小到可以忽略」的相对阈值

// 视图范围上限：与面板输入（ui/panels.js 的 PARAM_LIMIT）、存档/分享链接的
// 写侧清洗（state.js 的 clampViewNums）、画布端点界（canvas.js 的 VIEW_LIM）同界。
const VIEW_LIMIT = 1e12;

// autoFit 必须自己夹：参数值可达 ±1e12、x 也可达 ±1e12，
// A*x 这种式子拟合出的窗口能到 1e24 ——
// ① 存档/分享链接在写侧被夹回 ±1e12，「屏幕上看到的范围」与「刷新后看到的」不一致
//    （README 承诺保存值与所见值永远一致）；
// ② 1e24 量级下 double 的分辨率是 1e8，曲线细节在投影里全被抹平。
function clampViewRange(lo, hi) {
  let a = Math.min(lo, hi), b = Math.max(lo, hi);
  a = Math.min(VIEW_LIMIT, Math.max(-VIEW_LIMIT, a));
  b = Math.min(VIEW_LIMIT, Math.max(-VIEW_LIMIT, b));
  if (!(b - a > 1e-9)) {
    // 夹完退化成一点（比如真实范围整体在 +1e12 之上）：撑开一个最小的可视图
    if (b >= VIEW_LIMIT) a = b - 1;
    else if (a <= -VIEW_LIMIT) b = a + 1;
    else { a -= 0.5; b += 0.5; }
  }
  return [a, b];
}

// arr：按采样顺序排列的有限值（顺序用于判极点，不能先排序）。
// 抽成模块级：autoFit（401 点先验采样）与 refineFitFromFrame（渲染网格的
// 逐点修正）共用同一套定界规则 —— 两边规则一旦分岔，窗口就会来回跳。
export function fitRange(arr) {
  if (arr.length < 8) return null;
  // 只取两个分位，没必要整个排序：选出来的值与排完序取下标完全一致
  const work = arr.slice();
  const k01 = Math.round(0.01 * (work.length - 1));
  const k99 = Math.round(0.99 * (work.length - 1));
  const q99 = selectKth(work, k99);
  const q01 = selectKth(work, k01);
  let lo = q01, hi = q99;
  // 小到可以忽略的邻样本（≈0）：判尖峰时不能拿 0 当分母，否则任何非零样本
  // 都会被误判成极点（零交叉附近的普通样本就是这么被冤枉的）
  const negligible = Math.max(Math.abs(q01), Math.abs(q99)) * POLE_EPS;
  const isPole = (i) => {
    const v = arr[i];
    const p = i > 0 ? arr[i - 1] : undefined;
    const n = i + 1 < arr.length ? arr[i + 1] : undefined;
    if (p === undefined || n === undefined) {
      // 端点样本：只有一侧邻居，只能按孤立尖峰判
      const nb = p !== undefined ? Math.abs(p) : (n !== undefined ? Math.abs(n) : 0);
      return nb > negligible && Math.abs(v) > POLE_K * nb;
    }
    // 两侧反号 → 曲线穿过无穷远
    return p * n < 0;
  };
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] >= q01 && arr[i] <= q99) continue; // 核心区间内，无需判定
    if (isPole(i)) continue;                      // 极点样本不参与定界
    if (arr[i] < lo) lo = arr[i];
    if (arr[i] > hi) hi = arr[i];
  }
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

// 一组采样值是不是「整条曲线一个值」（水平参考线、常量函数）。
// 返回那个值，不是常量就返回 null。
// 判据与 fitRange 的退化判据同款（跨度 < 1e-9）：fitRange 对这种曲线会
// 退化撑成 ±1（0.5 → [-0.66, 1.66]），拿它去定窗口会把同屏的正经曲线
// 压成一条细线 —— nernst 预设（E + 0.03·log x 与常量线 E 并排）里，
// 真正的曲线只占画面高度的 7.7%。常量曲线只该贡献「那个值」。
export function constantOf(arr) {
  if (!arr || !arr.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const v of arr) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (!(hi - lo < 1e-9)) return null;
  return (lo + hi) / 2;
}

// 一条曲线在渲染网格上的定界（纯计算，不改状态）。
// kind='cartesian' 时只收 y（x 是采样域，与定界无关）；其余坐标系 x/y 成对收录
// （与 autoFit 同一口径：单边收录会拼出「不存在的点」的窗口）。
function curveFitRange(pts, kind) {
  if (!pts || !pts.length) return null;
  const cxs = [], cys = [];
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (kind === 'cartesian') {
      // y 为 NaN 的样点（断线）不收录；x 有限性由采样器保证，仍防御一下
      if (Number.isFinite(y)) cys.push(y);
    } else if (Number.isFinite(x) && Number.isFinite(y)) {
      cxs.push(x); cys.push(y);
    }
  }
  // 常量曲线（水平参考线）不贡献窗口，只贡献那个值 —— 见 constantOf 的说明
  const cy = constantOf(cys);
  const cx = kind === 'cartesian' ? null : constantOf(cxs);
  const ry = cy == null ? fitRange(cys) : null;
  const rx = (kind === 'cartesian' || cx != null) ? null : fitRange(cxs);
  if (!ry && !rx && cy == null && cx == null) return null;
  return { y: ry, x: rx, cy, cx };
}

// 整帧（渲染网格）的定界：各条曲线分别定界再取并集（与 autoFit 同策略，
// 量级悬殊的几条曲线混在一个分位数里会把小的挤没）。
//
// 用途：窄峰（宽度远小于采样步长）只有密一倍的渲染网格看得见，
// autoFit 的 401 点先验网格会整个漏掉它。这个范围有两个去处：
//   ① refineFitFromFrame：渲染后把窗口撑开（当场修正）；
//   ② autoFit 的「地板」参数：下一帧的先验定界不得把撑开的窗口缩回去 ——
//      少了这一项，窄峰每帧被裁一次、再被撑开一次（每帧多画一帧，
//      窗口值在两个值之间来回抖，§139 的修正等于没生效）。
//
// 定界要把每条曲线的 700~2400 个样点排序一遍，播放时每帧都跑 ——
// 所以 refineFitFromFrame 算完顺手把结果记在模块级（lastFrameFit），
// 调用方直接取，不必为了「地板」再算一遍（两遍就是双倍帧时）。
let frameFitMemo = null;

// 最近一次 refineFitFromFrame 算出的渲染网格定界（没有则为 null）
export function lastFrameFit() { return frameFitMemo; }
// 公式换了 / 坐标系换了 → 上一帧的定界属于别的曲线，作废
export function clearFrameFit() { frameFitMemo = null; }

export function frameFitRange(frame) {
  if (!frame || frame.kind === 'surface' || frame.degenerate) return null;
  const curves = frame.curves;
  if (!curves || !curves.length) return null;
  const kind = frame.kind || 'cartesian';
  let yLo = Infinity, yHi = -Infinity, xLo = Infinity, xHi = -Infinity;
  let anyY = false, anyX = false;
  for (const c of curves) {
    const r = curveFitRange(c?.pts, kind);
    if (!r) continue;
    if (r.y) { yLo = Math.min(yLo, r.y[0]); yHi = Math.max(yHi, r.y[1]); anyY = true; }
    if (r.x) { xLo = Math.min(xLo, r.x[0]); xHi = Math.max(xHi, r.x[1]); anyX = true; }
  }
  if (!anyY && !anyX) return null;
  return {
    yMin: anyY ? yLo : null, yMax: anyY ? yHi : null,
    xMin: anyX ? xLo : null, xMax: anyX ? xHi : null,
  };
}

export function autoFit(state, compiled, values, floor = null) {
  const v2 = state.view2d;
  const rt = runtime();
  const N = 400;
  let yLo = Infinity, yHi = -Infinity, xLo = Infinity, xHi = -Infinity;
  let anyY = false, anyX = false;
  // 直角坐标下 autoY 是「y 窗口归谁管」的开关：关掉时 y 窗口是用户自己的，
  // autoFit 不得改写（曾经 resetView/setKind 直角坐标分支无条件调这里，
  // tan-half 这类 autoY=false 的预设按一下「重置视图」，y=±4.6 被重算成 ±76）。
  // 极坐标/参数方程不看它：那里 x/y 窗口都是本函数的输出（按 t 采样定界），
  // 没有这条线可划。非直角坐标下 anyX/anyY 分开记录，autoY 仍单独管 y。
  const yAdjustable = !(state.kind === 'cartesian' && v2.autoY === false);
  // 直角坐标 + autoY 关闭：y 不改写、x 是采样域不参与定界 → 本函数无事可做，
  // 直接返回 false（拖画布改窗口的每帧回调里白跑 400 点采样纯属浪费）
  if (state.kind === 'cartesian' && !yAdjustable) return false;
  // 求值作用域与采样数组复用：autoFit 在播放时每帧都要跑一遍
  // （每条曲线 401 点），每次都新建一遍作用域对象与两个数组纯属浪费 ——
  // 参数值对所有曲线是同一份，只有 x/t 逐点变。
  const scope = { ...values };
  const xsBuf = [], ysBuf = [];
  const constYs = [], constXs = [];   // 常量曲线（水平参考线）的值
  for (const c of compiled) {
    if (!c.ok || !c.plot.visible) continue;
    // 极坐标/参数方程的 x 也要参与定界（直角坐标的 x 是采样域，与定界无关）。
    // 此前只声明了 ys：极坐标/参数方程分支往 xs 里 push 时抛 ReferenceError，
    // 被调用方的 try（或 none）吞掉与否取决于路径——切到极坐标/参数方程后
    // 自动适配整段作废，x 窗口停留在上一个坐标系的范围上。
    const xs = xsBuf, ys = ysBuf;
    xs.length = 0; ys.length = 0;
    if (state.kind === 'cartesian') {
      const fn = c.results[0].fn;
      for (let i = 0; i <= N; i++) {
        scope.x = v2.xMin + (v2.xMax - v2.xMin) * (i / N);
        const y = safe(fn, scope, rt);
        if (Number.isFinite(y)) ys.push(y);
      }
    } else if (state.kind === 'polar') {
      const fn = c.results[0].fn;
      for (let i = 0; i <= N; i++) {
        const tt = v2.tMin + (v2.tMax - v2.tMin) * (i / N);
        scope.t = tt;
        const r = safe(fn, scope, rt);
        if (Number.isFinite(r)) { xs.push(r * Math.cos(tt)); ys.push(r * Math.sin(tt)); }
      }
    } else if (state.kind === 'parametric') {
      const fx = c.results[0].fn, fy = c.results[1].fn;
      for (let i = 0; i <= N; i++) {
        const tt = v2.tMin + (v2.tMax - v2.tMin) * (i / N);
        scope.t = tt;
        const x = safe(fx, scope, rt), y = safe(fy, scope, rt);
        // 与极坐标分支一致：x/y 成对收录。单边收录会让窗口由两条曲线
        // 各自的有效点拼出（x 来自 A 段、y 来自 B 段），拼出不存在的点
        if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); }
      }
    }
    // 常量曲线（水平参考线）单独收着，不参与定界 —— 见 constantOf 的说明
    const cy = yAdjustable ? constantOf(ys) : null;
    const cx = state.kind !== 'cartesian' ? constantOf(xs) : null;
    if (cy != null) constYs.push(cy); else {
      const ry = fitRange(ys);
      if (ry && yAdjustable) { yLo = Math.min(yLo, ry[0]); yHi = Math.max(yHi, ry[1]); anyY = true; }
    }
    if (state.kind !== 'cartesian') {
      if (cx != null) constXs.push(cx); else {
        const rx = fitRange(xs);
        if (rx) { xLo = Math.min(xLo, rx[0]); xHi = Math.max(xHi, rx[1]); anyX = true; }
      }
    }
  }
  // 主窗口定出来之后，把常量参考线包进去（留 2% 余量，别把它切在边上）。
  // 全屏都是常量时（y = 3 一条线），窗口就是那些常量的范围。
  if (anyY && constYs.length) {
    const m = Math.max(yHi - yLo, 1e-12) * 0.02;
    for (const v of constYs) { yLo = Math.min(yLo, v - m); yHi = Math.max(yHi, v + m); }
  } else if (!anyY && constYs.length) {
    yLo = Math.min(...constYs); yHi = Math.max(...constYs); anyY = true;
  }
  if (anyX && constXs.length) {
    const m = Math.max(xHi - xLo, 1e-12) * 0.02;
    for (const v of constXs) { xLo = Math.min(xLo, v - m); xHi = Math.max(xHi, v + m); }
  } else if (!anyX && constXs.length) {
    xLo = Math.min(...constXs); xHi = Math.max(...constXs); anyX = true;
  }
  // 地板（floor）：上一帧渲染网格给出的定界。窄峰只有密一倍的渲染网格看得见
  // （401 点先验采样会整个漏掉），若这里只用先验定界，每帧都会把上一帧撑开的
  // 窗口缩回去，窄峰被裁一次、再被 refine 撑开一次：每帧多画一帧，
  // 窗口值在两个值之间来回抖（§139 的修正等于没生效）。
  // 取并集：窗口既跟着曲线缩放（先验定界），又盖得住窄峰（渲染网格定界）。
  if (floor) {
    if (anyY && Number.isFinite(floor.yMin) && Number.isFinite(floor.yMax)) {
      yLo = Math.min(yLo, floor.yMin); yHi = Math.max(yHi, floor.yMax);
    }
    if (anyX && Number.isFinite(floor.xMin) && Number.isFinite(floor.xMax)) {
      xLo = Math.min(xLo, floor.xMin); xHi = Math.max(xHi, floor.xMax);
    }
  }
  // 改动前后的窗口（用来判断「真的变了没有」）：
  // changed 是给调用方判断「要不要重画」的信号，恒为 true 会让
  // 「窗口没动就别重画」的优化失效。
  const was = { yMin: v2.yMin, yMax: v2.yMax, xMin: v2.xMin, xMax: v2.xMax };
  if (anyY) {
    const [a, b] = clampViewRange(yLo, yHi);
    v2.yMin = a; v2.yMax = b;
  }
  if (anyX) {
    const [a, b] = clampViewRange(xLo, xHi);
    v2.xMin = a; v2.xMax = b;
  }
  // 极坐标：以极点为中心取对称窗口 —— 心形线等偏心曲线不会把极点挤到边缘，
  // r 刻度读起来也更直观（同心圆围绕圆心）
  // 判据用「这一轮有没有定出范围」而不是窗口有没有变：对称化是「按当前窗口收口」，
  // 窗口没变时它同样是恒等变换，但判据写错会让首次适配的窗口不对称。
  if (state.kind === 'polar' && (anyY || anyX)) {
    const half = Math.max(Math.abs(v2.xMin), Math.abs(v2.xMax), Math.abs(v2.yMin), Math.abs(v2.yMax));
    // 对称后同样要夹回 ±1e12（half 可能来自超限的 x 范围）
    const lim = Math.min(VIEW_LIMIT, half);
    v2.xMin = -lim; v2.xMax = lim; v2.yMin = -lim; v2.yMax = lim;
  }
  // 窗口真的变了？（对称化也算改动 —— 它改的是 x/y 四项）
  return was.yMin !== v2.yMin || was.yMax !== v2.yMax
    || was.xMin !== v2.xMin || was.xMax !== v2.xMax;
}

// 渲染网格上的窗口修正（§139 缺陷 E）。
// autoFit 自己采 401 点先验定界，但渲染器按像素密度采样（每条曲线 700~2400 点，
// scene.js 的 n = min(2400, max(700, area.w×1.4))）：σ 与采样步长同量级的窄峰，
// 峰顶恰好落在 autoFit 两个样点之间时先验窗口看不到它，而渲染器画了出来
// —— drawPoints 的 clip 把峰顶切平（实测 exp(-(x-0.3)²/1e-6) 被裁掉 76%）。
// 这两条采样网格无法靠调 N 对齐（对齐 = 把 autoFit 采样成本乘上 ~4，
// 播放帧时直接翻倍），所以修正放在渲染之后：renderScene 返回的 frame.curves
// 里存着渲染网格的全部采样点，用它按同一套 fitRange 重定界一次。
// 采样点只随「用户请求的采样域」变化，与渲染窗口无关 —— 同一帧内修正一次
// 后重渲染，第二次修正必然不再改动窗口，天然收敛、不会循环。
// 返回值：窗口是否被修正（调用方据此决定要不要重画一次）。
export function refineFitFromFrame(state, frame) {
  const v2 = state.view2d;
  if (!frame || frame.kind === 'surface' || frame.degenerate) { frameFitMemo = null; return false; }
  const curves = frame.curves;
  if (!curves || !curves.length) { frameFitMemo = null; return false; }
  // 多条曲线的样点按曲线分组逐条定界再取并集（与 autoFit 同策略，
  // 量级悬殊的几条曲线混在一个分位数里会把小的挤没）
  let yChanged = false, xChanged = false;
  // 本次算出的渲染网格定界（并集）：记进模块级，供下一帧的 autoFit 当地板
  let yLo = Infinity, yHi = -Infinity, xLo = Infinity, xHi = -Infinity;
  let anyY = false, anyX = false;
  for (const c of curves) {
    const r = curveFitRange(c?.pts, state.kind);
    if (!r) continue;
    // 常量曲线（水平参考线）不参与定界，但要保证它在窗口里（只扩不缩）：
    // 它不画就等于这条参考线凭空消失
    if (r.cy != null) {
      const m = Math.max(v2.yMax - v2.yMin, 0) * 0.02 || 0.5;
      if (r.cy - m < v2.yMin) { v2.yMin = r.cy - m; yChanged = true; }
      if (r.cy + m > v2.yMax) { v2.yMax = r.cy + m; yChanged = true; }
    }
    if (r.cx != null) {
      const m = Math.max(v2.xMax - v2.xMin, 0) * 0.02 || 0.5;
      if (r.cx - m < v2.xMin) { v2.xMin = r.cx - m; xChanged = true; }
      if (r.cx + m > v2.xMax) { v2.xMax = r.cx + m; xChanged = true; }
    }
    const ry = r.y;
    if (ry) {
      yLo = Math.min(yLo, ry[0]); yHi = Math.max(yHi, ry[1]); anyY = true;
      const [a, b] = clampViewRange(ry[0], ry[1]);
      // 「真要扩」的门槛：跨度 1%。渲染网格与 401 网格对同一条曲线算出的窗口
      // 会在 1e-7 量级上互有出入（两边的采样对 ±峰值的贴合度不同），
      // 这个量级的互扩只会白白多渲染一帧 —— 达到 1% 才是真差异。
      // （fitRange 的 pad 本身是 8%，1% 的门槛远小于它，不会放过真裁切。）
      const ySpan = Math.max(v2.yMax - v2.yMin, 0) || 1;
      if (a < v2.yMin - ySpan * 0.01 || b > v2.yMax + ySpan * 0.01 || !(v2.yMax > v2.yMin)) {
        // 只扩不缩：渲染点看到的范围是窗口的下界，别的曲线/上一轮定界
        // 可能已经把窗口撑得更大（缩小窗口会让画面在帧间抖动）
        if (a < v2.yMin || !(v2.yMax > v2.yMin)) v2.yMin = a;
        if (b > v2.yMax || !(v2.yMax > v2.yMin)) v2.yMax = b;
        yChanged = true;
      }
    }
    if (state.kind !== 'cartesian') {
      const rx = r.x;
      if (rx) {
        xLo = Math.min(xLo, rx[0]); xHi = Math.max(xHi, rx[1]); anyX = true;
        const [a, b] = clampViewRange(rx[0], rx[1]);
        const xSpan = Math.max(v2.xMax - v2.xMin, 0) || 1;
        if (a < v2.xMin - xSpan * 0.01 || b > v2.xMax + xSpan * 0.01 || !(v2.xMax > v2.xMin)) {
          if (a < v2.xMin || !(v2.xMax > v2.xMin)) v2.xMin = a;
          if (b > v2.xMax || !(v2.xMax > v2.xMin)) v2.xMax = b;
          xChanged = true;
        }
        if (state.kind === 'polar' && (yChanged || xChanged)) {
          // 极坐标与 autoFit 同一套对称化：以极点为中心
          const half = Math.max(Math.abs(v2.xMin), Math.abs(v2.xMax), Math.abs(v2.yMin), Math.abs(v2.yMax));
          const lim = Math.min(VIEW_LIMIT, half);
          v2.xMin = -lim; v2.xMax = lim; v2.yMin = -lim; v2.yMax = lim;
        }
      }
    }
  }
  // 记下渲染网格的定界（地板）：下一帧 autoFit 与先验定界取并集，
  // 窄峰才不会每帧被裁一次再撑开一次（见 frameFitRange 的说明）
  frameFitMemo = (anyY || anyX)
    ? { yMin: anyY ? yLo : null, yMax: anyY ? yHi : null, xMin: anyX ? xLo : null, xMax: anyX ? xHi : null }
    : null;
  return yChanged || xChanged;
}

function safe(fn, scope, rt) {
  try {
    const v = fn(scope, rt);
    return typeof v === 'number' ? v : NaN;
  } catch { return NaN; }
}
