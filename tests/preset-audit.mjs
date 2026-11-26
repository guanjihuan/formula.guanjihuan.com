// 预设审计：把 PRESETS 里每一条都当「用户点一下就会看到的东西」核一遍
//   node tests/preset-audit.mjs [--verbose]
//
// 覆盖七类问题（都是「不报错但画面不对」的静默故障）：
//   ① 公式编译不过 / 参数表与公式对不上（幽灵滑块、漏声明的参数）
//   ② 采样点几乎全不是有限值 —— 曲线其实是空白（负底数的非整数次幂、
//      除零、复数域溢出都会这样：错误条不亮，用户只看到一张空网格）
//   ③ 显示窗口包不住曲线：直角坐标 autoY=false 时 y 窗口太小、
//      极坐标/参数方程的等比例窗口切掉了花瓣
//   ④ 动画参数取到上下限时曲线跑出窗口（动画一播就裁掉）
//   ⑤ 不参与动画的参数拨到两端时曲线跑出窗口（滑块一拖就看不见了）
//   ⑥ 曲线在画面里被压得太扁（占不满窗口高度，看着像一条贴地的线）
//   ⑦ 曲线中间被挖了个「洞」：采样点正好落在 0/0 的可去奇点上时，那一小段
//      会被渲染器断开（画面上像被剪掉一块）—— 极点是另一回事（曲线真的冲向
//      无穷远，两侧一正一负，不算洞）
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

const { parseFormula, runtime, PARAM_NAME_OK, CONST_NAMES } = await import('../src/lib/expr.js');
const { equalizeAspect } = await import('../src/render/plot2d.js');
const { defaultState, applyPreset, PRESETS } = await import('../src/app/state.js');
const { compileAll, freeSymbols, syncParams, autoFit } = await import('../src/app/model.js');
const { computeValues } = await import('../src/app/anim.js');
const { PRESET_CATS } = await import('../src/ui/dialogs.js');

const verbose = process.argv.includes('--verbose');
const AREA = { l: 52, t: 16, w: 967, h: 694 };   // 与 §12 同一块画布
const CAT_IDS = new Set(PRESET_CATS.map((c) => c.id));
const KIND_IDS = new Set(['cartesian', 'polar', 'parametric', 'surface']);
// 各坐标系的自变量：不算「参数」，也不该出现在滑块表里
const INDEP = { cartesian: ['x'], polar: ['t'], parametric: ['t'], surface: ['x', 'y'] };
// 「洞」检测用的采样点数：渲染器的采样点数随画布宽度变（奇偶也会变），
// 奇点正好落在采样点上的那一刻才会露馅 —— 这里多取几个 n，谁命中都算
// 奇偶都要有：渲染器的采样点数 n = round(宽×1.4)，画布 967 宽时 n=1354（偶数），
// 而这里原来只有四个**奇数**（701/1001/1355/2001）—— 洞（0/0）只有在采样点
// 正好落在奇点坐标上时才露馅，奇数 n 与偶数 n 的采样点位置不同：
// 非中点位置的洞（sin(π(x-1))/(x-1) 的洞在 x=1）会被四个奇数全部漏掉，
// 而渲染器用的 1354 正好命中。奇偶各取几个。
const HOLE_SAMPLE_COUNTS = [700, 701, 1000, 1001, 1354, 1355, 2000, 2001];

// 「曲线被压得太扁」检查的豁免名单：这些预设里某条曲线只占画面高度的
// 百分之几，是**故意**的 —— 压扁的那条正是「两者差着几个数量级」的看点。
// 每一条都写清理由；理由不成立了就从名单里删掉（检查会重新报它）。
const FLAT_OK = new Set([
  // 连分数：4 层那条明显偏离 1/φ，8/12 层依次贴近极限线 ——
  // 「层数越深越贴近 1/φ」这件事，靠的就是这几条挤在一起
  'continued-fraction',
  // 递归的指数爆炸：2^x 与 x 的对照，线性那条贴着轴正是「指数碾压线性」
  'recursion-blowup',
]);

// 「公式里没有自变量」检查的豁免：这几条画的本来就是常量（水平的参照线），
// 与「忘了写 x」不是一回事。每条都写清理由。
const NO_SELF_VAR = new Set([
  // 数学常数：π、e、φ、√2 —— 这个例子的看点就是「它们是不随 x 变的常数」
  'math-constants',
]);

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

// 求值包一层：math.js 对越界参数会抛（如 x! 在 x<0 时），
// 抛出来的点在画布上同样画不出来，按「非有限值」记。
function makeFn(text, kind, role = '') {
  const r = parseFormula(text, { mode: 'auto', kind, role });
  if (!r.ok) return null;
  const rt = runtime();
  return (scope) => {
    try {
      const v = r.fn(scope, rt);
      return typeof v === 'number' ? v : NaN;
    } catch { return NaN; }
  };
}

// 在给定参数取值下采样一条预设的所有曲线，返回 {xLo,xHi,yLo,yHi,fin,tot,pts}
// pts 是逐点取值（NaN 也留着）：比较「两条采样结果是否一样」时，
// 光看极值（yLo/yHi）不够 —— 形状变了但外接盒没变的情况很常见
function sample(preset, scope, kind) {
  const out = { xLo: Infinity, xHi: -Infinity, yLo: Infinity, yHi: -Infinity, fin: 0, tot: 0, pts: [] };
  const st = defaultState();
  applyPreset(st, preset);
  const sc = { ...scope };
  if (kind === 'cartesian') {
    for (const txt of preset.texts) {
      const f = makeFn(txt, 'cartesian');
      if (!f) continue;
      for (let i = 0; i <= 1200; i++) {
        sc.x = st.view2d.xMin + (st.view2d.xMax - st.view2d.xMin) * (i / 1200);
        const y = f(sc);
        out.tot++;
        out.pts.push(y);
        if (!Number.isFinite(y)) continue;
        out.fin++; out.yLo = Math.min(out.yLo, y); out.yHi = Math.max(out.yHi, y);
      }
    }
  } else if (kind === 'polar') {
    const f = makeFn(preset.texts[0], 'polar');
    if (f) {
      for (let i = 0; i <= 2000; i++) {
        const t = st.view2d.tMin + (st.view2d.tMax - st.view2d.tMin) * (i / 2000);
        sc.t = t;
        const r = f(sc);
        out.tot++;
        if (!Number.isFinite(r)) { out.pts.push(NaN); continue; }
        out.fin++;
        const x = r * Math.cos(t), y = r * Math.sin(t);
        out.xLo = Math.min(out.xLo, x); out.xHi = Math.max(out.xHi, x);
        out.yLo = Math.min(out.yLo, y); out.yHi = Math.max(out.yHi, y);
        out.pts.push(x, y);
      }
    }
  } else if (kind === 'parametric') {
    const fx = makeFn(preset.texts[0], 'parametric', 'x');
    const fy = makeFn(preset.texts[1], 'parametric', 'y');
    if (fx && fy) {
      for (let i = 0; i <= 2000; i++) {
        const t = st.view2d.tMin + (st.view2d.tMax - st.view2d.tMin) * (i / 2000);
        sc.t = t;
        const x = fx(sc), y = fy(sc);
        out.tot++;
        if (!Number.isFinite(x) || !Number.isFinite(y)) { out.pts.push(NaN); continue; }
        out.fin++;
        out.xLo = Math.min(out.xLo, x); out.xHi = Math.max(out.xHi, x);
        out.yLo = Math.min(out.yLo, y); out.yHi = Math.max(out.yHi, y);
        out.pts.push(x, y);
      }
    }
  } else {
    const f = makeFn(preset.texts[0], 'surface');
    if (f) {
      for (let i = 0; i <= 60; i++) {
        for (let j = 0; j <= 60; j++) {
          sc.x = st.view3d.xMin + (st.view3d.xMax - st.view3d.xMin) * (i / 60);
          sc.y = st.view3d.yMin + (st.view3d.yMax - st.view3d.yMin) * (j / 60);
          const z = f(sc);
          out.tot++;
          out.pts.push(z);
          if (!Number.isFinite(z)) continue;
          out.fin++; out.yLo = Math.min(out.yLo, z); out.yHi = Math.max(out.yHi, z);
        }
      }
    }
  }
  return out;
}

// 两条采样结果是否「同一条曲线」：逐点比，允许 1e-9 的相对误差
function sameCurve(a, b) {
  if (a.pts.length !== b.pts.length) return false;
  for (let i = 0; i < a.pts.length; i++) {
    const x = a.pts[i], y = b.pts[i];
    if (Number.isFinite(x) !== Number.isFinite(y)) return false;
    if (!Number.isFinite(x)) continue;
    if (Math.abs(x - y) > 1e-9 * Math.max(1, Math.abs(x))) return false;
  }
  return true;
}

// ---------- ⑦ 「洞」检测：可去奇点被画成了断口 ----------
// 曲线上出现一个孤立的 NaN（前后两点都是有限值）时，渲染器会在那里断开
// 折线（render/plot2d.js 遇到非有限值就 started=false）—— 画面上是一条
// 缺了一小截的曲线。0/0 这类可去奇点（sin²x/x² 在 x=0、sin(πx)/(πx)、
// 多缝阵列因子在 x=0、墨西哥帽在原点）没补上极限值就是这个症状。
// 极点的两侧一正一负、量级突变，那不是「洞」，是曲线真的冲向无穷远。
function isolatedNaN(vals) {
  const out = [];
  for (let i = 1; i < vals.length - 1; i++) {
    if (!Number.isNaN(vals[i])) continue;
    if (!Number.isFinite(vals[i - 1]) || !Number.isFinite(vals[i + 1])) continue;
    out.push(i);
  }
  return out;
}

// 洞是不是「可去奇点」：在洞的位置左右各偏一点点取值，两边的值几乎相等
// ⇒ 极限存在（0/0 那种），曲线本该是连的 ⇒ 确实漏补了极限值
//
// fns 是这条曲线的各个分量（直角坐标只有 y 一个；参数方程是 x(t)、y(t) 两个）。
// 关键：**只有那个在洞处真的取到非有限值的分量才算数** —— 参数方程里
// x(t) 连续而 y(t) 在那里是 0/0 时，洞是 y 造成的；拿 x 的连续性去判断，
// 就会把「y 漏补了极限值」的洞放过去（漏报）。
function holeIsRemovable(fns, base, x0, eps, key = 'x') {
  for (const f of fns) {
    const at = f({ ...base, [key]: x0 });
    if (Number.isFinite(at)) continue;          // 这一分量在洞处是有限值：不是它造成的
    const a = f({ ...base, [key]: x0 - eps });
    const b = f({ ...base, [key]: x0 + eps });
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;   // 极点：冲向无穷远
    if (Math.abs(a - b) <= 0.05 * Math.max(Math.abs(a), Math.abs(b)) + 1e-12) return true;
  }
  return false;
}

// 逐条曲线分别采样（直角坐标）：返回每条曲线的 y 值域
// 「所有曲线合起来」看不出「某一条被压扁了」—— 窗口是按并集定的，
// 一条矮曲线 + 一条高曲线时，矮的那条可能只占画面高度的百分之几
function sampleEachCartesian(preset, scope) {
  const st = defaultState();
  applyPreset(st, preset);
  const out = [];
  for (const txt of preset.texts) {
    const f = makeFn(txt, 'cartesian');
    if (!f) { out.push(null); continue; }
    let lo = Infinity, hi = -Infinity, n = 0;
    const sc = { ...scope };
    for (let i = 0; i <= 1200; i++) {
      sc.x = st.view2d.xMin + (st.view2d.xMax - st.view2d.xMin) * (i / 1200);
      const y = f(sc);
      if (!Number.isFinite(y)) continue;
      n++;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    out.push(n ? { lo, hi } : null);
  }
  return out;
}

// 参数取值组合：当前值，以及每个动画参数取下限 / 上限
function scopes(preset) {
  const cur = {};
  for (const [n, c] of Object.entries(preset.params || {})) cur[n] = c.v;
  const list = [cur];
  for (const [n, c] of Object.entries(preset.params || {})) {
    if (!c.animOn) continue;
    for (const edge of ['min', 'max']) {
      const s = { ...cur };
      s[n] = c[edge];
      list.push(s);
    }
  }
  return list;
}

// 运行时真正的 y 窗口（autoY 打开时由 autoFit 定界）。
// 审计以前自己另推了一个「各曲线并集 + 8% 余量」的窗口模型，与运行时
// 不是一回事：模型忽略了 fitRange 的分位/极点规则，也把常量参考线
// （水平线）当成了普通曲线参与定界。nernst 那条预设的模型算出
// [0.397, 0.603]（曲线占满画面），运行时却是 [-0.66, 1.66]（曲线只占
// 画面高度的 7.7%）—— 模型错了，⑥「被压扁」就永远看不见这类问题。
// 这里直接跑运行时的 autoFit：审计与画面用同一套口径。
function runtimeWindow(st) {
  const s = { ...st, view2d: { ...st.view2d }, view3d: { ...st.view3d } };
  const compiled = compileAll(s);
  syncParams(s, false, compiled);
  const values = computeValues(s, 0);
  autoFit(s, compiled, values);
  return [s.view2d.yMin, s.view2d.yMax];
}

// ---------- 逐条审计 ----------
const seenIds = new Set();
for (const p of PRESETS) {
  const tag = `预设「${p.title}」`;
  // ① 结构
  ok(!seenIds.has(p.id), `${tag} id 唯一`, p.id);
  seenIds.add(p.id);
  ok(CAT_IDS.has(p.cat), `${tag} 分类合法`, p.cat);
  ok(KIND_IDS.has(p.kind), `${tag} 坐标系合法`, p.kind);
  ok(Array.isArray(p.texts) && p.texts.length > 0, `${tag} 有公式`);
  if (p.kind === 'parametric') {
    ok(p.texts.length === 2, `${tag} 参数方程有两式`, String(p.texts.length));
  }
  for (const n of Object.keys(p.params || {})) {
    ok(PARAM_NAME_OK.test(n), `${tag} 参数名合法`, n);
    // 参数名撞上内置常量（pi / e / i / tau …）= 幽灵滑块：面板上有一根
    // 能拖的滑块，求值时却用的是常量（tau = 2π），拖了曲线纹丝不动。
    // 解析期看不出问题（freeSymbols 照样认得这个名字），只能在这里拦。
    ok(!CONST_NAMES.has(n), `${tag} 参数名不与内置常量撞车`, n);
  }
  for (const [n, c] of Object.entries(p.params || {})) {
    ok(Number.isFinite(c.min) && Number.isFinite(c.max) && c.min <= c.max, `${tag} 参数 ${n} 的范围合法`, `${c.min}~${c.max}`);
  }

  // ② 编译
  const st = defaultState();
  applyPreset(st, p);
  const compiled = compileAll(st);
  const bad = compiled.filter((c) => !c.ok);
  ok(bad.length === 0, `${tag} 公式编译通过`, bad.map((c) => c.error?.msg).join('; '));

  // ③ 参数表与公式一致（幽灵滑块 / 漏声明）
  const declared = new Set(Object.keys(p.params || {}));
  const detected = new Set();
  for (const c of compiled) {
    for (const r of c.results) {
      if (!r.ok) continue;
      for (const s of freeSymbols(r)) detected.add(s);
    }
  }
  for (const s of detected) {
    if ((INDEP[p.kind] || []).includes(s)) continue;
    if (CONST_NAMES.has(s)) continue;   // e / pi / i 是常量，不是参数
    if (declared.has(s)) continue;
    ok(false, `${tag} 公式里的参数 ${s} 没有声明（滑块会缺失）`, s);
  }
  for (const n of declared) {
    ok(detected.has(n), `${tag} 声明的参数 ${n} 没出现在公式里（幽灵滑块）`, n);
  }
  for (const [n, c] of Object.entries(p.params || {})) {
    if (c.animOn) ok(detected.has(n), `${tag} 动画参数 ${n} 在公式里`, n);
  }

  // ③b 公式里必须有自变量：直角坐标的曲线是 y = f(x)，式子里没有 x 就画成
  // 一条与横轴无关的水平线（看着像加载失败，例：费雪方程那条曾写成
  // (1+r)(1+infl)−1 与 r+infl，两条都是平的）。
  // 极坐标/参数方程同理要有 t；3D 曲面至少要有 x 或 y。
  const SELF_VARS = { cartesian: ['x'], polar: ['t'], parametric: ['t'], surface: ['x', 'y'] };
  if (!NO_SELF_VAR.has(p.id)) {
    ok((SELF_VARS[p.kind] || []).some((v) => detected.has(v)),
      `${tag} 公式里有自变量（否则是一条与横轴无关的平线）`,
      (SELF_VARS[p.kind] || []).join('/'));
  }

  // ④ 采样有限性 + 视图包含
  const all = scopes(p);
  const first = sample(p, all[0], p.kind);
  ok(first.fin >= 100, `${tag} 采样有足够的有限值`, `${first.fin}/${first.tot}`);  // 有限值比例：双纽线这类曲线只在一半的角度上存在（sqrt(cos 2θ) < 0 的
  // 那些角度没有实数解），比例天然偏低 —— 门槛卡「几乎全空」而不是「有多少」
  ok(first.fin / Math.max(1, first.tot) >= 0.25, `${tag} 采样不是几乎全空`, `${first.fin}/${first.tot}`);

  // ④b 「滑块拨了没反应」：参数取别的值时，曲线要真的变（逐点比，
  // 不能只看外接盒 —— 形状变了但极值没变的情况很常见）。
  // 上面只查「公式里提到了这个名字」，可有些名字被别的量吃掉了 ——
  // 例如 K_I 只出现在 I/K_I 里，而 I 的初值是 0，K_I 那根滑块就完全不接线。
  // 取 min / 中点 / max 三档来比（只比两端会漏：某些参数在两端恰好同值，
  // 比如 Lissajous 的相位差 δ 从 0 到 2π）。
  for (const [n, c] of Object.entries(p.params || {})) {
    const probes = [c.min, (c.min + c.max) / 2, c.max].filter((v) => v !== c.v);
    let moved = false;
    for (const pv of probes) {
      const s = sample(p, { ...all[0], [n]: pv }, p.kind);
      if (!sameCurve(s, first)) { moved = true; break; }
    }
    ok(moved, `${tag} 参数 ${n} 取别的值时曲线会变（滑块接上了线）`, `范围 ${c.min}~${c.max}`);
  }

  if (p.kind === 'cartesian') {
    // autoY 打开时 y 窗口由 autoFit 按数据重算，不做静态核对；
    // autoY 关闭时窗口是预设写死的，必须包住曲线
    if (st.view2d.autoY === false) {
      const v = st.view2d;
      // yClip：窗口是「故意」只收一段的（渐近线、泰勒级数发散、Γ 的极点）——
      // 这类曲线本来就该冲出画面，不参与「包住」检查
      if (!p.yClip) {
        const inside = first.yLo >= v.yMin - 1e-9 && first.yHi <= v.yMax + 1e-9;
        ok(inside, `${tag} y 窗口包住曲线`,
          `曲线 y=[${first.yLo.toFixed(3)},${first.yHi.toFixed(3)}] 窗口 y=[${v.yMin},${v.yMax}]`);
        for (const sc of all.slice(1)) {
          const s = sample(p, sc, p.kind);
          const fits = s.yLo >= v.yMin - 1e-9 && s.yHi <= v.yMax + 1e-9;
          ok(fits, `${tag} 动画参数取极值时曲线仍在窗口内`,
            `y=[${s.yLo.toFixed(3)},${s.yHi.toFixed(3)}] 窗口 y=[${v.yMin},${v.yMax}]`);
        }
        // ⑤ 不参与动画的参数也要查：滑块拨到两端时曲线不能跑出窗口。
        // 动画参数那一条检查只覆盖 animOn 的参数，可 A、a 这类「只由用户手拨」
        // 的参数同样会把曲线推出画面（阻尼振荡那条就是：振幅 A 的范围 ±3
        // 大于窗口的 ±1.4，滑块一拨曲线就没了）
        for (const [n, c] of Object.entries(p.params || {})) {
          if (c.animOn) continue;   // 动画参数上面查过了
          for (const edge of ['min', 'max']) {
            const s = sample(p, { ...all[0], [n]: c[edge] }, p.kind);
            const fits = s.yLo >= v.yMin - 1e-9 && s.yHi <= v.yMax + 1e-9;
            ok(fits, `${tag} 参数 ${n} 拨到${edge === 'min' ? '最小' : '最大'}时曲线仍在窗口内`,
              `y=[${s.yLo.toFixed(3)},${s.yHi.toFixed(3)}] 窗口 y=[${v.yMin},${v.yMax}]`);
          }
        }
      }
    }

    // ⑥ 曲线在画面里被压得太扁：一条曲线只占窗口高度的百分之几时，
    // 用户看到的是「一条贴地的线」而不是那条曲线。
    // 只查「并集」不够 —— 并集是按最高的那条定的，矮的那条仍然看不见。
    // 例：洛必达那条里 sin(x)/x 与 y=1 的极限线都被 e^x 压成了平线。
    //
    // 三条豁免：
    //   · yClip 的预设（窗口故意只收一段，冲出画面正是看点）
    //   · 并列对照型预设（如 2^x 与 x、指数 vs 线性）—— 那条矮曲线
    //     正是「两者差着几个数量级」这个看点本身，压扁是故意的
    //   · FLAT_OK 里点名的（每一处都写清了「为什么是故意的」）
    if (!p.yClip && !FLAT_OK.has(p.id)) {
      const v = st.view2d;
      const rows = sampleEachCartesian(p, all[0]);
      const spans = rows.filter(Boolean);
      if (spans.length) {
        // 画面上真正生效的 y 窗口：
        //   · autoY=false —— 预设写死的窗口
        //   · autoY=true  —— autoFit 按「所有曲线的并集」定界（再留 8% 余量），
        //     所以最高的那条曲线一定填得满；被压扁的是**别的**曲线
        //     （洛必达那条就是：autoY 开着，可 sin(x)/x 被 e^x 压成了平线）
        let win;
        if (v.autoY === false) {
          win = [v.yMin, v.yMax];
        } else {
          win = runtimeWindow(st);   // 运行时真正的窗口（autoFit）
        }
        const wh = win[1] - win[0];
        // ⑥b 窗口不该被「撑」得比数据大太多：autoY 打开时窗口由 autoFit 定界，
        // 若窗口高度远大于数据的实际范围，说明有东西把窗口撑开了（多半是
        // 常量参考线参与了定界）—— 画面上真正的曲线就被压成一条细线。
        // nernst 那条预设曾因此只占画面高度的 7.7%（窗口 [-0.66,1.66]，
        // 数据只有 [0.411,0.589]）。这条检查与 ⑥ 互补：⑥ 看的是「曲线之间
        // 互相压」，⑥b 看的是「窗口相对数据整体偏大」。
        if (v.autoY !== false && spans.length) {
          let dLo = Infinity, dHi = -Infinity;
          for (const r of spans) { dLo = Math.min(dLo, r.lo); dHi = Math.max(dHi, r.hi); }
          const dr = dHi - dLo;
          if (dr > 1e-9 && wh / dr > 3) {
            ok(false, `${tag} y 窗口比数据范围大得多（曲线被压扁）`,
              `窗口高 ${wh.toFixed(3)}，数据范围 ${dr.toFixed(3)}（${(wh / dr).toFixed(1)} 倍）`);
          }
        }
        const tallest = Math.max(...spans.map((r) => r.hi - r.lo));
        rows.forEach((r, i) => {
          if (!r) return;
          const span = r.hi - r.lo;
          if (span < 1e-9) return;          // 常量线（参照线）不算「被压扁」
          const pct = (span / wh) * 100;
          // 判定「压扁」：占不到窗口高度的 8%，且比同组最高的曲线矮一个量级
          const muchLower = tallest > 0 && span < tallest / 10;
          if (pct < 8 && muchLower) {
            ok(false, `${tag} 第 ${i + 1} 条曲线被压得太扁`,
              `只占窗口高度 ${pct.toFixed(1)}%（y=[${r.lo.toFixed(3)},${r.hi.toFixed(3)}] 窗口 y=[${win[0].toFixed(3)},${win[1].toFixed(3)}]）`);
          }
        });
      }
    }

    // ⑦ 曲线中间不能有「洞」：采样点正好落在 0/0 的可去奇点上时，
    // 那一小段会被渲染器断开（画面上像被剪掉一块）。采样点数随画布宽度
    // 变（render/scene.js：n = clamp(宽×1.4, 700, 2400)），奇偶一变就可能
    // 正好落在奇点上 —— 所以这里用几个不同的 n 各采一遍，谁命中都算。
    for (let ti = 0; ti < p.texts.length; ti++) {
      const f = makeFn(p.texts[ti], 'cartesian');
      if (!f) continue;
      const base = { ...all[0] };
      const span = st.view2d.xMax - st.view2d.xMin;
      let reported = false;
      for (const n of HOLE_SAMPLE_COUNTS) {
        if (reported) break;
        const vals = [];
        for (let i = 0; i < n; i++) {
          vals.push(f({ ...base, x: st.view2d.xMin + span * (i / (n - 1)) }));
        }
        for (const i of isolatedNaN(vals)) {
          const x0 = st.view2d.xMin + span * (i / (n - 1));
          if (!holeIsRemovable([f], base, x0, span * 1e-5, 'x')) continue;   // 极点，不是洞
          ok(false, `${tag} 第 ${ti + 1} 条曲线在 x=${x0.toFixed(4)} 处有个洞`,
            '0/0 的可去奇点没补极限值，画出来是一段断口');
          reported = true;
          break;
        }
      }
    }
  } else if (p.kind === 'polar' || p.kind === 'parametric') {
    // 等比例轴是预设层面的选择：equalAspect: false 的预设（宽扁的摆线一类）
    // 用它自己写的窗口，别按等比例再撑一遍
    const v = p.equalAspect === false
      ? { ...st.view2d }
      : equalizeAspect({ ...st.view2d }, AREA);
    const inside = first.xLo >= v.xMin - 1e-6 && first.xHi <= v.xMax + 1e-6
      && first.yLo >= v.yMin - 1e-6 && first.yHi <= v.yMax + 1e-6;
    ok(inside, `${tag} 等比例窗口包住整条曲线`,
      `曲线 x=[${first.xLo.toFixed(2)},${first.xHi.toFixed(2)}] y=[${first.yLo.toFixed(2)},${first.yHi.toFixed(2)}] 窗口 x=[${v.xMin.toFixed(2)},${v.xMax.toFixed(2)}] y=[${v.yMin.toFixed(2)},${v.yMax.toFixed(2)}]`);
    // 动画参数取到上下限时曲线仍要留在窗口里（动画一播就裁掉是最常见的翻车）
    for (const sc of all.slice(1)) {
      const s = sample(p, sc, p.kind);
      const fits = s.xLo >= v.xMin - 1e-6 && s.xHi <= v.xMax + 1e-6
        && s.yLo >= v.yMin - 1e-6 && s.yHi <= v.yMax + 1e-6;
      ok(fits, `${tag} 动画参数取极值时曲线仍在窗口内`,
        `x=[${s.xLo.toFixed(2)},${s.xHi.toFixed(2)}] y=[${s.yLo.toFixed(2)},${s.yHi.toFixed(2)}] 窗口 x=[${v.xMin.toFixed(2)},${v.xMax.toFixed(2)}] y=[${v.yMin.toFixed(2)},${v.yMax.toFixed(2)}]`);
    }

    // ⑦ 曲线上不能有「洞」：采样点落在 0/0 的可去奇点上时，那一小段会被
    // 渲染器断开（极坐标的 r(θ)、参数方程的 x(t)/y(t) 同理）
    {
      const base = { ...all[0] };
      const span = st.view2d.tMax - st.view2d.tMin;
      const fx = p.kind === 'polar' ? makeFn(p.texts[0], 'polar') : makeFn(p.texts[0], 'parametric', 'x');
      const fy = p.kind === 'polar' ? null : makeFn(p.texts[1], 'parametric', 'y');
      if (fx) {
        let reported = false;
        for (const n of HOLE_SAMPLE_COUNTS) {
          if (reported) break;
          const vals = [];
          for (let i = 0; i < n; i++) {
            const t = st.view2d.tMin + span * (i / (n - 1));
            const a = fx({ ...base, t });
            const b = fy ? fy({ ...base, t }) : a;
            vals.push(Number.isFinite(a) && Number.isFinite(b) ? a : NaN);
          }
          for (const i of isolatedNaN(vals)) {
            const t0 = st.view2d.tMin + span * (i / (n - 1));
            if (!holeIsRemovable(fy ? [fx, fy] : [fx], base, t0, span * 1e-5, 't')) continue;
            ok(false, `${tag} 曲线上有个洞`, `t=${t0.toFixed(4)} 处的 0/0 没补极限值`);
            reported = true;
            break;
          }
        }
      }
    }
  } else {
    // 3D：z 值域要有限、量级合理（太大会在轴上打出科学计数法刻度）
    ok(Number.isFinite(first.yLo) && Number.isFinite(first.yHi), `${tag} 3D 的 z 值域有限`, String(first.yLo));
    ok(Math.max(Math.abs(first.yLo), Math.abs(first.yHi)) < 1e4, `${tag} 3D 的 z 量级合理`,
      `z=[${first.yLo.toFixed(3)},${first.yHi.toFixed(3)}]`);

    // ⑦ 曲面上不能有「洞」：网格顶点正好落在 0/0 的可去奇点（墨西哥帽的
    // 原点 sin(0)/0 = NaN）时，那一格四边形会被整块跳过（render/plot3d.js），
    // 帽顶就缺了一小块。判据：只有「四周都是有限值」的 NaN 顶点才算洞 ——
    // 定义域之外的 NaN（环面内侧、球面之外）是正常的空洞区域。
    {
      const f = makeFn(p.texts[0], 'surface');
      if (f) {
        const base = { ...all[0] };
        const res = 64;                       // 与渲染器同一量级的网格
        const g = [];
        for (let j = 0; j <= res; j++) {
          const row = [];
          for (let i = 0; i <= res; i++) {
            row.push(f({
              ...base,
              x: st.view3d.xMin + (st.view3d.xMax - st.view3d.xMin) * (i / res),
              y: st.view3d.yMin + (st.view3d.yMax - st.view3d.yMin) * (j / res),
            }));
          }
          g.push(row);
        }
        for (let j = 1; j < res; j++) {
          for (let i = 1; i < res; i++) {
            if (Number.isFinite(g[j][i])) continue;
            if (!Number.isFinite(g[j - 1][i]) || !Number.isFinite(g[j + 1][i])) continue;
            if (!Number.isFinite(g[j][i - 1]) || !Number.isFinite(g[j][i + 1])) continue;
            const x0 = st.view3d.xMin + (st.view3d.xMax - st.view3d.xMin) * (i / res);
            const y0 = st.view3d.yMin + (st.view3d.yMax - st.view3d.yMin) * (j / res);
            const eps = (st.view3d.xMax - st.view3d.xMin) * 1e-5;
            const near = (dx, dy) => f({ ...base, x: x0 + dx, y: y0 + dy });
            // 两个方向都要探：奇点可能只跟 x 有关（sin(x)/x），也可能只跟 y 有关
            // （sin(y)/y）—— 只沿 x 探的话，后一种永远探不出来（y 一直等于 y0，
            // 值永远是 NaN），洞就被漏过去了
            const pairs = [[near(-eps, 0), near(eps, 0)], [near(0, -eps), near(0, eps)]];
            const removable = pairs.some(([a, b]) => Number.isFinite(a) && Number.isFinite(b)
              && Math.abs(a - b) <= 0.05 * Math.max(Math.abs(a), Math.abs(b)) + 1e-12);
            if (!removable) continue;         // 极点，不是洞
            ok(false, `${tag} 曲面上有个洞`,
              `(${x0.toFixed(3)}, ${y0.toFixed(3)}) 处的 0/0 没补极限值，那一格被整块跳过`);
            i = res; j = res;                // 一条曲面报一次就够
            break;
          }
        }

        // ⑦b 整条 NaN 线上的洞：x=1 处有可去奇点时，x=1 那一列全是 NaN ——
        // 「四个邻居都有限」的判据看不见它（邻居也是 NaN），可渲染器是
        // 「任一角是 NaN 就丢掉整格四边形」（render/plot3d.js）→ 画面上
        // 是一条贯通的裂口。判据：沿某个方向找 NaN 段的两侧，两侧都有限
        // 且取值相近（说明是可去奇点，不是定义域边界）→ 没补极限值。
        //
        // 分辨率也要跟着渲染器走：渲染器默认 res=36（DEFAULT_VIEW3D_CAM），
        // 用户可调 8~90 —— 洞只在网格顶点正好落在奇点坐标时才露馅，
        // 所以几个分辨率各看一遍。
        for (const res of [36, 64]) {
          const g2 = [];
          for (let j = 0; j <= res; j++) {
            const row = [];
            for (let i = 0; i <= res; i++) {
              row.push(f({
                ...base,
                x: st.view3d.xMin + (st.view3d.xMax - st.view3d.xMin) * (i / res),
                y: st.view3d.yMin + (st.view3d.yMax - st.view3d.yMin) * (j / res),
              }));
            }
            g2.push(row);
          }
          const removable = (a, b) => Number.isFinite(a) && Number.isFinite(b)
            && Math.abs(a - b) <= 0.05 * Math.max(Math.abs(a), Math.abs(b)) + 1e-12;
          // 横向（沿 i）与纵向（沿 j）各扫一遍连续的 NaN 段
          const scanLine = (get, len, label, has2x2) => {
            let i0 = 0;
            while (i0 < len) {
              if (Number.isFinite(get(i0))) { i0++; continue; }
              let i1 = i0;
              while (i1 + 1 < len && !Number.isFinite(get(i1 + 1))) i1++;
              // 这段 NaN 附近若有**整块的 2×2 NaN** → 这是二维区域
              // （定义域之外：环面内孔、双曲面的椭圆内区），不是「缝」。
              // 真正的洞是零测度的线/点：它周围凑不出 2×2 的 NaN 方块。
              if (has2x2(i0, i1)) { i0 = i1 + 1; continue; }
              const left = i0 > 0 ? get(i0 - 1) : undefined;
              const right = i1 + 1 < len ? get(i1 + 1) : undefined;
              if (removable(left, right)) {
                ok(false, `${tag} 曲面上有条 NaN 缝（洞）`,
                  `${label} 方向第 ${i0}~${i1} 个网格点是 NaN，两侧取值 ${left} / ${right} —— 可去奇点没补极限值，那一整列四边形被丢弃`);
                return true;
              }
              i0 = i1 + 1;
            }
            return false;
          };
          // 这段 NaN 附近有没有整块的 2×2 NaN（= 二维区域，不是缝）
          const block2x2 = (rows, cols) => {
            for (const r of rows) {
              for (const c of cols) {
                const a = g2[r][c], b = g2[r][c + 1], d = g2[r + 1]?.[c], e = g2[r + 1]?.[c + 1];
                if (!Number.isFinite(a) && !Number.isFinite(b) && !Number.isFinite(d) && !Number.isFinite(e)) return true;
              }
            }
            return false;
          };
          let hit = false;
          for (let j = 0; j <= res && !hit; j++) {
            hit = scanLine((i) => g2[j][i], res + 1, `第 ${j} 行`, (i0, i1) => {
              for (const r of [j - 1, j]) {
                if (r < 0 || r + 1 > res) continue;
                for (let c = i0; c < i1; c++) {
                  if (block2x2([r], [c])) return true;
                }
              }
              return false;
            });
          }
          for (let i = 0; i <= res && !hit; i++) {
            hit = scanLine((j) => g2[j][i], res + 1, `第 ${i} 列`, (j0, j1) => {
              for (const c of [i - 1, i]) {
                if (c < 0 || c + 1 > res) continue;
                for (let r = j0; r < j1; r++) {
                  if (block2x2([r], [c])) return true;
                }
              }
              return false;
            });
          }
          if (hit) break;
        }
      }
    }
  }

  if (verbose) {
    console.log(`· ${p.id.padEnd(20)} ${p.kind.padEnd(11)} ${p.cat.padEnd(9)} 采样 ${first.fin}/${first.tot}`);
  }
}

// ---------- 编排表（src/app/preset-cats.js）：分类、短名与组内编排次序 ----------
// order 是「这一类的完整编排次序」（常用在前，其余按主题聚拢）；画廊按它排。
// 写错一个 id、把它写进别的分类、或漏写一条，用户看到的顺序就与编排表
// 说的不一样 —— 这里逐条核对，连「漏写」也不放过。
{
  const byId = new Map(PRESETS.map((p) => [p.id, p]));
  const owner = new Map();   // id -> 分类（同一 id 不能出现在两类里）
  for (const c of PRESET_CATS) {
    ok(!!c.label, `编排表：分类 ${c.id} 有完整名`);
    ok(!!c.short, `编排表：分类 ${c.id} 有短名（chips 上一行放得下）`);
    const order = c.order || [];
    ok(new Set(order).size === order.length, `编排表：分类 ${c.id} 的编排清单里没有重复 id`, order.join(','));
    for (const id of order) {
      const p = byId.get(id);
      ok(!!p, `编排表：分类 ${c.id} 的条目「${id}」真实存在`);
      if (!p) continue;
      ok(p.cat === c.id, `编排表：条目「${id}」确实属于 ${c.id}`, `实际在 ${p.cat}`);
      ok(!owner.has(id), `编排表：条目「${id}」只出现在一个分类里`, `已出现在 ${owner.get(id)}`);
      owner.set(id, c.id);
    }
  }
  // ① 该分类的每一条都必须在编排清单里（漏写 = 这一条在画廊里的位置是
  //    「文件原序」，等于没排）；清单里也不能有别类的条目
  for (const c of PRESET_CATS) {
    if (c.id === 'all') continue;
    const order = c.order || [];
    const members = PRESETS.filter((p) => p.cat === c.id).map((p) => p.id);
    const missing = members.filter((id) => !order.includes(id));
    ok(missing.length === 0,
      `编排表：分类 ${c.id} 的条目都写进了编排清单（一条不漏）`, missing.join(','));
    const foreign = order.filter((id) => byId.get(id) && byId.get(id).cat !== c.id);
    ok(foreign.length === 0, `编排表：分类 ${c.id} 的清单里没有别类的条目`, foreign.join(','));
  }
  // ② 画廊的默认次序 = 分类序 + 组内编排序（画廊与编排表必须一致）
  for (const c of PRESET_CATS) {
    if (c.id === 'all') continue;
    const block = PRESETS.filter((p) => p.cat === c.id).map((p) => p.id);
    const order = (c.order || []).filter((id) => byId.has(id));
    ok(block.join(',') === order.join(','),
      `编排表：分类 ${c.id} 的画廊次序与清单一致`, `画廊 ${block.join(',')} vs 清单 ${order.join(',')}`);
  }
}

// ---------- 汇总 ----------
if (failures.length) {
  console.log(failures.join('\n'));
  console.log('');
}
console.log(`通过 ${pass} / ${pass + fail}${fail ? `（${fail} 项失败）` : ''}`);
process.exit(fail ? 1 : 0);
