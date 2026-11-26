// 预设的「构图体检」：静态审计管对不对，这一支管好不好看
//   node tests/preset-design.mjs [--verbose]
//
// 审计（tests/preset-audit.mjs）看的是「公式编译得过、窗口包得住曲线、
// 曲线没被压成一条平线」。这些都对，画面也未必好看 —— 一条曲线在窗口里
// 只占中间一小块，用户看到的仍然是一张「大部分是空的」图。
//
// 这里量两个数（越大越满）：
//   纵向占比  直角坐标：曲线在 y 方向占窗口高度的比例（x 方向另算）
//   对角占比  极坐标 / 参数方程：曲线外接框的对角线占窗口对角线的比例
// 两者都是「相对量」：曲线的形状天然有宽扁之分（摆线一个拱 6.28×2），
// 所以绝对阈值没有意义，只用来排出「谁最空」的前几名给人看。
//
// 这是个**报告**，不判定失败：排在前面的未必是缺陷（有的曲线天生就小，
// 比如倒数螺线的内圈），要人看过才知道。判定性的检查在审计里。
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

const { parseFormula, runtime } = await import(pathToFileURL(path.join(root, 'src/lib/expr.js')).href);
const { equalizeAspect } = await import(pathToFileURL(path.join(root, 'src/render/plot2d.js')).href);
const { defaultState, applyPreset, PRESETS } = await import(pathToFileURL(path.join(root, 'src/app/state.js')).href);
const { compileAll, autoFit } = await import(pathToFileURL(path.join(root, 'src/app/model.js')).href);

const verbose = process.argv.includes('--verbose');
const AREA = { l: 52, t: 16, w: 967, h: 694 };   // 与审计同一块画布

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

const rows = [];
for (const p of PRESETS) {
  if (p.kind === 'surface') continue;    // 3D 画面本来就是满的
  const st = defaultState();
  applyPreset(st, p);
  const values = {};
  for (const [n, c] of Object.entries(st.paramCfg)) values[n] = c.v;

  // 画面上真正生效的 y 窗口：autoY 打开时由 autoFit 按数据算（贴着曲线），
  // autoY 关闭时就是预设写死的那对值
  let win = { ...st.view2d };
  if (p.kind === 'cartesian' && win.autoY) {
    const st2 = defaultState();
    applyPreset(st2, p);
    autoFit(st2, compileAll(st2), values);
    win = { ...st2.view2d };
  }

  let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity, n = 0;
  const push = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    n++;
    xLo = Math.min(xLo, x); xHi = Math.max(xHi, x);
    yLo = Math.min(yLo, y); yHi = Math.max(yHi, y);
  };

  if (p.kind === 'cartesian') {
    for (const txt of p.texts) {
      const f = makeFn(txt, 'cartesian');
      if (!f) continue;
      const sc = { ...values };
      for (let i = 0; i <= 800; i++) {
        sc.x = win.xMin + (win.xMax - win.xMin) * (i / 800);
        push(sc.x, f(sc));
      }
    }
  } else {
    const eq = p.equalAspect === false
      ? { ...win }
      : equalizeAspect({ ...win }, AREA);
    win = eq;
    const sc = { ...values };
    if (p.kind === 'polar') {
      const f = makeFn(p.texts[0], 'polar');
      if (f) for (let i = 0; i <= 1600; i++) {
        const t = win.tMin + (win.tMax - win.tMin) * (i / 1600);
        sc.t = t;
        const r = f(sc);
        push(r * Math.cos(t), r * Math.sin(t));
      }
    } else {
      const fx = makeFn(p.texts[0], 'parametric', 'x');
      const fy = makeFn(p.texts[1], 'parametric', 'y');
      if (fx && fy) for (let i = 0; i <= 1600; i++) {
        const t = win.tMin + (win.tMax - win.tMin) * (i / 1600);
        sc.t = t;
        push(fx(sc), fy(sc));
      }
    }
  }
  if (!n) continue;

  const ww = win.xMax - win.xMin, wh = win.yMax - win.yMin;
  const fx = (xHi - xLo) / ww, fy = (yHi - yLo) / wh;
  // 对角占比：横竖两个方向都不满时，它就是「画面里空了多少」的概括
  const diag = Math.hypot(xHi - xLo, yHi - yLo) / Math.hypot(ww, wh);
  rows.push({ p, fx, fy, diag, diagFill: Math.sqrt(Math.max(0, fx) * Math.max(0, fy)) });
}

rows.sort((a, b) => a.diag - b.diag);
if (verbose) {
  for (const r of rows) {
    console.log(`${r.p.id.padEnd(22)} x ${(r.fx * 100).toFixed(0).padStart(3)}%  y ${(r.fy * 100).toFixed(0).padStart(3)}%  对角 ${(r.diag * 100).toFixed(0).padStart(3)}%  ${r.p.title}`);
  }
  console.log('');
}
console.log(`共 ${rows.length} 条可量化的预设，最空的前十名：`);
for (const r of rows.slice(0, 10)) {
  console.log(`  ${(r.diag * 100).toFixed(0).padStart(3)}%  ${r.p.title}（${r.p.id}）`);
}
