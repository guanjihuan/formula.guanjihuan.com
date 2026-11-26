// 公式解析管线：原始文本 → math.js AST → JIT JS 函数 + 参数识别 + LaTeX 预览
import { latexToMath, isLatexLike, LatexError, SET_LITERAL_MSG, hasTopLevelComma } from './latex2math.js';
import { astToLatex } from './ast2latex.js';

const math = globalThis.math;

// 内部实现：坐标系登记（main.js 的同名局部常量与此无关）
const KINDS = {
  cartesian:   { indep: ['x'],        label: '直角坐标 y=f(x)' },
  polar:       { indep: ['t'],        label: '极坐标 r=f(θ)' },
  parametric:  { indep: ['t'],        label: '参数方程 (x,y)(t)' },
  surface:     { indep: ['x', 'y'],   label: '三维曲面 z=f(x,y)' },
};

// 注意：phi 不作为常量（math.js 里它是黄金分割，但用户更常把它当参数 φ）
// 注意：degree 不作为常量 —— 它在本项目所用的 math.js 里根本不是符号，
// 当常量会导致「JIT 路径给出 0.01745、回退路径给出 NaN」两条路径结果不一致；
// 交出去当普通参数反而更合理（JIT 与回退都从滑块取值）。
// E（大写）同理：它是 math.js 的欧拉数，但用户写 E 多半是「一个参数」，
// 与 phi 同理交给滑块（math.js 求值时作用域优先于内置常量，两条路径一致）。
// i 在常量名单里（math.js 的 i 是虚数单位），但见 collectInfo 里的显式拒绝：
// 本项目没有复数支持，i 只会让整条曲线变 NaN 且毫无报错。
//
// math.js 的另外几个常量（LN2 / LN10 / LOG2E / LOG10E / SQRT1_2 / SQRT2）
// 也在名单里：这些名字不会有人拿来当参数（phi、E 会），留在名单外会让
// 「y = SQRT2 * x」凭空多一根名叫 SQRT2 的滑块 —— 而它的值是定值
// （1.41421…），滑块一动数学上就是错的。
export const CONST_NAMES = new Set([
  'pi', 'e', 'i', 'tau', 'Infinity', 'NaN', 'true', 'false', 'null',
  'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT1_2', 'SQRT2',
]);

// 常量 → 数值（JIT 内联用）
// 原型链上查找会让 `constructor`/`toString` 这类名字拿到 Object.prototype 的成员：
// CONST_VALUES['toString'] 是函数 → 编译出的代码把用户的变量名变成了函数调用。
// 一律用 null 原型对象 + hasOwn 双重保险。
const CONST_VALUES = Object.assign(Object.create(null), {
  pi: 'Math.PI', e: 'Math.E', tau: '(2*Math.PI)',
  Infinity: 'Infinity', i: 'NaN',
  // math.js 的另外几个常量：与 CONST_NAMES 同一份名单，两边必须对齐 ——
  // 名单里有而这里没有，JIT 路径就会去作用域里找一个不存在的符号（→ NaN）。
  LN2: 'Math.LN2', LN10: 'Math.LN10', LOG2E: 'Math.LOG2E', LOG10E: 'Math.LOG10E',
  SQRT1_2: 'Math.SQRT1_2', SQRT2: 'Math.SQRT2',
});

// ---------- 文本预处理 ----------
// 左侧可以是变量（y = x^2）或函数定义（f(x) = x^2）；
// 若是 name(非标识符) = …，那更像一条方程而非定义，不能悄悄丢掉左边。
// 左边的名字允许 unicode 字母：手打的希腊字母（α = 0.5）与 ASCII 拼写
// （alpha = 0.5）必须得到同一条提示。此前 LHS_RE 只认 ASCII 字母，
// unicode 版会一路掉到 math.js 的解析错误里，报「不支持定义/赋值」——
// 同一个含义（写错了）两种通道两种文案，用户以为自己写了语法糖。
const LHS_RE = /^\s*(\\?[\p{L}][\p{L}\p{N}_]*)\s*=(?!=)/u;
const LHS_FN_RE = /^\s*(\\?[\p{L}][\p{L}\p{N}_]*)\s*\(([^()]*)\)\s*=(?!=)/u;
const IDENT_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
// 常见数学函数名：左边是这些名字时，“sin(x) = …” 一定是方程而不是函数定义
// 名单要全：漏掉一个（asinh / square / trunc…）就会把方程当成函数定义，
// 结果是「asinh(x) = 0」被画成一条常数线，用户完全看不出自己写错了
const MATH_FN_NAMES = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth',
  'asin', 'acos', 'atan', 'asec', 'acsc', 'acot', 'arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot',
  'asinh', 'acosh', 'atanh', 'sech', 'csch',
  // ar- 全称（FN_WORD_LIST / LaTeX FUNCTIONS 都认的拼写）：漏掉会让
  // 「arsinh(x) = 0」被当成函数定义剥掉左端，静默画出常数线 y=0
  'arsinh', 'arcosh', 'artanh', 'arcsinh', 'arccosh', 'arctanh',
  'log', 'ln', 'lg', 'log2', 'log10', 'exp', 'sqrt', 'cbrt', 'abs', 'sign',
  'floor', 'ceil', 'round', 'min', 'max', 'gcd', 'lcm', 'factorial', 'gamma', 'erf',
  'atan2', 'hypot', 'nthRoot', 'pow', 'square', 'fix', 'unfix', 'trunc', 'not',
  // 与 ALLOWED_FNS 对齐补齐：漏一个就会让「acoth(x) = 0」这类方程被当成函数定义，
  // 画成一条常数线，用户完全看不出自己写错了
  'acoth', 'mod', 're', 'im', 'arg', 'conj',
]);

// 每种坐标系的「输出名」：等号左边写这些名字时表示「我要求 y = …」，可以安全剥离。
// 与之相对，自变量（x / t）写在左边一定是方程 —— 不报错的话会被当成「常数定义」
// 悄悄画成一条水平线（例如直角坐标下写 “t = 2”）。
const OUTPUT_NAMES = {
  cartesian: ['y'],
  polar: ['r'],
  parametric: ['x', 'y'],
  surface: ['z'],
};

// θ 是不是「自变量本身」：极坐标与参数方程的自变量都是 t（面板与预览里 t 显示成 θ），
// 于是 θ 必须折成 t；直角坐标与曲面里 t 是自由的参数名，θ 自成一根滑块。
// LaTeX 通道同一规则（latex2math.js 的 THETA_IS_T），两条通道必须一致。
const THETA_IS_SELF = (kind) => kind === 'polar' || kind === 'parametric';

const eqError = (lhs, kind = 'cartesian') => {
  const out = { cartesian: 'y', polar: 'r', parametric: 'x(t) 或 y(t)', surface: 'z' }[kind] || 'y';
  return {
    msg: `等号左边 “${lhs}” 看起来是一条方程，而不是函数定义。`
      + '若要绘制隐式曲线（如 x²+y²=1），请切换到「参数方程」模式；'
      + `若只是想画常数函数，请把左边改成 “${out}”。`,
  };
};

// 参数方程的 x(t) / y(t) 是同一个框里的两行：左端写反了（把 y(t)=… 写进第一行）
// 静默剥掉左端就会画成镜像的曲线 —— 明确指出填反了，别让用户对着曲线猜
const roleError = (role, lhs) => {
  const other = role === 'x' ? 'y' : 'x';   // 写反了的那一式应该在另一行
  return {
    msg: `第一行是 ${role}(t) 那一式，你写的却是 “${lhs}”：两式多半填反了 —— `
      + `请把 “${lhs}” 放到第二行（第二行是 ${other}(t)），或把左端改成 ${role}(t)。`,
  };
};

function stripLhs(text, kind = 'cartesian', role = '') {
  const mfn = LHS_FN_RE.exec(text);
  if (mfn) {
    const args = mfn[2].split(',').map((s) => s.trim()).filter((s) => s.length)
      // 惯用写法 r(θ)=／x(t)=：θ 在极坐标/参数方程下就是自变量本身。
      // 先归一成 t，否则 IDENT_RE 拒掉希腊字母，「r(θ) = sin θ」会被误判成方程。
      // 直角坐标/曲面下 θ 是自成一个参数（与正文同一规则，见 preprocessPlain），
      // LaTeX 写法的 \theta 也一并归一（IDENT_RE 不收反斜杠）。
      .map((a) => {
        // θ 的三种写法（θ / \theta / theta）走同一套规则
        const m = /^\\?(theta|vartheta)$/i.exec(a);
        if (!m) return a === 'θ' ? (THETA_IS_SELF(kind) ? 't' : 'theta') : a;
        return THETA_IS_SELF(kind) ? 't' : m[1].toLowerCase();
      });
    const allIdents = args.length > 0 && args.every((a) => IDENT_RE.test(a));
    const fname = mfn[1].trim().replace(/^\\/, '');
    if (allIdents && !MATH_FN_NAMES.has(fname.toLowerCase())) {
      // “x(t)=…” 写在非参数方程模式：那是参数方程写法，静默剥离会画成
      // y=cos(t)（t 沦为看不见的参数）——直接指出该切到哪个模式
      if ((fname === 'x' || fname === 'y') && args.includes('t') && kind !== 'parametric') {
        const alt = kind === 'polar' ? 'r = …' : kind === 'surface' ? 'z = …（自变量用 x、y）' : 'y = f(x)';
        return { body: text, lhs: null, lhsError: {
          msg: `“${fname}(t)=…” 是参数方程的写法：请切换到「参数方程」模式（可分别填 x(t) 与 y(t)）；当前模式下请直接写 ${alt}。`,
        } };
      }
      // 参数方程的两个框各有角色：左端与框不符就是填反了
      if (role && (fname === 'x' || fname === 'y') && fname !== role) {
        return { body: text, lhs: null, lhsError: roleError(role, `${fname}(${args.join(', ')})`) };
      }
      return { body: text.slice(mfn[0].length), lhs: `${mfn[1]}(${args.join(', ')})` };
    }
    // 形如 log(8) = 3 / sin(x+1) = 0 / sin(x) = 0 —— 是方程，不是函数定义
    return { body: text, lhs: null, lhsError: eqError(`${fname}(${mfn[2].trim()})`, kind) };
  }
  const m = LHS_RE.exec(text);
  if (!m) return { body: text, lhs: null };
  const raw = m[1].trim();
  const name = raw.replace(/^\\/, '');
  // 左边是本坐标系的自变量（x = 3 / t = 2）时是方程，不是“y = f(x)”
  if ((KINDS[kind]?.indep || []).includes(name)) {
    return { body: text, lhs: null, lhsError: eqError(name, kind) };
  }
  // 极坐标 / 参数方程下 theta 词形就是自变量（正文折叠认它，左边同样得认）：
  // 「theta = 2」剥掉左边会画成 r=2 常数圆，与「t = 2」报错的行为必须对齐
  if (THETA_IS_SELF(kind) && /^\\?theta$/i.test(name)) {
    return { body: text, lhs: null, lhsError: eqError(name, kind) };
  }
  // 「x = …」/「y = …」这种不带自变量的左端：参数方程里也分角色
  if (role && (name === 'x' || name === 'y') && name !== role) {
    return { body: text, lhs: null, lhsError: roleError(role, raw) };
  }
  // 左边既不是自变量、也不是本坐标系的输出名（y / r / z）时：
  // 它要么是一条方程（a = 3），要么是「定义一个变量」（\alpha = 0.5 / alpha = 0.5）。
  // 本项目没有变量定义语法，悄悄剥掉左边就会把用户写的东西丢掉（画出来的不是他写的式子），
  // 所以一律报错。LaTeX 命令左边（\alpha = 0.5）本来就走这条分支，
  // 普通写法（alpha = 0.5）以前却能通过 —— 同一个含义，两条通道两种行为。
  const outs = OUTPUT_NAMES[kind] || [];
  if (!outs.includes(name)) {
    return { body: text, lhs: null, lhsError: eqError(raw, kind) };
  }
  return { body: text.slice(m[0].length), lhs: raw };
}

// 普通写法的 Unicode → ASCII 归一：让「手打的希腊字母 / 符号」与 LaTeX 通道
// 得到同一个参数名（α 与 \alpha 都是 alpha），两条通道不再给出两个不同的滑块。
// γ / Γ 也归一：γ → gamma（与 \gamma 同名），Γ → Gamma（与 \Gamma 同名）。
// 「是不是函数」一律由括号决定：gamma(x) 是函数，裸 gamma 是参数 ——
// 与 LaTeX 通道「\Gamma 只在紧跟括号时是函数」完全对齐。
const PLAIN_REPL = [
  [/π/g, ' pi '], [/φ/g, ' phi '], [/ϕ/g, ' phi '], [/ω/g, ' omega '],
  [/Δ/g, ' Delta '], [/δ/g, ' delta '], [/λ/g, ' lambda '], [/μ/g, ' mu '], [/σ/g, ' sigma '],
  [/α/g, ' alpha '], [/β/g, ' beta '], [/ε/g, ' epsilon '], [/ζ/g, ' zeta '],
  [/η/g, ' eta '], [/ι/g, ' iota '], [/κ/g, ' kappa '], [/ν/g, ' nu '],
  [/ξ/g, ' xi '], [/ο/g, ' omicron '], [/ρ/g, ' rho '], [/ς/g, ' varsigma '],
  [/τ/g, ' tau '], [/υ/g, ' upsilon '], [/χ/g, ' chi '], [/ψ/g, ' psi '],
  [/γ/g, ' gamma '],
  [/Γ/g, ' Gamma '], [/Θ/g, ' Theta '], [/Λ/g, ' Lambda '], [/Ξ/g, ' Xi '],
  [/Π/g, ' Pi '], [/Σ/g, ' Sigma '], [/Υ/g, ' Upsilon '], [/Φ/g, ' Phi '],
  [/Χ/g, ' Chi '], [/Ψ/g, ' Psi '], [/Ω/g, ' Omega '],
  // 常用符号：∞ 是 math.js 的常量名；≠ ≤ ≥ 直接写成 math.js 认识的关系运算符
  // ≈ 归到 ==：它只出现在条件里，条件里本来只有真假可言
  [/∞/g, ' Infinity '], [/≠/g, ' != '], [/≤/g, ' <= '], [/≥/g, ' >= '], [/≈/g, ' == '],
  [/·/g, ' * '], [/×/g, ' * '], [/÷/g, ' / ' ], [/−/g, ' - '], [/–/g, '-'],
  [/²/g, '^2'], [/³/g, '^3'], [/⁴/g, '^4'], [/⁵/g, '^5'],
  // 度：30° = 30·π/180（弧度）。不换算的话 sin(30°) 会画成 sin(30)——差 6 倍
  //
  // 「数字 + 度」必须换算成**一个整体**（(30*pi/180)），不能换算成「30 * pi/180」：
  // 后者与后面「裸函数调用补括号」（sin x → sin(x)）的顺序撞车 ——
  // sin 30° 先被换成 sin 30 * pi/180，补括号时只吃掉 30，剩下的 * pi/180
  // 落在括号外：sin(30)·π/180 ≈ -0.017，而正确值是 0.5（差 30 倍），
  // 而且加不加括号结果不同（sin(30°) 是对的），全程没有任何报错。
  // 整体化之后两种写法都落到 sin((30*pi/180))。
  // 左边要有边界：x2° 里的「2」不是独立的度数（老规矩是 x2*pi/180）。
  [/(?<![A-Za-z0-9_.])(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*°/g, '($1*pi/180)'],
  // 前面没跟着数字的 °（x°）：按老规矩乘 π/180（没有数字可包）
  [/°/g, ' * pi/180 '],
  [/\*\*/g, '^'],
  // √ 的根号只吃「一个数」或「一个名字」：跟普通写法的系数规则一致 ——
  // 「2x」是 2·x，那么「√2x」也应是 √2·x，而不是 √(2x)。
  // 早先这里用贪婪的 /√([a-zA-Z0-9_.]+)/，把「2x」整个吞成根号里的真数，
  // 于是 √2x = √(2x)，跟同一条式子里的 2x 含义打架，也跟 LaTeX 通道的
  // \sqrt{2}x = √2·x 对不上：换个通道同一个式子就画出不同的曲线。
  // 想要 √(2x) 就显式写括号。
  [/√(\d+\.?\d*|\.\d+)/g, 'sqrt($1)'], [/√([a-zA-Z_][a-zA-Z0-9_]*)/g, 'sqrt($1)'],
  [/√/g, 'sqrt '],
  [/\{/g, '('], [/\}/g, ')'],
];

// ---------- 裸函数名 + 空格 + 原子 → 补括号：sin x → sin(x) ----------
// 名单要齐：漏掉的函数名（asinh / square / log10…）会被当成参数，画出完全错误的图形。
// 只收录 math.js 里真实存在的函数（trunc / unfix / lg 在 math.js 15 里没有，不能收录）。
// gamma 不在名单里：「是不是函数」由括号决定（gamma(x) 是函数，裸 gamma 是参数），
// 与 LaTeX 通道「\Gamma 只在紧跟括号时是函数」对齐 —— 摘掉后裸 gamma 才能当参数名。
const FN_WORD_LIST = [
  // arc-h 全称放最前：arcsinh 必须先于 arcsin / asinh 命中（FN_WORD_SORTED
  // 按长度排序已保证，这里保持名单可读）。漏掉它们会让 arcsinh(x) 报
  // 「未知函数」、裸写 arcsinh x 变成幽灵参数 + 整条 NaN 空白曲线
  // —— arc-h 全称是常见拼法（与 arcsin/arccos/arctan 全称同族）。
  'arcsinh', 'arccosh', 'arctanh',
  'arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot',
  'arsinh', 'arcosh', 'artanh',
  'asinh', 'acosh', 'atanh', 'csch', 'sech', 'acoth',
  'sinh', 'cosh', 'tanh', 'coth',
  'asin', 'acos', 'atan', 'asec', 'acsc', 'acot',
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'log10', 'log2', 'sqrt', 'cbrt', 'exp', 'abs', 'sign',
  'floor', 'ceil', 'round', 'min', 'max', 'erf', 'factorial', 'square', 'fix',
  // 单参的复数类函数（re / im / arg / conj）也在名单里：漏掉会让「arg x」
  // 变成参数 arg 与 x 的乘积（幽灵滑块），而 LaTeX 通道的 \arg x 是函数。
  're', 'im', 'arg', 'conj',
  'log', 'ln', 'lg',
];
const FN_WORD_SET = new Set(FN_WORD_LIST);
// 普通写法里的「多参函数裸写」危险名单：min / max 至少 2 个参数，
// 裸写 min 2 1 会被隐式乘法接成 min(2)·1 = 2（想要的是 min(2,1) = 1）——
// 静默算错。LaTeX 通道用 latex2math 的 NEEDS_PARENS 挡住了同样的写法，
// 两条通道的判定必须一致，否则同一个公式换个写法就换个答案。
const BARE_MULTI_ARG = new Set(['min', 'max']);
const BARE_MULTI_ARG_EX = { min: 'min(x, 5)', max: 'max(x, 1)' };

// 白名单里「必须写括号」的多参函数：pow / mod / gcd / lcm / hypot / atan2 / nthRoot。
// 它们不在 FN_WORD_LIST 里（补括号会把 pow x y 变成 pow(x)·y —— 静默算出
// x^x·y，比原样当参数更糟），于是裸写时会掉进「函数名 → 参数名」这条路：
// 「pow x y」变成参数 pow·x·y（一条直线），用户以为在算 x^y，实际什么都没算，
// 而且不报错、不留任何线索。LaTeX 通道对同样写法是明确报错的
// （\pow x y → 「函数 pow 需要 2 个参数」），两条通道必须一致：
// 这里在解析期拦下，并给出「当参数用」的写法（项目既有约定：f*(...) 明确乘法）。
const PLAIN_NEEDS_PARENS = new Set(['pow', 'mod', 'gcd', 'lcm', 'hypot', 'atan2', 'nthRoot']);
const PLAIN_PARENS_EX = {
  pow: 'pow(x, y)', mod: 'mod(x, y)', gcd: 'gcd(x, y)', lcm: 'lcm(x, y)',
  hypot: 'hypot(x, y)', atan2: 'atan2(x, y)', nthRoot: 'nthRoot(x, n)',
};

// 长的排前面：log10 要先于 log、arcsin 先于 asin 命中
const FN_WORD_SORTED = [...FN_WORD_LIST].sort((a, b) => b.length - a.length);

// 上标 -1 的反函数折算表：sin^-1 x → asin(x)（TeX 惯例，与 LaTeX 通道的
// INVERSE_OF（latex2math.js）同一张名单——两通道必须同义，否则同一个公式
// 换个写法就换一个答案）。只收名单内的函数；sec/csc/cot 的反函数 math.js
// 里是 asec/acsc/acot，与 FN_WORD_LIST 命中名一致。
const INVERSE_OF = Object.assign(Object.create(null), {
  sin: 'asin', cos: 'acos', tan: 'atan', sec: 'asec', csc: 'acsc', cot: 'acot',
  sinh: 'asinh', cosh: 'acosh', tanh: 'atanh', coth: 'acoth',
});
// math.js 没有这些「arc-/ar- 全称」写法，命中后要折成 math.js 的缩写名。
// 折算点在 rewriteBareCalls 的 matchFnWord 命中处（那里才有完整的前边界信息）：
// 早先用独立 replace + (?<![a-zA-Z0-9_]) 做这件事，数字前缀（2arcsin(x)）
// 被 lookbehind 挡住 → math.js 读成 2·arcsin(…) → 「未知函数」——同一个函数
// 换个数字系数就失败，而 LaTeX 通道的 \operatorname{arsinh} 一直是通的。
const ARC_ALL = {
  arcsin: 'asin', arccos: 'acos', arctan: 'atan', arcsec: 'asec', arccsc: 'acsc', arccot: 'acot',
  arsinh: 'asinh', arcosh: 'acosh', artanh: 'atanh',
  arcsinh: 'asinh', arccosh: 'acosh', arctanh: 'atanh',
};

// 裸参数的切分规则（普通写法与 LaTeX 写法一致，见 README「系数与自变量紧挨着写」）：
//   sin x        → sin(x)          自变量本身就是参数
//   sin 2x       → sin(2*x)        数字系数吸收后面的一个名字
//   sin omega x  → sin(omega*x)    多字母名字当系数，再吸收一个名字
//   sin x y      → sin(x)*y        自变量不吸收后面的名字（自变量是「项」而不是「系数」）
//   sin a x      → sin(a*x)        系数是参数、后面是自变量时按系数读
//   sin cos x    → sin(cos(x))     函数名不会被当成变量
//   sin 2 cos x  → sin(2)*cos(x)   后面是函数名时不吸收
//   sin -x       → sin(-x)         一元正负号属于参数本身
const RE_IDENT_START = /[A-Za-z]/;
const RE_IDENT_CHAR = /[A-Za-z0-9_]/;

function readIdent(s, p) {
  if (p >= s.length || !RE_IDENT_START.test(s[p])) return null;
  let j = p + 1;
  while (j < s.length && RE_IDENT_CHAR.test(s[j])) j++;
  return { text: s.slice(p, j), end: j };
}

function skipSpace(s, p) {
  while (p < s.length && /\s/.test(s[p])) p++;
  return p;
}

// 数字字面量（含科学计数法）的最长扫描：1 / 1.5 / .5 / 1e-3 / 1.5E+2。
// 裸实参路径（sin 1e-3）以前只扫 [0-9.]，指数部分被拆成「系数 × 名字 e」：
// sin 1e-3 → sin(1·e)−3（静默错值）、sqrt 1e2 → 幽灵参数 e2。顶层与括号内
// 一直是 math.js 原生语义（1e2 = 100），裸实参必须同语义。
// 边界：e/E 后必须紧跟带符号整数且整体能 parseFloat 成有限数，否则按原样
// 只取数字部分（1ex 的 e 是名字 x 的邻居——1·e·x 仍是 TeX 系数语义）。
function scanNumber(s, q) {
  let j = q;
  while (j < s.length && /[0-9.]/.test(s[j])) j++;
  let text = s.slice(q, j);
  const m = /^[0-9]*\.?[0-9]*[eE][+-]?[0-9]+/.exec(s.slice(q));
  if (m && Number.isFinite(parseFloat(m[0]))) {
    text = m[0];
    j = q + m[0].length;
  }
  return { text, end: j };
}

// 看 p 处（跳过空白后）是什么记号：ident（名字）/ fn（函数名）/ num（数字）
function peekToken(s, p) {
  const q = skipSpace(s, p);
  if (q >= s.length) return null;
  const c = s[q];
  if (RE_IDENT_START.test(c)) {
    const id = readIdent(s, q);
    return { type: FN_WORD_SET.has(id.text) ? 'fn' : 'ident', text: id.text, start: q, end: id.end };
  }
  if (/[0-9]/.test(c)) {
    const n = scanNumber(s, q);
    return { type: 'num', text: n.text, start: q, end: n.end };
  }
  return null;
}

// 读取一对括号的内容（不含括号本身）
function readGroup(s, p) {
  if (s[p] !== '(') return null;
  let depth = 0;
  for (let j = p; j < s.length; j++) {
    if (s[j] === '(') depth++;
    else if (s[j] === ')') { depth--; if (depth === 0) return { text: s.slice(p + 1, j), end: j + 1 }; }
  }
  return null;
}

// TeX 约定：上标属于当前项 —— sin x^2 = sin(x^2)、sin 2x^2 = sin(2x^2)。
// 读取 p 处的标识符，并吸收紧随其后的 ^项（幂只修饰这个标识符本身）。
function readIdentWithPow(s, p) {
  const id = readIdent(s, p);
  let text = id.text;
  let end = id.end;
  const q = skipSpace(s, end);
  if (s[q] === '^') {
    const pow = readPowTarget(s, q + 1);
    if (pow) { text = `(${text})^(${pow.text})`; end = pow.end; }
  }
  return { text, end };
}

// 读取 ^ 后面的幂目标：数字 / 标识符 / (…) 组 / 一元负号
function readPowTarget(s, p) {
  const q = skipSpace(s, p);
  if (q >= s.length) return null;
  if (s[q] === '(') {
    const g = readGroup(s, q);
    if (!g) return null;
    return { text: `(${g.text})`, end: g.end };
  }
  if (s[q] === '-') {
    const r = readPowTarget(s, q + 1);
    if (!r) return null;
    return { text: `-(${r.text})`, end: r.end };
  }
  if (/[0-9]/.test(s[q])) {
    const n = scanNumber(s, q);
    return { text: n.text, end: n.end };
  }
  if (RE_IDENT_START.test(s[q])) {
    const id = readIdent(s, q);
    return { text: id.text, end: id.end };
  }
  return null;
}

// 函数名后面「不带括号」的参数 → { text, end }
function parseBareArg(s, p, indep, depth) {
  if (depth > 4) return null;
  // 一元正负号打头的裸参数：sin -x → sin(-x)（旧版 peekToken 不认 '-'，
  // 会走到 rewriteBareCalls 的失败分支，报驴唇不对马嘴的「嵌套过深」）
  const q0 = skipSpace(s, p);
  if (s[q0] === '-' || s[q0] === '+') {
    const r = parseBareArg(s, q0 + 1, indep, depth + 1);
    if (!r) return null;
    return { text: s[q0] === '-' ? `-(${r.text})` : r.text, end: r.end };
  }
  const tok = peekToken(s, p);
  if (!tok) return null;
  if (tok.type === 'fn') {
    // 嵌套函数：sin cos x → sin(cos(x))
    const inner = parseFnArg(s, tok.end, indep, depth + 1);
    if (!inner) return null;
    return { text: `${tok.text}(${inner.text})`, end: inner.end };
  }
  if (tok.type === 'num') {
    const nxt = peekToken(s, tok.end);
    if (nxt && nxt.type === 'ident') {
      const v = readIdentWithPow(s, nxt.start);   // sin 2x^2 → sin(2x²)
      return { text: `(${tok.text})*(${v.text})`, end: v.end };
    }
    // sin 2^x：幂直接属于这个数字
    if (s[skipSpace(s, tok.end)] === '^') {
      const pow = readPowTarget(s, skipSpace(s, tok.end) + 1);
      if (pow) return { text: `(${tok.text})^(${pow.text})`, end: pow.end };
    }
    return { text: tok.text, end: tok.end };
  }
  // 名字：多字母的名字可以当系数；单字母只有在「后面是自变量」时才当系数
  const nxt = peekToken(s, tok.end);
  if (nxt && nxt.type === 'ident') {
    const isName = tok.text.length > 1;
    if (isName || (!indep.has(tok.text) && indep.has(nxt.text))) {
      const v = readIdentWithPow(s, nxt.start);   // sin omega x^2 → sin(ω·x²)
      return { text: `(${tok.text})*(${v.text})`, end: v.end };
    }
  }
  // 单个标识符自身作为参数：吸收它自己的上标（sin x^2 → sin(x^2)）
  if (tok.type === 'ident') {
    // 名字后面紧跟 '('：函数形态（gamma(x) / foo(x)）。
    // 当普通参数处理会拼出 sin(gamma)(x) 这种 math.js 解析不了的串。
    // gamma 不在 FN_WORD_LIST 里（裸 gamma 是参数），所以这里要自己认函数形态。
    const nx = skipSpace(s, tok.end);
    if (s[nx] === '(') {
      const g = readGroup(s, nx);
      if (g) {
        const fname = FN_NAME_ALIAS[tok.text] || tok.text;
        return { text: `${fname}(${g.text})`, end: g.end };
      }
    }
    return readIdentWithPow(s, tok.start);
  }
  return { text: tok.text, end: tok.end };
}

// 函数名的别名（只有带括号的函数形态才用得到）：
// math.js 没有 Gamma 函数（只有 gamma），「Γ(x)」归一成「gamma(x)」。
const FN_NAME_ALIAS = { Gamma: 'gamma' };

// 根号的作用域跟着系数规则走（README：「根号的作用域跟着系数规则走」）：
//   √2x = √2·x（不是 √(2x)）—— 根号只吃一项：一个数，或一个名字。
// 裸写的 sqrt 以前跟着「函数 + 数字系数」的规则走 → √(2x)，
// 于是同一条式子换个写法就换一个值：√2x 是 √2·x，sqrt 2x 却是 √(2x)。
// 「项」不含幂：sqrt x^2 与 √x^2（字面替换成 sqrt(x)^2）、\sqrt x^2（上标挂在
// 根号整体上，KaTeX 同）都是 (√x)²。以前这里把 ^ 吃进根号（√(x²)），x<0 时
// 一个 NaN 一个 |x| —— 同一写法换个字就变值。想要 √(x²) 请显式写 sqrt(x^2)。
function parseRadicalArg(s, p) {
  const q = skipSpace(s, p);
  if (s[q] === '(') return readGroup(s, q);
  const tok = peekToken(s, q);
  if (!tok) return null;
  if (tok.type === 'num') return { text: tok.text, end: tok.end };
  if (tok.type === 'ident') {
    const id = readIdent(s, tok.start);
    return { text: id.text, end: id.end };
  }
  return null;
}

// 函数名的参数：带括号就用括号里的，否则按「裸参数」规则切
function parseFnArg(s, p, indep, depth) {
  const q = skipSpace(s, p);
  if (s[q] === '(') {
    const g = readGroup(s, q);
    if (!g) return null;
    return g;
  }
  return parseBareArg(s, q, indep, depth);
}

// log 家族：名字里自带数字的那几个（log2 / log10），
// 「函数名 + 数字」的规则不能套到它们身上（log2x 要按「底数 2 + 真数 x」处理）。
// ln / lg 不在这里：它们后面的数字是「系数」而不是名字的一部分 ——
// ln2x = ln(2x)、lg2x = lg(2x)，与 LaTeX 通道的 \ln2x / \lg2x 同义。
// 早先把 ln / lg 也豁免了，于是 ln2x 整串落进标识符分支，
// 凭空多出一根名叫「ln2x」的滑块，曲线整条 NaN 还不报错（幽灵滑块）。
const LOG_FAMILY = new Set(['log', 'log2', 'log10']);
// 名字里带数字的函数：atan2 / log2 / log10。
// 「函数名 + 数字系数」的切分不能把它们拦腰截断（atan2 → atan + 2）
const DIGIT_FN_NAMES = new Set(['atan2', 'log2', 'log10']);

// 在 i 处匹配一个函数名。前边界只挡字母/下划线：数字放行——「2cos x」与「2 cos x」
// 同义（math.js 原生支持数字紧挨函数/调用式的隐式乘法），挡住则 cos 沦为参数、
// 静默画成直线 y=2x；后边界照常挡标识符字符（asinx 不能被拆成 asin·x）
function matchFnWord(s, i) {
  if (i > 0 && /[A-Za-z_]/.test(s[i - 1])) return null;
  // 整个标识符就是一个函数名时原样取用（log2 / log10 也在这一步命中）
  const id = readIdent(s, i);
  if (id && FN_WORD_SET.has(id.text)) return { word: id.text, end: id.end };
  for (const w of FN_WORD_SORTED) {
    if (!s.startsWith(w, i)) continue;
    const after = s[i + w.length];
    if (after !== undefined && RE_IDENT_CHAR.test(after)) {
      // 函数名后紧跟数字：sin2x / cos2x 是「函数名 + 数字系数」，
      // 不能整词跳过 —— 跳过则 math.js 把 sin2x 当成一个符号，
      // 凭空多出一根恒为 NaN 的滑块、曲线整条空白却没有任何报错。
      const isDigit = after >= '0' && after <= '9';
      if (!isDigit || LOG_FAMILY.has(w)) continue;
      // 「前缀 + 数字」本身是另一个函数名（atan2 / log2 / log10）→ 不能截断
      let j = i + w.length;
      while (j < s.length && s[j] >= '0' && s[j] <= '9') j++;
      if (DIGIT_FN_NAMES.has(s.slice(i, j))) continue;
    }
    return { word: w, end: i + w.length };
  }
  return null;
}

// 把裸函数调用改写成带括号的形式：sin x → sin(x)
// 失败时返回 null：depth 触顶（嵌套超深）时裸函数名无法改写，若照抄进输出会变成
// SymbolNode → JIT 求值 undefined → 曲线静默 NaN，还会把「sin」误报成参数。
// 返回 null 让 preprocessPlain 抛出明确错误。
function rewriteBareCalls(s, indep) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    // 必须写括号的多参函数（pow / mod / gcd / lcm / hypot / atan2 / nthRoot）
    // 裸写时会掉进「函数名 → 参数名」：pow x y 变成 pow·x·y（一条直线），
    // 用户以为在算 x^y，实际什么都没算，还没任何报错。
    // LaTeX 通道对同样写法明确报错，两条通道必须一致 → 解析期拦下并给出提示。
    if (!RE_IDENT_CHAR.test(s[i - 1] || ' ')) {
      const id = readIdent(s, i);
      const afterId = id ? skipSpace(s, id.end) : -1;
      // 名字后紧跟 '*'：参数用法（f*(...) 明确乘法）——错误提示自己推荐这个写法，
      // 写法本身必须真的能走到 math.js（SymbolNode × 组），否则提示是死胡同
      if (id && s[afterId] === '*') { /* 闸口放行，落到下面的原样拷贝 */ }
      // 裸写的多参函数名若是别人的实参/表达式的尾项（pow 后面是 ) 或 , 或结尾），
      // 没有后随内容可被隐式乘法接走——闸口的立论（「后随内容会被乘上去」）不成立，
      // 按普通符号放行（tan(pow)、min(pow, 3)、y=pow），由 collectInfo 的
      // fnParamNames 提示兜住真歧义。同样放行「紧跟 (」的合法函数形态。
      else if (id && PLAIN_NEEDS_PARENS.has(id.text)
        && afterId < s.length && s[afterId] !== '(' && !/[+\-*/^,)=]/.test(s[afterId])) {
        // mod 还能当中缀运算符用（5.5 mod 1.1，math.js 原生支持）：
        // 左边已经有操作数时按运算符读，不当函数名看
        const prevChar = s.slice(0, i).trimEnd().slice(-1);
        const infixOk = id.text === 'mod' && /[0-9A-Za-z_)\]}]/.test(prevChar);
        if (!infixOk) {
          throw new Error(`「${id.text}」是内置函数名：请用括号写全参数，如 ${PLAIN_PARENS_EX[id.text]}；`
            + `若它只是参数，请写成 ${id.text}*(...) 明确乘法`);
        }
      }
    }
    // Γ 的函数形态：普通写法里 Γ 是大写希腊字母 → 参数（与 \Delta / \Omega 一致），
    // 但 Γ(...) 显然是 gamma 函数——与 LaTeX 通道「\Gamma 只在紧跟括号时是函数」对齐。
    // 不认的话 math.js 会报「未知函数 Gamma(...)」，用户写个 Γ(x) 直接失败。
    if (s.startsWith('Gamma', i) && !RE_IDENT_CHAR.test(s[i - 1] || ' ') && s[skipSpace(s, i + 5)] === '(') {
      out += 'gamma';
      i += 5;
      continue;
    }
    const m = matchFnWord(s, i);
    if (!m) {
      // 数字前缀 + mod：math.js 自己解析不了「2mod(x,3)」——
      // mod 在 math.js 里是运算符，'2mod(' 被读成「缺右括号」。
      // 其余函数名（2sin(x) / 2gcd(x,4)）math.js 原生支持隐式乘法，不动。
      if (/[0-9]/.test(out.slice(-1) || '')) {
        const pid = readIdent(s, i);
        if (pid && pid.text === 'mod' && s[skipSpace(s, pid.end)] === '(') {
          out += '*mod';
          i = pid.end;
          continue;
        }
      }
      out += s[i]; i++; continue;
    }
    // arc-/ar- 全称 → math.js 缩写名（arcsin → asin、arsinh → asinh）。
    // 拷进输出的每一处词形都要在这里归一：下面的 '(' 放行、上标、补括号
    // 各分支拼的都是 word —— 不归一的话数字前缀（2arcsin(x)）漏到 math.js
    // 变成「未知函数 arcsin」。'*' 放行（参数用法）保持用户词形不折算。
    let word = ARC_ALL[m.word] || m.word;
    // 名字后紧跟 '*'：参数用法（f*(...) 明确乘法）。这条写法是错误提示与
    // README/帮助文档共同推荐的（PLAIN_NEEDS_PARENS 与未知函数两处文案），
    // 不放行的话提示就成了死胡同：照着提示改，撞回同一个错。原样交给 math.js
    // 解析成 SymbolNode × …，collectInfo 再决定是否提示。
    if (s[m.end] === '*' || s[skipSpace(s, m.end)] === '*') { out += m.word; i = m.end; continue; }
    // 后面紧跟 '(' → 已经是带括号的写法，math.js 自己能处理，不动
    // （arc-/ar- 全称在此折成缩写：math.js 只认 asin/asinh，见 ARC_ALL）
    if (s[skipSpace(s, m.end)] === '(') { out += word; i = m.end; continue; }
    // 函数名后带上标：sin^2 x → (sin(x))^2
    // TeX 约定里上标属于整个函数调用（\sin^2 x = (sin x)²）；普通写法以前直接
    // 报「函数嵌套过深」，与 LaTeX 通道能力不一致
    let pow = null;
    let argStart = m.end;
    const q = skipSpace(s, m.end);
    if (s[q] === '^') {
      const p = readPowTarget(s, q + 1);
      if (!p) throw new Error(`函数 “${m.word}” 的上标写得不完整（“^” 后面缺少指数）`);
      // 指数连写：sin^2^3 x → 指数是 2^3（右结合，与 x^2^3 = x^(2^3) 一致）。
      // 以前这里只吃掉第一个指数，剩下的 “^3” 落到参数解析上，抛的是
      // 「函数 sin 缺少参数」——指向的原因（指数写了两遍）完全不是那回事，
      // 用户照着提示去补括号会越改越错。
      let powText = p.text;
      let powEnd = p.end;
      const q2 = skipSpace(s, powEnd);
      if (s[q2] === '^') {
        const p2 = readPowTarget(s, q2 + 1);
        if (!p2) throw new Error(`函数 “${m.word}” 的上标写得不完整（“^” 后面缺少指数）`);
        powText = `(${powText}^(${p2.text}))`;
        powEnd = p2.end;
      }
      pow = { text: powText, end: powEnd };
      argStart = powEnd;
      // 上标 -1 的反函数折算：sin^-1 x / sin^{-1}(x) → asin(x)。
      // TeX 惯例（\sin^{-1} 是反正弦）——LaTeX 通道一直如此（latex2math 的
      // INVERSE_OF），普通写法此前却把它当倒数 1/sin(x)（csc）：
      // 同一个写法换个通道 x=0.5 处给 0.524 与 2.086，静默换义。
      // 键盘插的是 \sin^{-1}()（带反斜杠走 LaTeX 通道），手打的 sin^-1 落在这里。
      // 只折 -1；sin^{-2} 这类仍是幂（(sin x)^-2）。'-' 与数字间允许空格
      // （与 readPowTarget 的一元负号形态一致：-1 产出 "-(1)"）。
      const powBare = powText.replace(/[()\s]/g, '');
      if (powBare === '-1' && INVERSE_OF[word]) {
        word = INVERSE_OF[word];
        pow = null;
      }
    }
    // log 2 x → log(x, 2)：数字是底数（与 LaTeX 写法一致）
    if (m.word === 'log' && !pow) {
      const nt = peekToken(s, m.end);
      if (nt && nt.type === 'num') {
        // 真数带括号（log 2 (x+1)）：parseBareArg 不认 '('，直接取括号组，
        // 否则整条分支放弃 → 'log10(2) (x+1)' 被 math.js 读成乘法
        // 二元加减（log 2 + 3 / log 2 - x）不是真数的一部分：LaTeX 通道
        // \log 2 + x 一向是 log10(2)+x，这里吞进去会把 log(x,2)/log(-x,2)
        // 的静默错值顶替用户写的加法（曾被算成 log(3,(2))=1.58 与 3.301 差一倍）。
        // 「数字紧跟着一元符号」是真数（log 2 -x 里的 -x 是乘上去的负项）——
        // 与顶层 math.js 语义一致：数字后的 +/- 永远是二元运算符，
        // 一元负号只出现在表达式的「开头或左括号后」。
        const gq = skipSpace(s, nt.end);
        const after = s[gq];
        // 数字后的 +/- 一律是二元运算符（与顶层 math.js 语义、LaTeX 通道一致）：
        // 「数字和减号之间有没有空格」不是一元/二元的判据 —— log 2-x 曾被读成
        // log(-x, 2)，整条曲线变 NaN 而输入框一声不吭。
        if (after !== '+' && after !== '-') {
          const arg = after === '(' ? readGroup(s, gq) : parseBareArg(s, gq, indep, 0);
          if (arg) { out += `log(${arg.text}, (${nt.text}))`; i = arg.end; continue; }
        }
      }
    }
    const arg = m.word === 'sqrt'
      // 根号只吃一项（√2x = √2·x），不走「函数 + 数字系数」那条路
      ? (parseRadicalArg(s, argStart) || parseFnArg(s, argStart, indep, 0))
      : parseFnArg(s, argStart, indep, 0);
    if (!arg) {
      // 「没给参数」与「嵌套过深」是两回事，错误文案必须分开：
      // 以前共用一句「函数嵌套过深」，用户会照着去给内层加括号，越改越错
      const after = skipSpace(s, argStart);
      if (after >= s.length || /[+\-*/^,)=]/.test(s[after])) {
        throw new Error(`函数 “${m.word}” 缺少参数，请写成 ${m.word}(x) 或 ${m.word} x`);
      }
      return null;   // 嵌套超深：明确失败而不是漏一个裸函数名
    }
    // 裸写的多参函数后面还有内容 → 隐式乘法会把它接走（min 2 1 → min(2)·1）
    if (BARE_MULTI_ARG.has(m.word) && s.slice(arg.end).trim()) {
      throw new Error(`「${m.word}」请用括号写全参数（裸写会把后随内容乘上去），如 ${BARE_MULTI_ARG_EX[m.word]}`);
    }
    const call = `${word}(${arg.text})`;
    out += pow ? `(${call})^(${pow.text})` : call;
    i = arg.end;
  }
  return out;
}

// 纯文本里 log / ln / lg 的名字映射：
//   ln(x) → log(x)（自然对数）；lg(x) → log10(x)；log(x) → log10(x)（本项目的纯文本约定）
//   log(x, b) 保留为 log(x, b)（math.js 里是「以 b 为底的对数」）
function rewritePlainLog(src) {
  // 前边界放行数字：'2log(x)' 与 '2*log(x)' 同为 log10 约定（曾因 (?<!0-9) 走 math.js 自然对数，差 2.3 倍）
  return src.replace(/(?<![a-zA-Z_])(log|ln|lg)\s*\(/g, (m, name, off) => {
    const open = off + m.length - 1; // 指向 '('
    let depth = 0, close = -1;
    for (let j = open; j < src.length; j++) {
      if (src[j] === '(') depth++;
      else if (src[j] === ')') { depth--; if (depth === 0) { close = j; break; } }
    }
    if (close < 0) return m; // 括号没配对，交给 math.js 去报错
    const inner = src.slice(open + 1, close);
    if (name === 'ln') return 'log(';
    if (name === 'lg') return 'log10(';
    // 逗号必须是「顶层」的才算底数分隔符：log(max(x,1)) 里那个逗号在
    // 实参内部，用 includes(',') 会把它当成底数 → log(max(x,1)) 变成自然对数
    // （LaTeX 通道的 \log(max(x,1)) 是 log10：同一公式换个写法就换个答案）。
    return hasTopLevelComma(inner) ? 'log(' : 'log10(';
  });
}

// f*(a, b) → (f)*(a)*(b)：错误提示与 README 都推荐「f*(...) 明确乘法」这个参数写法，
// 但 math.js 自己解析不了「符号 * 带逗号的组」（pow*(x, 2) → 缺少 ")"）——
// 提示承诺的写法必须真的可用。展开后各组本就是并置相乘，语义不变；
// 单组形态 f*(a) math.js 认，原样放行（保留显式 *，collectInfo 靠它豁免歧义提示）。
// 「百分号后跟二元加减」的歧义闸（两条通道共用，见 parseFormula 里的调用点）。
// math.js 的 % 既能当「百分号后缀」（50% = 0.5）也能当「二元取模」（50 % 3 = 2），
// 分歧发生在 % 后面紧跟 + / - 时：'50% + 3' 被 math.js 读成 50 mod (+3) = 2，
// 而写的人要的是 0.5 + 3 = 3.5 —— 静默换义，毫无报错。
// （% 后跟 * / 不中招：'50% * 2' 一向是 percent×2。）
// 检测对象是「送进 math.js 之前的转换产物」（plain 归一后 / latex 转换后，
// 两者此刻都只剩 ASCII 记号），两条通道同一文案、同一拦截点。
function rejectPercentPlusMinus(src) {
  for (let i = 0; i < src.length; i++) {
    if (src[i] !== '%') continue;
    const j = skipSpace(src, i + 1);
    if (src[j] === '+' || src[j] === '-') {
      throw new Error('「%」后的 + / - 有歧义（会被读成取模 x % (+3)，不是百分号加 3）：'
        + '请加括号写明，如 (50%) + 3、50 % (-2)；取模请写 mod(x, 3)');
    }
  }
}

function expandFnStarGroups(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const m = /^([A-Za-z][A-Za-z0-9_]*)\s*\*\s*\(/.exec(src.slice(i));
    // 前边界只挡字母/下划线：数字放行 —— 「2pow*(x,2)」是「2 × 参数 pow × x × 2」，
    // 与「pow*(x,2)」同义。此前数字前缀让整条展开规则失效，用户拿到的报错是
    // 「缺少 )」——指向的原因（符号 * 带逗号的组）与真实原因毫无关系。
    if (!m || (i > 0 && /[A-Za-z_]/.test(src[i - 1]))) { out += src[i]; i++; continue; }
    const name = m[1];
    // 读整段参数表（第一个 '(' 到配对 ')'），再把「顶层逗号」切开：
    // pow*(x, 2) 的顶层逗号是 math.js 解析不了的根源
    const open = i + m[0].length - 1;   // 指向 '('
    let depth = 0;
    let close = -1;
    for (let k = open; k < src.length; k++) {
      if (src[k] === '(') depth++;
      else if (src[k] === ')') { depth--; if (depth === 0) { close = k; break; } }
    }
    if (close < 0) { out += src[i]; i++; continue; }   // 括号没配对：原样交给 math.js
    const inner = src.slice(open + 1, close);
    // 顶层逗号切分（深度计数只对 () 生效，同 hasTopLevelComma 的 nest 逻辑）
    const parts = [];
    let nest = 0;
    let seg = '';
    for (const c of inner) {
      if (c === '(') nest++;
      else if (c === ')') nest--;
      if (c === ',' && nest === 0) { parts.push(seg); seg = ''; }
      else seg += c;
    }
    parts.push(seg);
    // 数字前缀（2pow*(x,2)）：前面粘着系数时要把「名字 × 组」整体括起来，
    // 否则 math.js 收成 ((2·pow)·x)·2 —— 名字与组的乘号节点被系数吃掉，
    // collectInfo 的 fnStarNames 豁免（SymbolNode × ParenthesisNode）再也认不出
    // 「pow 是当参数用的」，用户拿到的是「pow 是内置函数名」这种莫名其妙的报错。
    const prefixed = /[0-9.]/.test(out.slice(-1) || '');
    if (parts.length > 1) {
      // 展开成 name*(p1) * (p2)…：各组与名字本就是并置相乘，语义不变
      // （名字只带一次——pow*(x, 2) = pow·x·2，pow*(x, 2) ≠ pow·x·pow·2）。
      // 名字整体括起来（保持 SymbolNode 与乘号节点的相邻关系，
      // collectInfo 的 fnStarNames 豁免靠它）；
      // 显式 * 也同时放行 PLAIN_NEEDS_PARENS 闸（rewriteBareCalls 的 '*' 分支）
      const first = `(${name}*((${parts[0].trim()})))`;
      const rest = parts.slice(1).map((p) => `(${p.trim()})`);
      out += (prefixed ? '*' : '') + [first, ...rest].join(' * ');
      i = close + 1;
    } else {
      // 单组：原样放行（math.js 认 name*(g)，且显式 * 是 collectInfo 的豁免标记）
      // 带数字前缀时同样要括起来，理由同上。
      if (prefixed) out += `*(${name}*(${inner.trim()}))`;
      else out += src.slice(i, close + 1);
      i = close + 1;
    }
  }
  return out;
}

// 对数底数写成下标：log_2 x / log_2(x) / log2x → log(x, 2)
// 以前用正则切实参，只认「括号组 / 标识符」，三种常见写法全错：
//   log_2 3x    → 实参根本没切到，log_2 沦为参数名（幽灵滑块 + 整条 NaN 曲线）
//   log_2 x^2   → 上标没进实参，得到 (log₂x)² 而不是 log₂(x²)（TeX 约定上标属于实参）
//   log_2 sin x → 实参被截成 sin，报错文案指向 sin（用户照着提示改还是错）
// 同一含义在 LaTeX 通道（\log_{2} …）全是对的，普通通道必须对齐。
// 现在按「裸函数实参」同一套规则切（parseFnArg）：数字系数、上标、嵌套函数都能识别。
// 前边界与 rewritePlainLog / matchFnWord 一致：数字前缀放行（2log_2 x = 2·log₂x）。
function rewriteLogBase(src, indep) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    // ln / lg / log 三个词共用下标底数（ln_2 8 = log(8, 2)）：不认的话
    // ln_2/lg_2 整串落进标识符分支，凭空多出一根名叫 ln_2 的滑块
    // （幽灵滑块 + 整条 NaN 曲线），与 log_2 的既有行为不一致。
    // log 的「函数名+数字」后缀（log2x / log2sin x）是底数写法（§63 在案），
    // 不能被词边界断开——log 后允许数字，ln/lg 后必须是非字母数字
    //（ln2x = ln(2x) 是系数，README 承诺的写法）。
    const wordM = /^(ln|lg|log(?![A-Za-z]))/.exec(src.slice(i));
    if (wordM && !/[A-Za-z_]/.test(src[i - 1] || ' ')) {
      const w = wordM[1];
      let j = i + w.length;
      const underscored = src[j] === '_';
      if (underscored) j++;
      const ds = j;
      // 小数底数（log_1.5 8）：LaTeX 侧 \log_{1.5} 8 一直认（parsePowerTarget
      // 的字符类含 .），plain 侧只认整数会把 base 错切成 log_1、报「缺少真数」
      // 的误导错误——同一含义在 LaTeX 通道全是对的，普通通道必须对齐（上方总注释）。
      // 底数含科学计数法（log_1e2 x）：与 scanNumber 同语义，1e3 的指数段
      // 不能被丢给后面的真数（log_1e3 x → log(x, 1)·3 的静默错值）。
      {
        const n = scanNumber(src, j);
        j = n.end;
      }
      let base = src.slice(ds, j);
      // 下划线后跟字母（log_x）：底数扫描只认数字，但 LaTeX 通道 parseLog 的
      // _ 分支用 parsePowerTarget 吃标识符当底数（\log_x 报「函数缺少参数」）。
      // plain 侧不吃的话 "log_x" 会整体落进标识符分支，凭空多出一根名叫 log_x
      // 的幽灵滑块（log_x 8 = log_x×8 的隐式乘积，静默错值）——对齐 LaTeX：
      // 把一个标识符吃进来当底数，走底数分支后必然报「缺少真数」。
      if (underscored && !base && /[A-Za-z]/.test(src[j] || '')) {
        let k = j;
        while (k < src.length && /[A-Za-z_0-9]/.test(src[k])) k++;
        base = src.slice(j, k);
        j = k;
      }
      if (base) {
        // 无下标写法（log2x）只有紧跟标识符时才是底数写法（仅 log 家族）；
        // log2(x) 与 log2 x 都是 math.js 的 log2 函数（值相同：都是 log₂x）。
        // ln/lg 的裸数字（ln2x = ln(2x)）是系数不是底数——expr.js 顶部的
        // LOG_FAMILY 注释，ln/lg 不豁免数字后缀，只有下标形态走底数分支。
        // 底数后的二元加减（log_2 + x / log2 + x）不是真数：真数解析的一元
        // +/- 分支会把它吞成真数（log(x, 2)），用户写的加法整个消失
        // （log_2 + x 实测恒为 3 的常数——极坐标下画成一个圆，毫无提示）。
        // 真数缺失走「缺少真数」的明确报错；与 log 2 + 3 同一判据。
        // 无下标形态（log2 + x）不能在这里直接 throw——log2 可能是 math.js
        // 的 log₂ 函数名（log2 + x 是「缺参的 log₂」），交给后面的
        // rewriteBareCalls 报「缺少参数」即可，文案同样明确。
        const next = src[j];
        const aq = skipSpace(src, j);
        const after = src[aq];
        const argBad = after === '+' || after === '-' || after === '*';
        const isBaseForm = underscored
          || (w === 'log' && !argBad && next !== undefined && /[A-Za-z]/.test(next));
        if (underscored && argBad) {
          throw new Error(`「${w}_${base}」缺少真数，请写成 ${w}_${base} x 或 ${w}_${base}(x)`);
        }
        if (isBaseForm) {
          const arg = parseFnArg(src, aq, indep, 0);
          if (arg) {
            out += `log(${arg.text}, ${base})`;
            i = arg.end;
            continue;
          }
          if (underscored) {
            throw new Error(`「${w}_${base}」缺少真数，请写成 ${w}_${base} x 或 ${w}_${base}(x)`);
          }
        }
      } else if (underscored) {
        // 悬空下标（log_ 8 / log_ / ln_ / lg_）：以前整串落进标识符分支，凭空
        // 多出一根名叫 log_ 的幽灵滑块（log_ 8 = log_×8 的隐式乘积，用户想要的
        // 是 log(8) 却静默画出 4）——与 LaTeX 通道「缺少上标/下标内容」对齐，
        // 明确报错指出残稿在哪。
        throw new Error(`「${w}_」的下标不完整，请写底数：${w}_2 x（以 2 为底）`);
      }
    }
    out += src[i];
    i++;
  }
  return out;
}

// 纯文本通道的花括号分组里出现顶层逗号 = 集合/列表字面量（{1, 2}）。
// 逗号若在函数实参里（f(1,2)）不算——那是正常的多参调用。
function hasBraceSetLiteral(text) {
  let brace = 0, nest = 0;
  for (const c of String(text)) {
    if (c === '{') brace++;
    else if (c === '}') brace = Math.max(0, brace - 1);
    else if (c === '(' || c === '[') nest++;
    else if (c === ')' || c === ']') nest = Math.max(0, nest - 1);
    else if (c === ',' && brace > 0 && nest === 0) return true;
  }
  return false;
}

function preprocessPlain(text, opts = {}) {
  const indep = new Set(opts.indep || []);
  let out = text;
  // 字符串常量：解析期就明确拒掉（数值型的除外，见下）。
  // 此前是先让文本改写跑一遍、再由 math.js 解析出来的常量节点报错 ——
  // 于是字符串里的内容被当成了函数名/底数改写，报的错指不到真实原因：
  //   y = "sin"  → 「函数嵌套过深（裸函数连写超过 5 层）」
  //   y = "mod"  → 「「mod」是内置函数名：请用括号写全参数」
  //   y = "log"  → 同「sin」
  // 而 "abc" 报的却是「不支持字符串常量」—— 同一个错误，报错取决于字符串里
  // 恰好有哪些字母。现在统一在改写之前拦下。
  //
  // 数值型字符串（"1e-3"、".5"、"Infinity"）放行：math.js 把这些字面量解析成
  // 字符串值常量，本项目在求值层把它当数字用（docs/syntax.md 在案）。
  const strM = /"([^"]*)"/.exec(out);
  if (strM && !/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$|^-?Infinity$/.test(strM[1])) {
    throw new Error(`公式里不支持字符串常量（如 “${strM[1]}”）——请用变量名或数值代替`);
  }
  // θ 的归属随坐标系而变（LaTeX 通道同一规则，见 latex2math.js 的 THETA_IS_T）：
  //  · 极坐标 / 参数方程：θ 就是自变量 t（面板与预览里 t 也显示成 θ）→ 折成 t；
  //  · 直角坐标 / 曲面：θ 是一根独立的滑块（面板上显示 θ）。
  // 以前 θ 一律折成 t，于是直角坐标下「\theta + t」变成 t + t —— 用户的 θ 与
  // 用户自己写的 t 挤进同一根滑块，面板上分不清哪根是 θ，还少了一根本该有的滑块。
  const thetaIsSelf = THETA_IS_SELF(opts.kind);
  out = out.replace(/θ/g, thetaIsSelf ? ' t ' : ' theta ');
  // 集合/列表字面量 {1, 2}：PLAIN_REPL 把花括号换成圆括号，落到 math.js 才报
  // 「缺少 “)”」——那句提示会把用户引向「括号没闭合」，与真实原因无关。
  // 这里提前拦下并说明真实原因（与 LaTeX 通道的 SET_LITERAL_MSG 同一句文案）
  if (hasBraceSetLiteral(out)) throw new Error(SET_LITERAL_MSG);
  for (const [re, rep] of PLAIN_REPL) out = out.replace(re, rep);
  // f*(a, b) 的展开：错误提示与 README 都推荐「f*(...) 明确乘法」这个参数写法，
  // 但 math.js 自己解析不了「符号 * 带逗号的组」（pow*(x, 2) → 缺少 ")"）——
  // 提示承诺的写法必须真的可用。这里把 name*(g1, g2, …) 展开成
  // (name)*(g1)*(g2)…（两个括号组本来就是并置相乘），单组形态原样放行。
  out = expandFnStarGroups(out);
  // 极坐标 / 参数方程下 theta 拼写同 θ 一样视作自变量（直角坐标里名为 theta 的
  // 参数不被凭空吃掉）
  // /i 与 lhs 归一的 /^\\?theta$/i 同进退：只认小写的话「r(THETA)=sin THETA」会 lhs 折叠、
  // 正文不折叠，THETA 沦为无滑块参数 → 整条 NaN 空白曲线
  if (thetaIsSelf) out = out.replace(/(?<![a-zA-Z0-9_])theta(?![a-zA-Z0-9_])/gi, ' t ');
  // 下标名紧挨小数（a_1.5）：math.js 隐式乘法会把它重切成 a_1·0.5 —— 静默换义
  // （a_1=7 时 a_1.5 = 3.5，参数面板只有 a_1，毫无提示）。LaTeX 通道对
  // x_1.5 明确报错（latex2math 的下标分支），两条通道必须一致。
  // 下标后是「下划线/字母」是合法复合名（a_b_c、a_1b 不要误伤——后者虽也重切，
  // 但 math.js 顶层语义本就如此，与 2x=2·x 同约定，不算「换义」）。
  const subDot = /(?<![A-Za-z0-9_])[A-Za-z]_[A-Za-z0-9_]*\s*\.\s*[0-9]/.exec(out);
  if (subDot) {
    throw new Error(`下标名不支持小数点（「${subDot[0].replace(/\s+/g, '')}」实际会被读成下标参数 × 小数，要这语义请显式写括号）`);
  }
  // 对数底数：log_2 x / log_2(x) / log2x → log(x, 2)
  out = rewriteLogBase(out, indep);
  // 先补括号（sin x → sin(x)），再统一做函数名映射，顺序反了会漏掉裸函数写法
  const rewritten = rewriteBareCalls(out, indep);
  if (rewritten === null) {
    throw new Error('函数嵌套过深（裸函数连写超过 5 层），请给内层加括号，如 sin(sin(sin(sin(x))))');
  }
  out = rewritten;
  out = rewritePlainLog(out);
  return out;
}

// math.js 在普通对象作用域上硬性拒绝的名字（成员来自 Object.prototype）：
// __proto__/constructor 报「No access to property」，方法类名字报
// 「Cannot access method as a property」。与其让曲线静默变 NaN（整条空白、
// 面板还提示「识别到新参数」），不如在解析期就明确拒绝并说明原因。
export const RESERVED_NAMES = new Set([
  '__proto__', 'constructor', 'toString', 'valueOf',
  'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString',
  // Object.prototype 上同样存在的四个访问器：math.js 的作用域里一样会撞上，
  // 而面板的显示名映射（GREEK 表）以前是普通对象 → 命中 Object.prototype 上的
  // 函数 → 面板调 .toLowerCase() 抛 TypeError，整个应用起不来（分享链接即可远程触发）
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);

// math.js 的逻辑运算符词。带操作数时（x > 0 and x < 1）math.js 解析成
// OperatorNode，能正常求值（真值语义），是条件表达式里的合法写法；
// 但单独出现时（「\land」/「and」）math.js 只会把它当成一个普通符号，
// 于是它变成一个名叫 "and" 的参数：面板凭空多一根滑块，求值恒为 NaN，
// 曲线整条空白却没有任何报错——正是本项目反复要消灭的那类静默错值。
// 这里在解析期就拦下，给出可操作的提示。
// null 原型：否则 `LOGIC_WORDS['toString']` 会命中 Object.prototype.toString，
// 把一个普通变量名误判成「逻辑运算符」并报出莫名其妙的提示
const LOGIC_WORDS = Object.assign(Object.create(null), {
  and: '\\land', or: '\\lor', xor: '\\oplus', not: '\\neg',
});

// 逻辑运算符的可用示例：按通道给「真的能跑」的写法。
// 原来两条通道都印 `x > 0 \neg x < 1`——而这个例子本身在两条通道里都报错：
// plain 通道不认 \neg（LaTeX 语法），latex 通道的裸 \neg 又会被同一个守卫拦下。
// 提示里给一个用不了的例子，用户照抄还是错。
function logicExample(word, mode) {
  const latex = mode === 'latex';
  if (word === 'not') return latex ? 'x > 0 \\land \\neg(x < 1)' : 'x > 0 and not(x < 1)';
  if (word === 'and') return latex ? 'x > 0 \\land x < 1' : 'x > 0 and x < 1';
  if (word === 'or') return latex ? 'x > 0 \\lor x < 1' : 'x > 0 or x < 1';
  return null;   // xor：两条通道都还没有可用写法，不给假示例
}

function logicErrorMsg(word, mode) {
  const ex = logicExample(word, mode);
  return ex
    ? `「${word}」是逻辑运算符，不能单独作为变量；请给它操作数，如 ${ex}`
    : `「${word}」是逻辑运算符，不能单独作为变量；本工具暂不支持 ${word}，请改用 and / or`;
}

// 子树里有没有「会被真的执行」的节点（函数调用 / 下标 / 赋值 / 语句块 / 区间）。
// 用途：解析期对某个子表达式做静态求值之前，先确认它不含这些节点 ——
// 否则求值就是真的跑一遍用户的表达式（math.js 的 ones(65000,65000) 一次分配 34GB）。
function hasFnCall(node) {
  if (!node || typeof node.traverse !== 'function') return true; // 看不懂就别求值
  let risky = false;
  node.traverse((n) => {
    if (risky) return;
    if (n.type === 'FunctionNode' || n.type === 'IndexNode' || n.type === 'AssignmentNode'
      || n.type === 'BlockNode' || n.type === 'RangeNode' || n.type === 'OperatorNode' && n.op === 'to') {
      risky = true;
    }
  });
  return risky;
}

// ---------- 符号收集 / 校验 ----------
function collectInfo(ast, kindKey = 'cartesian', mode = 'plain') {
  const symbols = new Set();
  const fnNames = new Set();
  // 白名单函数名被当参数用的名字（tan(pow) 里的 pow）：单独收集，主流程给提示
  const fnParamNames = new Set();
  // 带显式 * 的参数写法（sin*(x+1) 的 sin）：文档承诺的合法用法，返回前减掉
  const fnStarNames = new Set();
  let err = null;
  ast.traverse((node, path, parent) => {
    if (err) return;
    switch (node.type) {
      case 'SymbolNode':
        // 保留名在求值作用域里必然失败（见 RESERVED_NAMES 注释）：解析期就拒绝，
        // 不再出现「曲线空白 + 提示识别到新参数」的静默错值
        if (RESERVED_NAMES.has(node.name)) {
          err = { msg: `「${node.name}」是 JavaScript/math.js 的保留属性名，不能作为变量或函数；请换个名字（如 myCtor）` };
          break;
        }
        // 虚数单位 i：本项目没有复数支持（complex 等函数早被白名单挡掉），
        // i 一出现整条曲线必然是 NaN，而预览还照常显示一个 i —— 典型的
        // 「看起来没问题、其实什么都不画」。解析期明确拒绝，并给出替代写法。
        if (node.name === 'i') {
          err = { msg: '「i」是虚数单位，本项目只绘制实值函数，无法画出含 i 的式子；请换个变量名（如 idx、k）' };
          break;
        }
        if (parent && parent.type === 'FunctionNode' && parent.fn === node) {
          fnNames.add(node.name);
        } else if (LOGIC_WORDS[node.name]) {
          // 裸逻辑词（\land / and）——见 LOGIC_WORDS 注释
          err = { msg: logicErrorMsg(node.name, mode) };
          break;
        } else {
          symbols.add(node.name);
          // 白名单函数名当参数用（tan(pow) 里的 pow）：记录下来，主流程给明确提示。
          // gamma 例外：它被有意排除在 FN_WORD_LIST 外（「是不是函数」由括号决定），
          // 裸写 gamma x 是文档承诺的参数写法（回归锁 63 在案），不是歧义。
          if (ALLOWED_FNS.has(node.name) && node.name !== 'gamma'
              && !KINDS[kindKey].indep.includes(node.name)) {
            fnParamNames.add(node.name);
          }
        }
        break;
      case 'OperatorNode':
        // sin*(x+1)：乘号两侧「函数名 × (…)」是文档承诺的参数用法（f*(...) 明确乘法）。
        // traverse 是父先子后（pre-order），这里先于 SymbolNode 分支执行，
        // 所以只记进 fnStarNames，返回前再从 fnParamNames 减掉
        if (node.op === '*' && node.args.length === 2
            && node.args[0].type === 'SymbolNode' && ALLOWED_FNS.has(node.args[0].name)
            && node.args[1].type === 'ParenthesisNode') {
          fnStarNames.add(node.args[0].name);
        }
        // 单位换算（x cm to m）：math.js 能解析，求值却整段抛错（Unit 与本项目
        // 的纯数字求值域不相容）→ evalSafe 吞成 NaN → 曲线整条空白，还多出
        // cm/m 两根永不参与的幽灵滑块（'x cm to m' 实测 params=['cm','m']）。
        // 解析期拦下并说明，与 RangeNode/BlockNode 同一风格。
        // 注意：本 switch 里 OperatorNode 只能有这一个 case——重复的 case 标签
        // 永远轮不到（第一个匹配者胜），新判断必须并进这里。
        if (node.op === 'to') {
          err = { msg: '不支持单位换算写法（如 x cm to m）——本工具只做纯数值计算；请把单位换算成系数（如 x*0.01）' };
        }
        break;
      case 'FunctionNode': {
        const fname = node.fn && node.fn.name;
        // log(x, b) 双参的底数闸：b 非有限（NaN → 空白曲线；Infinity → 恒 0 的
        // 贴地水平线）、b ≤ 0（实数域无定义 → NaN）、b = 1（恒 ±Infinity）
        // ——「解析通过、画不出有用曲线、一声不吭」的静默错值，与虚数单位 i
        // 同判据。四条 LaTeX 下标入口（\log_{b} / \ln_{b} / \lg_{b} / \log_b，
        // \infty 命令也展开成 Infinity 进底数位）与 plain 侧 rewriteLogBase
        // 最终都汇成这个双参调用，一道闸全覆盖。底数只在能静态求值且结果是
        // 数字时才拦（log(8, b) 参数底数是合法滑块用法；math.js 空作用域会把
        // b 求值成 Unit，typeof 不是 number，自然放行）
        if (fname === 'log' && node.args.length === 2) {
          let bv;
          // 静态求值只对「不含函数调用」的底数做。
          // 此前任何底数都求值，于是 log(x, ones(65000,65000)) 在解析期就把
          // 65000² 的矩阵真的分配出来（约 34GB）—— 白名单校验在 collectInfo
          // 之后，根本来不及拦：一条分享链接就能把对方的标签页 OOM 打死
          // （docs/limits.md 声称白名单防的正是这件事）。实测 400MB 堆下
          // ones(20000,20000) 直接 FATAL ERROR: heap out of memory。
          // 底数里有函数调用 → 不求值（闸只拦「明显画不出曲线」的底数，
          // 而白名单会在稍后把那个函数明确拒掉）。
          if (!hasFnCall(node.args[1])) {
            try { bv = node.args[1].compile().evaluate({}); } catch { bv = undefined; }
          }
          if (typeof bv === 'number' && (Number.isNaN(bv) || !Number.isFinite(bv) || bv <= 0 || bv === 1)) {
            const why = Number.isNaN(bv) ? '不是一个数（NaN）'
              : !Number.isFinite(bv) ? '是无穷大'
                : bv <= 0 ? '要大于 0' : '不能等于 1';
            err = { msg: `对数的底数${why}（底数要是一个不为 1 的正数），`
              + `这条曲线画不出任何点；请换一个底数，或把底数写成参数（如 log(x, b)）用滑块调` };
            break;
          }
        }
        const ar = fname ? ARITY[fname] : null;
        if (ar) {
          const k = node.args.length;
          if (k < ar[0] || (ar[1] !== null && k > ar[1])) {
            err = { msg: ar[1] === null
              ? `函数 ${fname} 至少需要 ${ar[0]} 个参数（实得 ${k} 个）`
              : ar[0] === ar[1]
                ? `函数 ${fname} 需要 ${ar[0]} 个参数（实得 ${k} 个）`
                : `函数 ${fname} 需要 ${ar[0]}~${ar[1]} 个参数（实得 ${k} 个）` };
          }
        }
        break;
      }
      case 'ConstantNode': {
        // 字符串常量（math.js 把 "abc"、1e-3、10^"Infinity" 里的带引号文本都
        // 解析成字符串）：解析期已在 preprocessPlain 一刀拒掉（那条闸在前，
        // 报错指得到真实原因），正常路径到不了这里。留着作为纵深防御：
        // 万一未来某条预处理路径漏了引号，字符串也不许流到预览层被当成
        // 公式渲染（KaTeX 注入面：字符串里的 "#" 让预览直接报语法错，
        // "Infinity" 让预览显示成一条与实际求值无关的假公式）。
        const v = node.value;
        if (typeof v === 'string'
            && !/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)
            && v !== 'Infinity') {
          err = { msg: `公式里不支持字符串常量（如 “${v}”）——请用变量名或数值代替` };
        }
        break;
      }
      case 'AssignmentNode': case 'FunctionAssignmentNode':
        err = { msg: '不支持定义/赋值，请在右侧只写表达式' }; break;
      case 'ArrayNode':
        // 原来的「不支持的数据结构：ArrayNode」把 math.js 的内部节点类型甩给用户
        err = { msg: '暂不支持数组写法（如 [0,1]）；要画区间曲线请用「参数方程」模式，或写成分段函数（\\begin{cases} … \\end{cases}）' }; break;
      case 'ObjectNode':
        err = { msg: '暂不支持集合/对象写法' }; break;
      case 'IndexNode':
        err = { msg: '暂不支持下标访问写法（如 a[1]）' }; break;
      case 'RangeNode':
        err = { msg: '不支持范围写法 1:5，请使用具体表达式' }; break;
      case 'RelationalNode':
        // 链式比较（x<1<2）：math.js 自己解析不了（它把单个比较解析成 OperatorNode，
        // 只有链式比较才落到 RelationalNode 这个类型上），这里兜住并给中文提示。
        // 单个比较（x<1）是**允许**的：它画出 0/1 的「开关曲线」，是有意义的信息。
        // 提示要按通道给：LaTeX 通道没有 ? : 三元式（那是普通写法才有的），
        // 给一条照着写还必错的示例，比不给提示更糟。
        err = { msg: mode === 'latex'
          ? '不支持链式比较（如 x<1<2）——单个比较可以画成 0/1 的「开关曲线」；'
            + '要按条件取值请写进分段函数：\\begin{cases} x & \\text{若 } x > 0 \\\\ … \\end{cases}'
          : '不支持链式比较（如 x<1<2）——单个比较可以画成 0/1 的「开关曲线」；'
            + '要按条件取值请写成条件表达式，如 (x > 0 ? x : -x)' }; break;
      case 'BlockNode':
        // 「x;y」在 math.js 里是两条语句（语句分隔符），不是一条表达式：
        // 求值返回的是语句块对象而不是数字 → evalSafe 一律 NaN → 曲线整条空白，
        // 而输入框一声不吭（预览还照常显示 "x;y"），用户只看到一条画不出来的线。
        // 解析期明确拒绝，并指向正确的分段写法。
        err = { msg: '公式里不能有「;」——那是语句分隔符，不是一条表达式；要分段请用条件式 (x > 0 ? x : -x) 或 \\begin{cases} … \\end{cases}' }; break;
      default: break;
    }
  });
  for (const n of fnStarNames) fnParamNames.delete(n);
  return { symbols, fnNames, fnParamNames, err };
}

// 绘图只应有标量数学函数。此前闸门是 `typeof math[name]==='function'`——math.js
// 命名空间里的矩阵/序列构造函数（ones/zeros/range/identity/eye/…）全部通过：
// `ones(65000,65000)+x` 每次求值分配 ~3.4GB，每帧数百次采样直接把标签页 OOM
// 打死；结果经 evalSafe 变 NaN，错误条一声不吭——而且一条 #share 链接就能
// 远程触发。compile/import/config 等元函数也从这道门进来过。显式枚举代替探测。
const ALLOWED_FNS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'asin', 'acos', 'atan', 'acot', 'asec', 'acsc',
  'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
  'asinh', 'acosh', 'atanh', 'acoth',
  'sqrt', 'cbrt', 'nthRoot', 'pow', 'square', 'exp',
  'log', 'log10', 'log2', 'abs', 'sign',
  'floor', 'ceil', 'round', 'fix',
  'min', 'max', 'gcd', 'lcm', 'mod',
  'gamma', 'factorial', 'erf',
  'hypot', 'atan2',
  're', 'im', 'arg', 'conj',
]);

// 解析期元数闸门：math.js 把「参数个数不对」留到求值期才抛（sin(1,2) 解析通过、
// 采样时抛 → 曲线整条静默空白；裸写 \hypot 3 4 更被隐式乘法接成 hypot(3)*4=12，
// 错得无声无息）。按实测运行期签名设界：[最少, 最多]，最多为 null = 不限。
// 表外的名单内函数保守放行（宁漏不误伤）。
const ARITY = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1], cot: [1, 1], sec: [1, 1], csc: [1, 1],
  asin: [1, 1], acos: [1, 1], atan: [1, 1], acot: [1, 1], asec: [1, 1], acsc: [1, 1],
  sinh: [1, 1], cosh: [1, 1], tanh: [1, 1], coth: [1, 1], sech: [1, 1], csch: [1, 1],
  asinh: [1, 1], acosh: [1, 1], atanh: [1, 1], acoth: [1, 1],
  sqrt: [1, 1], cbrt: [1, 1], abs: [1, 1], sign: [1, 1], square: [1, 1], exp: [1, 1],
  log10: [1, 1], log2: [1, 1], gamma: [1, 1], factorial: [1, 1], erf: [1, 1],
  re: [1, 1], im: [1, 1], arg: [1, 1], conj: [1, 1],
  log: [1, 2], floor: [1, 2], ceil: [1, 2], round: [1, 2], fix: [1, 2], nthRoot: [1, 2],
  atan2: [2, 2], mod: [2, 2], pow: [2, 2], gcd: [2, null], lcm: [2, null],
  hypot: [1, null], min: [1, null], max: [1, null],
};

// 参数名字符集必须与 state.js 存档读侧的 pc 闸完全一致，否则「解析放行 →
// 存档丢名」= F5 后滑块静默消失的幽灵参数（如 `$x$`：math.js 居然认它）。
// 两边现在共用这一份定义（state.js 直接 import），不再手抄两份正则。
export const PARAM_NAME_OK = /^[\p{L}_][\p{L}\p{N}_]*$/u;
// 参数名长度上限：名字直接进参数面板的 KaTeX（\mathit{…}），渲染耗时随长度
// 超线性增长（实测 1000 字符 → 10ms，4000 → 20ms；浏览器里连 DOM 插入与排版
// 一并算上，10 万字符要 11.7s）。分享链接/存档都是不可信输入，一条塞了超长
// 参数名的链接就能把对方标签页卡死（48 个超长名 → 参数面板同步构建，主线程白屏）。
//
// 上限 256 的来由：公式正文本身封顶 4000 字符，正常用户的参数名远小于此
// （实测 34 字符的名字要能原样往返，见回归锁）；256 既有 7 倍余量，
// 又把最坏情况（48 × 256）压到几百毫秒。解析期与存档读侧用同一个判定，
// 不会出现「解析放行 → 存档丢名」的幽灵参数。
export const PARAM_NAME_MAX = 256;
// 名字是否可用（字符集 + 长度）：解析期与存档读侧用同一个判定
export function paramNameOk(name) {
  return typeof name === 'string' && name.length <= PARAM_NAME_MAX && PARAM_NAME_OK.test(name);
}
function validateFunctions(fnNames) {
  for (const f of fnNames) {
    if (!ALLOWED_FNS.has(f)) {
      if (typeof math[f] === 'function') {
        return `不支持函数 ${f}(...)：绘图只开放标量数学函数（矩阵/序列类如 ones、zeros、range 会卡死页面）`;
      }
      // 单字母「函数调用」：本应用没有单字母内置函数（Γ 的两种形态已在此前分支
      // 处理），所以 x(x+1) 的 x 必然是参数 —— 数学惯例里它就是乘法。
      // 报错直说乘法写法，别用「未知函数」把人引向「这不是参数」的死胡同
      //（LaTeX 通道 x\left(x+1\right) 本来就解析成乘法，两边口径对齐）。
      if (f.length === 1) {
        return `「${f}(...)」读成了函数调用：数学惯例里这是乘法，请写 ${f}*(...)（如 ${f}*(x + 1)）`;
      }
      return `未知函数 ${f}(...) — 若它是参数，请写 ${f}*(...) 明确乘法`;
    }
    if (typeof math[f] !== 'function') {
      return `未知函数 ${f}(...) — 若它是参数，请写 ${f}*(...) 明确乘法`;
    }
  }
  return null;
}

function detectParams(symbols, kind) {
  const indep = new Set(KINDS[kind].indep);
  const list = [];
  for (const s of symbols) {
    if (indep.has(s)) continue;
    if (CONST_NAMES.has(s)) continue;
    list.push(s);
  }
  list.sort();
  return list;
}

// ---------- JIT 编译：AST → JS 源码 ----------
// 支持面：常量/符号/四则/幂/模/阶乘/常见函数；不支持的节点回退到 math.js 解释执行。
const FN_JS1 = {
  sin: 'Math.sin', cos: 'Math.cos', tan: 'Math.tan', asin: 'Math.asin', acos: 'Math.acos', atan: 'Math.atan',
  sinh: 'Math.sinh', cosh: 'Math.cosh', tanh: 'Math.tanh', asinh: 'Math.asinh', acosh: 'Math.acosh', atanh: 'Math.atanh',
  sqrt: 'Math.sqrt', cbrt: 'Math.cbrt', abs: 'Math.abs', exp: 'Math.exp', sign: 'Math.sign',
  floor: 'Math.floor', ceil: 'Math.ceil', round: 'Math.round', log10: 'Math.log10', log2: 'Math.log2',
};
const FN_JS2 = {
  pow: '_R.powReal', atan2: 'Math.atan2', hypot: 'Math.hypot', // pow 与 ^ 同一实数域闸（见 powReal）
};
const FN_NARY = {
  min: 'Math.min', max: 'Math.max',
};

function jitCompile(node) {
  const src = emit(node);
  if (src === null) return null;
  try {
    // eslint-disable-next-line no-new-func
    const f = new Function('_s', '_R', `"use strict";return (${src});`);
    return f;
  } catch { return null; }

  function emit(n) {
    switch (n.type) {
      case 'ConstantNode': {
        const v = n.value;
        if (typeof v === 'number') return String(v);
        // 字符串常量（math.js 保留 `1e-3` 这类写法为 string 值）：绝不能再拼进代码，
        // 必须以「纯十进制数字」校验后回填数值本身。曾经的 /^-?\d/ 只查开头，
        // `"1),evil('A'),(2"` 这种以数字开头的串会被原样拼进 new Function，
        // 等价于把公式输入框变成代码执行入口（分享链接/存档同路径，远程可触发）。
        if (typeof v === 'string' && /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)) {
          const num = Number(v);
          return Number.isFinite(num) ? String(num) : null;
        }
        if (v === 'Infinity') return 'Infinity';
        // math.js 把 true/false/null 解析成布尔/空常量（不是符号），
        // 这里统一成数值：true→1、false→0、null→NaN
        if (typeof v === 'boolean') return v ? '1' : '0';
        if (v === null) return 'NaN';
        return null;
      }
      case 'SymbolNode': {
        const name = n.name;
        if (CONST_VALUES[name]) return CONST_VALUES[name];
        if (name === 'NaN') return 'NaN';
        if (name === 'true') return '1';
        if (name === 'false') return '0';
        return `_s[${JSON.stringify(name)}]`;
      }
      case 'ParenthesisNode':
        return emit(n.content);
      case 'OperatorNode': {
        const a = n.args.map(emit);
        if (a.some((x) => x === null)) return null;
        const op = n.op;
        if (op === '+' && a.length === 2) return `(${a[0]})+(${a[1]})`;
        if (op === '-' && a.length === 2) return `(${a[0]})-(${a[1]})`;
        if (op === '-' && a.length === 1) return `-(${a[0]})`;
        if (op === '+' && a.length === 1) return `+(${a[0]})`;
        if (op === '*' && a.length === 2) return `(${a[0]})*(${a[1]})`;
        if (op === '/' && a.length === 2) return `(${a[0]})/(${a[1]})`;
        if (op === '^' ) return `_R.powReal(${a[0]},${a[1]})`; // 负底奇次倒数指数取实根（见 powReal）
        // 取模：直接调 math.js 自己的 mod，不在 JIT 里另写一份 floormod。
        // 旧写法 ((a%b)+b)%b 是 JS 截断取余的经典补丁，但它和 math.js 的 mod
        // 在「余数恰为 0」的浮点情形下差整整一个周期：
        //   5.5 mod 1.1 → math.js 给 0，旧 JIT 给 1.0999999999999996
        //   -2.1 mod 0.7 → math.js 给 -4.44e-16，旧 JIT 给 0.6999999999999997
        // （math.js 会把「商恰好接近整数」时的商吸附到整数，JS 的 % 不会）
        // 锯齿波的跳变位置因此和 math.js 差一格 —— 两条求值路径必须同源。
        if (op === '%' || op === 'mod') return `_R.mod(${a[0]},${a[1]})`;
        if (op === '!' || op === 'factorial') return `_R.factorial(${a[0]})`;
        if (['<', '>', '<=', '>=', '==', '!=', 'equal'].includes(op)) return `(${a[0]})${op === 'equal' ? '==' : op}(${a[1]})?1:0`;
        if (op === 'and') return `((${a[0]})&&(${a[1]}))?1:0`;
        if (op === 'or') return `((${a[0]})||(${a[1]}))?1:0`;
        if (op === 'not' && a.length === 1) return `(${a[0]})?0:1`;
        return null;
      }
      case 'FunctionNode': {
        const name = n.fn && n.fn.name;
        const args = n.args.map(emit);
        if (!name || args.some((x) => x === null)) return null;
        if (name === 'log') {
          if (n.args.length === 1) return `Math.log(${args[0]})`;
          if (n.args.length === 2) return `Math.log(${args[0]})/Math.log(${args[1]})`;
          return null;
        }
        if (name === 'ln') return `Math.log(${args[0]})`;
        if (name === 'lg') return `Math.log10(${args[0]})`;
        if (name === 'exp') return `Math.exp(${args[0]})`;
        if (name === 'square') return `(${args[0]})*(${args[0]})`;
        if (name === 'round' && args.length === 1) {
          // math.js 的 round 是「四舍五入、半数远离零」，与 Math.round 不同
          return `Math.round(Math.abs(${args[0]}))*(${args[0]}<0?-1:1)`;
        }
        if (FN_JS1[name] && args.length === 1) return `${FN_JS1[name]}(${args[0]})`;
        if (FN_JS2[name] && args.length === 2) return `${FN_JS2[name]}(${args[0]},${args[1]})`;
        if (FN_NARY[name]) return `${FN_NARY[name]}(${args.join(',')})`;
        if (name === 'nthRoot') {
          // 交给 math.js：它对「负底数 + 奇次根」给实根，偶次根则报错（由 evalSafe 转成 NaN）
          if (n.args.length === 1) return `_R.nthRoot(${args[0]})`;
          return `_R.nthRoot(${args[0]},${args[1]})`;
        }
        if (name === 'sec') return `1/Math.cos(${args[0]})`;
        if (name === 'csc') return `1/Math.sin(${args[0]})`;
        if (name === 'cot') return `1/Math.tan(${args[0]})`;
        // asec / acsc 交给 math.js：|x|<1 时它们返回**复数**（0.895…i），
        // 而 JIT 版 Math.acos(1/x) 给 NaN —— 同一条式子在「JIT 路径」与
        // 「math.js 回退路径」上语义分叉。evalSafe 会把复数归成 NaN，
        // 画面上看不出差别，但两条路径必须同源（见本文件的其它同源约定）。
        if (name === 'asec') return `_R.asec(${args[0]})`;
        if (name === 'acsc') return `_R.acsc(${args[0]})`;
        if (name === 'acot') return `Math.atan(1/(${args[0]}))`;
        if (name === 'sech') return `1/Math.cosh(${args[0]})`;
        if (name === 'csch') return `1/Math.sinh(${args[0]})`;
        if (name === 'coth') return `Math.cosh(${args[0]})/Math.sinh(${args[0]})`;
        // 兜底也只走白名单（validateFunctions 已在解析期拦下，这里是纵深防御）；
        // gamma/factorial/erf 等名单内函数与兜底产出完全相同，无需特例
        if (ALLOWED_FNS.has(name) && typeof math[name] === 'function') return `_R[${JSON.stringify(name)}](${args.join(',')})`;
        return null;
      }
      case 'ConditionalNode': {
        const t = emit(n.condition), a = emit(n.trueExpr), b = emit(n.falseExpr);
        if (t === null || a === null || b === null) return null;
        return `((${t})?(${a}):(${b}))`;
      }
      default:
        return null;
    }
  }
}

// 实数域乘方：Math.pow(-8, 1/3)=NaN，但教科书与 \sqrt[3]{x}（nthRoot 走 math.js，
// 负底奇次给实根）都取 -2——同一条曲线两种写法一半有值一半空白是解释不通的。
// 只认「奇数次方根的倒数」这批**预先算好的双精度值**：0.3333 ≠ 1/3，用户手打的
// 近似指数不享特例（那是他自己的近似式，NaN 是诚实答复）。1/3..1/15 覆盖教学常用。
const ODD_INV = new Set([1/3, 1/5, 1/7, 1/9, 1/11, 1/13, 1/15]);
function powReal(base, expo) {
  if (base < 0 && ODD_INV.has(expo)) return -Math.pow(-base, expo);
  return Math.pow(base, expo);
}

// math.js 运行时函数注册表（JIT 中以 _R.name(...args) 调用，惰性代理）
function makeRuntime() {
  const cache = Object.create(null);
  cache.powReal = powReal; // 非 math.js 成员：JIT 的 ^ 与 pow(...) 统一落到 powReal
  return new Proxy(cache, {
    get(t, prop) {
      if (typeof prop !== 'string') return undefined;
      if (!(prop in t)) {
        if (typeof math[prop] === 'function') t[prop] = (...args) => math[prop](...args);
        else return undefined;
      }
      return t[prop];
    },
  });
}

// ---------- 主入口 ----------
// parseFormula(text, {mode:'auto'|'latex'|'plain', kind})
// 返回 {ok, ast, fn(scope, _R), params, latex, converted, error:{msg, source?: 'lhs'|'latex'|'parse', pos?}}
const RUNTIME = typeof math !== 'undefined' ? makeRuntime() : null;
// LaTeX 通道也要认「手打的 Unicode 符号」：普通写法通道早就认（√ ² ³ ω α × − …），
// 只要句子里出现一个反斜杠，整句就走 LaTeX 通道，此前这些符号一律报
// 「无法识别的字符」——README 承诺的「∞/≠/≤/≥ 直接手打」在混写场景并不成立。
// 与普通通道的 PLAIN_REPL 一一对应（那里归一到 math.js 的写法，这里归一到 LaTeX 命令）。
const LATEX_UNI = [
  [/π/g, '\\pi '], [/∞/g, '\\infty '],
  [/≠/g, '\\neq '], [/≤/g, '\\leq '], [/≥/g, '\\geq '], [/≈/g, '\\approx '],
  [/×/g, '\\times '], [/·/g, '\\cdot '], [/÷/g, '\\div '], [/−/g, '-'], [/–/g, '-'],
  [/°/g, '\\deg '],
  // 30^\circ：LaTeX 里写度数最标准的写法（\circ 是「度」的上标符号）。
  // 不认它就报「未知的命令 \circ」——用户写 30^\circ 是最自然的写法之一。
  // 换算成弧度：30^\circ = 30·π/180（与 30\deg、30° 同一口径）。
  [/(\d+(?:\.\d+)?)\s*\^\s*\{?\s*\\circ\s*\}?/g, '($1*pi/180)'],
  [/²/g, '^{2}'], [/³/g, '^{3}'], [/⁴/g, '^{4}'], [/⁵/g, '^{5}'],
  // 根号：只吃「一个数」或「一个名字」（与普通写法的 √2x = √2·x 同一语义）
  [/√(\d+\.?\d*|\.\d+)/g, '\\sqrt{$1}'], [/√([a-zA-Z_][a-zA-Z0-9_]*)/g, '\\sqrt{$1}'],
  [/√/g, '\\sqrt '],
  // 希腊字母（大小写各自对应命令；\Gamma 与普通写法的 Γ 同名）
  // ϕ 与 φ 都归到 \phi：普通写法通道把这两个字符都归一成参数 phi（PLAIN_REPL），
  // 这里若把 ϕ 归到 \varphi，同一字符两条通道会开出两个不同名的滑块
  // （TeX 惯例上 ϕ 是 \varphi，但本应用「两通道同名同参」优先；\varphi 仍可用命令写）。
  [/φ/g, '\\phi '], [/ϕ/g, '\\phi '], [/ω/g, '\\omega '],
  [/Δ/g, '\\Delta '], [/δ/g, '\\delta '], [/λ/g, '\\lambda '], [/μ/g, '\\mu '],
  [/σ/g, '\\sigma '], [/α/g, '\\alpha '], [/β/g, '\\beta '], [/ε/g, '\\epsilon '],
  [/ζ/g, '\\zeta '], [/η/g, '\\eta '], [/ι/g, '\\iota '], [/κ/g, '\\kappa '],
  [/ν/g, '\\nu '], [/ξ/g, '\\xi '], [/ο/g, '\\omicron '], [/ρ/g, '\\rho '],
  [/ς/g, '\\varsigma '], [/τ/g, '\\tau '], [/υ/g, '\\upsilon '], [/χ/g, '\\chi '],
  [/ψ/g, '\\psi '], [/γ/g, '\\gamma '],
  [/Γ/g, '\\Gamma '], [/Θ/g, '\\Theta '], [/Λ/g, '\\Lambda '], [/Ξ/g, '\\Xi '],
  [/Π/g, '\\Pi '], [/Σ/g, '\\Sigma '], [/Υ/g, '\\Upsilon '], [/Φ/g, '\\Phi '],
  [/Χ/g, '\\Chi '], [/Ψ/g, '\\Psi '], [/Ω/g, '\\Omega '],
];

// 公式长度上限：超过后 math.js 的递归解析/编译可能爆栈
const MAX_LEN = 4000;

export function parseFormula(text, { mode = 'auto', kind = 'cartesian', role = '' } = {}) {
  if (!math) return { ok: false, error: { msg: 'math.js 未加载' } };
  // 未知坐标系（null / 拼错的 kind）不能让 detectParams 抛 TypeError 打穿调用方
  if (!KINDS[kind]) kind = 'cartesian';
  const trimmed = (text || '').trim();
  if (!trimmed) return { ok: false, empty: true };
  // 过长的表达式会让 math.js 的递归解析/编译爆栈，直接拦掉更省事
  if (trimmed.length > MAX_LEN) {
    return { ok: false, error: { msg: `公式太长（${trimmed.length} 字，上限 ${MAX_LEN} 字），请拆成更短的式子` } };
  }

  let effectiveMode = mode;
  if (mode === 'auto') effectiveMode = isLatexLike(trimmed) ? 'latex' : 'plain';

  let converted;
  let bodyRef = ''; // 剥离等号左边后的原始右侧（判断预处理是否一字未动）
  let latexFaithful = false; // latex 通道：送转换器的文本与原文一致时，LatexError 位置才可信
  let lhsLen = 0; // 剥离的等号左边长度（错误位置要加回这个偏移）
  try {
    const { body, lhsError } = stripLhs(trimmed, kind, role);
    if (lhsError) return { ok: false, error: { msg: lhsError.msg, source: 'lhs' } };
    if (!body.trim()) return { ok: false, error: { msg: '等号右边是空的，请补上表达式' } };
    lhsLen = trimmed.length - body.length;
    bodyRef = body;
    const indep = KINDS[kind]?.indep || [];
    // 键板插的 LaTeX 片段与手打的 unicode 常混在一句里（r(θ)=\cos θ）：
    // 先把 θ/π 换成对应命令，否则 latex 路径报「无法识别的字符」
    if (effectiveMode === 'latex') {
      // θ/π 展开会整体右移字符偏移（1 个 θ 变 8 个字符）：展开过的报错不再报位置。
      // 与 plain 通道同一诚实原则——虚报的列号比没有列号更误导
      // 手打的 unicode 符号（∞ ≠ ≤ ≥ √ ² ³ ω α × −…）也要认：只要句子里出现一个反斜杠，
      // 整句就走 LaTeX 通道，此前这些符号会一律报「无法识别的字符」，
      // README 承诺的「∞/≠/≤/≥ 直接手打」在混写场景并不成立。
      // θ 走命令形式（\theta），归属（折成 t 还是自成一个参数）由转换器按坐标系定。
      let pre = body.replace(/θ/g, '\\theta ');
      for (const [re, rep] of LATEX_UNI) pre = pre.replace(re, rep);
      latexFaithful = pre === body;
      converted = latexToMath(pre, { indep, kind });
    } else {
      converted = preprocessPlain(body, { indep, kind });
    }
  } catch (err) {
    if (err instanceof LatexError) {
      // 嵌套 \frac 等的错误位置来自子片段，缺父级偏移、可能越过原文——
      // 完整修复需给所有 child() 传偏移（改动面大），这里至少夹回文本长度，
      // 保证报出的「第 N 个字符」不会指着句子之外的位置。
      // 子片段里的位置更进一步：它是**相对子串**的偏移（\frac{1}{\frac{2}{\bogus}}
      // 里 \bogus 在全句第 22 个字符，报出来的却是「第 1 个字符」——指着 \frac）。
      // 虚报的位置比没有位置更误导：这类错误干脆不报位置。
      const raw = Number.isFinite(err.pos) ? err.pos : 0;
      const pos = Math.min(raw + (lhsLen || 0), Math.max(0, trimmed.length - 1));
      const relative = !!err.relative;
      const withPos = latexFaithful && !relative;
      return { ok: false, error: { msg: `LaTeX ${withPos ? `第 ${pos + 1} 个字符附近：` : ''}${err.message}`, source: 'latex', pos: withPos ? pos : undefined } };
    }
    return { ok: false, error: { msg: err.message } };
  }

  let ast;
  // 「百分号后跟二元加减」的歧义闸：两条通道在各自预处理后都汇到这里，
  // math.parse 之前拦下（math.js 会把 '50% + 3' 读成 50 mod (+3) —— 静默换义，
  // 见 rejectPercentPlusMinus 的说明）。放在这里而非两条预处理内部：
  // plain 与 latex 的转换产物形态不同（% 的来源也不同），一处检测全覆盖。
  try {
    rejectPercentPlusMinus(converted);
  } catch (err) {
    return { ok: false, converted, error: { msg: err.message } };
  }
  // 裸逻辑词要在 math.parse 之前拦：math.js 把 not 当保留字，
  // 「not」单独出现时解析阶段就失败，用户只会看到「表达式意外结束」，
  // 而 and / or 走的是另一条路（能解析成符号，于是拿到友好提示）——同一个毛病两种文案。
  // not(x>0) 是函数调用（\neg 的展开形态），不在此列
  const bareLogic = /(?<![A-Za-z0-9_])(not|xor)(?![A-Za-z0-9_])(?!\s*\()/.exec(converted);
  if (bareLogic) {
    return { ok: false, converted, error: { msg: logicErrorMsg(bareLogic[1], effectiveMode) } };
  }
  try {
    ast = math.parse(converted);
  } catch (err) {
    // 深括号把 math.js 解析栈打爆：RangeError 没有 err.char，走通用分支会把英文
    // 「Maximum call stack size exceeded」原样甩给用户——describeCrash 有现成中文文案
    if (err instanceof RangeError) {
      return { ok: false, converted, error: { msg: describeCrash(err), source: 'parse' } };
    }
    // err.char 是「预处理后文本」里的 1 基列号：插乘号/补括号/换名会让它整体平移。
    // 只有预处理一字未动时才折回原文坐标（加等号左边偏移）报位置——虚报的列号
    // 比没有列号更误导（旧版给 9 个字符的句子报过「第 11 列」）；措辞与 latex
    // 通道统一为「第 N 个字符」（旧「列」口径还整体差一）
    const col = converted === bodyRef && Number.isFinite(err.char) && err.char >= 0
      ? err.char + lhsLen : null;
    const ch = col != null && col >= 1 && col <= trimmed.length ? `（第 ${col} 个字符附近）` : '';
    return { ok: false, converted, error: { msg: `${translateMathjsError(err.message)}${ch}`, source: 'parse' } };
  }

  // 深度嵌套的表达式会让 math.js 的递归遍历/编译爆栈（RangeError）。
  // 这里必须兜住，否则异常会一路冒泡到输入事件里，把界面打断。
  let info;
  try {
    info = collectInfo(ast, kind, effectiveMode);
  } catch (err) {
    return { ok: false, converted, error: { msg: describeCrash(err), source: 'parse' } };
  }
  if (info.err) return { ok: false, converted, error: { msg: info.err.msg } };
  // 白名单函数名被当参数用（sin*(x+1) 里的 sin）：明确提示而不是静默给出
  // 一条常数线/怪曲线。放在 validateFunctions 之前——那是另一条路径的错。
  if (info.fnParamNames.size) {
    const first = [...info.fnParamNames].sort()[0];
    return { ok: false, converted, error: { msg: `「${first}」是内置函数名：把它当参数用会与函数调用混淆，`
      + `请给它换个名字（如 k、c）` } };
  }
  const fnErr = validateFunctions(info.fnNames);
  if (fnErr) return { ok: false, converted, error: { msg: fnErr } };

  const params = detectParams(info.symbols, kind);
  // 参数名闸（字符集 + 长度）：与存档读侧同一个判定（paramNameOk），
  // 否则「解析放行 → 存档丢名」= F5 后滑块静默消失的幽灵参数（如 `$x$`：
  // math.js 居然认它）。这里先卡一刀，用户当场看到明确提示，而不是刷新后
  // 发现参数不见了。参数「数量」的闸在 model/state 层（建档封顶 48）。
  for (const p of params) {
    if (!paramNameOk(p)) {
      const shown = p.length > 24 ? p.slice(0, 24) + '…' : p;   // 名字本身可能很长，别把它整条塞进提示
      const why = p.length > PARAM_NAME_MAX
        ? `太长（超过 ${PARAM_NAME_MAX} 个字符）`
        : '含不支持的字符：只能用字母、数字、下划线（且不能以数字开头）';
      return { ok: false, converted, error: { msg: `参数名「${shown}」${why}，请改名` } };
    }
  }
  let fn, fallback = null, jit = null;
  try {
    jit = jitCompile(ast);
    if (jit) fn = (s, R) => jit(s, R || RUNTIME); // _R 站点（^/pow/兜底函数）默认注入 RUNTIME
    else {
      // 回退到 math.js 解释执行。math.js 的 ast.compile() 返回的是带 evaluate() 的
      // 对象（没有 .eval()），用错方法会在求值时抛 TypeError，
      // 而这个异常会被采样处的 try/catch 吞掉 → 曲线整条空白且没有任何报错
      fallback = ast.compile();
      if (!fallback || typeof fallback.evaluate !== 'function') {
        return { ok: false, converted, error: { msg: '这个表达式暂时无法编译', source: 'compile' } };
      }
      fn = (_s) => fallback.evaluate(_s);
    }
  } catch (err) {
    return { ok: false, converted, error: { msg: describeCrash(err), source: 'compile' } };
  }

  let latex = '';
  try { latex = astToLatex(ast, { vars: displayVarMap(kind) }); } catch { latex = ''; }

  return { ok: true, ast, fn, params, latex, converted, mode: effectiveMode, jit: !!jit };
}

function displayVarMap(kind) {
  if (kind === 'polar' || kind === 'parametric') return { t: '\\theta' };
  return {};
}

// 安全求值：任何异常/非数字都返回 NaN
export function evalSafe(fn, scope, _R) {
  try {
    const v = fn(scope, _R || RUNTIME);
    if (typeof v === 'number') return v;
    // 比较/逻辑式（如 x>2）返回布尔：画成 1/0 的「开关曲线」是有意义的信息，
    // 一律 NaN 会得到一条彻底空白、错误条一声不吭的曲线
    if (typeof v === 'boolean') return v ? 1 : 0;
    return NaN;
  } catch { return NaN; }
}

export function runtime() { return RUNTIME; }

// 把异常翻译成人话：爆栈 = 表达式太复杂
function describeCrash(err) {
  if (err instanceof RangeError && /call stack/i.test(err.message || '')) {
    return '表达式过于复杂（嵌套太深），无法编译，请拆成更短的式子';
  }
  return err && err.message ? err.message : '表达式无法编译';
}

function translateMathjsError(msg) {
  if (/Undefined symbol/.test(msg)) return msg.replace(/Undefined symbol “(.+)”/, '未知符号 “$1”');
  if (/Undefined function/.test(msg)) return msg.replace(/Undefined function (.+)/, '未知函数 $1');
  if (/Unexpected part/.test(msg)) return '表达式中有多余内容';
  if (/^Syntax error in part "(.*)" \(char \d+\)$/.test(msg)) return `表达式中出现多余内容 "${/^Syntax error in part "(.*)" \(char/.exec(msg)[1]}"`;
  if (/Invalid left hand side/.test(msg)) return '等号左边只能是单个变量名（如 y = …）；式中的相等判断请写 ==';
  if (/Value expected/.test(msg)) return '缺少数值';
  if (/Unexpected operator/.test(msg)) return '运算符位置不对';
  if (/Parenthesis (.) expected/.test(msg)) return `缺少 “${msg.match(/Parenthesis (.) expected/)[1]}”`;
  if (/Unexpected end of expression/.test(msg)) return '表达式意外结束';
  if (/Empty expression/.test(msg)) return '表达式为空';
  if (/Invalid expression/.test(msg)) return '表达式无效';
  return `解析失败：${msg}`;
}
