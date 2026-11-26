// 刻度与格式化工具

// 第 k 小（k 从 0 起）的值：就地分区，O(n)，不用整个排序。
// 与「排序后取下标」等价 —— 有重复值时第 k 小的值是唯一的，与原数组顺序无关。
// 用处：定界要取 1%/99% 分位，而定界在播放时每帧都跑（12 条曲线 × 上千样点），
// 排一遍是几十万次比较，选一遍只要几万个操作。
export function selectKth(a, k) {
  let lo = 0, hi = a.length - 1;
  while (lo < hi) {
    const pivot = a[(lo + hi) >> 1];
    let i = lo, j = hi;
    while (i <= j) {
      while (a[i] < pivot) i++;
      while (a[j] > pivot) j--;
      if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
    }
    // 分区后 [lo..j] 全 ≤ pivot、[i..hi] 全 ≥ pivot
    if (k <= j) { hi = j; continue; }
    if (k >= i) { lo = i; continue; }
    break;   // k 落在中间：a[k] 已是第 k 小的值
  }
  return a[k];
}

// 精确的 10 的整数次幂：Math.pow(10,-4) 返回的是 0.00009999999999999999，
// 与字面量 1e-4 不是同一个 double —— 步长因此带上 1 ULP 偏差，
// min/step 会算出 1.0000000000000002，首刻度被整整跳掉一个。
// 用字面量解析拿回「最接近 10^k 的那个 double」
function pow10(k) {
  if (Number.isInteger(k) && Math.abs(k) <= 22) return Number(`1e${k}`);
  return Math.pow(10, k);
}

export function niceTicks(min, max, target = 8) {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(span)) return { step: 1, ticks: [0], minor: [] };
  const raw = span / target;
  const mag = pow10(Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  let step;
  if (norm < 1.5) step = 1;
  else if (norm < 3.5) step = 2;
  else if (norm < 7.5) step = 5;
  else step = 10;
  step *= mag;
  // 极端量级下 mag 可能下溢成 0 → 步长为 0 会让下面的循环永远跑不完
  if (!Number.isFinite(step) || !(step > 0)) return { step: 1, ticks: [0], minor: [] };
  const ticks = [];
  // 首个刻度：min/step 恰好是整数时，浮点除法可能算出 10.000000000000002，
  // ceil 就把「正好落在刻度上」的起点整整跳掉一个（1e-4 量级最常见：
  // 窗口 [1e-4, 1e-3] 的首刻度 1e-4 直接消失）。
  //
  // 修法不是「先减一个容差再 ceil」：容差是相对量（|min/step|·1e-15），
  // |min/step| ≥ 1e15 时它会超过一整个刻度，减完等于把起点挪掉好几步 ——
  // 窗口 [1e12-1e-3, 1e12] 的起点被挪到窗口左边界之外，而那个量级上
  // 一个 ULP（约 1.2e-4）就约等于一个刻度，刻度值前进不动、循环提前收手，
  // 结果整个窗口一条刻度线都没有（坐标轴上什么都不剩）。
  //
  // 现在改成「k 与最近整数的距离在容差内 → 就当它就是那个整数」：
  // 容差再大，起点最多偏半步，不会把整段刻度甩出窗口。
  const k = min / step;
  const tol = Math.max(1e-9, Math.abs(k) * 1e-15);
  const kr = Math.round(k);
  const kStart = Math.abs(k - kr) <= tol ? kr : Math.ceil(k);
  const start = kStart * step;
  // 迭代次数上限：极端量级下步进可能不前进，防止死循环。
  // 刻度值按 start + n·step 现算（不累加）：累加会漂移，
  // 最后一个刻度可能整整差出一个 ULP 而落在窗口外。
  // 与下面的小刻度循环同理：步长小于该量级的 ULP 时值不再前进，
  // 再循环下去只会把同一个刻度重复几十次（十几条重合的网格线 + 重合的标签）
  let tprev = NaN;
  // 值不再前进时**跳过这一格**，不要 break：
  // 步长小于该量级的 ULP 时，start + n·step 会反复落回同一个 double
  // （1e12 量级 ULP≈1.22e-4，步长 1e-4 → 每两格才前进一个 ULP）。
  // 旧写法一撞上就 break，整张刻度表被截断：
  //   窗口 [1e12, 1e12+1e-3]（约 8 个 ULP 宽）只剩 3 根刻度，
  //   窗口 [5e12, 5e12+1e-3]（约 1 个 ULP 宽）只剩 1 根 —— 坐标轴几乎是空的。
  // 跳过后刻度仍严格递增、不重复（同一 double 只推一次），
  // 只是间距落到「这个量级上真正能分辨的最小间隔」（1 ULP）上。
  for (let n = 0; n < 1000; n++) {
    const v = start + n * step;
    if (v > max + step * 1e-6) break;
    if (n > 0 && v === tprev) continue;
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    tprev = v;
  }
  // 刻度必须落在窗口内：start 由 kStart·step 反推，浮点舍入可能让它比 min
  // 还小一个 ULP（1e12 量级：窗口 [1e12, 1e12+1e-4] 的首刻度落在 999999999999.9999
  // —— 网格线画在窗口外，窗口里反而一条都没有）。
  const ticksIn = ticks.filter((t) => t >= min);
  const minor = [];
  const snorm = step / mag; // 归一化步长：1 / 2 / 5
  const mstep = step / (Math.abs(snorm - 2) < 1e-9 ? 4 : 5);
  const mk = min / mstep;
  const mtol = Math.max(1e-9, Math.abs(mk) * 1e-15);
  const mkr = Math.round(mk);
  const mkStart = Math.abs(mk - mkr) <= mtol ? mkr : Math.ceil(mk);
  const mstart = mkStart * mstep;
  let mprev = NaN;
  for (let n = 0, v = mstart; n < 5000; n++) {
    if (v > max + mstep * 1e-9) break;
    // 步长小于该量级的 ULP（偏移接近 1e12 时常见）：值不再变化，
    // 再循环下去只会把同一个刻度重复几千次（既浪费又画出一叠重合的小刻度）
    if (n > 0 && v === mprev) break;
    if (!ticksIn.some((t) => Math.abs(t - v) < mstep * 1e-6)) minor.push(v);
    mprev = v;
    v = mstart + (n + 1) * mstep;
  }
  return { step, ticks: ticksIn, minor };
}

const NEARLY_ZERO = (v, step) => Math.abs(v) < step * 1e-9;

// 一条轴上最大的刻度绝对值：formatTick 用它统一整轴的记数格式
// （有的刻度印十进制、有的印科学计数法，读起来像两个数量级）
export function axisScale(ticks) {
  let m = 0;
  for (const t of ticks) { const a = Math.abs(t); if (a > m) m = a; }
  return m;
}

export function formatTick(v, step, axisMax) {
  if (!Number.isFinite(v)) return '—';
  // 0 必须先判：step=0 时 NEARLY_ZERO 恒假，0 会掉进科学计数分支，
  // log10(0) = -Infinity → 印出「NaNe-Infinity」
  if (v === 0) return '0';
  if (NEARLY_ZERO(v, step)) return '0';
  const a = Math.abs(v);
  // 整轴统一格式：一条轴上不该混着「十进制」与「科学计数法」
  // （80000 印成十进制、1e5 印成科学计数法，读数时像两个数量级）。
  // 判据是这一轴最大的刻度：≥1e5 就整轴用科学计数法。
  const sci = a >= 1e5 || a < 1e-4
    || (axisMax !== undefined && axisMax >= 1e5 && a >= 1e-4);
  if (sci) {
    // 尾数的小数位由步长决定：偏移很大而跨度很小时（如窗口 [100000, 100040]）
    // 固定 2 位尾数会让所有刻度印成同一个「1e5」——刻度彻底分不出来
    // 位数上限 17（双精度的有效位数约 15.95 位，1e12 量级上要 16 位尾数
    // 才分得开相邻刻度）：上限 15 时 [1e12, 1e12+1e-3] 的刻度会全印成
    // 「1e12」——六条网格线共用两个标签，看上去只剩两条线。
    // 但上限 6 时 [1e9, 1e9+1] 这种窗口的 11 个刻度会全印成「1e9」
    const st = Number.isFinite(step) && step > 0 ? step : 1;
    const rel = st / a;
    let prec = Math.min(17, Math.max(2, rel > 0 && rel < 1 ? Math.ceil(-Math.log10(rel)) : 2));
    // 步长小于该量级的 ULP 时（1e12 上步长 1e-4 vs ULP 1.22e-4），
    // 相邻刻度只差 1 个 ULP：尾数要 16 位小数才分得开
    // （1 附近的 double 间隔是 2^-52 ≈ 2.22e-16，16 位小数分辨得开）
    if (rel < 2 ** -52) prec = Math.max(prec, 16);
    // 尾数用十进制字符串算，**不要**做 v/base 的浮点除法：
    // 除以 1e12 之后只剩 53 位有效数字，1.22e-16 的相对差直接被舍掉
    // （1e12+1.2207e-4 与 1e12+2.4414e-4 的商都是 1.0000000000000002）
    // → 相邻两根网格线共用一个标签，看上去只剩一根线（窗口 [1e12, 1e12+1e-3]）。
    const { m: ms, e } = exactMantissa(a, prec);
    // 不能取绝对值：-1.5e6 的刻度会印成「1.5e6」，正负刻度长得一模一样
    // （|m| ∈ [1,10)，四舍五入不可能得到 0 或 -0，无需特判）
    const mm = Number(ms);
    // 尾数舍入可把 [1,10) 推成 10（999940 → 10e5）：必须进位，保持科学计数法合法
    if (Math.abs(mm) >= 10) return `${v < 0 ? '-' : ''}${trimNum(mm / 10, prec)}e${e + 1}`;
    return `${v < 0 ? '-' : ''}${ms}e${e}`;
  }
  // 依据步长决定小数位（上限 20：双精度有效位数约 15.95 位，
  // 但小数位还要能分开相邻刻度 —— 上限 6 时 [1, 1.0000001] 这种窄窗口的刻度
  // 会全印成同一个「1」；1e-4 量级上相邻刻度只差 1 个 ULP（1.4e-20），
  // 15 位小数仍分不开，20 位才够）
  const st = Number.isFinite(step) && step > 0 ? step : 1;
  let d = Math.min(20, Math.max(0, Math.ceil(-Math.log10(st))));
  // 步长接近该量级的 ULP 时还要再补：此时相邻刻度在 double 里只差 1 个 ULP，
  // 而 d 位小数的分辨率是 10^-d —— 步长小于它时两条刻度会印成同一个字符串，
  // 两条网格线共用一个标签（看上去只剩一根线，少一条刻度）。
  // 例：窗口 [55512.76769637816, 55512.76769637827]（步长 1e-11，该量级的
  // ULP≈7.3e-12）→ 刻度 55512.767696378185 与 55512.76769637819 在 11 位
  // 小数下同为「…819」。
  // 科学计数分支按「有效数字」处理（prec 到 17 位），天然分得开；
  // 这里是「小数位」分支，位数要按同一套 17 位有效数字补足。
  if (st < 2 * ulpOf(a)) {
    const intDigits = Math.max(1, Math.floor(Math.log10(a)) + 1);
    d = Math.max(d, Math.min(20, 17 - intDigits));
  }
  let s = v.toFixed(d);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s;
}

// 正数 a 所在量级的 ULP（最小可分辨间隔）：
// a ∈ [2^e, 2^(e+1)) 时 ULP = 2^(e-52)
function ulpOf(a) {
  if (!(a > 0)) return Number.MIN_VALUE;
  return Math.pow(2, Math.floor(Math.log2(a)) - 52);
}

// a 的十进制尾数（a > 0），精确舍入到 prec 位小数。
// 返回 { m: 形如 "1.0000000000000001" 的尾数（尾随的 0 已去掉）, e: 指数 }，
// 于是 a = m × 10^e，且 m ∈ [1,10)。
//
// 全程用十进制字符串运算：toFixed 舍入的是 double 的**精确值**，
// 所以相邻两个 double（差 1 个 ULP）在这里必然分得开；
// 换成浮点除法（v/base）就会在 1e12 量级上把两个刻度压成同一个尾数。
//
// 指数不从 log10 取：log10(1e12 - ε) 会舍成 12.0，floor 后拿到 12，
// 而这个数的真实指数是 11 —— 尾数会跑到 [0.1,1) 上（"0.9999999999999989e12"
// 这种非规范写法），下面的移位也就整体错了一格。
function exactMantissa(a, prec) {
  // 解剖 a.toExponential(prec) 而不是 toFixed 后按小数位重排：
  // toFixed 有两个内建边界，字符串解剖都会炸——
  //   · ECMA 规定 |x| ≥ 1e21 时 toFixed 返回科学计数法（"1.5e+300"）：
  //     按 '.' 切出 intPart='1'、frac='5e+300'，整段逻辑全歪
  //     → 1.5e300 的刻度印成「1.5ee0」；
  //   · V8 的 toFixed(f) 上限 f=100：|a| ≲ 1e-100 时 prec+|e0|+2 被 100 截断，
  //     输出根本够不着首位有效数字（全零尾数）→ 刻度印成「0e-101」。
  //   手动输入/存档可以把 2D 窗口设到次正规量级（±1e12 闸门只夹大端），
  //   小端是真实可达路径；大端虽然窗口端点被夹在 1e12 内、当前不可达，
  //   但 exactMantissa 是通用工具，对它的两个边界都做对才算对。
  // toExponential(prec) 同样是「该 double 的精确十进制值舍入到 prec 位」
  // （ECMA 同一条舍入规则），且返回形态统一为「d.ddd…e±x」：
  // 相邻 ULP 刻度（1e12 上差 1.22e-4）在 16 位尾数下仍分得开，
  // 1e-300 / 1e300 量级也直接可用。
  const s = a.toExponential(prec);
  let e = Number(s.slice(s.indexOf('e') + 1));
  // 尾数部分：'1.5' 或 '15'（prec=0 时无小数点）
  const mFull = s.slice(0, s.indexOf('e'));
  const dot = mFull.indexOf('.');
  let mInt = dot >= 0 ? mFull.slice(0, dot) : mFull;
  let mFrac = dot >= 0 ? mFull.slice(dot + 1) : '';
  // 舍入进位可能把尾数推成 '10.00…'（9.995e5 prec=2 → 10.00）：
  // 归一回 [1,10)，指数 +1 —— 与旧实现的「进位后 mm≥10 拆分」同一处理。
  // （ECMA 的 toExponential 规范化保证尾数 < 10，此分支纯防御；真触发时
  //   没有它会在 const 上做自增抛 TypeError。）
  if (Number(mInt) >= 10) { mInt = mInt[0]; mFrac = mFrac + '0'; e += 1; }
  mFrac = mFrac.replace(/0+$/, ''); // 尾随 0 去掉：1.50 → 1.5（与旧实现输出一致）
  return { m: mFrac ? `${mInt}.${mFrac}` : mInt, e };
}

function trimNum(x, prec = 3) {
  if (Number.isInteger(x)) return String(x);
  return String(Number(x.toFixed(prec)));
}

export function fmtNum(v, prec = 4) {
  if (v === undefined || v === null || Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '+∞' : '−∞';
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-4)) return v.toExponential(2);
  // 小数量级不能只按固定小数位四舍五入：3D 的轴刻度印的是「窗口的两端」，
  // 0.0002 会被抹成 0（两个端点都印「0」，看不出窗口有多宽），
  // 0.0005 还会被舍成 0.001（差整整两倍，读出来的振幅是错的）。
  // 按数量级补足小数位（约 3 位有效数字），末尾多余的 0 由 String 去掉。
  const need = a > 0 ? Math.ceil(-Math.log10(a)) + 2 : 0;
  const d = Math.min(15, Math.max(prec, need));
  const f = Math.pow(10, d);
  return String(Math.round(v * f) / f);
}

// 把公式名里的希腊字母等换成 unicode，便于 canvas 上展示
// null 原型对象：普通对象的原型链上有 constructor/toString/__defineGetter__ 等，
// GREEK['__defineGetter__'] 会取到 Object.prototype 上的函数 ——
// 面板随后对它调 .toLowerCase() 直接抛 TypeError，整个应用起不来
// （来源：分享链接/本地存档里的参数名，属于不可信输入）。
export const GREEK = Object.assign(Object.create(null), {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν',
  xi: 'ξ', omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'ϕ', varphi: 'φ',
  chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ',
  Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // ς / Χ（ς 的词形、Chi 的大写）与 ο：解析层认这三个名字（§91 给普通写法与
  // LaTeX 通道补齐了 SYMBOLS），显示层没跟上 → 滑块标签渲染成斜体英文单词
  // （mathit{varsigma} / mathit{Chi} / mathit{omicron}），而不是希腊字形。
  // 名字对不上是「解析层与显示层各认一半」的典型漏项：这里补齐，
  // §94 的回归锁会盯住「解析层能产出的每个希腊名都必须在这张表里」。
  varsigma: 'ς', Chi: 'Χ',
  Infinity: '∞',
});
export function prettyName(name) {
  if (typeof name !== 'string') return '';
  return Object.hasOwn(GREEK, name) ? GREEK[name] : name;
}

// GREEK 名字 → TeX 命令（面板上的参数标签用 KaTeX 排版）。
// 绝大多数希腊字母的命令与名字同名，但 'Infinity'（∞）没有同名命令：
// TeX 里写作 \infty。照名字拼出 \Infinity，KaTeX 会判「Undefined control
// sequence」并把标签渲染成一行红字报错 —— 参数名反而看不见了
// （手打「infinity * x」就会产生一个叫 infinity 的参数）。
const GREEK_TEX = { Infinity: '\\infty' };
export function greekTex(name) {
  if (Object.hasOwn(GREEK_TEX, name)) return GREEK_TEX[name];
  return Object.hasOwn(GREEK, name) ? `\\${name}` : null;
}

// LaTeX 壳命令：包着「纯内容」没有运算语义，标签里直接摘壳留内容。
// 必须在配对花括号摘除之前做——否则 \mathrm{d} 的 {d} 摘完括号，
// 命令名黏到参数上变成 \mathrmdx（§151 引入的退化，§152 修）。
const SHELL_CMDS = 'mathrm|mathbf|mathit|mathbb|mathcal|mathsf|mathtt|textrm|textbf|textit|text|emph|operatorname';
// 关系/运算符命令 → Unicode（§152 对齐解析层认得的关系符一族）：
// 标签只是显示，印 ≤ 比印 \le 可读；\pm 解析层让拆两个表达式，但残稿里
// 印 ± 同样比 \pm 可读。
const REL_OPS = {
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  pm: '±', mp: '∓', approx: '≈', sim: '∼', propto: '∝', equiv: '≡',
  times: '×', div: '÷',
};
// 希腊命令替换面（§152 补全对齐解析层 SYMBOLS 全表）：
// §151 只列了小写常见族 + varphi，漏了 varepsilon/vartheta 变体与全部大写
// （\Gamma 印成「\Γ」、\infty 印成 infty——GREEK 表键是 Infinity）。
// hbar/inf 是 §154 补的 SYMBOLS 尾巴（\hbar 是参数、\inf → Infinity）；
// 单字母 i 不收——解析层拒收含 i 的式子（虚数单位），图例碰不到。
const GREEK_CMDS = 'Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|Chi|varsigma|vartheta|varepsilon|infty|inf|pi|theta|alpha|beta|gamma|delta|epsilon|zeta|eta|iota|kappa|lambda|mu|nu|xi|omicron|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|hbar';
// 函数命令替换面（§154 对齐解析层 latex2math 的 FUNCTIONS 全表）：
// §151 只列了三角/双曲常见族，反三角简写（\asin）、双曲小族（\sech/\csch/\coth）、
// ar- 全称双曲（\arsinh）、多参与特殊函数（\max \min \gcd \lcm \hypot \nthRoot
// \cbrt \erf \factorial）、取整族（\floor \ceil \round \sign \abs）与 \lg 全漏了
// —— 都是解析层合法输入，图例/悬停却把 \max(x, 2) 源码原样印出。
// 名单与解析层 FUNCTIONS 表（含 ln/lg 特例）逐项对齐；\atan2/\log2/\log10
// 不单列：\atan 命中后残留的数字原样留下，结果相同。
const FN_CMDS = 'arsinh|arcosh|artanh|arcsin|arccos|arctan|arccot|arcsec|arccsc|asinh|acosh|atanh|asin|acos|atan|acot|asec|acsc|sinh|cosh|tanh|coth|sech|csch|sin|cos|tan|sec|csc|cot|nthRoot|max|min|gcd|lcm|hypot|cbrt|floor|ceil|round|sign|abs|erf|factorial|exp|atan2|log10|log2|log|ln|lg';

// 把 mathjs 转换文本压缩成短标签（用于图例）
// LaTeX 命令替换链要跑到不动点（§153）：单遍只处理一层嵌套——
// \frac{\frac{a}{b}}{c}（预览粘回 §140 的真实产物）内层换掉后外层 \frac 没人吃，
// 印成「\frac((a)/(b))c」；\frac12 这类 TeX 简写（README 明文支持）此前完全不认。
export function shortLabel(text, max = 34) {
  let s = String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\*/g, '·')
    .trim();
  // LaTeX 通道的输入（键入 \sin、\omega 或用符号键盘插入）会原样进 plot.text：
  // 图例/悬停读数直接印出来就是「A e^{-a x} \sin(\omega x)」——反斜杠命令、
  // {^} 的花括号对快速读数全是噪声。这里做轻量可读化（不做完整 TeX 解析）：
  // 常见命令 → 纯文本/Unicode，配对花括号去掉，\left\right 撤掉留括号本身。
  // 壳命令摘除必须在配对花括号摘除之前——否则 \mathrm{d} 的括号先摘掉，
  // 命令名黏到参数上变成 \mathrmdx（§151 引入的退化，§152 修）。
  // 一遍替换可能让新的命令露出来（嵌套 \frac / \sqrt 的外层），循环到不动点；
  // 每条替换对已转换文本都幂等（√、≤、希腊字形不再带反斜杠），最多 4 层足矣。
  let prev = null;
  for (let pass = 0; pass < 4 && s !== prev; pass++) {
    prev = s;
    s = s
      .replace(new RegExp(`\\\\(?:${SHELL_CMDS})\\s*\\{([^{}]*)\\}`, 'g'), '$1')
      // 微间距命令（\, \; \: \!）与环境标记（\begin{…}/\end{…}）在标签里没有
      // 显示语义：官方占位符 A\sin(\omega x)\,e^{-ax} 的 \, 会原样漏出，
      // cases 残稿的 \begin{cases} 会黏成 \begincases。换成空格/摘壳，
      // & 与 \\ 分隔符保留——cases 残稿的结构仍然可见（§152）。
      .replace(/\\[,;:!]/g, ' ')
      .replace(/\\(?:begin|end)\s*\{[^{}]*\}/g, ' ')
      // 排版跳过命令（解析层 SKIP_NAMES 全表）：零求值语义，换空格（§154）
      .replace(/\\(?:scriptscriptstyle|displaystyle|textstyle|scriptstyle|nolimits|qquad|quad|limits|relax)/g, ' ')
      .replace(/\\left|\\right/g, '')
      // \big 系列尺寸定界符：分组语义，摘掉留定界符本身（§154）。
      // 后随必须是定界符/空白/反斜杠/结尾——\bigx 不是合法命令，不许误吃
      .replace(/\\(?:Bigg|bigg|Big|big)(?:l?r?m?)?(?=[\s()[\]{}|.]|\\|$)/g, '')
      // 竖线族（\lvert \rvert \lVert \rVert \vert \mid 与 \|）：解析层全折成 abs，
      // 标签统一还原成 |（§154）
      .replace(/\\(?:lvert|rvert|lVert|rVert|vert|mid)(?![a-zA-Z])/g, '|')
      .replace(/\\\|/g, '|')
      // 转义花括号分组（\{x\}）与 \lbrace/\rbrace：分组括号（§154）
      .replace(/\\\{|\\lbrace(?![a-zA-Z])/g, '(')
      .replace(/\\\}|\\rbrace(?![a-zA-Z])/g, ')')
      // \dfrac/\tfrac/\cfrac/\nicefrac 与 \frac 同义（解析层同一分支）：
      // 归一成 \frac 走下面的四条替换，否则黏成 \dfrac12（§154）
      .replace(/\\(?:nicefrac|dfrac|tfrac|cfrac)(?![a-zA-Z])/g, '\\frac')
      // \frac 的四种参数形式（TeX 简写参数是单个记号：数字或单字母）：
      // 双花括号 / 左花右裸 / 左裸右花 / 双裸（\frac12）。缺参数的残稿
      // （\frac{1}{）哪条都不匹配，保持原样可见。
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))')
      .replace(/\\frac\{([^{}]+)\}([a-zA-Z0-9])/g, '(($1)/($2))')
      .replace(/\\frac([a-zA-Z0-9])\{([^{}]+)\}/g, '(($1)/($2))')
      .replace(/\\frac([a-zA-Z0-9])([a-zA-Z0-9])/g, '(($1)/($2))')
      .replace(/\\lfloor\s*/g, '⌊').replace(/\\rfloor\s*/g, '⌋')
      .replace(/\\lceil\s*/g, '⌈').replace(/\\rceil\s*/g, '⌉')
      // 函数命令 → 裸名（§154 对齐解析层 FUNCTIONS 全表）。
      // 数字负向断言只到 atan2/log10/log2 为止：它们自己带数字，必须整体命中；
      // 其余函数后随数字是「数字实参」（\sin 2x），命中 \sin 留下 2x 正确
      .replace(new RegExp(`\\\\(${FN_CMDS})(?![a-zA-Z])`, 'g'), '$1')
      // mod 族（\mod/\pmod 与 \bmod 同义）：印 mod 可读（§154）
      .replace(/\s*\\(?:bmod|mod)\s*/g, ' mod ')
      .replace(/\\pmod\s*\{([^{}]*)\}/g, ' mod ($1)')
      .replace(/\s*\\pmod\s*/g, ' mod ')
      .replace(/\\%/g, ' mod ')
      .replace(/\\(?:cdot|times|ast|star)(?![a-zA-Z])/g, '·')
      .replace(/\\(?:div|slash)(?![a-zA-Z])/g, '÷')
      .replace(new RegExp(`\\\\(${GREEK_CMDS})(?![a-zA-Z])`, 'g'),
        (m, n) => (Object.hasOwn(GREEK, n) ? GREEK[n] : (n === 'infty' ? '∞' : n)))
      .replace(/\\(le|leq|ge|geq|ne|neq|pm|mp|approx|sim|propto|equiv|times|div)(?![a-zA-Z])/g,
        (m, n) => REL_OPS[n])
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, '√[$1]($2)')
      .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
      // \sqrt 的 TeX 简写实参（数字实参整段吞，解析层同款 /[0-9.]/ 贪心；
      // 单字母实参一个）：\sqrt2 印成「\sqrt2」、\sqrt2x 黏连、\sqrt12 拆成 √(1)2
      .replace(/\\sqrt([0-9]+(?:\.[0-9]+)?)/g, '√($1)')
      .replace(/\\sqrt([a-zA-Z])/g, '√($1)')
      // \sqrt[3]2（可选括号 + 裸记号实参）：§153 只认了花括号形态
      .replace(/\\sqrt\[([^\]]*)\]([0-9a-zA-Z])/g, '√[$1]($2)');
    // 上述替换会新产生连续空格（\, → ' '、\begin{} → ' '）：收紧成单空格
    s = s.replace(/ {2,}/g, ' ').trim();
  }
  // 配对花括号去掉（^{} _{} 的空组与普通分组都还原成裸内容）；
  // 不配对的单个 { 或 } 保留——那是要报错的上标残稿，藏起来反而看不出公式坏了。
  // 摘括号前先给多记号上下标补边界：TeX 里 _{16}/^{10} 的花括号是分组线，
  // 直接摘掉会把底数与真数黏成一串数字（\log_{16}256 → log_16256，§155 开活的
  // 命令形态必达图例）。只有内容 ≥2 字符才补——单记号 _{2}/^{−1} 的 TeX 语义
  // 自明（_{2} 后跟数字实参本来就是乘积），与 §151 的 log_b x / sin^-1(x) 约定一致
  if (/^(?:[^{}]*\{[^{}]*\})*[^{}]*$/.test(s)) {
    s = s.replace(/([_^])\{([^{}]{2,})\}(?=[a-zA-Z0-9{\\])/g, '$1$2 ');
    s = s.replace(/[{}]/g, '');
  }
  // 整词映射（\b 边界，'api'/'pipi' 不再误伤）：pi 走 GREEK 表，sqrt 走符号
  s = s.replace(/\b([a-zA-Z]+)\b/g, (m) => (m === 'sqrt' ? '√' : (Object.hasOwn(GREEK, m) ? GREEK[m] : m)));
  if (s.length > max) s = s.slice(0, max - 1) + '…';
  return s;
}

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// ---------- 设备像素对齐 ----------
// 画布变换是 setTransform(scale,0,0,scale)（设备坐标 = CSS 坐标 × scale），
// 1 CSS px 的线在设备上占 scale 个像素。要让它整整齐齐压在像素边界上，
// 线心必须落在设备坐标的「整数 + scale/2」——换算回 CSS 空间就是 k/scale + 0.5。
// 旧写法 round(px*scale)/scale + 0.5/scale 把线心放在设备坐标的 k + 0.5：
//   · dpr=2：2px 宽的笔画摊成「半灰 + 实 + 半灰」三列 —— 正是这段注释
//     想消灭的「1px 的线被抗锯齿成灰线、整片网格发虚」，在 Retina 上照旧发生；
//   · dpr=1.25 / 1.5 / 2.5：线心落在设备的 0.625 / 0.75 像素上，两侧各挂一条浅灰边。
// （实测：Chromium 真画布上 dpr=2 的竖线，旧规则落在 127/255/127 三列，
//   新规则落在 255/255 两列实心。）
//
// 再往前一步：光落在「整数 + scale/2」这一族位置上还不够，得落在「离目标
// 最近的那一个」上。旧写法取 k = round(px·scale)，线心实际偏出最近位置
// scale/2 个设备像素（dpr=2 整整 1 个设备像素 = 0.5 CSS px）：网格线因此
// 系统性地偏在刻度标签（标签画在真实位置）旁边半像素，两边对不齐。
// 现在直接求最近的那个：k = round(px·scale − scale/2)。
export function alignPx(px, scale) {
  if (!Number.isFinite(scale) || scale <= 0) return Math.round(px) + 0.5;
  const k = Math.round(px * scale - scale / 2);
  return (k + scale / 2) / scale;
}
