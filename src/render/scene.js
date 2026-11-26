// 场景编排：给定 ctx / 尺寸 / 状态 / 参数值 → 画出完整一帧（无 DOM 依赖，可离屏导出）
import { makeArea, equalizeAspect, makeTransform, drawGrid, drawPoints, drawPolarGuides, drawPolarLabels, sampleCurve, samplePolar, sampleParametric, inArea, yLabelGutter } from './plot2d.js';
import { render3d } from './plot3d.js';
import { runtime } from '../lib/expr.js';
import { paramExprs, mergeLines } from '../app/model.js';
import { shortLabel } from './util.js';
import { dashPlan } from './theme.js';

// 参数方程的图例/读数标签：x 式, y 式（两式都来自 paramExprs 的拆行规则）
function paramLabel(plot) {
  const [ex, ey] = paramExprs(plot);
  return `${shortLabel(ex)}, ${shortLabel(ey)}`;
}
// 单式坐标系的标签：text 里的换行是排版（长公式在输入框里折行），
// 折成空格再取短标签 —— 与 shortLabel 自己的 \s 归一同一口径；
// 不能只取第一行：那会把用户写的后半截从图例里静默丢掉
function singleLabel(plot) {
  return shortLabel(mergeLines(plot?.text));
}

export function renderScene(ctx, cssW, cssH, state, values, compiled, tok, opts = {}) {
  if (state.kind === 'surface') {
    // 颜色槽位与 2D 保持一致：按「全部曲线」的下标取色，隐藏的曲线也占槽
    const slot = new Map();
    compiled.forEach((c, i) => slot.set(c.plot, i));
    const plotsEval = compiled
      .filter((c) => c.ok && c.plot.visible)
      .map((c) => ({
        fn: c.results[0].fn,
        color: tok.series[(c.plot.colorIdx ?? slot.get(c.plot) ?? 0) % tok.series.length],
        runtime: runtime(),
      }));
    if (!plotsEval.length) {
      if (!opts.transparent) { ctx.fillStyle = tok.surface; ctx.fillRect(0, 0, cssW, cssH); }
      return { kind: 'surface', empty: true };
    }
    const r = render3d(ctx, cssW, cssH, state, values, tok, plotsEval, opts);
    // 「区域内取值全为 NaN」的曲面帧：画面上有「当前区域内没有有效数值」的提示
    // （render3d 的 empty 分支），读屏也必须说同一件事 —— 2D 的 barren 分支
    // （updateEmptyState）靠这个位改口。empty 与 barren 分开：
    //   empty = 没有可见曲线（走上面的 plotsEval 空分支），
    //   barren = 有曲线、每个采样点都画不出来 —— 同一文案的两条到达路径。
    return { kind: 'surface', ...r, barren: !!r.empty };
  }

  ctx.fillStyle = opts.transparent ? 'rgba(0,0,0,0)' : tok.surface;
  if (!opts.transparent) ctx.fillRect(0, 0, cssW, cssH);

  // 左边距按「实际要画的 y 轴刻度标签有多宽」撑开：窄窗口下标签可能有 100 多像素
  // 宽（17~19 位小数），固定 52px 的左边距会把它们切在画布外，一个都读不到。
  // 标签短的时候 yLabelGutter 返回 52 —— 版面与原来完全一样。
  const baseArea = makeArea(cssW, cssH);
  // 要画的窗口：导出用 opts.view（屏幕上实际显示的那一份），
  // 否则等比例化时是 equalizeAspect 之后的窗口，不是 state.view2d。
  const viewFor = (a) => (opts.view && opts.view.xMax > opts.view.xMin)
    ? opts.view
    : (state.style.equalAspect ? equalizeAspect(state.view2d, a) : state.view2d);
  // 左边距最多吃掉 45% 宽度：标签再长也不能把绘图区挤没了
  let gutter = yLabelGutter(ctx, viewFor(baseArea), baseArea);
  let area = makeArea(cssW, cssH, { padL: Math.min(cssW * 0.45, Math.max(baseArea.l, gutter)) });
  if (state.style.equalAspect && !(opts.view && opts.view.xMax > opts.view.xMin)) {
    // 等比例化时标签可能比未等比例化的窗口**更宽**（y 区间放宽 → -10 而不是 -1），
    // 用错窗口量就会把最宽的那条标签切在画布左边缘。
    // 量两遍：第二遍用定下来的边距（绘图区宽度变了 → 等比例化后的 y 区间
    // 又变了）再量一次，取两次的较大值。边距与窗口互相影响，一遍收敛不了。
    gutter = Math.max(gutter, yLabelGutter(ctx, viewFor(area), baseArea));
    area = makeArea(cssW, cssH, { padL: Math.min(cssW * 0.45, Math.max(baseArea.l, gutter)) });
  }
  if (area.w < 40 || area.h < 40) return { kind: state.kind, degenerate: true };
  // opts.view：导出用 —— 直接采用屏幕上实际显示的窗口（canvas.frame.view），
  // 不要按导出画布的宽高比重新 equalize：否则导出图与屏幕看到的范围对不上
  // （等比例轴下屏幕窗口是按屏幕宽高比撑大的，导出画布宽高比不同 → 窗口不同）
  const view = viewFor(area);
  const tr = makeTransform(view, area);

  // 图例框矩形提前算（与 drawLegend 同一套公式）：画网格前就把「图例占了
  // 哪一块」传下去，极坐标 r 标签才不会印进图例框里，被半透明底
  // 盖成幽灵数字。曲线数在编译结果里就有，不需要等曲线画完。
  // 角落：先按默认的右上角算一张（给引导线避让用），等曲线采完样再按
  // 「哪块地方曲线少」换到别的角（见 pickLegendCorner）。
  let legend = null;
  let legendLabels = null;
  let legendBox = null;   // 图例框尺寸：整帧只量一次（每量一次都是 N 次 measureText）
  if (state.style.legend && compiled.filter((c) => c.ok && c.plot.visible).length >= 2) {
    legendLabels = compiled
      .filter((c) => c.ok && c.plot.visible)
      .map((c) => (state.kind === 'parametric'
        ? paramLabel(c.plot)
        : singleLabel(c.plot)));
    legendBox = legendSize(ctx, area, tok, legendLabels);
    legend = legendRect(ctx, area, tok, legendLabels, 'tr', legendBox);
  }

  if (state.style.grid) {
    if (state.kind === 'polar') {
      // 极坐标下画极径/极角引导线，并抑制笛卡尔刻度（-1..-6 这类数字与极坐标语义无关）
      // r 数字标签不在这里画：它要压在曲线之上（曲线从 45° 射线上穿过时
      // 数字会被线糊掉），所以留到曲线画完后再画（见下方 drawPolarLabels）
      drawPolarGuides(ctx, tr, tok, false, legend);
      drawGrid(ctx, tr, tok, { showMinor: state.style.minor, showLabels: false });
    } else {
      drawGrid(ctx, tr, tok, { showMinor: state.style.minor, showLabels: state.style.labels });
    }
  }

  const rt = runtime();
  const curves = [];
  // 颜色槽位与线型一起算（含隐藏/编译失败的曲线也占槽，保证颜色稳定；
  // plot.colorIdx 可自定义）。线型按「实际用色」分组分配：同色的一组里
  // 第 1 条实线、其余各配一条互不相同的虚线 —— 不管撞色是自动配色超出色板
  // 还是用户手动改色造成的，两条同色曲线都不会画得一模一样
  const nColors = tok.series.length;
  const slots = compiled.map((c, i) => (c.plot.colorIdx ?? i) % nColors);
  const dashes = dashPlan(slots);
  let si = 0;
  let finiteTotal = 0;   // 全部可见曲线的有限采样点总数（判断「画了但一个点都没有」）
  let sampledTotal = 0;  // 可见曲线的采样点总数（finiteTotal 的分母）
  // 采样点数只随画布宽度变化，与曲线无关 → 提到循环外算一次
  //
  // opts.sampleScale：导出时按「设备像素 / CSS 像素」的放大系数多采几倍。
  // 导出是把 CSS 坐标系的画面整体放大 k 倍（ctx.setTransform(k,…)），
  // 采样点却还是按 CSS 宽度算的 —— 于是每个采样段在成片里被拉成 k 个输出像素，
  // 高曲率曲线（sin(30x) 这类）在 4K 成品上能看见棱角（屏幕上没有）。
  // 导出传 sampleScale = layout.k，采样密度就跟输出像素对上了。
  const sampleScale = opts.sampleScale || 1;
  const n = Math.round(Math.min(2400, Math.max(700, area.w * 1.4)) * sampleScale);
  // 直角坐标的采样域：悬停读数据此判断「这个 x 上真的有曲线」
  // （等比例轴把画面窗口撑大后，采样域之外的那段画面上根本没有曲线，
  //  读数却会报出边界处的值 —— 那是编出来的数，见 hoverQuery）
  const xSample = state.kind === 'cartesian'
    ? {
      min: state.view2d.xMin,
      max: state.view2d.xMax,
      step: (state.view2d.xMax - state.view2d.xMin) / Math.max(1, n - 1),
    }
    : null;
  for (const c of compiled) {
    const color = tok.series[slots[si]];
    const dash = dashes[si];
    si++;
    if (!c.ok || !c.plot.visible) continue;
    // 采样缓冲复用：采样点数只随画布宽度变化，缓冲挂在编译结果上复用，
    // 播放时不再每帧、每条曲线各 new 一块 40KB 的 Float64Array。
    // 编译结果整体换新（compileAll）时缓冲自然失效，不会出现「改了公式还画旧点」。
    // 缓冲按「渲染器」分桶（opts.bufKey）：导出走的是同一批编译结果，
    // 若与屏幕共用一块缓冲，导出帧会把屏幕这一帧的采样点覆盖掉
    // （导出画布宽度恰好与屏幕一致时，两者的采样点数相同 → 同一块缓冲）。
    const bufKey = opts.bufKey || 'screen';
    const bufs = c._bufs || (c._bufs = new Map());
    let buf = bufs.get(bufKey);
    if (!buf || buf.length !== n * 2) { buf = new Float64Array(n * 2); bufs.set(bufKey, buf); }
    c._buf = buf;
    let pts;
    if (state.kind === 'cartesian') {
      // 采样区间取「用户请求的 x 窗口」（state.view2d），不是等比例撑大后的画面窗口：
      // 撑大只是为了等比例显示，多出来的是留白；按撑大后的窗口采样会把用户
      // 没要的曲线段也画出来 —— 而 y 范围是 autoFit 按用户窗口拟合的，超出拟合
      // 范围的曲线段会被裁掉，画面上就是「曲线缺了一块」（x² 这类尤其明显：
      // 撑大后的 x 窗口几十倍于用户窗口，采到的点绝大多数落在画面外）。
      pts = sampleCurve(c.results[0].fn, values, 'x', state.view2d.xMin, state.view2d.xMax, n, rt, c._buf);
    } else if (state.kind === 'polar') {
      pts = samplePolar(c.results[0].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, c._buf);
    } else {
      pts = sampleParametric(c.results[0].fn, c.results[1].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, c._buf);
    }
    // 「公式合法却一个点都画不出来」必须在画面上说明：1/0、√(-1)、0/0 这类
    // 式子解析通过、错误条不亮，用户却只看到一张空网格（3D 侧早有同一提示，
    // 见 render3d 的 anyFinite 分支）——这是「静默错值要说清」原则的运行期一环。
    // 注意与「empty」区分：没有可见曲线时是空状态引导（main.js 的 empty-state），
    // 这里有公式、有曲线行，只是每个采样点都不是有限值。
    // 判据与 drawPoints 的落笔条件一致：x、y 都有限才画得出一个点。
    // 只数 y 分量的话，参数方程「x 式恒 NaN、y 式恒有限」（如 sqrt(-1-t^2), t
    // ——x 溢出复数域被守卫归 NaN）的曲线每个点都画不出来，这里却判「画得出」，
    // 提示文字永不出现（直角坐标 x 是采样自变量恒有限，只数 y 与本判据等价；
    // 极坐标 r 非有限必然传染到 x 或 y）。
    let finCount = 0, finX = 0, finY = 0;
    for (let k = 0; k < pts.length; k += 2) {
      sampledTotal++;
      if (Number.isFinite(pts[k]) && Number.isFinite(pts[k + 1])) {
        finiteTotal++;
        finCount++; finX = pts[k]; finY = pts[k + 1];
      }
    }
    drawPoints(ctx, pts, tr, color, state.style.lineWidth, dash);
    // 只剩一个有限点时曲线画不出任何线段（moveTo 不落墨）→ 画面上这条曲线
    // 彻底消失，用户只看到一张空网格，还以为公式没画出来。
    // 把它画成一个点：至少「这条曲线存在，且只在这一处有值」是看得见的。
    if (finCount === 1) {
      const px = tr.sx(finX), py = tr.sy(finY);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        ctx.save();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(2, state.style.lineWidth), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    // 标签与图例同一套：参数方程是「x 式, y 式」，其余是那一式。
    // 两行式（统一输入框）拆行取式，否则图例只显示第一行还多个逗号
    const label = state.kind === 'parametric'
      ? paramLabel(c.plot)
      : singleLabel(c.plot);
    curves.push({ plot: c.plot, pts, color, label, dash });
  }

  // 图例换角落：曲线采完样后才知道哪块地方空。
  // 换角后要重算矩形 —— 极坐标 r 标签的禁区、图例框本身都用这一份
  if (legend && curves.length) {
    const { w, h } = legendBox;
    const corner = pickLegendCorner(curves, tr, area, w, h);
    legend = legendRect(ctx, area, tok, legendLabels, corner, legendBox);
  }

  // 极坐标的 r 数字标签：画在曲线之后（固定落在 45° 射线上，
  // 曲线压上去时数字会读不出来）。图例框仍是禁区（标签印进图例框会变成幽灵数字）
  if (state.style.grid && state.kind === 'polar' && state.style.labels) {
    drawPolarLabels(ctx, tr, tok, legend, { halo: !opts.transparent });
  }

  if (state.style.legend && curves.length >= 2) {
    drawLegend(ctx, area, tok, curves, opts, legend);
  }

  // 有可见曲线、却连一个有限采样点都没有 → 曲线一个像素都没画上去。
  // 与 3D 的「当前区域内没有有效数值」同一文案同一时机（画在网格之上）：
  // 空白画布配上一句原因，用户才不会以为应用坏了。
  // 坐标系换行（degenerate）、导出透明背景（不往透明图里塞提示文字）时不画。
  if (sampledTotal > 0 && finiteTotal === 0 && !opts.transparent) {
    ctx.save();
    ctx.fillStyle = tok.textSecondary;
    ctx.font = '13px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('公式在该区域没有可画的点（值为 NaN 或无穷大）', cssW / 2, hTextY(area));
    ctx.restore();
  }

  // 极坐标的采样角域：悬停读数要报 r（函数的输出），得从采样点反推半径 ——
  // 采样点存的是世界坐标 (r·cosθ, r·sinθ)，光看坐标认不出 r 是多少。
  const tSample = state.kind === 'polar'
    ? { min: state.view2d.tMin, max: state.view2d.tMax }
    : null;

  return { kind: state.kind, tr, area, curves, view, xSample, tSample, barren: sampledTotal > 0 && finiteTotal === 0 };
}

// 「没有可画的点」提示的纵坐标：绘图区垂直居中（与 3D 的提示同一视觉位置）
function hTextY(area) {
  return area.t + area.h / 2;
}

// 窄面板 + 长表达式标签会把文字画出图例框：二分找放得下（含省略号）的最长前缀
function clipLegend(ctx, text, maxW) {
  // 框窄到放不下任何文字时必须给省略号：原样返回整段文字等于把标签画到框外
  if (maxW <= 10) return '…';
  if (ctx.measureText(text).width <= maxW) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1;
  }
  return lo > 0 ? text.slice(0, lo) + '…' : '…';
}

// 图例框的尺寸：只依赖「标签文本 + 画布区域」，不需要等曲线画完。
// renderScene 在画网格前就用它算好避让区（drawLegend 画框时复用同一份），
// 两处必须同一套公式 —— 改这里不改 drawLegend（或反之）会让避让区错位。
function legendSize(ctx, area, tok, labels) {
  ctx.save();
  ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  // 框宽按「文字宽 + 两侧留白」算：左侧色线占 32px、右侧留 10px = 42px。
  const w = Math.min(area.w * 0.55, Math.max(...labels.map((r) => ctx.measureText(r).width)) + 42);
  const h = labels.length * 20 + 12;
  ctx.restore();
  return { w, h };
}

// 图例框矩形：corner 决定贴在哪一角（默认右上）。
// 位置与尺寸必须只有这一处算 —— 画网格时的避让区、画图例时的框、
// 极坐标 r 标签的禁区，三处要完全一致。
// size：整帧量好的框尺寸（量一次就是「每条标签一次 measureText」），
// 传进来省掉重复量；不传时现场量一次（保持旧行为）。
function legendRect(ctx, area, tok, labels, corner = 'tr', size = null) {
  const { w, h } = size || legendSize(ctx, area, tok, labels);
  const x = corner.endsWith('l') ? area.l + 10 : area.l + area.w - w - 10;
  const y = corner.startsWith('b') ? area.t + area.h - h - 10 : area.t + 10;
  return { x, y, w, h };
}

// 图例放哪一角：挑「那块地方曲线最少」的那一角。
// 图例框是不透明的，它压在哪，底下那条曲线就看不见 —— 幂函数那条 x⁴
// 正好从右上角穿过去，图例正压在上面（曲线只剩两头露在外面）。
// 四个角各数一遍落在框内的采样点，取最少的一个；一样多时保持原来的右上角
// （老位置是默认，不能因为并列就换来换去，画面会跟着晃）。
// 每个采样点的屏幕坐标只算一次、四个角逐个判：早先是「每个角各转一次坐标」，
// 一帧下来 曲线数 × 采样点 × 4 次变换，播放时白白烧掉一大截。
function pickLegendCorner(curves, tr, area, w, h) {
  const cands = [
    { corner: 'tr', x: area.l + area.w - w - 10, y: area.t + 10 },
    { corner: 'tl', x: area.l + 10, y: area.t + 10 },
    { corner: 'br', x: area.l + area.w - w - 10, y: area.t + area.h - h - 10 },
    { corner: 'bl', x: area.l + 10, y: area.t + area.h - h - 10 },
  ];
  const counts = [0, 0, 0, 0];
  for (const cv of curves) {
    const p = cv.pts;
    for (let i = 0; i < p.length; i += 2) {
      const px = tr.sx(p[i]), py = tr.sy(p[i + 1]);
      for (let k = 0; k < 4; k++) {
        const c = cands[k];
        if (px >= c.x && px <= c.x + w && py >= c.y && py <= c.y + h) counts[k]++;
      }
    }
  }
  // 一样多时取先来的那个（右上角是老位置，不能因为并列就换来换去）
  let best = 0;
  for (let k = 1; k < 4; k++) if (counts[k] < counts[best]) best = k;
  return cands[best].corner;
}

function drawLegend(ctx, area, tok, curves, opts = {}, rect = null) {
  ctx.save();
  ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  const rows = curves.map((c) => c.label);
  const { x, y, w, h } = rect || legendRect(ctx, area, tok, rows);
  const maxW = w - 42; // 32px 左侧（色线+间隙）+ 10px 右边距
  // 透明背景的导出不能铺图例底：底色是不透明的 88% 白（深色主题 85% 黑），
  // 会往透明图里塞进一块半透明色块 —— 与「透明背景」选项相抵，
  // 也与渲染层别处的规矩不一致（plot2d 的标签光晕、plot3d 的轴标签光晕
  // 在透明导出时都主动不描，理由同样是「不往透明背景里塞不透明像素」）。
  // 这里改成只画色线与文字：图例还在，但不压背景。
  if (!opts.transparent) {
    // 底色走主题 token（theme.js 的 legendBg）：此前这里硬编码 0.88 白 / 0.85 黑，
    // 浅色下白底 88% 盖在 #fcfcfb 上几乎看不出有框
    ctx.fillStyle = tok.legendBg;
    ctx.strokeStyle = tok.border;
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    ctx.stroke();
  }
  rows.forEach((label, i) => {
    const cy = y + 16 + i * 20;
    ctx.strokeStyle = curves[i].color;
    ctx.lineWidth = 2.5;
    // 线型与曲线一致：超出色板槽位的曲线靠虚线区分，图例必须同款，
    // 否则图例还是两个一模一样的色块
    ctx.setLineDash(curves[i].dash || []);
    ctx.beginPath();
    ctx.moveTo(x + 10, cy);
    ctx.lineTo(x + 26, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = tok.textSecondary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(clipLegend(ctx, label, maxW), x + 32, cy);
  });
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 悬停查询：返回 {x, y, hits:[{color,label,value}], px, py} 或 null
export function hoverQuery(frame, cssX, cssY) {
  if (!frame || frame.kind === 'surface' || !frame.tr) return null;
  const { tr, curves, kind } = frame;
  if (!inArea(tr.area, cssX, cssY, 4)) return null;
  if (kind === 'cartesian') {
    const x = tr.ix(cssX);
    const hits = [];
    // 采样域之外不许读数：等比例轴把画面窗口撑大后，超出采样域的那段画面上
    // 根本没有曲线（二分查找会退到最后一个采样点），照报就等于编数：
    // 「x = 150、y = 100」其实是 x = 10（用户窗口边缘）处的值。
    // 判据：命中点离查询的 x 太远 → 这一段没有曲线，不报。
    // 阈值取 4 个采样步长（与下面邻域扫描的 ±4 个点同宽）：
    // 以前是 1.5 步，把「定义域外」与「局部稀疏」混成了一件事 ——
    // 渐近线旁只缺两三个采样点（曲线明明在画面上，只是断了一小截）
    // 也被判成「不在这段」，读数直接消失。定义域外的情况不受影响：
    // 那里最近的有限采样点远在 ±4 个点之外，邻域扫描根本找不到它。
    const maxDx = frame.xSample ? Math.abs(frame.xSample.step) * 4 + 1e-9 : Infinity;
    for (const c of curves) {
      const n = c.pts.length / 2;
      if (!n) continue;
      // 二分找到最接近 x 的采样点
      let lo = 0, hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (c.pts[mid * 2] < x) lo = mid + 1; else hi = mid;
      }
      // 该点可能正好落在断线（NaN）上：在邻域内取最近的有限值
      let bestI = -1, bestD = Infinity;
      for (let k = Math.max(0, lo - 4); k <= Math.min(n - 1, lo + 4); k++) {
        const px = c.pts[k * 2], py = c.pts[k * 2 + 1];
        if (!Number.isFinite(py) || !Number.isFinite(px)) continue;
        const d = Math.abs(px - x);
        if (d < bestD) { bestD = d; bestI = k; }
      }
      if (bestI < 0) continue;
      if (bestD > maxDx) continue;   // 采样域之外：画面上没曲线，不给读数
      hits.push({ color: c.color, label: c.label, value: c.pts[bestI * 2 + 1], x: c.pts[bestI * 2] });
    }
    if (!hits.length) return null;
    return { x, y: null, hits, px: cssX, vertical: true };
  }
  // 极坐标/参数：找屏幕距离最近的曲线点。
  // 每条曲线各自取最近的点，再把所有「够近」的曲线都报出来 ——
  // 早先只留全局最近的那一条，两条重合的曲线（r=1 与 r=-1 画的是同一个圆）
  // 只报得出其中一条，另一条的存在被藏起来了。
  const hits = [];
  let best = null;
  for (const c of curves) {
    const n = c.pts.length / 2;
    const strideN = Math.max(1, Math.floor(n / 900));
    let cb = null;
    for (let i = 0; i < n; i += strideN) {
      const wx = c.pts[i * 2], wy = c.pts[i * 2 + 1];
      if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
      const px = tr.sx(wx), py = tr.sy(wy);
      const d = (px - cssX) ** 2 + (py - cssY) ** 2;
      if (!cb || d < cb.d) cb = { d, px, py, wx, wy, i, color: c.color, label: c.label };
    }
    // 粗扫（每隔 strideN 个点）只是找个大致的落点：再在它附近 ±strideN 个点里
    // 精挑一次。以前只做粗扫，「最近点」最多差 strideN 个采样点 ——
    // n=2400 时 strideN=2，而高频参数曲线（sin(100t) 这类）一个采样点
    // 就是好大一段屏幕距离，读数与画出来的曲线明显脱节。
    if (cb && strideN > 1) {
      for (let i = Math.max(0, cb.i - strideN); i <= Math.min(n - 1, cb.i + strideN); i++) {
        const wx = c.pts[i * 2], wy = c.pts[i * 2 + 1];
        if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
        const px = tr.sx(wx), py = tr.sy(wy);
        const d = (px - cssX) ** 2 + (py - cssY) ** 2;
        if (d < cb.d) cb = { d, px, py, wx, wy, i, color: c.color, label: c.label };
      }
    }
    if (!cb || Math.sqrt(cb.d) > 14) continue;
    // 极坐标报的是 r（这条公式的输出），不是世界坐标 y：
    // 行首的标签是公式本身（r=f(θ)），报世界 y 等于报了个跟公式无关的数 ——
    // r=1 时悬停在 θ=0（世界点 (1,0)）会显示「1: 0」，而函数值明明是 1。
    // 半径由采样点反推：采样点是 (r·cosθ, r·sinθ) → r = x·cosθ + y·sinθ
    // （θ 由采样下标与角域算出，与 samplePolar 的取点方式一致）。
    let value = cb.wy;
    if (kind === 'polar' && frame.tSample) {
      // n 与上面粗扫用的同一条曲线点数：直接复用，不再重复声明（lint 级清理，
      // 值恒等 —— 之前是块级 shadow，读代码的人要停下来确认两次声明是否同值）。
      const th = frame.tSample.min
        + (frame.tSample.max - frame.tSample.min) * (cb.i / Math.max(1, n - 1));
      const r = cb.wx * Math.cos(th) + cb.wy * Math.sin(th);
      if (Number.isFinite(r)) value = r;
    }
    hits.push({ color: cb.color, label: cb.label, value, x: cb.wx });
    if (!best || cb.d < best.d) best = cb;
  }
  if (!best) return null;
  return { x: best.wx, y: best.wy, hits, px: best.px, py: best.py, vertical: false };
}
