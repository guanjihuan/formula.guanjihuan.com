// 2D 绘制核心：视图变换、网格坐标轴、各类曲线采样与描线
import { niceTicks, formatTick, alignPx, axisScale } from './util.js';

export function makeArea(cssW, cssH, opts = {}) {
  const padL = opts.padL ?? 52, padR = opts.padR ?? 18, padT = opts.padT ?? 16, padB = opts.padB ?? 38;
  return { l: padL, t: padT, w: cssW - padL - padR, h: cssH - padT - padB, cssW, cssH };
}

// y 轴刻度标签要占多宽的左边距。
//
// 左边距原来固定 52px，标签右端贴在 area.l − 8（=44）处向左排。标签宽度却不受
// 约束：窗口窄到 1e-11 量级时 formatTick 会印出 17~19 位的小数（如
// 「55512.767696378185」「1.0000000000000001e12」），11px 字体下宽约 110px ——
// 文字从 x=44 向左排，直接被画布左边界切掉一半，坐标轴上一条标签都读不到。
//
// 这里按「实际要画的那批标签」量一次宽度，把左边距撑开（绘图区相应变窄）。
// 标签短的时候返回 52（与原来一致），版面零变化。
export function yLabelGutter(ctx, view, area) {
  if (!ctx || typeof ctx.measureText !== 'function') return 52;
  const yt = niceTicks(view.yMin, view.yMax, Math.max(3, Math.round(area.h / 70)));
  ctx.save();
  ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
  let w = 0;
  const yMax = axisScale(yt.ticks);
  for (const v of yt.ticks) {
    const t = formatTick(v, yt.step, yMax);
    const m = ctx.measureText(t);
    // 兜底：mock ctx 的 measureText 可能不返回 width（NaN 会把左边距整条毁掉）
    if (m && Number.isFinite(m.width)) w = Math.max(w, m.width);
  }
  ctx.restore();
  // 标签右端留 8px、标签与画布左边界再留 4px
  return Math.max(52, Math.ceil(w) + 12);
}

export function equalizeAspect(view, area) {
  // 返回调整后的 view，使 x/y 的世界单位在屏幕上等长（保持中心不变）
  // 取两个方向中较小的比例尺，再据此把窗口向“更宽的一侧”撑开：
  // 这样只会扩大可视范围，绝不裁掉用户/预设指定的区间（否则玫瑰线、蝶曲线会被切掉花瓣）
  const sx = area.w / (view.xMax - view.xMin);
  const sy = area.h / (view.yMax - view.yMin);
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0) return { ...view };
  const cx = (view.xMin + view.xMax) / 2, cy = (view.yMin + view.yMax) / 2;
  const s = Math.min(sx, sy);
  const xSpan = area.w / s, ySpan = area.h / s;
  return { ...view, xMin: cx - xSpan / 2, xMax: cx + xSpan / 2, yMin: cy - ySpan / 2, yMax: cy + ySpan / 2 };
}

export function makeTransform(view, area) {
  let kx = area.w / (view.xMax - view.xMin);
  let ky = area.h / (view.yMax - view.yMin);
  // 退化视窗（区间相等、或端点非有限）：比例尺变成 Inf/NaN → 所有屏幕坐标都是
  // NaN，画面整片空白且没有任何提示（3D 侧有「区域内没有有效数值」的提示，2D 侧
  // 没有）。这里兜一个有限的默认比例尺：坐标至少还能画出来，画面不至于白屏。
  const degenerate = !Number.isFinite(kx) || !Number.isFinite(ky) || kx <= 0 || ky <= 0;
  if (degenerate) {
    kx = area.w / 2 || 1;
    ky = area.h / 2 || 1;
  }
  return {
    sx: (x) => area.l + (x - view.xMin) * kx,
    sy: (y) => area.t + (view.yMax - y) * ky,
    ix: (px) => view.xMin + (px - area.l) / kx,
    iy: (py) => view.yMax - (py - area.t) / ky,
    kx, ky, view, area, degenerate,
  };
}

export function inArea(area, px, py, margin = 2) {
  return px >= area.l - margin && px <= area.l + area.w + margin && py >= area.t - margin && py <= area.t + area.h + margin;
}

// ---------- 采样 ----------
// 三个采样函数都接受可选的复用缓冲 out（长度须为 n*2）：
// 播放时每帧、每条曲线都 new 一块 Float64Array（12 条 × 2400 点 ≈ 46KB/帧），
// 会持续制造大块垃圾；采样点数只随画布宽度变化，缓冲可以挂在编译结果上复用。
export function sampleCurve(fn, scopeBase, indepName, from, to, n, runtime, out) {
  // 返回 Float64Array 对 [x0,y0,x1,y1,...]，NaN 表示断开
  const pts = out && out.length === n * 2 ? out : new Float64Array(n * 2);
  const scope = { ...scopeBase };
  for (let i = 0; i < n; i++) {
    const t = from + (to - from) * (i / (n - 1));
    scope[indepName] = t;
    let y;
    try { y = fn(scope, runtime); } catch { y = NaN; }
    if (typeof y !== 'number') y = NaN;
    pts[i * 2] = t;
    pts[i * 2 + 1] = y;
  }
  return pts;
}

export function samplePolar(fn, scopeBase, from, to, n, runtime, out) {
  const pts = out && out.length === n * 2 ? out : new Float64Array(n * 2);
  const scope = { ...scopeBase };
  for (let i = 0; i < n; i++) {
    const th = from + (to - from) * (i / (n - 1));
    scope.t = th;
    let r;
    try { r = fn(scope, runtime); } catch { r = NaN; }
    if (typeof r !== 'number') r = NaN;
    pts[i * 2] = r * Math.cos(th);
    pts[i * 2 + 1] = r * Math.sin(th);
  }
  return pts;
}

export function sampleParametric(fnX, fnY, scopeBase, from, to, n, runtime, out) {
  const pts = out && out.length === n * 2 ? out : new Float64Array(n * 2);
  const scope = { ...scopeBase };
  for (let i = 0; i < n; i++) {
    const tt = from + (to - from) * (i / (n - 1));
    scope.t = tt;
    let x, y;
    try { x = fnX(scope, runtime); } catch { x = NaN; }
    try { y = fnY(scope, runtime); } catch { y = NaN; }
    pts[i * 2] = typeof x === 'number' ? x : NaN;
    pts[i * 2 + 1] = typeof y === 'number' ? y : NaN;
  }
  return pts;
}

// ---------- 网格 / 坐标轴 ----------
// 设备像素对齐的规则见 render/util.js 的 alignPx（网格线、坐标轴、边框共用同一套）。

export function drawGrid(ctx, tr, tok, opts = {}) {
  const { view, area } = tr;
  const { showMinor = true, showLabels = true } = opts;
  const xt = niceTicks(view.xMin, view.xMax, Math.max(4, Math.round(area.w / 90)));
  const yt = niceTicks(view.yMin, view.yMax, Math.max(3, Math.round(area.h / 70)));
  // 画布的实际缩放比（canvas.js 已按 backing store 真实比例设置变换）
  // 兜底：离屏导出与测试用的 mock ctx 可能没有可用的 getTransform
  // x / y 分开取：backing store 的两个方向取整余数不同（scaleX 与 scaleY
  // 常常差千分之几），共用一个比例会让 y 方向的网格线差半个设备像素没对齐
  let scale = 1, scaleY = 1;
  try {
    const m = ctx.getTransform ? ctx.getTransform() : null;
    if (m && Number.isFinite(m.a) && m.a > 0) scale = m.a;
    // 没有单独的 d（离屏导出与 mock ctx 都是单一比例）就沿用 a
    if (m && Number.isFinite(m.d) && m.d > 0) scaleY = m.d; else scaleY = scale;
  } catch { /* 用默认 1 */ }
  ctx.save();

  // 次要网格
  if (showMinor) {
    ctx.strokeStyle = tok.gridMinor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const v of xt.minor) {
      const px = alignPx(tr.sx(v), scale);
      if (px < area.l || px > area.l + area.w) continue;
      ctx.moveTo(px, area.t); ctx.lineTo(px, area.t + area.h);
    }
    for (const v of yt.minor) {
      const py = alignPx(tr.sy(v), scaleY);
      if (py < area.t || py > area.t + area.h) continue;
      ctx.moveTo(area.l, py); ctx.lineTo(area.l + area.w, py);
    }
    ctx.stroke();
  }
  // 主要网格
  ctx.strokeStyle = tok.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const v of xt.ticks) {
    const px = alignPx(tr.sx(v), scale);
    if (px < area.l - 1 || px > area.l + area.w + 1) continue;
    ctx.moveTo(px, area.t); ctx.lineTo(px, area.t + area.h);
  }
  for (const v of yt.ticks) {
    const py = alignPx(tr.sy(v), scaleY);
    if (py < area.t - 1 || py > area.t + area.h + 1) continue;
    ctx.moveTo(area.l, py); ctx.lineTo(area.l + area.w, py);
  }
  ctx.stroke();

  // 坐标轴（若 0 在范围内）
  // 也要走 alignPx：网格线、边框都按设备像素对齐，坐标轴不对齐的话，
  // x=0 的轴线与 x=0 的网格线差了半个设备像素 → 两条线错开，画面上像一条
  // 虚胖的重影（缩放比非整数时最明显：dpr 1.25 / 1.5 / 2.5）
  ctx.strokeStyle = tok.axisStrong;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (view.yMin < 0 && view.yMax > 0) {
    const py = alignPx(tr.sy(0), scaleY);
    ctx.moveTo(area.l, py); ctx.lineTo(area.l + area.w, py);
  }
  if (view.xMin < 0 && view.xMax > 0) {
    const px = alignPx(tr.sx(0), scale);
    ctx.moveTo(px, area.t); ctx.lineTo(px, area.t + area.h);
  }
  ctx.stroke();

  // 绘图区边框
  // 四条边必须落在同一套设备像素对齐规则上：早先左/上对齐了，右/下却整体
  // 内缩 1px 且落在半像素上——1px 的边被抗锯齿成 2px 灰线，四边粗细不一致
  ctx.strokeStyle = tok.axis;
  ctx.lineWidth = 1;
  ctx.strokeRect(
    alignPx(area.l, scale), alignPx(area.t, scaleY),
    alignPx(area.l + area.w, scale) - alignPx(area.l, scale),
    alignPx(area.t + area.h, scaleY) - alignPx(area.t, scaleY),
  );

  // 刻度标签（贴底边 / 左边）
  if (showLabels) {
    const xHasZero = view.xMin < 0 && view.xMax > 0;
    const yHasZero = view.yMin < 0 && view.yMax > 0;
    ctx.fillStyle = tok.muted;
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    // x 轴标签不许互相压：刻度个数按「每根 90px」估，但标签宽度不受约束
    // （窄窗口下 formatTick 会印出 17~19 位小数，一个标签就有 100 多像素宽）。
    // 原来只按位置画，于是相邻标签叠成一团数字（窗口 [55512.76769637816,
    // 55512.76769637827] 上 9 对标签重叠，坐标轴看着像糊成一片）。
    // 这里从左往右画：与上一个标签的右边缘挨太近就跳过这个刻度
    // （网格线照画 —— 少一个标签胜过两个标签叠在一起）。
    let lastRight = -Infinity;
    const xMax = axisScale(xt.ticks), yMax = axisScale(yt.ticks);
    for (const v of xt.ticks) {
      if (Math.abs(v) < xt.step * 1e-9 && xHasZero) continue; // 0 单独画
      const px = tr.sx(v);
      if (px < area.l + 6 || px > area.l + area.w - 6) continue;
      const txt = formatTick(v, xt.step, xMax);
      const m = ctx.measureText ? ctx.measureText(txt) : null;
      const half = (m && Number.isFinite(m.width)) ? m.width / 2 : txt.length * 3;
      if (px - half < lastRight + 4) continue;
      lastRight = px + half;
      ctx.fillText(txt, px, area.t + area.h + 6);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of yt.ticks) {
      if (Math.abs(v) < yt.step * 1e-9 && yHasZero) continue;
      const py = tr.sy(v);
      if (py < area.t + 6 || py > area.t + area.h - 6) continue;
      ctx.fillText(formatTick(v, yt.step, yMax), area.l - 8, py);
    }
    // 「0」的标注：两轴都跨过 0 时只在原点画一个；只有一轴跨过 0 时，
    // 那一轴的 0 刻度仍要标出来（否则会出现「有 0 却没有 0 标签」）
    if (xHasZero && yHasZero) {
      ctx.textAlign = 'right'; ctx.textBaseline = 'top';
      ctx.fillText('0', tr.sx(0) - 4, tr.sy(0) + 4);
    } else if (xHasZero) {
      const px = tr.sx(0);
      if (px >= area.l + 6 && px <= area.l + area.w - 6) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText('0', px, area.t + area.h + 6);
      }
    } else if (yHasZero) {
      const py = tr.sy(0);
      if (py >= area.t + 6 && py <= area.t + area.h - 6) {
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText('0', area.l - 8, py);
      }
    }
  }
  ctx.restore();
}

// ---------- 曲线 ----------
export function drawPoints(ctx, pts, tr, color, width, dash = null) {
  const { area } = tr;
  const n = pts.length / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(area.l, area.t, area.w, area.h);
  ctx.clip();
  // 裁剪后必须重置路径：否则上面的矩形会跟着曲线一起被描边，在绘图区画出一圈多余边框
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dash) ctx.setLineDash(dash);
  // 大跳变断线：处理 tan 等渐近线
  // 判据用「屏幕空间的纵向落差」：相邻采样点相差超过一整屏高度，说明两点之间
  // 曲线跑出了可视区（渐近线 / 极点 / 不连续），必须断开，否则会画成一条贯穿
  // 绘图区的竖直假线。
  // 断开 ≠ 丢弃：跨越视口的那一小段仍然要画（moveTo 跳到段首接着 lineTo），
  // 否则 y=2000x 这类陡峭连续曲线每一步都超过一屏，会被整段删成空白；
  // 画布本身有 clip()，视口外的部分不会漏出来。
  // 真正可以整段跳过（连 moveTo 都不做）的只有「两端都在视口外同一侧」的相邻对：
  // 那一段连穿越视口的可能性都没有。
  let started = false;
  let prevPx = 0, prevPy = 0;
  // 世界坐标的历史（判断跳跃性质用，与屏幕缩放无关）
  let prevX = 0, prevY = 0, prevPrevY = 0, havePrevPrev = false;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], y = pts[i * 2 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) { started = false; havePrevPrev = false; continue; }
    const px = tr.sx(x), py = tr.sy(y);
    // 屏幕坐标也要有限：世界坐标有限不代表投影后有限——极窄的 y 窗口配上
    // 极陡的曲线（1e308*x 配 y 窗 [0,1e-9]）会让 (yMax−y)·ky 溢出成 ±Infinity。
    // 按 Canvas 规范，非有限坐标的 moveTo/lineTo 是「无操作」：当前子路径的
    // 起点保持不变，于是后面那一段从一个陈旧的点被连出去，画出一条不存在的
    // 折线（画面上看着像曲线凭空拐了个弯）。这里直接断开该点。
    if (!Number.isFinite(px) || !Number.isFinite(py)) { started = false; havePrevPrev = false; continue; }
    const top = area.t, bot = area.t + area.h;
    if (started) {
      const bothAbove = py < top - area.h && prevPy < top - area.h;
      const bothBelow = py > bot + area.h && prevPy > bot + area.h;
      if (bothAbove || bothBelow) {
        // 两端都在同一侧屏外：整段不可见，跳过（保持当前子路径，不断开）
        prevPx = px; prevPy = py; prevX = x;
        prevPrevY = prevY; prevY = y; havePrevPrev = true;
        continue;
      }
      // 横向大跳变 + 世界 x 反号 = 曲线在 x 方向冲过了无穷远
      // （参数方程 x(t)=1/t 这类）。此前只测纵向落差，这种跳变的 Δy 几乎为 0，
      // 于是被当成真实线段画出来 —— 一条横穿绘图区的假线。
      // 判据与纵向那条对称但更严：必须「x 反号」（穿过无穷远）才算极点；
      // 只是横向跑得远（同侧继续跑，r=csc(θ) 那种又长又平的连续段）仍要画 ——
      // 断开 ≠ 丢弃。
      const hPole = Math.abs(px - prevPx) > area.w && prevX * x < 0;
      if (!hPole && Math.abs(py - prevPy) > area.h) {
        // 超过一整屏的纵向大跳变，分两种情况（符号判据用世界坐标，
        // 与屏幕缩放方向无关——sy 单调，符号反转在两边等价）：
        //  • jump 与 jump 前的斜率同号 → 曲线本来就在朝同方向陡升/陡降
        //    （y=2000x 这类），跨越视口的弦就是曲线本身，必须单独成段画出来
        //    （moveTo 段首 → lineTo 段尾 → stroke，clip 会裁掉屏外部分）；
        //  • 符号反转（或前面是平的）→ 极点：曲线冲到 +∞ 后从 −∞ 折回
        //    （tan/1/x/cot/sec），这条 prev→cur 的弦正是贯穿绘图区的竖直假线，
        //    必须整段丢弃，只从新点重新起笔。
        const jump = y - prevY;
        const isPoleJump = !havePrevPrev || jump * (prevY - prevPrevY) <= 0;
        if (!isPoleJump) {
          ctx.moveTo(prevPx, prevPy);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.beginPath();
        }
        started = false;
      } else if (hPole) {
        // 横向假弦：整段丢弃，只从新点重新起笔
        started = false;
      }
    }
    if (!started) { ctx.moveTo(px, py); started = true; }
    else ctx.lineTo(px, py);
    prevPx = px; prevPy = py; prevX = x;
    prevPrevY = prevY; prevY = y; havePrevPrev = true;
  }
  ctx.stroke();
  ctx.restore();
}

// 残影（拖影）层画一条曲线：线型必须与主曲线一致。
// 以前残影层调用 drawPoints 时没传 dash → 虚线曲线的残影被画成实线，
// 残影层里于是出现两条同色实线，正好把线型带来的区分抹掉
// （同屏第 9~12 条曲线、用户手动改色撞色时都会这样）。
export function drawTrailCurve(ctx, curve, tr, width) {
  drawPoints(ctx, curve.pts, tr, curve.color, width, curve.dash || null);
}

// 极坐标辅助：淡灰同心圆与射线（仅当 grid 开启且 kind=polar）
// avoidRect：图例框矩形（renderScene 提前算好的避让区）。r 标签沿 45° 射线
// 放置，右上角的图例框正好压在这条路上 —— 不避让的话标签被图例的半透明底
// 盖成幽灵数字。引导线本身照画（被盖住的是细灰线，无碍），只跳过框内的文字。
export function drawPolarGuides(ctx, tr, tok, showLabels, avoidRect = null) {
  const { view, area } = tr;
  const cx = tr.sx(0), cy = tr.sy(0);
  const rMax = Math.max(view.xMax, view.yMax, -view.xMin, -view.yMin);
  const t = niceTicks(0, rMax, 6);
  ctx.save();
  ctx.beginPath(); ctx.rect(area.l, area.t, area.w, area.h); ctx.clip();
  ctx.strokeStyle = tok.gridMinor;
  ctx.lineWidth = 1;
  for (const r of t.ticks) {
    if (r <= 0) continue;
    ctx.beginPath();
    // 非等比视图下用 ellipse，圆才不会被拉成椭圆
    if (typeof ctx.ellipse === 'function') ctx.ellipse(cx, cy, r * tr.kx, r * tr.ky, 0, 0, Math.PI * 2);
    else ctx.arc(cx, cy, r * tr.kx, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = tok.grid;
  // 射线终点必须是「真极角方向上的世界坐标点」再经 kx/ky 投影。
  // 原来直接把像素偏移当增量（cos(a)*宽*2、sin(a)*高*2）：spanX≠spanY 时
  // 画出的方向不是 a（45° 射线偏成 40.9°），与沿真 45° 放置的 r 标签错位
  // 射线长度 = 极点到视口四角的最大距离。距离是凸函数，矩形上的最大值必在角点：
  // 极点在屏内时该值覆盖全屏（且比旧的对角线更紧）；极点在屏外时旧的
  // 「视口对角线」不够长（如极点 (0,0)、视口 x∈[10,20] 时对角线 14 < 到远角 22），
  // 射线会中途消失，屏幕外圈留出没有射线的扇形
  const rRay = Math.max(
    Math.hypot(view.xMin, view.yMin),
    Math.hypot(view.xMin, view.yMax),
    Math.hypot(view.xMax, view.yMin),
    Math.hypot(view.xMax, view.yMax),
  );
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tr.sx(Math.cos(a) * rRay), tr.sy(Math.sin(a) * rRay));
    ctx.stroke();
  }
  if (showLabels) drawPolarLabels(ctx, tr, tok, avoidRect);
  ctx.restore();
}

// 极径 r 的数字标签：沿 45° 射线标注（避开 0 与 x/y 轴射线，读起来像表盘）。
// 单独抽出来是因为「画在哪儿」和「什么时候画」要分开：
// 引导线（圆/射线）画在曲线底下是对的，标签却必须画在曲线之上——
// r 标签固定落在 45° 射线上，曲线恰好从那里穿过时，数字会被线压成一片
// （导出图里 r=0.4 正压在蓝色曲线上，读不出来）。
// 文字先描一圈底色再填色：压在曲线上也读得清。
export function drawPolarLabels(ctx, tr, tok, avoidRect = null, opts = {}) {
  const { view, area } = tr;
  const cx = tr.sx(0), cy = tr.sy(0);
  const rMax = Math.max(view.xMax, view.yMax, -view.xMin, -view.yMin);
  const t = niceTicks(0, rMax, 6);
  const rTickMax = axisScale(t.ticks);   // 整轴统一的记数格式（见 formatTick）
  // 描边底色：把压在文字上的曲线「挖」出一道底，压线也读得清。
  // 透明背景的导出不能描（描边是不透明的，会在透明图上留下灰白的字框），
  // 这种情况下宁可不描，也不能往透明背景里塞不透明像素。
  const halo = opts.halo !== false;
  ctx.save();
  ctx.beginPath(); ctx.rect(area.l, area.t, area.w, area.h); ctx.clip();
  ctx.fillStyle = tok.muted;
  if (halo) {
    ctx.strokeStyle = tok.surface || '#fcfcfb';
    ctx.lineWidth = 3;
  }
  ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const ang = Math.PI / 4;
  const dx = Math.cos(ang), dy = -Math.sin(ang);
  for (const r of t.ticks) {
    if (r <= 0) continue;
    const px = cx + dx * r * tr.kx, py = cy + dy * r * tr.ky;
    if (px < area.l + 4 || px > area.l + area.w - 26 || py < area.t + 4 || py > area.t + area.h - 4) continue;
    // 图例框占位：标签文字盒（px+3, py-9 起，约 40×12）与框（含 4px 余量）相交就让位
    if (avoidRect) {
      const bx = px + 3, by = py - 9, bw = 40, bh = 12, m = 4;
      const hit = bx < avoidRect.x + avoidRect.w + m && bx + bw > avoidRect.x - m
        && by < avoidRect.y + avoidRect.h + m && by + bh > avoidRect.y - m;
      if (hit) continue;
    }
    const txt = formatTick(r, t.step, rTickMax);
    // 描边只在真画布上做（测试用的 mock ctx 可能没有 strokeText）
    if (halo && ctx.strokeText) ctx.strokeText(txt, px + 3, py - 3);
    ctx.fillText(txt, px + 3, py - 3);
  }
  ctx.restore();
}
