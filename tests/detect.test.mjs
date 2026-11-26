// 视图自动判定测试：node tests/detect.test.mjs
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

const { detectViews, decideSwitch, demotesCurrent } = await import('../src/app/detect.js');
const { defaultState } = await import('../src/app/state.js');
const { compilePlot } = await import('../src/app/model.js');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

// 造一个只有一条曲线的状态
function st(kind, text, text2 = '') {
  const s = defaultState();
  s.kind = kind;
  s.plots = [{ id: 'p', text, text2, visible: true }];
  return s;
}
const has = (det, k) => det.applicable.has(k);
const list = (det) => [...det.applicable].sort().join(',');

// ---------- 判定：哪几种坐标系画得出这条公式 ----------
{
  const d = detectViews(st('cartesian', 'sin(x)'));
  ok(has(d, 'cartesian') && !has(d, 'polar') && !has(d, 'surface'),
    'sin(x) 只有直角坐标画得出', list(d));
  ok(d.recommended === 'cartesian', 'sin(x) 推荐直角坐标', d.recommended);
}
{
  // θ 是极坐标的自变量：直角坐标下它只是名叫 theta 的参数，x 缺席 → 画不出
  const d = detectViews(st('cartesian', '\\cos(k\\theta)'));
  ok(has(d, 'polar') && !has(d, 'cartesian'), 'cos(kθ) 只有极坐标画得出', list(d));
  ok(d.recommended === 'polar', 'cos(kθ) 推荐极坐标', d.recommended);
}
{
  // x、y 同时出现：直角坐标下 y 只是根滑块，曲面下两个都是自变量
  const d = detectViews(st('cartesian', 'x*y'));
  ok(has(d, 'cartesian') && has(d, 'surface'), 'x*y 直角与曲面都画得出', list(d));
  ok(d.recommended === 'surface', 'x*y 推荐曲面（x、y 都是自变量）', d.recommended);
}
{
  // 只有一个 t、没有 x：极坐标画得出（r=f(θ)），直角坐标画不出（没有自变量）
  const d = detectViews(st('cartesian', '\\cos(t)'));
  ok(has(d, 'polar') && !has(d, 'cartesian'), 'cos(t) 只有极坐标画得出', list(d));
  ok(d.recommended === 'polar', 'cos(t) 推荐极坐标', d.recommended);
}
{
  // x 与 t 同时出现：两种读法都说得通 → 两个都列出来，让用户挑
  const d = detectViews(st('cartesian', 'sin(x)*t'));
  ok(has(d, 'cartesian') && has(d, 'polar'), 'sin(x)*t 直角与极坐标都画得出', list(d));
  ok(d.recommended === 'cartesian', 'sin(x)*t 默认推荐直角坐标（t 只是个普通参数名）', d.recommended);
}
{
  // 写了 θ：θ 的归属跟着坐标系走（极坐标/参数方程里 θ 就是自变量 t）
  const d = detectViews(st('cartesian', 'x*sin(θ)'));
  ok(has(d, 'cartesian') && has(d, 'polar'), 'x·sin(θ) 直角与极坐标都画得出', list(d));
  ok(d.recommended === 'polar', 'x·sin(θ) 推荐极坐标（写了 θ）', d.recommended);
}
{
  // 两行式：第一行 x(t)、第二行 y(t)
  const d = detectViews(st('cartesian', '\\cos(t)\n\\sin(t)'));
  ok(has(d, 'parametric'), '两行式画得出参数方程', list(d));
  ok(d.recommended === 'parametric', '两行式推荐参数方程', d.recommended);
}
{
  // 多条曲线时，单曲线坐标系（参数方程 / 曲面）画不出来
  const s = st('cartesian', 'x*y');
  s.plots.push({ id: 'p2', text: 'sin(x)', text2: '', visible: true });
  const d = detectViews(s);
  ok(!has(d, 'surface') && !has(d, 'parametric'), '两条曲线时不提供单曲线坐标系', list(d));
  ok(d.recommended === 'cartesian', '两条曲线时推荐直角坐标', d.recommended);
}
{
  // 公式为空：不判定、不换视图
  const d = detectViews(st('cartesian', ''));
  ok(d.empty && d.recommended === null, '空公式不判定', JSON.stringify(d.recommended));
}

// ---------- 自动切换 ----------
{
  // 当前视图画不出这条公式 → 必须换
  const s = st('cartesian', '\\cos(k\\theta)');
  const dec = decideSwitch(s, detectViews(s));
  ok(dec.action === 'switch' && dec.force, '当前视图画不出 → 强制换', JSON.stringify(dec.action));
}
{
  // 当前视图还画得出来，但把公式的自变量降级成了参数 → 建议换
  const s = st('cartesian', 'x*y');
  const det = detectViews(s);
  ok(demotesCurrent(s, det), 'x*y 在直角坐标下把 y 降级成了参数');
  const dec = decideSwitch(s, det);
  ok(dec.action === 'switch' && !dec.force, '降级 → 软切换', JSON.stringify(dec.force));
}
{
  // 当前视图完全合适 → 不动
  const s = st('cartesian', 'sin(x)');
  const dec = decideSwitch(s, detectViews(s));
  ok(dec.action === 'keep', 'sin(x) 在直角坐标下不动', dec.action);
}

// ---------- 编译：两行式在单式坐标系里的提示 ----------
{
  // 两行各自都是参数方程的一式，但折成一行后不是一条合法的式子
  const c = compilePlot({ id: 'p', text: 'x = cos(t)\ny = sin(t)', text2: '', visible: true }, 'cartesian');
  ok(!c.ok && /两式写法/.test(c.error?.msg || ''), '两行式在直角坐标下说清是「两式写法」', c.error?.msg);
}
{
  // 长公式换行排版不是两式写法：折起来照样能解析
  const c = compilePlot({ id: 'p', text: '\\frac{1}{\\sigma\\sqrt{2\\pi}}\n e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}', text2: '', visible: true }, 'cartesian');
  ok(c.ok, '换行排版的长公式照常解析', c.error?.msg);
}
{
  // 参数方程：两行式直接写在同一个框里也能编出来
  const c = compilePlot({ id: 'p', text: '\\cos(t)\n\\sin(t)', text2: '', visible: true }, 'parametric');
  ok(c.ok && c.results[0].ok && c.results[1].ok, '参数方程认两行式', c.error?.msg);
  ok(c.results[0].params.length === 0 && c.results[1].params.length === 0,
    '参数方程两式里的 t 是自变量（不是参数）', JSON.stringify(c.results.map((r) => r.params)));
}

// ---------- 常数函数与「θ 当滑块」：以前一律判成「哪个坐标系都画不出」 ----------
{
  // y = 3：常数函数，直角坐标画得出来（一条水平线）
  const d = detectViews(st('cartesian', 'y = 3'));
  ok(has(d, 'cartesian'), '常数函数 y = 3 在直角坐标画得出', list(d));
  ok(d.recommended === 'cartesian', '常数函数推荐直角坐标', d.recommended);
  // y = sin(theta)：θ 在直角坐标下是一根滑块（不是极坐标的自变量）
  const d2 = detectViews(st('cartesian', 'y = sin(theta)'));
  ok(has(d2, 'cartesian'), 'y = sin(theta) 在直角坐标画得出（θ 是滑块）', list(d2));
  ok(d2.recommended === 'cartesian', 'y = sin(theta) 推荐直角坐标', d2.recommended);
  // r = 1：极坐标下的常数（一个圆）
  const d3 = detectViews(st('polar', 'r = 1'));
  ok(has(d3, 'polar'), '常数函数 r = 1 在极坐标画得出', list(d3));
  // 裸写（没有左端）时 θ 仍然是极坐标的自变量：不能因为放宽了就乱推荐
  const d4 = detectViews(st('cartesian', 'sin(theta)'));
  ok(has(d4, 'polar') && !has(d4, 'cartesian'), '裸写 sin(theta) 仍归极坐标', list(d4));
  ok(d4.recommended === 'polar', '裸写 sin(theta) 推荐极坐标', d4.recommended);
  const d5 = detectViews(st('cartesian', 'sin(t)'));
  ok(has(d5, 'polar') && !has(d5, 'cartesian'), '裸写 sin(t) 仍归极坐标', list(d5));
  // x/y 出现在别的坐标系里仍是误读：极坐标下写 r = sin(x) 不适用
  const d6 = detectViews(st('polar', 'r = sin(x)'));
  ok(!has(d6, 'polar') && !has(d6, 'cartesian'), 'r = sin(x) 不适用（x 是别的坐标系的自变量）', list(d6));
  // 曲面要用 x 与 y 两个自变量，只有一个不算适用
  const d7 = detectViews(st('cartesian', 'sin(x)'));
  ok(!has(d7, 'surface'), '只用 x 的公式不适用于 3D 曲面', list(d7));
}

console.log(fail ? `\n${failures.join('\n')}\n\n失败 ${pass + fail} / ${pass + fail}` : `\n通过 ${pass} / ${pass}`);
if (fail) process.exit(1);
