// LaTeX → math.js 文本转换器（面向绘图的实用子集）
// 原则：识别准确、报错清晰（中文提示 + 位置）。
// 递归策略：每个 {…} 或 (…) 组的内容用新的 Converter 在独立源上解析。

export class LatexError extends Error {
  constructor(message, pos = -1, relative = false) {
    super(message);
    this.name = 'LatexError';
    this.pos = pos;
    // relative：pos 是**相对子片段**的偏移（错误发生在 {…} /(…) 组内部）。
    // 它不是全句位置，报出去会指着别处 —— 调用方据此改报「不带位置」。
    this.relative = relative;
  }
}

// 命令 → 输出符号（数学常量/变量名）
const SYMBOLS = Object.assign(Object.create(null), {
  alpha: 'alpha', beta: 'beta', gamma: 'gamma', delta: 'delta',
  epsilon: 'epsilon', varepsilon: 'varepsilon', zeta: 'zeta', eta: 'eta',
  theta: 'theta', vartheta: 'vartheta', iota: 'iota', kappa: 'kappa',
  lambda: 'lambda', mu: 'mu', nu: 'nu', xi: 'xi', omicron: 'omicron',
  pi: 'pi', rho: 'rho', sigma: 'sigma', tau: 'tau', upsilon: 'upsilon',
  phi: 'phi', varphi: 'varphi', chi: 'chi', psi: 'psi', omega: 'omega',
  Delta: 'Delta', Theta: 'Theta', Lambda: 'Lambda',
  Xi: 'Xi', Pi: 'Pi', Sigma: 'Sigma', Upsilon: 'Upsilon', Phi: 'Phi',
  Psi: 'Psi', Omega: 'Omega',
  infty: 'Infinity', inf: 'Infinity', i: 'i', hbar: 'hbar',
  // ς / Χ（ς 的词形、Chi 的大写）：普通写法通道把它们归一成参数 varsigma / Chi，
  // LaTeX 通道此前却报「未知的命令」——同一个字符两条通道一个出滑块一个报错。
  // （\chi 小写一直是参数 chi；大写 Χ 此前漏了，普通写法的 Χ 却是参数 Chi。）
  varsigma: 'varsigma', Chi: 'Chi',
  // ℓ：TeX 里表示「花体 l」（\ell x）。它只是排版上的 l，不是新符号，
  // 折成参数名 ell（面板上是一根滑块），与手打 l 不同名。
  ell: 'ell',
});

// 希腊字母名（裸写形式）：SYMBOLS 的键去掉非希腊的那几个。
// 裸写的希腊字母名必须当成「一个名字」，不能按 TeX 的字母并置拆开：
// omega → o·m·e·g·a（e 是欧拉数，值静默地错，还多出四根幽灵滑块）、
// tau → t·a·u、sigma → s·i·g·m·a（i 是虚数单位，直接报错）。
// 拆开后的样子与 \omega / \tau 完全不是一回事。
const GREEK_WORDS = new Set(
  Object.keys(SYMBOLS).filter((k) => !['infty', 'inf', 'i', 'hbar'].includes(k)),
);

// θ 的归属随坐标系而变：
//  · 极坐标 / 参数方程：自变量就是 t（面板与预览里 t 也显示成 θ），θ 必须折成 t；
//  · 直角坐标 / 曲面：t 是自由的参数名，把 θ 也折成 t 会让「用户的 θ」与
//    「用户自己写的 t」挤进同一根滑块（\theta + t 变成 t + t，且面板分不清哪根是 θ）。
const THETA_IS_T = new Set(['polar', 'parametric']);

// 函数命令 → math.js 函数名
const FUNCTIONS = Object.assign(Object.create(null), {
  sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
  arcsin: 'asin', arccos: 'acos', arctan: 'atan', arccot: 'acot', arcsec: 'asec', arccsc: 'acsc',
  sinh: 'sinh', cosh: 'cosh', tanh: 'tanh', coth: 'coth', sech: 'sech', csch: 'csch',
  arsinh: 'asinh', arcosh: 'acosh', artanh: 'atanh',
  // arc-h 全称：常见拼法，漏掉会报「未知的命令 \arcsinh」——与 arcsin 全称同族
  arcsinh: 'asinh', arccosh: 'acosh', arctanh: 'atanh',
  asinh: 'asinh', acosh: 'acosh', atanh: 'atanh',
  exp: 'exp', max: 'max', min: 'min', abs: 'abs',
  floor: 'floor', ceil: 'ceil', round: 'round', sign: 'sign', gcd: 'gcd', lcm: 'lcm',
  // \Gamma(x) 视作 gamma 函数（TeX 惯例）；小写 \gamma 仍是变量（SYMBOLS 先查）
  // 「是否函数」不在这张表里定：\Gamma 只有紧跟括号时才是函数，否则是大写字母 Γ
  // （参数）——与 \Delta / \Omega 及普通通道（Gamma → 参数）一致，见 parseCommand。
  gamma: 'gamma', Gamma: 'gamma',
  factorial: 'factorial', erf: 'erf', hypot: 'hypot',
  atan2: 'atan2', cbrt: 'cbrt', log2: 'log2', log10: 'log10',
  // \nthRoot(x, n)：与其余多参函数（\hypot \min \max \gcd \atan2）同族，
  // 此前只有 \operatorname{nthRoot} 与 \sqrt[n]{} 两条路可写，裸 \nthRoot
  // 落到「未知的命令」——偏偏报错提示里的范例就是 \nthRoot(x, 3)（PARENS_EX），
  // 用户照着提示改还是错。math.js 有 nthRoot，白名单里也有，直接放行即可。
  nthRoot: 'nthRoot',
});

// （曾经有过一张「函数名后面可以紧跟数字」的白名单 DIGIT_OK，已删除：
//  它只放行 log 家族与 atan2/cbrt，其余函数名（cos/tan/sec/…）一旦后接数字
//  就被当成「不是函数」→ 拆成字母相乘 → 幽灵滑块 + 空白曲线。
//  现在所有函数名后接数字都是函数调用，见 matchFuncWord。）

// 变长多元函数裸尾参必错：\hypot 3 4 → hypot(3)*4=12、\min 2 1 → min(2)*1=2，
// 静默错值。最少 2 参的（atan2/gcd/lcm/mod/pow）由 expr.js 解析期 ARITY 闸兜住，
// 这里点名「1 参也合法、但裸写几乎总是想给多个」的：必须用括号写全参数。
const NEEDS_PARENS = new Set(['hypot', 'min', 'max', 'nthRoot']);
const PARENS_EX = { hypot: '\\hypot(3, 4)', min: '\\min(x, 5)', max: '\\max(x, 1)', nthRoot: '\\nthRoot(x, 3)' };

// 裸词（不带反斜杠）也识别的函数/常量
const FUNC_WORDS = (() => {
  const set = new Set(Object.keys(FUNCTIONS));
  ['ln', 'lg', 'log'].forEach((w) => set.add(w));
  ['asin', 'acos', 'atan', 'asec', 'acsc', 'acot', 'sqrt'].forEach((w) => set.add(w));
  set.add('pi');
  return [...set].sort((a, b) => b.length - a.length);
})();
const CONST_WORDS = Object.assign(Object.create(null), { pi: 'pi' });

// 裸写（不带反斜杠）且带括号时要按函数处理的函数名。
// 这些名字不在 FUNCTIONS 表里（那是「\命令 → math.js 函数」的映射），
// 此前一律被当成字母并置乘积：square(x) 被拆成 s·q·u·a·r·e·(x) ——
// 凭空多出 5 根幽灵滑块，画出来的还是一条完全不同的曲线；mod(x, 3) 同理。
// 名单必须与 expr.js 的 ALLOWED_FNS 对齐（回归测试会核对两份名单一致），
// 否则同一个写法在两个通道给出不同语义。
// trunc/unfix 不在 ALLOWED_FNS 里：这里照样识别成函数，让两个通道都报同一个
// 「不支持函数」错误，而不是一个报错、另一个悄悄拆成字母。
const PLAIN_FN_NAMES = new Set([
  'mod', 'pow', 'square', 'fix', 'unfix', 'trunc',
  'acoth', 're', 'im', 'arg', 'conj',
]);

function isFunctionWord(w) {
  if (FUNCTIONS[w] !== undefined || w === 'log' || w === 'ln' || w === 'lg') return true;
  return !!(globalThis.math && typeof globalThis.math[w] === 'function');
}

const NOT_SUPPORTED = Object.assign(Object.create(null), {
  sum: '\\sum（求和）', prod: '\\prod（连乘）', int: '\\int（积分）', iint: '\\iint', oint: '\\oint',
  lim: '\\lim（极限）', partial: '\\partial（偏导）', nabla: '\\nabla',
  in: '\\in', notin: '\\notin', subset: '\\subset', subseteq: '\\subseteq',
  cup: '\\cup', cap: '\\cap', forall: '\\forall', exists: '\\exists',
  sim: '\\sim', propto: '\\propto',
  rightarrow: '\\rightarrow', to: '\\to', get: '\\gets', mapsto: '\\mapsto',
  pm: '\\pm（正负号请拆成两个表达式）', mp: '\\mp',
  matrix: '矩阵环境', end: '环境结束符', case: '分段函数', cases: '分段函数',
  binom: '\\binom（组合数）', choose: '\\choose',
});

// 标注类命令：只改排版、不改数值 —— 里面的表达式原样取出（\hat{x} → x）。
// 此前一律报「暂不支持 \hat」——可 \hat{y}、\vec{v}、\overline{x}、\dot{x}
// 在教材与论文里太常见，直接报错等于让用户绕道手打。
const ACCENT_CMDS = new Set([
  'hat', 'widehat', 'tilde', 'widetilde', 'bar', 'overline', 'underline',
  'vec', 'dot', 'ddot', 'overrightarrow', 'overleftarrow', 'overleftrightarrow',
  'overbrace', 'underbrace', 'overparen', 'underparen',
]);

// \overset{说明}{底} / \underset{说明}{底}：要算的是「底」，说明只是标注。
const OVERSET_CMDS = new Set(['overset', 'underset', 'stackrel']);

const SKIP_NAMES = new Set(['quad', 'qquad', 'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle', 'nolimits', 'limits', 'relax']);

// TeX 惯例：\sin^{-1} 等表示反函数
// 双曲反函数的 TeX 惯用形同样存在（\sinh^{-1} 等）：漏掉会算成 1/sinh（静默错值）
const INVERSE_OF = Object.assign(Object.create(null), { sin: 'asin', cos: 'acos', tan: 'atan', sec: 'asec', csc: 'acsc', cot: 'acot',
  sinh: 'asinh', cosh: 'acosh', tanh: 'atanh', coth: 'acoth' });

const OP_TOKENS = new Set(['+', '-', '*', '/', '%']);

// 运算符命令：绝不能被「系数吸收」当成变量（\sin 2 \cdot x）
const OPERATOR_CMDS = /^(cdot|times|ast|star|div|slash|mod|bmod|pmod|pm|mp)\b/;

// 集合/列表字面量的统一文案：{1, 2} 这类写法本网页画不出来（只绘制单个数值表达式），
// 早先它们被当成普通分组一路交给 math.js，报出来的是「缺少 “)”」——
// 那句提示会把用户引向「括号没闭合」，与真实原因毫无关系
export const SET_LITERAL_MSG = '暂不支持集合/列表写法（如 {1, 2}）——本网页只绘制单个数值表达式';

// 内容里的顶层逗号（不在 ()/[]/{} 内部）：集合/列表字面量的判据。
// 逗号出现在函数实参里（f(1,2)）不算——那是正常的多参调用。
// 反斜杠命令要整个跳过：间距命令 \, 里的逗号不是分隔符（预览形态
// \left(\log\, 3 \bmod 1\right) 里就有一个），转义花括号 \{ \} 是字面量、
// 不改变嵌套层数。
export function hasTopLevelComma(text) {
  const s = String(text);
  let nest = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i++;
      if (i < s.length && /[a-zA-Z]/.test(s[i])) {
        while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
        i--; // 交给 for 的 i++ 收尾
      }
      continue;
    }
    if (c === '(' || c === '[' || c === '{') nest++;
    else if (c === ')' || c === ']' || c === '}') nest = Math.max(0, nest - 1);
    else if (c === ',' && nest === 0) return true;
  }
  return false;
}

// 顶层逗号的位置（不在 ()/[]/{} 内部）：找不到返回 -1。
// 扫描规则与 hasTopLevelComma 一致（反斜杠命令整个跳过）。
export function topLevelCommaIndex(text) {
  const s = String(text);
  let nest = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i++;
      if (i < s.length && /[a-zA-Z]/.test(s[i])) {
        while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
        i--;
      }
      continue;
    }
    if (c === '(' || c === '[' || c === '{') nest++;
    else if (c === ')' || c === ']' || c === '}') nest = Math.max(0, nest - 1);
    else if (c === ',' && nest === 0) return i;
  }
  return -1;
}

// 内容里的顶层三元符（不在 ()/[]/{} 内部）：parseCases 组装嵌套三元时
// 要不要给 cond/val 补括号的判据——补括号是给「预览→粘回」通道防套娃的，
// 顶层本来就有 ? / : 时才可能产生新的 ParenthesisNode。
// 扫描规则与 hasTopLevelComma 一致：反斜杠命令整个跳过，嵌套计数同款。
// math.js 的 ?: 右结合且优先级低于一切常规运算符（比较/逻辑/幂/负号实测
// 均可裸放），所以「顶层没有 ? / :」时裸拼必然安全；有 ? / : 时才需要括。
export function hasTopLevelTernary(text) {
  const s = String(text);
  let nest = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      i++;
      if (i < s.length && /[a-zA-Z]/.test(s[i])) {
        while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
        i--; // 交给 for 的 i++ 收尾
      }
      continue;
    }
    if (c === '(' || c === '[' || c === '{') nest++;
    else if (c === ')' || c === ']' || c === '}') nest = Math.max(0, nest - 1);
    else if ((c === '?' || c === ':') && nest === 0) return true;
  }
  return false;
}

// 报错文案里的定界符写法（隐形定界符显示成 TeX 的「.」）
function delimLabel(d) {
  if (d === '') return '.';
  if (d === '{') return '\\{';
  if (d === '}') return '\\}';
  if (d === '(') return '(';
  if (d === ')') return ')';
  if (d === '[') return '[';
  if (d === ']') return ']';
  return d;
}

// 分组定界符的配对表：\left( 配 \right)、\left[ 配 \right]、\left\{ 配 \right\}
const GROUP_PAIR = { '(': ')', '[': ']', '{': '}' };
// 全部分组定界符（含右半边）：配对检查时两边都可能是任意一个
const GROUP_DELIMS = new Set(['(', ')', '[', ']', '{', '}']);
// 闭合命令 → 开命令：同名嵌套计数用（parseUntilClose / parseVertAbs）。
// \vert 与 \| 的两侧是同一个 token，嵌套天然二义（首吃语义，见 parseBarAbs），
// 不进此表。
const OPEN_OF = { rfloor: 'lfloor', rceil: 'lceil', rvert: 'lvert', rVert: 'lVert' };

class Converter {
  constructor(src, opts = {}) {
    this.s = src;
    this.i = 0;
    // 本坐标系的独立变量：用来判断「系数 + 自变量」的写法（\sin ax → sin(a·x)）
    this.indep = new Set(opts.indep || []);
    this.eqEq = !!opts.eqEq; // 条件上下文（cases 的「若」支）里裸 = 视为 ==（预览回灌通道）
    this.kind = opts.kind || ''; // 坐标系：θ 该折成自变量 t 还是自成一个参数，靠它分流
    // nested：本转换器解析的是 {…} /(…) 等子片段 —— 报出的字符位置是相对子串的，
    // 不是全句位置（上层据此不报「第 N 个字符」，免得指错地方）
    this.nested = !!opts.nested;
  }

  // 子组转换器：必须继承独立变量集合，否则 \sin ax 进入 {…}/(…)/^{…} 后
  // 「谁是系数、谁是自变量」的判断失效，会静默算成 sin(a)·x
  child(src, extra) { return new Converter(src, { indep: [...this.indep], kind: this.kind, nested: true, ...extra }); }

  // θ / ϑ 的最终名字：极坐标、参数方程下折成自变量 t，其余场合自成一个参数
  thetaName(variant) {
    return THETA_IS_T.has(this.kind) ? 't' : variant;
  }

  error(msg, pos = this.i) {
    throw new LatexError(msg, Math.max(0, Math.min(pos, this.s.length)), !!this.nested);
  }

  peek(k = 0) { return this.s[this.i + k]; }
  eof() { return this.i >= this.s.length; }

  // \mod / \bmod / \pmod 是二元运算符：右边必须有操作数。
  // 缺了右操作数时不能让它落到 math.js 的「百分号」后缀上——
  // 「x \bmod」会被读成 x% = x/100，画出一条与用户所写完全不同的曲线（静默错值）。
  // （\% 不在此列：TeX 里 \% 是百分号，「50\%」= 0.5 是正当用法。）
  requireModOperand(cmd, pos) {
    const save = this.i;
    this.skipWs();
    const c = this.peek();
    const hasOperand = c !== undefined && c !== '}' && c !== ')' && c !== ']';
    this.i = save;
    if (!hasOperand) this.error(`取模运算 ${cmd} 缺少右操作数（如 x ${cmd} 3）`, pos);
  }

  // ---------- 主入口 ----------
  parseExprRaw() {
    const toks = [];
    // 上一枚 token 是不是幂（以及它的原底）：TeX 允许 x^{2}_{1}（先上标后下标），
    // 下标要挂回幂的原底 x，而不是挂在 “(x)^(2)” 这个组合式上。
    let lastPower = null;
    for (;;) {
      this.skipWs();
      if (this.eof()) break;
      const c = this.peek();
      const prevPower = lastPower;   // 上一枚 token 的幂信息（只在紧邻时有效）
      lastPower = null;
      if (c === '}') this.error('多余的右大括号 }');
      if (c === ')') this.error('多余的右括号 )');
      if (OP_TOKENS.has(c)) { this.i++; toks.push(c); continue; }
      if (c === '^') {
        this.i++;
        const base = this.popAtom(toks);
        const exp = this.parsePowerTarget();
        // 幂链按数学约定右结合：x^2^3 = x^(2^3)（math.js 纯文本同样如此），
        // 而不是左结合的 (x^2)^3
        toks.push(powerOn(base, exp));
        lastPower = { base, exp };
        continue;
      }
      if (c === '_') {
        this.i++;
        const base = this.popAtom(toks);
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(base)) {
          // x^{2}_{1}：TeX 与 KaTeX 都接受（先上标、后下标），下标挂回原底 x
          if (prevPower && /^[A-Za-z][A-Za-z0-9_]*$/.test(prevPower.base)) {
            const sub = this.parseSubscript();
            toks.push(powerOn(`${prevPower.base}_${sub}`, prevPower.exp));
            continue;
          }
          this.error(`下标 _ 只能接在变量名后，不能接在 “${base}” 后`);
        }
        const sub = this.parseSubscript();
        toks.push(`${base}_${sub}`);
        continue;
      }
      if (c === '!') {
        // != 必须先于阶乘判定：x != 0 若先走阶乘分支就变成 (x)! == 0
        // （阶乘的值与 x 毫无关系，整条条件式静默画错；x 为负时 math.factorial
        // 直接抛错 → 整条分支变 NaN）。普通写法（plain 通道）本来就能写 !=，
        // LaTeX 通道这里必须一致。
        if (this.peek(1) === '=') { this.i += 2; toks.push('!='); continue; }
        this.i++;
        const base = this.popAtom(toks);
        toks.push(`(${base})!`);
        continue;
      }
      if (c === '<' || c === '>') {
        // 关系符成串吃掉 =（<= 是一个 token，避免后一个 = 撞进「等号只能在开头」的守卫）
        let op = c; this.i++;
        if (this.peek() === '=') { op += '='; this.i++; }
        toks.push(op); continue;
      }
      if (c === ',') { this.i++; toks.push(','); continue; }
      if (c === '=') {
        // == 是显式的相等判断；条件上下文（eqEq）里裸 = 也按 == 收——ast2latex 把
        // equal/== 预览成正好是裸 =，不认这条「预览粘回」就不闭合
        if (this.peek(1) === '=') { this.i += 2; toks.push('=='); continue; }
        if (this.eqEq) { this.i++; toks.push('=='); continue; }
        this.error('等号只能出现在开头（如 y= …）。若要画圆 / 椭圆等隐式曲线，请切换到“参数方程”模式');
      }
      // \deg：TeX 里是「度」的单位后缀（30\deg = 30°）。
      // 数值上必须换算成弧度（×π/180）——否则 sin(30\deg) 会画成 sin(30)，差 6 倍。
      // 函数形态 \deg(30) 由 parseCommand 展开成同一件事（math.js 15 没有 deg()/rad()）。
      const degLen = this.degCmdLen(this.i);
      if (degLen) {
        this.i += degLen;
        const prev = toks[toks.length - 1];
        if (prev === undefined || OP_TOKENS.has(prev)) this.error('\\deg 前面要有数字（如 30\\deg）');
        const base = this.popAtom(toks);
        toks.push(`((${base}) * pi / 180)`);
        continue;
      }
      let atom = this.parseAtom();
      // 若原子恰为函数名且后面紧跟 (…) 或裸参：合并为函数调用。三点约定：
      //   · _symAtom（希腊字母/常量词形）永不合并——TeX 语义里 \gamma(2) 是 γ·2（乘法）；
      //     \Gamma 函数形态已改由 FUNCTIONS['Gamma'] 走 parseFuncArg，不经过这里
      //   · _opFn（\operatorname{sech}\, x 形态）允许吞后随原子：预览复制回输入框必须闭合，
      //     否则产出幽灵滑块 + 静默错曲线
      //   · 词形先过 FUNCTIONS 重映射（arccot→acot），否则白名单把预览自己的名字拒了
      if (!this._symAtom && atom !== 'and' && atom !== 'or' && atom !== 'not' && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(atom) && atom.length > 1 && isFunctionWord(atom)) {
        const fn = FUNCTIONS[atom] || atom;
        const save = this.i;
        this.skipWs();
        if (this.peek() === '(') {
          const inner = this.readBalanced('(', ')');
          atom = `${fn}(${this.child(inner).parseExprRaw()})`;
        } else if (this._opFn) {
          // \operatorname{hypot}\left(x,\, 2\right) 是 ast2latex 预览出的形态：
          // 参数表已经用 \left( … \right) 括好了，不该再按「裸写」报错
          // （报错文案说「请用括号写全参数」，而用户贴回来的文本恰恰带了括号）
          const hasGroup = this.peek() === '\\' && this.s.startsWith('\\left', this.i)
            && !/[a-zA-Z]/.test(this.s[this.i + 5] || '');
          if (NEEDS_PARENS.has(fn) && !hasGroup) {
            this.error(`「${fn}」请用括号写全参数（裸写会把后随内容乘上去），如 ${PARENS_EX[fn]}`);
          }
          this.i = save;
          atom = `${fn}(${this.parseTrailingArg()})`;
        } else this.i = save;
      }
      toks.push(atom);
    }
    if (!toks.length) this.error('表达式为空');
    return joinTokens(toks);
  }

  popAtom(toks) {
    const prev = toks.pop();
    if (prev === undefined || OP_TOKENS.has(prev)) this.error('幂运算 ^ / 阶乘 ! 缺少底数');
    return prev;
  }

  // ---------- 原子 ----------
  parseAtom() {
    this.skipWs();
    this._symAtom = false; this._opFn = false; // 主循环合并块据此区分变量与函数名（见下）
    const c = this.peek();
    if (c === undefined) this.error('表达式意外结束');
    if (c === '(') {
      const inner = this.readBalanced('(', ')');
      return `(${this.child(inner).parseExprRaw()})`;
    }
    if (c === '{') {
      const gStart = this.i;
      const inner = this.readBalanced('{', '}');
      // {1, 2} 是集合/列表字面量：早先当成分组交给 math.js，报「缺少 “)”」，
      // 用户只会去查括号配对。这里直接说明真实原因
      if (hasTopLevelComma(inner)) this.error(SET_LITERAL_MSG, gStart);
      return `(${this.child(inner).parseExprRaw()})`;
    }
    if (/[0-9.]/.test(c)) {
      const n = this.scanNumber();
      if (!/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(n)) this.error(`数字格式错误 “${n}”`);
      return n;
    }
    if (/[a-zA-Z]/.test(c)) {
      // 贪心匹配函数名/常量（用户常写 sin(x) / pi 而不带反斜杠）
      const w = this.matchFuncWord();
      if (w) return this.handleFuncWord(w);
      // 裸写的函数名（square / mod / pow / fix…）后面紧跟括号时按函数处理：
      // 否则会被拆成字母并置乘积（square → s·q·u·a·r·e），语义整个变样
      const call = this.matchPlainFnCall();
      if (call) return call;
      // 裸写的多字母词：TeX 惯例是「字母并置＝乘积」（\sin 2xy → sin(2x)·y），
      // 但这条惯例在本通道有两个硬伤：
      //  ① 拆开后 e / i 会落进 math.js 的常量表（e 是欧拉数、i 是虚数单位）：
      //     「\frac{1}{1+omega x}」于是算成 1/(1+欧拉数·g·a·x) —— 值静默地错，
      //     面板还凭空多出 o/m/g/a 四根幽灵滑块；
      //     「sigma」更糟：拆出的 i 直接把整条式子判成含虚数单位而报错。
      //  ② 希腊字母名（omega / tau / Delta…）拆开后既不是那个符号也不是一个名字：
      //     \omega 与 omega 必须是同一个参数。
      // 所以：含 e/i 的词、以及希腊字母名，一律当成一个标识符。
      // （不含 e/i 的普通多字母词仍按 TeX 惯例拆开——那是 README 承诺的写法。）
      let j = this.i, word = '';
      while (j < this.s.length && /[a-zA-Z]/.test(this.s[j])) { word += this.s[j]; j++; }
      if (word.length > 1 && (GREEK_WORDS.has(word) || /[ei]/.test(word))) {
        this.i = j;
        this._symAtom = true;
        if (word === 'theta') return this.thetaName('theta');
        if (word === 'vartheta') return this.thetaName('vartheta');
        return word;
      }
      this.i++; return c;
    }
    if (c === '|') return this.parseBarAbs();
    if (c === '\\') return this.parseCommand();
    this.error(`无法识别的字符 “${c}”`);
  }

  // 平衡读取 (…) / {…}，返回不含外层定界符的内容
  readBalanced(open, close) {
    const start = this.i;
    if (this.peek() !== open) this.error(`缺少 ${open}`);
    this.i++;
    let depth = 1;
    let out = '';
    while (!this.eof()) {
      const c = this.peek();
      if (c === '\\' && (this.peek(1) === close || this.peek(1) === open)) {
        // 转义定界符 \{ \}
        out += this.s[this.i + 1];
        this.i += 2;
        continue;
      }
      if (c === open) depth++;
      else if (c === close) { depth--; if (!depth) { this.i++; return out; } }
      out += c;
      this.i++;
    }
    this.error(`缺少配对的 ${close}`, start);
  }

  // |expr| → abs(expr)
  parseBarAbs() {
    const start = this.i;
    this.i++;
    let depth = 0;
    let j = this.i;
    while (j < this.s.length) {
      const c = this.s[j];
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') depth--;
      else if (c === '\\' && /\s/.test(this.s[j + 1] || 'x')) { j += 2; continue; }
      else if (c === '|' && depth === 0) {
        const inner = this.s.slice(this.i, j);
        this.i = j + 1;
        return `abs(${this.child(inner).parseExprRaw()})`;
      }
      j++;
    }
    this.error('缺少配对的竖线 |', start);
  }

  // ---------- 裸函数名/常量 ----------
  matchFuncWord() {
    for (const w of FUNC_WORDS) {
      if (this.s.startsWith(w, this.i)) {
        const after = this.s[this.i + w.length];
        if (after && /[a-zA-Z]/.test(after)) continue;
        // log 家族后面跟 _ 是「下标底数」（log_{2} x，混写句里的常见手打）：
        // 不能像 x_{max} 那样让下标处理器接管——接管后 log_2 被拆成
        // l·o·g_2 三个符号（幽灵滑块 + 静默错曲线，与 \log_{2} 的
        // 显式底数语义打架）。放行给 handleFuncWord → parseLog 的 _ 分支。
        if (after === '_' && w !== 'log' && w !== 'ln' && w !== 'lg') continue;
        // 函数名后面紧跟数字：**仍然是函数调用**，不是「拆成字母相乘」。
        // 以前这里有一张 DIGIT_OK 白名单（只有 log/lg/log2/log10/atan2/cbrt
        // 允许后接数字），其余函数名一律跳过 —— 于是「cos2x」既没被当成函数，
        // 又落进「裸写多字母词按 TeX 惯例拆开」那条分支：c·o·s·2·x，
        // 凭空多出 c/o/s 三根幽灵滑块，画出来是一条恒 NaN 的空白曲线，
        // 且全程不报错（\frac{cos2x}{2} 里就是这么中招的）。
        // 同一通道里带反斜杠的 \cos2x 是对的（cos(2x)），普通通道的 cos2x
        // 也是对的（cos(2x)）——只有「LaTeX 通道里的裸函数名」这一条路是错的。
        // 数字后跟字母属于同一项（sin 2x = sin(2x)），parseTrailingArg 会整体收走。
        this.i += w.length;
        return w;
      }
    }
    return null;
  }

  // 裸写的函数名 + 紧跟的括号：square(x) / mod(x, 3) / pow(x, 2) …
  // 不认它就会退化成「字母并置乘积」（square → s·q·u·a·r·e），
  // 语义整个变样还凭空多出几根幽灵滑块。
  matchPlainFnCall() {
    const save = this.i;
    let w = '';
    while (!this.eof() && /[a-zA-Z]/.test(this.peek())) w += this.s[this.i++];
    if (!w || !PLAIN_FN_NAMES.has(w)) { this.i = save; return null; }
    this.skipWs();
    if (this.peek() === '(') {
      const inner = this.readBalanced('(', ')');
      // 逗号分隔的多参（mod(x, 3)）由子解析器原样保留，交给 math.js
      return `${w}(${this.child(inner).parseExprRaw()})`;
    }
    // 函数后跟 \left( … \right)：与 parseFuncArg 同一形态。
    // TeX 用户写 mod\left(x,\, 3\right) 很自然，此前只认紧跟的 "("，
    // 于是报出误导的「缺少 “)”」。
    if (this.peek() === '\\' && this.s.startsWith('\\left', this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || '')) {
      const s2 = this.i;
      this.i += 5;
      const ld = this.parseDelimChar();
      if (ld === '(') {
        const content = this.readUntilRight(ld);
        return `${w}(${this.child(content.text).parseExprRaw()})`;
      }
      this.i = s2;
    }
    this.i = save;
    return null;
  }

  handleFuncWord(w) {
    if (CONST_WORDS[w]) return CONST_WORDS[w];
    // 裸写的 Gamma：与 \Gamma 同规则——只有紧跟括号才是 gamma 函数，否则是参数 Γ
    if (w === 'Gamma') {
      if (this.nextIsParenArg()) return this.parseFuncArg('gamma');
      this._symAtom = true;
      return 'Gamma';
    }
    if (w === 'ln') {
      // ln_{2} 8：裸写 ln 也带下标底数（混写句里与 \log_{2} 同一手势）
      if (this.peek() === '_') { this.i++; const base = this.parseLogBase(); const arg = this.parseTrailingArg(); return `log(${arg}, (${base}))`; }
      return this.parseFuncArg('log');
    }
    if (w === 'lg') {
      // lg_{2} 100：带下标底数的 lg = log(x, 2)（底数显式给出时 lg 的「10」
      // 就不重要了，与 \lg_{2} 语义一致）
      if (this.peek() === '_') { this.i++; const base = this.parseLogBase(); const arg = this.parseTrailingArg(); return `log(${arg}, (${base}))`; }
      return this.parseFuncArg('log10');
    }
    if (w === 'log') {
      const c = this.peek();
      if (c !== undefined && /[0-9]/.test(c)) {
        const n = this.scanNumber();
        const arg = this.parseTrailingArg();
        return `log(${arg}, (${n}))`;
      }
      return this.parseLog();
    }
    if (w === 'sqrt') return `sqrt(${this.parseRadicalArg()})`;
    const js = FUNCTIONS[w] || w;
    return this.parseFuncArg(js);
  }

  // ---------- 排版/空白 ----------
  // 数字字面量（含科学计数法）的最长扫描：1 / 1.5 / .5 / 1e-3 / 1.5E+2。
  // 只扫 [0-9.] 会把指数部分拆成「系数 × 名字 e」：1e-3 → 1·e−3（静默差几百倍），
  // 同一含义换个通道就换一个值还不报错。普通通道（src/lib/expr.js 的 scanNumber）
  // 早就按 math.js 原生语义实现了科学计数法，这里必须同语义。
  // 边界：e/E 后必须紧跟带符号整数且整体能 parseFloat 成有限数，否则按原样
  // 只取数字部分（1ex 的 e 是名字 x 的邻居）。
  scanNumber() {
    let j = this.i;
    while (j < this.s.length && /[0-9.]/.test(this.s[j])) j++;
    let text = this.s.slice(this.i, j);
    const m = /^[0-9]*\.?[0-9]*[eE][+-]?[0-9]+/.exec(this.s.slice(this.i));
    if (m && Number.isFinite(parseFloat(m[0]))) { text = m[0]; j = this.i + m[0].length; }
    this.i = j;
    return text;
  }

  skipWs() {
    for (;;) {
      while (!this.eof() && /\s/.test(this.s[this.i])) this.i++;
      // 反斜杠跟一个非字母：\, \; \! \: \  （\% \\ 留给命令处理）
      if (this.peek() === '\\' && /[,;:! ]/.test(this.peek(1) || '')) { this.i += 2; continue; }
      return;
    }
  }

  readCmdName() {
    let name = '';
    while (!this.eof() && /[a-zA-Z]/.test(this.peek())) name += this.s[this.i++];
    return name;
  }

  // ---------- 命令 ----------
  parseCommand() {
    const backPos = this.i;
    this.i++; // eat backslash
    if (this.eof()) this.error('反斜杠后缺少命令');
    const c = this.peek();
    if (!/[a-zA-Z]/.test(c)) {
      // 单字符命令
      this.i++;
      if (c === '{') {
        // \{ … \} 在绘图语义里就是分组（集合定界符）
        const start = this.i;
        while (!this.eof()) {
          if (this.s[this.i] === '\\' && this.s[this.i + 1] === '}') {
            const text = this.s.slice(start, this.i);
            this.i += 2;
            // \{1, 2\} 是集合字面量：早先当成分组，报出来的是 math.js 的「缺少 “)”」
            if (hasTopLevelComma(text)) this.error(SET_LITERAL_MSG, start - 1);
            return `(${this.child(text).parseExprRaw()})`;
          }
          this.i++;
        }
        this.error('缺少与 \\{ 配对的 \\}', start);
      }
      if (c === '}') return ')';
      // \| … \|：竖线的 TeX 写法（范数）。此前返回单个 '|' 字符，
      // 转换后成了「| * x * |」这种隐式乘法，报出来的是「缺少数值」——
      // 用户完全看不出是竖线没配对
      if (c === '|') return this.parseVertAbs('esc', '\\| 缺少配对的 \\|');
      if (c === '%') return '%'; // mod
      if (c === '$' || c === '&' || c === '_') return c; // 下标已在主循环处理；_ 这里不会到
      this.error(`不支持的转义字符 \\${c}`);
    }
    let name = this.readCmdName();
    // 形如 \atan2 / \log2：命令名后紧跟数字，且整体是已知函数
    if (/[0-9]/.test(this.peek() || '')) {
      const m = /^([0-9]+)/.exec(this.s.slice(this.i));
      if (m && FUNCTIONS[name + m[1]]) {
        this.i += m[0].length;
        name = name + m[1];
      }
    }
    if (SKIP_NAMES.has(name)) return '';
    // 取模：\mod / \bmod / \pmod / \% 都作为二元运算符
    if (name === 'mod' || name === 'bmod' || name === 'pmod') {
      // 函数形态 \mod(x, 3)：普通写法的 mod(x, 3) 是双参取模函数（PLAIN_FN_NAMES
      // 里就有 mod），LaTeX 通道此前一律当二元运算符 → 括号组成了无主的分组
      // → 报「缺少数值」。教材里 \mod(x, 3) 这种写法很常见，必须能用。
      const save = this.i;
      this.skipWs();
      if (this.peek() === '(') {
        const inner = this.readBalanced('(', ')');
        return `mod(${this.child(inner).parseExprRaw()})`;
      }
      this.i = save;
      this.requireModOperand(`\\${name}`, backPos);
      return '%';
    }
    if (name === 'lbrace') {
      // \lbrace … \rbrace：分组（同 \{ \}）
      const start = this.i;
      let depth = 0;
      while (!this.eof()) {
        if (this.s[this.i] === '\\') {
          const save = this.i;
          this.i++;
          const n2 = this.readCmdName();
          if (n2 === 'lbrace') depth++;
          else if (n2 === 'rbrace' && depth === 0) {
            // 此时 this.i 已越过整个 \rbrace
            const text = this.s.slice(start, save);
            if (hasTopLevelComma(text)) this.error(SET_LITERAL_MSG, backPos);
            return `(${this.child(text).parseExprRaw()})`;
          } else if (n2 === 'rbrace') depth--;
        } else this.i++;
      }
      this.error('缺少与 \\lbrace 配对的 \\rbrace', start);
    }
    if (name === 'left') return this.parseLeft();
    if (name === 'right') this.error('\\right 前缺少 \\left', backPos);
    if (/^(bigg?|Bigg?)l?r?m?$/.test(name)) return this.parseBigDelim();
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac' || name === 'nicefrac') {
      // TeX 约定：\frac 的两个实参各取一个 token（\frac12 = \frac{1}{2}）
      const a = this.parseGroupArg(true);
      const b = this.parseGroupArg(true);
      // 整体再包一层括号：分式作为除数时 (a)/(b) 会被左结合成 (x/a)/b
      return `((${a})/(${b}))`;
    }
    if (name === 'sqrt') {
      const opt = this.readOptionalBracket();
      const arg = this.parseGroupArg();
      // nthRoot 而非 ^(1/n)：后者奇次根 + 负底数走 Math.pow 得 NaN，\sqrt[3]{-8} 静默空白半条曲线
      if (opt != null) return `nthRoot(${arg}, (${this.child(opt).parseExprRaw()}))`;
      return `sqrt(${arg})`;
    }
    if (name === 'text' || name === 'mathrm' || name === 'mathbf' || name === 'mathbb' ||
        name === 'mathcal' || name === 'mathit' || name === 'textrm' || name === 'textbf' || name === 'emph') {
      const raw = this.readBracedRaw();
      if (raw == null) this.error(`\\${name} 缺少 {…}`);
      // \mathit{x} / \mathrm{d} 之类视为标识符（变量名）
      if (name === 'mathit' || name === 'mathrm') {
        // \_ 是「字面下划线」：ast2latex 把含下划线的标识符（x1_b2）整体
        // 包进 \mathit{x1\_b2}，这里还原成 x1_b2（math.js 里是一个符号）
        const t = raw.trim().replace(/\\_/g, '_');
        // 标识符的字母判定含 Unicode：参数名可以带非 ASCII 字母（如 ñ），
        // ast2latex 会把这类名字整体包进 \mathit{…}，这里必须认得出来
        // （否则「预览粘回」对这类参数名直接报错）
        if (!/^[\p{L}][\p{L}\p{N}_]*$/u.test(t)) {
          this.error(`\\${name}{${raw.trim()}} 仅支持单个标识符；文本请改用变量名或 \\operatorname{…}`, backPos);
        }
        return t;
      }
      // 纯文本没有可求值含义，明确报错而不是悄悄当成字母乘积
      this.error(`暂不支持 \\${name}（文本）——请用变量名，或用 \\operatorname{…} 表示函数`, backPos);
    }
    if (name === 'operatorname') {
      const raw = this.readBracedRaw();
      if (raw == null) this.error('\\operatorname 缺少 {…}');
      const t = raw.trim();
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(t)) this.error(`\\operatorname{${t}} 仅支持字母数字函数名`);
      // 不认识的函数名必须报错：否则它落进「未知符号→参数」通道，产出幽灵滑块 +
      // 一条 NaN 空白曲线（拼错的 \operatorname{...} 是最常见的入口）
      if (!isFunctionWord(t)) this.error(`\\operatorname{${t}}：不认识这个函数（sech、lcm、arsinh 等名单内的可用）`, backPos);
      // ln / lg 在 math.js 里不存在（\ln / \lg 命令与裸词都折成 log / log10，
      // 见 handleFuncWord 的同名分支），\operatorname{ln} / \operatorname{lg}
      // 必须做同一折算：否则产出字面 ln(...) / lg(...)，validateFunctions
      // 报「未知函数 ln(...)」——名单说可用、用起来报错，自相矛盾。
      this._opFn = true;
      return t === 'ln' ? 'log' : t === 'lg' ? 'log10' : t;
    }
    if (name === 'lfloor') { const inner = this.parseUntilClose('rfloor', '\\lfloor 缺少 \\rfloor'); return `floor(${inner})`; }
    if (name === 'lceil') { const inner = this.parseUntilClose('rceil', '\\lceil 缺少 \\rceil'); return `ceil(${inner})`; }
    // \lvert x \rvert / \lVert x \rVert / \vert x \vert：KaTeX 与 AMS 里的标准写法，
    // 此前一律报「未知的命令 \lvert」——同一件事换个写法就不认。
    // 标量范数与绝对值在实数域相等，一律折成 abs
    if (name === 'lvert') return this.parseVertAbs('lvert', '\\lvert 缺少配对的 \\rvert');
    if (name === 'rvert') this.error('\\rvert 前缺少配对的 \\lvert', backPos);
    if (name === 'lVert') return this.parseVertAbs('lVert', '\\lVert 缺少配对的 \\rVert');
    if (name === 'rVert') this.error('\\rVert 前缺少配对的 \\lVert', backPos);
    // \Vert x\Vert：\Vert 是 \lVert 的标准别名（KaTeX 也认），此前一律报
    // 「未知的命令 \Vert」——同一件事换个写法就不认。
    if (name === 'Vert') return this.parseVertAbs('Vert', '\\Vert 缺少配对的 \\Vert');
    // \vert … \vert：竖线定界符（等价于 |…|）
    if (name === 'vert') return this.parseVertAbs('vert', '\\vert 缺少配对的 \\vert');
    if (name === 'abs') { const arg = this.parseGroupArg(); return `abs(${arg})`; }
    if (name === 'leq' || name === 'le' || name === 'leqslant') return '<=';
    if (name === 'geq' || name === 'ge' || name === 'geqslant') return '>=';
    if (name === 'neq' || name === 'ne') return '!=';
    // 近似相等一族：\approx \simeq \approxeq \cong \equiv 都按「相等」处理。
    // 它们只出现在条件里（x \approx 0），而条件里本来只有真假可言，
    // 「≈」的模糊程度无从表达，按 == 处理是这类写法唯一说得通的读法。
    if (name === 'approx' || name === 'simeq' || name === 'approxeq'
      || name === 'cong' || name === 'equiv') return '==';
    // 标注类命令（\hat \bar \vec \overline…）：里面的表达式原样取出
    if (ACCENT_CMDS.has(name)) return this.parseAccentArg(name, backPos);
    // \overset{说明}{底}：要算的是底，说明只是标注（说明里常有 \text，不能解析）
    if (OVERSET_CMDS.has(name)) return this.parseOverset(name, backPos);
    // \deg(x)：函数形态（后缀形态 30\deg 由主循环处理）
    // math.js 15 没有 deg()/rad() 这两个函数（早期版本有，v11 起移除），
    // 所以直接展开成「×π/180」的乘法。
    if (name === 'deg' || name === 'degree') {
      this.skipWs();
      let arg;
      if (this.peek() === '(') {
        const inner = this.readBalanced('(', ')');
        arg = this.child(inner).parseExprRaw();
      } else {
        arg = this.parseTrailingArg();
      }
      return `(((${arg})) * pi / 180)`;
    }
    // 逻辑词：math.js 原生 and/or/not，且 ast2latex 预览正输出 \land/\lor/\neg，
    // 不接这三个等于「预览粘回必报错」
    if (name === 'land') return 'and';
    if (name === 'lor') return 'or';
    if (name === 'neg') return 'not';
    if (name === 'begin') {
      this.skipWs();
      if (this.peek() !== '{') this.error('\\begin 后需紧跟 {环境名}', backPos);
      const env = this.readBalanced('{', '}').trim();
      if (env !== 'cases') this.error(`暂不支持 ${env || '?'} 环境——本网页仅绘制可求值的表达式`, backPos);
      return this.parseCases();
    }
    if (NOT_SUPPORTED[name]) this.error(`暂不支持 ${NOT_SUPPORTED[name]}——本网页仅绘制可求值的表达式`, backPos);
    // \Gamma 有两个身份：紧跟括号时是 gamma 函数，否则是大写希腊字母 Γ（参数）。
    // 早先一律当函数，于是 \Gamma + x 被静默改写成 gamma(x)——语义变了却不报错，
    // 而 \Delta / \Omega / 普通写法的 Gamma 都是参数。现在按「有没有括号」分流。
    if (name === 'Gamma') {
      if (this.nextIsParenArg()) return this.parseFuncArg('gamma');
      this._symAtom = true;
      return 'Gamma';
    }
    if (SYMBOLS[name]) {
      this._symAtom = true;
      // θ / ϑ 的归属随坐标系而变（见 THETA_IS_T）
      if (name === 'theta') return this.thetaName('theta');
      if (name === 'vartheta') return this.thetaName('vartheta');
      return SYMBOLS[name];
    }
    if (name === 'cdot' || name === 'times' || name === 'ast' || name === 'star') return '*';
    if (name === 'div' || name === 'slash') return '/';
    // \ln_{2} 8 / \lg_{2} 100：命令形态的下标底数（与裸写 ln_2 / lg_2 及 \log_{2}
    // 同一手势）。parseCommand 的 ln/lg 分支此前直接 parseFuncArg，下标 "_" 落到
    // parseAtom 报「无法识别的字符 _」——同一手势裸写认、命令形态报误导错误。
    // 下标让位规则与 matchFuncWord 一致：log 家族后跟 _ 是底数，不是下标变量。
    if (name === 'ln') {
      if (this.peek() === '_') { this.i++; const base = this.parseLogBase(); const arg = this.parseTrailingArg(); return `log(${arg}, (${base}))`; }
      return this.parseFuncArg('log');
    }
    if (name === 'lg') {
      if (this.peek() === '_') { this.i++; const base = this.parseLogBase(); const arg = this.parseTrailingArg(); return `log(${arg}, (${base}))`; }
      return this.parseFuncArg('log10');
    }
    if (name === 'log') return this.parseLog();
    if (FUNCTIONS[name]) return this.parseFuncArg(FUNCTIONS[name]);
    // 未知命令：若是已知 math.js 函数名（如 atan2/sec）按函数处理，否则报错
    if (/^[a-z][a-z0-9]*$/.test(name) && globalThis.math && globalThis.math[name]) return this.parseFuncArg(name);
    this.error(`未知的命令 \\${name}`, backPos);
  }

  // \bigl( … \bigr)、\big( … \big) 等尺寸定界符：语义上与 (…) 分组相同
  parseBigDelim() {
    this.skipWs();
    const ld0 = this.parseDelimChar();
    // 花括号定界符归一成分组括号（\{1,2\} 的集合判据见 SET_LITERAL_MSG）
    const ld = ld0 === '{' ? '(' : ld0 === '}' ? ')' : ld0;
    const start = this.i;
    let depth = 0;                       // 内层分组（\big*l / \left）计数
    const isBig = (n) => /^(big|Big|bigg|Bigg)(l|r|m)?$/.test(n);
    while (this.i < this.s.length) {
      if (this.s[this.i] === '\\') {
        const save = this.i;
        this.i++;
        const n = this.readCmdName();
        if (n === 'left' || (isBig(n) && /l$/.test(n))) depth++;
        else if (n === 'right') { if (depth > 0) depth--; }
        else if (isBig(n)) {
          if (depth > 0) { depth--; continue; }
          // 命中配对的闭合 \big*（r/m/裸形）：中间内容作为分组解析
          const text = this.s.slice(start, save);
          this.skipWs();
          const rd0 = this.parseDelimChar();
          const rd = rd0 === '{' ? '(' : rd0 === '}' ? ')' : rd0;
          // \bigl\{1, 2\bigr\}：集合字面量（本网页画不出来）
          if (ld0 === '{' && hasTopLevelComma(text)) this.error(SET_LITERAL_MSG, save);
          if (ld === '|' && rd === '|') return `abs(${this.child(text).parseExprRaw()})`;
          if (ld === '⌊' && rd === '⌋') return `floor(${this.child(text).parseExprRaw()})`;
          if (ld === '⌈' && rd === '⌉') return `ceil(${this.child(text).parseExprRaw()})`;
          // 取整哨兵与普通定界符错配必须报错：静默按 (x) 分组等于给用户一条与他所写不同的曲线
          if ((ld !== '' && '⌊⌋⌈⌉'.includes(ld)) || (rd !== '' && '⌊⌋⌈⌉'.includes(rd))) {
            this.error('取整定界符必须成对（\\lfloor 配 \\rfloor、\\lceil 配 \\rceil）', save);
          }
          // \bigl. x \bigr| 与 \bigl| x \bigr.：|x| 的标准 TeX 写法
          if ((ld === '' && rd === '|') || (ld === '|' && rd === '')) {
            return `abs(${this.child(text).parseExprRaw()})`;
          }
          // 其余错配必须报错（\bigl( x \bigr| 此前被静默当成 (x)，竖线整个丢掉）
          if ((ld === '|') !== (rd === '|')) {
            this.error(`定界符不成对：\\bigl${delimLabel(ld)} 与 \\bigr${delimLabel(rd)} 不匹配`, save);
          }
          // 分组定界符也要配对（与 \left…\right 同一把尺）：
          // 括号配括号、方括号配方括号、花括号配花括号。
          // \bigl( x \bigr] 此前被静默当成 (x) —— 多出来的 ] 被整段丢掉，
          // 用户拿到的是一条与他所写不同的曲线，且全程零提示。
          if (GROUP_DELIMS.has(ld0) && GROUP_DELIMS.has(rd0) && GROUP_PAIR[ld0] !== rd0) {
            this.error(`定界符不成对：\\bigl${delimLabel(ld0)} 与 \\bigr${delimLabel(rd0)} 不匹配`
              + '（括号配括号、方括号配方括号、花括号配花括号）', save);
          }
          return `(${this.child(text).parseExprRaw()})`;
        }
      } else this.i++;
    }
    this.error('\\big 系列缺少配对的闭合定界符（如 \\bigr）', start);
  }

  // \begin{cases} v₁ & \text{若 } c₁ \\ v₂ & \text{否则} \end{cases} → 嵌套三元（右结合）。
  // ast2latex 对条件式的预览正是这个形态，接受回灌才闭合「预览文本可粘回输入框」原则；
  // 「若/如果/if/when」「否则/不然/else/otherwise」之外的条件形态明确报错，不静默错图。
  parseCases() {
    const start = this.i;
    let endIdx = -1;
    // 计深找闭合：嵌套 cases（ast2latex 对嵌套三元的预览形态）的内层 \end 不能截断
    // 外层 body；命令名需有边界（\endgroup 以 \end 开头，不是环境闭合）。
    // start 已位于外层 \begin{cases} 之后（parseCommand 消费过头），故 env 从 1 起。
    {
      let env = 1;
      for (let k = start; k < this.s.length; k++) {
        if (this.s[k] !== '\\') continue;
        if (this.s.startsWith('\\end', k) && !/[a-zA-Z]/.test(this.s[k + 4] || '')) {
          env--;
          if (env === 0) { endIdx = k; break; }
          k += 3;
          continue;
        }
        const m = /^[a-zA-Z]*/.exec(this.s.slice(k + 1));
        if (m[0] === 'begin') env++;
        if (m) k += m[0].length;
      }
    }
    if (endIdx < 0) this.error('cases 环境缺少 \\end{cases}', start);
    this.i = endIdx + 4;
    this.skipWs();
    if (this.peek() === '{') {
      // 配平只数 \begin/\end 的个数：\begin{cases}…\end{bmatrix} 会被当成本环境的
      // 闭合、把 bmatrix 的内容按 cases 语义画出来——环境名必须核对
      const endName = this.readBalanced('{', '}').trim();
      if (endName && endName !== 'cases') this.error(`cases 环境的闭合应为 \\end{cases}，实际是 \\end{${endName}}`, start);
    }
    const body = this.s.slice(start, endIdx);
    // 按花括号深度 0 的 \\ 拆行（\\ \sqrt 相邻时第二个 \ 是下一行命令的开头，不误切）
    const cuts = [];
    {
      let d = 0; let ed = 0;
      for (let k = 0; k < body.length; k++) {
        const ch = body[k];
        if (ch === '\\') {
          if (body[k + 1] === '\\') { if (d === 0 && ed === 0) cuts.push(k); k++; continue; }
          const m = /^[a-zA-Z]*/.exec(body.slice(k + 1));
          if (m[0] === 'begin') ed++; else if (m[0] === 'end' && ed > 0) ed--; // 内层 \ 属内层行分隔
          if (m) k += m[0].length;
          continue;
        }
        if (ch === '{') d++; else if (ch === '}') d--;
      }
    }
    const bounds = [0, ...cuts, body.length];
    const rows = [];
    for (let r = 0; r < bounds.length - 1; r++) {
      const seg = body.slice(bounds[r] + (r > 0 ? 2 : 0), bounds[r + 1]);
      if (!seg.trim()) continue;
      let d = 0, amp = -1, ed = 0;
      for (let k = 0; k < seg.length; k++) {
        const ch = seg[k];
        if (ch === '\\') {
          const m = /^[a-zA-Z]*/.exec(seg.slice(k + 1));
          if (m[0] === 'begin') ed++; else if (m[0] === 'end' && ed > 0) ed--; // 内层 & 不拆外层列
          if (m) k += m[0].length;
          continue;
        }
        if (ch === '{') d++; else if (ch === '}') d--;
        else if (ch === '&' && d === 0 && ed === 0) { amp = k; break; }
      }
      if (amp < 0) {
        // 末行可省略 & 条件：视之为「否则」
        if (r === bounds.length - 2) { rows.push([seg, '']); continue; }
        this.error('cases 每行需写作「值 & 条件」', start);
      }
      rows.push([seg.slice(0, amp), seg.slice(amp + 1)]);
    }
    if (!rows.length) this.error('cases 环境为空', start);
    const MARK = /^\s*\\text\s*\{\s*([^}]*)\s*\}/;
    const arms = [];
    for (let r = 0; r < rows.length; r++) {
      const [vs, cs] = rows[r];
      const last = r === rows.length - 1;
      const m = MARK.exec(cs);
      let kind = null, condText = '';
      if (m) {
        const t0 = m[1].trim();
        if (/^(若|如果|当|if|when)/i.test(t0)) { kind = 'if'; condText = cs.slice(m[0].length); }
        else if (/^(否则|不然|else|otherwise)/i.test(t0)) {
          kind = 'else';
          // 「否则」是终结标记：后面还挂内容说明该行没写完，静默吞掉=错图
          if (cs.slice(m[0].length).trim()) this.error('cases「否则」之后不应再有内容', start);
        }
        else this.error(`cases 条件仅支持「若/if …」或「否则/otherwise」，实际 “${t0}”`, start);
      } else if (cs.trim()) { kind = 'if'; condText = cs; }
      else if (last) kind = 'else';
      else this.error('cases 行缺少条件（& 后为空）', start);
      if (kind === 'else' && !last) this.error('cases 的「否则」只能位于最后一行', start);
      arms.push({ val: this.child(vs).parseExprRaw(), cond: kind === 'if' ? this.child(condText, { eqEq: true }).parseExprRaw() : null });
    }
    // 单行带「若」条件：产物只会剩值本身，条件无处安放——静默丢弃=画另一条曲线
    if (arms.length === 1 && arms[0].cond) this.error('cases 只有一行时「若 …」条件无意义：请补一行「否则」支，或直接写三元式', start);
    // 末行条件会被当默认支静默丢弃：不满足任何条件的 x 落进末支 = 画错曲线
    // （旧版 `1 若 x>0 \\ 2 若 x>100` 里 x=-5 返回 2）
    if (arms[arms.length - 1].cond !== null) this.error('cases 最后一行不能带「若」条件——它被当作其余情况的默认值：请去掉它的条件，或补一行「否则」', start);
    // 组装嵌套三元。括号策略（§140 幂等）：三个操作数都是「顶层已有 ? / :
    // 才补括号」。补括号是防御性的（操作数整个是三元式时，裸拼靠 math.js 的
    // 右结合语义虽然不变形，但 AST 里多出 ParenthesisNode，ast2latex 会渲染成
    // \left(...\right) 壳，预览粘回就层层套娃）；顶层没有 ? / : 时裸拼安全——
    // ?: 的优先级低于全部常规运算符（比较/逻辑/幂/一元负号实测均不越级），
    // 「顶层裸 : 无 ?」只可能来自 RangeNode 写法 2:3，而 RangeNode 在 expr.js
    // 被明确拒绝，进不了 cases。裸拼后的 converted 与 plain 通道同构
    // （plain 用户手写嵌套三元本来就不带这些括号），两条通道 AST 一致，
    // 预览可逐字粘回。
    const paren = (t) => (hasTopLevelTernary(t) ? `(${t})` : t);
    let out = arms[arms.length - 1].val;
    for (let r = arms.length - 2; r >= 0; r--) {
      out = `${paren(arms[r].cond)} ? ${paren(arms[r].val)} : ${paren(out)}`;
    }
    return `(${out})`;
  }

  parseDelimChar() {
    if (this.peek() === '\\') {
      const save = this.i;
      this.i++;
      // 单字符定界符：\{ \} \| \. （\left\{x\right\} 是标准 TeX 写法）
      // 花括号定界符返回 '{' / '}' 标记（不再冒充 '(' / ')'）：
      // 只有知道用户写的是花括号，才能识别出集合字面量 \{1,2\} 并给出明确提示
      const esc = this.peek();
      if (esc === '{') { this.i++; return '{'; }
      if (esc === '}') { this.i++; return '}'; }
      if (esc === '|') { this.i++; return '|'; }
      if (esc === '.') { this.i++; return ''; }
      const n = this.readCmdName();
      if (n === 'lbrace') return '{';
      if (n === 'rbrace') return '}';
      if (n === 'langle') return '(';
      if (n === 'rangle') return ')';
      if (n === 'vert' || n === 'mid') return '|';
      if (n === 'lfloor') return '⌊';
      if (n === 'rfloor') return '⌋';
      if (n === 'lceil') return '⌈';
      if (n === 'rceil') return '⌉';
      this.i = save;
      this.error(`定界符 \\${n || esc} 暂不支持`);
    }
    const c = this.peek();
    if (c === undefined || !'()[]|.{}'.includes(c)) this.error(`定界符位置应为 ( ) [ ] | . \\{ \\} 之一，实际是 “${c ?? '结尾'}”`);
    this.i++;
    if (c === '.') return '';
    if (c === '{') return '{'; // 宽容处理直接写的 { }（集合字面量要能识别，见 SET_LITERAL_MSG）
    if (c === '}') return '}';
    return c; // ( ) [ ] | 原样
  }

  // \left X ... \right Y
  parseLeft() {
    this.skipWs();
    const ld = this.parseDelimChar();
    const content = this.readUntilRight(ld);
    if (ld === '|' && content.delim === '|') {
      return `abs(${this.child(content.text).parseExprRaw()})`;
    }
    // \left\lfloor … \right\rfloor：标准 TeX 写法，也正是 ast2latex floor/ceil 预览的输出形态
    if (ld === '⌊' && content.delim === '⌋') {
      return `floor(${this.child(content.text).parseExprRaw()})`;
    }
    if (ld === '⌈' && content.delim === '⌉') {
      return `ceil(${this.child(content.text).parseExprRaw()})`;
    }
    // includes('') 恒真：\left. / \right.（TeX 的隐形定界符）会被误判成取整错配
    if ((ld !== '' && '⌊⌋⌈⌉'.includes(ld)) || (content.delim !== '' && '⌊⌋⌈⌉'.includes(content.delim))) {
      this.error('取整定界符必须成对（\\left\\lfloor 须配 \\right\\rfloor、\\left\\lceil 须配 \\right\\rceil）');
    }
    // \left. x \right| 与 \left| x \right.：|x| 的标准 TeX 写法（隐形定界符 + 竖线）
    if ((ld === '' && content.delim === '|') || (ld === '|' && content.delim === '')) {
      return `abs(${this.child(content.text).parseExprRaw()})`;
    }
    // 竖线与分组定界符错配必须报错：\left( x \right| 此前被静默当成 (x)——
    // 竖线整个丢掉（符号、绝对值全变了），用户看到的却是一条“正常”的曲线。
    // （隐形定界符与分组定界符可以错配：\left. x \right) 是合法 TeX 写法）
    if ((ld === '|') !== (content.delim === '|')) {
      this.error(`定界符不成对：\\left${delimLabel(ld)} 与 \\right${delimLabel(content.delim)} 不匹配`
        + '（分组用 ( )、[ ]、{ }，绝对值用 | |）');
    }
    // 花括号定界符：\{1, 2\} 是集合字面量（画不出来），\{x\} 只是分组
    if (ld === '{' || content.delim === '}') {
      if (ld !== '{' || content.delim !== '}') {
        this.error(`定界符不成对：\\left${delimLabel(ld)} 与 \\right${delimLabel(content.delim)} 不匹配`
          + '（花括号必须成对：\\left\\{ … \\right\\}）');
      }
      if (hasTopLevelComma(content.text)) this.error(SET_LITERAL_MSG);
    }
    // 其余分组定界符也必须同类配对：\left( x \right] 在 TeX 里是错配错误，
    // 此前被静默当成 (x) —— 用户写错了却看到一条「正常」的曲线。
    // （隐形定界符 \left. / \right. 与任何定界符都能配，不在此列）
    if (GROUP_DELIMS.has(ld) && GROUP_DELIMS.has(content.delim)
      && GROUP_PAIR[ld] !== content.delim) {
      this.error(`定界符不成对：\\left${delimLabel(ld)} 与 \\right${delimLabel(content.delim)} 不匹配`
        + '（括号配括号、方括号配方括号、花括号配花括号）');
    }
    // 组里的顶层逗号 = 集合/列表字面量（(1, 2) / [0, 1] 这类）：
    // 此前原样交给 math.js，报出来的是看不懂的「缺少 “)”」。
    if (hasTopLevelComma(content.text)) this.error(SET_LITERAL_MSG);
    return `(${this.child(content.text).parseExprRaw()})`;
  }

  readUntilRight() {
    let depth = 0;
    const start = this.i;
    while (this.i < this.s.length) {
      if (this.s[this.i] === '\\') {
        const save = this.i;
        this.i++;
        const name = this.readCmdName();
        if (name === 'left') depth++;
        else if (name === 'right') {
          if (depth === 0) {
            const text = this.s.slice(start, save);
            this.skipWs();
            const rd = this.parseDelimChar();
            return { text, delim: rd };
          }
          depth--;
        }
      } else this.i++;
    }
    this.error('\\left 缺少配对的 \\right', start);
  }

  // 在原始串上找 \name 并返回其间内容（供 \lfloor … \rfloor）。
  // 深度计三样：\left/\right（分组嵌套）、同名开命令（\lfloor \lfloor x \rfloor
  // \rfloor 的内层不吃掉外层的闭合——先行的 \rfloor 让外层提前收摊，剩下的
  // \rfloor 成孤儿，报出「缺少 \rfloor」这种两个都在的自相矛盾）。
  parseUntilClose(cmdName, errMsg) {
    const start = this.i;
    let depth = 0;
    const open = OPEN_OF[cmdName];
    while (this.i < this.s.length) {
      if (this.s[this.i] === '\\') {
        const save = this.i;
        this.i++;
        const name = this.readCmdName();
        if (name === 'left') depth++;
        else if (name === 'right') depth = Math.max(0, depth - 1);
        else if (open && name === open) depth++;
        else if (name === cmdName) {
          if (depth > 0) depth--;
          else {
            const content = this.s.slice(start, save);
            return this.child(content).parseExprRaw();
          }
        }
      } else this.i++;
    }
    this.error(errMsg, start);
  }

  // |x| 的各种 TeX 写法：\|x\|、\vert x \vert、\lvert x \rvert、\lVert x \rVert。
  // 竖线必须成对：不配对时早先落进 math.js 变成「| * x * |」，报「缺少数值」，
  // 用户看不出是自己的竖线少了一个。
  // \lvert/\lVert 的同名嵌套要计深（\lvert \lvert x\rvert \rvert 的内层
  // \rvert 不能提前收掉外层）；\vert 与 \| 首吃（token 二义，见 parseBarAbs）。
  parseVertAbs(mode, errMsg) {
    const start = this.i;
    // 闭合命令：\lvert 配 \rvert、\lVert 配 \rVert、\vert 配 \vert；
    // 'esc'（\|）配的是另一个 \|
    const CLOSE = { lvert: 'rvert', lVert: 'rVert', vert: 'vert', Vert: 'Vert' };
    const closes = CLOSE[mode] || null;
    // \lvert/\lVert 走开闭不同的 token：可以计同名嵌套
    const open = closes && OPEN_OF[closes];
    let depth = 0;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === '\\') {
        const save = this.i;
        this.i++;
        if (closes === null) {
          // \| 的配对：另一个 \|
          if (this.s[this.i] === '|') {
            this.i++;
            const inner = this.s.slice(start, save);
            return `abs(${this.child(inner).parseExprRaw()})`;
          }
          this.readCmdName();
          continue;
        }
        const name = this.readCmdName();
        if (open && name === open) depth++;
        else if (name === closes) {
          if (open && depth > 0) { depth--; continue; }
          const inner = this.s.slice(start, save);
          return `abs(${this.child(inner).parseExprRaw()})`;
        }
        continue;
      }
      this.i++;
    }
    this.error(errMsg, start);
  }

  // \sin 等：支持 \sin^2 x、\sin(x+1)、\sin x、\sin 2x；\sin^{-1} 视为反正弦
  parseFuncArg(jsName) {
    let power = null;
    const save = this.i;
    this.skipWs();
    if (this.peek() === '^') {
      this.i++;
      power = this.parsePowerTarget();
      // 指数连写：\sin^2^3 x = (sin x)^(2^3)（右结合）。
      // 普通写法一直支持（sin^2^3 x），LaTeX 通道此前直接报「无法识别的字符 ^」——
      // 同一个公式在两个通道一个能画一个报错，语义不一致。
      // 写法上也比 TeX 宽松：TeX 里 \sin^2^3 x 是「双重上标」错误，
      // 这里按数学惯例右结合处理（花括号写法 \sin^{2^3} x 同样支持）。
      for (;;) {
        const s2 = this.i;
        this.skipWs();
        if (this.peek() !== '^') { this.i = s2; break; }
        this.i++;
        power = nestPow(power, this.parsePowerTarget());
      }
    } else this.i = save;
    if (power != null) {
      const p2 = power.replace(/[()\s]/g, '');
      if (p2 === '-1' && INVERSE_OF[jsName]) { jsName = INVERSE_OF[jsName]; power = null; }
    }
    if (NEEDS_PARENS.has(jsName)) {
      const s0 = this.i; this.skipWs();
      const nx = this.peek(); this.i = s0;
      if (nx !== '(' && nx !== '\\') this.error(`「${jsName}」请用括号写全参数（裸写会把后随内容乘上去），如 ${PARENS_EX[jsName]}`);
    }
    const arg = this.parseTrailingArg();
    // 函数实参后面的度数后缀：\sin 30\deg = sin(30°)。
    // 换算的对象必须是**实参**，不是整个函数值：按「后缀跟在函数调用后面」
    // 处理会得到 sin(30)·π/180 ≈ -0.017（正确值 0.5，差 30 倍），而且不报错。
    const deg = this.tryConsumeDegSuffix();
    let call = `${jsName}(${deg ? `(((${arg}) * pi / 180))` : arg})`;
    if (power != null) call = `(${call})^(${power})`;
    return call;
  }

  // 「度」后缀命令的长度（\deg = 4，\degree = 6）：位置不在就返回 0。
  // \degree 是 \deg 的别名（用户常写）；函数形态（\deg(30)、\degree(30)）返回 0，
  // 交给 parseCommand 展开。
  degCmdLen(at) {
    if (this.s.startsWith('\\deg', at)
      && !/[a-zA-Z]/.test(this.s[at + 4] || '') && this.s[at + 4] !== '(') return 4;
    if (this.s.startsWith('\\degree', at)
      && !/[a-zA-Z]/.test(this.s[at + 7] || '') && this.s[at + 7] !== '(') return 7;
    return 0;
  }


  // 吃掉紧跟在当前位置的「度」后缀（\deg / \degree / °），成功返回 true。
  // 不动位置返回 false。位置不对就返回 false，交给上层的报错文案。
  tryConsumeDegSuffix() {
    const save = this.i;
    this.skipWs();
    const dl = this.degCmdLen(this.i);
    if (dl) { this.i += dl; return true; }
    if (this.peek() === '°') { this.i += 1; return true; }
    this.i = save;
    return false;
  }

  // 当前位置之后是否是「带括号的实参」：( 或 \left( —— \Gamma 的函数/参数分流要用
  // 只看不改：判断完把游标拨回去（parseDelimChar 可能抛错，吞掉当作「不是括号」）
  nextIsParenArg() {
    const save = this.i;
    this.skipWs();
    let ok = false;
    if (this.peek() === '(') ok = true;
    else if (this.peek() === '\\' && this.s.startsWith('\\left', this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || '')) {
      this.i += 5;
      try { ok = this.parseDelimChar() === '('; } catch { ok = false; }
    }
    this.i = save;
    return ok;
  }

  // 根号的作用域跟着系数规则走（README：「根号的作用域跟着系数规则走」）：
  //   sqrt 2x = √2·x（不是 √(2x)）——与普通写法的 √2x、命令式的 \sqrt{2}x 同一语义。
  // 以前裸写的 sqrt 走的是「函数 + 数字系数」的规则（parseTrailingArg）→ √(2x)，
  // 于是同一条式子换个写法就换一个值：√2x 是 √2·x，sqrt 2x 却是 √(2x)。
  // 实参取「一项」：一个数，或一个名字（整串字母是一个名字，不是 x·y）。
  parseRadicalArg() {
    this.skipWs();
    const c = this.peek();
    if (c === undefined) this.error('函数缺少参数');
    if (c === '(') {
      const inner = this.readBalanced('(', ')');
      return this.child(inner).parseExprRaw();
    }
    if (/[0-9.]/.test(c)) {
      return this.scanNumber();
    }
    if (/[a-zA-Z]/.test(c)) {
      let j = this.i, word = '';
      while (j < this.s.length && /[a-zA-Z]/.test(this.s[j])) { word += this.s[j]; j++; }
      this.i = j;
      this._symAtom = true;
      if (word === 'theta') return this.thetaName('theta');
      if (word === 'vartheta') return this.thetaName('vartheta');
      let name = word;
      if (this.peek() === '_') { this.i++; const sub = this.parseSubscript(); name = `${word}_${sub}`; }
      return name;
    }
    // 一元号等：交给通用规则（sqrt -x → √(-x)）
    return this.parseTrailingArg();
  }

  parseTrailingArg() {
    this.skipWs();
    const c = this.peek();
    if (c === undefined) this.error('函数缺少参数');
    // 一元号打头的裸尾参：\sin -x = sin(-x)。普通写法 sin -x 早已支持，TeX 通道不该反过来丢功能
    if (c === '-' || c === '+') {
      this.i++;
      const inner = this.parseTrailingArg();
      return c === '-' ? `-(${inner})` : inner;
    }
    if (c === '(') {
      const inner = this.readBalanced('(', ')');
      return this.child(inner).parseExprRaw();
    }
    // 函数后跟 \left( … \right)：直接取组内文作参数表。多参函数的预览形态
    // （\max\\left(x,\\, 2\\right)）与纯 TeX 用户的自然写法都长这样；不走这条
    // 分支时组被当成普通原子、顶层逗号嵌进括号，math.js 拒收却报误导的「缺少 )」
    if (c === '\\' && this.s.startsWith('\\left', this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || '')) {
      const save = this.i;
      this.i += 5;
      const ld = this.parseDelimChar();
      if (ld === '(') {
        const content = this.readUntilRight(ld);
        return this.child(content.text).parseExprRaw();
      }
      this.i = save;
    }
    const start = this.i;
    let atom = this.parseAtom();
    // 下标：\sin x_1 → sin(x_1)（先于系数判断：带下标的是变量不是系数）
    if (/^[A-Za-z]$/.test(atom) && this.peek() === '_') {
      this.i++;
      const sub = this.parseSubscript();
      atom = `${atom}_${sub}`;
    }
    // TeX 约定：\sin 2x = sin(2x)（数字后紧跟字母属于同一项）
    // 同样地 \sin \omega x = sin(\omega x)（系数是符号时也一样）
    // 注意 parseCommand / matchFuncWord 返回的是转换后的文本（不带反斜杠），
    // 所以「是不是命令/常量词」要看原子在源串里的起点（start 处是不是反斜杠，或是不是多字母）。
    let coeff = null;
    const fromCmd = this.s[start] === '\\';
    const isNumAtom = (s) => /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s);
    const isVarAtom = (s) => /^[A-Za-z][A-Za-z0-9_]*$/.test(s);
    // 名字型原子：命令符号（\omega）或裸写的多字母词（pi）——都是「名字」，可当系数
    const isNameAtom = (s) => s.length > 1 && isVarAtom(s);
    // 尝试吸收下一个原子作为系数后的变量；吸收失败要回退位置
    const absorbNext = (allowCmd) => {
      const save = this.i;
      this.skipWs();
      const ch = this.peek();
      if (ch === undefined) { this.i = save; return; }
      // 运算符命令不能被当成「系数后面的变量」吸收：
      // \sin 2 \cdot x 里 \cdot 是乘号，被吸收后变成 sin(2·(*)) 之类，
      // 结果是「缺少数值」这种看不懂的报错（此前还会把 \cdot 当成变量）。
      if (ch === '\\' && OPERATOR_CMDS.test(this.s.slice(this.i + 1, this.i + 12))) {
        this.i = save; return;
      }
      // \deg 是「度」的单位后缀，不是变量：\sin 30\deg 里它必须跟在**实参**
      // 后面，而不是被当成「系数后面的变量」吸收（吸收进去会走
      // \deg 的函数形态 → 报「函数缺少参数」，指不到真实原因）。
      if (ch === '\\' && /^deg(?![a-zA-Z])/.test(this.s.slice(this.i + 1, this.i + 4))) {
        this.i = save; return;
      }
      // 数字系数后面允许跟命令（\sin 2\omega）；符号系数后面只跟普通标识符
      // （\sin \omega \cos x 里的 \cos 是另一个函数，不能并进来）
      const okNext = allowCmd ? /[a-zA-Z\\]/ : /[a-zA-Z]/;
      if (!okNext.test(ch)) { this.i = save; return; }
      const s2 = this.i;
      const id = this.parseAtom();
      const idFromCmd = this.s[s2] === '\\';
      // 只吸收「纯标识符」：函数命令（\cos → cos(x)）或分组（(…)）会带回括号，不能当变量
      if ((isVarAtom(id) && !id.includes('(')) || (allowCmd && idFromCmd && !id.includes('('))) {
        coeff = atom; atom = id; return;
      }
      this.i = save;
    };
    if (isNumAtom(atom)) {
      absorbNext(true);       // 数字系数：吸收一个变量或命令符号
    } else if (isNameAtom(atom) || fromCmd) {
      absorbNext(false);      // 名字型系数：吸收一个变量（\sin \omega x → sin(ωx)）
    } else if (isVarAtom(atom) && !fromCmd) {
      // 单字母变量：只有当它不是自变量、而下一个字母是自变量时，它才是系数
      // （\sin ax → sin(a·x)；\sin x y 里 x 是自变量 → sin(x)·y）
      if (!this.indep.has(atom)) {
        const save = this.i;
        this.skipWs();
        if (/[a-zA-Z]/.test(this.peek() || '')) {
          const id = this.parseAtom();
          if (isVarAtom(id) && this.indep.has(id)) { coeff = atom; atom = id; }
          else this.i = save;
        } else this.i = save;
      }
    }
    // 吸收系数后，吸收来的变量自身也可能带下标：\sin 2x_1 → sin(2·x₁)
    // （上面的下标检查只覆盖了「原始原子就是变量」的情况，系数吸收会换掉 atom）
    if (coeff != null && /^[A-Za-z]$/.test(atom) && this.peek() === '_') {
      this.i++;
      const sub = this.parseSubscript();
      atom = `${atom}_${sub}`;
    }
    // TeX 约定：\sin x^2 = sin(x^2)、\sin 2x^2 = sin(2x^2)（上标属于这一项）
    this.skipWs();
    if (this.peek() === '^') {
      this.i++;
      const exp = this.parsePowerTarget();
      atom = powerOn(atom, exp);
    }
    if (coeff != null) atom = `(${coeff})*(${atom})`;
    return atom;
  }

  // \log_{b} x → log(x, b)；\log 2 x → log(x, 2)（数字底数，与普通写法一致）；\log x → log10(x)
  parseLog() {
    let base = null;
    const save = this.i;
    this.skipWs();
    if (this.peek() === '_') { this.i++; base = this.parseLogBase(); }
    else if (/[0-9]/.test(this.peek() || '')) {
      // 数字后面还有参数（标识符 / 数字 / 定界符 / 命令）才是底数；
      // 否则数字本身就是参数：\log 2 = log10(2)
      const nPos = this.i;
      const n = this.scanNumber();
      this.skipWs();
      const ch = this.peek();
      // 运算符命令（\bmod、\cdot…）不是「参数」：\log 2 \bmod 3 里 2 是 \log 的
      // 参数而不是底数——当成底数会解析成 log(%, 2) 这种垃圾，预览粘回直接报错
      const isOpCmd = ch === '\\' && OPERATOR_CMDS.test(this.s.slice(this.i + 1, this.i + 12));
      // 数字真数也算「参数」：\log 2 8 是 log₂8（TeX 惯例），此前因为
      // 字符类里没有数字，8 被当成乘数读成 log10(2)·8 —— 同一条式子
      // 普通写法（log 2 8 → log(8, 2)）与 LaTeX 写法给出不同的值。
      if (ch !== undefined && !isOpCmd && /[a-zA-Z0-9({[\\]/.test(ch)) base = n;
      else this.i = nPos;
    }
    else this.i = save;
    const arg = this.parseTrailingArg();
    if (base != null) return `log(${arg}, (${base}))`;
    // \log(x, 2)：双参 log（以 2 为底）。普通写法早就支持 log(x, 2)（= log₂x），
    // LaTeX 通道此前把 (x, 2) 整体塞给单参 log10 → 报「log10 需要 1 个参数
    // （实得 2 个）」——用户明明写了两个参数，提示却说只有一个，指向的原因
    // 完全不是那回事（同一数学表达式在两条通道能力还不一样）。
    const ci = topLevelCommaIndex(arg);
    if (ci > 0) return `log(${arg.slice(0, ci)}, (${arg.slice(ci + 1)}))`;
    return `log10(${arg})`;
  }

  // \log_b x 的底数 b：底数是「一个参数名」，不是 TeX 的单 token。
  // TeX 里 \log_theta 的底数只取到 t（后面的 heta 跑出对数之外），
  // 于是 \log_theta 8 被读成 log(heta, t)·8 —— 8 掉出对数、真值全错，
  // 还凭空多出 heta / t 两根幽灵滑块。
  // 普通写法（plain 通道）早就把 log_theta 8 读成 log(8, theta)，两条通道必须一致。
  parseLogBase() {
    this.skipWs();
    const c = this.peek();
    if (c === '{') return this.parsePowerTarget();     // {…} 组：内容整体当底数
    if (/[A-Za-z]/.test(c || '')) {
      let raw = '';
      while (!this.eof() && /[A-Za-z0-9_]/.test(this.peek())) raw += this.s[this.i++];
      return raw;
    }
    return this.parsePowerTarget();
  }

  // 下标内容：仅允许字母/数字（如 a_{max}、x_1、v_{x}）
  parseSubscript() {
    this.skipWs();
    let raw;
    const c = this.peek();
    if (c === '{') {
      raw = this.readBalanced('{', '}');
    } else if (/[0-9A-Za-z]/.test(c || '')) {
      raw = '';
      while (!this.eof() && /[0-9A-Za-z]/.test(this.peek())) raw += this.s[this.i++];
      // 下标紧挨小数点：旧行为把 "1.5" 收进下标名，再由 math.js 重切成 x_1·0.5——静默换义
      if (this.peek() === '.') this.error('下标不支持小数点（x_1.5 实际会被读成 x_1·0.5，要这语义请显式写 (x_1)*0.5）');
    } else if (c === '\\') {
      raw = null; // 命令下标：先转换再看是否退化为首母数字
      const tok = this.parseCommand();
      if (!/^[A-Za-z0-9_]+$/.test(tok)) this.error(`下标 “${tok}” 过于复杂，仅支持字母/数字`);
      return tok;
    } else this.error('下标 _ 后缺少内容');
    // 下标里允许下划线：参数名本身就是「字母/数字/下划线」组成的标识符，
    // 普通写法 a_b_c 是一个整体符号，预览也正是回显成 a_{b_c}。
    // 此前下标只收字母数字 → 预览粘回必然报「下标过于复杂」，
    // README 承诺的「预览可原样粘回」对含两个以上下划线的参数名直接失效。
    if (!/^[A-Za-z0-9_]+$/.test(raw)) this.error(`下标 “${raw}” 过于复杂，仅支持字母/数字/下划线`);
    return raw;
  }

  // ^ / _ 的目标
  parsePowerTarget() {
    this.skipWs();
    const c = this.peek();
    if (c === undefined) this.error('缺少上标/下标内容');
    if (c === '{') {
      const inner = this.readBalanced('{', '}');
      return this.child(inner).parseExprRaw();
    }
    // x^(a+b)：TeX 里 ^ 的参数是「下一个数学原子」，括号不是原子，
    // 于是整个 (a+b) 这一组就是参数 —— 与 TeX 语义一致。
    // 少了这一条，「普通写法」的指数（e^(-0.2x)）一旦碰上 LaTeX 片段就整条报错
    // （整条公式只要有一个反斜杠就走 LaTeX 通道，而 e^(-0.2x) 在这里是
    // 「上标内容无法识别 "("」—— 用户刚敲好的公式被一个符号键盘的键弄坏）。
    if (c === '(') {
      const inner = this.readBalanced('(', ')');
      return this.child(inner).parseExprRaw();
    }
    if (c === '\\') return this.parseCommand();
    if (/[0-9.]/.test(c)) {
      return this.scanNumber();
    }
    if (/[a-zA-Z]/.test(c)) { this.i++; return c; }
    if (c === '-') { this.i++; const n = this.parsePowerTarget(); return `-(${n})`; }
    this.error(`上标/下标内容无法识别 “${c}”`);
  }

  // 标注类命令的参数：\hat{x}、\bar y、\vec\theta
  // 与 \frac 的参数不同：标注只是排版装饰，参数本身就是一个表达式，
  // 原样取出即可（\hat{x} → x），不做任何数值变换。
  parseAccentArg(name, backPos) {
    this.skipWs();
    const c = this.peek();
    if (c === undefined) this.error(`\\${name} 缺少参数（如 \\${name}{x}）`, backPos);
    if (c === '{') {
      const inner = this.readBalanced('{', '}');
      return this.child(inner).parseExprRaw();
    }
    if (c === '\\') return this.parseCommand();   // \hat\theta
    if (/[0-9.]/.test(c)) {
      return this.scanNumber();
    }
    if (/[a-zA-Z]/.test(c)) { this.i++; return c; }
    this.error(`\\${name} 的参数请写成 {…}（如 \\${name}{x}）`, backPos);
  }

  // \overset{说明}{底}：要算的是「底」，说明只是标注
  // 说明里常写 \text{…}（不能解析），所以只读不解析，直接丢掉。
  parseOverset(name, backPos) {
    this.skipWs();
    if (this.peek() !== '{') this.error(`\\${name} 需要写成 \\${name}{说明}{底}`, backPos);
    this.readBalanced('{', '}');           // 说明：丢掉
    return this.parseGroupArg();           // 底：要算的那个
  }

  // {…} 或单原子作为命令参数（\frac12、\sqrt2）
  // oneToken = true 时按 TeX 的「单 token」规则只取一个字符（\frac12 → 1/2）
  parseGroupArg(oneToken = false) {
    this.skipWs();
    const c = this.peek();
    if (c === '{') {
      const inner = this.readBalanced('{', '}');
      return this.child(inner).parseExprRaw();
    }
    if (c === undefined) this.error('命令缺少参数');
    if (c === '\\') return this.parseCommand();
    if (/[0-9.]/.test(c)) {
      if (oneToken) { this.i++; return c; }
      return this.scanNumber();
    }
    if (/[a-zA-Z]/.test(c)) { this.i++; return c; }
    if (c === '(') {
      const inner = this.readBalanced('(', ')');
      return this.child(inner).parseExprRaw();
    }
    this.error(`命令参数无法识别 “${c}”`);
  }

  // [ … ] 可选参数（\sqrt[3]{x}）
  readOptionalBracket() {
    const save = this.i;
    this.skipWs();
    if (this.peek() !== '[') { this.i = save; return null; }
    const inner = this.readBalanced('[', ']');
    return inner;
  }

  readBracedRaw() {
    const save = this.i;
    this.skipWs();
    if (this.peek() !== '{') { this.i = save; return null; }
    return this.readBalanced('{', '}');
  }
}

// 拆分本文件生成的 (A)^(B) 形式 token；不是该形式返回 null
function splitPow(tok) {
  if (!tok || tok[0] !== '(' || tok[tok.length - 1] !== ')') return null;
  let d = 0, close = -1;
  for (let k = 0; k < tok.length; k++) {
    if (tok[k] === '(') d++;
    else if (tok[k] === ')') { d--; if (!d) { close = k; break; } }
  }
  if (close < 0 || tok[close + 1] !== '^' || tok[close + 2] !== '(') return null;
  return { base: tok.slice(1, close), exp: tok.slice(close + 3, tok.length - 1) };
}

// 在已有幂链上续接指数，保持右结合：(A)^(B) 再 ^e → (A)^(B^e)
function nestPow(prevExp, exp) {
  const p = splitPow(prevExp);
  if (p) return `(${p.base})^(${nestPow(p.exp, exp)})`;
  return `(${prevExp})^(${exp})`;
}
function powerOn(baseTok, exp) {
  const p = splitPow(baseTok);
  if (p) return `(${p.base})^(${nestPow(p.exp, exp)})`;
  return `(${baseTok})^(${exp})`;
}

function joinTokens(toks) {
  // 相邻原子之间插入显式 *：math.js 的隐式乘法优先级高于 /，会导致 (1)/(2) x 变成 1/(2x)
  const isBinOp = (t) => t === '+' || t === '-' || t === '*' || t === '/' || t === '%';
  const isRel = (t) => t === '<' || t === '>' || t === '<=' || t === '>=' || t === '!=' || t === '==';
  const isOpWord = (t) => t === 'and' || t === 'or' || t === 'not'; // \land/\lor/\neg 的词形
  let s = '';
  let prev = null;
  for (const t of toks) {
    if (t === '') continue;
    if (s === '') { s = t; }
    else if (isBinOp(t) || isRel(t) || isOpWord(t)) s += ' ' + t + ' ';
    else if (prev !== null && (isBinOp(prev) || isRel(prev))) s += t;
    else if (t === ',') s += ' , ';
    else if (prev === ',') s += ' ' + t;
    // 「not (x>0)」的空格不能省：无空格时整串虽仍被 math.js 读成一元 not，
    // 但 and/or 无空格（a and(b)）会歧义成函数调用——词形一律留空格
    else if (prev !== null && isOpWord(prev)) s += ' ' + t;
    else s += ' * ' + t;
    prev = t;
  }
  return s;
}

// 检测是否包含 LaTeX 特征（反斜杠命令、_{ ^{ 、绝对值竖线）
export function isLatexLike(text) {
  if (/\\[a-zA-Z{,;%| ]/.test(text)) return true;
  if (/[_^]\{/.test(text)) return true;
  if (/\|/.test(text)) return true;
  return false;
}

export function latexToMath(text, opts = {}) {
  const conv = new Converter(text, opts);
  const out = conv.parseExprRaw();
  return out;
}
