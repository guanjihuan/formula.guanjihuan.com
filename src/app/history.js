// 会话内撤销 / 重做：把「不可撤销」的破坏性操作（清空全部、载入预设、删除曲线、
// 改公式）变成可回退的一步。
//
// 设计要点：
//   · 快照用现成的 serialize（紧凑、可 JSON 化），不另造一套状态格式——
//     存档/分享链接与撤销走同一条序列化路径，不会出现「撤销回来的状态
//     与存档里的状态不一致」。
//   · 原地写回（applySnapshot）而不是整体替换 state：各面板在绑定时捕获了
//     view2d/style/anim 等子对象的引用，整体换对象会让控件写进孤儿对象。
//   · 一次「连续操作」只记一步：滑块拖动、连续打字都靠提交去抖合并，
//     否则撤销一次只退一格像素，撤销功能等于没有。
//   · 本模块只管状态，不碰 DOM：界面重建与提示由调用方（ui/panels.js）注入，
//     保持 app 层不依赖 ui 层。
import { serialize, applySnapshot } from './state.js';

const LIMIT = 60;          // 撤销栈上限：快照约几百字节，60 步足够覆盖一次会话
const COMMIT_MS = 700;     // 提交去抖：一次连续操作（拖滑块/打字）合并为一步

export class History {
  // opts.notify：撤销/重做结果提示（文案由界面层给）
  // opts.restore：状态还原后重建界面（由界面层给，它才知道该刷哪些控件）
  constructor(app, opts = {}) {
    this.app = app;
    this.notify = opts.notify || (() => {});
    this.restore = opts.restore || (() => {});
    this.undoStack = [];
    this.redoStack = [];
    // 初始状态即第一个可撤销目标（「打开页面后的第一次改动」也能撤销）
    this._base = this.snapshot();
    this._baseKey = this._key(this._base);
    this._timer = 0;
    this._bindKeys();
    // 把自己登记到 app 上：App.destroy() 要能拆掉这个全局监听
    // （否则销毁后的实例仍能响应 Ctrl+Z，把死状态写进 localStorage）
    app._history = this;
  }

  // 当前状态快照（对象：serialize 的结果 + 两项会话态）
  //
  // 快照除了序列化状态，还带两样「不进存档」的东西：
  //   · 时间轴进度：只还原存档字段的话，撤销会把进度拉回 0（进度不在存档格式里），
  //     动画参数的值在撤销瞬间跳变，曲线肉眼可见地弹一下；
  //   · 参数锚点 _anchor：参数动画的时间原点。丢了它，动画参数在撤销后
  //     从「当前值」重新起算，取值同样会跳。
  // 这两项都不影响 _key（历史条目的判等只看序列化状态）——否则拖一下时间轴
  // 就会多出一条历史记录。
  snapshot() {
    const anchors = {};
    for (const [name, cfg] of Object.entries(this.app.state.paramCfg || {})) {
      if (cfg && Number.isFinite(cfg._anchor)) anchors[name] = cfg._anchor;
    }
    return {
      // 暂存曲线与它们的坐标系都在 state 里（state.parkedPlots / parkedKind），
      // serialize 的兜底分支会把两者一起写进 pk / pkKind
      s: serialize(this.app.state),
      progress: this.app.state.anim.progress,
      anchors,
    };
  }
  _key(snap) { return JSON.stringify(snap.s); }

  // 由 app._scheduleSave 包装调用：状态可能变了，但还不知道「变完了」
  markDirty() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.commit(), COMMIT_MS);
  }

  // 立刻把去抖窗口里的改动落账（不需要等那 700ms）
  // 导入分享内容前用：整块换掉 state 会把窗口里的改动吞掉 ——
  // 既没进撤销栈，也没落盘，用户的那一下编辑就凭空没了
  flush() {
    if (this._timer) this.commit();
  }

  // 提交一次变更：把上一份快照压入撤销栈
  commit() {
    clearTimeout(this._timer);
    this._timer = 0;
    const snap = this.snapshot();
    const key = this._key(snap);
    if (key === this._baseKey) {
      // 状态其实没变（如拖回原位）：不产生历史条目。
      // 但进度/锚点会变（拖时间轴、清锚点），它们不进 _key，
      // 所以要把这两项同步进 _base —— 否则下一次压栈的是过期进度，
      // 撤销时时间轴弹回用户从未停留过的位置（曲线整条跳回起点）。
      this._base.progress = snap.progress;
      this._base.anchors = snap.anchors;
      return;
    }
    // 压栈的「上一步」就是基线本身：序列化状态、进度、锚点都取基线里的值。
    // （进度取基线而不是当前值：编辑本身可能顺带改了进度 ——
    //   「载入预设」会把时间轴归零，那一步撤销时该回到归零前，
    //   而不是归零后。播放推进的进度由 noteSession 单独同步进基线。）
    this.undoStack.push(this._base);
    if (this.undoStack.length > LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;         // 新操作后重做链作废（标准编辑器语义）
    this._base = snap;
    this._baseKey = key;
  }

  // 同步「会话态」（时间轴进度、参数锚点）到基线 —— 播放推进时由调用方调。
  // 为什么单独开一个口：进度不进序列化键（拖一下时间轴不该多出一条历史），
  // 但它又是撤销要还原的东西（「撤销还原时间轴进度」）。
  // 播放期间进度一直在走，若不同步，撤销就会把时间轴弹回上次提交时的位置 ——
  // 用户明明停在 70%，撤销一次却回到 0%，曲线整条跳回起点。
  noteSession() {
    // 每帧都可能调用（播放推进）：只读进度与锚点，不做序列化
    const st = this.app.state;
    this._base.progress = st.anim?.progress;
    const anchors = {};
    for (const [name, cfg] of Object.entries(st.paramCfg || {})) {
      if (cfg && Number.isFinite(cfg._anchor)) anchors[name] = cfg._anchor;
    }
    this._base.anchors = anchors;
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  // 导入分享内容后的记账：把「导入前的状态」留在撤销栈里，基线换成导入后的状态。
  // 为什么必须单独记一笔：导入是整块换掉 state，撤销栈若没有导入前那一份，
  // 用户按 Ctrl+Z 会跳过自己的导入前工作（直接退到更早的一步，那一步再也回不来）。
  // before 由调用方在合并「之前」拍（snapshot()），afterImport 在合并「之后」调。
  afterImport(before) {
    if (!before) return;
    this.undoStack.push(before);
    if (this.undoStack.length > LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
    const cur = this.snapshot();     // 导入后的状态 = 新的基线
    this._base = cur;
    this._baseKey = this._key(cur);
  }

  // 压入一条「指定状态」的撤销条目（启动时用：画面已经是分享内容，
  // 但用户自己的本地草稿还在 —— 把它放进撤销栈，Ctrl+Z 一下就回到自己的工作，
  // 不必删掉地址栏 hash 重开一次）
  pushPreviousState(state) {
    if (!state) return false;
    const s = serialize(state);
    const key = JSON.stringify(s);
    if (key === this._baseKey) return false; // 与当前状态相同：不产生历史条目
    this.undoStack.push({
      s,
      progress: Number.isFinite(state.anim?.progress) ? state.anim.progress : 0,
      // 草稿的锚点无从还原（不序列化）：null 表示「不知道」，
      // 还原时保持现有锚点不动 —— 见 _restore 的说明
      anchors: null,
    });
    if (this.undoStack.length > LIMIT) this.undoStack.shift();
    this.redoStack.length = 0;
    return true;
  }

  // 还原一份快照：序列化字段交给 applySnapshot，进度与锚点单独写回
  _restore(snap) {
    // anchors === null：这条记录没有锚点信息（启动时压入的本地草稿 ——
    // 锚点不序列化，无从还原）。这时把「还原前的锚点」留下来、还原后原样写回：
    // applySnapshot 会整块替换 paramCfg（锚点不在序列化里），不写回去等于
    // 让动画参数从「当前值」重新起算 —— 撤销瞬间曲线整条跳一下，
    // 正是锚点当初被引入要防的事。
    const keep = snap.anchors == null ? this._currentAnchors() : null;
    applySnapshot(this.app.state, snap.s);
    const an = this.app.state.anim;
    if (Number.isFinite(snap.progress)) an.progress = snap.progress;
    const anchors = snap.anchors ?? keep;
    for (const [name, cfg] of Object.entries(this.app.state.paramCfg || {})) {
      if (!cfg) continue;
      const a = anchors?.[name];
      if (Number.isFinite(a)) cfg._anchor = a; else delete cfg._anchor;
    }
  }

  // 当前状态里的动画锚点（参数名 → 原点进度）
  _currentAnchors() {
    const out = {};
    for (const [name, cfg] of Object.entries(this.app.state.paramCfg || {})) {
      if (cfg && Number.isFinite(cfg._anchor)) out[name] = cfg._anchor;
    }
    return out;
  }

  // 还原之后把基线重新对齐到**当前状态**。
  //
  // 还原会把状态写回去，紧接着界面重建会做「自动适配」（autoFit）——
  // 它会改写 y 窗口。于是「还原后的状态」与「刚压进撤销栈的那一份」在
  // 窗口上对不上：还原流程末尾的落盘标记（700ms 去抖）触发一次提交，
  // 提交一看「当前键 ≠ 基线键」就当成「用户在还原之后又改了一笔」→
  //   · 重做链被清空（Ctrl+Y 变成「没有可重做的操作」）；
  //   · 基线被再压一次（下一步 Ctrl+Z 按了没反应）。
  // 这两件事以前只在「撤销后 700ms 内按 Ctrl+Y」那条路上被绕过
  // （redo() 里的挂起分支），等过了 700ms 就照常发生。
  //
  // 对齐之后：当前状态 == 基线 → 那次落账在提交时是「状态没变」，
  // 不产生历史条目、不清重做链；下一次编辑才把基线压栈。
  rebaseAfterRestore() {
    const snap = this.snapshot();
    this._base = snap;
    this._baseKey = this._key(snap);
  }

  undo() {
    // 去抖窗口里（700ms）的改动还没进栈：先落账再回退。
    // 不落账的话有两种坏结果：第一次编辑后立刻按 Ctrl+Z 完全没反应
    // （栈是空的），或者已提交过一次之后再编辑、立刻撤销会跨过一步
    // （直接退到更早的状态，那一步永远取不回来）。
    this.flush();
    if (!this.undoStack.length) return false;
    const cur = this.snapshot();
    const prev = this.undoStack.pop();
    this.redoStack.push(cur);
    this._base = prev;
    this._baseKey = this._key(prev);
    this._restore(prev);
    this.restore();
    // 还原流程会重新适配窗口 → 基线对齐到还原后的当前状态（见 rebaseAfterRestore）
    this.rebaseAfterRestore();
    return true;
  }

  redo() {
    // 去抖窗口里（700ms）的改动还没进栈：先落账，但**不能**走 commit()。
    // commit() 会清空重做链（「新操作后重做链作废」是标准编辑器语义），
    // 而这里恰恰是「用户要重做」——链一清空，本次重做立刻失败，
    // 用户按一次 Ctrl+Y 就把整条重做链永久弄丢。
    // 触发条件很常见：撤销后界面重建会自动触发一次落盘标记，
    // 700ms 内按 Ctrl+Y 就撞上；而界面重建顺带做的自动适配可能改动
    // y 窗口，于是 commit() 认定「状态变了」→ 清链。
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = 0;
      const snap = this.snapshot();
      if (this._key(snap) !== this._baseKey) {
        // 落账但不清链：把「上一步」留在撤销栈里，用户的编辑不至于凭空消失
        this.undoStack.push(this._base);
        if (this.undoStack.length > LIMIT) this.undoStack.shift();
        // 基线要跟着对齐到当前状态（_base 的约定：它就是「当前状态」，
        // 下一次 commit 压栈时压的是它）。不对齐的话，下一次编辑落账时
        // 会把同一条基线再压一遍 → 撤销栈里出现两条一模一样的条目，
        // 用户按第二次 Ctrl+Z 才看得出变化（一步「按了没反应」的撤销）。
        this._base = snap;
        this._baseKey = this._key(snap);
      }
    }
    if (!this.redoStack.length) return false;
    const cur = this.snapshot();
    const next = this.redoStack.pop();
    this.undoStack.push(cur);
    this._base = next;
    this._baseKey = this._key(next);
    this._restore(next);
    this.restore();
    this.rebaseAfterRestore();
    return true;
  }

  _bindKeys() {
    this._onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = (e.key || '').toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      // 输入框/文本域/下拉里用浏览器原生的撤销（逐字符），别抢
      const t = e.target;
      const tag = (t.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable) return;
      // 导出进行中：产物逐帧现读 app.state，中途改状态会让成片前后不一致
      if (this.app._inExport) return;
      // 弹层打开时不响应：画布快捷键都让位（main.js 的 anyModalOpen），
      // 撤销/重做却照样在背后改公式 —— 用户在帮助/预设弹层里看到的是
      // 「什么都没发生」，回头却发现公式被撤掉了
      if (this.app.shortcutsBlocked?.()) return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) {
        this.notify(this.redo() ? '已重做' : '没有可重做的操作');
      } else {
        this.notify(this.undo() ? '已撤销' : '没有可撤销的操作');
      }
    };
    window.addEventListener('keydown', this._onKey);
  }

  // 释放：拆掉全局监听与待提交的定时器（destroy 契约：不留尾巴）
  destroy() {
    if (this._onKey) window.removeEventListener?.('keydown', this._onKey);
    this._onKey = null;
    clearTimeout(this._timer);
    this._timer = 0;
  }
}
