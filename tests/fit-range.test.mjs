// 定界（fitRange）的选值路径自检：node tests/fit-range.test.mjs
//
// fitRange 原来把全部样点排一遍序再取 1%/99% 分位；改成 O(n) 的「选第 k 小」
// 之后，必须证明两条路径给出的分位与最终窗口**逐位相同** ——
// 分位差一点点，窗口就会在「撑开/收回」之间来回抖（画面上一帧高一帧矮）。
//
// 所以这里拿「排序取下标」的旧算法当参照，随机数据 + 边界数据逐个对拍。
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

const { fitRange } = await import('../src/app/model.js');
const { robustZRange } = await import('../src/render/plot3d.js');

// ---- 参照实现：改动前的 fitRange（整表排序 + 取分位） ----
const POLE_EPS = 1e-9;
const POLE_K = 4;
function fitRangeRef(arr) {
  if (arr.length < 8) return null;
  const sorted = arr.slice().sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
  const q01 = q(0.01), q99 = q(0.99);
  let lo = q01, hi = q99;
  const negligible = Math.max(Math.abs(q01), Math.abs(q99)) * POLE_EPS;
  const isPole = (i) => {
    const v = arr[i];
    const p = i > 0 ? arr[i - 1] : undefined;
    const n = i + 1 < arr.length ? arr[i + 1] : undefined;
    if (p === undefined || n === undefined) {
      const nb = p !== undefined ? Math.abs(p) : (n !== undefined ? Math.abs(n) : 0);
      return nb > negligible && Math.abs(v) > POLE_K * nb;
    }
    return p * n < 0;
  };
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] >= q01 && arr[i] <= q99) continue;
    if (isPole(i)) continue;
    if (arr[i] < lo) lo = arr[i];
    if (arr[i] > hi) hi = arr[i];
  }
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
function same(a, b) {
  if (a === null || b === null) return a === b;
  return Object.is(a[0], b[0]) && Object.is(a[1], b[1]);
}

// 确定性随机（同样的种子 → 同样的数据，失败可复现）
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const r = rng(20261126);

// ---- 1. 随机数据对拍：多种长度、多种分布 ----
let checked = 0;
for (const n of [8, 9, 12, 50, 137, 400, 999, 2400]) {
  for (let t = 0; t < 12; t++) {
    const arr = [];
    for (let i = 0; i < n; i++) {
      const kind = t % 4;
      if (kind === 0) arr.push(r() * 10 - 5);                       // 均匀
      else if (kind === 1) arr.push((r() * 2 - 1) ** 3);             // 尖峰偏斜
      else if (kind === 2) arr.push(Math.round(r() * 4) / 2);       // 大量重复值
      else arr.push(r() < 0.5 ? 0 : (r() < 0.5 ? 1 : 1e6));         // 零/一/巨值
    }
    const a = fitRange(arr);
    const b = fitRangeRef(arr);
    ok(same(a, b), `随机对拍 n=${n} t=${t}`, `新 ${JSON.stringify(a)} vs 旧 ${JSON.stringify(b)}`);
    checked++;
  }
}

// ---- 2. 边界数据 ----
const edges = [
  ['全是同一个值', new Array(50).fill(3)],
  ['全零', new Array(50).fill(0)],
  ['负数为主', Array.from({ length: 60 }, (_, i) => -100 + i * 0.5)],
  ['末位一个尖峰', [...new Array(49).fill(1), 1e6]],
  ['首位一个尖峰', [1e6, ...new Array(49).fill(1)]],
  ['正负交替（处处穿零）', Array.from({ length: 40 }, (_, i) => (i % 2 ? 1 : -1))],
  ['两簇相距极远', [...new Array(30).fill(0.001), ...new Array(30).fill(1e5)]],
  ['恰好 8 个（全命中下界）', [1, 2, 3, 4, 5, 6, 7, 8]],
  ['7 个（少于下界）', [1, 2, 3, 4, 5, 6, 7]],
  ['空数组', []],
];
for (const [name, arr] of edges) {
  const a = fitRange(arr);
  const b = fitRangeRef(arr);
  ok(same(a, b), `边界：${name}`, `新 ${JSON.stringify(a)} vs 旧 ${JSON.stringify(b)}`);
  checked++;
}

// ---- 3. 原数组不被就地改写（极点判定靠采样顺序） ----
{
  const arr = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8, 9, 7, 9, 3];
  const copy = arr.slice();
  fitRange(arr);
  ok(arr.every((v, i) => Object.is(v, copy[i])), 'fitRange 不改写传入的数组');
}

// ---- 4. 3D 的 z 窗口（robustZRange）同样从「排序取分位」换成了「选第 k 小」 ----
// 参照实现：改动前的 robustZRange（整表排序 + 取分位）
function robustZRangeRef(zs, stride) {
  const idxs = [];
  for (let k = 0; k < zs.length; k++) if (Number.isFinite(zs[k])) idxs.push(k);
  if (!idxs.length) return null;
  const vals = idxs.map((k) => zs[k]).sort((a, b) => a - b);
  const q = (p) => vals[Math.min(vals.length - 1, Math.max(0, Math.round(p * (vals.length - 1))))];
  const q01 = q(0.01), q99 = q(0.99);
  let lo = q01, hi = q99;
  const at = (i, j) => (i < 0 || j < 0 || i >= stride || j >= stride ? undefined : zs[j * stride + i]);
  for (const k of idxs) {
    const v = zs[k];
    if (v >= q01 && v <= q99) continue;
    const i = k % stride, j = (k - i) / stride;
    const nb = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)];
    if (nb.some((n) => n !== undefined && !Number.isFinite(n))) continue;
    const fin = nb.filter((n) => Number.isFinite(n));
    const xl = nb[0], xr = nb[1], yd = nb[2], yu = nb[3];
    if (Number.isFinite(xl) && Number.isFinite(xr) && xl * xr < 0) continue;
    if (Number.isFinite(yd) && Number.isFinite(yu) && yd * yu < 0) continue;
    const edge = xl === undefined || xr === undefined || yd === undefined || yu === undefined;
    if (edge && fin.length >= 2) {
      let mx = 0;
      for (const n of fin) mx = Math.max(mx, Math.abs(n));
      if (mx > 0 && Math.abs(v) > 8 * mx && fin.every((n) => n * v > 0)) continue;
    }
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

{
  const stride = 9;
  const grids = [
    ['平滑曲面', (x, y) => Math.sin(x) * Math.cos(y)],
    ['高斯丘（窄峰）', (x, y) => Math.exp(-((x - 0.3) ** 2 + (y + 0.2) ** 2) / 0.02)],
    ['原点奇点', (x, y) => 1 / (x * x + y * y)],
    ['带洞', (x, y) => (Math.abs(x) < 0.2 && Math.abs(y) < 0.2 ? NaN : x * y)],
    ['常数', () => 4],
    ['负值为主', (x, y) => -2 - x * y],
  ];
  for (const [name, f] of grids) {
    const zs = new Float64Array(stride * stride);
    for (let j = 0; j < stride; j++) {
      for (let i = 0; i < stride; i++) {
        const x = -3 + (6 * i) / (stride - 1);
        const y = -3 + (6 * j) / (stride - 1);
        zs[j * stride + i] = f(x, y);
      }
    }
    const a = robustZRange(zs, stride);
    const b = robustZRangeRef(zs, stride);
    ok(same(a, b), `3D z 窗口对拍：${name}`, `新 ${JSON.stringify(a)} vs 旧 ${JSON.stringify(b)}`);
  }
  // 全非有限 → 没有窗口
  const nanGrid = new Float64Array(stride * stride).fill(NaN);
  ok(robustZRange(nanGrid, stride) === null && robustZRangeRef(nanGrid, stride) === null,
    '3D z 窗口：全 NaN 时返回 null');
}

console.log(`通过 ${pass} / ${pass + fail}`);
if (fail) {
  console.log(failures.slice(0, 10).join('\n'));
  console.log(`失败 ${fail} / ${checked}`);
  process.exit(1);
}
