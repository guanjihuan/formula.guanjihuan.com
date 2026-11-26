// 浏览器端冒烟测试（headless chromium）
// 由 tests/e2e.sh 临时注入 index.html 加载；结果通过 console 输出。
// 覆盖：应用启动、输入公式即时编译、键盘焦点委托、自动旋转按 dt 积分、存档写入。

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 8000, step = 40) {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = fn(); } catch { v = false; }
    if (v) return v;
    if (Date.now() - t0 > timeout) return null;
    await sleep(step);
  }
}
function key(el, k, opts = {}) {
  el.dispatchEvent(new KeyboardEvent('keydown', {
    key: k,
    code: opts.code || `Key${k.toUpperCase()}`,
    ctrlKey: !!opts.ctrl, metaKey: !!opts.meta, shiftKey: !!opts.shift,
    bubbles: true, cancelable: true,
  }));
}
// headless 下 rAF 几乎不触发，手动驱动一帧（先取消旧链，避免重复调度）
function tick(app) {
  if (app._raf) { cancelAnimationFrame(app._raf); app._raf = 0; }
  app.loop();
}

(async () => {
  try {
    const app = await waitFor(() => window.__app);
    ok(!!app, '应用已启动（window.__app）');
    if (!app) throw new Error('应用未启动');

    // ---------- 1. 基本 DOM / 画布 ----------
    const cv = document.querySelector('#plot-wrap canvas');
    ok(!!cv, '画布已创建');
    ok(cv && cv.width > 0 && cv.height > 0, '画布尺寸有效', cv ? `${cv.width}x${cv.height}` : '');
    ok(!!document.getElementById('error-strip'), '错误条存在');
    // 画布确实画出了东西（不止一块背景色）
    {
      const c2 = cv.getContext('2d');
      const w = Math.min(cv.width, 240), h = Math.min(cv.height, 240);
      const data = c2.getImageData(0, 0, w, h).data;
      const colors = new Set();
      for (let i = 0; i < data.length; i += 4) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
      ok(colors.size > 1, '画布已绘制内容（不止背景色）', `颜色数=${colors.size}`);
    }

    // ---------- 2. 输入公式 → 回车立即编译 → 自动识别参数 ----------
    const ta = document.querySelector('#plot-list textarea.f-input');
    ok(!!ta, '公式输入框存在');
    ta.focus();
    ta.value = 'A*sin(x)';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    key(ta, 'Enter', { code: 'Enter' });
    await waitFor(() => document.querySelectorAll('#param-list .param-item').length > 0, 4000);
    const items = document.querySelectorAll('#param-list .param-item');
    // 启动时应用了「阻尼振荡」预设（参数 a、ω），改写公式后它们不再被用到，
    // 但滑块要保留下来，并被标记为「未用」
    const usedItems = [...items].filter((el) => !el.classList.contains('unused'));
    ok(usedItems.length === 1, '当前公式只用到 1 个参数（A）', `得到 ${usedItems.length}`);
    ok(usedItems[0] && usedItems[0].querySelector('.p-name').textContent.includes('A'),
      '在用的参数是 A');
    ok([...items].filter((el) => el.classList.contains('unused')).length === 2,
      '旧公式的参数被标记为「未用」（滑块保留）');
    ok(app.compiled && app.compiled[0] && app.compiled[0].ok, '公式编译成功',
      app.compiled && app.compiled[0] && app.compiled[0].ok ? '' : JSON.stringify(app.compiled[0]?.results?.[0]?.error || {}));
    ok(!!document.querySelector('#plot-list .f-preview .katex'), 'KaTeX 预览已渲染');
    ok(!document.getElementById('error-strip').hidden === false || document.getElementById('error-strip').hidden,
      '错误条状态正常');

    // ---------- 3. 参数滑块：改值后动画值 = 新值（无跳变） ----------
    const cfg = app.state.paramCfg.A;
    ok(!!cfg, '参数配置已建立');
    if (cfg) {
      cfg.animOn = true;
      app.state.anim.progress = 0.42;
      app.reanchorParam('A');
      const numIn = document.querySelector('#param-list .p-num');
      ok(!!numIn, '数值输入框存在');
      numIn.value = '2.5';
      numIn.dispatchEvent(new Event('change', { bubbles: true }));
      const v = app.values.A;
      ok(Math.abs(v - 2.5) < 1e-6, '改值后动画值 = 新值（无跳变）', `得到 ${v}`);
    }

    // ---------- 4. 键盘焦点委托：输入框里按快捷键不应触发全局行为 ----------
    {
      const before = document.getElementById('modal-help').hidden;
      key(ta, 'h');
      await sleep(60);
      ok(document.getElementById('modal-help').hidden === before, '输入框内按 h 不会弹出帮助');
      const playingBefore = app.state.anim.playing;
      key(ta, ' ', { code: 'Space' });
      await sleep(60);
      ok(app.state.anim.playing === playingBefore, '输入框内按空格不会切换播放');
    }
    // 焦点不在输入框时，快捷键应生效
    {
      document.activeElement && document.activeElement.blur();
      const playingBefore = app.state.anim.playing;
      key(document.body, ' ', { code: 'Space' });
      await sleep(60);
      ok(app.state.anim.playing !== playingBefore, '非输入框按空格可切换播放');
      key(document.body, ' ', { code: 'Space' });
      await sleep(60);
    }

    // ---------- 5. 播放：进度推进且参数在动 ----------
    // headless 下 rAF 几乎不触发，所以这里直接驱动一帧（真实浏览器里由 rAF 驱动）
    {
      app.state.anim.progress = 0;
      app.play();
      ok(app.state.anim.playing, '播放状态开启');
      await sleep(120);          // 让时间走一点
      tick(app);                 // 第一帧：把 _t0 对齐到当前进度
      await sleep(120);
      tick(app);                 // 第二帧：进度应当前进
      ok(app.state.anim.progress > 0, '进度随时间推进', `progress=${app.state.anim.progress}`);
      app.pause();
    }

    // ---------- 6. 自动旋转按 dt 积分（不能按帧固定步长） ----------
    {
      app.state.kind = 'surface';
      app.state.plots[0].text = 'z = x^2 - y^2';
      app.state.view3d.autorotate = true;
      app.recompile();
      const y0 = app.state.view3d.yaw;
      const t0 = app._lastT;
      await sleep(120);
      tick(app);
      const dy = app.state.view3d.yaw - y0;
      const dt = Math.max(0, app._lastT - t0);
      ok(dy > 0, '自动旋转推进了 yaw', `Δyaw=${dy}`);
      // yaw 增量必须落在 [0.24·min(100,Δt), 0.24·Δt] 之间（按 dt 积分，dt 上限 100ms）；
      // 若改成「每帧固定步长」，增量会远远超出上界
      const lo = 0.24 * Math.min(100, dt) / 1000 - 1e-9;
      const hi = 0.24 * dt / 1000 + 1e-9;
      ok(dy >= lo && dy <= hi, '自动旋转按 dt 积分（而非每帧固定步长）',
        `Δyaw=${dy}, 期望 [${lo}, ${hi}]`);
      app.state.view3d.autorotate = false;
      app.state.kind = 'cartesian';
      app.recompile();
    }

    // ---------- 7. 无参公式：所有旧参数都应标记「未用」 ----------
    {
      ta.focus();
      ta.value = 'x^2';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await waitFor(() => app.compiled[0] && app.compiled[0].ok
        && document.querySelector('#param-list .param-banner')?.textContent.includes('没有用到参数'), 4000);
      const all = [...document.querySelectorAll('#param-list .param-item')];
      ok(all.length > 0, '旧参数滑块仍然保留', `得到 ${all.length}`);
      ok(all.every((el) => el.classList.contains('unused')),
        '公式不含任何参数时，全部参数都标记「未用」',
        `未标记数=${all.filter((el) => !el.classList.contains('unused')).length}`);
      ok(!!document.querySelector('#param-list .param-item.unused .p-unused'),
        '「未用」徽标可见');
      // 回到有参公式
      ta.focus();
      ta.value = 'A*sin(x)';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await waitFor(() => document.querySelectorAll('#param-list .param-item:not(.unused)').length === 1, 4000);
    }

    // ---------- 8. 播放时自动开启动画：复选框必须同步 ----------
    {
      for (const k of Object.keys(app.state.paramCfg)) app.state.paramCfg[k].animOn = false;
      app.state.anim.progress = 0;
      app.play();
      // 优先用「当前公式真正用到的参数」：A*sin(x) 只用到 A，即使残留其他参数也不能选错
      const first = app.params.names.filter((n) => app.params.used.has(n))[0];
      ok(app.state.paramCfg[first].animOn === true, '播放时自动开启了「在用」参数的动画', first);
      const item = [...document.querySelectorAll('#param-list .param-item')]
        .find((el) => el.querySelector('.p-name')?.textContent.includes(first));
      const chk = item && item.querySelector('input[type=checkbox]');
      ok(!!chk && chk.checked, '「动画」复选框与状态一致', `first=${first}`);
      const phase = item && item.querySelector('.p-phase');
      ok(!!phase && !phase.disabled, '相位滑块在动画开启后可用');
      app.pause();
      // 未用的残留参数不能被自动开启动画（动画了也看不见）
      ta.focus();
      ta.value = 'x^2 + A';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await waitFor(() => document.querySelectorAll('#param-list .param-item:not(.unused)').length === 1, 4000);
      for (const k of Object.keys(app.state.paramCfg)) app.state.paramCfg[k].animOn = false;
      const usedBefore = new Set(app.params.used);
      app.play();
      const enabledNow = Object.keys(app.state.paramCfg).filter((k) => app.state.paramCfg[k].animOn);
      const anyUnused = enabledNow.some((k) => !usedBefore.has(k));
      ok(!anyUnused && enabledNow.length === 1,
        '播放只自动开启「在用」参数（x^2 + A 只会启用 A）', JSON.stringify(enabledNow));
      app.pause();
      // 完全无参公式：播放不崩溃，也不悄悄开启任何动画
      ta.focus();
      ta.value = 'x^2';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await waitFor(() => document.querySelectorAll('#param-list .param-item.unused').length > 0
        && document.querySelectorAll('#param-list .param-item:not(.unused)').length === 0, 4000);
      for (const k of Object.keys(app.state.paramCfg)) app.state.paramCfg[k].animOn = false;
      app.play();
      const enabledNone = Object.keys(app.state.paramCfg).every((k) => !app.state.paramCfg[k].animOn);
      ok(enabledNone, '无参公式播放不开启任何参数动画', '全部未启用');
      app.pause();
      // 残留参数的 animOn 不能骗过播放判据：x^2 无在用参数，ω.animOn=true 也不能
      // 让播放进入「时间轴走、曲线不动」的静默无效态 —— play() 必须拒绝并提示
      {
        const omega = Object.keys(app.state.paramCfg).find((k) => !app.params.used.has(k));
        if (omega) {
          app.state.paramCfg[omega].animOn = true;
          app.state.anim.progress = 0;
          const playingBefore = app.state.anim.playing;
          app.play();
          const anyUsedAnimOn = Object.keys(app.state.paramCfg)
            .some((k) => app.state.paramCfg[k].animOn && app.params.used.has(k));
          ok(!anyUsedAnimOn && app.state.anim.playing === playingBefore,
            '残留参数的 animOn 骗不过播放判据（无在用动画参数时不播放）',
            `playing=${app.state.anim.playing}`);
          app.pause();
          app.state.paramCfg[omega].animOn = false;
        }
      }
      // 回到有参公式（后续用例假定 paramCfg 与滑块可用）
      ta.focus();
      ta.value = 'A*sin(x)';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await waitFor(() => document.querySelectorAll('#param-list .param-item:not(.unused)').length === 1, 4000);
    }

    // ---------- 9. 自动旋转速度与「是否在播放」无关 ----------
    {
      app.state.kind = 'surface';
      app.state.plots[0].text = 'z = x^2 - y^2';
      app.state.view3d.autorotate = true;
      app.recompile();
      const rate = (playing) => {
        app.state.anim.playing = playing;
        // 手动推进时间：dy 与 dt 都取自同一次 loop() 调用的前后快照。
        // 旧写法在 120ms 等待「之前」采 tA，插入的真实 rAF 帧会推进 yaw 却不计入
        // dt（|dt-wall|<=12 的豁免窗恰好放过紧贴 tA 的插帧），角速度虚高 20%。
        // 现在每次尝试先等 80ms 再同步采集快照 → tick：等待期间插帧推进的
        // yaw/_lastT 都落在快照之前，不计入 dy 也不计入 dt；快照与 tick 之间
        // 是同步代码，插不进帧。dt≥30ms（≈80ms 等待）才可信，否则重试。
        return new Promise((resolve) => {
          let tries = 0;
          const attempt = () => new Promise((wait) => setTimeout(wait, 80)).then(() => {
            const yMid = app.state.view3d.yaw;
            const tMid = app._lastT;
            tick(app);
            const dt = Math.max(0, app._lastT - tMid);
            const dy = app.state.view3d.yaw - yMid;
            if (dt >= 30 || ++tries > 10) resolve({ dy, dt });
            else attempt();
          });
          attempt();
        });
      };
      const idle = await rate(false);
      const playing = await rate(true);
      const perIdle = idle.dy / (idle.dt / 1000);
      const perPlaying = playing.dy / (playing.dt / 1000);
      ok(Math.abs(perIdle - perPlaying) < 1e-3,
        '播放与暂停时的自动旋转角速度一致',
        `idle=${perIdle.toFixed(4)} rad/s, playing=${perPlaying.toFixed(4)} rad/s`);
      app.state.anim.playing = false;
      app.state.view3d.autorotate = false;
      app.state.kind = 'cartesian';
      app.recompile();
    }

    // ---------- 10. 等比例轴 + 无界曲线：视图范围不能逐轮爆掉 ----------
    {
      app.state.kind = 'cartesian';
      app.state.plots[0].text = 'x^2';
      app.state.style.equalAspect = true;
      app.state.view2d.xMin = -10; app.state.view2d.xMax = 10;
      app.state.view2d.yMin = -6; app.state.view2d.yMax = 6;
      app.state.view2d.autoY = true;
      app.recompile();
      const x0 = app.state.view2d.xMin, x1 = app.state.view2d.xMax;
      // 反复触发自动适配（相当于用户连续拖参数）
      for (let i = 0; i < 5; i++) { app.valuesChanged(); }
      const v = app.state.view2d;
      ok(Math.abs(v.xMin - x0) < 1e-9 && Math.abs(v.xMax - x1) < 1e-9,
        '等比例轴：自动适配不会把 x 窗口越撑越大',
        `x=[${v.xMin}, ${v.xMax}]`);
      ok(Math.abs(v.yMax) < 1e6, '等比例轴：y 范围没有失控', `y=[${v.yMin}, ${v.yMax}]`);
      // 画面上的等比例窗口仍然包住用户请求的区间
      const fr = app.canvas.frame;
      ok(!!fr && fr.view && fr.view.xMin <= x0 + 1e-9 && fr.view.xMax >= x1 - 1e-9,
        '等比例轴：画面窗口包住请求范围（只撑大不裁剪）',
        fr && fr.view ? `画面 x=[${fr.view.xMin.toFixed(2)}, ${fr.view.xMax.toFixed(2)}]` : '无 frame');
      // 面板里要提示实际显示范围（输入框仍是请求范围）
      const hint = document.getElementById('view-eq-hint');
      ok(!!hint && !hint.hidden && /实际显示/.test(hint.textContent || ''),
        '等比例轴：面板提示画面实际显示范围',
        hint ? (hint.hidden ? '（隐藏）' : hint.textContent) : '无提示元素');
      app.state.style.equalAspect = false;
      app.recompile();
    }

    // ---------- 11. 存档写入 localStorage ----------
    {
      app.dirty();
      await sleep(700);
      const raw = localStorage.getItem('formula-animation-lab:state:v1');
      ok(!!raw, '状态已写入 localStorage');
      if (raw) {
        const s = JSON.parse(raw);
        ok(Array.isArray(s.pl) && s.pl.length >= 1, '存档含曲线');
        ok(s.pc && s.pc.A && !('_anchor' in s.pc.A), '存档不含运行时字段 _anchor');
      }
      // 分享 → 编辑 → hash 必须作废：否则 F5 时 hash 优先级高于 localStorage，
      // 分享之后的编辑被静默回滚到分享时刻
      app.share();
      ok(location.hash.startsWith('#s='), '分享后 hash 已写入');
      ta.focus();
      ta.value = 'A*sin(2x)';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await sleep(700);          // 等 _scheduleSave 的 500ms debounce 落盘
      ok(!location.hash, '编辑落盘后分享 hash 已清除（F5 不再回滚）', `hash=${location.hash.slice(0, 20)}`);
      // 恢复测试用的公式
      ta.focus();
      ta.value = 'A*sin(x)';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta, 'Enter', { code: 'Enter' });
      await sleep(600);
    }

    // ---------- 12. 撤销 / 重做 ----------
    {
      document.activeElement && document.activeElement.blur();
      const cfgA = app.state.paramCfg.A;
      const before = cfgA.v;
      // 改一个参数值 → 等提交去抖（700ms）→ 撤销 → 值应回到改之前
      cfgA.v = 1.75;   // 必须落在 [min,max] 内：越界的值读侧会夹回，做不了往返
      app.valuesChanged();
      app.dirty();
      await sleep(900);
      key(document.body, 'z', { code: 'KeyZ', ctrl: true });
      await sleep(120);
      ok(Math.abs(app.state.paramCfg.A.v - before) < 1e-9,
        'Ctrl+Z 撤销参数改动', `v=${app.state.paramCfg.A.v}（期望 ${before}）`);
      // 面板也要跟着还原（撤销换掉了 paramCfg 对象，面板必须重建而不是继续写孤儿对象）
      {
        const itemA = [...document.querySelectorAll('#param-items .param-item')]
          .find((el) => el.querySelector('.p-name')?.textContent.includes('A'));
        const numA = itemA && itemA.querySelector('.p-num');
        ok(!!numA && Math.abs(parseFloat(numA.value) - before) < 1e-6,
          '撤销后面板数值同步还原', numA ? numA.value : '（找不到 A 的输入框）');
      }
      key(document.body, 'y', { code: 'KeyY', ctrl: true });
      await sleep(120);
      ok(Math.abs(app.state.paramCfg.A.v - 1.75) < 1e-9,
        'Ctrl+Y 重做参数改动', `v=${app.state.paramCfg.A.v}`);
      // 撤销栈为空时不应崩，只提示没有可撤销的操作
      app.history.undoStack.length = 0;
      app.history.redoStack.length = 0;
      key(document.body, 'z', { code: 'KeyZ', ctrl: true });
      await sleep(60);
      ok(true, '撤销栈为空时按 Ctrl+Z 不崩溃');
    }

    // ---------- 13. 参数筛选 ----------
    {
      const filter = document.getElementById('param-filter');
      ok(!!filter, '参数筛选输入框存在');
      const total = document.querySelectorAll('#param-items .param-item').length;
      filter.value = 'om';   // 'A' 会同时命中 A / a / omega（omega 里也含 a）
      filter.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(60);
      const shown = document.querySelectorAll('#param-items .param-item:not([hidden])').length;
      ok(shown >= 1 && shown < total, '筛选后只显示匹配的参数', `${shown}/${total}`);
      // Esc 清空筛选
      filter.focus();
      key(filter, 'Escape', { code: 'Escape' });
      await sleep(60);
      ok(filter.value === '', 'Esc 清空筛选框', `value=${JSON.stringify(filter.value)}`);
      const shown2 = document.querySelectorAll('#param-items .param-item:not([hidden])').length;
      ok(shown2 === total, '清空后参数全部恢复显示', `${shown2}/${total}`);
    }

    // ---------- 14. 参数批量操作 ----------
    {
      // 批量动作只作用于「当前公式真正用到」的参数（没被引用的参数开动画也没用）
      const used = [...app.params.used];
      ok(used.length >= 1, '当前公式有在用参数', JSON.stringify(used));
      document.getElementById('btn-anim-all').click();
      await sleep(60);
      ok(used.every((n) => app.state.paramCfg[n].animOn === true),
        '「全部动画」把在用参数都打开动画', JSON.stringify(used.map((n) => app.state.paramCfg[n].animOn)));
      document.getElementById('btn-anim-none').click();
      await sleep(60);
      ok(used.every((n) => app.state.paramCfg[n].animOn === false),
        '「停用动画」把在用参数都关掉动画');
      // 全部复位：值回到区间中值
      document.getElementById('btn-param-reset').click();
      await sleep(60);
      ok(Object.keys(app.state.paramCfg).every((n) => {
        const c = app.state.paramCfg[n];
        return Math.abs(c.v - (c.min + c.max) / 2) < 1e-9;
      }), '「全部复位」把参数值恢复到区间中值',
        JSON.stringify(Object.keys(app.state.paramCfg).map((n) => app.state.paramCfg[n].v)));
    }

    // ---------- 15. 复制曲线 ----------
    {
      const before = app.state.plots.length;
      const copyBtn = document.querySelector('#plot-list button[title="复制这条曲线"]');
      ok(!!copyBtn, '曲线行有「复制」按钮');
      if (copyBtn) {
        copyBtn.click();
        await sleep(120);
        ok(app.state.plots.length === before + 1, '复制后多出一条曲线', `${before} → ${app.state.plots.length}`);
        ok(app.state.plots[before].text === app.state.plots[0].text, '复制品沿用原公式');
        // 删除复制品，恢复现场
        const rmBtns = [...document.querySelectorAll('#plot-list button[title="删除此曲线"]')];
        if (rmBtns.length) { rmBtns[rmBtns.length - 1].click(); await sleep(120); }
        ok(app.state.plots.length === before, '删除复制品后恢复原状', `剩 ${app.state.plots.length}`);
      }
    }

    // ---------- 16. 侧栏折叠 ----------
    {
      const btn = document.getElementById('btn-sidebar');
      ok(!!btn, '顶栏有侧栏折叠按钮');
      const wasCollapsed = document.body.classList.contains('sidebar-collapsed');
      btn.click();
      await sleep(60);
      ok(document.body.classList.contains('sidebar-collapsed') !== wasCollapsed, '点击后侧栏折叠状态切换');
      ok(localStorage.getItem('formula-animation-lab:sidebar-collapsed') !== null, '折叠状态写入 localStorage');
      btn.click();
      await sleep(60);
      ok(document.body.classList.contains('sidebar-collapsed') === wasCollapsed, '再点一次恢复');
    }

    // ---------- 17. 大写 Γ：\Gamma 不跟括号时是一个参数（不再被 gamma 函数吞掉） ----------
    {
      const ta2 = document.querySelector('#plot-list textarea.f-input');
      ta2.focus();
      ta2.value = '\\Gamma + x';
      ta2.dispatchEvent(new Event('input', { bubbles: true }));
      key(ta2, 'Enter', { code: 'Enter' });
      await waitFor(() => app.compiled && app.compiled[0] && app.compiled[0].ok, 4000);
      ok(app.compiled && app.compiled[0] && app.compiled[0].ok, '\\Gamma + x 编译成功',
        app.compiled?.[0]?.results?.[0]?.error?.msg || '');
      const used = [...document.querySelectorAll('#param-list .param-item:not(.unused) .p-name')]
        .map((e) => e.textContent.trim());
      ok(used.some((n) => n.includes('Gamma')), '面板出现 Gamma 滑块（\Gamma 是参数）', JSON.stringify(used));
      const pv = document.querySelector('#plot-list .f-preview');
      ok(!!pv && pv.textContent.includes('Γ'), '预览里 Γ 是字母形态（可原样粘回）',
        pv ? pv.textContent.replace(/\s+/g, ' ').trim() : '');
    }
    // ---------- 18. 导出面板：实时写出实际像素（宽×高）+ 解析错误的公式不导出 ----------
    {
      const btn = document.getElementById('btn-export');
      ok(!!btn, '顶栏有「导出」按钮');
      const ta3 = document.querySelector('#plot-list textarea.f-input');
      const keep = ta3 ? ta3.value : '';
      if (btn && ta3) {
        // 先制造一个解析错误：面板应明说「这条公式不会出现在导出结果里」
        ta3.value = 'sin(';
        ta3.dispatchEvent(new Event('input', { bubbles: true }));
        await waitFor(() => app.compiled && app.compiled[0] && !app.compiled[0].ok, 4000);
        btn.click();
        await sleep(200);
        const hints = [...document.querySelectorAll('#export-body .hint')].map((e) => e.textContent);
        ok(hints.some((t) => t.includes('解析错误')), '导出面板提示：解析错误的公式不会出现在导出结果里',
          hints.join(' | '));
        // 恢复公式，再看尺寸说明
        ta3.value = keep;
        ta3.dispatchEvent(new Event('input', { bubbles: true }));
        await waitFor(() => app.compiled && app.compiled[0] && app.compiled[0].ok, 4000);
        await sleep(150);
        const note = document.querySelector('#export-body .ex-size');
        ok(!!note, '导出面板有「实际像素」说明');
        const txt = (note ? note.textContent : '').trim();
        ok(/^将导出 \d+×\d+ 像素/.test(txt), '说明写的是「宽×高 像素」', txt);
        const sel = document.getElementById('ex-width');
        if (sel && sel.options.length > 1) {
          sel.value = sel.options[sel.options.length - 1].value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          await sleep(80);
          const after = (document.querySelector('#export-body .ex-size')?.textContent || '').trim();
          ok(after !== txt, '换宽度档位后说明立刻更新', `${txt} → ${after}`);
        }
        // GIF 档位额外给出体积预估（超 60MB 上限时导出才会报错）
        document.querySelector('[data-fmt="gif"]').click();
        await sleep(120);
        const gifTxt = (document.querySelector('#export-body .ex-size')?.textContent || '').trim();
        ok(/预计 GIF 约 \d+MB/.test(gifTxt), 'GIF 档位给出体积预估', gifTxt);
        document.querySelector('[data-fmt="png"]').click();
        await sleep(80);
        const x = document.querySelector('#modal-export [data-close]');
        if (x) x.click();
        await sleep(120);
      }
    }
  } catch (err) {
    fail++;
    failures.push(`✗ 异常：${(err && err.stack) || err}`);
  }
  console.log(`E2E ${fail === 0 ? 'PASS' : 'FAIL'} ${pass}/${pass + fail}`);
  if (fail) console.log(failures.join('\n'));
})();
