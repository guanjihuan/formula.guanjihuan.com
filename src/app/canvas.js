// 交互画布：DPR 适配、平移/缩放/旋转/捏合、悬停十字线、轨迹（trace）残影层
import { renderScene, hoverQuery } from '../render/scene.js';
import { drawTrailCurve } from '../render/plot2d.js';
import { clamp, alignPx } from '../render/util.js';
import { anyModalOpen } from '../ui/dom.js';

// 画布的实际缩放比（backing store 宽 / CSS 宽）：resize() 按它 setTransform，
// 设备像素对齐要用它换算（离屏导出与测试用的 mock ctx 可能没有 getTransform）
function canvasScale(ctx) {
  try {
    const m = ctx.getTransform ? ctx.getTransform() : null;
    if (m && Number.isFinite(m.a) && m.a > 0) return m.a;
  } catch { /* 用默认 1 */ }
  return 1;
}

// 渐隐残影的淡出时长（ms）：alpha 每帧乘 0.925（60fps 基准），
// 降到肉眼看不见（≈0.4%）约需 1.2s。暂停后主循环靠 trailFading 继续出帧，
// 到点就停 —— 既不会留下永久鬼影，也不会一直白画帧。
const FADE_TAIL_MS = 1200;

export class PlotCanvas {
  constructor(container, hooks) {
    // hooks: getState, getCompiled, getValues, getTokens, onViewChange(), onHover(hover|null),
    //        onResetView(), onResize()（可选：缺省时 resize 之后直接 render）
    this.hooks = hooks;
    this.container = container;
    const mk = (cls) => {
      const c = document.createElement('canvas');
      c.className = cls;
      container.appendChild(c);
      return c;
    };
    this.main = mk('cv-main');
    this.trail = mk('cv-trail');
    this.overlay = mk('cv-overlay');
    this.main.setAttribute('role', 'img');
    this.main.setAttribute('aria-label', '公式图形绘图区');
    this.main.setAttribute('aria-describedby', 'plot-help');
    this.main.setAttribute('tabindex', '0');
    this.trail.setAttribute('aria-hidden', 'true');
    this.overlay.setAttribute('aria-hidden', 'true');
    this.mctx = this.main.getContext('2d');
    this.tctx = this.trail.getContext('2d');
    this.octx = this.overlay.getContext('2d');
    this.cssW = 0; this.cssH = 0;
    this.frame = null;
    this.pointers = new Map();
    this.hover = null;
    this._hoverXY = null; // hover 读数对应的屏幕坐标：播放中每帧按它重查（值不能挂在旧曲线上）
    this._lastFadeAt = 0; // 渐隐残影的时间基准
    this._fadeUntil = 0; // 残影淡完的时刻（0 = 没什么要淡的）
    this._drag = null;

    this._onResize = () => {
      this.resize();
      // resize() 会把画布尺寸重置（重设 width/height 会清空画布），
      // 必须立刻重画，否则窗口大小变化后绘图区一片空白
      if (hooks.onResize) hooks.onResize();
      else this.render(false);
    };
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(this._onResize);
      this._ro.observe(container);
    } else {
      window.addEventListener('resize', this._onResize);
    }

    // 保存绑定引用：destroy() 需要能逐一移除（匿名函数移不掉，会拖住整个画布与 App.state）
    this._onDown = (e) => this._down(e);
    this._onWinMove = (e) => this._move(e);
    this._onWinUp = (e) => this._up(e);
    this._onWheel = (e) => this._wheel(e);
    this._onDbl = () => hooks.onResetView && hooks.onResetView();
    // 触屏指针抬起后必然连发 pointerout/pointerleave：不过滤 pointerType 的话，
    // _up 里 tap 分支刚查好的读数一帧就被抹掉（手机上唯一查询机会）
    this._onLeave = (e) => {
      if (e.pointerType !== 'mouse') return;
      // 指针已离开：把「按住不动的坐标」也清掉，否则播放中的每帧重查
      // （render 里的 _hoverInside 分支）会按这个旧坐标悬空查询——
      // 鼠标早不在画布上，读数面板却可能自己冒出来（§138 缺陷 A）
      this._hoverXY = null;
      this._setHover(null);
    };
    this._onKey = (e) => this._key(e);
    // 页面滚动时画布在视口里的位置会变 → 缓存的几何信息作废
    this._onScroll = () => this._invalidateRect();
    window.addEventListener('scroll', this._onScroll, { passive: true, capture: true });
    this.main.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointermove', this._onWinMove);
    window.addEventListener('pointerup', this._onWinUp);
    window.addEventListener('pointercancel', this._onWinUp);
    this.main.addEventListener('wheel', this._onWheel, { passive: false });
    this.main.addEventListener('dblclick', this._onDbl);
    this.main.addEventListener('pointerleave', this._onLeave);
    this.main.addEventListener('keydown', this._onKey);
    this.resize();
  }

  resize() {
    this._invalidateRect();
    const r = this.container.getBoundingClientRect();
    const cssW = Math.max(80, Math.floor(r.width));
    const cssH = Math.max(80, Math.floor(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (cssW === this.cssW && cssH === this.cssH && dpr === this._dpr) return;
    this.cssW = cssW; this.cssH = cssH; this._dpr = dpr;
    for (const c of [this.main, this.trail, this.overlay]) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
      c.style.width = cssW + 'px';
      c.style.height = cssH + 'px';
    }
    // 用「实际缩放比」而不是名义 dpr：cssW*dpr 取整后，backing store 的真实
    // 比例是 width/cssW（如 1.25 dpr 下 1200px→1500 设备像素＝1.25，但 1281px
    // →1601 设备像素＝1.2502）。用名义 dpr 变换会让画面最右侧/底部错位半个设备像素。
    // x / y 分开取：两个方向的取整余数不同（round(cssH·dpr) 与 cssH·scaleX
    // 常常差半个像素），共用一个比例会让画布最底下那半行设备像素铺不到背景
    // （边缘留一条白线），y 方向的网格线也会差半个设备像素没对齐。
    const scaleX = this.main.width / cssW;
    const scaleY = this.main.height / cssH;
    for (const ctx of [this.mctx, this.tctx, this.octx]) ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    this.clearTrail();
  }

  render(animating = false) {
    const { getState, getCompiled, getValues, getTokens } = this.hooks;
    const tok = getTokens();
    if (!tok || !getState()) return;
    // DPR 单独变化（拖到不同缩放比的屏幕/改系统缩放）不触发 ResizeObserver，
    // backing store 会停在旧分辨率变糊；这里每帧一次属性读，开销可忽略
    if (Math.min(window.devicePixelRatio || 1, 2.5) !== this._dpr) this.resize();
    const frame = renderScene(this.mctx, this.cssW, this.cssH, getState(), getValues(), getCompiled(), tok);
    this.frame = frame;
    const st = getState();
    // 注意：等比例轴撑大的可视窗口不要写回 state.view2d。
    // 写回会让「撑大后的 x 窗口」变成下一次自动适配的采样区间，
    // 而撑大后的区间里曲线更高 → y 范围再变大 → 窗口再撑大……
    // 对 x² 这类无界曲线，这个正反馈会让窗口一轮轮爆掉（±10 → ±1e5 → ±1e32），
    // 画面最后只剩一条贴着中线的直线。
    // state.view2d 保持「用户请求的窗口」，画面上的等比例窗口每帧现算，
    // 这样视图既稳定又不会裁掉用户指定的区间。
    // 渐隐残影的衰减不能只挂在 animating 上：动画一停，最后一帧的残影就
    // 永远挂在屏幕上（实测暂停 2.5s 后仍有 12 万个不透明像素一动不动）。
    // 判据是「残影还没淡完」（trailFading）：淡完了就不再白画帧。
    if (st.style.trace === 'fade') {
      const nowF = performance.now();
      if (animating || this.trailFading) {
        // 衰减按真实时间换算（0.075 以 60fps 为基准）：固定每帧值会让 120Hz 屏残影寿命腰斩
        const dtF = this._lastFadeAt ? Math.max(0, Math.min(100, nowF - this._lastFadeAt)) : 100 / 6;
        this._lastFadeAt = nowF;
        this._fadeStep(dtF);
      } else if (this._fadeUntil > 0) {
        // 淡完了：8 位画布上会剩下 1~2/255 的余量（乘性衰减永远到不了 0，
        // 取整会停在 2~5/255），这里一次抹掉 —— 别让鬼影以 2% 的透明度永远挂着
        this._clearTrailPixels();
        this._fadeUntil = 0;
      }
    }
    // 新残影只画在动画进行中：静止时把当前曲线也画进残影层 = 一张永远
    // 擦不掉的鬼影（这一段以前与衰减写在同一个 if 里，一起被 animating 卡住）
    if (animating && st.style.trace !== 'off' && frame.curves) {
      for (const c of frame.curves) drawTrailCurve(this.tctx, c, frame.tr, Math.max(1, st.style.lineWidth * 0.8));
      // 残影还要淡多久：alpha 每帧乘 0.925，降到肉眼看不见（≈0.4%）约需 1.2s
      // 只在「渐隐」模式记：累积保持（keep）的残影不淡，
      // 记了会让主循环以为还有东西要擦 → 一直白出帧
      if (st.style.trace === 'fade') this._fadeUntil = performance.now() + FADE_TAIL_MS;
    }
    // 播放中鼠标不动、曲线在动：十字线圆点与读数若沿用上一帧的采样值，
    // 会「挂」在旧位置脱离运动中的曲线——按同一屏幕坐标重查一遍。
    // 前提是「指针还在画布上」（_hoverInside），不是「上一帧命中了」（this.hover）：
    // 用后者当前提，命中一旦失败（曲线暂时移开）就把 hover 置 null，
    // 之后每帧都跳过重查——曲线转回来也永远不恢复，必须晃动鼠标才行（§138 缺陷 A）。
    if (animating && this._hoverInside && this._hoverXY && frame && frame.tr && !anyModalOpen()) {
      const hv = hoverQuery(frame, this._hoverXY.x, this._hoverXY.y);
      const lost = hv === null && this.hover !== null;
      this.hover = hv;
      // 没命中且本来就没挂着读数时不必每帧通知界面（面板本就是收起的）；
      // 从「有」到「无」的转变要通知，否则面板挂着已失效的旧数值
      if (hv || lost) {
        // 读数面板每次都要重建 DOM 并读 offsetWidth（触发强制布局）：
        // 每帧一次太贵，限流到 ~15Hz（数值变化肉眼无感）
        this._emitHover(hv);
      }
    }
    this._drawOverlay();
    return frame;
  }

  // 残影还在淡出吗：暂停后主循环靠它继续出帧（淡完了就停）
  get trailFading() {
    return this._fadeUntil > 0 && performance.now() < this._fadeUntil;
  }
  // 残影层还有残留要处理（正在淡，或到期后还差一次抹除）
  get trailPending() {
    return this._fadeUntil > 0;
  }

  // 只清残影层的像素：不动 hover 读数（clearTrail 会连它一起作废，
  // 而「残影淡完了」不该顺带把鼠标读数也抹掉）
  _clearTrailPixels() {
    this.tctx.save();
    this.tctx.setTransform(1, 0, 0, 1, 0, 0);
    this.tctx.clearRect(0, 0, this.trail.width, this.trail.height);
    this.tctx.restore();
  }

  // 渐隐残影的一步衰减（destination-out）：按真实经过的时间算要抹掉多少 alpha。
  // 抽成方法是为了能单独测这段算术（残影寿命 = 衰减率的函数）。
  _fadeStep(dtF) {
    this.tctx.save();
    this.tctx.globalCompositeOperation = 'destination-out';
    this.tctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(0.925, dtF / (100 / 6))).toFixed(4)})`;
    this.tctx.fillRect(0, 0, this.cssW, this.cssH);
    this.tctx.restore();
  }

  clearTrail() {
    // 结构/公式/可见性变化后旧 hover 读数不再对应任何曲线：一并作废。
    // 必须走 _setHover(null)：它是唯一同时清十字线、取消限流定时器并回调
    // onHover(null) 收起 #tooltip 的路径 —— 只把 this.hover 置 null 的话，
    // overlay 上的十字线没了，读数面板却还挂着上一条曲线的数值（§138 缺陷 B）。
    // resize()/换主题也会走到这里：onHover(null) 收到一个尚无 frame 的 tr 是
    // 既有常态（pointerleave 早就这么调），showTooltip 能吃 null tr。
    this._setHover(null);
    this._hoverXY = null;
    this._lastFadeAt = 0;
    this._fadeUntil = 0;   // 残影已清空：没有东西要淡，别再白画帧
    this.tctx.save();
    this.tctx.setTransform(1, 0, 0, 1, 0, 0);
    this.tctx.clearRect(0, 0, this.trail.width, this.trail.height);
    this.tctx.restore();
  }

  _drawOverlay() {
    const o = this.octx;
    o.clearRect(0, 0, this.cssW, this.cssH);
    const hv = this.hover;
    if (!hv || !this.frame || !this.frame.tr) return;
    const tok = this.hooks.getTokens();
    const { area, tr } = this.frame;
    o.save();
    o.strokeStyle = tok.crosshair || 'rgba(128,128,128,0.55)';
    o.lineWidth = 1;
    o.setLineDash([4, 4]);
    if (hv.vertical) {
      // 与网格线同一套设备像素对齐（alignPx）：缩放比非整数时，CSS 空间里的
      // Math.round(css)+0.5 落在设备的 0.625 / 0.75 像素上，虚线被抗锯齿成灰丝
      const px = alignPx(tr.sx(hv.x), canvasScale(o));
      o.beginPath(); o.moveTo(px, area.t); o.lineTo(px, area.t + area.h); o.stroke();
    }
    o.setLineDash([]);
    for (const h of hv.hits) {
      if (h.value === undefined || !Number.isFinite(h.value)) continue;
      const cx = hv.vertical ? tr.sx(h.x) : hv.px;
      const cy = hv.vertical ? tr.sy(h.value) : hv.py;
      if (cy < area.t - 2 || cy > area.t + area.h + 2) continue;
      o.beginPath();
      o.arc(cx, cy, 4.5, 0, Math.PI * 2);
      o.fillStyle = h.color;
      o.globalAlpha = 0.25; o.fill(); o.globalAlpha = 1;
      o.strokeStyle = h.color; o.lineWidth = 2; o.stroke();
    }
    o.restore();
  }

  // 画布在视口里的位置：缓存一份。
  //
  // 指针事件挂在 window 上（指针移出画布也要继续跟），而 pointermove
  // 最高能到 120Hz —— 每次都 getBoundingClientRect 就是一次「读几何属性」，
  // 与浏览器的其它布局读写交替时会逼出同步重排。同一段代码里别处
  // （main.showTooltip）早就改用缓存的 cssW/cssH 了，这里是漏网的。
  //
  // 缓存何时失效：尺寸变化（resize）、页面滚动、窗口尺寸变化、手势开始
  // （pointerdown）时重读；另加一个 250ms 的上限兜底 —— 布局在没有
  // 滚动/尺寸变化时也可能挪动画布（侧栏收起等），那一刻没有事件可挂。
  _rect() {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (!this._rectCache || now - this._rectAt > 250) {
      this._rectCache = this.main.getBoundingClientRect();
      this._rectAt = now;
    }
    return this._rectCache;
  }

  _invalidateRect() { this._rectCache = null; this._rectAt = 0; }

  _localXY(e) {
    const r = this._rect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  _down(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this._invalidateRect();   // 手势开始：位置可能刚变（滚动、布局挪动）
    const [x, y] = this._localXY(e);
    this.pointers.set(e.pointerId, { x, y });
    // 捕获失败不能拖垮整个手势：指针已经抬起、或事件是合成的（自动化、无障碍
    // 工具、某些浏览器扩展）时，setPointerCapture 会抛 NotFoundError。
    // 一旦抛错，后面的 this._drag 就设不上 —— 平移/旋转手势直接失效，
    // 还会刷一条未捕获异常。可选调用（?.）只挡「方法不存在」，挡不住「调用抛错」。
    try { this.main.setPointerCapture?.(e.pointerId); } catch { /* 捕获不上也要能拖 */ }
    this._setHover(null);
    // 「按住不动的坐标」一并清掉：_setHover(null) 只收当场挂着的读数，
    // 播放中 render 的每帧重查（_hoverInside && _hoverXY）会在下一帧把
    // 十字线/读数按这个旧坐标重新弹出来 —— 用户明明已经按下了指针准备拖动，
    // 读数却在指针底下自己冒出来（悬停语义只属于「没按下」的指针）。
    // 与 _onLeave / 弹层打断同一条规矩：清坐标，鼠标挪动后自然恢复。
    this._hoverXY = null;
    // 按下指针就把焦点交给画布：画布自己有一整套键盘操作（Shift+方向平移、
    // +/- 缩放、0 重置），但 pointerdown 的 preventDefault 会取消浏览器
    // 「按下即聚焦」的默认行为 —— 鼠标点过画布之后焦点仍留在 body，
    // 于是 Shift+方向键落到了全局快捷键上（变成动画进度 ±5%），
    // 画布的键盘操作只有用 Tab 切过去才能用。
    try { this.main.focus({ preventScroll: true }); } catch { /* 聚焦失败也要能拖 */ }
    const st = this.hooks.getState();
    this._drag = st.kind === 'surface'
      ? { mode: 'rotate', lastX: x, lastY: y }
      : { mode: 'pan', lastX: x, lastY: y, moved: false };
    this.main.style.cursor = st.kind === 'surface' ? 'grabbing' : 'move';
    e.preventDefault();
  }

  _move(e) {
    // 丢失的 pointerup：拖出浏览器窗口松手、拖动中窗口失焦、捕获元素被移除时，
    // pointerup 不会送达。e.buttons === 0 说明此刻没有任何按键被按住，
    // 继续按「按住」处理会让画面在没人按鼠标时自己漂移（§138 缺陷 C）。
    // 只对鼠标做这个判定：触屏没有 buttons 语义可依（恒 1 或 0 随实现），误判会拆掉正常手势。
    if (e.pointerType === 'mouse' && this.pointers.size && e.buttons === 0) {
      this._up(e);
    }
    if (!this.pointers.has(e.pointerId)) {
      // 悬停（仅鼠标、无按键）
      if (e.pointerType === 'mouse' && !this._drag && this.frame) {
        const [x, y] = this._localXY(e);
        const inside = x >= 0 && y >= 0 && x <= this.cssW && y <= this.cssH;
        // 弹层盖住画布时鼠标仍在窗口内移动：几何上指针在画布区，但用户看见
        // 的是弹层 —— 此时弹出的读数会印在遮罩上（§163 截图里导出弹层上方
        // 悬着一条 "x = 3.124 …"）。收起读数并记住「被弹层打断」，关掉弹层
        // 后晃一下鼠标即可恢复（pointermove 会重新走这里）。
        if (anyModalOpen()) {
          if (this.hover || this._hoverInside) { this._hoverXY = null; this._setHover(null); }
          return;
        }
        this._hoverXY = { x, y };
        // hoverQuery 是 O(曲线数 × 采样点) 的全扫描（极坐标/参数方程分支尤甚），
        // 而 pointermove 可达 120Hz：按帧合并，一帧至多查一次
        this._scheduleHover(inside);
      }
      return;
    }
    const [x, y] = this._localXY(e);
    this.pointers.set(e.pointerId, { x, y });
    if (this.pointers.size === 2) { this._pinch(); return; }
    // 三指及以上：手势无语义（ neither pinch nor pan ），直接忽略。
    // 不挡的话 size>=3 会漏过上面的 pinch 分支落到 pan/rotate —— 手掌边缘
    // 误触画布（第三指蹭上来）时，任何一指的轻微移动都被当成平移，
    // 视图按「这一指自按下以来」的总位移猛跳一大截（实测 17.9 世界单位）。
    if (this.pointers.size > 2) return;
    // 捏合结束后恢复单指：上面的 _up 已重置 lastX/lastY，这里正常走平移
    if (!this._drag) return;
    const st = this.hooks.getState();
    if (this._drag.mode === 'rotate') {
      st.view3d.yaw += (x - this._drag.lastX) * 0.008;
      if (Math.abs(st.view3d.yaw) > Math.PI * 4) st.view3d.yaw %= Math.PI * 2; // 长时间拖拽同样有界（同 main._advanceYaw）
      st.view3d.pitch = clamp(st.view3d.pitch + (y - this._drag.lastY) * 0.008, -1.45, 1.45);
      this._drag.lastX = x; this._drag.lastY = y;
      this._changed(false);
    } else {
      const tr = this.frame && this.frame.tr;
      if (!tr) return;
      const dx = x - this._drag.lastX, dy = y - this._drag.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this._drag.moved = true;
      this._panBy(-dx / tr.kx, dy / tr.ky);
      this._drag.lastX = x; this._drag.lastY = y;
      this._changed(true);
    }
  }

  _up(e) {
    // 触屏「点一下没挪动」= 唯一的查询机会：没有 hover 事件，不补一次
    // hoverQuery 的话悬停读数/十字线在手机上整套失灵（delete 前 size===1 即最后一指）
    const before = this.pointers.size;
    const tap = e.pointerType !== 'mouse' && this._drag && !this._drag.moved && this.pointers.size === 1;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this._pinchState = null;
    // 三指过渡后基准必须重建：捏合中第三指落下（_pinch 对 size!==2 直接返回，
    // 基准停在第三指落下前），再抬起第三指回到两指 —— 指位早已变了不少，
    // 拿旧基准算 ratio 会让视图猛跳一下。只清 2→1 不够：3→2 同样是「捏合重新开始」。
    if (before > 2 && this.pointers.size === 2) this._pinchState = null;
    // 双指捏合后抬起一指：把剩余指针记为新的操作起点，
    // 否则下一次 move 会以捏合期间残留的 lastX/lastY 为准，画面猛跳一下
    // （rotate 与 pan 同理：捏合时 move 提前返回，last 早已不更新）
    if (this.pointers.size === 1 && this._drag) {
      const rest = [...this.pointers.values()][0];
      this._drag.lastX = rest.x; this._drag.lastY = rest.y;
      this._drag.moved = true; // 捏合已经改变过视图，视为移动
    }
    if (!this.pointers.size) this._drag = null;
    if (tap && this.frame) {
      const [x, y] = this._localXY(e);
      if (x >= 0 && y >= 0 && x <= this.cssW && y <= this.cssH) { this._hoverXY = { x, y }; this._setHover(hoverQuery(this.frame, x, y)); }
    }
    const st = this.hooks.getState();
    this.main.style.cursor = st && st.kind === 'surface' ? 'grab' : 'crosshair';
  }

  _pinch() {
    if (this.pointers.size !== 2) return;
    const pts = [...this.pointers.values()];
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
    const prev = this._pinchState;
    if (!prev) { this._pinchState = { d, mid }; return; }
    if (!prev.d) return; // 基准也是两指重合：没有可用的距离，等分开后重建基准
    const ratio = d / prev.d;
    // 两指重合（间距 0）时比例算不出来：d/prev.d 是 0（或非有限），
    // 一步 clamp 就把视图打到边界（2D 跨度 ×5 / 3D zoom 0.2），连发两帧直接打满。
    // 跳过这一帧，并且不要把 _pinchState.d 更新成 0——否则下一次分开时
    // 分母是 0，捏合状态整个卡死（§138 缺陷 D）。
    if (!(ratio > 0) || !Number.isFinite(ratio)) return;
    this._pinchState = { d, mid };
    const st = this.hooks.getState();
    if (st.kind === 'surface') {
      st.view3d.zoom = clamp(st.view3d.zoom * (d / prev.d), 0.2, 6);
    } else {
      const tr = this.frame && this.frame.tr;
      if (tr) this._zoomAt(mid.x, mid.y, d / prev.d);
    }
    this._changed(st.kind !== 'surface');
  }

  _wheel(e) {
    e.preventDefault();
    const st = this.hooks.getState();
    const [x, y] = this._localXY(e);
    // deltaMode: 0=像素、1=行（Firefox 常见）、2=页。行高约 40px、页高约 800px，
    // 不换算的话 Firefox 用户滚一行 = 像素模式的 25 倍、滚一页直接打满缩放钳制
    const lineH = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 0.8 : 0.0016;
    const f = Math.exp(-e.deltaY * lineH);
    if (st.kind === 'surface') {
      st.view3d.zoom = clamp(st.view3d.zoom * f, 0.2, 6);
      this._changed(false);
    } else {
      this._zoomAt(x, y, f);
      this._changed(true);
    }
  }

  _zoomAt(px, py, f) {
    const st = this.hooks.getState();
    const v = st.view2d;
    // 手动缩放同样意味着「用户接管了窗口」：立即关掉自动适配（见 _panBy 的说明）
    v.autoY = false;
    const tr = this.frame && this.frame.tr;
    f = clamp(f, 0.2, 5);
    if (!tr) return;
    // 滚轮上滚 / 双指张开的 f>1 语义是「拉近」——与 3D（zoom×f）同向；
    // 本函数的 f 作用在跨度上，拉近=跨度变小，故取倒数（旧版直接乘 f，方向相反）
    const fs = 1 / f;
    // 锚点必须与「被缩放的窗口」在同一套坐标里。
    //
    // tr.ix/tr.iy 反解的是**画面上显示的**那个窗口；等比例轴时它比用户请求的
    // 窗口（state.view2d）大——equalizeAspect 只撑开不裁剪——于是指针下的世界
    // 坐标常常落在请求窗口之外。以它为不动点去缩放请求窗口，请求窗口就被挪到
    // 一块不相干的区间：实测 x^2（请求 x ∈ [-10,10]，画面显示 x ∈ [-95.6,95.6]）
    // 滚一下之后请求 x 变成 [1.76,18.27]，用户要的 [-10,10] 没了，曲线左半边
    // 整条被切掉（换一组窗口后甚至一条曲线都不剩）。
    //
    // 改成按「请求窗口自己的映射」取锚点：把指针在绘图区里的相对位置套到请求
    // 窗口上，锚点必然落在窗口内部，缩放后仍是原窗口的子区间。
    // 非等比例时 tr.view === state.view2d，下面这个式子与 tr.ix(px) 等价，
    // 行为逐位不变；等比例时只影响「被撑开的那一根轴」。
    const area = tr.area;
    const cx = v.xMin + ((px - area.l) / area.w) * (v.xMax - v.xMin);
    const cy = v.yMax - ((py - area.t) / area.h) * (v.yMax - v.yMin);
    let [a, b] = clampWin(zoomSpan(v.xMin, v.xMax, cx, fs)); v.xMin = a; v.xMax = b;
    [a, b] = clampWin(zoomSpan(v.yMin, v.yMax, cy, fs)); v.yMin = a; v.yMax = b;
  }

  _panBy(dx, dy) {
    const st = this.hooks.getState();
    const v = st.view2d;
    // 用户手动平移 → 立刻关掉「自动适配 y」：不能等下一帧的 onViewChange，
    // 否则播放循环里的 autoFit 可能先把窗口拉回去，拖拽看起来「拽不动」
    st.view2d.autoY = false;
    let [a, b] = clampWin([v.xMin + dx, v.xMax + dx]); v.xMin = a; v.xMax = b;
    [a, b] = clampWin([v.yMin + dy, v.yMax + dy]); v.yMin = a; v.yMax = b;
  }

  // 悬停查询按帧合并（pointermove 频率 ≫ 帧率）
  _scheduleHover(inside) {
    this._hoverInside = inside;
    if (this._hoverRaf) return;
    this._hoverRaf = requestAnimationFrame(() => {
      this._hoverRaf = 0;
      if (!this.frame || !this._hoverXY) return;
      const hv = this._hoverInside ? hoverQuery(this.frame, this._hoverXY.x, this._hoverXY.y) : null;
      // 悬停状态没有变化时短路：鼠标在画布外（侧栏打字、点按钮）
      // 不应每帧重绘 overlay 层并触发 tooltip 回调
      if (hv === null && this.hover === null) return;
      this._setHover(hv);
    });
  }

  // 画布的键盘操作。刻意不与全局快捷键抢键：
  //   ← →      全局是「动画进度 ±5%」（main.js），画布上照旧留给它
  //   Shift+方向 画布平移（2D）/ 旋转（3D）
  //   + / -     以画布中心缩放
  //   0         重置视图
  _key(e) {
    const st = this.hooks.getState();
    if (!st) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === '0') { e.preventDefault(); e.stopPropagation(); this.hooks.onResetView?.(); return; }
    if (k === '+' || k === '=') { e.preventDefault(); e.stopPropagation(); this._zoomKey(st, 1.2); return; }
    if (k === '-' || k === '_') { e.preventDefault(); e.stopPropagation(); this._zoomKey(st, 1 / 1.2); return; }
    if (!e.shiftKey) return;
    const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[k];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();
    if (st.kind === 'surface') {
      st.view3d.yaw += d[0] * 0.12;
      st.view3d.pitch = clamp(st.view3d.pitch + d[1] * 0.1, -1.45, 1.45);
      this._changed(false);
      return;
    }
    const tr = this.frame && this.frame.tr;
    if (!tr) return;
    const step = 12; // 屏幕像素
    this._panBy(-d[0] * step / tr.kx, d[1] * step / tr.ky);
    this._changed(true);
  }

  _zoomKey(st, f) {
    if (st.kind === 'surface') {
      st.view3d.zoom = clamp(st.view3d.zoom * f, 0.2, 6);
      this._changed(false);
      return;
    }
    this._zoomAt(this.cssW / 2, this.cssH / 2, f);
    this._changed(true);
  }

  _changed(viewChanged) {
    // 拖拽/滚轮时 pointermove 可达 120Hz+：每次都触发完整重绘（重新采样 +
    // 整屏重画 + 残影清屏 + 面板同步 + 落盘），多曲线或 3D 曲面下明显掉帧。
    // 视图状态（state.view2d）已经就地改好，这里只把「重画」按帧合并：
    // 一个动画帧内发生多次变化也只重画一次。
    this._pendingMoved = this._pendingMoved || viewChanged;
    if (this._viewRaf) return;
    this._viewRaf = requestAnimationFrame(() => {
      this._viewRaf = 0;
      const moved = this._pendingMoved;
      this._pendingMoved = false;
      this.hooks.onViewChange(!!moved);
    });
  }

  // 悬停读数回调的限流（~15Hz）+ 尾随更新：
  // 读数面板每次重建 DOM 并读 offsetWidth（强制布局），跟着 120Hz 的
  // pointermove 跑会明显吃 CPU；限流后鼠标停下时仍会补上最终值。
  _emitHover(hv) {
    if (!hv) { this.hooks.onHover(null, this.frame ? this.frame.tr : null); return; }
    const now = performance.now();
    const wait = 66 - (now - (this._hoverAt || 0));
    if (wait <= 0) {
      this._hoverAt = now;
      this.hooks.onHover(hv, this.frame ? this.frame.tr : null);
      return;
    }
    if (this._hoverTrail) return;
    this._hoverTrail = setTimeout(() => {
      this._hoverTrail = 0;
      this._hoverAt = performance.now();
      if (this.hover) this.hooks.onHover(this.hover, this.frame ? this.frame.tr : null);
    }, wait);
  }

  _setHover(hv) {
    this.hover = hv;
    this._drawOverlay();
    if (hv === null) {
      // 移出画布：立即收起读数，不等限流窗口
      if (this._hoverTrail) { clearTimeout(this._hoverTrail); this._hoverTrail = 0; }
      this.hooks.onHover(null, this.frame ? this.frame.tr : null);
      return;
    }
    this._emitHover(hv);
  }

  destroy() {
    this._ro ? this._ro.disconnect() : window.removeEventListener('resize', this._onResize);
    window.removeEventListener('scroll', this._onScroll, { capture: true });
    window.removeEventListener('pointermove', this._onWinMove);
    window.removeEventListener('pointerup', this._onWinUp);
    window.removeEventListener('pointercancel', this._onWinUp);
    this.main.removeEventListener('pointerdown', this._onDown);
    this.main.removeEventListener('wheel', this._onWheel);
    this.main.removeEventListener('dblclick', this._onDbl);
    this.main.removeEventListener('pointerleave', this._onLeave);
    this.main.removeEventListener('keydown', this._onKey);
    // 挂起的帧回调与限流定时器也不能留在销毁之后（会往已拆的画布上画）
    if (this._viewRaf) cancelAnimationFrame(this._viewRaf);
    if (this._hoverRaf) cancelAnimationFrame(this._hoverRaf);
    if (this._hoverTrail) clearTimeout(this._hoverTrail);
  }
}

// 视图端点界：与面板输入 / serialize 清洗（clampViewNums）同为 ±1e12。
// 越界窗口先整体平移回界内；平移不成立（跨度本身就超界）时改裁断，只缩不涨。
// 不夹的后果：锚点/等比例换算把端点推出界 → 「当场生效、刷新被 serialize 夹回」。
const VIEW_LIM = 1e12;
function clampWin([a, b]) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [a, b]; // 非有限交给 zoomSpan 的守卫
  let lo = a, hi = b;
  if (hi > VIEW_LIM) { lo -= hi - VIEW_LIM; hi = VIEW_LIM; }
  if (lo < -VIEW_LIM) { hi += -VIEW_LIM - lo; lo = -VIEW_LIM; }
  if (hi > VIEW_LIM) hi = VIEW_LIM;
  return [lo, hi];
}

// 以 center（世界坐标）为不动点，把区间 [a,b] 按比例 f 缩放。
// 纯函数：便于单元测试，也保证 x / y 两轴各自围绕自己的中心缩放。
export function zoomSpan(a, b, center, f) {
  const s = (b - a) * f;
  // center 非有限（如视口外的 NaN 逆投影）会把两端都写成 NaN，视图直接消失
  if (!Number.isFinite(center) || !Number.isFinite(s) || s <= 0) return [a, b];
  // 跨度越界只拒「越走越糟」的方向：面板允许 ±1e12 → 跨度可达 2e12；autoY 对
  // 微振幅函数合法产出 <1e-6 的跨度。若像旧版那样无条件拒绝「结果越界」，
  // 处于越界跨度时放大/缩小两个方向都被拒 → 该轴滚轮彻底死锁，只能双击重置
  if (s < 1e-6 && f < 1) return [a, b];
  if (s > 2e12 && f > 1) return [a, b]; // 与面板/存档 ±2e12 上限同界：旧 1e9 把合法超限窗反被拒缩
  return [center + (a - center) * f, center + (b - center) * f];
}
