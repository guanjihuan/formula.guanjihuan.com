// 悬停读数与「画不出来的点」：Node 端回归（无需浏览器）
//
// 锁两件事：
//   ① 读数不许编：等比例轴把画面窗口撑大后，超出采样域的那段画面上根本没有曲线，
//      悬停读数却会报出边界处的值（x = 150 配 x = 10 处的 y）。
//      采样域之外一律不给读数。
//   ② 只剩一个有限点时曲线要看得见：moveTo 不落墨，一条曲线画不出任何线段时
//      画面上等于消失（此前只画网格，用户以为公式没画出来）。
//   ③ 极坐标 / 参数方程下重合的两条曲线要都报出来（此前只报全局最近的那一条）。
import { hoverQuery, renderScene } from '../src/render/scene.js';
import { makeArea, makeTransform } from '../src/render/plot2d.js';
import { tokens } from '../src/render/theme.js';

let pass = 0, fail = 0;
function ok(cond, name, extra = '') {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? '  — ' + extra : ''}`); }
}
const approx = (a, b, eps = 1e-9) => Number.isFinite(a) && Math.abs(a - b) <= eps;

// 画布替身：记录调用，够渲染一帧用
function mockCtx() {
  const calls = { arc: [], fillText: [], moveTo: 0, lineTo: 0 };
  const ctx = {
    canvas: { width: 1200, height: 700 },
    measureText: (t) => ({ width: String(t).length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
    translate() {}, scale() {}, rotate() {}, clip() {}, rect() {}, setTransform() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {},
    fillText(t, x, y) { calls.fillText.push({ t, x, y }); },
    moveTo() { calls.moveTo++; },
    lineTo() { calls.lineTo++; },
    arc(x, y, r) { calls.arc.push({ x, y, r }); },
  };
  ctx.fillStyle = ''; ctx.strokeStyle = ''; ctx.lineWidth = 1; ctx.font = '';
  ctx.textAlign = ''; ctx.textBaseline = ''; ctx.setLineDash = () => {};
  return { ctx, calls };
}

// ---------- ① 采样域之外不给读数 ----------
{
  const area = makeArea(1200, 700);
  // 等比例轴撑大后的画面窗口：x 方向比用户窗口宽得多
  const view = { xMin: -183, xMax: 183, yMin: -100, yMax: 100 };
  const tr = makeTransform(view, area);
  // 曲线只按用户窗口 [-10, 10] 采样（渲染层就是这么采的）
  const pts = [];
  for (let i = 0; i <= 100; i++) { const x = -10 + 20 * i / 100; pts.push(x, x * x); }
  const frame = {
    kind: 'cartesian', tr, area, view,
    curves: [{ pts, color: '#e5484d', label: 'x^2', dash: null }],
    xSample: { min: -10, max: 10, step: 20 / 100 },
  };
  const at = (wx) => area.l + (wx - view.xMin) / (view.xMax - view.xMin) * area.w;
  const yMid = area.t + area.h / 2;

  const inDom = hoverQuery(frame, at(0), yMid);
  ok(inDom && inDom.hits.length === 1 && approx(inDom.hits[0].value, 0, 1e-6),
    '悬停采样域内：读数就是该点的函数值', JSON.stringify(inDom?.hits));
  const edge = hoverQuery(frame, at(10), yMid);
  ok(edge && edge.hits.length === 1 && approx(edge.hits[0].value, 100, 1e-6),
    '悬停采样域边缘（x = 窗口端点）：仍然给读数', JSON.stringify(edge?.hits));
  // 采样域之外：画面上根本没有曲线，不该报数（此前报的是端点处的值）
  const outside = hoverQuery(frame, at(150), yMid);
  ok(outside === null, '悬停采样域之外：不编读数（此前报的是 x=10 处的 y）',
    JSON.stringify(outside?.hits));
}

// ---------- ② 极坐标：重合的两条曲线都要报出来 ----------
{
  const area = makeArea(1200, 700);
  const view = { xMin: -2, xMax: 2, yMin: -2, yMax: 2 };
  const tr = makeTransform(view, area);
  const ring = [];
  for (let i = 0; i <= 360; i++) { const a = i * Math.PI / 180; ring.push(Math.cos(a), Math.sin(a)); }
  const frame = {
    kind: 'polar', tr, area, view,
    curves: [
      { pts: ring, color: '#e5484d', label: 'r=1', dash: null },
      { pts: ring, color: '#3b82f6', label: 'r=-1', dash: null },
    ],
  };
  const hv = hoverQuery(frame, tr.sx(1), tr.sy(0));
  ok(hv && hv.hits.length === 2, '极坐标：重合的两条曲线都进读数', JSON.stringify(hv?.hits?.map((h) => h.label)));
}

// ---------- ③ 只剩一个有限点时，曲线要看得见 ----------
{
  const { ctx, calls } = mockCtx();
  const tok = tokens('light');
  const state = {
    kind: 'cartesian',
    view2d: { xMin: -1, xMax: 1, yMin: -1, yMax: 1, autoY: true, tMin: 0, tMax: 6.283 },
    style: { legend: false, grid: false, minor: false, labels: false, lineWidth: 2, equalAspect: false, trace: 'off' },
  };
  // 一个只有一个有限点的曲线：只有最后一个采样点（x = 1）有值，其余是 NaN
  const fn = (s) => (s.x > 0.9995 ? 1 : NaN);
  const compiled = [{ ok: true, plot: { visible: true, text: 'f' }, results: [{ fn, params: [] }] }];
  renderScene(ctx, 1200, 700, state, { x: 0 }, compiled, tok, {});
  ok(calls.arc.length === 1, '只有一个有限点时把该点画出来（此前整条曲线在画面上消失）',
    `arc×${calls.arc.length}`);
}

// ---------- ④ 极坐标的读数是 r（这条公式的输出），不是世界坐标 y ----------
{
  const area = makeArea(1200, 700);
  const view = { xMin: -2, xMax: 2, yMin: -2, yMax: 2 };
  const tr = makeTransform(view, area);
  const tMin = 0, tMax = 2 * Math.PI;
  const n = 360;
  const RAD = 1.5;
  const ring = [];
  for (let i = 0; i < n; i++) {
    const th = tMin + (tMax - tMin) * (i / (n - 1));
    ring.push(RAD * Math.cos(th), RAD * Math.sin(th));
  }
  const frame = {
    kind: 'polar', tr, area, view,
    curves: [{ pts: ring, color: '#e5484d', label: '1.5', dash: null }],
    tSample: { min: tMin, max: tMax },
  };
  // 悬停在 θ=0 处（世界点 (1.5, 0)）：读数必须是 r = 1.5
  const hv = hoverQuery(frame, tr.sx(RAD), tr.sy(0));
  ok(hv && hv.hits.length === 1 && approx(hv.hits[0].value, RAD, 1e-6),
    '极坐标：读数是 r（此前报的是世界 y，r=1 时显示「1: 0」）', JSON.stringify(hv?.hits));
  // 换一个角度也一样的量
  const hv2 = hoverQuery(frame, tr.sx(-RAD), tr.sy(0));
  ok(hv2 && hv2.hits.length === 1 && approx(hv2.hits[0].value, RAD, 1e-6),
    '极坐标：θ=π 处的读数仍是 r', JSON.stringify(hv2?.hits));
}

console.log(`\n通过 ${pass} / ${pass + fail}`);
if (fail) process.exit(1);
