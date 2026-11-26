// math.js AST → LaTeX（用于 KaTeX 预览：展示“我们实际理解到的公式”）
// 通过鸭子类型判断节点（node.type），不依赖 mathjs 内部类。

const FN_LATEX = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan', cot: '\\cot', sec: '\\sec', csc: '\\csc',
  asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan',
  // KaTeX 只内置 \arcsin/\arccos/\arctan；\arccot 等是未定义控制序列，预览直接抛错
  acot: '\\operatorname{arccot}', asec: '\\operatorname{arcsec}', acsc: '\\operatorname{arccsc}',
  sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', coth: '\\coth', sech: '\\operatorname{sech}', csch: '\\operatorname{csch}',
  asinh: '\\operatorname{arsinh}', acosh: '\\operatorname{arcosh}', atanh: '\\operatorname{artanh}',
  exp: null, sqrt: null, abs: null, log: '\\ln', log10: '\\log', log2: '\\log_2',
  min: '\\min', max: '\\max', gcd: '\\gcd', lcm: '\\operatorname{lcm}', sign: '\\operatorname{sign}',
  floor: '\\lfloor', ceil: '\\lceil',
  gamma: '\\Gamma', factorial: '\\operatorname{factorial}', erf: '\\operatorname{erf}',
};

// 必须把实参写成括号形式、不能裸写的函数：
// ① LaTeX 通道对多参函数要求「括号写全参数」（\min 2 会被判成裸写并直接报错），
//    预览自己不带括号就粘不回去；
// ② 裸写实参在 TeX 惯例下会被后随标识符并进去（\sin 3x = sin(3x)），
//    与别的因子相乘时必须加括号，否则预览粘回后语义整个变了（sin(3)·x → sin(3x)）；
// ③ gamma 更特殊：\Gamma 只有紧跟括号时才是函数，否则是大写字母 Γ（参数），
//    所以它必须写成 \Gamma\left(x\right)，裸写 \Gamma\, x 粘回去会变成参数。
const MUST_PAREN_ARG = new Set(['min', 'max', 'hypot', 'gamma']);

const SYM_LATEX = {
  pi: '\\pi', tau: '\\tau', Infinity: '\\infty', i: 'i', e: 'e', phi: '\\phi',
  alpha: '\\alpha', beta: '\\beta', gamma: '\\gamma', delta: '\\delta', epsilon: '\\epsilon',
  theta: '\\theta',
  zeta: '\\zeta', eta: '\\eta', iota: '\\iota', kappa: '\\kappa', lambda: '\\lambda', mu: '\\mu', nu: '\\nu',
  xi: '\\xi', rho: '\\rho', sigma: '\\sigma', upsilon: '\\upsilon', varphi: '\\varphi',
  chi: '\\chi', psi: '\\psi', omega: '\\omega', Gamma: '\\Gamma', Delta: '\\Delta',
  Theta: '\\Theta', Lambda: '\\Lambda', Xi: '\\Xi', Pi: '\\Pi', Sigma: '\\Sigma',
  Upsilon: '\\Upsilon', Phi: '\\Phi', Psi: '\\Psi', Omega: '\\Omega',
  vartheta: '\\vartheta', varepsilon: '\\varepsilon',
  // omicron 输出裸 'o' 的话粘回就丢名：'o x' 重解析成标识符 o（参数从 omicron
  // 变成 o，README「预览可原样粘回」断链）。KaTeX 认识 \omicron（渲染成希腊
  // 字形 ο），粘回时 latex2math 的 SYMBOLS 里有 \omicron → 参数还是 omicron。
  omicron: '\\omicron',
  // varsigma（ς 的词形）与 Chi（Χ 的大写）：两条通道都认这两个名字
  // （latex2math 的 SYMBOLS / expr.js 的 PLAIN_REPL 里都有），
  // 但这张表以前漏了它们 → 预览渲染成 \mathit{varsigma}（斜体单词）而不是字形，
  // 与同一句里的 \omega 观感不一致。粘回语义安全（还是同一个参数名）。
  varsigma: '\\varsigma', Chi: '\\Chi',
};

// 优先级（数字越小绑得越松；needParen 用 parentPrec > myPrec 判要不要加括号）
//
// 比较与逻辑必须单列：此前它们没有自己的优先级，一律回退到 PREC.unary（3），
// 比 mod（2）还紧 —— 于是 `mod(x < 7, 6)` 排出「\mathit{x} < 7 \bmod 6」。
// TeX 里 \bmod 是低优先级关系符，这句话读作 x < (7 mod 6)：粘回输入框算出 0，
// 而原式是 1 —— 预览说的不是它算的（README 承诺的「预览可原样粘回」断链）。
// math.js 的实际分组（实测）：x < 7 mod 6 → x < (7 mod 6)，
// x and y < 2 → x and (y < 2)：比较比四则松，逻辑词又比比较松。
const PREC = {
  '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, mod: 2, '^': 4, 'unary': 3, 'fact': 5,
  'not': 3,
  '==': 0, equal: 0, '!=': 0, unequal: 0, '<': 0, '>': 0, '<=': 0, '>=': 0,
  and: -1, or: -2,
};

// 比较 / 逻辑运算符 → LaTeX（直接输出 '==' 这类记号会被 KaTeX 判为语法错误）
const OP_LATEX = {
  // 相等判断必须回显成 == 而不是裸 =：裸 = 在输入框里是「等号只能出现在开头」
  // 的方程写法，预览粘回直接报错（README 承诺的「预览可原样粘回」断链），
  // 而且预览成 = 还会把「判断相等」误表示成「一条方程」
  '==': '==', equal: '==', '!=': '\\neq', unequal: '\\neq',
  '<': '<', '>': '>', '<=': '\\leq', '>=': '\\geq',
  and: '\\land', or: '\\lor', not: '\\neg',
};

function fmtNum(v) {
  if (typeof v === 'string') {
    // 字符串常量没有绘图意义，却绝不能原样塞进 KaTeX：
    // "#" 会被当成语法（预览直接报错），"10^"Infinity"" 会被渲染成一条
    // 与实际求值无关的假公式。转义后按文本渲染。
    if (v === 'Infinity') return '\\infty';
    const safe = v.replace(/[\\{}$&#^_%~]/g, (c) => `\\${c}`);
    return `\\text{${safe}}`;
  }
  // 布尔/null 常量（math.js 会把 true/false/null 解析成这些值）：
  // Number.isFinite(true) 为 false，直接落进下面的 ±∞ 分支 → 预览显示完全错误的 ∞。
  // 与 JIT（expr.js）保持同一约定：true→1、false→0、null→NaN
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (v === null) return '\\mathrm{NaN}';
  if (Number.isNaN(v)) return '\\mathrm{NaN}';
  if (!Number.isFinite(v)) return v > 0 ? '\\infty' : '-\\infty';
  let s = String(v);
  if (/e/i.test(s)) {
    // 1e-3 → 10^{-3}
    const [m, e] = s.split(/e/i);
    return `${m} \\times 10^{${e.replace('+', '')}}`;
  }
  return s;
}

function nodeToLatex(node, prec = 0, opts = {}) {
  const vars = opts.vars || {}; // 变量显示映射，如 {t: '\\theta'}
  const s = render(node, prec, vars, false);
  return s;

  // braced: 当前节点处于 ^{...}、\frac{}{}、\sqrt{} 等“自带分组”的上下文，
  // 内层 ParenthesisNode 若只是解析器留下的冗余包装，可不再包 \left\right
  // juxt: 当前节点是一个「相乘因子」（TeX 里用并置表示乘法）。
  // 并置语境下，函数的裸实参会被后随标识符并进去（\sin 3x = sin(3x)），
  // 所以这里把实参强制写成括号形式，保证预览能原样粘回且语义不变。
  function render(n, parentPrec, vmap, braced = false, juxt = false) {
    if (!n) return '';
    const t = n.type;
    switch (t) {
      case 'ConstantNode':
        return fmtNum(n.value);
      case 'SymbolNode': {
        const name = n.name;
        // hasOwn 而不是真值判断：普通对象的原型链上有 constructor/toString 等，
        // 直接查会把这些名字当成「已知符号」渲染出函数源码
        if (Object.hasOwn(vmap, name)) return vmap[name];
        if (Object.hasOwn(SYM_LATEX, name)) return SYM_LATEX[name];
        if (name === 'e') return 'e';
        if (name === 'pi') return '\\pi';
        if (name === 'Infinity') return '\\infty';
        // 下标名 a_0 → a_{0}
        const m = /^([A-Za-z])_(.+)$/.exec(name);
        if (m) return `${m[1]}_{${m[2]}}`;
        // 含下划线的多字符标识符（x1_b2）：math.js 把它当成「一个符号」，
        // 但预览若写成 \mathit{x1}\_\mathit{b2}，粘回后变成 x1 * _ * b2
        // （三个符号，参数集整个变了）。整体包进一个 \mathit{} 并转义下划线。
        // 字母判定含 Unicode：合法参数名可以带非 ASCII 字母（如 ñ），
        // 原样吐出去（裸 ñ）KaTeX 会报「带重音的字符用在数学模式里」，
        // 而且粘回时 latex2math 认不出来（预览说的不是它算的）。
        if (/^[\p{L}][\p{L}\p{N}_]*$/u.test(name)) {
          return `\\mathit{${name.replace(/_/g, '\\_')}}`;
        }
        // 整个标识符包一个 \mathit{}：只从首字母小写开始包的话，
        // 大写开头的多字母参数名（Amax、Inf）会被拆成 A·max、I·n·f 的并置乘积
        return name.replace(/_/g, '\\_').replace(/([A-Za-z][A-Za-z0-9]*)/g, '\\mathit{$1}');
      }
      case 'ParenthesisNode': {
        // 展示层拍平冗余括号：((x+1)) → \left(x+1\right)；单符号/常数的括号直接去掉：
        // (e)^x → e^{x}、(2)(3) → 2 \cdot 3（juxtaposition 的数字相邻检测会补 \cdot）
        // \frac 转换指纹：latex2math 的 \frac{a}{b} 产出 '((a)/(b))'，落在 AST 是
        // Paren(OperatorNode(/)) 且除法两侧实参各带一层括号（内层防「1/2x」被
        // 隐式乘吸进分母、外层壳保分式原子性）；plain 通道的显式括号 '(x/2)'
        // 除法实参是裸节点。命中指纹则拆壳渲染裸 \frac{a}{b}（§140 粘回幂等：
        // 分式粘回后预览不再多一层 \left 壳），不命中则保留（用户显式括号要回显）。
        // 幂底/阶乘底不拆（parentPrec >= PREC['^']）：裸 \frac{a}{b}^{2} 在 TeX
        // 里读作 a/b²，粘回语义就变了——那里的壳是活的语义。braced 上下文
        // （嵌套分式、根号内）也不拆：位置自带分组，粘回由 parseGroupArg 收口。
        const div = n.content && n.content.type === 'OperatorNode' ? n.content : null;
        const fracShell = div && div.op === '/' && div.args && div.args.length === 2
          && div.args[0].type === 'ParenthesisNode' && div.args[1].type === 'ParenthesisNode';
        let content = n.content;
        while (content && content.type === 'ParenthesisNode') content = content.content;
        if (content.type === 'ConstantNode' || content.type === 'SymbolNode') {
          return render(content, parentPrec, vmap);
        }
        // cases 整体的括号不渲染成 \left(...\right)：latex2math 的 parseCases
        // 给返回值包的语义壳（防外层 + b 吸收进 false 位）落到 AST 就是
        // ParenthesisNode(ConditionalNode)，plain 通道没有这层。拆掉渲染，
        // 两条通道的 cases 预览才逐字一致（§140 粘回幂等）；语义无损——
        // 粘回时 parseCases 的 return 壳重新包上，幂底数等场景由 powerOn 再包。
        if (content.type === 'ConditionalNode' || (fracShell && !braced && parentPrec < PREC['^'])) {
          return render(content, 0, vmap);
        }
        // braced 上下文（^{}、\frac{}{}、\sqrt{} 等）自带分组，无需再包 \left\right
        if (braced) return render(content, 0, vmap);
        return `\\left(${render(content, 0, vmap)}\\right)`;
      }
      case 'OperatorNode': {
        const op = n.op;
        const args = n.args;
        if (op === '-' && args.length === 1) {
          // juxt 必须往下传：上层（* / + / -）把这个节点当作「并置因子」，
          // 里面的函数实参因此必须带括号（见 render 的 juxt 说明）。
          // 此前一元支路把 juxt 丢了，于是 -log(2) * x 渲染成
          //   -\log\, 2 \mathit{x}
          // 而非 -\log\left(2\right) \mathit{x} ——
          // 粘回本应用的 LaTeX 通道后读成 log(x, 2)（= -ln(x)/ln2），
          // 与原式 -(log 2)·x 完全是两回事（预览说的不是它算的）。
          const inner = render(args[0], PREC.unary, vmap, false, juxt);
          const out = `-${inner}`;
          return needParen(PREC.unary, parentPrec) ? `\\left(${out}\\right)` : out;
        }
        if (op === '+' && args.length === 1) return render(args[0], parentPrec, vmap, false, juxt);
        if (op === '^') {
          const ri = rootIndex(args[1]);
          if (ri) return `\\sqrt[${ri}]{${render(args[0], 0, vmap)}}`;
          // 底座后面紧跟 ^{…}：函数底座的裸实参会吞掉指数（\log 2^{2} 读成
          // log(2²) 而不是 (log 2)²）→ 同样要靠 juxt 把实参写成括号形式
          const base = render(args[0], PREC['^'] + 1, vmap, false, juxt);
          // 指数在 ^{} 内：解析器产生的冗余括号不必再转成 \left\right
          const exp = render(args[1], 0, vmap, true);
          const out = `${wrapIfComplex(args[0], base)}^{${exp}}`;
          return needParen(PREC['^'], parentPrec) ? `\\left(${out}\\right)` : out;
        }
        if (op === '!' || op === 'fact') {
          // 同理：\log 2! 会被读成 log(2!)，不是 (log 2)!
          const inner = render(args[0], PREC.fact, vmap, false, juxt);
          return `${inner}!`;
        }
        if (op === 'mod' || op === '%') {
          // 第一实参带一元负号时必须显式分组：TeX 里 -\mathit{x} \bmod 3
          // 读作「-(x mod 3)」，与实际的 mod(-x, 3)（= 2）完全不同；
          // 粘回输入框时也解析不出来（缺少数值）。
          const a0 = render(args[0], PREC[op], vmap);
          const a = /^-/.test(a0) ? `\\left(${a0}\\right)` : a0;
          const b = render(args[1], PREC[op] + 1, vmap);
          const out = `${a} \\bmod ${b}`;
          // TeX 惯例里 \bmod 是低优先级关系类符号：`2 \bmod 3 \cdot 4` 读作
          // 2 mod (3·4)、`4 + 2 \bmod 3` 读作 (4+2) mod 3——与 math.js 的
          // 同级左结合（(2 mod 3)·4、4 + (2 mod 3)）不符。只要处在任何运算的
          // 操作数位置（parentPrec>0）就强制加括号还原真实结构。
          return parentPrec > 0 ? `\\left(${out}\\right)` : out;
        }
        if (op === '*' || op === '/' || op === '+' || op === '-') {
          const latexOp = op === '*' ? ' \\cdot ' : op === '/' ? '' : ` ${op === '+' ? '+' : '-'} `;
          if (op === '/') {
            // \frac{}{} 上下文自带分组，内层冗余括号不必再包
            const a = render(args[0], 0, vmap, true);
            const b = render(args[1], 0, vmap, true);
            const out = `\\frac{${a}}{${b}}`;
            return needParen(PREC[op], parentPrec) ? `\\left(${out}\\right)` : out;
          }
          const parts = [];
          for (let k = 0; k < args.length; k++) {
            // 减号/除右侧需要括号保护；* 隐式并置
            const childPrec = k === 0 ? PREC[op] : PREC[op] + (op === '-' || op === '+' || op === '*' ? 0 : 1);
            // 并置因子：函数的实参必须带括号（见 render 的 juxt 说明）
            const rr = render(args[k], childPrec, vmap, false, true);
            parts.push(rr);
          }
          let out;
          if (op === '*') {
            // 并排书写（juxtaposition），仅在 “数字×数字” 处补 \cdot。
            // 以「减号开头」的操作数必须加括号：并置后 `a -b` 会被读成减法
            // （AST a·(−b) vs 读法 a−b，语义完全不同，2*-3 → “2 -3” 就是这么错的）
            out = parts.reduce((acc, p, k) => {
              if (k === 0) return p;
              const prev = parts[k - 1];
              const clash = /[0-9]$/.test(prev) && /^[0-9]/.test(p);
              const part = /^-/.test(p) ? `\\left(${p}\\right)` : p;
              return acc + (clash ? ' \\cdot ' : ' ') + part;
            }, '');
          } else {
            out = parts.join(latexOp);
          }
          return needParen(PREC[op], parentPrec) ? `\\left(${out}\\right)` : out;
        }
        // 比较 / 逻辑运算符
        if (Object.hasOwn(OP_LATEX, op)) {
          const myPrec = PREC[op] ?? PREC.unary;
          if (op === 'not' && args.length === 1) {
            // 操作数必须显式分组（\neg\left(x\right) 而不是 \neg x）：
            // 纯文本通道只认「not(x) / not (x)」这种带操作数的写法，裸的
            // 「not x」会被判成「not 是逻辑运算符，不能单独作为变量」——
            // 预览里显示的表达式粘回输入框却报错，等于预览说的不是它算的。
            // braced=true：解析器留下的冗余括号不必再转成 \left\right
            // （否则会出现 \neg\left(\left(x > 0\right)\right) 的双层括号）。
            const out = `${OP_LATEX[op]}\\left(${render(args[0], 0, vmap, true)}\\right)`;
            return needParen(myPrec, parentPrec) ? `\\left(${out}\\right)` : out;
          }
          if (args.length === 2) {
            const out = `${render(args[0], myPrec + 1, vmap)} ${OP_LATEX[op]} ${render(args[1], myPrec + 1, vmap)}`;
            return needParen(myPrec, parentPrec) ? `\\left(${out}\\right)` : out;
          }
        }
        // 其他运算符原样
        return args.map((a) => render(a, 0, vmap)).join(` ${op} `);
      }
      case 'FunctionNode': {
        const fname = n.fn && n.fn.name;
        // mod(x + 1, 2)：实参必须带括号，否则预览成「x + 1 \bmod 2」，
        // 粘回输入框变成 x + 1 % 2（运算符优先级不同）——值整个变了。
        // \bmod 在 TeX 里是低优先级关系符，所以两个实参都要显式分组。
        if (fname === 'mod' && n.args.length === 2) {
          // 同 OperatorNode 的 mod 分支：一元负号打头的实参必须分组
          // （-\log\, 2 \bmod 1 会被读成 -(log 2 mod 1)，粘回也解析不出来）
          const a0 = render(n.args[0], PREC.mod, vmap);
          const a = /^-/.test(a0) ? `\\left(${a0}\\right)` : a0;
          const b = render(n.args[1], PREC.mod + 1, vmap);
          const out = `${a} \\bmod ${b}`;
          return parentPrec > 0 ? `\\left(${out}\\right)` : out;
        }
        // 函数参数处于 \left(...) 或 \sqrt{} 分组内，冗余括号可拍平
        const args = n.args.map((a) => render(a, 0, vmap, true));
        if (fname === 'sqrt') return `\\sqrt{${args[0]}}`;
        if (fname === 'abs') return `\\left|${args[0]}\\right|`;
        // exp(x) 回显成 \exp(x) 而不是 e^{x}：
        // 两者数学上等价，浮点上却不是同一个表达式——e^{x} 求的是 Math.E**x，
        // 与 exp(x) 差 1 ULP。差值本身极小，进了 sin/cos 这类函数会被放大
        // （e^{55} 之后取余弦，1 ULP 的差会变成肉眼可见的差），
        // 「预览粘回后值不变」这条承诺就该按字面成立。
        if (fname === 'exp') return `\\exp\\left(${args[0]}\\right)`;
        // nthRoot 用根式记号回显（解析器现产 nthRoot，power 的 rootIndex 路径接不到了）
        // 单参 nthRoot(x) 在 math.js 里就是 √x（n 缺省为 2），回显成 \sqrt{x} 才既准确又能原样粘回
        if (fname === 'nthRoot' && args.length === 2) {
          // 根指数不是单个整数时要加花括号：\sqrt[\sqrt[2]{y}]{x} 这种嵌套根号
          // 会被 KaTeX 当成「可选参数提前结束」→ 预览位置一片红字报错。
          // 整数指数保持不加花括号（\sqrt[3]{x} 是最常见的写法，回显逐字不变）。
          const idx = args[1];
          const idxTeX = /^\d+$/.test(idx) ? idx : `{${idx}}`;
          return `\\sqrt[${idxTeX}]{${args[0]}}`;
        }
        if (fname === 'nthRoot' && args.length === 1) return `\\sqrt{${args[0]}}`;
        if (fname === 'log' && args.length === 2) return `\\log_{${args[1]}}\\left(${args[0]}\\right)`;
        // floor/ceil 带第二参数（按位取整，math.js 支持）时不能用 ⌊⌋ 记号——
        // 那会把第二参数静默丢掉，预览与求值不符；退回显式函数名
        if (fname === 'floor' || fname === 'ceil') {
          if (args.length === 1) {
            return fname === 'floor'
              ? `\\left\\lfloor ${args[0]} \\right\\rfloor`
              : `\\left\\lceil ${args[0]} \\right\\rceil`;
          }
          return `\\operatorname{${fname}}\\left(${args.join(',\\, ')}\\right)`;
        }
        const disp = Object.hasOwn(FN_LATEX, fname) ? FN_LATEX[fname] : `\\operatorname{${fname}}`;
        if (disp === null) return `\\operatorname{${fname}}\\left(${args.join(',\\, ')}\\right)`;
        const arg = args[0] || '';
        // 裸实参只在「不会被后随标识符并进去」时用：
        // 相乘语境（juxt）一律加括号；多参函数（\min/\max/\hypot）本身
        // 就要求括号写全参数
        const needArgParen = juxt || MUST_PAREN_ARG.has(fname);
        if (args.length === 1 && isSimpleStr(args[0]) && !needArgParen) return `${disp}\\, ${arg}`;
        return `${disp}\\left(${args.join(',\\, ')}\\right)`;
      }
      case 'ConditionalNode':
        // cases 标准列序是「表达式 & 条件」：主列放值、右列放条件；写反渲染出来读序颠倒
        return `\\begin{cases} ${render(n.trueExpr, 0, vmap)} & \\text{若 } ${render(n.condition, 0, vmap)} \\\\ ${render(n.falseExpr, 0, vmap)} & \\text{否则} \\end{cases}`;
      case 'RangeNode':
        return `${render(n.start, 0, vmap)} : ${n.step ? render(n.step, 0, vmap) + ' : ' : ''}${render(n.end, 0, vmap)}`;
      default:
        // 未知节点：退化为其字符串形式
        return String(n.toString ? n.toString() : n);
    }
  }

  function needParen(myPrec, parentPrec) {
    return parentPrec > myPrec;
  }
  // 指数形如 1/n 时还原成 \sqrt[n]{…}
  function rootIndex(expNode) {
    const unwrap = (nd) => {
      while (nd && nd.type === 'ParenthesisNode') nd = nd.content;
      return nd;
    };
    const node = unwrap(expNode);
    if (!node || node.type !== 'OperatorNode' || node.op !== '/') return null;
    const a = unwrap(node.args[0]);
    const b = unwrap(node.args[1]);
    if (!a || !b || a.type !== 'ConstantNode' || b.type !== 'ConstantNode') return null;
    if (a.value !== 1) return null;
    if (!Number.isInteger(b.value) || b.value < 2 || b.value > 9) return null;
    return b.value;
  }
  function isSimpleStr(s) {
    return /^\\?[a-zA-Z0-9]+$/.test(s.replace(/\\(pi|tau|theta|vartheta|infty|mathit\{[^}]*\}|[a-zA-Z]+)/g, 'x'));
  }
  function wrapIfComplex(baseNode, baseLatex) {
    // 幂的底数只有常量/变量/已带括号时才可直接拼接，
    // 否则 (sin x)^2 会被显示成 sin x^2（读起来像 sin(x^2)），与实际含义不符
    if (baseNode.type === 'ConstantNode' || baseNode.type === 'SymbolNode' || baseNode.type === 'ParenthesisNode') {
      return baseLatex;
    }
    return `\\left(${baseLatex}\\right)`;
  }
}

// 完整表达式 → latex 串
export function astToLatex(node, opts = {}) {
  return nodeToLatex(node, 0, opts);
}
