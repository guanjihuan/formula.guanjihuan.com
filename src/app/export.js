// 导出：PNG（高分辨率截图）、GIF（gifenc 逐帧调色板）、MP4（WebCodecs 优先，MediaRecorder 兜底）
import { renderScene } from '../render/scene.js';
import { drawTrailCurve, makeArea, sampleCurve, samplePolar, sampleParametric, yLabelGutter } from '../render/plot2d.js';
import { clamp } from '../render/util.js';
import { computeValues } from './anim.js';
import { autoFit, refineFitFromFrame, frameFitRange } from './model.js';
import { runtime } from '../lib/expr.js';
import { ROT_SPEED } from './state.js';
import { toast } from '../ui/dom.js';
import { GIFEncoder, quantize, applyPalette } from '../../libs/gifenc.js';
import { Muxer, ArrayBufferTarget } from '../../libs/mp4-muxer.js';

// ---------- 通用 ----------

// 撤销 objectURL 的时机：1.5 秒对几十 MB 的文件不够 —— 浏览器可能还没开始
// 把 blob 读走，URL 就被 revoke 了，用户保存到的文件是 0 字节。
// 延到 60 秒：足够覆盖「点击 → 下载开始」，又不会长期占着内存。
const REVOKE_MS = 60_000;

function download(blob, name) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, REVOKE_MS);
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---------- 导出时的轨迹拖影层 ----------
// 屏幕上「轨迹拖影」是盖在主画布之上的独立一层（.cv-trail，见 app/canvas.js）：
// 主画布画背景+网格+当前曲线，拖影层画历帧残影，层序是「残影在主画面之上」。
// 导出此前只画主画面 —— 用户开了拖影，导出的 GIF/MP4 却是一条干净的曲线，
// 产物与屏幕不是一回事。这里在导出侧补一层同样的残影：
//   ① 每帧主画面画完后，把残影层叠上去（层序与屏幕一致）
//   ② 再把本帧的曲线记进残影层，供下一帧叠加
//   ③ 渐隐模式的衰减按「导出帧间隔」算（屏幕上按真实时间衰减）
export const TRACE_FADE_BASE = 0.925;      // 每 1/60 秒保留的比例（与屏幕同一常数）
export const TRACE_FADE_UNIT = 100 / 6;     // 衰减的时间基准：60fps 的一帧（毫秒）

// 残影衰减量：dt 毫秒内用 destination-out 抹掉多少（0~1）
export function trailFadeAlpha(dtMs) {
  const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : TRACE_FADE_UNIT;
  const a = 1 - Math.pow(TRACE_FADE_BASE, dt / TRACE_FADE_UNIT);
  return Math.max(0, Math.min(1, a));
}

export class ExportTrail {
  constructor(layout) {
    this.layout = layout;
    this.canvas = makeCanvas(layout.w, layout.h);
    this.ctx = this.canvas.getContext('2d');
    // 与屏幕的拖影层同一套变换：ctx 里用 CSS 尺寸作单位，画布是设备像素
    this.ctx.setTransform(layout.k, 0, 0, layout.k, 0, 0);
  }

  // 把屏幕上的拖影层搬进来（PNG 单帧导出用）：屏幕上正在显示的残影，
  // 导出图里也该有，否则「所见即所得」不成立
  seed(screenCanvas) {
    if (!screenCanvas) return;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();
    this.ctx.drawImage(screenCanvas, 0, 0, this.layout.cssW, this.layout.cssH);
  }

  // 叠到导出画布上（残影层在主画面之上，与屏幕层序一致）
  composite(ctx) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, 0, 0);
    ctx.restore();
  }

  // 把本帧的曲线记进残影层（下一帧再叠上去）
  accumulate(frame, state, dtMs) {
    if (!frame || !frame.curves || !frame.tr) return;
    const tctx = this.ctx;
    if (state.style.trace === 'fade') {
      tctx.save();
      tctx.globalCompositeOperation = 'destination-out';
      tctx.fillStyle = `rgba(0,0,0,${trailFadeAlpha(dtMs).toFixed(4)})`;
      // 比画布大一圈：否则最右/最下那一列像素永远衰减不到，
      // 会在画面边上留一条不衰减的亮线
      tctx.fillRect(0, 0, this.layout.cssW + 2, this.layout.cssH + 2);
      tctx.restore();
    }
    for (const c of frame.curves) {
      drawTrailCurve(tctx, c, frame.tr, Math.max(1, state.style.lineWidth * 0.8));
    }
  }

  // 一帧的完整流程：先把残影叠到画面上，再把本帧记进去
  apply(ctx, frame, state, dtMs, accumulate = true) {
    this.composite(ctx);
    if (accumulate) this.accumulate(frame, state, dtMs);
  }
}

// ---------- 导出画布的坐标系 ----------
// 导出不能只是「把屏幕那张画布放大」：绘图区的留白（makeArea 的固定 padding）、
// 线宽、字号都是 CSS 尺寸语义。若直接在 2048px 的画布里按「导出像素」排版，
// 留白相对更小、线更细、字更小 —— 导出图看起来像被拉伸过的低清截图。
// 正确做法：仍以「屏幕 CSS 尺寸」为布局单位绘制，再用 ctx 的缩放变换把整幅
// 画面放大到导出分辨率：留白、线宽、字号与屏幕完全一致（只是更大），
// 曲线采样密度也与屏幕相同（不会因为放大而出现锯齿）。
//
// 拿不到屏幕尺寸时（极端情况）才退回「直接在导出像素里排版」。
//
// 每种格式的像素预算：超出就整体等比缩小（保持比例），避免撞上浏览器的
// 画布上限（iOS Safari 约 1670 万像素）而导出一张空白图。
export const MAX_EXPORT_PIXELS = {
  png: 12_000_000,
  gif: 1_600_000,
  mp4: 2_600_000,
};

// 导出尺寸：以屏幕 CSS 尺寸为布局单位，按目标宽度整体放大
export function exportLayout(app, targetWidth, opts = {}) {
  const { even = true, maxPixels = 0 } = opts;
  const sw = Math.round(app?.canvas?.cssW || 0);
  const sh = Math.round(app?.canvas?.cssH || 0);
  const useScreen = sw >= 80 && sh >= 80;
  let cssW = useScreen ? sw : Math.max(64, Math.round(targetWidth));
  let cssH = useScreen ? sh : Math.max(64, Math.round(targetWidth * app.aspect()));
  // 缩得太狠（导出宽度不到屏幕的一半）时笔画会细到几乎看不见：
  // 4K 屏（CSS 宽 3840）导 480 宽的 GIF，放大系数只有 0.125 ——
  // 2.2px 的曲线缩成 0.27px，整条曲线糊成一层灰。改用「半尺寸的虚拟窗口」
  // 排版：放大系数不低于 0.5，笔画至少还有 1.1px。
  // virtual：这次用的是「虚拟窗口」而不是屏幕的真实布局 —— 屏幕上的残影
  // （拖影层）搬不过来：残影里的曲线在屏幕坐标里，而虚拟窗口重新排过版
  // （留白按虚拟尺寸算），搬过来会与新画的曲线错位。
  let virtual = false;
  if (useScreen && targetWidth < cssW * 0.5) {
    const f = targetWidth / (cssW * 0.5);
    cssW *= f; cssH *= f;
    virtual = true;
  }
  let w = Math.max(64, Math.round(cssW * (targetWidth / cssW)));
  if (even) w -= w % 2;
  let k = w / cssW;                       // 实际放大系数（取偶后重算）
  let h = Math.max(64, Math.round(cssH * k));
  if (even) h -= h % 2;
  // 像素预算：超了就整体等比缩小（比例不变，只是拿不到用户要的宽度）
  if (maxPixels > 0 && w * h > maxPixels) {
    const f = Math.sqrt(maxPixels / (w * h));
    w = Math.max(64, Math.floor(w * f));
    h = Math.max(64, Math.floor(h * f));
    if (even) { w -= w % 2; h -= h % 2; }
    k = w / cssW;
  }
  return { w, h, k, cssW, cssH, virtual };
}

// 屏幕上实际显示的世界窗口（等比例轴撑大后的）。导出时原样传给 renderScene，
// 让导出图与屏幕看到的范围一致；没有画面帧（从未渲染过）时回退 undefined，
// 由 renderScene 按导出画布自己 equalize。
function screenView(app) {
  const fr = app.canvas && app.canvas.frame;
  return fr && fr.view && fr.view.xMax > fr.view.xMin ? { ...fr.view } : undefined;
}

// 在导出画布上画一帧：先按设备像素铺满背景，再切到 CSS 坐标系绘制
// （导出这个函数本身，便于测试直接验证渲染结果）
export function renderExportFrame(ctx, layout, state, values, compiled, tok, opts = {}) {
  const { w, h, k, cssW, cssH } = layout;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!opts.transparent) {
    // 铺满设备画布：CSS 空间里那圈背景只覆盖 cssW*k × cssH*k，取整后可能差
    // 一两个像素，不先铺一遍就会在导出图边缘留下一条白边
    ctx.fillStyle = tok.surface;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.setTransform(k, 0, 0, k, 0, 0);
  // 采样缓冲按渲染器分桶：导出用的是同一批编译结果，若与屏幕共用一块缓冲，
  // 导出帧会把屏幕这一帧的采样点覆盖掉（导出画布宽度恰好与屏幕一致时，
  // 两边采样点数相同 → 同一块缓冲），导出后屏幕的悬停读数会变成导出帧的值。
  const frame = renderScene(ctx, cssW, cssH, state, values, compiled, tok,
    { bufKey: 'export', sampleScale: k, ...opts });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 轨迹拖影：把残影层叠在主画面之上（屏幕上的层序），再把本帧记进残影层。
  // PNG 是单帧导出，不该把当前帧再记一次（画面里已经有了）→ trailAccumulate:false。
  if (opts.trail) {
    opts.trail.apply(ctx, frame, state, opts.trailDt || 0, opts.trailAccumulate !== false);
  }
  return frame;
}

// 退化画布（绘图区被 padding 挤没了）会导出「一张空白图」：必须报错，
// 而不是让用户拿到一个 0 内容的 PNG / 一段空白视频。
function assertDrawable(frame, layout) {
  if (!frame) throw new Error('导出失败：这一帧没有渲染出来');
  if (frame.degenerate) {
    throw new Error('导出画布太小（绘图区被挤没了），画不出内容：请调大导出尺寸或把窗口拉大');
  }
  // 3D 曲面「没有可画的内容」时一个像素都不画（scene.js 提前返回 empty）：
  // 产物是一张纯色空图，却照样提示「导出成功」——用户拿到 0 内容的文件。
  // 这里必须当成失败报错（2D 空公式至少还画出网格与坐标轴，不算空）。
  // empty 有两种到达路径，文案要分开（照抄一句会指错方向）：
  //   · 曲面分支：公式为空/编译失败（scene.js 的 plotsEval 空分支），或
  //     公式正常但区域内取值全为 NaN（render3d 的 anyFinite=false）——
  //     后者该说的是「调范围」，不是「修公式」；
  //   · 2D 走不到 empty（空公式是空状态引导，有曲线时至少画得出网格），
  //     这里是兜底。
  if (frame.empty) {
    throw new Error(frame.barren
      ? '导出失败：曲面在当前采样域内没有有效数值（取值是 NaN 或无穷大），请换一个式子或调整曲面范围'
      : '导出失败：当前没有可画的内容（公式为空或编译失败），请先修好公式再导出');
  }
  if (!layout.w || !layout.h) throw new Error('导出尺寸无效，请重新选择导出宽度');
}

// 画布像素预算触发等比缩小后，实际产物与用户选的「画面宽度」不再一致。
// 导出面板承诺的是宽度（高度随窗口比例），预算一缩小就悄悄少给几像素，
// 用户拿到文件量一下才发现不对 —— 这里把真实尺寸说出来。
export function actualSizeNote(requested, layout) {
  if (!layout || !Number.isFinite(requested) || requested <= 0) return null;
  const { w, h } = layout;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  if (w >= requested - 1) return null; // 只差偶数取整的一像素，不算缩小
  return `实际导出 ${w}×${h}（超出浏览器画布上限，已等比缩小）`;
}

function notifyActualSize(requested, layout) {
  const msg = actualSizeNote(requested, layout);
  if (msg) toast(msg, 'info');
  return msg;
}

// ---------- PNG ----------
export async function exportPng(app, opts) {
  // 上限 4096：与导出面板的选项一致，也留出画布总像素的安全余量
  const target = clamp(Math.round(opts.width) || 2048, 64, 4096);
  const layout = exportLayout(app, target, { even: false, maxPixels: MAX_EXPORT_PIXELS.png });
  const canvas = makeCanvas(layout.w, layout.h);
  const ctx = canvas.getContext('2d');
  const values = computeValues(app.state, app.state.anim.progress);
  // 主题与编译结果在导出开始时取快照：导出期间按 T 键切主题会让前后帧
  // 配色不一致（GIF/MP4 里就是一半亮一半暗）
  const tok = app.tok;
  const compiled = app.compiled;
  // 拖影：把屏幕上正在显示的残影搬进来（单帧导出不再记本帧）
  const traceOn = app.state.style.trace !== 'off' && app.state.kind !== 'surface';
  const trail = traceOn ? new ExportTrail(layout) : null;
  // 虚拟窗口（导出宽度不到屏幕一半）下不搬残影：屏幕残影里的曲线在屏幕
  // 坐标里，虚拟窗口重新排过版，搬过来会与新画的曲线错位（残影歪在一边）
  if (trail && !layout.virtual) trail.seed(app.canvas && app.canvas.trail);
  const frame = renderExportFrame(ctx, layout, app.state, values, compiled, tok, {
    transparent: opts.transparent, view: screenView(app),
    trail, trailAccumulate: false,
  });
  assertDrawable(frame, layout);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob || !blob.size) throw new Error('画布导出失败（可能超出浏览器的画布尺寸限制），请降低导出宽度');
  download(blob, `plot-${Date.now()}.png`);
  notifyActualSize(target, layout);
}

// ---------- 时间轴：导出长度 = 若干个动画循环 ----------
// 屏幕上的动画周期 = anim.duration 秒（进度 0→1 走一遍）。
// 导出面板的「时长」是视频总长：以前导出把整段时长摊给「一个循环」，
// 于是用户选 12 秒、动画周期 6 秒时，导出的视频只有一个被拉慢一半的循环
// —— 和屏幕上的速度对不上。现在按屏幕的速度推进：12 秒 = 2 个循环。
export function exportProgress(elapsedSec, cycleSec) {
  if (!Number.isFinite(elapsedSec) || elapsedSec < 0) return 0;
  if (!Number.isFinite(cycleSec) || cycleSec <= 0) return 0;
  return elapsedSec / cycleSec;
}

// ---------- 帧生成器 ----------
// 逐帧渲染到离屏画布；每帧之间让出主线程以便更新进度条。
// 结束时（正常结束或中途抛错）把进度恢复原样；是否恢复「播放中」由调用方负责。
// autoY 开着时逐帧在 view2d 的克隆上跑 autoFit——屏幕播放时看到的就是
// 「窗口逐帧适配曲线」的动画，导出用冻结在起点那一刻的窗口会把之后的
// 振幅平切掉；克隆保证不污染活状态。此时 view 传 undefined，
// 让 renderScene 按导出画布自己的宽高比等比例化（屏幕快照比例未必相同）。
//
// autoY 分支还要跑与屏幕同一套的渲染网格重定界（refineFitFromFrame，§139）：
// 屏幕上 autoFit 后的窗口会被渲染网格的采样点进一步撑开（窄峰场景），
// 导出若只跑 autoFit，成片的窗口就比屏幕窄——峰被切平的帧只出现在导出
// 产物里。探针帧只采样不绘制（refine 只读 curves[].pts），成本集中在
// 采样求值，省掉 drawPoints/图例；正式绘制仍由消费方做。
//
// opts.sampleScale：导出按输出分辨率多采几倍（与 renderScene 的同一系数，
// renderExportFrame 统一传 layout.k）。正式渲染网格带 sampleScale，探针
// 网格若不带，两边密度不同 → refine 修出的窗口与正式帧画出来的窗口
// 可能差一截（窄峰在密网格里看得见、疏网格里看不见）。「与屏幕同一套
// 渲染网格」必须把放大系数也算进去，两边才是同一套。
export function fitProbeFrame(state, compiled, values, cssW, cssH, ctx, opts = {}) {
  // 绘图区要跟屏幕同一套：左边距按 y 轴刻度标签的实际宽度撑开
  // （render/scene.js 的同一段）。以前这里用 makeArea 的默认 padL=52，
  // 而渲染器会用标签实际宽度把 padL 撑大 —— 两边的绘图区宽度不同 →
  // 采样点数 n = round(area.w×1.4) 不同 → refine 修出来的窗口不是屏幕
  // 那一套（注释里写的「与屏幕同一套渲染网格修正」名不副实）。
  const baseArea = makeArea(cssW, cssH);
  const gutter = ctx ? yLabelGutter(ctx, state.view2d, baseArea) : baseArea.l;
  const padL = Math.min(cssW * 0.45, Math.max(baseArea.l, gutter));
  const area = makeArea(cssW, cssH, { padL });
  const sampleScale = opts.sampleScale || 1;
  const n = Math.round(Math.min(2400, Math.max(700, area.w * 1.4)) * sampleScale);
  const rt = runtime();
  const curves = [];
  for (const c of compiled) {
    if (!c.ok || !c.plot.visible) continue;
    // 复用缓冲：探针帧是「每帧每曲线」都跑一遍的（autoY 导出路径每帧调两次），
    // 每条曲线每帧新分配一块 Float64Array（12 条 × 2400 点 ≈ 38KB/帧），
    // 640×1600 的 GIF 动辄 900+ 帧 —— 中途垃圾能到几百 MB。
    // 采样点数只随画布宽度变化，缓冲挂在编译结果上复用（同 scene.js 的做法）。
    if (!c._probeBuf || c._probeBuf.length !== n * 2) c._probeBuf = new Float64Array(n * 2);
    const out = c._probeBuf;
    let pts;
    if (state.kind === 'cartesian') {
      pts = sampleCurve(c.results[0].fn, values, 'x', state.view2d.xMin, state.view2d.xMax, n, rt, out);
    } else if (state.kind === 'polar') {
      pts = samplePolar(c.results[0].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, out);
    } else {
      pts = sampleParametric(c.results[0].fn, c.results[1].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, out);
    }
    curves.push({ pts });
  }
  return { kind: state.kind, curves };
}

// opts.pick：只算这些帧号（Set）。GIF 的「调色板探针」只要 6 帧，
//   不加这个过滤的话，整段动画的采样（autoFit + refine 的两轮求值）会被
//   白算一遍再算第二遍 —— 导出时长的一倍开销。
// opts.dtMs：帧间隔（毫秒）。GIF 的真实帧延时是量化后的 delay，
//   与「时长 ÷ 帧数」未必相等；拖影的衰减按真实帧间隔算才对得上播放节奏。
// opts.timeSource：返回「已经过了多少秒」。给实时录制（MediaRecorder）用：
//   采集管线给每帧盖的是采集那一刻的时间戳，内容必须跟着墙钟走。
// opts.until：返回 true 就停。实时录制到点即止（慢机器上不再多画帧）。
function* frameGen(app, layout, frames, dur, canvasIn, opts = {}) {
  const { pick = null, dtMs = 0, timeSource = null, until = null } = opts;
  const canvas = canvasIn || makeCanvas(layout.w, layout.h);
  const ctx = canvas.getContext('2d');
  const wasPlaying = app.state.anim.playing;
  const origProgress = app.state.anim.progress;
  if (wasPlaying) app.pause();
  const autoY2d = app.state.kind !== 'surface' && app.state.view2d.autoY;
  // 自动旋转的 yaw 必须由「产物进度」反推，不能现读 app.state：屏幕循环按墙钟推进，
  // 而 GIF/WebCodecs 导出耗时可达时长的数倍，现读会让成片转速依赖机器速度、帧间隔
  // 还不均匀（MediaRecorder 路径按实时节流碰巧对齐——两条编码路径必须同式才可复现）
  const rot3d = app.state.kind === 'surface' && app.state.view3d.autorotate;
  const yaw0 = rot3d ? app.state.view3d.yaw : 0;
  // 视图窗口在循环外取一次：导出中途用户 resize 窗口（ResizeObserver → rerender）
  // 会让逐帧现读的 frame.view 前后不一致，GIF/MP4 出现帧间缩放漂移
  const view = screenView(app);
  // 主题与编译结果同样取一次快照（导出中途按 T 键切主题 / 触发重编译，
  // 会让前后帧配色与公式不一致）
  const tok = app.tok;
  const compiled = app.compiled;
  // 一个循环 = anim.duration 秒；导出时长是视频总长 → 进度按屏幕速度推进
  const cycle = app.state.anim.duration > 0 ? app.state.anim.duration : dur;
  // 导出侧的拖影层：每次 frameGen 各建一个 —— GIF 的「调色板探针」与「正式编码」
  // 是两次 frameGen，两次必须各有各的残影层，否则探针阶段积累的残影会漏进
  // 正式帧的头几帧（开头就出现一圈本该在后面的残影）。
  // 3D 曲面没有逐帧曲线（屏幕上的拖影层在 3D 下同样不更新）→ 不建层。
  const traceOn = app.state.style.trace !== 'off' && app.state.kind !== 'surface';
  const trail = traceOn ? new ExportTrail(layout) : null;
  const trailDt = dtMs > 0 ? dtMs : (frames > 0 ? (dur * 1000) / frames : 0);  // 帧间隔（毫秒）
  // 「地板」：屏幕上的 autoFit 带着上一帧渲染网格的定界取并集（main.js 的
  // _fitFloor），窗口只扩不缩；导出侧没有地板时每帧从零重拟合，
  // 衰减振幅这类场景的窗口会一路往里缩 —— 成片与屏幕对不上。
  // 起始值取屏幕上现成的地板（main.js 在公式重编译时会把它清空，
  // 不会把别的曲线的定界带进来）：成片第一帧的窗口才与屏幕一致，
  // 不会出现「开头几帧慢慢放大」的镜头。
  let fitFloor = app._fitFloor || null;
  // _inExport 可能已被外层（导出面板）置真：这里只借用，结束时还原成原值，
  // 不能顺手清掉外层的锁（否则 GIF 的探针阶段一结束，锁就没了）
  const prevInExport = app._inExport;
  app._inExport = true;
  try {
    for (let i = 0; i < frames; i++) {
      // 只要 pick 里的帧：跳过的帧不采样、不求值（省掉整段重复开销）
      if (pick && !pick.has(i)) continue;
      // 实时录制到点即止：慢机器上不再多画帧（多画的帧内容已经超出请求时长）
      if (until && until()) break;
      const t = i / frames;                 // 视频里的时间位置（0..1）
      const elapsed = timeSource ? timeSource() : t * dur;   // 已经过了多少秒
      const p = exportProgress(elapsed, cycle);
      const values = computeValues(app.state, p);
      if (autoY2d) {
        const state = { ...app.state, view2d: { ...app.state.view2d } };
        autoFit(state, compiled, values, fitFloor);
        // 与屏幕（main.js rerender → refineFitFromFrame）同一套渲染网格修正：
        // 只读采样点、不动窗口以外的东西，幂等收敛后不再改动。
        // 探针网格带与正式渲染同一份 sampleScale（见 fitProbeFrame 的说明）。
        let probe = fitProbeFrame(state, compiled, values, layout.cssW, layout.cssH, ctx, { sampleScale: layout.k });
        if (refineFitFromFrame(state, probe)) {
          // 撑开后重采样一轮，把 refine 后窗口里的极点排除等收口也带上
          probe = fitProbeFrame(state, compiled, values, layout.cssW, layout.cssH, ctx, { sampleScale: layout.k });
          refineFitFromFrame(state, probe);
        }
        // 下一帧的「地板」= 本帧渲染网格的定界（与屏幕的 _fitFloor 同口径）
        fitFloor = frameFitRange(probe);
        yield { canvas, ctx, values, state, view: undefined, i, p, elapsed, tok, compiled, trail, trailDt };
      } else if (rot3d) {
        const state = { ...app.state, view3d: { ...app.state.view3d, yaw: yaw0 + ROT_SPEED * elapsed } };
        yield { canvas, ctx, values, state, view, i, p, elapsed, tok, compiled, trail, trailDt };
      } else {
        yield { canvas, ctx, values, state: app.state, view, i, p, elapsed, tok, compiled, trail, trailDt };
      }
    }
  } finally {
    app._inExport = prevInExport;
    // 用户在导出期间拖过时间轴/按了播放（进度已不属于导出起点）：不要回滚
    if (app.state.anim.progress === origProgress) app.values = computeValues(app.state, origProgress);
  }
}

function nextTick() {
  return new Promise((res) => setTimeout(res, 0));
}

// ---------- GIF ----------
// GIF 的帧延时以 10ms 为单位（gifenc 内部写 round(delay/10)）：
// 延时先量化到 10ms 网格，再按「量化后的实际延时」反推帧数，
// 「帧数 × 实际延时」才等于请求的时长。
// 旧算法按 round(1000/fps) 传延时：fps=15 时传 67ms，实际被量化成 70ms
// （真实帧率 14.29），10s 的动画导出后要播 10.5s —— 与面板上的时长对不上。
//
// 帧数取整后还要再均分一次：帧数是整数，dur=0.5s@5fps 时延时 200ms 只能放
// 2 帧（400ms，短 20%）或 3 帧（600ms，长 20%）—— 整帧的误差在短时长上占比
// 最大。改用「按帧数重新均分时长」，总时长与请求值的偏差只剩 10ms 量化误差
// （n 帧最多 ±5ms/帧），播放时长与面板上填的数字对得上。
export function gifTiming(fps, dur) {
  const delayUnits = Math.max(1, Math.round(1000 / fps / 10));
  const delay = delayUnits * 10;
  const frames = Math.max(2, Math.round((dur * 1000) / delay));
  const fitUnits = Math.max(1, Math.round((dur * 1000) / frames / 10));
  return { delay: fitUnits * 10, frames, delayUnits: fitUnits };
}

// GIF 体积预估：LZW 对「大片纯色 + 少量曲线」的图压得不错，但帧数 × 像素
// 仍是主因（1600×900 × 1800 帧能到 150MB 以上，浏览器直接卡死）。
// 超过预算就明确报错，而不是默默产出一个几百 MB 的文件。
//
// 系数 0.18 B/px 是实测值，不是猜的：
//   · 320×213 的 100 帧（正弦 + 网格）→ 实际 865KB = 0.127 B/px；
//   · 合成的高色彩数帧（拖影「累积保持」模式就是这个效果）→ 0.18 B/px。
// 此前用 0.08：估算比实际低 1.6~2.25 倍 —— 过了闸的导出能产出 60~80MB 的文件，
// 而峰值内存约是文件的两倍（gifenc 先攒在一个不断增长的 Uint8Array 里，
// 再由 new Blob 拷一份），正好是这条上限想防的那种长导出。
// 取实测里偏大的那个值：估算宁可保守，也不能低于上限。
export function gifSizeEstimate(w, h, frames) {
  return Math.round(w * h * frames * 0.18);
}
export const GIF_MAX_BYTES = 60 * 1024 * 1024;

// ---------- GIF 的调色板 ----------
// GIF 只有 8 位色：每帧都要有一张颜色表。早先的写法是「每帧各自量化 +
// 每帧都带一张局部颜色表」，有两个问题：
//   ① 除首帧外每帧都多写 768 字节的局部颜色表（实测占文件 8.6%）；
//   ② 相邻帧的颜色表不同 → 同一个颜色在帧间映射到不同索引，动画出现
//      「颜色闪烁」（曲线在移动，颜色却在跳）。
// 现在改成全局一张调色板：先渲染几帧「探针」，把它们的像素汇总起来量化成
// 一张 256 色的表，所有帧共用它（gifenc 只在首帧写全局颜色表）。
const GIF_PALETTE_PROBES = 6;      // 探针帧数（均匀取样整段动画）
const GIF_SAMPLE_PER_FRAME = 300_000; // 每帧最多采样多少像素（控制内存与耗时）

function buildGifPalette(app, layout, frames, dur) {
  const { w, h } = layout;
  const n = Math.max(1, Math.min(GIF_PALETTE_PROBES, frames));
  const probeIdx = new Set();
  for (let k = 0; k < n; k++) {
    probeIdx.add(n === 1 ? 0 : Math.round((k * (frames - 1)) / (n - 1)));
  }
  // 每 stride 个像素取一个：探针帧多时不必把整幅图都塞进量化器
  const stride = Math.max(1, Math.floor((w * h) / GIF_SAMPLE_PER_FRAME));
  // 缓冲区要装得下「每个探针帧实际取到的样点数」：stride > 1 时每帧取到的
  // 像素比 GIF_SAMPLE_PER_FRAME 少（stride 是向下取整的），
  // 但字节数是 4×样点数 —— 缓冲区按「样点数」算才不会把后面的探针帧截掉
  // （截掉的话，调色板只由开头几帧决定，后半段动画的颜色会被染偏）
  const perFrame = Math.ceil((w * h) / stride);
  const cap = 4 * perFrame * n;
  const buf = new Uint8Array(cap);
  let len = 0;
  // pick：只跑探针帧 —— 整段动画的采样（autoFit + refine 的两轮求值）
  // 不必为了 6 帧探针再算一遍（那是导出时长的一倍开销）
  for (const f of frameGen(app, layout, frames, dur, null, { pick: probeIdx })) {
    const frame = renderExportFrame(f.ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
    assertDrawable(frame, layout);
    const { data } = f.ctx.getImageData(0, 0, w, h);
    for (let p = 0; p + 3 < data.length; p += 4 * stride) {
      if (len + 4 > cap) break;
      buf[len++] = data[p];
      buf[len++] = data[p + 1];
      buf[len++] = data[p + 2];
      buf[len++] = 255;
    }
  }
  // quantize() 内部按整个 ArrayBuffer 取视图（不看 byteOffset/length），
  // 必须传「正好是取样长度」的独立缓冲，不能用 subarray
  const palette = quantize(buf.slice(0, len), 256, { format: 'rgb565' });
  if (!palette || !palette.length) throw new Error('GIF 调色板生成失败，请重试或改用 PNG / MP4');
  return palette;
}

export async function exportGif(app, opts, onProgress) {
  const fps = clamp(opts.fps || 15, 5, 30);
  // 上限与面板输入(60s)一致:此前 GIF 上限 30 而 MP4 是 60,45s 动画导 GIF 会被
  // 静默截断一半,用户毫无提示
  const dur = clamp(opts.duration || app.state.anim.duration, 0.5, 60);
  const layout = exportLayout(app, clamp(opts.width || 640, 128, 1600), { maxPixels: MAX_EXPORT_PIXELS.gif });
  const { w, h } = layout;
  const { delay, frames } = gifTiming(fps, dur);
  const est = gifSizeEstimate(w, h, frames);
  if (est > GIF_MAX_BYTES) {
    throw new Error(`预计产物约 ${(est / 1048576).toFixed(0)}MB，超过 ${(GIF_MAX_BYTES / 1048576).toFixed(0)}MB 上限：请降低宽度、缩短时长或降低帧率`);
  }
  // 全局调色板：所有帧共用，帧间不再各自带局部颜色表
  const palette = buildGifPalette(app, layout, frames, dur);
  const gif = GIFEncoder();
  let i = 0;
  // dtMs：GIF 的真实帧延时（量化到 10ms 网格后的值）——拖影的衰减按它算，
  // 才与成片的播放节奏一致（用「时长 ÷ 帧数」会差一点点）
  for (const f of frameGen(app, layout, frames, dur, null, { dtMs: delay })) {
    const frame = renderExportFrame(f.ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
    assertDrawable(frame, layout);
    const { data } = f.ctx.getImageData(0, 0, w, h);
    const index = applyPalette(data, palette, 'rgb565');
    // 调色板只在首帧写（gifenc 把它当作全局颜色表）；后续帧只写延时
    gif.writeFrame(index, w, h, i === 0 ? { palette, delay, repeat: 0 } : { delay, repeat: 0 });
    if (++i % 2 === 0) {
      onProgress && onProgress(i / frames);
      await nextTick();
    }
  }
  gif.finish();
  onProgress && onProgress(1);
  // bytesView() 是视图不是拷贝：bytes() 会把整段产物复制一份
  // （60MB 的 GIF 就是再占 60MB 堆内存，页面上还压着几百 MB 的画布）
  const bytes = gif.bytesView();
  download(new Blob([bytes], { type: 'image/gif' }), `animation-${Date.now()}.gif`);
  notifyActualSize(clamp(opts.width || 640, 128, 1600), layout);
  // 实际体积回给调用方（导出前的体积预估只是个系数猜的，真实大小只有这里知道）
  return bytes.length;
}

// ---------- MP4 ----------
export async function exportMp4(app, opts, onProgress) {
  const fps = clamp(opts.fps || 30, 5, 60);
  const dur = clamp(opts.duration || app.state.anim.duration, 0.5, 60);
  opts.width = clamp(opts.width || 1280, 256, 1920);
  const frames = Math.max(2, Math.round(fps * dur));
  const layout = exportLayout(app, opts.width, { maxPixels: MAX_EXPORT_PIXELS.mp4 });
  const { w, h } = layout;
  let codec = null;
  // 用「真正要编码的分辨率」去探测编码器支持情况：
  // 拿 1280 探测、却按 1920 编码的话，某些机器会在 configure() 阶段才炸，
  // 白白丢掉本来可用的硬编码路径
  try { codec = await pickCodec(fps, w, h); } catch { /* 不支持 */ }
  let ext;
  if (codec) {
    try { ext = await encodeWebCodecs(app, layout, { fps, dur, frames, codec }, onProgress); }
    catch (e) {
      console.warn('WebCodecs 编码失败，改用 MediaRecorder：', e);
      ext = await encodeMediaRecorder(app, layout, { fps, dur, frames }, onProgress);
    }
  } else {
    ext = await encodeMediaRecorder(app, layout, { fps, dur, frames }, onProgress);
  }
  notifyActualSize(opts.width, layout);
  return ext;
}

async function pickCodec(fps, w, h) {
  const candidates = ['avc1.640028', 'avc1.42E01E', 'avc1.42001F'];
  for (const c of candidates) {
    const cfg = { codec: c, width: w, height: h, framerate: fps, bitstream: 'avc', avc: { format: 'avc' } };
    try {
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r && r.supported) return c;
    } catch { /* try next */ }
  }
  return null;
}

async function encodeWebCodecs(app, layout, { fps, dur, frames, codec }, onProgress) {
  const { w, h } = layout;
  const bitrate = clamp(Math.round(w * h * fps * 0.12), 800_000, 24_000_000);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    // mp4-muxer 5.x 把 codec 名从 'h264' 改成了 'avc'：写 'h264' 会在构造
    // Muxer 时同步抛 TypeError，整条 WebCodecs 硬编码路径静默失效、
    // 每次都退回 MediaRecorder（编码器探测、码率、质量全部白做）
    video: { codec: 'avc', width: w, height: h, frameRate: fps },
    fastStart: 'in-memory',
  });
  let encodeError = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => { muxer.addVideoChunk(chunk, meta); },
    error: (e) => { encodeError = e; },
  });
  let i = 0;
  // 帧循环里任何异常（renderScene / new VideoFrame / encode）都必须释放编码器，
  // 否则回退到 MediaRecorder 时，失败的硬编码上下文会一直挂到页面关闭。
  // configure() 也在保护范围内：它同样可能抛错（分辨率/码率不被接受），
  // 而此时编码器已经建好，不 close 就等于把编解码上下文泄漏到页面关闭。
  try {
    encoder.configure({
      codec, width: w, height: h, bitrate, framerate: fps,
      avc: { format: 'avc' }, latencyMode: 'quality',
    });
    const frameDur = 1_000_000 / fps;
    for (const f of frameGen(app, layout, frames, dur)) {
      if (encodeError) break;
      const frame = renderExportFrame(f.ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
      assertDrawable(frame, layout);
      const vf = new VideoFrame(f.canvas, { timestamp: Math.round(i * frameDur), duration: Math.round(frameDur) });
      encodeVideoFrame(encoder, vf, i % 60 === 0);
      i++;
      // 背压：队列过深时等待
      // 注意是 encodeQueueSize（VideoEncoder 的队列长度）；decodeQueueSize 属于
      // VideoDecoder，在编码器上恒为 undefined —— 用它判断的话背压永远不触发，
      // 长时间高分辨率导出会把编码队列撑爆（内存暴涨 / 导出卡死）
      if (queueSize(encoder) > 24) {
        await flushSome(encoder, () => encodeError);
      }
      if (i % 10 === 0) { onProgress && onProgress(i / frames * 0.95); await nextTick(); }
    }
    // flush() 在编码器已经出错时会自己 reject（错误信息常常笼统得很）。
    // 真正的原因在 encodeError 里（编码器的 error 回调）：两者都发生时
    // 抛 encodeError —— 否则用户看到的是一句无用的「编码失败」，
    // 而不是「分辨率不被支持 / 编码器崩了」这类能照着改的信息。
    try {
      await encoder.flush();
    } catch (e) {
      throw encodeError || e;
    }
    if (encodeError) throw encodeError;
  } finally {
    try { encoder.close(); } catch { /* 已关闭或处于错误状态，忽略 */ }
  }
  muxer.finalize();
  onProgress && onProgress(1);
  const buf = muxer.target.buffer;
  if (!buf || !buf.byteLength) throw new Error('视频编码没有产出任何数据，请换用其他格式或调小尺寸');
  download(new Blob([buf], { type: 'video/mp4' }), `animation-${Date.now()}.mp4`);
  return 'mp4';
}

// 编码一帧，并保证 VideoFrame 一定被释放。
// 早先是 `encoder.encode(vf, …); vf.close();` 两句直排 —— encode() 抛错时
//（分辨率不被接受、编码器已进入错误状态、内存不足）close() 会被跳过，
// 这一帧的系统缓冲就一直挂着；而这条路径之后还要退回 MediaRecorder 重录，
// 泄漏会一路累积到页面关闭。finally 保证 close() 一定执行。
// 单独抽出来是为了能直接测这条不变量（§126）。
export function encodeVideoFrame(encoder, vf, keyFrame) {
  try {
    encoder.encode(vf, { keyFrame: !!keyFrame });
  } finally {
    try { vf.close(); } catch { /* 已关闭 */ }
  }
}

// 背压等待：等编码队列降下来。
// 两个「不无限等」的出口（缺了任何一个，导出都会卡死在进度条上，
// 用户只能刷新页面）：
//   ① 编码器已经报错 → 队列不会再排空，直接放行让外层看到错误并回退
//   ② 等太久（编码器半死不活）→ 放行，让外层的 flush() 抛出真正的错误
function flushSome(encoder, getError, timeoutMs = 15000) {
  return new Promise((res) => {
    const t0 = Date.now();
    const check = () => {
      if (getError && getError()) return res();
      if (queueSize(encoder) < 8) return res();
      if (Date.now() - t0 > timeoutMs) return res();
      setTimeout(check, 30);
    };
    check();
  });
}

// 编码队列长度：老浏览器可能没有这个属性，缺失时按 0 处理（不做背压）
function queueSize(encoder) {
  const n = encoder.encodeQueueSize;
  return Number.isFinite(n) ? n : 0;
}

async function encodeMediaRecorder(app, layout, { fps, dur, frames }, onProgress) {
  const { w, h } = layout;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const parts = [];
  let rec = null;
  let stream = null;
  try {
    // captureStream 放进 try：它在 try 之前抛错的话，finally 里没有 stream
    // 可停 —— 采集管线会一直逐帧抓取到页面关闭
    stream = canvas.captureStream(fps);
    const types = ['video/mp4;codecs=avc1', 'video/webm;codecs=h264', 'video/webm'];
    const mimeType = (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported)
      ? types.find((t) => MediaRecorder.isTypeSupported(t)) : null;
    // 不要把空字符串作为 mimeType 传给 MediaRecorder：部分浏览器会直接抛 NotSupportedError
    const recOpts = { videoBitsPerSecond: clamp(w * h * fps * 0.15, 800_000, 20_000_000) };
    if (mimeType) recOpts.mimeType = mimeType;
    rec = new MediaRecorder(stream, recOpts);
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    // 编码器出错时 onstop 永远不会触发：不监听 onerror 的话整个导出会一直挂着
    // （进度条停在 90%，用户只能刷新页面）
    const done = new Promise((res, rej) => {
      rec.onstop = res;
      rec.onerror = (e) => {
        const err = e?.error || e;
        rej(new Error(`视频录制失败：${err?.message || '编码器出错（可尝试换用 GIF 或降低尺寸）'}`));
      };
    });
    rec.start(200);
    const t0 = performance.now();
    const deadline = t0 + dur * 1000;
    const step = (dur * 1000) / frames;
    // 内容跟着墙钟走：采集管线给每一帧盖的是「采集那一刻」的时间戳。
    // 内容若按帧号推进（WebCodecs 那条路的做法），机器慢于实时时画一帧的
    // 耗时会累积成「成片比请求长、动画慢放」（面板承诺的是速度与屏幕一致）。
    // 按墙钟推进后，每一帧的内容始终是「那一刻应有的画面」：慢机器上会
    // 丢帧（成片偏卡），但时长与速度与屏幕一致。
    const timeSource = () => Math.min(dur, Math.max(0, (performance.now() - t0) / 1000));
    // 到点即止：慢机器上不再多画帧（多画的帧内容已经超出请求时长）
    const until = () => performance.now() >= deadline;
    let i = 0;
    for (const f of frameGen(app, layout, frames, dur, canvas, { timeSource, until })) {
      // 必须画到被录制的画布上，否则录出来的是空白帧（canvas 直接复用，frameGen
      // 不再白配一块同尺寸的离屏画布——1920×1080 的 backing store 约 8MB）
      const frame = renderExportFrame(ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
      assertDrawable(frame, layout);
      // 按采样点节流：一帧最多画一次，画在下一个采样点上，
      // 让 captureStream 采到均匀帧（帧的内容已由墙钟决定）
      const now = performance.now();
      const slot = t0 + (Math.floor((now - t0) / step) + 1) * step;
      if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
      else await nextTick();
      i++;
      onProgress && onProgress(Math.min(0.97, (performance.now() - t0) / (dur * 1000)));
    }
    // 收尾：给采集管线一点时间把最后一帧送进录制器
    await new Promise((r) => setTimeout(r, 250));
    rec.stop();
    await done;
  } catch (e) {
    // 帧循环出错：结束录制会话，不让它悬在「recording」状态
    try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { /* 忽略 */ }
    throw e;
  } finally {
    // captureStream 的轨道不 stop 会一直占用采集管线（成功与失败路径都要释放）。
    // 这一句必须覆盖「MediaRecorder 构造/启动阶段就失败」的情况：那时 rec
    // 还没建起来，但采集管线已经开着了，不停掉就一直逐帧抓取到页面关闭。
    if (stream) for (const t of stream.getTracks()) { try { t.stop(); } catch { /* 忽略 */ } }
  }
  onProgress && onProgress(1);
  // 一个字节都没有 = 编码器根本没吐出数据：给用户一个 0 字节的「视频」比报错更糟
  if (!parts.length || !parts.reduce((n, p) => n + p.size, 0)) {
    throw new Error('视频录制没有产出任何数据，请换用 GIF 或降低尺寸');
  }
  const actualType = rec.mimeType || 'video/webm';
  const ext = actualType.includes('mp4') ? 'mp4' : 'webm';
  download(new Blob(parts, { type: actualType }), `animation-${Date.now()}.${ext}`);
  return ext;
}

export function videoCodecSupported() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}
