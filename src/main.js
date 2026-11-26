// 应用装配：状态 → 编译 → 渲染 → 交互 → 动画 → 持久化
import './lib/bootstrap.js';
import {
  defaultState, applyPreset, saveLocal, loadLocal, mergeShareState, SINGLE_PLOT_KINDS,
  encodeShareUrl, decodeShareUrl, shareUrlWarning, uid, PRESETS, TAU, DEFAULT_VIEW2D, DEFAULT_VIEW3D, ROT_SPEED,
  clearViewBase, badShareMessage, defaultParamCfg, snapParamValue,
} from './app/state.js';
import { pickEmptyExamples } from './app/empty-examples.js';
import { compileAll, syncParams, autoFit, visibleParamNames, refineFitFromFrame, lastFrameFit, clearFrameFit, paramExprs } from './app/model.js';
import { runtime } from './lib/expr.js';
import { detectViews, decideSwitch, VIEW_LABEL } from './app/detect.js';
import { computeValues, setAnchor, clearAnchors } from './app/anim.js';
import { addScrubPhase, wrapProgress } from './app/scrub.js';
import { tokens, resolveTheme } from './render/theme.js';
import { PlotCanvas } from './app/canvas.js';
import { h, clear, toast, openModal, closeTopModal, anyModalOpen, confirmDialog, fmtVal, debounce, listen } from './ui/dom.js';
import { PlotsPanel } from './ui/plots.js';
import { buildKeypad } from './ui/keypad.js';
import { ParamPanel, wireViewPanel, syncViewInputs } from './ui/panels.js';
import { buildPresetGrid, ExportDialog, buildHelp } from './ui/dialogs.js';

const KINDS = [
  ['cartesian', '直角坐标'], ['polar', '极坐标'], ['parametric', '参数方程'], ['surface', '3D 曲面'],
];

// 3D 自动旋转角速度（rad/s）：播放与否都必须是同一个值，
// 否则「播放动画时曲面转得更快」这种纯视觉差异会让人误以为旋转速度受参数影响

// 空状态里的示例公式在 app/empty-examples.js：按坐标系给池子，
// 每次空状态出现时随机抽两条（固定的两条把入口锁死，用户永远只见到那两张图）

// 各坐标系的默认 t 范围（切类型时重置，避免上一个类型的 tMax 残留）
const T_DOMAIN_DEFAULT = { polar: [0, TAU], parametric: [0, TAU] };

class App {
  constructor() {
    // 持久化调度器需在其它组件可能调用 dirty() 之前就绪
    // 竞态设计：编辑落盘与分享写 hash 的先后必须可判定，用单一单调序号 _seq 给
    // 两类事件全序（Date.now() 同毫秒不可比，会误判）。只有 _editSeq > _shareSeq
    // （分享之后确实又编辑过）落盘才作废 hash；否则「点分享 → 分享前那次编辑的
    // 防抖落盘」会把刚写入的分享链接立刻清掉——那次落盘装的正是被分享的状态本身。
    this._seq = 0;
    this._editSeq = 0;
    this._shareSeq = 0;
    const flushSave = debounce(() => {
      // 暂存曲线连同其坐标系一并落盘（serialize 的 pk / pkKind 字段）
      if (!saveLocal(this.state, this._parkedPayload())) this._warnStorage();
      // 编辑已落盘 → 地址栏里的分享快照作废。不清的话 hash 优先级高于 localStorage,
      // 「分享 → 微调 → F5」会把用户分享之后的全部编辑静默回滚到分享时刻。
      if (location.hash && location.hash.startsWith('#s=') && this._editSeq > this._shareSeq) {
        try { history.replaceState(null, '', location.pathname + location.search); } catch { /* file:// 忽略 */ }
      }
    }, 500);
    // 「分享链接导入」的两种入口（启动时的 #s= 与运行中的 hashchange）共用同一套规矩：
    // 导入别人的内容 = 用别人的状态替换当前工作状态，但它不该把用户自己的本地草稿
    // 静默冲掉。以前两条路径的规矩不一样：hashchange 这条会立刻 _scheduleSave，
    // 用户的草稿被别人的内容覆盖且不可恢复；而「新标签页打开同一个链接」不覆盖
    // （启动路径不落盘，要等到 pagehide 才写）—— 同一份链接两种行为，用户无从预期。
    // 现在统一成一条：导入时本地已有草稿 → 保留草稿，导入内容只作临时画面；
    // 用户一旦真的编辑（_scheduleSave），整个工作状态才落盘（导入前的内容还在撤销栈里）。
    // 本地没有草稿时，导入内容就是新的工作状态，照常落盘（刷新后还在）。
    this._imported = false;   // 当前状态来自分享链接，且用户还没编辑过
    this._keepDraft = false;  // 导入时本地已有草稿 → 别拿导入内容覆盖它
    this._scheduleSave = () => {
      // 用户真的动了内容 → 导入的临时状态变成用户自己的工作状态，落盘照旧
      this._imported = false;
      this._keepDraft = false;
      this._editSeq = ++this._seq; this._touched = true; flushSave();
    };
    this._flushSave = flushSave; // destroy() 拆挂起的防抖落盘
    // 撤销/重做还原之后的落盘策略：导入会话里（状态来自分享链接、用户还没编辑过）
    // 不落盘 —— 「导入 → 撤销 → 重做」只是在别人的内容与用户自己的工作之间来回，
    // 不该把用户自己的本地草稿换成别人的内容。真正的编辑（_scheduleSave）会清掉
    // _imported 标记，之后的撤销/重做照常落盘。
    this._afterRestore = () => {
      if (this._imported) return;
      this._scheduleSave();
    };
    // 退出前把防抖窗口里未落盘的编辑同步补写一次：
    // 「改完最后一个字符 0.5 秒内就关标签页」不该让那次修改静默丢失
    this._onPageHide = () => {
      // 导入的分享内容还没被用户编辑过，且本地已有草稿 → 不覆盖那份草稿
      // （否则「打开链接 → 关标签页」就把用户自己的东西悄悄换掉了）
      if (this._imported && this._keepDraft) return;
      if (!saveLocal(this.state, this._parkedPayload())) this._warnStorage();
    };
    window.addEventListener('pagehide', this._onPageHide);
    // 地址栏 #s= 不只服务于启动那一刻：用户手动粘贴/点进他人分享链接只触发
    // hashchange，构造器早已跑完——不接这个事件，URL 显示「分享状态」、画面还是
    // 旧状态，静默脱节（F5 才生效的差别用户无从预期）。还原管道对齐 applyPreset。
    this._onHash = () => {
      if (this._inExport) return; // 导出加锁期间拒绝改状态；导出结束后再改一次 hash 即可
      const sh = decodeShareUrl();
      if (!sh) { // 空 hash：什么都不做；但坏 #s= 载荷必须说一声（与启动路径同语义）
        const bad = badShareMessage();
        if (bad) toast(bad, 'error');
        return;
      }
      // 导入会整块换掉 state：撤销栈里必须留着「导入前的那份」，
      // 否则用户按 Ctrl+Z 会跳过自己导入前的工作（退到更早的一步，且回不来）。
      // 两步记账：合并前先落账（去抖窗口里的改动别被这次导入吞掉）并拍快照，
      // 合并后再把基线换成导入后的状态。
      // 落账之前先把挂着的编辑与落盘结算掉（见 _settlePendingEdits）：
      // 顺序反了，用户的本地草稿会被导入内容顶掉。
      this._settlePendingEdits();
      this._history?.flush();
      const beforeImport = this._history?.snapshot();
      mergeShareState(this.state, sh); // 子对象原地合并：面板绑定时捕获的是引用（见 state.js）
      // 导入的规矩与启动路径一致（见构造器里的说明）：本地已有草稿就别覆盖它，
      // 导入内容先只作临时画面；用户真编辑了（_scheduleSave）才整体落盘。
      this._imported = true;
      this._keepDraft = !!loadLocal();
      this._kindPinned = false; // 别人的内容带着别人的坐标系，本会话的「手动选」失效
      this.recomputeTheme();
      this.pause();
      this.recompile(true, false, { skipResults: true });
      this._paramToastAt?.clear(); // 整状态换置视同结构变化：不许让 10s 节流表吞掉新公式的参数提示
      this.plots.structuralChange();
      this.syncKindUI();
      syncViewInputs(this);
      this.updateTimelineUI();
      this.canvas.clearTrail();
      // 导入记一步：导入前的工作留在撤销栈里（Ctrl+Z 能退回自己的内容）
      this._history?.afterImport(beforeImport);
      // 这里不落盘：导入的内容不该把用户自己的本地草稿顶掉（见构造器里的说明）
      // 与构造器同理：hash 只作用于这一次还原，摘掉它，后续编辑不再被旧快照压回
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* file:// 忽略 */ }
      toast('已从分享链接还原', 'ok');
    };
    window.addEventListener('hashchange', this._onHash);
    // 结算「用户还没落账的编辑」：把挂起的公式重编译与挂起的落盘都立即结清。
    //
    // 为什么要有这个口：分享链接导入（hashchange）会整块换掉 state。
    // 若此时还有一笔公式编辑挂在 260ms 的防抖窗口里，它的回调会在导入
    // **之后**才跑：先抹掉导入带进来的 viewBase，再走一次「非初始」重编译，
    // 那一步会安排落盘 —— 于是导入内容被写进 localStorage，顶掉用户自己的
    // 草稿（_imported / _keepDraft 两道「别覆盖草稿」的护栏也被它清掉）。
    // 兄弟路径（载入预设、历史还原）都先取消挂起的重编译，只有这条漏了，
    // 结果是用户「打了一半字 → 粘贴别人链接」就丢掉自己的草稿。
    //
    // 为什么是 flush 而不是 cancel：cancel 会把用户刚敲的那一下编辑整个丢掉
    // —— 它还没编译进 state，既不在撤销栈里，也没落盘。flush 则先把它编译进
    // state（撤销栈随后就能收下它，Ctrl+Z 能退回自己的内容），紧接着把挂起的
    // 落盘也 flush 掉：此刻 state 里是用户自己的内容，落盘的正是它。
    // 于是导入内容仍然只是「临时画面」（导入路径自己不落盘），
    // 而用户自己的草稿与编辑都留在原处。
    this._settlePendingEdits = () => {
      this.onFormulaInput?.flush?.();
      this._flushSave?.flush?.();
    };
    // 分享链接与本地存档是用户明确保存的状态：即便公式全被清空，
    // 也应原样还原（显示空状态引导），而不是重新塞回示例预设。
    // 只有全新启动（无任何存档）才用「阻尼振荡」作为第一个例子。
    const shared = decodeShareUrl();
    // 「有 #s= 但解码失败」与「压根没有 hash」必须可区分：前者是用户明确点开
    // 的分享链接，静默回落到本地草稿等于拿旧内容冒充链接内容
    this._badShare = !shared && /^#s=/.test(location.hash || '');
    // 本地草稿本身就是「改过但没分享的内容」：开机即视为已编辑，预设/清空前的
    // confirm 守卫从第一次点击起生效（分享链接打开的不是草稿，不算）
    // 草稿总是读出来：即使是分享链接打开的，也要留住它 ——
    // 一是导入不许覆盖它（见构造器里的说明），二是把它放进撤销栈，
    // 用户 Ctrl+Z 就能回到自己的工作，不必删掉地址栏 hash 重开一次
    const localDraft = loadLocal();
    const draft = shared ? null : localDraft;
    this._touched = !!draft;
    this.state = shared || draft || applyPreset(defaultState(), PRESETS.find((p) => p.id === 'damped'));
    // 启动时就是从分享链接进来的：与 hashchange 同一套规矩 —— 本地已有草稿就
    // 别拿导入内容覆盖它（草稿留在 localStorage 里，用户一编辑就整体落盘）
    if (shared) {
      this._imported = true;
      this._keepDraft = !!localDraft;
    }
    // 存档里暂存的曲线（切参数方程/曲面时收起的）留在 state.parkedPlots：
    // 它与 parkedKind 一起构成「暂存曲线的坐标系」这一对信息，
    // syncParams 要靠它按原坐标系重新解析（用当前坐标系解析会得到不同的参数集）
    if (shared) {
      // hash 的优先级只应作用于「打开链接的那一次」：不清掉的话，用户之后的
      // 编辑都写进 localStorage，但每次 F5 都被旧 hash 快照覆盖，新改动永远
      // 「丢失」。分享内容链接发出时已复制完毕，这里把它从地址栏摘除。
      try { history.replaceState(null, '', location.pathname + location.search); } catch { /* file:// 等环境允许忽略 */ }
    }
    // 分享还原提示只能在构造器判定：hash 上一步已从地址栏摘除，boot 时再读永远为空
    this._fromShare = !!shared;
    this.values = {};
    this.compiled = [];
    // 播放循环里 autoFit 的输入指纹缓存（见 _autoFitKey）
    this._fitKey = null;
    this._fitComp = null;
    // 渲染网格的定界「地板」：autoFit 取并集用（窄峰只有渲染网格看得见，
    // 先验采样会漏掉 → 每帧被裁一次再撑开一次。见 rerender 里的说明）
    this._fitFloor = null;
    // 播放中快进/快退的相位偏移（进度单位，0~1）：见 scrub()
    this._scrubPhase = 0;
    this.tok = tokens('light');

    // ---- 画布 ----
    this.canvas = new PlotCanvas(document.getElementById('plot-wrap'), {
      getState: () => this.state,
      getCompiled: () => this.compiled,
      getValues: () => this.values,
      getTokens: () => this.tok,
      onViewChange: (moved) => this.onViewChange(moved),
      onResize: () => this.rerender(),
      onHover: (hv, tr) => this.showTooltip(hv, tr),
      onResetView: () => this.resetView(),
    });

    // ---- 面板 ----
    this.plots = new PlotsPanel(this, document.getElementById('plot-list'));
    this.params = new ParamPanel(this, document.getElementById('param-list'));
    this._offKeypad = buildKeypad(document.getElementById('keypad'), this.plots);
    // 视图/样式/动画控件的监听由装配函数交回拆卸函数：destroy() 时拆掉（§135）
    this._offView = wireViewPanel(this);
    // 撤销栈建好了（wireViewPanel → wireHistory）：把本地草稿压进去 ——
    // 分享链接打开时画面已经是别人的内容，但用户自己的工作还在本地，
    // Ctrl+Z 一下就回到它（否则只能删掉 hash 重开一次才能看见）
    if (shared && localDraft) this._history?.pushPreviousState(localDraft);

    // ---- 弹层 ----
    // 预设卡片的监听：App 销毁后不许再「载入预设」（§135）
    this._offPresets = buildPresetGrid(this, document.getElementById('preset-grid'));
    buildHelp(document.getElementById('help-body'));
    this.exportDlg = new ExportDialog(
      this, document.querySelector('#modal-export .export-tabs'),
      document.getElementById('export-body'), document.getElementById('btn-do-export'),
      document.querySelector('#modal-export .export-progress'),
    );

    // App 自己挂在静态界面元素上的监听（类型标签 / 顶栏按钮 / 侧栏页签 /
    // 播放控件 / 增删曲线 / 空状态入口）：destroy() 时一并拆掉（§135）。
    // 之前这些监听没人管：App 销毁后点「导出」照样弹出弹层、点「全部复位」
    // 照样改 state —— 一个「死掉的应用」还能改用户的存档。
    this._offs = [];
    this.buildKindTabs();
    this.bindTopbar();
    this.bindSidebarTabs();
    this.bindAnim();
    this.bindKeyboard();
    this.bindAddPlot();
    this.bindEmptyState();

    // 无 auto 档（不跟随系统），首次 recomputeTheme 不再依赖 MediaQueryList
    this.recomputeTheme();

    // autoKind：改公式时按新公式重判视图（当前视图画不出来就换一个）
    this.onFormulaInput = debounce(() => {
      clearViewBase(this.state);
      this.recompile(false, false, { autoKind: true });
    }, 260);
    // 首次渲染：编译 + 把面板控件同步成当前状态（范围输入框、样式开关等）
    this.refreshAll();

    this._raf = requestAnimationFrame((t) => this.loop(t));
  }

  // ---------- 主题 ----------
  // 主题按钮的两个档位图标：内联 SVG（§151）。Unicode 字形 ☾（月牙）在
  // 13px 下只有 ~7% 着墨、笔画随系统字体漂移，深色底上几乎看不见；
  // SVG 笔画粗细可控、三平台渲染一致。填色 currentColor 跟随按钮配色。
  _themeIcon(mode) {
    const paths = {
      light: '<circle cx="12" cy="12" r="4.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>',
      dark: '<path d="M19.5 13.5A8 8 0 0 1 10.5 4.5 8 8 0 1 0 19.5 13.5Z" fill="currentColor" stroke="none"/>',
    };
    return `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[mode] || paths.dark}</svg>`;
  }

  recomputeTheme() {
    const mode = resolveTheme(this.state.theme);
    const dark = mode === 'dark';
    document.documentElement.setAttribute('data-theme', mode);
    this.tok = tokens(mode);
    this.plots.updateSwatches();
    const themeBtn = document.getElementById('btn-theme');
    themeBtn.innerHTML = this._themeIcon(mode);
    // 图标字符对屏幕阅读器没有信息量，把当前档位写进无障碍名（浅色 ⇄ 深色）
    const thName = dark ? '深色' : '浅色';
    themeBtn.setAttribute('aria-label', `主题：${thName}，点击切换`);
    themeBtn.title = `主题：${thName}（T）`;
    // 残影层浮在主画布之上：换主题不清它，旧配色的静止拖影会永久挂在错色画面上
    this.canvas?.clearTrail();
  }

  // 配额满/隐私模式下 localStorage 静默失败 = 关标签页全丢且用户无从得知
  // （README 承诺「本地草稿自动保存」）。一次会话只提示一次，error 级较长停留
  _warnStorage() {
    if (this._storageWarned) return;
    this._storageWarned = true;
    toast('本地存储不可用或已满，改动不会被保存，请用「分享」备份', 'error');
  }

  // ---------- 编译 / 渲染 ----------
  // opts.skipResults：紧随其后的 plots.structuralChange() 会用最新 compiled 兜底刷新
  // 预览，这里再刷一遍就是双倍工作；opts.skipFit：调用方稍后会重置视图再 autoFit
  // （切换类型/加载示例），对旧视图的这次适配注定被覆盖，纯属无用功
  recompile(initial = false, pruneParams = false, opts = {}) {
    const before = new Set(Object.keys(this.state.paramCfg));
    this.compiled = compileAll(this.state);
    // 视图判定：这条公式画得出哪几种坐标系（顶栏的选择器与自动切换都用它）
    this._detect = detectViews(this.state);
    // 返回「文档里出现过的参数名」（含隐藏/暂存曲线的参数：它们要留档，
    // 切回来时滑块值不能丢）；面板标注「未使用」与播放选参数用的是
    // 「当前画面上看得见的曲线用到的参数」（visibleParams），两者不是一回事
    const used = syncParams(this.state, pruneParams, this.compiled);
    // 结构变化会按设计清掉孤立参数：重置节流表，新公式里重新出现的参数名才能再提示一次
    if (pruneParams) this._paramToastAt?.clear();
    this.values = computeValues(this.state, this.state.anim.progress);
    // 公式重编译了 → 上一帧渲染网格的定界属于别的曲线，作废（地板不能跨公式用）
    this._fitFloor = null;
    clearFrameFit();
    // 自动适配：autoY 打开时始终按当前公式重算 y 范围，
    // 否则改完公式曲线可能落在可视区之外（打字过程中公式暂时无效时不会改动）
    if (this.state.view2d.autoY && !opts.skipFit) autoFit(this.state, this.compiled, this.values);
    if (!opts.skipResults) this.plots.refreshResults(this.compiled);
    this.params.sync(this.visibleParams());
    this.params.refresh();
    this.updateErrorStrip();
    // 顶栏的视图选择器跟着公式走；
    // 自动换一个画得出来的视图只发生在「用户改公式」这条路径上
    // （增删曲线、载入预设、撤销重做都不该把用户的视图抢走）
    this.renderKindTabs();
    // switched=true 时 autoPickView 内部已经走了一次 setKind → recompile：
    // this.compiled / params 面板 / _detect 都已是新坐标系的口径，下面后半段
    // 的 clearTrail / rerender 对新状态重跑一遍是幂等的；参数 toast 一段必须
    // 跳过（旧名单对新状态会报「48 上限」假警报）。
    const switched = opts.autoKind ? this.autoPickView() : false;
    // 公式变了（或结构变化）：轨迹残影层必须清掉，否则播放中改公式时
    // 旧曲线的残影会一直叠在新曲线下面
    this.canvas.clearTrail();
    this.rerender();
    if (!initial) {
      // 公式文本的每次修改最终都会走到这里（onFormulaInput 已 debounce）：
      // 必须落盘，否则「只打字、不碰任何控件」的用户刷新页面后公式回滚
      this._scheduleSave();
    }
    if (!initial && !switched) {
      // switched：刚自动换过视图 —— 换视图的那次重编译（setKind 内部）已经
      // 按新坐标系的参数重新报过提示了。这边再报一次是拿旧坐标系的参数名单
      // 去比新状态：会报出「参数数量已达 48 上限」这种假警报
      // （换视图时旧参数被剪掉，名单与 paramCfg 已经对不上了）。
      const added = Object.keys(this.state.paramCfg).filter((n) => !before.has(n));
      // 逐名 10 秒节流：打字时同一个参数名反复出现/消失，不该每次都弹全宽提示
      const now = Date.now();
      this._paramToastAt ??= new Map();
      const fresh = added.filter((n) => now - (this._paramToastAt.get(n) ?? -1e12) > 10000);
      for (const n of fresh) this._paramToastAt.set(n, now);
      if (fresh.length) toast(`识别到新参数：${fresh.join('、')}（可在「参数」页调整）`, 'ok');
      // 参数建档被 48 上限挡住：这些名字参与编译却没有滑块可调，明说而非静默
      const capped = used.filter((n) => !this.state.paramCfg[n]);
      // 同样 10 秒节流（键 'cap'）：超限后每次击键都会重进这个分支，不该每次都弹全宽红条
      // 哨兵键带 \u0000 前缀：'cap' 本身是合法参数名，裸用会与新参数提示互相压制
      if (capped.length && now - (this._paramToastAt.get('\u0000cap') ?? -1e12) > 10000) {
        this._paramToastAt.set('\u0000cap', now);
        toast(`参数数量已达 48 上限：${capped.join('、')} 不可调节，请精简参数名`, 'error');
      }
    }
    // autoY 关闭时窗口是用户自己的：新公式若明显超出窗口，画面上是一条
    // 贴边的密实色块（或整个落在画面外），用户不知道是「公式写坏了」还是
    // 「窗口没跟上」。autoY 开着时窗口会跟着走，不需要这句话。
    // 只在公式变化这条低频路径上检测，节流同上（打字过程反复触发不该连弹）。
    this._warnOutOfWindow();
  }

  // 「曲线在窗口外」的一次性提醒（autoY 关闭 + recompile 路径专用）。
  // 判据用 201 点采样（N=200；比 autoFit 的 401 点疏一倍——提醒不需要
  // 那么准，省一半求值）：可见曲线的有限样本里，
  // 有意义的比例落在 y 窗口外（且不在窗口同一侧的无穷方向上——
  // 那是 tan 这类渐近线，窗口本来就装不下，说了也白说）。
  _warnOutOfWindow() {
    const st = this.state;
    // 只管直角坐标：极坐标/参数方程的 x/y 窗口都是 autoFit 的输出，
    // autoY 关不掉它们（model.js 的 yAdjustable 语义），不存在这个状态
    if (st.kind !== 'cartesian' || st.view2d.autoY) return;
    const now = Date.now();
    this._oowToastAt ??= 0;
    if (now - this._oowToastAt < 10000) return;
    const v2 = st.view2d;
    const span = Math.max(v2.yMax - v2.yMin, 1e-12);
    const N = 200;
    let total = 0, outside = 0;
    let sawAbove = false, sawBelow = false;
    const rt = runtime();
    const scope = { ...this.values };
    for (const c of this.compiled) {
      if (!c.ok || !c.plot.visible) continue;
      const fn = c.results[0].fn;
      for (let i = 0; i <= N; i++) {
        scope.x = v2.xMin + (v2.xMax - v2.xMin) * (i / N);
        let y;
        try { y = fn(scope, rt); } catch { continue; }
        if (typeof y !== 'number' || !Number.isFinite(y)) continue;
        total++;
        if (y > v2.yMax + span * 0.15) { outside++; sawAbove = true; }
        else if (y < v2.yMin - span * 0.15) { outside++; sawBelow = true; }
      }
    }
    // 至少一半的有限样本在窗口外才说：轻微出界（渲染网格 refine 修不了、
    // 用户拖两下就能对上）不值得打扰；两侧都有出界 = 典型的「窗口太小」，
    // 一侧出界也提醒（曲线一头扎出画面同样是「没跟上」的样子）
    if (total < 40 || outside < total * 0.5) return;
    this._oowToastAt = now;
    toast(sawAbove && sawBelow
      ? '曲线明显超出当前 y 范围：「自动适配 y」已关闭（拖过画布或改过范围会关掉它），可勾回「图形」页的该开关或点「自动适配」'
      : '曲线有一大段落在当前 y 范围之外：「自动适配 y」已关闭，可勾回「图形」页的该开关或点「自动适配」',
      'info', 'oow');
  }

  // 公式改了以后自动挑一个画得出来的视图：
  //   · 当前视图根本画不出这条公式 → 必须换（不然用户盯着一条空画面）
  //   · 当前视图还画得出来，但把公式的自变量降级成了参数 → 也换
  //     （「x·y」在直角坐标下 y 只是根滑块，而在曲面下 x、y 都是自变量）
  // 用户手动选过的视图（this._kindPinned）在「还能画」时不被抢：
  // 只有当前视图彻底画不出来时才换 —— 那不是抢，是救。
  autoPickView() {
    const det = this._detect;
    if (!det || det.empty) return false;
    const dec = decideSwitch(this.state, det);
    if (dec.action !== 'switch') return false;
    if (!dec.force && this._kindPinned) return false;
    const to = dec.det.recommended;
    if (!to || to === this.state.kind) return false;
    // 强制换（当前视图画不出来）→ 用户此前的选择作废
    if (dec.force) this._kindPinned = false;
    this._kindReason = dec.det.reason;
    this.setKind(to);
    return true;
  }

  // 把某个参数动画的时间原点移到当前进度（手动改值时调用）：
  // 动画波形在此处正好取到该值，曲线不会跳变
  reanchorParam(name) {
    const cfg = this.state.paramCfg[name];
    if (!cfg) return;
    setAnchor(cfg, this.state.anim.progress);
  }

  // 当前画面（看得见的曲线）真正用到的参数名集合。
  // 隐藏的曲线、暂存的曲线都不算：它们的参数照样留在 paramCfg 里
  // （切回来时滑块值不丢），但动画不能作用在看不见的东西上。
  visibleParams() {
    return visibleParamNames(this.compiled);
  }

  valuesChanged() {
    this.values = computeValues(this.state, this.state.anim.progress);
    if (this.state.view2d.autoY && !this.state.anim.playing) autoFit(this.state, this.compiled, this.values, this._fitFloor);
    // autoFit 若改动窗口，rerender 的 viewSig 指纹已负责同步范围输入框；
    // 这里再无条件扫一遍面板纯属重复（方向键/autoY 拖动高频路径）
    this.rerender();
    // 可见性是「哪些参数影响当前画面」的输入：隐藏/显示一条曲线后，
    // 参数面板的「未用」标记必须跟上（隐藏曲线的参数不再影响画面）。
    // sync() 在「参数集合与在用集合都没变」时只做一次 refresh，不会重建滑块，
    // 所以拖滑块的高频路径不受影响
    this.params?.sync(this.visibleParams());
    // 读数收口：时间轴/吸附/方向键之外，勾动画、改相位、换缓动、改循环都经过
    // 这里。漏刷会让暂停态的 p-val/滑块停在过期数字上永不自愈；refresh 是
    // 「文本没变不写 DOM」的廉价实现，高频路径无感
    this.params?.refresh();
    this._scheduleSave();
  }

  rerender() {
    this.updateEmptyState();
    this.canvas.render(this.state.anim.playing);
    // 渲染网格上的窗口修正（§139 缺陷 E）：autoFit 的 401 点先验采样会把
    // σ ≲ 采样步长的窄峰整个漏掉（峰顶落在两个样点之间），而渲染器画了
    // 出来 → 峰顶被 clip 裁平。renderScene 返回的采样点与渲染窗口无关
    // （采样域是用户请求的 x 范围），用它按同一套 fitRange 重定界：
    //   ① 真被裁的窄峰 → 窗口撑开，重画一次（采样点不变 → 第二次必然收敛）；
    //   ② 窗口已经够大 → 不改任何值、不多画一帧（1% 门槛滤掉两套网格的
    //      浮点级出入）。
    // autoY 关闭 / 3D 曲面 / 没画出来时什么都不做。
    if (this.state.view2d.autoY && this.state.kind !== 'surface'
        && refineFitFromFrame(this.state, this.canvas.frame)) {
      this.canvas.render(this.state.anim.playing);
    }
    // 渲染网格的定界记成「地板」，交给下一帧的 autoFit 取并集：
    // 只用 401 点先验定界的话，autoFit 每帧都会把这里撑开的窗口缩回去，
    // 窄峰被裁一次、再被撑开一次（每帧多画一帧，窗口值在两个值之间来回抖）。
    // 公式换了 / 坐标系换了 → 上一帧的定界作废（地板是别的曲线的）。
    if (this.state.view2d.autoY && this.state.kind !== 'surface') {
      this._fitFloor = lastFrameFit();   // refine 刚算出来的（不用再算一遍：定界要排序上千个样点）
    }
    // frame 更新完再刷一次读屏描述：updateEmptyState 在 render 之前跑，
    // 读到的是上一帧的 barren —— 首次输入 1/0 这类「合法但全 NaN」的公式时，
    // 状态栏会落后一拍，直到下一次重渲染才改口
    this.updateEmptyState();
    // 自动适配（改公式 / 播放中）也会改动可视范围，面板要跟着走
    const sig = this.viewSig();
    if (sig !== this._viewSig) {
      this._viewSig = sig;
      syncViewInputs(this);
    }
    this.updateEqHint();
  }

  // 等比例轴会撑大可视窗口（输入框里保留的是用户请求的范围），
  // 把画面上「实际显示」的范围提示出来，避免面板与画面看起来对不上
  updateEqHint() {
    const el = document.getElementById('view-eq-hint');
    if (!el) return;
    const st = this.state;
    const fr = this.canvas && this.canvas.frame;
    let txt = '';
    if (st.style.equalAspect && st.kind !== 'surface' && fr && fr.view) {
      const v = fr.view, s = st.view2d;
      const diff = Math.abs(v.xMin - s.xMin) > 1e-9 || Math.abs(v.xMax - s.xMax) > 1e-9
        || Math.abs(v.yMin - s.yMin) > 1e-9 || Math.abs(v.yMax - s.yMax) > 1e-9;
      if (diff) {
        txt = `等比例轴：画面实际显示 x ${fmtVal(v.xMin, 4)} ~ ${fmtVal(v.xMax, 4)}，`
          + `y ${fmtVal(v.yMin, 4)} ~ ${fmtVal(v.yMax, 4)}（上面的输入框是你请求的范围）`;
      }
    }
    if (el.textContent !== txt) el.textContent = txt;
    el.hidden = !txt;
  }

  // 「图形」页里那些会显示出来的视图数值的指纹（变了才需要刷新面板）。
  // autoY 必须进指纹：它有自己的界面开关（#v-autoy），拖画布/缩放/手改范围
  // 会把它静默关掉 —— 不进指纹的话，关掉之后勾选框永远停在「勾着」，
  // 用户看到的设置与实际行为分家（这正是这条开关要消灭的事）。
  viewSig() {
    const v = this.state.view2d, v3 = this.state.view3d;
    return [v.xMin, v.xMax, v.yMin, v.yMax, v.tMin, v.tMax, v.autoY,
      v3.xMin, v3.xMax, v3.yMin, v3.yMax, v3.zMin, v3.zMax, v3.res, v3.zRatio].join('|');
  }

  refreshAll() {
    this.recomputeTheme();
    this.recompile(true);
    syncViewInputs(this);
    syncDomainVisibility(this);
    this.updateTimelineUI();
  }

  structuralChange(pruneParams = true) {
    // 结构变化要让挂起的公式重编译作废（见 _cancelPendingFormula 的说明）
    this._cancelPendingFormula();
    // 曲线删除/清空是结构变化：默认顺带清理不再出现的参数。
    // 「添加曲线」传 false——新增空行必然短暂解析失败，此时剪参数会把
    // 别的曲线正在用的滑块连配置一起删掉（值也丢）
    this.recompile(false, pruneParams, { skipResults: true });
    this.plots.structuralChange();
    this._scheduleSave();
  }

  // 结构变化（增删曲线、清空全部、载入空状态示例）要让挂起的公式重编译作废：
  //
  // 那个回调（clearViewBase + recompile(autoKind)）带的是「用户改公式」的语义 ——
  // autoKind 会按新公式重判视图。而结构变化不该把用户的视图抢走
  // （main.js 里 recompile 的注释就是这么写的：「增删曲线、载入预设、
  // 撤销重做都不该把用户的视图抢走」）。
  //
  // 以前只有载入预设与撤销还原两条路径会取消它，添加曲线 / 清空 / 示例都没有 ——
  // 于是用户在 260ms 防抖窗口里打完字就点「添加曲线」，排队的回调随后落地：
  // 自动跳到别的坐标系，并把用户刚加的那条曲线暂存起来（提示「已暂存 1 条曲线」），
  // 与用户做的事毫无关系。
  //
  // 取消是安全的：公式文本是「立即」写进 state 的（plots.js 的 writeBox），
  // 结构变化自己的重编译会把这份文本一并编译进去。
  _cancelPendingFormula() {
    this.onFormulaInput?.cancel?.();
  }

  updateErrorStrip() {
    const strip = document.getElementById('error-strip');
    const errs = [];
    for (const c of this.compiled) {
      if (c.ok) continue;
      const msg = c.error?.msg || c.results.find((x) => x && x.error)?.error?.msg;
      if (msg) errs.push(msg);
    }
    if (errs.length) {
      // 只显第一条会让用户改完一条又「冒出」下一条，误以为没改对；报总数
      const msg = '⚠ ' + errs[0] + (errs.length > 1 ? `（另有 ${errs.length - 1} 条公式也有错误）` : '');
      strip.hidden = false;
      if (strip.textContent !== msg) strip.textContent = msg; // 文本没变不重排
    } else strip.hidden = true;
  }

  // 空状态：没有可绘制曲线时给出引导；并同步一条读屏用的文字描述
  updateEmptyState() {
    const el = document.getElementById('empty-state');
    const status = document.getElementById('plot-status');
    let count = 0;
    for (const c of this.compiled) if (c.ok && c.plot.visible) count++;
    const has = count > 0;
    // 「还没有可绘制的公式」只在真的没输入任何文本时出现：
    // 已输入但全部编译失败时它谎报「输入公式」，错误条才是正确的指路人
    const anyText = this.state.plots.some((p) => (p.text || '').trim() || (p.text2 || '').trim());
    const hide = has || anyText;
    if (el && el.hidden !== hide) {
      el.hidden = hide;
      // 空状态刚出现 → 换一组随机示例：
      // 固定的两条把入口锁死在这两条曲线上，每次进来都是同一张图
      if (!hide) { this.rollEmptyExamples(); this.syncEmptyExamples(); }
    }
    if (status) {
      let txt;
      if (!has) {
        // 「输入了但都被隐藏」≠「没输入」：读屏用户据此决定的下一步完全不同
        if (anyText && this.state.plots.every((p) => !p.visible)) {
          txt = '所有曲线已被隐藏：点曲线行右侧的眼睛图标重新显示。';
        } else if (anyText) {
          // 「输入了但一条都画不出来」也不是「没输入」：多半是公式本身有错。
          // 原来一律说「请在左侧输入一个公式」——对着已经输入了公式的用户喊，
          // 读屏用户更无从知道错在哪（错误条是可见的，读屏不一定念到）。
          const firstErr = this.compiled.find((c) => !c.ok);
          const msg = firstErr?.error?.msg
            || firstErr?.results?.find((x) => x && x.error)?.error?.msg;
          txt = msg
            ? `已输入的公式无法绘制：${msg}`
            : '已输入的公式暂时画不出来：请检查左侧的公式。';
        } else {
          txt = '绘图区为空：请在左侧输入一个公式。';
        }
      } else {
        const kindName = { cartesian: '直角坐标曲线', polar: '极坐标曲线', parametric: '参数曲线', surface: '3D 曲面' }[this.state.kind] || '图形';
        const names = [];
        for (const c of this.compiled) {
          if (c.ok && c.plot.visible) {
            // 参数方程是「一个框两式」（第一行 x(t)、第二行 y(t)）：
            // 只念 plot.text 会把 y 式整个漏掉（图例与悬停读数都用 paramExprs
            // 的两式口径，读屏必须同一口径），其余坐标系 text 里的换行只是排版
            const [ex, ey] = paramExprs(c.plot);
            const label = this.state.kind === 'parametric' && ey
              ? `${ex}, ${ey}`
              : (ex || ey || '');
            if (label.trim()) names.push(label);
          }
          if (names.length >= 6) break;
        }
        // 曲线行都在、画面上却一个点都没画上去（1/0、√(-1) 这类：解析合法、
        // 每个采样点都是 NaN/∞）。与画布上的提示（renderScene 的 barren 分支，
        // 3D 曲面是 render3d 的 empty → scene 里的 barren 位）同一句话：
        // 可见用户与读屏用户听到的是同一件事。
        const fr = this.canvas && this.canvas.frame;
        if (fr && fr.barren) {
          txt = this.state.kind === 'surface'
            ? '当前区域内没有有效数值：曲面在采样域内的取值是 NaN 或无穷大，请换一个式子或调整曲面范围。'
            : `已输入的公式画不出点：在当前区域内取值是 NaN 或无穷大（如 1/0、√(-1)），请换一个式子或调整区域。`;
        } else {
          txt = `当前显示 ${count} 条${kindName}：${names.join('；')}`;
        }
      }
      // 内容不变时不写 DOM：避免动画每帧刷新读屏区域
      if (status.textContent !== txt) status.textContent = txt;
    }
    return has;
  }

  // 空状态里的快捷入口
  bindEmptyState() {
    const box = document.getElementById('empty-state');
    if (!box) return;
    this._esPicks ??= new Map();   // kind → 当前展示的两条示例
    this.onEl(box, 'click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.es === 'presets') { this.showPresetsTab(); return; }
      const slot = btn.dataset.esSlot;
      if (slot === undefined) return;
      const ex = this._esPicks.get(this.state.kind)?.[Number(slot)];
      if (!ex) return;
      const st = this.state;
      if (!st.plots.length) st.plots = [{ id: uid(), text: '', text2: '', visible: true }];
      st.plots[0].text = ex.texts[0] || '';
      st.plots[0].text2 = ex.texts[1] || '';
      this.applyExampleParams(ex);
      this._cancelPendingFormula(); // 示例替换了公式：挂起的公式重编译作废（见 _cancelPendingFormula）
      clearViewBase(st); // 示例换了公式：预设自带的窗口不再适用（见 viewBase 注释）
      this.recompile(false, true, { skipResults: true, skipFit: true }); // 示例替换了公式：顺带清理旧参数（视图马上整体重置重适配）
      this.plots.structuralChange();
      // 示例的数据尺度与空状态默认视图可能差几个数量级：自动适配一次，保证一秒内看到图形
      if (st.view2d.autoY || st.kind !== 'cartesian') {
        // DEFAULT_VIEW2D 里带 autoY: true，整份覆盖会把用户手动关掉的「自动适配 y」
        // 悄悄打开（该开关进存档/分享链接，属于用户没要求过的状态改动）
        const keepAutoY = st.view2d.autoY;
        Object.assign(st.view2d, DEFAULT_VIEW2D, { autoY: keepAutoY });
        autoFit(st, this.compiled, this.values);
        this.rerender();
      }
      this._scheduleSave();
      const ta = this.plots.root.querySelector('.plot-item .f-input');
      if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
    });
    this.syncEmptyExamples();
  }

  // 按当前坐标系更新空状态里的示例按钮文案
  syncEmptyExamples() {
    const kind = this.state.kind;
    const picks = this._esPicks?.get(kind) || this.rollEmptyExamples(kind);
    document.querySelectorAll('#empty-state [data-es-slot]').forEach((btn) => {
      const i = Number(btn.dataset.esSlot);
      const ex = picks[i];
      btn.textContent = ex ? `示例：${ex.label}` : '示例';
      btn.title = ex ? ex.texts.join('，') : '';
      btn.hidden = !ex;
    });
  }

  // 随机抽一组示例（避开当前展示的那两条，保证「换个花样」而不是反复同一对）
  rollEmptyExamples(kind = this.state.kind) {
    this._esPicks ??= new Map();
    const prev = this._esPicks.get(kind) || [];
    const picks = pickEmptyExamples(kind, 2, prev);
    this._esPicks.set(kind, picks);
    return picks;
  }

  // 点示例时把这条示例的参数初值写进参数表：
  // 按钮文案说的是「三瓣玫瑰」，参数表里的 k 却还是 1，画出来就是五瓣 ——
  // 文案与画面对不上。滑块区间也要容得下这个初值（默认区间 ±5，
  // 初值在外面就把区间撑开，而不是把初值夹回区间里改掉含义）。
  applyExampleParams(ex) {
    const params = ex?.params;
    if (!params) return;
    const cfg = this.state.paramCfg;
    for (const [name, v] of Object.entries(params)) {
      if (!Number.isFinite(v)) continue;
      if (!Object.prototype.hasOwnProperty.call(cfg, name)) {
        cfg[name] = { ...defaultParamCfg() };
      }
      const c = cfg[name];
      if (v < c.min) c.min = v;
      if (v > c.max) c.max = v;
      c.v = snapParamValue(c, v);
    }
  }

  // ---------- 画布回调 ----------
  onViewChange(moved) {
    if (moved) { this.state.view2d.autoY = false; this.canvas.clearTrail(); }
    this.rerender();
    this._scheduleSave();
    syncViewInputs(this);
  }
  onViewEdit() {
    this.state.view2d.autoY = false;
    this.canvas.clearTrail();
    this.rerender();
  }
  // t 起点/终点的改动：t 是「采样域」（极坐标/参数方程里曲线按 t 采样），
  // 不是显示窗口。改它不等于「用户接管了窗口」——不能顺手关掉自动适配 y：
  // 那是一个用户没要求过的设置改动，还会进存档与分享链接。
  // 正确做法：autoY 保持原样，按新的采样域把窗口重新适配一遍
  // （极坐标/参数方程下曲线挪了位，窗口要跟着走）。
  onDomainEdit() {
    this.canvas.clearTrail();
    // 地板与播放循环同口径（窄峰不回缩）
    if (this.state.view2d.autoY) autoFit(this.state, this.compiled, this.values, this._fitFloor);
    this.rerender();
  }
  resetView() {
    if (this.state.kind === 'surface') {
      // 显示范围与相机一起复位：3D 的 x/y 是曲面的采样域，用户缩小过之后
      // 「重置视图」却只复位了相机，画面还是被裁掉的那一块（2D 侧一直复位）
      const base3 = this.state.viewBase?.v3 || null;
      Object.assign(this.state.view3d, DEFAULT_VIEW3D, base3 || {});
      // z 窗口是「上一张曲面的数据范围」而非通用设置：复位成自适应（与预设同处理）
      this.state.view3d.zMin = null;
      this.state.view3d.zMax = null;
      this.state.view3d.yaw = 0.7; this.state.view3d.pitch = 0.5; this.state.view3d.zoom = 1;
      // 相机一动，旧朝向的残影像素就错位悬挂（拖影是屏幕空间的累积层，
      // 不会跟着重新投影）——与其它改相机的路径一样要清掉
      this.canvas.clearTrail();
    } else {
      // 整份覆盖会把用户手动关掉的「自动适配 y」悄悄打开 —— 与另外两处
      // 覆盖 DEFAULT_VIEW2D 的路径同一处理（该开关进存档/分享链接，
      // 属于用户没要求过的状态改动）
      const keepAutoY = this.state.view2d.autoY;
      // 还原目标优先用「当前这条公式自带的窗口」：预设的显示范围是按公式的
      // 尺度挑的（阻尼振荡 x∈[-1,12]、玫瑰线 ±1.15），拿通用出厂值重置会把
      // 曲线缩成中间一小团；公式不是预设时 viewBase 为空 → 用出厂值
      const base2 = this.state.viewBase?.v2 || null;
      Object.assign(this.state.view2d, DEFAULT_VIEW2D, base2 || {}, { autoY: keepAutoY });
      // t 起点/终点与 x/y 最小/最大同在「显示范围」一栏里，
      // 「重置视图」却只复位了 x/y：用户缩小过 t 区间后按重置，曲线仍缺一段
      const td = this.state.viewBase?.t || T_DOMAIN_DEFAULT[this.state.kind];
      if (td) { this.state.view2d.tMin = td[0]; this.state.view2d.tMax = td[1]; }
      autoFit(this.state, this.compiled, this.values);
      this.canvas.clearTrail();
    }
    this.rerender(); syncViewInputs(this); this._scheduleSave();
  }

  showTooltip(hv, tr) {
    const tip = document.getElementById('tooltip');
    if (!hv) { tip.hidden = true; return; }
    tip.hidden = false;
    const rows = hv.hits.map((hit) =>
      h('div', { class: 't-row' }, h('span', { class: 't-dot', style: `background:${hit.color}` }),
        h('span', {}, `${hit.label}: `), h('span', { class: 'mono' }, fmtVal(hit.value))));
    const head = h('div', { class: 't-x mono' }, hv.vertical ? `x = ${fmtVal(hv.x)}` : `(${fmtVal(hv.x)}, ${fmtVal(hv.y)})`);
    clear(tip); tip.append(head, ...rows);
    // plot-wrap 与画布同盒：尺寸在 canvas.resize 里已缓存，不再每帧量 rect（写后读触发强制布局）
    const cw = this.canvas.cssW, chH = this.canvas.cssH;
    const px = tr ? tr.sx(hv.x) : hv.px;
    let left = (hv.vertical ? px : hv.px) + 14;
    // ?? 而不是 ||：py=0（悬停点在画布最顶端）是合法坐标，|| 会把它当缺省
    let top = hv.vertical ? 24 : (hv.py ?? 24) + 14;
    const tw = tip.offsetWidth || 120, th = tip.offsetHeight || 40;
    if (left + tw > cw) left = (hv.vertical ? px : hv.px) - tw - 14;
    if (top + th > chH) top = chH - th - 8;
    tip.style.left = Math.max(4, left) + 'px';
    tip.style.top = Math.max(4, top) + 'px';
  }

  // ---------- 顶栏 / 类型切换 ----------
  // 挂一个界面监听并记账：destroy() 时统一拆掉（§135）
  onEl(el, type, fn, opts) {
    if (!el) return;
    this._offs.push(listen(el, type, fn, opts));
  }

  buildKindTabs() {
    const nav = document.getElementById('kind-tabs');
    if (!nav) return;
    nav.setAttribute('role', 'radiogroup');
    nav.setAttribute('aria-label', '图形类型');
    this._kindSig = null;
    this._kindChips = new Map();
    this._chipOffs = [];
    this._menuOffs = [];
    this.renderKindTabs();
    // 「更多视图」下拉：把当前公式画不出的那几种收在这里，
    // 用户仍可以强制选用（公式照样按那个坐标系的规则解释）。
    const more = document.getElementById('btn-kind-more');
    const menuEl = document.getElementById('kind-menu');
    if (more) {
      this.onEl(more, 'click', (e) => { e.stopPropagation(); this.toggleKindMenu(); });
      this.onEl(more, 'keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault(); this.openKindMenu();
        }
      });
    }
    // 点别处 / Esc 关掉下拉
    this.onEl(document, 'click', (e) => {
      if (!this._kindMenuOpen) return;
      if (e.target?.closest?.('#kind-picker')) return;
      this.closeKindMenu();
    });
    // 焦点走出下拉就关掉它：
    // 此前只有「点外面 / Esc / 选一项」三条关闭路径，Tab 走出菜单后它一直开着，
    // 而全局快捷键在菜单开着时全部让位（空格不播放、R 不重置视图）——
    // 一个关不掉的下拉把键盘用户困住了。
    this.onEl(menuEl, 'focusout', (e) => {
      if (!this._kindMenuOpen) return;
      const to = e.relatedTarget;
      // 焦点还在菜单里（或回到「更多视图」按钮）→ 不关
      if (to && (menuEl?.contains(to) || more?.contains(to))) return;
      this.closeKindMenu();
    });
    // Esc 关菜单：焦点还给「更多视图」按钮（键盘用户要能回到原来的位置）
    this.onEl(document, 'keydown', (e) => { if (e.key === 'Escape') this.closeKindMenu(true); });
  }

  // 顶栏只列「这条公式画得出」的那几种坐标系（判定见 app/detect.js）。
  // 其余的进「更多视图」——顶栏因此不再是一排写死的标签，
  // 而是跟着公式走的一组可选项。
  renderKindTabs() {
    const nav = document.getElementById('kind-tabs');
    if (!nav) return;
    const det = this._detect || detectViews(this.state);
    const cur = this.state.kind;
    const list = KINDS.map(([k]) => k).filter((k) => det.applicable.has(k) || k === cur);
    const sig = list.join(',');
    if (sig !== this._kindSig) {
      this._kindSig = sig;
      // 重建前先拆掉旧按钮的监听（按钮本身随 DOM 一起丢掉）
      for (const off of this._chipOffs) off();
      this._chipOffs = [];
      clear(nav);
      this._kindChips = new Map();
      for (const [k, label] of KINDS) {
        if (!list.includes(k)) continue;
        const b = h('button', {
          class: 'kind-tab', 'data-k': k,
          role: 'radio', 'aria-checked': 'false', tabindex: '-1',
        }, label);
        this._chipOffs.push(listen(b, 'click', () => this.pickKind(k)));
        this._chipOffs.push(listen(b, 'keydown', (e) => this.onTabKey(e, nav, '.kind-tab',
          (el) => this.pickKind(el.getAttribute('data-k')))));
        nav.append(b);
        this._kindChips.set(k, b);
      }
    }
    // 选中态与「推荐」标记就地更新：重建按钮会打断键盘焦点
    for (const [k, b] of this._kindChips) {
      const on = k === cur;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
      const rec = !on && det.recommended === k;
      b.classList.toggle('rec', rec);
      b.title = rec ? `推荐：${det.reason}` : '';
    }
    this.renderKindMenu(det);
  }

  // 「更多视图」下拉里的四项：当前项打勾，画不出来的项说明原因
  // （用户仍可点，只是公式会被按那个坐标系的规则解释）
  renderKindMenu(det) {
    const menu = document.getElementById('kind-menu');
    if (!menu) return;
    const cur = this.state.kind;
    const sig = KINDS.map(([k]) => k).join(',') + '|' + cur + '|'
      + [...det.applicable].join(',') + '|' + (det.recommended || '');
    if (sig === this._menuSig) return;
    this._menuSig = sig;
    // 重建前先拆掉旧菜单项的监听（菜单项随 DOM 一起丢掉）。
    // 这些监听原先走 onEl（记在 _offs 里，只有 destroy 才拆）→ 每次重建
    // 菜单都往 _offs 里多挂 4 个闭包（每个闭包还抓着一个已脱离文档的按钮），
    // 改几次公式就攒下一堆 —— 与顶栏按钮用的 _chipOffs 同一把尺。
    for (const off of this._menuOffs || []) off();
    this._menuOffs = [];
    clear(menu);
    for (const [k, label] of KINDS) {
      const on = k === cur;
      const ok = det.applicable.has(k);
      const why = det.perKind?.[k]?.why || '';
      const item = h('button', {
        class: 'km-item', role: 'menuitemradio', 'aria-checked': on ? 'true' : 'false',
        'data-k': k, title: ok ? '' : why,
      },
        h('span', { class: 'km-name' }, label),
        h('span', { class: 'km-mark' }, on ? '✓' : (ok ? '' : '不可用')),
      );
      this._menuOffs.push(listen(item, 'click', () => {
        // 选完把焦点还给「更多视图」按钮（菜单里的项随菜单一起消失，焦点不能丢）
        this.closeKindMenu(true);
        this.pickKind(k);
      }));
      // ARIA 菜单模式：上下键在菜单项之间移动焦点（Home/End 到头尾），
      // 回车/空格激活（按钮的原生行为），Esc 关闭。
      // 少了这一段，键盘用户打开菜单后方向键毫无反应 —— 菜单对键盘等于不可达。
      this._menuOffs.push(listen(item, 'keydown', (e) => {
        const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
        if (e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          const items = [...menu.querySelectorAll('.km-item')];
          const target = e.key === 'Home' ? items[0] : items[items.length - 1];
          target?.focus();
          return;
        }
        const dir = keys[e.key];
        if (!dir) return;
        e.preventDefault();
        const items = [...menu.querySelectorAll('.km-item')];
        const i = items.indexOf(document.activeElement);
        if (i < 0) { items[0]?.focus(); return; }
        items[(i + dir + items.length) % items.length]?.focus();
      }));
      menu.append(item);
    }
  }

  toggleKindMenu() { this._kindMenuOpen ? this.closeKindMenu(true) : this.openKindMenu(); }
  openKindMenu() {
    const menu = document.getElementById('kind-menu');
    const more = document.getElementById('btn-kind-more');
    if (!menu) return;
    this.renderKindMenu(this._detect || detectViews(this.state));
    menu.hidden = false;
    this._kindMenuOpen = true;
    more?.setAttribute('aria-expanded', 'true');
    const first = menu.querySelector('.km-item');
    if (first) first.focus();
  }
  // restore：把焦点还给「更多视图」按钮。
  // 点菜单外面关闭时不还 —— 焦点该留在用户刚点的地方，
  // 抢回来等于把用户从刚点的输入框里踢出去。
  closeKindMenu(restore = false) {
    const menu = document.getElementById('kind-menu');
    const more = document.getElementById('btn-kind-more');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    this._kindMenuOpen = false;
    more?.setAttribute('aria-expanded', 'false');
    if (restore) more?.focus();
  }

  // 方向键在一组同类按钮间移动焦点（roving tabindex）
  onTabKey(e, container, sel, activate) {
    const keys = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const items = [...container.querySelectorAll(sel)];
      const target = e.key === 'Home' ? items[0] : items[items.length - 1];
      if (target) { target.focus(); activate(target); }
      return;
    }
    const dir = keys[e.key];
    if (!dir) return;
    e.preventDefault();
    const items = [...container.querySelectorAll(sel)];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    const next = items[(i + dir + items.length) % items.length];
    next.focus();
    activate(next);
  }
  // 暂存曲线的存档/分享载荷：曲线 + 它们所属的坐标系
  // （坐标系必须一起走：读侧要用它按原坐标系重新解析这些曲线）
  _parkedPayload() {
    const st = this.state;
    if (!st.parkedPlots?.length) return null;
    return { plots: st.parkedPlots, kind: st.parkedKind ?? null };
  }

  // 用户自己在顶栏 /「更多视图」里选的视图：记住这个选择
  // （this._kindPinned）—— 公式还能用当前视图画出来时，自动判定不再抢用户的决定
  pickKind(k) {
    this._kindPinned = true;
    this.setKind(k);
  }

  setKind(k) {
    // 自动切换的理由（由 autoPickView 写进来）：换完视图后提示一句「为什么换」
    const reason = this._kindReason || '';
    this._kindReason = '';
    if (k === this.state.kind) return;
    this.pause();
    const st = this.state;
    const oldKind = st.kind; // 暂存曲线属于它（见下面的 parkedKind）
    st.kind = k;
    // 参数方程 / 曲面：把多余公式收进 park（暂存而非删除），切回时恢复，避免数据丢失。
    // 暂存内容随存档持久化（state.parkedPlots → serialize 的 pk/pkKind 字段），
    // 否则「暂存后刷新」暂存的曲线一起消失，暂存承诺就落空了
    if (SINGLE_PLOT_KINDS.has(k) && st.plots.length > 1) {
      const extra = st.plots.slice(1);
      // 暂存位只有一组：已有的暂存曲线要并进来，不能被整组覆盖掉。
      // 手改过的存档 / 分享链接可以同时带着满仓的明面曲线与满仓的暂存曲线
      // （直角坐标系下 plots=12、pk=12 是合法载荷）——早先这里直接
      // st.parkedPlots = st.plots.slice(1)，那 12 条暂存曲线就此静默消失。
      // 读侧（state.js 的 deserialize）与写侧（serialize）都是「并进去」，
      // 运行时这条路径也必须同规则，否则存档往返不对称。
      const hadParked = !!st.parkedPlots?.length;
      const before = hadParked ? st.parkedPlots.length : 0;
      st.parkedPlots = (hadParked ? st.parkedPlots.concat(extra) : extra).slice(0, 12);
      // 暂存曲线是用「切走之前」的那套坐标系写的：记下它，
      // 否则按当前坐标系重新解析会得到完全不同的参数集（参数被误删/凭空多出）
      // 已有暂存组时保留它自己的坐标系（那组曲线是按那套写的）
      if (!hadParked) st.parkedKind = oldKind;
      st.plots = st.plots.slice(0, 1);
      // 正常 UI 路径合并总量 ≤ 12（切回多曲线坐标系时暂存必然已清空），
      // 这里砍掉只可能来自手改的存档/分享链接（pl=12 + pk=12 的合法载荷，
      // 合并 23 条被 12 上限截断）。截断本身三侧同规则（读/写/运行时都收 12，
      // §120 的往返对称锁），但静默丢数据不行 —— 与「参数数量已达 48 上限」
      // 同一风格，明说丢了什么。
      const dropped = before + extra.length - st.parkedPlots.length;
      toast(dropped
        ? `已暂存 ${st.parkedPlots.length} 条曲线（另有 ${dropped} 条超出暂存上限 12，已被丢弃）`
        : `已暂存 ${st.parkedPlots.length} 条曲线（此类型只显示第一条），切回直角/极坐标自动恢复`, 'info');
    } else if (!SINGLE_PLOT_KINDS.has(k) && st.parkedPlots?.length) {
      // 恢复要守住「同屏最多 12 条曲线」的上限（配色槽位、面板行数都按 12 设计）：
      // 明面已经有 n 条时，暂存组最多再补进 12-n 条；补不下的留在暂存位（不丢）。
      const room = Math.max(0, 12 - st.plots.length);
      const take = st.parkedPlots.slice(0, room);
      const left = st.parkedPlots.slice(room);
      st.plots = st.plots.concat(take);
      st.parkedPlots = left.length ? left : null;
      if (!left.length) st.parkedKind = null;
      toast(left.length
        ? `已恢复暂存的 ${take.length} 条曲线（还有 ${left.length} 条超过 12 条上限，仍在暂存位）`
        : `已恢复暂存的 ${take.length} 条曲线`, 'ok');
    }
    // 切换坐标系是结构变化：按新解析规则（如极坐标 r=…）重编译，并清理不再适用的参数。
    // 必须先重编译再 autoFit —— autoFit 依赖新编译结果的采样点
    this.recompile(false, true, { skipResults: true, skipFit: true });
    this.plots.structuralChange();
    // 等比例轴由坐标系类型决定（与预设一致），避免上一个坐标系的设置残留
    st.style.equalAspect = (k === 'polar' || k === 'parametric');
    // 切换坐标系后原来的范围不再适用（极坐标的 r 与直角坐标的 x 含义不同）：
    // 回到默认范围，再由 autoFit 按新坐标系重新适配
    // 「自动适配 y」是用户的开关（进存档/分享链接），DEFAULT_VIEW2D.autoY 是 true，
    // 整份覆盖会把用户手动关掉的设置悄悄打开 —— 与空状态路径的 keepAutoY 同一处理
    const keepAutoY = st.view2d.autoY;
    Object.assign(st.view2d, DEFAULT_VIEW2D, { autoY: keepAutoY });
    // 换了坐标系，预设自带的窗口不再适用（极坐标的 r 与直角坐标的 x 含义不同）：
    // 还原目标一并作废，「重置视图」回到出厂默认而不是上一个坐标系的范围
    clearViewBase(st);
    const td = T_DOMAIN_DEFAULT[k];
    if (td) { st.view2d.tMin = td[0]; st.view2d.tMax = td[1]; }
    // 这里是无条件适配一次（与空状态路径同一处理）：坐标系换了之后默认范围
    // 未必装得下新曲线（如参数方程 y=t² 在 [-6,6] 里只露出一条），
    // 适配只做这一次；之后是否逐帧跟随曲线由用户的 autoY 开关决定
    autoFit(st, this.compiled, this.values);
    this.canvas.clearTrail();
    this.syncKindUI();
    syncViewInputs(this);
    this.rerender(); this._scheduleSave();
    // 自动切换要说清为什么换（用户手动选的视图不提示）
    if (reason) toast(`已切到「${VIEW_LABEL[k] || k}」：${reason}`, 'info', 'kind');
  }

  // 类型相关的 UI 同步（顶栏标签 / 添加曲线按钮 / 视图范围面板）
  syncKindUI() {
    const k = this.state.kind;
    // 顶栏的视图选择器跟着公式走（只列画得出的那几种）
    this.renderKindTabs();
    document.getElementById('btn-add-plot').hidden = SINGLE_PLOT_KINDS.has(k);
    // 等比例轴是 2D 概念：曲面下留着可勾的框=勾了没反应还不说明
    const eq = document.getElementById('style-equal');
    if (eq) {
      // index.html 里原本的说明挂在 <label> 上（悬停勾选框时也要能看到），
      // 这里每次同步都会给 input 写 title —— 写成 '' 就把用户的提示抢走了。
      // 备份原始文案，只在曲面下替换
      if (this._equalTitle === undefined) {
        this._equalTitle = eq.closest('label')?.getAttribute('title') || eq.getAttribute('title') || '';
      }
      eq.disabled = k === 'surface';
      eq.title = eq.disabled ? '等比例轴只对 2D 坐标系有意义' : this._equalTitle;
    }
    // 光标跟手势语义走：曲面拖动=旋转，2D 拖动=平移+悬停查询
    if (this.canvas?.main) this.canvas.main.style.cursor = (k === 'surface' ? 'grab' : 'crosshair');
    this.syncEmptyExamples();
    syncDomainVisibility(this);
  }

  bindTopbar() {
    this.onEl(document.getElementById('btn-theme'), 'click', () => {
      this.state.theme = this.state.theme === 'dark' ? 'light' : 'dark';
      this.recomputeTheme(); this.rerender(); this._scheduleSave();
      // replaceKey='theme'：同一来源（主题切换）的提示互相替换，
      // 连按 T 只看到当前档位一条，不排出历史档位
      toast(`主题：${this.state.theme === 'dark' ? '深色' : '浅色'}`, 'info', 'theme');
    });
    this.onEl(document.getElementById('btn-help'), 'click', () => openModal('modal-help'));
    this.onEl(document.getElementById('btn-export'), 'click', () => this.exportDlg.open());
    this.onEl(document.getElementById('btn-share'), 'click', () => this.share());
    this.onEl(document.getElementById('btn-autofit'), 'click', () => {
      this.state.view2d.autoY = true;
      // autoY 从关到开要作废播放循环的适配指纹：autoY 关闭期间的参数值/可见性
      // 变化都跳过了 autoFit，指纹还停在「上次适配时的输入」——不清的话，
      // 重新打开后播放循环会以为「输入没变」而跳过第一次适配（画面不动，
      // 直到参数值再次变化）。也顺手让暂停态立即按当前曲线重适配。
      this._fitKey = null; this._fitComp = null;
      autoFit(this.state, this.compiled, this.values, this._fitFloor);
      this.canvas.clearTrail(); // 窗口变了，旧坐标系下的残影像素会错位悬挂
      this.rerender(); syncViewInputs(this); this._scheduleSave();
    });
    this.onEl(document.getElementById('btn-reset-view'), 'click', () => this.resetView());
    // 遮罩点击关闭统一由 openModal 的幂等 _boundBack 监听负责；这里再绑一层
    // 会让每次点遮罩跑两遍 closeModal，且 bindTopbar 的这份 destroy() 拆不掉
  }

  share() {
    // 暂存曲线（切坐标系时收起的那些）也要进分享链接：本地存档走 saveLocal
    // 时是带的（saveLocal(state, parked)），分享这边以前不带 → 接收方拿不到
    // 那几条曲线，「自己的草稿里还在、一分享就没了」。
    const url = encodeShareUrl(this.state, this._parkedPayload());
    const done = () => toast('分享链接已复制到剪贴板', 'ok');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => fallbackCopy(url, done));
    else fallbackCopy(url, done);
    // 链接太长时提醒一句：复制照做（浏览器地址栏里照样能用），但聊天软件
    // 常会截断长 URL，对方打开只会看到「链接已损坏」，不知道是分享坏了还是公式有问题
    const warn = shareUrlWarning(url);
    if (warn) toast(warn, 'info');
    this._shareSeq = ++this._seq;
    // file:// 下 replaceState 抛 SecurityError：分享按钮不该因此整个报错，地址栏只是没变成分享链接
    try { history.replaceState(null, '', url); } catch { /* file:// 忽略 */ }
  }

  applyPreset(preset) {
    // 挂着的公式重编译要撤掉：它到点后第一件事就是 clearViewBase(state)，
    // 而 applyPreset 刚把预设自带的窗口写进 viewBase（阻尼振荡 x∈[0,10] 等）——
    // 抹掉之后「重置视图」退回通用出厂值 ±10/±6，预设的还原目标就没了。
    // 撤销路径上早已做同样的取消（ui/panels.js），预设路径此前漏了。
    this.onFormulaInput?.cancel?.();
    applyPreset(this.state, preset); // 预设 = 全新状态：暂存曲线与它的坐标系一并作废
    this.pause();
    this._kindPinned = false; // 预设自带坐标系（preset.kind），用户的旧选择不再适用
    this.recompile(true, false, { skipResults: true });
    this._paramToastAt?.clear(); // 整状态换置视同结构变化：重置新参数提示节流
    this.plots.structuralChange();
    this.syncKindUI();
    syncViewInputs(this);
    this.updateTimelineUI();
    this.canvas.clearTrail();
    this._scheduleSave();
  }

  // ---------- 曲线增删 ----------
  bindAddPlot() {
    const st = this.state;
    this.onEl(document.getElementById('btn-add-plot'), 'click', () => {
      if (SINGLE_PLOT_KINDS.has(st.kind)) return;
      // 上限与存档读侧一致（deserialize pl slice(0,12)）：
      // 不设防则第 13 条起「添加得进、刷新就消失」
      if (st.plots.length >= 12) { toast('最多 12 条曲线：请先删除或清空一部分', 'error'); return; }
      st.plots.push({ id: uid(), text: '', text2: '', visible: true });
      // 与删除/清空同走结构变化链（含重编译）：只重建面板会让 compiled 比 plots
      // 少一条，_fitKey/_fitComp 指纹在此期间漏算新曲线的可见性与槽位。
      // 但不剪参数（空行短暂无效，见 structuralChange 注释）
      this.structuralChange(false);
      // 聚焦到新输入框，方便直接书写
      const last = this.plots.root.querySelector('.plot-item:last-child .f-input');
      if (last) last.focus();
    });
    this.onEl(document.getElementById('btn-clear-all'), 'click', async () => {
      // 守卫必须同时看 text 与 text2：参数方程模式下只填了 y(t) 而 x 为空时，
      // 只看 text 会让「清空」直接 return —— 点下去毫无反应，用户只能自己删 y(t)
      if (st.plots.length === 1 && !(st.plots[0].text || '').trim() && !(st.plots[0].text2 || '').trim()) return;
      // 一键落空全部曲线文本：确认闸（没有内容可丢时不打扰）
      const hasContent = st.plots.some((p) => (p.text || '').trim() || (p.text2 || '').trim()) || !!st.parkedPlots?.length;
      // 措辞要跟事实一致：有撤销栈（history.js，清空本身也在栈里），
      // 旧的「不可撤销」是谎话 —— 用户据此不敢清空。
      // 应用内确认框（dom.js 的 confirmDialog）替代原生 confirm（见 dialogs.js 同处注释）
      if (hasContent && !(await confirmDialog(
        '清空会删除全部曲线文本与暂存曲线。\n之后可用 Ctrl+Z 撤销。',
        { title: '清空全部曲线', confirmText: '清空', danger: true },
      ))) return;
      st.plots = [{ id: uid(), text: '', text2: '', visible: true }];
      // 「清空全部」必须连切类型时暂存的曲线一起清：否则清空→刷新
      // 会被存档里的 pk 悄悄复活出一堆「已经删掉」的曲线
      st.parkedPlots = null;
      st.parkedKind = null;
      this._cancelPendingFormula(); // 清空也是结构变化：挂起的公式重编译作废（见 _cancelPendingFormula）
      this._kindPinned = false; // 公式全清了：之前「手动选的视图」没了针对的对象
      clearViewBase(st); // 公式清空了：预设自带的窗口不再适用
      this.recompile(false, true, { skipResults: true }); // 清空全部：清掉孤立参数
      this.plots.structuralChange();
      this._scheduleSave();
    });
  }

  // ---------- 侧栏标签 ----------
  bindSidebarTabs() {
    const strip = document.getElementById('tab-strip');
    const select = (t) => {
      const tab = t.getAttribute('data-tab');
      document.querySelectorAll('.side-tab').forEach((x) => {
        const on = x === t;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
        x.tabIndex = on ? 0 : -1;
      });
      for (const id of ['math', 'params', 'view', 'presets']) {
        document.getElementById('tab-' + id).hidden = id !== tab;
      }
    };
    document.querySelectorAll('.side-tab').forEach((t) => {
      this.onEl(t, 'click', () => select(t));
      this.onEl(t, 'keydown', (e) => this.onTabKey(e, strip, '.side-tab', (el) => select(el)));
    });
    // 初始状态与 HTML 保持一致
    const active = strip.querySelector('.side-tab.active') || strip.querySelector('.side-tab');
    if (active) select(active);
  }

  // 切到侧栏「预设」页签（空状态入口用）。侧栏收起时先展开，
  // 否则点了入口什么都看不见
  showPresetsTab() {
    const tab = document.querySelector('.side-tab[data-tab="presets"]');
    if (!tab) return;
    // 展开侧栏要走 layout.js 的入口：自己 remove('sidebar-collapsed') 的话，
    // 折叠按钮的 aria-pressed/title 仍停在「收起」态（读屏念的是错的），
    // 而且下一次点按钮会先「展开」——用户要点两下才收得起来。
    this._layout?.expand?.();
    tab.click();
  }

  // ---------- 播放控制 ----------
  bindAnim() {
    this.playBtn = document.getElementById('btn-play');
    this.timeline = document.getElementById('timeline');
    this.onEl(this.playBtn, 'click', () => this.state.anim.playing ? this.pause() : this.play());
    this.onEl(this.timeline, 'pointerdown', () => { this._scrubbing = true; this.pause(); });
    this.onEl(this.timeline, 'input', () => {
      // 用户接管时间轴：暂停播放，否则 loop 会立刻把进度拉回去
      if (this.state.anim.playing) this.pause();
      this.state.anim.progress = parseInt(this.timeline.value, 10) / 1000;
      this.values = computeValues(this.state, this.state.anim.progress);
      // 带上渲染网格的定界地板（与播放循环同一口径）：窄峰只有密一倍的渲染网格
      // 看得见，不带地板的话拖时间轴每停一帧窗口就被先验定界缩回去一次
      if (this.state.view2d.autoY) autoFit(this.state, this.compiled, this.values, this._fitFloor);
      this.rerender(); this.params.refresh(); this.updateTimeRead();
    });
    this.onEl(this.timeline, 'change', () => { this._scrubbing = false; this._scheduleSave(); });
    // 指针抬起（含拖到滑块外松手）时也要解除「正在拖时间轴」标记，
    // 否则之后按播放键会因为 _scrubbing 残留而一直不走
    for (const ev of ['pointerup', 'pointercancel']) {
      this.onEl(this.timeline, ev, () => { this._scrubbing = false; });
    }
    this.onEl(document.getElementById('btn-snap'), 'click', () => {
      this.pause();
      this.state.anim.progress = 0;
      // 回到起点 = 动画时间原点也回到 0，此时各参数重新从当前值出发
      clearAnchors(this.state);
      this.values = computeValues(this.state, 0);
      // 与「拖时间轴」同一条路径（bindAnim 的 input 处理器也重适配）：
      // autoY 开着时回到起点的窗口要按起点那一刻的曲线重新适配，
      // 否则暂停在峰值处按「回到起点」，窗口还停在峰值时刻的大小。
      // 地板与播放循环同口径（窄峰不回缩）
      if (this.state.view2d.autoY) autoFit(this.state, this.compiled, this.values, this._fitFloor);
      this.rerender(); this.params.refresh(); this.updateTimelineUI();
    });
  }

  play() {
    // 「有动画」必须是「画面上看得见的曲线用到的参数开着动画」：
    // ① syncParams 只增不删（打字保护），公式删掉某参数后它的 animOn 会残留；
    // ② 被隐藏的曲线、暂存的曲线不在画面上，勾它们的动画同样看不见动静。
    // 只按 animOn 判断（或按「文档里出现过」判断）会让播放变成
    // 「时间轴在走、曲线不动」的静默无效状态
    const vis = this.visibleParams();
    const hasAnim = Object.entries(this.state.paramCfg).some(([n, c]) => c.animOn && vis.has(n));
    if (!hasAnim) {
      // 优先挑「当前画面上的曲线真正用到的参数」，别把动画浪费在看不见的
      // 残留/隐藏参数上：挑不到时播放不会有任何可见效果，直接提示并返回
      const usedNames = this.params.names.filter((n) => vis.has(n));
      const first = usedNames[0];
      if (!first) { toast('当前画面上没有可动画的参数，请先输入含参数的公式', 'error'); return; }
      this.state.paramCfg[first].animOn = true;
      // 与面板勾选动画一致：把时间原点锚在当前进度，启用瞬间曲线不跳变
      setAnchor(this.state.paramCfg[first], this.state.anim.progress);
      // 这是真实的用户状态变化（animOn 会进存档/分享链接）：必须落盘，
      // 否则刷新后「播放时自动开启的动画」丢失
      this._scheduleSave();
      toast(`已自动开启参数「${first}」的动画`, 'ok');
      // 只刷新面板，不要用 sync() 重建 —— rebuild 会把「未用」标记冲掉
      this.params.refresh();
    }
    if (this.state.anim.progress >= 1) {
      // 从头播放：时间原点一并归零，各参数从当前值重新出发
      this.state.anim.progress = 0;
      clearAnchors(this.state);
    }
    this._scrubbing = false;
    // _t0 下面按当前进度重新锚定，进度里已含相位偏移 → 偏移归零，否则会重复计入
    this._scrubPhase = 0;
    this.state.anim.playing = true;
    // 图标是内联的 play/pause 两个 SVG，靠 .playing 类切换显示（见 css/style.css），
    // 这里只切类名与无障碍属性 —— 不要再去写 textContent，那会把 SVG 冲掉。
    this.playBtn.classList.add('playing');
    this.playBtn.setAttribute('aria-pressed', 'true');
    this.playBtn.setAttribute('aria-label', '暂停');
    this._t0 = performance.now() - this.state.anim.progress * this.state.anim.duration * 1000;
  }
  pause() {
    this.state.anim.playing = false;
    if (this.playBtn) {
      this.playBtn.classList.remove('playing');
      this.playBtn.setAttribute('aria-pressed', 'false');
      this.playBtn.setAttribute('aria-label', '播放');
    }
  }

  loop() {
    this._raf = requestAnimationFrame((t) => this.loop(t));
    if (this._inExport) return; // 导出占用主线程：屏幕画布藏在弹层之后，每帧重画纯属和编码抢时间
    // 统一用 performance.now() 作为时间基准：play() 里的 _t0 也是这个时钟，
    // 而 rAF 回调的时间戳是「这一帧开始的时刻」，可能比 play() 更早
    // （帧与点击的竞态），两者混用会算出负的播放时长。
    const now = performance.now();
    // 自动旋转按真实时间推进（rad/ms），否则 120Hz 屏上转速会翻倍
    const dt = Math.min(100, now - (this._lastT || now));
    this._lastT = now;
    if (this.state.anim.playing && !this._scrubbing) {
      // 播放期间用户改了时长：重新锚定 _t0，保证当前进度在新的时间线上连续（不跳帧）
      if (this._lastDur !== this.state.anim.duration) {
        const p = this.state.anim.progress;
        this._t0 = now - p * this.state.anim.duration * 1000;
        // _t0 已按当前进度（含相位偏移）重新锚定，偏移必须归零，否则会被计两次
        this._scrubPhase = 0;
        this._lastDur = this.state.anim.duration;
      }
      const dur = this.state.anim.duration * 1000;
      // now 是这一帧的时间戳，可能比 play() 里取的 performance.now() 略早（帧与调用的竞态），
      // 取 max(0, …) 避免算出负进度被夹成 0，表现为动画卡住一帧
      let p = ((Math.max(0, now - this._t0)) % dur) / dur;
      // 快进/快退的相位偏移在取模之后叠加：往回退越过 0 直接回绕到接近 1（上一轮），
      // 与往前进越过 1 的回绕对称。旧实现是改 _t0（让时钟倒走），
      // 往回退时 now-_t0 变负被上面的 max(0,…) 钉在 0 —— 动画会卡住，
      // 直到墙钟追上这段倒退量（10s 时长约 0.5s）
      if (this._scrubPhase) {
        p = wrapProgress(p, this._scrubPhase);
      }
      if (!(p >= 0)) p = 0;          // 防御：时钟异常时不产生负进度
      if (p >= 1) p = 0;
      this.state.anim.progress = p;
      // 播放推进的进度同步给撤销栈：进度不进存档，但撤销要还原它 ——
      // 不同步的话，播放到 70% 时撤销一次，时间轴会弹回上次提交时的位置，
      // 曲线整条跳回起点（app/history.js 的 noteSession）
      this._history?.noteSession();
      this.values = computeValues(this.state, p);
      if (this.state.view2d.autoY) {
        // autoFit 要按 400 点 × 每条曲线重新采样（实测约占播放帧时 3 成）。
        // 采样域与参数值都没变时结果必然相同：用廉价指纹跳过重复计算。
        // 其余输入的变化（公式重编译、坐标系切换、重新开启 autoY）都发生在事件
        // 回调里并各自直接调用了 autoFit；可见性开关的位也编进了指纹（§round3），
        // 暂停态由 valuesChanged 直接重适配。跳过循环内这次不影响正确性。
        const key = this._autoFitKey();
        if (key !== this._fitKey || this.compiled !== this._fitComp) {
          // 带上渲染网格的定界「地板」：窄峰只有密一倍的渲染网格看得见，
          // 只用 401 点先验定界的话每帧都会把它撑开的窗口缩回去（§139）
          autoFit(this.state, this.compiled, this.values, this._fitFloor);
          this._fitKey = key;
          this._fitComp = this.compiled;
        }
      }
      if (this.state.kind === 'surface' && this.state.view3d.autorotate) this._advanceYaw(dt);
      this.rerender();
      this.params.refresh();
      this.updateTimelineUI();
    } else if (this.state.kind === 'surface' && this.state.view3d.autorotate) {
      this._advanceYaw(dt);
      this.rerender();
    } else if (this.canvas.trailPending) {
      // 渐隐残影还没淡完（或到期后还差一次抹除）：继续出帧，
      // 让最后一帧的残影慢慢消失
      // （以前衰减只在播放中做 → 暂停后残影永远挂在屏幕上）
      this.rerender();
    }
  }

  // yaw 只增不减：连续自动旋转数小时后量级破 1e4 rad —— sin/cos 开始丢精度，
  // 且 deserialize 的 ±1e4 夹取会把转了半天的视角静默跳回原点（「保存的值」与
  // 「刷新后看到的」从此不一致）。过阈取模：三角函数恒等，夹取守卫只挡恶意链接。
  _advanceYaw(dt) {
    const v3 = this.state.view3d;
    v3.yaw += ROT_SPEED * dt / 1000;
    if (Math.abs(v3.yaw) > TAU * 2) v3.yaw %= TAU;
  }

  // autoFit 输入指纹：坐标系类型 + 采样域 + 全部参数值。
  // yMin/yMax 是 autoFit 的「输出」，绝不能进指纹（否则每帧自比较永远在变）；
  // 非直角坐标的采样域是 t 参数区间，其 x/y 窗口同样由 autoFit 写出。
  _autoFitKey() {
    const st = this.state, v2 = st.view2d;
    const dom = st.kind === 'cartesian' ? `${v2.xMin},${v2.xMax}` : `${v2.tMin},${v2.tMax}`;
    // 可见性也是 autoFit 的输入（model.js 按 c.ok && c.plot.visible 采样），必须进指纹
    let vis = '';
    for (const c of this.compiled) vis += c.ok && c.plot.visible ? '1' : '0';
    let s = `${st.kind}|${vis}|${dom}|`;
    for (const n of Object.keys(this.values).sort()) s += `${n}=${this.values[n]};`;
    return s;
  }

  updateTimeRead() {
    const el = document.getElementById('time-read');
    el.textContent = `${(this.state.anim.progress * this.state.anim.duration).toFixed(1)}s`;
  }
  updateTimelineUI() {
    if (!this._scrubbing) this.timeline.value = Math.round(this.state.anim.progress * 1000);
    this.updateTimeRead();
  }

  // ---------- 快捷键 ----------
  // 全局快捷键是否该让位：弹层（帮助/预设/导出）打开时，画布快捷键一律不响应，
  // 撤销/重做这类「全局」快捷键也要问同一句（app/history.js 调用）
  shortcutsBlocked() { return anyModalOpen(); }

  bindKeyboard() {
    this._onKey = (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
      if (e.key === 'Escape') { if (closeTopModal()) return; }
      if (typing) return;
      // 带修饰键的组合（Ctrl+R 刷新、Cmd+Space 输入法、Ctrl+T 新标签…）交还给浏览器/系统
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // 弹层打开时不响应画布快捷键（否则空格会同时触发卡片与播放）
      if (anyModalOpen()) return;
      // 「更多视图」下拉打开时同样让位：菜单是 role=menu，方向键要在菜单项之间
      // 移动焦点（ARIA 菜单模式），却被全局快捷键截去改成「快退/快进」；
      // 「R」「E」更不该在菜单开着时生效（重置视图 / 弹出导出层）
      if (this._kindMenuOpen) return;
      // 事件路径上已有处理器消费了这个按键（如标签组的 roving tabindex 拦下方向键），
      // 不能再触发一次：否则在类型/侧栏标签上用方向键导航时，动画进度会被偷偷挪 5%
      if (e.defaultPrevented) return;
      // 焦点在按钮上时空格的原生行为就是「点击该按钮」——交还给原生激活：
      // 之前无条件接管成播放/暂停，会让顶栏、添加曲线、符号键盘等一切按钮
      // 失去空格触发（键盘-only 用户只剩 Enter 可用）。playBtn 自身的
      // click 处理器仍会切换播放，无双切换问题。
      if (e.code === 'Space') {
        const tag2 = (e.target.tagName || '').toUpperCase();
        if (tag2 === 'BUTTON' || tag2 === 'A' || tag2 === 'SUMMARY') return;
        e.preventDefault();
        this.state.anim.playing ? this.pause() : this.play();
      }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.scrub(-0.05); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.scrub(0.05); }
      else if (e.key === 'r' || e.key === 'R') this.resetView();
      else if (e.key === 't' || e.key === 'T') document.getElementById('btn-theme').click();
      else if (e.key === 'e' || e.key === 'E') this.exportDlg.open();
      else if (e.key === 'h' || e.key === 'H') openModal('modal-help');
      else if (e.key === '?') openModal('modal-help');
    };
    window.addEventListener('keydown', this._onKey);
  }

  // 资源释放契约：App 建立的全局监听与 RAF 由 App 统一拆除。整页应用卸载时浏览器
  // 本就会回收，故当前没有调用方；保留此方法供测试与未来嵌入场景（多实例共存）使用
  destroy() {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }
    this._flushSave.cancel(); // 挂起的 500ms 防抖落盘不越过销毁（destroy 契约：不留尾巴）
    this.onFormulaInput?.cancel(); // 挂起的 260ms 重编译同理：销毁后再跑会用死状态改界面
    this._history?.destroy?.(); // 撤销/重做的全局监听不留尾巴
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('pagehide', this._onPageHide);
    window.removeEventListener('hashchange', this._onHash);
    this.exportDlg?.destroy?.();   // 导出弹层自己挂的 resize 监听也要拆
    this._offLayout?.();           // 侧栏折叠按钮与 MediaQueryList 的监听也要拆
    this._offView?.();             // 视图/样式/动画控件上的监听也要拆（§135）
    this.params?.destroy?.();       // 参数面板（筛选框 / 批量按钮 / 滑块行）上的监听也要拆
    this.plots?.destroy?.();        // 公式栏（色块 / 显隐 / 删除 / 复制 / 输入框）上的监听也要拆
    this._offKeypad?.();            // 符号键盘上的按键监听也要拆
    this._offPresets?.();           // 预设卡片上的监听也要拆
    // App 自己挂在静态界面元素上的监听（顶栏 / 页签 / 播放控件 / 增删曲线 / 空状态）
    for (const off of this._offs || []) off();
    this._offs = [];
    // 视图选择器的按钮是重建出来的（监听不经过 _offs），单独拆
    for (const off of this._chipOffs || []) off();
    this._chipOffs = [];
    for (const off of this._menuOffs || []) off();
    this._menuOffs = [];
    this.canvas?.destroy();
  }
  scrub(d) {
    // 播放中：叠加相位偏移（进度单位）。d>0 是「往前快进」，
    // 越界由取模回绕——与往回退越过 0 时的回绕对称
    if (this.state.anim.playing) {
      this._scrubPhase = addScrubPhase(this._scrubPhase, d);
    }
    else {
      this.state.anim.progress = Math.max(0, Math.min(1, this.state.anim.progress + d));
      // 与播放外的其他进度改动同走 valuesChanged：重算值 +（autoY 时）重适配 + 落盘 +
      // 同步范围输入框。旧路径不落盘——方向键调好的进度一刷新就静默回滚
      this.valuesChanged();
      this.updateTimelineUI(); this.params.refresh();
    }
  }

  aspect() {
    // 同 tooltip：plot-wrap 与画布同盒，直接用 resize() 缓存尺寸，不再强制布局
    return this.canvas.cssH / Math.max(1, this.canvas.cssW);
  }

  dirty() { this._scheduleSave(); }
}

// ---------- 小工具 ----------
function fallbackCopy(text, done) {
  const ta = h('textarea', { style: 'position:fixed;left:-9999px' });
  ta.value = text; document.body.append(ta); ta.select();
  // execCommand 复制失败时多数返回 false 而不抛异常（选区被抢、焦点受限），
  // 不检查返回值就会「提示复制成功、剪贴板却是空的」
  try {
    if (document.execCommand('copy')) done();
    else toast('复制失败，请手动复制地址栏', 'error');
  } catch { toast('复制失败，请手动复制地址栏', 'error'); }
  ta.remove();
}

function syncDomainVisibility(app) {
  const kind = app.state.kind;
  const is3d = kind === 'surface';
  document.getElementById('view-domain-2d').hidden = is3d;
  document.getElementById('view-domain-3d').hidden = !is3d;
  document.getElementById('view-t-domain').hidden = !(kind === 'polar' || kind === 'parametric');
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new App();
  window.__app = app;
  app.syncKindUI();
  app.updateTimelineUI();
  if (app._fromShare) toast('已从分享链接还原', 'ok');
  else if (app._badShare) toast(badShareMessage(), 'error');
});
