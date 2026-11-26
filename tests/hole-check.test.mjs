// 「洞」判据的单元测试（Node 端，无需浏览器）
//   node tests/hole-check.test.mjs
//
// 锁的是 tests/preset-audit.mjs 里 ⑦ 那条判据（可去奇点 vs 极点）：
// 审计脚本本身只在预设上跑一遍（284 条里真出洞的没几条），
// 判据本身的对错 —— 「sin(x)/x 在 x=0 是洞、1/x 不是洞」—— 没人锁过。
// 判据写错的后果很隐蔽：要么把极点误判成洞（把本来没问题的预设判失败），
// 要么把洞放过去（预设里 0/0 漏补极限值，画面上缺一小截，没人知道）。
//
// 实现放在 preset-audit.mjs 里（那里才是用它的地方），本测试用
// 「把函数源码抠出来 eval」的办法直接测那一份代码 —— 判据改了，这里跟着变，
// 不会出现「测试里抄了一份、两边慢慢走偏」。
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

// 从 preset-audit.mjs 里把要测的函数抠出来（按大括号配平找函数体）
function grab(name) {
  const src = fs.readFileSync(path.join(dir, 'preset-audit.mjs'), 'utf8');
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`preset-audit.mjs 里找不到 ${name}() —— 判据改名了，这里要跟着改`);
  let depth = 0, opened = false;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') { depth++; opened = true; }
    else if (src[j] === '}') {
      depth--;
      if (opened && depth === 0) return src.slice(i, j + 1);
    }
  }
  throw new Error(`${name}() 的函数体没闭合`);
}
const sandbox = { Math, Number };
vm.createContext(sandbox);
vm.runInContext(`${grab('isolatedNaN')}\n${grab('holeIsRemovable')}`, sandbox);
const { isolatedNaN, holeIsRemovable } = sandbox;

const { parseFormula, runtime } = await import('../src/lib/expr.js');
const RT = runtime();
function fn(text, kind = 'cartesian', role = '') {
  const r = parseFormula(text, { mode: 'auto', kind, role });
  if (!r.ok) throw new Error(`${text} 解析失败：${r.error?.msg}`);
  return (scope) => {
    try { const v = r.fn(scope, RT); return typeof v === 'number' ? v : NaN; }
    catch { return NaN; }
  };
}

let pass = 0, fail = 0;
function ok(cond, name, extra = '') {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? '  — ' + extra : ''}`); }
}

// ① 孤立的 NaN 才是洞：整段非有限值（定义域之外）不算
{
  const f = fn('1/x');
  const vals = [-1, -0.5, 0, 0.5, 1].map((x) => f({ x }));
  ok(!Number.isNaN(vals[2]), '1/x 在 x=0 是 ±Infinity 不是 NaN（无限大不是洞）');
  ok(isolatedNaN(vals).length === 0, 'Infinity 不被当成洞');
  const g = fn('sqrt(x)');           // x<0 无实数解 → 一整段 NaN
  const vals2 = [-1, -0.5, 0, 0.5, 1].map((x) => g({ x }));
  ok(isolatedNaN(vals2).length === 0, '一整段 NaN（定义域之外）不算洞');
  const h = fn('sin(x)/x');
  const vals3 = [-1, 0, 1].map((x) => h({ x }));
  ok(isolatedNaN(vals3).length === 1, '前后都有限值的孤立 NaN 才是洞');
}

// ② 可去奇点 = 洞；极点 = 不是洞
{
  const sinc = fn('sin(x)/x');
  ok(holeIsRemovable([sinc], {}, 0, 1e-5, 'x') === true,
    'sin(x)/x 在 x=0 是可去奇点 ⇒ 算洞（0/0 没补极限值）');
  const inv = fn('1/x');
  ok(holeIsRemovable([inv], {}, 0, 1e-5, 'x') === false,
    '1/x 在 x=0 是极点 ⇒ 不算洞（曲线真的冲向无穷远）');
  const sign = fn('abs(x)/x');
  ok(holeIsRemovable([sign], {}, 0, 1e-5, 'x') === false,
    'abs(x)/x 在 x=0 两侧极限不同 ⇒ 不算洞');
}

// ③ 参数方程：看**出问题的那个分量**，别看另一个
//    （x(t) 连续、y(t) 在 t=0 是 0/0 —— 只看 fx 会把这个洞放过去）
{
  const fx = fn('t', 'parametric', 'x');
  const fy = fn('sin(t)/t', 'parametric', 'y');
  ok(holeIsRemovable([fx], {}, 0, 1e-5, 't') === false,
    '只有 x(t) 时，y 的洞看不出来（这正是要避免的漏报）');
  ok(holeIsRemovable([fx, fy], {}, 0, 1e-5, 't') === true,
    'x(t) 连续、y(t) 是 0/0 ⇒ 仍然是洞');
  const gx = fn('sin(t)/t', 'parametric', 'x');
  const gy = fn('t', 'parametric', 'y');
  ok(holeIsRemovable([gx, gy], {}, 0, 1e-5, 't') === true,
    'x(t) 是 0/0、y(t) 连续 ⇒ 同样是洞');
}

// ④ 采样点数的奇偶必须都有（锁住审计里的一个盲区）
//    渲染器的采样点数 n = round(宽×1.4)，画布 967 宽时 n=1354（**偶数**）；
//    审计原来只取四个奇数（701/1001/1355/2001）—— 洞只有在采样点正好落在
//    奇点坐标上时才露馅，奇数 n 与偶数 n 的采样点位置不同：非中点位置的洞
//    （sin(π(x-1))/(x-1)，洞在 x=1）会被四个奇数全部漏掉，渲染器却正好命中。
{
  const src = fs.readFileSync(path.join(dir, 'preset-audit.mjs'), 'utf8');
  const m = /HOLE_SAMPLE_COUNTS\s*=\s*\[([^\]]+)\]/.exec(src);
  ok(!!m, '审计里有 HOLE_SAMPLE_COUNTS');
  if (m) {
    const counts = m[1].split(',').map((x) => Number(x.trim())).filter(Number.isFinite);
    ok(counts.some((n) => n % 2 === 0), '洞检测的采样点数里有偶数（渲染器用的是偶数 n=1354）', counts.join(','));
    ok(counts.some((n) => n % 2 === 1), '洞检测的采样点数里有奇数', counts.join(','));
  }
}

// ⑤ 每一条预设都要真的被洞检查覆盖到
//    以前这个文件只测判据函数本身，「所有预设都没洞」这件事只在审计里，
//    而审计的采样点数有盲区（见 ④）—— 两个文件合起来并没有形成完整保证。
//    这里用同一套判据把每一条预设稠密扫一遍：任何一条出现「可去奇点」
//    就算失败（0/0 没补极限值）。
{
  const { PRESETS } = await import('../src/app/state.js');
  const N = 1501;   // 稠密采样：洞再窄也逃不掉
  let checked = 0;
  const holes = [];
  for (const p of PRESETS) {
    const kind = p.kind || 'cartesian';
    const texts = (p.texts && p.texts.length ? p.texts : [p.text || '']).filter(Boolean);
    const v2 = p.view || {};
    const v3 = p.view3 || {};
    const scope = {};
    for (const [n, c] of Object.entries(p.params || {})) scope[n] = c.v;
    // 每条曲线各自编一份函数（参数方程要按角色分开编）
    const fns = [];
    for (const txt of texts) {
      try {
        const role = kind === 'parametric' ? (fns.length === 0 ? 'x' : 'y') : '';
        const r = parseFormula(txt, { mode: 'auto', kind, role });
        if (!r.ok) continue;
        fns.push((sc) => {
          try {
            const v = r.fn(sc, RT);
            return typeof v === 'number' ? v : NaN;
          } catch { return NaN; }
        });
      } catch { /* 解析不了的预设由审计负责报，这里跳过 */ }
    }
    if (!fns.length) continue;
    checked++;
    const key = kind === 'surface' ? 'x' : (kind === 'cartesian' ? 'x' : 't');
    const lo = kind === 'surface' ? (v3.xMin ?? -3) : (kind === 'cartesian' ? (v2.xMin ?? -10) : (v2.tMin ?? 0));
    const hi = kind === 'surface' ? (v3.xMax ?? 3) : (kind === 'cartesian' ? (v2.xMax ?? 10) : (v2.tMax ?? 6.283));
    const step = (hi - lo) / (N - 1) || 1;
    const vals = [];
    for (let i = 0; i < N; i++) {
      const v = fns[0]({ ...scope, [key]: lo + step * i });
      vals.push(Number.isFinite(v) ? v : NaN);
    }
    for (const i of isolatedNaN(vals)) {
      const coord = lo + step * i;
      if (holeIsRemovable(fns, scope, coord, step * 1e-3, key)) {
        holes.push(`${p.id} @ ${coord.toFixed(4)}`);
        break;
      }
    }
  }
  ok(checked >= 280, '每一条预设都被洞检查覆盖到', `覆盖 ${checked} / ${PRESETS.length}`);
  ok(holes.length === 0, '所有预设都没有未补极限值的洞', holes.slice(0, 5).join('、'));
}

console.log(fail ? `\n失败 ${fail} / ${pass + fail}` : `\n通过 ${pass} / ${pass + fail}`);
process.exit(fail ? 1 : 0);
