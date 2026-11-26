// 视图判定的交互序列自检（临时挂进 index.html 跑，见 tests/ui-seq-run.sh）
// 覆盖容易漂的组合路径：预设 / 清空 / 撤销 / 手动固定 / 两行式误读
//
// 结果不用 console.log 带（Windows headless chrome 对长 CONSOLE 行会截断）：
// 直接写进 DOM，dump-dom 里取 #seq-out。
// 页面挂了/跑不完时 #seq-out 缺席，ui-seq-run.sh 据此判失败。
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// display:none：--dump-dom 仍会序列化这段文本，但注入标签万一没被还原、
// 留在页面里时，真用户也看不见这坨 JSON（曾经以「EQ …」的形式漏在底栏）
const box = document.createElement('pre');
box.id = 'seq-out';
box.style.display = 'none';
document.body.append(box);

try {
  for (let i = 0; i < 200 && !window.__app; i++) await sleep(25);
  const app = window.__app;
  if (!app) throw new Error('app 未启动');
  const out = [];
  const rec = (name, data) => out.push({ name, ...data });
  const kind = () => app.state.kind;
  const chips = () => [...document.querySelectorAll('#kind-tabs .kind-tab')].map((b) => b.getAttribute('data-k'));

  async function typeFormula(text) {
    const ta = document.querySelector('#plot-list .f-input');
    ta.value = text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(480);
  }

  // ---- ① 预设：极坐标预设载入后 kind=polar，之后改公式仍能自动切 ----
  app.applyPreset({ id: 'x', title: 't', kind: 'polar', texts: ['1+\\cos(k\\theta)'], params: { k: { v: 4, min: 1, max: 9 } } });
  await sleep(200);
  rec('预设-极坐标', { kind: kind(), chips: chips(), pinned: !!app._kindPinned });
  await typeFormula('A*sin(x)');
  rec('预设后改公式', { kind: kind(), chips: chips() });

  // ---- ② 手动固定：手动选极坐标后，改 sin(x)·t（极坐标还画得出，只是 t 是参数）----
  // 固定生效：不切视图，★ 标在直角坐标上
  document.getElementById('btn-kind-more').click();
  await sleep(80);
  [...document.querySelectorAll('#kind-menu .km-item')].find((b) => b.dataset.k === 'polar').click();
  await sleep(150);
  rec('手动选极坐标', { kind: kind(), pinned: !!app._kindPinned });
  await typeFormula('\\sin(x)*t');
  rec('固定后改公式-还画得出', { kind: kind(), pinned: !!app._kindPinned, chips: chips() });
  // 再改成 x*y：极坐标根本画不出（y 缺自变量 t）→ force 切换，钉选作废
  await typeFormula('x*y');
  rec('固定后改公式-画不出', { kind: kind(), pinned: !!app._kindPinned, chips: chips() });

  // ---- ③ 清空：_kindPinned 复位、视图保持 ----
  await typeFormula('sin(x)*t');
  await sleep(100);
  window.confirm = () => true; // 清空有确认闸：自检里替用户确认
  document.getElementById('btn-clear-all').click();
  await sleep(300);
  rec('清空', { kind: kind(), pinned: !!app._kindPinned });

  // ---- ④ 两行式误读防线：极坐标下写两行，应切到参数方程 ----
  await typeFormula('\\cos(t)\n\\sin(t)');
  rec('两行式', { kind: kind(), chips: chips(), pinned: !!app._kindPinned });

  // ---- ⑤ 撤销：跨坐标系撤销，kind 一起回来且不被自动判定抢走 ----
  app.history?.flush();
  const hadUndo = app.history?.canUndo;
  app.history?.undo?.();
  await sleep(300);
  rec('撤销', { kind: kind(), chips: chips(), hadUndo: !!hadUndo });

  // ---- 判定（以前只 dump 观测结果，靠人看）----
  const checks = [];
  const ok = (cond, name, extra = '') => checks.push({ ok: !!cond, name, extra });
  const by = (n) => out.find((r) => r.name === n) || {};
  ok(by('预设-极坐标').kind === 'polar', '载入极坐标预设后是极坐标', by('预设-极坐标').kind);
  ok(by('预设后改公式').kind === 'cartesian', '改公式后视图跟着公式走', by('预设后改公式').kind);
  ok(by('手动选极坐标').pinned === true, '手动选视图后被钉住', String(by('手动选极坐标').pinned));
  ok(by('固定后改公式-还画得出').kind === 'polar', '钉住后：还画得出的公式不换视图', by('固定后改公式-还画得出').kind);
  ok(by('固定后改公式-还画得出').pinned === true, '钉住后：钉选仍生效', String(by('固定后改公式-还画得出').pinned));
  ok(by('固定后改公式-画不出').kind === 'surface', '钉住后：画不出的公式强制换视图', by('固定后改公式-画不出').kind);
  ok(by('固定后改公式-画不出').pinned === false, '强制换视图后钉选作废', String(by('固定后改公式-画不出').pinned));
  ok(by('清空').pinned === false, '清空后钉选复位', String(by('清空').pinned));
  ok(by('两行式').kind === 'parametric', '两行式切到参数方程', by('两行式').kind);
  ok(by('撤销').hadUndo === true, '撤销栈里有东西可撤', String(by('撤销').hadUndo));
  ok(by('撤销').kind === 'cartesian', '跨坐标系撤销：坐标系一起回来', by('撤销').kind);

  const bad = checks.filter((c) => !c.ok);
  const text = checks.map((c) => `${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.extra ? '  — ' + c.extra : ''}`)
    .concat(['', `RESULT: ${bad.length ? 'FAIL' : 'PASS'}（${bad.length} 项失败）`])
    .join('\n');
  box.textContent = 'VIEWSEQ ' + text;
} catch (err) {
  box.textContent = 'VIEWSEQ-ERROR ' + (err && err.message || String(err));
}
