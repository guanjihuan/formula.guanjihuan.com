// 参数面板（自动生成滑块）+ 视图范围 + 样式 + 动画设置
import { h, clear, fmtVal, katexTo, toast, listen } from './dom.js';
import { GREEK, prettyName, greekTex } from '../render/util.js';
import { setAnchor, waveSnapshot, morphAnchors, morphAnchor } from '../app/anim.js';
import { snapParamValue } from '../app/state.js';
import { autoFit } from '../app/model.js';
import { History } from '../app/history.js';
import { wireLayout } from './layout.js';

// 参数值/范围的数量级上限：与 state.js 存档清洗 num() 的 ±1e12 保持一致，
// UI 放进来的值必须能原样活过一次「保存 → 刷新」，否则改回页面时悄悄变数
const PARAM_LIMIT = 1e12;

export class ParamPanel {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    // 工具条（筛选框 / 批量按钮）是静态 HTML，滑块列表单独一个容器：
    // 列表重建（参数增删）不该把用户正在输入的筛选词一起冲掉
    this.items = root.querySelector('#param-items') || root;
    this.names = [];
    this.used = new Set();
    this.refs = null; // build 时捕获的 cfg 对象（身份比对用，见 sync）
    this.filter = '';  // 参数筛选词（名称子串，忽略大小写）
    this._banner = null;
    // 范围面板（⚙ 里的下限/上限/步长）里控件的 id：标签要用 for 指过去，
    // 否则「下限」那几个字只是悬着的文字（点它不聚焦输入框，读屏也指不到控件）。
    // id 按「参数名 + 字段」稳定生成：面板重建时 id 不变，标签指向不漂。
    this._advIds = new Map();
    // 静态控件上的监听（筛选框 / 批量按钮）由面板自己记着，
    // destroy() 时一并拆掉：App 都销毁了，界面不该还能改状态（§135）
    this._offs = [];
    this._destroyed = false;
    this.bindToolbar();
  }

  // 筛选框 + 批量操作（参数最多 48 个，逐条勾选/复位太慢）
  bindToolbar() {
    const f = document.getElementById('param-filter');
    if (f) {
      this._offs.push(listen(f, 'input', () => { this.filter = f.value; this.applyFilter(); }));
      // Esc 清空筛选（输入框里按 Esc 通常意味着「放弃这次输入」）
      this._offs.push(listen(f, 'keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        f.value = ''; this.filter = ''; this.applyFilter();
      }));
    }
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) this._offs.push(listen(el, 'click', fn));
    };
    // 批量动作只作用于「当前画面上看得见的曲线真正用到」的参数：给没被引用的
    // 参数（或被隐藏/暂存曲线的参数）开动画不会让画面动起来，只会让人以为功能坏了
    const usedCfgs = () => this.names
      .filter((n) => this.used.has(n))
      .map((n) => this.app.state.paramCfg[n])
      .filter(Boolean);
    on('btn-anim-all', () => {
      const cfgs = usedCfgs();
      // 只作用于「当前画面上看得见的曲线」用到的参数：给隐藏/暂存曲线的参数
      // 开动画，画面纹丝不动，只会让用户以为按钮坏了
      if (!cfgs.length) { toast('当前画面上没有可动画的参数', 'error'); return; }
      let n = 0;
      for (const cfg of cfgs) {
        if (cfg.animOn) continue;
        cfg.animOn = true;
        // 与面板上勾选动画同义：把时间原点锚在当前进度，启用瞬间曲线不跳变
        setAnchor(cfg, this.app.state.anim.progress);
        n++;
      }
      this.app.valuesChanged();
      toast(n ? `已为 ${n} 个参数开启动画` : '当前画面用到的参数都已开启动画', 'ok');
    });
    on('btn-anim-none', () => {
      // 与「全部动画」同口径：只作用于画面上用到的参数。
      // 以前这里遍历整个 paramCfg（连隐藏曲线与「未使用」的参数一起关），
      // 而帮助里写的是「只对画面上用到的参数生效」——两处对不上，
      // 用户按一下就把看不见的曲线的动画也关了。
      let n = 0;
      for (const cfg of usedCfgs()) {
        if (!cfg.animOn) continue;
        cfg.animOn = false; n++;
      }
      this.app.valuesChanged();
      toast(n ? `已关闭 ${n} 个参数的动画` : '当前画面上没有开启动画的参数', 'ok');
    });
    on('btn-param-reset', () => {
      // 「全部复位」复位的是**全部**参数（含当前公式没用到的）——
      // 按钮名字与 e2e 自检都按这个口径写。没用到的参数复位了也无害，
      // 下次公式里再出现它时值是从中值起步的。
      let n = 0;
      for (const name of this.names) {
        const cfg = this.app.state.paramCfg[name];
        if (!cfg) continue;
        cfg.v = snapParamValue(cfg, (cfg.min + cfg.max) / 2);
        setAnchor(cfg, this.app.state.anim.progress);
        n++;
      }
      this.app.valuesChanged();
      toast(`已把 ${n} 个参数复位到区间中值`, 'ok');
    });
  }

  // usedNames：当前公式真正用到的参数。
  // 传 undefined 表示「没给信息」→ 全部当作已用；传空数组表示「当前公式一个参数都没用」
  // → 所有滑块都要标「未用」（这两种情况必须区分，否则公式改成无参表达式后旧参数会伪装成在用）
  sync(usedNames) {
    if (this._destroyed) return;
    const pc = this.app.state.paramCfg;
    const names = Object.keys(pc).sort();
    const used = new Set(usedNames ? usedNames : names);
    const sameUsed = used.size === this.used.size && [...used].every((n) => this.used.has(n));
    // 名字集合相同不代表对象相同：applyPreset 会整体替换 paramCfg（全新对象），
    // 而滑块的全部事件回调都闭包捕获 build 时的 cfg 对象——不重建面板的话，
    // 拖滑块写进的是被替换掉的孤儿 cfg：UI 动、曲线不动，与 state 彻底脱钩。
    const sameObjs = !!this.refs && names.length === this.refs.length
      && names.every((n, i) => pc[n] === this.refs[i]);
    if (names.join(',') === this.names.join(',') && sameUsed && sameObjs) { this.refresh(); return; }
    this.names = names;
    this.used = used;
    this.refs = names.map((n) => pc[n]);
    this.build();
  }

  build() {
    // 旧滑块行的监听要拆：元素被移除后它们本会被 GC 掉，
    // 但「拆掉」才与「App 不留监听尾巴」的契约一致（§135）
    for (const item of this.items.querySelectorAll('.param-item')) {
      for (const off of item._offs || []) off();
    }
    clear(this.items);
    this._banner = null;
    if (!this.names.length) {
      this.items.append(h('p', { class: 'hint' }, '输入含字母参数（如 A、ω、k）的公式后，这里会自动生成滑块；也可点顶部「预设」体验。'));
      return;
    }
    this._banner = h('div', { class: 'param-banner' });
    this.items.append(this._banner);
    for (const name of this.names) {
      const item = this.makeParam(name);
      if (!this.used.has(name)) item.classList.add('unused');
      this.items.append(item);
    }
    this.applyFilter();
  }

  // 筛选：按参数名（原始名或显示名，如 omega / ω）做子串匹配
  applyFilter() {
    const q = (this.filter || '').trim().toLowerCase();
    let shown = 0;
    for (const item of this.items.querySelectorAll('.param-item')) {
      const n = item._name || '';
      const disp = (prettyName(n) || '').toLowerCase();
      const hit = !q || n.toLowerCase().includes(q) || disp.includes(q);
      item.hidden = !hit;
      if (hit) shown++;
    }
    if (this._banner) {
      const usedNames = this.names.filter((n) => this.used.has(n));
      clear(this._banner);
      if (q) {
        this._banner.append(`筛选「${this.filter.trim()}」：匹配 ${shown} / ${this.names.length} 个参数`);
      } else {
        // 「在用」= 当前画面上看得见的曲线用到的参数：隐藏/暂存的曲线不计入，
        // 所以「有参数但一个都没用上」与「压根没有参数」要分开说
        if (usedNames.length) {
          this._banner.append(`已自动识别 ${usedNames.length} 个参数：`,
            h('span', { class: 'mono' }, usedNames.map(prettyName).join('、')));
        } else if (this.names.length) {
          // 一个都没用上时要说清「是谁没用」：这些参数名要列出来，
          // 原因可能是公式改写后不再引用，也可能是曲线被隐藏/暂存。
          // 此前只写「当前画面上没有用到的参数（…）：」却把名字留空，
          // 面板上留下一句以冒号结尾的话（读了半截没下文）。
          this._banner.append('当前画面的曲线没有引用参数（公式没引用，或曲线被隐藏/暂存）：',
            h('span', { class: 'mono' }, this.names.map(prettyName).join('、')));
        } else {
          this._banner.append('当前公式没有用到参数：');
        }
      }
    }
    // 筛选后一个都匹配不上时给一句话，别让面板看起来「空得莫名其妙」
    if (this._empty) { this._empty.remove(); this._empty = null; }
    if (q && shown === 0 && this.names.length) {
      this._empty = h('p', { class: 'hint' }, '没有匹配的参数。');
      this.items.append(this._empty);
    }
  }

  // 范围面板里某个控件的稳定 id（标签的 for 指向它）
  _advId(name, key) {
    const k = `${name}|${key}`;
    let id = this._advIds.get(k);
    if (!id) {
      id = `p-adv-${this._advIds.size}-${key}`;
      this._advIds.set(k, id);
    }
    return id;
  }

  makeParam(name) {
    const app = this.app;
    const cfg = app.state.paramCfg[name];
    // 这一行控件上的监听：面板重建 / 销毁时逐个拆掉（§135）
    const offs = [];
    const nameEl = h('span', { class: 'p-name' });
    katexTo(nameEl, texName(name));

    // 读数 = 「公式此刻用到的值」；数值框 = 「设定值」（动画时是波形的时间原点）。
    // 两者在参数没开动画时是同一个数，所以那时把读数藏起来（见 CSS），
    // 同一张卡上不留两个一样的数字。
    const valOut = h('span', { class: 'p-val mono', title: '当前取值：公式此刻用到的值（播放时随波形变化）' });
    const slider = h('input', { class: 'p-slider', type: 'range', min: cfg.min, max: cfg.max, step: cfg.step, 'aria-label': `参数 ${name}` });
    slider.value = cfg.v;
    // 无障碍名要带上参数名：面板上每一行的控件长得一模一样，
    // 只写「开启动画」「相位」「精确输入数值」的话，读屏器把三行参数念得
    // 完全相同（用户不知道是哪根参数），且 aria-label 会盖掉可见文字。
    const numIn = h('input', { type: 'number', class: 'p-num', step: cfg.step, title: '精确输入数值', 'aria-label': `参数 ${name} 的数值` });
    numIn.value = fmtVal(cfg.v, 6);

    // 值必须落在滑块的步长网格上：<input type=range> 会把滑块位置吸附到网格
    // （以 min 为原点、步长 step）。若 cfg.v 不在网格上，滑块显示的数与数值框
    // 显示的数就不是同一个：用户「碰一下滑块」就会把值悄悄改掉
    // （0.355 → 0.36），而他并没有打算改这个参数。
    // 网格与浏览器一致：以 min 为原点、步长 step。
    // 对齐规则是全应用共用的（app/state.js 的 snapParamValue）：复位、改范围、
    // 改步长、载入预设、读存档都走它，避免各写各的又走偏。
    const onSet = (v) => {
      if (!Number.isFinite(v)) return;
      // 不夹回区间：用户填了区间外的值时要靠下面把区间撑开
      const nv = snapParamValue(cfg, v, { clamp: false });
      cfg.v = nv;
      if (nv < cfg.min) cfg.min = nv;
      if (nv > cfg.max) cfg.max = nv;
      slider.min = cfg.min; slider.max = cfg.max;
      slider.value = nv;
      if (parseFloat(numIn.value) !== nv) numIn.value = fmtVal(nv, 6);
      valOut.textContent = fmtVal(nv, 5);
      // 范围被撑大时要同步「⚙ 调整范围」里的 min/max 输入框，
      // 否则面板展开后显示的是旧边界，改一次又把范围悄悄缩回去
      if (onSet.advMin) onSet.advMin.value = fmtVal(cfg.min, 6);
      if (onSet.advMax) onSet.advMax.value = fmtVal(cfg.max, 6);
      // 手动改值 = 把动画的时间原点移到此刻：
      // 曲线在此处正好取到新值，不会跳变（见 anim.js 的 anchor 说明）
      app.reanchorParam(name);
      app.valuesChanged();
    };
    offs.push(listen(slider, 'input', () => onSet(parseFloat(slider.value))));
    // 空串/乱输不能静默忽略：输入框会显示与实际参数值不符的内容，必须回填；
    // ±1e12 与 state.js 存档清洗的上限一致——若在这里放行 1e300，
    // 刷新后 deserialize 会把它夹掉，用户保存的值和重开的值悄悄不同
    offs.push(listen(numIn, 'change', () => {
      const v = parseFloat(numIn.value);
      if (Number.isFinite(v) && Math.abs(v) <= PARAM_LIMIT) onSet(v);
      else {
        // 静默回填会让用户以为改成功了：说清是「看不懂」还是「超上限」
        toast(numIn.value.trim() === '' || Number.isNaN(v)
          ? '请输入数字，已恢复当前值'
          : '参数值超出 ±1e12 上限，已恢复当前值', 'error');
        numIn.value = fmtVal(cfg.v, 6);
      }
    }));

    // 相邻的「动画」是纯文本 label：必须与勾选框配对（for/id），否则点击文字无反应，
    // 可点区只剩 13px 的方框本身（触屏上极易点偏）。id 带 name 保证多参数不串
    // id 前缀必须与 index.html 的静态 id 区隔：参数名 bar/duration/easing/… 都是
    // 合法参数名（PARAM_NAME_OK 放行），而本列表容器 #param-items 在文档顺序里
    // 排在静态控件（#anim-duration / #anim-easing / #anim-loop / #anim-reverse /
    // #anim-bar）之前 —— 行内元素若叫 anim-${name}，就会把 getElementById
    // 的解析结果抢过来：动画设置面板绑到滑块行复选框上、syncViewInputs 每帧
    // 拿 an.easing 改写复选框。前缀 p- 让两类 id 永不相撞（§149）。
    const animChk = h('input', { type: 'checkbox', id: `p-anim-${name}`, 'aria-label': `参数 ${name} 的动画` });
    animChk.checked = cfg.animOn;
    offs.push(listen(animChk, 'change', () => {
      cfg.animOn = animChk.checked;
      phase.disabled = !cfg.animOn;
      item.classList.toggle('animating', cfg.animOn);
      // 勾上动画时把时间原点定在当前进度：启用瞬间曲线不跳变
      if (cfg.animOn) app.reanchorParam(name);
      // animOn 本身参与取值（关=静止值，开=波形值）：必须重算数值，而不只是重画
      app.valuesChanged();
    }));
    const phase = h('input', { class: 'p-phase', type: 'range', min: 0, max: 0.99, step: 0.01, id: `p-phase-${name}`, 'aria-label': `参数 ${name} 的相位`, title: '多参数动画错相' });
    phase.value = cfg.phase;
    phase.disabled = !cfg.animOn;
    // 相位直接参与取值（anim.js waveform(P+phase)）：改完必须重算 values，
    // 只 dirty() 的话暂停状态下拖相位曲线毫无反应，要等下一次别的变更才跳变
    offs.push(listen(phase, 'input', () => { cfg.phase = parseFloat(phase.value); app.valuesChanged(); }));

    const mkNum = (labelText, key) => {
      const inp = h('input', {
        type: 'number', step: 'any', value: cfg[key], id: this._advId(name, key),
        // 无障碍名要带上参数名：所有参数的「下限」框都叫「下限」的话，
        // 读屏用户在多参数之间分不清自己改的是哪个
        'aria-label': `${name} 的${labelText}`,
      });
      // onSet 撑大范围时回写这两个框（上面通过 onSet.advMin/advMax 引用）
      if (key === 'min') onSet.advMin = inp; else onSet.advMax = inp;
      offs.push(listen(inp, 'change', () => {
        const v = parseFloat(inp.value);
        const revert = (why) => { toast(`${labelText}修改无效：${why}，已还原`, 'error'); inp.value = cfg[key]; };
        if (!Number.isFinite(v) || Math.abs(v) > PARAM_LIMIT) { revert('需为 ±1e12 内的数字'); return; }
        if (key === 'min' && v >= cfg.max) { revert(`需小于最大值 ${cfg.max}`); return; }
        if (key === 'max' && v <= cfg.min) { revert(`需大于最小值 ${cfg.min}`); return; }
        // 快照要在改范围之前拍：morphAnchor 靠它反解新的时间原点
        const snap = waveSnapshot(app.state);
        cfg[key] = v;
        slider.min = cfg.min; slider.max = cfg.max;
        // 网格的原点就是 min：改了 min（或 max）之后，原来的值多半不在新网格上，
        // 滑块显示的数会与真实取值不同（「碰一下滑块」就把值改了）。
        // 这里对齐一次，滑块 / 数值框 / 真实取值三者恒等。
        cfg.v = snapParamValue(cfg, Math.min(cfg.max, Math.max(cfg.min, cfg.v)));
        slider.value = cfg.v; valOut.textContent = fmtVal(cfg.v, 5);
        // 范围变了，动画波形也要重新对齐（否则会跳一下）：
        // 反解出新的时间原点，使切换瞬间的取值保持不变；
        // 只动这一个参数 —— 改 A 的范围不该把别的参数的动画轨迹也挪走
        morphAnchor(app.state, name, snap);
        app.valuesChanged(); app.dirty();
      }));
      return inp;
    };
    const stepSel = h('select', { 'aria-label': `${name} 的步长`, id: this._advId(name, 'step') });
    const STEP_OPTS = ['0.001', '0.01', '0.05', '0.1', '0.5', '1'];
    for (const o of STEP_OPTS) stepSel.append(h('option', { value: o }, o));
    // 存档里的步长可能不在预设列表（如 0.02）：补一个动态项，避免下拉框显示空白
    const stepStr = String(cfg.step);
    if (!STEP_OPTS.includes(stepStr)) stepSel.append(h('option', { value: stepStr }, stepStr));
    stepSel.value = stepStr;
    offs.push(listen(stepSel, 'change', () => {
      cfg.step = parseFloat(stepSel.value);
      slider.step = cfg.step; numIn.step = cfg.step;
      // 换步长＝换网格（网格原点是 min）：原值多半不在新网格上了，
      // 滑块显示的数会与真实取值不同。对齐到新网格，必要时说明值被挪了多少。
      const before = cfg.v;
      cfg.v = snapParamValue(cfg, cfg.v);
      slider.value = cfg.v;
      if (cfg.v !== before) {
        toast(`步长改为 ${cfg.step} 后，值已对齐到滑块网格：${fmtVal(before, 6)} → ${fmtVal(cfg.v, 6)}`, 'info');
      }
      app.valuesChanged();
    }));
    const advBtn = h('button', { class: 'p-toggle', title: '调整范围', 'aria-label': `调整 ${name} 的范围`, 'aria-expanded': 'false', 'aria-controls': `p-adv-${name}` }, '⚙');
    offs.push(listen(advBtn, 'click', () => advBtn.setAttribute('aria-expanded', String(item.classList.toggle('open')))));
    const resetBtn = h('button', { class: 'p-toggle', title: '复位到中间值', 'aria-label': `把 ${name} 复位到中间值` }, '↺');
    offs.push(listen(resetBtn, 'click', () => {
      onSet((cfg.min + cfg.max) / 2);
    }));

    // label 与控件包成一组再折行：直接平铺时 flex-wrap 会把「步长」标签留在
    // 上一行末尾、下拉框独自掉到下一行（标签与控件被折行拆散）
    // label 用 for 指到控件的 id：否则这几个字只是悬着的文字 ——
    // 点「下限」不聚焦输入框，读屏器也说不出它管的是哪个控件
    const advGrp = (labelText, ctrl) =>
      h('span', { class: 'p-adv-grp' }, h('label', { for: ctrl.id }, labelText), ctrl);
    const adv = h('div', { class: 'p-adv', id: `p-adv-${name}` },
      advGrp('下限', mkNum('下限', 'min')),
      advGrp('上限', mkNum('上限', 'max')),
      advGrp('步长', stepSel),
    );

    // 卡片的排布（§165）：
    //   第一行：参数名 + 数值框（直接改值）+ ⚙ 范围 + ↺ 复位
    //   第二行：滑块（独占一行，横向空间全给它）+ 当前读数
    //   第三行：动画开关 + 相位
    // 原来三样东西挤在一行里：滑块只剩 130px 宽（拖不准），数值框与读数
    // 并排显示两个一模一样的数字（一个「设定值」一个「当前值」，没标区别），
    // 相位滑块被压到 65px。拆成三行后：滑块宽一倍、两个数字各归其位
    // （读数移到滑块右侧——拖动时数字跟着走，是它最该待的位置）。
    const item = h('div', { class: 'param-item' + (cfg.animOn ? ' animating' : '') },
      h('div', { class: 'p-row p-head' }, nameEl,
        h('span', { class: 'p-unused', title: '当前画面上用不到这个参数（公式没引用，或对应曲线被隐藏/暂存），滑块设置仍会保留' }, '未用'),
        numIn, advBtn, resetBtn),
      h('div', { class: 'p-row p-slider-row' }, slider, valOut),
      h('div', { class: 'p-row p-second' },
        animChk, h('label', { class: 'anim-lbl', for: `p-anim-${name}` }, '动画'),
        h('label', { for: `p-phase-${name}` }, '相位'), phase),
      adv,
    );
    item._out = valOut; item._slider = slider; item._name = name; item._num = numIn;
    item._anim = animChk; item._phase = phase;
    item._offs = offs;   // 这一行的监听：重建 / 销毁时拆掉（§135）
    valOut.textContent = fmtVal(cfg.v, 5);
    return item;
  }

  refresh() {
    if (this._destroyed) return;
    for (const item of this.root.querySelectorAll('.param-item')) {
      const cfg = this.app.state.paramCfg[item._name];
      if (!cfg) continue;
      const v = this.app.values[item._name] !== undefined ? this.app.values[item._name] : cfg.v;
      const txt = fmtVal(v, 5);
      // 内容不变时不写 DOM：动画每帧调用，减少无谓的样式失效
      if (item._out.textContent !== txt) item._out.textContent = txt;
      // 滑块位置必须跟着状态走：动画参数显示「动画此刻取到的值」，静态参数显示
      // cfg.v（批量复位改的是 cfg.v，不同步的话滑块与读数会互相矛盾）。
      // 用数值容差比较而不是字符串比较：浮点尾差（如 0.35000000000000003）
      // 会让字符串判等每帧为真 → 每帧写 DOM + 浏览器按步长吸附回去，来回打架
      const target = cfg.animOn ? v : cfg.v;
      if (item._slider) {
        // 滑块位置只能落在步长网格上（浏览器会吸附）：写进去之前先对齐，
        // 「写完再读回来比较」才成立 —— 否则每个动画参数每帧都要重写一次
        // 滑块（读回来的值总是被吸附过，与目标差一点点）。
        const snapped = snapParamValue(cfg, target);
        const cur = parseFloat(item._slider.value);
        if (!(Math.abs(cur - snapped) <= 1e-9)) item._slider.value = snapped;
      }
      // 数值输入框显示的是「手动设定值」cfg.v（与滑块的动态读数语义不同）：
      // 动画参数也必须跟着走 —— 否则「批量复位」把 cfg.v 改成区间中值后，
      // 框里还留着旧值，用户在框里按一下回车就把复位结果又改回去了
      if (item._num && document.activeElement !== item._num) {
        const s = fmtVal(cfg.v, 6);
        if (item._num.value !== s) item._num.value = s;
      }
      // 「动画」开关与相位可用性也要跟着状态走（例如播放时自动开启了某个参数的动画）
      if (item._anim && item._anim.checked !== cfg.animOn) {
        item._anim.checked = cfg.animOn;
        item.classList.toggle('animating', cfg.animOn);
        if (item._phase) item._phase.disabled = !cfg.animOn;
      }
    }
  }

  // App 销毁后，面板上的控件不再能改状态（§135）：
  // 拆掉静态控件与滑块行的监听，并让 sync / refresh 变成空操作。
  // 不拆的话：App 已经销毁，拖滑块却还在改 state、还在落盘、还在重画 ——
  // 一个「死掉的应用」照样在改用户的存档。
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    for (const item of this.items.querySelectorAll('.param-item')) {
      for (const off of item._offs || []) off();
    }
    for (const off of this._offs) off();
    this._offs = [];
  }
}

export function texName(name) {
  // 反查希腊命令名（omega/alpha/delta…）→ \omega，其余单词用 \mathit。
  // 先精确匹配：GREEK 同时收录大小写异形（delta/Delta），只比小写的话，
  // 插入顺序靠前的 \delta 会吞掉参数名 Delta 的显示
  // 命令一律经 greekTex 取：不是每个希腊名都有同名的 TeX 命令
  // （Infinity 没有，TeX 里是 \infty）——照名字拼出来的 \Infinity 会让
  // KaTeX 渲染成一行红字报错，参数名反而看不见。
  for (const cmd of Object.keys(GREEK)) {
    if (cmd === name) { const t = greekTex(cmd); if (t) return t; }
  }
  for (const cmd of Object.keys(GREEK)) {
    if (cmd.toLowerCase() === name.toLowerCase() && /^[a-zA-Z]+$/.test(name)) {
      const t = greekTex(cmd); if (t) return t;
    }
  }
  if (/^[a-zA-Z]$/.test(name)) return name;
  // 下标名（a_1、A_12）：渲染成 a_{1}——\mathit{a_1} 在 KaTeX 里同样出下标，
  // 但下标数字是 mathvariant=italic 的字面排版，与参数名的真实书写（下标结构）
  // 对不上；且与 ast2latex 的符号渲染（同一条 a_0 → a_{0} 规则）保持一致。
  const sub = /^([A-Za-z])_([A-Za-z0-9]+)$/.exec(name);
  if (sub) return `${sub[1]}_{${sub[2]}}`;
  return `\\mathit{${name}}`;
}

// ---------- 视图 / 样式 / 动画设置 ----------
export function wireViewPanel(app) {
  const v2 = app.state.view2d, v3 = app.state.view3d, st = app.state.style, an = app.state.anim;
  // 视图/样式/动画控件都挂在静态 HTML 上：它们的监听必须能被拆，
  // 否则 App 销毁后界面还能改状态、还能落盘（§135）。装配函数返回拆卸函数。
  const offs = [];
  const on = (el, type, fn) => { offs.push(listen(el, type, fn)); };

  const bindNum = (id, obj, key, is2d) => {
    const el = document.getElementById(id);
    on(el, 'change', () => {
      let v = parseFloat(el.value);
      // 与存档清洗同一上限：否则 1e20 当场生效、刷新后却被 deserialize 夹掉，
      // 「自己设的范围」和「重开看到的范围」悄悄不同
      // 拒绝时给出原因并回显有效值：静默还原会让人以为修改成功了
      if (!Number.isFinite(v) || Math.abs(v) > PARAM_LIMIT) {
        toast('范围需为 ±1e12 内的数字，已还原', 'error');
        // 直接回写本控件：syncViewInputs 对聚焦控件刻意跳过（防打断编辑），而这里
        // 恰恰是「拒绝后强制回填」——走公共通道等于没还原（回车后焦点还留在框里）
        el.value = fmtVal(obj[key], 6); return;
      }
      // 保证 min<max 的语义约束
      const pairs = { xMin: 'xMax', xMax: 'xMin', yMin: 'yMax', yMax: 'yMin', tMin: 'tMax', tMax: 'tMin' };
      const CN = { xMin: 'x 最小', xMax: 'x 最大', yMin: 'y 最小', yMax: 'y 最大', tMin: 't 起点', tMax: 't 终点' };
      const other = pairs[key];
      if (other && ((key.endsWith('Min') || key === 'tMin') ? v >= obj[other] : v <= obj[other])) {
        toast(`${CN[key] || key} 需${key.endsWith('Min') || key === 'tMin' ? '小于' : '大于'} ${CN[other] || other}（当前 ${obj[other]}），已还原`, 'error');
        el.value = fmtVal(obj[key], 6); return; // 同上：强制回填本控件
      }
      obj[key] = v;
      // 2D 的范围是「用户请求的窗口」：手动改它 = 用户接管窗口 → 关掉自动适配 y
      // （onViewEdit）。3D 的 x/y 是曲面的采样域，与 2D 的自动适配毫无关系，
      // 走同一条路等于「改 3D 采样域顺手关掉 2D 的自动适配」——一个用户
      // 没要求过的设置改动，还会进存档/分享链接。3D 这边只清残影 + 重画。
      //
      // t 起点/终点是第三种东西：它是「采样域」，不是显示窗口（极坐标/参数方程
      // 里曲线按 t 采样）。改 t 不等于用户接管了窗口，不该关掉自动适配 y ——
      // 否则「缩小 t 区间」这个动作会顺手把自动适配关掉（还进存档/分享链接），
      // 窗口从此再也不跟着曲线走。改成保持 autoY 并按新采样域重新适配。
      if (is2d && key !== 'tMin' && key !== 'tMax') app.onViewEdit();
      else if (is2d) app.onDomainEdit();
      else { app.canvas.clearTrail(); app.rerender(); }
      app.dirty();
    });
  };
  ['v-xmin:v2.xMin', 'v-xmax:v2.xMax', 'v-ymin:v2.yMin', 'v-ymax:v2.yMax', 'v-tmin:v2.tMin', 'v-tmax:v2.tMax',
    'v3-xmin:v3.xMin', 'v3-xmax:v3.xMax', 'v3-ymin:v3.yMin', 'v3-ymax:v3.yMax'].forEach((spec) => {
    const [id, path] = spec.split(':');
    const [objName, key] = path.split('.');
    bindNum(id, objName === 'v2' ? v2 : v3, key, objName === 'v2');
  });

  for (const id of ['v3-zmin', 'v3-zmax']) {
    const el = document.getElementById(id);
    on(el, 'change', () => {
      const key = id === 'v3-zmin' ? 'zMin' : 'zMax';
      const t = el.value.trim();
      const z = t === '' ? null : parseFloat(t);
      // 其余所有范围字段都过 ±1e12 闸门，z 不能漏：超限值当场生效、
      // 刷新后却被 deserialize 夹成「自动」的话，「设的」和「看到的」分家
      if (z !== null && (!Number.isFinite(z) || Math.abs(z) > PARAM_LIMIT)) {
        toast(t === '' ? 'z 范围需为数字或留空（留空＝自动），已还原' : 'z 范围超出 ±1e12 上限或不是数字，已还原', 'error');
        el.value = v3[key] == null ? '' : v3[key];
        return;
      }
      const prev = v3[key];           // 记住原值：非法输入要还原它，而不是换成别的语义
      v3[key] = Number.isFinite(z) && Math.abs(z) <= PARAM_LIMIT ? z : null;
      if (v3.zMin != null && v3.zMax != null && v3.zMin >= v3.zMax) {
        // 还原成原来的值（不是「自动」）：把 zMin 打成「自动」会让曲面突然
        // 延伸到数据最小值下面，用户改一个数却换来一个他没要求的画面变化
        v3[key] = prev;
        const otherKey = key === 'zMin' ? 'zMax' : 'zMin';
        const other = key === 'zMin' ? v3.zMax : v3.zMin;
        toast(`${key} 必须小于 ${otherKey}（${other}）：本次输入已还原为`
          + (prev == null ? '「自动」' : ` ${prev}`), 'error');
      }
      el.value = v3[key] == null ? '' : v3[key];
      app.rerender(); app.dirty();
    });
  }

  const bindRange = (id, obj, key, outId, fmt, onChange) => {
    const el = document.getElementById(id);
    const o = outId ? document.getElementById(outId) : null;
    el.value = obj[key];
    if (o) o.textContent = fmt ? fmt(obj[key]) : obj[key];
    on(el, 'input', () => {
      obj[key] = parseFloat(el.value);
      if (o) o.textContent = fmt ? fmt(obj[key]) : el.value;
      if (onChange) onChange();
      else app.rerender();
      app.dirty();
    });
  };
  bindRange('v3-res', v3, 'res', 'res-out');
  bindRange('v3-zratio', v3, 'zRatio', 'zr-out', (x) => x.toFixed(1));
  bindRange('style-lw', st, 'lineWidth', 'lw-out', (x) => x.toFixed(1));
  // 时长改变动画总时间与时间轴读数：只 rerender 不刷新 updateTimeRead 的话，
  // 底部时间标签还按旧时长显示（onChange 分支会顶替默认的 rerender，两个都得做）
  bindRange('anim-duration', an, 'duration', 'dur-out', (x) => `${x} 秒`,
    () => { app.rerender(); app.updateTimeRead(); });

  const bindChk = (id, obj, key, extra) => {
    const el = document.getElementById(id);
    el.checked = !!obj[key];
    on(el, 'change', () => { obj[key] = el.checked; if (extra) extra(); app.rerender(); app.dirty(); });
  };
  bindChk('v3-shade', v3, 'shade'); bindChk('v3-wire', v3, 'wire');
  bindChk('v3-colorz', v3, 'colorZ'); bindChk('v3-autorotate', v3, 'autorotate');
  bindChk('style-grid', st, 'grid'); bindChk('style-minor', st, 'minor');
  // labels 不额外调 onViewEdit：那会静默关掉 autoY（用户只是关刻度，不是改窗口）；
  // equalAspect 也不该关 autoY——它改的是「画面实际显示的窗口」，不是用户请求的
  // 窗口（autoFit 照样按请求窗口拟合 y，等比例撑大只是显示层的展开，
  // 两者互不干扰）。顺手关掉 autoY 会让用户以为「改了公式曲线不再自动适配」，
  // 而且 autoY 进存档/分享链接，等于把这个副作用传给了接收方。
  // 窗口变了要清残影：拖影是屏幕空间的累积层，不会跟着重新投影。
  bindChk('style-labels', st, 'labels');
  bindChk('style-legend', st, 'legend');
  bindChk('style-equal', st, 'equalAspect', () => app.canvas.clearTrail());

  // 「自动适配 y」开关：autoY 状态此前只能被「自动适配」按钮打开、被拖画布/缩放/
  // 手改范围静默关掉 —— 界面上没有任何地方显示「窗口现在是不是自动的」，
  // 用户既不知道跟随已关闭，也没有不拖画布就能重新打开的入口（那个按钮的
  // 字面意思是「立即适配一次」，不是「恢复跟随」）。
  // 勾上 = 打开跟随并立即按当前曲线适配一次；取消 = 用户接管窗口。
  // 与顶栏「自动适配」按钮同一口径（那里也是 autoY=true + autoFit + 清残影）。
  const autoYEl = document.getElementById('v-autoy');
  if (autoYEl) {
    autoYEl.checked = !!v2.autoY;
    on(autoYEl, 'change', () => {
      const turned = autoYEl.checked !== !!app.state.view2d.autoY;
      app.state.view2d.autoY = autoYEl.checked;
      if (autoYEl.checked) {
        // 重新打开：与顶栏「自动适配」按钮同一条流水线（main.js 的 btn-autofit）
        // ——作废播放循环的适配指纹（autoY 关闭期间参数值/可见性变化都跳过了
        // autoFit，指纹停在旧输入）、带渲染网格地板（窄峰不被先验定界缩回去）
        app._fitKey = null;
        app._fitComp = null;
        app.canvas.clearTrail();
        autoFit(app.state, app.compiled, app.values, app._fitFloor);
        app.rerender();
        syncViewInputs(app);
      } else if (turned) {
        // 关闭：只是接管窗口，不改任何数值（当前画面保持原样）
        app.dirty();
      }
      app.dirty();
    });
  }

  const traceSel = document.getElementById('style-trace');
  traceSel.value = st.trace;
  on(traceSel, 'change', () => { st.trace = traceSel.value; app.canvas.clearTrail(); app.rerender(); app.dirty(); });

  const easeSel = document.getElementById('anim-easing');
  easeSel.value = an.easing;
  on(easeSel, 'change', () => {
    // 快照要在改形状之前拍：morphAnchors 靠它反解新的时间原点
    const snap = waveSnapshot(app.state);
    an.easing = easeSel.value;
    // 缓动直接改变取值波形（computeValues 的 ease/p0）：暂停时必须重算 values 才会反映到曲线；
    // 波形变形会跳变 → 重新解出各参数的时间原点，让切换瞬间的取值保持不变（曲线连续）
    morphAnchors(app.state, snap);
    app.valuesChanged(); app.dirty();
  });
  const loopSel = document.getElementById('anim-loop');
  loopSel.value = an.loop;
  on(loopSel, 'change', () => {
    const snap = waveSnapshot(app.state);
    an.loop = loopSel.value;
    // 循环模式同样改变波形（loop/往复的三角波定义不同），处理同上
    morphAnchors(app.state, snap);
    app.valuesChanged(); app.dirty();
  });

  // 倒放：把动画的时间轴反向展开（波形形状不变，方向相反）。
  // 缺它是因为「正弦扫频 / 收缩动画」这类演示常需要反向演一遍，
  // 而导出的 GIF/MP4 又只能正向播放。
  const revEl = document.getElementById('anim-reverse');
  if (revEl) {
    revEl.checked = !!an.reverse;
    on(revEl, 'change', () => {
      const snap = waveSnapshot(app.state);
      an.reverse = revEl.checked;
      // 倒放改变取值波形：暂停时必须重算 values 曲线才会反向；
      // 方向翻转同样要保持切换瞬间的取值不变（解出来的新原点正好是旧原点的镜像：
      // 取值连续，而运动方向翻转 —— 正是「倒放」该有的样子）
      morphAnchors(app.state, snap);
      app.valuesChanged(); app.dirty();
    });
  }

  wireHistory(app);
  // 侧栏折叠等纯布局开关（与状态无关，不进存档）
  // 拆卸函数交给 App：destroy() 时必须把按钮与 MediaQueryList 上的监听拆掉
  app._offLayout?.();
  const layout = wireLayout();
  app._offLayout = layout.dispose;
  // 「展开侧栏」的程序化入口（空状态里的「浏览预设案例」用）
  app._layout = layout;
  // 拆卸函数交给 App：destroy() 时拆掉这里的每一个监听（§135）
  return () => { for (const off of offs) off(); };
}

// ---------- 撤销 / 重做 ----------
// 「清空全部」「载入预设」「删除曲线」在界面上都写着「不可撤销」——
// 有了撤销栈，这句话就该兑现成「可以撤销」。
// 装配放在这里（main.js 已经调用 wireViewPanel），是为了不改动 main.js。
export function wireHistory(app) {
  if (app.history) return app.history;
  const history = new History(app, {
    notify: (msg) => toast(msg, 'info'),
    // 还原后重建界面：与 main.js 的 applyPreset 同一条链路
    restore: () => {
      app.pause();
      // 还原前先丢掉「还原前那次编辑」挂着的 260ms 公式重编译。
      // 那个重编译是为还原前的公式排的：还原完成后再跑一遍，会拿还原后的
      // 公式再 clearViewBase 一次 —— 刚还原出来的 viewBase 被清空，
      // 于是「现状」与历史基线对不上；下一次提交被当成「用户的新编辑」，
      // 重做链被作废（Ctrl+Y 变成「没有可重做的操作」）。
      // 还原本身紧接着就会重编译（下面的 app.recompile），不丢这次重编译。
      app.onFormulaInput?.cancel?.();
      // 快照里带着坐标系（serialize 的 k 字段）：撤销/重做会跨坐标系跳，
      // 本会话「手动选的视图」跟着作废 —— 要么回到的还是它，要么自动判定接管。
      app._kindPinned = false;
      // 暂存曲线（切坐标系时收起的那些）由 applySnapshot 一起还原：
      // state.parkedPlots + state.parkedKind 就是它们的唯一真相源，
      // 这里不需要（也不能）再往运行时字段搬一次——那会把刚还原的暂存曲线清空。
      app.recomputeTheme();
      app.recompile(true, false, { skipResults: true });
      app.plots.structuralChange();
      app.syncKindUI();
      syncViewInputs(app);
      app.updateTimelineUI();
      app.rerender();
      // 还原后的状态落盘（撤销/重做本身也是一次编辑）。
      // 例外：导入分享内容的那一段会话（画面是别人的内容、用户还没编辑过）里
      // 不落盘 —— 否则「导入 → 撤销 → 重做」会把用户自己的本地草稿
      // 换成别人的内容，而用户只是看了看链接。
      if (app._afterRestore) app._afterRestore();
      else app._scheduleSave();
    },
  });
  app.history = history;
  // 每次状态变更都记一次「待提交」：连续拖滑块/连续打字在去抖窗口内合并成一步，
  // 避免撤销一次只退一格像素
  const orig = app._scheduleSave;
  app._scheduleSave = () => { orig(); history.markDirty(); };
  return history;
}

// 从当前 state 刷新所有视图输入（供外部改视图后同步 UI）
export function syncViewInputs(app) {
  const v2 = app.state.view2d, v3 = app.state.view3d, st = app.state.style, an = app.state.anim;
  // 播放 + autoY 时本函数每帧调用，涉及约 28 个控件。值没变就跳过赋值：
  // 对 value 赋相同值虽不触发 change，但会作废布局缓存/触发辅助功能播报，
  // 每帧 28 次纯属浪费；正在聚焦的控件仍然跳过（用户正在编辑）
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (!el || document.activeElement === el) return;
    const s = typeof val === 'number' ? fmtVal(val, 6) : (val == null ? '' : val);
    if (el.value !== s) el.value = s;
  };
  set('v-xmin', v2.xMin); set('v-xmax', v2.xMax); set('v-ymin', v2.yMin); set('v-ymax', v2.yMax);
  set('v-tmin', v2.tMin); set('v-tmax', v2.tMax);
  set('v3-xmin', v3.xMin); set('v3-xmax', v3.xMax); set('v3-ymin', v3.yMin); set('v3-ymax', v3.yMax);
  // 「自动适配 y」的开关跟着状态走：拖画布/缩放/手改范围会静默关掉 autoY，
  // 勾选框必须反映出「现在是不是自动的」（autoY 已进 viewSig 指纹，变了才会走到这）
  const ayEl = document.getElementById('v-autoy');
  if (ayEl && ayEl.checked !== !!v2.autoY) ayEl.checked = !!v2.autoY;
  set('v3-zmin', v3.zMin); set('v3-zmax', v3.zMax);
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el && el.textContent !== val) el.textContent = val;
  };
  setTxt('res-out', String(v3.res));   // 传数字时 el.textContent !== val 恒成立，每帧都在写 DOM
  setTxt('zr-out', (+v3.zRatio).toFixed(1));
  setTxt('lw-out', (+st.lineWidth).toFixed(1));
  setTxt('dur-out', `${an.duration} 秒`);
  const setNum = (id, val) => {
    const el = document.getElementById(id);
    if (!el || document.activeElement === el) return;
    const s = String(val);
    if (el.value !== s) el.value = s;
  };
  setNum('style-lw', st.lineWidth);
  setNum('v3-res', v3.res);
  setNum('v3-zratio', v3.zRatio);
  setNum('anim-duration', an.duration);
  for (const [id, obj, key] of [
    ['v3-shade', v3, 'shade'], ['v3-wire', v3, 'wire'], ['v3-colorz', v3, 'colorZ'], ['v3-autorotate', v3, 'autorotate'],
    ['style-grid', st, 'grid'], ['style-minor', st, 'minor'], ['style-labels', st, 'labels'],
    ['style-legend', st, 'legend'], ['style-equal', st, 'equalAspect'],
  ]) {
    const el = document.getElementById(id);
    if (el && el.checked !== !!obj[key]) el.checked = !!obj[key];
  }
  const trace = document.getElementById('style-trace');
  if (trace && document.activeElement !== trace && trace.value !== String(st.trace)) trace.value = st.trace;
  const easing = document.getElementById('anim-easing');
  if (easing && easing.value !== an.easing) easing.value = an.easing;
  const loop = document.getElementById('anim-loop');
  if (loop && loop.value !== an.loop) loop.value = an.loop;
  const rev = document.getElementById('anim-reverse');
  if (rev && rev.checked !== !!an.reverse) rev.checked = !!an.reverse;
}
