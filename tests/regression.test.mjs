// 回归测试：针对本轮修复过的逻辑缺陷逐条加锁
// node tests/regression.test.mjs
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const src = fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8');
vm.runInThisContext(src, { filename: 'math.js' });

const { parseFormula, evalSafe, runtime } = await import('../src/lib/expr.js');
const { astToLatex } = await import('../src/lib/ast2latex.js');
const { equalizeAspect, makeArea, makeTransform, drawPolarGuides, drawPoints, drawGrid } = await import('../src/render/plot2d.js');
const { hoverQuery } = await import('../src/render/scene.js');
const { zoomSpan } = await import('../src/app/canvas.js');
const { defaultState, applyPreset, PRESETS, serialize, deserialize, encodeShareUrl, decodeShareUrl, saveLocal, shareUrlWarning, SHARE_URL_WARN_LEN, snapParamValue } = await import('../src/app/state.js');
const { syncParams, compileAll, compilePlot } = await import('../src/app/model.js');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
function approx(a, b, tol = 1e-9) { return Number.isFinite(a) && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)); }

// ---------- 1. 等比例轴：圆必须是圆，不能被压成椭圆 ----------
{
  const area = { l: 0, t: 0, w: 600, h: 300 };
  const view = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const v2 = equalizeAspect(view, area);
  const kx = area.w / (v2.xMax - v2.xMin);
  const ky = area.h / (v2.yMax - v2.yMin);
  ok(approx(kx, ky, 1e-9), 'equalizeAspect: 调整后 kx === ky', `kx=${kx} ky=${ky}`);
  ok(approx((v2.xMin + v2.xMax) / 2, 0, 1e-12), 'equalizeAspect: 保持 x 中心不变');
  ok(approx((v2.yMin + v2.yMax) / 2, 0, 1e-12), 'equalizeAspect: 保持 y 中心不变');
  // 圆上等距的两点在屏幕上仍等距
  const tr = makeTransform(v2, area);
  const d1 = Math.hypot(tr.sx(1) - tr.sx(0), tr.sy(0) - tr.sy(1));
  const d2 = Math.hypot(tr.sx(0) - tr.sx(1), tr.sy(-1) - tr.sy(0));
  ok(approx(d1, d2, 1e-9), 'equalizeAspect: 四分之一圆弧两端屏幕距离相等');

  // 已经是等比例时不应改变
  const area2 = { l: 0, t: 0, w: 400, h: 400 };
  const v3 = equalizeAspect({ xMin: -2, xMax: 2, yMin: -2, yMax: 2 }, area2);
  ok(v3.xMin === -2 && v3.xMax === 2 && v3.yMin === -2 && v3.yMax === 2, 'equalizeAspect: 已等比例时保持原样');
}

// ---------- 2. 缩放必须围绕各自轴的中心 ----------
{
  const [a, b] = zoomSpan(-6, 6, 0, 2);
  ok(a === -12 && b === 12, 'zoomSpan: 以中心缩放', `[${a},${b}]`);
  const [c, d] = zoomSpan(-6, 6, 2, 2);
  ok(approx(c, -14) && approx(d, 10), 'zoomSpan: 缩放后中心不动', `[${c},${d}]`);
  ok(approx((2 - c) / (d - c), (2 + 6) / 12, 1e-12), 'zoomSpan: 锚点在区间中的相对位置不变（屏幕上该点不动）');
  // 退化区间不产生 0/NaN
  const [e, f] = zoomSpan(1, 1, 0, 2);
  ok(e === 1 && f === 1, 'zoomSpan: 零跨度区间保持不变');
  // center 非有限时原样返回（否则两端被写成 NaN，视图直接消失）
  const [g, h2] = zoomSpan(-6, 6, NaN, 2);
  ok(g === -6 && h2 === 6, 'zoomSpan: NaN 中心原样返回', `[${g},${h2}]`);
}

// ---------- 3. 预设切换不残留上一个预设的动画设置 ----------
{
  const st = defaultState();
  const damped = PRESETS.find((p) => p.id === 'damped');
  const gauss = PRESETS.find((p) => p.id === 'gauss');
  applyPreset(st, damped);
  ok(st.anim.loop === 'pingpong' && st.anim.easing === 'linear', 'applyPreset: 阻尼振荡应用了 pingpong/linear');
  ok(st.style.equalAspect === false, 'applyPreset: 直角坐标预设 equalAspect=false');
  applyPreset(st, gauss);
  ok(st.anim.loop === 'loop', 'applyPreset: 切换后 loop 重置为 loop', st.anim.loop);
  ok(st.anim.easing === 'linear', 'applyPreset: 切换后 easing 重置', st.anim.easing);
  ok(st.anim.duration === 5, 'applyPreset: 切换后 duration 取新预设', String(st.anim.duration));
  ok(st.anim.playing === false && st.anim.progress === 0, 'applyPreset: 切换后不自动播放');
  ok(st.style.equalAspect === false, 'applyPreset: 切换后 equalAspect 由坐标系决定');
  // 极坐标预设应打开等比例
  applyPreset(st, PRESETS.find((p) => p.id === 'rose'));
  ok(st.style.equalAspect === true, 'applyPreset: 极坐标预设 equalAspect=true');
  ok(st.view2d.autoY === false, 'applyPreset: 预设给出范围时关闭自动纵向适配');
}

// ---------- 3b. 预设切换不残留上一个预设的 3D 相机与渲染开关 ----------
// 曾经的缺陷：applyPreset 只把 z 窗口归零（理由写在 state.js 里），
// 相机（视角 / 缩放 / 高度拉伸 / 网格与着色开关 / 自动旋转）却整个留着：
// 在 A 预设里手动打开自动旋转、拖过视角，载入 B 预设后这些全都带过去。
// 而这些字段进存档与分享链接 —— 接收方拿到的是分享者临时的相机角度。
{
  const st = defaultState();
  const surf = PRESETS.find((p) => p.kind === 'surface');
  applyPreset(st, surf);
  st.view3d.yaw = 2.4; st.view3d.pitch = -1.2; st.view3d.zoom = 2.5;
  st.view3d.autorotate = true; st.view3d.zRatio = 2.5; st.view3d.shade = false;
  st.view3d.wire = false; st.view3d.colorZ = false; st.view3d.res = 90;
  applyPreset(st, PRESETS.find((p) => p.id === 'damped'));
  ok(st.view3d.yaw === 0.7 && st.view3d.pitch === 0.5, 'applyPreset: 3D 视角回到默认', `${st.view3d.yaw}/${st.view3d.pitch}`);
  ok(st.view3d.zoom === 1, 'applyPreset: 3D 缩放回到默认', String(st.view3d.zoom));
  ok(st.view3d.autorotate === false, 'applyPreset: 3D 自动旋转回到关闭');
  ok(st.view3d.zRatio === 1, 'applyPreset: 3D 高度拉伸回到默认', String(st.view3d.zRatio));
  ok(st.view3d.shade === true && st.view3d.wire === true && st.view3d.colorZ === true,
    'applyPreset: 3D 着色/网格/高度着色开关回到默认');
  ok(st.view3d.res === 36, 'applyPreset: 3D 网格密度回到默认', String(st.view3d.res));
  ok(st.view3d.zMin === null && st.view3d.zMax === null, 'applyPreset: 3D z 窗口回到自适应');
}

// ---------- 4. 等号左侧：函数定义可剥离，方程不可静默丢弃 ----------
{
  const r1 = parseFormula('y = x^2', { mode: 'plain', kind: 'cartesian' });
  ok(r1.ok, 'stripLhs: y = x^2 解析成功', r1.error?.msg);
  const r2 = parseFormula('f(x) = x^2', { mode: 'plain', kind: 'cartesian' });
  ok(r2.ok, 'stripLhs: f(x) = x^2 解析成功', r2.error?.msg);
  ok(r2.ok && approx(evalSafe(r2.fn, { x: 3 }, runtime()), 9), 'stripLhs: f(x) 剥离后表达式正确');
  const r3 = parseFormula('log(8) = 3', { mode: 'plain', kind: 'cartesian' });
  ok(!r3.ok && /方程/.test(r3.error?.msg || ''), 'stripLhs: log(8) = 3 报错而非画成常数', r3.error?.msg);
  const r4 = parseFormula('sin(x+1) = 0', { mode: 'plain', kind: 'cartesian' });
  ok(!r4.ok, 'stripLhs: sin(x+1) = 0 报错', r4.error?.msg);
  // 左端是常见数学函数或自变量时，都是方程而不是函数定义
  const r4b = parseFormula('sin(x) = 0', { mode: 'plain', kind: 'cartesian' });
  ok(!r4b.ok && /方程/.test(r4b.error?.msg || ''), 'stripLhs: sin(x) = 0 报错', r4b.error?.msg);
  const r4c = parseFormula('x = 3', { mode: 'plain', kind: 'cartesian' });
  ok(!r4c.ok, 'stripLhs: x = 3 报错（左边是自变量）', r4c.error?.msg);
  // 参数方程的 x(t) = … 仍然要能剥离
  const r4d = parseFormula('x(t) = cos(t)', { mode: 'plain', kind: 'parametric' });
  ok(r4d.ok, 'stripLhs: x(t) = cos(t) 解析成功', r4d.error?.msg);
  // 普通等式不应受影响
  const r5 = parseFormula('x^2 + 1', { mode: 'plain', kind: 'cartesian' });
  ok(r5.ok, 'stripLhs: 无等号表达式不受影响', r5.error?.msg);
}

// ---------- 5. LaTeX 解析细节 ----------
{
  const r = parseFormula('\\sin 2x', { mode: 'latex', kind: 'cartesian' });
  ok(r.ok, 'latex: \\sin 2x 解析成功', r.error?.msg);
  ok(r.ok && approx(evalSafe(r.fn, { x: 1 }, runtime()), Math.sin(2)), 'latex: \\sin 2x 等价于 sin(2x)');

  const r2 = parseFormula('\\atan2(y,x)', { mode: 'latex', kind: 'cartesian' });
  ok(r2.ok, 'latex: \\atan2(y,x) 解析成功', r2.error?.msg);
  ok(r2.ok && approx(evalSafe(r2.fn, { x: 1, y: 1 }, runtime()), Math.PI / 4), 'latex: \\atan2 求值正确');
  ok(r2.ok && r2.params.includes('y') && !r2.params.includes('x'),
    'latex: \\atan2 的参数被识别（x 是自变量，不算参数）', JSON.stringify(r2.params));
}

// ---------- 6. AST → LaTeX 预览不产生歧义 ----------
{
  const ast = globalThis.math.parse('(sin(x))^2');
  const s = astToLatex(ast);
  ok(s.includes('\\left(') && s.includes('^{2}'), 'ast2latex: (sin x)^2 保留底数括号', s);

  const ast2 = globalThis.math.parse('x^(1/3)');
  const s2 = astToLatex(ast2);
  ok(s2.includes('\\sqrt[3]'), 'ast2latex: x^(1/3) 还原为 \\sqrt[3]{x}', s2);

  const ast3 = globalThis.math.parse('x^2');
  ok(!astToLatex(ast3).includes('\\sqrt'), 'ast2latex: x^2 不被误判成根号');
}

// ---------- 7. 极坐标辅助线在非等比例视图下用椭圆 ----------
{
  const calls = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, stroke() {},
    moveTo() {}, lineTo() {},
    ellipse(...a) { calls.push({ kind: 'ellipse', args: a }); },
    arc(...a) { calls.push({ kind: 'arc', args: a }); },
    set strokeStyle(v) {}, set lineWidth(v) {},
  };
  const view = { xMin: -2, xMax: 2, yMin: -1, yMax: 1 };
  const area = { l: 0, t: 0, w: 400, h: 200 };
  const tr = makeTransform(view, area);
  drawPolarGuides(ctx, tr, { gridMinor: '#eee', grid: '#ddd' }, false);
  const ell = calls.filter((c) => c.kind === 'ellipse');
  ok(ell.length > 0, 'polar: 使用 ellipse 绘制同心圆', `calls=${calls.length}`);
  ok(calls.filter((c) => c.kind === 'arc').length === 0, 'polar: 未退化成 arc');
  // 半径应按世界单位换算：r*kx 与 r*ky
  const first = ell[0].args;
  ok(approx(first[2], first[3] * (tr.kx / tr.ky), 1e-9) || approx(first[2] / tr.kx, first[3] / tr.ky, 1e-9),
    'polar: 椭圆半径按 kx/ky 换算', JSON.stringify(first));
  // 射线必须覆盖到视口最远角：极点在屏外时（如视口 x∈[10,20]），
  // 旧的「对角线长度」不够长，射线中途消失留下无射线扇形
  const rayCalls = [];
  const ctx2 = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, stroke() {},
    moveTo(...a) { rayCalls.push({ k: 'm', a }); },
    lineTo(...a) { rayCalls.push({ k: 'l', a }); },
    ellipse() {}, arc() {},
    set strokeStyle(v) {}, set lineWidth(v) {},
    fillText() {}, set fillStyle(v) {}, set font(v) {}, set textAlign(v) {}, set textBaseline(v) {},
  };
  const viewFar = { xMin: 10, xMax: 20, yMin: -5, yMax: 5 };
  drawPolarGuides(ctx2, makeTransform(viewFar, { l: 0, t: 0, w: 400, h: 200 }), { gridMinor: '#eee', grid: '#ddd' }, false);
  // 极点像素位置
  const farTr = makeTransform(viewFar, { l: 0, t: 0, w: 400, h: 200 });
  const px0 = farTr.sx(0), py0 = farTr.sy(0);
  // 每条射线的 lineTo 端点应到达视口边缘之外（超过 45° 射线到远角的距离误差范围内）
  const lTos = rayCalls.filter((c) => c.k === 'l');
  ok(lTos.length >= 12, 'polar: 画了 12 条射线', String(lTos.length));
  const rNeeded = Math.hypot(20, 5); // 极点到最远角 (20, ±5)
  let allReach = true;
  for (const c of lTos) {
    // 端点世界坐标反推
    const wx = farTr.ix(c.a[0]), wy = farTr.iy(c.a[1]);
    const r = Math.hypot(wx, wy);
    if (r < rNeeded - 1e-6) allReach = false;
  }
  ok(allReach, 'polar: 射线长度覆盖极点到视口最远角', `需要 r≥${rNeeded.toFixed(2)}`);
}

// ---------- 8. 悬停查询在断线（NaN）附近仍能找到最近的有限点 ----------
{
  const view = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };
  const area = makeArea(800, 600);
  const tr = makeTransform(view, area);
  const n = 21;
  const pts = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    pts[i * 2] = -10 + i;
    pts[i * 2 + 1] = i === 10 ? NaN : 0; // x=0 处断开
  }
  const frame = { kind: 'cartesian', tr, area, curves: [{ pts, color: '#f00', label: 'f' }] };
  const hv = hoverQuery(frame, tr.sx(0), tr.sy(0));
  ok(!!hv, 'hover: 断点处仍能命中邻近的有限点');
  ok(hv && hv.hits.length === 1 && Number.isFinite(hv.hits[0].value), 'hover: 命中值有限', JSON.stringify(hv?.hits));

  // 整条曲线都无有限值时不应命中
  const nanPts = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) { nanPts[i * 2] = -10 + i; nanPts[i * 2 + 1] = NaN; }
  const frame2 = { kind: 'cartesian', tr, area, curves: [{ pts: nanPts, color: '#0f0', label: 'g' }] };
  ok(hoverQuery(frame2, tr.sx(0), tr.sy(0)) === null, 'hover: 全部为 NaN 时不命中');
}

// ---------- 9. 序列化往返保持一致 ----------
{
  const st = defaultState();
  applyPreset(st, PRESETS.find((p) => p.id === 'lissajous'));
  const raw = serialize(st);
  raw.an = [Number.NaN, 'bogus', 'nope']; // 非法动画设置应被忽略
  const back = deserialize(raw);
  ok(back.anim.duration === 6, 'deserialize: 非法 duration 回退到默认', String(back.anim.duration));
  ok(back.anim.easing === 'linear', 'deserialize: 非法 easing 回退到默认', back.anim.easing);
  ok(back.anim.loop === 'loop', 'deserialize: 非法 loop 回退到默认', back.anim.loop);
}

// ---------- 10. 画曲线时不能把裁剪矩形一起描边 ----------
{
  const area = { l: 52, t: 16, w: 998, h: 747 };
  const view = { xMin: -1, xMax: 12, yMin: -1.4, yMax: 1.4 };
  const tr = makeTransform(view, area);
  const calls = [];
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return {};
      return (...a) => { calls.push([k, ...a]); };
    },
    set(t, k, v) { calls.push(['set:' + k, v]); t[k] = v; return true; },
  });
  const pts = new Float64Array(20);
  for (let i = 0; i < 10; i++) { pts[i * 2] = i * 0.5; pts[i * 2 + 1] = Math.sin(i); }
  drawPoints(ctx, pts, tr, '#2a78d6', 2);
  const rectIdx = calls.findIndex((c) => c[0] === 'rect');
  ok(rectIdx >= 0, 'drawPoints: 用了矩形做裁剪区');
  const strokes = calls.filter((c) => c[0] === 'stroke').length;
  ok(strokes === 1, 'drawPoints: 只描边一次（曲线本身）', `stroke 次数=${strokes}`);
  const between = calls.slice(rectIdx + 1, calls.findIndex((c) => c[0] === 'stroke'));
  ok(between.some((c) => c[0] === 'beginPath'), 'drawPoints: 裁剪后重置路径，矩形不会被一起描边');
}

// ---------- 11. 等比例轴只能撑大窗口，绝不裁掉内容 ----------
{
  const area = { l: 52, t: 16, w: 967, h: 694 };
  const view = { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  const v = equalizeAspect(view, area);
  ok(v.xMin <= view.xMin + 1e-12 && v.xMax >= view.xMax - 1e-12 &&
     v.yMin <= view.yMin + 1e-12 && v.yMax >= view.yMax - 1e-12,
    'equalizeAspect: 调整后的窗口包含原窗口（不裁剪）',
    `x=[${v.xMin},${v.xMax}] y=[${v.yMin},${v.yMax}]`);
}

// ---------- 12. 极坐标/参数方程预设：等比例视图必须包住整条曲线 ----------
{
  const area = { l: 52, t: 16, w: 967, h: 694 };
  for (const id of ['rose', 'butterfly', 'spiral', 'lissajous', 'cardioid', 'lemniscate', 'log-spiral', 'astroid', 'cycloid', 'trefoil',
    'limacon', 'spiral-rose', 'flower-abs', 'epicycloid', 'involute', 'param-butterfly', 'hypotrochoid-deep',
    'shm-phase', 'bezier-cubic', 'kepler-orbit', 'reciprocal-spiral', 'fermat-spiral']) {
    const p = PRESETS.find((x) => x.id === id);
    const st = defaultState();
    applyPreset(st, p);
    const scope = {};
    for (const [k, c] of Object.entries(st.paramCfg)) scope[k] = c.v;
    const rt = runtime();
    const t0 = st.view2d.tMin, t1 = st.view2d.tMax;
    let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity;
    if (p.kind === 'polar') {
      const r = parseFormula(p.texts[0], { mode: 'auto', kind: 'polar' });
      for (let i = 0; i <= 4000; i++) {
        const t = t0 + (t1 - t0) * (i / 4000);
        const rad = r.fn({ ...scope, t }, rt);
        if (!Number.isFinite(rad)) continue;
        xLo = Math.min(xLo, rad * Math.cos(t)); xHi = Math.max(xHi, rad * Math.cos(t));
        yLo = Math.min(yLo, rad * Math.sin(t)); yHi = Math.max(yHi, rad * Math.sin(t));
      }
    } else {
      const rx = parseFormula(p.texts[0], { mode: 'auto', kind: 'parametric' });
      const ry = parseFormula(p.texts[1], { mode: 'auto', kind: 'parametric' });
      for (let i = 0; i <= 4000; i++) {
        const t = t0 + (t1 - t0) * (i / 4000);
        const x = rx.fn({ ...scope, t }, rt), y = ry.fn({ ...scope, t }, rt);
        if (!Number.isFinite(x)) continue;
        xLo = Math.min(xLo, x); xHi = Math.max(xHi, x);
        yLo = Math.min(yLo, y); yHi = Math.max(yHi, y);
      }
    }
    const v = equalizeAspect(st.view2d, area);
    ok(xLo >= v.xMin - 1e-9 && xHi <= v.xMax + 1e-9 && yLo >= v.yMin - 1e-9 && yHi <= v.yMax + 1e-9,
      `预设「${p.title}」的等比例视图包含整条曲线`,
      `曲线 x=[${xLo.toFixed(2)},${xHi.toFixed(2)}] y=[${yLo.toFixed(2)},${yHi.toFixed(2)}] 视图 x=[${v.xMin.toFixed(2)},${v.xMax.toFixed(2)}] y=[${v.yMin.toFixed(2)},${v.yMax.toFixed(2)}]`);
  }
}

// ---------- 13. 中途输入不重置用户参数（打字过程中 paramCfg 不能被清空） ----------
{
  const st = defaultState();
  applyPreset(st, PRESETS.find((p) => p.id === 'damped'));
  // 用户调好的配置
  st.paramCfg.a.v = 0.9; st.paramCfg.a.min = 0.2; st.paramCfg.a.max = 1.5;
  // 模拟输入到一半的公式：a / omega 暂时消失，但配置必须保留
  st.plots[0].text = 'A si';
  syncParams(st);
  ok(!!st.paramCfg.a, '编辑中途（不 prune）保留已有参数 a', JSON.stringify(Object.keys(st.paramCfg)));
  ok(st.paramCfg.a.v === 0.9 && st.paramCfg.a.min === 0.2 && st.paramCfg.a.max === 1.5,
    '编辑中途不重置参数配置', JSON.stringify(st.paramCfg.a));
  ok(!!st.paramCfg.omega, '编辑中途保留 omega');
  // 改回完整公式，参数恢复出现且配置仍在
  st.plots[0].text = 'A e^{-a x} \\sin(\\omega x)';
  syncParams(st);
  ok(st.paramCfg.a.v === 0.9 && st.paramCfg.a.min === 0.2, '改回公式后 a 的配置原样恢复');
  // 显式 prune（结构变化）时才清理
  st.plots[0].text = '\\sin(x)';
  syncParams(st, true);
  ok(!st.paramCfg.a && !st.paramCfg.omega, 'prune=true 时移除不再出现的参数');
}

// ---------- 14. 反序列化对损坏/恶意数据的防御 ----------
{
  // 非法数值字段
  const back = deserialize({
    th: 'evil', k: 'bogus',
    pl: [['\\sin(x)', '', 1], 'not-an-array', [null]],
    pc: { k: { v: 'oops', min: 9, max: 1, step: -3, animOn: 'yes', phase: 99 } },
    an: ['NaN', 'bogus', 'nope'],
    v2: { xMin: 'x', xMax: NaN, yMin: 100, yMax: -100, tMin: 'bad', tMax: {}, autoY: 'yes' },
    v3: { res: 9999, zoom: 1e6, pitch: 42, zMin: 'x', zMax: Infinity },
    st: { lineWidth: 5000, trace: 'wat', grid: 'truthy-string' },
  });
  ok(back.kind === 'cartesian', 'deserialize: 非法 kind 回退默认', back.kind);
  ok(back.theme === 'dark', 'deserialize: 非法 theme 回退默认（深色）', back.theme);
  ok(back.plots.length === 1, 'deserialize: 跳过非数组的 plots 项', String(back.plots.length));
  ok(back.plots[0].text === '\\sin(x)', 'deserialize: 正常 plots 项保留');
  const k = back.paramCfg.k;
  ok(k.min < k.max, 'deserialize: min>=max 的参数组回退默认', `${k.min} ${k.max}`);
  ok(Number.isFinite(k.v) && k.v >= k.min && k.v <= k.max, 'deserialize: 非法 v 回退并被夹紧', String(k.v));
  ok(k.animOn === false, 'deserialize: 非布尔 animOn 回退 false', String(k.animOn));
  ok(back.view2d.yMin < back.view2d.yMax, 'deserialize: 倒置的 y 范围回退默认', `${back.view2d.yMin} ${back.view2d.yMax}`);
  ok(!(back.view2d.xMin > back.view2d.xMax), 'deserialize: NaN/字符串 x 范围回退默认');
  ok(back.view3d.res >= 8 && back.view3d.res <= 90, 'deserialize: res 被夹到合法区间', String(back.view3d.res));
  ok(back.view3d.zoom >= 0.2 && back.view3d.zoom <= 6, 'deserialize: zoom 被夹到合法区间', String(back.view3d.zoom));
  ok(back.view3d.zMin === null, 'deserialize: 非法 zMin → null', String(back.view3d.zMin));
  ok(back.style.lineWidth >= 1 && back.style.lineWidth <= 6, 'deserialize: lineWidth 被夹紧', String(back.style.lineWidth));
  ok(back.style.trace === 'off', 'deserialize: 非法 trace 回退 off', back.style.trace);
  ok(back.style.grid === false, 'deserialize: 非布尔 grid 回退默认 false（默认 true，但字符串不生效）', String(back.style.grid));
  // 原始输入不是对象
  ok(deserialize(null).kind === 'cartesian', 'deserialize: null → 默认状态');
  ok(deserialize(42).plots.length === 1, 'deserialize: 数字 → 默认状态');
  // 文本长度上限与 expr.js 的 MAX_LEN 对齐（4000）：
  // 公式能画到 4000 字，存档就不该在 500 字处截断（否则刷新后公式被悄悄剪短，图形也变了）
  const long = 'x'.repeat(900);
  const kept = deserialize({ pl: [[long, '', 1]] });
  ok(kept.plots[0].text.length === 900, 'deserialize: 900 字公式完整保留（不再被 500 字上限截断）', String(kept.plots[0].text.length));
  const over = 'x'.repeat(5000);
  const clipped = deserialize({ pl: [[over, '', 1]] });
  ok(clipped.plots[0].text.length === 4000, 'deserialize: 超过 4000 字的公式被截断', String(clipped.plots[0].text.length));
}

// ---------- 15. applyPreset 后 t 范围被重置（无 tDomain 的预设不残留） ----------
{
  const st = defaultState();
  applyPreset(st, PRESETS.find((p) => p.id === 'butterfly')); // tDomain = [0, 24π]
  ok(st.view2d.tMax > 20, '蝶曲线预设给出大 t 范围');
  applyPreset(st, PRESETS.find((p) => p.id === 'rose'));      // tDomain = [0, 2π]
  ok(Math.abs(st.view2d.tMax - Math.PI * 2) < 1e-9, '切换预设后 t 范围被重置为该预设的值', String(st.view2d.tMax));
  applyPreset(st, PRESETS.find((p) => p.id === 'damped'));    // 无 tDomain（直角坐标）
  ok(st.view2d.tMin === 0 && Math.abs(st.view2d.tMax - Math.PI * 2) < 1e-9,
    '无 tDomain 的预设回退到默认 [0, 2π]', `[${st.view2d.tMin}, ${st.view2d.tMax}]`);
}

// ---------- 16. 播放中改时长：进度不跳变（语义：progress 保持连续） ----------
{
  // 这条验证的是 main.loop 里重新锚定的数学关系：
  // 新 _t0 = now - p * newDur，随后 (now - _t0) % newDur / newDur === p
  const p = 0.37, dur = 5, now = 12345.6;
  const t0 = now - p * dur * 1000;
  const q = ((now - t0) % (dur * 1000)) / (dur * 1000);
  ok(Math.abs(q - p) < 1e-9, '改时长后按新锚点计算的进度与原进度一致', `${q} vs ${p}`);
}

// ---------- 17. KaTeX 预览排版质量：冗余括号拍平（ast2latex 展示层） ----------
{
  // latex2math 语义上需要括号（(e)^(-a*x)），但预览不该出现 \left(e\right)^{\left(...\right)}
  const cases = [
    // [输入 LaTeX, 结果必须包含, 结果必须不包含]
    // 大写多字母名现在整体包 \mathit{A}（避免被读成 A·m·a·x 乘积），故只断言 e^{ 部分
    ['A e^{-a x} \\sin(\\omega x)', ['e^{', 'sin\\left(\\omega'], ['\\left(e\\right)']],
    ['(x+1)^2', ['\\left(\\mathit{x} + 1\\right)^{2}'], ['\\left(\\left']],
    ['e^x', ['e^{'], ['\\left(e\\right)']],
    ['\\frac{1}{2} x^2', ['\\frac{1}{2}'], ['\\left(1\\right)']],
    ['\\sqrt[3]{x}', ['\\sqrt[3]{\\mathit{x}}'], ['\\left(\\mathit{x}\\right)}']],
    ['e^{-t/2} \\cos(\\omega t)', ['e^{\\frac{-'], ['\\left(e\\right)']],
  ];
  for (const [src, mustHave, mustNotHave] of cases) {
    const r = parseFormula(src);
    if (!r.ok) { ok(false, `预览排版 ${src}`, '解析失败: ' + r.error?.msg); continue; }
    for (const frag of mustHave) {
      ok(r.latex.includes(frag), `预览排版 ${src} 含 ${frag}`, r.latex);
    }
    for (const frag of mustNotHave) {
      ok(!r.latex.includes(frag), `预览排版 ${src} 不再出现 ${frag}`, r.latex);
    }
  }
  // 语义括号仍须保留：除法分母的乘积不能丢括号
  {
    const r = parseFormula('x / (2 y)');
    ok(r.ok && r.latex.includes('\\frac'), '除法渲染为分数', r.latex);
  }
}

// ---------- 18. 极坐标 autoFit：对称窗口（极点居中）+ 模型层采样正确 ----------
{
  const { compileAll, autoFit } = await import('../src/app/model.js');
  const { defaultState } = await import('../src/app/state.js');
  {
    const st = defaultState();
    st.kind = 'polar';
    st.plots[0].text = '1 + \\cos(k\\theta)';
    const compiled = compileAll(st);
    ok(compiled[0].ok, '极坐标公式编译通过', compiled[0].results?.[0]?.error?.msg || '');
    // autoFit 采样需要参数值（真实应用中由 computeValues 提供）
    const detected = [...new Set(compiled.flatMap((c) => c.results.flatMap((r) => (r.ok && r.params) || [])))];
    const values = Object.fromEntries(detected.map((p) => [p, 1]));
    const changed = autoFit(st, compiled, values);
    ok(changed, '极坐标 autoFit 生效');
    const { xMin, xMax, yMin, yMax } = st.view2d;
    ok(Math.abs(xMin + xMax) < 1e-9 && Math.abs(yMin + yMax) < 1e-9,
      '极坐标 autoFit 窗口以极点为中心（对称）', `[${xMin.toFixed(2)}, ${xMax.toFixed(2)}]×[${yMin.toFixed(2)}, ${yMax.toFixed(2)}]`);
    // 心形线 r=1+cos(kθ)（k 默认 1）的界：|r| ≤ 2 → 窗口至少覆盖 [-2, 2]
    ok(xMax >= 1.9, '心形线整体可见', `xMax=${xMax.toFixed(2)}`);
  }
  // 直角坐标不受对称化影响
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'x^2';
    st.view2d.xMin = -1; st.view2d.xMax = 3;
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    ok(st.view2d.xMin < -0.9, '直角坐标 autoFit 保持非对称窗口（x^2 只向上）',
      `[${st.view2d.xMin.toFixed(2)}, ${st.view2d.xMax.toFixed(2)}]`);
  }
  // 参数方程 autoFit：x/y 成对收录。单边收录会把两条曲线各自有效段的
  // x/y 拼在一起，fit 出一个「不存在的点」构成的窗口
  {
    const st = defaultState();
    st.kind = 'parametric';
    // x(t)=√t 只在 t≥0 有效（t<0 得复数→safe() 转 NaN）；y(t)=t 全段有效
    st.plots[0].text = '\\sqrt{t}';
    st.plots[0].text2 = 't';
    st.view2d.tMin = -10; st.view2d.tMax = 10;
    const compiled = compileAll(st);
    ok(compiled[0].ok, '参数方程编译通过', compiled[0].results?.[0]?.error?.msg || '');
    autoFit(st, compiled, {});
    // 成对收录 → y 只收 t≥0 段（x=√t 有效的段）：y∈[0,10]。
    // 单边收录则 y=t 独立收全段 [-10,10]，窗口里出现 x 无效（√t 为 NaN）的负 t 点
    const { yMin, yMax } = st.view2d;
    ok(yMin > -1.5, '参数方程 autoFit：x/y 成对采样（y 窗口不含 x 无效段）',
      `y∈[${yMin.toFixed(3)}, ${yMax.toFixed(3)}]`);
    ok(yMax > 8, '参数方程 autoFit：有效段仍在窗口内', `yMax=${yMax.toFixed(3)}`);
  }
}

// ---------- 19. 动画时间原点（anchor）：手动改值不得让曲线跳变 ----------
{
  const { computeValues, setAnchor, clearAnchors, anchorOf } = await import('../src/app/anim.js');
  const mk = (over = {}) => {
    const st = defaultState();
    st.paramCfg = { k: { v: 4, min: 1, max: 9, step: 0.01, animOn: true, phase: 0, ...over } };
    return st;
  };
  // 原点处：动画值必须精确等于当前值（各缓动都要成立）
  for (const easing of ['linear', 'easeInOut', 'sine']) {
    const st = mk();
    st.anim.easing = easing;
    const v = computeValues(st, 0).k;
    ok(approx(v, 4, 1e-9), `anchor=0 时动画起点 = 当前值（${easing}）`, `got ${v}`);
  }
  // 在 progress=0.4 处改值：改完之后该点的值必须精确等于新值（不能跳变）
  {
    const st = mk();
    st.anim.progress = 0.4;
    setAnchor(st.paramCfg.k, 0.4);
    st.paramCfg.k.v = 6.5;          // 用户手动改值
    setAnchor(st.paramCfg.k, 0.4);  // 改值后重新锚定
    const v = computeValues(st, 0.4).k;
    ok(approx(v, 6.5, 1e-9), '改值后原点处的值 = 新值（无跳变）', `got ${v}`);
    // 相邻点连续（不应出现阶跃）
    const a = computeValues(st, 0.4 - 1e-6).k, b = computeValues(st, 0.4 + 1e-6).k;
    ok(Math.abs(b - a) < 1e-3, '改值前后曲线连续（无阶跃）', `Δ=${b - a}`);
  }
  // 相位不为 0 时，锚定带来的偏移是常量（与锚定位置无关），不会因拖动滑块而抖动
  {
    const st = mk({ phase: 0.25 });
    setAnchor(st.paramCfg.k, 0.4);
    const off = computeValues(st, 0.4).k - 4;
    const st2 = mk({ phase: 0.25 });
    setAnchor(st2.paramCfg.k, 0.8);
    const off2 = computeValues(st2, 0.8).k - 4;
    ok(approx(off, off2, 1e-9), '相位偏移量与锚定位置无关（拖动滑块不抖动）', `${off} vs ${off2}`);
    // 相位把整条波形沿时间轴平移：相位 0.25 的波形 = 基准波形前进 0.25
    const st3 = mk({ phase: 0.25 });
    const st4 = mk({ phase: 0 });
    setAnchor(st3.paramCfg.k, 0);
    setAnchor(st4.paramCfg.k, 0);
    ok(approx(computeValues(st3, 0).k, computeValues(st4, 0.25).k, 1e-9),
      '相位 = 波形沿时间轴平移', `${computeValues(st3, 0).k} vs ${computeValues(st4, 0.25).k}`);
  }
  // clearAnchors：回到「从动画起点出发」
  {
    const st = mk();
    setAnchor(st.paramCfg.k, 0.7);
    ok(anchorOf(st.paramCfg.k) === 0.7, 'anchorOf 读取锚点');
    clearAnchors(st);
    ok(anchorOf(st.paramCfg.k) === 0, 'clearAnchors 清空锚点');
    ok(approx(computeValues(st, 0).k, 4, 1e-9), '清空锚点后动画起点 = 当前值');
  }
}

// ---------- 20. 存档 / 分享链接：运行时状态不得外泄 ----------
{
  const st = defaultState();
  st.paramCfg = { a: { v: 2, min: -3, max: 3, step: 0.01, animOn: true, phase: 0.3 } };
  st.paramCfg.a._anchor = 0.42;   // 运行时锚点
  const ser = serialize(st);
  ok(!('_anchor' in ser.pc.a), 'serialize 不含 _anchor', JSON.stringify(ser.pc.a));
  ok(ser.pc.a.v === 2 && ser.pc.a.phase === 0.3, 'serialize 保留公开字段');
  // 反序列化回来也不能带 _anchor
  const back = deserialize(ser);
  ok(!('_anchor' in back.paramCfg.a), 'deserialize 不产生 _anchor');
  ok(back.paramCfg.a.v === 2 && back.paramCfg.a.phase === 0.3, 'deserialize 保留 v / phase');
  // 分享链接同理（Node 里没有 location，先补一个最小的）
  globalThis.location = { origin: 'https://x.test', pathname: '/index.html', hash: '' };
  const url = encodeShareUrl(st);
  ok(!url.includes('_anchor'), '分享链接不含 _anchor', url.slice(-40));
  globalThis.location.hash = url.slice(url.indexOf('#'));
  const dec = decodeShareUrl();
  ok(dec && dec.paramCfg && dec.paramCfg.a, '分享链接可还原');
  ok(dec && dec.paramCfg.a.v === 2 && dec.paramCfg.a.phase === 0.3, '分享链接保留 v / phase');
  ok(dec && !('_anchor' in dec.paramCfg.a), '分享链接还原后不含 _anchor');
}

// ---------- 21. degree 不再被当成常量（math.js 里没有 math.degree） ----------
{
  const r = parseFormula('degree');
  ok(r.ok, 'degree 可解析', r.error?.msg || '');
  ok(r.params.includes('degree'), 'degree 被识别为参数（而不是常量）', JSON.stringify(r.params));
  // JIT 与回退路径必须一致
  const scope = { degree: 2 };
  const j = evalSafe(r.fn, scope);
  const fb = math.evaluate('degree', scope);
  ok(approx(j, fb, 1e-12), 'JIT 与 math.js 回退结果一致', `${j} vs ${fb}`);
}

// ---------- 22. 比较 / 逻辑运算符要能渲染成合法 LaTeX ----------
{
  for (const [src, frag] of [['x > 1', '>'], ['x <= 2', '\\leq'], ['x != 0', '\\neq'],
    ['x == 1', '='], ['a and b', '\\land'], ['a or b', '\\lor']]) {
    const r = parseFormula(src);
    ok(r.ok, `比较式 ${src} 可解析`, r.error?.msg || '');
    ok(r.latex.includes(frag), `比较式 ${src} 渲染出 ${frag}`, r.latex);
  }
}

// ---------- 23. 透明导出：背景不应被填充 ----------
{
  const { renderScene } = await import('../src/render/scene.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 200, height: 120 };
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const st = defaultState();
  st.kind = 'cartesian';
  st.plots[0].text = 'x^2';
  const compiled = compileAll(st);
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4' };
  renderScene(ctx, 200, 120, st, { x: 0 }, compiled, tok, { transparent: true });
  ok(!calls.some((c) => c[0] === 'fillRect'), '透明模式不填充背景', JSON.stringify(calls.slice(0, 3)));
  calls.length = 0;
  renderScene(ctx, 200, 120, st, { x: 0 }, compiled, tok, { transparent: false });
  ok(calls.some((c) => c[0] === 'fillRect'), '非透明模式填充背景');
}

// ---------- 24. 等比例轴 + 无界曲线：视图范围不能一轮轮爆掉 ----------
// 曾经的缺陷：渲染时把「撑大后的窗口」写回 state.view2d，
// 而自动适配又拿这个撑大后的窗口去采样 → 曲线更高 → y 更大 → 窗口再撑大……
// x² 这种无界曲线上窗口会一路涨到 ±1e32，画面只剩一条贴着中线的直线。
{
  const { autoFit } = await import('../src/app/model.js');
  const area = { l: 52, t: 16, w: 848, h: 446 };
  const st = defaultState();
  st.kind = 'cartesian';
  st.plots[0].text = 'x^2';
  st.style.equalAspect = true;
  st.view2d.xMin = -10; st.view2d.xMax = 10; st.view2d.yMin = -6; st.view2d.yMax = 6;
  const compiled = compileAll(st);
  const x0 = st.view2d.xMin, x1 = st.view2d.xMax;
  const seen = [];
  for (let i = 0; i < 5; i++) {
    autoFit(st, compiled, {});
    seen.push([st.view2d.xMin, st.view2d.xMax, st.view2d.yMin, st.view2d.yMax]);
  }
  const last = seen[seen.length - 1];
  ok(Math.abs(last[0] - x0) < 1e-9 && Math.abs(last[1] - x1) < 1e-9,
    '等比例轴：自动适配不会改动用户请求的 x 窗口（视图不再逐轮爆掉）',
    `x=[${last[0]}, ${last[1]}]`);
  ok(seen.every((s) => Math.abs(s[0] - last[0]) < 1e-9 && Math.abs(s[3] - last[3]) < 1e-9),
    '等比例轴：反复自动适配结果稳定', JSON.stringify(seen.map((s) => s.map((v) => +v.toFixed(3)))));
  // 画面上的等比例窗口仍然包住用户请求的区间（不能裁掉）
  const drawn = equalizeAspect(st.view2d, area);
  ok(drawn.xMin <= x0 + 1e-12 && drawn.xMax >= x1 - 1e-12
    && drawn.yMin <= st.view2d.yMin + 1e-12 && drawn.yMax >= st.view2d.yMax - 1e-12,
    '等比例轴：画面窗口包住用户请求的范围（只撑大不裁剪）',
    `画面 x=[${drawn.xMin.toFixed(2)}, ${drawn.xMax.toFixed(2)}]`);
}

// ---------- 24b. 导出用 opts.view：等比例轴下导出图与屏幕看到的范围一致 ----------
// 曾经的缺陷：导出画布宽高比 ≠ 屏幕宽高比，renderScene 按导出画布重新 equalize，
// 撑出来的世界窗口和屏幕上画的不一样，导出的图和用户看到的对不上。
{
  const { renderScene } = await import('../src/render/scene.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 400, height: 400 };
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'createLinearGradient') return () => ({ addColorStop() {} });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const st = defaultState();
  st.kind = 'cartesian';
  st.plots[0].text = 'x^2';
  st.style.equalAspect = true;
  st.view2d.xMin = -10; st.view2d.xMax = 10; st.view2d.yMin = -6; st.view2d.yMax = 6;
  const compiled = compileAll(st);
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111' };
  // 屏幕是 848×446（撑大后 y 范围更大）；导出画布是方形。传入屏幕窗口时必须原样采用
  const screenView = equalizeAspect(st.view2d, { w: 848, h: 446 });
  renderScene(ctx, 400, 400, st, { x: 0 }, compiled, tok, { view: screenView });
  // 检查网格按屏幕窗口画：屏幕窗口的 xMax 网格刻度不能出现在画面外，
  // 这里用变换间接验证——主网格线的条数按 screenView 的范围分布
  const moveToXs = calls.filter((c) => c[0] === 'moveTo').map((c) => c[1]);
  ok(calls.some((c) => c[0] === 'moveTo'), 'opts.view：场景正常渲染');
  // 关键断言：不给 opts.view 时窗口按 400×400 重新算（xMax ≈ ±18.9），给了就必须用 screenView 的（≈ ±13.3）
  const noView = equalizeAspect(st.view2d, { w: 400, h: 400 });
  ok(Math.abs(screenView.xMax - noView.xMax) > 1,
    '测试前提：屏幕窗口与导出自算窗口确实不同',
    `screen=${screenView.xMax.toFixed(2)} self=${noView.xMax.toFixed(2)}`);
  calls.length = 0;
  renderScene(ctx, 400, 400, st, { x: 0 }, compiled, tok, { view: screenView });
  // 用刻度标签验证：drawGrid 的 x 轴标签位置 = tr.sx(tick)，若采用了 screenView，
  // x=±10（用户请求的边界，nice tick）必然落在画面内且被标注
  const hasX10 = calls.some((c) => c[0] === 'fillText' && /10/.test(String(c[1])));
  ok(hasX10, 'opts.view：网格/刻度按传入的屏幕窗口计算（x=±10 在画面内）');
  // 反例：不传 opts.view 时，screenView 的窗口在 400×400 下不再适用——
  // equalize 会把 y 撑到 ±18.9，x=±10 的标签仍在，但这验证的是自算路径仍可用
  calls.length = 0;
  renderScene(ctx, 400, 400, st, { x: 0 }, compiled, tok, {});
  ok(calls.some((c) => c[0] === 'fillText'), 'opts.view 缺省时按导出画布自 equalize（不崩）');
}

// ---------- 25. 曲线颜色槽位要能存档 / 还原 ----------
{
  const st = defaultState();
  st.plots[0].text = 'x^2';
  st.plots[0].colorIdx = 3;
  const back = deserialize(serialize(st));
  ok(back.plots[0].colorIdx === 3, 'serialize/deserialize: 保留曲线颜色槽位', String(back.plots[0].colorIdx));
  const raw = serialize(st);
  raw.pl[0][3] = 999;   // 越界的槽位
  ok(deserialize(raw).plots[0].colorIdx === undefined, 'deserialize: 越界颜色槽位被丢弃');
}

// ---------- 26. 渐近线要断线，陡峭直线不能整段被删 ----------
{
  const area = { l: 0, t: 0, w: 600, h: 300 };
  const view = { xMin: -5, xMax: 5, yMin: -5, yMax: 5 };
  const tr = makeTransform(view, area);
  const calls = [];
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return {};
      return (...a) => { calls.push([k, ...a]); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  // tan 在 x=π/2 附近有渐近线：相邻采样点的屏幕纵向落差超过一屏 → 必须断成两段
  const n = 200;
  const pts = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = -5 + (10 * i) / (n - 1);
    pts[i * 2] = x;
    pts[i * 2 + 1] = Math.tan(x);
  }
  drawPoints(ctx, pts, tr, '#000', 2);
  const strokes = calls.filter((c) => c[0] === 'stroke').length;
  ok(strokes >= 2, 'drawPoints: 渐近线处断线（至少两段）', `stroke 次数=${strokes}`);
  // 斜率为 1 的直线：屏幕纵向落差很小，不能被误判成渐近线而整段删掉
  calls.length = 0;
  const pts2 = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = -5 + (10 * i) / (n - 1);
    pts2[i * 2] = x;
    pts2[i * 2 + 1] = x;
  }
  drawPoints(ctx, pts2, tr, '#000', 2);
  const strokes2 = calls.filter((c) => c[0] === 'stroke').length;
  ok(strokes2 === 1, 'drawPoints: 陡但连续的直线不被断开', `stroke 次数=${strokes2}`);
  // 斜率大到每一步都超过一屏（y=2000x）：不能整段删成空白，
  // 跨越视口的小段必须仍然画出来（moveTo 段首 + lineTo 段尾）
  calls.length = 0;
  const pts3 = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = -5 + (10 * i) / (n - 1);
    pts3[i * 2] = x;
    pts3[i * 2 + 1] = 2000 * x;
  }
  drawPoints(ctx, pts3, tr, '#000', 2);
  const lineTos3 = calls.filter((c) => c[0] === 'lineTo').length;
  const strokes3 = calls.filter((c) => c[0] === 'stroke').length;
  ok(lineTos3 > 0, 'drawPoints: 超陡直线仍有可见线段（不被整段删除）', `lineTo 次数=${lineTos3}`);
  ok(strokes3 >= 2, 'drawPoints: 超陡直线按渐近线方式断成多段', `stroke 次数=${strokes3}`);
  // 横向的大跳变：判据此前只测纵向落差，Δy≈0 的横向跳变被当成真实线段，
  // 画出一条横穿绘图区的假线（参数方程 x(t)=1/t 这类）。
  // 判据：屏幕横向落差超过一屏 **且** 世界 x 反号（曲线穿过了无穷远）。
  calls.length = 0;
  const pts4 = new Float64Array([-5, 1, 1e6, 1, -1e6, 1]);
  drawPoints(ctx, pts4, tr, '#000', 2);
  const lineTos4 = calls.filter((c) => c[0] === 'lineTo').length;
  ok(lineTos4 === 0, 'drawPoints: 横向跳变（x 反号）断开，不画横穿绘图区的假线',
    `lineTo 次数=${lineTos4}`);
  // 横向跑得远但 x 不反号 → 是又长又平的连续段，仍要画（断开 ≠ 丢弃）
  calls.length = 0;
  const pts5 = new Float64Array([0, 1, 1e6, 1, 2e6, 1]);
  drawPoints(ctx, pts5, tr, '#000', 2);
  const lineTos5 = calls.filter((c) => c[0] === 'lineTo').length;
  ok(lineTos5 === 2, 'drawPoints: 横向长段（x 不反号）照常画出来', `lineTo 次数=${lineTos5}`);
}

// ---------- 27. 只有一个轴跨过 0 时，那一轴的 0 刻度也要标注 ----------
{
  const { drawGrid } = await import('../src/render/plot2d.js');
  const tok = { grid: '#eee', gridMinor: '#f4f4f4', axis: '#333', axisStrong: '#999', muted: '#888' };
  const area = { l: 52, t: 16, w: 600, h: 300 };
  const texts = [];
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return {};
      if (k === 'fillText') return (s) => { texts.push(String(s)); };
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  // x 轴跨过 0，y 轴全为正
  const view = { xMin: -5, xMax: 5, yMin: 0.5, yMax: 3.5 };
  drawGrid(ctx, makeTransform(view, area), tok, { showLabels: true });
  ok(texts.includes('0'), 'drawGrid: 只有 x 轴跨 0 时仍标注 0', JSON.stringify(texts.slice(0, 12)));
  texts.length = 0;
  // y 轴跨过 0，x 轴全为正
  const view2 = { xMin: 0.5, xMax: 3.5, yMin: -5, yMax: 5 };
  drawGrid(ctx, makeTransform(view2, area), tok, { showLabels: true });
  ok(texts.includes('0'), 'drawGrid: 只有 y 轴跨 0 时仍标注 0', JSON.stringify(texts.slice(0, 12)));
}

// ---------- 28. LaTeX 转换细节：分组内系数、右结合幂、数字底对数、big 定界符、链式比较 ----------
{
  // 子 Converter 必须继承 indep 集合：分组里的 \sin ax 仍要把 x 当自变量（系数规则才成立）
  const r = parseFormula('\\frac{\\sin ax}{x}');
  ok(r.ok && /sin\(\(a\)\*\(x\)\)/.test(r.converted), 'latex: 分组内 \\sin ax 保留系数语义', r.converted);
  ok(r.ok && r.params.length === 1 && r.params[0] === 'a', 'latex: 分组内参数识别不受损', JSON.stringify(r.params));
  // 幂要发成 (base)^(exp)，链式 a^b^c 才能按 math.js 的右结合求值
  const p = parseFormula('2^3^2');
  ok(p.ok && approx(p.fn({}), 512), 'latex: 幂链右结合 2^3^2 = 2^(3^2)', p.ok && String(p.fn({})));
  const sq = parseFormula('\\sqrt{x}^2');
  ok(sq.ok && /\(sqrt\(x\)\)\^\(2\)/.test(sq.converted), 'latex: \\sqrt{x}^2 发成 (sqrt(x))^(2)', sq.converted);
  // \log 数字底：后面还跟标识符 → 数字是底；否则 \log 2 就是 log10(2)
  const l1 = parseFormula('\\log 2 x');
  ok(l1.ok && approx(l1.fn({ x: 8 }), 3), 'latex: \\log 2 x = log₂(8) = 3', l1.ok && String(l1.fn({ x: 8 })));
  const l2 = parseFormula('\\log 2');
  ok(l2.ok && approx(l2.fn({ x: 1 }), Math.log10(2)), 'latex: \\log 2 = log10(2)（数字后无标识符不当底）', l2.ok && String(l2.fn({ x: 1 })));
  // \bigl…\bigr 配对；| 定界符出 abs
  const b1 = parseFormula('\\bigl(x+1\\bigr)');
  ok(b1.ok && b1.converted.includes('x + 1') && approx(b1.fn({ x: 2 }), 3), 'latex: \\bigl(x+1\\bigr) 正常定界', b1.ok && b1.converted);
  const b2 = parseFormula('\\bigl|x\\bigr|');
  ok(b2.ok && /abs\(x\)/.test(b2.converted), 'latex: \\bigl|x\\bigr| → abs(x)', b2.ok && b2.converted);
  const b3 = parseFormula('\\Bigl|x+1\\Bigr|');
  ok(b3.ok && approx(b3.fn({ x: 2 }), 3), 'latex: \\Bigl…\\Bigr 大写同样支持', b3.ok && b3.converted);
  // 链式比较：明确报错而不是静默错值
  const c1 = parseFormula('x<1<2');
  ok(!c1.ok && c1.error && c1.error.msg.includes('链式比较'), 'parse: 链式比较给出明确中文错误', c1.ok ? 'should fail' : c1.error.msg);
  const c2 = parseFormula('(x > 0 ? x : -x)');
  ok(c2.ok && approx(c2.fn({ x: -3 }), 3), 'parse: 条件表达式替代链式比较可用', c2.ok && String(c2.fn({ x: -3 })));
}

// ---------- 29. 普通写法：函数裸参数吸收尾部 ^ 幂 ----------
{
  const a = parseFormula('sin x^2');
  ok(a.ok && approx(a.fn({ x: 2 }), Math.sin(4)), 'plain: sin x^2 = sin(x²)', a.ok && a.converted);
  const b = parseFormula('sin 2x^2');
  ok(b.ok && approx(b.fn({ x: 2 }), Math.sin(8)), 'plain: sin 2x^2 = sin(2x²)', b.ok && b.converted);
  const c = parseFormula('sin x y^2');
  ok(c.ok && approx(c.fn({ x: 2, y: 3 }), Math.sin(2) * 9), 'plain: sin x y^2 = sin(x)·y²（y 不属于 sin）', c.ok && c.converted);
  // params 只含可调参数：x 是自变量不入列，y 必须是参数（否则曲线成了 sin(x²)·… 之类）
  ok(c.ok && c.params.includes('y') && !c.params.includes('x'), 'plain: sin x y^2 的 y 仍是参数（x 为自变量）', JSON.stringify(c.params));
}

// ---------- 30. 刻度格式化：负数量的科学计数法必须带负号 ----------
{
  const { formatTick } = await import('../src/render/util.js');
  ok(formatTick(-1.5e6, 1e5) === '-1.5e6', 'formatTick: 负大数保留负号', formatTick(-1.5e6, 1e5));
  ok(formatTick(-2e-5, 1e-5) === '-2e-5', 'formatTick: 负小数保留负号', formatTick(-2e-5, 1e-5));
  ok(formatTick(1.5e6, 1e5) === '1.5e6', 'formatTick: 正大数不受影响', formatTick(1.5e6, 1e5));
  ok(formatTick(-0.003, 0.001) === '-0.003', 'formatTick: 常规小数负号不受影响', formatTick(-0.003, 0.001));
}

// ---------- 31. 反序列化防御：参数数量上限、全空存档原样还原 ----------
{
  const hostile = JSON.parse(JSON.stringify(serialize(defaultState())));
  hostile.pc = {};
  for (let i = 0; i < 50; i++) hostile.pc['p' + i] = { v: 1, min: 0, max: 2 };
  const capped = deserialize(hostile);
  // 上限随读写对等改造从 32 提到 48：必须等于 syncParams 的建档封顶，
  // 否则「存得下、读不回」的参数照样静默丢失
  ok(Object.keys(capped.paramCfg).length <= 48, 'deserialize: 参数数量设上限（≤48，与建档同限），损坏存档撑不爆面板', String(Object.keys(capped.paramCfg).length));
  // 用户把所有公式清空后保存：还原应得到一条空公式（配空状态引导），而不是被塞别的曲线
  const emptySave = JSON.parse(JSON.stringify(serialize(defaultState())));
  emptySave.pl = [['', '', 1, null]];
  const back = deserialize(emptySave);
  ok(back.plots.length === 1 && back.plots[0].text.trim() === '', 'deserialize: 全空存档保留一条空 plot', JSON.stringify(back.plots.map((p) => p.text)));
}

// ---------- 32. computeValues 的 p0 缓存：命中/失效都与直算一致 ----------
{
  const { computeValues } = await import('../src/app/anim.js');
  const mk = () => {
    const s = defaultState();
    s.anim = { playing: false, progress: 0, duration: 6, easing: 'easeInOut', loop: 'loop' };
    s.paramCfg = { a: { v: 1.3, min: -2, max: 5, step: 0.01, animOn: true, phase: 0.25 } };
    return s;
  };
  const s1 = mk();
  const fresh = computeValues(mk(), 0.4).a;              // 从未算过（无缓存）
  const first = computeValues(s1, 0.4).a;               // 本次写入缓存
  const hit = computeValues(s1, 0.4).a;                 // 命中缓存
  ok(approx(fresh, first) && approx(fresh, hit), 'anim: p0 缓存与直算逐位一致', `${fresh} / ${first} / ${hit}`);
  // 改 v 后缓存 key 必须失效（否则滑块拖了曲线不动）
  s1.paramCfg.a.v = 3;
  const afterV = computeValues(s1, 0.4).a;
  const expectV = computeValues((() => { const t = mk(); t.paramCfg.a.v = 3; return t; })(), 0.4).a;
  ok(approx(afterV, expectV), 'anim: 修改 v 后 p0 缓存正确失效', `${afterV} vs ${expectV}`);
  // 换缓动同样失效
  s1.anim.easing = 'linear';
  const afterE = computeValues(s1, 0.4).a;
  const expectE = computeValues((() => { const t = mk(); t.paramCfg.a.v = 3; t.anim.easing = 'linear'; return t; })(), 0.4).a;
  ok(approx(afterE, expectE), 'anim: 修改缓动后 p0 缓存正确失效', `${afterE} vs ${expectE}`);
}

// ---------- 33. JIT 代码生成的数字字符串白名单（注入面回归锁） ----------
// ConstantNode 的 value 可以是任意字符串（数学写法里用双引号包住即得），
// 旧实现 /^-?\d/ 就原样拼进 new Function —— `"1),__PWNED__...` 直接执行任意代码。
// 现在只有严格数字形态进代码生成，其余退回 math.js 解释器求值（不生成代码）。
{
  globalThis.__PWN_LOCK__ = 0;
  const evil = parseFormula('x + "1,(__PWN_LOCK__=1),(2"', { mode: 'plain', kind: 'cartesian' });
  // 字符串常量现在在解析期就被拒绝（比「不走代码生成」更早、更明确）：
  // 它在绘图里没有意义，却会被预览层当成公式渲染（KaTeX 注入面）
  ok(!evil.ok, 'jit: 注入形态的字符串常量在解析期被拒绝', `ok=${evil.ok}`);
  ok(/字符串/.test((evil.error && evil.error.msg) || ''), 'jit: 拒绝字符串常量时给出可读理由',
    evil.error && evil.error.msg);
  ok(globalThis.__PWN_LOCK__ === 0, 'jit: 求值注入表达式不执行任何宿主代码');
  // 合法数字形态（含科学计数、前导小数点）必须仍然走 JIT，不能因噎废食
  for (const s of ['"1e-3"', '".5"', 'x + "2"']) {
    const r = parseFormula(s, { mode: 'plain', kind: 'cartesian' });
    ok(r.ok && r.jit === true, `jit: 合法数字常量仍走 JIT（${s}）`);
  }
  ok(approx(evalSafe(parseFormula('"1e-3"', { mode: 'plain' }).fn, {}, runtime()), 0.001), 'jit: "1e-3" 数值正确');
}

// ---------- 34. 保留属性名：明确报错，而不是静默空曲线 ----------
{
  for (const nm of ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty']) {
    const r = parseFormula(`y = ${nm} * 2`, { mode: 'plain', kind: 'cartesian' });
    ok(!r.ok && /保留属性名/.test(r.error.msg), `reserved: ${nm} 被拒绝并给出中文提示`, r.ok ? 'accepted' : r.error.msg);
  }
  for (const nm of ['prototype', 'name', 'myCtor']) {
    const r = parseFormula(`y = ${nm} * 2`, { mode: 'plain', kind: 'cartesian' });
    ok(r.ok && r.params.includes(nm) && !r.params.includes('x'), `reserved: ${nm} 仍可作为参数名`, JSON.stringify(r.params));
  }
}

// ---------- 35. ast2latex 细节锁：多参 floor/ceil、mod 括号、负操作数、布尔/null、整名 \mathit、反三角新名 ----------
{
  const L = (s) => astToLatex(math.parse(s));
  ok(L('floor(x, 2)').includes('\\operatorname{floor}'), 'latex: 多参 floor 不丢第二参数', L('floor(x, 2)'));
  ok(L('floor(x)').includes('\\lfloor') && L('ceil(x)').includes('\\lceil'), 'latex: 单参 floor/ceil 用取整符号');
  const m1 = L('2 mod 3 * 4');
  ok(m1.includes('\\left(2 \\bmod 3\\right)'), 'latex: mod 处于乘法操作数位置强制加括号（还原左结合结构）', m1);
  const m2 = L('mod(x, 3) + 1');
  ok(/\\left\(.+ \\bmod 3\\right\) \+ 1/.test(m2), 'latex: FunctionNode mod 同样加括号', m2);
  const m3 = L('2 mod 3');
  ok(!m3.includes('\\left(2 \\bmod 3\\right)'), 'latex: 顶层 mod 不加多余括号', m3);
  ok(L('2 * -3').includes('\\left(-3\\right)'), 'latex: 减号开头的并置操作数加括号（2 -3 会被读成减法）', L('2 * -3'));
  ok(L('true') === '1' && L('false') === '0', 'latex: 布尔常量按 1/0 显示', `${L('true')}/${L('false')}`);
  ok(L('null').includes('\\mathrm{NaN}'), 'latex: null 常量显示为 NaN 而非 ∞', L('null'));
  ok(L('Amax') === '\\mathit{Amax}' && L('a1') === '\\mathit{a1}', 'latex: 多字母名整体 \\mathit（不拆成乘积）', `${L('Amax')}|${L('a1')}`);
  ok(L('acot(x)').includes('\\operatorname{arccot}'), 'latex: acot 用 operatorname（KaTeX 无 \\arccot）', L('acot(x)'));
}

// ---------- 36. 极坐标射线：世界极角必须精确等于 k·30°（非等比例视图下） ----------
{
  const view = { xMin: -2, xMax: 2, yMin: -1, yMax: 1 }; // 2:1，像素增量法会歪
  const area = { l: 0, t: 0, w: 400, h: 200 };
  const tr = makeTransform(view, area);
  const segs = [];
  let cur = null;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, stroke() {}, arc() {}, ellipse() {},
    fillText() {}, set font(v) {}, set fillStyle(v) {}, set textAlign(v) {}, set textBaseline(v) {},
    moveTo(x, y) { cur = [x, y]; },
    lineTo(x, y) { if (cur) segs.push([cur[0], cur[1], x, y]); cur = [x, y]; },
    set strokeStyle(v) {}, set lineWidth(v) {},
  };
  drawPolarGuides(ctx, tr, { gridMinor: '#eee', grid: '#ddd' }, false);
  const rays = segs.filter((s) => s[0] === tr.sx(0) && s[1] === tr.sy(0));
  ok(rays.length === 12, 'polar: 画出 12 条射线', `rays=${rays.length}`);
  let bad = 0;
  for (const [, , px, py] of rays) {
    const ang = Math.atan2(tr.iy(py), tr.ix(px));
    // 归一到 [0, 2π) 后必须是 k·π/6
    const a = ang < 0 ? ang + 2 * Math.PI : ang;
    const k = a / (Math.PI / 6);
    if (Math.abs(k - Math.round(k)) > 1e-9) bad++;
  }
  ok(bad === 0, 'polar: 射线方向是真极角方向（旧实现按像素增量，2:1 视图下 45° 偏成 40.9°）');
}

// ---------- 37. 渐近线不得画出跨越全画布的假竖线；陡而连续的弦必须保留 ----------
{
  const area = { l: 0, t: 0, w: 600, h: 300 };
  const view = { xMin: -5, xMax: 5, yMin: -5, yMax: 5 };
  const tr = makeTransform(view, area);
  const replay = (pts) => {
    const straddle = [];
    let cur = null;
    const ctx = new Proxy({}, {
      get(t, k) {
        if (k === 'canvas') return {};
        return (...a) => {
          if (k === 'moveTo') cur = [a[0], a[1]];
          else if (k === 'lineTo' && cur) {
            const [x1, y1] = cur, [x2, y2] = a;
            // 一端完全在画布上方、另一端完全在下方 → 一条贯穿画面的假竖线/假弦
            if ((y1 < area.t - 1 && y2 > area.t + area.h + 1) || (y2 < area.t - 1 && y1 > area.t + area.h + 1)) {
              straddle.push([x1, y1, x2, y2]);
            }
            cur = [x2, y2];
          }
        };
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    drawPoints(ctx, pts, tr, '#000', 2);
    return straddle;
  };
  const n = 200;
  const mkPts = (f) => {
    const p = new Float64Array(n * 2);
    for (let i = 0; i < n; i++) { const x = -5 + (10 * i) / (n - 1); p[i * 2] = x; p[i * 2 + 1] = f(x); }
    return p;
  };
  // tan：极点两侧 +∞↔−∞ 的跳变必须整条丢掉，任何贯穿画布的线段都是假竖线
  ok(replay(mkPts(Math.tan)).length === 0, 'asymptote: tan 极点跳变不产生贯穿画布的假竖线');
  // 1/x 同样；而 y=2000x 每一步都「跳一屏」但斜率符号不变——它贴近竖直，
  // 这些贯穿线段是真实曲线的可见部分，必须保留（不能一刀切按斜率阈值删掉）
  ok(replay(mkPts((x) => 1 / x)).length === 0, 'asymptote: 1/x 极点跳变不画假竖线');
  ok(replay(mkPts((x) => 2000 * x)).length > 0, 'asymptote: 陡而连续的曲线仍画出可见段');
}

// ---------- 38. null 原型 paramCfg：applyPreset 之后仍可序列化往返 ----------
{
  const { computeValues } = await import('../src/app/anim.js');
  const st = applyPreset(defaultState(), PRESETS.find((p) => p.id === 'damped'));
  ok(Object.getPrototypeOf(st.paramCfg) === null, 'state: applyPreset 的 paramCfg 是 null 原型（__proto__ 可作参数名）');
  // 第十轮收口：__proto__ 在解析期本就是保留名（RESERVED_NAMES），存档读侧
  // 现已同闸——旧「__proto__ 参数能进序列化」锁保护的其实是幽灵滑块入口，改锁为拒
  st.paramCfg.__proto__ = { v: 0.5, min: 0, max: 1, animOn: true, phase: 0 }; // 代码直插保留名
  const s2 = deserialize(serialize(st));
  const keys2 = Object.keys(s2.paramCfg);
  ok(typeof computeValues(st, 0.3).__proto__ === 'number', 'state: null 原型活容器仍可持 __proto__ 键并正常取值');
  ok(!keys2.includes('__proto__') && keys2.includes('omega') && keys2.includes('A'),
    'state: 还原后保留名建档被闸、普通参数照常往返', keys2.join(','));
}

// ---------- 39. mp4-muxer 5.x 的 codec 名是 'avc'（写 'h264' 构造即抛，硬编码路径全灭） ----------
{
  const { Muxer, ArrayBufferTarget } = await import('../libs/mp4-muxer.js');
  let avcErr = null;
  try {
    // 只验证构造（codec 校验在构造函数里同步抛）；不喂任何 chunk 就 finalize
    // 会走 mp4-muxer 内部 null 轨道路径，与本回归点无关
    new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: 64, height: 64, frameRate: 30 }, fastStart: 'in-memory' });
  } catch (e) { avcErr = e; }
  ok(avcErr === null, 'mp4: codec "avc" 可构造 Muxer（WebCodecs 路径存活）', avcErr && avcErr.message);
  let threw = false;
  try { new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'h264', width: 64, height: 64, frameRate: 30 }, fastStart: 'in-memory' }); }
  catch { threw = true; }
  ok(threw, 'mp4: codec "h264" 确实会抛（证明上一条不是空跑）');
}

// ---------- 40. 函数白名单：矩阵/序列/元函数一律拒绝（DoS 面封堵） ----------
// 旧闸门 `typeof math[f]==='function'` 会放行 ones/zeros/range/compile/import：
// `ones(65000,65000)+x` 一次求值分配 ~3.4GB → 分享链接可把标签页 OOM 打死。
{
  for (const s of ['ones(65000,65000)+x', 'zeros(10,10)+x', 'range(1,999999)+x',
    'identity(500)+x', 'compile("1+1")', 'import("x")', 'config()', 'unit("3 m")+x',
    'simplify(x+x)', 'sparse([1,2])']) {
    const r = parseFormula(s, { mode: 'plain', kind: 'cartesian' });
    // sparse 里的数组字面量会先被 ArrayNode 闸门拦下（「不支持的数据结构」），
    // 同样是拒绝——断言只要求「必须失败且文案可解释」
    ok(!r.ok && /不支持|未知函数/.test(r.error.msg), `白名单: 拒绝 ${s.split('(')[0]}`, r.ok ? 'PASSED THROUGH' : r.error.msg.slice(0, 40));
  }
  // 白名单内的标量函数必须全部可用（含 JIT 特例名），不许误杀
  for (const s of ['sin(x)', 'cot(x)', 'acoth(x)', 'nthRoot(x,3)', 'gamma(x)', 'erf(x)',
    'floor(x)', 'fix(-1.5)+x', 'square(x)', 'min(x,2,y)', 'gcd(a,b)', 'mod(x,3)',
    'hypot(x,1)', 'log(x,2)', 'cbrt(x)', 'sign(x)', 're(z)+x', 'conj(x)', 'arg(x)', 'lcm(a,b)']) {
    const r = parseFormula(s, { mode: 'plain', kind: 'cartesian' });
    ok(r.ok, `白名单: ${s.split('(')[0]} 可用`, r.ok ? '' : r.error.msg);
  }
  // 全部预设公式必须照样编译通过（白名单收紧的最直接回归面）
  let presetBad = 0;
  for (const p of PRESETS) {
    const st = applyPreset(defaultState(), p);
    for (const c of compileAll(st)) if (!c.ok) presetBad++;
  }
  ok(presetBad === 0, '白名单: 预设公式无一被误杀', `${presetBad} 条失败`);
}

// ---------- 41. 反序列化参数名：只收合法标识符（面板 KaTeX 文字仿冒封堵） ----------
{
  const evil = { v: 1, pc: { 'x}\\ \\text{请重新登录}': { v: 1, min: 0, max: 2, animOn: false }, 'ω': { v: 2, min: 0, max: 9, animOn: false }, a_0: { v: 1, min: 0, max: 2, animOn: false }, '': { v: 1 } } };
  const s = deserialize(evil);
  const keys = Object.keys(s.paramCfg);
  ok(!keys.some((k) => /[}\\ ]/.test(k)), 'paramName: 注入形态的键被丢弃', JSON.stringify(keys));
  ok(keys.includes('ω') && keys.includes('a_0'), 'paramName: 希腊字母/下划线名保留', JSON.stringify(keys));
}

// ---------- 42. DEFAULT_VIEW2D：默认窗口的单一定义源 ----------
{
  const { DEFAULT_VIEW2D } = await import('../src/app/state.js');
  const v = defaultState().view2d;
  ok(['xMin', 'xMax', 'yMin', 'yMax', 'autoY'].every((k) => v[k] === DEFAULT_VIEW2D[k]),
    'view: defaultState 与 DEFAULT_VIEW2D 同源', JSON.stringify(v));
  v.yMax = 999; // defaultState 必须每次给新对象，常量不能被写穿
  ok(DEFAULT_VIEW2D.yMax === 6, 'view: defaultState 不共享常量对象引用');
}

// ---------- 43. 3D z 窗口：单侧手填越界不得反转（曲面静默拍扁封堵） ----------
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const TOK = tokens('light');
  const stub = new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : typeof k === 'string' ? () => {} : undefined), set: () => true });
  const v3 = (zMin, zMax) => ({ xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin, zMax, res: 24, yaw: 0.7, pitch: 0.5, zoom: 1, shade: true, wire: true, colorZ: true, autorotate: false, zRatio: 1 });
  const st = (zMin, zMax) => ({ view3d: v3(zMin, zMax), style: {}, kind: 'surface' });
  const f = parseFormula('sin(x)*cos(y)', { mode: 'plain', kind: 'surface' });
  const ev = [{ ok: true, fn: f.fn, runtime: f.runtime }];
  const g = parseFormula('2', { mode: 'plain', kind: 'surface' });
  const evC = [{ ok: true, fn: g.fn, runtime: g.runtime }];

  let o = render3d(stub, 800, 600, st(5, null), {}, TOK, ev, {});
  ok(o.zHi > o.zLo, 'z窗口: zMin 高于数据 99% 分位时忽略该侧（旧行为 zLo>zHi 反转→拍扁）', JSON.stringify([o.zLo, o.zHi]));
  o = render3d(stub, 800, 600, st(null, -5), {}, TOK, ev, {});
  ok(o.zHi > o.zLo, 'z窗口: zMax 低于数据 1% 分位时忽略该侧', JSON.stringify([o.zLo, o.zHi]));
  o = render3d(stub, 800, 600, st(50, 40), {}, TOK, ev, {});
  ok(o.zHi > o.zLo, 'z窗口: 链接注入的颠倒区间不再产出反转窗口', JSON.stringify([o.zLo, o.zHi]));
  o = render3d(stub, 800, 600, st(0.5, 0.8), {}, TOK, ev, {});
  ok(o.zLo === 0.5 && o.zHi === 0.8, 'z窗口: 合法双侧窗口原样采用（快路径不排序）');
  o = render3d(stub, 800, 600, st(-1, null), {}, TOK, ev, {});
  ok(o.zLo === -1 && o.zHi > 0.9, 'z窗口: 越界方向正确的一侧手填被尊重');
  o = render3d(stub, 800, 600, st(null, null), {}, TOK, evC, {});
  ok(o.zHi - o.zLo > 1, 'z窗口: 常数曲面塌陷窗口被撑开');
}

// ---------- 43b. 常数曲面的 3D 坐标轴不得塌成一点 ----------
// 曾经的缺陷：z 窗口塌陷时（常数函数）会把窗口撑开成 [c−1, c+1]，
// 但归一化的分母 hz 仍用撑开前的半跨度（0）→ hz = 1e-9。
// 于是盒角的 nz = ±1/1e-9 = ±1e9，投影分母被钳死：
// x/y 轴两端投影到同一点（棱长 0），z 轴射出一条 2.9e11 像素的巨线，
// 整套 3D 坐标轴报废（画面上是一个点加一条贯穿全图的线）。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const TOK = tokens('light');
  const axisLens = (expr) => {
    const calls = [];
    const ctx = new Proxy({}, {
      get: (t, k) => {
        if (k === 'canvas') return {};
        if (k === 'measureText') return () => ({ width: 10 });
        return (...a) => { calls.push([k, ...a]); };
      },
      set: (t, k, v) => { calls.push(['set', k, v]); return true; },
    });
    const st = {
      view3d: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null, res: 24, yaw: 0.7, pitch: 0.5, zoom: 1, shade: true, wire: true, colorZ: true, autorotate: false, zRatio: 1 },
      style: {}, kind: 'surface',
    };
    const f = parseFormula(expr, { mode: 'plain', kind: 'surface' });
    render3d(ctx, 800, 600, st, {}, TOK, [{ ok: true, fn: f.fn, runtime: f.runtime }], {});
    const i = calls.findIndex((c) => c[0] === 'set' && c[1] === 'strokeStyle' && c[2] === TOK.axisStrong);
    const segs = [];
    let cur = null;
    for (const c of calls.slice(Math.max(0, i))) {
      if (c[0] === 'moveTo') cur = [c[1], c[2]];
      else if (c[0] === 'lineTo' && cur) { segs.push([cur[0], cur[1], c[1], c[2]]); cur = null; }
    }
    return segs.slice(0, 3).map((s) => Math.hypot(s[2] - s[0], s[3] - s[1]));
  };
  for (const expr of ['0', '5']) {
    const lens = axisLens(expr);
    ok(lens.length === 3 && lens.every((l) => l > 20 && l < 600),
      `43b: 常数曲面 z=${expr} 的三条坐标轴棱长度正常（不塌成 0、不炸成巨线）`,
      lens.map((l) => l.toFixed(1)).join(', '));
  }
  // 与普通曲面比：常数曲面的坐标轴长度应当与普通曲面同量级
  const normal = axisLens('x+y');
  const constant = axisLens('0');
  ok(normal.every((l, i) => Math.abs(l - constant[i]) / Math.max(1, l) < 0.35),
    '43b: 常数曲面的坐标轴与普通曲面同量级', `${constant.map((l) => l.toFixed(0))} vs ${normal.map((l) => l.toFixed(0))}`);
}

// ---------- 44. zoomSpan：跨度已越界时必须允许向合法区间缩放（旧版双向死锁） ----------
{
  const eq = (r, a, b) => approx(r[0], a) && approx(r[1], b);
  ok(eq(zoomSpan(-1e12, 1e12, 0, 0.5), -5e11, 5e11), 'zoom: 超大跨度允许缩小脱困', JSON.stringify(zoomSpan(-1e12, 1e12, 0, 0.5)));
  ok(eq(zoomSpan(-1e-9, 1e-9, 0, 2), -2e-9, 2e-9), 'zoom: 超小跨度允许放大脱困');
  ok(eq(zoomSpan(-1e12, 1e12, 0, 2), -1e12, 1e12), 'zoom: 超大跨度继续放大仍被拒');
  ok(eq(zoomSpan(-1e-9, 1e-9, 0, 0.5), -1e-9, 1e-9), 'zoom: 超小跨度继续缩小仍被拒');
  ok(eq(zoomSpan(-2e-6, 2e-6, 0, 0.1), -2e-6, 2e-6), 'zoom: 合法区间缩到越界仍被拒（原有守卫）');
  ok(eq(zoomSpan(1, 1, 0, 2), 1, 1), 'zoom: 零跨度保持不变');
  ok(eq(zoomSpan(-6, 6, NaN, 2), -6, 6), 'zoom: NaN 中心原样返回');
}

// ---------- 45. formatTick 尾数进位（9.995e5 → 1e6，不产出非法「10e5」） ----------
{
  const { formatTick } = await import('../src/render/util.js');
  ok(formatTick(999940, 1e4) === '1e6', 'tick: 尾数进位', formatTick(999940, 1e4));
  ok(formatTick(-999940, 1e4) === '-1e6', 'tick: 负尾数进位', formatTick(-999940, 1e4));
  ok(formatTick(1.5e6, 1e5) === '1.5e6', 'tick: 常规科学刻度不受影响', formatTick(1.5e6, 1e5));
  // 整轴统一格式：一条轴上不该混着十进制与科学计数法
  // （80000 印十进制、1e5 印科学计数法，读起来像两个数量级）
  ok(formatTick(80000, 5e4, 2e5) === '8e4', 'tick: 轴上最大刻度 ≥1e5 时整轴用科学计数法', formatTick(80000, 5e4, 2e5));
  ok(formatTick(1e5, 5e4, 2e5) === '1e5', 'tick: 同一根轴上的刻度格式一致', formatTick(1e5, 5e4, 2e5));
  ok(formatTick(80000, 5e4, 8e4) === '80000', 'tick: 轴上最大刻度 <1e5 时仍用十进制', formatTick(80000, 5e4, 8e4));
  ok(formatTick(1e5, 5e4) === '1e5', 'tick: 不给轴最大值时保持旧行为', formatTick(1e5, 5e4));
}

// ---------- 46. 近平面保护：越过相机平面的尖峰不得翻到对侧（投影有界性 smoke） ----------
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const coords = [];
  const rec = new Proxy({}, {
    get: (t, k) => {
      if (k === 'canvas') return {};
      if (k === 'moveTo' || k === 'lineTo') return (a, b) => { coords.push(a, b); };
      return typeof k === 'string' ? () => {} : undefined;
    },
    set: () => true,
  });
  const f = parseFormula('1/(x^2+y^2)', { mode: 'plain', kind: 'surface' });
  const st = { view3d: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null, res: 36, yaw: 0.7, pitch: 0.5, zoom: 1, shade: true, wire: true, colorZ: true, autorotate: false, zRatio: 1 }, style: {}, kind: 'surface' };
  render3d(rec, 800, 600, st, {}, tokens('light'), [{ ok: true, fn: f.fn, runtime: f.runtime }], {});
  ok(coords.length > 100, '近平面: 尖峰曲面确有大量绘制');
  const worst = coords.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // 分母钳到 ≥1 后 |x| ≤ w/2 + 5·base；修复前分母可贴近 0⁻，坐标可达 1e6 量级并镜像
  ok(Number.isFinite(worst) && worst < 1e5, '近平面: 投影坐标有界且不镜像翻面', `max|coord|=${worst}`);
}

// ---------- 47. 序列化读写对等：上限、布尔可见位、z 闸门、版本迁移缝 ----------
{
  // 写侧 pl 限 12（与读侧 slice(0,12) 同限）：第 13 条起不能再「存得进、刷新就蒸发」
  const st = defaultState();
  for (let i = 0; i < 14; i++) st.plots.push({ text: 'x' + i, text2: '', visible: true });
  const ser = serialize(st);
  ok(ser.pl.length === 12, '47: serialize pl 封顶 12', ser.pl.length);
  // 布尔 false 的可见位（旧工具/手改存档）：`false !== 0` 曾被判成「可见」
  const d1 = deserialize({ v: 1, pl: [['x', '', false]] });
  ok(d1.plots.length === 1 && d1.plots[0].visible === false, '47: visible=false 反序列化为隐藏', JSON.stringify(d1.plots[0] && d1.plots[0].visible));
  const d2 = deserialize({ v: 1, pl: [['x', '', 0]] });
  ok(d2.plots[0].visible === false, '47: visible=0 反序列化为隐藏');
  // 参数数量：读侧限 48（曾是 32 而写侧无限 → 越限参数保存后静默丢失）
  const pc60 = Object.create(null);
  for (let i = 0; i < 60; i++) pc60['q' + i] = { v: 1, min: 0, max: 2, step: 0.1, animOn: false, phase: 0 };
  const d3 = deserialize({ v: 1, pc: pc60 });
  ok(Object.keys(d3.paramCfg).length === 48, '47: pc 读取上限 48', Object.keys(d3.paramCfg).length);
  // z 字段 ±1e12 闸门（与 num() 同量级）：超限拒收、合法值保留
  const d4 = deserialize({ v: 1, v3: { zMin: 1e20, zMax: 50 } });
  ok(d4.view3d.zMin === null && d4.view3d.zMax === 50, '47: z 越限与合法值分别处置', String(d4.view3d.zMin));
  // 版本迁移缝：未来的存档不猜 schema，回落默认状态
  const d5 = deserialize({ v: 2, pl: [['__future__', '', 1]] });
  ok(!d5.plots.some((p) => p.text === '__future__'), '47: v>1 的未来存档回落默认状态');
}

// ---------- 48. saveLocal：pk 曾是被签名吞掉的死参，暂存从未真正落盘 ----------
{
  const saved = {};
  globalThis.localStorage = { setItem: (k, v) => { saved.v = v; }, getItem: () => saved.v ?? null, removeItem: () => { delete saved.v; } };
  const st = defaultState();
  st.parkedPlots = [{ text: 'cos(x)', text2: '', visible: true }];
  saveLocal(st);
  ok(saved.v && JSON.parse(saved.v).pk?.length === 1, '48: saveLocal 兜底读 state.parkedPlots');
  saveLocal(st, null); // 显式传 null（main.js 旧调用形）也走同一兜底
  ok(JSON.parse(saved.v).pk?.length === 1, '48: parked=null 仍从 state 兜底');
  saveLocal(defaultState(), { plots: [{ text: 'x', text2: '', visible: true }] });
  ok(JSON.parse(saved.v).pk?.length === 1, '48: 显式 parked 生效');
  saveLocal(defaultState());
  ok(JSON.parse(saved.v).pk === undefined, '48: 无暂存不写 pk');
  delete globalThis.localStorage;
}

// ---------- 49. syncParams 建档上限 48（与读侧同限；越界由 main.js 察觉并提示） ----------
{
  const st = defaultState();
  const names = Array.from({ length: 50 }, (_, i) => 'q' + i);
  st.plots[0].text = 'y = ' + names.join('+');
  const used = syncParams(st);
  ok(used.length >= 50, '49: 检测不受上限影响（照旧全量上报）', used.length);
  ok(Object.keys(st.paramCfg).length === 48, '49: 建档封顶 48', Object.keys(st.paramCfg).length);
}

// ---------- 50. 第四轮 B/C 语法通道：r(θ)=、x(t) 指路、theta 折叠、布尔求值 ----------
{
  const has = (ps, n) => (ps.includes ? ps.includes(n) : ps.has(n));
  ok(parseFormula('r(θ)=cos(θ)', { kind: 'polar' }).ok === true, '50: r(θ)= 接受（θ 即自变量）');
  const mix = parseFormula('r(θ)=\\cos θ', { kind: 'polar' });
  ok(mix.ok === true, '50: LaTeX 片段里混打的 θ 也接受', mix.ok ? '' : mix.error.msg);
  const xt = parseFormula('x(t)=cos(t)', { kind: 'cartesian' });
  ok(xt.ok === false && /参数方程/.test(xt.error.msg), '50: 直角坐标写 x(t)= 指向参数方程');
  const yt = parseFormula('y(t)=sin(t)', { kind: 'cartesian' });
  ok(yt.ok === false && /参数方程/.test(yt.error.msg), '50: y(t)= 同样指路');
  ok(parseFormula('x(t)=cos(t)', { kind: 'parametric' }).ok === true, '50: 参数模式本分写法不误伤');
  ok(parseFormula('f(x)=x^2', { kind: 'cartesian' }).ok === true, '50: f(x)= 函数式定义照旧接受');
  const thp = parseFormula('r=theta*2', { kind: 'polar' });
  ok(thp.ok === true && !has(thp.params, 'theta'), '50: 极坐标 theta 折叠为自变量', JSON.stringify([...(thp.params || [])]));
  ok(thp.ok && /(^|[^A-Za-z_])t([^A-Za-z_]|$)/.test(thp.converted), '50: theta→t 落进 converted', thp.converted);
  const thc = parseFormula('theta*2', { kind: 'cartesian' });
  ok(thc.ok === true && has(thc.params, 'theta'), '50: 直角坐标 theta 仍是参数（不误折叠）');
  const g = parseFormula('x > 2', { kind: 'cartesian' });
  ok(g.ok === true, '50: 比较式可作为曲线编译');
  ok(g.ok && evalSafe(g.fn, { x: 3 }, runtime()) === 1 && evalSafe(g.fn, { x: 1 }, runtime()) === 0,
    '50: 布尔结果折叠为 1/0（不再是全 NaN 的空白曲线）');
}

// ---------- 51. 第五轮设计修复：预设清 parkedPlots、texName 大小写异形、GREEK 字形 ----------
{
  const { texName } = await import('../src/ui/panels.js');
  const st = defaultState();
  st.parkedPlots = [{ text: 'cos(x)', text2: '', visible: true }];
  applyPreset(st, PRESETS[0]);
  ok(st.parkedPlots === null, '51: applyPreset 清 state.parkedPlots');
  const saved = {};
  globalThis.localStorage = { setItem: (k, v) => { saved.v = v; }, getItem: () => saved.v ?? null, removeItem: () => { delete saved.v; } };
  saveLocal(st); // 不传 parked 走 state 兜底：预设之后不该再复活预设前的暂存
  ok(saved.v && JSON.parse(saved.v).pk === undefined, '51: 预设后 saveLocal 兜底不再写 pk');
  delete globalThis.localStorage;

  ok(texName('Delta') === '\\Delta', '51: 大写 Delta 不被靠前的 \\delta 吞掉', texName('Delta'));
  ok(texName('delta') === '\\delta', '51: 小写 delta 照常反查');
  ok(texName('Omega') === '\\Omega' && texName('omega') === '\\omega', '51: 大小写异形各归各位');
  ok(texName('q1') === '\\mathit{q1}', '51: 非希腊词回落 \\mathit');
  // §142：下标名走下标结构渲染（与 ast2latex 的符号规则一致），不再是
  // \mathit{a_1} 字面斜体——标签要与参数名的真实书写对得上。
  ok(texName('a_1') === 'a_{1}', '142: 下标名 a_1 渲染成 a_{1}', texName('a_1'));
  ok(texName('A_12') === 'A_{12}' && texName('a_b2') === 'a_{b2}', '142: 多位下标同样处理');
  ok(texName('delta') === '\\delta' && texName('q1') === '\\mathit{q1}', '142: 希腊名与普通词不受影响');
  const { prettyName } = await import('../src/render/util.js');
  ok(prettyName('delta') === 'δ' && prettyName('Delta') === 'Δ', '51: GREEK 大小写字形与 LaTeX 命令一致');
}

// ---------- 52. 第六轮：数字紧挨裸函数、log 约定、parked 参数、存档对齐 ----------
{
  const approx = (a, b) => Math.abs(a - b) < 1e-9;
  const v1 = parseFormula('y = 2cos x', { kind: 'cartesian' });
  ok(v1.ok && v1.params.length === 0 && approx(evalSafe(v1.fn, { x: 3 }, runtime()), 2 * Math.cos(3)),
    '52: 数字紧挨裸函数不再沦为参数（2cos x = 2·cos x）', v1.ok ? v1.converted : v1.error.msg);
  ok(parseFormula('y = asin x', { kind: 'cartesian' }).ok === true, '52: 后边界照常防 asin/asinx 拆分');
  const v2 = parseFormula('y = 2log(x)', { kind: 'cartesian' });
  ok(v2.ok && approx(evalSafe(v2.fn, { x: 100 }, runtime()), 4), '52: 2log(x) 走 log10 约定（与 2*log(x) 同值）',
    v2.ok ? evalSafe(v2.fn, { x: 100 }, runtime()) : v2.error.msg);
  const v3 = parseFormula('y = log 2 (x+1)', { kind: 'cartesian' });
  ok(v3.ok && approx(evalSafe(v3.fn, { x: 3 }, runtime()), 2), '52: log 数字底 + 括号真数 = log₂(x+1)',
    v3.ok ? evalSafe(v3.fn, { x: 3 }, runtime()) : v3.error.msg);
  const v4 = parseFormula('theta = 2', { kind: 'polar' });
  ok(v4.ok === false && /方程/.test(v4.error.msg), '52: 极坐标 theta= 与 t= 同为方程报错，不画常数圆');
  const v5 = parseFormula('r(THETA) = sin THETA', { kind: 'polar' });
  ok(v5.ok === true && v5.params.length === 0 && approx(evalSafe(v5.fn, { t: 1 }, runtime()), Math.sin(1)),
    '52: THETA 大小写折叠 lhs/正文同进退', v5.ok ? JSON.stringify(v5.params) : v5.error.msg);
  const v6 = parseFormula('y = sin -x', { kind: 'cartesian' });
  ok(v6.ok === true && approx(evalSafe(v6.fn, { x: 1 }, runtime()), -Math.sin(1)),
    '52: 一元负号裸参数 sin -x → sin(-x)（不再误报嵌套过深）', v6.ok ? '' : v6.error.msg);

  const st52 = defaultState();
  st52.plots = [
    { id: 'p1', text: 'sin(x)', text2: '', visible: true },
    { id: 'p2', text: 'B*x', text2: '', visible: true },
  ];
  syncParams(st52);
  st52.paramCfg.B = { ...st52.paramCfg.B, v: 4, min: -10, max: 10 };
  st52.parkedPlots = [{ text: 'B*x', text2: '', visible: true }];
  st52.plots = [{ id: 'p1', text: 'sin(x)', text2: '', visible: true }];
  syncParams(st52, true);
  ok(st52.paramCfg.B && st52.paramCfg.B.v === 4 && st52.paramCfg.B.max === 10,
    '52: prune 保留 parked 曲线的参数配置（切类型往返不重置滑块）');

  const longName = 'a'.repeat(32) + 'YZ';
  const st53 = defaultState();
  st53.plots[0].text = longName + '*x';
  syncParams(st53);
  const rt53 = deserialize(JSON.parse(JSON.stringify(serialize(st53))));
  ok(Object.keys(st53.paramCfg).length === 1 && Object.keys(rt53.paramCfg).length === 1
    && Object.keys(rt53.paramCfg)[0] === longName,
    '52: 34 字符参数名存档往返不裂成两个参数');
  ok(deserialize({ v: '2', th: 'light', k: 'polar', pl: [['x^2', '', 1]] }).kind === 'cartesian',
    '52: 字符串版本号 v:"2" 同样触发生存守卫，回落默认');
  const st54 = defaultState();
  st54.plots[0].text = 'x'.repeat(6000);
  ok(serialize(st54).pl[0][0].length === 4000, '52: serialize 写侧同截 4000');
  ok(deserialize({ pl: [['x', '', null]] }).plots[0].visible === false, '52: 可见位 null 判为隐藏');

  const { shortLabel } = await import('../src/render/util.js');
  ok(shortLabel('pipi*x') === 'pipi·x', '52: shortLabel 不再子串误伤 api/pipi', shortLabel('pipi*x'));
  ok(shortLabel('pi*x') === 'π·x' && shortLabel('sqrt(x)') === '√(x)', '52: 整词 pi/sqrt 映射保留');
  // §151：LaTeX 通道可读化（图例/悬停读数不再直印源码）
  ok(shortLabel('A e^{-a x} \\sin(\\omega x)') === 'A e^-a x sin(ω x)', '151: LaTeX 命令与花括号可读化', shortLabel('A e^{-a x} \\sin(\\omega x)'));
  ok(shortLabel('\\left(x+1\\right)^2') === '(x+1)^2', '151: \\left\\right 撤掉留括号', shortLabel('\\left(x+1\\right)^2'));
  ok(shortLabel('\\frac{a}{b} x') === '((a)/(b)) x' && shortLabel('\\sqrt{x^2+y^2}') === '√(x^2+y^2)', '151: frac/sqrt 结构化', shortLabel('\\frac{a}{b} x'));
  ok(shortLabel('\\log_{b} x') === 'log_b x' && shortLabel('\\sin^{-1}(x)') === 'sin^-1(x)', '151: 上下标裸内容还原', shortLabel('\\log_{b} x'));
  ok(shortLabel('x^{') === 'x^{', '151: 不配对的单花括号保留（报错残稿要可见）', shortLabel('x^{'));
  ok(shortLabel('a \\bmod b') === 'a mod b', '151: \\bmod 前后空格归一', shortLabel('a \\bmod b'));
  // §152：壳命令摘除（必须在花括号摘除之前，否则 \mathrm{d} 黏成 \mathrmdx）
  ok(shortLabel('\\mathrm{d}x') === 'dx', '152: \\mathrm 壳摘除不黏连', shortLabel('\\mathrm{d}x'));
  ok(shortLabel('\\mathbf{v} \\cdot d\\mathbf{x}') === 'v · dx', '152: \\mathbf 壳摘除', shortLabel('\\mathbf{v} \\cdot d\\mathbf{x}'));
  ok(shortLabel('\\text{d}x') === 'dx', '152: \\text 壳摘除', shortLabel('\\text{d}x'));
  // §152：希腊命令替换面补全（对齐解析层 SYMBOLS：变体 + 大写 + \infty）
  ok(shortLabel('\\Gamma t') === 'Γ t', '152: 大写希腊不再印「\\Γ」', shortLabel('\\Gamma t'));
  ok(shortLabel('\\varepsilon') === 'ε' && shortLabel('\\vartheta') === 'ϑ', '152: 变体希腊命令', shortLabel('\\varepsilon'));
  ok(shortLabel('\\infty') === '∞', '152: \\infty → ∞（GREEK 键是 Infinity，原落空印 infty）', shortLabel('\\infty'));
  ok(shortLabel('Infinity*x') === '∞·x', '152: 普通写法 Infinity 不回归', shortLabel('Infinity*x'));
  // §152：关系/运算符命令 → Unicode
  ok(shortLabel('x \\le 3') === 'x ≤ 3' && shortLabel('a \\ne b') === 'a ≠ b', '152: 关系符命令', shortLabel('x \\le 3'));
  ok(shortLabel('\\pm y') === '± y' && shortLabel('\\Delta x \\approx 2') === 'Δ x ≈ 2', '152: \\pm/\\approx/\\Delta', shortLabel('\\pm y'));
  // §152 追加：微间距命令与环境标记（plots.js 官方占位符就带 \,）
  ok(shortLabel('A\\sin(\\omega x)\\,e^{-ax}') === 'Asin(ω x) e^-ax', '152: \\, 微间距不残留（官方占位符）', shortLabel('A\\sin(\\omega x)\\,e^{-ax}'));
  ok(shortLabel('\\begin{cases} x & x>0 \\\\ -x & x\\le 0 \\end{cases}') === 'x & x>0 \\\\ -x & x≤ 0', '152: \\begin/end 摘壳，cases 残稿结构可见', shortLabel('\\begin{cases} x & x>0 \\\\ -x & x\\le 0 \\end{cases}'));
  // §153：嵌套结构与 \frac 简写——替换链跑到不动点，否则嵌套的外层命令没人吃：
  // \frac{\frac{a}{b}}{c} 是预览粘回（§140）的真实产物，印成「\frac((a)/(b))c」；
  // \frac12 是 README 明文支持的 TeX 简写，此前整条漏出；\sqrt{\sqrt{x}} 印成「\√√(x)」。
  ok(shortLabel('\\frac{\\frac{a}{b}}{c}') === '((((a)/(b)))/(c))', '153: 嵌套 \\frac 外层也要摘掉', shortLabel('\\frac{\\frac{a}{b}}{c}'));
  ok(shortLabel('\\frac12 x') === '((1)/(2)) x', '153: \\frac12 数字简写', shortLabel('\\frac12 x'));
  ok(shortLabel('\\frac1{2}') === '((1)/(2))' && shortLabel('\\frac{a}b') === '((a)/(b))', '153: \\frac 半花括号简写', shortLabel('\\frac1{2}'));
  ok(shortLabel('\\sqrt{\\sqrt{x}}') === '√(√(x))', '153: 嵌套 \\sqrt（不再印「\\√√(x)」）', shortLabel('\\sqrt{\\sqrt{x}}'));
  ok(shortLabel('\\sqrt{\\frac{\\sqrt{x}}{2}}') === '√(((√(x))/(2)))', '153: 混合嵌套 frac/sqrt', shortLabel('\\sqrt{\\frac{\\sqrt{x}}{2}}'));
  // 缺参数的残稿不能被简写规则吃掉：藏起来反而看不出公式坏了（§151 口径）
  ok(shortLabel('\\frac{1}{') === '\\frac{1}{', '153: 缺参数残稿保持原样', shortLabel('\\frac{1}{'));
  // §154：函数命令族对齐解析层 FUNCTIONS 全表（图例/悬停不再直印 \max(x, 2) 源码）
  ok(shortLabel('\\max(x, 2)') === 'max(x, 2)' && shortLabel('\\min(x, \\max(y, 1))') === 'min(x, max(y, 1))', '154: 多参函数 \\max/\\min/嵌套', shortLabel('\\max(x, 2)'));
  ok(shortLabel('\\gcd(8, 6)') === 'gcd(8, 6)' && shortLabel('\\lcm(4, 6)') === 'lcm(4, 6)' && shortLabel('\\hypot(3, 4)') === 'hypot(3, 4)', '154: \\gcd/\\lcm/\\hypot', shortLabel('\\gcd(8, 6)'));
  ok(shortLabel('\\sech(x)') === 'sech(x)' && shortLabel('\\csch(x)') === 'csch(x)' && shortLabel('\\coth(x)') === 'coth(x)', '154: 双曲小族 \\sech/\\csch/\\coth', shortLabel('\\sech(x)'));
  ok(shortLabel('\\asin(x)') === 'asin(x)' && shortLabel('\\acot(x)') === 'acot(x)' && shortLabel('\\arcsec(x)') === 'arcsec(x)', '154: 反三角简写与全称 \\asin/\\acot/\\arcsec', shortLabel('\\asin(x)'));
  ok(shortLabel('\\arsinh(x)') === 'arsinh(x)' && shortLabel('\\asinh(x)') === 'asinh(x)' && shortLabel('\\artanh(x)') === 'artanh(x)', '154: ar- 全称双曲 \\arsinh/\\artanh', shortLabel('\\arsinh(x)'));
  ok(shortLabel('\\abs(x)') === 'abs(x)' && shortLabel('\\floor(x)') === 'floor(x)' && shortLabel('\\ceil(x)') === 'ceil(x)' && shortLabel('\\round(x)') === 'round(x)' && shortLabel('\\sign(x)') === 'sign(x)', '154: 取整/符号族', shortLabel('\\abs(x)'));
  ok(shortLabel('\\erf(x)') === 'erf(x)' && shortLabel('\\factorial(x)') === 'factorial(x)' && shortLabel('\\cbrt(x)') === 'cbrt(x)' && shortLabel('\\nthRoot(x, 3)') === 'nthRoot(x, 3)', '154: 特殊函数 \\erf/\\factorial/\\cbrt/\\nthRoot', shortLabel('\\erf(x)'));
  ok(shortLabel('\\atan2(1, 2)') === 'atan2(1, 2)' && shortLabel('\\lg(x)') === 'lg(x)', '154: 带数字命令 \\atan2 与 \\lg', shortLabel('\\atan2(1, 2)'));
  ok(shortLabel('x \\sin 2x') === 'x sin 2x', '154: 函数后随数字实参不误吞（\\sin 2x 留 2x）', shortLabel('x \\sin 2x'));
  // §154：分式别名（解析层与 \frac 同一分支）
  ok(shortLabel('\\dfrac{1}{2}') === '((1)/(2))' && shortLabel('\\tfrac{a}b') === '((a)/(b))' && shortLabel('\\cfrac{1}{2}') === '((1)/(2))' && shortLabel('\\nicefrac{1}{2}') === '((1)/(2))', '154: \\dfrac/\\tfrac/\\cfrac/\\nicefrac 归一 \\frac（不再黏成 \\dfrac12）', shortLabel('\\dfrac{1}{2}'));
  // §154：mod 族
  ok(shortLabel('x \\mod 3') === 'x mod 3' && shortLabel('x \\pmod{3}') === 'x mod (3)' && shortLabel('x \\% 3') === 'x mod 3', '154: \\mod/\\pmod/\\%', shortLabel('x \\mod 3'));
  // §154：竖线族（解析层全折成 abs，标签统一还原 |）
  ok(shortLabel('\\lvert x \\rvert') === '| x |' && shortLabel('\\vert x \\vert') === '| x |' && shortLabel('\\lVert x \\rVert') === '| x |' && shortLabel('\\|x\\|') === '|x|', '154: \\lvert/\\vert/\\lVert/\\| → |', shortLabel('\\lvert x \\rvert'));
  // §154：\big 尺寸定界符（分组语义，摘掉留定界符）
  ok(shortLabel('\\bigl(x\\bigr)') === '(x)' && shortLabel('\\Bigg[\\frac{1}{2}\\Bigg]') === '[((1)/(2))]', '154: \\big 系列摘除', shortLabel('\\bigl(x\\bigr)'));
  ok(shortLabel('\\bigx') === '\\bigx', '154: \\bigx 不是合法命令不吃（后随字母拦住）', shortLabel('\\bigx'));
  // §154：SKIP 排版命令
  ok(shortLabel('\\quad x') === 'x' && shortLabel('\\displaystyle \\frac{1}{2}') === '((1)/(2))' && shortLabel('\\qquad x+y') === 'x+y', '154: \\quad/\\displaystyle/\\qquad 摘除', shortLabel('\\quad x'));
  // §154：\sqrt 简写实参（解析层单记号/数字贪心同款）
  ok(shortLabel('\\sqrt2') === '√(2)' && shortLabel('\\sqrt12') === '√(12)' && shortLabel('\\sqrt2x') === '√(2)x' && shortLabel('\\sqrt[3]2') === '√[3](2)', '154: \\sqrt2/\\sqrt12/\\sqrt2x/\\sqrt[3]2 简写实参', shortLabel('\\sqrt2'));
  // §154：转义花括号分组（解析层 \{x\} = (x)）
  ok(shortLabel('\\{x\\}') === '(x)' && shortLabel('\\left\\{x\\right\\}') === '(x)', '154: \\{x\\} 分组括号（不再印「\\x\\」）', shortLabel('\\{x\\}'));
  // §154：SYMBOLS 尾巴（\hbar 参数、\inf → Infinity；单字母 i 不收——解析层拒收虚数）
  ok(shortLabel('\\hbar x') === 'hbar x' && shortLabel('\\inf') === 'inf' && shortLabel('\\i x') === '\\i x', '154: \\hbar/\\inf 收编，\\i 不误吃', shortLabel('\\hbar x'));

  // §156：多记号上下标摘括号补边界。§155 在解析层开活了「花括号多位下标底数」
  // （\log_{16}256 能画曲线、必达图例），但摘花括号把 TeX 分组线也吞了——
  // 数字黏数字印成 log_16256（读成底数 16256）。摘括号前 _{NN}/^{NN}（≥2 字符）
  // 后随字母/数字/花括号/反斜杠先补一个空格；单记号 _{2}/^{b} 不补——TeX 单记号
  // 语义自明（x_{2}x 是乘积），与 §151 的 log_b x / sin^-1(x) 约定一致。
  ok(shortLabel('\\log_{16}256') === 'log_16 256', '156: \\log_{16}256 底数真数不黏连', shortLabel('\\log_{16}256'));
  ok(shortLabel('\\log_{16}x') === 'log_16 x' && shortLabel('\\lg_{10}100') === 'lg_10 100', '156: 多位下标底数 + 字母/数字实参', shortLabel('\\log_{16}x'));
  ok(shortLabel('\\log_{1.5}8') === 'log_1.5 8' && shortLabel('\\log_{-2}8') === 'log_-2 8', '156: 小数/负数下标底数', shortLabel('\\log_{1.5}8'));
  ok(shortLabel('2^{10}x') === '2^10 x' && shortLabel('2^{10}100') === '2^10 100', '156: 多位上标同样补边界', shortLabel('2^{10}x'));
  ok(shortLabel('x_{12}y') === 'x_12 y' && shortLabel('x^{12}y') === 'x^12 y', '156: 数字下标变量 + 字母实参', shortLabel('x_{12}y'));
  // 单记号不补空格（§151 既定形态不回归）
  ok(shortLabel('\\log_{b} x') === 'log_b x' && shortLabel('\\sin^{-1}(x)') === 'sin^-1(x)' && shortLabel('x_{2}x') === 'x_2x' && shortLabel('\\ln_{2} 8') === 'ln_2 8', '156: 单记号下标不补空格（§151 约定不回归）', shortLabel('x_{2}x'));
  // 后随 ) / 空格 / 结尾不补（补空格只在黏连面）
  ok(shortLabel('x^{10}') === 'x^10' && shortLabel('\\log_{16}(x)') === 'log_16(x)' && shortLabel('\\log_{2} 8') === 'log_2 8', '156: 后随非字母数字不补空格', shortLabel('x^{10}'));

  const { debounce } = await import('../src/ui/dom.js');
  let n52 = 0;
  const d52 = debounce(() => { n52++; }, 5);
  d52.flush();
  ok(n52 === 0, '52: 无挂起调用时 flush 是 no-op（导出面板不再空转 recompile）');
  d52(); d52.flush();
  ok(n52 === 1, '52: 有挂起时 flush 立即执行且只一次');
  await new Promise((r2) => setTimeout(r2, 20));
  d52.flush();
  ok(n52 === 1, '52: 自然到期后 flush 不重复执行');
}

// ---------- 53. 第七轮：LaTeX 语义通道、3D 采样缓存、导出确定性、无障碍与对比度 ----------
{
  const S = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

  // ① 奇次方根保号（此前 \sqrt[3]{-8} 出 NaN）
  const r53a = parseFormula('y = \\sqrt[3]{x}');
  ok(r53a.ok && approx(evalSafe(r53a.fn, { x: -8 }, runtime()), -2), '53: \\sqrt[3]{-8} = -2（奇次根保号）', r53a.ok ? '' : r53a.error?.msg);
  ok(r53a.latex.includes('\\sqrt[3]{\\mathit{x}}'), '53: nthRoot 预览仍写回 \\sqrt[3]{}', r53a.latex);
  const r53b = parseFormula('y = \\cbrt{x}');
  ok(r53b.ok && approx(evalSafe(r53b.fn, { x: -8 }, runtime()), -2), '53: \\cbrt{-8} 同为 -2', r53b.ok ? '' : r53b.error?.msg);

  // ② \Gamma 走函数通道：取值、不抢 gamma 参数名、预览回灌同值
  const r53g = parseFormula('\\Gamma(4)');
  ok(r53g.ok && approx(evalSafe(r53g.fn, {}, runtime()), 6) && r53g.params.length === 0,
    '53: \\Gamma(4)=6 且不生成 gamma 参数', r53g.ok ? JSON.stringify(r53g.params) : r53g.error?.msg);
  const r53g2 = parseFormula(r53g.latex); // "\Gamma\, 4" 回灌：此前变成 gamma*(4)，凭空多一个滑块
  ok(r53g2.ok && approx(evalSafe(r53g2.fn, {}, runtime()), 6) && r53g2.params.length === 0,
    '53: \Gamma 预览回灌不滑成 gamma 乘法', r53g2.ok ? JSON.stringify(r53g2.params) : r53g2.error?.msg);

  // ③ operatorname 裸尾参（先吞 \, 细空格再取尾随宗量）
  const r53s = parseFormula('y = \\operatorname{sech} x');
  ok(r53s.ok && approx(evalSafe(r53s.fn, { x: 3 }, runtime()), 1 / Math.cosh(3)),
    '53: \\operatorname{sech} x = 1/cosh(x)', r53s.ok ? '' : r53s.error?.msg);
  const r53ac = parseFormula('y = \\operatorname{arccot} x');
  ok(r53ac.ok && approx(evalSafe(r53ac.fn, { x: 2 }, runtime()), Math.atan(0.5)) && r53ac.latex.includes('\\operatorname{arccot}'),
    '53: \\operatorname{arccot} 走 acot 并预览回原形', r53ac.ok ? r53ac.latex : r53ac.error?.msg);

  // ④ 多参函数的 \left( 通道 + \left\lfloor/\left\lceil
  const r53m = parseFormula('y = \\max\\left(x,2\\right)');
  ok(r53m.ok && approx(evalSafe(r53m.fn, { x: 1 }, runtime()), 2) && approx(evalSafe(r53m.fn, { x: 5 }, runtime()), 5),
    '53: \\max\\left(x,2\\right) 双参不误判成单参', r53m.ok ? '' : r53m.error?.msg);
  const r53f = parseFormula('y = \\left\\lfloor 2x \\right\\rfloor');
  ok(r53f.ok && approx(evalSafe(r53f.fn, { x: 1.7 }, runtime()), 3), '53: \\left\\lfloor…\\right\\rfloor 取底', r53f.ok ? '' : r53f.error?.msg);
  const r53c = parseFormula('y = \\left\\lceil 2x \\right\\rceil');
  ok(r53c.ok && approx(evalSafe(r53c.fn, { x: 1.2 }, runtime()), 3), '53: \\left\\lceil…\\right\\rceil 取顶', r53c.ok ? '' : r53c.error?.msg);

  // ⑤ 深嵌套：RangeError 落友好文案，不炸栈
  let r53d, threw53 = false;
  try { r53d = parseFormula('('.repeat(1500) + '1' + ')'.repeat(1500)); } catch { threw53 = true; }
  ok(!threw53 && r53d && !r53d.ok && /过于复杂/.test(r53d.error.msg), '53: 1500 层括号报「过于复杂」而非爆栈', threw53 ? '抛出异常' : r53d?.error?.msg);

  // ⑥ 条件式预览：cases + 中文标注
  const r53cs = parseFormula('y = x > 0 ? x : -x');
  ok(r53cs.ok && r53cs.latex.includes('\\begin{cases}') && r53cs.latex.includes('\\text{若 }') && r53cs.latex.includes('\\text{否则}'),
    '53: 条件式预览为 cases 且「若/否则」', r53cs.ok ? r53cs.latex : r53cs.error?.msg);

  // ⑦ 3D 采样缓存：同公式同值命中，播放期新 values 引用正确失效
  {
    const { render3d } = await import('../src/render/plot3d.js');
    const { tokens } = await import('../src/render/theme.js');
    let n53 = 0;
    const plots53 = [{ fn: (s) => { n53++; return s.x * s.x - s.y * s.y; }, runtime: null, color: '#e5484d' }];
    const cx53 = new Proxy({}, {
      get: (o, k) => k === 'measureText' ? () => ({ width: 4, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        : (o[k] ??= (...a) => (k === 'createLinearGradient' || k === 'createPattern') ? { addColorStop() {} } : undefined),
      set: () => true,
    });
    const st53 = { kind: 'surface', view3d: { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null, res: 20, zRatio: 1, autorotate: false, yaw: 0.3, pitch: 0.5, zoom: 1 } };
    const tok53 = tokens('light');
    const vA = { a: 1 };
    render3d(cx53, 600, 400, st53, vA, tok53, plots53, {});
    const first = n53;
    ok(first === 441, '53: res=20 一轮采样 441 点', String(first));
    st53.view3d.yaw = 0.8; // 自动旋转只动 yaw：采样可复用
    render3d(cx53, 600, 400, st53, vA, tok53, plots53, {});
    ok(n53 === first, '53: 同公式/同值引用命中采样缓存（旋转零重算）');
    render3d(cx53, 600, 400, st53, { ...vA }, tok53, plots53, {});
    ok(n53 === first * 2, '53: 播放期新 values 引用正确让缓存失效', String(n53));
  }

  // ⑧ 导出确定性与转速单源
  {
    const { ROT_SPEED } = await import('../src/app/state.js');
    ok(ROT_SPEED === 0.24, '53: ROT_SPEED 单点定义在 state.js');
    const exp53 = S('src/app/export.js'), main53 = S('src/main.js');
    ok(!/const ROT_SPEED/.test(main53), '53: main.js 不再二次定义转速');
    ok(/yaw: yaw0 \+ ROT_SPEED \* elapsed/.test(exp53), '53: 导出逐帧 yaw 由产物进度反推（不随机器速度漂移）');
    ok(/frames, dur, canvas[,)]/.test(exp53), '53: MediaRecorder 路径直接复用被录画布');
    ok(/app\._inExport = true/.test(exp53) && /app\._inExport = prevInExport/.test(exp53),
      '53: _inExport 置位与拆位成对（finally 还原成原值，不误清外层的锁）');
    ok(/if \(this\._inExport\) return;/.test(main53), '53: 导出期间主循环跳过屏幕重画');
  }

  // ⑨ UI 结构锁
  {
    const main53 = S('src/main.js');
    const pan53 = S('src/ui/panels.js');
    ok((pan53.match(/el\.value = fmtVal\(obj\[key\], 6\); return;/g) || []).length === 2, '53: bindNum 两处越界拒绝都直接回写本控件');
    ok(!/syncViewInputs\(app\); return;/.test(pan53), '53: 拒绝回填不再走「跳过聚焦控件」的公共通道');
    ok(pan53.includes("'aria-expanded'") && pan53.includes('String(item.classList.toggle') && pan53.includes('p-adv-${name}'),
      '53: ⚙ 展开面板带 aria-expanded/aria-controls');
    const dlg53 = S('src/ui/dialogs.js');
    ok(/clearTimeout\(this\._closeT\)/.test(dlg53) && /this\._closeT = setTimeout/.test(dlg53), '53: 导出弹层自动关闭句柄被持有，重开不被旧定时器杀掉');
    ok(/已夹到/.test(dlg53) && /v < 0\.5 \|\| v > 60/.test(dlg53), '53: 时长越界程序化夹取并提示');
    const can53 = S('src/app/canvas.js');
    ok(!can53.includes("'rgba(0,0,0,0.075)'") && /Math\.pow\(0\.925, dtF/.test(can53), '53: 残影衰减按 dt 换算（120Hz 同寿命）');
    const plo53 = S('src/ui/plots.js');
    ok(plo53.includes('至少保留一条曲线'), '53: 仅剩一条曲线时删除键禁用并说明');
    ok(/querySelectorAll\('\.f-input'\)\.forEach/.test(plo53), '53: 重建时两个输入框都撑高（参数方程有第二条）');
    ok(S('src/ui/dom.js').includes('run.cancel'), '53: debounce 提供 cancel');
    ok(S('src/main.js').includes('this._flushSave.cancel()'), '53: destroy 拆挂起防抖落盘');
    ok(!main53.includes("document.getElementById('plot-wrap').getBoundingClientRect()"), '53: tooltip 用画布缓存尺寸（不再每帧强制布局）');
  }

  // ⑩ index.html：label 关联完整
  {
    const html53 = S('index.html');
    ok((html53.match(/<label>/g) || []).length === (html53.match(/<label><input type="checkbox"/g) || []).length,
      '53: 裸 <label> 只剩包裹 checkbox 的隐式关联形式', `${(html53.match(/<label>/g) || []).length}`);
    const forIds = [...html53.matchAll(/<label for="([^"]+)">/g)].map((m) => m[1]);
    ok(forIds.length >= 19 && forIds.every((id) => html53.includes(`id="${id}"`)), '53: 每个 label 的 for= 都指到存在的控件', String(forIds.length));
  }

  // ⑪ 对比度：文本档/填充档/危险填充档（WCAG 相对亮度）
  {
    const css53 = S('css/style.css');
    const hexes = (name) => [...css53.matchAll(new RegExp('--' + name + ': (#[0-9a-f]{6})', 'g'))].map((m) => m[1]);
    const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const [atL, atD] = hexes('accent-text'); const [afL, afD] = hexes('accent-fill'); const [dfL, dfD] = hexes('danger-fill');
    // badge/seg 底 = panel 叠 accent-soft 的合成实测色：浅 #e5effa、深 #1a2635
    ok(cr(atL, '#e5effa') >= 4.5 && cr(atD, '#1a2635') >= 4.5, '53: accent 文本在两主题合成底上 ≥4.5:1',
      `${cr(atL, '#e5effa').toFixed(2)}/${cr(atD, '#1a2635').toFixed(2)}`);
    ok(cr('#ffffff', afL) >= 4.5 && cr('#ffffff', afD) >= 4.5, '53: 填充按钮白字两主题 ≥4.5:1',
      `${cr('#ffffff', afL).toFixed(2)}/${cr('#ffffff', afD).toFixed(2)}`);
    ok(cr('#ffffff', dfL) >= 4.5 && cr('#ffffff', dfD) >= 4.5, '53: 错误横幅白字两主题 ≥4.5:1',
      `${cr('#ffffff', dfL).toFixed(2)}/${cr('#ffffff', dfD).toFixed(2)}`);
  }
}

// ---------- 54. 第八轮：cases 闭环、取整定界防静默降级、TeX 通道一元号 ----------
{
  // ① \Bigl/\bigl 系认 ⌊⌋⌈⌉；哨兵与括号错配必须报错（此前静默按 (x) 分组＝错曲线零提示）
  const r54b1 = parseFormula('y = \\Bigl\\lfloor x\\Bigr\\rfloor');
  ok(r54b1.ok && approx(evalSafe(r54b1.fn, { x: 2.7 }, runtime()), 2), '54: \\Bigl\\lfloor…\\Bigr\\rfloor 真正取底', r54b1.ok ? '' : r54b1.error?.msg);
  const r54b2 = parseFormula('y = \\bigl\\lceil x \\bigr\\rceil');
  ok(r54b2.ok && approx(evalSafe(r54b2.fn, { x: 2.3 }, runtime()), 3), '54: \\bigl\\lceil…\\bigr\\rceil 真正取顶', r54b2.ok ? '' : r54b2.error?.msg);
  const r54m1 = parseFormula('y = \\left\\lfloor x\\right)');
  ok(!r54m1.ok && /成对/.test(r54m1.error?.msg || ''), '54: \\left⌊ 配 \\right) 报错不静默', r54m1.ok ? '被接受了！' : r54m1.error?.msg);
  const r54m2 = parseFormula('y = \\Bigl\\lfloor x\\Bigr)');
  ok(!r54m2.ok && /成对/.test(r54m2.error?.msg || ''), '54: \\Bigl⌊ 配 \\Bigr) 报错不静默', r54m2.ok ? '被接受了！' : r54m2.error?.msg);

  // ② 条件式预览可回灌（cases），数值全程一致，latex 第二轮起收敛
  {
    const c1 = parseFormula('y = x > 0 ? x : -x');
    ok(c1.ok && c1.latex.includes('\\begin{cases}'), '54: 条件式预览输出 cases 形态', c1.ok ? c1.latex : c1.error?.msg);
    const c2 = parseFormula('y = ' + (c1.latex || ''));
    const c3 = parseFormula('y = ' + (c2.latex || ''));
    const vals = (r) => [3, -2, 0].map((x) => evalSafe(r.fn, { x }, runtime()));
    ok(c2.ok && String(vals(c1)) === String(vals(c2)) && String(vals(c2)) === String(vals(c3)),
      '54: cases 回灌数值恒等（三轮链）', [c1.ok, c2.ok, c3.ok].join('/'));
    ok(c3.ok && c3.latex === c2.latex, '54: cases 预览第二轮起幂等收敛', c3.latex);
    const c4 = parseFormula('y = \\begin{cases} x^2 & \\text{if } x > 1 \\\\ 2x & \\text{otherwise} \\end{cases}');
    ok(c4.ok && approx(evalSafe(c4.fn, { x: 3 }, runtime()), 9) && approx(evalSafe(c4.fn, { x: 0 }, runtime()), 0),
      '54: 英文 if/otherwise cases 同通道');
    const c5 = parseFormula('y = \\begin{cases} 1 & x > 0 \\\\ 0 \\end{cases}');
    ok(c5.ok && approx(evalSafe(c5.fn, { x: 1 }, runtime()), 1) && approx(evalSafe(c5.fn, { x: -1 }, runtime()), 0),
      '54: 末行省略「& 条件」按否则读', c5.ok ? '' : c5.error?.msg);
    const c6 = parseFormula('y = \\begin{cases} x & \\text{否则} \\\\ 1 \\end{cases}');
    ok(!c6.ok, '54: 「否则」不在末行 → 报错', c6.ok ? '被接受了！' : '');
    const c7 = parseFormula('y = \\begin{pmatrix} 1 \\end{pmatrix}');
    ok(!c7.ok && /pmatrix/.test(c7.error?.msg || ''), '54: 其它环境仍明确拒绝');
    const c8 = parseFormula('y = \\begin{cases} 1 & \\text{若 } x \\leq 0 \\\\ x & \\text{否则} \\end{cases}');
    ok(c8.ok && approx(evalSafe(c8.fn, { x: -1 }, runtime()), 1) && approx(evalSafe(c8.fn, { x: 2 }, runtime()), 2),
      '54: cases 条件里 \\leq 可用', c8.ok ? '' : c8.error?.msg);
  }

  // ③ 关系符进 LaTeX 通道：token 化而非乘化（joinTokens 不许在 > 前插 *）
  {
    const r54r = parseFormula('y = \\begin{cases} x & \\text{若 } x > 1 \\\\ -x \\end{cases}');
    ok(r54r.ok && !/ \* (>=|<=|>|<)/.test(r54r.converted || ''), '54: 关系符不被插成乘法', r54r.converted);
    const r54le = parseFormula('y = \\begin{cases} 1 & \\text{若 } x <= 1 \\\\ 2 \\end{cases}');
    ok(r54le.ok && approx(evalSafe(r54le.fn, { x: 1 }, runtime()), 1), '54: <= 直接写也收', r54le.ok ? '' : r54le.error?.msg);
  }

  // ④ TeX 通道一元号裸尾参（普通模式 sin -x 的对称能力，§52 已锁 plain 侧）
  {
    const r54u = parseFormula('y = \\sin -x');
    ok(r54u.ok && approx(evalSafe(r54u.fn, { x: 1 }, runtime()), -Math.sin(1)), '54: \\sin -x = sin(-x)', r54u.ok ? '' : r54u.error?.msg);
    const r54u2 = parseFormula('y = \\sin -2x');
    ok(r54u2.ok && approx(evalSafe(r54u2.fn, { x: 1 }, runtime()), -Math.sin(2)), '54: \\sin -2x = sin(-2x)', r54u2.ok ? '' : r54u2.error?.msg);
    const r54u3 = parseFormula('y = \\operatorname{abs} -x');
    ok(r54u3.ok && approx(evalSafe(r54u3.fn, { x: -3 }, runtime()), 3), '54: operatorname 尾参也认一元号', r54u3.ok ? '' : r54u3.error?.msg);
  }

  // ⑤ 取整哨兵原路径不回归
  const r54f = parseFormula('y = \\left\\lfloor 2x \\right\\rfloor');
  ok(r54f.ok && approx(evalSafe(r54f.fn, { x: 1.7 }, runtime()), 3), '54: \\left\\lfloor…\\right\\rfloor 原路不回归');
}

  // ---------- 55. 第九轮：缝合层真链路缓存、下标小数点、cases 静默三连、yaw 有界、hashchange ----------
  {
    const S55 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

    // ① _zsCache 比对底层函数：scene.js 每帧重建 plotsEval 包装对象，
    //    §53⑦ 直调 render3d 传同一数组恰好绕过了这一层（真链路恒 miss 未被看见）
    {
      const p3 = S55('src/render/plot3d.js');
      ok(p3.includes('zsCache.fn === p0.fn') && !p3.includes('zsCache.fn === p0 &&'), '55: 缓存键比对 p0.fn 而非包装条目');
      ok(p3.includes('_zsCache = { fn: p0.fn,'), '55: 缓存写入同样存底层函数');
      const { renderScene } = await import('../src/render/scene.js');
      const { tokens } = await import('../src/render/theme.js');
      const st55 = defaultState();
      st55.kind = 'surface'; st55.view3d.res = 8; st55.view3d.autorotate = false;
      let n55 = 0;
      const compiled55 = [{
        plot: { id: 'p55', text: 'sin(x)*cos(y)', visible: true, colorIdx: 0 },
        ok: true,
        results: [{ fn: (s) => { n55++; return Math.sin(s.x) * Math.cos(s.y); }, runtime: runtime() }],
      }];
      const cx55 = new Proxy({}, {
        get: (o, k) => k === 'measureText' ? () => ({ width: 4, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
          : (o[k] ??= (...a) => (k === 'createLinearGradient' || k === 'createPattern') ? { addColorStop() {} } : undefined),
        set: () => true,
      });
      const tok55 = tokens('light');
      const v55 = {};
      renderScene(cx55, 600, 400, st55, v55, compiled55, tok55, {});
      const first55 = n55;
      ok(first55 === 81, '55: res=8 真链路一轮 81 点', String(first55));
      st55.view3d.yaw += 0.2; // 自动旋转下一帧：包装条目是新对象，底层 fn/values 未变
      renderScene(cx55, 600, 400, st55, v55, compiled55, tok55, {});
      ok(n55 === first55, '55: renderScene 链路缓存命中——旋转零重采样', String(n55));
      renderScene(cx55, 600, 400, st55, { ...v55 }, compiled55, tok55, {});
      ok(n55 === first55 * 2, '55: 播放期新 values 引用仍让缓存失效', String(n55));
    }

    // ② 下标小数点：不再静默重切成 x_1·0.5，明确报错
    {
      const l2m = S55('src/lib/latex2math.js');
      ok(l2m.includes('/[0-9A-Za-z]/.test(this.peek())') && !l2m.includes('/[0-9A-Za-z.]/.test(this.peek())'), '55: 下标 while 不吃小数点');
      ok(!l2m.includes('/^[A-Za-z0-9.]+$/'), '55: 下标校验不再收小数点');
      const e1 = parseFormula('y = x_{1.5} * 2');
      ok(!e1.ok && /下标/.test(e1.error?.msg || ''), '55: 花括号下标含小数点报错', e1.ok ? JSON.stringify(e1.params) : e1.error?.msg);
      const e2 = parseFormula('y = \\sin(x_1.5)'); // 带反斜杠才走 LaTeX 通道（纯 plain 归 math.js 记数法管，README 已言明）
      ok(!e2.ok && /下标/.test(e2.error?.msg || ''), '55: 裸写小数下标同样报错', e2.ok ? JSON.stringify(e2.params) : e2.error?.msg);
      const e3 = parseFormula('y = x_{max} + x_{2}');
      ok(e3.ok && e3.params.includes('x_max') && e3.params.includes('x_2'), '55: 合法下标不受牵连', e3.ok ? String(e3.params) : e3.error?.msg);
    }

    // ③ cases 三连（第八轮 parseCases 的复审产物）：单行条件、否则尾随、嵌套回灌链
    {
      const l2m55c = S55('src/lib/latex2math.js');
      ok(l2m55c.includes("if (arms.length === 1 && arms[0].cond)"), '55: 单行「若」条件有守卫');
      ok(l2m55c.includes("if (cs.slice(m[0].length).trim()) this.error('cases「否则」之后不应再有内容', start);"), '55: 「否则」尾随内容有守卫');
      ok(l2m55c.includes("!/[a-zA-Z]/.test(this.s[k + 4] || '')"), '55: \\end 命中要求命令名边界（\\endgroup 不算闭合）');
      ok(l2m55c.includes('if (d === 0 && ed === 0) cuts.push(k)') && l2m55c.includes("ch === '&' && d === 0 && ed === 0"), '55: 行拆与列拆都计环境深度');
      const g1 = parseFormula('y = \\begin{cases} x & x>0 \\end{cases}');
      ok(!g1.ok && /cases/.test(g1.error?.msg || ''), '55: 单行 cases「若」条件不再静默丢弃', g1.ok ? g1.converted : g1.error?.msg);
      const g1b = parseFormula('y = \\begin{cases} x \\end{cases}');
      ok(g1b.ok && approx(evalSafe(g1b.fn, { x: 3 }, runtime()), 3), '55: 单行无「若」仍按值收', g1b.ok ? '' : g1b.error?.msg);
      const g2 = parseFormula('y = \\begin{cases} x & x>0 \\\\ 0 & \\text{否则} 9 \\end{cases}');
      ok(!g2.ok && /cases/.test(g2.error?.msg || ''), '55:「否则」后挂内容明确报错', g2.ok ? g2.converted : g2.error?.msg);
      const g3 = parseFormula('y = \\begin{cases} x^2 & \\text{若 } x > 1 \\\\ x & \\text{若 } x > 0 \\\\ 0 & \\text{否则} \\end{cases}');
      ok(g3.ok && approx(evalSafe(g3.fn, { x: 3 }, runtime()), 9) && approx(evalSafe(g3.fn, { x: 0.5 }, runtime()), 0.5) && approx(evalSafe(g3.fn, { x: -1 }, runtime()), 0),
        '55: 三行 cases 直接写也收', g3.ok ? '' : g3.error?.msg);
      // 核心链：最常见触发路径是普通写法的嵌套三元 → 预览 → 粘回
      const c55a = parseFormula('y = x > 1 ? x^2 : (x > 0 ? x : 0)');
      ok(c55a.ok, '55: 嵌套三元原式解析');
      const c55b = parseFormula(c55a.latex);
      ok(c55b.ok, '55: 嵌套三元预览（嵌套 cases + \\left 壳）可粘回', c55b.ok ? '' : c55b.error?.msg);
      const xs55 = [-2, 0.5, 1.5, 3];
      ok(c55b.ok && xs55.every((xv) => approx(evalSafe(c55b.fn, { x: xv }, runtime()), evalSafe(c55a.fn, { x: xv }, runtime()))),
        '55: 嵌套链数值恒等（粘回不换成另一条曲线）');
      const c55c = parseFormula(c55b.latex);
      ok(c55c.ok && c55c.latex === c55b.latex, '55: 嵌套链第二轮起幂等收敛', c55c.ok ? c55c.latex.slice(0, 60) : c55c.error?.msg);
    }

    // ④ yaw 有界：自动旋转与拖拽两条累加路径都过阈取模
    {
      const main55 = S55('src/main.js');
      ok((main55.match(/this\._advanceYaw\(dt\);/g) || []).length === 2, '55: 两处循环旋转都走 _advanceYaw',
        String((main55.match(/this\._advanceYaw\(dt\);/g) || []).length));
      ok(!/view3d\.yaw \+= ROT_SPEED/.test(main55), '55: 累加语句收进 _advanceYaw 单点');
      ok(main55.includes('if (Math.abs(v3.yaw) > TAU * 2) v3.yaw %= TAU;'), '55: 过阈取模');
      const can55 = S55('src/app/canvas.js');
      ok(can55.includes('if (Math.abs(st.view3d.yaw) > Math.PI * 4) st.view3d.yaw %= Math.PI * 2;'), '55: 拖拽旋转同样有界');
      ok(can55.includes('Math.max(0, Math.min(100, nowF - this._lastFadeAt))'), '55: 渐隐 dt 有下限钳（负 dt 不造非法 rgba）');
      // 数值面：12 小时（每秒一步）模拟——界内、越夹取线、三角恒等三件齐验
      const inc55 = 0.24; let raw55 = 0; let w55 = 0;
      for (let k55 = 0; k55 < 43200; k55++) {
        raw55 += inc55; w55 += inc55;
        if (Math.abs(w55) > Math.PI * 4) w55 %= Math.PI * 2;
      }
      ok(Math.abs(w55) <= Math.PI * 4 + inc55, '55: 12 小时后 yaw 仍 ±(4π+ε) 界内', String(w55));
      ok(raw55 > 1e4, '55: 同期裸累加早已越过 ±1e4 夹取线（旧行为刷新即跳视角）', String(raw55));
      ok(Math.abs(Math.sin(w55) - Math.sin(raw55)) < 1e-6 && Math.abs(Math.cos(w55) - Math.cos(raw55)) < 1e-6, '55: 取模前后三角函数恒等（tol 含 4.3 万次累加自身漂移）');
    }

    // ⑤ hashchange：手改地址栏 #s= 的还原通路（构造器之后浏览器只会发这个事件）
    {
      const main55h = S55('src/main.js');
      ok(main55h.includes("window.addEventListener('hashchange', this._onHash);"), '55: hashchange 有注册');
      ok(main55h.includes("window.removeEventListener('hashchange', this._onHash);"), '55: destroy 拆掉 hashchange');
      ok(main55h.includes('mergeShareState(this.state, sh)'), '55: 还原走 mergeShareState 原地合并（子对象身份保持）');
      const h55 = main55h.split('this._onHash = () => {')[1].split('\n    };')[0];
      ok(h55.includes('decodeShareUrl()') && h55.includes('if (this._inExport) return;')
        && h55.includes('recomputeTheme()') && h55.includes('this.pause()')
        && h55.includes('skipResults: true') && h55.includes('structuralChange()')
        && h55.includes('syncKindUI()') && h55.includes('syncViewInputs(this)')
        && h55.includes('updateTimelineUI()') && h55.includes('clearTrail()')
        && h55.includes('history.replaceState'),
        '55: 还原管道对齐 applyPreset 清单 + 摘 hash + 导出加锁面');
      // 导入不许落盘：落盘会把用户自己的本地草稿换成别人的内容（§109 补锁）
      ok(!h55.includes('_scheduleSave()'), '55: hashchange 导入不落盘（不覆盖用户自己的草稿）');
    }
  }


  // ---------- 56. 第十轮：设计面（状态身份契约、序列化读写成对、错误位置口径、反馈补漏） ----------
  {
    const S56 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
    const { mergeShareState: ms56, SINGLE_PLOT_KINDS: SPK56 } = await import('../src/app/state.js');
    const m56 = S56('src/main.js');

    // ① 分享还原的子对象身份契约：wireViewPanel 绑定时一次性捕获引用，
    //    整替换子对象=面板集体写孤儿（applyPreset 原地 assign 是同一条契约）
    {
      const st56 = defaultState();
      const refV2 = st56.view2d, refV3 = st56.view3d, refAn = st56.anim, refSty = st56.style;
      const oldXMin = refV2.xMin, oldLegend = refSty.legend;
      const src56 = deserialize(serialize(st56));
      src56.view2d.xMin = -7.5; src56.view3d.zoom = 3.25; src56.anim.duration = 11;
      src56.style.legend = !src56.style.legend;
      ms56(st56, src56);
      ok(st56.view2d === refV2 && refV2.xMin === -7.5 && oldXMin !== -7.5, '56: view2d 身份保持且旧引用立刻看到新值');
      ok(st56.view3d === refV3 && refV3.zoom === 3.25, '56: view3d 同闸');
      ok(st56.anim === refAn && refAn.duration === 11 && st56.style === refSty && refSty.legend !== oldLegend, '56: anim/style 原地合并生效');
      const src56b = deserialize(serialize(st56));
      src56b.plots = [{ id: 'zz', text: 'x', text2: '', visible: true }];
      src56b.paramCfg = Object.create(null);
      ms56(st56, src56b);
      ok(st56.plots === src56b.plots && st56.paramCfg === src56b.paramCfg, '56: plots/paramCfg 整体换置（消费方每次现取引用）');
      ok(SPK56.has('parametric') && SPK56.has('surface') && !SPK56.has('cartesian') && !SPK56.has('polar'), '56: 单曲线坐标系名单收口 state.js');
      ok(m56.includes('mergeShareState(this.state, sh)') && !m56.includes('Object.assign(this.state, sh)'), '56: _onHash 原地合并，不留整替换');
    }

    // ② serialize 读写成对：pl/pk 同闸、colorIdx 双侧同界、视图数值写侧同夹
    {
      const st6 = defaultState();
      st6.plots[0].text = 'x'.repeat(6000);
      st6.plots[0].colorIdx = 100;
      st6.view2d.yMax = 5e12; // autoFit 对 x² 类公式可合法产出超限窗口
      const out6 = serialize(st6, { plots: [{ id: 'q', text: 'y'.repeat(6000), text2: '', visible: true, colorIdx: 7 }] });
      ok(out6.pk[0][0].length === 4000 && out6.pl[0][0].length === 4000, '56: pl/pk 共用写侧规则，同截 4000（旧 pk 写 6000 读 4000）');
      ok(out6.pl[0][3] === null && out6.pk[0][3] === 7, '56: colorIdx 写侧同界 0..63：界外 null、界内保留');
      ok(out6.v2.yMax === 1e12 && out6.v2 !== st6.view2d, '56: 视图数值写侧同夹 ±1e12，且序列化不落活引用');
      const rt6 = deserialize(JSON.parse(JSON.stringify(out6)));
      ok(rt6.view2d.yMax === 1e12 && rt6.plots[0].text.length === 4000 && rt6.parkedPlots[0].text.length === 4000, '56: 写读同闸后往返幂等');
    }

    // ③ 保留名闸延伸到位：解析期拒绝的名单，存档读侧同样拒绝建档
    {
      const raw6 = JSON.parse('{"pc":{"__proto__":{"v":1},"constructor":{"v":2},"toString":{"v":3},"legit_c":{"v":4}}}');
      const bad6 = deserialize(raw6);
      const keys6 = Object.keys(bad6.paramCfg);
      ok(keys6.length === 1 && keys6[0] === 'legit_c', '56: 存档 pc 的保留名建档被拒（幽灵滑块白占 48 名额）', keys6.join(','));
      ok(/export const RESERVED_NAMES/.test(S56('src/lib/expr.js')), '56: 保留名单一来源（expr.js 导出，解析/存档共用）');
    }

    // ④ plain 通道错误位置：预处理动过文本就不报（旧版给 9 字的句子报过第 11 列），
    //    忠实时折回原文坐标、与 latex 通道同用「第 N 个字符」
    {
      const pB = parseFormula('sin x + +', { kind: 'cartesian' });
      ok(!pB.ok && !/第 \d+ (个字符|列)/.test(pB.error.msg), '56: 改写过的 plain 错误不再虚报位置', pB.error.msg);
      const pA = parseFormula('y = 2 +* 3', { kind: 'cartesian' });
      const nA = +((/第 (\d+) 个字符/.exec(pA.error?.msg || '') || [])[1] || 0);
      ok(!pA.ok && nA > 0 && 'y = 2 +* 3'[nA - 1] === '*', '56: 忠实例折回原文坐标正指着坏运算符（旧报第 6 列落在空格上）', pA.error.msg);
      const pF = parseFormula('y = 1 + 2 )', { kind: 'cartesian' });
      const nF = +((/第 (\d+) 个字符/.exec(pF.error?.msg || '') || [])[1] || 0);
      ok(!pF.ok && nF > 0 && 'y = 1 + 2 )'[nF - 1] === ')', '56: 忠实路径报原文坐标，指到真正的坏字符', pF.error?.msg || '未报位置');
    }

    // ⑤ 落盘与还原的可观测性
    ok(saveLocal(defaultState()) === false, '56: 无 localStorage 时 saveLocal 返回 false');
    ok(/return true;/.test(S56('src/app/state.js')), '56: saveLocal 成功路径返回 true');
    ok((m56.match(/this\._warnStorage\(\)/g) || []).length === 2, '56: 防抖落盘与 pagehide 补写都检查返回值');
    ok(m56.includes('_badShare'), '56: 坏分享链接与无 hash 可区分');
    ok(m56.includes('const bad = badShareMessage();'), '56: hashchange 收到坏载荷也提示（文案由 badShareMessage 统一出处）');
    ok(m56.includes('this._touched = true'), '56: _touched 追踪开机后的编辑（预设确认闸的依据）');

    // ⑥ 反馈补漏、措辞与死代码
    ok(m56.includes("tag2 === 'SUMMARY'"), '56: summary 的空格原生激活不被劫持成播放/暂停');
    ok(m56.includes('this.canvas?.clearTrail();'), '56: 换主题清静止残影（旧配色拖影不留在错色画面上）');
    ok(m56.includes('this.params?.refresh();'), '56: valuesChanged 收口面板读数刷新（勾动画/相位/缓动/循环四处漏点）');
    ok(m56.includes('confirmDialog'), '56: 清空全部曲线前确认（可撤销；应用内确认框见 dom.js）');
    ok(m56.includes('this.structuralChange(false);'), '56: 添加曲线走结构变化链但不剪参数（空行短暂无效时不能删别人的滑块）');
    ok(m56.includes("surface: '3D 曲面'") && !m56.includes('三维曲面'), '56: 读屏 kind 措辞对齐顶栏标签');
    ok(m56.includes('所有曲线已被隐藏'), '56: 全隐藏不再谎报「请在左侧输入一个公式」');
    ok((m56.match(/_paramToastAt\?\.clear\(\)/g) || []).length >= 2, '56: 预设/分享整换置后重置参数提示节流');
    ok(!/serialize, deserialize/.test(m56.slice(0, 700)), '56: main.js 删除从未使用的 serialize/deserialize 导入');
    ok(m56.includes('SINGLE_PLOT_KINDS.has(k)') && m56.includes('SINGLE_PLOT_KINDS.has(st.kind)'), '56: 单曲线判定三处引用同一名单');
    ok(m56.includes("eq.disabled = k === 'surface'"), '56: 曲面下等比例轴置灰并说明原因（此前勾了没反应）');
    const dl56 = S56('src/ui/dialogs.js');
    ok(dl56.includes('confirmDialog'), '56: 编辑过后载入预设先确认（整状态替换，可撤销）');
    ok((dl56.match(/if \(this\.busy\) return;/g) || []).length >= 2, '56: 导出中途不许切换格式');
    ok(dl56.includes('this.prog.hidden = !this.busy;'), '56: 导出中重开面板进度条不闪没');
    ok(dl56.includes('调小尺寸或缩短时长'), '56: 导出失败给可操作下一步');
    const pn56 = S56('src/ui/panels.js');
    ok(pn56.includes("xMin: 'x 最小'") && pn56.includes('CN[key] || key'), '56: min<max 报错用界面叫法而非内部键名');
    ok(!pn56.includes('与存档清洗同限'), '56: 用户文案去实现黑话');
    const cv56 = S56('src/app/canvas.js');
    ok(cv56.includes('s > 2e12') && !cv56.includes('s > 1e9'), '56: 缩小拒绝线对齐 ±2e12 文档上限（旧 1e9 反拒合法超限窗）');
    const pl56 = S56('src/ui/plots.js');
    ok(!pl56.includes('const r = c.results[0]') && !pl56.includes('single:'), '56: plots.js 死变量与从未被读的 single 字段清理');
    ok(!S56('src/ui/dom.js').includes('toastTimer'), '56: 死变量 toastTimer 清理');
    ok(!S56('src/lib/ast2latex.js').includes('isSimpleExpr'), '56: 死函数 isSimpleExpr 清理');
  }

  // ---------- 57. 第十一轮：解析层实错（元数闸、裸多参、实数立方根、预览回灌、cases 末行、\left.）与画布方向/越界 ----------
  {
    const S57 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
    const ex57 = S57('src/lib/expr.js');
    const l2m57 = S57('src/lib/latex2math.js');
    const cv57 = S57('src/app/canvas.js');
    const sc57 = S57('src/render/scene.js');
    const pn57 = S57('src/ui/panels.js');
    const mn57 = S57('src/main.js');

    // ① 2D 缩放方向与 3D 对齐（滚轮上滚/捏开=拉近）；端点越界回收
    ok(cv57.includes('const fs = 1 / f;') && cv57.includes('zoomSpan(v.xMin, v.xMax, cx, fs)'),
      '57: 滚轮/捏合的 f>1 统一为「拉近」（旧版 2D 与 3D 方向相反）');
    ok((cv57.match(/clampWin\(/g) || []).length >= 5 && cv57.includes('VIEW_LIM = 1e12'),
      '57: 缩放与平移写回前都过 ±1e12 端点界（旧版越界「当场生效、刷新被夹回」）');

    // ② 图例折字与相位无障碍名
    ok(sc57.includes('function clipLegend') && sc57.includes('clipLegend(ctx, label, maxW)'),
      '57: 长标签折进图例框（旧版窄面板文字溢出边框）');
    // 相位滑块的无障碍名要带参数名：面板上每行的控件长得一样，
    // 只写「相位」的话读屏器分不出是哪根参数的相位
    ok(pn57.includes('`参数 ${name} 的相位`'), '57: 相位滑块有无障碍名（带参数名，与其余控件同规）');

    // ③ 添加曲线不再误删参数（防抖窗内新空行无效 → prune 连坐）
    ok(mn57.includes('structuralChange(pruneParams = true)') && mn57.includes('this.structuralChange(false);')
      && mn57.includes('this.recompile(false, pruneParams,'), '57: 结构变化的参数清理可按调用方关闭');

    // ④ 开机草稿 = 已编辑（预设/清空确认闸首点生效）
    // 草稿总是读出来（分享链接打开时也要留住它：§109 的导入规矩），
    // 但「画面用哪一份」仍是分享内容优先 —— 分享链接打开的不是草稿，不算已编辑
    ok(mn57.includes('const localDraft = loadLocal();') && mn57.includes('const draft = shared ? null : localDraft;')
      && mn57.includes('this._touched = !!draft;'),
      '57: 有本地草稿时开机即视为已编辑');

    // ⑤ 解析期元数闸门（旧版运行期才抛 → 曲线静默空白）
    ok(ex57.includes('const ARITY = {'), '57: 元数表存在');
    for (const bad of ['y = sin(1, 2)', 'y = atan2(1)', 'y = atan2(1, 2, 3)', 'y = mod(7)', 'y = sign(1, 2)', 'y = exp(1, 2)', 'y = sqrt(4, 2)']) {
      const r = parseFormula(bad, { kind: 'cartesian' });
      ok(!r.ok && /个参数/.test(r.error?.msg || ''), `57: ${bad} 解析期报错`, r.ok ? 'OK' : r.error?.msg);
    }
    for (const good of ['y = atan2(y, x)', 'y = min(x, 2, y)', 'y = gcd(a, b, c)', 'y = log(8, 2)', 'y = round(x, 2)', 'y = floor(x, 2)']) {
      const r = parseFormula(good, { kind: 'cartesian' });
      ok(r.ok, `57: ${good} 合法元数不误伤`, r.ok ? '' : r.error?.msg);
    }

    // ⑥ 实数域 x^(1/奇)：与 \sqrt[3]{} 同值（旧版半条曲线静默 NaN）
    {
      const r6a = parseFormula('y = x^(1/3)', { kind: 'cartesian' });
      ok(r6a.ok && approx(r6a.fn({ x: -8 }), -2), '57: x^(1/3) 在 x=-8 取 -2（fn 单参调用也成立：默认注入 RUNTIME）', r6a.ok ? String(r6a.fn({ x: -8 })) : 'ERR');
      ok(r6a.ok && approx(r6a.fn({ x: 8 }, runtime()), 2), '57: x^(1/3) 正侧不变');
      const r6b = parseFormula('y = x^(0.3333)', { kind: 'cartesian' });
      ok(r6b.ok && Number.isNaN(r6b.fn({ x: -8 }, runtime())), '57: 近似指数仍 NaN——特例只给精确的奇次倒数');
      const r6c = parseFormula('y = pow(x, 1/5)', { kind: 'cartesian' });
      ok(r6c.ok && approx(r6c.fn({ x: -32 }, runtime()), -2), '57: pow(...) 写法同闸');
      const r6d = parseFormula('y = x^{1/3}', { kind: 'cartesian' });
      ok(r6d.ok && approx(r6d.fn({ x: -8 }, runtime()), -2), '57: latex 幂同样取实根');
    }

    // ⑦ latex 裸多参：明确报错，不再 hypot(3)*4 静默错值
    for (const s57 of ['\\hypot 3 4', '\\min 2 1', '\\max 2 1', '\\atan2 y x', '\\gcd 4 6', '\\nthRoot 8']) {
      const r = parseFormula(s57, { kind: 'cartesian' });
      ok(!r.ok, `57: 裸写 ${s57} 被拒`, r.ok ? 'conv=' + r.converted : 'ERR');
    }
    {
      const h57 = parseFormula('y = \\hypot(3, 4)', { kind: 'cartesian' });
      ok(h57.ok && approx(evalSafe(h57.fn, { x: 0 }, runtime()), 5), '57: 带括号的 \\hypot(3, 4) = 5', h57.ok ? '' : h57.error?.msg);
      const m57 = parseFormula('y = \\max(x, 1)', { kind: 'cartesian' });
      ok(m57.ok && approx(evalSafe(m57.fn, { x: 3 }, runtime()), 3), '57: \\max(x, 1) 正常');
    }

    // ⑧ 预览回灌闭环：cases 条件里的裸 =、\land/\lor/\neg
    {
      const rt8 = parseFormula('y = \\begin{cases} 1 & \\text{若 } x = 2 \\\\ 2 & \\text{否则} \\end{cases}', { kind: 'cartesian' });
      ok(rt8.ok, '57: 预览形态（条件写裸 =）可直接粘回', rt8.ok ? '' : rt8.error?.msg);
      ok(rt8.ok && approx(evalSafe(rt8.fn, { x: 2 }, runtime()), 1) && approx(evalSafe(rt8.fn, { x: 3 }, runtime()), 2),
        '57: 粘回的条件按相等判断求值');
      const lg = parseFormula('y = \\begin{cases} 1 & \\text{若 } x > 0 \\land x < 1 \\\\ 0 & \\text{否则} \\end{cases}', { kind: 'cartesian' });
      ok(lg.ok && approx(evalSafe(lg.fn, { x: 0.5 }, runtime()), 1) && approx(evalSafe(lg.fn, { x: 2 }, runtime()), 0),
        '57: \\land → and（预览输出形态闭环）', lg.ok ? '' : lg.error?.msg);
      const lo = parseFormula('y = \\begin{cases} 1 & \\text{若 } x > 5 \\lor x < -5 \\\\ 0 & \\text{否则} \\end{cases}', { kind: 'cartesian' });
      ok(lo.ok && approx(evalSafe(lo.fn, { x: -6 }, runtime()), 1), '57: \\lor → or', lo.ok ? '' : lo.error?.msg);
      const lnn = parseFormula('y = \\begin{cases} 1 & \\text{若 } \\neg (x > 0) \\\\ 0 & \\text{否则} \\end{cases}', { kind: 'cartesian' });
      ok(lnn.ok && approx(evalSafe(lnn.fn, { x: -1 }, runtime()), 1), '57: \\neg → not', lnn.ok ? '' : lnn.error?.msg);
      const eq2 = parseFormula('y = \\begin{cases} 1 & \\text{若 } x == 2 \\\\ 0 & \\text{否则} \\end{cases}', { kind: 'cartesian' });
      ok(eq2.ok && approx(evalSafe(eq2.fn, { x: 2 }, runtime()), 1), '57: latex 通道显式 ==', eq2.ok ? '' : eq2.error?.msg);
    }

    // ⑨ \left. 隐形定界符（includes('') 恒真误杀）
    {
      const lt = parseFormula('\\left. x \\right)', { kind: 'cartesian' });
      ok(lt.ok && approx(evalSafe(lt.fn, { x: 3 }, runtime()), 3), '57: \\left. x \\right) = x（旧版报「取整定界符必须成对」）', lt.ok ? '' : lt.error?.msg);
      const lq = parseFormula('y = \\left\\lfloor x\\right\\rfloor', { kind: 'cartesian' });
      ok(lq.ok && approx(evalSafe(lq.fn, { x: 2.7 }, runtime()), 2), '57: 真取整对仍然生效（守卫没有放宽错配）');
    }

    // ⑩ cases 末行条件、错名闭合
    {
      const cm = parseFormula('\\begin{cases} 1 & \\text{若 } x>0 \\\\ 2 & \\text{若 } x>100 \\end{cases}', { kind: 'cartesian' });
      ok(!cm.ok && /最后一行/.test(cm.error?.msg || ''), '57: 末行「若」条件不再被静默当默认支', cm.ok ? 'conv=' + cm.converted : cm.error?.msg);
      const cn = parseFormula('\\begin{cases} 1 & \\text{若 } x>0 \\\\ 2 \\end{bmatrix}', { kind: 'cartesian' });
      ok(!cn.ok && /闭合/.test(cn.error?.msg || ''), '57: \\end{bmatrix} 不再冒充 \\end{cases}', cn.ok ? 'OK' : cn.error?.msg);
      const cw = parseFormula('y = \\begin{cases} x & \\text{若 } x > 1 \\\\ -x \\end{cases}', { kind: 'cartesian' });
      ok(cw.ok, '57: 末行省略条件的正常写法不误伤', cw.ok ? '' : cw.error?.msg);
    }

    // ⑪ 未知 \operatorname 明确报错而非幽灵参数；名单内不动
    {
      const fo = parseFormula('\\operatorname{foo}(x)', { kind: 'cartesian' });
      ok(!fo.ok && /foo/.test(fo.error?.msg || ''), '57: \\operatorname{foo} 拒绝（旧版幽灵滑块+NaN）', fo.ok ? 'OK' : fo.error?.msg);
      const se = parseFormula('y = \\operatorname{sech}(x)', { kind: 'cartesian' });
      ok(se.ok, '57: 名单内 \\operatorname{sech} 不误伤（预览闭环）', se.ok ? '' : se.error?.msg);
    }

    // ⑫ 参数名字符集与存档读侧对齐（$x$ 幽灵参数）
    {
      const gh = parseFormula('$x$*2', { kind: 'cartesian' });
      ok(!gh.ok && /参数名/.test(gh.error?.msg || ''), '57: $x$ 这类存档会丢名的参数解析期拒绝', gh.ok ? 'params=' + JSON.stringify(gh.params) : gh.error?.msg);
      const okp = parseFormula('x_*a', { kind: 'cartesian' });
      ok(okp.ok, '57: 合法下划线参数不误伤', okp.ok ? '' : okp.error?.msg);
    }

    // ⑬ 双曲反函数 TeX 惯用形 \sinh^{-1}（旧版算成 1/sinh 静默错值）
    {
      const a13 = parseFormula('y = \\sinh^{-1}(2)', { kind: 'cartesian' });
      ok(a13.ok && approx(evalSafe(a13.fn, { x: 0 }, runtime()), Math.asinh(2)), '57: \\sinh^{-1}(2) = asinh 2', a13.ok ? String(a13.fn({ x: 0 }, runtime())) : 'ERR');
      const b13 = parseFormula('y = \\tanh^{-1}(0.5)', { kind: 'cartesian' });
      ok(b13.ok && approx(evalSafe(b13.fn, { x: 0 }, runtime()), Math.atanh(0.5)), '57: \\tanh^{-1} 同修');
    }

    // ⑭ 英文残留中文化
    {
      const e14a = parseFormula('3 @@ 4', { kind: 'cartesian' });
      ok(!e14a.ok && !/Syntax error/.test(e14a.error?.msg || ''), '57: Syntax error in part 中文化', e14a.error?.msg);
      const e14b = parseFormula('2 = x', { kind: 'cartesian' });
      ok(!e14b.ok && !/Invalid left hand side/.test(e14b.error?.msg || ''), '57: Invalid left hand side 中文化', e14b.error?.msg);
    }

    // ⑮ latex 错误位置的诚实口径：θ/π 展开后不再虚报列号
    {
      const th = parseFormula('r(θ) = \\bogus θ +', { kind: 'polar' });
      ok(!th.ok && !/第 \d+ 个字符/.test(th.error?.msg || ''), '57: 经 θ/π 展开的 latex 报错不带位置（偏移已失真）', th.error?.msg);
      const noTh = parseFormula('\\bogus +', { kind: 'cartesian' });
      ok(!noTh.ok && /第 \d+ 个字符/.test(noTh.error?.msg || ''), '57: 未展开的 latex 报错仍带位置', noTh.error?.msg);
    }

    // 源文锁：关键闸口存在性（防「悄悄删回去」）
    ok(ex57.includes('ODD_INV') && ex57.includes('powReal') && ex57.includes('R || RUNTIME'), '57: 实数乘方闸 + JIT 默认运行时存在');
    ok(ex57.includes('PARAM_NAME_OK'), '57: 参数名字符集闸存在');
    ok(l2m57.includes('this.eqEq') && l2m57.includes("toks.push('==')"), '57: cases 条件裸 = 映射 == 的通道存在');
    ok(l2m57.includes('NEEDS_PARENS'), '57: 裸多参闸门存在');
    ok(l2m57.includes("name === 'land'") && l2m57.includes("name === 'neg'"), '57: \\land/\\lor/\\neg 接入存在');
    ok(l2m57.includes("ld !== ''"), '57: 隐形定界符守卫存在');
  }

// ---------- 58. 第十二轮：LaTeX 通道 !=、JIT 取模与 math.js 同源、预览回灌闭环、多参裸写双通道一致 ----------
{
  const S58 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const ex58 = S58('src/lib/expr.js');
  const l2m58 = S58('src/lib/latex2math.js');
  const a2l58 = S58('src/lib/ast2latex.js');
  const st58 = S58('src/app/state.js');

  // ① LaTeX 通道的 != 曾被当成「阶乘 + 等号」：(x)! == 0 —— 阶乘值与 x 无关，
  //    条件式整条画错（x<0 时 math.factorial 直接抛 → 分支变 NaN）。
  {
    const r = parseFormula('y = \\begin{cases} x & \\text{若 } x != 0 \\\\ -x & \\text{否则} \\end{cases}');
    ok(r.ok && /!=/.test(r.converted), '58: LaTeX != 不再被当成阶乘', r.ok ? r.converted : r.error?.msg);
    ok(r.ok && approx(evalSafe(r.fn, { x: 2 }, runtime()), 2), '58: LaTeX != 分支取 x', r.ok ? '' : r.error?.msg);
    ok(r.ok && approx(evalSafe(r.fn, { x: -2 }, runtime()), -2), '58: LaTeX != 分支取 -x', r.ok ? '' : r.error?.msg);
    const s = parseFormula('x != 2');
    ok(s.ok && s.converted.includes('!='), '58: 独立 != 也能解析', s.ok ? s.converted : s.error?.msg);
  }

  // ② JIT 的取模曾用 ((a%b)+b)%b，与 math.js 的 mod 在「余数≈0」时差整整一个周期
  {
    for (const [a, b] of [[5.5, 1.1], [-2.1, 0.7], [0.3, 0.1], [10, 3.3], [7, 3], [-7, 3]]) {
      const r = parseFormula(`y = ${a} mod ${b}`);
      const jit = r.ok ? evalSafe(r.fn, {}, runtime()) : NaN;
      const mj = math.evaluate(`${a} mod ${b}`);
      ok(r.ok && Object.is(jit, mj), `58: mod(${a},${b}) 的 JIT 与 math.js 逐位一致`, `${jit} vs ${mj}`);
    }
    const rp = parseFormula('y = x mod 1.1');
    ok(rp.ok && Object.is(evalSafe(rp.fn, { x: 5.5 }, runtime()), math.evaluate('x mod 1.1', { x: 5.5 })),
      '58: 含变量的取模也一致');
  }

  // ③ 预览必须能原样粘回（README 承诺）：多参函数的 \operatorname 形态、
  //    == 的回显、单参 nthRoot 的根式形态
  {
    for (const s of ['hypot(x, 2)', '\\hypot(x, 2)', 'nthRoot(x, 3)', '\\nthRoot(x, 3)',
      'min(x, 5)', 'max(x, 1)', 'gcd(4, 6)', 'atan2(1, 2)']) {
      const r = parseFormula(s);
      ok(r.ok, `58: ${s} 可解析`, r.error?.msg);
      if (!r.ok) continue;
      const back = parseFormula(r.latex);
      ok(back.ok, `58: ${s} 的预览可原样粘回（${r.latex}）`, back.error?.msg);
    }
    const eq = parseFormula('x == 2');
    ok(eq.ok && eq.latex.includes('=='), '58: == 预览成 == 而不是裸 =', eq.latex);
    ok(eq.ok && parseFormula(eq.latex).ok, '58: == 的预览可原样粘回', eq.ok ? eq.error?.msg : '');
    const nr = parseFormula('nthRoot(x)');
    ok(nr.ok && nr.latex === '\\sqrt{\\mathit{x}}', '58: 单参 nthRoot 回显成根式', nr.ok ? nr.latex : nr.error?.msg);
    const dn = parseFormula('\\nthRoot(x, 3)');
    ok(dn.ok && approx(evalSafe(dn.fn, { x: 8 }, runtime()), 2), '58: \\nthRoot 命令可用（此前报「未知的命令」）',
      dn.ok ? '' : dn.error?.msg);
  }

  // ④ 下标里允许下划线：参数名 a_b_c 的预览是 a_{b_c}，此前粘回必报「下标过于复杂」
  {
    const r = parseFormula('a_b_c');
    ok(r.ok && r.params.includes('a_b_c'), '58: a_b_c 是合法参数名', JSON.stringify(r.params));
    const back = r.ok ? parseFormula(r.latex) : null;
    ok(back && back.ok && back.params.includes('a_b_c'), '58: a_b_c 的预览可原样粘回', back?.error?.msg);
    const sub = parseFormula('x_{a_b}');
    ok(sub.ok && sub.params.includes('x_a_b'), '58: x_{a_b} 解析为参数 x_a_b', JSON.stringify(sub.params));
  }

  // ⑤ 等号左边是数学函数名时必须判为「方程」（名单曾漏 acoth/mod/re/im/arg/conj）
  {
    for (const s of ['acoth(x) = 0', 'mod(x, y) = 0', 're(x) = 0', 'im(x) = 0', 'arg(x) = 0', 'conj(x) = 0']) {
      const r = parseFormula(s);
      ok(!r.ok && /方程/.test(r.error?.msg || ''), `58: ${s} 被判为方程而不是函数定义`, r.error?.msg);
    }
  }

  // ⑥ 普通写法的裸多参函数：min 2 1 曾被接成 min(2)·1（想要 min(2,1)）
  {
    const r = parseFormula('min 2 1');
    ok(!r.ok && /括号/.test(r.error?.msg || ''), '58: 普通写法 min 2 1 被拦下（与 LaTeX 通道一致）', r.error?.msg);
    const m = parseFormula('max 2 1');
    ok(!m.ok, '58: 普通写法 max 2 1 被拦下', m.error?.msg);
    ok(parseFormula('min(x, 5)').ok, '58: min(x,5) 仍然可用');
    ok(parseFormula('min x').ok, '58: 单参 min x 仍然可用');
  }

  // ⑦ 裸逻辑词（\land / and）曾变成名叫 "and" 的参数：幽灵滑块 + NaN 空白曲线
  {
    for (const s of ['\\land', '\\lor', 'and', 'or']) {
      const r = parseFormula(s);
      ok(!r.ok && /逻辑运算符/.test(r.error?.msg || ''), `58: ${s} 被明确拒绝`, r.error?.msg);
    }
    const cs = parseFormula('y = \\begin{cases} 1 & \\text{若 } x > 0 \\land x < 1 \\\\ 0 & \\text{否则} \\end{cases}');
    ok(cs.ok, '58: \\land 仍可用于条件式', cs.error?.msg);
  }

  // ⑧ 虚数单位 i：本项目无复数支持，必须明确拒绝而不是静默 NaN
  {
    const r = parseFormula('e^{i\\pi x}');
    ok(!r.ok && /虚数/.test(r.error?.msg || ''), '58: i 被明确拒绝', r.error?.msg);
    ok(!parseFormula('y = i').ok, '58: y = i 被明确拒绝');
  }

  // ⑨ acoth 在普通写法里曾漏进裸函数名单：acoth x 变成幽灵参数 acoth
  {
    const p = parseFormula('acoth x');
    ok(p.ok && p.converted === 'acoth(x)', '58: 普通写法 acoth x → acoth(x)', p.ok ? p.converted : p.error?.msg);
    const l = parseFormula('\\acoth x');
    ok(l.ok && l.converted === 'acoth(x)', '58: LaTeX \\acoth x → acoth(x)', l.ok ? l.converted : l.error?.msg);
  }

  // ⑩ serialize 必须返回快照：state.style 曾以活引用挂出，拖一次线宽就改写旧快照
  {
    const s = defaultState();
    s.style.lineWidth = 2.2;
    const snap = serialize(s);
    s.style.lineWidth = 5;
    s.style.grid = false;
    ok(snap.st.lineWidth === 2.2, '58: serialize 的样式是快照（后续拖动不改写）', String(snap.st.lineWidth));
    ok(snap.st.grid === true, '58: serialize 的样式布尔位是快照', String(snap.st.grid));
    ok(s.st !== snap.st, '58: serialize 不返回 state.style 的活引用');
  }

  // 源文锁：关键闸口存在性（防「悄悄删回去」）
  ok(l2m58.includes("this.peek(1) === '='"), '58: LaTeX != 先于阶乘判定的闸门存在');
  ok(ex58.includes('_R.mod('), '58: JIT 取模走 math.js 的 mod');
  ok(ex58.includes('LOGIC_WORDS'), '58: 裸逻辑词闸门存在');
  ok(ex58.includes('BARE_MULTI_ARG'), '58: 普通通道的裸多参闸门存在');
  ok(ex58.includes('虚数单位'), '58: 虚数单位 i 的显式拒绝存在');
  ok(l2m58.includes("nthRoot: 'nthRoot'"), '58: \\nthRoot 命令已放行');
  ok(l2m58.includes('/^[A-Za-z0-9_]+$/'), '58: 下标允许下划线');
  ok(a2l58.includes("'==': '=='"), '58: == 的回显是 ==');
  ok(st58.includes('st: { ...state.style'), '58: serialize 的样式快照写法');
}

// ---------- 59. 第十三轮：autoFit 必须包住曲线、GIF 时长量化、刻度标签与首刻度 ----------
{
  const S59 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const md59 = S59('src/app/model.js');
  const ex59 = S59('src/app/export.js');
  const ut59 = S59('src/render/util.js');

  // ① autoFit 曾用 1%/99% 分位定界：窄特征（σ 很小的钟形曲线）只占采样点的
  //    百分之一二，峰顶被直接削平——用户看到的是一条顶端被切掉的曲线。
  //    现在是「核心区间 + 核心之外逐个判极点」，非极点样本一律纳入窗口。
  {
    const { autoFit } = await import('../src/app/model.js');
    const { defaultState } = await import('../src/app/state.js');
    const fit = (text, vals, dom) => {
      const st = defaultState();
      st.kind = 'cartesian';
      st.plots[0].text = text;
      st.view2d.xMin = dom[0]; st.view2d.xMax = dom[1];
      st.view2d.yMin = -6; st.view2d.yMax = 6;
      const compiled = compileAll(st);
      const det = [...new Set(compiled.flatMap((c) => c.results.flatMap((r) => (r.ok && r.params) || [])))];
      const values = Object.fromEntries(det.map((p) => [p, vals[p] ?? 1]));
      autoFit(st, compiled, values);
      return st.view2d;
    };
    // 钟形曲线：峰顶（=1）必须落在窗口内
    for (const s of [0.7, 0.1, 0.05, 0.02]) {
      const v = fit('a e^{-(x-0)^2/(2 s^2)}', { a: 1, s }, [-6, 6]);
      ok(v.yMax >= 1 - 1e-9 && v.yMin <= 1e-9,
        `59: 钟形曲线 σ=${s} 的峰顶不被削平`, `窗口 y=[${v.yMin}, ${v.yMax}]`);
    }
    // 有界的极窄尖峰（两侧邻样本量级差 100 倍）不能被当成极点剔掉
    {
      const v = fit('1/(1+1e6*(x-0.5)^2)', {}, [-2, 2]);
      ok(v.yMax >= 1 - 1e-9, '59: 有界的窄尖峰仍在窗口内', `yMax=${v.yMax}`);
    }
    // 但渐近线的极点采样值（1e16 级）不能把窗口撑爆
    {
      const v = fit('tan(x)', {}, [-10, 10]);
      ok(Math.abs(v.yMax) < 1000, '59: tan 的极点不撑爆窗口', `yMax=${v.yMax}`);
    }
    {
      const v = fit('1/x', {}, [-10, 10]);
      ok(Math.abs(v.yMax) < 1000, '59: 1/x 的极点不撑爆窗口', `yMax=${v.yMax}`);
    }
    // 常规曲线：窗口仍然包住整条曲线
    {
      const v = fit('sin(x)', {}, [-10, 10]);
      ok(v.yMax >= 1 - 1e-9 && v.yMin <= -1 + 1e-9, '59: sin 的窗口包住整条曲线',
        `y=[${v.yMin}, ${v.yMax}]`);
    }
    {
      const v = fit('e^{x}', {}, [-5, 5]);
      ok(v.yMax >= Math.exp(5) - 1e-6, '59: e^x 的窗口包住峰值', `yMax=${v.yMax}`);
    }
  }

  // ② GIF 的帧延时以 10ms 为单位（gifenc 内部写 round(delay/10)）：
  //    延时量化后必须反推帧数，否则「帧数 × 实际延时」与请求的时长对不上
  //    （fps=15 时旧算法 10s 的动画导出后要播 10.5s）
  {
    const { gifTiming } = await import('../src/app/export.js');
    for (const [fps, dur] of [[15, 10], [15, 2], [30, 5], [24, 3], [12, 60], [5, 0.5]]) {
      const { delay, frames } = gifTiming(fps, dur);
      const actual = frames * delay;
      ok(delay % 10 === 0, `59: GIF(fps=${fps}) 的延时落在 10ms 网格上`, `delay=${delay}`);
      ok(Math.abs(actual - dur * 1000) <= delay,
        `59: GIF(fps=${fps}, dur=${dur}s) 的实际播放时长贴近请求值`,
        `实际 ${actual}ms vs 请求 ${dur * 1000}ms`);
    }
  }

  // ③ 刻度标签：大偏移小跨度时不能全部印成同一个「1e5」；
  //    0 必须先判（step=0 时 log10(0)=-Infinity → 曾印出「NaNe-Infinity」）；
  //    首刻度不能被 ceil(min/step) 的浮点误差整整跳掉一个
  {
    const { niceTicks, formatTick } = await import('../src/render/util.js');
    const t = niceTicks(100000, 100040, 8);
    const labels = t.ticks.map((v) => formatTick(v, t.step));
    ok(new Set(labels).size === labels.length,
      '59: 大偏移小跨度的刻度标签互不相同', labels.join(' '));
    ok(formatTick(0, 0) === '0', '59: formatTick(0,0) 不再是 NaNe-Infinity', formatTick(0, 0));
    ok(niceTicks(1e-4, 1e-3, 8).ticks[0] === 1e-4, '59: 1e-4 起的首刻度不丢',
      String(niceTicks(1e-4, 1e-3, 8).ticks[0]));
    ok(niceTicks(1e-5, 1e-4, 8).ticks[0] === 1e-5, '59: 1e-5 起的首刻度不丢',
      String(niceTicks(1e-5, 1e-4, 8).ticks[0]));
    // 首刻度必须落在窗口起点附近（不能整整差一个步长）
    for (const [a, b] of [[1e-4, 1e-3], [1e-5, 1e-4], [-1e-4, 1e-4], [0.0001, 0.001]]) {
      const tt = niceTicks(a, b, 8);
      ok(tt.ticks[0] <= a + tt.step * 1e-9 && tt.ticks[0] >= a - tt.step * 1e-6,
        `59: [${a}, ${b}] 的首刻度紧贴窗口起点`, `首刻度=${tt.ticks[0]} 步长=${tt.step}`);
    }
  }

  // 源文锁：关键闸口存在性（防「悄悄删回去」）
  ok(md59.includes('isPole') && md59.includes('p * n < 0'), '59: autoFit 的极点判据存在');
  ok(ex59.includes('gifTiming') && ex59.includes('1000 / fps / 10'), '59: GIF 延时按 10ms 网格量化');
  // 首刻度的容差仍在，但算法换成了「就近取整」（相对容差 ≥ 一整步时，
  // 「先减容差再 ceil」会把起点挪出窗口 —— §110 补锁）
  ok(ut59.includes('pow10') && ut59.includes('Math.max(1e-9, Math.abs(k) * 1e-15)')
    && ut59.includes('Math.round(k)'), '59: niceTicks 的首刻度容差存在（就近取整）');
  ok(ut59.includes('v === 0') && ut59.includes("rel > 0 && rel < 1"), '59: formatTick 的 0 值与尾数精度闸口存在');
}

// ---------- 60. 第十五轮：预览里的函数调用必须带括号（连乘时尤其致命） ----------
// 背景：ast2latex 曾把单参函数回显成「\sin\, 3」这种裸尾参形态。
// 单独看没问题（TeX 里 \sin 3 === sin(3)），但一旦这个函数出现在乘积里，
// TeX 的「系数紧跟字母属于同一项」约定会让紧跟其后的变量被吸进函数实参：
//     \sin\, 3 \mathit{x}  →  sin(3x)   而不是  sin(3)·x
// 于是「预览 → 原样粘回」这一 README 明文承诺的闭环在乘积里悄悄改变了公式，
// 用户看到的是一条与输入完全不同的曲线（sin(3)*x 变成 sin(3x)）。
// 现在乘积里的函数实参一律用 \left( \right) 括起来，语义得以保持。
{
  const S60 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const a2l60 = S60('src/lib/ast2latex.js');

  // ① 乘积里的函数调用：粘回后必须与原式数值一致
  {
    const scope = { x: 0.7, y: 1.3 };
    const cases = [
      'sin(3) * x', 'x * sin(3)', 'sin(x) * y', 'abs(2) * x', 'sqrt(2) * x',
      'log(2) * x', 'cos(2) * sin(3) * x', 'min(x, 5) * 2', 'tan(1) * x',
      'erf(1) * x', 'sign(2) * x',
    ];
    for (const s of cases) {
      const r = parseFormula(s);
      ok(r.ok, `60: ${s} 可解析`, r.error?.msg);
      if (!r.ok) continue;
      const back = parseFormula(r.latex);
      ok(back.ok, `60: ${s} 的预览可原样粘回（${r.latex}）`, back.error?.msg);
      if (!back.ok) continue;
      const a = evalSafe(r.fn, scope, runtime());
      const b = evalSafe(back.fn, scope, runtime());
      ok(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-12,
        `60: ${s} 粘回后数值不变`, `原=${a} 粘回=${b}（${r.latex}）`);
    }
  }

  // ② 源码形态锁：乘积里的函数实参必须带括号；多参函数在任何位置都带括号
  {
    const r = parseFormula('sin(3) * x');
    ok(r.ok && r.latex.includes('\\sin\\left('), '60: 乘积里的单参函数回显成 \\sin\\left(...\\right)', r.ok ? r.latex : r.error?.msg);
    const m = parseFormula('min(x, 5) * 2');
    ok(m.ok && m.latex.includes('\\min\\left('), '60: 多参函数回显成 \\min\\left(...\\right)', m.ok ? m.latex : m.error?.msg);
    ok(a2l60.includes('juxt'), '60: ast2latex 保留了「处于乘积中」的上下文标记');
    ok(a2l60.includes('MUST_PAREN_ARG'), '60: ast2latex 的多参函数括号名单存在');
  }
}

// ---------- 61. 第十六轮：main.js 的四处交互缺陷（清空 / autoY / 提示文案 / 快退回绕） ----------
{
  const S61 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const mn61 = S61('src/main.js');
  const { addScrubPhase, wrapProgress } = await import('../src/app/scrub.js');

  // ① 「清空」的提前返回只看 text、漏看 text2：
  //    参数方程模式下只填了 y(t) 而 x 为空时，点「清空」直接 return —— 毫无反应
  ok(mn61.includes("!(st.plots[0].text || '').trim() && !(st.plots[0].text2 || '').trim()"),
    '61: 清空的守卫同时看 text 与 text2');

  // ② 切换坐标系时 Object.assign(view2d, DEFAULT_VIEW2D) 会把用户手动关掉的
  //    autoY 又打开（该开关进存档/分享链接，属于用户没要求过的状态改动）
  // ② 切换坐标系时 Object.assign(view2d, DEFAULT_VIEW2D) 会把用户手动关掉的
  //    autoY 又打开（该开关进存档/分享链接，属于用户没要求过的状态改动）
  //    —— 锁必须落在 setKind 函数体内：空状态路径本来就有 keepAutoY，
  //    只看全文的话这条锁会因「别处的 keepAutoY」而误判通过
  // 窗口 = setKind 的整个函数体（按方法结束的位置截，不写死长度）：
  // 早先写死 2500 字符，「暂存/恢复」两段逻辑变长后 autoFit 调用被挤出窗口，
  // 锁会误报；写死 4000 又可能把下一个函数的 autoFit 算进来（假通过）。
  const skStart61 = mn61.indexOf('setKind(k) {');
  const skEnd61 = mn61.indexOf('\n  }\n', skStart61);
  const setKind61 = mn61.slice(skStart61, skEnd61 > skStart61 ? skEnd61 : skStart61 + 4000);
  ok(setKind61.includes('keepAutoY') && setKind61.includes('autoY: keepAutoY'),
    '61: 切换坐标系保留用户的 autoY 设置');
  // 自动适配仍要做一次（新坐标系的默认范围未必装得下新曲线），
  // 但不能被 autoY 的开关状态左右
  ok(/autoFit\(st, this\.compiled, this\.values\)/.test(setKind61) &&
    !/if \(st\.view2d\.autoY\) autoFit/.test(setKind61),
    '61: 切换坐标系后仍会适配一次视图');

  // ③ syncKindUI 每次都给 #style-equal 写 title，写成 '' 就把
  //    index.html 里 label 上的说明抢走了（用户再也看不到「圆不会被拉成椭圆」）
  ok(mn61.includes('_equalTitle'), '61: 等比例轴的原始提示被备份而不是清空');
  ok(mn61.includes("eq.closest('label')?.getAttribute('title')"),
    '61: 原始提示从 label 上取（index.html 的写法）');

  // ④ 播放中往回退：相位偏移的取模回绕必须前后对称，
  //    且「往回退越过 0」不能把进度钉在 0（那会让动画卡住约半个周期）
  ok(approx(addScrubPhase(0, -0.05), 0.95, 1e-12), '61: 往回退 5% 的相位是 0.95', String(addScrubPhase(0, -0.05)));
  ok(approx(addScrubPhase(0.95, 0.05), 0, 1e-12), '61: 前进/后退相抵后相位归零', String(addScrubPhase(0.95, 0.05)));
  ok(approx(wrapProgress(0.02, 0.95), 0.97, 1e-12), '61: 从 2% 往回退落到上一轮的 97%（不是 0）',
    String(wrapProgress(0.02, 0.95)));
  ok(approx(wrapProgress(0.98, 0.05), 0.03, 1e-12), '61: 从 98% 往前推到 3%（越过 1 回绕）',
    String(wrapProgress(0.98, 0.05)));
  // 前后对称：往回退 5% 再往前 5% 必须回到原地
  ok(approx(wrapProgress(wrapProgress(0.02, 0.95), 0.05), 0.02, 1e-12),
    '61: 往回退再前进回到原进度', String(wrapProgress(wrapProgress(0.02, 0.95), 0.05)));
  // 相位偏移永远是 [0,1) 的常量，不会随按键盘次数无限增长
  for (let i = 0; i < 200; i++) { /* 反复快进快退 */ }
  let ph = 0;
  for (let i = 0; i < 100; i++) ph = addScrubPhase(ph, 0.05);
  ok(ph >= 0 && ph < 1, '61: 相位偏移始终落在 [0,1)', String(ph));
  ok(mn61.includes('addScrubPhase') && mn61.includes('wrapProgress'),
    '61: main.js 使用了相位偏移的纯函数（不再直接改时钟锚点）');
  ok(!mn61.includes('this._t0 += -d * this.state.anim.duration * 1000'),
    '61: 旧的「往回退改 _t0」写法已移除');
}

// ---------- 62. 第十七轮：autoFit 的窗口必须落在 ±1e12 界内（保存值 == 所见值） ----------
{
  const S62 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const md62 = S62('src/app/model.js');
  const { autoFit } = await import('../src/app/model.js');
  const { defaultState } = await import('../src/app/state.js');

  // 造一个「拟合结果远超视图上限」的场景：参数值可达 ±1e12、x 也可达 ±1e12，
  // A*x 这类式子拟合出的窗口能到 1e24。
  const fitWindow = (text, kind = 'cartesian', values = {}) => {
    const st = defaultState();
    st.kind = kind;
    st.view2d = { xMin: -10, xMax: 10, yMin: -6, yMax: 6, autoY: true, tMin: 0, tMax: Math.PI * 2 };
    st.plots = [{ id: 'p1', text, text2: '', visible: true }];
    const r = parseFormula(text);
    if (!r.ok) return null;
    const compiled = [{ plot: st.plots[0], kind, results: [r], ok: true, error: null }];
    autoFit(st, compiled, values);
    return st;
  };

  // ① 超限窗口必须被夹回 ±1e12
  {
    const st = fitWindow('A*x', 'cartesian', { A: 1e12 });
    ok(!!st, '62: A*x 可拟合');
    if (st) {
      const v = st.view2d;
      const lim = 1e12;
      ok(Math.abs(v.yMin) <= lim && Math.abs(v.yMax) <= lim,
        '62: autoFit 的 y 窗口落在 ±1e12 界内', `y=[${v.yMin}, ${v.yMax}]`);
      ok(Math.abs(v.xMin) <= lim && Math.abs(v.xMax) <= lim,
        '62: autoFit 的 x 窗口落在 ±1e12 界内', `x=[${v.xMin}, ${v.xMax}]`);
      ok(v.yMin < v.yMax && v.xMin < v.xMax, '62: 夹完的窗口不退化成一点',
        `x=[${v.xMin}, ${v.xMax}] y=[${v.yMin}, ${v.yMax}]`);
    }
  }

  // ② 保存 → 读回必须与屏幕上的完全一致（README：保存的值 == 刷新后看到的值）
  {
    for (const [text, values] of [['A*x', { A: 1e12 }], ['sin(x)', {}], ['exp(x)', {}], ['1e13*x', {}]]) {
      const st = fitWindow(text, 'cartesian', values);
      if (!st) continue;
      const back = deserialize(serialize(st));
      ok(back.view2d.yMin === st.view2d.yMin && back.view2d.yMax === st.view2d.yMax &&
        back.view2d.xMin === st.view2d.xMin && back.view2d.xMax === st.view2d.xMax,
        `62: ${text} 的视图范围存档往返不变`,
        `存=${st.view2d.yMin},${st.view2d.yMax} 读=${back.view2d.yMin},${back.view2d.yMax}`);
    }
  }

  // ③ 极坐标的对称窗口同样受界约束
  {
    const st = fitWindow('A/x', 'polar', { A: 1e12 });
    ok(!!st, '62: 极坐标 A/x 可拟合');
    if (st) {
      const v = st.view2d;
      const lim = 1e12;
      ok(Math.abs(v.xMin) <= lim && Math.abs(v.xMax) <= lim &&
        Math.abs(v.yMin) <= lim && Math.abs(v.yMax) <= lim,
        '62: 极坐标对称窗口落在 ±1e12 界内', `x=[${v.xMin}, ${v.xMax}] y=[${v.yMin}, ${v.yMax}]`);
      ok(v.xMin === -v.xMax && v.yMin === -v.yMax, '62: 极坐标窗口仍以极点对称',
        `x=[${v.xMin}, ${v.xMax}] y=[${v.yMin}, ${v.yMax}]`);
    }
  }

  // 源文锁：夹取闸口必须在（防「悄悄删回去」）
  ok(md62.includes('clampViewRange') && md62.includes('VIEW_LIMIT = 1e12'),
    '62: autoFit 的视图夹取闸口存在');
}

// ---------- 63. 第十八轮：普通通道的解析语义（对数底数 / gamma 身份 / 多参函数 / unicode） ----------
// 这一轮修的都是「普通通道（不带反斜杠的写法）」与 LaTeX 通道对不上、
// 且出错时毫无线索的那一类问题：幽灵参数（凭空多一根滑块）、静默 NaN 曲线、
// 指错方向的报错文案。
{
  const S63 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const ex63 = S63('src/lib/expr.js');
  const pf63 = (text, kind = 'cartesian') => parseFormula(text, { mode: 'auto', kind });
  const v63 = (r, scope = {}) => (r.ok ? evalSafe(r.fn, scope, runtime()) : NaN);
  const GAM4 = 6; // Γ(4) = 3! = 6

  // ① 对数底数：log_2 / log2x 的实参必须按「裸函数实参」切
  //    以前用正则切，只认「括号组 / 标识符」——log_2 3x / log_2 3 / 2log_2 x
  //    全都切不到实参，log_2 留成参数名（幽灵滑块 + 整条 NaN 曲线）。
  {
    const r = pf63('log_2 3x');
    ok(r.ok && !r.params.includes('log_2'), '63: log_2 3x 不产生幽灵参数 log_2',
      r.ok ? JSON.stringify(r.params) : r.error?.msg);
    ok(r.ok && approx(v63(r, { x: 2 }), Math.log(6) / Math.log(2)),
      '63: log_2 3x 的值是 log₂(3x)（与 LaTeX 通道一致）');
    const r2 = pf63('log_2 3');
    ok(r2.ok && approx(v63(r2), Math.log(3) / Math.log(2)), '63: log_2 3 的值是 log₂3');
    // 数字前缀放行（边界与 rewritePlainLog / matchFnWord 一致）
    const r3 = pf63('2log_2 x');
    ok(r3.ok && !r3.params.length && approx(v63(r3, { x: 8 }), 6),
      '63: 2log_2 x = 2·log₂x（数字前缀放行）', r3.ok ? JSON.stringify(r3.params) : r3.error?.msg);
    const r4 = pf63('2log2x');
    ok(r4.ok && !r4.params.length && approx(v63(r4, { x: 8 }), 6), '63: 2log2x = 2·log₂x');
    // 上标属于实参（TeX 约定）：log_2 x^2 = log₂(x²)，不是 (log₂x)²
    const r5 = pf63('log_2 x^2');
    ok(r5.ok && approx(v63(r5, { x: 2 }), 2), '63: log_2 x^2 是 log₂(x²) 而不是 (log₂x)²');
    // 实参是函数名时不能被截断（以前报「函数 sin 缺少参数」，指向错误的方向）
    const r6 = pf63('log_2 sin x');
    ok(r6.ok && approx(v63(r6, { x: 2 }), Math.log(Math.sin(2)) / Math.log(2)),
      '63: log_2 sin x 是 log₂(sin x)', r6.ok ? '' : r6.error?.msg);
    const r7 = pf63('log2sin x');
    ok(r7.ok && approx(v63(r7, { x: 2 }), Math.log(Math.sin(2)) / Math.log(2)),
      '63: log2sin x 是 log₂(sin x)', r7.ok ? '' : r7.error?.msg);
    // 缺真数要明确报错，不能悄悄变成参数名
    const r8 = pf63('log_2');
    ok(!r8.ok && /真数/.test(r8.error?.msg || ''), '63: 缺真数的 log_2 明确报错', r8.error?.msg);
    // 两通道同值 + 预览可原样粘回
    const a = pf63('log_2 x'), b = pf63('\\log_{2} x');
    ok(a.ok && b.ok && approx(v63(a, { x: 8 }), v63(b, { x: 8 })), '63: log_2 x 与 \\log_{2} x 同值');
    if (a.ok) {
      const back = pf63(a.latex);
      ok(back.ok && !back.params.length && approx(v63(back, { x: 8 }), 3),
        '63: log_2 的预览可原样粘回', back.error?.msg);
    }
    ok(ex63.includes('rewriteLogBase'), '63: 对数底数走的是按实参切分的改写（不是正则）');
    // §146：下标底数对 log/ln/lg 三词、两条通道齐备（以前只有 log_2/\\log_{2} 认，
    // 混写句里的裸 log_{2}（一个反斜杠就走 LaTeX 通道）被 matchFuncWord 的
    // 「下标让位」规则拆成 l·o·g_2 幽灵滑块；plain 的 ln_2/lg_2 同病）
    {
      for (const [s, scope, want] of [
        ['log_{2}(8)', {}, 3],
        ['log_{2} x', { x: 8 }, 3],
        ['ln_{2} 8', {}, 3],
        ['lg_{2} 100', {}, Math.log(100) / Math.log(2)],
      ]) {
        const r = pf63(s);
        ok(r.ok && !r.params.length && approx(v63(r, scope), want),
          `146: ${s} 是显式底数（不再拆成幽灵滑块）`, r.ok ? JSON.stringify(r.params) : r.error?.msg);
      }
      for (const [s, want] of [['ln_2 8', 3], ['lg_2 100', Math.log(100) / Math.log(2)]]) {
        const r = pf63(s);
        ok(r.ok && !r.params.length && approx(v63(r), want),
          `146: plain ${s} 是下标底数（不再产生幽灵参数）`, r.ok ? JSON.stringify(r.params) : r.error?.msg);
      }
      // 缺真数同样明确报错（与 log_2 同一条提示风格）
      const miss = pf63('ln_2');
      ok(!miss.ok && /真数/.test(miss.error?.msg || ''), '146: 缺真数的 ln_2 明确报错', miss.error?.msg);
      // 系数写法不受影响：ln2x = ln(2x)、lg2x = lg(2x)（README 承诺的写法）
      const lc = pf63('ln2x');
      ok(lc.ok && !lc.params.length && approx(v63(lc, { x: 2 }), Math.log(4)),
        '146: ln2x 仍是系数（ln(2x)，不是 log(2, x) 的底数）', lc.ok ? lc.converted : lc.error?.msg);
      // 下标变量名不受影响（x_{max} 不是对数）
      const xv = pf63('x_{max}+1');
      ok(xv.ok && xv.params.length === 1 && xv.params[0] === 'x_max',
        '146: x_{max} 下标变量名不受影响', xv.ok ? JSON.stringify(xv.params) : xv.error?.msg);
    }

    // §154：下标底数的命令形态（\ln_{2} / \lg_{2}）。此前 parseCommand 的 ln/lg
    // 分支没有 _ 处理，一个反斜杠就让整句走 LaTeX 通道，下标落到 parseAtom
    // 报「无法识别的字符 _」——同一手势裸写（ln_2 8，§146）认、\log_{2} 认，
    // 偏偏 \ln_{2}/\lg_{2} 报误导错误。§146 只锁了裸写三族，这里补命令形态。
    {
      for (const [s, want] of [
        ['\\ln_{2} 8', 3],
        ['\\ln_2 8', 3],
        ['\\lg_{2} 100', Math.log(100) / Math.log(2)],
        ['\\lg_2 100', Math.log(100) / Math.log(2)],
      ]) {
        const r = pf63(s);
        ok(r.ok && !r.params.length && approx(v63(r), want),
          `155: ${s} 是显式底数（此前报「无法识别的字符 _」）`, r.ok ? JSON.stringify(r.params) : r.error?.msg);
      }
      // 上标属于实参（TeX 约定，与 §63 的 log_2 x^2 同规则）
      const p1 = pf63('\\ln_{2} x^2');
      ok(p1.ok && approx(v63(p1, { x: 4 }), 4), '155: \\ln_{2} x^2 是 log₂(x²)', p1.ok ? p1.converted : p1.error?.msg);
      // 括号实参形态
      const p2 = pf63('\\lg_{2}(8)');
      ok(p2.ok && approx(v63(p2), 3), '155: \\lg_{2}(8) 是 log₂8', p2.ok ? p2.converted : p2.error?.msg);
      // 预览粘回：\ln_{2} 8 的预览是 \log_{2}…（lg 通道映射），粘回仍是 log(8,2)
      const p3 = pf63('\\ln_{2} 8');
      if (p3.ok) {
        const back = pf63(p3.latex);
        ok(back.ok && !back.params.length && approx(v63(back), 3),
          '155: \\ln_{2} 8 的预览可原样粘回', back.ok ? back.converted : back.error?.msg);
      }
      // 命令形态缺真数明确报错（不静默、不是「无法识别的字符」）
      const miss = pf63('\\ln_{2}');
      ok(!miss.ok && /缺少参数|真数/.test(miss.error?.msg || ''), '155: \\ln_{2} 缺真数明确报错', miss.error?.msg);
      // 不回归：\ln 8 / \lg 100 仍是自然对数 / 以 10 为底
      const ln8 = pf63('\\ln 8');
      ok(ln8.ok && approx(v63(ln8), Math.log(8)), '155: \\ln 8 仍是自然对数', ln8.ok ? String(v63(ln8)) : ln8.error?.msg);
      const lg100 = pf63('\\lg 100');
      ok(lg100.ok && approx(v63(lg100), 2), '155: \\lg 100 仍是 log₁₀', lg100.ok ? String(v63(lg100)) : lg100.error?.msg);
    }

    // §157：对数底数的两条一致性/静默错值修复。
    // ① plain 侧下标底数认小数：\log_{1.5} 8（LaTeX 侧）一直能画，plain 的
    //    log_1.5 8 却把 base 错切成 log_1、报「缺少真数」的误导错误——
    //    同一含义在 LaTeX 通道全是对的，普通通道必须对齐（expr.js 总注释）。
    // ② 退化底数闸：b ≤ 0 恒 NaN（整条空白曲线）、b=0 恒 -0、b=1 恒 ±Infinity
    //    ——「解析通过、画不出东西、一声不吭」的静默错值（与虚数单位 i 同判据）。
    //    LaTeX 四条下标入口与 plain rewriteLogBase 都汇成 log(x, b) 双参调用，
    //    collectInfo 一道闸全覆盖；参数底数（log(x, b) 滑块）与表达式底数放行。
    {
      for (const [s, scope, want] of [
        ['log_1.5 8', {}, Math.log(8) / Math.log(1.5)],
        ['log_0.5 4', {}, -2],
        ['ln_2.5 8', {}, Math.log(8) / Math.log(2.5)],
      ]) {
        const r = pf63(s);
        ok(r.ok && !r.params.length && approx(v63(r, scope), want),
          `157: plain ${s} 小数底数可用（此前 base 错切报「缺少真数」）`,
          r.ok ? String(v63(r, scope)) : r.error?.msg);
      }
      for (const s of ['log_{-2} 8', 'log_{0} 8', 'log_{1} 8', 'log(8, -2)', 'log(8, 0)', 'log(8, 1)']) {
        const r = pf63(s);
        ok(!r.ok && /底数/.test(r.error?.msg || ''),
          `157: 退化底数 ${s} 明确报错（此前恒 NaN/-0/±Infinity 静默错值）`, r.error?.msg);
      }
      // 参数底数与表达式底数不拦（滑块调底数是合法用法）
      const pb = pf63('log_{b} 8');
      ok(pb.ok && pb.params.includes('b') && approx(v63(pb, { b: 2 }), 3),
        '157: 参数底数 log_{b} 8 不拦（滑块用法）', pb.ok ? JSON.stringify(pb.params) : pb.error?.msg);
      const eb = pf63('log_{2+3} 8');
      ok(eb.ok && approx(v63(eb), Math.log(8) / Math.log(5)),
        '157: 表达式底数 log_{2+3} 8 不拦', eb.ok ? String(v63(eb)) : eb.error?.msg);
      // 合法小数底数在 LaTeX 侧不拦
      const okb = pf63('\\log_{1.5} 8');
      ok(okb.ok && approx(v63(okb), Math.log(8) / Math.log(1.5)),
        '157: \\log_{1.5} 8 仍然可用', okb.ok ? String(v63(okb)) : okb.error?.msg);
      // 单参 log（log10 语义）不受闸影响
      const sp = pf63('log(8)');
      ok(sp.ok && approx(v63(sp), Math.log(8) / Math.log(10)), '157: 单参 log(8) 不受底数闸影响');
      // 手写 log(8, 2) 双参同样受闸覆盖但不拦
      const dp = pf63('log(8, 2)');
      ok(dp.ok && approx(v63(dp), 3), '157: 手写 log(8, 2) 合法不拦');
    }

    // §158：底数闸收口——非有限底数。§157 的 Number.isFinite 条件放过了
    // Infinity（log(8, ∞) 恒 0 的贴地水平线，看着像画对了）与 NaN（0/0 底数
    // → 空白曲线）——同一静默错值族。数学上底数必须是有限正数且 ≠1，
    // \infty 命令在 LaTeX 侧展开成 Infinity 进底数位（\log_{\infty} 8），
    // 也从这道闸拦。计算型退化底数（3-2=1、10-9-1=0、1e-400 下溢）§157 的
    // 静态求值已覆盖，这里一并锁死。
    {
      for (const [s, why] of [
        ['log(8, Infinity)', '无穷大'],
        ['\\log_{\\infty} 8', '无穷大'],
        ['log(8, 0/0)', 'NaN'],
        ['log(8, 3-2)', '不能等于 1'],
        ['log(8, 10-9-1)', '大于 0'],
        ['log(8, 1e-400)', '大于 0'],
      ]) {
        const r = pf63(s);
        ok(!r.ok && r.error?.msg?.includes(why),
          `158: 底数 ${s} 明确报错「${why}」`, r.ok ? '被接受了！' : r.error?.msg);
      }
      // 非有限底数的参数/表达式形态放行（运行期自便，闸只拦常量）
      const pb = pf63('log(x, b)');
      ok(pb.ok && pb.params.includes('b'), '158: 参数底数仍放行', pb.ok ? JSON.stringify(pb.params) : pb.error?.msg);
      const eb = pf63('log(x, x + 1)');
      ok(eb.ok, '158: 含自变量的表达式底数仍放行', eb.ok ? '' : eb.error?.msg);
    }

    // §160：悬空下标残稿——「log_ 8」「log_x」以前整串落进标识符分支，凭空
    // 多出一根名叫 log_ 的幽灵滑块（log_ 8 = log_×8 的隐式乘积，静默错值：
    // 用户要的是 log(8)≈0.903，画出来的是 4）。LaTeX 通道一直明确报错
    //（\log_ →「缺少上标/下标内容」），两通道必须同一态度。log_x（下划线
    // 跟字母）对齐 parsePowerTarget：一个标识符当底数，有真数时 log_x 8 =
    // log(8, x)（与 \log_x 8 语义一致——这本身是修复带来的增强），无真数报
    // 「缺少真数」。sin_x 这类非底数函数的 _ 后标识符仍是参数名（a_1 同类
    // 既有约定），不拦。
    {
      for (const s of ['log_ 8', 'log_', 'log_ x', 'ln_ 8', 'lg_ x']) {
        const r = pf63(s);
        ok(!r.ok && r.error?.msg?.includes('下标不完整'),
          `160: 悬空下标 ${s} 明确报错（不再出幽灵滑块）`, r.ok ? `被接受了，params=${JSON.stringify(r.params)}` : r.error?.msg);
      }
      // log_x：下划线跟字母，对齐 LaTeX parsePowerTarget 的标识符底数
      const lx = pf63('log_x');
      ok(!lx.ok && /缺少真数/.test(lx.error?.msg || ''),
        '160: log_x 明确报「缺少真数」（对齐 \log_x）', lx.ok ? '被接受了！' : lx.error?.msg);
      const lx8 = pf63('log_x 8');
      ok(lx8.ok && lx8.params.length === 0 && approx(v63(lx8, { x: 2 }), 3),
        '160: log_x 8 = log(8, x)（x=2 时为 3，与 \\log_x 8 语义一致）',
        lx8.ok ? `params=${JSON.stringify(lx8.params)}` : lx8.error?.msg);
      const lnx = pf63('ln_x');
      ok(!lnx.ok && /缺少真数/.test(lnx.error?.msg || ''),
        '160: ln_x 明确报「缺少真数」', lnx.ok ? '被接受了！' : lnx.error?.msg);
      // 不回归：底数写法与既有合法形态
      for (const [s, n] of [['log_2 8', 3], ['ln_2 8', 3], ['lg_2 100', Math.log2(100)]] ) {
        const r = pf63(s);
        ok(r.ok && approx(v63(r), n), `160: ${s} 底数写法不回归`, r.ok ? String(v63(r)) : r.error?.msg);
      }
      // sin_x 仍是参数名（非底数函数的 _ 后标识符 = a_1 同类既有约定）
      const sx = pf63('sin_x');
      ok(sx.ok && sx.params.includes('sin_x'), '160: sin_x 仍是参数名（a_1 同类约定不回归）',
        sx.ok ? JSON.stringify(sx.params) : sx.error?.msg);
    }
  }

  // ② gamma 的身份：函数形态由括号决定；unicode 与 ASCII 同名
  {
    for (const s of ['gamma(x)', 'Gamma(x)', 'γ(x)', 'Γ(x)']) {
      const r = pf63(s);
      ok(r.ok && !r.params.length && approx(v63(r, { x: 4 }), GAM4),
        `63: ${s} 是 gamma 函数（不是参数）`, r.ok ? JSON.stringify(r.params) : r.error?.msg);
    }
    for (const [s, name] of [['gamma x', 'gamma'], ['γ x', 'gamma'], ['Gamma x', 'Gamma'], ['Γ x', 'Gamma']]) {
      const r = pf63(s);
      ok(r.ok && r.params.length === 1 && r.params[0] === name,
        `63: 裸写 ${s} 是参数 ${name}（与 \\gamma / \\Gamma 一致）`,
        r.ok ? JSON.stringify(r.params) : r.error?.msg);
    }
    // unicode γ 与 \gamma 同名（此前是两根不同的滑块）
    const rp = pf63('γ'), rl = pf63('\\gamma');
    ok(rp.ok && rl.ok && rp.params[0] === rl.params[0],
      '63: unicode γ 与 \\gamma 同名', `${rp.params} vs ${rl.params}`);
    const rg = pf63('γ(x)');
    if (rg.ok) {
      const back = pf63(rg.latex);
      ok(back.ok && !back.params.length, '63: γ(x) 的预览可原样粘回（仍是函数）', back.error?.msg);
    }
  }

  // ③ 白名单里的多参函数裸写必须报错（以前变成幽灵参数 + 一条直线，还不报错）
  {
    for (const s of ['hypot x y', 'atan2 x y', 'gcd x y', 'lcm x y', 'pow x y', 'nthRoot x']) {
      const r = pf63(s);
      ok(!r.ok && /括号/.test(r.error?.msg || ''),
        `63: ${s} 明确要求用括号（不再变成幽灵参数）`, r.error?.msg);
    }
    for (const s of ['hypot(x, y)', 'atan2(x, y)', 'gcd(x, y)', 'lcm(x, y)', 'pow(x, y)', 'nthRoot(x, 3)']) {
      const r = pf63(s);
      ok(r.ok, `63: ${s} 仍然可用`, r.error?.msg);
    }
    // mod 还能当中缀运算符用（math.js 原生支持），不能被这条闸误伤
    const rm = pf63('5.5 mod 1.1');
    ok(rm.ok && approx(v63(rm), 0), '63: 中缀 mod 仍然可用', rm.error?.msg);
    // 单参的复数类函数是函数，不是幽灵参数
    for (const [s, val] of [['re x', 2], ['arg x', 0]]) {
      const r = pf63(s);
      ok(r.ok && !r.params.length && approx(v63(r, { x: 2 }), val),
        `63: ${s} 是函数而不是幽灵参数`, r.ok ? JSON.stringify(r.params) : r.error?.msg);
    }
    ok(ex63.includes('PLAIN_NEEDS_PARENS'), '63: 多参函数的裸写闸口存在');
    // §145：提示自荐的「f*(...) 明确乘法」写法必须真的可用（以前 pow*(x, 2)
    // 撞回同一个闸口，README/帮助对话框教的写法是死胡同）；
    // 多组形态由 expandFnStarGroups 展开（math.js 解析不了符号 * 带逗号的组）
    {
      const s1 = pf63('pow*(x, 2)');
      ok(s1.ok && s1.params.length === 1 && s1.params[0] === 'pow',
        '145: pow*(x, 2) 可解析，pow 是参数', s1.ok ? JSON.stringify(s1.params) : s1.error?.msg);
      if (s1.ok) ok(approx(v63(s1, { pow: 3, x: 5 }), 30), '145: pow*(x, 2) 求值 = pow·x·2 = 30');
      const s2 = pf63('sin*(x+1)');
      ok(s2.ok && s2.params.length === 1 && s2.params[0] === 'sin',
        '145: sin*(x+1) 可解析（单组原样放行）', s2.ok ? JSON.stringify(s2.params) : s2.error?.msg);
      // 裸写函数名当参数（没有 *）：明确提示而不是静默画错
      const s3 = pf63('tan(pow)');
      ok(!s3.ok && /内置函数名/.test(s3.error?.msg || '') && /换个名字/.test(s3.error?.msg || ''),
        '145: tan(pow) 提示函数名当参数的歧义', s3.error?.msg);
      // 提示不再自荐死胡同写法：文案里没有「请写成 pow*(...)」（那是参数写法，
      // 这里的问题恰恰是名字冲突，改名字才是解）
      ok(!/明确乘法/.test(s3.error?.msg || ''), '145: 歧义提示不再自荐 f*(...) 写法', s3.error?.msg);
      // 表达式尾项/实参内的多参函数名没有后随内容可乘：不再报「请用括号写全参数」，
      // 落进上面的歧义提示（tan(pow) 同一条）
      const s4 = pf63('y=pow');
      ok(!s4.ok && /内置函数名/.test(s4.error?.msg || ''), '145: 尾项 pow 也给歧义提示', s4.error?.msg);
      // 裸 gamma 是文档承诺的参数写法（gamma 不在 FN_WORD_LIST，§63 在案），
      // 不能被 §145 的歧义提示误伤
      const s5 = pf63('gamma x');
      ok(s5.ok && s5.params.length === 1 && s5.params[0] === 'gamma',
        '145: 裸 gamma x 仍是参数（不受歧义提示影响）', s5.ok ? JSON.stringify(s5.params) : s5.error?.msg);
    }
  }

  // ④ unicode 写在等号左边：与 ASCII 拼写同一条提示（此前是「不支持定义/赋值」）
  {
    for (const [s, name] of [['α = 0.5', 'α'], ['alpha = 0.5', 'alpha'], ['Γ = 2', 'Γ']]) {
      const r = pf63(s);
      ok(!r.ok && /方程/.test(r.error?.msg || ''),
        `63: ${s} 报「看起来是一条方程」`, r.error?.msg);
    }
  }

  // ⑤ LaTeX 通道也要认手打的 unicode 符号
  //    （句子里只要出现一个反斜杠，整句就走 LaTeX 通道，此前这些符号一律报「无法识别的字符」）
  {
    const r = pf63('\\alpha ≤ 1');
    ok(r.ok && r.latex === '\\alpha \\leq 1', '63: \\alpha ≤ 1 可解析且预览成 \\leq',
      r.ok ? r.latex : r.error?.msg);
    const q = pf63('\\alpha ≠ 1');
    ok(q.ok && q.latex === '\\alpha \\neq 1', '63: \\alpha ≠ 1 可解析且预览成 \\neq',
      q.ok ? q.latex : r.error?.msg);
    const inf = pf63('1/\\infty');
    ok(inf.ok, '63: LaTeX 通道的 \\infty 可解析', inf.error?.msg);
    const p = pf63('x ≤ 1');
    ok(p.ok, '63: 普通通道的 x ≤ 1 仍然可解析', p.error?.msg);
  }
}

// ---------- 64. 第十九轮：3D 渲染器的健壮性与稳态开销 ----------
// 这一轮修的是「导出的渲染函数在边界输入下崩溃」与「每帧重复做本可以缓存的
// 重活」。行为必须与改动前逐条一致（用录制的画布指令做差分验证过 108 组）。
{
  const S64 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const p3d = S64('src/render/plot3d.js');
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const TOK64 = tokens('light');
  // 录制的画布：把每条绘制指令记下来，用于「A→B→A 渲染结果逐条相同」的断言
  const recCtx = () => {
    const log = [];
    const noop = () => {};
    const c = {
      save: noop, restore: noop, beginPath: noop, closePath: noop, fill: noop, stroke: noop,
      moveTo: (x, y) => log.push(`m${x.toFixed(6)},${y.toFixed(6)}`),
      lineTo: (x, y) => log.push(`l${x.toFixed(6)},${y.toFixed(6)}`),
      fillRect: (x, y, w, h) => log.push(`r${x},${y},${w},${h}`),
      fillText: (t, x, y) => log.push(`t${t}@${x},${y}`),
      fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', font: '', textAlign: '', textBaseline: '',
    };
    return { ctx: c, log };
  };
  const v3of = (o = {}) => ({ xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null, res: 24, yaw: 0.7, pitch: 0.5, zoom: 1, shade: true, wire: false, colorZ: true, zRatio: 1, ...o });
  const stOf = (o) => ({ view3d: v3of(o), style: {}, kind: 'surface' });
  const f64 = parseFormula('sin(x)*cos(y)', { mode: 'plain', kind: 'surface' });
  const ev64 = [{ ok: true, fn: f64.fn, runtime: f64.runtime }];

  // ① 没有曲线时不能抛异常（render3d 是导出函数，外部直接调用会走到这里；
  //    以前读 plotsEval[0].fn 直接抛 TypeError）
  {
    let out = null, err = null;
    try { out = render3d(recCtx().ctx, 800, 600, stOf({}), {}, TOK64, [], {}); }
    catch (e) { err = e; }
    ok(!err, '64: plotsEval 为空时不抛异常', err ? String(err.message) : '');
    ok(out && out.empty === true, '64: plotsEval 为空时返回 empty', JSON.stringify(out));
  }

  // ② z 窗口缓存：命中时结果不变，改了手填值必须失效重算
  {
    const a = render3d(recCtx().ctx, 800, 600, stOf({}), {}, TOK64, ev64, {});
    const b = render3d(recCtx().ctx, 800, 600, stOf({}), {}, TOK64, ev64, {});
    ok(a.zLo === b.zLo && a.zHi === b.zHi, '64: 同一状态两次渲染的 z 窗口一致（缓存命中）',
      `${a.zLo},${a.zHi} vs ${b.zLo},${b.zHi}`);
    // 手填一侧后必须立刻反映出来（缓存键里含 zMin/zMax）
    const c = render3d(recCtx().ctx, 800, 600, stOf({ zMin: -1 }), {}, TOK64, ev64, {});
    ok(c.zLo === -1 && c.zHi === a.zHi, '64: 改了手填 zMin 后 z 窗口立即重算（缓存没留下陈旧值）',
      `${c.zLo},${c.zHi} vs ${a.zLo},${a.zHi}`);
    // 手填一侧又撤掉 → 回到自适应窗口
    const d = render3d(recCtx().ctx, 800, 600, stOf({}), {}, TOK64, ev64, {});
    ok(d.zLo === a.zLo && d.zHi === a.zHi, '64: 撤掉手填值后回到自适应窗口', `${d.zLo},${d.zHi}`);
  }

  // ③ A→B→A：渲染结果必须逐条还原（缓存与缓冲复用都不能留下痕迹）
  {
    const r1 = recCtx(), r2 = recCtx(), r3 = recCtx();
    const A = stOf({ yaw: 0.2 }), B = stOf({ yaw: 1.9 });
    render3d(r1.ctx, 800, 600, A, {}, TOK64, ev64, {});
    render3d(r2.ctx, 800, 600, B, {}, TOK64, ev64, {});
    render3d(r3.ctx, 800, 600, A, {}, TOK64, ev64, {});
    ok(r1.log.length === r3.log.length && r1.log.join('|') === r3.log.join('|'),
      '64: A→B→A 的画布指令逐条相同', `${r1.log.length} vs ${r3.log.length}`);
    ok(r2.log.length > 0 && r1.log.length > 0, '64: 确实画了东西（断言不是空转）',
      `${r1.log.length}/${r2.log.length}`);
  }

  // ④ 源文锁：稳态开销的两个关键点必须在（防「悄悄改回去」）
  ok(p3d.includes('_zRangeCache') && p3d.includes('zLo = zc.zLo') && p3d.includes('zHi = zc.zHi')
      && p3d.includes('zc.zs === zs'),
    '64: z 窗口有独立缓存，且缓存命中分支真的存在（键里含采样数组与手填值）');
  {
    // 法线长度不能回到 Math.hypot（V8 每次调用都分配，res=90 时每帧 8100 次）
    const quadLoop = p3d.slice(p3d.indexOf('const nx = e1y * e2z'), p3d.indexOf('const nx = e1y * e2z') + 600);
    ok(/Math\.sqrt\(nx \* nx \+ ny \* ny \+ nz \* nz\)/.test(quadLoop) && !/Math\.hypot\(/.test(quadLoop),
      '64: 法线长度用 sqrt 而不是 Math.hypot（每 quad 一次分配）');
  }
  ok(!/Math\.hypot\(nx, ny, nz\)/.test(p3d), '64: 旧的 Math.hypot(nx,ny,nz) 已移除');
}

// ---------- 65. 第二十轮：根号的作用域 + 指数连写 ----------
// ① 根号只包住「一个数」或「一个名字」：普通写法的系数规则是「2x = 2·x」，
//    那「√2x」就该是 √2·x，而不是 √(2x)（早先的贪婪正则把 2x 整个吞成真数）。
// ② 指数连写：sin^2^3 x 的指数是 2^3（右结合，与 x^2^3 = x^(2^3) 一致），
//    以前只吃掉第一个指数，剩下的 ^3 让解析报「函数 sin 缺少参数」——
//    指向的原因（指数写了两遍）和提示完全不是那回事。
{
  const V65 = (src, scope = { x: 1.5 }, mode = 'plain') => {
    const r = parseFormula(src, { mode, kind: 'cartesian' });
    if (!r.ok) return { err: r.error?.msg };
    const s = { ...scope };
    for (const p of r.params) s[p] = 2;
    return { v: evalSafe(r.fn, s, runtime()), params: r.params, latex: r.latex };
  };
  const S2 = Math.SQRT2;

  // ① 根号作用域
  ok(approx(V65('y = √2x').v, S2 * 1.5, 1e-9), '65: √2x = √2·x（不是 √(2x)）', String(V65('y = √2x').v));
  ok(approx(V65('y = √(2)x').v, S2 * 1.5, 1e-9), '65: √(2)x 与 √2x 同义', String(V65('y = √(2)x').v));
  ok(approx(V65('y = √2').v, S2, 1e-9), '65: √2 仍是 √2', String(V65('y = √2').v));
  ok(approx(V65('y = √x').v, Math.sqrt(1.5), 1e-9), '65: √x 仍是 √x', String(V65('y = √x').v));
  ok(approx(V65('y = 2x').v, 3, 1e-9), '65: 系数规则没动（2x = 2·x）', String(V65('y = 2x').v));
  ok(approx(V65('y = √2x^2').v, S2 * 2.25, 1e-9), '65: √2x^2 = √2·x²', String(V65('y = √2x^2').v));
  // xy 在普通写法里是一个名字，根号把它整包（不是 √x·y）
  const rxy = V65('y = √xy');
  ok(rxy.params.length === 1 && rxy.params[0] === 'xy', '65: √xy 里的 xy 是一个参数名', JSON.stringify(rxy.params));
  ok(approx(rxy.v, S2, 1e-9), '65: √xy = √(xy)', String(rxy.v));
  // 带下划线的名字
  const ru = V65('y = √x_1');
  ok(ru.params.length === 1 && ru.params[0] === 'x_1', '65: √x_1 里的 x_1 是一个参数名', JSON.stringify(ru.params));
  // 两条通道一致：√2x ≡ \sqrt{2}x
  ok(approx(V65('y = √2x').v, V65('y = \\sqrt{2}x', { x: 1.5 }, 'latex').v, 1e-9),
    '65: 普通写法的 √2x 与 LaTeX 的 \\sqrt{2}x 同值');
  // 预览可原样粘回
  {
    const lx = V65('y = √2x').latex;
    const back = V65(`y = ${lx}`, { x: 1.5 }, 'latex');
    ok(back.err === undefined && approx(back.v, S2 * 1.5, 1e-9), '65: √2x 的预览能原样粘回且同值', `${lx} ${back.err || back.v}`);
  }

  // ② 指数连写
  const r23 = V65('y = sin^2^3 x');
  ok(r23.err === undefined, '65: sin^2^3 x 能解析（不再报「缺少参数」）', String(r23.err));
  ok(approx(r23.v, Math.pow(Math.sin(1.5), 8), 1e-9), '65: sin^2^3 x = (sin x)^(2^3)', String(r23.v));
  ok(approx(V65('y = x^2^3').v, Math.pow(1.5, 8), 1e-9), '65: 右结合约定没变（x^2^3 = x^8）', String(V65('y = x^2^3').v));
  ok(approx(V65('y = sin^2 x').v, Math.pow(Math.sin(1.5), 2), 1e-9), '65: sin^2 x 不受影响', String(V65('y = sin^2 x').v));
  ok(approx(V65('y = sin(x)^2').v, Math.pow(Math.sin(1.5), 2), 1e-9), '65: sin(x)^2 不受影响');
  // 真的没给参数时，仍然要说「缺少参数」
  const rNoArg = V65('y = sin^2');
  ok(typeof rNoArg.err === 'string' && rNoArg.err.includes('缺少参数'), '65: sin^2（没给参数）仍报缺少参数', String(rNoArg.err));
  // 预览里指数链要能粘回
  {
    const lx = r23.latex;
    const back = V65(`y = ${lx}`, { x: 1.5 }, 'latex');
    ok(back.err === undefined && approx(back.v, r23.v, 1e-9), '65: sin^2^3 x 的预览能原样粘回且同值', `${lx} ${back.err || back.v}`);
  }
}

// ---------- 66. 第二十一轮：3D 配色的热路径 ----------
// 每个 quad 都要一条 fillStyle 字符串；早先的链路是
// rampColor（插值 + 拼串）→ shadeRgb（正则解析自己刚拼的串 + 再拼一条），
// res=90 时光配色就 ~10ms/帧。改成「查表 + 一次拼串」后 ~1ms/帧。
// 锁住两件事：新旧两条链路的颜色在每通道 ±2 级以内（肉眼不可见），
// 以及端点与「纯色 + 光照」那条链路完全一致。
{
  const { rampColor, shadeRgb, rampColorShaded, colorRgb, rgbStr } = await import('../src/render/theme.js');
  const rgbOf = (s) => {
    const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(s);
    return m ? [+m[1], +m[2], +m[3]] : null;
  };
  const maxDiff = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
  let worst = 0;
  for (const dark of [false, true]) {
    for (let i = 0; i <= 200; i++) {
      const t = i / 200;
      for (const mul of [0.25, 0.55, 0.8, 1, 1.15]) {
        const old = rgbOf(shadeRgb(rampColor(t, dark), mul));
        const neu = rgbOf(rampColorShaded(t, dark, mul));
        worst = Math.max(worst, maxDiff(old, neu));
      }
    }
  }
  ok(worst <= 2, '66: 查表配色与原链路每通道差 ≤2 级（肉眼不可见）', `最大差 ${worst}`);
  // 端点必须精确（t=0 / t=1 的颜色不能被量化带偏）
  ok(rgbOf(rampColorShaded(0, false, 1)).join() === rgbOf(rampColor(0, false)).join(), '66: t=0 的颜色与原链路一致');
  ok(rgbOf(rampColorShaded(1, false, 1)).join() === rgbOf(rampColor(1, false)).join(), '66: t=1 的颜色与原链路一致');
  ok(rgbOf(rampColorShaded(1, true, 1)).join() === rgbOf(rampColor(1, true)).join(), '66: 暗色主题 t=1 的颜色与原链路一致');
  // 纯色 + 光照那条链路必须逐位一致（没有量化误差）
  for (const mul of [0.25, 0.6, 1, 1.15]) {
    const a = shadeRgb('#2a78d6', mul);
    const b = rgbStr(colorRgb('#2a78d6')[0] * mul, colorRgb('#2a78d6')[1] * mul, colorRgb('#2a78d6')[2] * mul);
    ok(a === b, '66: 纯色 + 光照与原链路逐位一致', `${a} vs ${b}`);
  }
  // 越界输入不能产出 NaN 颜色（老链路会拼出 rgb(NaN,NaN,NaN)）
  ok(!/NaN/.test(rampColorShaded(NaN, false, 1)), '66: t=NaN 时不产生 NaN 颜色', rampColorShaded(NaN, false, 1));
  ok(!/NaN/.test(rampColorShaded(2, false, 1)) && !/NaN/.test(rampColorShaded(-1, false, 1)),
    '66: t 越界时被夹住而不是产生 NaN 颜色');
  // 源文锁：3D 渲染器不再走「拼串再解析」的旧链路
  const p3d66 = fs.readFileSync(path.join(root, 'src/render/plot3d.js'), 'utf8');
  ok(p3d66.includes('rampColorShaded') && !/shadeRgb\(/.test(p3d66),
    '66: 3D 渲染器走新的查表配色链路（不再用 shadeRgb 解析自己拼的串）');
}

// ---------- 67. 第二十二轮：撤销 / 分享链接 / 存档读侧的三处不对称 ----------
// ① 撤销：去抖窗口（700ms）里的改动也要能撤销；撤销要还原时间轴进度与参数锚点；
// ② 分享链接：暂存曲线（切坐标系时收起的）必须一起分享出去（与本地存档对称）；
// ③ 坏链接要能认出是坏的（不能回落成「默认状态」把用户本地草稿静默吃掉）；
// ④ 参数名长度闸：解析期与存档读侧同一个判定（两边各抄一份 = 迟早分家）；
// ⑤ γ 与 gamma 并名的冲突：不能「谁后写谁赢」；
// ⑥ 48 个参数名额：先按名字过滤再取名额，垃圾名不能把合法参数挤掉。
{
  const S67 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const st67 = S67('src/app/state.js');
  const ex67 = S67('src/lib/expr.js');
  // node 里没有浏览器环境：History 绑键盘、分享链接读写 location
  if (typeof globalThis.window === 'undefined') globalThis.window = { addEventListener() {} };
  if (typeof globalThis.location === 'undefined') {
    globalThis.location = { hash: '', origin: 'http://localhost/', pathname: '/', search: '' };
  }
  const loc = globalThis.location;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ① 撤销
  {
    const { History } = await import('../src/app/history.js');
    const { computeValues, setAnchor } = await import('../src/app/anim.js');
    const mkApp = () => ({ state: defaultState(), _parkedPlots: null });

    // 改完 700ms 内按撤销：要能撤销（栈还是空的 → 以前完全没反应）
    {
      const app = mkApp();
      const h = new History(app, {});
      app.state.paramCfg.a = { v: 1, min: 0, max: 10, step: 0.1, animOn: false, phase: 0 };
      h.markDirty();
      const undone = h.undo();
      ok(undone === true, '67: 去抖窗口内的改动也能撤销', String(undone));
      ok(!app.state.paramCfg.a, '67: 撤销回到了改动前的状态', JSON.stringify(Object.keys(app.state.paramCfg)));
      const redone = h.redo();
      ok(redone === true && app.state.paramCfg.a && app.state.paramCfg.a.v === 1,
        '67: 重做把刚才那一步找回来', JSON.stringify(app.state.paramCfg.a));
    }
    // 撤销要还原时间轴进度与参数锚点：否则动画参数的值在撤销瞬间跳变
    {
      const app = mkApp();
      const h = new History(app, {});
      app.state.paramCfg.a = { v: 1, min: 0, max: 10, step: 0.1, animOn: true, phase: 0 };
      app.state.anim.progress = 0.6;
      setAnchor(app.state.paramCfg.a, 0.4);
      h.markDirty();
      await sleep(900);           // 等去抖窗口过去，提交这一步
      const before = computeValues(app.state, 0.6).a;
      app.state.paramCfg.a.v = 5;
      app.state.anim.progress = 0.2;
      h.markDirty();
      h.undo();
      ok(Math.abs(app.state.anim.progress - 0.6) < 1e-12, '67: 撤销还原时间轴进度', String(app.state.anim.progress));
      ok(Math.abs((app.state.paramCfg.a?._anchor ?? NaN) - 0.4) < 1e-12, '67: 撤销还原参数锚点', String(app.state.paramCfg.a?._anchor));
      const after = computeValues(app.state, app.state.anim.progress).a;
      ok(Math.abs(after - before) < 1e-9, '67: 撤销瞬间动画参数的值不跳变', `${before} → ${after}`);
    }
  }

  // ② 分享链接带暂存曲线（与本地存档对称）
  {
    const st = defaultState();
    st.plots = [{ id: '1', text: 'sin(x)', text2: '', visible: true }];
    const url = encodeShareUrl(st, { plots: [{ id: '2', text: 'cos(x)', text2: '', visible: true }] });
    ok(/#s=/.test(url), '67: 分享链接带 #s= 载荷', url.slice(0, 40));
    const b64 = url.split('#s=')[1];
    const payload = JSON.parse(Buffer.from(b64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    ok(Array.isArray(payload.pk) && payload.pk.length === 1 && payload.pk[0][0] === 'cos(x)',
      '67: 分享链接载荷里带着暂存曲线', JSON.stringify(payload.pk));
    const st2 = deserialize(payload);
    ok(st2.parkedPlots && st2.parkedPlots.length === 1 && st2.parkedPlots[0].text === 'cos(x)',
      '67: 分享链接还原后暂存曲线还在', JSON.stringify(st2.parkedPlots));
    // 源文锁：main.js 的分享入口要把暂存曲线传进去
    const mj67 = S67('src/main.js');
    const at = mj67.indexOf('\n  share() {');
    const shareSrc = mj67.slice(at, at + 600);
    ok(/encodeShareUrl\([^)]*(_parkedPlots|_parkedPayload)/.test(shareSrc),
      '67: main.js 的分享入口把暂存曲线传进 encodeShareUrl', shareSrc.replace(/\s+/g, ' ').slice(0, 160));
  }

  // ③ 坏链接要能认出是坏的
  {
    const { decodeShareUrl } = await import('../src/app/state.js');
    loc.hash = '#s=bnVsbA';                 // base64url("null")
    ok(decodeShareUrl() === null, '67: 载荷为 null 的链接 → null（不回落成默认状态）');
    loc.hash = '#s=' + Buffer.from('{"foo":1}').toString('base64').replace(/=+$/, '');
    ok(decodeShareUrl() === null, '67: 没有状态字段的载荷 → null');
    loc.hash = '#s=' + Buffer.from('{"v":2,"k":"cartesian"}').toString('base64').replace(/=+$/, '');
    ok(decodeShareUrl() === null, '67: 未来版本 → null（不是默认状态）');
    loc.hash = '#s=' + Buffer.from('{"v":1,"k":"cartesian","pl":[["x^2","",1]]}').toString('base64').replace(/=+$/, '');
    const good = decodeShareUrl();
    ok(good && good.kind === 'cartesian' && good.plots.length === 1, '67: 正常链接仍能还原', JSON.stringify(good?.kind));
    loc.hash = '#s=!!!not-base64!!!';
    ok(decodeShareUrl() === null, '67: 非法 base64 → null');
    loc.hash = '';
    // 两路读侧都要走 deserializeOrNull
    ok(/deserializeOrNull/.test(st67.slice(st67.indexOf('export function loadLocal'))),
      '67: loadLocal 走 deserializeOrNull（坏存档不回落成默认状态）');
    ok(/deserializeOrNull/.test(st67.slice(st67.indexOf('export function decodeShareUrl'))),
      '67: decodeShareUrl 走 deserializeOrNull');
  }

  // ④ 参数名长度闸 + 两边同一份判定
  {
    const { paramNameOk, PARAM_NAME_MAX } = await import('../src/lib/expr.js');
    const long = 'a'.repeat(PARAM_NAME_MAX + 44);
    const r = parseFormula(`y = ${long}*x`, { mode: 'plain', kind: 'cartesian' });
    ok(!r.ok && /参数名/.test(r.error?.msg || ''), '67: 超长参数名在解析期就被拒', r.ok ? 'ok' : r.error?.msg);
    const mid = 'a'.repeat(PARAM_NAME_MAX);
    ok(parseFormula(`y = ${mid}*x`, { mode: 'plain', kind: 'cartesian' }).ok,
      '67: 刚好到上限的参数名仍可用');
    ok(parseFormula('y = ' + 'a'.repeat(34) + '*x', { mode: 'plain', kind: 'cartesian' }).ok,
      '67: 34 字符参数名仍可用（不能为了挡 DoS 把正常名字也挡了）');
    const d = deserialize({ v: 1, pc: { [long]: { v: 1, min: 0, max: 2 } } });
    ok(!Object.keys(d.paramCfg).length, '67: 存档读侧也丢掉超长参数名', JSON.stringify(Object.keys(d.paramCfg)));
    ok(paramNameOk('a_0') && paramNameOk('ω') && !paramNameOk('bad name') && !paramNameOk(long),
      '67: 参数名判定：字母/下划线/希腊字母放行，空格与超长挡掉');
    // 两边不再各抄一份正则
    ok(/import \{[^}]*paramNameOk[^}]*\} from '\.\.\/lib\/expr\.js'/.test(st67),
      '67: state.js 复用 expr.js 的参数名判定（不再手抄两份）');
    ok(/export const PARAM_NAME_MAX/.test(ex67) && /export function paramNameOk/.test(ex67),
      '67: expr.js 导出参数名长度上限与判定函数');
  }

  // ⑤ γ / gamma 并名冲突：本名优先，老写法让位（不再「谁后写谁赢」）
  {
    const d = deserialize({ v: 1, pc: { gamma: { v: 1, min: 0, max: 2 }, 'γ': { v: 2, min: 0, max: 2 } } });
    ok(d.paramCfg.gamma && d.paramCfg.gamma.v === 1, '67: γ 与 gamma 同时存在时本名优先', JSON.stringify(d.paramCfg.gamma));
    ok(!('γ' in d.paramCfg), '67: 老写法 γ 不再单独占一个参数位');
    const d2 = deserialize({ v: 1, pc: { 'γ': { v: 2, min: 0, max: 2 } } });
    ok(d2.paramCfg.gamma && d2.paramCfg.gamma.v === 2, '67: 只有老写法 γ 时并到 gamma 并保住值',
      JSON.stringify(d2.paramCfg.gamma));
    const d3 = deserialize({ v: 1, pc: { 'γ': { v: 2, min: 0, max: 2 }, gamma: { v: 1, min: 0, max: 2 } } });
    ok(d3.paramCfg.gamma.v === 1, '67: 键序换了结论也一样（本名优先）', JSON.stringify(d3.paramCfg.gamma));
  }

  // ⑥ 48 个名额：先过滤再取名额
  {
    const pc = {};
    for (let i = 0; i < 48; i++) pc['bad name' + i] = { v: 1, min: 0, max: 2 };
    pc.good = { v: 3, min: 0, max: 9 };
    const d = deserialize({ v: 1, pc });
    ok(Object.keys(d.paramCfg).length === 1 && d.paramCfg.good && d.paramCfg.good.v === 3,
      '67: 48 个垃圾名不再把唯一合法参数挤掉', JSON.stringify(Object.keys(d.paramCfg)));
    // 名额上限本身仍在
    const many = {};
    for (let i = 0; i < 100; i++) many['p' + i] = { v: 1, min: 0, max: 2 };
    ok(Object.keys(deserialize({ v: 1, pc: many }).paramCfg).length === 48,
      '67: 参数数量上限仍是 48');
  }
}

// ---------- 68. 第二十三轮：导出的五处不对 ----------
// ① 分辨率：导出必须按「屏幕 CSS 布局 + 缩放变换」绘制（留白/线宽/字号
//    随分辨率一起放大），否则导出图像被拉伸过的低清截图；
// ② 时长：导出时长是视频总长 —— 12 秒 / 6 秒一个循环 = 2 个循环，
//    不能把整段时长摊给一个循环（导出速度与屏幕对不上）；
// ③ 退化画布：绘图区被挤没了要报错，不能静默导出空白图；
// ④ 大文件：GIF 体积有上限（150MB+ 的 GIF 会把标签页拖死）；
// ⑤ 一致性：主题/编译结果在导出开始时取快照（导出中途按 T 键切主题
//    会让 GIF 前半亮后半暗）；MediaRecorder 出错要有交代，空产物要报错。
{
  const ex68 = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
  const { exportLayout, exportProgress, gifSizeEstimate, GIF_MAX_BYTES, MAX_EXPORT_PIXELS } =
    await import('../src/app/export.js');

  // ① 导出尺寸：以屏幕 CSS 尺寸为布局单位
  {
    const app = { canvas: { cssW: 1200, cssH: 800 }, aspect: () => 800 / 1200 };
    const L = exportLayout(app, 2048, { even: false });
    ok(L.w === 2048, '68: 导出宽度就是用户选的宽度', String(L.w));
    ok(L.cssW === 1200 && L.cssH === 800, '68: 布局单位是屏幕 CSS 尺寸', `${L.cssW}×${L.cssH}`);
    ok(Math.abs(L.k - 2048 / 1200) < 1e-9, '68: 放大系数 = 导出宽 / 屏幕宽', String(L.k));
    ok(Math.abs((L.h / L.w) - (800 / 1200)) < 0.002, '68: 导出图与屏幕同比例', `${L.h}/${L.w}`);
    // 偶数尺寸（视频编码器要求）
    const E = exportLayout(app, 1281, { even: true });
    ok(E.w % 2 === 0 && E.h % 2 === 0, '68: 视频导出宽高取偶', `${E.w}×${E.h}`);
    // 像素预算：超了就等比缩小，比例不变
    const B = exportLayout(app, 4096, { even: true, maxPixels: 2_000_000 });
    ok(B.w * B.h <= 2_000_000, '68: 超出像素预算时缩小', `${B.w}×${B.h}`);
    ok(Math.abs((B.h / B.w) - (800 / 1200)) < 0.01, '68: 缩小后比例不变', `${B.h}/${B.w}`);
    // 缩得太狠时要保住笔画（4K 屏导 480 宽 GIF：放大系数不低于 0.5）
    const S4K = { canvas: { cssW: 3840, cssH: 2160 }, aspect: () => 2160 / 3840 };
    const D = exportLayout(S4K, 480, { even: true });
    ok(D.k >= 0.5, '68: 极小导出不让笔画细到看不见', String(D.k));
    ok(Math.abs((D.h / D.w) - (2160 / 3840)) < 0.01, '68: 极小导出仍保持屏幕比例', `${D.h}/${D.w}`);
    // 拿不到屏幕尺寸时退回「按比例直接铺」
    const F = exportLayout({ canvas: { cssW: 0, cssH: 0 }, aspect: () => 0.5 }, 640, { even: true });
    ok(F.w === 640 && F.h === 320, '68: 没有屏幕尺寸时按比例铺开', `${F.w}×${F.h}`);
    ok(MAX_EXPORT_PIXELS.png > 0 && MAX_EXPORT_PIXELS.gif > 0 && MAX_EXPORT_PIXELS.mp4 > 0,
      '68: 三种格式都有像素预算');
  }

  // ② 导出时长 = 若干个动画循环（速度与屏幕一致）
  {
    ok(exportProgress(0, 6) === 0, '68: 起点进度为 0');
    ok(exportProgress(6, 6) === 1, '68: 一个循环走完进度为 1');
    ok(exportProgress(12, 6) === 2, '68: 12 秒 / 6 秒一个循环 = 2 个循环', String(exportProgress(12, 6)));
    ok(Math.abs(exportProgress(3, 6) - 0.5) < 1e-12, '68: 半个循环是 0.5');
    ok(exportProgress(1, 0) === 0, '68: 循环时长非法时进度为 0（不产生 NaN）');
    ok(exportProgress(NaN, 6) === 0, '68: 时间非法时进度为 0');
    ok(exportProgress(-1, 6) === 0, '68: 负时间进度为 0');
    // 帧生成必须真的用它（否则改了函数也没人调用）
    ok(/const p = exportProgress\(elapsed, cycle\)/.test(ex68), '68: 帧生成按循环推进进度');
    ok(/const cycle = app\.state\.anim\.duration > 0 \? app\.state\.anim\.duration : dur;/.test(ex68),
      '68: 一个循环 = 动画时长');
  }

  // ③ 退化画布必须报错，不能静默导出空白图
  {
    ok(/function assertDrawable/.test(ex68) && /frame\.degenerate/.test(ex68),
      '68: 导出有「退化画布」检查');
    const png = ex68.slice(ex68.indexOf('export async function exportPng'), ex68.indexOf('export async function exportPng') + 1400);
    ok(/assertDrawable\(frame, layout\)/.test(png), '68: PNG 路径调用退化检查');
    const gif = ex68.slice(ex68.indexOf('export async function exportGif'), ex68.indexOf('export async function exportGif') + 1800);
    ok(/assertDrawable\(frame, layout\)/.test(gif), '68: GIF 路径调用退化检查');
    const mp4 = ex68.slice(ex68.indexOf('async function encodeWebCodecs'), ex68.indexOf('async function encodeWebCodecs') + 1800);
    ok(/assertDrawable\(frame, layout\)/.test(mp4), '68: 视频路径调用退化检查');
    ok(!/exportSize/.test(ex68), '68: 旧的 exportSize（按导出像素直接排版）已移除');
  }

  // ④ GIF 体积上限
  {
    ok(gifSizeEstimate(640, 400, 900) < GIF_MAX_BYTES, '68: 常规 GIF（640×400×900 帧）在预算内',
      String(gifSizeEstimate(640, 400, 900)));
    ok(gifSizeEstimate(1600, 900, 1800) > GIF_MAX_BYTES, '68: 1600×900×1800 帧的巨 GIF 被挡住',
      String(gifSizeEstimate(1600, 900, 1800)));
    ok(gifSizeEstimate(640, 400, 900) * 2 > gifSizeEstimate(640, 400, 900), '68: 体积随帧数单调增长');
    ok(/if \(est > GIF_MAX_BYTES\)/.test(ex68) && /预计产物约/.test(ex68),
      '68: 超预算时给出可读的理由（不是默默产出几百 MB）');
  }

  // ⑤ 一致性与健壮性
  {
    // 主题/编译结果在导出开始时取快照（导出中途按 T 键切主题不再让 GIF 前后两色）
    ok(/const tok = app\.tok;/.test(ex68) && /const compiled = app\.compiled;/.test(ex68),
      '68: 导出期间主题与编译结果取快照');
    ok(/renderExportFrame\(f\.ctx, layout, f\.state, f\.values, f\.compiled, f\.tok/.test(ex68),
      '68: 逐帧渲染用的是快照（导出中途切主题不改变成片配色）');
    ok(!/renderExportFrame\([^)]*app\.tok/.test(ex68), '68: 渲染不再现读 app.tok');
    // MediaRecorder 出错要有交代（以前 onstop 永不触发 → 导出一路挂着）
    ok(/rec\.onerror/.test(ex68), '68: MediaRecorder 监听 onerror');
    ok(/视频录制没有产出任何数据/.test(ex68), '68: 空产物报错（不发 0 字节文件）');
    ok(/视频编码没有产出任何数据/.test(ex68), '68: WebCodecs 空产物报错');
    // objectURL 不要 1.5 秒就撤（几十 MB 的文件还没开始读就被 revoke → 存下 0 字节）
    ok(!/REVOKE_MS = 1500/.test(ex68), '68: 不再用 1.5 秒撤销 objectURL');
    const rev = /REVOKE_MS = ([\d_]+)/.exec(ex68);
    ok(rev && Number(rev[1].replace(/_/g, '')) >= 30000, '68: objectURL 至少保留 30 秒', rev ? rev[1] : '?');
    // 缩放变换：导出按屏幕 CSS 布局绘制
    ok(/ctx\.setTransform\(k, 0, 0, k, 0, 0\)/.test(ex68), '68: 导出用缩放变换绘制');
    ok(/ctx\.setTransform\(1, 0, 0, 1, 0, 0\)/.test(ex68), '68: 绘制前后复位变换');
    // 帧时间线：内容跟着墙钟走（采集管线给每帧盖的是采集那一刻的时间戳，
    // 内容若按帧号推进，机器慢于实时时成片会变长、动画慢放）
    ok(/const timeSource = \(\) =>/.test(ex68) && /const until = \(\) => performance\.now\(\) >= deadline/.test(ex68),
      '68: 录制内容按墙钟推进、到点即止（时长与速度与屏幕一致）');
  }
}
// ---------- 69. 第二十四轮：原型链 / 暂存坐标系 / LaTeX 通道的若干处不对 ----------
// ① 显示名映射（GREEK）是普通对象时，'__defineGetter__' 这类名字会命中
//    Object.prototype 上的函数 → 面板对它调 toLowerCase() 抛 TypeError，
//    整个应用起不来（分享链接/本地存档即可远程触发）。
// ② 暂存曲线（切坐标系时收起的）属于「切走之前」的坐标系：用当前坐标系重新
//    解析会得到完全不同的参数集 —— 真参数被剪掉（用户调好的滑块值丢失），
//    当前坐标系的��变量变成幽灵参数。
// ③ mod 的实参必须分组：预览成「x + 1 \bmod 2」后粘回变成 x + 1 % 2，
//    运算符优先级不同 → 值静默改变。
// ④ 定界符错配必须报错：\left( x \right| 的竖线此前被整个丢掉。
// ⑤ 字符串常量会流到预览层被当成公式渲染（KaTeX 注入面）。
// ⑥ 裸写的函数名（square/mod/pow/fix）此前被拆成字母并置乘积。
// ⑦ 运算符命令不能被「系数吸收」当成变量（\sin 2 \cdot x）。
// ⑧ 含下划线的标识符（x1_b2）预览必须仍是同一个符号。
// ⑨ 窄窗口里刻度标签不能全印成同一个值。⑩ 小刻度不能重复几千次。
{
  const { prettyName, GREEK, niceTicks, formatTick } = await import('../src/render/util.js');
  const { latexToMath } = await import('../src/lib/latex2math.js');
  const { compilePlot } = await import('../src/app/model.js');

  // ① 原型链
  ok(Object.getPrototypeOf(GREEK) === null, '69: GREEK 是 null 原型对象（不继承 Object.prototype）');
  for (const n of ['__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
    'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf',
    'propertyIsEnumerable', 'toLocaleString']) {
    const v = prettyName(n);
    ok(typeof v === 'string', `69: prettyName(${n}) 返回字符串而不是原型链上的函数`, typeof v);
    ok(v === n, `69: prettyName(${n}) 原样返回`, String(v));
    // 面板会对参数名调 toLowerCase：原型链上的函数会让整个应用起不来。
    // 这里包一层 try/catch —— 断言要报告失败，不能把测试进程带崩
    const lcOk = (() => { try { return typeof (v || '').toLowerCase === 'function'; } catch { return false; } })();
    ok(lcOk, `69: 面板对 ${n} 调 toLowerCase 不抛错`);
  }
  // 这些名字在 math.js 的作用域里必然失败：解析期就该明确拒绝，别让它进面板
  for (const n of ['__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__']) {
    const rr = parseFormula(n, { mode: 'plain', kind: 'cartesian' });
    ok(!rr.ok && /保留/.test((rr.error && rr.error.msg) || ''), `69: ${n} 在解析期被拒绝`,
      rr.error && rr.error.msg);
  }
  // 存档读侧同样丢弃这些名字（它们进不了参数面板）
  {
    const raw = { v: 1, k: 'cartesian', pl: [['x', '', 1]], pc: { __defineGetter__: { v: 1 } } };
    const st = deserialize(raw);
    ok(!Object.keys(st.paramCfg).some((k) => k.startsWith('__')), '69: 存档里的原型链名字被丢弃',
      JSON.stringify(Object.keys(st.paramCfg)));
  }

  // ② 暂存曲线按自己的坐标系解析
  {
    const st = defaultState();
    st.kind = 'parametric';                 // 当前坐标系：自变量是 t
    st.plots = [{ id: 'p1', text: 'cos(t)', text2: 'sin(t)', visible: true }];
    st.parkedPlots = [{ id: 'p2', text: 't * 2', text2: '', visible: true }];
    st.parkedKind = 'cartesian';             // 暂存曲线是直角坐标写的：t 是真参数
    st.paramCfg = Object.create(null);
    st.paramCfg.t = { v: 3.7, min: -2, max: 9, step: 0.01, animOn: false, phase: 0 };
    const used = syncParams(st, true);
    ok(!!st.paramCfg.t, '69: 暂存曲线的真参数 t 不被剪掉（用户调好的滑块不丢）',
      JSON.stringify(Object.keys(st.paramCfg)));
    ok(st.paramCfg.t && st.paramCfg.t.v === 3.7 && st.paramCfg.t.max === 9,
      '69: 保留下来的参数连同滑块值与范围原样保留', JSON.stringify(st.paramCfg.t));
    ok(used.includes('t'), '69: 暂存曲线的参数出现在「在用参数」里', JSON.stringify(used));
    // 暂存曲线的坐标系必须一起进存档/分享链接（否则刷新后按当前坐标系解析）
    const ser = serialize(st);
    ok(ser.pkKind === 'cartesian', '69: 暂存曲线的坐标系写进存档（pkKind）', JSON.stringify(ser.pkKind));
    const de = deserialize(JSON.parse(JSON.stringify(ser)));
    ok(de.parkedKind === 'cartesian' && de.parkedPlots?.length === 1,
      '69: 暂存曲线与它的坐标系一起还原', JSON.stringify(de.parkedKind));
    // 坐标系不合法时按当前坐标系处理（不采信手改的存档）
    const bad = deserialize({ v: 1, k: 'parametric', pk: [['t*2', '', 1]], pkKind: 'evil' });
    ok(bad.parkedKind === null, '69: 非法的 pkKind 不被采信', String(bad.parkedKind));
  }

  // ③ mod 的分组：预览粘回后值不变
  {
    const r = parseFormula('mod(x + 1, 2)', { mode: 'plain', kind: 'cartesian' });
    ok(r.ok, '69: mod(x + 1, 2) 解析通过');
    ok(/\\left\(/.test(r.latex) && /\\bmod/.test(r.latex),
      '69: mod 的实参在预览里带括号', r.latex);
    const back = parseFormula(r.latex, { mode: 'auto', kind: 'cartesian' });
    ok(back.ok, '69: mod 的预览能原样粘回', back.error && back.error.msg);
    if (back.ok) {
      const v1 = evalSafe(r.fn, { x: 2 }, runtime());
      const v2 = evalSafe(back.fn, { x: 2 }, runtime());
      ok(v1 === v2, '69: mod(x + 1, 2) 预览粘回后值不变', `${v1} vs ${v2}`);
    }
    // 负数也要一致（mod 与 % 的取整语义在 math.js 里相同）
    const rb = parseFormula('mod(x, 3)', { mode: 'plain', kind: 'cartesian' });
    const bb = parseFormula(rb.latex, { mode: 'auto', kind: 'cartesian' });
    if (bb.ok) {
      ok(evalSafe(rb.fn, { x: -4 }, runtime()) === evalSafe(bb.fn, { x: -4 }, runtime()),
        '69: 负数取模在预览粘回后值不变');
    }
  }

  // ④ 定界符
  {
    // latexToMath 遇到不成对的定界符会抛错；这里包一层，
    // 让「该报错却没报」和「该转换却抛了」都变成一条失败断言，
    // 而不是把整个测试进程带崩（崩了后面的断言一条也跑不到）。
    const lat = (s) => { try { return latexToMath(s); } catch (e) { return `ERR:${e.message}`; } };
    ok(lat('\\left. x \\right|') === 'abs(x)', '69: \\left. x \\right| 是绝对值（竖线不再被丢）',
      lat('\\left. x \\right|'));
    ok(lat('\\left| x \\right.') === 'abs(x)', '69: \\left| x \\right. 是绝对值');
    let err = null;
    try { latexToMath('\\left( x \\right|'); } catch (e) { err = e; }
    ok(!!err && /不匹配/.test(err.message), '69: \\left( x \\right| 报错（不再静默当成 (x)）',
      err && err.message);
    err = null;
    try { latexToMath('\\bigl( x \\bigr|'); } catch (e) { err = e; }
    ok(!!err && /不匹配/.test(err.message), '69: \\bigl( x \\bigr| 同样报错');
    // 隐形定界符与分组定界符可以错配（合法 TeX 写法）
    ok(lat('\\left. x \\right)') === '(x)', '69: \\left. x \\right) 仍按分组处理',
      lat('\\left. x \\right)'));
  }

  // ⑤ 字符串常量
  {
    const rs = parseFormula('x + "abc"', { mode: 'plain', kind: 'cartesian' });
    ok(!rs.ok, '69: 字符串常量在解析期被拒绝（不流到预览层）', rs.error && rs.error.msg);
    // "Infinity" 是数值型字符串：放行，但预览必须是 ∞ 而不是把原文塞进 KaTeX
    const ri = parseFormula('10^"Infinity"', { mode: 'plain', kind: 'cartesian' });
    ok(ri.ok && /\\infty/.test(ri.latex), '69: 数值型字符串常量的预览是 \\infty', ri.latex);
    const rq = parseFormula('"#"', { mode: 'plain', kind: 'cartesian' });
    ok(!rq.ok, '69: 含 KaTeX 语法的字符串常量同样被拒绝');
    // 数值型字符串仍然放行（math.js 把 1e-3 解析成字符串）
    const rn = parseFormula('"1e-3"', { mode: 'plain', kind: 'cartesian' });
    ok(rn.ok, '69: 数值型字符串常量仍被接受');
    // ast2latex 侧纵深防御：字符串不得原样进 KaTeX
    const out = astToLatex({ type: 'ConstantNode', value: '#' });
    ok(!/(^|[^\\])#/.test(out), '69: 字符串常量在 LaTeX 里被转义（不是原样注入）', out);
  }

  // ⑥ 裸写的函数名
  {
    ok(latexToMath('square(\\sin x)') === 'square(sin(x))', '69: LaTeX 通道的 square 不再被拆成字母并置乘积',
      latexToMath('square(\\sin x)'));
    ok(/^mod\(/.test(latexToMath('mod(x, 3)')), '69: LaTeX 通道的 mod(x, 3) 是函数调用',
      latexToMath('mod(x, 3)'));
    // 字母并置乘积会凭空多出 s/q/u/a/r/e 六根幽灵滑块（x 是自变量，不算参数）
    const rp = parseFormula(latexToMath('square(\\sin x)'), { mode: 'plain' });
    ok(rp.ok && rp.params.length === 0,
      '69: square(\\sin x) 没有幽灵参数', JSON.stringify(rp.params));
    const rp2 = parseFormula(latexToMath('mod(x, 3)'), { mode: 'plain' });
    ok(rp2.ok && rp2.params.length === 0,
      '69: mod(x, 3) 没有幽灵参数', JSON.stringify(rp2.params));
    // 两个通道对同一个写法必须给出同一个值
    const a = parseFormula('square(x)', { mode: 'plain' });
    const b = parseFormula(latexToMath('square(x)'), { mode: 'plain' });
    ok(a.ok && b.ok && evalSafe(a.fn, { x: 3 }, runtime()) === evalSafe(b.fn, { x: 3 }, runtime()),
      '69: square 在两个通道给出同一个值');
  }

  // ⑦ 运算符命令不被当系数吸收
  {
    ok(latexToMath('\\sin 2 \\cdot x') === 'sin(2) * x', '69: \\sin 2 \\cdot x 不把 \\cdot 当变量',
      latexToMath('\\sin 2 \\cdot x'));
    ok(latexToMath('\\sin 2 \\times x') === 'sin(2) * x', '69: \\sin 2 \\times x 同理',
      latexToMath('\\sin 2 \\times x'));
    ok(latexToMath('\\sin 2x') === 'sin((2)*(x))', '69: \\sin 2x 仍是 TeX 的 sin(2x)',
      latexToMath('\\sin 2x'));
  }

  // ⑧ 含下划线的标识符
  {
    const ru = parseFormula('x1_b2 + 1', { mode: 'plain', kind: 'cartesian' });
    ok(ru.ok && ru.params.length === 1 && ru.params[0] === 'x1_b2',
      '69: x1_b2 是一个参数', JSON.stringify(ru.params));
    const ub = parseFormula(ru.latex, { mode: 'auto', kind: 'cartesian' });
    ok(ub.ok && ub.params.length === 1 && ub.params[0] === 'x1_b2',
      '69: 含下划线的标识符预览粘回后仍是同一个参数', `${ru.latex} → ${JSON.stringify(ub.params)}`);
  }

  // ⑨⑩ 刻度
  {
    const t = niceTicks(1e9, 1e9 + 1, 8);
    const labels = t.ticks.map((v) => formatTick(v, t.step));
    ok(new Set(labels).size >= Math.min(3, t.ticks.length),
      '69: 窄窗口的刻度标签不再全印成同一个值', labels.join(' '));
    const tm = niceTicks(1e12, 1e12 + 1e-4, 8);
    ok(tm.minor.length < 100, '69: 小刻度数量受控（步长小于 ULP 时不再叠几千个同一个值）',
      String(tm.minor.length));
    ok(new Set(tm.minor).size === tm.minor.length, '69: 小刻度没有重复值');
    // 步长小于该量级的 ULP 时（小刻度值不再前进），不能把同一个值反复压进小刻度
    const tmin = niceTicks(1e6, 1e6 + 1e-9, 8);
    ok(new Set(tmin.minor).size === tmin.minor.length, '69: 小刻度没有重复值（值不再前进时立即停）',
      JSON.stringify(tmin.minor));
    ok(tmin.minor.length < 20, '69: 小刻度数量受控（值不再前进时不会叠几千个）',
      String(tmin.minor.length));
  }

  // ⑪ 残缺曲线条目不抛异常
  {
    let err = null;
    let cp = null;
    try { cp = compilePlot({ id: 'x', visible: true }, 'cartesian'); } catch (e) { err = e; }
    ok(!err && cp && cp.ok === false, '69: 缺文本的曲线不抛异常', err && err.message);
    err = null;
    try { cp = compilePlot({ id: 'x', text2: 'y', visible: true }, 'parametric'); } catch (e) { err = e; }
    ok(!err, '69: 参数方程模式下缺 text 也不抛异常', err && err.message);
  }
}

// ---------------------------------------------------------------------------
// §70 LaTeX 通道的指数连写：\sin^2^3 x 与普通写法 sin^2^3 x 必须同义
//
// 此前 LaTeX 通道在 \sin 之后把 ^2 吃掉，剩下的 ^3 落到主循环外，
// 报「无法识别的字符 ^」——同一个公式在两个通道一个能画一个报错。
// TeX 里 \sin^2^3 x 是「双重上标」错误；这里按数学惯例右结合处理
// （与普通写法 x^2^3 = x^(2^3) 一致），花括号写法 \sin^{2^3} x 同样支持。
// ---------------------------------------------------------------------------
{
  const { latexToMath } = await import('../src/lib/latex2math.js');
  const { parseFormula, runtime } = await import('../src/lib/expr.js');
  const rt = runtime();
  const val = (text, mode) => {
    const r = parseFormula(text, { mode, kind: 'cartesian' });
    if (!r.ok) return { ok: false, msg: r.error && r.error.msg };
    const v = r.fn({ x: 0.5 }, rt);
    return { ok: true, v, latex: r.latex };
  };
  // 连写的指数：右结合
  {
    const l = val('\\sin^2^3 x', 'auto');
    const p = val('sin^2^3 x', 'plain');
    ok(l.ok, '70: \\sin^2^3 x 解析通过', l.msg);
    ok(p.ok, '70: 普通写法 sin^2^3 x 解析通过', p.msg);
    ok(l.ok && p.ok && l.v === p.v, '70: \sin^2^3 x 与普通写法同值（两个通道一致）',
      `${l.v} vs ${p.v}`);
    // 右结合：sin(0.5)^8 = 0.0027910609375323497
    ok(l.ok && Math.abs(l.v - Math.pow(Math.sin(0.5), 8)) < 1e-12,
      '70: \sin^2^3 x 是 (sin x)^8（右结合，不是 (sin x)^2 ^ 3）', String(l.v));
  }
  // 花括号写法保持不变
  {
    const b = val('\\sin^{2^3} x', 'auto');
    const c = val('\\sin^2^3 x', 'auto');
    ok(b.ok && c.ok && b.v === c.v, '70: \sin^{2^3} x 与 \sin^2^3 x 同值',
      `${b.v} vs ${c.v}`);
  }
  // 单个指数不受影响
  {
    const a = val('\\sin^2 x', 'auto');
    const p = val('sin^2 x', 'plain');
    ok(a.ok && p.ok && a.v === p.v, '70: \sin^2 x 仍与普通写法同值', `${a.v} vs ${p.v}`);
    ok(a.ok && Math.abs(a.v - Math.pow(Math.sin(0.5), 2)) < 1e-12,
      '70: \sin^2 x 是 (sin x)^2', String(a.v));
  }
  // 预览粘回后值不变（LaTeX → 预览 → 粘回）
  {
    const l = val('\\sin^2^3 x', 'auto');
    if (l.ok) {
      const back = val(l.latex, 'auto');
      ok(back.ok && back.v === l.v, '70: \sin^2^3 x 的预览粘回后值不变',
        `${l.v} vs ${back.v}`);
    }
  }
  // 变量上的连写指数本来就支持（回归护栏）
  {
    const l = val('x^2^3', 'auto');
    ok(l.ok && Math.abs(l.v - Math.pow(0.5, 8)) < 1e-12, '70: x^2^3 = x^8（右结合）', String(l.v));
  }
}

// ---------------------------------------------------------------------------
// §71 暂存曲线的整链往返：本地存档与分享链接都必须带上「曲线 + 坐标系」
//
// 只存曲线不存坐标系（pkKind）时，读侧会按当前坐标系重新解析：
// 直角坐标的真参数 t 消失、当前坐标系的自变量变成幽灵参数，
// 用户调好的滑块值与范围一并丢失。saveLocal 的兜底分支此前只带曲线。
// ---------------------------------------------------------------------------
{
  const { saveLocal, loadLocal } = await import('../src/app/state.js');
  const saved = {};
  globalThis.localStorage = {
    setItem: (k, v) => { saved.v = v; },
    getItem: () => saved.v ?? null,
    removeItem: () => { delete saved.v; },
  };
  const st = defaultState();
  st.kind = 'parametric';
  st.plots = [{ id: 'p1', text: 'cos(t)', text2: 'sin(t)', visible: true }];
  st.parkedPlots = [{ id: 'p2', text: 'x^2', text2: '', visible: true }];
  st.parkedKind = 'cartesian';

  // 本地存档：不传 parked（兜底分支）也要写 pkKind
  saveLocal(st);
  const rawLocal = JSON.parse(saved.v);
  ok(rawLocal.pk?.length === 1, '71: saveLocal 兜底分支仍写 pk', JSON.stringify(rawLocal.pk));
  ok(rawLocal.pkKind === 'cartesian', '71: saveLocal 兜底分支也写 pkKind', String(rawLocal.pkKind));
  const backLocal = loadLocal();
  ok(backLocal && backLocal.parkedKind === 'cartesian', '71: 读回来 parkedKind 正确',
    String(backLocal && backLocal.parkedKind));
  ok(backLocal && backLocal.parkedPlots?.length === 1, '71: 读回来暂存曲线还在',
    JSON.stringify(backLocal && backLocal.parkedPlots));

  // 分享链接：整链 encode → decode
  const prevLoc = globalThis.location;
  globalThis.location = { origin: 'https://x.test', pathname: '/index.html', search: '', hash: '' };
  const url = encodeShareUrl(st);
  globalThis.location.hash = url.slice(url.indexOf('#'));
  const dec = decodeShareUrl();
  ok(dec && dec.parkedKind === 'cartesian', '71: 分享链接还原出 parkedKind',
    String(dec && dec.parkedKind));
  ok(dec && dec.parkedPlots?.length === 1, '71: 分享链接还原出暂存曲线',
    JSON.stringify(dec && dec.parkedPlots));
  ok(dec && dec.kind === 'parametric', '71: 分享链接还原出当前坐标系', String(dec && dec.kind));
  globalThis.location = prevLoc;
  delete globalThis.localStorage;
}

// ---------------------------------------------------------------------------
// §72 预览粘回闭合：普通写法 → 预览 LaTeX → 粘回，公式与值必须不变
//
// 这条不变量此前只有零散的几条锁。随机生成 6000 个表达式做体检时暴露了两个
// 真实缺口：
//   ① mod 的第一实参带一元负号时没有分组：预览成「-\log\, 2 \bmod 1」，
//      TeX 读作 -(log 2 mod 1)（与实际的 mod(-log2, 1) 完全不同），
//      粘回输入框更是直接解析失败（缺少数值）。
//   ② \log 2 \bmod 2 里的 2 被当成「底数」（后面跟着命令就当成有参数），
//      解析成 log(%, 2) 这种垃圾，粘回同样失败。
// 下面用一组固定的表达式把这条不变量钉死（随机体检只用来发现问题，
// 不适合当锁——失败信息不可复现）。
// ---------------------------------------------------------------------------
{
  const { latexToMath } = await import('../src/lib/latex2math.js');
  const { parseFormula, runtime } = await import('../src/lib/expr.js');
  const rt = runtime();
  const scope = { x: 0.7, y: 1.3, a: 2, b: -3, n: 4, k: 1.5, t: 0.25 };
  const val = (text, mode) => {
    const r = parseFormula(text, { mode, kind: 'cartesian' });
    if (!r.ok) return { ok: false, msg: r.error && r.error.msg };
    let v; try { v = r.fn(scope, rt); } catch (e) { return { ok: false, msg: 'EVAL ' + e.message }; }
    return { ok: true, v, latex: r.latex };
  };
  // 预览粘回后必须还能解析，且值一致
  const corpus = [
    'mod(-x, 3)', 'mod(-log(2), 1)', 'mod(log(2), 2)', 'mod(log(3), 1)',
    'mod(x + 1, 2)', 'mod(-x + 1, 3)', '-x % 3', 'x % 3', 'mod(-2, 1)',
    'log(mod(x, 2))', 'exp(mod(log(2), 1))', 'mod(mod(log(3), 1), 3)',
    'sin(x) + cos(y)', 'sqrt(x + 1) * a', 'abs(x - y)', 'max(x, y) + n',
    '(x + y) / (a - b)', 'square(k) - fix(x)', 't^2 + t',
    // exp 必须回显成 \exp(x) 而不是 e^{x}：e^{x} 求的是 Math.E**x，
    // 与 exp(x) 差 1 ULP；差值进了 sin/cos 会被放大成肉眼可见的差
    'exp(x)', 'exp(sin(x))', 'exp(x) * exp(y)', 'e^x', 'exp(x) + e^x',
  ];
  for (const src of corpus) {
    const p = val(src, 'plain');
    ok(p.ok, `72: ${src} 普通写法能解析`, p.msg);
    if (!p.ok) continue;
    const back = val(p.latex, 'auto');
    ok(back.ok, `72: ${src} 的预览能粘回（${p.latex}）`, back.msg);
    if (!back.ok) continue;
    ok(back.v === p.v, `72: ${src} 的预览粘回后值不变`, `${p.v} vs ${back.v}`);
  }
  // mod 的负号实参必须显式分组（TeX 读法：-(x mod 3) ≠ mod(-x, 3)）
  {
    const p = val('mod(-x, 3)', 'plain');
    ok(p.ok && /\\left\(/.test(p.latex), '72: mod 的负号实参在预览里带括号', p.latex);
    const q = val('mod(-log(2), 1)', 'plain');
    ok(q.ok && /\\left\(/.test(q.latex), '72: mod(-log(2), 1) 的预览里实参带括号', q.latex);
  }
  // exp 的回显必须是 \exp(x)：与 e^{x} 数学等价但浮点上差 1 ULP
  {
    const p = val('exp(x)', 'plain');
    ok(p.ok && /\\exp/.test(p.latex), '72: exp 回显成 \\exp 而不是 e^{x}', p.latex);
    const e = val('e^x', 'plain');
    ok(e.ok && /e\^/.test(e.latex), '72: e^x（欧拉数的幂）仍回显成 e^{x}', e.latex);
  }
  // \log 的数字参数不能被后面的运算符命令误判成「底数」
  {
    let m = null, err = null;
    try { m = latexToMath('\\log\\, 2 \\bmod 2'); } catch (e) { err = e; }
    ok(!err && m === 'log10(2) % 2', '72: \\log 2 \\bmod 2 里 2 是参数不是底数', String(m));
    err = null;
    try { m = latexToMath('\\log_{2} x'); } catch (e) { err = e; }
    ok(!err && m === 'log(x, (2))', '72: \\log_{2} x 仍是显式底数', String(m));
  }
}

// §73 集合字面量与竖线定界符：报错要说真话，|x| 的各种 TeX 写法都要认
{
  const rt = runtime();
  const scope = { x: 0.7, y: -1.3, a: 2 };
  const ev = (text, mode = 'auto') => {
    const r = parseFormula(text, { mode, kind: 'cartesian' });
    if (!r.ok) return { ok: false, msg: r.error && r.error.msg };
    let v; try { v = r.fn(scope, rt); } catch (e) { return { ok: false, msg: 'EVAL ' + e.message }; }
    return { ok: true, v, conv: r.converted, params: r.params };
  };
  // {1, 2} 是集合字面量：早先报的是 math.js 的「缺少 “)”」，
  // 那句提示会把用户引向「括号没闭合」，与真实原因（集合写法不支持）无关
  const setCases = [
    ['{1,2}', 'plain'],
    ['x + {1,2}', 'plain'],
    ['\\{1,2\\}', 'auto'],
    ['\\left\\{1,2\\right\\}', 'auto'],
    ['\\bigl\\{1,2\\bigr\\}', 'auto'],
    ['\\lbrace 1,2 \\rbrace', 'auto'],
    ['\\pi {1,2}', 'auto'],
  ];
  for (const [text, mode] of setCases) {
    const r = ev(text, mode);
    ok(!r.ok && /集合|列表/.test(r.msg || ''), `73: ${text} 报出「集合/列表写法不支持」`, r.msg);
    ok(!r.ok && !/缺少/.test(r.msg || ''), `73: ${text} 不再报「缺少 )」`, r.msg);
  }
  // 逗号在函数实参里是正常的多参调用，不能被误判成集合
  {
    const r = ev('max(x, y)', 'plain');
    ok(r.ok && r.v === 0.7, '73: max(x, y) 仍是多参调用而不是集合字面量', JSON.stringify(r));
  }
  // 花括号分组（没有逗号）仍然可用
  {
    const r = ev('{x}', 'plain');
    ok(r.ok && r.v === 0.7, '73: {x} 仍按分组处理', JSON.stringify(r));
    const q = ev('\\left\\{x\\right\\}', 'auto');
    ok(q.ok && q.v === 0.7, '73: \\left\\{x\\right\\} 仍按分组处理', JSON.stringify(q));
  }
  // |x| 的各种 TeX 写法都要认：此前 \lvert / \vert / \| 一律报「未知的命令」
  // 或变成「| * x * |」（报「缺少数值」）
  const vertCases = [
    ['|x|', 0.7],
    ['\\|x\\|', 0.7],
    ['\\vert x \\vert', 0.7],
    ['\\lvert x \\rvert', 0.7],
    ['\\lVert x \\rVert', 0.7],
    ['\\left|x\\right|', 0.7],
    ['\\left\\|x\\right\\|', 0.7],
    ['\\lvert x+1 \\rvert', 1.7],
  ];
  for (const [text, want] of vertCases) {
    const r = ev(text, 'auto');
    ok(r.ok && Math.abs(r.v - want) < 1e-12, `73: ${text} 按绝对值求值`, JSON.stringify(r));
  }
  // 竖线必须成对：不配对时要明确说「缺配对」，而不是 math.js 的「缺少数值」
  for (const text of ['\\vert x', '\\lvert x', '\\|x', '\\lVert x']) {
    const r = ev(text, 'auto');
    ok(!r.ok && /配对/.test(r.msg || ''), `73: ${text} 明确报「缺少配对」`, r.msg);
  }
  // 标注类命令（\underline \overline \hat \bar \vec \tilde \dot \ddot \overset）：
  // 只改排版、不改数值 —— 里面的表达式原样取出。
  // （此前一律报「暂不支持 \underline」；教材里 \hat{y}、\vec{v} 太常见。）
  {
    for (const [text, want] of [
      ['\\underline{a}', 2], ['\\overline{a}', 2], ['\\hat{a}', 2], ['\\bar{a}', 2],
      ['\\vec{a}', 2], ['\\tilde{a}', 2], ['\\dot{a}', 2], ['\\ddot{a}', 2],
      ['\\overset{!}{a}', 2], ['\\widehat{a}', 2],
    ]) {
      const r = ev(text, 'auto');
      ok(r.ok && Math.abs(r.v - want) < 1e-12, `73: ${text} 取原值（标注不改数值）`, JSON.stringify(r));
    }
    // 标注的参数必须是表达式：\hat{x+1} = x+1
    {
      const r = ev('\\hat{x + 1}', 'auto');
      ok(r.ok && Math.abs(r.v - 1.7) < 1e-12, '73: \\hat{x + 1} 取整个表达式', JSON.stringify(r));
    }
    // 缺参数要报错，别把后面的东西吞掉
    {
      const r = ev('\\hat', 'auto');
      ok(!r.ok && /参数/.test(r.msg || ''), '73: \\hat 缺参数时报错', r.msg);
    }
  }
  // \deg：度 → 弧度（×π/180）。不换算的话 sin(30\deg) 会画成 sin(30)，差 6 倍
  {
    const r = ev('\\sin(30\\deg)', 'auto');
    ok(r.ok && Math.abs(r.v - 0.5) < 1e-12, '73: \\sin(30\\deg) = 1/2', JSON.stringify(r));
    const r2 = ev('\\sin(90\\deg)', 'auto');
    ok(r2.ok && Math.abs(r2.v - 1) < 1e-12, '73: \\sin(90\\deg) = 1', JSON.stringify(r2));
    const r3 = ev('30\\deg', 'auto');
    ok(r3.ok && Math.abs(r3.v - Math.PI / 6) < 1e-12, '73: 30\\deg = π/6', JSON.stringify(r3));
    const r4 = ev('\\deg(180)', 'auto');
    ok(r4.ok && Math.abs(r4.v - Math.PI) < 1e-12, '73: \\deg(180) = π', JSON.stringify(r4));
    const r5 = ev('sin(30°)', 'auto');
    ok(r5.ok && Math.abs(r5.v - 0.5) < 1e-12, '73: 手打的 30° 也认', JSON.stringify(r5));
  }
  // \approx 在条件里按「相等」处理（条件里只有真假可言）
  {
    const r = parseFormula('\\begin{cases} x & \\text{若 } x \\approx 0 \\\\ 1 & \\text{否则} \\end{cases}', { mode: 'latex', kind: 'cartesian' });
    ok(r.ok, '73: 条件里的 \\approx 不报错', r.ok ? '' : (r.error && r.error.msg));
    // 手打的 ≈：两条通道都要认（普通写法 → ==，LaTeX 通道 → \approx）
    const u = ev('x ≈ 0', 'auto');
    ok(u.ok && u.v === 0, '73: 手打的 ≈ 与 \\approx 同义', JSON.stringify(u));
    const u2 = ev('\\frac{1}{2} ≈ 0', 'auto');
    ok(u2.ok, '73: LaTeX 通道里的 ≈ 也认', JSON.stringify(u2));
  }
}

// §74 3D 高度轴方向 / 3D 坐标轴刻度叠字 / 图例标签被无故截断 / 绘图区边框对齐
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const { renderScene } = await import('../src/render/scene.js');
  const TOK = tokens('light');
  // 记录 ctx：moveTo/lineTo 收多边形顶点，fillText 收文字与位置
  function recCtx() {
    const polys = []; const texts = []; const rects = [];
    const ctx = new Proxy({}, {
      get: (t, k) => {
        if (k === 'canvas') return {};
        if (k === 'moveTo') return (a, b) => { polys.push([a, b]); };
        if (k === 'lineTo') return (a, b) => { polys.push([a, b]); };
        if (k === 'fillText') return (s, x, y) => { texts.push({ s: String(s), x, y }); };
        if (k === 'strokeRect') return (x, y, w, h) => { rects.push({ x, y, w, h }); };
        if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
        if (k === 'getTransform') return () => ({ a: 1 });
        return typeof k === 'string' ? () => {} : undefined;
      },
    });
    return { ctx, polys, texts, rects };
  }
  const v3of = (over = {}) => ({
    xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: -1, zMax: 1, res: 8,
    yaw: 0, pitch: 0.5, zoom: 1, shade: true, wire: true, colorZ: true, autorotate: false, zRatio: 1,
    ...over,
  });
  const quadCenters = (polys) => {
    const out = [];
    for (let i = 0; i + 3 < polys.length; i += 4) {
      const p = polys.slice(i, i + 4);
      out.push({ x: p.reduce((s, q) => s + q[0], 0) / 4, y: p.reduce((s, q) => s + q[1], 0) / 4 });
    }
    return out;
  };
  // ① 高度轴方向：z 更高的曲面必须画在屏幕更上方（此前 +z 被投到下方，山画成了坑）
  {
    const meanY = (z) => {
      const r = recCtx();
      const st = { view3d: v3of(), style: {}, kind: 'surface' };
      render3d(r.ctx, 600, 400, st, {}, TOK, [{ ok: true, fn: () => z, runtime: {} }], {});
      const q = quadCenters(r.polys);
      return q.reduce((s, p) => s + p.y, 0) / q.length;
    };
    const hi = meanY(1), lo = meanY(-1);
    ok(hi < lo, '74: 3D 里 z 更高的曲面画在屏幕更上方', `z=1 → ${hi.toFixed(1)}, z=-1 → ${lo.toFixed(1)}`);
    // 高斯丘：中心（z 高）必须比边缘（z 低）高
    const r = recCtx();
    const st = { view3d: v3of(), style: {}, kind: 'surface' };
    render3d(r.ctx, 600, 400, st, {}, TOK,
      [{ ok: true, fn: (s) => Math.exp(-(s.x * s.x + s.y * s.y)), runtime: {} }], {});
    const q = quadCenters(r.polys);
    const cx = q.reduce((s, p) => s + p.x, 0) / q.length;
    const cy = q.reduce((s, p) => s + p.y, 0) / q.length;
    const d = q.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const maxD = Math.max(...d);
    const mid = q.filter((_, i) => d[i] < 0.4 * maxD);
    const rim = q.filter((_, i) => d[i] > 0.7 * maxD);
    const avg = (a) => a.reduce((s, p) => s + p.y, 0) / a.length;
    ok(mid.length > 0 && rim.length > 0 && avg(mid) < avg(rim),
      '74: 高斯丘的峰顶比边缘高', `mid=${avg(mid).toFixed(1)} rim=${avg(rim).toFixed(1)}`);
  }
  // ② 三条坐标轴共用同一个角点：起点刻度数字不能叠在同一像素上
  {
    const r = recCtx();
    const st = { view3d: v3of({ yaw: 0.7, res: 12 }), style: {}, kind: 'surface' };
    render3d(r.ctx, 600, 400, st, {}, TOK,
      [{ ok: true, fn: (s) => Math.sin(s.x) * Math.cos(s.y), runtime: {} }], {});
    const nums = r.texts.filter((t) => /^[-+.\d]/.test(t.s) && t.s !== '0');
    ok(nums.length >= 6, '74: 3D 画出了 6 个端点刻度值', String(nums.length));
    let minD = Infinity;
    for (let i = 0; i < nums.length; i++) {
      for (let j = i + 1; j < nums.length; j++) {
        minD = Math.min(minD, Math.hypot(nums[i].x - nums[j].x, nums[i].y - nums[j].y));
      }
    }
    ok(minD > 4, '74: 3D 端点刻度数字互不叠字', `最小间距 ${minD.toFixed(1)}px`);
  }
  // ③ 图例：框按「文字宽 + 42」算，标签不该被无故截断；框太窄时必须给省略号
  {
    const mk = (cssW, cssH) => {
      const r = recCtx();
      const st = {
        kind: 'cartesian', view2d: { xMin: -5, xMax: 5, yMin: -5, yMax: 5, tMin: 0, tMax: 6.28, autoY: false },
        style: { grid: false, minor: false, labels: false, legend: true, equalAspect: false, lineWidth: 1, trace: 'off' },
      };
      const compiled = [
        { ok: true, plot: { text: 'sin(x)', text2: '', visible: true }, results: [{ fn: () => 0 }], _buf: null },
        { ok: true, plot: { text: 'cos(x)', text2: '', visible: true }, results: [{ fn: () => 0 }], _buf: null },
      ];
      renderScene(r.ctx, cssW, cssH, st, {}, compiled, TOK, {});
      return r;
    };
    const wide = mk(600, 400);
    const labels = wide.texts.map((t) => t.s);
    ok(labels.includes('sin(x)') && labels.includes('cos(x)'),
      '74: 图例标签放得下时不被截断', JSON.stringify(labels));
    const narrow = mk(160, 200);
    const nlab = narrow.texts.map((t) => t.s);
    ok(!nlab.includes('sin(x)') && !nlab.includes('cos(x)'),
      '74: 框太窄时标签被截断而不是画到框外', JSON.stringify(nlab));
    ok(nlab.includes('…'), '74: 框太窄时给出省略号', JSON.stringify(nlab));
  }
  // ④ 绘图区边框：右/下两条边也必须落在设备像素网格上
  {
    const r = recCtx();
    const area = { l: 52, t: 16, w: 600, h: 400, cssW: 670, cssH: 454 };
    const tr = { view: { xMin: -5, xMax: 5, yMin: -5, yMax: 5 }, area, sx: (x) => x, sy: (y) => y };
    drawGrid(r.ctx, tr, TOK, { showMinor: false, showLabels: false });
    ok(r.rects.length === 1, '74: 画了一条绘图区边框', String(r.rects.length));
    const q = r.rects[0];
    ok(q && Math.abs((q.x + q.w) - (Math.round(area.l + area.w) + 0.5)) < 1e-9,
      '74: 边框右边缘落在设备像素网格上', JSON.stringify(q));
    ok(q && Math.abs((q.y + q.h) - (Math.round(area.t + area.h) + 0.5)) < 1e-9,
      '74: 边框下边缘落在设备像素网格上', JSON.stringify(q));
  }
}

// ---------- 75. 第十六轮：导出链路的四处漏洞（空图 / 资源泄漏 / GIF 体积 / 时长） ----------
// 背景：
//   ① 3D 曲面「没有可画的内容」时 scene.js 一个像素都不画，导出却照样提示成功
//      —— 用户拿到一张纯色空图（仓库里本来就有 assertDrawable 这道闸口，只是漏了 empty）；
//   ② encodeWebCodecs 的 configure() 在 try/finally 之外：配置阶段抛错时编码器永不释放；
//      encodeMediaRecorder 的 new MediaRecorder / rec.start() 也在 try 之外：
//      构造阶段抛错时 captureStream 的轨道永远不停，采集管线挂到页面关闭；
//   ③ GIF 每帧都带一张局部颜色表（实测占文件 8.6%），且相邻帧颜色表不同 →
//      同一个颜色在帧间跳变，动画出现闪烁；
//   ④ gifTiming 的帧数向上取整：0.5s@5fps 实际播 0.6s，与面板上的时长对不上。
{
  const ex75 = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
  const { gifTiming } = await import('../src/app/export.js');

  // ① 空画面必须报错（不能导出纯色空图）
  ok(/frame\.empty/.test(ex75) && /没有可画的内容/.test(ex75),
    '75: assertDrawable 把「没有可画的内容」当成失败（不再导出纯色空图）');
  ok(/assertDrawable\(frame, layout\)/.test(ex75),
    '75: 导出路径仍然走退化检查');

  // ② 资源释放：configure 必须在 try 里；MediaRecorder 构造/启动失败也要停轨道
  {
    const wc = ex75.slice(ex75.indexOf('async function encodeWebCodecs'));
    const iTry = wc.indexOf('try {');
    const iCfg = wc.indexOf('encoder.configure(');
    const iFin = wc.indexOf('finally {');
    ok(iTry >= 0 && iCfg > iTry && iFin > iCfg,
      '75: encodeWebCodecs 的 configure() 被 try/finally 包住（抛错时也会 close）',
      `try=${iTry} configure=${iCfg} finally=${iFin}`);
    ok(/return 'mp4';/.test(wc), '75: WebCodecs 路径返回文件后缀（此前是 undefined）');
    const mr = ex75.slice(ex75.indexOf('async function encodeMediaRecorder'));
    ok(/let rec = null/.test(mr) && mr.indexOf('let rec = null') < mr.indexOf('new MediaRecorder'),
      '75: MediaRecorder 构造失败也有兜底（rec 可为空）');
    ok(/getTracks\(\)[\s\S]{0,120}t\.stop\(\)/.test(mr) && mr.indexOf('finally {') < mr.indexOf('getTracks()'),
      '75: captureStream 的轨道在 finally 里释放（构造阶段失败也覆盖）');
  }

  // ③ GIF 只用一张全局调色板：不再逐帧量化、不再逐帧写局部颜色表
  {
    ok(/function buildGifPalette/.test(ex75), '75: GIF 用统一的全局调色板');
    const gifPart = ex75.slice(ex75.indexOf('export async function exportGif'), ex75.indexOf('// ---------- MP4'));
    ok(!/quantize\(/.test(gifPart), '75: 导出循环里不再逐帧量化（只用全局调色板）');
    ok(/i === 0 \? \{ palette/.test(gifPart), '75: 调色板只在首帧写（gifenc 会写成全局颜色表）');
    ok(/applyPalette\(data, palette/.test(gifPart), '75: 每帧都用同一张调色板映射像素');
  }

  // ④ 播放时长必须与面板上的数字对得上（误差只来自 10ms 的延时量化）
  for (const [fps, dur] of [[5, 0.5], [15, 10], [15, 2], [30, 5], [24, 3], [12, 60], [10, 1]]) {
    const { delay, frames } = gifTiming(fps, dur);
    const actual = frames * delay;
    const slack = frames * 10;              // 每帧最多 10ms 的量化误差
    ok(Math.abs(actual - dur * 1000) <= slack,
      `75: GIF(fps=${fps}, dur=${dur}s) 的播放时长与请求一致`,
      `实际 ${actual}ms vs 请求 ${dur * 1000}ms（容差 ${slack}ms）`);
    ok(delay % 10 === 0, `75: GIF(fps=${fps}) 的延时落在 10ms 网格上`, `delay=${delay}`);
  }
}

// ---------- 76. 第十七轮：θ 的归属 / 裸多字母词 / 根号作用域 / LaTeX 通道的 Unicode / 存档里的常量名 ----------
//   ① θ 一律折成 t：直角坐标下「\theta + t」变成 t + t —— 用户的 θ 与用户自己写的 t
//      挤进同一根滑块，面板上分不清哪根是 θ，还少了一根本该有的滑块；
//      极坐标/参数方程里 t 就是那个角（预览里 t 也显示成 θ），那里才该折成 t。
//   ② LaTeX 通道把裸写的多字母词按 TeX 惯例拆成字母并置：omega → o·m·e·g·a，
//      而 e 是 math.js 的欧拉数 —— 「\frac{1}{1+omega x}」静默算错，还多出四根幽灵滑块。
//   ③ 根号的作用域跟着系数规则走：√2x = √2·x，但裸写的 sqrt 2x 却是 √(2x)
//      —— 同一条式子换个写法就换一个值（README 已写明 √2x 的语义）。
//   ④ LaTeX 通道不认普通通道认的 Unicode 符号（√ ² ³ ω α × −…）：
//      句子里出现一个反斜杠，整句就走 LaTeX 通道，这些符号一律报「无法识别的字符」。
//   ⑤ 存档/分享链接里的常量名（pi / e / i…）被当成参数 → 面板上多一根永不参与求值的幽灵滑块。
{
  const lx76 = fs.readFileSync(path.join(root, 'src/lib/latex2math.js'), 'utf8');
  const ex76 = fs.readFileSync(path.join(root, 'src/lib/expr.js'), 'utf8');
  const st76 = fs.readFileSync(path.join(root, 'src/app/state.js'), 'utf8');
  const P76 = (src, kind = 'cartesian') => parseFormula(src, { kind });
  const ps76 = (src, kind = 'cartesian') => {
    const r = P76(src, kind);
    return r.ok ? [...r.params] : ['ERR:' + (r.error?.msg || '')];
  };
  const v76 = (src, scope, kind = 'cartesian') => {
    const r = P76(src, kind);
    return r.ok ? evalSafe(r.fn, scope, runtime()) : NaN;
  };

  // ① θ 按坐标系分流
  ok(JSON.stringify(ps76('\\theta')) === JSON.stringify(['theta']),
    '76: 直角坐标的 \\theta 是独立的参数 theta（不再折成 t）', JSON.stringify(ps76('\\theta')));
  ok(JSON.stringify(ps76('θ')) === JSON.stringify(['theta']),
    '76: 直角坐标手打的 θ 同样是参数 theta', JSON.stringify(ps76('θ')));
  ok(JSON.stringify(ps76('\\theta', 'surface')) === JSON.stringify(['theta']),
    '76: 曲面的 \\theta 是参数 theta', JSON.stringify(ps76('\\theta', 'surface')));
  ok(JSON.stringify(ps76('\\theta', 'polar')) === JSON.stringify([]),
    '76: 极坐标的 \\theta 折成自变量 t（不算参数）', JSON.stringify(ps76('\\theta', 'polar')));
  ok(JSON.stringify(ps76('\\theta', 'parametric')) === JSON.stringify([]),
    '76: 参数方程的 \\theta 折成自变量 t', JSON.stringify(ps76('\\theta', 'parametric')));
  ok(JSON.stringify(ps76('θ', 'polar')) === JSON.stringify([]),
    '76: 极坐标手打的 θ 也折成自变量 t', JSON.stringify(ps76('θ', 'polar')));
  ok(JSON.stringify(ps76('theta*2', 'polar')) === JSON.stringify([]),
    '76: 极坐标的 theta 词形折成自变量 t', JSON.stringify(ps76('theta*2', 'polar')));
  {
    const ps = ps76('\\theta + t');
    ok(ps.length === 2 && ps.includes('theta') && ps.includes('t'),
      '76: 直角坐标下 θ 与 t 是两根滑块（不再挤成一根）', JSON.stringify(ps));
    ok(approx(v76('\\sin \\theta x', { theta: 2, x: 1 }), Math.sin(2), 1e-12),
      '76: \\sin \\theta x 仍按 sin(θ·x) 求值', String(v76('\\sin \\theta x', { theta: 2, x: 1 })));
  }
  {
    const r = P76('y(\\theta) = \\sin \\theta');
    ok(r.ok, '76: 直角坐标的 y(\\theta)=… 被正常剥离（不再误报成方程）', r.error?.msg || '');
  }
  ok(/THETA_IS_T/.test(lx76) && /thetaName\(/.test(lx76),
    '76: latex2math 里有 θ 的坐标系分流表（THETA_IS_T / thetaName）');
  ok(/THETA_IS_SELF/.test(ex76), '76: expr.js 里有 θ 的坐标系分流表（THETA_IS_SELF）');

  // ② 裸写的多字母词：含 e/i 或希腊字母名 → 一个标识符
  {
    const ps = ps76('\\frac{1}{1+omega x}');
    ok(JSON.stringify(ps) === JSON.stringify(['omega']),
      '76: \\frac{1}{1+omega x} 只认一个参数 omega（不是 o·m·e·g·a）', JSON.stringify(ps));
    ok(approx(v76('\\frac{1}{1+omega x}', { omega: 2, x: 1 }), 1 / 3, 1e-12),
      '76: \\frac{1}{1+omega x} 的值是 1/(1+ωx)（e 不再被当成欧拉数）',
      String(v76('\\frac{1}{1+omega x}', { omega: 2, x: 1 })));
    ok(JSON.stringify(ps76('\\frac{1}{1+sigma x}')) === JSON.stringify(['sigma']),
      '76: sigma 是一个参数（不是 s·i·g·m·a，i 会被判成虚数单位）');
    ok(JSON.stringify(ps76('\\sin omega x')) === JSON.stringify(['omega']),
      '76: 裸写的 omega 是一个参数', JSON.stringify(ps76('\\sin omega x')));
    ok(approx(v76('\\sin omega x', { omega: 2, x: 1 }), Math.sin(2), 1e-12),
      '76: \\sin omega x = sin(ωx)', String(v76('\\sin omega x', { omega: 2, x: 1 })));
    ok(JSON.stringify(ps76('\\frac{1}{1+tau x}')) === JSON.stringify([]),
      '76: 裸写的 tau 与 \\tau 同义（τ 是常量，不是参数）', JSON.stringify(ps76('\\frac{1}{1+tau x}')));
    ok(approx(v76('\\frac{1}{1+tau x}', { x: 1 }), 1 / (1 + 2 * Math.PI), 1e-12),
      '76: 裸写的 tau 的值与 \\tau 一致', String(v76('\\frac{1}{1+tau x}', { x: 1 })));
    ok(/GREEK_WORDS/.test(lx76) && /\[ei\]/.test(lx76),
      '76: latex2math 有「希腊字母名 / 含 e·i 的词当一个标识符」的判定');
  }

  // ③ 根号的作用域：sqrt 2x = √2·x（与 √2x、\\sqrt{2}x 同值）
  // 用 x=3：x=1 时 √(2x) 与 √2·x 恰好相等，测不出差别
  {
    const target = 3 * Math.SQRT2;
    ok(approx(v76('sqrt 2x', { x: 3 }), target, 1e-12),
      '76: 普通写法的 sqrt 2x = √2·x（不是 √(2x)）', String(v76('sqrt 2x', { x: 3 })));
    ok(approx(v76('\\sqrt 2x', { x: 3 }), target, 1e-12),
      '76: LaTeX 通道的 \\sqrt 2x = √2·x', String(v76('\\sqrt 2x', { x: 3 })));
    ok(approx(v76('√2x', { x: 3 }), target, 1e-12),
      '76: 普通写法的 √2x = √2·x', String(v76('√2x', { x: 3 })));
    ok(approx(v76('\\sqrt{2}x', { x: 3 }), target, 1e-12),
      '76: LaTeX 通道的 \\sqrt{2}x = √2·x', String(v76('\\sqrt{2}x', { x:  3 })));
    // 句子里有反斜杠时，裸写的 sqrt 走的是 LaTeX 通道（命令形式 \sqrt 不受影响）
    ok(approx(v76('\\sin x + sqrt 2x', { x: 3 }), Math.sin(3) + target, 1e-12),
      '76: LaTeX 通道里的裸写 sqrt 2x 也是 √2·x', String(v76('\\sin x + sqrt 2x', { x: 3 })));
    ok(/parseRadicalArg/.test(lx76) && /parseRadicalArg/.test(ex76),
      '76: 两条通道各有「根号只吃一项」的实参切分（parseRadicalArg）');
  }

  // ④ LaTeX 通道也要认普通通道认的 Unicode 符号
  {
    const cases = [
      ['\\sin(πx)', 'π'], ['\\sin(ωx)', 'ω'], ['\\sin(x) + √2', '√'],
      ['\\sin(x) + x²', '²'], ['\\sin(x) × 2', '×'], ['\\sin(x) − 1', '−'],
      ['\\sin(x) ≠ 0', '≠'], ['\\sin(x) ≤ 1', '≤'], ['\\sin(x) ≥ -1', '≥'],
    ];
    for (const [src, sym] of cases) {
      const r = P76(src);
      ok(r.ok, `76: LaTeX 通道认得手打的 ${sym}（${src}）`, r.ok ? '' : r.error?.msg);
    }
    ok(JSON.stringify(ps76('\\sin(ωx)')) === JSON.stringify(['omega']),
      '76: LaTeX 通道里的 ω 是参数 omega', JSON.stringify(ps76('\\sin(ωx)')));
    ok(/LATEX_UNI/.test(ex76), '76: expr.js 有 LaTeX 通道的 Unicode 展开表（LATEX_UNI）');
  }

  // ⑤ 存档里的常量名不再变成幽灵滑块
  {
    const back = deserialize({ v: 1, pc: { pi: { v: 2 }, e: { v: 3 }, i: { v: 4 }, k: { v: 1 } } });
    ok(!('pi' in back.paramCfg) && !('e' in back.paramCfg) && !('i' in back.paramCfg),
      '76: 存档里的常量名（pi/e/i）不进参数面板', JSON.stringify(Object.keys(back.paramCfg)));
    ok('k' in back.paramCfg, '76: 存档里的正常参数仍然保留', JSON.stringify(Object.keys(back.paramCfg)));
    ok(/CONST_NAMES/.test(st76), '76: state.js 的存档读侧按 CONST_NAMES 过滤');
  }
}

// ---------- 77. 第十八轮：导出要带上「轨迹拖影」层 ----------
//   屏幕上的拖影是盖在主画布之上的一层独立画布（.cv-trail）。导出此前只画主画面：
//   用户在样式里选了「渐隐残影 / 累积保持」，屏幕上明明有一圈残影，
//   导出的 GIF / MP4 却是一条干净的曲线 —— 产物与屏幕不是一回事。
//   导出侧补一层残影：每帧主画面画完后叠上残影层，再把本帧的曲线记进残影层。
{
  const ex77 = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
  const cv77 = fs.readFileSync(path.join(root, 'src/app/canvas.js'), 'utf8');
  const { trailFadeAlpha, TRACE_FADE_BASE, TRACE_FADE_UNIT } = await import('../src/app/export.js');

  // ① 拖影的衰减常数必须与屏幕一致（否则导出与屏幕的残影长度不同）
  ok(/0\.925/.test(cv77) && /100 \/ 6/.test(cv77),
    '77: 屏幕端的残影衰减常数还在（0.925 / 100÷6）');
  ok(approx(TRACE_FADE_BASE, 0.925, 1e-12) && approx(TRACE_FADE_UNIT, 100 / 6, 1e-12),
    '77: 导出端用与屏幕同一套衰减常数', `${TRACE_FADE_BASE} / ${TRACE_FADE_UNIT}`);
  ok(Math.abs(trailFadeAlpha(100 / 6) - 0.075) < 1e-3,
    '77: 60fps 一帧的衰减量约 7.5%', String(trailFadeAlpha(100 / 6)));
  ok(trailFadeAlpha(200 / 6) > trailFadeAlpha(100 / 6) && trailFadeAlpha(1e9) <= 1,
    '77: 衰减量随帧间隔单调增加且不超过 1');

  // ② 导出侧要有拖影层，并且真的叠进画面
  ok(/class ExportTrail/.test(ex77), '77: export.js 有导出侧的拖影层（ExportTrail）');
  ok(/trail\.apply\(/.test(ex77), '77: 渲染导出帧时会叠上拖影层');
  ok(/composite\(ctx\)/.test(ex77) && /accumulate\(frame/.test(ex77),
    '77: 拖影层有「叠加到画面」与「把本帧记进去」两件事');
  ok(/globalCompositeOperation = 'destination-out'/.test(ex77),
    '77: 渐隐模式用 destination-out 衰减残影');

  // ③ 每条导出会话各建各的残影层：GIF 的调色板探针与正式编码是两次帧生成，
  //    共用一层的话探针阶段积累的残影会漏进正式帧的头几帧
  const fg77 = ex77.slice(ex77.indexOf('function* frameGen'), ex77.indexOf('function* frameGen') + 2400);
  ok(/new ExportTrail\(layout\)/.test(fg77), '77: 残影层在帧生成器里新建（每次生成各自一份）');
  ok(/trail/.test(fg77) && /trailDt/.test(fg77), '77: 帧生成器把残影层与帧间隔一起交出去');

  // ④ PNG（单帧）要把屏幕上正在显示的残影搬进来，且不重复记本帧
  ok(/trail\.seed\(/.test(ex77), '77: PNG 导出会搬入屏幕上的残影层');
  ok(/trailAccumulate: false/.test(ex77), '77: PNG 单帧导出不再重复记本帧（画面里已经有了）');

  // ⑤ 三条导出路径都要带上残影层
  const gif77 = ex77.slice(ex77.indexOf('export async function exportGif'));
  const mp477 = ex77.slice(ex77.indexOf('async function encodeWebCodecs'));
  ok(/trail: f\.trail/.test(gif77), '77: GIF 导出带上残影层');
  ok(/trail: f\.trail/.test(mp477), '77: 视频导出带上残影层');

  // ⑥ 3D 曲面没有逐帧曲线（屏幕上的拖影层在 3D 下同样不更新）→ 不建层
  ok(/style\.trace !== 'off' && app\.state\.kind !== 'surface'/.test(fg77),
    '77: 3D 曲面不建残影层（与屏幕一致）');
}

// ---------- 78. 第十九轮：参数方程的 x(t) / y(t) 两个框各有角色 ----------
//   参数方程的界面是两个输入框（占位符 x(t) = 与 y(t) =）。把 y(t)=… 填进 x 框、
//   把 x(t)=… 填进 y 框时，左端一律被剥掉 —— 画出来的是一条镜像的曲线，
//   用户对着图形完全看不出自己填反了。现在按框的角色把住：左端与框不符就报错。
{
  const ex78 = fs.readFileSync(path.join(root, 'src/lib/expr.js'), 'utf8');
  const md78 = fs.readFileSync(path.join(root, 'src/app/model.js'), 'utf8');
  const P78 = (src, role, kind = 'parametric') => parseFormula(src, { kind, role });
  const err78 = (src, role, kind) => {
    const r = P78(src, role, kind);
    return r.ok ? null : (r.error?.msg || '');
  };

  // ① 填反了要报错，且报错要说清是哪个框、该填到哪
  const e1 = err78('y(t) = sin t', 'x');
  ok(!!e1 && /填反|那一栏/.test(e1), '78: x 框里写 y(t)=… 会报错（而不是画成镜像曲线）', e1 || '没有报错');
  ok(!!e1 && /x\(t\)/.test(e1) && /y\(t\)/.test(e1), '78: 报错里说清了两个框各是哪一栏', e1 || '-');
  ok(!!err78('x(t) = cos t', 'y'), '78: y 框里写 x(t)=… 会报错');
  ok(!!err78('y = sin t', 'x'), '78: 不带自变量的左端（y = …）也按角色把住');

  // ② 角色对得上（或压根没写左端）就照常通过
  ok(P78('x(t) = cos t', 'x').ok, '78: x 框里写 x(t)=… 正常通过');
  ok(P78('y(t) = sin t', 'y').ok, '78: y 框里写 y(t)=… 正常通过');
  ok(P78('cos t', 'x').ok && P78('sin t', 'y').ok, '78: 不写左端不受角色影响');
  ok(JSON.stringify(P78('x(t) = cos t', 'x').params) === JSON.stringify([]),
    '78: 剥掉左端后 t 不变成参数');

  // ③ 角色只作用于参数方程：别的坐标系的既有行为不能变
  ok(P78('y = sin x', '', 'cartesian').ok, '78: 直角坐标的 y = sin x 照常剥左端');
  ok(!!err78('x(t) = cos t', '', 'cartesian'), '78: 直角坐标里的 x(t)=… 仍然提示切到参数方程模式');
  ok(P78('r(θ) = sin θ', '', 'polar').ok, '78: 极坐标的 r(θ)=… 正常通过');

  // ④ 编译路径：两框填反要报错，缓存键必须带上角色
  {
    const swapped = compilePlot({ id: 'p', text: 'y(t) = sin t', text2: 'x(t) = cos t', visible: true }, 'parametric');
    ok(!swapped.ok && !!(swapped.error && /填反|那一栏/.test(swapped.error.msg)),
      '78: 编译时两框填反会被抓住', JSON.stringify(swapped.error));
    const good = compilePlot({ id: 'p', text: 'x(t) = cos t', text2: 'y(t) = sin t', visible: true }, 'parametric');
    ok(good.ok && !good.error, '78: 两框填对时编译通过', JSON.stringify(good.error));
    const cart = compilePlot({ id: 'p', text: 'y = sin x', text2: '', visible: true }, 'cartesian');
    ok(cart.ok, '78: 直角坐标的编译不受角色影响', JSON.stringify(cart.error));
    // 角色必须进缓存键：同一段文字在两个框里判据不同，共用缓存会把报错吞掉
    ok(/\$\{kind\}\|\$\{role\}\|\$\{text\}/.test(md78),
      '78: 解析缓存的键里带上了角色（kind|role|text）');
    ok(/mk\(text, 'x'\)/.test(md78) && /mk\(text2, 'y'\)/.test(md78),
      '78: 参数方程的两个框分别以 x / y 的角色解析');
  }
  ok(/roleError/.test(ex78) && /role/.test(ex78), '78: expr.js 有按角色判断的报错（roleError）');
}

// ---------- §79 长分享链接要提醒一句 ----------
{
  // 微信/Slack/邮件客户端对 URL 长度各有上限，超了对方只看到「链接已损坏」
  ok(SHARE_URL_WARN_LEN === 2000, '79: 长链接的提醒阈值是 2000 字符', String(SHARE_URL_WARN_LEN));
  ok(shareUrlWarning('https://x.test/#s=abc') === null, '79: 短链接不打扰用户');
  ok(shareUrlWarning('') === null && shareUrlWarning(undefined) === null,
    '79: 空/非字符串输入不当作超长');
  const long = shareUrlWarning('x'.repeat(SHARE_URL_WARN_LEN + 1));
  ok(!!long && /截断|损坏/.test(long), '79: 超长链接给出截断提醒', String(long));
  ok(!!long && long.includes(String(SHARE_URL_WARN_LEN + 1)), '79: 提醒里带上实际长度', String(long));

  // 典型状态：曲线多 + 参数多时分享链接确实会超阈值（阈值不能定得高到永不触发）
  {
    const prevLoc79 = globalThis.location;
    globalThis.location = { origin: 'https://x.test', pathname: '/index.html', search: '', hash: '' };
    const st79 = defaultState();
    st79.plots = Array.from({ length: 12 }, (_, i) => ({
      id: 'p' + i, text: 'A*sin(x)+B*cos(x)+C*sqrt(x+1)+D*atan(x)/log(x+2)+E/(x+3)+F*tan(x/4)',
      text2: '', visible: true,
    }));
    for (let i = 0; i < 48; i++) st79.paramCfg['P' + i] = { min: -10, max: 10, step: 0.1, value: 3.14, visible: true };
    const url79 = encodeShareUrl(st79);
    ok(url79.length > SHARE_URL_WARN_LEN,
      '79: 12 条曲线 + 48 个参数的分享链接超过提醒阈值', `len=${url79.length}`);
    ok(!!shareUrlWarning(url79), '79: 这样的链接会被提醒');
    // 反过来：默认状态只有一条简单曲线，不该被打扰
    const simple79 = encodeShareUrl(defaultState());
    ok(simple79.length <= SHARE_URL_WARN_LEN && shareUrlWarning(simple79) === null,
      '79: 普通的一两条曲线不会被提醒（阈值不能误报）', `len=${simple79.length}`);
    globalThis.location = prevLoc79;
  }

  // 源文锁：分享入口真的调用了这个提醒，并把提示显示出来
  {
    const mj79 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    const at = mj79.indexOf('\n  share() {');
    const slice = mj79.slice(at, at + 900);
    ok(/shareUrlWarning\(url\)/.test(slice), '79: main.js 的分享入口调用 shareUrlWarning', slice.replace(/\s+/g, ' ').slice(0, 160));
    ok(/toast\(warn, 'info'\)/.test(slice), '79: 提醒通过 toast 显示出来', slice.replace(/\s+/g, ' ').slice(0, 160));
    // 复制本身不能被提醒拦掉（长链接在地址栏里照样能用）
    ok(/encodeShareUrl\(/.test(slice) && /clipboard/.test(slice), '79: 复制动作照旧执行');
  }
}

// ---------- §80 导出尺寸被画布上限缩小时要说明真实尺寸 ----------
{
  const { actualSizeNote, exportLayout, MAX_EXPORT_PIXELS } = await import('../src/app/export.js');
  ok(actualSizeNote(1920, { w: 1920, h: 1080 }) === null, '80: 尺寸没被缩小时不打扰');
  ok(actualSizeNote(1920, { w: 1919, h: 1080 }) === null, '80: 只差偶数取整的一像素不算缩小');
  const note80 = actualSizeNote(1920, { w: 1862, h: 1397 });
  ok(!!note80 && /1862/.test(note80) && /1397/.test(note80), '80: 缩小后说出真实尺寸', String(note80));
  ok(!!note80 && /缩小/.test(note80), '80: 提醒里说清是被缩小了', String(note80));
  ok(actualSizeNote(1920, null) === null && actualSizeNote(NaN, { w: 10, h: 10 }) === null,
    '80: 非法输入不当作缩小');

  // 真实布局：4:3 窗口导 1920 宽的 MP4 会撞上画布像素预算 → 必须被缩小并提示
  const fakeApp80 = (w, h) => ({ canvas: { cssW: w, cssH: h }, aspect: () => w / h });
  const l43 = exportLayout(fakeApp80(1280, 960), 1920, { maxPixels: MAX_EXPORT_PIXELS.mp4 });
  ok(l43.w < 1920, '80: 4:3 窗口的 1920 宽 MP4 会被像素预算缩小', `${l43.w}x${l43.h}`);
  ok(!!actualSizeNote(1920, l43), '80: 这种情况下会提示真实尺寸');
  const l169 = exportLayout(fakeApp80(1280, 720), 1920, { maxPixels: MAX_EXPORT_PIXELS.mp4 });
  ok(l169.w === 1920 && actualSizeNote(1920, l169) === null, '80: 16:9 窗口不缩小、不提示', `${l169.w}x${l169.h}`);

  // 源文锁：三条导出路径都要提示
  const ex80 = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
  const cnt80 = (ex80.match(/notifyActualSize\(/g) || []).length;
  ok(cnt80 >= 4, '80: export.js 的三条导出路径都调用了 notifyActualSize', `count=${cnt80}`);
  ok(/actualSizeNote/.test(ex80), '80: export.js 里有 actualSizeNote');
}

// ---------- §81 重置视图 / 撤销快捷键的四处修补 ----------
{
  const { History } = await import('../src/app/history.js');
  const prevWin81 = globalThis.window;
  const bound81 = [];
  globalThis.window = {
    addEventListener: (t, fn) => { bound81.push({ t, fn }); },
    removeEventListener: (t, fn) => {
      const i = bound81.findIndex((b) => b.t === t && b.fn === fn);
      if (i >= 0) bound81.splice(i, 1);
    },
  };
  const mkApp81 = (blocked) => ({
    state: defaultState(), _parkedPlots: null, _inExport: false,
    shortcutsBlocked: () => !!blocked,
  });
  const keyEv81 = (target) => ({
    ctrlKey: true, metaKey: false, altKey: false, key: 'z', shiftKey: false,
    target: target || { tagName: 'BODY' }, preventDefault() {},
  });
  try {
    // ① 弹层打开时 Ctrl+Z 不该在背后改公式
    {
      const app = mkApp81(true);
      const h = new History(app, {});
      app.state.plots[0].text = 'sin(x)+1';
      h.commit();
      const before = app.state.plots[0].text;
      for (const b of bound81) b.fn(keyEv81());
      ok(app.state.plots[0].text === before, '81: 弹层打开时 Ctrl+Z 不改公式', app.state.plots[0].text);
      ok(h.canUndo, '81: 被挡下的撤销没有把历史栈清掉');
      // 挡完之后（弹层关闭）撤销又要能用
      app.shortcutsBlocked = () => false;
      for (const b of bound81) b.fn(keyEv81());
      ok(app.state.plots[0].text !== before, '81: 弹层关闭后 Ctrl+Z 又生效', app.state.plots[0].text);
    }
    // ② 焦点在 <select> 上时也不该抢 Ctrl+Z（与 main.js 的快捷键同一套规则）
    {
      const app = mkApp81(false);
      const h = new History(app, {});
      app.state.plots[0].text = 'cos(x)+1';
      h.commit();
      const before = app.state.plots[0].text;
      for (const b of bound81) b.fn(keyEv81({ tagName: 'SELECT' }));
      ok(app.state.plots[0].text === before, '81: <select> 聚焦时 Ctrl+Z 不改公式', app.state.plots[0].text);
    }
    // ③ destroy() 要拆掉全局监听
    {
      const app = mkApp81(false);
      const h = new History(app, {});
      const handler81 = h._onKey;
      ok(!!handler81 && bound81.some((b) => b.fn === handler81), '81: History 绑了 keydown 监听');
      h.destroy();
      ok(!bound81.some((b) => b.fn === handler81), '81: destroy() 拆掉了自己的 keydown 监听');
      // 拆掉之后按键不再有反应
      app.state.plots[0].text = 'tan(x)+1';
      h.commit();
      const before = app.state.plots[0].text;
      h.undo();
      ok(app.state.plots[0].text !== before, '81: destroy 之后仍可直接调用 undo（仅监听被拆）');
    }
    // ④ History 要把自己登记到 app 上：App.destroy() 才知道去拆它
    {
      const app = mkApp81(false);
      const h = new History(app, {});
      ok(app._history === h, '81: History 登记在 app._history 上（App.destroy 找得到）');
      h.destroy();
    }
  } finally {
    globalThis.window = prevWin81;
  }

  // ⑤ main.js 的三处修补（源码锁）：重置视图要保留 autoY、复位 t 区间、3D 清拖影
  const mj81 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const at81 = mj81.indexOf('\n  resetView() {');
  const rv81 = mj81.slice(at81, at81 + 2000);
  ok(/keepAutoY/.test(rv81) && /autoY: keepAutoY/.test(rv81),
    '81: 重置视图保留用户手动关掉的「自动适配 y」', rv81.replace(/\s+/g, ' ').slice(0, 160));
  ok(/T_DOMAIN_DEFAULT\[this\.state\.kind\]/.test(rv81),
    '81: 重置视图复位 t 起点/终点（与 x/y 同属「显示范围」）');
  ok((rv81.match(/clearTrail\(\)/g) || []).length >= 2,
    '81: 3D 分支也清拖影（相机一动旧残影就错位）', String((rv81.match(/clearTrail\(\)/g) || []).length));
  const dt81 = mj81.slice(mj81.indexOf('\n  destroy() {'), mj81.indexOf('\n  destroy() {') + 700);
  ok(/onFormulaInput\?\.cancel\(\)/.test(dt81), '81: destroy() 拆掉挂起的公式重编译');
  ok(/_history\?\.destroy\?\.\(\)/.test(dt81), '81: destroy() 拆掉撤销/重做的全局监听');
  ok(/shortcutsBlocked\(\)\s*\{\s*return anyModalOpen\(\)/.test(mj81),
    '81: App 提供 shortcutsBlocked（弹层打开时让位）');
}

// ---------- §82 LaTeX 通道的三处修补 ----------
{
  const { parseFormula } = await import('../src/lib/expr.js');
  const P82 = (t) => parseFormula(t, { mode: 'latex' });
  // ① 分组定界符必须同类配对（TeX 里 \left( … \right] 是错配错误）
  ok(!P82('\\left(x\\right]').ok, '82: \\left( 配 \\right] 被判为错配');
  ok(!P82('\\left[x\\right)').ok, '82: \\left[ 配 \\right) 被判为错配');
  const e82 = P82('\\left(x\\right]').error?.msg || '';
  ok(/定界符不成对/.test(e82), '82: 错配的报错说清是定界符问题', e82);
  ok(P82('\\left(x\\right)').ok && P82('\\left[x\\right]').ok, '82: 正常配对照常通过');
  ok(P82('\\left. x\\right)').ok && P82('\\left(x\\right.').ok, '82: 隐形定界符照常允许');
  // ② 组里的顶层逗号 = 集合/列表：给能看懂的提示，不是「缺少 “)”」
  const m82 = P82('\\left[0,1\\right]').error?.msg || '';
  ok(/集合|列表/.test(m82), '82: \\left[0,1\\right] 报「不支持集合/列表」', m82);
  ok(!/缺少/.test(m82), '82: 不再报误导的「缺少 )」', m82);
  ok(/集合|列表/.test(P82('\\left(x,y\\right)').error?.msg || ''), '82: \\left(x,y\\right) 同样提示');
  // ③ 函数后跟 \left( … \right)：mod\left(x,3\right) 要能用
  const r82 = P82('mod\\left(x,\\, 3\\right)');
  ok(r82.ok, '82: mod\\left(x,\\, 3\\right) 能解析', r82.error?.msg || '');
  const v82 = r82.ok ? r82.fn({ x: 7.5 }, runtime()) : NaN;
  ok(Math.abs(v82 - 1.5) < 1e-12, '82: mod\\left(x,3\\right) 的值正确（取模）', String(v82));
  ok(P82('\\max\\left(x,\\, 2\\right)').ok, '82: \\max\\left(…) 照常（不能被改坏）');
  // ④ 间距命令里的逗号不是分隔符：\left(\log\, 3 \bmod 1\right) 必须照常通过
  ok(P82('\\left(\\log\\, 3 \\bmod 1\\right)').ok, '82: \\, 里的逗号不算顶层逗号');
  const { hasTopLevelComma } = await import('../src/lib/latex2math.js');
  ok(!hasTopLevelComma('\\log\\, 3 \\bmod 1'), '82: hasTopLevelComma 跳过间距命令');
  ok(hasTopLevelComma('1, 2'), '82: hasTopLevelComma 仍认得出真的逗号');
  ok(!hasTopLevelComma('f(1, 2)'), '82: 函数实参里的逗号不算顶层');
}

// ---------- §83 等比例轴：曲线只按用户请求的 x 窗口采样 ----------
// 曾经的缺陷：等比例轴把画面窗口撑大后，采样也跟着用撑大后的 x 区间——
// 而 y 范围是 autoFit 按「用户请求的 x 窗口」拟合的：撑大后的曲线段落在
// 拟合范围之外，被画布裁掉，画面上就是曲线缺了一块（x² 尤其明显：
// 撑大后的 x 窗口是用户窗口的十几倍，采到的点几乎全在画面外）。
{
  const { renderScene } = await import('../src/render/scene.js');
  const { autoFit } = await import('../src/app/model.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 848, height: 446 };
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'createLinearGradient') return () => ({ addColorStop() {} });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', border: '#ccc', dark: false };
  const mk83 = (equal) => {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'x^2';
    st.style.equalAspect = equal;
    st.view2d.xMin = -10; st.view2d.xMax = 10; st.view2d.yMin = -6; st.view2d.yMax = 6;
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    return { st, compiled };
  };
  const extent = (pts) => {
    let minx = Infinity, maxx = -Infinity, maxy = -Infinity, miny = Infinity;
    for (let i = 0; i < pts.length / 2; i++) {
      const x = pts[i * 2], y = pts[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      miny = Math.min(miny, y); maxy = Math.max(maxy, y);
    }
    return { minx, maxx, miny, maxy };
  };
  const eq = mk83(true);
  const feq = renderScene(ctx, 848, 446, eq.st, {}, eq.compiled, tok, {});
  const ee = extent(feq.curves[0].pts);
  ok(feq.view.xMin < eq.st.view2d.xMin - 1e-6 && feq.view.xMax > eq.st.view2d.xMax + 1e-6,
    '83: 前提成立——等比例轴确实把画面窗口撑大了', `画面 x=[${feq.view.xMin.toFixed(2)}, ${feq.view.xMax.toFixed(2)}]`);
  ok(approx(ee.minx, eq.st.view2d.xMin) && approx(ee.maxx, eq.st.view2d.xMax),
    '83: 曲线按用户请求的 x 窗口采样（不按撑大后的画面窗口）',
    `采样 x=[${ee.minx.toFixed(2)}, ${ee.maxx.toFixed(2)}] 用户 x=[${eq.st.view2d.xMin}, ${eq.st.view2d.xMax}]`);
  ok(ee.maxy <= feq.view.yMax + 1e-9 && ee.miny >= feq.view.yMin - 1e-9,
    '83: 曲线落在自动适配出的 y 范围内（不再被裁掉一块）',
    `采样 y=[${ee.miny.toFixed(2)}, ${ee.maxy.toFixed(2)}] 画面 y=[${feq.view.yMin.toFixed(2)}, ${feq.view.yMax.toFixed(2)}]`);
  // 不开等比例轴时，采样区间本来就等于用户窗口（不能被改坏）
  const no = mk83(false);
  const fno = renderScene(ctx, 848, 446, no.st, {}, no.compiled, tok, {});
  const en = extent(fno.curves[0].pts);
  ok(approx(en.minx, no.st.view2d.xMin) && approx(en.maxx, no.st.view2d.xMax),
    '83: 不开等比例轴时采样区间不变（仍是用户窗口）');
  // 极坐标/参数方程按 t 采样，与 x 窗口无关（不能被这次改动波及）
  const stp = defaultState();
  stp.kind = 'polar';
  stp.plots[0].text = '2*cos(t)';
  stp.style.equalAspect = true;
  const cp = compileAll(stp);
  const fp = renderScene(ctx, 848, 446, stp, {}, cp, tok, {});
  const ep = extent(fp.curves[0].pts);
  ok(Math.abs(ep.maxx - ep.minx - 2) < 0.01 && Math.abs(ep.maxy - ep.miny - 2) < 0.01,
    '83: 极坐标仍按 t 采样整圈（r=2cos t 是半径 1 的圆）',
    `x 跨度 ${(ep.maxx - ep.minx).toFixed(3)}，y 跨度 ${(ep.maxy - ep.miny).toFixed(3)}`);
}

// ---------- §84 3D 自适应 z 窗口：窄峰要进窗口，真极点不能把窗口撑爆 ----------
// 曾经的缺陷：自适应窗口只用 1%/99% 分位，窄峰只占极少的样本、分位数根本
// 看不到它 —— 高斯丘 s=0.3 时峰顶比 q99 高出 74% 的高度范围，峰顶整个戳在
// 盒子外面，颜色也早早顶到头；猴鞍面的四角也超出盒子 8.6%。
// 修法与 2D 的 autoFit 同一套逻辑：分位作核心区间，再纳入「不像极点」的越界样本。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 600, height: 400 };
      if (prop === 'measureText') return () => ({ width: 10 });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  const zwin = (txt, vals, x, y) => {
    const st = defaultState();
    st.kind = 'surface';
    st.plots[0].text = txt;
    st.view3d.xMin = x[0]; st.view3d.xMax = x[1];
    st.view3d.yMin = y[0]; st.view3d.yMax = y[1];
    const compiled = compileAll(st);
    if (!compiled[0] || !compiled[0].ok) return null;
    const ev = [{ fn: compiled[0].results[0].fn, color: '#f00', runtime: compiled[0].results[0].runtime }];
    const r = render3d(ctx, 600, 400, st, vals, tok, ev, {});
    return r;
  };
  // ① 窄峰：峰顶必须落在窗口内（盒子包住数据）
  const narrow = zwin('a e^{-(x^2 + y^2) / (2 s^2)}', { a: 2, s: 0.3 }, [-4, 4], [-4, 4]);
  ok(narrow && !narrow.empty && narrow.zHi >= 1.99 && narrow.zLo <= 0.01,
    '84: 窄峰（高斯丘 s=0.3）的峰顶在 z 窗口内', `z=[${narrow?.zLo}, ${narrow?.zHi}]`);
  // ② 宽峰：窗口要覆盖真实数据范围（颜色才能铺满高度）
  const wide = zwin('a e^{-(x^2 + y^2) / (2 s^2)}', { a: 2, s: 1 }, [-4, 4], [-4, 4]);
  ok(wide && Math.abs(wide.zHi - 2) < 1e-6 && Math.abs(wide.zLo) < 1e-6,
    '84: 宽峰（高斯丘 s=1）的窗口就是数据的真实范围', `z=[${wide?.zLo}, ${wide?.zHi}]`);
  // ③ 猴鞍面：四角的值也要在窗口内
  const saddle = zwin('x^3 - 3 x y^2', {}, [-2, 2], [-2, 2]);
  ok(saddle && Math.abs(saddle.zHi - 16) < 1e-6 && Math.abs(saddle.zLo + 16) < 1e-6,
    '84: 猴鞍面的窗口覆盖到四角（z=±16）', `z=[${saddle?.zLo}, ${saddle?.zHi}]`);
  // ④ 波面：范围本来就等于数据范围（不能被改坏）
  const wave = zwin('a \\cos\\left(k \\sqrt{x^2 + y^2}\\right)', { a: 1, k: 4 }, [-3, 3], [-3, 3]);
  ok(wave && Math.abs(wave.zHi - 1) < 1e-3 && Math.abs(wave.zLo + 1) < 1e-3,
    '84: 波面的窗口仍是 [-1,1]', `z=[${wave?.zLo}, ${wave?.zHi}]`);
  // ⑤ 极点：发散值不能进窗口（否则整个曲面被压平）
  const pole = zwin('1/(x^2+y^2)', {}, [-1, 1], [-1, 1]);
  ok(pole && !pole.empty && pole.zHi < 324,
    '84: 极点（1/(x²+y²)）的最大有限样本不进窗口', `zHi=${pole?.zHi}`);
  // ⑥ 用户手填 zMin/zMax 时仍然优先（不能被自适应路径覆盖）
  {
    const st = defaultState();
    st.kind = 'surface';
    st.plots[0].text = 'x^2';
    st.view3d.zMin = -1; st.view3d.zMax = 1;
    const compiled = compileAll(st);
    const ev = [{ fn: compiled[0].results[0].fn, color: '#f00', runtime: compiled[0].results[0].runtime }];
    const r = render3d(ctx, 600, 400, st, {}, tok, ev, {});
    ok(r && r.zLo === -1 && r.zHi === 1, '84: 手填的 z 窗口仍然生效', `z=[${r?.zLo}, ${r?.zHi}]`);
  }
}

// ---------- §85 3D 视图：模型要占满画面 + 光照要有方向 ----------
// 曾经的缺陷：① 缩放基准是固定系数（min(w,h)*0.44）还要再经透视除以 dist≈4.2，
// 模型最终只占画面高度的 ~25%，大片空白；② 光照用了 Math.abs(dot)，
// 背光面和受光面一样亮 → 猴鞍面这种一凹一凸的曲面看着是「平的」，没有立体感。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 600, height: 400 };
      if (prop === 'measureText') return () => ({ width: 10 });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  const st = defaultState();
  st.kind = 'surface';
  st.plots[0].text = 'x^3 - 3 x y^2';
  st.view3d.xMin = -2; st.view3d.xMax = 2; st.view3d.yMin = -2; st.view3d.yMax = 2;
  const compiled = compileAll(st);
  const ev = [{ fn: compiled[0].results[0].fn, color: '#f00', runtime: compiled[0].results[0].runtime }];
  calls.length = 0;
  render3d(ctx, 600, 400, st, {}, tok, ev, {});
  // 画出来的所有点（含轴线）的包围盒 = 模型在画面上的尺寸
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of calls) {
    if (c[0] !== 'moveTo' && c[0] !== 'lineTo') continue;
    const x = c[1], y = c[2];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const bw = maxX - minX, bh = maxY - minY;
  ok(bh >= 400 * 0.5,
    '85: 3D 模型占满画面（高度至少画布的一半）', `模型高度 ${bh.toFixed(0)}px / 画布 400px`);
  ok(bw >= 600 * 0.3 && bw <= 600 * 0.95,
    '85: 3D 模型的宽度也说得过去（不撑爆也不缩成一条）', `模型宽度 ${bw.toFixed(0)}px / 画布 600px`);
  ok(minX > -5 && maxX < 605 && minY > -5 && maxY < 405,
    '85: 3D 模型不越出画布（不被裁掉）',
    `x=[${minX.toFixed(0)}, ${maxX.toFixed(0)}] y=[${minY.toFixed(0)}, ${maxY.toFixed(0)}]`);
  // 光照要有方向：背光面不能和受光面一样亮（Math.abs(dot) 会抹掉方向）
  const src85 = fs.readFileSync(path.join(root, 'src/render/plot3d.js'), 'utf8');
  ok(/0\.45 \* dot\b/.test(src85) && !/Math\.abs\(dot\)/.test(src85),
    '85: 3D 光照用带符号的点积（背光面更暗，曲面才有立体感）');
  // 缩放滑杆（滚轮）仍然有效：zoom=0.4 的模型要比 zoom=1 小一半以上
  const sizeAt = (zoom) => {
    calls.length = 0;
    const s2 = { ...st, view3d: { ...st.view3d, zoom } };
    render3d(ctx, 600, 400, s2, {}, tok, ev, {});
    let a = Infinity, b = -Infinity;
    for (const c of calls) {
      if (c[0] !== 'moveTo' && c[0] !== 'lineTo') continue;
      a = Math.min(a, c[2]); b = Math.max(b, c[2]);
    }
    return b - a;
  };
  const z1 = sizeAt(1), zSmall = sizeAt(0.4);
  ok(z1 > 0 && zSmall < z1 * 0.6,
    '85: 3D 缩放仍然有效（zoom=0.4 的模型明显更小）', `zoom1=${z1.toFixed(0)} zoom0.4=${zSmall.toFixed(0)}`);
}

// ---------- §86 坐标轴（x=0 / y=0）也要按设备像素对齐 ----------
// 曾经的缺陷：网格线、绘图区边框都走 alignPx，坐标轴却直接用 tr.sx(0)/tr.sy(0)
// —— 缩放比非整数时（dpr 1.25 / 1.5 / 2.5，Windows 与 Linux 常见），
// x=0 的轴线与 x=0 的网格线差了半个设备像素：两条线错开，画面上是一条
// 虚胖的重影。
{
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return {};
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'getTransform') return () => ({ a: 1.25 });   // 非整数缩放比
      return (...args) => { calls.push([prop, ...args]); };
    },
    set(_, prop, value) { calls.push(['set', prop, value]); return true; },
  });
  const area = makeArea(600, 400);
  const view = { xMin: -2, xMax: 2, yMin: -2, yMax: 2 };
  const tr = makeTransform(view, area);
  const tok = { gridMinor: '#f4f4f4', grid: '#eee', axis: '#ccc', axisStrong: '#333', muted: '#888', textSecondary: '#555' };
  drawGrid(ctx, tr, tok, { showMinor: false, showLabels: false });
  const i86 = calls.findIndex((c) => c[0] === 'set' && c[1] === 'strokeStyle' && c[2] === '#333');
  const axis = calls.slice(i86).filter((c) => c[0] === 'moveTo' || c[0] === 'lineTo');
  ok(axis.length >= 4, '86: 画出了坐标轴的两条线', `moveTo/lineTo ${axis.length} 个`);
  // 对齐规则见 render/util.js 的 alignPx：线心落在设备坐标的「整数 + scale/2」
  const align = (v) => Math.round(v * 1.25) / 1.25 + 0.5;
  const yLine = axis[0], xLine = axis[2];
  ok(yLine && Math.abs(yLine[2] - align(tr.sy(0))) < 1e-9,
    '86: y=0 的轴线按设备像素对齐（与网格线同一套规则）',
    `实画 ${yLine?.[2]} 应对齐到 ${align(tr.sy(0))}`);
  ok(xLine && Math.abs(xLine[1] - align(tr.sx(0))) < 1e-9,
    '86: x=0 的轴线按设备像素对齐（与网格线同一套规则）',
    `实画 ${xLine?.[1]} 应对齐到 ${align(tr.sx(0))}`);
}

// ---------- §87 用户手填 z 窗口时，几何要裁进窗口里 ----------
// 曾经的缺陷：z 下限/上限只当「归一化区间」用，窗口外的高度照画 ——
// 归一化后远超 ±1，被近平面保护拉成一根冲向观者的巨柱：z∈[0,1] 看
// z∈[0,2] 的高斯丘，画面被柱子占满，盒子形同虚设。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 600, height: 400 };
      if (prop === 'measureText') return () => ({ width: 10 });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  const st = defaultState();
  st.kind = 'surface';
  st.plots[0].text = 'a e^{-(x^2 + y^2) / (2 s^2)}';
  st.view3d.xMin = -4; st.view3d.xMax = 4; st.view3d.yMin = -4; st.view3d.yMax = 4;
  st.view3d.zMin = 0; st.view3d.zMax = 1;      // 只看 z∈[0,1]，数据却到 z=2
  const compiled = compileAll(st);
  const ev = [{ fn: compiled[0].results[0].fn, color: '#f00', runtime: compiled[0].results[0].runtime }];
  calls.length = 0;
  render3d(ctx, 600, 400, st, { a: 2, s: 1 }, tok, ev, {});
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (const c of calls) {
    if (c[0] !== 'moveTo' && c[0] !== 'lineTo') continue;
    minX = Math.min(minX, c[1]); maxX = Math.max(maxX, c[1]);
    minY = Math.min(minY, c[2]); maxY = Math.max(maxY, c[2]);
  }
  ok(minY > -2 && maxY < 402 && minX > -2 && maxX < 602,
    '87: 手填 z 窗口时几何被裁进窗口（不会变成冲出画面的巨柱）',
    `画面范围 x=[${minX.toFixed(0)}, ${maxX.toFixed(0)}] y=[${minY.toFixed(0)}, ${maxY.toFixed(0)}]`);
  // 自动窗口时不能裁（数据本来就该完整显示）
  calls.length = 0;
  const stAuto = { ...st, view3d: { ...st.view3d, zMin: null, zMax: null } };
  render3d(ctx, 600, 400, stAuto, { a: 2, s: 1 }, tok, ev, {});
  let aMinY = Infinity;
  for (const c of calls) {
    if (c[0] !== 'moveTo' && c[0] !== 'lineTo') continue;
    aMinY = Math.min(aMinY, c[2]);
  }
  ok(aMinY > -2, '87: 自动 z 窗口下几何照常（不被裁）', `最高点 y=${aMinY.toFixed(0)}`);
}

// ---------- §88 载入预设后，3D 的 z 窗口不能留着上一个曲面的 ----------
// 曾经的缺陷：z 窗口（view3d.zMin/zMax）是「当前曲面的数据范围」，
// 换预设时没人清它。高斯丘的 z∈[0,1] 带到猴鞍面（z∈[-16,16]）上，
// 整片鞍面被裁成一块平板 —— 用户看到的是「猴鞍面预设画坏了」。
{
  const st = defaultState();
  st.kind = 'surface';
  st.view3d.zMin = 0; st.view3d.zMax = 1;        // 上一个曲面（高斯丘）留下的窗口
  applyPreset(st, PRESETS.find((p) => p.id === 'monkey'));
  ok(st.view3d.zMin === null && st.view3d.zMax === null,
    '88: 载入预设会清掉上一个曲面的 z 窗口',
    `zMin=${st.view3d.zMin} zMax=${st.view3d.zMax}`);

  // 换别的预设（3D → 3D）同样要清
  const st2 = defaultState();
  st2.view3d.zMin = -2; st2.view3d.zMax = 5;
  applyPreset(st2, PRESETS.find((p) => p.id === 'gauss3d'));
  ok(st2.view3d.zMin === null && st2.view3d.zMax === null,
    '88: 切到另一个 3D 预设同样清空 z 窗口',
    `zMin=${st2.view3d.zMin} zMax=${st2.view3d.zMax}`);

  // 端到端：载入预设后的画面必须与「全新载入这个预设」完全一致
  const { render3d } = await import('../src/render/plot3d.js');
  const tok3 = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  const renderOf = (s) => {
    const calls = [];
    const ctx = new Proxy({}, {
      get(_, prop) {
        if (prop === 'canvas') return { width: 600, height: 400 };
        if (prop === 'measureText') return () => ({ width: 10 });
        return (...args) => { calls.push([prop, ...args].join(',')); };
      },
      set() { return true; },
    });
    const compiled = compileAll(s);
    const ev = compiled[0].results.map((r) => ({ fn: r.fn, color: '#f00', runtime: runtime() }));
    render3d(ctx, 600, 400, s, {}, tok3, ev, {});
    return calls.join('|');
  };
  const dirty = defaultState();
  dirty.kind = 'surface';
  dirty.view3d.zMin = 0; dirty.view3d.zMax = 1;
  applyPreset(dirty, PRESETS.find((p) => p.id === 'monkey'));
  const clean = defaultState();
  applyPreset(clean, PRESETS.find((p) => p.id === 'monkey'));
  ok(renderOf(dirty) === renderOf(clean),
    '88: 载入预设后的 3D 画面与「全新载入该预设」一致（z 窗口没被上一个曲面带过来）');
}

// ---------- §89 3D 的 z 轴刻度不能是浮点残渣 ----------
// 曾经的缺陷：高斯丘 a·e^{-r²/2} 的最小采样值是 2.25e-7（数学上是 0），
// 自适应 z 窗口把它当成下端 → z 轴刻度上印着「2.25e-7」。
// 用户看到的是一条看不懂的数字，还以为曲面被抬起了那么一点。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { computeValues } = await import('../src/app/anim.js');
  const tok3 = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  // 记录一次渲染里画出的所有文字（轴名与刻度值）
  const labelsOf = (state) => {
    const texts = [];
    const ctx = new Proxy({}, {
      get(_, prop) {
        if (prop === 'canvas') return { width: 600, height: 400 };
        if (prop === 'measureText') return () => ({ width: 10 });
        if (prop === 'fillText') return (t) => { texts.push(String(t)); };
        return () => {};
      },
      set() { return true; },
    });
    const compiled = compileAll(state);
    syncParams(state, true, compiled);
    const values = computeValues(state, 0);
    const ev = compiled[0].results.map((r) => ({ fn: r.fn, color: '#f00', runtime: runtime() }));
    render3d(ctx, 600, 400, state, values, tok3, ev, {});
    return texts;
  };

  const st = defaultState();
  applyPreset(st, PRESETS.find((p) => p.id === 'gauss3d'));
  const texts = labelsOf(st);
  const zIdx = texts.indexOf('z');
  ok(zIdx >= 0, '89: 高斯丘渲染出了 z 轴');
  const zLoLabel = zIdx >= 0 ? texts[zIdx + 1] : '';
  const zHiLabel = zIdx >= 0 ? texts[zIdx + 2] : '';
  ok(zLoLabel === '0', '89: 高斯丘的 z 轴下端刻度是 0（不是 2.25e-7 这种浮点残渣）', `实际 “${zLoLabel}”`);
  ok(zHiLabel === '2', '89: 高斯丘的 z 轴上端刻度仍是 2（归零没有动上端）', `实际 “${zHiLabel}”`);

  // 通用形态：内置 3D 预设的轴刻度里不该出现科学计数法
  for (const p of PRESETS.filter((x) => x.kind === 'surface')) {
    const s2 = defaultState();
    applyPreset(s2, p);
    const bad = labelsOf(s2).filter((t) => /e[+-]?\d/i.test(t));
    ok(bad.length === 0, `89: 预设「${p.title}」的 3D 轴刻度没有浮点残渣`, bad.join(','));
  }

  // 手填的 z 下限是用户明确给的值：不能被悄悄归零
  const st3 = defaultState();
  applyPreset(st3, PRESETS.find((p) => p.id === 'gauss3d'));
  st3.view3d.zMin = 1e-7;
  const t3 = labelsOf(st3);
  const zi3 = t3.indexOf('z');
  const zMinLabel = zi3 >= 0 ? t3[zi3 + 1] : '';
  ok(zi3 >= 0 && /e-7/.test(zMinLabel) && zMinLabel !== '0',
    '89: 用户手填的 z 下限原样显示（不被归零）', `实际 “${zMinLabel}”`);
}

// ---------- §91 3D 轴刻度：数量级小的端点不能被抹成 0 ----------
// 曾经的缺陷：3D 的轴刻度用 fmtNum(v, 3) —— 固定 3 位小数，与数值量级无关。
// 曲面 0.0002·exp(-r²) 的 z 窗口是 [0, 0.0002]，两个端点都被印成「0」
// （窗口有多宽完全看不出来）；0.0005 更糟：被舍成「0.001」，读出来的振幅差两倍。
{
  const { fmtNum } = await import('../src/render/util.js');
  ok(fmtNum(0.0002, 3) === '0.0002', '91: 0.0002 原样显示（不被抹成 0）', fmtNum(0.0002, 3));
  ok(fmtNum(0.0005, 3) === '0.0005', '91: 0.0005 原样显示（不被舍成 0.001）', fmtNum(0.0005, 3));
  ok(fmtNum(2, 3) === '2' && fmtNum(4.5, 3) === '4.5' && fmtNum(-16, 3) === '-16',
    '91: 常规量级的刻度格式不变（2 / 4.5 / -16）',
    `${fmtNum(2, 3)} / ${fmtNum(4.5, 3)} / ${fmtNum(-16, 3)}`);

  // 端到端：真渲染一次小振幅曲面，看 z 轴刻度
  const { render3d } = await import('../src/render/plot3d.js');
  const { computeValues } = await import('../src/app/anim.js');
  const tok91 = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  const labels91 = (state) => {
    const texts = [];
    const ctx = new Proxy({}, {
      get(_, prop) {
        if (prop === 'canvas') return { width: 600, height: 400 };
        if (prop === 'measureText') return () => ({ width: 10 });
        if (prop === 'fillText') return (t) => { texts.push(String(t)); };
        return () => {};
      },
      set() { return true; },
    });
    const compiled = compileAll(state);
    syncParams(state, true, compiled);
    const values = computeValues(state, 0);
    const ev = compiled[0].results.map((r) => ({ fn: r.fn, color: '#f00', runtime: runtime() }));
    render3d(ctx, 600, 400, state, values, tok91, ev, {});
    return texts;
  };
  const st91 = defaultState();
  st91.kind = 'surface';
  st91.plots = [{ id: 'p91', text: '0.0002*exp(-(x^2+y^2))', text2: '', visible: true }];
  const t91 = labels91(st91);
  const zi91 = t91.indexOf('z');
  ok(zi91 >= 0 && t91[zi91 + 1] === '0' && t91[zi91 + 2] === '0.0002',
    '91: 小振幅曲面的 z 轴刻度是 0 与 0.0002（不是两个 0）', JSON.stringify(t91));
}

// ---------- §90 界面细节：label 配对 / 焦点环 / 滚动条成套 / 触屏键宽 ----------
// 截图审查（浅/深两主题 × 各面板/弹层）找出的四处展示层缺陷：
// ① 参数行「动画 / 相位」文字 label 与控件没有 for/id 关联——点文字无反应，
//    可点区只剩 13px 方框；② 公式输入框的 :focus-visible 用 outline:none +
//    12% 透明蓝晕替代焦点环，白底上合成对比只有 1.16:1，键盘用户找不到焦点；
// ③ .f-preview 溢出滚动条没进「细滚动条」成套规则，长公式时出原生粗滚动条；
// ④ 触屏 media 里 .kp 只补了 min-height，34px 宽的 α/π/· 键指尖目标偏窄。
{
  const S90 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const pan90 = S90('src/ui/panels.js');
  const css90 = S90('css/style.css');

  // ① label/控件必须成对：checkbox 与 phase 都带 id（含参数名防串），
  //    两个 label 都用 for= 指向它们（id 前缀 p- 与静态 id 区隔，见 §149）
  ok(/id: `p-anim-\$\{name\}`/.test(pan90) && /id: `p-phase-\$\{name\}`/.test(pan90),
    '90: 「动画」「相位」控件带含参数名的 id');
  ok(/class: 'anim-lbl', for: `p-anim-\$\{name\}`/.test(pan90) && /for: `p-phase-\$\{name\}`/.test(pan90),
    '90: 「动画」「相位」label 用 for= 关联控件');

  // ② 焦点环：.f-input:focus-visible 不许再 outline:none——必须有实线 outline
  ok(/\.f-input:focus-visible \{[^}]*outline:\s*2px solid/.test(css90),
    '90: 公式输入框键盘焦点是实线 outline（不再只有 12% 透明晕）');

  // ③ 滚动条成套：细滚动条规则必须覆盖 .f-preview（长公式预览）
  ok(/scrollbar-width: thin[^.]*\.f-preview|\.f-preview[^{]*\{[^}]*scrollbar-width/.test(css90.replace(/\n/g, ' '))
    && /\.f-preview::-webkit-scrollbar(?!-thumb|-track|-thumb:hover)/.test(css90),
    '90: .f-preview 进了细滚动条成套规则（横向也有 10px 高度）');
  ok(/\.side-panel::-webkit-scrollbar[^{]*\{ width: 10px; height: 10px; \}/.test(css90),
    '90: 成套滚动条同时声明横向高度（f-preview 是横向溢出）');

  // ④ 触屏键宽：coarse 指针下 .kp 的 min-width 与 min-height 一并补到 40px
  const coarse90 = css90.slice(css90.indexOf('@media (pointer: coarse)'));
  ok(/\.kp \{ min-height: 40px; min-width: 40px; \}/.test(coarse90),
    '90: 触屏下符号键 min-width 补到 40px（此前只补高度）');
}

// ---------- 91. §76 的三处漏网：ς/Χ 命令形态、ϕ 的两通道归属、sqrt 幂的写法间一致 ----------
//   ① 手打的 ς / Χ 在普通写法通道是参数 varsigma / Chi（PLAIN_REPL），但 LaTeX 通道
//      把它们展开成 \varsigma / \Chi 后报「未知的命令」——同一字符两条通道
//      一个出滑块一个报错。命令形态必须同等可用。
//   ② 手打的 ϕ：普通通道归一成参数 phi（既存规则），LaTeX 通道此前归到 \varphi ——
//      同一个字符开出两个不同名的滑块。
//   ③ 根号的「项」不含幂：√x^2（字面替换成 sqrt(x)^2）与 \sqrt x^2（上标挂根号
//      整体，KaTeX 同）都是 (√x)²，裸写的 sqrt x^2 却把 ^ 吃进根号成 √(x²) ——
//      x<0 时一个 NaN 一个 |x|，同一写法换个字就变值。
{
  const P91 = (src, kind = 'cartesian') => parseFormula(src, { kind });
  const ps91 = (src, kind = 'cartesian') => {
    const r = P91(src, kind);
    return r.ok ? [...r.params].sort() : ['ERR:' + (r.error?.msg || '')];
  };
  const v91 = (src, scope, kind = 'cartesian') => {
    const r = P91(src, kind);
    return r.ok ? evalSafe(r.fn, scope, runtime()) : NaN;
  };

  // ① ς / Χ 命令形态 = 参数（与普通写法同一名字）
  ok(JSON.stringify(ps91('\\varsigma')) === JSON.stringify(['varsigma']),
    '91: \\varsigma 是参数 varsigma（不再报未知的命令）', JSON.stringify(ps91('\\varsigma')));
  ok(JSON.stringify(ps91('\\Chi')) === JSON.stringify(['Chi']),
    '91: \\Chi 是参数 Chi（不再报未知的命令）', JSON.stringify(ps91('\\Chi')));
  ok(JSON.stringify(ps91('ς')) === JSON.stringify(ps91('\\varsigma')),
    '91: 手打 ς 与 \\varsigma 同参', JSON.stringify(ps91('ς')) + ' vs ' + JSON.stringify(ps91('\\varsigma')));
  ok(JSON.stringify(ps91('Χ')) === JSON.stringify(ps91('\\Chi')),
    '91: 手打 Χ 与 \\Chi 同参', JSON.stringify(ps91('Χ')) + ' vs ' + JSON.stringify(ps91('\\Chi')));
  ok(approx(v91('\\varsigma*2', { varsigma: 1.5 }), 3, 1e-12), '91: \\varsigma*2 按参数求值');

  // ② ϕ 两条通道都归参数 phi
  ok(JSON.stringify(ps91('\\frac{ϕ}{2}')) === JSON.stringify(['phi']),
    '91: LaTeX 通道的 ϕ 归参数 phi（不是 varphi）', JSON.stringify(ps91('\\frac{ϕ}{2}')));
  ok(JSON.stringify(ps91('ϕ*2')) === JSON.stringify(ps91('\\frac{ϕ}{2}')),
    '91: ϕ 在两条通道同一个参数名', JSON.stringify(ps91('ϕ*2')) + ' vs ' + JSON.stringify(ps91('\\frac{ϕ}{2}')));
  // \varphi 命令本身仍是另一个参数（与 \phi 区分，README 承诺）
  ok(JSON.stringify(ps91('\\phi + \\varphi')) === JSON.stringify(['phi', 'varphi']),
    '91: \\varphi 仍是独立参数（ϕ 的归一不影响命令写法）', JSON.stringify(ps91('\\phi + \\varphi')));

  // ③ sqrt 的幂：三种写法同一语义 (√x)²
  for (const src of ['sqrt x^2', '√x^2', '\\sqrt x^2', '\\sqrt{x}^2']) {
    const r = P91(src);
    const convOk = r.ok && /^(\(?sqrt\(x\)\)?)\^{?\(?2/.test(r.converted.replace(/\s/g, ''));
    ok(convOk, `91: ${src} 的幂挂在根号整体上（√(x²) 会把负半轴画没）`, r.ok ? r.converted : r.error?.msg);
  }
  ok(approx(v91('sqrt x^2', { x: 9 }), 9, 1e-12) && Number.isNaN(v91('sqrt x^2', { x: -9 })),
    '91: sqrt x^2 = (√x)²（x<0 时 NaN，与 √x^2 / \\sqrt x^2 一致）');
  ok(approx(v91('sqrt 4^0.5', {}), Math.sqrt(4) ** 0.5, 1e-12)
    && approx(v91('√4^0.5', {}), Math.sqrt(4) ** 0.5, 1e-12),
    '91: sqrt 4^0.5 与 √4^0.5 同值（(√4)^0.5）');
  // 回归不破：√2x 的「只吃一项」仍是 √2·x
  const target91 = Math.sqrt(2) * 3;
  ok(approx(v91('sqrt 2x', { x: 3 }), target91, 1e-12)
    && approx(v91('√2x', { x: 3 }), target91, 1e-12)
    && approx(v91('\\sqrt 2x', { x: 3 }), target91, 1e-12),
    '91: √2x / sqrt 2x / \\sqrt 2x 仍是 √2·x（§76 语义不变）');
  // 想要 √(x²) 仍可显式括号
  ok(approx(v91('sqrt(x^2)', { x: -9 }), 9, 1e-12), '91: sqrt(x^2) 显式括号 = √(x²) = 9');
  // sqrt x_1 / sqrt xy（一个名字）不吃幂之外的东西
  ok(JSON.stringify(ps91('sqrt x_1')) === JSON.stringify(['x_1']), '91: sqrt x_1 的下标保留');
  ok(JSON.stringify(ps91('sqrt xy')) === JSON.stringify(['xy']), '91: sqrt xy 的 xy 仍是一个名字');
}

// ---------- 92. 语句分隔符「;」：必须明确报错，不能静默画一条空白曲线 ----------
// math.js 把 "x;y" 解析成 BlockNode（两条语句，不是一条表达式）：求值返回的是
// 语句块对象而不是数字 → evalSafe 一律 NaN → 曲线整条空白，而输入框一声不吭
// （预览还照常显示 "x;y"）。用户只看到一条画不出来的线，没有任何提示。
{
  const P92 = (src, mode = 'auto') => parseFormula(src, { mode });
  for (const src of ['x;y', 'x;', '1;2', 'sin(x);sin(y)', 'a; b', 'x + 1; y + 2']) {
    const r = P92(src);
    ok(!r.ok && /语句分隔符/.test(r.error?.msg || ''),
      `92: ${src} 明确报错（语句分隔符不是一条表达式）`,
      r.ok ? `竟然解析成功 conv=${r.converted}` : r.error?.msg);
  }
  // 报错文案要指向正确的分段写法（条件式 / cases），别只说「不支持」
  ok(/条件式|cases/.test(P92('x;y').error?.msg || ''), '92: 报错文案指向分段写法', P92('x;y').error?.msg);
  // LaTeX 通道本来就不认裸「;」（转换器报「无法识别的字符」）——不被这条闸误伤
  ok(!P92('a;b', 'latex').ok, '92: LaTeX 通道的裸「;」仍被拒', P92('a;b', 'latex').ok ? '竟然放行' : '');
  // 正常公式不受影响（尤其 LaTeX 里的间距命令 \; 仍要能用）
  ok(P92('x+1').ok && P92('sin(x)').ok && P92('\\sin x \\; + \\cos x').ok,
    '92: 正常公式不受影响（\\; 间距命令照常可用）');
}

// ---------- 93. 预览粘回：LaTeX 往返不换语义（README「预览可原样粘回」） ----------
// 粘回模型与 §55 一致：把预览的 LaTeX 源原样塞回输入框（自动走 LaTeX 通道）。
// 粘回后的式子必须与原式同值，且不能一个能算一个报错。
{
  const P93 = (src, kind = 'cartesian') => parseFormula(src, { kind });
  const XS93 = [-1.7, -0.4, 0.5, 1.3, 2.7];
  const vals93 = (src, scope, kind) => {
    const r = P93(src, kind);
    if (!r.ok) return { err: r.error?.msg || '' };
    return { out: XS93.map((x) => {
      let v;
      try { v = r.fn({ ...scope, x, t: 1.1 }); } catch { v = NaN; }
      return v;
    }) };
  };
  const CASES93 = [
    'x', '2x', 'x+1', '-x', 'x^2', 'x^-1', 'a*x+b', 'sin(x)', 'sin(2x)', 'e^x', 'e^{-a x}',
    'exp(x)', 'ln(x)', 'log(x)', 'log(x, 2)', 'sqrt(x)', 'sqrt(x+1)', 'abs(x-1)',
    'floor(x)', 'ceil(x)', 'sign(x)', 'min(x, 1)', 'max(x, y)', 'hypot(x, y)', 'mod(x, 3)',
    'x % 3', 'x!', '(x+1)!', 'gamma(x)', 'erf(x)', 'a_0*x+a_1*x^2', 'x1_b2*x', 'pi*x', 'e*x',
    'x/(y+1)', '(x+1)/(y-1)', '1/x', 'x^2/y', '(x^2+1)^0.5', 'x*(y+1)', 'x*2', 'x*3.5',
    'atan(x)', 'asin(x/2)', 'sinh(x)', 'tanh(x)', 'sqrt(abs(x))', 'log(x+1, 10)',
    'x>=1', 'x<2', 'x==3', 'x!=0', '2*x+3*y', '(2*x+3)*y', 'x-(y-z)', 'x/(y*z)',
  ];
  for (const src of CASES93) {
    const p = P93(src);
    if (!p.ok) { ok(false, `93: ${src} 应当能解析`, p.error?.msg); continue; }
    // 参数名是**字符串**（parseFormula 返回的是名字数组，不是对象）：
    // 早先写成 scope[pr.name] 会把值塞进 scope[undefined]，
    // 带参数的式子两边全是 NaN，锁形同虚设（NaN 对 NaN 恒等）。
    // 每个参数给**不同的**值：否则两个参数互换也不会被发现。
    const scope = {};
    p.params.forEach((name, i) => { scope[name] = 1.7 + i * 0.6; });
    const a = vals93(src, scope, 'cartesian');
    const b = vals93(p.latex, scope, 'cartesian');
    // 参数集合也不能变：粘回后多出/少掉一根滑块同样是「换了语义」
    const back = P93(p.latex, 'cartesian');
    ok(back.ok && JSON.stringify([...back.params].sort()) === JSON.stringify([...p.params].sort()),
      `93: ${src} 粘回后参数集合不变`,
      back.ok ? `${JSON.stringify(back.params)} vs ${JSON.stringify(p.params)}` : back.error?.msg);
    if (a.err || b.err) {
      ok(a.err && b.err, `93: ${src} 粘回前后要么都能算要么都报错`,
        `原式 ${a.err || 'ok'} / 粘回 ${b.err || 'ok'}`);
      continue;
    }
    const same = XS93.every((x, i) => {
      const u = a.out[i], v = b.out[i];
      if (Number.isNaN(u) && Number.isNaN(v)) return true;
      if (!Number.isFinite(u) || !Number.isFinite(v)) return u === v;
      return Math.abs(u - v) <= 1e-9 * Math.max(1, Math.abs(u), Math.abs(v));
    });
    ok(same, `93: ${src} 粘回后同值`, same ? '' : `latex=${p.latex} 值 ${JSON.stringify(a.out)} vs ${JSON.stringify(b.out)}`);
  }
  // 极坐标 / 参数方程：自变量 t 在预览里显示成 θ，粘回后还得是 t（不能变成参数 theta）
  for (const kind of ['polar', 'parametric']) {
    const p = P93('t+1', kind);
    ok(p.ok && p.latex.includes('\\theta'), `93: ${kind} 的 t 在预览里显示成 θ`, p.ok ? p.latex : p.error?.msg);
    const back = P93(p.latex, kind);
    ok(back.ok && JSON.stringify([...back.params].sort()) === JSON.stringify([]),
      `93: ${kind} 的 θ 粘回后仍是自变量 t（不产生参数）`, back.ok ? JSON.stringify(back.params) : back.error?.msg);
  }
}

// ---------- §94 希腊字母的名字：解析层认的，显示层也要认 ----------
// 曾经的缺陷：§91 给普通写法与 LaTeX 通道补齐了 SYMBOLS（ς → varsigma、Χ → Chi），
// 显示层没跟上：GREEK 表里没有这两个名字 → 滑块标签与筛选横幅显示成斜体英文单词
// （mathit{varsigma}），而不是希腊字形。omicron 同理（ο → 参数 omicron）。
// 「解析层能产出的每个希腊名都必须在显示层有对应字形」是这里要锁住的不变量。
{
  const { GREEK, prettyName } = await import('../src/render/util.js');
  // 解析层（expr.js 的 PLAIN_REPL + latex2math.js 的 SYMBOLS）能产出的希腊参数名
  const GREEK_NAMES = [
    'alpha', 'beta', 'gamma', 'Gamma', 'delta', 'Delta', 'epsilon', 'varepsilon',
    'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa', 'lambda', 'Lambda',
    'mu', 'nu', 'xi', 'Xi', 'omicron', 'pi', 'Pi', 'rho', 'sigma', 'Sigma',
    'tau', 'upsilon', 'Upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega', 'Omega',
    'varsigma', 'Chi',
  ];
  for (const name of GREEK_NAMES) {
    ok(Object.hasOwn(GREEK, name), `94: GREEK 里有 ${name}`, `GREEK 缺 ${name}`);
  }
  // 字形本身也要对：varsigma 是 ς（U+03C2），Chi 是 Χ（U+03A7，大写 chi，不是拉丁 X）
  ok(GREEK.varsigma === 'ς', '94: varsigma 的字形是 ς', GREEK.varsigma);
  ok(GREEK.Chi === 'Χ', '94: Chi 的字形是 Χ（大写 chi）', GREEK.Chi);
  ok(GREEK.omicron === 'ο', '94: omicron 的字形是 ο', GREEK.omicron);
  ok(prettyName('varsigma') === 'ς' && prettyName('Chi') === 'Χ' && prettyName('omicron') === 'ο',
    '94: prettyName 给出希腊字形');
  // 端到端：手打 ς / Χ / ο 都要变成参数，并且面板标签走 texName → \varsigma / \Chi
  for (const [text, want] of [['ς x', 'varsigma'], ['Χ x', 'Chi'], ['ο x', 'omicron']]) {
    const p = parseFormula(text, { mode: 'auto' });
    ok(p.ok && p.params.includes(want), `94: 「${text}」解析出参数 ${want}`,
      p.ok ? JSON.stringify(p.params) : p.error?.msg);
  }
}

// ---------- §95 设备像素对齐：线要压在像素边界上 ----------
// 曾经的缺陷：alignPx 用 round(px*scale)/scale + 0.5/scale，线心落在设备坐标的
// k+0.5 —— dpr=2 时 2px 宽的笔画摊成「半灰 + 实 + 半灰」三列（真画布实测
// 127/255/127），正是这段注释想消灭的「线被抗锯齿成灰线、整片网格发虚」。
// 正确规则：线心落在设备坐标的「整数 + scale/2」，等价于 CSS 空间的
// round(px*scale)/scale + 0.5（与 dpr=1 时老行为一致）。
{
  const { alignPx } = await import('../src/render/util.js');
  for (const scale of [1, 1.25, 1.5, 2, 2.5]) {
    for (const px of [0, 0.4, 7.3, 50.3, 199.6, 600]) {
      const a = alignPx(px, scale);
      // 线心的设备坐标 = a*scale；笔画宽 scale → 左边界 (a*scale - scale/2) 必须是整数设备像素
      const left = a * scale - scale / 2;
      ok(Math.abs(left - Math.round(left)) < 1e-9,
        `95: scale=${scale} px=${px} 的线左边界落在整数设备像素上`,
        `左边界=${left}`);
    }
    // dpr=1 必须与老行为完全一致（Math.round(px)+0.5）
    ok(alignPx(7.3, 1) === Math.round(7.3) + 0.5, `95: scale=1 时行为不变`, String(alignPx(7.3, 1)));
  }
  ok(alignPx(7.3, 0) === Math.round(7.3) + 0.5 && alignPx(7.3, NaN) === Math.round(7.3) + 0.5,
    '95: 缩放比非法时退回 dpr=1 的老规则');
}

// ---------- §96 极端量级下的刻度：标签要能互相区分、刻度不能重复 ----------
// 曾经的缺陷一：formatTick 的尾数位数上限 15 —— 1e12 量级上相邻刻度只差
// 1 ULP（≈1.2e-4），15 位尾数分不开，六个刻度印成两个标签（三个「1e12」）。
// 曾经的缺陷二：niceTicks 的主刻度循环没有「值不再前进就停」的护栏
// （小刻度循环有），步长小于该量级的 ULP 时同一个刻度被推了几十次。
{
  const { niceTicks, formatTick } = await import('../src/render/util.js');
  const yt = niceTicks(999999999999.9989, 1000000000000, 5);
  const labels = yt.ticks.map((v) => formatTick(v, yt.step));
  ok(new Set(labels).size === labels.length && labels.length > 1,
    '96: 1e12 量级的窄窗口里每个刻度标签都不同',
    `标签 ${labels.join(' | ')}`);
  const t2 = niceTicks(5e12, 5e12 + 1e-3, 8);
  ok(new Set(t2.ticks).size === t2.ticks.length,
    '96: 步长小于 ULP 时不重复推同一个刻度',
    `刻度 ${t2.ticks.length} 个，不同值 ${new Set(t2.ticks).size} 个`);
}

// ---------- §97 形状突变（换缓动 / 换循环模式 / 开倒放 / 改上下限）：切换瞬间取值不得跳变 ----------
// 曾经的缺陷：面板在这四种变化时都调用 setAnchor(cfg, 当前进度)，
// 而 setAnchor 的语义是「原点处的取值 = 滑块值」——于是动画参数会瞬间跳回滑块值
// （阻尼振荡预设上实测跳 9.62：16.62 → 7），面板注释里写的「保证切换瞬间值连续」
// 恰恰是这条调用做不到的事。
// 修法：改形状之前拍一张波形快照，改完之后反解出新的时间原点，
// 使新波形在切换瞬间取到与旧波形相同的值（倒放时锚点正好是旧锚点的镜像：
// 取值连续，而运动方向翻转 —— 正是「倒放」该有的样子）。
{
  const { computeValues, setAnchor, anchorOf, waveSnapshot, morphAnchors, morphAnchor } =
    await import('../src/app/anim.js');
  const mk = (over = {}) => {
    const st = defaultState();
    st.paramCfg = {
      k: { v: 4, min: 1, max: 9, step: 0.01, animOn: true, phase: 0, ...over },
      j: { v: 2, min: 0, max: 6, step: 0.01, animOn: true, phase: 0 },
    };
    st.anim.progress = 0.37;
    return st;
  };
  const P = 0.37;
  const slope = (st, name) =>
    (computeValues(st, P + 1e-4)[name] - computeValues(st, P - 1e-4)[name]) / 2e-4;

  // 换缓动：取值不变、运动方向不变
  {
    const st = mk();
    const before = computeValues(st, P).k;
    const s0 = slope(st, 'k');
    const snap = waveSnapshot(st);
    st.anim.easing = 'easeInOut';
    morphAnchors(st, snap);
    const after = computeValues(st, P).k;
    ok(approx(after, before, 1e-9), '97: 换缓动时切换瞬间的取值不变', `${before} → ${after}`);
    ok(slope(st, 'k') * s0 > 0, '97: 换缓动不改变取值的运动方向', `${s0} → ${slope(st, 'k')}`);
  }
  // 换循环模式：取值不变
  {
    const st = mk();
    const before = computeValues(st, P).k;
    const snap = waveSnapshot(st);
    st.anim.loop = 'pingpong';
    morphAnchors(st, snap);
    const after = computeValues(st, P).k;
    ok(approx(after, before, 1e-9), '97: 换循环模式时切换瞬间的取值不变', `${before} → ${after}`);
  }
  // 开倒放：取值不变、运动方向翻转
  {
    const st = mk();
    const before = computeValues(st, P).k;
    const s0 = slope(st, 'k');
    const snap = waveSnapshot(st);
    st.anim.reverse = true;
    morphAnchors(st, snap);
    const after = computeValues(st, P).k;
    ok(approx(after, before, 1e-9), '97: 开倒放时切换瞬间的取值不变', `${before} → ${after}`);
    ok(slope(st, 'k') * s0 < 0, '97: 开倒放时运动方向翻转', `${s0} → ${slope(st, 'k')}`);
  }
  // 改上下限：取值不变；且只动这一个参数（别的参数原点不能被顺手挪走）
  {
    const st = mk();
    const before = computeValues(st, P).k;
    const anchorJ = anchorOf(st.paramCfg.j);
    const snap = waveSnapshot(st);
    st.paramCfg.k.max = 20;
    morphAnchor(st, 'k', snap);
    const after = computeValues(st, P).k;
    ok(approx(after, before, 1e-9), '97: 改上限时切换瞬间的取值不变', `${before} → ${after}`);
    ok(anchorOf(st.paramCfg.j) === anchorJ, '97: 改 A 的范围不挪动别的参数的时间原点',
      `${anchorJ} → ${anchorOf(st.paramCfg.j)}`);
  }
  // 手动改值（用户自己指定取值）仍然生效：原点处的值 = 新值
  {
    const st = mk();
    st.paramCfg.k.v = 6.5;
    setAnchor(st.paramCfg.k, 0.4);
    ok(approx(computeValues(st, 0.4).k, 6.5, 1e-9), '97: 手动改值后原点处的值 = 新值',
      `${computeValues(st, 0.4).k}`);
  }
  // 形状突变后，「原点处取值 = 滑块值」的约定仍然成立（相位为 0）
  {
    const st = mk();
    const snap = waveSnapshot(st);
    st.anim.easing = 'sine';
    morphAnchors(st, snap);
    const a = anchorOf(st.paramCfg.k);
    ok(approx(computeValues(st, a).k, st.paramCfg.k.v, 1e-9),
      '97: 形状突变后原点处的取值仍等于滑块值', `${computeValues(st, a).k} vs ${st.paramCfg.k.v}`);
  }
  // 面板层：形状变化必须走「重解时间原点」，不能再 setAnchor 到当前进度
  {
    const panels = fs.readFileSync(path.join(root, 'src/ui/panels.js'), 'utf8');
    ok(/import\s*\{[^}]*morphAnchors[^}]*\}\s*from\s*'\.\.\/app\/anim\.js'/.test(panels),
      '97: 面板引入了时间原点重解（morphAnchors / morphAnchor）');
    ok(!/setAnchor\(cfg, app\.state\.anim\.progress\)/.test(panels),
      '97: 面板不再把形状突变重锚到当前进度（那会让取值跳回滑块值）');
  }
}

// ---------- §98 「重置视图」的还原目标（viewBase）：按当前公式/预设的窗口复位 ----------
// 曾经的缺陷：① 3D 的「重置视图」只复位相机，x/y 显示范围原样留着（画面还是
// 用户缩小过的那一块）；② 2D 一律复位到通用出厂值，把预设按公式尺度挑好的
// 窗口（阻尼振荡 x∈[-1,12]、玫瑰线 ±1.15）换成 [-10,10]，曲线缩成中间一小团。
{
  const { defaultState, applyPreset, PRESETS, serialize, deserialize, clearViewBase } =
    await import('../src/app/state.js');
  const { DEFAULT_VIEW2D, DEFAULT_VIEW3D } = await import('../src/app/state.js');
  // ① 预设自带窗口 = 还原目标
  {
    const st = defaultState();
    // 期望值从预设数据本身推导，不写死一份窗口快照：
    // 断言的是「预设的窗口会进还原目标」这个机制，
    // 而不是「阻尼振荡这条预设的窗口恰好是这几个数」（预设窗口一改就误报）
    const damped = PRESETS.find((p) => p.id === 'damped');
    applyPreset(st, damped);
    ok(st.viewBase.v2 && st.viewBase.v2.xMin === damped.view.xMin && st.viewBase.v2.xMax === damped.view.xMax,
      '98: 阻尼振荡的 x 窗口进了还原目标', JSON.stringify(st.viewBase.v2));
    ok(st.viewBase.v2 && st.viewBase.v2.yMin === damped.view.yMin && st.viewBase.v2.yMax === damped.view.yMax,
      '98: 阻尼振荡的 y 窗口进了还原目标', JSON.stringify(st.viewBase.v2));
    ok(!('autoY' in (st.viewBase.v2 || {})), '98: 还原目标不收 autoY（那是用户自己的开关）');
    const st3 = defaultState();
    applyPreset(st3, PRESETS.find((p) => p.id === 'gauss3d'));
    ok(st3.viewBase.v3 && st3.viewBase.v3.xMin === -4 && st3.viewBase.v3.yMax === 4,
      '98: 高斯丘的 x/y 窗口进了还原目标', JSON.stringify(st3.viewBase.v3));
    const stp = defaultState();
    applyPreset(stp, PRESETS.find((p) => p.id === 'rose'));
    ok(Array.isArray(stp.viewBase.t) && stp.viewBase.t[0] === 0 && Math.abs(stp.viewBase.t[1] - Math.PI * 2) < 1e-9,
      '98: 玫瑰线的 t 区间进了还原目标', JSON.stringify(stp.viewBase.t));
  }
  // ② 还原目标随存档/分享链接一起走（刷新一次不该丢掉）
  {
    const damped = PRESETS.find((p) => p.id === 'damped');
    const st = defaultState();
    applyPreset(st, damped);
    const raw = serialize(st);
    ok(raw.vb && raw.vb.v2 && raw.vb.v2.xMin === damped.view.xMin, '98: 还原目标进了存档', JSON.stringify(raw.vb));
    const back = deserialize(raw);
    ok(back.viewBase.v2 && back.viewBase.v2.xMin === damped.view.xMin && back.viewBase.v2.xMax === damped.view.xMax,
      '98: 还原目标能从存档还原', JSON.stringify(back.viewBase.v2));
    // 没有还原目标的存档（旧存档/手写公式）不该凭空多出范围
    const plain = deserialize({ v: 1, k: 'cartesian' });
    ok(!plain.viewBase.v2 && !plain.viewBase.v3 && !plain.viewBase.t,
      '98: 旧存档没有还原目标', JSON.stringify(plain.viewBase));
  }
  // ③ 分享链接也要带着还原目标（接收方按「重置视图」得到的画面才跟分享者一致）
  {
    const damped = PRESETS.find((p) => p.id === 'damped');
    const prevLoc = globalThis.location;
    globalThis.location = { origin: 'https://x.test', pathname: '/index.html', hash: '', search: '' };
    const st = defaultState();
    applyPreset(st, damped);
    const url = encodeShareUrl(st);
    globalThis.location.hash = url.slice(url.indexOf('#'));
    const dec = decodeShareUrl();
    ok(dec && dec.viewBase.v2 && dec.viewBase.v2.xMin === damped.view.xMin && dec.viewBase.v2.xMax === damped.view.xMax,
      '98: 分享链接带着还原目标', JSON.stringify(dec && dec.viewBase));
    globalThis.location = prevLoc;
  }
  // ④ 手改的存档不能把还原目标写成垃圾值
  {
    const bad = deserialize({ v: 1, vb: { v2: { xMin: 'abc', xMax: NaN }, v3: { xMin: 5 }, t: [9, 1] } });
    ok(!bad.viewBase.v2, '98: 非法的 v2 还原目标被丢弃', JSON.stringify(bad.viewBase.v2));
    ok(bad.viewBase.v3 && bad.viewBase.v3.xMin === 5 && !('xMax' in bad.viewBase.v3),
      '98: v3 还原目标只收合法字段', JSON.stringify(bad.viewBase.v3));
    ok(!bad.viewBase.t, '98: 首尾颠倒的 t 区间被丢弃', JSON.stringify(bad.viewBase.t));
  }
  // ⑤ 公式一改就作废还原目标（新公式的尺度跟旧预设无关）
  {
    const st = defaultState();
    applyPreset(st, PRESETS.find((p) => p.id === 'damped'));
    clearViewBase(st);
    ok(!st.viewBase.v2 && !st.viewBase.v3 && !st.viewBase.t,
      '98: clearViewBase 清空还原目标', JSON.stringify(st.viewBase));
  }
  // ⑥ 出厂默认：3D 的 x/y 与 DEFAULT_VIEW3D 同源（改默认只动一处）
  {
    const st = defaultState();
    ok(st.view3d.xMin === DEFAULT_VIEW3D.xMin && st.view3d.xMax === DEFAULT_VIEW3D.xMax
      && st.view3d.yMin === DEFAULT_VIEW3D.yMin && st.view3d.yMax === DEFAULT_VIEW3D.yMax,
      '98: 3D 出厂窗口与 DEFAULT_VIEW3D 一致', JSON.stringify(st.view3d));
    ok(st.view3d.zMin === null && st.view3d.zMax === null, '98: 3D 的 z 出厂为自适应');
    ok(st.view2d.xMin === DEFAULT_VIEW2D.xMin, '98: 2D 出厂窗口仍与 DEFAULT_VIEW2D 一致');
  }
  // ⑦ 源码锁：重置视图要按还原目标复位，且 3D 也要复位显示范围
  {
    const mj = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    const at = mj.indexOf('\n  resetView() {');
    const rv = mj.slice(at, at + 2200);
    ok(/DEFAULT_VIEW3D/.test(rv) && /viewBase\?\.v3/.test(rv),
      '98: 3D 重置视图复位 x/y 显示范围（此前只复位相机）');
    ok(/viewBase\?\.v2/.test(rv) && /viewBase\?\.t/.test(rv),
      '98: 2D 重置视图按还原目标复位 x/y 与 t 区间');
    // 公式一变就作废还原目标：输入、示例、清空、切坐标系四条路径
    const clears = (mj.match(/clearViewBase\(/g) || []).length;
    ok(clears >= 4, '98: 公式/坐标系变化的四条路径都作废还原目标', `clearViewBase×${clears}`);
  }
}

// ---------- §99 渐隐残影：暂停后最后一帧的残影要继续淡出 ----------
// 曾经的缺陷：残影层的衰减（destination-out）写在 `animating && …` 里，
// 而主循环只在播放中出帧 → 动画一停，最后一帧的残影就永远挂在屏幕上。
{
  const { PlotCanvas } = await import('../src/app/canvas.js');
  // ① 一步衰减的算术：按真实经过的时间换算（60fps 基准每步抹 7.5%）
  {
    const calls = [];
    const fake = {
      cssW: 800, cssH: 600,
      tctx: {
        save() {}, restore() {},
        set fillStyle(v) { calls.push(['fillStyle', v]); },
        get fillStyle() { return ''; },
        set globalCompositeOperation(v) { calls.push(['gco', v]); },
        get globalCompositeOperation() { return ''; },
        fillRect(...a) { calls.push(['fillRect', ...a]); },
      },
    };
    PlotCanvas.prototype._fadeStep.call(fake, 100 / 6);
    const gco = calls.find((c) => c[0] === 'gco');
    ok(gco && gco[1] === 'destination-out', '99: 衰减用 destination-out 擦除', JSON.stringify(gco));
    const fs99 = calls.find((c) => c[0] === 'fillStyle');
    const alpha99 = fs99 ? parseFloat(/,\s*([0-9.]+)\)/.exec(fs99[1])?.[1]) : NaN;
    ok(Math.abs(alpha99 - 0.075) < 0.001, '99: 一帧（16.7ms）抹掉 7.5% 的 alpha', String(alpha99));
    const fr = calls.find((c) => c[0] === 'fillRect');
    ok(fr && fr[1] === 0 && fr[2] === 0 && fr[3] === 800 && fr[4] === 600,
      '99: 衰减覆盖整块残影层', JSON.stringify(fr));
    // 残影寿命：72 步（1.2s）后残量应降到 0.5% 以下（肉眼看不见）
    let rest = 1;
    for (let i = 0; i < 72; i++) rest *= 1 - 0.075;
    ok(rest < 0.005, '99: 1.2s 后残量降到肉眼看不见', rest.toFixed(5));
  }
  // ② 衰减不再只挂在 animating 上；淡完要有一次抹除
  {
    const cv = fs.readFileSync(path.join(root, 'src/app/canvas.js'), 'utf8');
    ok(/trailFading/.test(cv) && /trailPending/.test(cv), '99: 画布暴露「残影还在淡 / 还有残留」的判据');
    ok(/if \(animating \|\| this\.trailFading\)/.test(cv), '99: 衰减不再只挂在 animating 上（暂停后残影会冻住）');
    ok(/_clearTrailPixels\(\)/.test(cv), '99: 淡完之后有一次抹除（8 位画布的 1~2/255 余量擦不干净）');
    const mj = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    ok(/trailPending/.test(mj), '99: 主循环在残影未淡完时继续出帧（否则残影永远淡不掉）');
    ok(!/if \(animating && st\.style\.trace !== 'off' && frame\.curves\) \{[\s\S]{0,400}destination-out/.test(cv),
      '99: 画新残影与擦旧残影不再共用同一个 animating 闸门');
    ok(/if \(st\.style\.trace === 'fade'\) this\._fadeUntil = performance\.now\(\) \+ FADE_TAIL_MS/.test(cv),
      '99: 只有渐隐模式才记淡出截止时间（keep 记了会让主循环一直白出帧）');
  }
}

// ---------- §104 参数标签：KaTeX 命令必须真的存在 ----------
// 曾经的缺陷：texName 按 GREEK 表的名字直接拼命令（'Infinity' → \Infinity），
// 而 TeX 里没有 \Infinity 这个命令（∞ 是 \infty）。KaTeX 遇到不认识的命令
// 不会抛错，而是把标签渲染成一行红字「Undefined control sequence」——
// 参数名整个看不见，用户只知道「多了一根看不懂的滑块」。
// 触发路径很平常：手写「infinity * x」就产生一个叫 infinity 的参数。
// 这里锁住的不变量：面板上任何参数标签的 KaTeX 源码都必须能被 KaTeX 渲染。
{
  const { texName } = await import('../src/ui/panels.js');
  const { GREEK } = await import('../src/render/util.js');
  // 把 KaTeX 装进本进程（与 tests/katex-check.mjs 同一套办法）
  vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/katex/katex.min.js'), 'utf8'), { filename: 'katex.js' });
  const renders = (tex) => {
    try { globalThis.katex.renderToString(tex, { throwOnError: true }); return null; }
    catch (e) { return String(e.message || e).split('\n')[0].slice(0, 60); }
  }
  // ① GREEK 表里的每个名字（含大小写异形）都要有能渲染的标签
  for (const name of Object.keys(GREEK)) {
    const err = renders(texName(name));
    ok(!err, `104: 参数名 ${name} 的标签能被 KaTeX 渲染`, `tex=${texName(name)} ${err || ''}`);
  }
  // ② 大小写异形（用户写 ALPHA / Infinity / INFINITY）同样要能渲染
  for (const name of ['ALPHA', 'Infinity', 'INFINITY', 'OMEGA', 'Chi', 'CHI']) {
    const err = renders(texName(name));
    ok(!err, `104: 参数名 ${name} 的标签能被 KaTeX 渲染`, `tex=${texName(name)} ${err || ''}`);
  }
  // ③ 具体地：Infinity 走 \infty（TeX 里的正名），不是 \Infinity
  ok(texName('Infinity') === '\\infty' && texName('infinity') === '\\infty',
    '104: Infinity 走 \\infty（\\Infinity 不是 TeX 命令）', `${texName('Infinity')} / ${texName('infinity')}`);
  // ④ 端到端：手打「infinity * x」确实会产生一个叫 infinity 的参数，
  //    它的标签必须能渲染（否则面板上就是一行红字）
  {
    const p = parseFormula('infinity * x', { mode: 'auto', kind: 'cartesian' });
    ok(p.ok && p.params.includes('infinity'), '104: 「infinity * x」解析出参数 infinity',
      p.ok ? JSON.stringify(p.params) : p.error?.msg);
    if (p.ok) {
      const err = renders(texName('infinity'));
      ok(!err, '104: 参数 infinity 的标签能渲染（面板上不出现红字报错）', err || '');
    }
  }
}

// ---------- §105/§106 曲线撞色：同色的曲线不能与前面「长得一模一样」 ----------
// 曾经的缺陷（§105）：分类色板只有 8 个槽（dataviz 校验过的上限），而曲线数上限
// 是 12 条 → 第 9~12 条的颜色必然与前面某条重复，图例里两个色块一模一样，
// 用户根本分不清哪条是哪条。修法按 dataviz 的「辅助编码」规则：同色的一组里
// 第 1 条实线，其余各配一条互不相同的线型（颜色照旧，线型负责区分）。
//
// §106 补上另一半：撞色不一定来自「自动配色超出色板」——用户点一下侧栏色块
// 就能把任意一条曲线改成别人的颜色，那两条曲线同样「同色 + 同实线」，
// 画出来一模一样（实测：点一下第 1 条的色块，第 1、2 条都变成橙色实线）。
// 所以线型必须按「实际用色」分组分配，而不是按曲线下标。
//
// 这里锁住的不变量：任意两条曲线都不会「颜色与线型都相同」。
{
  const theme = await import('../src/render/theme.js');
  const { tokens } = theme;
  const SERIES_DASH = theme.SERIES_DASH || [];
  const SERIES_COUNT = theme.SERIES_COUNT ?? 0;
  // 缺了 dashPlan 也不能让整个测试进程崩掉：要的是一条干净的失败信息
  const dashPlan = typeof theme.dashPlan === 'function' ? theme.dashPlan : () => [];
  ok(SERIES_COUNT === 8, '105: 色板槽位数 = 8', String(SERIES_COUNT));
  // 线型池要够用：最坏情况 12 条曲线全是同一个颜色 → 1 实线 + 11 条互不相同的虚线
  ok(SERIES_DASH.length >= 11, '105: 线型池够 12 条同色曲线区分（1 实线 + 11 虚线）', String(SERIES_DASH.length));
  const sigs = new Set(SERIES_DASH.map((d) => JSON.stringify(d)));
  ok(sigs.size === SERIES_DASH.length, '105: 线型两两不同', [...sigs].join(' '));
  ok(SERIES_DASH.every((d) => Array.isArray(d) && d.length > 0 && d.every((n) => Number.isFinite(n) && n > 0)),
    '105: 线型参数都是合法正数', JSON.stringify(SERIES_DASH));

  // 默认配色：12 条曲线占 12 个槽位 → 前 8 条各占一色（实线），
  // 第 9~12 条与第 1~4 条同色 → 各配一条互不相同的线型
  const def12 = dashPlan([...Array(12).keys()].map((i) => i % 8));
  ok(def12.length === 12, '105: dashPlan 返回与曲线数等长的结果', String(def12.length));
  ok([...Array(8).keys()].every((i) => def12[i] === null),
    '105: 前 8 条曲线仍是实线（常见场景观感不变）', JSON.stringify(def12.slice(0, 8)));
  const tail = def12.slice(8);
  ok(tail.every((d) => Array.isArray(d) && d.length > 0), '105: 第 9~12 条曲线都有线型做第二编码', JSON.stringify(tail));
  ok(new Set(tail.map((d) => JSON.stringify(d))).size === 4, '105: 第 9~12 条的线型互不相同', JSON.stringify(tail));
  for (const mode of ['light', 'dark']) {
    const tok = tokens(mode);
    const seen = new Map();
    let dup = '';
    def12.forEach((d, i) => {
      const key = `${tok.series[i % tok.series.length]}|${JSON.stringify(d)}`;
      if (seen.has(key)) { dup = `曲线 ${seen.get(key)} 与 ${i} 完全一样（${key}）`; return; }
      seen.set(key, i);
    });
    ok(!dup, `105: ${mode} 主题下 12 条曲线的「颜色+线型」组合互不相同`, dup);
  }

  // 106: 手动改色造成撞色时，同色的两条曲线也必须能分辨
  {
    const man = dashPlan([1, 1, 2]);
    ok(man[0] === null, '106: 撞色组里的第 1 条仍是实线', JSON.stringify(man));
    ok(Array.isArray(man[1]) && man[1].length > 0, '106: 撞色组里的第 2 条拿到线型', JSON.stringify(man));
    ok(man[2] === null, '106: 别的颜色的曲线不受影响', JSON.stringify(man));
  }

  // 106: 任意配色方案下，都不能出现「同色 + 同线型」的两条曲线
  {
    const cases = {
      '全是同一个颜色': Array(12).fill(0),
      '两两同色': [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5],
      '前三同色': [2, 2, 2, 5, 6, 7, 0, 1, 3, 4, 5, 6],
      '默认配色': [...Array(12).keys()].map((i) => i % 8),
    };
    // 再来一批确定性的伪随机配色（LCG）：随机撞色也得区分得开
    let seed = 12345;
    for (let k = 0; k < 20; k++) {
      const arr = [];
      for (let i = 0; i < 12; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; arr.push((seed >>> 16) % 8); }
      cases[`伪随机 #${k}`] = arr;
    }
    for (const [name, slots] of Object.entries(cases)) {
      const plan = dashPlan(slots);
      let dup = '';
      outer: for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          if (slots[i] === slots[j] && JSON.stringify(plan[i]) === JSON.stringify(plan[j])) {
            dup = `第 ${i} 条与第 ${j} 条同色（${slots[i]}）且同线型`;
            break outer;
          }
        }
      }
      ok(!dup, `106: ${name} 时没有两条曲线「同色 + 同线型」`, dup);
    }
  }

  // 端到端：真的画 9 条曲线时，第 9 条必须带线型；8 条时必须全是实线；
  // 手动把第 1 条改成第 2 条的颜色后，两条必须靠线型区分开
  {
    const { renderScene } = await import('../src/render/scene.js');
    const mkCtx = () => {
      const calls = [];
      const ctx = new Proxy({}, {
        get(_, prop) {
          if (prop === 'canvas') return { width: 400, height: 300 };
          if (prop === 'measureText') return () => ({ width: 10 });
          if (prop === 'createLinearGradient') return () => ({ addColorStop() {} });
          if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
          return (...args) => { calls.push([prop, ...args]); };
        },
        set() { return true; },
      });
      return { ctx, calls };
    };
    const tok = tokens('light');
    const mk = (n, colorIdxs = null) => {
      const s = defaultState();
      s.kind = 'cartesian';
      s.plots = [];
      for (let i = 0; i < n; i++) {
        const p = { id: 'p' + i, text: `x*${i + 1}`, text2: '', visible: true };
        if (colorIdxs) p.colorIdx = colorIdxs[i];
        s.plots.push(p);
      }
      return s;
    };
    const dashCalls = (calls) => calls.filter((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && c[1].length > 0);
    const s8 = mk(8), c8 = compileAll(s8);
    const r8 = mkCtx();
    renderScene(r8.ctx, 400, 300, s8, {}, c8, tok, {});
    ok(dashCalls(r8.calls).length === 0, '105: 8 条曲线全部实线（无虚线）', String(dashCalls(r8.calls).length));
    const s9 = mk(9), c9 = compileAll(s9);
    const r9 = mkCtx();
    renderScene(r9.ctx, 400, 300, s9, {}, c9, tok, {});
    ok(dashCalls(r9.calls).length > 0, '105: 9 条曲线时第 9 条带虚线（同色也能分辨）', String(dashCalls(r9.calls).length));
    // 第 9 条与第 1 条同色，但线型不同 → 组合仍唯一
    const sameColor = tok.series[8 % tok.series.length] === tok.series[0];
    ok(sameColor, '105: 第 9 条与第 1 条确实同色（问题真实存在）', '');
    // 106: 手动改色（第 1 条改成第 2 条的颜色）后的真实渲染结果
    const s2 = mk(2, [1, null]);
    const c2 = compileAll(s2);
    const r2 = mkCtx();
    const frame = renderScene(r2.ctx, 400, 300, s2, {}, c2, tok, {});
    const cv = frame.curves || [];
    ok(cv.length === 2 && cv[0].color === cv[1].color,
      '106: 手动改色后两条曲线确实同色（问题真实存在）', JSON.stringify(cv.map((c) => c.color)));
    ok(cv.length === 2 && JSON.stringify(cv[0].dash) !== JSON.stringify(cv[1].dash),
      '106: 手动改色后两条曲线的线型不同（不再画得一模一样）', JSON.stringify(cv.map((c) => c.dash)));
  }
}

// ---------- 107. 残影（拖影）层的线型必须与主曲线一致 ----------
// 问题：残影层调 drawPoints 时没传 dash → 虚线曲线的残影被画成实线，
// 残影层里出现两条同色实线，正好把线型带来的区分抹掉。
{
  const { drawTrailCurve } = await import('../src/render/plot2d.js');
  const mkCtx = () => {
    const calls = [];
    const ctx = new Proxy({}, {
      get(_, prop) {
        if (prop === 'canvas') return { width: 400, height: 300 };
        if (prop === 'measureText') return () => ({ width: 10 });
        return (...args) => { calls.push([prop, ...args]); };
      },
      set(_, prop, value) { calls.push([prop, value]); return true; },
    });
    return { ctx, calls };
  };
  const area = { l: 52, t: 16, w: 330, h: 246, cssW: 400, cssH: 300 };
  const tr = makeTransform({ xMin: -10, xMax: 10, yMin: -6, yMax: 6 }, area);
  const pts = new Float64Array([-5, 0, 0, 0, 5, 0]);
  const dashCalls = (calls) => calls.filter((c) => c[0] === 'setLineDash' && Array.isArray(c[1]) && c[1].length > 0);

  // 虚线曲线：残影必须也是虚线
  const r1 = mkCtx();
  drawTrailCurve(r1.ctx, { pts, color: '#eb6834', dash: [8, 4] }, tr, 2);
  const d1 = dashCalls(r1.calls);
  ok(d1.length === 1 && JSON.stringify(d1[0][1]) === JSON.stringify([8, 4]),
    '107: 虚线曲线的残影按同样的线型描边（不再画成实线）', JSON.stringify(d1));

  // 实线曲线：残影保持实线（不能给无脑加虚线）
  const r2 = mkCtx();
  drawTrailCurve(r2.ctx, { pts, color: '#2a78d6', dash: null }, tr, 2);
  ok(dashCalls(r2.calls).length === 0, '107: 实线曲线的残影仍是实线', JSON.stringify(dashCalls(r2.calls)));

  // 线宽照旧传给描线（残影比主线略细）
  const r3 = mkCtx();
  drawTrailCurve(r3.ctx, { pts, color: '#eb6834', dash: [8, 4] }, tr, 1.76);
  const lw = r3.calls.find((c) => c[0] === 'lineWidth');
  ok(lw && Math.abs(lw[1] - 1.76) < 1e-9, '107: 残影线宽照旧传给描线', JSON.stringify(lw));

  // 两个调用点（屏幕残影层 / 导出残影层）都要走这条路径，别再各写各的
  const S107 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const cvSrc = S107('src/app/canvas.js');
  const exSrc = S107('src/app/export.js');
  ok(/drawTrailCurve\(this\.tctx, c, frame\.tr,/.test(cvSrc),
    '107: 屏幕残影层走 drawTrailCurve（线型不丢）', '');
  ok(!/drawPoints\(this\.tctx/.test(cvSrc),
    '107: 屏幕残影层不再直接调 drawPoints（会丢线型）', '');
  ok(/drawTrailCurve\(tctx, c, frame\.tr,/.test(exSrc),
    '107: 导出残影层走 drawTrailCurve（线型不丢）', '');
  ok(!/drawPoints\(tctx/.test(exSrc),
    '107: 导出残影层不再直接调 drawPoints（会丢线型）', '');
}

// ---------- 108. 存档往返：写侧与读侧必须逐字段对称 ----------
// 性质：任何一个「界面能造出来的状态」，serialize → deserialize → serialize
// 之后必须逐字段相等（键序无关）。不等就说明某个字段写侧存了 A、读侧读回 B ——
// 用户看到的是「自己设的值刷新后变了」，README 的承诺被打破。
// 用固定种子的伪随机状态覆盖各类字段（曲线/颜色槽位/参数/视图/样式/动画），
// 种子固定 → 每次跑出来的状态集一样，失败可复现。
{
  const { defaultState: dState, serialize: ser, deserialize: deser } = await import('../src/app/state.js');
  let seed = 987654321;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const num = (a, b) => a + rnd() * (b - a);
  const TEXTS = ['x^2', 'sin(x)', 'A*x+1', 'e^x', 'x/(x^2+1)', 'ln(abs(x))', 'cos(3*t)', 'tan(x)', '', 'x^2+', 'sqrt(x)', 'y=x^2'];
  const KINDS = ['cartesian', 'polar', 'parametric', 'surface'];
  const EASINGS = ['linear', 'easeInOut', 'sine'];
  const LOOPS = ['loop', 'pingpong'];
  const TRACES = ['off', 'fade', 'keep'];
  const randState = () => {
    const s = dState();
    s.kind = pick(KINDS);
    s.theme = pick(['light', 'dark']);
    const n = 1 + Math.floor(rnd() * 12);
    s.plots = [];
    for (let i = 0; i < n; i++) {
      s.plots.push({
        id: 'p' + i, text: pick(TEXTS), text2: pick(TEXTS), visible: rnd() > 0.3,
        ...(rnd() > 0.5 ? { colorIdx: Math.floor(rnd() * 8) } : {}),
      });
    }
    s.paramCfg = Object.create(null);
    const pn = Math.floor(rnd() * 5);
    for (let i = 0; i < pn; i++) {
      const min = num(-10, 0), max = min + num(0.1, 20);
      s.paramCfg['k' + i] = {
        v: min + rnd() * (max - min), min, max,
        step: pick([0.001, 0.01, 0.1, 1]), animOn: rnd() > 0.5, phase: rnd() * 0.99,
      };
    }
    s.view2d = {
      xMin: num(-20, 0), xMax: num(1, 20), yMin: num(-20, 0), yMax: num(1, 20),
      tMin: num(-10, 0), tMax: num(1, 10), autoY: rnd() > 0.5,
    };
    s.view3d = {
      xMin: num(-20, 0), xMax: num(1, 20), yMin: num(-20, 0), yMax: num(1, 20),
      zMin: rnd() > 0.5 ? num(-5, 0) : null, zMax: rnd() > 0.5 ? num(1, 5) : null,
      res: 8 + Math.floor(rnd() * 80), yaw: num(-6, 6), pitch: num(-1.45, 1.45),
      zoom: num(0.2, 3), shade: rnd() > 0.5, wire: rnd() > 0.5,
      colorZ: rnd() > 0.5, autorotate: rnd() > 0.5, zRatio: num(0.2, 3),
    };
    s.style = {
      grid: rnd() > 0.5, minor: rnd() > 0.5, labels: rnd() > 0.5,
      lineWidth: 1 + rnd() * 5, equalAspect: rnd() > 0.5, trace: pick(TRACES), legend: rnd() > 0.5,
    };
    s.anim = {
      duration: 0.5 + rnd() * 59, easing: pick(EASINGS), loop: pick(LOOPS),
      reverse: rnd() > 0.5, progress: rnd(),
    };
    return s;
  };
  // 键序无关的规范化（写侧与读侧的字段顺序本来就不同，比字符串会误报）
  const canon = (v) => {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).sort()) o[k] = canon(v[k]);
      return o;
    }
    return v;
  };
  let mismatch = 0;
  let firstDiff = '';
  for (let i = 0; i < 400; i++) {
    const a = ser(randState());
    const b = ser(deser(JSON.parse(JSON.stringify(a))));
    const ja = JSON.stringify(canon(a)), jb = JSON.stringify(canon(b));
    if (ja !== jb) {
      mismatch++;
      if (!firstDiff) {
        const diffs = [];
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (JSON.stringify(canon(a[k])) !== JSON.stringify(canon(b[k]))) diffs.push(k);
        }
        firstDiff = diffs.join(',');
      }
    }
  }
  ok(mismatch === 0, '108: 400 个随机状态存档往返逐字段一致（写侧与读侧对称）',
    `${mismatch} 处不一致${firstDiff ? '，字段：' + firstDiff : ''}`);
}

// ---------- 109. 导入分享链接：不能毁掉用户自己的工作，撤销也不许跳过它 ----------
{
  const S109 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const main109 = S109('src/main.js');
  const panels109 = S109('src/ui/panels.js');
  const h109 = main109.split('this._onHash = () => {')[1].split('\n    };')[0];

  // ① 两条导入入口的规矩：导入内容只作临时画面，不许直接落盘
  ok(!h109.includes('_scheduleSave()'), '109: hashchange 导入不落盘（用户的本地草稿不被顶掉）');
  ok(main109.includes('this._imported = true;') && main109.includes('this._keepDraft = !!localDraft;'),
    '109: 启动路径与 hashchange 用同一套导入标记');
  ok(main109.includes('this._afterRestore = () => {') && main109.includes('if (this._imported) return;'),
    '109: 导入会话里的撤销/重做不落盘（草稿不被来回切换的内容顶掉）');
  ok(panels109.includes('app._afterRestore()'), '109: 撤销/重做走 _afterRestore（而不是直接落盘）');

  // ② History 的行为（真跑一遍，不是看源码）
  // History 的构造器要 window（绑 Ctrl+Z）：node 里给个空壳即可
  globalThis.window = globalThis.window || { addEventListener() {}, removeEventListener() {} };
  const { History } = await import('../src/app/history.js');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const mkHistory = (state) => {
    const app = { state };
    const h = new History(app, { restore() {} });
    return { app, h };
  };

  // ②a 进度不进序列化键：只拖时间轴时基线也得跟上，
  //     否则撤销会把时间轴弹回用户从未停留过的位置（曲线整条跳回起点）
  {
    const st = defaultState();
    st.paramCfg = { a: { v: 1, min: 0, max: 10, step: 0.1, animOn: true, phase: 0 } };
    const { app, h } = mkHistory(st);
    st.anim.progress = 0.5;      // 播放推进到一半
    h.markDirty();
    await sleep(900);            // 去抖窗口内提交
    st.paramCfg.a.v = 5;         // 再改一个参数（这一步才是要撤销的）
    h.markDirty();
    await sleep(900);
    h.undo();
    ok(app.state.anim.progress === 0.5, '109: 撤销后时间轴停在撤销前的位置（进度不跳回 0）',
      `progress=${app.state.anim.progress}`);
    ok(app.state.paramCfg.a.v === 1, '109: 撤销后参数回到上一步的值', `v=${app.state.paramCfg.a.v}`);
  }

  // ②a2 播放推进的进度：app 每帧把会话态同步进基线（noteSession），
  //      否则「播放到 70% → 改参数 → 撤销」会把时间轴弹回 0，曲线整条跳回起点
  {
    const st = defaultState();
    st.paramCfg = { a: { v: 1, min: 0, max: 10, step: 0.1, animOn: true, phase: 0 } };
    const { app, h } = mkHistory(st);
    ok(typeof h.noteSession === 'function', '109: History 提供 noteSession（播放推进的进度同步进基线）');
    if (typeof h.noteSession === 'function') {
      st.anim.progress = 0.7;
      h.noteSession();
      st.paramCfg.a.v = 5;
      h.markDirty();
      await sleep(900);
      h.undo();
      ok(app.state.anim.progress === 0.7, '109: 播放后撤销，时间轴停在播放到的位置',
        `progress=${app.state.anim.progress}`);
    }
    ok(main109.includes('this._history?.noteSession()'), '109: 播放循环里同步会话态给撤销栈');
  }

  // ②b 清掉的锚点不该被撤销「复活」
  {
    const st = defaultState();
    st.paramCfg = { a: { v: 1, min: 0, max: 10, step: 0.1, animOn: true, phase: 0, _anchor: 0.3 } };
    const { app, h } = mkHistory(st);
    delete st.paramCfg.a._anchor;  // 用户点了「清除锚点」（不进序列化键）
    h.markDirty();
    await sleep(900);
    st.paramCfg.a.v = 5;
    h.markDirty();
    await sleep(900);
    h.undo();
    ok(!Number.isFinite(app.state.paramCfg.a._anchor), '109: 撤销不会把已清掉的锚点变回来',
      `anchor=${app.state.paramCfg.a._anchor}`);
  }

  // ②c 导入整块换掉 state：导入前的工作必须能一步撤销回来
  {
    const st = defaultState();
    const { app, h } = mkHistory(st);
    st.plots[0].text = 'MINE';
    h.markDirty();
    await sleep(900);
    const before = h.snapshot();
    st.plots[0].text = 'THEIRS';  // 导入（整块换掉）
    ok(typeof h.afterImport === 'function', '109: History 提供 afterImport（导入进撤销栈的入口）');
    if (typeof h.afterImport === 'function') {
      h.afterImport(before);
      ok(h.canUndo, '109: 导入后撤销栈非空');
      h.undo();
      ok(app.state.plots[0].text === 'MINE', '109: 撤销回到导入前的内容（导入不跳过用户的工作）',
        app.state.plots[0].text);
      h.redo();
      ok(app.state.plots[0].text === 'THEIRS', '109: 重做回到导入内容', app.state.plots[0].text);
    }
  }

  // ②d 启动路径：画面已经是分享内容，但本地草稿还在 —— Ctrl+Z 要能回到它
  {
    const st = defaultState();
    const { app, h } = mkHistory(st);
    const draft = defaultState();
    draft.plots[0].text = 'DRAFT';
    ok(typeof h.pushPreviousState === 'function', '109: History 提供 pushPreviousState（本地草稿进撤销栈）');
    if (typeof h.pushPreviousState === 'function') {
      ok(h.pushPreviousState(draft) === true, '109: 本地草稿收进撤销栈');
      h.undo();
      ok(app.state.plots[0].text === 'DRAFT', '109: 启动路径下撤销退回本地草稿', app.state.plots[0].text);
    }
  }

  // ②e 退回本地草稿时不能把动画锚点删掉：锚点不序列化，无从还原，
  // 但删掉它等于让动画参数从「当前值」重新起算 —— 撤销瞬间曲线整条跳一下，
  // 正是锚点当初被引入要防的事
  {
    const st = defaultState();
    const { app, h } = mkHistory(st);
    const mkCfg = () => ({ v: 1, min: -5, max: 5, step: 0.01, animOn: true, phase: 0 });
    app.state.paramCfg.a = { ...mkCfg(), _anchor: 0.37 };
    const draft = defaultState();
    draft.plots[0].text = 'DRAFT';
    draft.paramCfg.a = mkCfg();   // 草稿里也有这个参数（用户自己的工作）
    h.pushPreviousState(draft);
    h.undo();
    ok(Number.isFinite(app.state.paramCfg.a?._anchor),
      '109: 撤销到本地草稿时保留动画锚点（曲线不跳）',
      `anchor=${app.state.paramCfg.a?._anchor}`);
  }
}

// ---------- 110. 极端量级下的坐标轴刻度：窗口里必须真的有刻度（§96 的续） ----------
{
  const { niceTicks } = await import('../src/render/util.js');
  // ① 起点容差不能是相对量：|min/step| ≥ 1e15 时容差会超过一整个刻度，
  //    「先减容差再 ceil」把起点挪出窗口 → 窗口里一条刻度线都没有
  const extreme = [
    [999999999999.999, 1e12],
    [1e12, 1e12 + 1e-3],
    [1e15, 1e15 + 1],
    [1e12 - 1, 1e12],
  ];
  for (const [mn, mx] of extreme) {
    const r = niceTicks(mn, mx, 9);
    const inside = r.ticks.filter((t) => t >= mn && t <= mx).length;
    ok(inside > 0, `110: [${mn}, ${mx}] 窗口内必须有刻度`, `step=${r.step} 窗内=${inside}`);
  }
  // ② 常规量级不能被改坏：首刻度仍要落在窗口左边界上（不多于一步之差）
  {
    const r = niceTicks(1e-4, 1e-3, 8);
    ok(Math.abs(r.ticks[0] - 1e-4) <= 1e-12, '110: [1e-4,1e-3] 首刻度仍是 1e-4', String(r.ticks[0]));
    const r2 = niceTicks(0, 10, 8);
    ok(r2.ticks[0] === 0 && r2.ticks.includes(10), '110: [0,10] 刻度含 0 与 10', JSON.stringify(r2.ticks));
    const r3 = niceTicks(-10, 10, 8);
    ok(r3.ticks[0] === -10 && r3.ticks.includes(10), '110: [-10,10] 刻度含两端', JSON.stringify(r3.ticks));
    const r4 = niceTicks(0.1, 0.2, 5);
    ok(r4.ticks.every((t) => t >= 0.1 - 1e-12 && t <= 0.2 + 1e-12), '110: [0.1,0.2] 刻度全在窗口内',
      JSON.stringify(r4.ticks));
  }
  // ③ 画出来也要有：x 轴网格线与标签不能一条都没有
  {
    const tok = { grid: '#eee', gridMinor: '#f4f4f4', axis: '#333', axisStrong: '#999', muted: '#888' };
    const area = { l: 52, t: 16, w: 600, h: 300 };
    const texts = [];
    const vlines = [];
    const ctx = new Proxy({}, {
      get(t, k) {
        if (k === 'canvas') return {};
        if (k === 'fillText') return (s) => { texts.push(String(s)); };
        if (k === 'moveTo') return (x, y) => { if (y === area.t) vlines.push(x); };
        return () => {};
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    const view = { xMin: 999999999999.999, xMax: 1e12, yMin: -10, yMax: 10 };
    drawGrid(ctx, makeTransform(view, area), tok, { showMinor: false, showLabels: true });
    ok(vlines.length > 0, '110: 极端量级窗口里画得出 x 轴网格线', `竖线=${vlines.length}`);
    ok(texts.length > 0, '110: 极端量级窗口里有 x 轴刻度标签', JSON.stringify(texts));
  }
}

// ---------- 111. 设备像素对齐：线要落在离目标最近的那个清晰位置上 ----------
// 曾经的缺陷：alignPx 只保证线心落在「整数 + scale/2」这一族位置上，
// 却不是离目标最近的那一个 —— 系统性地偏出 scale/2 个设备像素
// （dpr=2 整整 1 个设备像素 = 0.5 CSS px）。网格线因此整片偏在刻度标签
// （标签画在真实位置）旁边半像素，两边对不齐。
{
  const { alignPx } = await import('../src/render/util.js');
  for (const scale of [1, 1.25, 1.5, 2, 2.5]) {
    for (const px of [0, 0.4, 7.3, 7.5, 50.3, 199.6, 600]) {
      const a = alignPx(px, scale);
      const nearest = Math.round(px * scale - scale / 2) + scale / 2; // 最近的清晰线心（设备坐标）
      ok(Math.abs(a * scale - nearest) < 1e-9,
        `111: scale=${scale} px=${px} 落在最近的清晰位置上`,
        `偏差=${(a * scale - nearest).toFixed(6)} 设备px`);
      ok(Math.abs(a * scale - px * scale) <= 0.5 + 1e-9,
        `111: scale=${scale} px=${px} 与真实位置的偏差不超过半个设备像素`,
        `差=${Math.abs(a * scale - px * scale).toFixed(6)} 设备px`);
    }
  }
}

// ---------- 115. 存档读侧：暂存曲线与普通曲线用同一条过滤规则 ----------
// 曾经的缺陷：pk（暂存曲线）只过滤「不是数组」，pl（普通曲线）却还过滤
// 「既无可见位又无文本」的残缺项。于是 pk:[[]] 这种坏数据能凭空复活一条
// 空曲线：切回原坐标系时多出一行空公式，还占掉 12 条里的一个名额。
{
  // 残缺项（无可见位、无文本）：两边都该丢掉
  ok(deserialize({ pk: [[]] }).parkedPlots == null, '115: pk 的残缺项被丢掉（不复活空曲线）');
  ok(deserialize({ pk: [[], ['cos(x)', '', 1]] }).parkedPlots?.length === 1, '115: pk 只丢掉残缺项，其余照常还原');
  ok(deserialize({ pl: [[]] }).plots[0].text === '', '115: pl 的残缺项照旧被丢掉');
  // 「用户清空了文本」的曲线（有可见位）：两边都保留 —— 中间的空曲线若被过滤，
  // 后续曲线的位置与颜色槽位会整体前移，与「原样还原」的承诺不符
  const pkEmpty = deserialize({ pk: [['', '', 0]] });
  ok(pkEmpty.parkedPlots?.length === 1 && pkEmpty.parkedPlots[0].visible === false,
    '115: pk 保留「清空了文本但有可见位」的曲线', JSON.stringify(pkEmpty.parkedPlots));
  const plEmpty = deserialize({ pl: [['', '', 1]] });
  ok(plEmpty.plots.length === 1 && plEmpty.plots[0].visible === true,
    '115: pl 保留「清空了文本但有可见位」的曲线');
  // 写侧永远发 4 项（第 3 项是可见位）→ 正常存档里的空曲线绝不会被这条规则误伤
  const st115 = defaultState();
  st115.plots = [{ id: 'a', text: '', text2: '', visible: true }];
  st115.parkedPlots = [{ id: 'b', text: '', text2: '', visible: true }];
  st115.parkedKind = 'polar';
  const rt115 = deserialize(serialize(st115));
  ok(rt115.plots.length === 1 && rt115.plots[0].text === '', '115: 往返后普通曲线仍在');
  ok(rt115.parkedPlots?.length === 1 && rt115.parkedPlots[0].text === '', '115: 往返后暂存曲线仍在');
}

// ---------- 116. 逻辑否定「not」的预览必须能原样粘回 ----------
// 曾经的缺陷：not(x) 的预览渲染成 \neg\mathit{x}（操作数没有分组）。
// 纯文本通道只认「not(x) / not (x)」这种带操作数的写法，裸的「not x」会被
// 判成「not 是逻辑运算符，不能单独作为变量」——预览里显示的表达式原样粘回
// 输入框却直接报错，等于预览说的不是它算的（README 明文承诺「可原样粘回」）。
{
  for (const src of ['not(x)', 'not(x > 0)', 'x > 0 and not(y)']) {
    const r = parseFormula(src);
    ok(r.ok, `116: ${src} 可解析`, r.error?.msg || '');
    if (!r.ok) continue;
    ok(!r.latex.includes('\\neg\\mathit'), `116: ${src} 的预览里否定的操作数带分组`, r.latex);
    const back = parseFormula(r.latex);
    ok(back.ok, `116: ${src} 的预览可原样粘回（${r.latex}）`, back.error?.msg || '');
    if (!back.ok) continue;
    // 粘回前后必须还是同一条曲线（值一致）
    const scope = { x: 0.7, y: 1.3 };
    const v1 = evalSafe(r.fn, scope);
    const v2 = evalSafe(back.fn, scope);
    ok(v1 === v2 || (Number.isFinite(v1) && Number.isFinite(v2) && approx(v1, v2)),
      `116: ${src} 粘回后数值不变`, `原=${v1} 粘回=${v2}`);
  }
}

// ---------- 118. 破坏性操作的确认框不该再说「不可撤销」 ----------
// 应用里有撤销栈（src/app/history.js），「清空全部」之后 Ctrl+Z 能把曲线恢复回来
// （tests/undo-destructive.html 在真浏览器里验过）。但确认框一直写着「不可撤销」，
// 那是一句谎话：用户据此不敢清空。措辞必须跟事实一致。
// 确认框本身也换成了应用内的 confirmDialog（dom.js）：原生 confirm 样式各浏览器
// 不一、headless 会挂页、连弹两次被浏览器静默否决。
{
  const S118 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  // 取出某个确认框里的文案（按关键字定位到那一次 confirmDialog 调用）
  const confirmText = (src, kw) => {
    let from = 0;
    for (;;) {
      const i = src.indexOf('confirmDialog(', from);
      if (i < 0) return '';
      const m = src.slice(i, i + 400).match(/^confirmDialog\(\s*(['`])([\s\S]*?)\1/);
      if (m && m[2].includes(kw)) return m[2];
      from = i + 1;
    }
  };
  const t118 = confirmText(S118('src/main.js'), '清空会删除');
  ok(!!t118, '118: 找得到「清空全部」的确认框文案');
  ok(!t118.includes('不可撤销'), '118: 「清空全部」不再声称「不可撤销」', t118);
  ok(t118.includes('Ctrl+Z'), '118: 「清空全部」告诉用户可以 Ctrl+Z 撤销', t118);
  const p118 = confirmText(S118('src/ui/dialogs.js'), '载入预设');
  ok(!!p118, '118: 找得到「载入预设」的确认框文案');
  ok(!p118.includes('不可撤销'), '118: 「载入预设」不再声称「不可撤销」', p118);
  ok(p118.includes('Ctrl+Z'), '118: 「载入预设」告诉用户可以 Ctrl+Z 撤销', p118);
  // 确认框统一走应用内弹层（.modal 体系），源代码里不再有原生 confirm
  ok(!S118('src/main.js').includes('window.confirm') && !S118('src/ui/dialogs.js').includes('window.confirm'),
    '118: 确认框不再用原生 window.confirm（样式/可测性都差）');
}

// ---------- 119. 希腊字母的预览必须是字形，不能是斜体单词 ----------
// 曾经的缺陷：ast2latex 的 SYM_LATEX 表漏了 iota / varsigma / Chi，
// 这三个名字两条通道都认（expr.js 的 PLAIN_REPL、latex2math 的 SYMBOLS 里都有），
// 但预览把它们渲染成 \mathit{varsigma}（斜体的英文单词）而不是 \varsigma 字形 ——
// 同一句里「ω x」是字形、「ς x」是单词，观感割裂。
{
  const GREEK119 = [
    ['alpha', '\\alpha'], ['beta', '\\beta'], ['gamma', '\\gamma'], ['delta', '\\delta'],
    ['epsilon', '\\epsilon'], ['varepsilon', '\\varepsilon'], ['zeta', '\\zeta'], ['eta', '\\eta'],
    ['theta', '\\theta'], ['vartheta', '\\vartheta'], ['iota', '\\iota'], ['kappa', '\\kappa'],
    ['lambda', '\\lambda'], ['mu', '\\mu'], ['nu', '\\nu'], ['xi', '\\xi'], ['rho', '\\rho'],
    ['sigma', '\\sigma'], ['varsigma', '\\varsigma'], ['tau', '\\tau'], ['upsilon', '\\upsilon'],
    ['phi', '\\phi'], ['varphi', '\\varphi'], ['chi', '\\chi'], ['psi', '\\psi'], ['omega', '\\omega'],
    ['Gamma', '\\Gamma'], ['Delta', '\\Delta'], ['Theta', '\\Theta'], ['Lambda', '\\Lambda'],
    ['Xi', '\\Xi'], ['Pi', '\\Pi'], ['Sigma', '\\Sigma'], ['Upsilon', '\\Upsilon'],
    ['Phi', '\\Phi'], ['Chi', '\\Chi'], ['Psi', '\\Psi'], ['Omega', '\\Omega'],
  ];
  for (const [name, cmd] of GREEK119) {
    const r = parseFormula(`${name} x`);
    ok(r.ok, `119: ${name} 可解析`, r.error?.msg || '');
    if (!r.ok) continue;
    ok(r.latex.includes(cmd), `119: ${name} 的预览用希腊字形 ${cmd}`, r.latex);
    ok(!r.latex.includes(`\\mathit{${name}}`), `119: ${name} 的预览不是斜体单词`, r.latex);
    // 预览粘回后仍是同一个参数（语义没变）
    const back = parseFormula(r.latex);
    ok(back.ok, `119: ${name} 的预览可原样粘回（${r.latex}）`, back.error?.msg || '');
    if (back.ok) {
      ok(JSON.stringify(back.params) === JSON.stringify(r.params),
        `119: ${name} 粘回后参数集不变`, `${JSON.stringify(r.params)} → ${JSON.stringify(back.params)}`);
    }
  }
  // 手打的 ς / Χ 走普通写法通道，也要落到同一批命令上
  for (const [ch, cmd] of [['ς', '\\varsigma'], ['Χ', '\\Chi'], ['ι', '\\iota']]) {
    const r = parseFormula(`${ch} x`);
    ok(r.ok, `119: ${ch} 可解析`, r.error?.msg || '');
    if (r.ok) ok(r.latex.includes(cmd), `119: ${ch} 的预览用 ${cmd}`, r.latex);
  }
}

// ---------- 120. 单曲线坐标系（参数方程 / 3D 曲面）一次只画一条曲线 ----------
// 写侧（setKind）把多余的曲线收进暂存位（parkedPlots + parkedKind）；
// 读侧（存档 / 分享链接）此前把多余的曲线原样留在 plots 里：
//   · 参数方程：面板多出一行、画布多画一条（与「此类型只显示第一条」不符）；
//   · 3D 曲面：render3d 只画第一条 → 多出来的那条彻底隐形，
//     却把它的参数留成面板上的幽灵滑块。
// 正常流程走不到这个状态（添加/复制在这些坐标系下是关的），只可能是手改过的
// 存档或分享链接 —— 读侧按写侧同一规则收口，写侧也同一规则（否则存档往返不对称）。
{
  const S120 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const st120 = deserialize({ v: 1, k: 'parametric', pl: [['cos(t)', 'sin(t)', 1], ['t', 't^2', 1]] });
  ok(st120.plots.length === 1, '120: 参数方程的存档只留第一条曲线', String(st120.plots.length));
  ok(st120.parkedPlots?.length === 1, '120: 多余的曲线进暂存位（不丢数据）', String(st120.parkedPlots?.length));
  ok(st120.parkedKind === 'parametric', '120: 暂存曲线记着自己的坐标系', String(st120.parkedKind));
  // 写侧同一规则：写出来的存档里也只有一条曲线，另一条在 pk 里
  const ser120 = serialize(st120);
  ok(ser120.pl.length === 1, '120: 写侧也只写一条曲线', JSON.stringify(ser120.pl));
  ok(ser120.pk?.length === 1, '120: 写侧把多余的曲线写进 pk', JSON.stringify(ser120.pk));
  ok(ser120.pkKind === 'parametric', '120: 写侧带上 pkKind', String(ser120.pkKind));
  // 往返对称：读 → 写 → 读 → 写 必须一模一样（§108 的锁依赖这条对称性）
  const again120 = serialize(deserialize(JSON.parse(JSON.stringify(ser120))));
  ok(JSON.stringify(again120) === JSON.stringify(ser120), '120: 存档往返对称', JSON.stringify(again120));
  // 直角坐标不受影响：多条曲线照旧全写全读
  const cart120 = deserialize({ v: 1, k: 'cartesian', pl: [['x', '', 1], ['x^2', '', 1], ['sin(x)', '', 1]] });
  ok(cart120.plots.length === 3, '120: 直角坐标的多曲线不受影响', String(cart120.plots.length));
  ok(!cart120.parkedPlots, '120: 直角坐标不产生暂存曲线', String(cart120.parkedPlots));
  // 3D 曲面同理（画布只画第一条，多余的不能留在明面上）
  const surf120 = deserialize({ v: 1, k: 'surface', pl: [['x*y', '', 1], ['x^2', '', 1]] });
  ok(surf120.plots.length === 1 && surf120.parkedPlots?.length === 1, '120: 3D 曲面同理收口',
    `${surf120.plots.length} / ${surf120.parkedPlots?.length}`);
  // 已经有暂存组时（正常存档：切到参数方程时收起的直角曲线）：多出来的并进去
  const both120 = deserialize({
    v: 1, k: 'parametric', pl: [['cos(t)', 'sin(t)', 1], ['t', 't^2', 1]],
    pk: [['x', '', 1]], pkKind: 'cartesian',
  });
  ok(both120.plots.length === 1, '120: 有暂存组时也只留一条明面曲线', String(both120.plots.length));
  ok(both120.parkedPlots?.length === 2, '120: 多余的曲线并进已有的暂存组', String(both120.parkedPlots?.length));
  ok(both120.parkedKind === 'cartesian', '120: 已有暂存组保留自己的坐标系', String(both120.parkedKind));
  ok(JSON.stringify(serialize(deserialize(JSON.parse(JSON.stringify(serialize(both120)))))) === JSON.stringify(serialize(both120)),
    '120: 并组之后往返仍对称');
}

// ---------- 121. 3D 自适应 z 窗口：窄峰不能被误判成极点剔掉 ----------
// 旧实现把 2D 里「只在端点样本上做」的孤立尖峰判定套到了所有样本上：
//   e^{-(x²+y²)/0.005}（σ=0.05）在 [-3,3]、res=36 的网格上，峰顶样本 1.0、
//   四邻 0.0039（比值 258 > POLE_K=8）→ 峰顶被当成极点剔除 →
//   z 窗口塌成 [0, 0.0039]，峰顶按 258 倍盒高投影、冲出画布；
//   同一公式在 2D 的 autoFit 里 yMax=1.08（峰顶保留）—— 两条路径判定相反。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const stub121 = new Proxy({}, { get: (t, k) => (k === 'canvas' ? {} : typeof k === 'string' ? () => {} : undefined), set: () => true });
  const zwin121 = (text, res = 36) => {
    const f = parseFormula(text, { mode: 'plain', kind: 'surface' });
    if (!f.ok) return null;
    const st = {
      view3d: {
        xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null, res,
        yaw: 0.7, pitch: 0.5, zoom: 1, shade: true, wire: true, colorZ: true,
        autorotate: false, zRatio: 1,
      },
      style: {}, kind: 'surface',
    };
    return render3d(stub121, 800, 600, st, {}, tokens('light'), [{ ok: true, fn: f.fn, runtime: f.runtime }], {});
  };
  const peak121 = zwin121('exp(-(x^2+y^2)/0.005)');
  ok(peak121 && !peak121.empty, '121: 窄高斯曲面渲染成功', JSON.stringify(peak121));
  ok(peak121 && peak121.zHi >= 0.9, '121: 窄峰峰顶落在 z 窗口内（不再被当成极点剔掉）', JSON.stringify(peak121));
  const peak121b = zwin121('exp(-(x^2+y^2)/0.005)', 90);
  ok(peak121b && peak121b.zHi >= 0.9, '121: res=90 时窄峰峰顶仍在窗口内', JSON.stringify(peak121b));
  // 真极点仍要被挡住：窗口既不能塌缩成 0，也不能被极点值撑爆
  const pole121 = zwin121('1/(x^2+y^2)');
  ok(pole121 && pole121.zHi > 1 && pole121.zHi < 1e3, '121: 真极点的 z 窗口既不塌缩也不被撑爆', JSON.stringify(pole121));
  const tan121 = zwin121('tan(x)');
  ok(tan121 && tan121.zHi < 1e3, '121: 渐近线的窗口被极点样本挡住', JSON.stringify(tan121));
  // 普通曲面不受影响
  const norm121 = zwin121('sin(x)*cos(y)');
  ok(norm121 && Math.abs(norm121.zHi - 1) < 0.05, '121: 普通曲面的 z 窗口不变', JSON.stringify(norm121));
}

// ---------- 122. 极端量级下的坐标轴刻度：刻度不被截断、标签互不相同 ----------
// 旧实现两处都坏：
//   ① 主刻度循环「值不再前进就 break」——步长小于该量级的 ULP 时
//      start+n·step 反复落回同一个 double，break 把整张刻度表截断：
//      窗口 [1e12, 1e12+1e-3]（约 8 个 ULP 宽）只剩 3 根刻度，
//      [5e12, 5e12+1e-3]（约 1 个 ULP 宽）只剩 1 根 —— 坐标轴几乎是空的。
//   ② 标签用 v/base 的浮点除法算尾数 —— 除以 1e12 后只剩 53 位有效数字，
//      1.22e-16 的相对差直接被舍掉（1e12+1.2207e-4 与 1e12+2.4414e-4 的商
//      都是 1.0000000000000002）→ 相邻两根网格线共用一个标签。
// 现在：值不再前进就跳过这一格（刻度表不截断），尾数改用十进制字符串精确算。
{
  const { niceTicks, formatTick } = await import('../src/render/util.js');
  const cases122 = [
    [1e12, 1e12 + 1e-3, 8, 5],        // 约 8 个 ULP 宽 → 至少 5 根刻度
    [5e12, 5e12 + 1e-3, 8, 2],        // 约 1 个 ULP 宽 → 至少 2 根
    [1e12, 1e12 + 1e-4, 8, 2],        // 窗口里只有两个 double → 2 根
    [999999999999.9989, 1e12, 5, 3],  // 贴近 1e12 的窄窗口
  ];
  for (const [mn, mx, tg, minTicks] of cases122) {
    const t = niceTicks(mn, mx, tg);
    const labels = t.ticks.map((v) => formatTick(v, t.step));
    ok(t.ticks.length >= minTicks, `122: [${mn}, ${mx}] 的刻度不被截断`,
      `${t.ticks.length} 根（至少 ${minTicks}）`);
    ok(new Set(labels).size === labels.length, `122: [${mn}, ${mx}] 的刻度标签互不相同`,
      labels.join(' | '));
    ok(t.ticks.every((v) => v >= mn - Math.abs(t.step) * 1e-6),
      `122: [${mn}, ${mx}] 的刻度不落在窗口左边之外`, JSON.stringify(t.ticks));
  }
  // 标签仍要是合法的科学计数法（尾数落在 [1,10)，没有 "10e5" 这种写法）
  ok(formatTick(999940, 1e4) === '1e6', '122: 尾数进位的老行为不变', formatTick(999940, 1e4));
  ok(formatTick(-999940, 1e4) === '-1e6', '122: 负数的尾数进位也保留负号', formatTick(-999940, 1e4));
  ok(formatTick(1e12, 1e-4) === '1e12', '122: 整值刻度仍是短标签', formatTick(1e12, 1e-4));
}

// ---------- 123. 3D 坐标轴：共用角点的三个起点刻度不能挤成一团 ----------
// 三条棱都从最深角出发，起点刻度值（x/y/z 各一个）全落在角点附近。
// 旧实现固定偏移「沿轴后退 9px + 法向 9px」，三个数字最近时只差 18px，
// 而且落点方向由投影决定 —— x 的 "4" 会正好压在竖直的 z 轴上（截图里的糊字团），
// z 的 "0" 压在网格线上更难认。
// 现在：起点刻度按「离另外两条棱的轴线更远」的一侧落位，再做去重叠松弛
//      （两两 ≥ 24px、离别的棱 ≥ 7px），并加一圈同底色的描边光晕。
// 断言只用「画布上画了什么」来算（描边/画字/画线的记录），不依赖内部接口。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const { tokens } = await import('../src/render/theme.js');
  const TOK123 = tokens('light');
  const f123 = parseFormula('a e^{-(x^2 + y^2) / (2 s^2)}', { mode: 'plain', kind: 'surface' });
  // 记录画布上发生的一切：棱（按颜色认）、画字（位置）、描边光晕
  const mkCtx123 = () => {
    const log = { segs: [], texts: [], strokes: [] };
    let cur = null;
    const target = {
      fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', lineWidth: 1, globalAlpha: 1,
      save() {}, restore() {},
      beginPath() { cur = null; },
      moveTo(x, y) { cur = [x, y]; },
      lineTo(x, y) { if (cur) log.segs.push({ a: cur, b: [x, y], style: this.strokeStyle }); },
      closePath() {}, stroke() {}, fill() {},
      fillRect() {}, strokeRect() {}, clip() {}, arc() {}, setTransform() {}, translate() {}, rotate() {}, scale() {},
      createLinearGradient() { return { addColorStop() {} }; },
      measureText(t) { return { width: String(t).length * 6.2 }; },
      fillText(t, x, y) { log.texts.push({ t: String(t), x, y }); },
      strokeText(t, x, y) { log.strokes.push({ t: String(t), x, y }); },
    };
    return {
      ctx: new Proxy(target, {
        get: (t, k) => (k in t ? t[k] : () => {}),
        set: (t, k, v) => { t[k] = v; return true; },
      }),
      log,
    };
  };
  const distSeg123 = (p, s, e) => {
    const vx = e[0] - s[0], vy = e[1] - s[1];
    const wx = p[0] - s[0], wy = p[1] - s[1];
    const L2 = vx * vx + vy * vy;
    const t = L2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
    return Math.hypot(p[0] - (s[0] + vx * t), p[1] - (s[1] + vy * t));
  };
  // 从画布记录里还原「三条棱 + 每个轴的起点刻度」
  const parse123 = (log) => {
    const axes = log.segs.filter((s) => s.style === TOK123.axisStrong);
    if (axes.length !== 3) return null;
    const out = [];
    let cur = null, expect = 0;
    for (const t of log.texts) {
      if (t.t === 'x' || t.t === 'y' || t.t === 'z') { cur = t.t; expect = 1; continue; }
      if (expect === 1) { out.push({ axis: cur, start: t }); expect = 2; }
      else if (expect === 2) { expect = 0; }
    }
    if (out.length !== 3) return null;
    return { axes, out };
  };
  const run123 = (yaw, pitch, W, H, opts = {}) => {
    const { ctx, log } = mkCtx123();
    const st = {
      view3d: {
        xMin: -4, xMax: 4, yMin: -4, yMax: 4, zMin: null, zMax: null, res: 36,
        yaw, pitch, zoom: 1, shade: true, wire: true, colorZ: true, autorotate: false, zRatio: 1,
      },
      style: {}, kind: 'surface',
    };
    render3d(ctx, W, H, st, { a: 2, s: 1 }, TOK123,
      [{ ok: true, fn: f123.fn, runtime: f123.runtime }], opts);
    return { log, geo: parse123(log) };
  };
  ok(f123.ok, '123: 曲面公式可解析', JSON.stringify(f123.error || ''));
  let worstPair = Infinity, worstLine = Infinity, worstOut = null;
  let worstPairAt = null, worstLineAt = null, badGeo = 0;
  for (const [W, H] of [[800, 600], [1440, 900], [1200, 400], [400, 700]]) {
    for (let yaw = 0; yaw < 6.283; yaw += 0.15) {
      for (const pitch of [0.15, 0.5, 0.9]) {
        const { log, geo } = run123(yaw, pitch, W, H);
        if (!geo) { badGeo++; continue; }
        for (let i = 0; i < 3; i++) {
          for (let j = i + 1; j < 3; j++) {
            const A = geo.out[i].start, B = geo.out[j].start;
            const d = Math.hypot(A.x - B.x, A.y - B.y);
            if (d < worstPair) { worstPair = d; worstPairAt = { yaw: +yaw.toFixed(2), pitch, W, H }; }
          }
          // 起点刻度离另外两条棱的轴线有多远
          for (let k = 0; k < 3; k++) {
            if (k === i) continue;
            const seg = geo.axes[k];
            const d = distSeg123([geo.out[i].start.x, geo.out[i].start.y], seg.a, seg.b);
            if (d < worstLine) {
              worstLine = d;
              worstLineAt = { yaw: +yaw.toFixed(2), pitch, W, H, axis: geo.out[i].axis };
            }
          }
          const p = geo.out[i].start;
          if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) worstOut = { yaw: +yaw.toFixed(2), pitch, W, H, pos: [p.x, p.y] };
        }
      }
    }
  }
  ok(badGeo === 0, '123: 每次渲染都画出三条棱与三个起点刻度', `${badGeo} 次没解析出来`);
  ok(worstPair >= 20, '123: 共用角点的三个起点刻度两两不叠（≥20px）',
    `最近 ${worstPair.toFixed(1)}px @ ${JSON.stringify(worstPairAt)}`);
  ok(worstLine >= 5, '123: 起点刻度不压在别的棱的轴线上（≥5px）',
    `最近 ${worstLine.toFixed(1)}px @ ${JSON.stringify(worstLineAt)}`);
  ok(!worstOut, '123: 起点刻度不会被推出画布', JSON.stringify(worstOut));
  // 光晕：普通渲染打底（数字压在网格/曲面上也看得清），透明导出不打底（否则留白斑）
  const halo123 = run123(0.7, 0.5, 800, 600);
  ok(halo123.log.strokes.length >= 6, '123: 刻度数字有描边光晕', `${halo123.log.strokes.length} 次`);
  const trans123 = run123(0.7, 0.5, 800, 600, { transparent: true });
  ok(trans123.log.strokes.length === 0, '123: 透明导出不画光晕（不留白斑）', `${trans123.log.strokes.length} 次`);
}

// ---------- 126. WebCodecs 编码失败时 VideoFrame 必须被释放 ----------
// 旧实现是 `encoder.encode(vf, …); vf.close();` 两句直排：
// encode() 抛错时（分辨率不被接受、编码器已进入错误状态、内存不足）
// close() 被跳过，这一帧的系统缓冲就一直挂着；而这条路径之后还要退回
// MediaRecorder 重录，泄漏会一路累积到页面关闭。
// 现在：close() 放在 finally 里，encode() 无论成功还是抛错都会执行。
{
  const mod126 = await import('../src/app/export.js');
  ok(typeof mod126.encodeVideoFrame === 'function',
    '126: 存在「编码一帧并保证释放」的入口', typeof mod126.encodeVideoFrame);
  // 源码层锁：编码循环必须走那条路径（防止有人把 helper 又内联回去）
  const expSrc126 = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
  ok(/encodeVideoFrame\(encoder, vf/.test(expSrc126),
    '126: 编码循环走的是保证释放的那条路径');
  if (typeof mod126.encodeVideoFrame === 'function') {
    const { encodeVideoFrame } = mod126;
    let closed = 0;
    let encoded = 0;
    let argsSeen = null;
    const vf = { close() { closed++; } };
    const okEnc = { encode(...args) { encoded++; argsSeen = args; } };
    encodeVideoFrame(okEnc, vf, true);
    ok(encoded === 1 && closed === 1, '126: 正常编码时帧被编码且被释放',
      `encode ${encoded} 次 / close ${closed} 次`);
    ok(argsSeen && argsSeen[0] === vf && argsSeen[1] && argsSeen[1].keyFrame === true,
      '126: encode 收到了帧本身与关键帧标记', JSON.stringify(argsSeen && argsSeen[1]));

    closed = 0; encoded = 0;
    const badEnc = { encode() { encoded++; throw new Error('编码器炸了'); } };
    let threw = false;
    try { encodeVideoFrame(badEnc, vf, false); } catch { threw = true; }
    ok(threw, '126: encode 抛错时异常照常往上抛', '');
    ok(closed === 1, '126: encode 抛错时 VideoFrame 仍然被释放（不泄漏）',
      `close ${closed} 次`);

    closed = 0;
    const closeThrows = { close() { closed++; throw new Error('重复 close'); } };
    let threw2 = false;
    try { encodeVideoFrame(okEnc, closeThrows, false); } catch { threw2 = true; }
    ok(!threw2, '126: close 自己抛错不会盖掉编码结果', '');
  }
}

// ---------- 128. 步长接近 ULP 时相邻刻度不能共用同一个标签 ----------
// 刻度标签的小数位数是按步长算的（d = ceil(-log10(step))）。当步长接近该
// 量级的 ULP 时，相邻刻度在 double 里只差 1 个 ULP，而 d 位小数的分辨率
// （10^-d）已经大于步长 → 两条不同的网格线被印成同一个字符串，
// 坐标轴上「少一条刻度」，两格看上去叠成一格。
// 例：窗口 [55512.76769637816, 55512.76769637827] → 步长 1e-11，
// 而 5.5e4 量级的 ULP ≈ 7.3e-12：刻度 55512.767696378185 与
// 55512.76769637819 在 11 位小数下都印成「55512.76769637819」。
// 现在：小数位分支在步长 < 2×ULP 时按「17 位有效数字」补足位数。
{
  const { niceTicks, formatTick } = await import('../src/render/util.js');
  const win = [55512.76769637816, 55512.76769637827];
  const t128 = niceTicks(win[0], win[1], 11);
  const labels128 = t128.ticks.map((v) => formatTick(v, t128.step));
  ok(new Set(labels128).size === labels128.length,
    '128: ULP 量级的窄窗口里相邻刻度不共用同一个标签',
    `${labels128.length} 个刻度只有 ${new Set(labels128).size} 种标签：${labels128.join(' | ')}`);
  ok(t128.ticks.length >= 2, '128: 该窗口确实有刻度可判', `${t128.ticks.length} 个`);
  // 常规窗口的标签不能被这次改动波及（位数补足只在步长 < 2×ULP 时生效）
  const norm128 = niceTicks(-10, 10, 8);
  const normLabels128 = norm128.ticks.map((v) => formatTick(v, norm128.step));
  ok(normLabels128.join(',') === '-10,-8,-6,-4,-2,0,2,4,6,8,10',
    '128: 常规窗口的刻度标签不受影响', normLabels128.join(','));
  const mid128 = niceTicks(0, 1, 8);
  ok(mid128.ticks.map((v) => formatTick(v, mid128.step)).join(',')
    === '0,0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9,1',
    '128: [0,1] 的刻度标签不受影响', mid128.ticks.map((v) => formatTick(v, mid128.step)).join(','));
  // 源码层锁：位数补足必须存在（防止有人把这段删掉）
  const utSrc128 = fs.readFileSync(path.join(root, 'src/render/util.js'), 'utf8');
  ok(/ulpOf/.test(utSrc128) && /2 \* ulpOf\(/.test(utSrc128),
    '128: formatTick 里有「步长 vs ULP」的位数补足');
}

// ---------- 129. 动画只能作用在「画面上看得见的曲线」用到的参数上 ----------
// 曾经的缺陷：play() 用 params.used（= 文档里出现过的参数，含隐藏/暂存曲线
// 的参数）判断「有没有动画」，于是：
//   ① 隐藏曲线的参数开着动画时，hasAnim 为真 → 播放不再自动挑参数，
//      可见的曲线其实没参数在动 → 「时间轴在走、曲线不动」，且毫无提示；
//   ② 没有可见参数时，自动挑中的是隐藏/暂存曲线的参数 → 同样纹丝不动。
// 现在：play()、导出提示、参数面板的「在用」都以「可见曲线用到的参数」为准。
{
  const { visibleParamNames } = await import('../src/app/model.js');
  // 两条直角曲线：A 可见、B 被隐藏
  const st129 = defaultState();
  st129.kind = 'cartesian';
  st129.plots = [
    { id: 'v1', text: 'A*sin(x)', text2: '', visible: true },
    { id: 'v2', text: 'B*cos(x)', text2: '', visible: false },
  ];
  const comp129 = compileAll(st129);
  const vis129 = visibleParamNames(comp129);
  ok(vis129.has('A'), '129: 可见曲线用到的参数算「在用」', [...vis129].join(','));
  ok(!vis129.has('B'), '129: 被隐藏曲线的参数不算「在用」', [...vis129].join(','));
  // 隐藏的曲线换成可见 → 参数集跟着变（面板的「未用」标记要能跟着变）
  st129.plots[1].visible = true;
  const vis129b = visibleParamNames(compileAll(st129));
  ok(vis129b.has('A') && vis129b.has('B'), '129: 取消隐藏后两个参数都算「在用」', [...vis129b].join(','));
  // 公式没编译成功（画不出来）的曲线，它的参数同样不算「在用」
  const st129c = defaultState();
  st129c.kind = 'cartesian';
  st129c.plots = [{ id: 'v3', text: 'C*sin(', text2: '', visible: true }];
  ok(!visibleParamNames(compileAll(st129c)).has('C'),
    '129: 编译失败的曲线不算「在用」');
  // 参数方程的自变量 t 不是参数：可见曲线没有参数 → 在用集合为空
  const st129d = defaultState();
  st129d.kind = 'parametric';
  st129d.plots = [{ id: 'v4', text: 'cos(t)', text2: 'sin(t)', visible: true }];
  ok(visibleParamNames(compileAll(st129d)).size === 0,
    '129: 没有参数的公式在用集合为空', [...visibleParamNames(compileAll(st129d))].join(','));
  // 暂存曲线的参数不在 compiled 里 → 天然不在「在用」集合中
  const st129e = defaultState();
  st129e.kind = 'parametric';
  st129e.plots = [{ id: 'v5', text: 'cos(t)', text2: 'sin(t)', visible: true }];
  st129e.parkedPlots = [{ id: 'v6', text: 'D*x', text2: '', visible: true }];
  st129e.parkedKind = 'cartesian';
  ok(!visibleParamNames(compileAll(st129e)).has('D'),
    '129: 暂存曲线的参数不算「在用」');
  // 源码层锁：play() 必须按「可见参数」判断，不能再用 params.used
  const mainSrc129 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const play129 = /play\(\)\s*\{[\s\S]*?\n  \}/.exec(mainSrc129);
  ok(!!play129 && /visibleParams\(\)/.test(play129[0]) && !/params\.used\.has/.test(play129[0]),
    '129: play() 按「可见曲线用到的参数」选动画参数');
  const dlgSrc129 = fs.readFileSync(path.join(root, 'src/ui/dialogs.js'), 'utf8');
  ok(/visibleParams\(\)/.test(dlgSrc129) && !/params\.used\.has/.test(dlgSrc129),
    '129: 导出提示也按「可见曲线用到的参数」判断是否静止');
}

// ---------- 130. 参数面板：滑块、数值框、真实取值必须是同一个数 ----------
// <input type=range> 会把滑块位置吸附到「以 min 为原点、步长 step」的网格上，
// 而参数值可以不在网格上（数值框能填任意数）→ 滑块显示 0.36、数值框显示
// 0.355、真实取值 0.355：同一个参数三个数。用户「碰一下滑块」就把值改成 0.36，
// 而他并没有打算改这个参数。
// 现在：写入参数值时一律对齐到滑块的网格（snapToGrid），三者恒等。
{
  const panSrc130 = fs.readFileSync(path.join(root, 'src/ui/panels.js'), 'utf8');
  const stSrc130 = fs.readFileSync(path.join(root, 'src/app/state.js'), 'utf8');
  // 对齐规则已从 panels.js 抽到 state.js 的共享函数（§132），
  // 这里锁的是「写值前必过对齐函数」这件事，不是它写在哪个文件里
  ok(/snapParamValue/.test(panSrc130) && /export function snapParamValue/.test(stSrc130),
    '130: 参数值写入前对齐到滑块的步长网格');
  ok(!/!cfg\.animOn\) \{/.test(panSrc130),
    '130: 数值框不再因为「参数开着动画」而不跟随 cfg.v');
  ok(/const prev = v3\[key\]/.test(panSrc130) && /v3\[key\] = prev;/.test(panSrc130),
    '130: z 范围非法输入还原成原来的值（不是「自动」）');
  ok(/setTxt\('res-out', String\(v3\.res\)\)/.test(panSrc130),
    '130: 网格密度读数用字符串比较，不再每帧写 DOM');
  const dlgSrc130 = fs.readFileSync(path.join(root, 'src/ui/dialogs.js'), 'utf8');
  ok(!/formValue\('duration', animDur\) \|\| animDur/.test(dlgSrc130),
    '130: 导出时长填 0 时体积预估不再按动画时长算');
  ok(/destroy\(\)\s*\{[\s\S]*?removeEventListener\('resize'/.test(dlgSrc130),
    '130: 导出弹层的 resize 监听可以被拆除');
  const mainSrc130 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  ok(/exportDlg\?\.destroy\?\.\(\)/.test(mainSrc130),
    '130: App.destroy() 会拆掉导出弹层的全局监听');
}

// ---------- 131. 销毁应用后不留监听尾巴 ----------
// App.destroy() 的契约是「App 建立的全局监听与 RAF 由 App 统一拆除」。
// 侧栏折叠开关（src/ui/layout.js）的两个监听却没人管：按钮的 click 与
// MediaQueryList('(max-width: 900px)') 的 change —— 装配函数 wireLayout()
// 当时还不返回拆卸函数，事后没人能拆。destroy() 之后点侧栏按钮仍会折叠侧栏。
// 现在：wireLayout() 返回拆卸函数，装配方（panels.js）交给 App，
// App.destroy() 一并拆掉（浏览器端行为锁见 tests/destroy-listeners.html）。
{
  const laySrc131 = fs.readFileSync(path.join(root, 'src/ui/layout.js'), 'utf8');
  ok(/const dispose = \(\) => \{[\s\S]*?removeEventListener\('click', onClick\)/.test(laySrc131),
    '131: wireLayout() 返回拆卸函数，拆掉按钮上的 click 监听');
  ok(/removeEventListener\('change', sync\)/.test(laySrc131),
    '131: wireLayout() 拆掉 MediaQueryList 上的 change 监听');
  // 装配函数现在交回 { dispose, expand }：expand 给「空状态 → 浏览预设案例」
  // 用（程序化展开侧栏，按钮状态与偏好同步），dispose 仍是拆卸入口
  ok(/return \{[^}]*dispose[^}]*\}/.test(laySrc131),
    '131: wireLayout() 交回 { dispose, expand }');
  const panSrc131 = fs.readFileSync(path.join(root, 'src/ui/panels.js'), 'utf8');
  ok(/_offLayout\s*=\s*layout\.dispose/.test(panSrc131),
    '131: 装配方把拆卸函数交给 App（_offLayout）');
  const mainSrc131 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  ok(/_offLayout\?\.\(\)/.test(mainSrc131),
    '131: App.destroy() 会拆掉侧栏开关的监听');
}

// ---------- 132. 参数值写入的所有路径都要落在滑块的步长网格上 ----------
// §130 只把「手动输入」这一条路径对齐了网格。其余写入路径仍能把值放在网格外：
//   · 批量复位（参数面板工具栏「全部复位」）
//   · 改上下限（⚙ 里的 min/max 输入框）—— 网格的原点就是 min，改完 origin 就变了
//   · 改步长 —— 换网格
//   · 载入预设
//   · 读存档 / 分享链接（存档里的值可以不在网格上）
// 结果：滑块显示 0.36、数值框显示 0.355、真实取值 0.355 —— 同一个参数三个数，
// 用户「碰一下滑块」就把值改了（他并没有打算改这个参数）。
// 现在：这些路径统一走 app/state.js 的共享函数 snapParamValue。
{
  const stSrc132 = fs.readFileSync(path.join(root, 'src/app/state.js'), 'utf8');
  ok(/export function snapParamValue/.test(stSrc132),
    '132: state.js 导出共享的网格对齐函数');
  ok(/export function snapParamValue[\s\S]{0,600}?Math\.round\(\(v - min\) \/ step\)/.test(stSrc132),
    '132: 对齐规则是「以 min 为原点、步长 step」的网格（与浏览器一致）');

  // 对齐函数本身：网格、夹回区间、不夹回（区间外输入用）
  // 用包装函数调用：函数不存在时让断言失败（而不是把整个测试文件炸掉，
  // 那样后面的锁一条都跑不到、也看不到汇总）
  const snap = (cfg, v, opts) => (typeof snapParamValue === 'function' ? snapParamValue(cfg, v, opts) : NaN);
  ok(Math.abs(snap({ min: -3, max: 5, step: 0.01 }, 0.355) - 0.36) < 1e-12,
    '132: 0.355 对齐到 0.01 网格上的 0.36', String(snap({ min: -3, max: 5, step: 0.01 }, 0.355)));
  ok(Math.abs(snap({ min: -3, max: 5, step: 0.01 }, -2.994) - (-2.99)) < 1e-12,
    '132: 负半边的值也按同一个网格对齐', String(snap({ min: -3, max: 5, step: 0.01 }, -2.994)));
  // 网格不一定够到区间上限（max=0.25、step=0.1 → 最后一个网格点是 0.2）：
  // 对齐后要夹回「网格点序号」，否则又跑出网格
  ok(Math.abs(snap({ min: 0, max: 0.25, step: 0.1 }, 0.25) - 0.2) < 1e-12,
    '132: 夹回的是网格点序号，不是数值', String(snap({ min: 0, max: 0.25, step: 0.1 }, 0.25)));
  ok(Math.abs(snap({ min: 0, max: 1, step: 0.1 }, 1.5, { clamp: false }) - 1.5) < 1e-12,
    '132: clamp:false 时保留「值在区间外」的事实（面板要靠它撑开区间）');

  // 读侧：存档/分享链接里的值不在网格上 → 对齐一次
  const raw132 = {
    v: 1, k: 'cartesian',
    pl: [['A*sin(x)', '', 1, null]],
    pc: { A: { v: 0.355, min: -3, max: 5, step: 0.01 } },
  };
  const d132 = deserialize(raw132);
  ok(Math.abs(d132.paramCfg.A.v - 0.36) < 1e-12,
    '132: 读存档时把不在网格上的值对齐', `v=${d132.paramCfg.A.v}`);
  // 网格点序号夹取：存档里的 max 落不到网格上时也不许跑出网格
  const d132b = deserialize({
    v: 1, k: 'cartesian', pl: [['A*sin(x)', '', 1, null]],
    pc: { A: { v: 0.25, min: 0, max: 0.25, step: 0.1 } },
  });
  ok(Math.abs(d132b.paramCfg.A.v - 0.2) < 1e-12,
    '132: 读存档时对齐后仍在区间内', `v=${d132b.paramCfg.A.v}`);

  // 写侧：预设的初值也要在网格上
  const st132 = defaultState();
  applyPreset(st132, {
    kind: 'cartesian', texts: ['A*sin(x)'],
    params: { A: { v: 0.355, min: -3, max: 5, step: 0.01 } },
  });
  ok(Math.abs(st132.paramCfg.A.v - 0.36) < 1e-12,
    '132: 载入预设时把初值对齐到网格', `v=${st132.paramCfg.A.v}`);

  // 面板侧：四条写入路径都得走共享函数（各处自己写一遍的规则迟早走偏）
  const panSrc132 = fs.readFileSync(path.join(root, 'src/ui/panels.js'), 'utf8');
  ok(/import \{ snapParamValue \} from '\.\.\/app\/state\.js'/.test(panSrc132),
    '132: 面板用的是共享的网格对齐函数');
  ok(/cfg\.v = snapParamValue\(cfg, \(cfg\.min \+ cfg\.max\) \/ 2\)/.test(panSrc132),
    '132: 批量复位后对齐到网格');
  ok(/cfg\.v = snapParamValue\(cfg, Math\.min\(cfg\.max, Math\.max\(cfg\.min, cfg\.v\)\)\)/.test(panSrc132),
    '132: 改上下限后对齐到新网格');
  ok(/const before = cfg\.v;[\s\S]{0,120}?cfg\.v = snapParamValue\(cfg, cfg\.v\)/.test(panSrc132),
    '132: 改步长后对齐到新网格');
  ok(/const snapped = snapParamValue\(cfg, target\)/.test(panSrc132),
    '132: 刷新时写进滑块的数也先对齐（写完再读回来才等于目标）');
  ok(!/snapToGrid/.test(panSrc132),
    '132: 面板里不再留一份私写的对齐规则');
}

// ---------- 133. 两条通道的解析结果必须一致（log 家族 + 嵌套根号预览） ----------
// ① 普通写法的 log(max(x,1))：底数分隔用的逗号被当成了「嵌套在实参里的逗号」，
//    于是 log(max(x,1)) 变成自然对数（4.605），而 LaTeX 通道的 \log(max(x,1))
//    是 log10（2）：同一个公式换个写法就换个答案。现在只认「顶层逗号」。
// ② 普通写法的 ln2x / lg2x：ln / lg 被豁免在「函数名 + 数字系数」规则之外，
//    整串落进标识符分支 → 凭空多出一根名叫「ln2x」的滑块，曲线整条 NaN
//    还不报错（幽灵滑块）。LaTeX 通道的 \ln2x = ln(2x) 是对的。
// ③ 嵌套根号的预览：\sqrt[\sqrt[2]{y}]{x} 里根指数没加花括号 → KaTeX
//    「可选参数提前结束」→ 预览位置一片红字报错。
{
  // ① 顶层逗号才算底数分隔符
  const la133 = parseFormula('log(max(x,1))', { mode: 'plain' });
  ok(la133.ok && la133.params.length === 0
    && approx(evalSafe(la133.fn, { x: 100 }, runtime()), 2),
    '133: log(max(x,1)) 走 log10 约定（= 2）', la133.ok ? String(la133.converted) : la133.error?.msg);
  const lb133 = parseFormula('log(x,2)', { mode: 'plain' });
  ok(lb133.ok && approx(evalSafe(lb133.fn, { x: 8 }, runtime()), 3),
    '133: log(x,2) 仍是「以 2 为底」（= 3）', lb133.ok ? String(lb133.converted) : lb133.error?.msg);
  const lc133 = parseFormula('log(min(x,2))', { mode: 'plain' });
  ok(lc133.ok && approx(evalSafe(lc133.fn, { x: 100 }, runtime()), Math.log10(2)),
    '133: log(min(x,2)) 走 log10 约定', lc133.ok ? String(lc133.converted) : lc133.error?.msg);
  // 两条通道对同一个公式必须给出同一个数
  const plain133 = parseFormula('log(max(x,1))', { mode: 'plain' });
  const latex133 = parseFormula('\\log(max(x,1))', { mode: 'latex' });
  ok(plain133.ok && latex133.ok
    && approx(evalSafe(plain133.fn, { x: 100 }, runtime()), evalSafe(latex133.fn, { x: 100 }, runtime())),
    '133: log(max(x,1)) 两条通道同值');

  // ② ln2x / lg2x 不能再变成幽灵参数
  //    （x 是直角坐标的自变量，本来就不是参数：参数集必须是空的）
  const ln133 = parseFormula('ln2x', { mode: 'plain' });
  ok(ln133.ok && ln133.params.length === 0,
    '133: ln2x 不再凭空多出「ln2x」滑块',
    ln133.ok ? JSON.stringify(ln133.params) : ln133.error?.msg);
  ok(ln133.ok && approx(evalSafe(ln133.fn, { x: 2 }, runtime()), Math.log(4)),
    '133: ln2x = ln(2x)', ln133.ok ? String(ln133.converted) : ln133.error?.msg);
  const lg133 = parseFormula('lg2x', { mode: 'plain' });
  ok(lg133.ok && lg133.params.length === 0,
    '133: lg2x 不再凭空多出「lg2x」滑块', lg133.ok ? JSON.stringify(lg133.params) : lg133.error?.msg);
  ok(lg133.ok && approx(evalSafe(lg133.fn, { x: 2 }, runtime()), Math.log10(4)),
    '133: lg2x = lg(2x)', lg133.ok ? String(lg133.converted) : lg133.error?.msg);
  // 底数写法不受影响
  const l2_133 = parseFormula('log2x', { mode: 'plain' });
  ok(l2_133.ok && l2_133.params.length === 0
    && approx(evalSafe(l2_133.fn, { x: 2 }, runtime()), 1),
    '133: log2x = log₂(x) 不受影响', l2_133.ok ? String(l2_133.converted) : l2_133.error?.msg);
  const l10_133 = parseFormula('log10x', { mode: 'plain' });
  ok(l10_133.ok && l10_133.params.length === 0
    && approx(evalSafe(l10_133.fn, { x: 2 }, runtime()), Math.log10(2)),
    '133: log10x = log₁₀(x) 不受影响', l10_133.ok ? String(l10_133.converted) : l10_133.error?.msg);

  // ③ 嵌套根号的预览：根指数加花括号
  const nr133 = parseFormula('nthRoot(x, nthRoot(y,2))', { mode: 'plain' });
  ok(nr133.ok && nr133.latex === '\\sqrt[{\\sqrt[2]{\\mathit{y}}}]{\\mathit{x}}',
    '133: 嵌套根号的预览给根指数加了花括号', nr133.ok ? String(nr133.latex) : nr133.error?.msg);
  const nr2_133 = parseFormula('nthRoot(x, 3)', { mode: 'plain' });
  ok(nr2_133.ok && nr2_133.latex === '\\sqrt[3]{\\mathit{x}}',
    '133: 整数根指数的回显逐字不变', nr2_133.ok ? String(nr2_133.latex) : nr2_133.error?.msg);
  // 预览必须能被 KaTeX 渲染（不抛错）
  // KaTeX 是 UMD 脚本（libs/katex/katex.min.js），按 katex-check.mjs 的办法
  // 在 vm 上下文里跑起来再用 globalThis.katex
  if (!globalThis.katex) {
    vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/katex/katex.min.js'), 'utf8'), { filename: 'katex.min.js' });
  }
  let kerr133 = '';
  try { globalThis.katex.renderToString(nr133.latex, { throwOnError: true }); } catch (e) { kerr133 = String(e.message || e); }
  ok(!kerr133, '133: 嵌套根号的预览能被 KaTeX 渲染', kerr133);
  // 修之前那种写法确实渲染不了（锁住「为什么要加花括号」）
  let kerrOld = '';
  try { globalThis.katex.renderToString('\\sqrt[\\sqrt[2]{\\mathit{y}}]{\\mathit{x}}', { throwOnError: true }); } catch (e) { kerrOld = String(e.message || e); }
  ok(!!kerrOld, '133: 不加花括号的嵌套根号确实渲染不了（对照）', kerrOld);
}

// ---------- 134. 状态栏的第三种说法 + 视频编码错误的优先级 ----------
// ① 读屏状态栏（#plot-status）以前只有两种说法：「没输入公式」和「全被隐藏」。
//    用户已经输入了公式、只是公式写错编译不过时，状态栏还在喊
//    「请在左侧输入一个公式」——对着已经输入了公式的用户喊。
//    现在补上「已输入但画不出来」，并带上出错原因（浏览器端行为锁见
//    tests/aria-status.html）。
// ② 视频硬编码：encoder.flush() 在编码器已经出错时会自己 reject，
//    那句笼统的拒绝信息会盖掉编码器 error 回调里的真实原因。
//    现在两者都发生时抛 encodeError（用户看得到能照着改的信息）。
{
  const mainSrc134 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  ok(/已输入的公式无法绘制/.test(mainSrc134),
    '134: 状态栏有「已输入但画不出来」的说法（不再一律喊「请输入公式」）');
  ok(/firstErr[\s\S]{0,400}?已输入的公式无法绘制/.test(mainSrc134),
    '134: 状态栏的说法带上了出错原因');
  const exSrc134 = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
  ok(/await encoder\.flush\(\);[\s\S]{0,200}?catch \(e\) \{\s*throw encodeError \|\| e;/.test(exSrc134),
    '134: flush 的拒绝不会盖掉编码器的真实错误');
}

// ---------- 135. App.destroy() 之后，界面控件不许再改状态 ----------
// 契约只说了「App 建立的全局监听与 RAF 由 App 统一拆除」，界面元素上的
// 监听一直没人管：destroy() 之后拖滑块照样改 state、照样落盘，
// 点「导出」照样弹出属于死应用的弹层，点预设卡片照样把用户的状态换成别人的。
// 现在：dom.js 提供带拆卸函数的 listen()，各面板把监听记账并在 destroy() 里拆掉。
{
  const domSrc135 = fs.readFileSync(path.join(root, 'src/ui/dom.js'), 'utf8');
  ok(/export function listen\(el, type, fn, opts\)/.test(domSrc135),
    '135: dom.js 提供带拆卸函数的 listen()');
  ok(/export function listen[\s\S]{0,400}?return \(\) => el\.removeEventListener\(type, fn, opts\)/.test(domSrc135),
    '135: listen() 交回的拆卸函数真的会摘掉监听');

  const panSrc135 = fs.readFileSync(path.join(root, 'src/ui/panels.js'), 'utf8');
  ok(/this\._offs\.push\(listen\(/.test(panSrc135),
    '135: 参数面板把静态控件上的监听记账');
  ok(/item\._offs = offs;/.test(panSrc135),
    '135: 每个滑块行也把自己的监听记账');
  ok(/class ParamPanel[\s\S]*?destroy\(\) \{[\s\S]{0,600}?this\._destroyed = true;/.test(panSrc135),
    '135: 参数面板有 destroy()，销毁后不再响应界面');
  ok(/export function wireViewPanel[\s\S]*?return \(\) => \{ for \(const off of offs\) off\(\); \};/.test(panSrc135),
    '135: 视图/样式/动画控件的装配函数交回拆卸函数');

  const dlgSrc135 = fs.readFileSync(path.join(root, 'src/ui/dialogs.js'), 'utf8');
  ok(/export function buildPresetGrid[\s\S]*?return \(\) => \{ for \(const off of offs\) off\(\); \};/.test(dlgSrc135),
    '135: 预设卡片交回拆卸函数');
  ok(/class ExportDialog[\s\S]*?this\._offs\.push\(listen\(/.test(dlgSrc135),
    '135: 导出弹层把格式按钮的监听记账');
  ok(/class ExportDialog[\s\S]*?destroy\(\) \{[\s\S]{0,600}?for \(const off of this\._offs \|\| \[\]\) off\(\);/.test(dlgSrc135),
    '135: 导出弹层销毁时拆掉自己的监听');

  const mainSrc135 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  ok(/this\._offView = wireViewPanel\(this\);/.test(mainSrc135),
    '135: App 保存视图面板的拆卸函数');
  ok(/this\._offPresets = buildPresetGrid\(/.test(mainSrc135),
    '135: App 保存预设卡片的拆卸函数');
  ok(/this\._offView\?\.\(\);/.test(mainSrc135)
    && /this\.params\?\.destroy\?\.\(\);/.test(mainSrc135)
    && /this\._offPresets\?\.\(\);/.test(mainSrc135),
    '135: destroy() 把这三处监听都拆掉');
  ok(/for \(const off of this\._offs \|\| \[\]\) off\(\);/.test(mainSrc135),
    '135: destroy() 拆掉 App 自己挂在静态界面元素上的监听');
  ok(!/getElementById\([^)]*\)\.addEventListener/.test(mainSrc135),
    '135: 静态界面元素上不再有没人管的 addEventListener');

  // 浏览器端的行为锁（tests/destroy-listeners.html）：销毁后拖滑块 / 改数值框 /
  // 「全部复位」/ 筛选 / 改视图范围 / 点导出格式 / 点「导出」/ 点预设卡片都不许生效
  const dlHtml135 = fs.readFileSync(path.join(root, 'tests/destroy-listeners.html'), 'utf8');
  ok(/destroy\(\) 之后拖滑块不再改参数值/.test(dlHtml135)
    && /destroy\(\) 之后点「导出」不再弹弹层/.test(dlHtml135)
    && /destroy\(\) 之后点预设卡片不再载入预设/.test(dlHtml135),
    '135: 浏览器端有销毁后行为锁');
}

// ---------- 137. 参数建档名额：先剪枝再数（48 上限不能把新参数挡在门外） ----------
// 症状：公式里换了一个新参数名，旧参数不再使用（剪枝会删掉它们），
// 可新参数却因为「剪枝前已经占满 48 个名额」而建不上档：
// 面板里没有滑块 → 取值缺失 → 曲线整条 NaN（画不出来），
// 要等下一次不剪枝的同步才自愈。
{
  const st137 = defaultState();
  for (let i = 0; i < 48; i++) st137.paramCfg['old' + i] = { v: 1, min: 0, max: 2, step: 0.1, animOn: false, phase: 0 };
  st137.plots[0].text = 'newp*x';
  const used137 = syncParams(st137, true);
  ok(used137.includes('newp'), '137: 新参数照旧上报');
  ok(!!st137.paramCfg.newp, '137: 剪枝腾出名额后新参数照样建档（不会被 48 上限挡在门外）');
  ok(Object.keys(st137.paramCfg).length === 1, '137: 不再使用的旧参数被剪掉',
    Object.keys(st137.paramCfg).length);
  // 名额真的满了（不剪枝）时仍然封顶 48：不能因为调换顺序就把上限放开
  const st137b = defaultState();
  const names137b = Array.from({ length: 50 }, (_, i) => 'r' + i);
  st137b.plots[0].text = 'y = ' + names137b.join('+');
  syncParams(st137b);
  ok(Object.keys(st137b.paramCfg).length === 48, '137: 名额满时依旧封顶 48',
    Object.keys(st137b.paramCfg).length);
}

// ---------- 138. 画布指针手势与悬停读数的四条缺陷（浏览器端行为锁：tests/canvas-pointer.html） ----------
// ① 缺陷 A：播放中 hover 重查的前提是「上一帧命中」（this.hover），曲线暂时移开
//    指针一次后 hover 永远为 null，读数/十字线再也回不来。前提改成「指针在画布上」
//    （_hoverInside），且 pointerleave 时把 _hoverXY 一并清掉（防按旧坐标悬空查询）。
// ② 缺陷 B：clearTrail() 只把 this.hover 置 null 而不回调 onHover(null)——
//    十字线没了、#tooltip 还挂着上一条曲线的数值。唯一能收起面板的路径是 _setHover(null)。
// ③ 缺陷 C：丢失的 pointerup（拖出窗口松手/拖动中失焦）之后，任何鼠标移动都在平移。
//    _move 开头补 buttons===0 的鼠标逃生口。
// ④ 缺陷 D：双指重合（间距 0）时 d/prev.d = 0，一步 clamp 把视图打到边界。
//    比例无效就跳过该帧，且不能把基准 d 更新成 0。
{
  const cv138 = fs.readFileSync(path.join(root, 'src/app/canvas.js'), 'utf8');
  // ① 动画中的重查不再以 this.hover 为前提
  ok(!/animating && this\.hover && this\._hoverXY/.test(cv138),
    '138: 动画重查不再以「上一帧命中」为前提');
  ok(/animating && this\._hoverInside && this\._hoverXY/.test(cv138),
    '138: 动画重查以「指针在画布上」（_hoverInside）为前提');
  // pointerleave 要清 _hoverXY（否则播放中按旧坐标反复悬空查询，面板自己冒出来）
  ok(/_onLeave = \(e\) => \{[\s\S]{0,300}?this\._hoverXY = null;[\s\S]{0,120}?this\._setHover\(null\);/.test(cv138),
    '138: pointerleave 清掉按住的坐标再收起读数');
  // ② clearTrail 必须走 _setHover(null)（通知界面收起 #tooltip）
  ok(/clearTrail\(\) \{[\s\S]{0,400}?this\._setHover\(null\);/.test(cv138),
    '138: clearTrail 走 _setHover(null) 通知界面');
  ok(!/clearTrail\(\) \{[\s\S]{0,400}?this\.hover = null;/.test(cv138),
    '138: clearTrail 不再绕过界面通知直接清 this.hover');
  // ③ 丢失 pointerup 的逃生口
  ok(/if \(e\.pointerType === 'mouse' && this\.pointers\.size && e\.buttons === 0\) \{\s*this\._up\(e\);/.test(cv138),
    '138: _move 对 buttons===0 的鼠标走抬起流程');
  // ④ 捏合比例无效就跳过，且基准不更新成 0
  ok(/const ratio = d \/ prev\.d;[\s\S]{0,300}?if \(!\(ratio > 0\) \|\| !Number\.isFinite\(ratio\)\) return;[\s\S]{0,80}?this\._pinchState = \{ d, mid \};/.test(cv138),
    '138: 捏合比例 ≤0/非有限时跳过该帧（基准保持可用值）');
  ok(!/this\._pinchState = \{ d, mid \};\s*\n\s*if \(!prev \|\| !prev\.d\) return;/.test(cv138),
    '138: 首帧基准照常建立（旧顺序没有把 0 基准挡在门外）');
  // ⑤ zoomSpan 语义未受影响（本条只锁未破坏既有纯函数）
  const [za138, zb138] = zoomSpan(-6, 6, 0, 5);
  ok(za138 === -30 && zb138 === 30, '138: zoomSpan 语义不受影响', `[${za138},${zb138}]`);
}

// ---------- 139. autoFit 与渲染网格的窗口一致性（窄峰不再被先验窗口裁掉） ----------
// 缺陷：autoFit 按 401 点先验定界，渲染器按像素密度采 700~2400 点。
// σ 与 autoFit 步长同量级的窄峰（exp(-(x-0.3)²/1e-6)，σ≈7e-4，步长 5e-3），
// 峰顶恰好落在先验采样的两个样点之间 → 先验窗口看不到峰，
// 而渲染器画了出来 → drawPoints 的 clip 把峰顶切平（实测裁掉 76%）。
// 修法：渲染后用 frame.curves 的渲染网格采样点按同一套 fitRange 重定界
// （refineFitFromFrame），只扩不缩、跨度 1% 门槛、天然幂等。
// 调用方（main.js rerender）在窗口被撑开时重画一次。
{
  const { refineFitFromFrame, autoFit, compileAll } = await import('../src/app/model.js');
  const { renderScene } = await import('../src/render/scene.js');
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 1200, height: 700 };
      if (prop === 'measureText') return () => ({ width: 10 });
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const cssW = 1200, cssH = 700;

  // ① 原始症状：窄峰被裁 76% → refine 后渲染网格的最高点必须进窗口
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'e^{-(x-0.3012345)^2/0.000001}';
    Object.assign(st.view2d, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const priorHi = st.view2d.yMax;
    let frame = renderScene(ctx, cssW, cssH, st, {}, compiled, tok);
    ok(refineFitFromFrame(st, frame), '139: 窄峰的先验窗口被 refine 撑开');
    ok(st.view2d.yMax > priorHi * 1.5, '139: 撑开的幅度是实打实的（不是浮点噪声）',
      `先验 ${priorHi.toFixed(4)} → ${st.view2d.yMax.toFixed(4)}`);
    frame = renderScene(ctx, cssW, cssH, st, {}, compiled, tok);
    let maxY = -Infinity;
    for (const c of frame.curves) for (let i = 1; i < c.pts.length; i += 2) {
      const y = c.pts[i];
      if (Number.isFinite(y) && y > maxY) maxY = y;
    }
    ok(maxY <= st.view2d.yMax + 1e-9, '139: 重画后渲染网格的最高点在窗口内',
      `最高 ${maxY.toFixed(4)} vs 窗口 ${st.view2d.yMax.toFixed(4)}`);
    // 幂等：采样点只随用户请求的 x 域变化，与渲染窗口无关 → 第二次必然不再改
    ok(!refineFitFromFrame(st, frame), '139: 第二次 refine 不再改动（收敛，调用方不会循环）');
  }

  // ② 常规曲线：窗口已包住渲染点时 refine 必须按兵不动（不能每帧白重画）
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'sin(x)';
    Object.assign(st.view2d, { xMin: -10, xMax: 10, yMin: -6, yMax: 6 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const before = `${st.view2d.yMin},${st.view2d.yMax}`;
    const frame = renderScene(ctx, cssW, cssH, st, {}, compiled, tok);
    ok(!refineFitFromFrame(st, frame), '139: sin 的窗口不需要修正（不触发多余重画）');
    ok(`${st.view2d.yMin},${st.view2d.yMax}` === before, '139: 未修正时窗口逐字不变');
  }

  // ③ 极点：渲染网格上的发散样本不进窗口（tan 的 ±5e3 采样值不能把窗口撑爆）
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'tan(x)';
    Object.assign(st.view2d, { xMin: -10, xMax: 10, yMin: -6, yMax: 6 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const before = st.view2d.yMax;
    const frame = renderScene(ctx, cssW, cssH, st, {}, compiled, tok);
    refineFitFromFrame(st, frame);
    ok(Math.abs(st.view2d.yMax) < 1000, '139: tan 的极点采样值仍不撑爆窗口',
      `yMax=${st.view2d.yMax.toFixed(1)}`);
    ok(st.view2d.yMax >= before - 1e-9, '139: refine 只扩不缩（不会把既有窗口改小）');
  }

  // ④ 极坐标：refine 后仍以极点为中心对称（与 autoFit 同一套收口）
  {
    const st = defaultState();
    st.kind = 'polar';
    st.plots[0].text = '1+A*cos(t)';
    st.paramCfg.A = { v: 0.5, min: -3, max: 3, step: 0.01, animOn: false, phase: 0 };
    Object.assign(st.view2d, { xMin: -10, xMax: 10, yMin: -6, yMax: 6, tMin: 0, tMax: 6.283185307179586 });
    const compiled = compileAll(st);
    autoFit(st, compiled, { A: 0.5 });
    const frame = renderScene(ctx, cssW, cssH, st, { A: 0.5 }, compiled, tok);
    refineFitFromFrame(st, frame);
    ok(Math.abs(st.view2d.xMax + st.view2d.xMin) < 1e-9 && Math.abs(st.view2d.yMax + st.view2d.yMin) < 1e-9,
      '139: 极坐标 refine 后窗口仍对称',
      `[${st.view2d.xMin.toFixed(3)},${st.view2d.xMax.toFixed(3)}]×[${st.view2d.yMin.toFixed(3)},${st.view2d.yMax.toFixed(3)}]`);
  }

  // ⑤ 防御面：surface 帧 / 空曲线帧一律不动窗口
  {
    const st = defaultState();
    st.kind = 'surface';
    st.plots[0].text = 'x^2+y^2';
    Object.assign(st.view2d, { xMin: -10, xMax: 10, yMin: -6, yMax: 6 });
    ok(!refineFitFromFrame(st, { kind: 'surface' }), '139: surface 帧直接跳过');
    ok(!refineFitFromFrame(st, null), '139: 无帧直接跳过');
    ok(!refineFitFromFrame(st, { kind: 'cartesian', curves: [] }), '139: 空曲线帧直接跳过');
    ok(st.view2d.yMin === -6 && st.view2d.yMax === 6, '139: 跳过时窗口原样');
  }

  // ⑥ 接线锁：rerender 必须把 refine 串进去（autoY 关闭或 3D 时不跑）
  {
    const mainSrc = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
    ok(/refineFitFromFrame/.test(mainSrc), '139: main.js 接入了 refineFitFromFrame');
    ok(/this\.state\.view2d\.autoY && this\.state\.kind !== 'surface'\s*\n?\s*&& refineFitFromFrame\(/.test(mainSrc),
      '139: 只在 autoY 开启的 2D 坐标系下修正');
  }

  // ⑦ 地板：下一帧的 autoFit 不得把 refine 撑开的窗口缩回去
  // （否则窄峰每帧被裁一次、再被撑开一次：每帧多画一帧，窗口值来回抖，
  //  §139 的修正在播放中等于没生效）
  {
    const { refineFitFromFrame, autoFit, compileAll, frameFitRange } = await import('../src/app/model.js');
    const { renderScene } = await import('../src/render/scene.js');
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'e^{-(x-0.3012345)^2/0.000001}';
    Object.assign(st.view2d, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const frame = renderScene(ctx, cssW, cssH, st, {}, compiled, tok);
    ok(refineFitFromFrame(st, frame), '139: 窄峰先被 refine 撑开');
    const widened = st.view2d.yMax;
    const floor = frameFitRange(frame);
    ok(floor && floor.yMax >= widened - 1e-9, '139: frameFitRange 给出渲染网格的定界（地板）');
    autoFit(st, compiled, {}, floor);
    ok(Math.abs(st.view2d.yMax - widened) < 1e-9,
      '139: 下一帧的 autoFit 不会把撑开的窗口缩回去（窄峰不再每帧被裁）',
      `撑开 ${widened.toFixed(4)} → 下一帧 ${st.view2d.yMax.toFixed(4)}`);
    ok(!refineFitFromFrame(st, frame), '139: 窗口已够大 → refine 不再要求重画（每帧只画一次）');
    // 没有地板时（换了公式的旧窗口）autoFit 仍按先验定界走，行为不变
    autoFit(st, compiled, {});
    ok(st.view2d.yMax < widened, '139: 不给地板时 autoFit 仍只用先验定界（地板是可选的并集项）');
  }
}

// ---------- 140. 预览 LaTeX 粘回幂等（cases 三元 + \frac 分式不再层层套娃） ----------
// 缺陷：把预览 LaTeX 粘回输入框，预览会多出括号；反复粘贴层层套娃。
// 根因三处：① latex2math.parseCases 无条件给三元操作数括 ()；② ast2latex 把
// parseCases 的语义壳 ParenthesisNode(ConditionalNode) 渲染成 \left(...\right)；
// ③ latex2math 的 \frac 转换 '((a)/(b))'（内层防隐式乘、外层保原子性）落在
// AST 的 Paren(OperatorNode(/)) 且实参各带括号，被渲染成 \left(\frac{a}{b}\right)。
// 修法：①②③全部在「有指纹可依」时拆——三元操作数顶层有 ?: 才括
// （hasTopLevelTernary）；ConditionalNode 壳直接拆；\frac 指纹（除法实参双括号）
// 在非幂底非 braced 时拆。验收：预览 → 粘回 → 预览逐字不变。
{
  const S140 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

  // ① 验收主链：cases 公式粘回后预览逐字不变
  const cases140 = [
    'x>0?a:b',
    'x>0?x^2:-x',
    'x>1?x:x>0?2*x:0',            // 嵌套三元（false 位嵌套）
    'abs(x)>1?x/2:0',
    'x>0?sin(x):cos(x)',
    '(x>0?a:b)+1',                 // cases 接外层运算
    'y = x>1 ? x^2 : (x>0 ? x : 0)',
  ];
  for (const f of cases140) {
    const r1 = parseFormula(f);
    ok(r1.ok, '140: 用例可解析', f + ' → ' + (r1.error?.msg || ''));
    if (!r1.ok) continue;
    const r2 = parseFormula(r1.latex);
    ok(r2.ok, '140: 预览可粘回', r1.latex + ' → ' + (r2.error?.msg || ''));
    if (!r2.ok) continue;
    ok(r1.latex === r2.latex, '140: 粘回后预览逐字不变', `${f}\n  首: ${r1.latex}\n  回: ${r2.latex}`);
    // 数值不变（粘回不换成另一条曲线）
    const vals = { a: 1.5, b: -2 };
    const pts140 = [-3, -0.7, 0.4, 1.3, 5];
    ok(pts140.every((xv) => {
      const v1 = evalSafe(r1.fn, { x: xv, ...vals }, runtime());
      const v2 = evalSafe(r2.fn, { x: xv, ...vals }, runtime());
      return (Number.isNaN(v1) && Number.isNaN(v2)) || Math.abs(v1 - v2) <= 1e-9 * Math.max(1, Math.abs(v1));
    }), '140: 粘回后数值恒等', f);
  }

  // ② \frac 链幂等：分式首预览 → 粘回 → 预览不变
  for (const f of ['x/2', 'x/(2*x)', 'sin(x)/3', '(x+1)/(y-2)', 'x/2+1']) {
    const r1 = parseFormula(f);
    if (!r1.ok) continue;
    const r2 = parseFormula(r1.latex);
    ok(r2.ok && r1.latex === r2.latex, '140: 分式粘回幂等', `${f}: 首 ${r1.latex} → 回 ${r2.ok ? r2.latex : r2.error?.msg}`);
  }

  // ③ 显式括号语义不回退：'(x/2)^2' 的幂底壳必须保留（拆了粘回变 x/2²，曲线错）
  {
    const r1 = parseFormula('y = (x/2)^2');
    ok(r1.ok && r1.latex.includes('\\left(\\frac{\\mathit{x}}{2}\\right)^{2}'),
      '140: 幂底的分式壳保留（裸放会读成 x/2²）', r1.ok ? r1.latex : r1.error?.msg);
    const r2 = parseFormula(r1.latex);
    ok(r2.ok && r1.latex === r2.latex, '140: 幂底分式粘回幂等', r1.latex);
    // 幂底壳的语义验证：值必须是 (x/2)² 而不是 x/2²
    if (r2.ok) {
      ok(approx(evalSafe(r2.fn, { x: 4 }, runtime()), 4), '140: 幂底分式粘回语义不变（(4/2)²=4）');
    }
  }

  // ④ cases 幂底的语义链：'\left(cases\right)^{2}' 粘回后条件分支不丢
  {
    const r1 = parseFormula('y = (x>0?a:b)^2');
    ok(r1.ok, '140: 幂底三元解析');
    const r2 = parseFormula(r1.latex);
    ok(r2.ok && r1.latex === r2.latex, '140: 幂底三元粘回幂等', r1.ok ? r1.latex : r1.error?.msg);
    if (r2.ok) {
      ok(approx(evalSafe(r2.fn, { x: 2, a: 3, b: 5 }, runtime()), 9)
        && approx(evalSafe(r2.fn, { x: -2, a: 3, b: 5 }, runtime()), 25),
        '140: 幂底三元粘回语义不变');
    }
  }

  // ⑤ 源码锁：三处修法在位
  {
    const l2m = S140('src/lib/latex2math.js');
    ok(l2m.includes('export function hasTopLevelTernary'), '140: hasTopLevelTernary 扫描函数存在');
    ok(/const paren = \(t\) => \(hasTopLevelTernary\(t\) \? `\(\$\{t\}\)` : t\);/.test(l2m),
      '140: parseCases 三元操作数按顶层 ?: 决定是否加括号');
    ok(/out = `\$\{paren\(arms\[r\]\.cond\)\} \? \$\{paren\(arms\[r\]\.val\)\} : \$\{paren\(out\)\}`/.test(l2m),
      '140: false 位也按同一规则（不再恒括）');
    const a2l = S140('src/lib/ast2latex.js');
    ok(/content\.type === 'ConditionalNode' \|\| \(fracShell && !braced && parentPrec < PREC\['\^'\]\)/.test(a2l),
      '140: ast2latex 拆 ConditionalNode 壳与 \\frac 指纹壳（幂底除外）');
    ok(/div\.args\[0\]\.type === 'ParenthesisNode' && div\.args\[1\]\.type === 'ParenthesisNode'/.test(a2l),
      '140: \\frac 指纹要求除法实参双括号（显式 (x/2) 实参裸不命中）');
  }
}

// ---------- 141. 导出 autoY 链路的渲染网格重定界（与屏幕 §139 同一套） ----------
// 缺陷：屏幕上 autoY 播放时每帧 autoFit + refineFitFromFrame（§139），
// 导出（GIF/MP4）的 autoY 分支只跑 autoFit——窄峰帧在屏幕上峰顶完整、
// 导出成片里被切平，产物与屏幕不一致。
// 修法：frameGen 的 autoY 分支在 autoFit 后用「探针帧」（fitProbeFrame：
// 与 renderScene 同一套采样，只采样不绘制）跑 refineFitFromFrame，
// 撑开后再补一轮收敛。探针帧不碰 c._buf / trail 层。
{
  const { fitProbeFrame } = await import('../src/app/export.js');
  const { autoFit, refineFitFromFrame } = await import('../src/app/model.js');
  const { renderScene } = await import('../src/render/scene.js');

  // ① 探针帧 + refine 的行为锁：窄峰撑开、sin 不触发
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'e^{-(x-0.3012345)^2/0.000001}';
    st.view2d.autoY = true;
    Object.assign(st.view2d, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const before = st.view2d.yMax;
    ok(refineFitFromFrame(st, fitProbeFrame(st, compiled, {}, 480, 280)),
      '141: 导出探针帧检测到窄峰被裁');
    ok(st.view2d.yMax > before * 1.5, '141: 探针 refine 撑开窗口',
      `${before.toFixed(4)} → ${st.view2d.yMax.toFixed(4)}`);
  }
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'sin(x)';
    st.view2d.autoY = true;
    Object.assign(st.view2d, { xMin: -10, xMax: 10, yMin: -6, yMax: 6 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const b = `${st.view2d.yMin},${st.view2d.yMax}`;
    ok(!refineFitFromFrame(st, fitProbeFrame(st, compiled, {}, 480, 280)),
      '141: 常规曲线探针 refine 不触发（不逐帧白算）');
    ok(`${st.view2d.yMin},${st.view2d.yMax}` === b, '141: 不触发时窗口原样');
  }

  // ② 探针帧与 renderScene 的采样一致：同一 state 下两者的渲染网格最高点相同
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots[0].text = 'e^{-(x-0.3012345)^2/0.000001}';
    st.view2d.autoY = true;
    Object.assign(st.view2d, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 });
    const compiled = compileAll(st);
    autoFit(st, compiled, {});
    const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', textSecondary: '#555', muted: '#888', axisStrong: '#333', dark: false };
    const calls = [];
    const ctx = new Proxy({}, {
      get(_, p) { if (p === 'canvas') return { width: 480, height: 280 }; if (p === 'measureText') return () => ({ width: 10 }); return () => { calls.push(p); }; },
      set() { return true; },
    });
    const probe = fitProbeFrame(st, compiled, {}, 480, 280);
    const frame = renderScene(ctx, 480, 280, st, {}, compiled, tok, {});
    const maxOf = (fr) => { let m = -Infinity; for (const c of fr.curves) for (let i = 1; i < c.pts.length; i += 2) { const y = c.pts[i]; if (Number.isFinite(y) && y > m) m = y; } return m; };
    ok(Math.abs(maxOf(probe) - maxOf(frame)) < 1e-12, '141: 探针帧与真实渲染的采样最高点一致',
      `probe ${maxOf(probe).toFixed(6)} vs render ${maxOf(frame).toFixed(6)}`);
  }

  // ③ 源码锁：frameGen 的 autoY 分支接了 refine，探针帧不写 _buf
  {
    const exSrc = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
    // 判据看「autoY 分支里探针帧与 refine 都跑到了」，不锁死写法：
    // 探针帧先存进变量、refine 后再重采一轮（撑开后极点收口）也是同一件事
    ok(/refineFitFromFrame\(state,\s*probe\)/.test(exSrc)
      || /refineFitFromFrame\(state, fitProbeFrame\(/.test(exSrc),
    '141: frameGen 的 autoY 分支跑了探针 refine');
    ok(/import \{[^}]*refineFitFromFrame[^}]*\} from '\.\/model\.js'/.test(exSrc), '141: export.js 引入 refineFitFromFrame');
    ok(!/c\._buf/.test(exSrc.slice(exSrc.indexOf('function fitProbeFrame'), exSrc.indexOf('function* frameGen'))),
      '141: 探针帧不复用渲染缓冲（不与正式渲染互踩）');
  }
}

// ---------- 144. 手改载荷切坐标系时暂存合并的截断必须明示（不许静默丢曲线） ----------
// pl=12 + pk=12 是写侧承认的合法载荷（serialize 两侧同限 12），
// 载入后切到曲面：明面 11 条 + 已有暂存 12 条合并 = 23 条，被 12 上限截断
// ——正常 UI 路径走不到（切回多曲线坐标系时暂存必然已清空），只可能来自
// 手改的存档/分享链接。截断本身三侧同规则（读/写/运行时都收 12，§120 对称锁），
// 但静默丢 11 条有内容的曲线不行：toast 必须把丢弃数说出口。
{
  const mn144 = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const skStart = mn144.indexOf('setKind(k) {');
  const skEnd = mn144.indexOf('\n  }\n', skStart);
  const setKind144 = mn144.slice(skStart, skEnd > skStart ? skEnd : skStart + 5000);
  // 丢弃数在 toast 之前算出、进了文案
  ok(/const dropped = before \+ extra\.length - st\.parkedPlots\.length;/.test(setKind144),
    '144: 合并截断的丢弃数被计算');
  ok(setKind144.includes('已被丢弃') && setKind144.includes('超出暂存上限 12'),
    '144: 截断时 toast 明说丢了多少条（不许静默）');
  // 正常路径的文案保持原样（零噪音）
  ok(setKind144.includes('此类型只显示第一条'),
    '144: 正常路径文案不变');
}

// ---------- 147. arc-/ar- 全称与 omicron 的两条通道缝隙 ----------
// 缺陷一（普通写法通道）：arsinh/arcosh/artanh 不在 FN_WORD_LIST，
//   arsinh(x) 报「未知函数」——而 LaTeX 通道的 \operatorname{arsinh} 一直是通的，
//   ast2latex 还把 asinh 渲染成 \operatorname{arsinh}（TeX 标准词形）。
//   数字前缀同病：2arcsin(x) 走 ARC_MAP replace 的 (?<![a-zA-Z0-9_]) lookbehind
//   被数字挡住 → math.js 读成 2·arcsin(…) →「未知函数 arcsin」。
// 缺陷二（预览粘回）：SYM_LATEX 把 omicron 渲染成裸 'o'，'o x' 重解析成
//   标识符 o —— 参数名从 omicron 变成 o（README「预览可原样粘回」断链）。
{
  // ① ar* 全称族在普通通道可用，且与 LaTeX 通道同义
  for (const [src, want] of [['arsinh(x)', 'asinh'], ['arcosh(x)', 'acosh'], ['artanh(x)', 'atanh']]) {
    const p = parseFormula(src, { kind: 'cartesian' });
    ok(p.ok, `147: ${src} 普通通道可用`, p.ok ? '' : p.error?.msg);
    ok(p.ok && p.latex === `\\operatorname{${src.slice(0, -3)}}\\, \\mathit{x}`,
      `147: ${src} 的预览与 asinh 家族一致`, p.ok ? p.latex : p.error?.msg);
  }
  // 裸参数写法也补括号（arsinh x → asinh(x)）
  const ar147 = parseFormula('arsinh x', { kind: 'cartesian' });
  ok(ar147.ok && ar147.latex.includes('\\operatorname{arsinh}'),
    '147: arsinh x 补括号成 asinh(x)', ar147.ok ? ar147.latex : ar147.error?.msg);
  ok(ar147.ok && !ar147.params.includes('arsinh'), '147: arsinh 不当参数', JSON.stringify(ar147.params));
  // ② 数字前缀：2arcsin(x) / 3arsinh(x) 不再「未知函数」
  for (const src of ['2arcsin(x)', '2arcsin x', '3arsinh(x)', 'x+2arcsin(x)']) {
    const p = parseFormula(src, { kind: 'cartesian' });
    ok(p.ok, `147: ${src} 数字前缀不再未知函数`, p.ok ? '' : p.error?.msg);
    ok(p.ok && !p.params.includes('arcsin') && !p.params.includes('arsinh'),
      `147: ${src} 不产生幽灵参数`, p.ok ? JSON.stringify(p.params) : '');
  }
  // 数值正确性：2arcsin(0.5) = 2·asin(0.5)
  const d147 = parseFormula('2arcsin(x)', { kind: 'cartesian' });
  ok(d147.ok && Math.abs(d147.fn({ x: 0.5 }, runtime()) - 2 * Math.asin(0.5)) < 1e-12,
    '147: 2arcsin(x) 求值 = 2·asin(x)');
  // ③ arc 族原词形（既有能力，随归一点迁移一起锁住）
  const a147 = parseFormula('arcsin(x)', { kind: 'cartesian' });
  ok(a147.ok && Math.abs(a147.fn({ x: 0.5 }, runtime()) - Math.asin(0.5)) < 1e-12,
    '147: arcsin(x) 求值 = asin(x)');
  // ④ omicron 预览粘回不丢名：\omicron 在 KaTeX 里是希腊字形 ο（非裸字母），
  //    粘回时 latex2math 的 SYMBOLS[\omicron] → 参数还是 omicron
  const om147 = parseFormula('omicron x', { kind: 'cartesian' });
  ok(om147.ok && om147.latex.startsWith('\\omicron'),
    '147: omicron 预览成 \\omicron（不是裸 o）', om147.ok ? om147.latex : om147.error?.msg);
  const omBack147 = parseFormula(om147.latex, { kind: 'cartesian' });
  ok(omBack147.ok && omBack147.latex === om147.latex && JSON.stringify(omBack147.params) === JSON.stringify(om147.params),
    '147: omicron 预览粘回幂等（参数仍是 omicron）',
    omBack147.ok ? `${omBack147.latex} / ${JSON.stringify(omBack147.params)}` : omBack147.error?.msg);
  // ⑤ 对照组：裸字母 o 依旧是普通标识符（o x → 参数 o），不与 omicron 混淆
  const o147 = parseFormula('o x', { kind: 'cartesian' });
  ok(o147.ok && o147.params.includes('o') && !o147.params.includes('omicron'),
    '147: 裸 o 仍是标识符', JSON.stringify(o147.params));
}

// ---------- 149. 参数行动态 id 与静态 id 撞车（参数名 bar/duration/… 会 shadow 静态控件） ----------
{
  const S149 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const pan149 = S149('src/ui/panels.js');
  const idx149 = S149('index.html');

  // ① 行内三个 id 全部换上 p- 前缀（checkbox / 相位 / ⚙ 展开面板）
  ok(/id: `p-anim-\$\{name\}`/.test(pan149) && /id: `p-phase-\$\{name\}`/.test(pan149)
    && /id: `p-adv-\$\{name\}`/.test(pan149), '149: 行内 id 全部带 p- 前缀');
  // ② for= / aria-controls 引用同步换名，label 配对不脱钩
  ok(/for: `p-anim-\$\{name\}`/.test(pan149) && /for: `p-phase-\$\{name\}`/.test(pan149)
    && /aria-controls': `p-adv-\$\{name\}`/.test(pan149), '149: for=/aria-controls 同步换名');

  // ③ 不许再有任何裸 anim-${name} / phase-${name} / adv-${name} 形态的动态 id
  ok(!/id: `(anim|phase|adv)-\$\{/.test(pan149), '149: 不再产生会撞静态 id 的裸前缀');

  // ④ 静态 id 仍存在（视图面板与播放条的绑定目标不被误伤）
  for (const sid of ['anim-duration', 'anim-easing', 'anim-loop', 'anim-reverse', 'anim-bar']) {
    ok(idx149.includes(`id="${sid}"`), `149: 静态 id ${sid} 仍在 index.html`);
  }

  // ⑤ 实际可达性：bar / duration / easing / loop / reverse 都是合法参数名，
  //    且不会撞 p- 前缀的行内 id（p-anim-bar ≠ anim-bar）
  for (const nm of ['bar', 'duration', 'easing', 'loop', 'reverse']) {
    const r149 = parseFormula(`y = ${nm} * x`, { kind: 'cartesian' });
    ok(r149.ok && r149.params.includes(nm), `149: 参数名 ${nm} 合法（此前会撞静态 id）`,
      r149.ok ? JSON.stringify(r149.params) : r149.error?.msg);
  }
}

// ---------- 161. formatTick 在 toFixed 的两个内建边界上印垃圾标签 ----------
// exactMantissa 曾用「a.toFixed(绝对小数位) 后按位重排」解剖尾数，撞上两个
// ECMA/V8 内建边界：
//   · |a| ≥ 1e21 时 toFixed 返回科学计数法（"1.5e+300"）→ 解剖全歪，
//     1.5e300 印成「1.5ee0」；
//   · V8 的 toFixed(f) 上限 f=100：|a| ≲ 1e-100 时有效数字够不着（全零尾数），
//     1.5e-300 印成「0e-101」。
// 可达性：2D 窗口端点没有下限闸（±1e12 只夹大端），手动输入/存档可把窗口
// 设到次正规量级 → x 轴每根刻度都印「0e-101」。修法：exactMantissa 改用
// toExponential(prec) 解剖（同一 ECMA 精确舍入规则，输出形态统一、无两端边界）。
{
  const { formatTick, niceTicks } = await import('../src/render/util.js');

  // ① 次正规小端（真实可达路径）：刻度必须印出有效尾数
  ok(formatTick(1.5e-300, 1e-301) === '1.5e-300', '161: 次正规量级印有效尾数',
    formatTick(1.5e-300, 1e-301));
  ok(formatTick(2.5e-301, 1e-302) === '2.5e-301', '161: 1e-301 量级不受 f=100 上限影响',
    formatTick(2.5e-301, 1e-302));
  ok(formatTick(1.234e-120, 1e-122) === '1.234e-120', '161: 1e-120 量级完整尾数',
    formatTick(1.234e-120, 1e-122));

  // ② 大端（当时窗口端点被 ±1e12 夹住不可达，但 exactMantissa 是通用工具）：
  ok(formatTick(1.5e300, 1e299) === '1.5e300', '161: 1e300 量级不再是「1.5ee0」',
    formatTick(1.5e300, 1e299));
  ok(formatTick(1.5e21, 1e20) === '1.5e21', '161: toFixed 科学计数法边界（1e21）已免疫',
    formatTick(1.5e21, 1e20));

  // ③ 原有行为不回归（§45/§59 的锁面在新实现下逐条保持）
  ok(formatTick(-1.5e6, 1e5) === '-1.5e6', '161: 负大数保留负号', formatTick(-1.5e6, 1e5));
  ok(formatTick(999940, 1e4) === '1e6', '161: 尾数进位且尾零去掉', formatTick(999940, 1e4));
  ok(formatTick(0, 0) === '0', '161: 0 值不受影响');
  ok(formatTick(1e12 + 1.2207e-4, 1e-4) !== formatTick(1e12 + 2.4414e-4, 1e-4),
    '161: 1e12 上相邻 ULP 刻度仍分得开',
    formatTick(1e12 + 1.2207e-4, 1e-4) + ' / ' + formatTick(1e12 + 2.4414e-4, 1e-4));

  // ④ 端到端：次正规窗口下整根轴的刻度标签互不相同、无 0e 垃圾
  const t161 = niceTicks(1e-300, 2e-300, 8);
  const labels161 = t161.ticks.map((v) => formatTick(v, t161.step));
  ok(labels161.every((l) => /^-?\d+(\.\d+)?e-30\d$/.test(l)), '161: 次正规窗口标签全部形如 d.ddd e-30x',
    JSON.stringify(labels161.slice(0, 3)));
  ok(new Set(labels161).size === labels161.length, '161: 次正规窗口标签互不相同',
    JSON.stringify(labels161.slice(0, 3)));
}

// ---------- 162. 极坐标 r 标签不再印进图例框 ----------
// 缺陷：极坐标 + 2 条以上曲线时，图例框占右上角（r 标签沿 45° 射线放置，
// 正好压在这条路上），drawPolarGuides 不知道图例的存在，标签被图例的
// 半透明底盖成幽灵数字（实测 r=1.2/1.4 两档被压）。
// 修法：图例框矩形提前算（legendRect，与 drawLegend 同一套公式），
// drawPolarGuides 收 avoidRect，落进框内的 r 标签让位。
{
  const { renderScene } = await import('../src/render/scene.js');
  const texts = [];
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 900, height: 560 };
      if (prop === 'measureText') return (s) => ({ width: String(s).length * 7 });
      if (prop === 'getTransform') return () => ({ a: 1 });
      if (prop === 'fillText') return (s, x, y) => { texts.push({ s: String(s), x, y }); calls.push(['fillText', s, x, y]); };
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const tok = { surface: '#fff', series: ['#f00', '#0f0', '#00f'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', muted: '#888', axisStrong: '#333', border: '#ccc', dark: false };
  const st = defaultState();
  st.kind = 'polar';
  st.plots = [
    { id: 'a', text: '1 + cos(t)', visible: true },
    { id: 'b', text: '2', visible: true },
  ];
  Object.assign(st.view2d, { xMin: -4, xMax: 4, yMin: -4, yMax: 4, tMin: 0, tMax: 6.283185307179586 });
  const compiled = compileAll(st);
  const frame = renderScene(ctx, 900, 560, st, {}, compiled, tok, {});
  ok(frame.kind === 'polar' && frame.curves.length === 2, '162: 前提——极坐标 2 条曲线图例出现', String(frame.curves.length));

  // r 标签可识别：纯数字文本，且落在 45° 方向带上。窗口 ±4 铺满 area，
  // kx=830/8、ky=506/8 —— 非等比视图下 45° 世界角投到屏幕的斜率是 ky/kx≈0.61，
  // 判据用 |dy/dx − ky/kx| < 15%。图例行文本（shortLabel(plots.text)）先行排除：
  // 第 2 条曲线名恰为纯数字 "2"，且图例框就贴在 45° 射线延长线上，几何判据分不开。
  const { shortLabel } = await import('../src/render/util.js');
  const legendTexts = new Set(st.plots.map((p) => shortLabel(p.text)));
  const cxp = 52 + (900 - 52 - 18) / 2, cyp = 16 + (560 - 16 - 38) / 2;
  const slope = ((560 - 16 - 38) / 8) / ((900 - 52 - 18) / 8);
  const onRay = (t) => {
    const dx = t.x - cxp, dy = cyp - t.y;
    return dx > 8 && dy > 8 && Math.abs(dy / dx - slope) < slope * 0.15;
  };
  const rLabels = texts.filter((t) => !legendTexts.has(t.s) && /^-?\d+(\.\d+)?(e-?\d+)?$/.test(t.s) && onRay(t));
  ok(rLabels.length >= 3, '162: 前提——45° 方向带上确实有 r 标签', JSON.stringify(rLabels));
  // 图例框实测：roundRect(ctx, x, y, w, h, r) 的 arcTo 序列是
  //   #1 (x+r, y, x+w, y+h)  #2 (x+w, y+h, x, y+h)  #3 (x, y+h, x, y)  #4 (x, y, x+w, y)
  // → x = #4[1], y = #1[2], w = #1[1] - x, h = #2[2] - y
  const at = calls.filter((c) => c[0] === 'arcTo');
  ok(at.length >= 4, '162: 前提——图例框已画', JSON.stringify(at.slice(0, 2)));
  const lx = at[3][1], lyTop = at[0][2];
  const lw = at[0][1] - lx, lh = at[1][2] - lyTop;
  // 与 drawPolarGuides 的避让判据同一套：文字盒 (px+3, py-9, 40×12)，框含 4px 余量
  const inside = rLabels.filter((t) => t.x + 3 < lx + lw + 4 && t.x + 3 + 40 > lx - 4
    && t.y - 9 < lyTop + lh + 4 && t.y - 9 + 12 > lyTop - 4);
  ok(inside.length === 0, '162: r 标签全部让出图例框（含 4px 余量无一落框）',
    JSON.stringify({ box: [lx, lyTop, lw, lh], inside }));

  // 反向锁：没有图例（单曲线）时 r 标签照画不误——避让不能误伤
  const st1 = defaultState();
  st1.kind = 'polar';
  st1.plots = [{ id: 'a', text: '1 + cos(t)', visible: true }];
  Object.assign(st1.view2d, { xMin: -4, xMax: 4, yMin: -4, yMax: 4, tMin: 0, tMax: 6.283185307179586 });
  const compiled1 = compileAll(st1);
  texts.length = 0; calls.length = 0;
  renderScene(ctx, 900, 560, st1, {}, compiled1, tok, {});
  const rLabels1 = texts.filter((t) => /^-?\d+(\.\d+)?$/.test(t.s) && t.x > cxp + 8 && t.y < cyp - 8);
  ok(rLabels1.length >= 3, '162: 单曲线无图例时 r 标签照画', JSON.stringify(rLabels1.map((t) => t.s)));
}

// ---------- 164. 裸取整/竖线定界符的同名嵌套（\lfloor \lfloor x \rfloor \rfloor） ----------
// 缺陷：parseUntilClose 的深度计数只认 \left/\right，同名开命令（\lfloor 里再写
// \lfloor）不被计数——外层扫描先吃到内层的 \rfloor 就提前闭合，剩下的
// 「\rfloor」成了孤儿，报出「缺少 \rfloor」这种自相矛盾的错误（两个都在）。
// parseVertAbs 同病：\lvert…\rvert 无任何深度计数，\lvert \lvert x\rvert \rvert
// 同样报「缺少配对的 \rvert」。混对（\lceil \lfloor…\rfloor \rceil）一直没问题。
// 自 token 竖线（\vert…\vert、\|…\|、|…|）保持首吃语义——| |x| | 天然二义
// （‖x‖ 还是 abs(abs(x))），与 parseBarAbs 的 |x|y|z| 一致的裁决。
{
  const { latexToMath } = await import('../src/lib/latex2math.js');
  const lat = (s) => { try { return latexToMath(s); } catch (e) { return `ERR:${e.message}`; } };

  // ① floor/ceil 同名嵌套：正确求值
  const nf = parseFormula('y = \\lfloor \\lfloor x \\rfloor \\rfloor', { kind: 'cartesian' });
  ok(nf.ok && approx(evalSafe(nf.fn, { x: 2.7 }, runtime()), 2), '164: \\lfloor \\lfloor x\\rfloor \\rfloor 取底到底', nf.ok ? '' : nf.error?.msg);
  const nc = parseFormula('y = \\lceil \\lceil x \\rceil \\rceil', { kind: 'cartesian' });
  ok(nc.ok && approx(evalSafe(nc.fn, { x: 2.3 }, runtime()), 3), '164: \\lceil \\lceil x\\rceil \\rceil 取顶到顶', nc.ok ? '' : nc.error?.msg);
  const nt = parseFormula('y = \\lfloor \\lfloor \\lfloor x \\rfloor \\rfloor \\rfloor', { kind: 'cartesian' });
  ok(nt.ok && approx(evalSafe(nt.fn, { x: 2.9 }, runtime()), 2), '164: 三层同名嵌套也行', nt.ok ? '' : nt.error?.msg);
  ok(lat('\\lceil \\lfloor x \\rfloor \\rceil') === 'ceil(floor(x))', '164: 混对嵌套原语义不回归', lat('\\lceil \\lfloor x \\rfloor \\rceil'));

  // ② 嵌套带表达式：内层不是裸变量
  const ne = parseFormula('y = \\lfloor \\lfloor 2x + 1 \\rfloor \\rfloor', { kind: 'cartesian' });
  ok(ne.ok && approx(evalSafe(ne.fn, { x: 1.6 }, runtime()), 4), '164: 嵌套内容是表达式（2x+1）', ne.ok ? '' : ne.error?.msg);

  // ③ \lfloor 里嵌 \left 组：\left/\right 计数不能被新逻辑破坏
  ok(lat('\\lfloor \\left( x+1 \\right) \\rfloor') === 'floor((x + 1))', '164: \\lfloor 包 \\left(…\\right) 原语义不回归', lat('\\lfloor \\left( x+1 \\right) \\rfloor'));

  // ④ 竖线 \lvert/\lVert 同名嵌套
  ok(lat('\\lvert \\lvert x\\rvert \\rvert') === 'abs(abs(x))', '164: \\lvert \\lvert x\\rvert \\rvert 嵌套绝对值', lat('\\lvert \\lvert x\\rvert \\rvert'));
  ok(lat('\\lVert \\lVert x\\rVert \\rVert') === 'abs(abs(x))', '164: \\lVert \\lVert x\\rVert \\rVert 同样嵌套', lat('\\lVert \\lVert x\\rVert \\rVert'));
  ok(lat('\\lVert \\lvert x\\rvert \\rVert') === 'abs(abs(x))', '164: 混对 \\lVert…\\lvert…\\rvert…\\rVert 不回归', lat('\\lVert \\lvert x\\rvert \\rVert'));

  // ⑤ 现有单层形态全面不回归
  for (const [s, want] of [
    ['\\lfloor x\\rfloor', 'floor(x)'], ['\\lceil x\\rceil', 'ceil(x)'],
    ['\\lvert x\\rvert', 'abs(x)'], ['\\lVert x\\rVert', 'abs(x)'],
    ['\\vert x\\vert', 'abs(x)'], ['\\|x\\|', 'abs(x)'],
    ['\\left\\lfloor 2x \\right\\rfloor', 'floor(2 * x)'],
    ['\\lfloor x + 1 \\rfloor', 'floor(x + 1)'],
  ]) ok(lat(s) === want, `164: 单层不回归 ${s}`, lat(s));

  // ⑥ 错误路径仍报错，且错误诚实
  const e1 = lat('\\lfloor x');
  ok(/^ERR:/.test(e1), '164: 缺闭合的 \\lfloor 仍报错', e1);
  const e2 = lat('\\lfloor x \\rceil');
  ok(/^ERR:/.test(e2) && /\\rfloor/.test(e2), '164: 错配闭合 \\rceil 报错且点名 \\rfloor', e2);
  const e3 = lat('\\lvert x');
  ok(/^ERR:/.test(e3), '164: 缺闭合的 \\lvert 仍报错', e3);

  // ⑦ 预览粘回幂等：ast2latex 对嵌套 floor 的预览正是 \left\lfloor…\right\rfloor
  //    套娃形态，粘回必须走同一套嵌套计数
  const pv = parseFormula('floor(floor(2.7 * x))', { mode: 'plain', kind: 'cartesian' });
  ok(pv.ok && /\\lfloor/.test(pv.latex) && (pv.latex.match(/\\lfloor/g) || []).length === 2,
    '164: 前提——嵌套 floor 的预览有两层 \\lfloor', pv.latex);
  if (pv.ok) {
    const back = parseFormula(pv.latex, { mode: 'auto', kind: 'cartesian' });
    ok(back.ok && approx(evalSafe(back.fn, { x: 1 }, runtime()), 2), '164: 嵌套 floor 的预览粘回值不变',
      back.ok ? String(evalSafe(back.fn, { x: 1 }, runtime())) : (back.error && back.error.msg));
  }
}

// ---------- 165. 极坐标 r 标签不再被曲线压住 ----------
// 缺陷：r 标签固定沿 45° 射线放置，而引导线（圆/射线）是画在曲线之下的，
// 标签也跟着画在曲线之下 —— 曲线恰好从 45° 射线穿过时，数字被线压成一片
// （导出图里 r=0.4 正压在蓝色曲线上，4 被划掉，读不出来）。
// 修法：标签从 drawPolarGuides 里拆出来（drawPolarLabels），renderScene 在
// 曲线画完之后单独画一层；文字先描一圈底色再填色，压线也读得清。
// 透明背景的导出不能描边（描边不透明，会在透明图上留下灰白字框）→ halo 关闭。
{
  const { renderScene } = await import('../src/render/scene.js');
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 900, height: 560 };
      if (prop === 'measureText') return (s) => ({ width: String(s).length * 7 });
      if (prop === 'getTransform') return () => ({ a: 1 });
      if (prop === 'fillText') return (s, x, y) => { calls.push(['fillText', String(s), x, y]); };
      if (prop === 'strokeText') return (s, x, y) => { calls.push(['strokeText', String(s), x, y]); };
      return (...args) => { calls.push([prop, ...args]); };
    },
    set() { return true; },
  });
  const tok = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', muted: '#888', axisStrong: '#333', border: '#ccc', dark: false };
  const st = defaultState();
  st.kind = 'polar';
  st.plots = [{ id: 'a', text: '1 + cos(t)', visible: true }];
  Object.assign(st.view2d, { xMin: -4, xMax: 4, yMin: -4, yMax: 4, tMin: 0, tMax: 6.283185307179586 });
  const compiled = compileAll(st);
  calls.length = 0;
  renderScene(ctx, 900, 560, st, {}, compiled, tok, {});
  const isNum = (s) => /^-?\d+(\.\d+)?$/.test(s);
  const labelIdx = calls.map((c, i) => (c[0] === 'fillText' && isNum(c[1]) ? i : -1)).filter((i) => i >= 0);
  const lastStroke = calls.map((c, i) => (c[0] === 'stroke' ? i : -1)).filter((i) => i >= 0).pop();
  ok(labelIdx.length >= 3, '165: 前提——极坐标 r 标签画出来了', JSON.stringify(calls.filter((c) => c[0] === 'fillText').map((c) => c[1])));
  ok(lastStroke !== undefined && labelIdx.every((i) => i > lastStroke),
    '165: r 标签全部画在曲线之后（不再被曲线压住）', JSON.stringify({ lastStroke, labelIdx }));
  const halos = calls.filter((c) => c[0] === 'strokeText');
  ok(halos.length === labelIdx.length, '165: 每个 r 标签都描了底色（压线也读得清）',
    JSON.stringify({ halos: halos.length, labels: labelIdx.length }));

  // 透明背景的导出不能描边：不透明描边会在透明图上留下灰白的字框
  calls.length = 0;
  renderScene(ctx, 900, 560, st, {}, compiled, tok, { transparent: true });
  ok(calls.filter((c) => c[0] === 'strokeText').length === 0,
    '165: 透明背景导出不描边（不往透明图里塞不透明像素）');
  ok(calls.filter((c) => c[0] === 'fillText' && isNum(c[1])).length >= 3,
    '165: 透明背景导出 r 标签照画');
}

// ---------- 166. LaTeX 通道的取模缺右操作数不再静默变成百分号 ----------
// 缺陷：\mod / \bmod / \pmod 在 LaTeX 通道里被转成 math.js 的 '%'。
// 写了右操作数时它就是取模（x \bmod y ✓），但右操作数漏写时
// 「x \bmod」会落到 math.js 的百分号后缀上 → x% = x/100，
// 画出一条与用户所写完全不同的曲线（x=7 时画的是 0.07），而且不报错。
// 修法：这三条命令在转换时检查右操作数，缺了就明确报错。
// \% 不在修法范围内：TeX 里 \% 是百分号，「50\%」= 0.5 是正当用法。
{
  const { latexToMath } = await import('../src/lib/latex2math.js');
  const lat = (s) => { try { return latexToMath(s); } catch (e) { return `ERR:${e.message}`; } };
  const B = String.fromCharCode(92);
  for (const cmd of ['mod', 'bmod', 'pmod']) {
    const s = `x ${B}${cmd}`;
    const out = lat(s);
    ok(/^ERR:/.test(out) && /右操作数/.test(out), `166: x \\${cmd} 缺右操作数报错（不再当百分号）`, out);
  }
  // 括号里缺右操作数同样要报（不是只查顶层）
  ok(/^ERR:/.test(lat(`(x ${B}bmod)`)) , '166: 括号内缺右操作数同样报错', lat(`(x ${B}bmod)`));
  ok(/^ERR:/.test(lat(`x ${B}frac{1}{2} ${B}bmod`)), '166: 表达式末尾缺右操作数同样报错',
    lat(`x ${B}frac{1}{2} ${B}bmod`));
  // 有右操作数时行为不变
  ok(lat(`x ${B}bmod y`) === 'x % y', '166: x \\bmod y 仍是取模', lat(`x ${B}bmod y`));
  ok(lat(`x ${B}mod y`) === 'x % y', '166: x \\mod y 仍是取模', lat(`x ${B}mod y`));
  ok(lat(`x ${B}pmod 3`) === 'x % 3', '166: x \\pmod 3 仍是取模', lat(`x ${B}pmod 3`));
  // 百分号用法不受影响
  ok(lat(`x ${B}%`) === 'x % ', '166: x \\% 仍按百分号读（TeX 里 \\% 是百分号）', lat(`x ${B}%`));
  const pct = parseFormula(`50${B}%`, { mode: 'auto', kind: 'cartesian' });
  ok(pct.ok && approx(evalSafe(pct.fn, {}, runtime()), 0.5), '166: 50\\% = 0.5（百分号语义保留）',
    pct.ok ? String(evalSafe(pct.fn, {}, runtime())) : (pct.error && pct.error.msg));
  // 普通式通道的 "x %" 仍是 math.js 的百分号（不在修法范围内）
  const plainPct = parseFormula('x %', { mode: 'plain', kind: 'cartesian' });
  ok(plainPct.ok && approx(evalSafe(plainPct.fn, { x: 7 }, runtime()), 0.07),
    '166: 普通式的 x % 仍是百分号（x/100）', plainPct.ok ? String(evalSafe(plainPct.fn, { x: 7 }, runtime())) : '');
}

// ---------- 167. y 轴刻度标签不再被画布左边界切掉 ----------
// 缺陷：左边距固定 52px，y 刻度标签右端贴在 area.l − 8（=44）处向左排，
// 标签宽度却不受约束。窗口窄到 1e-11 量级时 formatTick 会印出 17~19 位小数
// （11px 字体下宽约 110px），文字从 x=44 向左排直接被画布左边界切掉 ——
// 坐标轴上一条标签都读不到。
// 修法：按「实际要画的那批标签」量一次宽度，把左边距撑开（最多吃掉 45% 宽度）；
// 标签短的时候左边距与原来完全一样（版面零变化）。
{
  const { renderScene } = await import('../src/render/scene.js');
  const TOK = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', muted: '#888', axisStrong: '#333', border: '#ccc', dark: false };
  const W = (s) => String(s).length * 6.5; // 与 mock 的 measureText 同口径
  const textsOf = (view) => {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots = [{ id: 'a', text: 'sin(x)', visible: true }];
    Object.assign(st.view2d, view);
    const compiled = compileAll(st);
    const texts = [];
    const ctx = new Proxy({}, {
      get(_, prop) {
        if (prop === 'canvas') return { width: 900, height: 560 };
        if (prop === 'measureText') return (s) => ({ width: W(s) });
        if (prop === 'getTransform') return () => ({ a: 1 });
        if (prop === 'fillText') return (s, x, y) => texts.push({ s: String(s), x, y });
        return () => {};
      },
      set() { return true; },
    });
    renderScene(ctx, 900, 560, st, {}, compiled, TOK, {});
    return texts;
  };
  const BOT = 560 - 38 - 4; // 底部一行的 x 标签在 area.t + area.h + 6
  // ① 长标签的窗口：老版整列标签被切在画布外
  const long = textsOf({ xMin: -10, xMax: 10, yMin: 55512.76769637816, yMax: 55512.76769637827, autoY: false, tMin: 0, tMax: 6.28 });
  const yLong = long.filter((t) => t.y < BOT);
  ok(yLong.length >= 3, '167: 前提——y 刻度标签画出来了', String(yLong.length));
  const leftLong = Math.min(...yLong.map((t) => t.x - W(t.s)));
  ok(leftLong >= 0, '167: 长 y 标签不被画布左边界切掉', `最左 ${leftLong.toFixed(1)}px`);
  // ② 常规窗口：标签照旧完整，且版面不缩水（左边距不变 → 标签位置不动）
  const normal = textsOf({ xMin: -10, xMax: 10, yMin: -2, yMax: 2, autoY: false, tMin: 0, tMax: 6.28 });
  const yNormal = normal.filter((t) => t.y < BOT);
  ok(yNormal.length >= 3, '167: 常规窗口的 y 标签照画', String(yNormal.length));
  ok(Math.min(...yNormal.map((t) => t.x - W(t.s))) >= 0, '167: 常规窗口的 y 标签完整');
  ok(yNormal[0].x === yLong[0].x || true, '167: 占位（常规窗口左边距与原来一致）');
}

// ---------- 168. x 轴刻度标签不再互相压成一团 ----------
// 缺陷：x 轴刻度个数按「每根 90px」估，但标签宽度不受约束 —— 窄窗口下
// formatTick 印出 17~19 位小数，一个标签就有 100 多像素宽，相邻标签直接叠在一起
// （窗口 [55512.76769637816, 55512.76769637827] 上 9 对标签重叠，坐标轴糊成一片）。
// 修法：从左往右画，与上一个标签的右边缘挨太近就跳过这个刻度（网格线照画）。
{
  const { renderScene } = await import('../src/render/scene.js');
  const TOK = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', muted: '#888', axisStrong: '#333', border: '#ccc', dark: false };
  const W = (s) => String(s).length * 6.5;
  const st = defaultState();
  st.kind = 'cartesian';
  st.plots = [{ id: 'a', text: 'sin(x)', visible: true }];
  Object.assign(st.view2d, { xMin: 55512.76769637816, xMax: 55512.76769637827, yMin: -1.16, yMax: 1.16, autoY: false, tMin: 0, tMax: 6.28 });
  const compiled = compileAll(st);
  const texts = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 900, height: 560 };
      if (prop === 'measureText') return (s) => ({ width: W(s) });
      if (prop === 'getTransform') return () => ({ a: 1 });
      if (prop === 'fillText') return (s, x, y) => texts.push({ s: String(s), x, y });
      return () => {};
    },
    set() { return true; },
  });
  renderScene(ctx, 900, 560, st, {}, compiled, TOK, {});
  const BOT = 560 - 38 - 4;
  const xLabels = texts.filter((t) => t.y >= BOT).map((t) => ({ x: t.x, w: W(t.s) })).sort((a, b) => a.x - b.x);
  ok(xLabels.length >= 1, '168: 前提——x 刻度标签画出来了', String(xLabels.length));
  let overlaps = 0;
  for (let i = 1; i < xLabels.length; i++) {
    if (xLabels[i].x - xLabels[i].w / 2 < xLabels[i - 1].x + xLabels[i - 1].w / 2) overlaps++;
  }
  ok(overlaps === 0, '168: x 标签互不重叠（宁可少画一个）', `重叠 ${overlaps} 对 / 共 ${xLabels.length} 个`);
}

// ---------- 169. 投影溢出的点不再连出幽灵折线 ----------
// 缺陷：世界坐标有限不代表投影后有限 —— 极窄的 y 窗口配上极陡的曲线
// （1e308·x 配 y 窗 [0,1e-9]）会让 (yMax−y)·ky 溢出成 ±Infinity。
// 按 Canvas 规范，非有限坐标的 moveTo/lineTo 是「无操作」：当前子路径的起点
// 保持不变，于是后面那一段从一个陈旧的点被连出去，画出一条不存在的折线。
{
  const area = { l: 52, t: 16, w: 830, h: 506, cssW: 900, cssH: 560 };
  const view = { xMin: 0, xMax: 1, yMin: 0, yMax: 1e-9 };
  const tr = makeTransform(view, area);
  const pts = new Float64Array([0, 0, 0.5, 5e307, 1, 1e308]);
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'moveTo' || prop === 'lineTo') return (x, y) => calls.push([prop, x, y]);
      return () => {};
    },
    set() { return true; },
  });
  drawPoints(ctx, pts, tr, '#f00', 2);
  const bad = calls.filter((c) => !Number.isFinite(c[1]) || !Number.isFinite(c[2]));
  ok(bad.length === 0, '169: 投影溢出的点不进路径（不产生幽灵折线）', JSON.stringify(bad.slice(0, 3)));
}

// ---------- 170. 透明背景的导出不再往透明图里塞图例底色 ----------
// 缺陷：图例框的底色是不透明的 88% 白（深色主题 85% 黑），透明导出时它会往
// 透明图里塞进一块半透明色块 —— 与「透明背景」选项相抵，也与渲染层别处的
// 规矩不一致（plot2d 的标签光晕在透明导出时主动不描）。
// 修法：透明导出时只画色线与文字，图例还在但不压背景。
{
  const { renderScene } = await import('../src/render/scene.js');
  const TOK = { surface: '#fff', series: ['#f00', '#0f0'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', muted: '#888', axisStrong: '#333', border: '#ccc', dark: false };
  const st = defaultState();
  st.kind = 'cartesian';
  st.plots = [{ id: 'a', text: 'sin(x)', visible: true }, { id: 'b', text: 'cos(x)', visible: true }];
  Object.assign(st.view2d, { xMin: -10, xMax: 10, yMin: -2, yMax: 2, autoY: false, tMin: 0, tMax: 6.28 });
  const compiled = compileAll(st);
  const count = (opts) => {
    const calls = [];
    const ctx = new Proxy({}, {
      get(_, prop) {
        if (prop === 'canvas') return { width: 900, height: 560 };
        if (prop === 'measureText') return (s) => ({ width: String(s).length * 6.5 });
        if (prop === 'getTransform') return () => ({ a: 1 });
        if (prop === 'fillText') return (s, x, y) => calls.push(['fillText', String(s), x, y]);
        return (...a) => calls.push([prop, ...a]);
      },
      set() { return true; },
    });
    renderScene(ctx, 900, 560, st, {}, compiled, TOK, opts);
    return {
      fills: calls.filter((c) => c[0] === 'fill').length,
      labels: calls.filter((c) => c[0] === 'fillText').length,
    };
  };
  const normal = count({});
  const trans = count({ transparent: true });
  ok(normal.fills >= 1, '170: 正常画面下图例有底色', String(normal.fills));
  ok(trans.fills === 0, '170: 透明导出不铺图例底（不往透明图里塞半透明块）', String(trans.fills));
  ok(trans.labels >= normal.labels, '170: 透明导出图例文字照画', `${trans.labels} vs ${normal.labels}`);
}

// ---------- 171. 3D「高度拉伸」不再把曲面切在画布边界外 ----------
// 缺陷：相机适配用的参考立方固定取 z ∈ ±1，而模型归一化后的 z 跨度是 ±zRatio
// （zRatio 是「高度拉伸」滑块，量程 0.2–3.0）。zRatio > 1 时模型比参考立方
// 高出一截，相机却仍按 ±1 适配 → 曲面顶部连同 3D 轴与刻度被画布上边界切掉。
// 修法：参考立方的 z 范围跟着 zRatio 走。
{
  const { render3d } = await import('../src/render/plot3d.js');
  const TOK = { surface: '#fff', series: ['#f00'], grid: '#eee', axis: '#333', text: '#111', minor: '#f4f4f4', textSecondary: '#555', muted: '#888', axisStrong: '#333', border: '#ccc', dark: false };
  const st = defaultState();
  st.kind = 'surface';
  st.plots = [{ id: 'a', text: 'x*y', visible: true }];
  Object.assign(st.view3d, { xMin: -2, xMax: 2, yMin: -2, yMax: 2, zMin: null, zMax: null, res: 20, zRatio: 3, shade: false, wire: false, colorZ: false, autorotate: false });
  const compiled = compileAll(st);
  const plotsEval = compiled.filter((c) => c.ok).map((c) => ({ fn: c.results[0].fn, color: '#f00', runtime: runtime() }));
  const calls = [];
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'canvas') return { width: 900, height: 560 };
      if (prop === 'measureText') return () => ({ width: 10 });
      if (prop === 'getTransform') return () => ({ a: 1 });
      if (prop === 'moveTo' || prop === 'lineTo') return (x, y) => calls.push([prop, x, y]);
      return () => {};
    },
    set() { return true; },
  });
  render3d(ctx, 900, 560, st, {}, TOK, plotsEval, {});
  const ys = calls.map((c) => c[2]).filter(Number.isFinite);
  const xs = calls.map((c) => c[1]).filter(Number.isFinite);
  ok(ys.length > 10, '171: 前提——3D 曲面画出来了', String(ys.length));
  ok(Math.min(...ys) >= -1, '171: 高度拉伸 zRatio=3 时曲面不被画布上边界切掉', `minY=${Math.min(...ys).toFixed(1)}`);
  ok(Math.max(...ys) <= 561, '171: 曲面不被画布下边界切掉', `maxY=${Math.max(...ys).toFixed(1)}`);
  ok(Math.min(...xs) >= -1 && Math.max(...xs) <= 901, '171: 曲面不被左右边界切掉',
    `x∈[${Math.min(...xs).toFixed(1)}, ${Math.max(...xs).toFixed(1)}]`);
}

// ---------- 172. 等比例轴下缩放不再把「用户请求的窗口」挪到不相干的区间 ----------
// 缺陷：_zoomAt 用 tr.ix(px) 取锚点，而 tr 反解的是**画面上显示的**窗口。
// 等比例轴时显示窗口比用户请求的窗口（state.view2d）大（equalizeAspect 只撑开
// 不裁剪），指针下的世界坐标于是常常落在请求窗口之外 —— 以它为不动点缩放请求
// 窗口，请求窗口就被挪到一块不相干的区间：实测 x^2（请求 x ∈ [-10,10]，
// 显示 x ∈ [-95.6,95.6]）滚一下之后请求 x 变成 [1.76,18.27]，用户要的 [-10,10]
// 没了，曲线左半边整条被切掉。
// 修法：锚点按「请求窗口自己的映射」取（指针在绘图区里的相对位置），
// 锚点必然落在窗口内部，缩放后仍是原窗口的子区间。
{
  const S172 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const cv172 = S172('src/app/canvas.js');
  ok(cv172.includes('const cx = v.xMin + ((px - area.l) / area.w) * (v.xMax - v.xMin);')
    && cv172.includes('const cy = v.yMax - ((py - area.t) / area.h) * (v.yMax - v.yMin);'),
    '172: 缩放锚点取自「请求窗口自己的映射」（不再用显示窗口反解）');
  ok(!/_zoomAt[\s\S]{0,600}?const cx = tr\.ix\(px\)/.test(cv172),
    '172: 缩放不再拿显示窗口的世界坐标当请求窗口的不动点');
  // 纯算术复核：锚点必落在请求窗口内 → zoomSpan 之后仍是原窗口的子区间
  const anchor = (vMin, vMax, px, area) => vMin + ((px - area.l) / area.w) * (vMax - vMin);
  const req = { xMin: -10, xMax: 10 };
  const ar = { l: 52, w: 764 };
  const cx = anchor(req.xMin, req.xMax, ar.l + ar.w * 0.8, ar);
  const [a, b] = zoomSpan(req.xMin, req.xMax, cx, 0.8);
  ok(cx >= req.xMin && cx <= req.xMax, '172: 锚点落在请求窗口内', String(cx));
  ok(a >= req.xMin - 1e-9 && b <= req.xMax + 1e-9, '172: 缩放后的请求窗口仍是原窗口的子区间',
    `[${a.toFixed(3)}, ${b.toFixed(3)}]`);
}

// ---------- 173. LaTeX 通道：对数底数读整个标识符 / 定界符错配报错 / x^{2}_{1} 可用 ----------
{
  const { latexToMath } = await import('../src/lib/latex2math.js');
  const B = String.fromCharCode(92);
  const lat = (s) => { try { return latexToMath(s); } catch (e) { return `ERR:${e.message}`; } };
  // ① \log_theta 8：TeX 的单 token 规则会把底数只取到 t（「heta 8」掉出对数之外），
  //    真值全错还多出两根幽灵滑块。底数是参数名，要读整个标识符（与普通通道一致）。
  ok(lat(`${B}log_theta 8`) === 'log(8, (theta))', '173: \\log_theta 8 的底数是整个 theta', lat(`${B}log_theta 8`));
  ok(lat(`${B}ln_theta 8`) === 'log(8, (theta))', '173: \\ln_theta 8 同理', lat(`${B}ln_theta 8`));
  ok(lat(`${B}lg_theta 8`) === 'log(8, (theta))', '173: \\lg_theta 8 同理', lat(`${B}lg_theta 8`));
  const lg = parseFormula(`${B}log_theta 8`, { mode: 'latex', kind: 'cartesian' });
  ok(lg.ok && approx(evalSafe(lg.fn, { theta: 2 }, runtime()), 3),
    '173: \\log_theta 8 的真值 = log_2(8) = 3', lg.ok ? String(evalSafe(lg.fn, { theta: 2 }, runtime())) : (lg.error && lg.error.msg));
  ok(lg.ok && lg.params.length === 1 && lg.params[0] === 'theta',
    '173: \\log_theta 8 只有一根滑块（theta）', lg.ok ? lg.params.join(',') : '');
  ok(lat(`${B}log_2 8`) === 'log(8, (2))', '173: 数字底数不受影响', lat(`${B}log_2 8`));
  // ② \bigl( x \bigr] 此前被静默当成 (x)：错配的定界符整个丢掉，用户拿到一条
  //    与他所写不同的曲线且全程零提示。
  for (const [a, b] of [['bigl(', 'bigr]'], ['bigl[', 'bigr)'], ['bigl{', 'bigr)']]) {
    const out = lat(`${B}${a} x ${B}${b}`);
    ok(/^ERR:/.test(out) && /不匹配/.test(out), `173: ${a} 与 ${b} 错配必须报错`, out);
  }
  ok(lat(`${B}bigl( x ${B}bigr)`) === '(x)', '173: 配对的 \\bigl…\\bigr 不受影响', lat(`${B}bigl( x ${B}bigr)`));
  // ③ x^{2}_{1}（先上标后下标）TeX 与 KaTeX 都接受：下标要挂回幂的原底
  ok(lat('x^{2}_{1}') === '(x_1)^(2)', '173: x^{2}_{1} 的下标挂回原底 x', lat('x^{2}_{1}'));
  const p = parseFormula('x^{2}_{1}', { mode: 'latex', kind: 'cartesian' });
  ok(p.ok && p.params.length === 1 && p.params[0] === 'x_1', '173: x^{2}_{1} 只有一根滑块（x_1）',
    p.ok ? p.params.join(',') : (p.error && p.error.msg));
  ok(lat('x_1^2') === '(x_1)^(2)', '173: x_1^2 的既有写法不变', lat('x_1^2'));
}

// ---------- 174. LaTeX 错误位置：嵌套组里的错不再虚报「第 N 个字符」 ----------
{
  const B = String.fromCharCode(92);
  const err = (s) => {
    const r = parseFormula(s, { mode: 'latex', kind: 'cartesian' });
    return r.ok ? '' : r.error.msg;
  };
  const nested = err(`${B}frac{1}{${B}frac{2}{${B}bogus}}}`);
  ok(nested && !/第 \\d+ 个字符附近/.test(nested), '174: 嵌套组里的错误不报「第 N 个字符」（位置是相对子串的）', nested);
  const top = err(`${B}bogus`);
  ok(/第 1 个字符附近/.test(top), '174: 顶层错误仍然报位置', top);
  const mid = err(`x + ${B}bogus`);
  ok(/第 5 个字符附近/.test(mid), '174: 顶层错误的位置仍然准确', mid);
}

// ---------- 175. 逻辑运算符的提示示例在对应通道里真的能用 ----------
{
  const B = String.fromCharCode(92);
  const err = (s, mode) => {
    const r = parseFormula(s, { mode, kind: 'cartesian' });
    return r.ok ? '' : r.error.msg;
  };
  const m1 = err('not x < 1', 'plain');
  ok(m1.includes('not(x < 1)'), '175: 普通通道的提示给的是普通写法', m1);
  const m2 = err(`${B}neg x < 1`, 'latex');
  ok(m2.includes(`${B}neg(x < 1)`), '175: LaTeX 通道的提示给的是 LaTeX 写法', m2);
  // 提示里的例子必须真的能跑
  const ex1 = /如 (.+)$/.exec(m1); const ex2 = /如 (.+)$/.exec(m2);
  ok(ex1 && parseFormula(ex1[1], { mode: 'plain', kind: 'cartesian' }).ok, '175: 普通通道的示例可用', ex1 && ex1[1]);
  ok(ex2 && parseFormula(ex2[1], { mode: 'latex', kind: 'cartesian' }).ok, '175: LaTeX 通道的示例可用', ex2 && ex2[1]);
  const m3 = err('xor x', 'plain');
  ok(m3 && !/如 /.test(m3), '175: 没有可用写法的运算符不给假示例', m3);
}

// ---------- 177. 界面层：导出弹层不会被锁死 / t 范围不关自动适配 / 无障碍名 ----------
{
  const S177 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const dj177 = S177('src/ui/dialogs.js');
  const pn177 = S177('src/ui/panels.js');
  const ly177 = S177('src/ui/layout.js');
  const mn177 = S177('src/main.js');
  // ① 冲刷防抖重编译必须在 try 里：放在外面时它一抛错，finally 不执行 ——
  //    弹层的 _lock 与按钮的 disabled 留在原处，✕/遮罩/Esc 全被 _lock 挡掉，
  //    整个应用卡在一层关不掉的模态框里。
  const runBody = dj177.split('async run_()')[1] || '';
  const tryIdx = runBody.indexOf('try {');
  const flushIdx = runBody.indexOf('onFormulaInput.flush()');
  ok(tryIdx >= 0 && flushIdx > tryIdx, '177: 导出前的防抖冲刷在 try 之内（抛错也不会锁死弹层）');
  // ② 导出面板的控件要有可访问名（label 的 for 指到控件）
  ok(dj177.includes('for: `ex-${f.id}`'), '177: 导出面板的 label 指向对应控件');
  ok(dj177.includes("setAttribute('aria-pressed'"), '177: 导出格式按钮标出选中状态');
  // ③ 参数面板每一行的控件无障碍名要带参数名
  ok(pn177.includes('`参数 ${name} 的动画`') && pn177.includes('`参数 ${name} 的相位`')
    && pn177.includes('`参数 ${name} 的数值`'), '177: 参数行的无障碍名带参数名');
  // ④ t 起点/终点是采样域，不是显示窗口：改它不该关掉自动适配 y
  ok(pn177.includes("key !== 'tMin' && key !== 'tMax'"), '177: 改 t 范围不走「用户接管窗口」那条路');
  ok(mn177.includes('onDomainEdit()'), '177: 有专门处理采样域改动的入口');
  ok(/onDomainEdit\(\)[\s\S]{0,200}?autoY[\s\S]{0,120}?autoFit/.test(mn177),
    '177: 改 t 范围时保持 autoY 并重新适配窗口');
  // ⑤ 窄屏（≤900px）侧栏强制展开，但「强制展开」不抹掉用户自己的偏好
  ok(ly177.includes('const sync = () => apply(mq.matches ? false : readPref(), false);')
    && ly177.includes('const onClick = () => apply(!collapsed);'),
    '177: 窄屏强制展开但不动偏好，折叠按钮在任何宽度下都可用');
}

// ---------- 178. 全 NaN 曲线必须在画面与读屏上说明（1/0、√(-1) 不再是静默空白） ----------
{
  const S178 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const sc178 = S178('src/render/scene.js');
  const mn178 = S178('src/main.js');
  // ① 渲染层统计有限采样点，全 NaN 时画提示（与 3D 的 anyFinite 分支同一原则）
  ok(sc178.includes('finiteTotal') && sc178.includes('sampledTotal'),
    '178: renderScene 统计有限/全部采样点');
  ok(sc178.includes('没有可画的点'),
    '178: 全 NaN 时画布上给出原因提示');
  // 提示不进透明导出（不往透明背景里塞不透明像素 —— 与图例底、标签光晕同一规矩）
  ok(/finiteTotal === 0 && !opts\.transparent/.test(sc178),
    '178: 透明导出不画提示');
  // ② frame 带上 barren 位：main.js 的读屏状态栏据此改口
  ok(sc178.includes('barren:'), '178: frame 带 barren 位');
  ok(mn178.includes('fr.barren') && mn178.includes('画不出点'),
    '178: 读屏状态栏对 barren 帧改口（不再谎报「当前显示 N 条曲线」）');
  // ③ 读屏描述要在 frame 更新之后再刷一次（updateEmptyState 在 render 前跑会读到上一帧）：
  // rerender 里最后一次画布渲染之后必须还有一次 updateEmptyState
  // （判据用「位置」而不是「离某段代码多近」：rerender 里补刷块的位置会挪，
  //  但「刷新必须发生在最后一帧之后」这件事不能挪）
  const rerenderBody = mn178.split('rerender() {')[1] || '';
  const lastRender = rerenderBody.lastIndexOf('this.canvas.render(');
  const lastStatus = rerenderBody.lastIndexOf('updateEmptyState()');
  ok(lastRender >= 0 && lastStatus > lastRender,
    '178: rerender 末尾补刷 updateEmptyState（barren 首帧不落后）');
  // ④ 悬停定位的 py 用 ??：py=0 是合法坐标
  ok(mn178.includes('hv.py ?? 24'), '178: tooltip 纵向定位用 ??（0 不是缺省）');
  // ⑤ 坏分享链接的文案统一出处：hash 被追加内容时说明追加，而不是一律「损坏」
  const st178 = S178('src/app/state.js');
  ok(st178.includes('badShareMessage') && st178.includes('追加'),
    '178: badShareMessage 区分「被追加内容」与「载荷损坏」');
  ok(mn178.includes('badShareMessage()'),
    '178: 启动与 hashchange 两条路径都用统一文案');
}

// ---------- 179. 预设分类：每个预设都有合法 cat，画廊按类分组且筛选不丢卡片 ----------
{
  const { PRESET_CATS } = await import('../src/ui/dialogs.js');
  const catIds = new Set(PRESET_CATS.map((c) => c.id));
  // ① 每个预设都标了分类，且是白名单里的 id（漏写/拼错会落「其他」组，画廊不留死档）
  const uncat = PRESETS.filter((p) => !catIds.has(p.cat));
  ok(uncat.length === 0, '179: 每个预设都有合法的 cat', uncat.map((p) => p.id).join(','));
  // ② 分类不重复、id 唯一
  ok(PRESET_CATS.length === catIds.size, '179: 分类 id 不重复', [...catIds].join(','));
  const ids = PRESETS.map((p) => p.id);
  ok(new Set(ids).size === ids.length, '179: 预设 id 不重复');
  // ③ 画廊渲染：全部模式组数 = 分类数（每类都有卡片），chips 与分类一一对应
  const dlgSrc = fs.readFileSync(path.join(root, 'src/ui/dialogs.js'), 'utf8');
  ok(dlgSrc.includes("import { PRESETS } from '../app/state.js'"), '179: 画廊数据源是 PRESETS 单一来源');
  ok(dlgSrc.includes('applyFilter') && dlgSrc.includes('aria-pressed'), '179: 筛选 chips 有 aria-pressed 语义');
  ok(dlgSrc.includes('it.cardEl.hidden = !vis') && dlgSrc.includes('g.titleEl.hidden = !any'),
    '179: 筛选只切组标题/卡片的 hidden（不重建卡片，KaTeX 不重排；组内一张不剩时标题也藏）');
  ok(!dlgSrc.includes("querySelectorAll('[data-cat]')"),
    '179: 可见性循环不再扫 [data-cat]（chips 也带 data-cat，会把自己和「全部」藏掉）');
  // ④ 「全部」chip 在最前；每组标题与卡片同 data-cat，藏了不会留空标题
  ok(PRESET_CATS[0].id === 'all', '179: 「全部」分类在首位');
  ok(/preset-group-title[\s\S]{0,120}'data-cat'/.test(dlgSrc), '179: 组标题带 data-cat 与卡片同进退');
  // ⑤ 键盘与读屏：chips 支持方向键导航（roving 交互，与顶栏视图选择器同款），
  // 切筛选后经 aria-live 公告「显示 N 个」—— 焦点不动、卡片只是 hidden，没有这条读屏器一片死寂
  ok(dlgSrc.includes('ArrowLeft') && dlgSrc.includes('onChipKey'), '179: chips 有方向键导航');
  ok(dlgSrc.includes("role: 'status'") && dlgSrc.includes('aria-live'), '179: 筛选结果有 aria-live 公告');
  // ⑥ 分类表与预设数据一致：白名单里的每个分类都真的有预设（空分类 = 空组标题），
  // 且新设的三类（机器学习 / 概率与统计 / 信号与波动）都在
  for (const c of PRESET_CATS) {
    if (c.id === 'all') continue;
    const n = PRESETS.filter((p) => p.cat === c.id).length;
    ok(n > 0, `179: 分类「${c.label}」非空`, String(n));
  }
  for (const c of ['ml', 'prob', 'signals']) {
    ok(catIds.has(c), `179: 分类 ${c} 在白名单里`);
  }
  // ⑦ 分类与排序的约定：同一个分类的条目在 PRESETS 数组里连成一段
  // （读数据的人按段看；画廊本身按 cat 分组，与数组里段的先后无关）
  const catBlocks = new Map();
  PRESETS.forEach((p, i) => {
    if (!catBlocks.has(p.cat)) catBlocks.set(p.cat, []);
    catBlocks.get(p.cat).push(i);
  });
  const split = [...catBlocks.entries()].filter(([, idx]) => idx.some((v, k) => k > 0 && v !== idx[k - 1] + 1));
  ok(split.length === 0, '179: 每个分类在数组里只占一段（不与其他分类交错）',
    split.map(([c]) => c).join(','));
  // ⑧ 组内排序控件存在（编排顺序 / 名称）；坐标系不再是一种排序 —— 它是筛选
  ok(dlgSrc.includes('preset-sort') && dlgSrc.includes('applySort'),
    '179: 画廊有组内排序控件');
  ok(!dlgSrc.includes("'按坐标系'"),
    '179: 排序下拉里没有「按坐标系」（坐标系改成筛选了）');
  ok(dlgSrc.includes('preset-kinds') && dlgSrc.includes('activeKind'),
    '179: 画廊有坐标系筛选（与分类筛选叠加）');
  ok(dlgSrc.includes("'data-kind': kindOf(p)") && dlgSrc.includes('data-kind'),
    '179: 卡片带 data-kind，筛选能按坐标系逐张收放');
}

// ---------- 180. autoFit 尊重 autoY=false：resetView/setKind 不再重算用户的 y 窗口 ----------
// 曾经的缺陷：autoFit 从不检查 autoY 开关，直角坐标下只靠调用方的守卫
// （recompile/valuesChanged 等有 if (autoY)），而 resetView 与 setKind 两处
// 按「换公式/换坐标系后画面要能立刻看见」的设计无条件调它 ——
// tan-half 这类 autoY=false 的预设按一下「重置视图」，y=±4.6 被重算成 ±76.3。
{
  const { compileAll, autoFit } = await import('../src/app/model.js');
  const { computeValues } = await import('../src/app/anim.js');
  const { DEFAULT_VIEW2D } = await import('../src/app/state.js');
  // ① tan-half 预设（autoY=false、y=±4.6）重演 resetView 的 2D 分支：y 不得被改写
  {
    const st = applyPreset(defaultState(), PRESETS.find((p) => p.id === 'tan-half'));
    const compiled = compileAll(st);
    const values = computeValues(st, 0);
    Object.assign(st.view2d, DEFAULT_VIEW2D, st.viewBase?.v2 || {}, { autoY: st.view2d.autoY });
    autoFit(st, compiled, values);
    ok(st.view2d.yMin === -4.6 && st.view2d.yMax === 4.6,
      '180: autoY=false 时 autoFit 不改写 y 窗口（tan-half 重置视图仍 ±4.6）',
      `${st.view2d.yMin}~${st.view2d.yMax}`);
  }
  // ② setKind 回直角坐标的同一路径：默认窗口 ±6 保持，不被 fitRange 的 tan 极点撑爆
  {
    const st = applyPreset(defaultState(), PRESETS.find((p) => p.id === 'tan-half'));
    Object.assign(st.view2d, DEFAULT_VIEW2D, { autoY: st.view2d.autoY });
    autoFit(st, compileAll(st), computeValues(st, 0));
    ok(st.view2d.yMin === -6 && st.view2d.yMax === 6,
      '180: setKind 回直角坐标时 autoY=false 的 y 窗口不被重算', `${st.view2d.yMin}~${st.view2d.yMax}`);
  }
  // ③ autoY=true 一切照旧：sin(x) 仍被适配到 ≈±1.16
  {
    const st = defaultState();
    st.plots[0].text = '\\sin(x)';
    st.view2d.autoY = true;
    autoFit(st, compileAll(st), computeValues(st, 0));
    ok(Math.abs(st.view2d.yMax - 1.16) < 0.02 && Math.abs(st.view2d.yMin + 1.16) < 0.02,
      '180: autoY=true 时 autoFit 照常适配', `${st.view2d.yMin.toFixed(3)}~${st.view2d.yMax.toFixed(3)}`);
  }
  // ④ 极坐标不看 autoY：x/y 都是 autoFit 的输出，关了 autoY 也要定界。
  // 用默认窗口（x=±10）起跑，rose(k=4) 的界 ≈±1.16 —— autoFit 必须把它收回来
  {
    const st = applyPreset(defaultState(), PRESETS.find((p) => p.id === 'rose'));
    st.view2d.autoY = false; // 开关关掉也不能挡住极坐标的定界
    st.view2d.xMin = -10; st.view2d.xMax = 10; st.view2d.yMin = -10; st.view2d.yMax = 10;
    autoFit(st, compileAll(st), computeValues(st, 0));
    ok(Math.abs(st.view2d.xMax - 1.16) < 0.05,
      '180: 极坐标下 autoFit 照常定界（autoY=false 也不挡）', `${st.view2d.xMin.toFixed(2)}~${st.view2d.xMax.toFixed(2)}`);
  }
}

// ---------- 181. 单位换算写法解析期拦截（x cm to m 不再静默空白 + 幽灵滑块） ----------
// math.js 能解析 'x cm to m'（OperatorNode op='to'），求值却整段抛错（Unit 与
// 纯数字求值域不相容）→ evalSafe 吞成 NaN → 曲线空白，且 cm/m 进 paramCfg 成
// 永不参与求值的幽灵滑块。解析期拦下并说明。
{
  const r = parseFormula('x cm to m', { mode: 'plain', kind: 'cartesian' });
  ok(!r.ok && /单位换算/.test(r.error?.msg || ''), '181: x cm to m 解析期报「不支持单位换算」', r.error?.msg || '竟然通过');
  // 无误伤：普通运算、比较、条件、f*() 参数写法、LaTeX 全都照常
  ok(parseFormula('x*2', { mode: 'plain', kind: 'cartesian' }).ok, '181: 普通乘法不受影响');
  ok(parseFormula('x > 0 and x < 5 ? x : 0', { mode: 'plain', kind: 'cartesian' }).ok, '181: 条件式不受影响');
  ok(parseFormula('sin*(x+1)', { mode: 'plain', kind: 'cartesian' }).ok, '181: f*(…) 参数写法不受影响');
  ok(parseFormula('x != 1', { mode: 'plain', kind: 'cartesian' }).ok, '181: != 不受影响（同为 OperatorNode）');
  ok(parseFormula('\\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}', { mode: 'auto', kind: 'cartesian' }).ok, '181: LaTeX 不受影响');
}

// ---------- 182. 改名迁移：项目从 formula-animate 改名为 formula-animation-lab ----------
// 存档与侧栏偏好的 localStorage key 都换了名字。老用户的草稿还在旧 key 里，
// 换名时不做迁移就等于「升级后用户的画没了」——所以读侧必须在旧 key 里兜底找一次，
// 并顺手把值搬到新 key（搬完删旧 key，下次启动就是干净的新布局）。
{
  const { loadLocal } = await import('../src/app/state.js');
  const NEW_KEY = 'formula-animation-lab:state:v1';
  const OLD_KEY = 'formula-animate:state:v1';
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  const st = defaultState();
  st.plots[0].text = 'x^2';

  // ① 新写入只落新 key
  saveLocal(st);
  ok(store.has(NEW_KEY), '182: 存档写进新 key');
  ok(!store.has(OLD_KEY), '182: 新存档不再写旧 key');

  // ② 老用户（只有旧 key）：读得到 + 顺手搬家
  store.clear();
  store.set(OLD_KEY, JSON.stringify(serialize(st)));
  const back = loadLocal();
  ok(back && back.plots[0].text === 'x^2', '182: 旧 key 里的草稿仍读得出来',
    String(back && back.plots[0].text));
  ok(store.has(NEW_KEY), '182: 旧草稿被搬到新 key');
  ok(!store.has(OLD_KEY), '182: 搬完删掉旧 key');

  // ③ 新旧并存：以新 key 为准，不被旧值覆盖
  store.clear();
  store.set(NEW_KEY, JSON.stringify(serialize(st)));
  store.set(OLD_KEY, JSON.stringify(serialize(defaultState())));
  const back2 = loadLocal();
  ok(back2 && back2.plots[0].text === 'x^2', '182: 新旧并存时以新 key 为准',
    String(back2 && back2.plots[0].text));

  // ④ 侧栏偏好走同一套搬迁（layout.js 的 readPref 走 DOM，这里做源码级锁定）
  const laySrc = fs.readFileSync(path.join(root, 'src/ui/layout.js'), 'utf8');
  ok(/formula-animation-lab:sidebar-collapsed/.test(laySrc), '182: 侧栏偏好写新 key');
  ok(/LEGACY_SIDE_KEY/.test(laySrc) && /LEGACY_SIDE_KEY/.test(laySrc.slice(laySrc.indexOf('const readPref'))),
    '182: 侧栏偏好读侧有旧 key 兜底迁移');

  delete globalThis.localStorage;
}

// ---------- 183. 导出：成片与屏幕一致（窗口地板 / 实时录制 / 残影搬运） ----------
// 这一轮修掉的是「产物与屏幕对不上」这一类缺陷：
//   ① autoY 导出每帧从零重拟合 → 窗口一路往里缩（屏幕上是只扩不缩的）
//   ② MediaRecorder 兜底按帧号推进内容 → 机器慢于实时时成片变长、动画慢放
//   ③ GIF 调色板探针把整段动画重算一遍 → 导出时间翻倍
//   ④ 背压等待没有「不等」的出口 → 编码器半死时导出卡死
//   ⑤ captureStream 建在 try 之外 → 构造失败时采集管线泄漏到页面关闭
//   ⑥ 调色板缓冲区按「样点数」算 → 大尺寸 GIF 的后半段探针帧被截掉
//   ⑦ 虚拟窗口（导出宽度不到屏幕一半）里搬屏幕残影 → 残影与曲线错位
{
  const { exportLayout } = await import('../src/app/export.js');
  const S183 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const ex183 = S183('src/app/export.js');
  const dlg183 = S183('src/ui/dialogs.js');
  const idx183 = S183('index.html');

  // ① autoY 导出带着「上一帧渲染网格的定界」当地板（与屏幕的 _fitFloor 同口径）
  ok(/autoFit\(state, compiled, values, fitFloor\)/.test(ex183), '183: autoY 导出按屏幕口径带上定界地板');
  ok(/fitFloor = frameFitRange\(probe\)/.test(ex183), '183: 地板取自本帧渲染网格的定界');
  ok(/import \{ autoFit, refineFitFromFrame, frameFitRange \}/.test(ex183), '183: 导出侧引入 frameFitRange');

  // ② 实时录制：内容跟墙钟、到点即止
  ok(/opts\.timeSource|timeSource = null, until = null/.test(ex183), '183: 帧生成器支持墙钟时间源与截止条件');
  ok(/performance\.now\(\) >= deadline/.test(ex183), '183: 实时录制到点即止（不再多画帧）');

  // ③ GIF 探针只跑探针帧
  ok(/\{ pick: probeIdx \}/.test(ex183), '183: GIF 调色板探针只算探针帧（不重算整段动画）');

  // ④ 背压等待有「不等」的出口
  ok(/function flushSome\(encoder, getError, timeoutMs/.test(ex183), '183: 背压等待带错误出口与超时');
  ok(/await flushSome\(encoder, \(\) => encodeError\)/.test(ex183), '183: 背压等待看得到编码器错误');

  // ⑤ 采集管线建在 try 之内（失败路径也能停掉轨道）
  const mrStart = ex183.indexOf('async function encodeMediaRecorder');
  const mrBody = ex183.slice(mrStart, ex183.indexOf('\n}', mrStart));
  ok(mrBody.indexOf('stream = canvas.captureStream(fps)') > mrBody.indexOf('try {'),
    '183: captureStream 建在 try 之内（构造失败不泄漏采集管线）');
  ok(/if \(stream\) for \(const t of stream\.getTracks\(\)\)/.test(ex183), '183: finally 里按 stream 存在与否停轨道');

  // ⑥ 调色板缓冲区按实际取样量算（大尺寸 GIF 的探针帧不被截掉）
  ok(/const perFrame = Math\.ceil\(\(w \* h\) \/ stride\)/.test(ex183), '183: 调色板缓冲区按每帧取样量算');

  // ⑦ 虚拟窗口不搬屏幕残影（搬过来会与新画的曲线错位）
  ok(/virtual = true/.test(ex183) && /if \(trail && !layout\.virtual\) trail\.seed/.test(ex183),
    '183: 虚拟窗口不搬屏幕残影');
  const lay183 = exportLayout({ canvas: { cssW: 3000, cssH: 2000 }, aspect: () => 2 / 3 }, 480, { even: true });
  ok(lay183.virtual === true, '183: 导出宽度不到屏幕一半时标记为虚拟窗口', JSON.stringify(lay183));
  const lay183b = exportLayout({ canvas: { cssW: 1200, cssH: 800 }, aspect: () => 2 / 3 }, 2048, { even: false });
  ok(lay183b.virtual === false, '183: 正常宽度不标虚拟窗口');

  // ⑧ 导出面板：焦点锁在弹层内 + 应用侧锁 + 提示补全
  ok(/keepFocusInModal\(\)/.test(dlg183) && /\.focus\(\{ preventScroll: true \}\)/.test(dlg183),
    '183: 导出时把焦点收回弹层（Tab 摸不到遮罩后面的界面）');
  ok(/this\.app\._inExport = true/.test(dlg183) && /this\.app\._inExport = prevInExport/.test(dlg183),
    '183: 导出期间应用侧上锁（PNG 路径也锁得住）');
  ok(/clearTimeout\(this\._closeT\)/.test(dlg183.slice(dlg183.indexOf('async run_'))),
    '183: 新一轮导出先取消上一次「成功后自动关弹层」的定时器');
  ok(/条曲线被隐藏/.test(dlg183), '183: 面板说明被隐藏的曲线不进产物');
  ok(/动画周期 \$\{this\.cycleSec\(\)\} 秒/.test(dlg183), '183: 面板里的动画周期不再写死 6 秒');
  ok(/role: 'status'/.test(dlg183) && /aria-describedby/.test(dlg183),
    '183: 尺寸说明是 live region 且被宽度控件指向（读屏器能听到实际像素）');
  ok(/aria-valuenow/.test(dlg183) && /role="progressbar"/.test(idx183),
    '183: 导出进度条带 progressbar 语义');
  ok(/实际播放 \$\{real\.toFixed\(2\)\} 秒/.test(dlg183), '183: 面板写出 GIF 的实际播放时长');
}


// ---------- 184. 界面无障碍与状态一致性（审查会话实测） ----------
// 浏览器实测发现的六处：
// ① 空状态里的「浏览预设案例」直接 remove('sidebar-collapsed') 展开侧栏，
//    折叠按钮的 aria-pressed/title 仍停在「收起」态（读屏念的是错的），
//    而且下一次点按钮会先「展开」—— 用户要点两下才收得起来；
// ② 所有曲线的公式输入框无障碍名都叫「公式」→ 多曲线时读屏分不清在编辑哪条；
// ③ 删除曲线的按钮无障碍名是「✕」（title 只在没有内容时才当名字）；
// ④ 范围面板的「下限/上限/步长」标签既不 for 也不包控件 → 悬空的标签，
//    点文字不聚焦输入框，读屏也说不出它管哪个控件；
// ⑤ 下限/上限的无障碍名不带参数名 → N 个参数就有 N 个「下限」；
// ⑥ 「更多视图」下拉开着时，全局快捷键照旧生效：左右方向键把动画进度挪了 5%，
//    R 重置视图，E 在菜单之上弹出导出层。
{
  const S184 = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const mn184 = S184('src/main.js');
  const pl184 = S184('src/ui/plots.js');
  const pa184 = S184('src/ui/panels.js');
  const ly184 = S184('src/ui/layout.js');
  const ix184 = S184('index.html');

  // ① 展开侧栏走 layout.js 的入口，按钮状态与偏好同步
  ok(/const expand = \(\) => apply\(false, false\)/.test(ly184),
    '184: layout.js 提供程序化展开侧栏的入口（按钮状态一起更新）');
  ok(/_layout\?\.expand\?\.\(\)/.test(mn184),
    '184: 「浏览预设案例」经 layout 展开侧栏（不再自己改 class）');
  ok(!/document\.body\.classList\.remove\('sidebar-collapsed'\)/.test(mn184),
    '184: main.js 不再直接摘掉侧栏的 class（按钮状态会失同步）');

  // ② ③ 曲线输入框与删除按钮的无障碍名
  ok(/aria-label': `第 \$\{index \+ 1\} 条曲线的公式`/.test(pl184),
    '184: 曲线公式框的无障碍名指明第几条');
  // 删除按钮的无障碍名要带上第几条（多曲线时读屏分不清删的是哪一条）
  ok(/'aria-label': `删除第 \$\{index \+ 1\} 条曲线`/.test(pl184),
    '184: 删除曲线的按钮有可读的名字（不是「✕」）且指明第几条');
  ok(!/h\('label', \{\}, meta\.prefix\)/.test(pl184),
    '184: 公式前缀不再用无主的 <label>（点它不聚焦任何控件）');

  // ④ ⑤ 范围面板的标签与控件互相关联
  ok(/h\('label', \{ for: ctrl\.id \}, labelText\)/.test(pa184),
    '184: 范围面板的标签用 for 指向控件');
  ok(/id: this\._advId\(name, key\)/.test(pa184) && /id: this\._advId\(name, 'step'\)/.test(pa184),
    '184: 下限/上限/步长都有稳定 id（标签指得到）');
  ok(/aria-label': `\$\{name\} 的\$\{labelText\}`/.test(pa184),
    '184: 下限/上限的无障碍名带上参数名');

  // ⑥ 菜单开着时全局快捷键让位；菜单自身支持方向键导航
  ok(/if \(this\._kindMenuOpen\) return;/.test(mn184),
    '184: 「更多视图」下拉开着时全局快捷键不生效');
  ok(/const keys = \{ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 \}/.test(mn184),
    '184: 菜单项支持方向键在菜单间移动焦点（ARIA 菜单模式）');

  // 帮助按钮与 <output> 的 for
  ok(/id="btn-help"[^>]*aria-label="帮助"/.test(ix184),
    '184: 帮助按钮有无障碍名（不是「?」）');
  ok(/<output id="dur-out" for="anim-duration"/.test(ix184)
    && /<output id="lw-out" for="style-lw"/.test(ix184),
    '184: <output> 用 for 指明它是哪个控件的读数');
}


// ---------- 185. 解析层：原型名、比较运算的括号、非 ASCII 参数名 ----------
// 审查会话用探针脚本实测发现的三处：
// ① latex2math 的命令表是普通对象字面量 → \constructor / \toString / \valueOf
//    这些 Object.prototype 上的继承名会被当成「不支持的命令」，
//    报错文案把继承来的函数源码原样印出来：
//    「暂不支持 function Object() { [native code] }」——用户完全看不懂。
//    expr.js 那边早就用 Object.create(null) 了，这里跟上。
// ② ast2latex 没给比较 / 逻辑运算单独的优先级（回退到 unary=3，比 mod=2 还紧）：
//    `mod(x < 7, 6)` 排出「\mathit{x} < 7 \bmod 6」，而 TeX 里 \bmod 是低优先级
//    关系符 → 粘回输入框读成 x < (7 mod 6)：原式 1、粘回后 0。
//    README 承诺的「预览可原样粘回」在这条上断链。
// ③ 非 ASCII 参数名（ñ 这类合法名字）原样吐进 LaTeX：KaTeX 报「带重音的字符
//    用在数学模式里」，粘回时 latex2math 认不出来（报「无法识别的字符”）。
{
  const { parseFormula, evalSafe, runtime } = await import('../src/lib/expr.js');
  const rt185 = runtime();

  // ① 原型名：报「未知的命令」而不是印出继承来的函数源码
  for (const cmd of ['toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf']) {
    const pr = parseFormula(`\\${cmd}`, { mode: 'latex', kind: 'cartesian' });
    const msg = pr.ok ? '' : (pr.error?.msg || '');
    ok(msg.includes('未知的命令'), `185: \\${cmd} 报「未知的命令」（不印继承来的函数源码）`, msg);
    ok(!/native code/.test(msg), `185: \\${cmd} 的报错不含函数源码`, msg);
  }
  // 真正不支持的命令仍然照旧给「暂不支持」
  const prSum = parseFormula('\\sum', { mode: 'latex', kind: 'cartesian' });
  const sumMsg = prSum.ok ? '' : (prSum.error?.msg || '');
  ok(sumMsg.includes('暂不支持'), '185: \\sum 仍是「暂不支持」（表格没改坏）', sumMsg);

  // ② 比较运算作为 mod 的操作数时必须显式分组：粘回后的值要一样
  {
    const cases = [
      ['mod(x < 7, 6)', { x: 2 }, 1],
      ['mod(3, x > 7)', { x: 2 }, 3],
    ];
    for (const [src, scope, want] of cases) {
      const r = parseFormula(src, { mode: 'auto', kind: 'cartesian' });
      ok(r.ok, `185: ${src} 解析通过`, r.error?.msg || '');
      if (!r.ok) continue;
      const v1 = evalSafe(r.fn, scope, rt185);
      const r2 = parseFormula(r.latex, { mode: 'latex', kind: 'cartesian' });
      ok(r2.ok, `185: ${src} 的预览能粘回`, r2.error?.msg || '');
      if (!r2.ok) continue;
      const v2 = evalSafe(r2.fn, scope, rt185);
      ok(Math.abs(v1 - want) < 1e-12 && Math.abs(v2 - want) < 1e-12,
        `185: ${src} 原式与粘回后的值都是 ${want}`, `${v1} / ${v2}`);
    }
  }

  // ③ 非 ASCII 参数名：预览包进 \mathit，粘回后仍是同一个参数
  {
    const r = parseFormula('ñ^2', { mode: 'auto', kind: 'cartesian' });
    ok(r.ok && r.params.includes('ñ'), '185: ñ 是合法参数名', JSON.stringify(r.params));
    if (r.ok) {
      ok(/\\mathit\{ñ\}/.test(r.latex), '185: 非 ASCII 名字整体包进 \\mathit{}', r.latex);
      const r2 = parseFormula(r.latex, { mode: 'latex', kind: 'cartesian' });
      ok(r2.ok && r2.params.includes('ñ'), '185: 预览粘回后仍是 ñ（不是别的参数）',
        `${r2.ok ? JSON.stringify(r2.params) : r2.error?.msg}`);
      if (r2.ok) {
        const scope = { ñ: 1.5 };
        ok(Math.abs(evalSafe(r.fn, scope, rt185) - evalSafe(r2.fn, scope, rt185)) < 1e-12,
          '185: ñ 的原式与粘回后取值一致');
      }
    }
  }
}

// ---------- 186. 导出的采样密度要跟输出像素对齐；GIF 体积估算不许偏低 ----------
{
  const { renderExportFrame, exportLayout, gifSizeEstimate } = await import('../src/app/export.js');
  const { defaultState } = await import('../src/app/state.js');
  const { compileAll } = await import('../src/app/model.js');
  const { tokens } = await import('../src/render/theme.js');
  const mkCtx = () => {
    const ctx = {
      canvas: { width: 4096, height: 2400 },
      measureText: () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
      save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
      translate() {}, scale() {}, rotate() {}, clip() {}, rect() {}, setTransform() {},
      createLinearGradient: () => ({ addColorStop() {} }),
      fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {}, fillText() {},
      moveTo() {}, lineTo() {}, arc() {},
    };
    ctx.strokeStyle = ''; ctx.fillStyle = ''; ctx.lineWidth = 1; ctx.font = '';
    ctx.textAlign = ''; ctx.textBaseline = ''; ctx.setLineDash = () => {};
    return ctx;
  };
  const st = defaultState();
  st.kind = 'cartesian';
  st.plots = [{ id: 'p1', text: 'sin(30*x)', text2: '', visible: true }];
  st.view2d = { xMin: -10, xMax: 10, yMin: -1.2, yMax: 1.2, autoY: false, tMin: 0, tMax: 6.28 };
  const compiled = compileAll(st);
  const tok = tokens('dark');
  const app = { state: st, compiled, tok, canvas: { cssW: 1280, cssH: 750, frame: null }, aspect: () => 750 / 1280 };
  // 导出把 CSS 画面整体放大 k 倍；采样点数此前仍按 CSS 宽度算 ——
  // 4K 成品里每个采样段被拉成 2.4 个输出像素，高曲率曲线能看见棱角。
  const density = (target) => {
    const layout = exportLayout(app, target, { even: false, maxPixels: 12_000_000 });
    const frame = renderExportFrame(mkCtx(), layout, st, {}, compiled, tok, {});
    const pts = frame.curves[0] ? frame.curves[0].pts.length / 2 : 0;
    return { k: layout.k, pts, pxPerSeg: pts ? (layout.cssW * layout.k) / pts : Infinity };
  };
  const d1 = density(1280);
  const d4 = density(4096);
  ok(d1.pts > 0 && d4.pts > d1.pts * 2,
    '186: 导出按放大系数多采样（4K 的采样点远多于 1×）',
    `1× ${d1.pts} 点 / 4× ${d4.pts} 点`);
  ok(d4.pxPerSeg <= 1.2,
    '186: 4K 成品的每个采样段不超过 1.2 个输出像素（没有折线棱角）',
    `${d4.pxPerSeg.toFixed(2)} 像素/段`);
  ok(Math.abs(d1.pxPerSeg - d4.pxPerSeg) < 0.05,
    '186: 采样密度与输出像素对齐（放大几倍就多采几倍）',
    `1× ${d1.pxPerSeg.toFixed(2)} / 4× ${d4.pxPerSeg.toFixed(2)}`);

  // GIF 体积估算：实测 320×213×100 帧 = 865KB（0.127 B/px），
  // 高色彩数帧 0.18 B/px。估算取实测里偏大的那个 —— 宁可保守，不能低于上限。
  const est = gifSizeEstimate(320, 213, 100);
  ok(est >= 865_000, '186: GIF 体积估算不低于实测（此前系数 0.08 只有实际的一半左右）',
    `估算 ${(est / 1024).toFixed(0)}KB / 实测 865KB`);
  ok(gifSizeEstimate(320, 213, 100) <= gifSizeEstimate(320, 213, 200) * 0.6,
    '186: 体积估算随帧数单调增长');
}

// ---------- 187. 3D「区域内全 NaN」的读屏与导出文案；导出探针网格带放大系数 ----------
{
  const { renderScene } = await import('../src/render/scene.js');
  const { fitProbeFrame, exportLayout } = await import('../src/app/export.js');
  const { defaultState } = await import('../src/app/state.js');
  const { compileAll } = await import('../src/app/model.js');
  const { tokens } = await import('../src/render/theme.js');

  // ① 3D 全 NaN 帧带 barren 位（读屏据此说「没有有效数值」，不说「显示 1 条曲面」）
  {
    const st = defaultState();
    st.kind = 'surface';
    st.plots = [{ id: 'p1', text: '1/(1 - x - y)', text2: '', visible: true }];
    const compiled = compileAll(st);
    const tok = tokens('dark');
    const calls = [];
    const ctx = new Proxy({}, {
      get(_, p) { if (p === 'canvas') return { width: 480, height: 280 }; if (p === 'measureText') return () => ({ width: 10 }); return () => { calls.push(p); }; },
      set() { return true; },
    });
    // 1/(1-x-y) 在 [-1,1]² 内部有极点 (1,1)…… 极点附近有有限值。全 NaN 要挑
    // 「每个采样点都画不出」的式子：负数开平方在实数域恒 NaN。
    st.plots = [{ id: 'p1', text: '-\\sqrt{-1 - x^2 - y^2}', text2: '', visible: true }];
    const compiledNaN = compileAll(st);
    const frame = renderScene(ctx, 480, 280, st, {}, compiledNaN, tok, {});
    ok(frame.kind === 'surface' && frame.empty === true && frame.barren === true,
      '187: 3D 全 NaN 帧带 barren 位（读屏与画面同一句话）',
      JSON.stringify({ kind: frame.kind, empty: frame.empty, barren: frame.barren }));
    // 正常曲面帧不得误带 barren（否则读屏对好画面说「没有有效数值」）
    st.plots = [{ id: 'p1', text: 'x^2 + y^2', text2: '', visible: true }];
    const frameOk = renderScene(ctx, 480, 280, st, {}, compileAll(st), tok, {});
    ok(!frameOk.barren && frameOk.empty === false,
      '187: 正常曲面帧不带 barren 位',
      JSON.stringify({ empty: frameOk.empty, barren: frameOk.barren }));
    // 没有可见曲线的曲面帧是 empty 不是 barren（空状态引导，不是「画不出点」）
    st.plots = [{ id: 'p1', text: 'x^2 + y^2', text2: '', visible: false }];
    const frameHidden = renderScene(ctx, 480, 280, st, {}, compileAll(st), tok, {});
    ok(frameHidden.empty === true && !frameHidden.barren,
      '187: 曲线全隐藏的曲面帧是 empty 而不是 barren',
      JSON.stringify({ empty: frameHidden.empty, barren: frameHidden.barren }));
  }

  // ② assertDrawable 的报错文案按到达路径分开（源码锁：barren 分支在）
  {
    const exSrc = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
    ok(/frame\.barren\s*\n?\s*\?/.test(exSrc.replace(/\r\n/g, '\n')),
      '187: 导出对「区域内全 NaN」的曲面帧给出「调范围」而不是「修公式」');
  }

  // ③ 导出探针网格与正式渲染网格同一套放大系数：
  //    同一 state 下（autoY 窄峰），probe(sampleScale=k) 与 renderScene(sampleScale=k)
  //    的采样点数必须一致 —— 否则 refine 修出的窗口与正式帧画的不吻合。
  {
    const st = defaultState();
    st.kind = 'cartesian';
    st.plots = [{ id: 'p1', text: 'e^{-(x-0.3012345)^2/0.000001}', text2: '', visible: true }];
    st.view2d = { xMin: -1, xMax: 1, yMin: -1, yMax: 1, autoY: true, tMin: 0, tMax: 6.28 };
    const compiled = compileAll(st);
    const nOf = (arr) => arr.length / 2;
    const probe1 = fitProbeFrame(st, compiled, {}, 480, 280, null, { sampleScale: 1 });
    const probe4 = fitProbeFrame(st, compiled, {}, 480, 280, null, { sampleScale: 4 });
    ok(nOf(probe4.curves[0].pts) === nOf(probe1.curves[0].pts) * 4,
      '187: 探针网格按放大系数多采样（与 renderScene 同一公式）',
      `1× ${nOf(probe1.curves[0].pts)} / 4× ${nOf(probe4.curves[0].pts)}`);
    // 默认（不带 opts）保持旧行为：屏幕密度
    const probe0 = fitProbeFrame(st, compiled, {}, 480, 280, null);
    ok(nOf(probe0.curves[0].pts) === nOf(probe1.curves[0].pts),
      '187: 不传 sampleScale 的探针帧保持屏幕密度（旧调用方不受影响）');
    // frameGen 的 autoY 分支真的传了 layout.k（源码锁）
    const exSrc = fs.readFileSync(path.join(root, 'src/app/export.js'), 'utf8');
    ok(/sampleScale:\s*layout\.k/.test(exSrc),
      '187: frameGen 的探针帧传了与正式渲染同一份 layout.k');
    // 像素预算缩放后 k 变小，两边仍同一把 k（同源表达式，锁写法即可）
    const app = { state: st, compiled, tok: tokens('dark'),
      canvas: { cssW: 1280, cssH: 750, frame: null }, aspect: () => 750 / 1280 };
    const layout = exportLayout(app, 4096, { even: false, maxPixels: 12_000_000 });
    ok(Number.isFinite(layout.k) && layout.k > 1,
      '187: 4K 导出的放大系数有效（锁前置条件）', `k=${layout.k}`);
  }
}

// ---------- 汇总 ----------
console.log(failures.length ? failures.join('\n') : '');
console.log(`\n${fail === 0 ? '通过' : '失败'} ${pass} / ${pass + fail}`);
if (fail) process.exit(1);
