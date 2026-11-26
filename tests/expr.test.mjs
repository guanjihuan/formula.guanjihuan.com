// 解析管线测试：node tests/expr.test.mjs
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(dir, '../libs/math.js'), 'utf8');
vm.runInThisContext(src, { filename: 'math.js' }); // UMD 自动挂到 globalThis.math

const { parseFormula, evalSafe, runtime } = await import('../src/lib/expr.js');
const { latexToMath } = await import('../src/lib/latex2math.js');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
function approx(a, b, tol = 1e-9) { return Number.isFinite(a) && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)); }

// 求一个 latex/plain 表达式在给定 scope 下的数值
function valAt(src, scope, opts = {}) {
  const r = parseFormula(src, { mode: 'auto', kind: 'cartesian', ...opts });
  if (!r.ok) return { error: r.error?.msg };
  const s = { ...scope };
  return { v: evalSafe(r.fn, s, runtime()), params: r.params, latex: r.latex };
}

// ---------- 1. LaTeX 数值正确性 ----------
const cases = [
  ['\\frac{\\pi}{2}', {}, Math.PI / 2],
  ['\\sqrt{9}', {}, 3],
  ['\\sqrt[3]{27}', {}, 3],
  ['\\sqrt{9}+\\sqrt{16}', {}, 7],
  ['\\sin^2(2)+\\cos^2(2)', {}, 1],
  ['\\sin^2 x+\\cos^2 x', { x: 0.77 }, 1],
  ['\\frac{1}{2}x', { x: 5 }, 2.5],
  ['\\left(\\frac{1}{2}x+1\\right)^2', { x: 4 }, 9],
  ['e^{-2}', {}, Math.exp(-2)],
  ['e^{-a x}', { a: 0.5, x: 2 }, Math.exp(-1)],
  ['\\tan^{-1}(1)', {}, Math.PI / 4],
  ['\\log_{2}(8)', {}, 3],
  ['\\ln(e^3)', {}, 3],
  ['\\log(1000)', {}, 3],
  ['|x-3|+|x+1|', { x: 0 }, 4],
  ['\\left|x\\right|', { x: -5 }, 5],
  ['\\lfloor 2.7 \\rfloor', {}, 2],
  ['\\lceil 2.1 \\rceil', {}, 3],
  ['5!', {}, 120],
  ['\\Gamma(4)', {}, 6],
  ['2\\pi r', { r: 3 }, 6 * Math.PI],
  ['\\alpha + \\beta', { alpha: 1, beta: 2 }, 3],
  ['\\frac{A}{B} \\cdot C', { A: 10, B: 2, C: 3 }, 15],
  ['\\frac{x^2}{a}+\\frac{y^2}{b}', { x: 2, y: 1, a: 4, b: 1 }, 2],
  ['-x^2', { x: 3 }, -9],
  ['(-2)^3', {}, -8],
  ['-2^3', {}, -8],
  ['\\sin(2\\pi t)', { t: 0.25 }, 1],
  ['\\cos \\pi', {}, -1],
  // 科学计数法：LaTeX 通道此前只扫 [0-9.]，指数部分被拆成「系数 × 名字 e」
  // （1e-3 → 1·e−3，静默差几百倍，还不报错）
  ['1e-3', {}, 0.001],
  ['\\frac{1}{1e-3}', {}, 1000],
  ['1e-3 \\sin(x)', { x: 0.5 }, 0.001 * Math.sin(0.5)],
  ['\\sin 1e-3 x', { x: 1 }, Math.sin(0.001)],
  ['2.5e2', {}, 250],
  ['1e5', {}, 100000],
  // \log 2 8 = log₂8：数字真数也算「参数」（TeX 惯例），此前 8 被当成乘数
  ['\\log 2 8', {}, 3],
  // x^(a+b)：TeX 里 ^ 的参数是「下一个数学原子」，括号不是原子 →
  // 整个 (a+b) 这一组就是参数。少了这一条，「普通写法」的指数
  // （e^(-0.2x)）一旦碰上 LaTeX 片段就整条报错：
  // 整条公式只要有一个反斜杠就走 LaTeX 通道，
  // 而 e^(-0.2x) 在这里是「上标内容无法识别 "("」。
  ['x^(a+b)', { x: 5, a: 2, b: 3 }, 5 ** 5],
  ['e^(-0.2x)', { x: 1 }, Math.exp(-0.2)],
  ['\\frac{1}{2} e^(-0.2x)', { x: 1 }, 0.5 * Math.exp(-0.2)],
  ['\\cos \\cdot 2', {}, 'ERR'], // 病俗写法：报错即可，不应崩溃
  ['10^{-3}', {}, 1e-3],
  ['\\frac{\\sin(x)}{x}', { x: 1 }, Math.sin(1)],
  ['x^{1/3}', { x: 8 }, 2],
  ['\\max(3, 7)+\\min(2, 5)', {}, 9],
  ['\\exp(x^2)', { x: 1 }, Math.E],
  ['\\tanh(0.5)', {}, Math.tanh(0.5)],
  ['\\operatorname{abs}(-4)', {}, 4],
  // \operatorname{ln} / \operatorname{lg}：math.js 没有 ln/lg，必须像 \ln/\lg
  // 一样折算成 log/log10（此前产出字面 ln(...)，validateFunctions 报「未知函数
  // ln(...)」——名单说可用、用起来报错，自相矛盾）
  ['\\operatorname{ln}(e)', {}, 1],
  ['\\operatorname{lg}(100)', {}, 2],
  ['\\operatorname{ln} x', { x: Math.E }, 1],
  ['\\mu \\pm \\sigma', {}, 'ERR'], // 明确不支持
];

for (const [src, scope, expected] of cases) {
  const r = valAt(src, scope);
  if (expected === 'ERR') {
    ok('error' in r && r.error !== undefined, `latex ${src} 应报错`, JSON.stringify(r));
    continue;
  }
  ok('v' in r && approx(r.v, expected), `latex ${src} @ ${JSON.stringify(scope)} = ${r.v} (期望 ${expected})`, r.error || '');
}

// ---------- 2. 纯文本数值 ----------
const plainCases = [
  ['2x+1', { x: 3 }, 7],
  ['sin(x)/x', { x: 0 }, NaN],
  ['sin(x)+sin(3x)/3', { x: 1.2 }, Math.sin(1.2) + Math.sin(3.6) / 3],
  ['x**2', { x: 4 }, 16],
  ['e^x', { x: 1 }, Math.E],
  ['π*x', { x: 2 }, 2 * Math.PI],
  ['√(x)', { x: 9 }, 3],
  ['√x', { x: 9 }, 3],
  ['x^2+y^2', { x: 1, y: 2 }, 5],
  ['1.5*x^2 - 3.2*x + 1', { x: 2 }, 1.5 * 4 - 6.4 + 1],
  ['a*b*c', { a: 2, b: 3, c: 4 }, 24],
  ['sin t', { t: 1 }, Math.sin(1)], // 纯文本裸函数名自动补括号
  ['arcsin(0.5)', {}, Math.PI / 6],
  // 普通写法的上标 -1 = 反函数（TeX 惯例，与 LaTeX 通道的 \sin^{-1} 同义；
  // 此前 plain 通道把它当倒数 1/sin(x)——同一个写法换通道 x=0.5 处
  // 0.524 vs 2.086，静默换义）。sin^{-2} 这类非 -1 上标仍是幂。
  ['sin^-1(0.5)', {}, Math.PI / 6],
  ['sin^{-1}(0.5)', {}, Math.PI / 6],
  ['cos^-1(0.5)', {}, Math.PI / 3],
  ['tan^{-1}(1)', {}, Math.PI / 4],
  ['sec^-1(2)', {}, Math.PI / 3],
  ['sinh^{-1}(1)', {}, Math.asinh(1)],
  ['sin^-1 x', { x: 0.5 }, Math.PI / 6],
  ['sin^{-2}(1)', {}, 1 / (Math.sin(1) ** 2)],
  ['log(100)', {}, 2], // 纯文本约定 log = log10
  ['ln(e)', {}, 1],
  // 数字后的 +/- 一律是二元运算符：log 2-x 曾被读成 log(-x, 2)（整条曲线 NaN）
  ['log 2-x', { x: 2.3 }, Math.log10(2) - 2.3],
  ['log 2 - x', { x: 2.3 }, Math.log10(2) - 2.3],
  ['log 2 x', { x: 8 }, Math.log(8) / Math.log(2)],
  // 数字前缀 + 多参函数：2pow*(x,2) 与 pow*(x,2) 同义
  ['2pow*(x,2)', { x: 2, pow: 3 }, 24],
  ['2mod(x,3)', { x: 5 }, 4],
  // 裸实参里的科学计数法（曾把 1e-3 拆成 1·e−3 静默算错）：
  // 顶层与括号内一直是 math.js 原生语义（1e2 = 100），裸实参必须同语义
  ['sin 1e-3', {}, Math.sin(0.001)],
  ['sqrt 1e2', {}, 10],
  ['abs 1e3', {}, 1000],
  ['exp 1e-2', {}, Math.exp(0.01)],
  ['sin -1e-3', {}, Math.sin(-0.001)],
  ['sin 1.5e2', {}, Math.sin(150)],
  // log 底数写法后的二元加减不是真数（曾被吞成 log(3,(2))=1.58）
  ['log 2 + 3', {}, Math.log10(2) + 3],
  ['log 10 + 1', {}, 2],
  // log_2 + x：悬空底数报「缺少真数」，不再静默 log(x,2)
  // arc-h 全称（arcsinh/arccosh/arctanh）两条通道都认
  ['arcsinh(1)', {}, Math.asinh(1)],
  ['arcsinh 1', {}, Math.asinh(1)],
];
for (const [src, scope, expected] of plainCases) {
  const r = valAt(src, scope);
  if (Number.isNaN(expected)) { ok('v' in r ? Number.isNaN(r.v) || r.v === undefined : true, `plain ${src} 应 NaN/报错`); }
  else ok('v' in r && approx(r.v, expected), `plain ${src} = ${r.v} (期望 ${expected})`, r.error || '');
}

// ---------- 3. 参数识别 ----------
function paramsOf(src, kind = 'cartesian') {
  const r = parseFormula(src, { kind });
  return r.ok ? r.params : ['ERR', r.error?.msg];
}
ok(JSON.stringify(paramsOf('A\\sin(\\omega x + \\varphi)')) === JSON.stringify(['A', 'omega', 'varphi']), '参数 A ω φ', paramsOf('A\\sin(\\omega x + \\varphi)'));
ok(JSON.stringify(paramsOf('A\\sin(\\omega x + \\phi)')) === JSON.stringify(['A', 'omega', 'phi']), '参数 A ω φ（\\phi 与 \\varphi 是两个不同符号）', paramsOf('A\\sin(\\omega x + \\phi)'));
ok(JSON.stringify(paramsOf('e^{-a x}\\sin(\\omega x)')) === JSON.stringify(['a', 'omega']), '参数 a ω');
ok(JSON.stringify(paramsOf('\\pi r^2')) === JSON.stringify(['r']), '圆面积只识别 r');
ok(JSON.stringify(paramsOf('\\sin(x)+\\cos(x)')) === JSON.stringify([]), '无参数');
ok(JSON.stringify(paramsOf('\\sin(t)', 'polar')) === JSON.stringify([]), '极坐标 θ 不算参数');
ok(JSON.stringify(paramsOf('x y + a', 'surface')) === JSON.stringify(['a']), '曲面 x,y 是独立变量');
ok(JSON.stringify(paramsOf('x_{max} t^2')) === JSON.stringify(['t', 'x_max']), '下标名');
// 虚数单位 i：不能变成参数（那会让面板凭空多一根滑块），
// 更不能画出一条 NaN 空白曲线却毫无报错 —— 解析期就明确拒绝。
{
  const r = parseFormula('e^{i\\pi x}', { kind: 'cartesian' });
  ok(!r.ok && /虚数单位/.test(r.error?.msg || ''), '复数 i 被明确拒绝（不作为参数，也不静默 NaN）', r.error?.msg || 'ok');
}

// ---------- 4. 左侧标注剥离 ----------
ok(valAt('y = 2x', { x: 3 }).v === 6, '剥离 y=');
ok(valAt('f(x) = x^2', { x: 3 }).v === 9, '剥离 f(x)=');
ok(valAt('r = \\cos(t)', { t: 0 }, { kind: 'polar' }).v === 1, '剥离 r=');
ok(valAt('x(t)=\\cos t', { t: 0 }, { kind: 'parametric' }).v === 1, '剥离 x(t)=（参数方程模式）');
ok(/参数方程/.test(errOf('x(t)=\\cos t') || ''), 'x(t)= 写直角坐标：指向参数方程模式', errOf('x(t)=\\cos t'));
ok(valAt('r(θ)=\\cos θ', { t: 1 }, { kind: 'polar' }).v === Math.cos(1), '剥离 r(θ)=（θ 即自变量）');

// ---------- 5. 错误提示质量 ----------
function errOf(src) { const r = parseFormula(src); return r.ok ? null : r.error.msg; }
ok(/不支持/.test(errOf('\\sum_{i=1}^{n} i') || ''), '求和给出中文不支持提示', errOf('\\sum_{i=1}^{n} i'));
ok(/拆成|不支持/.test(errOf('1 \\pm 2') || ''), '± 提示');
ok(/未知函数|参数/.test(errOf('myfun(x)') || ''), '未知函数提示', errOf('myfun(x)'));
// 单字母「函数调用」：本应用没有单字母内置函数，x(x+1) 按数学惯例就是乘法 ——
// 报错直说乘法写法（x*(...)），不再用「未知函数」误导（LaTeX 通道本来就是乘法）
ok(/乘法/.test(errOf('x(x+1)') || ''), '单字母 x(x+1) 报错指向乘法写法', errOf('x(x+1)'));
ok(/乘法/.test(errOf('f(x)') || ''), '单字母 f(x) 同一文案', errOf('f(x)'));
ok(/未知函数/.test(errOf('xy(z)') || ''), '多字母 xy(z) 仍是未知函数文案（可能是拼错的函数）', errOf('xy(z)'));
ok(errOf('2 +') !== null, '不完整表达式报错');
ok(errOf('\\frac{1}') !== null, 'frac 缺参数报错');
ok(errOf('\\left(x+1') !== null, '\\left 缺配对报错');
ok(errOf('((x+1)') !== null, '括号不配对报错');

// ---------- 6. JIT 与 math.js 原实现数值一致性 ----------
const equivExprs = [
  'sin(x) + cos(a*x)/sqrt(1+x^2)',
  'exp(-x^2/(2*s^2))',
  'log10(abs(x)+1) + floor(x*3)/4',
  'tan(x)^2 - sec(x)^2',
  'x % 3 + 2',
  'gamma(x+1)',
  'factorial(4) + nthRoot(64, 3)',
  '(x>0) ? sin(x) : -sin(-x)',
  'sinh(2x)*atan(x)+acosh(2+abs(x))',
  'atan2(x, a) + hypot(x, a)',
  'log(x, a) + log2(x) + log10(a)',
  'mod(x, 2.5) + sign(x-a)',
];
const scopes = [{ x: 0.3, a: 1.7, s: 0.5 }, { x: -2.1, a: 0.6, s: 2 }, { x: 3.9, a: 2.5, s: 1 }, { x: 1, a: 1, s: 1 }];
for (const src of equivExprs) {
  for (const sc of scopes) {
    const r = parseFormula(src, { mode: 'plain' });
    if (!r.ok) { ok(false, `equiv 解析 ${src}`, r.error?.msg); continue; }
    const mine = evalSafe(r.fn, { ...sc }, runtime());
    const ref = (() => { try { const v = math.evaluate(src, { ...sc }); return typeof v === 'number' ? v : NaN; } catch { return NaN; } })();
    const same = (Number.isNaN(mine) && Number.isNaN(ref)) || approx(mine, ref, 1e-10);
    ok(same, `equiv ${src} @ ${JSON.stringify(sc)}: ${mine} vs ${ref}`);
  }
}

// ---------- 7. LaTeX 预览生成 ----------
for (const src of cases.filter(([, , e]) => e !== 'ERR').map((c) => c[0])) {
  const r = parseFormula(src);
  if (r.ok) ok(typeof r.latex === 'string' && r.latex.length > 0, `latex 预览非空 ${src}`, r.latex);
}

// ---------- 8. 原始转换抽查（文本层面） ----------
ok(latexToMath('\\frac{d}{d\\theta}').includes('d'), 'dθ 转换');
ok(latexToMath('a_0 + a_1 x').replace(/\s|\*/g, '') === 'a_0+a_1x', '下标保留', latexToMath('a_0 + a_1 x'));
ok(latexToMath('e^{-a x} \\sin(\\omega x)') === 'e ^ (- ( a x )) sin ( omega x )' || /e.*\^.*-.*a.*x.*sin/.test(latexToMath('e^{-a x} \\sin(\\omega x)')), '阻尼振荡转换', latexToMath('e^{-a x} \\sin(\\omega x)'));

// ---------- 9. 取模 / 文本 / 预览细节 ----------
{
  const m = valAt('x \\bmod y', { x: 7, y: 3 });
  ok(m.v === 1, 'x \\bmod y = 1', JSON.stringify(m));
  const m2 = valAt('x \\mod y', { x: 7, y: 3 });
  ok(m2.v === 1, 'x \\mod y = 1', JSON.stringify(m2));
  const m3 = valAt('x \\% y', { x: 7, y: 3 });
  ok(m3.v === 1, 'x \\% y = 1', JSON.stringify(m3));
  const m4 = valAt('x % y', { x: 7, y: 3 }, { mode: 'plain' });
  ok(m4.v === 1, 'plain x % y = 1', JSON.stringify(m4));
  // 「百分号后跟二元加减」的歧义闸：math.js 会把 '50% + 3' 读成 50 mod (+3) = 2，
  // 而写的人要的是 0.5 + 3 = 3.5 —— 静默换义。解析期拦下，要求加括号。
  // （% 后跟 * / 不拦：'50% * 2' = 1 一向正确。）
  const pctPlus = (src, mode) => {
    const r = parseFormula(src, { mode, kind: 'cartesian' });
    return r.ok ? null : r.error?.msg || '';
  };
  ok(/歧义/.test(pctPlus('50% + 3', 'plain') || ''), 'plain 50% + 3 报歧义（此前静默算成 50 mod 3）',
    pctPlus('50% + 3', 'plain'));
  ok(/歧义/.test(pctPlus('x% + 1', 'plain') || ''), 'plain x% + 1 报歧义', pctPlus('x% + 1', 'plain'));
  ok(/歧义/.test(pctPlus('50\\% + 3', 'latex') || ''), 'latex 50\\% + 3 报歧义', pctPlus('50\\% + 3', 'latex'));
  const pctOk1 = valAt('(50%) + 3', {}, { mode: 'plain' });
  ok(pctOk1.v === 3.5, '(50%) + 3 = 3.5（加括号即正确）', JSON.stringify(pctOk1));
  const pctOk2 = valAt('50% * 2', {}, { mode: 'plain' });
  ok(pctOk2.v === 1, '50% * 2 = 1（% 后跟 * 不拦）', JSON.stringify(pctOk2));
  const pctOk3 = valAt('50\\%', {}, { mode: 'latex' });
  ok(pctOk3.v === 0.5, '50\\% = 0.5（单独的百分号不受影响）', JSON.stringify(pctOk3));
  // 闸不分场合：真取模接负操作数（50 % -2）也会被拦 —— 那确实是取模，但
  // 「50% -2」（0.5 − 2）同样成立，分不清。文案要指出带括号的出路：
  ok(/歧义/.test(pctPlus('50 % -2', 'plain') || ''), 'plain 50 % -2 也被拦（取模接负操作数同样有歧义）',
    pctPlus('50 % -2', 'plain'));
  ok(/50 % \(-2\)/.test(pctPlus('50 % -2', 'plain') || ''), '报错文案带出 50 % (-2) 的括号写法',
    pctPlus('50 % -2', 'plain'));
  const pctOk4 = valAt('50 % (-2)', {}, { mode: 'plain' });
  ok(pctOk4.v === 0, '50 % (-2) = 0（括号后取模可用）', JSON.stringify(pctOk4));
  const pctOk5 = valAt('mod(50, -2)', {}, { mode: 'plain' });
  ok(pctOk5.v === 0, 'mod(50, -2) = 0（mod 函数不受闸影响）', JSON.stringify(pctOk5));
}
ok(/暂不支持|text/i.test(errOf('\\text{hello}') || ''), '\\text 明确报错', errOf('\\text{hello}'));
ok(/仅支持单个标识符/.test(errOf('\\mathrm{xy z}') || ''), '\\mathrm 多字符报错', errOf('\\mathrm{xy z}'));
{
  const p = valAt('\\cos(k\\theta)', { k: 4 }, { kind: 'polar' });
  ok(/\\theta/.test(p.latex || ''), '极坐标预览用 \\theta', p.latex);
  const c = valAt('(x > 0 ? x : -x)', { x: 2 });
  ok(/\\begin\{cases\}/.test(c.latex || ''), '条件式预览用 cases', c.latex);
  ok(/\\bmod/.test(c.latex || '') === false, '条件式预览不含多余 mod', c.latex);
  const mod = valAt('a \\bmod b', { a: 5, b: 2 });
  ok(/\\bmod/.test(mod.latex || ''), '取模预览用 \\bmod', mod.latex);
}

// ---------- 10. 边界与鲁棒性（曾出现的真实缺陷） ----------
{
  // 过长的表达式：不能把异常抛给调用方，要给出可读提示
  const long = Array.from({ length: 2000 }, (_, i) => `x+${i}`).join('*');
  let thrown = null, res = null;
  try { res = parseFormula(long, { mode: 'plain', kind: 'cartesian' }); } catch (e) { thrown = e; }
  ok(!thrown, '超长表达式不抛异常', thrown && thrown.message);
  ok(res && !res.ok && /太长|过于复杂/.test(res.error?.msg || ''), '超长表达式给出友好提示', res?.error?.msg);

  // 分式作为除数：不能被左结合成 (x/a)/b
  ok(approx(valAt('x/\\frac{2}{3}', { x: 1 }).v, 1.5), 'x/\\frac{2}{3} = 1.5', JSON.stringify(valAt('x/\\frac{2}{3}', { x: 1 })));
  ok(approx(valAt('\\frac{1}{2}/\\frac{3}{4}', {}).v, 2 / 3), '\\frac{1}{2}/\\frac{3}{4} = 2/3');
  ok(approx(valAt('\\frac{1}{2}x', { x: 5 }).v, 2.5), '\\frac{1}{2}x = 2.5');
  ok(approx(valAt('\\frac12', {}).v, 0.5), '\\frac12 = 1/2（TeX 单 token 约定）');

  // 纯文本的裸函数名：不能被当成参数
  for (const [src, scope, expect, notParam] of [
    ['log x', { x: 100 }, 2, 'log'],
    ['lg x', { x: 100 }, 2, 'lg'],
    ['ln x', { x: Math.E }, 1, 'ln'],
    ['arcsin x', { x: 0.5 }, Math.PI / 6, 'arcsin'],
    ['erf x', { x: 0.5 }, 0.5204998778130465, 'erf'],
  ]) {
    const r = valAt(src, scope);
    ok(approx(r.v, expect), `plain “${src}” 数值正确`, JSON.stringify(r));
    ok(!(r.params || []).includes(notParam), `plain “${src}” 不把函数名当参数`, JSON.stringify(r.params));
  }

  // JIT 与 math.js 的数值必须一致（半远离零取整 / acot / 奇次根）
  for (const src of ['acot(-0.5)', 'acot(0)', 'round(-2.5)', 'round(-0.5)', 'round(2.5)', 'nthRoot(-8, 3)']) {
    const r = parseFormula(src, { mode: 'plain', kind: 'cartesian' });
    const mine = evalSafe(r.fn, {}, runtime());
    const ref = math.evaluate(src, {});
    ok(approx(mine, ref, 1e-12), `JIT 与 math.js 一致：${src}`, `${mine} vs ${ref}`);
  }

  // 错误提示里不能出现 undefined
  ok(!/undefined/.test(errOf('2 +') || ''), '错误提示不含 undefined', errOf('2 +'));
  ok(/表达式意外结束/.test(errOf('2 +') || ''), '表达式意外结束 → 中文提示', errOf('2 +'));
  ok(/缺少/.test(errOf('sin(x') || ''), '缺右括号 → 中文提示', errOf('sin(x'));

  // TeX 的函数实参带系数与上标
  ok(approx(valAt('\\sin 2x^2', { x: 1 }).v, Math.sin(2)), '\\sin 2x^2 = sin(2x²)', JSON.stringify(valAt('\\sin 2x^2', { x: 1 })));
  ok(approx(valAt('\\sin 2xy', { x: 1, y: 1 }).v, Math.sin(2)), '\\sin 2xy = sin(2x)·y');

  // \\phi 与 \\varphi 是两个不同符号
  ok(JSON.stringify(paramsOf('\\phi + \\varphi')) === JSON.stringify(['phi', 'varphi']), '\\phi 与 \\varphi 是不同参数', JSON.stringify(paramsOf('\\phi + \\varphi')));

  // 等号左边是方程时要报错，而不是悄悄画成常数
  ok(!!errOf('sin(x)=0'), 'sin(x)=0 报错', errOf('sin(x)=0'));
  ok(!!errOf('x=3'), 'x=3 报错', errOf('x=3'));
  ok(!errOf('y = x^2'), 'y = x^2 正常');
  ok(!errOf('f(x) = x^2'), 'f(x) = x^2 正常');
  ok(!!errOf('y='), 'y= 右边为空时报错', errOf('y='));
}

// ---------- 11. 等号左边是「方程」时要报错，不能悄悄画成常数 ----------
{
  const errOfKind = (src, kind = 'cartesian') => {
    const r = parseFormula(src, { mode: 'auto', kind });
    return r.ok ? null : r.error.msg;
  };
  // 自变量写在左边 = 方程
  ok(!!errOfKind('t = 2', 'cartesian'), '直角坐标下 “t = 2” 报错（不是常数定义）', errOfKind('t = 2', 'cartesian'));
  ok(!!errOfKind('x = 3', 'polar'), '极坐标下 “x = 3” 报错', errOfKind('x = 3', 'polar'));
  ok(!!errOfKind('t = 2', 'polar'), '极坐标下 “t = 2” 报错', errOfKind('t = 2', 'polar'));
  ok(!!errOfKind('x = 3', 'surface'), '三维下 “x = 3” 报错', errOfKind('x = 3', 'surface'));
  // 输出名（y / r / x(t) / z）仍然正常剥离
  ok(valAt('y = 2x', { x: 3 }).v === 6, '直角坐标 “y = …” 仍是函数定义');
  ok(valAt('r = \\cos(t)', { t: 0 }, { kind: 'polar' }).v === 1, '极坐标 “r = …” 仍是函数定义');
  ok(valAt('x = t', { t: 2 }, { kind: 'parametric' }).v === 2, '参数方程 “x = …” 仍是函数定义');
  // LaTeX 命令写在左边 = 定义了一个变量，本项目没有这种语法 → 报错而不是丢掉定义
  ok(!!errOfKind('\\alpha = 0.5'), '\\alpha = 0.5 报错（不能悄悄丢定义）', errOfKind('\\alpha = 0.5'));
  // 数学函数名写在左边 = 方程（名单要全，否则 asinh(x)=0 会被当成函数定义）
  ok(!!errOfKind('asinh(x) = 0'), 'asinh(x)=0 报错', errOfKind('asinh(x)=0'));
  ok(!!errOfKind('sech(x) = 1'), 'sech(x)=1 报错', errOfKind('sech(x)= 1'));
  ok(!!errOfKind('trunc(x) = 1'), 'trunc(x)=1 报错', errOfKind('trunc(x)= 1'));
}

// ---------- 12. math.js 回退路径（JIT 编译不了的表达式） ----------
{
  // 位运算这类表达式走 ast.compile() 回退路径：
  // math.js 的 compile() 返回的是 evaluate()，不是 eval() —— 用错方法会抛 TypeError，
  // 而异常会被采样处的 try/catch 吞掉 → 曲线整条空白且没有任何报错
  const r = parseFormula('x & 1', { mode: 'auto', kind: 'cartesian' });
  ok(r.ok, '位运算表达式能编译', r.error?.msg);
  ok(r.jit === false, '位运算确实走的是回退路径（非 JIT）', `jit=${r.jit}`);
  const v = evalSafe(r.fn, { x: 6 }, runtime());
  ok(v === (6 & 1), '回退路径求值正确（6 & 1 = 0）', String(v));
}

// ---------- 13. \\log10 与 TeX 系数约定 ----------
{
  ok(valAt('\\log10(100)').v === 2, '\\log10(100) = 2', String(valAt('\\log10(100)').v));
  ok(valAt('log10(100)').v === 2, '纯文本 log10(100) = 2', String(valAt('log10(100)').v));
  // \\sin \\omega x → sin(ωx)（TeX 约定：系数紧跟字母属于同一项）
  const a = valAt('\\sin \\omega x', { omega: 2, x: 1 }).v;
  ok(Math.abs(a - Math.sin(2)) < 1e-12, '\\sin \\omega x = sin(ωx)', String(a));
  // \\sin 2x → sin(2x)，但 \\sin 2xy → sin(2x)·y（只吸收一个尾随标识符）
  ok(Math.abs(valAt('\\sin 2x', { x: 1 }).v - Math.sin(2)) < 1e-12, '\\sin 2x = sin(2x)');
  ok(Math.abs(valAt('\\sin 2xy', { x: 1, y: 3 }).v - Math.sin(2) * 3) < 1e-12, '\\sin 2xy = sin(2x)·y');

  // 自变量不吸收后面的字母：\sin x y = sin(x)·y（不是 sin(x·y)）
  ok(Math.abs(valAt('\\sin x y', { x: 1, y: 3 }).v - Math.sin(1) * 3) < 1e-12, '\\sin x y = sin(x)·y');
  // 参数系数 + 自变量：\sin ax = sin(a·x)（最常见的 sin(ax) 写法）
  ok(Math.abs(valAt('\\sin ax', { a: 2, x: 1 }).v - Math.sin(2)) < 1e-12, '\\sin ax = sin(a·x)');
  // 自变量在极坐标里是 t：\sin t r = sin(t)·r
  ok(Math.abs(valAt('\\sin t r', { t: 1, r: 3 }, { kind: 'polar' }).v - Math.sin(1) * 3) < 1e-12, '\\sin t r（极坐标）= sin(t)·r');
  ok(Math.abs(valAt('\\sin at', { a: 2, t: 1 }, { kind: 'polar' }).v - Math.sin(2)) < 1e-12, '\\sin at（极坐标）= sin(a·t)');
  // 直角坐标里 θ 是自己的参数，不折成 t：折成 t 会让「用户的 θ」和「用户自己写的 t」
  // 挤进同一根滑块（\theta + t 变成 t + t，面板也分不清哪根是 θ）。
  // 极坐标 / 参数方程里 θ 才折成自变量 t（那正是 README 承诺的「极坐标：\theta（或 t）」）。
  ok(Math.abs(valAt('\\sin \\theta x', { theta: 2, x: 1 }).v - Math.sin(2)) < 1e-12, '\\sin \\theta x（直角坐标）= sin(θ·x)');
  ok(JSON.stringify([...paramsOf('\\theta + t')].sort()) === JSON.stringify(['t', 'theta']),
    '直角坐标：\\theta 与 t 是两个不同的参数', JSON.stringify(paramsOf('\\theta + t')));
  ok(JSON.stringify(paramsOf('\\sin \\theta r', 'polar')) === JSON.stringify(['r']),
    '极坐标：\\theta 折成自变量 t，不算参数', JSON.stringify(paramsOf('\\sin \\theta r', 'polar')));
  // 两个都不是自变量：\sin ab = sin(a)·b
  ok(Math.abs(valAt('\\sin ab', { a: 2, b: 1 }).v - Math.sin(2)) < 1e-12, '\\sin ab = sin(a)·b');
  // 函数命令不能被当成系数吸收：\sin 2\cos x = sin(2)·cos(x)
  ok(Math.abs(valAt('\\sin 2\\cos x', { x: 1 }).v - Math.sin(2) * Math.cos(1)) < 1e-12, '\\sin 2\\cos x = sin(2)·cos(x)');
  ok(Math.abs(valAt('\\sin \\omega \\cos x', { omega: 2, x: 1 }).v - Math.sin(2) * Math.cos(1)) < 1e-12, '\\sin \\omega \\cos x = sin(ω)·cos(x)');
  // 函数实参里的下标变量：\sin x_1 合法
  ok(Math.abs(valAt('\\sin x_1', { x_1: 1 }).v - Math.sin(1)) < 1e-12, '\\sin x_1 = sin(x_1)');
  // 系数吸收后的变量也允许带下标：\sin 2x_1 = sin(2·x₁)（此前会误报「下标只能接在变量名后」）
  ok(Math.abs(valAt('\\sin 2x_1', { x_1: 1 }).v - Math.sin(2)) < 1e-12, '\\sin 2x_1 = sin(2·x₁)');
  // 函数实参里的上标：\sin x^2、\sin 2x^2（上标属于变量这一项）
  ok(Math.abs(valAt('\\sin x^2', { x: 2 }).v - Math.sin(4)) < 1e-12, '\\sin x^2 = sin(x²)');
  ok(Math.abs(valAt('\\sin 2x^2', { x: 1 }).v - Math.sin(2)) < 1e-12, '\\sin 2x^2 = sin(2x²)');
  // 裸写的常量词 pi 也能当系数：\sin pi x = sin(πx)
  ok(Math.abs(valAt('\\sin pi x', { x: 1 }).v - Math.sin(Math.PI)) < 1e-9, '\\sin pi x = sin(πx)');
  // 普通写法与 LaTeX 路径的对应行为。普通写法里连续字母是一个名字（math.js 语义），
  // 所以 'sin ax' 的参数是 'ax'；要表达 sin(a·x) 得写成 'sin a x'（分得开才走系数规则）
  ok(JSON.stringify(paramsOf('sin ax')) === JSON.stringify(['ax']), 'sin ax → 名字 ax（math.js 语义）', JSON.stringify(paramsOf('sin ax')));
  ok(Math.abs(valAt('sin a x', { a: 2, x: 1 }).v - Math.sin(2)) < 1e-12, 'sin a x = sin(a·x)（普通写法，系数规则）');
  ok(Math.abs(valAt('sin x y', { x: 1, y: 3 }).v - Math.sin(1) * 3) < 1e-12, 'sin x y = sin(x)·y（普通写法）');
  ok(Math.abs(valAt('sin 2 x', { x: 1 }).v - Math.sin(2)) < 1e-12, 'sin 2 x = sin(2x)（数字与 x 分开也不丢 x）');
  ok(Math.abs(valAt('sin asinh x', { x: 0.5 }).v - Math.sin(Math.asinh(0.5))) < 1e-12, 'sin asinh x = sin(asinh(x))（嵌套函数）');
  ok(!paramsOf('sin asinh x').includes('asinh'), 'asinh 不被当成参数', JSON.stringify(paramsOf('sin asinh x')));
  ok(Math.abs(valAt('square x', { x: 3 }).v - 9) < 1e-12, 'square x = x²（普通写法认识 square）');
}

// ---------- 14. 普通写法的语法能力（与 LaTeX 通道对齐） ----------
{
  // 函数名后带上标：sin^2 x = (sin x)²（TeX 约定：上标属于整个函数调用）
  ok(Math.abs(valAt('sin^2(x)', { x: 1 }).v - Math.sin(1) ** 2) < 1e-12, 'sin^2(x) = (sin x)²', valAt('sin^2(x)', { x: 1 }).v);
  ok(Math.abs(valAt('sin^2 x', { x: 1 }).v - Math.sin(1) ** 2) < 1e-12, 'sin^2 x = (sin x)²', valAt('sin^2 x', { x: 1 }).v);
  ok(Math.abs(valAt('cos^2 x', { x: 1 }).v - Math.cos(1) ** 2) < 1e-12, 'cos^2 x = (cos x)²', valAt('cos^2 x', { x: 1 }).v);
  ok(Math.abs(valAt('\\sin^2 x', { x: 1 }).v - Math.sin(1) ** 2) < 1e-12, '\\sin^2 x = (sin x)²');

  // 函数名后紧跟数字：sin2x = sin(2x)（以前整个 sin2x 被当成一个符号，
  // 面板凭空多一根恒 NaN 的滑块，曲线整条空白却没有报错）
  ok(Math.abs(valAt('sin2x', { x: 1 }).v - Math.sin(2)) < 1e-12, 'sin2x = sin(2x)', valAt('sin2x', { x: 1 }).v);
  ok(Math.abs(valAt('cos2x', { x: 1 }).v - Math.cos(2)) < 1e-12, 'cos2x = cos(2x)', valAt('cos2x', { x: 1 }).v);
  ok(JSON.stringify(paramsOf('sin2x')) === JSON.stringify([]), 'sin2x 不产生幽灵参数', JSON.stringify(paramsOf('sin2x')));

  // 名字里带数字的函数不能被拦腰截断：atan2 / log2 / log10
  ok(Math.abs(valAt('atan2(x, a)', { x: 1, a: 2 }).v - Math.atan2(1, 2)) < 1e-12, 'atan2(x,a) 正常');
  ok(Math.abs(valAt('log2 x', { x: 8 }).v - 3) < 1e-12, 'log2 x = log₂x', valAt('log2 x', { x: 8 }).v);
  ok(Math.abs(valAt('log10 x', { x: 100 }).v - 2) < 1e-12, 'log10 x = 2', valAt('log10 x', { x: 100 }).v);

  // 「缺少参数」与「嵌套过深」必须分开报错：以前共用一句「函数嵌套过深」，
  // 用户会照着去给内层加括号，越改越错
  ok(/缺少参数/.test(errOf('sin') || ''), '裸 sin 报「缺少参数」', errOf('sin'));
  ok(/缺少参数/.test(errOf('x + sin') || ''), 'x + sin 报「缺少参数」', errOf('x + sin'));
  ok(!/嵌套过深/.test(errOf('sin') || ''), '裸 sin 不再报「嵌套过深」', errOf('sin'));

  // 普通写法的左值不再是「方程/变量定义」时静默剥掉
  ok(/方程/.test(errOf('a = 3') || ''), '普通写法 a = 3 报错（与 \\alpha = 0.5 一致）', errOf('a = 3'));
  ok(/方程/.test(errOf('alpha = 0.5') || ''), '普通写法 alpha = 0.5 报错', errOf('alpha = 0.5'));
  ok(!errOf('y = x^2'), 'y = x^2 仍然正常');

  // 希腊字母：普通写法与 LaTeX 通道同名（α → alpha）
  ok(JSON.stringify(paramsOf('α + β')) === JSON.stringify(['alpha', 'beta']), 'α β → alpha beta', JSON.stringify(paramsOf('α + β')));
  ok(JSON.stringify(paramsOf('\\alpha + \\beta')) === JSON.stringify(['alpha', 'beta']), '\\alpha \\beta → alpha beta');

  // 常用符号
  ok(JSON.stringify(paramsOf('∞')) === JSON.stringify([]), '∞ 是常量不是参数', JSON.stringify(paramsOf('∞')));
  ok(Math.abs(valAt('x ≤ 3', { x: 2 }).v - 1) < 1e-12, 'x ≤ 3 写成关系运算', valAt('x ≤ 3', { x: 2 }).v);
  ok(Math.abs(valAt('x ≠ 3', { x: 2 }).v - 1) < 1e-12, 'x ≠ 3 写成关系运算', valAt('x ≠ 3', { x: 2 }).v);

  // 对数底数：log_2 x / log2x
  ok(Math.abs(valAt('log_2 x', { x: 8 }).v - 3) < 1e-12, 'log_2 x = log₂x', valAt('log_2 x', { x: 8 }).v);
  ok(Math.abs(valAt('log2x', { x: 8 }).v - 3) < 1e-12, 'log2x = log₂x', valAt('log2x', { x: 8 }).v);
  ok(JSON.stringify(paramsOf('log_2 x')) === JSON.stringify([]), 'log_2 x 不产生幽灵参数', JSON.stringify(paramsOf('log_2 x')));
  // 底数含科学计数法：log_1e2 x = log₁₀₀x（指数段不能被丢给真数）
  ok(Math.abs(valAt('log_1e2 x', { x: 100 }).v - 1) < 1e-12, 'log_1e2 x = log₁₀₀x', valAt('log_1e2 x', { x: 100 }).v);
  // log_2 x + 1：真数是 x，+1 在外面（曾被吞成真数一部分）
  ok(Math.abs(valAt('log_2 x + 1', { x: 8 }).v - 4) < 1e-12, 'log_2 x + 1 = 4', valAt('log_2 x + 1', { x: 8 }).v);
  // 悬空底数 + 二元运算：明确报「缺少真数」，不再静默 log(x,2)
  ok(/缺少真数/.test(errOf('log_2 + x') || ''), 'log_2 + x 报「缺少真数」', errOf('log_2 + x'));
  // 下标名紧挨小数：plain 通道与 LaTeX 通道一致地明确报错（曾静默读成 a_1·0.5）
  ok(/下标名不支持小数点/.test(errOf('a_1.5') || ''), 'a_1.5 报下标小数点错误', errOf('a_1.5'));
  ok(!errOf('x_1 + 0.5'), '下标名 + 空格小数（两个独立的数）正常', errOf('x_1 + 0.5'));

  // arc-h 全称：arcsinh/arccosh/arctanh 两条通道都认（曾报「未知函数」/幽灵参数）
  ok(Math.abs(valAt('arcsinh(x)', { x: 1 }).v - Math.asinh(1)) < 1e-12, 'arcsinh(x) = asinh(x)');
  ok(!paramsOf('arcsinh x').includes('arcsinh'), 'arcsinh x 不产生幽灵参数', JSON.stringify(paramsOf('arcsinh x')));
  ok(!errOf('\\arcsinh(x)'), '\\arcsinh(x) LaTeX 通道可用', errOf('\\arcsinh(x)'));
  // arc-h 全称写「xxx(x) = 0」是方程不是函数定义（MATH_FN_NAMES 全名单）
  ok(/方程/.test(errOf('arcsinh(x) = 0') || ''), 'arcsinh(x) = 0 报方程错误（不画常数线）', errOf('arcsinh(x) = 0'));

  // 裸逻辑词：给出可操作提示；not(x>0) 是函数调用，不能误伤
  ok(/逻辑运算符/.test(errOf('not') || ''), '裸 not 报逻辑运算符提示', errOf('not'));
  ok(!errOf('not(x>0)'), 'not(x>0) 是函数调用，不报错', errOf('not(x>0)'));

  // 数组写法：不要再把 math.js 的内部节点类型甩给用户
  ok(/数组/.test(errOf('[0,1]') || ''), '[0,1] 报数组提示', errOf('[0,1]'));
  ok(!/ArrayNode/.test(errOf('[0,1]') || ''), '错误信息里不再出现 ArrayNode', errOf('[0,1]'));
}

// ---------- 15. Γ（\Gamma）的身份：紧跟括号才是 gamma 函数，否则是大写字母参数 ----------
{
  // 早先 \Gamma 一律当函数：\Gamma + x 被静默改写成 gamma(x)，
  // 语义变了却不报错；\Gamma 单独出现直接报「函数缺少参数」。
  // 现在与 \Delta / \Omega / 普通写法的 Gamma 统一：没有括号就是参数 Γ。
  ok(JSON.stringify(paramsOf('\\Gamma + x')) === JSON.stringify(['Gamma']),
    '\\Gamma + x → 参数 Gamma', JSON.stringify(paramsOf('\\Gamma + x')));
  ok(JSON.stringify(paramsOf('\\Gamma')) === JSON.stringify(['Gamma']),
    '\\Gamma 单独出现 → 参数 Gamma', JSON.stringify(paramsOf('\\Gamma')));
  ok(JSON.stringify(paramsOf('\\Gamma x')) === JSON.stringify(['Gamma']),
    '\\Gamma x → 参数 Gamma', JSON.stringify(paramsOf('\\Gamma x')));
  ok(Math.abs(valAt('\\Gamma + x', { Gamma: 3, x: 2 }).v - 5) < 1e-12,
    '\\Gamma + x 取值 = Gamma+x', valAt('\\Gamma + x', { Gamma: 3, x: 2 }).v);

  // 紧跟括号仍然是 gamma 函数（TeX 惯例，README 记的就是 \Gamma(n)）
  ok(JSON.stringify(paramsOf('\\Gamma(x)')) === JSON.stringify([]),
    '\\Gamma(x) 不产生参数', JSON.stringify(paramsOf('\\Gamma(x)')));
  ok(Math.abs(valAt('\\Gamma(4)', {}).v - 6) < 1e-12, '\\Gamma(4) = 6', valAt('\\Gamma(4)', {}).v);
  ok(Math.abs(valAt('\\Gamma\\left(4\\right)', {}).v - 6) < 1e-12,
    '\\Gamma\\left(4\\right) = 6', valAt('\\Gamma\\left(4\\right)', {}).v);

  // 预览必须能原样粘回：函数形态回灌仍是函数，不能滑成「参数 Gamma × 4」
  {
    const r = parseFormula('\\Gamma(4)');
    ok(r.ok && r.latex.includes('\\Gamma\\left('), 'gamma 函数的预览带括号', r.latex);
    const back = parseFormula(r.latex);
    ok(back.ok && back.params.length === 0 && Math.abs(evalSafe(back.fn, {}, runtime()) - 6) < 1e-12,
      'gamma 预览回灌仍是函数（不滑成参数乘法）', back.ok ? JSON.stringify(back.params) : back.error?.msg);
    const rp = parseFormula('\\Gamma + x');
    const backp = rp.ok ? parseFormula(rp.latex) : null;
    ok(backp && backp.ok && JSON.stringify(backp.params) === JSON.stringify(['Gamma']),
      '参数 Gamma 的预览回灌仍是参数', backp ? JSON.stringify(backp.params) : 'ERR');
  }

  // 普通写法：Gamma 是参数，Gamma(...) 是 gamma 函数（与 LaTeX 通道同规则）
  ok(JSON.stringify(paramsOf('Gamma + x')) === JSON.stringify(['Gamma']),
    '普通写法 Gamma + x → 参数 Gamma', JSON.stringify(paramsOf('Gamma + x')));
  ok(!errOf('Gamma(x)'), '普通写法 Gamma(x) 不再报「未知函数」', errOf('Gamma(x)'));
  ok(Math.abs(valAt('Gamma(x)', { x: 4 }).v - 6) < 1e-12, '普通写法 Gamma(x) = 6', valAt('Gamma(x)', { x: 4 }).v);
  ok(Math.abs(valAt('Γ(4)', {}).v - 6) < 1e-12, 'Unicode Γ(4) = 6', valAt('Γ(4)', {}).v);
}

// ---------- 16. e 与 E：常量与参数靠大小写区分（README 已写明） ----------
{
  ok(JSON.stringify(paramsOf('e^x')) === JSON.stringify([]), 'e 是常量不是参数', JSON.stringify(paramsOf('e^x')));
  ok(Math.abs(valAt('e^0', {}).v - 1) < 1e-12, 'e^0 = 1', valAt('e^0', {}).v);
  ok(JSON.stringify(paramsOf('E*x')) === JSON.stringify(['E']), 'E 是参数', JSON.stringify(paramsOf('E*x')));
  ok(Math.abs(valAt('E*x', { E: 3, x: 2 }).v - 6) < 1e-12, 'E*x 用参数值', valAt('E*x', { E: 3, x: 2 }).v);
}

// ---------- 17. 度数：° / \deg / \degree / ^\circ 四种写法一个口径 ----------
{
  const half = Math.PI / 2;
  // 普通通道：sin 30° 此前被拆成 sin(30)·π/180 ≈ -0.017（正确值 0.5，差 30 倍），
  // 而且加不加括号结果不同（sin(30°) 是对的）——静默错值。
  ok(Math.abs(valAt('sin 30°', {}).v - 0.5) < 1e-12, '普通写法 sin 30° = 0.5', valAt('sin 30°', {}).v);
  ok(Math.abs(valAt('sin(30°)', {}).v - 0.5) < 1e-12, '普通写法 sin(30°) = 0.5', valAt('sin(30°)', {}).v);
  ok(Math.abs(valAt('cos 60°', {}).v - 0.5) < 1e-12, '普通写法 cos 60° = 0.5', valAt('cos 60°', {}).v);
  ok(Math.abs(valAt('tan 45°', {}).v - 1) < 1e-12, '普通写法 tan 45° = 1', valAt('tan 45°', {}).v);
  ok(Math.abs(valAt('30°', {}).v - half / 3) < 1e-12, '普通写法 30° = 30·π/180', valAt('30°', {}).v);
  // LaTeX 通道：\sin 30\deg 此前报「函数缺少参数」（指向的原因完全不对）
  ok(Math.abs(valAt('\\sin 30\\deg', {}, { mode: 'latex' }).v - 0.5) < 1e-12,
    'LaTeX \\sin 30\\deg = 0.5', JSON.stringify(valAt('\\sin 30\\deg', {}, { mode: 'latex' })));
  ok(Math.abs(valAt('\\sin 30°', {}, { mode: 'latex' }).v - 0.5) < 1e-12,
    'LaTeX \\sin 30° = 0.5', JSON.stringify(valAt('\\sin 30°', {}, { mode: 'latex' })));
  ok(Math.abs(valAt('\\sin(30\\deg)', {}, { mode: 'latex' }).v - 0.5) < 1e-12,
    'LaTeX \\sin(30\\deg) = 0.5', JSON.stringify(valAt('\\sin(30\\deg)', {}, { mode: 'latex' })));
  ok(Math.abs(valAt('30^\\circ', {}, { mode: 'latex' }).v - half / 3) < 1e-12,
    'LaTeX 30^\\circ = 30·π/180', JSON.stringify(valAt('30^\\circ', {}, { mode: 'latex' })));
  ok(Math.abs(valAt('30\\degree', {}, { mode: 'latex' }).v - half / 3) < 1e-12,
    'LaTeX 30\\degree = 30·π/180', JSON.stringify(valAt('30\\degree', {}, { mode: 'latex' })));
  ok(Math.abs(valAt('\\degree(30)', {}, { mode: 'latex' }).v - half / 3) < 1e-12,
    'LaTeX \\degree(30) = 30·π/180', JSON.stringify(valAt('\\degree(30)', {}, { mode: 'latex' })));
}

// ---------- 18. LaTeX 通道里不带反斜杠的函数名 ----------
{
  // 此前「cos2x」被当成「c·o·s·2·x」：凭空多出 c/o/s 三根幽灵滑块 + 恒 NaN 曲线
  const r = valAt('\\frac{cos2x}{2}', { x: 1 }, { mode: 'latex' });
  ok(JSON.stringify(r.params) === JSON.stringify([]),
    'LaTeX 裸函数名 cos2x 不再拆成字母（无幽灵参数 c/o/s）', JSON.stringify(r.params));
  ok(Math.abs(r.v - Math.cos(2) / 2) < 1e-12, 'LaTeX \\frac{cos2x}{2} = cos(2x)/2', r.v);
  const p = valAt('cos2x', { x: 1 }, { mode: 'latex' });
  ok(Math.abs(p.v - Math.cos(2)) < 1e-12, 'LaTeX cos2x = cos(2x)', p.v);
  // 两条通道同名同义
  const a = valAt('cos2x', { x: 1 }, { mode: 'latex' }).v;
  const b = valAt('cos2x', { x: 1 }, { mode: 'plain' }).v;
  ok(Math.abs(a - b) < 1e-12, 'cos2x 两条通道同值', `${a} vs ${b}`);
}

// ---------- 19. LaTeX 通道的双参 log 与 mod 函数形态 ----------
{
  const lg = valAt('\\log(x, 2)', { x: 8 }, { mode: 'latex' });
  ok(Math.abs(lg.v - 3) < 1e-12, 'LaTeX \\log(x, 2) = log₂x', JSON.stringify(lg));
  const md = valAt('\\mod(x, 3)', { x: -2.1 }, { mode: 'latex' });
  ok(Math.abs(md.v - 0.9) < 1e-12, 'LaTeX \\mod(x, 3) = mod(x,3)', JSON.stringify(md));
  const vt = valAt('\\Vert x\\Vert', { x: -5 }, { mode: 'latex' });
  ok(Math.abs(vt.v - 5) < 1e-12, 'LaTeX \\Vert x\\Vert = |x|', JSON.stringify(vt));
}

// ---------- 20. 解析期不许真的执行用户的表达式 ----------
{
  // 对数的底数闸此前会把底数子表达式真的求值一遍，而白名单校验在 collectInfo
  // 之后 —— log(x, ones(65000,65000)) 在解析期就分配出约 34GB 的矩阵，
  // 一条分享链接就能把对方的标签页 OOM 打死（docs/limits.md 声称白名单防的正是这个）。
  // 现在：底数里有函数调用 → 不静态求值；那个函数随后被白名单明确拒掉。
  const r = parseFormula('y = log(x, ones(65000,65000))', { mode: 'auto', kind: 'cartesian' });
  ok(!r.ok && /不支持函数 ones/.test(r.error?.msg || ''),
    'log(x, ones(65000,65000)) 被白名单拒掉（解析期不分配矩阵）', r.error?.msg);
  const r2 = parseFormula('y = log(x, zeros(65000,65000))', { mode: 'auto', kind: 'cartesian' });
  ok(!r2.ok && /不支持函数 zeros/.test(r2.error?.msg || ''),
    'log(x, zeros(65000,65000)) 被白名单拒掉', r2.error?.msg);
  // 闸本身没被削弱：字面量底数仍然拦得住（这才是它该拦的）
  ok(!parseFormula('y = log(x, 1)', { mode: 'auto', kind: 'cartesian' }).ok, '底数 = 1 仍然被拦');
  ok(!parseFormula('y = log(x, 0)', { mode: 'auto', kind: 'cartesian' }).ok, '底数 = 0 仍然被拦');
  ok(!parseFormula('y = log(x, -3)', { mode: 'auto', kind: 'cartesian' }).ok, '底数 ≤ 0 仍然被拦');
  ok(parseFormula('y = log(x, 2)', { mode: 'auto', kind: 'cartesian' }).ok, '底数 = 2 仍然放行');
  // 参数底数（log(x, b)）照旧放行：b 求值不是数字（空作用域里是未定义符号）
  const rb = parseFormula('y = log(x, b)', { mode: 'auto', kind: 'cartesian' });
  ok(rb.ok, '参数底数 log(x, b) 仍然放行', rb.error?.msg);
}

// ---------- 21. KaTeX 预览必须能原样粘回（预览说的就是它算的） ----------
{
  // ast2latex 的一元 ± 分支此前把「并置因子」标记（juxt）丢了，
  // 于是 -log(2) * x 的预览是 -\log\, 2 \mathit{x} —— 粘回本应用的
  // LaTeX 通道后读成 log(x, 2)（= -ln(x)/ln2），与原式 -(log 2)·x 完全不同。
  // 逐条验：把预览当公式粘回去，求值必须与原式一致。
  const SCOPE = { x: 1.7, a: 1.7, b: 2.3 };
  const roundTrip = (src) => {
    const r = parseFormula(src, { mode: 'auto', kind: 'cartesian' });
    if (!r.ok) return { src, why: '原式解析失败: ' + r.error.msg };
    const back = parseFormula('y = ' + r.latex, { mode: 'auto', kind: 'cartesian' });
    if (!back.ok) return { src, why: '预览粘回解析失败: ' + back.error.msg };
    const v0 = evalSafe(r.fn, { ...SCOPE }, runtime());
    const v1 = evalSafe(back.fn, { ...SCOPE }, runtime());
    const okv = typeof v0 === 'number' && typeof v1 === 'number'
      && Math.abs(v0 - v1) <= 1e-9 * Math.max(1, Math.abs(v0));
    return { src, latex: r.latex, v0, v1, ok: okv };
  };
  const bad = [];
  for (const src of [
    'y = -log(2) * x', 'y = -cos 2 * pi', 'y = -ln 3 * a', 'y = -log10(2) * x',
    'y = -factorial(3) * x', 'y = -cbrt(8) * x', 'y = -sqrt(x) * b',
    'y = -abs(x) * b', 'y = -sin(x) * cos(x)', 'y = -x^2', 'y = -(x+1)^2',
    'y = -log(2)^3', 'y = -log(2)!', 'y = -mod(x, 3)', 'y = -e^(-x) * b',
    'y = -log(x, 2) * b', 'y = -min(x, 2) * b', 'y = -atan2(x, 1) * b',
  ]) {
    const r = roundTrip(src);
    if (!r.ok) bad.push(`${src} → ${r.latex || ''}（${r.why || `${r.v0} ≠ ${r.v1}`}）`);
  }
  ok(bad.length === 0, '预览粘回后求值一致（一元负号不再丢掉并置因子标记）',
    bad.slice(0, 4).join('；'));
  // 具体锁住三个典型：负号 + 函数因子
  const t21 = roundTrip('y = -log(2) * x');
  ok(t21.ok && Math.abs(t21.v0 - -0.51175099) < 1e-6 && Math.abs(t21.v1 - t21.v0) < 1e-9,
    '-log(2) * x：预览粘回后仍是 -(log 2)·x', `${t21.v0} vs ${t21.v1}`);
  const t21b = roundTrip('y = -cos 2 * pi');
  ok(t21b.ok && Math.abs(t21b.v1 - t21b.v0) < 1e-9,
    '-cos 2 * pi：预览粘回后仍是 -(cos 2)·π', `${t21b.v0} vs ${t21b.v1}`);
}

// ---------- 22. 字符串常量的报错指得到真实原因；math.js 常量不当幽灵滑块 ----------
{
  // 此前报错取决于字符串里恰好有哪些字母：
  //   "sin" / "log" / "ln" → 「函数嵌套过深」（字符串内容被当成函数名改写）
  //   "mod" / "pow"        → 「是内置函数名：请用括号写全参数」
  //   "abc"                → 「不支持字符串常量」
  for (const s of ['"sin"', '"log"', '"ln"', '"mod"', '"pow"', '"abc"', '"x"']) {
    const r = parseFormula(`y = ${s}`, { mode: 'auto', kind: 'cartesian' });
    ok(!r.ok && /不支持字符串常量/.test(r.error?.msg || ''),
      `字符串常量 ${s} 统一报「不支持字符串常量」`, r.ok ? 'accepted' : r.error?.msg);
  }
  // 数值型字符串仍然放行（math.js 字面量语义，docs/syntax.md 在案）
  ok(parseFormula('y = "1e-3"', { mode: 'auto', kind: 'cartesian' }).ok, '数值型字符串 "1e-3" 仍放行');
  ok(parseFormula('y = 10^"Infinity"', { mode: 'auto', kind: 'cartesian' }).ok, '数值型字符串 "Infinity" 仍放行');
}
{
  // math.js 的常量不该变成幽灵滑块：SQRT2 的值是定值，滑块一动数学上就是错的
  for (const [name, val] of [['SQRT2', Math.SQRT2], ['LN2', Math.LN2], ['LN10', Math.LN10],
    ['LOG2E', Math.LOG2E], ['LOG10E', Math.LOG10E], ['SQRT1_2', Math.SQRT1_2]]) {
    const r = parseFormula(`y = ${name} * x`, { mode: 'auto', kind: 'cartesian' });
    ok(r.ok && !r.params.includes(name), `${name} 是常量、不出滑块`, JSON.stringify(r.params));
    // 取值与 math.js 一致（JIT 内联 vs math.js 原生求值）
    const v = evalSafe(r.fn, { x: 2 }, runtime());
    const mr = math.evaluate(`${name} * 2`);
    ok(Math.abs(v - mr) < 1e-12, `${name} 两条路径取值一致`, `${v} vs ${mr}`);
    void val;
  }
  // phi / E 是有意留给用户的参数（expr.js 顶部注释在案）：不受本次扩名单影响
  const rp = parseFormula('y = phi * x', { mode: 'auto', kind: 'cartesian' });
  ok(rp.ok && rp.params.includes('phi'), 'phi 仍是有意交给滑块的参数', JSON.stringify(rp.params));
}

console.log(`\n通过 ${pass} / ${pass + fail}`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
