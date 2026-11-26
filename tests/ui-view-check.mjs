// 视图选择器的浏览器端检查（临时挂进 index.html 跑，见 tests/ui-view-check.sh）
// 走的是真实用户路径：往输入框里打字 → 等防抖 → 看顶栏的视图标签
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitApp() {
  for (let i = 0; i < 100; i++) {
    if (window.__app) return window.__app;
    await sleep(50);
  }
  throw new Error('app 未启动');
}

function chips() {
  return [...document.querySelectorAll('#kind-tabs .kind-tab')].map((b) => b.textContent.trim());
}
function menu() {
  return [...document.querySelectorAll('#kind-menu .km-item')].map((b) => b.textContent.trim());
}

async function type(app, text) {
  const ta = document.querySelector('#plot-list .f-input');
  ta.value = text;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(450);          // 等 260ms 防抖 + 一次重编译
  return {
    text,
    kind: app.state.kind,
    chips: chips(),
    menu: menu(),
    boxValue: document.querySelector('#plot-list .f-input').value,
    preview: document.querySelector('#plot-list .f-preview')?.textContent?.trim() || '',
    err: document.querySelector('#plot-list .f-error')?.textContent?.trim() || '',
    params: Object.keys(app.state.paramCfg),
    paramCount: Object.keys(app.state.paramCfg).length,
    used: app.visibleParams ? [...app.visibleParams()] : [],
    toast: [...document.querySelectorAll('#toast-wrap .toast')].map((t) => t.textContent.trim()).join(' | '),
  };
}

const app = await waitApp();
const out = [];
// 从干净的直角坐标状态开始
app.state.kind = 'cartesian';
app.state.plots = [{ id: 't1', text: '', text2: '', visible: true }];
app.state.parkedPlots = null;
app.state.parkedKind = null;
app.recompile(true, false, { skipResults: true });
app.plots.structuralChange();

out.push(await type(app, 'sin(x)'));
out.push(await type(app, '\\cos(k\\theta)'));
out.push(await type(app, 'x*y'));
out.push(await type(app, '\\cos(t)'));
out.push(await type(app, '\\cos(t)\n\\sin(t)'));
out.push(await type(app, 'sin(x)'));

// ---- 手动选视图：用户的选择不该被自动判定抢走 ----
document.getElementById('btn-kind-more').click();
const item = [...document.querySelectorAll('#kind-menu .km-item')].find((b) => b.dataset.k === 'cartesian');
item.click();
await sleep(120);
out.push(await type(app, 'x*y'));   // 手动选了直角坐标 → 不该被切到 3D 曲面

// ---- 两式填反了要报错 ----
out.push(await type(app, 'y(t) = sin t\nx(t) = cos t'));

// ---- 切到参数方程后，两式填反要说清是「填反了」 ----
document.getElementById('btn-kind-more').click();
const pItem = [...document.querySelectorAll('#kind-menu .km-item')].find((b) => b.dataset.k === 'parametric');
pItem.click();
await sleep(120);
out.push(await type(app, 'y(t) = sin t\nx(t) = cos t'));

// ---- 判定（以前这里只把观测结果 dump 出来，靠人看；「没有断言」的自检
// 等于没有自检 —— 页面只要跑起来，脚本就永远成功）----
const checks = [];
const ok = (cond, name, extra = '') => checks.push({ ok: !!cond, name, extra });
const [oSin, oTheta, oXY, oT, oTwo, oSin2, oXYmanual, oSwapped, oSwappedP] = out;

ok(oSin.kind === 'cartesian', 'sin(x) 留在直角坐标', oSin.kind);
ok(oSin.err === '', 'sin(x) 没有报错', oSin.err);
ok(/极坐标不可用/.test(oSin.menu.join('|')), 'sin(x) 的菜单里极坐标标成不可用', oSin.menu.join('|'));
ok(oTheta.kind === 'polar', 'cos(kθ) 切到极坐标', oTheta.kind);
ok(/极坐标/.test(oTheta.toast), 'cos(kθ) 的提示说切到极坐标', oTheta.toast);
ok(oXY.kind === 'surface', 'x*y 切到 3D 曲面', oXY.kind);
ok(oT.kind === 'polar', 'cos(t) 切到极坐标（没有 x 只有 t）', oT.kind);
ok(oTwo.kind === 'parametric', '两行式切到参数方程', oTwo.kind);
ok(oSin2.kind === 'cartesian', '再回到 sin(x) 回到直角坐标', oSin2.kind);
ok(oXYmanual.kind === 'cartesian', '手动选过直角坐标后不被自动判定抢走', oXYmanual.kind);
ok(/参数方程/.test(oSwapped.err), '两式填反时提示「请切到参数方程」', oSwapped.err);
ok(/填反/.test(oSwappedP.err), '参数方程里两式填反时说清「填反了」', oSwappedP.err);

for (const c of checks) console.log(`VIEWCHECK ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.extra ? '  — ' + c.extra : ''}`);
console.log(`VIEWCHECK RESULT: ${checks.some((c) => !c.ok) ? 'FAIL' : 'PASS'}`);
