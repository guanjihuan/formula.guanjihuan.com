// 弹层：导出（PNG·GIF·MP4）/ 帮助；预设画廊在侧栏「预设」页签（panels 由 dialogs 提供）
import { h, clear, katexTo, toast, openModal, closeModal, confirmDialog, listen } from './dom.js';
import { PRESETS } from '../app/state.js';
import { exportPng, exportGif, exportMp4, videoCodecSupported, exportLayout, MAX_EXPORT_PIXELS, gifTiming, gifSizeEstimate, GIF_MAX_BYTES } from '../app/export.js';

const KIND_LABEL = { cartesian: '直角坐标', polar: '极坐标', parametric: '参数方程', surface: '3D 曲面' };
// chips 上的短名：侧栏只有 300px 宽，「直角坐标 / 参数方程」这类长名会把
// 筛选行撑成三四行，把卡片挤到屏外。卡片角标与读屏公告仍用全称。
const KIND_SHORT = { cartesian: '直角', polar: '极坐标', parametric: '参数', surface: '3D' };

// ---------- 预设 ----------
// 预设卡片渲染在侧栏「预设」页签（#tab-presets #preset-grid）里，
// 空状态入口只是把侧栏切到该页签（main.js 的 showPresetsTab）

// 预设分类（与 state.js 里 PRESETS 的 cat 字段同名）：全部在头、其余按类分组。
// 顺序即显示顺序（基础 → 常用 → 微积分 → 机器学习 → 数学/统计 → 物理/信号 →
// 计算机 → 应用领域 → 形式类）；PRESETS 里出现未知 cat 的条目
// 会落进「其他」，不会丢；还没有预设的空分类不会出现在 chips 里。
// 清单本身在 src/app/preset-cats.js —— 预设数据（state.js 的 PRESETS）按它
// 重排成分块的样子，两边共用一份，不会各说各话。
// 每类还有一份完整的组内编排次序（order）：常用的排最前，其余按主题聚拢。
import { PRESET_CATS } from '../app/preset-cats.js';
// 再导出一次：回归测试从 dialogs.js 取这份清单（画廊与预设数据用的是同一份，
// 两边不一致会在测试里露出来）
export { PRESET_CATS };

export function buildPresetGrid(app, root) {
  clear(root);
  // 预设卡片上的监听：重建时旧卡片被移除（监听随之回收），
  // 但 App 销毁后卡片还在页面上 —— 返回拆卸函数让 App 收尾（§135）
  const offs = [];
  // 卡片归属的分类：预设的 cat；漏写的（旧代码路径 / 自造对象）落「其他」组
  const cats = PRESET_CATS.filter((c) => c.id === 'all' || PRESETS.some((p) => p.cat === c.id));
  const knownCats = new Set(cats.filter((c) => c.id !== 'all').map((c) => c.id));
  const catOf = (p) => (knownCats.has(p.cat) ? p.cat : null);
  const catLabel = (id) => (PRESET_CATS.find((c) => c.id === id) || { label: '其他' }).label;

  // 分组渲染：「其他」组只在真有落单预设时出现。组标题、卡片都带 data-cat，
  // 筛选时按它统一切 hidden
  const groups = [];
  for (const c of cats) {
    if (c.id === 'all') continue;
    const items = PRESETS.filter((p) => catOf(p) === c.id);
    if (items.length) groups.push({ cat: c.id, label: c.label, items });
  }
  const others = PRESETS.filter((p) => !catOf(p));
  if (others.length) groups.push({ cat: null, label: '其他', items: others });

  // 坐标系筛选：与分类筛选叠加（取交集）。以前这里只有「按坐标系排序」——
  // 那只是把卡片换个位置，用户还是得在一屏里自己挑；筛选才是「只看这类」。
  const KIND_ORDER = ['cartesian', 'polar', 'parametric', 'surface'];
  const kindOf = (p) => (KIND_ORDER.includes(p.kind) ? p.kind : '');
  const kinds = KIND_ORDER.filter((k) => PRESETS.some((p) => kindOf(p) === k));
  let activeKind = 'all';

  // 分类筛选：默认「全部」。点 chip 只切显示、不重建画廊 —— 卡片上的 KaTeX
  // 公式重排一遍既慢又会闪；监听原样保留，hidden 属性（= display:none）管可见性。
  let activeCat = 'all';
  // 搜索词：284 条预设靠翻分组找不动了，标题/公式/分类名/坐标系名都能搜。
  let query = '';
  const chipEls = [];
  const kindChipEls = [];
  // 读屏公告：切筛选后报「当前显示 N 个」，否则用户得不到任何反馈
  // （卡片只是 hidden，焦点还在原地）；sr-only 与 aria-live 的组合见 index.html 的 plot-status
  const live = h('span', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });

  // 检索串：标题 + 公式 + 分类名 + 坐标系名。分类名一起进去，是为了
  // 「按微分搜」这类按主题找的用法；公式进去是为了记得住式子、记不住名字的人。
  const haystack = new Map(PRESETS.map((p) => [p.id,
    `${p.title} ${p.texts.join(' ')} ${catLabel(p.cat)} ${KIND_LABEL[p.kind] || ''}`.toLowerCase()]));
  const matchesQuery = (p) => !query || haystack.get(p.id).includes(query);
  // 一条也没匹配上时的提示（先建好，append 到卡片之后）
  const emptyEl = h('div', { class: 'preset-empty', hidden: true },
    '没有匹配的预设。换个词试试，或点「全部」清掉筛选。');

  // chips 上的数量：按「另一行」的筛选实时算（分面计数）——
  // 分类 chips 的数字是「当前坐标系下这个分类还剩几条」，坐标系 chips 的数字
  // 是「当前分类下这个坐标系还剩几条」。写死总数会在两行叠加时骗人：
  // 看着某类有 12 条，叠加筛选后点进去一条都不剩。
  const matchesKind = (p, k) => k === 'all' || kindOf(p) === k;
  const matchesCat = (p, c) => c === 'all' || catOf(p) === c;
  const setCount = (chip, n) => {
    const el = chip.querySelector('.preset-chip-count');
    if (el) el.textContent = String(n);
  };
  function updateCounts() {
    for (const chip of chipEls) {
      const c = chip.dataset.cat;
      const n = c === 'all'
        ? PRESETS.filter((p) => matchesKind(p, activeKind) && matchesQuery(p)).length
        : PRESETS.filter((p) => catOf(p) === c && matchesKind(p, activeKind) && matchesQuery(p)).length;
      setCount(chip, n);
    }
    for (const chip of kindChipEls) {
      const k = chip.dataset.kind;
      const n = k === 'all'
        ? PRESETS.filter((p) => matchesCat(p, activeCat) && matchesQuery(p)).length
        : PRESETS.filter((p) => kindOf(p) === k && matchesCat(p, activeCat) && matchesQuery(p)).length;
      setCount(chip, n);
    }
  }

  function applyFilter() {
    for (const chip of chipEls) chip.setAttribute('aria-pressed', chip.dataset.cat === activeCat ? 'true' : 'false');
    for (const chip of kindChipEls) chip.setAttribute('aria-pressed', chip.dataset.kind === activeKind ? 'true' : 'false');
    // 只切组标题和卡片的可见性。chips 自己也带 data-cat，不能进这个循环：
    // 否则点中某个分类后，其余 chips（含「全部」）一并被藏起，筛选就再也没法退出了
    let n = 0;
    for (const g of rendered) {
      let any = false;
      for (const it of g.items) {
        const vis = (activeCat === 'all' || it.cat === activeCat)
          && (activeKind === 'all' || it.kind === activeKind)
          && matchesQuery(it.p);
        it.cardEl.hidden = !vis;
        if (vis) { any = true; n++; }
      }
      // 组标题：本组一张都不剩时也藏掉，否则留下一排空标题当噪音
      g.titleEl.hidden = !any;
    }
    // 什么都没匹配上时给一句话（空网格不说人话，用户会以为页面坏了）
    emptyEl.hidden = n > 0;
    const catText = PRESET_CATS.find((c) => c.id === activeCat) || { label: '其他' };
    const kindLabel = activeKind === 'all' ? '全部坐标系' : (KIND_LABEL[activeKind] || activeKind);
    const q = query ? `（搜索「${query}」）` : '';
    live.textContent = `已筛选「${catText.label} · ${kindLabel}」：显示 ${n} 个预设${q}`;
    // chips 上的数量跟着当前筛选走：切了分类/坐标系，别的选项还剩几条要重算
    updateCounts();
  }
  // 方向键在 chips 间移动焦点（Home/End 到头尾）。chips 是「按下生效」的
  // 按钮组（同导出格式切换），不是单选框，故保持 group + aria-pressed 语义。
  //
  // 方向键只移动焦点、不激活：此前是 next.focus() + next.click()，一次按键
  // 既把焦点挪过去又把那个分类的筛选应用了 —— 视觉焦点所在与实际生效的筛选
  // 从第二个键起就分了家（焦点在 B 上，筛的还是 A），读屏用户更无从对账；
  // 按住方向键还会连珠炮式重算整张画廊的分面计数（每按一次一次 applyFilter）。
  // 想应用筛选就按空格/回车（按钮的原生激活行为，焦点到了哪就是哪个）。
  const onChipKey = (list) => (e) => {
    const keys = { ArrowLeft: -1, ArrowRight: 1 };
    const dir = keys[e.key];
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const target = e.key === 'Home' ? list[0] : list[list.length - 1];
      target?.focus();
      return;
    }
    if (!dir) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement);
    const next = list[(Math.max(i, 0) + dir + list.length) % list.length];
    next.focus();
  };

  // 顶部一行：搜索框 + 组内排序。合成一行是为了省高度 —— 侧栏窄，
  // 筛选区每多占一行，卡片就被往下推一屏（284 条预设本来就长得要滚）。
  const searchInput = h('input', {
    class: 'preset-search', type: 'search', placeholder: '搜索预设…',
    'aria-label': '搜索预设（标题、公式、分类）', autocomplete: 'off', spellcheck: 'false',
  });
  const collator = new Intl.Collator('zh-Hans-CN', { numeric: true });
  const SORTERS = {
    cat: null,                                            // 编排顺序（不排）：常用的已排在前面
    title: (a, b) => collator.compare(a.p.title, b.p.title),
  };
  const sortSel = h('select', { class: 'preset-sort', 'aria-label': '预设排序方式' },
    h('option', { value: 'cat' }, '按编排顺序'),
    h('option', { value: 'title' }, '按名称'),
  );
  const topRow = h('div', { class: 'preset-sort-row preset-search-row' },
    searchInput,
    h('span', { class: 'preset-sort-label' }, '排序'),
    sortSel,
  );
  root.append(topRow);
  offs.push(listen(searchInput, 'input', () => { query = searchInput.value.trim().toLowerCase(); applyFilter(); }));

  // chips 行（分类）：用短名（short），完整名放进 title，鼠标悬停能看全
  const chipsRow = h('div', { class: 'preset-cats', role: 'group', 'aria-label': '按分类筛选预设' });
  for (const c of cats) {
    const chip = h('button', {
      class: 'btn small ghost preset-cat', 'data-cat': c.id,
      'aria-pressed': c.id === 'all' ? 'true' : 'false', title: c.label,
    },
      c.short || c.label, h('span', { class: 'preset-chip-count' }, '0'));
    offs.push(listen(chip, 'click', () => { activeCat = c.id; applyFilter(); }));
    offs.push(listen(chip, 'keydown', onChipKey(chipEls)));
    chipEls.push(chip);
    chipsRow.append(chip);
  }
  chipsRow.append(live);
  root.append(chipsRow);

  // 坐标系筛选行：与上面的分类筛选叠加。两行 chips 各自是「按下生效」的按钮组，
  // 用 data-kind 区别于分类 chips（data-cat），避免互相选中态串台。
  const kindRow = h('div', { class: 'preset-kinds', role: 'group', 'aria-label': '按坐标系筛选预设' });
  // 行首不写「坐标系」三个字：侧栏只有 300px 宽，写上它这一行就多折一次，
  // 末尾孤零零挂一个「3D 29」。行内的直角 / 极坐标 / 参数 / 3D 本身就说得清，
  // 读屏靠 group 的 aria-label（按坐标系筛选预设）。
  const kindAll = h('button', {
    class: 'btn small ghost preset-kind-chip', 'data-kind': 'all', 'aria-pressed': 'true',
    title: '全部坐标系',
  },
    '全部', h('span', { class: 'preset-chip-count' }, '0'));
  offs.push(listen(kindAll, 'click', () => { activeKind = 'all'; applyFilter(); }));
  kindChipEls.push(kindAll);
  kindRow.append(kindAll);
  for (const k of kinds) {
    const chip = h('button', {
      class: 'btn small ghost preset-kind-chip', 'data-kind': k, 'aria-pressed': 'false',
      title: KIND_LABEL[k],
    },
      KIND_SHORT[k] || KIND_LABEL[k], h('span', { class: 'preset-chip-count' }, '0'));
    offs.push(listen(chip, 'click', () => { activeKind = k; applyFilter(); }));
    kindChipEls.push(chip);
    kindRow.append(chip);
  }
  for (const chip of kindChipEls) offs.push(listen(chip, 'keydown', onChipKey(kindChipEls)));
  root.append(kindRow);
  // 初始就把数量填上（此时两行都没筛选：分类数 = 该类总数，坐标系数 = 该类总数）
  updateCounts();

  // 分类内的排序：默认按编排表里的次序（常用的在前，其后按主题聚拢），
  // 也可以按名称重排。排序只移动已有的卡片节点（不重建，KaTeX 不重排、监听不丢）。
  // 坐标系不再是一种排序：它已经是上面那行筛选（能只看某一种坐标系，
  // 而不是把所有卡片挪来挪去自己找）。
  const rendered = [];   // [{ cat, label, titleEl, items: [{ p, cardEl }] }]
  for (const g of groups) {
    const titleEl = h('div', { class: 'group-title preset-group-title', 'data-cat': g.cat ?? '' },
      g.label, h('span', { class: 'preset-group-count' }, String(g.items.length)));
    root.append(titleEl);
    const items = [];
    for (const p of g.items) {
      const tex = p.kind === 'parametric' ? `${p.texts[0]},\\; ${p.texts[1]}` : p.texts[0];
      const texEl = h('div', { class: 'pc-tex' });
      katexTo(texEl, tex);
      // 坐标系做成标题行右侧的小角标：以前是一整行「直角坐标」，占了
      // 一条卡片的五分之一高度，284 张卡片滚下来全是重复的字
      const card = h('div', { class: 'preset-card', role: 'button', tabindex: '0', 'data-cat': catOf(p) ?? '', 'data-kind': kindOf(p) },
        h('div', { class: 'pc-head' },
          h('div', { class: 'pc-title' }, p.title),
          h('span', { class: 'pc-kind' }, KIND_SHORT[p.kind] || p.kind)),
        texEl,
      );
      const use = async () => {
        // 载入会整状态替换公式/参数/视图：编辑过就先确认（Enter 同路）。
        // 措辞跟事实一致：有撤销栈，载入预设之后 Ctrl+Z 能回到载入前
        // （src/ui/panels.js 的契约：「这句话该兑现成『可以撤销』」）。
        // 应用内确认框（dom.js 的 confirmDialog）替代原生 confirm：
        // 样式与主题一致、headless 可测、不会被浏览器静默吞掉。
        if (app._touched && !(await confirmDialog(
          `载入预设「${p.title}」会替换当前全部公式、参数与视图。\n之后可用 Ctrl+Z 撤销。`,
          { title: '载入预设', confirmText: '载入' },
        ))) return;
        app.applyPreset(p); toast(`已载入预设「${p.title}」`, 'ok');
      };
      offs.push(listen(card, 'click', use));
      offs.push(listen(card, 'keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') { e.preventDefault(); use(); }
      }));
      root.append(card);
      items.push({ p, cardEl: card, cat: catOf(p), kind: kindOf(p) });
    }
    rendered.push({ cat: g.cat, label: g.label, titleEl, items });
  }
  // 排序：把每组的卡片按新次序插回该组标题之后（anchor = 下一组的标题）
  const applySort = () => {
    const cmp = SORTERS[sortSel.value] || SORTERS.cat;
    rendered.forEach((g, gi) => {
      // 最后一组没有「下一组的标题」可插：插到 root 末尾会把卡片排到
      // 「没有匹配的预设」那条提示**后面**（提示被挤在组标题与它自己的
      // 卡片之间）。锚点用提示本身，卡片就排在提示前面。
      const anchor = rendered[gi + 1]?.titleEl ?? emptyEl;
      const items = cmp ? [...g.items].sort(cmp) : g.items;
      for (const it of items) root.insertBefore(it.cardEl, anchor);
    });
  };
  offs.push(listen(sortSel, 'change', applySort));

  // 一条也没匹配上时的提示（放在最后：它是「此刻没有卡片」的说明）
  root.append(emptyEl);

  return () => { for (const off of offs) off(); };
}
// ---------- 导出 ----------
const EXPORT_FIELDS = {
  png: [
    { id: 'width', label: '画面宽度（像素）', type: 'select', opts: [['1280', '1280'], ['2048', '2048（推荐）'], ['3200', '3200'], ['4096', '4096']], def: '2048' },
    { id: 'transparent', label: '透明背景', type: 'check', def: false },
  ],
  gif: [
    { id: 'width', label: '画面宽度（像素）', type: 'select', opts: [['480', '480'], ['640', '640（推荐）'], ['800', '800']], def: '640' },
    { id: 'fps', label: '帧率', type: 'select', opts: [['12', '12 fps'], ['15', '15 fps（推荐）'], ['20', '20 fps'], ['24', '24 fps']], def: '15' },
    { id: 'duration', label: '时长（秒，视频总长）', type: 'number', def: null, ph: '默认取动画时长' },
  ],
  mp4: [
    // 档位只写「画面宽」，不写 720p/1080p：导出高度按当前窗口的宽高比算
    // （exportLayout 里 h = cssH × k，cssH/cssW 取自画布实测尺寸），
    // 窗口不是 16:9 时，1280 拿到的就是 1280×746 而不是 1280×720。
    // 写成「720p」会让用户拿到的产物和预期不符——宁可只承诺宽度。
    { id: 'width', label: '画面宽度（像素）', type: 'select', opts: [['960', '960'], ['1280', '1280（推荐）'], ['1920', '1920']], def: '1280' },
    { id: 'fps', label: '帧率', type: 'select', opts: [['24', '24 fps'], ['30', '30 fps（推荐）'], ['60', '60 fps']], def: '30' },
    { id: 'duration', label: '时长（秒，视频总长）', type: 'number', def: null, ph: '默认取动画时长' },
  ],
};

export class ExportDialog {
  constructor(app, root, bodyEl, runBtn, progWrap) {
    this.app = app;
    this.root = root;
    this.body = bodyEl;
    this.run = runBtn;
    this.prog = progWrap;
    this.fill = progWrap.querySelector('.fill');
    this.status = document.getElementById('export-status');
    this.fmt = 'png';
    this.busy = false;
    // 静态控件上的监听：App 销毁后不许再改格式、再触发导出（§135）
    this._offs = [];
    // 表单控件（宽度 / 帧率 / 时长）的监听：随 body 重建，单独记一份
    this._bodyOffs = [];
    root.querySelectorAll('.seg').forEach((b) => {
      this._offs.push(listen(b, 'click', () => {
        if (this.busy) return; // 导出中途改格式：产物会「前半 GIF 后半 MP4」
        root.querySelectorAll('.seg').forEach((x) => {
          x.classList.remove('active');
          // 选中状态只挂在 class 上时，读屏器完全读不出「当前选了哪个格式」。
          // aria-pressed 把同一件事也用无障碍的方式说出来。
          x.setAttribute('aria-pressed', 'false');
        });
        b.classList.add('active');
        b.setAttribute('aria-pressed', 'true');
        this.fmt = b.getAttribute('data-fmt');
        this.renderBody();
      }));
    });
    // 初始选中项同样标出来（PNG 是默认格式）
    root.querySelectorAll('.seg').forEach((x) => {
      x.setAttribute('aria-pressed', x.classList.contains('active') ? 'true' : 'false');
    });
    this._offs.push(listen(runBtn, 'click', () => this.run_()));
    // 窗口尺寸变了，导出高度（按窗口宽高比算）也跟着变：弹层开着时重算一次。
    // 延后一点再算：画布的尺寸是 ResizeObserver 异步刷新的，立刻算拿到的是旧值
    this._onResize = () => {
      const m = document.getElementById('modal-export');
      if (!m || m.hidden) return;
      clearTimeout(this._sizeT);
      this._sizeT = setTimeout(() => this.updateSizeNote(), 80);
    };
    window.addEventListener('resize', this._onResize);
  }

  // App.destroy() 的契约：全局监听不留尾巴。弹层销毁后窗口尺寸再变，
  // 还会跑 updateSizeNote() 去算一个已经脱离文档的 body，并把整个 App 拖住不放
  destroy() {
    window.removeEventListener('resize', this._onResize);
    clearTimeout(this._sizeT);
    clearTimeout(this._closeT);
    for (const off of this._offs || []) off();
    this._offs = [];
    for (const off of this._bodyOffs || []) off();
    this._bodyOffs = [];
  }

  open() {
    clearTimeout(this._closeT); // 上次导出成功的挂起自动关闭，别把刚重开的面板也关掉
    // 冲刷挂起的防抖重编译：面板里的提示（「第 N 条公式有解析错误」「哪些曲线
    // 不在画面上」）读的是 app.compiled，而它是 260ms 防抖后才更新的 ——
    // 刚敲完公式就开面板，看到的是上一次的编译结果（提示与产物对不上）。
    // flush 只在确有挂起调用时才真跑一次（debounce 的规矩），不白重编译。
    this.app.onFormulaInput?.flush?.();
    this.renderBody();
    this.prog.hidden = !this.busy; // 导出进行中重开面板：进度条不许闪没
    openModal('modal-export');
  }

  renderBody() {
    // 上一轮重建出来的表单控件上的监听先拆掉（切格式会整体重建 body）：
    // 元素虽然被摘掉了，但监听还挂在上面；不拆就等于「App 都销毁了，
    // 改一下导出宽度还会跑 updateSizeNote() 去算一个死应用的 body」。
    for (const off of this._bodyOffs || []) off();
    this._bodyOffs = [];
    clear(this.body);
    if (this.fmt === 'mp4' && !videoCodecSupported()) {
      this.body.append(h('p', { class: 'hint' }, '提示：当前浏览器不支持 WebCodecs 硬编码，将使用 MediaRecorder 录制（输出可能为 .webm，可正常播放与转换）。'));
    }
    // 与 play() 的判据一致：只有「画面上看得见的曲线用到的参数开着动画」导出才会动 ——
    // 残留参数（公式已不用、syncParams 不删）与隐藏/暂存曲线的参数都骗不过这个检查
    const vis = this.app.visibleParams();
    const usedAnim = Object.entries(this.app.state.paramCfg).some(([n, c]) => c.animOn && vis.has(n));
    if (this.fmt !== 'png' && !usedAnim) {
      this.body.append(h('p', { class: 'hint' }, '提示：尚未勾选任何参数的「动画」，导出将是静止画面。可到「参数」页勾选，或直接导出 PNG。'));
    }
    // 没编译成功的公式不会出现在导出结果里：屏幕上是一条错误条 + 空曲线，
    // 产物里则直接少一条曲线，用户只会以为「导出把曲线弄丢了」。先说清楚
    const hasContent = (p) => ((p && p.text) || '').trim() || ((p && p.text2) || '').trim();
    const bad = (this.app.compiled || [])
      .map((c, i) => (c && !c.ok && hasContent(c.plot) ? i + 1 : 0))
      .filter(Boolean);
    if (bad.length) {
      this.body.append(h('p', { class: 'hint' },
        `提示：第 ${bad.join('、')} 条公式有解析错误，不会出现在导出结果里（错误在左侧「公式」页的提示条里）。`));
    }
    // 隐藏的曲线（公式页的眼睛开关关掉的）同样不在画面上，也就不会进产物 ——
    // 与「解析错误」「暂存」一样要说清楚，否则用户只会觉得「导出弄丢了一条曲线」
    const hidden = ((this.app.state && this.app.state.plots) || []).filter((p) => p && p.visible === false).length || 0;
    if (hidden) {
      this.body.append(h('p', { class: 'hint' },
        `提示：${hidden} 条曲线被隐藏（公式页的眼睛开关关着），不会出现在导出结果里。`));
    }
    // 暂存的曲线当前不在画面上（切走坐标系时收起的），导出自然也没有
    const parked = (this.app.state && this.app.state.parkedPlots || []).length || 0;
    if (parked) {
      this.body.append(h('p', { class: 'hint' },
        `提示：${parked} 条暂存的曲线（切走坐标系时收起的）当前不在画面上，不会出现在导出结果里。`));
    }
    // 时长与分辨率的语义写在这里（而不是只在帮助里）：这两个参数最容易被
    // 误解成「一个循环有多长」「按新宽度重新排版」，误解后产物就和屏幕对不上。
    // 具体的像素数交给宽度选择框下面的实时说明（.ex-size），这里只讲规则
    this.body.append(h('p', { class: 'hint' }, this.fmt === 'png'
      ? '提示：分辨率按屏幕布局整体放大——留白、线宽、字号随画面一起放大，导出图就是屏幕那张图的高清版。画面高度按当前窗口的宽高比算，实际像素见下方。'
      : `提示：「时长」是视频总长——动画周期 ${this.cycleSec()} 秒、导出 ${this.durSec()} 秒 = 视频里有 ${(this.durSec() / this.cycleSec()).toFixed(1)} 个循环，速度与屏幕一致。分辨率同样按屏幕布局整体放大，实际像素见下方。`));
    // 动态 id（ex-*）：导出表单同一时刻只存在一份（切格式整体重建），不与
    // 视图面板的静态 id 相撞；opts() 按同一张 EXPORT_FIELDS 表逐格式回读
    for (const f of EXPORT_FIELDS[this.fmt]) {
      if (f.type === 'select') {
        const sel = h('select', { id: `ex-${f.id}` });
        for (const [v, label] of f.opts) sel.append(h('option', { value: v }, label));
        sel.value = f.def;
        // label 必须指到控件上（for=id）：不指也不包，读屏器念出来只有
        // 「组合框」「数字输入框」，没有名字 —— 用户听不出这是宽度还是帧率
        this.body.append(h('div', { class: 'field' }, h('label', { for: `ex-${f.id}` }, f.label), sel));
        if (f.id === 'width') {
          this._bodyOffs.push(listen(sel, 'change', () => this.updateSizeNote()));
          // 尺寸说明紧跟在宽度选择框下面：档位只承诺「宽度」，高度是多少
          // 只有算得出。与其在导出后用 toast 补救，不如导出前就把话说清楚。
          // role=status：这段文字是「导出前唯一的体检报告」（实际像素、
          // 预计体积、超限警告），读屏器用户必须能听到它。
          this.body.append(h('p', { class: 'hint ex-size', id: 'ex-size', role: 'status', 'aria-live': 'polite' }));
          // 宽度选择框指向这段说明：读屏器念到「画面宽度」时能顺带听到实际像素
          sel.setAttribute('aria-describedby', 'ex-size');
        }
        if (f.id === 'fps') this._bodyOffs.push(listen(sel, 'change', () => this.updateSizeNote()));
      } else if (f.type === 'check') {
        const chk = h('input', { type: 'checkbox', id: `ex-${f.id}` });
        chk.checked = f.def;
        this.body.append(h('div', { class: 'checks' }, h('label', {}, chk, f.label)));
      } else if (f.type === 'number') {
        const inp = h('input', { type: 'number', id: `ex-${f.id}`, step: '0.5', min: '0.5', max: '60', placeholder: f.ph || '' });
        this.body.append(h('div', { class: 'field' }, h('label', { for: `ex-${f.id}` }, f.label), inp));
        // 时长一改，GIF 的体积预估跟着变
        if (f.id === 'duration') this._bodyOffs.push(listen(inp, 'input', () => this.updateSizeNote()));
      }
    }
    this.updateSizeNote();
  }

  // 表单当前值（时长留空时取动画时长——与 export.js 的兜底一致）
  formValue(id, dflt) {
    const el = this.body.querySelector(`#ex-${id}`);
    if (!el) return dflt;
    const v = parseFloat(el.value);
    return Number.isFinite(v) ? v : dflt;
  }

  // 动画周期（秒）：屏幕上一轮动画的长度。提示里不能写死「6 秒」——
  // 周期是用户可调滑块（0.5–60 秒），预设里也多是 5/7/8/9 秒。
  cycleSec() {
    const d = this.app?.state?.anim?.duration;
    return Number.isFinite(d) && d > 0 ? d : 6;
  }

  // 导出时长（秒）：填了就用填的，没填就用动画周期；夹取范围与 export.js 一致
  durSec() {
    return Math.min(60, Math.max(0.5, this.formValue('duration', this.cycleSec())));
  }

  // 实际导出尺寸：高度按当前窗口的宽高比算（exportLayout 与导出共用同一函数，
  // 这里只读不改），所以窗口一变就得重算
  sizeNoteText() {
    const f = EXPORT_FIELDS[this.fmt].find((x) => x.id === 'width');
    if (!f) return null;
    const target = parseInt(this.formValue('width', 0), 10) || parseInt(f.def, 10);
    if (!Number.isFinite(target) || target <= 0) return null;
    const layout = exportLayout(this.app, target, {
      even: this.fmt !== 'png',                      // PNG 不取偶数（PNG 无编码限制）
      maxPixels: MAX_EXPORT_PIXELS[this.fmt] || 0,
    });
    if (!layout || !layout.w || !layout.h) return null;
    const head = `将导出 ${layout.w}×${layout.h} 像素`;
    const sw = Math.round(this.app?.canvas?.cssW || 0);
    const sh = Math.round(this.app?.canvas?.cssH || 0);
    const tail = layout.w < target - 1
      ? `浏览器画布有像素上限，比 ${target} 宽自动等比缩小`
      : (sw >= 80 && sh >= 80 ? `高度按当前窗口 ${sw}×${sh} 的宽高比算` : '高度按窗口的宽高比算');
    let note = `${head}（${tail}）`;
    // GIF 有体积上限：超了要等导出跑完才报错（export.js 里 throw），
    // 这里提前把预计体积说出来，超限时直接说清怎么办
    if (this.fmt === 'gif') {
      // 夹取范围与 export.js 一致：面板上的输入只是提示，这里要算真值
      const fps = Math.min(30, Math.max(5, this.formValue('fps', 15) || 15));
      // durSec() 与 export.js 同口径：填了就用填的，没填用动画周期；
      // 用户填 0 时按 0.5 秒算（导出时 0 会被夹成 0.5 秒）
      const dur = this.durSec();
      const { frames, delay } = gifTiming(fps, dur);
      const est = gifSizeEstimate(layout.w, layout.h, frames);
      const mb = (est / 1048576).toFixed(0);
      const cap = (GIF_MAX_BYTES / 1048576).toFixed(0);
      // GIF 的帧延时以 10ms 为单位（格式本身的限制），「帧数 × 延时」未必正好等于
      // 面板上填的时长（差值在半个帧延时以内）。不说出来的话，用户量产物才发现
      // 播放时长与填的数字对不上，还以为导出坏了。
      const real = (frames * delay) / 1000;
      const realTxt = `，实际播放 ${real.toFixed(2)} 秒`;
      note = est > GIF_MAX_BYTES
        ? `${head}，但预计 GIF 约 ${mb}MB，超过 ${cap}MB 上限——请调小宽度、缩短时长或降低帧率`
        : `${note}，预计 GIF 约 ${mb}MB（上限 ${cap}MB）${realTxt}`;
    }
    return note;
  }

  updateSizeNote() {
    const el = this.body.querySelector('.ex-size');
    if (!el) return;
    const text = this.sizeNoteText();
    el.textContent = text || '';
    el.hidden = !text;
  }

  opts() {
    const out = {};
    for (const f of EXPORT_FIELDS[this.fmt]) {
      const el = document.getElementById(`ex-${f.id}`);
      if (!el) continue;
      if (f.type === 'number') {
        // min/max 只是浏览器提示，不拦程序化取值：敲 100 会被 export.js 静默夹成
        // 60 秒产物、界面零提示——与全应用「拒绝+原因+回填」的既定风格相悖，就地夹取并说明
        let v = parseFloat(el.value);
        if (Number.isFinite(v) && (v < 0.5 || v > 60)) {
          v = Math.min(60, Math.max(0.5, v));
          el.value = String(v);
          toast(`时长需在 0.5–60 秒之间，已夹到 ${v} 秒`, 'error');
        }
        out[f.id] = Number.isFinite(v) ? v : undefined;
        continue;
      }
      out[f.id] = f.type === 'check' ? el.checked : (f.id === 'width' ? parseInt(el.value) : parseFloat(el.value));
    }
    return out;
  }

  progress(p, msg) {
    this.prog.hidden = false;
    this.fill.style.width = `${Math.round(p * 100)}%`;
    // 进度条本身也要能被读屏器念出百分比（role/aria-valuenow 在 index.html 上）
    const bar = this.fill.parentElement;
    if (bar) bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    this.status.textContent = msg ?? `${Math.round(p * 100)}%`;
  }

  // 导出中：把焦点收回弹层内。禁用「开始导出」按钮会把焦点甩到 body ——
  // 模态的 Tab 焦点陷阱挂在弹层上（keydown 冒泡），焦点一旦跑到 body，
  // Tab 就能走到遮罩后面的界面（Enter 触发「载入预设」「重置视图」…），
  // 产物会「前半公式 A 后半公式 B」。_lock 只挡「关掉弹层」，挡不住键盘摸到后面。
  keepFocusInModal() {
    const m = document.getElementById('modal-export');
    const card = m && m.querySelector('.modal-card');
    if (!card) return;
    try { card.focus({ preventScroll: true }); } catch { card.focus(); }
  }

  async run_() {
    if (this.busy) return;
    this.busy = true;
    // 上一次导出成功的「600ms 后自动关弹层」定时器还挂着的话，
    // 它会在这次导出进行中触发 closeModal → 弹层拒绝关闭并弹一句
    // 「正在导出，请稍候…」，盖在导出提示上。先取消。
    clearTimeout(this._closeT);
    this.run.disabled = true;
    // 导出中：格式按钮点不动，但要说清「为什么点不动」（aria-disabled）
    this.root.querySelectorAll('.seg').forEach((b) => b.setAttribute('aria-disabled', 'true'));
    // 导出循环逐帧现读 app.state/compiled/tok 且中途让出主线程：
    // ① 锁住本弹层（✕/遮罩/Esc 全部失效，模态焦点陷阱让用户无法触达其余 UI），
    // 否则关掉窗口应用立刻可交互，产物会「前半公式A后半公式B」；
    // ② 冲刷挂起的防抖重编译（敲完最后一个字符 260ms 内点导出的场景），
    // 让整次导出都基于最终公式。
    const modalEl = document.getElementById('modal-export');
    if (modalEl) modalEl._lock = true;
    // 应用侧的导出锁：主循环不再重画屏幕（省 CPU 给编码），撤销/重做与
    // 分享链接还原也被挡住。PNG 路径不经过 frameGen，锁必须由这里兜住。
    const prevInExport = this.app._inExport;
    this.app._inExport = true;
    this.keepFocusInModal();
    // wasPlaying 用 let 且在 try 外取初值：flush 抛错时 finally 仍能安全读到它
    let wasPlaying = this.app.state.anim.playing;
    try {
      // 冲刷挂起的防抖重编译（敲完最后一个字符 260ms 内点导出的场景），
      // 让整次导出都基于最终公式。
      // 这一句必须在 try **里面**：放在 try 外时它一抛错，finally 不会执行 ——
      // 弹层的 _lock 与按钮的 disabled 留在原处，而 closeModal 见到 _lock 就
      // 拒绝关闭（✕ / 遮罩 / Esc 全部失效），整个应用卡在一层关不掉的模态框里，
      // 只能刷新页面才能恢复。
      this.app.onFormulaInput.flush();
      wasPlaying = this.app.state.anim.playing;
      if (this.fmt === 'png') {
        this.progress(0.3, '正在渲染…');
        await exportPng(this.app, this.opts());
        this.progress(1, '完成');
        toast('PNG 已导出', 'ok');
      } else if (this.fmt === 'gif') {
        if (wasPlaying) this.app.pause();
        const bytes = await exportGif(this.app, this.opts(), (p) => this.progress(p, `GIF ${Math.round(p * 100)}%`));
        // 报实际体积：面板里的体积是按系数估的，真实大小只有导出完才知道
        const mb = (bytes / 1048576).toFixed(1);
        toast(bytes > GIF_MAX_BYTES
          ? `GIF 已导出（实际 ${mb}MB，超过 ${(GIF_MAX_BYTES / 1048576).toFixed(0)}MB 上限）`
          : `GIF 已导出（${mb}MB）`, 'ok');
      } else {
        if (wasPlaying) this.app.pause();
        this.progress(0.02, '准备编码器…');
        const ext = await exportMp4(this.app, this.opts(), (p) => this.progress(p, `编码 ${Math.round(p * 100)}%`));
        toast(ext === 'webm' ? '视频已导出（webm 格式）' : 'MP4 已导出', 'ok');
      }
      this._closeT = setTimeout(() => closeModal(document.getElementById('modal-export')), 600);
    } catch (e) {
      console.error(e);
      toast(`导出失败：${String(e?.message || e).slice(0, 80)}——可尝试更换格式、调小尺寸或缩短时长`, 'error');
      this.progress(0, '失败');
    } finally {
      this.busy = false;
      this.run.disabled = false;
      this.root.querySelectorAll('.seg').forEach((b) => b.removeAttribute('aria-disabled'));
      if (modalEl) modalEl._lock = false; // 先解锁，成功路径上 600ms 后的自动 closeModal 才能生效
      this.app._inExport = prevInExport;
      if (wasPlaying) this.app.play();
      // 焦点回到「开始导出」上：导出结束后用户能直接再点一次或 Tab 出去
      try { this.run.focus({ preventScroll: true }); } catch { /* 忽略 */ }
    }
  }
}

// ---------- 帮助 ----------
// 弹层只放上手必需与易误解的点；完整语法与行为边界在仓库 docs/（syntax/features/animation/export）
export function buildHelp(root) {
  clear(root);
  root.innerHTML = `
  <p class="help-lead">写公式 → 调参数 → 播动画 → 存结果，四步就够了。下面按卡片分块捡你需要的看。</p>

  <ol class="help-steps">
    <li class="help-step"><span class="help-step-no">1</span><p><strong>写公式</strong>　左侧「公式」页输入表达式，LaTeX 与普通写法都能用</p></li>
    <li class="help-step"><span class="help-step-no">2</span><p><strong>调参数</strong>　到「参数」页拖滑块，公式里的字母自动变成滑块</p></li>
    <li class="help-step"><span class="help-step-no">3</span><p><strong>播动画</strong>　勾上参数的「动画」，按 <kbd>空格</kbd> 开始播放</p></li>
    <li class="help-step"><span class="help-step-no">4</span><p><strong>存结果</strong>　点「导出」存 GIF / MP4 / PNG，或「分享」把链接发给对方</p></li>
  </ol>
  <p class="help-tip">想先看效果？「预设」页签有现成例题，点一张卡片即可载入，载入后仍可 <kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销。</p>

  <div class="help-cols">
    <section class="help-card">
      <h4>公式怎么写</h4>
      <div class="help-syntax">
        <p class="hs-tag">LaTeX 写法</p>
        <p class="hs-code"><code>\\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}</code></p>
        <p class="hs-note">含反斜杠命令时按 LaTeX 解析</p>
      </div>
      <div class="help-syntax">
        <p class="hs-tag">普通写法</p>
        <p class="hs-code"><code>A sin(omega x) e^(-0.2x)</code></p>
        <p class="hs-note">支持隐式乘法：<code>2x</code>、<code>A sin x</code></p>
      </div>
      <p>自变量由坐标系决定：直角坐标 <code>x</code>、极坐标 <code>\\theta</code>、参数方程 <code>t</code>、3D 曲面 <code>x</code> 与 <code>y</code>；
      公式里其余字母都会变成可调参数。</p>
      <p>左端可以写 <code>y = …</code> 或 <code>f(x) = …</code>；参数方程在同一个输入框里写两行——第一行 <code>x(t)</code>、第二行 <code>y(t)</code>。</p>
      <details class="help-more">
        <summary>「公式」页下方的符号键盘能插什么？</summary>
        <p>点一下就把常用记号插到光标处：分式、根号、上下标、各类定界符、三角与反三角、对数与幂函数、标注（<code>\\hat</code> <code>\\bar</code> <code>\\vec</code>）、关系与逻辑、运算符、全部希腊字母。鼠标悬停每个键能看到它插入的写法。</p>
      </details>
    </section>

    <section class="help-card">
      <h4>视图与画布</h4>
      <p><strong>视图跟着公式走</strong>：顶栏只列这条公式画得出的坐标系，画不出的收在「更多视图」里；带 ★ 的是更贴切、但当前也能画的推荐，点一下即可切过去。</p>
      <p>画布上：拖拽平移，滚轮（或双指捏合）缩放，双击重置，悬停曲线可看数值。
      3D 曲面可拖拽旋转，或勾「自动旋转」。</p>
      <p><strong>「自动适配 y」</strong>（图形页的勾选框）让 y 范围跟着曲线走：改公式、调参数、播放时窗口自动撑到刚好包住曲线。拖动画布、滚轮缩放或手改范围都会把它关掉（窗口改由你接管），勾回来即恢复跟随；「自动适配」按钮是立即按当前曲线重适配一次。</p>
      <p>「等比例轴」让 x、y 的单位长度一致（圆不会被拉成椭圆），此时显示范围会自动撑开以容纳整条曲线。</p>
    </section>

    <section class="help-card">
      <h4>参数与曲线</h4>
      <p>参数页顶部可按名称筛选滑块（<kbd>Esc</kbd> 清空）；「全部动画 / 停用动画」只对画面上用到的参数生效，「全部复位」则把所有参数都复位到区间中值。</p>
      <p>参数值总落在滑块步长的网格上；改了上下限或步长，数值会自动对齐到新的网格。</p>
      <p>每条曲线右侧可复制、隐藏、删除，最多 12 条；切到参数方程或 3D 时，多余的曲线自动暂存，切回即恢复。</p>
    </section>

    <section class="help-card">
      <h4>动画</h4>
      <p>勾上参数的「动画」，播放时它从当前值出发在区间内往返：「循环往复」走满下限 ↔ 上限，「单程折返」只在当前值 ↔ 上限之间往返。</p>
      <p>「相位」把某个参数的波形整体平移，用来错开多个参数的节奏；「倒放」让整条时间轴反向展开，波形形状不变。</p>
      <p>「图形」页的<strong>轨迹拖影</strong>可选渐隐残影或累积保持，导出 GIF / MP4 时会一并带上。</p>
    </section>

    <section class="help-card">
      <h4>导出与分享</h4>
      <p>导出可选 PNG 静帧、GIF 动图、MP4 视频（浏览器不支持编码时回退 WebM）。</p>
      <p>面板里的「时长」是<strong>视频总长</strong>，不是单个循环的长度；分辨率按屏幕布局整体放大，面板会实时写出实际像素。</p>
      <p>「分享」复制一条含公式、参数与视图的链接，对方打开即还原；你的编辑也会自动存在本地，刷新不丢。</p>
    </section>
  </div>

  <section class="help-card help-full">
      <h4>快捷键</h4>
      <table>
        <thead><tr><th>按键</th><th>作用</th><th>按键</th><th>作用</th></tr></thead>
        <tbody>
          <tr><td><kbd>空格</kbd></td><td>播放 / 暂停</td><td><kbd>←</kbd> <kbd>→</kbd></td><td>快退 / 快进 5%</td></tr>
          <tr><td><kbd>R</kbd></td><td>重置视图</td><td><kbd>T</kbd></td><td>切换主题</td></tr>
          <tr><td><kbd>E</kbd></td><td>导出</td><td><kbd>H</kbd> / <kbd>?</kbd></td><td>帮助</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>撤销</td><td><kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>重做</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>关闭弹层</td><td><kbd>双击画布</kbd></td><td>重置视图</td></tr>
        </tbody>
      </table>
      <p>点一下画布让它获得焦点后，还可用：<kbd>Shift</kbd>+方向键平移（3D 为旋转视角）、<kbd>+</kbd> / <kbd>-</kbd> 缩放、<kbd>0</kbd> 重置视图。</p>
  </section>

  <div class="help-foot">开发者：关济寰 <a href="https://www.guanjihuan.com/about" target="_blank" rel="noopener">https://www.guanjihuan.com/about</a></div>`;
}
