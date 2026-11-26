// 公式输入面板：多曲线列表 + KaTeX 实时预览 + 符号键盘
import { h, clear, katexTo, toast, listen } from './dom.js';
import { autoGrow } from './keypad.js';
import { uid, SINGLE_PLOT_KINDS } from '../app/state.js';
import { splitLines, paramExprs } from '../app/model.js';
import { dashPlan } from '../render/theme.js';

// 每种坐标系下输入框上方的提示行。
// 参数方程是唯一「一个框两式」的坐标系：第一行 x(t)、第二行 y(t)。
const KIND_META = {
  cartesian: { prefix: 'y =', ph: 'A\\sin(\\omega x)\\,e^{-ax}  或  sin(x)/x' },
  polar: { prefix: 'r =', ph: '1 + \\cos(k\\theta)' },
  parametric: { prefix: '两行：第一行 x(t)，第二行 y(t)', ph: '\\cos(t)\n\\sin(t)' },
  surface: { prefix: 'z =', ph: 'a\\cos\\left(k\\sqrt{x^2+y^2}\\right)' },
};

export class PlotsPanel {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.items = new Map(); // plotId → { textarea(s), badge, preview, errEl, swatch }
    this.activeInput = null;
    this._destroyed = false;
    this._offs = [];      // 本轮重建挂的监听（元素随重建被丢弃，拆卸只为契约干净）
    this._rootOffs = [];  // 挂在列表容器上的长期监听（focusin 委托）
    this.build();
  }

  build() {
    if (this._destroyed) return;   // 销毁后不再重建（重建等于把拆掉的监听挂回来）
    // 上一轮的监听先拆掉：重建会把整列元素换掉，监听器跟着旧节点一起走，
    // 但「App 建立的监听不留尾巴」是硬约定（App.destroy 契约），
    // 留着就等于销毁后还能改状态、写存档。
    for (const off of this._offs) off();
    this._offs = [];
    clear(this.root);
    this.items.clear();
    const meta = KIND_META[this.app.state.kind];
    for (const [i, plot] of this.app.state.plots.entries()) {
      this.root.append(this.makeItem(plot, i, meta));
    }
  }

  makeItem(plot, index, meta) {
    const errEl = h('div', { class: 'f-error' });
    const badge = h('span', { class: 'mode-badge', hidden: true });
    const preview = h('div', { class: 'f-preview' });
    // 色板只有 8 槽、曲线可达 12 条：撞色（自动配色超出色板，或用户手动改色）
    // 时，画布上靠虚线区分（见 render/theme.js 的 dashPlan）。
    // 色块上补一句提示，别让用户对着两个一样的色块猜；具体是否虚线由
    // updateSwatches 按当前配色算出来写回
    // 无障碍名要带上曲线序号：最多 12 条曲线，每行四个同名控件，
    // 读屏用户在控件列表里分不清是哪一条（公式框的 aria-label 已是这个做法）
    const swatch = h('button', {
      class: 'swatch',
      title: '点击更换颜色',
      'aria-label': `更换第 ${index + 1} 条曲线的颜色`,
    });
    this._offs.push(listen(swatch, 'click', () => {
      const n = this.app.tok.series.length;
      plot.colorIdx = ((plot.colorIdx ?? index) + 1) % n;
      this.updateSwatches();
      // 轨迹层里存的是旧像素：改色后必须清掉，否则残影还是旧颜色
      // （轨迹模式选「累积保持」时残影永不淡，旧颜色会一直挂在屏幕上）
      this.app.canvas.clearTrail();
      this.app.rerender();
      this.app.dirty();
    }));
    // 用内联 SVG 而不是 emoji，避免系统缺少 emoji 字体时出现方块
    const EYE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>';
    const visBtn = h('button', { title: '显示 / 隐藏', class: 'vis', 'aria-label': `显示或隐藏第 ${index + 1} 条曲线`, 'aria-pressed': String(plot.visible), html: EYE_SVG });
    this._offs.push(listen(visBtn, 'click', () => {
      plot.visible = !plot.visible;
      visBtn.classList.toggle('off', !plot.visible);
      visBtn.setAttribute('aria-pressed', String(plot.visible));
      // 轨迹层叠在主线层之上：隐藏曲线后它在 trail 上的历史残影像素必须清，
      // 否则「隐藏了却还看得见」
      this.app.canvas.clearTrail();
      // 可见性是 autoFit 的输入（隐藏最陡曲线后窗口应缩回）：
      // valuesChanged 在非播放态直接重适配 + 重画 + 落盘；
      // 播放态由 loop 里的指纹（含可见性位）下一帧接住
      this.app.valuesChanged();
    }));
    visBtn.classList.toggle('off', !plot.visible);
    const rmBtn = h('button', { title: '删除此曲线', 'aria-label': `删除第 ${index + 1} 条曲线` }, '✕');
    // 只剩一条时禁用而非静默无效：点了没反应是最糟糕的反馈
    if (this.app.state.plots.length <= 1) { rmBtn.disabled = true; rmBtn.title = '至少保留一条曲线'; }
    this._offs.push(listen(rmBtn, 'click', () => {
      const st = this.app.state;
      if (st.plots.length <= 1) return;
      st.plots = st.plots.filter((p) => p.id !== plot.id);
      this.app.structuralChange();
    }));

    // 复制：把当前公式再插一条（改参数做对比实验时很常见：
    // 「同一条公式，A=1 与 A=2 画在一起」）
    const COPY_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/></svg>';
    const copyBtn = h('button', { title: '复制这条曲线', 'aria-label': `复制第 ${index + 1} 条曲线`, html: COPY_SVG });
    this._offs.push(listen(copyBtn, 'click', () => {
      const st = this.app.state;
      // 参数方程/曲面只显示第一条曲线，复制出来的第二条永远看不见
      if (SINGLE_PLOT_KINDS.has(st.kind)) { toast('此坐标系只显示一条曲线，无法复制', 'error'); return; }
      if (st.plots.length >= 12) { toast('最多 12 条曲线：请先删除一部分', 'error'); return; }
      const idx = st.plots.findIndex((p) => p.id === plot.id);
      if (idx < 0) return;
      const src = st.plots[idx];
      // 不复制 colorIdx：复制品按位置自动配色，两条曲线才能一眼分清
      st.plots.splice(idx + 1, 0, { id: uid(), text: src.text, text2: src.text2, visible: src.visible });
      // 与「添加曲线」同走结构变化链（含重编译）：只重建面板会让 compiled
      // 少一条，autoFit 的采样与指纹会漏算新曲线
      this.app.structuralChange(false);
    }));

    // 「粘回」：把预览里的公式（LaTeX 源）原样写回输入框。
    // 预览是 KaTeX 渲染出来的结果，光看渲染没法复制公式源文本 ——
    // 文档承诺的「预览可原样粘回输入框」此前没有任何入口，这条承诺兑现不了。
    // 写回的是 ast2latex 的产物：解析出的值不变，多参函数的实参会自动补上
    // 分组括号（回灌通道与 ast2latex 是同一套，粘回去照样解析得出来）。
    const backBtn = h('button', {
      class: 'back', hidden: true,
      title: '把预览里的公式（LaTeX）写回输入框',
      'aria-label': `把第 ${index + 1} 条曲线的预览公式写回输入框`,
    }, '粘回');
    this._offs.push(listen(backBtn, 'click', () => {
      const rec = this.items.get(plot.id);
      const payload = rec?.backPayload;
      const ta = rec?.item?.querySelector('.f-input');
      if (!rec || !payload || !ta) return;
      ta.value = payload;
      this.writeBox(plot, payload);
      autoGrow(ta);
      this.app.onFormulaInput();
      ta.focus();
      toast('已把预览里的公式写回输入框', 'ok');
    }));

    const mkArea = () => {
      const ta = h('textarea', {
        class: 'f-input', rows: '1', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
        placeholder: meta.ph,
        // 无障碍名要指明是哪一条：所有曲线的输入框都叫「公式」的话，
        // 读屏用户在多曲线之间分不清自己在编辑哪一条
        'aria-label': `第 ${index + 1} 条曲线的公式`,
      });
      ta.value = this.boxValue(plot);
      this._offs.push(listen(ta, 'input', () => {
        this.writeBox(plot, ta.value);
        autoGrow(ta);
        this.app.onFormulaInput();
      }));
      this._offs.push(listen(ta, 'focus', () => { this.activeInput = ta; }));
      this._offs.push(listen(ta, 'keydown', (e) => {
        // 回车 = 立即确认（绕过防抖），否则输入框失焦后还要再等 260ms 才重编译。
        // 参数方程视图里回车要能换行（两式写法），那里改成 Ctrl/Cmd+Enter 确认。
        if (e.key === 'Enter' && this.app.state.kind === 'parametric') {
          if (e.ctrlKey || e.metaKey) { e.preventDefault(); ta.blur(); this.app.onFormulaInput.flush(); }
          return;
        }
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ta.blur(); this.app.onFormulaInput.flush(); }
      }));
      return ta;
    };

    const parts = [];
    // 前缀（"y =" / "x(t)"）是给人看的提示，不是表单控件的标签：
    // 用 <label> 但既不 for 也不包着控件 → 它是条孤儿标签
    //（读屏会念出来却指不到任何东西）。改成 <span>，语义就对了。
    parts.push(h('div', { class: 'f-prefix' }, h('span', {}, meta.prefix)));
    parts.push(mkArea());

    const item = h('div', { class: 'plot-item', 'data-id': plot.id },
      h('div', { class: 'plot-head' }, swatch,
        h('span', { class: 'plot-title' }, `${kindName(this.app.state.kind)} ${index + 1}`),
        badge,
        h('span', { class: 'plot-tools' }, backBtn, visBtn, copyBtn, rmBtn)),
      ...parts, preview, errEl,
    );
    requestAnimationFrame(() => item.querySelectorAll('.f-input').forEach((t) => autoGrow(t)));
    this.items.set(plot.id, { swatch, badge, preview, errEl, item, backBtn, backPayload: '' });
    this.bindKeypadFocus();
    return item;
  }

  // 输入框里的文本 ↔ state 里的 text / text2
  //
  // 参数方程视图：一个框两式（第一行 x(t)、第二行 y(t)）；
  // 其余视图：一个框一式 —— 换行只是排版，编译时折成空格。
  // 这样四种坐标系共用同一个输入框，视图的差别交给顶栏的选择器
  // （见 app/detect.js 的自动判定）。
  boxValue(plot) {
    if (this.app.state.kind === 'parametric') {
      const [t1, t2] = paramExprs(plot);
      // 文本里已经写成两行时以文本为准（那多半是用户刚敲的）
      if (splitLines(plot.text).length >= 2) return plot.text;
      return t2 ? t1 + '\n' + t2 : t1;
    }
    return plot.text || '';
  }

  writeBox(plot, v) {
    if (this.app.state.kind === 'parametric') {
      const lines = String(v).split(/\r?\n/);
      plot.text = lines[0] ?? '';
      plot.text2 = lines.slice(1).join('\n');
    } else {
      // text2 不动：切到直角坐标后编辑主式，不该把还留在暂存位的 y(t) 抹掉
      plot.text = v;
    }
  }

  // 焦点委托挂在列表容器上（一次性）：重建列表也不失效，
  // 记录最后一个聚焦的公式输入框，作为符号键盘的插入目标
  bindKeypadFocus() {
    if (this._focusBound) return;
    this._focusBound = true;
    this._rootOffs.push(listen(this.root, 'focusin', (e) => {
      if (e.target.classList?.contains('f-input')) this.activeInput = e.target;
    }));
  }

  updateSwatches() {
    const plots = this.app.state.plots;
    const n = this.app.tok.series.length;
    // 线型分配与画布完全一致（同一个 dashPlan）：按「实际用色」分组，
    // 同色的一组里第 1 条实线、其余各配一条不同的虚线。
    // 手动改色造成撞色时，被撞的那条会自动变成虚线，色块也跟着断续显示
    const slots = plots.map((p, i) => (p.colorIdx ?? i) % n);
    const dashes = dashPlan(slots);
    plots.forEach((p, i) => {
      const rec = this.items.get(p.id);
      if (!rec) return;
      const color = this.app.tok.series[slots[i]];
      const dashed = !!dashes[i];
      // 与前面某条同色的曲线：色块画成断续的，和画布上的虚线对应
      rec.swatch.style.background = dashed
        ? `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 7px)`
        : color;
      rec.swatch.title = dashed
        ? '点击更换颜色（此曲线与前面某条同色，用虚线区分）'
        : '点击更换颜色';
      rec.swatch.setAttribute('aria-label', dashed
        ? `更换第 ${i + 1} 条曲线的颜色（此曲线用虚线与同色曲线区分）`
        : `更换第 ${i + 1} 条曲线的颜色`);
    });
  }

  refreshResults(compiled) {
    this.app.state.plots.forEach((p, i) => {
      const rec = this.items.get(p.id);
      const c = compiled[i];
      if (!rec || !c) return;
      const empty = c.results.every((x) => x.empty);
      const errMsg = c.error?.msg || c.results.find((x) => x.error)?.error?.msg || null;
      rec.item.classList.toggle('invalid', !empty && !!errMsg);
      if (empty) {
        rec.badge.hidden = true;
        clear(rec.preview);
        rec.errEl.textContent = '';
        rec.backBtn.hidden = true;
        rec.backPayload = '';
        return;
      }
      // 有解析成功的部分就先显示预览，错误信息另行提示
      const okPart = c.results.find((x) => x.ok);
      if (okPart) {
        rec.badge.hidden = false;
        rec.badge.textContent = okPart.mode === 'latex' ? 'LaTeX' : '普通';
        katexTo(rec.preview, okPart.latex || '');
        // 「粘回」写回的是 LaTeX 源（普通写法的公式也照样能写成 LaTeX，
        // 粘回去照样解析得出来 —— 值不变）
        let payload = okPart.latex || '';
        if (c.kind === 'parametric' && okPart.role === 'x') {
          const ry = c.results[1];
          if (ry.ok && ry.latex) {
            katexTo(rec.preview, `${okPart.latex},\; ${ry.latex}`);
            // 参数方程的输入框是两行（第一行 x 式、第二行 y 式）
            payload = `${okPart.latex}\n${ry.latex}`;
          }
        }
        rec.backPayload = payload;
        rec.backBtn.hidden = !payload;
      } else {
        rec.badge.hidden = true;
        clear(rec.preview);
        rec.backPayload = '';
        rec.backBtn.hidden = true;
      }
      rec.errEl.textContent = errMsg || '';
    });
  }

  // App 销毁时拆掉公式栏上的监听：
  // 不拆的话，销毁后再点色块 / 眼睛 / 删除 / 复制，或用符号键盘插一个符号，
  // 仍会改状态并触发落盘 —— 把死应用的存档覆盖掉（§135 契约）。
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const off of this._offs) off();
    for (const off of this._rootOffs) off();
    this._offs = [];
    this._rootOffs = [];
    this.items.clear();
    this.activeInput = null;
  }

  structuralChange() {
    // 重建会替换全部 textarea：旧 activeInput 指向已从 DOM 摘除的节点，
    // 之后符号键盘往死节点里写值 —— state 更新了但屏幕永远不刷新
    // 聚焦元素也随行一起被换掉（删除/复制的按钮就是触发重建的那个按钮）：
    // 不接住的话焦点掉回 <body>，下一次 Tab 得从文档开头重新走一遍。
    // 记下「焦点原来在哪一行哪个控件」，重建后搬到对应新行。
    const doc = this.root.ownerDocument;
    const prevFocus = doc.activeElement;
    let focusRow = -1, focusSel = '';
    if (prevFocus && prevFocus !== doc.body) {
      const row = prevFocus.closest?.('.plot-item');
      if (row) {
        focusRow = [...this.root.children].indexOf(row);
        // 控件类别（删除/复制/眼睛/色块/输入框/粘回）：新行里找同名者接住焦点
        focusSel = ['textarea.f-input', '.swatch', '.vis', '.back']
          .find((sel) => prevFocus.matches?.(sel)) || '';
        // 删除/复制按钮没有稳定 class：按 aria-label 的动词前缀认
        if (!focusSel) {
          const lbl = prevFocus.getAttribute?.('aria-label') || '';
          focusSel = lbl.includes('删除') ? 'button[title="删除此曲线"]'
            : lbl.includes('复制') ? 'button[title="复制这条曲线"]' : '';
        }
      }
    }
    if (this.activeInput && !this.activeInput.isConnected) this.activeInput = null;
    this.items.clear();
    this.build();
    this.updateSwatches();
    // 重建后用最新编译结果填充预览/错误（recompile 在重建前跑过一次，新项还没拿到）
    if (this.app.compiled?.length) this.refreshResults(this.app.compiled);
    // 焦点还原：原来聚焦的行还在 → 聚到新行里同类控件；行没了（删除）→
    // 聚到同位置那一行，行号也超了 → 最后一行。没有行（全空）→ 放手。
    if (focusRow >= 0 && focusSel) {
      const rows = [...this.root.children];
      const target = rows[Math.min(focusRow, rows.length - 1)];
      const el = target?.querySelector(focusSel);
      if (el) { try { el.focus(); } catch { /* 不可聚焦就放手 */ } }
    }
  }
}

function kindName(kind) {
  return { cartesian: '曲线', polar: '极径', parametric: '参数', surface: '曲面' }[kind] || '曲线';
}

