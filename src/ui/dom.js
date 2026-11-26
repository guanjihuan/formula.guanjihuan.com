// DOM 小工具：构建元素、toast、模态框、KaTeX 渲染、数字格式化
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

// 挂监听并交回拆卸函数。
// App 销毁时要拆掉自己挂在界面上的监听（契约：App 建立的监听不留尾巴），
// 而匿名函数 addEventListener 之后拆不掉 —— 只能当场把「谁挂的」记下来。
export function listen(el, type, fn, opts) {
  if (!el) return () => {};
  el.addEventListener(type, fn, opts);
  return () => el.removeEventListener(type, fn, opts);
}

export function toast(msg, kind = '', replaceKey = '') {
  const wrap = document.getElementById('toast-wrap');
  if (!wrap) return;
  // 同文案的存活 toast 先撤再弹（连续触发同一条提示不该叠出多份）；
  // replaceKey 进一步让「同一来源」的提示互相替换 —— 连按 T 会依次发
  // 「深色/浅色」两种文案，按文案去重拦不住，按来源替换
  // 才不会在角落里排出一串历史档位。
  for (const old of [...wrap.children]) {
    if (old.textContent === msg || (replaceKey && old._rkey === replaceKey)) old.remove();
  }
  const t = h('div', { class: `toast ${kind}` }, msg);
  if (replaceKey) t._rkey = replaceKey;
  wrap.append(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, kind === 'error' ? 4200 : 2600);
  while (wrap.children.length > 4) wrap.firstChild.remove();
}

// ---------- 模态框 ----------
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const d_active = () => document.activeElement;

export function openModal(id) {
  const m = document.getElementById(id);
  if (!m) return;
  if (!m.hidden) return;
  m._restoreFocus = document.activeElement;
  m.hidden = false;
  m.querySelectorAll('[data-close]').forEach((b) => {
    if (!b._bound) { b._bound = true; b.addEventListener('click', () => closeModal(m)); }
  });
  if (!m._boundBack) {
    m._boundBack = true;
    m.addEventListener('click', (e) => { if (e.target === m) closeModal(m); });
  }
  // Tab 焦点限制在弹层内（监听挂在 document 上，捕获阶段）：
  // 挂在弹层元素上时，只有事件源在弹层**内部**才冒泡得到它 ——
  // 焦点一旦停在弹层外（点了别处、程序移走、Esc 后焦点落到 body），
  // 后续 Tab 就彻底逃出弹层，aria-modal="true" 的语义失效，
  // 「把焦点拉回弹层内」那个分支其实永远走不到。
  bindModalKeys();
  // 焦点移入弹层（优先落在内容区的第一个控件上，而不是关闭按钮）
  const card = m.querySelector('.modal-card');
  if (card) {
    card.setAttribute('tabindex', '-1');
    const focusFirst = () => {
      const items = [...m.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      // 只挑**在视口里**的控件：帮助弹层里唯一能聚焦的是卡片底部的开发者链接，
      // 而卡片比视口还高 —— 焦点落在它上面时（preventScroll）屏幕上什么也看不见，
      // 屏幕阅读器第一句念的还是那个网址。
      const inView = (el) => {
        const r = el.getBoundingClientRect();
        const vh = window.innerHeight || 1e9, vw = window.innerWidth || 1e9;
        return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
      };
      const prefer = items.filter((el) => !el.hasAttribute('data-close'));
      const target = prefer.find(inView) || items.find(inView) || card;
      if (target === d_active()) return;
      try { target.focus({ preventScroll: true }); } catch { target.focus(); }
    };
    focusFirst();
    // 元素刚显示时可能还不可聚焦，下一帧再试一次
    requestAnimationFrame(focusFirst);
  }
}
// 弹层的 Tab 焦点陷阱：全局一份，处理「当前最上面的那个弹层」
let _modalKeysBound = false;
function onModalKey(e) {
  if (e.key !== 'Tab') return;
  const open = [...document.querySelectorAll('.modal')].filter((x) => !x.hidden);
  const m = open[open.length - 1];
  if (!m) return;
  const items = [...m.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!items.length) { e.preventDefault(); return; }
  const first = items[0], last = items[items.length - 1];
  const active = document.activeElement;
  // 焦点跑到弹层之外时，先把它拉回弹层内
  if (!m.contains(active)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
  if (e.shiftKey && active === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
}
function bindModalKeys() {
  if (_modalKeysBound) return;
  _modalKeysBound = true;
  document.addEventListener('keydown', onModalKey, true);
}
function unbindModalKeys() {
  if (!_modalKeysBound) return;
  const open = [...document.querySelectorAll('.modal')].filter((x) => !x.hidden);
  if (open.length) return;   // 还有弹层开着：继续trap
  _modalKeysBound = false;
  document.removeEventListener('keydown', onModalKey, true);
}

export function closeModal(m) {
  if (!m || m.hidden) return;
  // 导出进行中等场景由调用方置 _lock：此时任何关闭途径（✕/遮罩/Esc）都必须拒绝，
  // 否则导出循环在后台逐帧现读 app.state/compiled，应用重新可交互 = 产物前后不一致
  if (m._lock) { toast('正在导出，请稍候…', 'info'); return; }
  m.hidden = true;
  unbindModalKeys();
  const back = m._restoreFocus;
  m._restoreFocus = null;
  if (back && typeof back.focus === 'function' && document.contains(back)) {
    try { back.focus({ preventScroll: true }); } catch { back.focus(); }
  }
}
export function anyModalOpen() {
  return ![...document.querySelectorAll('.modal')].every((m) => m.hidden);
}
export function closeTopModal() {
  const open = [...document.querySelectorAll('.modal')].filter((m) => !m.hidden);
  if (open.length) { closeModal(open[open.length - 1]); return true; }
  return false;
}

// ---------- 应用内确认框 ----------
// 原生 window.confirm 的三个毛病：样式各浏览器不一、headless/CDP 下会挂住整页、
// 连弹两次后被浏览器的「禁止此页面创建更多对话框」一票否决（静默返回 false，
// 用户只觉得按钮坏了）。项目里本就有完整的模态框体系（焦点陷阱/Esc/焦点归还），
// 确认框直接复用它：动态建一个 .modal，resolve(true/false)，用完即拆。
// 返回 Promise<boolean>：调用方 await 之后再执行破坏性操作。
export function confirmDialog(message, { title = '请确认', confirmText = '确定', cancelText = '取消', danger = false } = {}) {
  // 防重入：上一个确认还没答（调用方没 await 就被连点）时不再叠一个弹层
  // —— 同 id 节点会让 openModal/closeModal/焦点陷阱全指到第一个上去。
  // 后到的直接按「取消」结算（原生 confirm 阻塞串行，这里排队没有意义：
  // 连点两张卡片的人意图就是最后那一张，前面的都不要了）。
  const existing = document.getElementById('modal-confirm');
  if (existing && !existing.hidden) return Promise.resolve(false);
  return new Promise((resolve) => {
    let done = false;
    let mo = null;
    const settle = (v) => {
      if (done) return;
      done = true;
      mo?.disconnect();
      closeModal(m);   // 焦点归还、摘掉 modal 键监听；settle 只走一次，重复调用无害
      m.remove();      // 动态节点用完即拆：不留第二个 confirm-dialog 在 DOM 里
      resolve(v);
    };
    // 「取消」直接用 openModal 的 data-close 绑定关闭，其余关闭途径各归各管：
    // Esc / 点遮罩：keydown 在 m 上捕获 Esc（冒泡到 document 之前拦下，
    // main.js 的 closeTopModal 不再重复处理）；closeModal 兜底（万一有别的
    // 途径把它 hidden 了，比如测试直接点 data-close 按钮）——MutationObserver
    // 盯住 hidden，一变 true 就落成「取消」。所有途径都收敛到 settle(false)。
    const cancelBtn = h('button', { class: 'btn', type: 'button', 'data-close': '' }, cancelText);
    const okBtn = h('button', { class: `btn primary${danger ? ' danger' : ''}`, type: 'button' }, confirmText);
    // 消息按行拆：首行是正文，后续行（如「之后可用 Ctrl+Z 撤销」）渲染成弱化说明
    const lines = String(message).split('\n').filter((ln) => ln.trim());
    const body = h('div', { class: 'confirm-msg' },
      lines.map((ln, i) => h('div', { class: i === 0 ? 'confirm-main' : 'confirm-sub' }, ln)));
    const m = h('div', {
      class: 'modal', role: 'alertdialog', 'aria-modal': 'true',
      'aria-labelledby': 'confirm-title', 'aria-describedby': 'confirm-msg-box',
    },
      h('div', { class: 'modal-card confirm-card' },
        h('div', { class: 'modal-head' }, h('h3', { id: 'confirm-title' }, title)),
        h('div', { id: 'confirm-msg-box' }, body),
        h('div', { class: 'row-btns right confirm-btns' }, cancelBtn, okBtn),
      ));
    m.addEventListener('click', (e) => { if (e.target === m) settle(false); });
    m.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); settle(false); }
    });
    okBtn.addEventListener('click', () => settle(true));
    // 动态节点没有静态 HTML 里的 id：openModal 按 id 找弹层，进场前给它一个
    //（唯一性由「同屏至多一个确认框」保证——confirm 语义本就该是串行的）
    m.id = 'modal-confirm';
    document.body.append(m);
    // closeModal 一旦把 hidden 置真，任何还没落账的关闭（如测试直点 ✕ 语义的
    // data-close、未来新加的关闭途径）都按「取消」结算
    mo = new MutationObserver(() => { if (m.hidden) settle(false); });
    mo.observe(m, { attributes: true, attributeFilter: ['hidden'] });
    openModal('modal-confirm');
    // openModal 把焦点移进弹层时落在第一个控件（「取消」）上；确认框的主动作
    // 是「确定」，再显式挪过去 —— 回车直达确认，Esc/点遮罩是取消的去处
    okBtn.focus({ preventScroll: true });
  });
}

// ---------- KaTeX ----------
export function katexTo(el, tex, { throwOnError = false, displayMode = false } = {}) {
  if (!el) return;
  if (typeof katex === 'undefined') { el.textContent = tex; return; }
  try {
    katex.render(tex || '', el, { throwOnError, displayMode });
  } catch {
    el.textContent = tex;
  }
}

// ---------- 数字格式化 ----------
export function fmtVal(n, sig = 4) {
  if (!Number.isFinite(n)) return String(n);
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e7 || a < 1e-4) return n.toExponential(2);
  if (a >= 100) return n.toFixed(Math.max(0, sig - 3));
  return String(parseFloat(n.toPrecision(sig)));
}

export function debounce(fn, ms) {
  let t = 0;
  const run = (...args) => { clearTimeout(t); t = setTimeout(() => { t = 0; fn(...args); }, ms); };
  // 立即执行并取消挂起的调用（回车确认公式时用：不等防抖延迟）。
  // 仅在确有挂起调用时执行：定时器已自然到期的 t 必须清零，否则
  // 「打开导出面板 → flush」会无条件重跑 recompile——白白清一次轨迹、
  // 把未编辑状态标成已编辑（分享 hash 被误清）
  run.flush = (...args) => { if (!t) return; clearTimeout(t); t = 0; fn(...args); };
  run.cancel = () => { clearTimeout(t); t = 0; }; // 丢弃挂起调用（App.destroy 拆防抖落盘）
  return run;
}
