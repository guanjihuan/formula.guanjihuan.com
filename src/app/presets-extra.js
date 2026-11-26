// 预设清单（第二批）
//
// 为什么单独成文件：state.js 里的 PRESETS 已经接近千行，再往里塞条目会让
// 「状态管理」和「例子数据」两件事缠在一起。这里只放数据，形态与 state.js
// 里那段完全一致（id / title / cat / kind / texts / params / anim / view /
// view3 / tDomain / yClip），由 state.js 用 PRESETS.push(...EXTRA_PRESETS)
// 合进总表，再按分类表（src/app/preset-cats.js）重排成分块的样子。
//
// 这里放的是：
//   · 新增的四个分类 —— 基础函数 / 微积分 / 化学与生物 / 经济与金融；
//   · 给已有分类补的条目 —— 泰勒逼近（挪进微积分）、波形类（挪进信号与波动）、
//     数学/物理/计算机/经典曲线/3D 曲面的补充。
//
// 分类内的顺序按「基础 → 进阶」排：越常见的越靠前。
//
// 加新预设务必：① 公式能在目标坐标系编译（回归测试全量跑一遍）；
// ② 等比例轴预设（curves）的视图在「动画参数取到上限」时仍包住整条曲线；
// ③ 3D 预设的曲面在采样域角落不能取到 1e-6 量级的「数学上为 0 但浮点上非 0」
// 的值；④ yClip: true = 这条预设的 y 窗口是「故意」只收一段的（渐近线、
// 泰勒级数发散），曲线冲出画面正是该例子的看点，不算缺陷。
// 全部条目由 tests/preset-audit.mjs 静态审计（编译 / 参数表 / 采样有限性 /
// 窗口包住曲线），改完跑一遍。
//
// 两条容易踩的坑（都在这里踩过）：
// ① LaTeX 通道里裸写的多字母词会按「字母并置＝乘积」拆开（pKa → p·K·a、
//    ka → k·a）。多字母参数名只能写成 \命令（\delta、\kappa、\sigma…），
//    或者用含 e/i 的名字。
// ② 参数方程 / 极坐标里 \theta 会归一成自变量 t，不能拿它当参数名。
//    要当参数用就换个字母（单摆那条用的是 a）。

// 2π：state.js 里也有一份（TAU），但从那边 import 会形成
// state.js ↔ presets-extra.js 的循环依赖（state.js 要 import 本文件），
// 模块求值期取不到 —— 这里自己定义一份，两边都是字面常量，不会走偏。
const TAU = Math.PI * 2;

export const EXTRA_PRESETS = [
  // ---------- 基础函数（直角坐标） ----------
  {
    id: 'power-fn', title: '幂函数', cat: 'basic', kind: 'cartesian',
    texts: ['x^{2}', 'x^{3}', 'x^{4}'],
    params: {},
    anim: { duration: 6 },
    // x 收到 ±2：x⁴ 在 ±2.5 处已经到 39，autoFit 按它定界后
    // x² 只剩画面底部一条线，三条曲线看不出「指数越大涨得越快」
    view: { xMin: -2, xMax: 2 },
  },
  {
    id: 'exp-fn', title: '指数函数', cat: 'basic', kind: 'cartesian',
    texts: ['a^{x}'],
    params: { a: { v: 2, min: 0.5, max: 3, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'log-fn', title: '对数函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\log_{a}(x)'],
    // 底数 a 的下限收到 1.05：a = 1 时对数没有定义（ln x / ln 1 → ±∞），
    // 滑块能停在 1.00 的话整条曲线会变成一片空白。a < 1 的递减情形见下一条
    params: { a: { v: 2, min: 1.05, max: 4, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: 0.05, xMax: 12 },
  },
  {
    id: 'log-fn-dec', title: '对数函数（底数 < 1）', cat: 'basic', kind: 'cartesian',
    // 底数 a < 1 时曲线是减函数 —— 这是「换底数」最容易被忽略的一面。
    // 单独列一条，是因为底数 a 必须在 1 的两侧各占一条滑块，
    // 而 a = 1 无定义，两条混在一条里滑块一定会经过 1
    texts: ['\\log_{a}(x)'],
    params: { a: { v: 0.5, min: 0.2, max: 0.95, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: 0.05, xMax: 12 },
  },
  {
    id: 'quadratic', title: '二次函数（抛物线）', cat: 'basic', kind: 'cartesian',
    texts: ['a x^{2} + b x + c'],
    params: {
      a: { v: 1, min: -2, max: 2, animOn: true },
      b: { v: 0, min: -4, max: 4 },
      c: { v: 0, min: -3, max: 3 },
    },
    anim: { duration: 6 },
    view: { xMin: -5, xMax: 5 },
  },
  {
    id: 'poly-cubic', title: '三次多项式', cat: 'basic', kind: 'cartesian',
    texts: ['x^3 - a x'],
    params: { a: { v: 1.2, min: 0, max: 6, animOn: true } },
    anim: { duration: 7, loop: 'pingpong' },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'linear-fn', title: '线性函数', cat: 'basic', kind: 'cartesian',
    texts: ['a x + b'],
    params: { a: { v: 1, min: -3, max: 3, animOn: true }, b: { v: 0, min: -5, max: 5 } },
    anim: { duration: 6 },
    view: { xMin: -5, xMax: 5 },
  },
  {
    id: 'trig-basic', title: '正弦与余弦', cat: 'basic', kind: 'cartesian',
    texts: ['\\sin(x)', '\\cos(x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -7, xMax: 7 },
  },
  {
    id: 'tan-half', title: '正切曲线', cat: 'basic', kind: 'cartesian',
    texts: ['\\tan(a x)'],
    params: { a: { v: 1, min: 0.3, max: 3, animOn: true } },
    anim: { duration: 7, easing: 'linear' },
    // yClip：窗口故意只收中间那一段 —— 正切的两条渐近线冲出画面才是重点，
    // 全收进窗口反而看不出「tan 在这里没有定义」
    yClip: true,
    view: { xMin: -2.6, xMax: 2.6, yMin: -4.6, yMax: 4.6, autoY: false },
  },
  {
    id: 'inverse-trig', title: '反三角函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\arcsin(x)', '\\arccos(x)', '\\arctan(x)'],
    params: {},
    anim: { duration: 6 },
    // 窗口收到 [-1,1]：arcsin / arccos 在 |x|>1 处没有实数值，
    // 窗口开大了会有三成画面是空的（画布上看着像「曲线断了」）
    view: { xMin: -1, xMax: 1 },
  },
  {
    id: 'arctan', title: '反正切函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\arctan(a x)'],
    params: { a: { v: 1, min: 0.2, max: 5, animOn: true } },
    anim: { duration: 6 },
    view: { xMin: -8, xMax: 8 },
  },
  {
    id: 'sqrt-fn', title: '平方根函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\sqrt{x}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 10, yMin: -0.2, yMax: 3.4 },
  },
  {
    id: 'cbrt-fn', title: '立方根函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\sqrt[3]{x}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -5, xMax: 5, yMin: -1.9, yMax: 1.9 },
  },
  {
    id: 'abs-v', title: '绝对值（V 形折线）', cat: 'basic', kind: 'cartesian',
    texts: ['\\left|x\\right|', '\\left|x - 2\\right|'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 6 },
  },
  {
    id: 'reciprocal', title: '反比例函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\frac{a}{x}'],
    // 窗口从 x=0.4 起：x 更小时 a/x 会冲出画面（a 取上限 3 时）
    params: { a: { v: 1, min: 0.5, max: 3, animOn: true } },
    anim: { duration: 6 },
    // 不写死 y 窗口（autoY 跟着 a 走）：a 从 0.5 涨到 3 时 a/x 的高度差 6 倍，
    // 写死窗口的话低 a 时曲线只占画面底部一条线
    view: { xMin: 0.4, xMax: 4 },
  },
  {
    id: 'rational', title: '有理函数', cat: 'basic', kind: 'cartesian',
    texts: ['\\frac{x^2 - 1}{x^2 + 1}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -5, xMax: 5, yMin: -1.3, yMax: 1.3, autoY: false },
  },
  {
    id: 'sqrt-quad', title: '双曲线上支', cat: 'basic', kind: 'cartesian',
    texts: ['\\sqrt{x^2 + 1}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'rectify', title: '整流（斜坡函数）', cat: 'basic', kind: 'cartesian',
    texts: ['\\max(0, x)', '\\min(0, x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'ceil-fn', title: '上取整（阶梯）', cat: 'basic', kind: 'cartesian',
    texts: ['\\lceil x \\rceil'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'triangle-wave', title: '三角波（折叠正弦）', cat: 'basic', kind: 'cartesian',
    // arcsin(sin x) 把一个正弦「折」成三角波：周期 2π
    // 幅度：arcsin(sin x) 本身是 ±π/2，除以 π/2（那个 2/π）归一化成 ±1
    texts: ['\\frac{2}{\\pi}\\arcsin(\\sin(x))'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -7, xMax: 7 },
  },
  // ---------- 微积分（直角坐标） ----------
  {
    id: 'deriv-integral', title: '导数与原函数', cat: 'calc', kind: 'cartesian',
    // f(x) = 1 - cos x，它的导数是 sin x；而 x - sin x 是 1 - cos x 的原函数
    // （sin x 积分两次的结果）—— 求导与求原函数互为逆运算，三条曲线放在一起看
    texts: ['1 - \\cos(x)', '\\sin(x)', 'x - \\sin(x)'],
    params: {},
    anim: { duration: 6 },
    // x 收到 4：x - sin x 在 x=7 时已到 6.34，autoY 会把窗口撑到 ±7，
    // 两条导数曲线（幅度 ±1~2）就被压成贴地的细线
    view: { xMin: -1, xMax: 4 },
  },
  {
    id: 'second-deriv', title: '二阶导数（凹凸性）', cat: 'calc', kind: 'cartesian',
    // sin x 的二阶导是 -sin x：它与 sin x 的零点相同、符号相反，
    // 凹凸交替出现的那些点就是拐点
    texts: ['\\sin(x)', '-\\sin(x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -7, xMax: 7 },
  },
  {
    id: 'tangent-secant', title: '切线与割线（中值定理）', cat: 'calc', kind: 'cartesian',
    // 中值定理：割线的斜率 (sin b − sin a)/(b − a) 恰好等于区间内某点的导数 cos c，
    // 即「割线与 c 点处的切线平行」。所以切线必须画在 c 上，
    // 而 c = arccos((sin b − sin a)/(b − a))（由 cos c = 割线斜率 反解）。
    // 画在端点 a 上是另一条切线 —— 它与割线并不平行，定理就讲不成了。
    // 三条线一起看：sin x 的曲线、过 (a,sin a)(b,sin b) 的割线、
    // 以及与割线平行、贴在曲线上的那条切线。
    texts: [
      '\\sin(x)',
      '\\frac{\\sin(b) - \\sin(a)}{b - a}(x - a) + \\sin(a)',
      '\\sin(\\arccos(\\frac{\\sin(b) - \\sin(a)}{b - a})) + \\cos(\\arccos(\\frac{\\sin(b) - \\sin(a)}{b - a}))(x - \\arccos(\\frac{\\sin(b) - \\sin(a)}{b - a}))',
    ],
    params: {
      a: { v: 0.6, min: -1.4, max: 1.4, animOn: true },
      b: { v: 2.2, min: 1.6, max: 3, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: -2, xMax: 4 },
  },
  {
    id: 'func-inverse', title: '函数与反函数', cat: 'calc', kind: 'cartesian',
    texts: ['\\sin(x)', '\\arcsin(x)'],
    params: {},
    anim: { duration: 6 },
    // 窗口开成近似正方形 [-1.6, 1.6]：「互为反函数」讲的是两条曲线关于
    // y = x 对称，要看出这一点，x、y 两个方向得同时看到 sin 的整个值域
    // （±1.57）与 arcsin 的定义域（±1）—— 只截 [-1,1] 时两条曲线挤在
    // 一角，对称关系完全看不出来
    view: { xMin: -1.6, xMax: 1.6 },
  },
  {
    id: 'taylor-sin', title: '正弦的泰勒逼近', cat: 'calc', kind: 'cartesian',
    texts: ['x - \\frac{x^3}{6} + \\frac{x^5}{120}', '\\sin(x)'],
    params: {},
    anim: { duration: 6 },
    // yClip：泰勒多项式在 |x| 大于 4 处发散冲出画面 —— 那正是这个例子的看点
    yClip: true,
    // x 收到 ±6：多项式要到 |x| ≈ 4.3 才冲出 y=±2.6 的窗口，
    // 只收到 ±4 的话整条曲线从头到尾都在画面里，「发散」根本看不到
    view: { xMin: -6, xMax: 6, yMin: -2.6, yMax: 2.6, autoY: false },
  },
  {
    id: 'taylor-exp', title: 'e^x 的泰勒逼近', cat: 'calc', kind: 'cartesian',
    // 泰勒级数从常数项 1 开始：1、1+x、1+x+x²/2、1+x+x²/2+x³/6 …
    // （此前从 x 起步，少了常数项，画的是 e^x − 1 的部分和）
    texts: ['1', '1 + x', '1 + x + \\frac{x^{2}}{2}', '1 + x + \\frac{x^{2}}{2} + \\frac{x^{3}}{6}', 'e^{x}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -3, xMax: 3, yMin: -6, yMax: 22, autoY: false },
  },
  {
    id: 'taylor-cos', title: '余弦的泰勒逼近', cat: 'calc', kind: 'cartesian',
    texts: ['1 - \\frac{x^{2}}{2} + \\frac{x^{4}}{24} - \\frac{x^{6}}{720}', '\\cos(x)'],
    params: {},
    anim: { duration: 6 },
    // yClip：泰勒多项式在 |x| 大于 4 处发散冲出画面 —— 那正是这个例子的看点
    yClip: true,
    // x 收到 ±6：多项式在 ±4 以内始终待在 y=±2.6 里（最大 |p| ≈ 2.0），
    // 收不到 ±6 就看不到发散的那一段
    view: { xMin: -6, xMax: 6, yMin: -2.6, yMax: 2.6 },
  },
  {
    id: 'taylor-log', title: 'ln(1+x) 的泰勒逼近', cat: 'calc', kind: 'cartesian',
    texts: ['x - \\frac{x^{2}}{2} + \\frac{x^{3}}{3} - \\frac{x^{4}}{4}', '\\ln(1 + x)'],
    params: {},
    anim: { duration: 6 },
    // yClip：级数只在 |x| < 1 收敛，x 稍大就发散 —— 收敛半径是这一幕的重点
    yClip: true,
    // x 下限收到 -0.95：ln(1+x) 在 x ≤ -1 处没有实数值，
    // 留 -1.2 会让真值曲线左边缺一段（看着像断线）；
    // 上限 2.4：级数从这里开始往下冲出画面，发散的过程看得见
    view: { xMin: -0.95, xMax: 2.4, yMin: -2.6, yMax: 1.4 },
  },
  {
    id: 'binomial-thm', title: '二项式定理', cat: 'calc', kind: 'cartesian',
    // (1+x)^n 的 n 次幂与它的一阶展开 1 + n x 并排：n 小的时候两者贴合
    texts: ['\\left(1 + x\\right)^{n}', '1 + n x'],
    // n 的初值取 2：n=1 时两条曲线完全重合（(1+x)¹ ≡ 1+x），
    // 载入预设看到的是两条一模一样的线，定理反而看不出来
    params: { n: { v: 2, min: 0.5, max: 6, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -0.9, xMax: 2 },
  },
  {
    id: 'equiv-inf', title: '极限：余弦的等价无穷小', cat: 'calc', kind: 'cartesian',
    // x → 0 时 (1 - cos x)/x² → 1/2。x = 0 处原式是 0/0（画出来是个洞），
    // 而这个洞恰好落在极限点上 —— 用 cases 把 x=0 处的值补成极限值 1/2，
    // 曲线才连得上（采样点数为奇数时 x=0 正好是个采样点，洞会露出来）
    texts: ['\\begin{cases} \\frac{1}{2} & \\text{若 } x = 0 \\\\ \\frac{1 - \\cos(x)}{x^{2}} & \\text{否则} \\end{cases}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -6, xMax: 6 },
  },
  {
    id: 'deriv-exp-log', title: '导数：exp 与 log', cat: 'calc', kind: 'cartesian',
    // (e^x)' = e^x（自己导自己）；(ln x)' = 1/x
    texts: ['e^{x}', '\\frac{1}{x}'],
    params: {},
    anim: { duration: 6 },
    // x 上限收到 2.5：e^x 到 5 时已到 148，autoY 把窗口撑到 ±160，
    // 1/x 那条（幅度 ≤3.3）就被压成一条贴地的平线
    view: { xMin: 0.3, xMax: 2.5 },
  },
  {
    id: 'curvature', title: '曲率公式', cat: 'calc', kind: 'cartesian',
    // 抛物线 y = x² 的曲率 κ = 2/(1 + 4x²)^{3/2}：顶点最弯，两边趋于平直
    texts: ['\\frac{2}{\\left(1 + 4x^{2}\\right)^{3/2}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'deriv-power', title: '幂函数的导数', cat: 'calc', kind: 'cartesian',
    // d/dx(a·xⁿ) = a·n·xⁿ⁻¹ —— 系数 a 和幂次 n 都要带；
    // 少了 n 那条曲线画的是 a·xⁿ⁻¹，看着像但不是导数
    texts: ['a n x^{n - 1}', 'a x^{n}'],
    params: { a: { v: 2, min: 0.5, max: 4 }, n: { v: 3, min: 1, max: 6, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.2, xMax: 5 },
  },
  // ---------- 化学与生物（直角坐标） ----------
  {
    id: 'michaelis-menten', title: '酶动力学（Michaelis-Menten）', cat: 'chem', kind: 'cartesian',
    // v = V·[S]/(K + [S])：底物浓度趋于饱和，最大反应速率是 V
    texts: ['\\frac{V x}{K + x}'],
    params: { V: { v: 1, min: 0.2, max: 3, animOn: true }, K: { v: 1, min: 0.2, max: 5, animOn: true } },
    anim: { duration: 7 },
    // y 交给 autoY：饱和值就是 V（上限 3），写死 ±3.2 的窗口时初值 V=1
    // 的曲线只占画面底部三分之一
    view: { xMin: 0, xMax: 12 },
  },
  {
    id: 'arrhenius', title: 'Arrhenius 方程（速率-温度）', cat: 'chem', kind: 'cartesian',
    // k ∝ e^(-E/RT)：横轴是绝对温度 T（K），0.008314 是 R = 8.314 J/(mol·K)
    // 换算到 kJ/(mol·K) 后的值，E 是活化能（kJ/mol）
    texts: ['e^{-E / (0.008314 x)}'],
    params: { E: { v: 5, min: 1, max: 10, animOn: true } },
    anim: { duration: 7 },
    // y 交给 autoY：E=5 时 k 只有 0.05~0.37，窗口开到 ±1 的话曲线贴在底边
    view: { xMin: 200, xMax: 600 },
  },
  {
    id: 'buffer-ph', title: '缓冲公式（Henderson-Hasselbalch）', cat: 'chem', kind: 'cartesian',
    // pH = pKa + log([碱]/[酸])：比值差 10 倍，pH 就差 1
    // 参数名用单字母 K（pKa）：LaTeX 通道里裸写的多字母词会按「字母并置＝乘积」
    // 拆开（pKa → p·K·a），想用多字母名得写成 \命令 或含 e/i 的名字
    texts: ['\\log_{10}(x) + K'],
    params: { K: { v: 7.4, min: 2, max: 12, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.01, xMax: 100, yMin: -3, yMax: 14 },
  },
  {
    id: 'vanthoff', title: '渗透压与浓度（范特霍夫）', cat: 'chem', kind: 'cartesian',
    // π = cRT：浓度 c 线性影响渗透压，R 是气体常数、T 是绝对温度
    // 纵轴画的是渗透压本身（cRT），所以公式是 R·T·x —— 不要再乘一个 π：
    // 那个 π 是渗透压这个物理量的符号，不是数学常量 3.14159。
    // 此前写成 \pi R T x，纵轴数值整整大了 3.14 倍
    // （R=0.082、T=310、c=1 时画出来是 79.9，实际渗透压是 25.4）
    texts: ['R T x'],
    params: { R: { v: 0.082, min: 0.02, max: 0.2 }, T: { v: 310, min: 250, max: 400, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 5 },
  },
  {
    id: 'lambda-freq', title: '波长与频率', cat: 'chem', kind: 'cartesian',
    // c = λν：波长越短，频率越高。
    // 横轴 x 是波长（单位 10⁻⁷ m），纵轴是频率（单位 10¹⁴ Hz），
    // 所以 x = 5、c = 3 对应的就是可见光里波长 500 nm、频率 6×10¹⁴ Hz 那一片
    texts: ['\\frac{c}{x}'],
    params: { c: { v: 3, min: 1, max: 6, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 1, xMax: 10, yMin: -0.1, yMax: 6.2 },
  },
  {
    id: 'ph-scale', title: 'pH 与氢离子浓度', cat: 'chem', kind: 'cartesian',
    texts: ['10^{-x}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 14, yMin: -0.05, yMax: 1.05 },
  },
  {
    id: 'hill-curve', title: '氧解离曲线（Hill 方程）', cat: 'chem', kind: 'cartesian',
    // 氧饱和度 = x^n/(x^n + P50^n)：n 是协同性，n 越大曲线越陡
    texts: ['\\frac{x^{n}}{x^{n} + P^{n}}'],
    params: { n: { v: 2.5, min: 1, max: 5, animOn: true }, P: { v: 27, min: 5, max: 60, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 100, yMin: -0.05, yMax: 1.05 },
  },
  {
    id: 'pop-growth-rate', title: '种群净增长（逻辑斯蒂速率）', cat: 'chem', kind: 'cartesian',
    // dN/dt = r·N·(1 - N/K)：增长最快点在 N = K/2
    texts: ['r x \\left(1 - \\frac{x}{K}\\right)'],
    params: { r: { v: 1, min: 0.1, max: 3, animOn: true }, K: { v: 100, min: 20, max: 200 } },
    anim: { duration: 7 },
    // K 的上限收到 200：增长最快点在 N = K/2，K = 500 时那个点在 N = 250
    // （画面外），整条曲线退化成一条单调上升的直线，logistic 的 S 形就没了
    view: { xMin: 0, xMax: 120 },
  },
  {
    id: 'drug-kinetics', title: '药物浓度-时间（一室模型）', cat: 'chem', kind: 'cartesian',
    // 口服给药的一室模型：C(t) = D·κ/(κ−k)·(e^{−kx} − e^{−κx})
    // （吸收速率 κ 大于消除速率 k，浓度先升后降）
    // 前因子必须是 κ/(κ−k)：此前写成 D/k，峰值整整高了 4 倍，
    // 而且 k → 0 时会发散（标准式在 k → 0 时收敛到 D(1−e^{−κt})）
    texts: ['\\frac{D \\kappa}{\\kappa - k}\\left(e^{-k x} - e^{-\\kappa x}\\right)'],
    params: {
      D: { v: 100, min: 20, max: 400 },
      k: { v: 0.2, min: 0.05, max: 0.5, animOn: true },
      kappa: { v: 1, min: 0.6, max: 2, animOn: true },
    },
    anim: { duration: 8 },
    view: { xMin: 0, xMax: 30 },
  },
  // ---------- 经济与金融（直角坐标） ----------
  {
    id: 'compound-int', title: '复利', cat: 'econ', kind: 'cartesian',
    // 本金按 (1+r)^n 增长；r 取上限 0.2 时 20 期是 38.3 倍
    texts: ['\\left(1 + r\\right)^{x}'],
    params: { r: { v: 0.05, min: 0, max: 0.2, animOn: true } },
    anim: { duration: 7 },
    // 不写死 y 窗口（autoY 跟着 r 走）：r 从 0 涨到 0.2 时曲线的高度
    // 差 40 倍，写死窗口的话低 r 时曲线只占画面底部一条线
    view: { xMin: 0, xMax: 20 },
  },
  {
    id: 'compound-cont', title: '连续复利', cat: 'econ', kind: 'cartesian',
    texts: ['e^{r x}'],
    params: { r: { v: 0.05, min: 0, max: 0.25, animOn: true } },
    anim: { duration: 7 },
    // 同「复利」：autoY 跟着 r 走，r 涨到 0.25 时曲线高 148 倍
    view: { xMin: 0, xMax: 20 },
  },
  {
    id: 'annuity-pv', title: '年金现值', cat: 'econ', kind: 'cartesian',
    // 等额年金的现值：(1 - (1+r)^-n)/r；r 越小，n 越大，现值越接近 n
    texts: ['\\frac{1 - (1 + r)^{-x}}{r}'],
    params: { r: { v: 0.05, min: 0.01, max: 0.15, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 1, xMax: 30, yMin: 0, yMax: 30 },
  },
  {
    id: 'gordon-model', title: '戈登增长模型（永续增长）', cat: 'econ', kind: 'cartesian',
    // P = D/(r - g)：折现率 r 越接近增长率 g，估值越趋于无穷
    texts: ['\\frac{D}{x - g}'],
    params: { D: { v: 2, min: 0.5, max: 5 }, g: { v: 0.02, min: 0.005, max: 0.03, animOn: true } },
    anim: { duration: 7 },
    // g 的上限收到 0.03：g 逼近 x 的下限时 D/(x−g) 会甩成一根竖墙，
    // 把整条曲线压扁（g=0.04 时 x=0.05 处的值是 200）
    view: { xMin: 0.05, xMax: 0.25 },
  },
  {
    id: 'bond-price', title: '债券定价（贴现）', cat: 'econ', kind: 'cartesian',
    texts: ['\\frac{C}{(1 + r)^{x}}'],
    params: { C: { v: 100, min: 10, max: 500 }, r: { v: 0.05, min: 0.01, max: 0.15, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 30 },
  },
  {
    id: 'keynes-cons', title: '凯恩斯消费函数', cat: 'econ', kind: 'cartesian',
    // 消费 C = A + B·Y 与 45° 线的交点就是均衡产出
    texts: ['A + B x', 'x'],
    params: { A: { v: 1, min: 0, max: 2 }, B: { v: 0.8, min: 0.2, max: 0.85, animOn: true } },
    anim: { duration: 7 },
    // 均衡产出 Y* = A/(1−B)：A 上限 5、B 上限 0.95 时 Y* 能到 100，
    // 交点直接飞出画面。A/B 的上限收到 2 / 0.85（Y* ≤ 13.3），x 收到 15
    view: { xMin: 0, xMax: 15 },
  },
  {
    id: 'lorenz-curve', title: '洛伦兹曲线（不平等）', cat: 'econ', kind: 'cartesian',
    // L(p) = p^a/(p^a + (1-p)^a)：a=1 是完全平等，a 越大越不平等
    texts: ['\\frac{x^{a}}{x^{a} + (1 - x)^{a}}', 'x'],
    // 初值取 1.8：a=1 时 L(x) ≡ x，两条曲线完全重合（完全平等），
    // 载入预设看到的是一条线，看不出「洛伦兹曲线在等分线下方」
    params: { a: { v: 1.8, min: 1, max: 4, animOn: true } },
    anim: { duration: 7 },
    // a 的下限取 1（而不是 0.5）：a < 1 时洛伦兹曲线会跑到 45° 等分线的
    // 上方，与「洛伦兹曲线 = 更不平等」的叙事正好相反。真实的洛伦兹曲线
    // 必在等分线下方
    view: { xMin: 0.01, xMax: 0.99, yMin: -0.05, yMax: 1.05 },
  },
  {
    id: 'cobb-douglas', title: '柯布-道格拉斯生产函数', cat: 'econ', kind: 'cartesian',
    // Y = A·x^b：产出随投入递增（b>0）、边际报酬递减
    // 注意规模报酬：把投入整体乘以 λ，产出乘以 λ^b。
    // b < 1 时 λ^b < λ，所以规模报酬是「递减」而不是递增
    // （不减的规模报酬要求 b ≥ 1，而本预设把 b 限制在 0.1~0.9）
    texts: ['A x^{b}'],
    params: { A: { v: 1, min: 0.2, max: 3 }, b: { v: 0.3, min: 0.1, max: 0.9, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 10 },
  },
  {
    id: 'cost-curves', title: '边际成本与平均成本', cat: 'econ', kind: 'cartesian',
    // TC = F + c·x²/2，于是 MC = c·x、AC = F/x + c·x/2：
    // 平均成本先降后升（U 形），谷底 x = √(2F/c) 处 MC 正好穿过 AC
    // （此前 MC 写成常数 c、AC 写成 F/x + c —— 那条 AC 单调递减，
    // 永远升不回来，也永远与 MC 不相交，经典的 U 形图根本没出现）
    texts: ['c x', '\\frac{F}{x} + \\frac{c x}{2}'],
    params: { c: { v: 2, min: 0.5, max: 5, animOn: true }, F: { v: 4, min: 1, max: 10, animOn: true } },
    anim: { duration: 7 },
    // y 交给 autoY：MC = c·x 在 x=10 处能到 50（上限档），
    // 写死窗口的话初值下两条线都缩在画面底部
    view: { xMin: 0.5, xMax: 10 },
  },
  {
    id: 'supply-demand', title: '供给与需求', cat: 'econ', kind: 'cartesian',
    // 两条线的交点就是均衡点：A 抬高（需求整体上移）时，
    // 均衡价格与均衡数量同时上升 —— 解 1+x = A−2x 得 x* = (A−1)/3、P* = 1+x*
    texts: ['1 + x', 'A - 2x'],
    params: { A: { v: 8, min: 8, max: 12, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 5, yMin: -2.5, yMax: 12.5 },
  },
  // ---------- 数学与定理（补充） ----------
  {
    id: 'math-constants', title: '数学常数', cat: 'math', kind: 'cartesian',
    // π、e、黄金比 φ、√2 画成四条水平线：一眼看出它们各自落在哪
    texts: ['\\pi', 'e', '\\frac{1 + \\sqrt{5}}{2}', '\\sqrt{2}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -1, xMax: 1, yMin: 1.3, yMax: 3.3 },
  },
  {
    id: 'riemann-zeta', title: '黎曼 ζ 函数（部分和）', cat: 'math', kind: 'cartesian',
    // ζ(x) = Σ_{n≥1} 1/n^x（取前四项）：第一项是 n=1 的 1/1^x = 1，
    // 别写成 1/x² —— 那是把首项的下标错开了（ζ(2) 会算成 0.67，真值 1.64）
    texts: ['1 + \\frac{1}{2^{x}} + \\frac{1}{3^{x}} + \\frac{1}{4^{x}}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 1.5, xMax: 10, yMin: -0.05, yMax: 1.8 },
  },
  {
    id: 'bessel-j0', title: '贝塞尔函数 J₀（截断级数）', cat: 'math', kind: 'cartesian',
    // J₀(x) = Σ (-1)^k (x²/4)^k / (k!)² —— 取到 k=6 的截断
    texts: ['1 - \\frac{x^{2}}{4} + \\frac{x^{4}}{64} - \\frac{x^{6}}{2304} + \\frac{x^{8}}{147456} - \\frac{x^{10}}{14745600} + \\frac{x^{12}}{2123366400}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -3.5, xMax: 3.5, yMin: -0.55, yMax: 1.15 },
  },
  {
    id: 'newton-sqrt2', title: '牛顿迭代求 √2', cat: 'math', kind: 'cartesian',
    // x_{n+1} = (x + 2/x)/2：不管初值落在哪，一条几轮就压到 √2
    // 第二条是 y = x：牛顿迭代的不动点就是它与对角线的交点（x = √2）
    texts: ['\\frac{1}{2}\\left(x + \\frac{2}{x}\\right)', 'x'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0.3, xMax: 4, yMin: -0.2, yMax: 4.2 },
  },
  {
    id: 'fixed-point', title: '不动点迭代（黄金比）', cat: 'math', kind: 'cartesian',
    // x_{n+1} = 1 + 1/x 的不动点正是黄金比 φ = (1+√5)/2
    texts: ['\\frac{1 + x}{x}', '\\frac{1 + \\sqrt{5}}{2}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0.2, xMax: 8, yMin: 0.5, yMax: 7 },
  },
  // ---------- 物理（补充） ----------
  {
    id: 'infinite-well', title: '一维无限深势阱', cat: 'physics', kind: 'cartesian',
    // 定态波函数 ψ_n ∝ sin(nπx/L)：阱壁是波函数为零的边界
    texts: ['\\sin(n \\pi x)'],
    params: { n: { v: 1, min: 1, max: 6, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 1, yMin: -1.2, yMax: 1.2 },
  },
  {
    id: 'standing-wave', title: '驻波（行波叠加）', cat: 'physics', kind: 'cartesian',
    // 两个反向行波叠加出驻波：包络不动，节点位置固定
    // （第三条是叠加结果 2·sin(x)·cos(k)，驻波本身一眼可见）
    texts: ['\\sin(x + k)', '\\sin(x - k)', '2 \\sin(x) \\cos(k)'],
    params: { k: { v: 1, min: 0.2, max: 6, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -20, xMax: 20 },
  },
  {
    id: 'pendulum-phase', title: '单摆的相位轨迹', cat: 'physics', kind: 'parametric',
    // 相平面 (θ, ω)：摆角 θ(t) = a·cos(t)，角速度 ω(t) = −a·sin(t)，
    // 于是轨迹是一个绕原点的椭圆 —— 这是小角度下简谐近似的写法
    // （真实单摆的相轨迹不是椭圆）。θ 是自变量 t，不能拿来当参数名 —— 用 a
    texts: ['a \\cos(t)', '-a \\sin(t)'],
    // 初值取 0.9：半径 0.6 的圆在 ±1.3 的窗口里只占一半，缩在中间
    params: { a: { v: 0.9, min: 0.1, max: 1.2, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, TAU * 2],
    view: { xMin: -1.25, xMax: 1.25, yMin: -1.25, yMax: 1.25 },
  },
  {
    id: 'single-slit', title: '单缝衍射', cat: 'physics', kind: 'cartesian',
    // I ∝ (sin(ax)/ax)²：中央主瓣最亮，两侧明暗相间
    // （x = 0 处是 0/0，用 cases 补成极限值 1，否则主瓣正中留个洞）
    texts: ['\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\left(\\frac{\\sin(a x)}{a x}\\right)^{2} & \\text{否则} \\end{cases}'],
    params: { a: { v: 1, min: 0.3, max: 3, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -10, xMax: 10, yMin: -0.1, yMax: 1.2 },
  },
  {
    id: 'double-slit', title: '双缝干涉', cat: 'physics', kind: 'cartesian',
    // 两缝到屏上各点的路径差随位置线性增长，δ 就是「每单位距离的相位差」：
    //   cos(x) + cos(x + δx) = 2·cos(δx/2)·cos(x + δx/2)
    // 包络的零点间距 = 2π/δ —— δ 越大（缝距越大）条纹越密，δ → 0 时两波
    // 完全同相、看不到条纹。
    // （此前写的是 cos(x)+cos(x+δ)：相位差是常数，条纹间距恒为 2π，
    //  δ 只会改整体振幅（δ=π 时两波完全相消），与「条纹疏密」无关）
    texts: ['\\cos(x) + \\cos(x + \\delta x)'],
    params: { delta: { v: 1, min: 0.5, max: 3.14, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -12, xMax: 12 },
  },
  {
    id: 'planck-law', title: '普朗克黑体辐射', cat: 'physics', kind: 'cartesian',
    // B(ν,T) ∝ ν³/(e^{ν/T}-1)：这是「按频率 ν」写的普朗克公式
    // （按波长 λ 写是 λ⁻⁵·(e^{hc/λkT}-1)⁻¹，两者等价但峰值移动方向相反）
    // 这里横轴是频率：T 越大峰值 ν 越大（实测 T=0.5/1/2.5 时峰在 1.41/2.82/7.05），
    // 对应的波长 λ = c/ν 反而变短 —— 「温度越高，峰值向短波方向移」仍然成立
    texts: ['\\frac{x^{3}}{e^{x/T} - 1}'],
    params: { T: { v: 1, min: 0.5, max: 2.5, animOn: true } },
    anim: { duration: 7 },
    // 不写死 y 窗口（autoY 跟着 T 走）：峰值随 T 从 0.18 涨到 22，
    // 写死窗口的话低 T 时曲线只占画面底部一条线
    view: { xMin: 0.5, xMax: 12 },
  },
  {
    id: 'ho-wavefn', title: '量子谐振子波函数', cat: 'physics', kind: 'cartesian',
    // n = 0 与 n = 1 的定态：基态没有节点，第一激发态在原点有一个节点
    texts: ['\\frac{1}{\\pi^{1/4}}e^{-x^{2}/2}', '\\frac{\\sqrt{2}x}{\\pi^{1/4}}e^{-x^{2}/2}'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -5, xMax: 5 },
  },
  {
    id: 'damped-spiral', title: '阻尼振子相图（螺旋收敛）', cat: 'physics', kind: 'parametric',
    // 相平面上，阻尼振动是一条螺旋线：振幅逐圈变小，最后停在原点
    texts: ['e^{-a t}\\cos(t)', 'e^{-a t}\\sin(t)'],
    params: { a: { v: 0.3, min: 0.05, max: 1, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, 12],
    // 窗口偏到螺旋线所在的 +x 一侧：曲线实际只占 x∈[-0.41,1]、y∈[-0.25,0.65]；
    // a 取下限时螺旋更靠外（x∈[-0.86,1]、y∈[-0.79,0.93]），窗口要包得住那一档
    view: { xMin: -0.9, xMax: 1.15, yMin: -0.95, yMax: 0.95 },
  },
  // ---------- 计算机科学（补充） ----------
  {
    id: 'cache-hit', title: '缓存：至少命中一次的概率', cat: 'cs', kind: 'cartesian',
    // 访问 n 次、单次命中率 p：至少命中一次的概率 1 - (1-p)^n
    // （注意这不是「命中率」本身 —— 命中率恒为 p，期望命中次数是 px）
    texts: ['1 - (1 - p)^{x}'],
    params: { p: { v: 0.2, min: 0.05, max: 0.9, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 30, yMin: -0.05, yMax: 1.05 },
  },
  {
    id: 'net-transfer', title: '网络传输时间', cat: 'cs', kind: 'cartesian',
    // 总耗时 = (包头 S + 数据 D·x) / 带宽 B
    // （x 是数据单元数，D 是每单元的数据量：一条消息只付一次包头）
    texts: ['\\frac{S + D x}{B}'],
    params: {
      S: { v: 100, min: 0, max: 2000, animOn: true },
      D: { v: 40, min: 1, max: 500 },
      B: { v: 100, min: 1, max: 1000 },
    },
    anim: { duration: 7 },
    // 动画动的是 S 而不是 B：B 只是把整条曲线同比缩放，而 y 窗口是 autoY
    // （也跟着同比缩放），动画播起来画面一模一样；包头占比变了，
    // 曲线才真的换了个形状
    view: { xMin: 0, xMax: 50 },
  },
  {
    id: 'recursion-blowup', title: '递归的指数爆炸', cat: 'cs', kind: 'cartesian',
    // 朴素递归的调用次数是 2^n，与线性做法天差地别
    texts: ['2^{x}', 'x'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 12, yMin: -2, yMax: 4200 },
  },
  {
    id: 'gradient-descent', title: '梯度下降轨迹', cat: 'cs', kind: 'parametric',
    // 带动量的梯度下降在 y = x²/2 上的相图（画的是 (x_k, x_{k-1})）：
    //   v_{k+1} = β·v_k − η·x_k，x_{k+1} = x_k + v_{k+1}
    //   ⇒ x_{k+1} = (1+β−η)·x_k − β·x_{k-1}
    // 取 β = η = 1/2 时特征根是 (1±i)/2：每步绕原点转 45°、同时缩到 1/√2，
    // 于是相图画出一条螺旋线，螺旋着收进极小点 (0,0)
    // 闭式解（t 为迭代步数）：
    //   x_k   = 2^(−t/2)·(cos(πt/4) + sin(πt/4))
    //   x_{k−1} = 2·2^(−t/2)·sin(πt/4)
    // （与逐步递推核对过，最大偏差 1.1e-16）
    //
    // 此前写的是 cos(t)e^{−t}, sin(t)e^{−t}：那只是任意一条阻尼螺旋，
    // 不是任何梯度下降的轨迹（注释说的「在 y=x² 上做梯度下降」与公式无关）
    texts: [
      '2^{-t / 2}\\left(\\cos(\\frac{\\pi t}{4}) + \\sin(\\frac{\\pi t}{4})\\right)',
      '2 \\cdot 2^{-t / 2} \\sin(\\frac{\\pi t}{4})',
    ],
    params: {},
    anim: { duration: 8 },
    tDomain: [0, 8],
    // 螺旋的半径从 1 缩到 0.06，窗口按它包住（x、y 的取值范围都是 ±1.1）
    view: { xMin: -0.4, xMax: 1.2, yMin: -0.4, yMax: 1.2 },
  },
  // ---------- 特殊函数与分段（补充） ----------
  {
    id: 'sign-fn', title: '符号函数', cat: 'special', kind: 'cartesian',
    texts: ['\\operatorname{sign}(x)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4, yMin: -1.3, yMax: 1.3 },
  },
  {
    id: 'heaviside', title: '单位阶跃', cat: 'special', kind: 'cartesian',
    // (1 + sign x)/2：sign(0) = 0，所以 x = 0 处取 1/2 ——
    // 这是 H(0) = 1/2 的对称约定，不是 bug
    texts: ['\\frac{1 + \\operatorname{sign}(x)}{2}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -4, xMax: 4, yMin: -0.2, yMax: 1.2 },
  },
  {
    id: 'soft-step', title: '平滑阶跃（tanh）', cat: 'special', kind: 'cartesian',
    // k 越大越接近真正的阶跃：数字电路里用它替代不连续的开关
    texts: ['\\frac{1 + \\tanh(k x)}{2}'],
    params: { k: { v: 1, min: 0.2, max: 5, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -6, xMax: 6, yMin: -0.05, yMax: 1.05 },
  },
  {
    id: 'factorial', title: '阶乘（含插值）', cat: 'special', kind: 'cartesian',
    texts: ['x!'],
    params: {},
    anim: { duration: 6 },
    // yClip：阶乘增长极快，x=6.5 已经到 1871 —— 冲出画面正是「增长有多快」的演示
    yClip: true,
    // x 下限取 0：math.js 的 x! 在 x < 0 时直接抛错（负数没有阶乘），
    // 留 -0.6 会让左边一小段是空白，看着像曲线断了一截。
    // 「含插值」指 Γ(x+1) 在非整数处的延拓，对 x ≥ 0 才成立
    view: { xMin: 0, xMax: 6.5, yMin: 0.5, yMax: 130, autoY: false },
  },
  {
    id: 'gamma-fn', title: 'Γ 函数', cat: 'special', kind: 'cartesian',
    texts: ['\\Gamma(x / 2 + 1)'],
    params: {},
    anim: { duration: 6 },
    // yClip：Γ 在 x=-2 处有极点，两侧的分支冲出画面是函数本身的性质
    yClip: true,
    // y 下限收到 -6：负分支最深只到 -3.54（x ≈ -3），原来的 -3.2
    // 把整条负分支切没了；上限 12 就够（正分支最大 Γ(4) = 6）
    view: { xMin: -4, xMax: 6, yMin: -6, yMax: 12, autoY: false },
  },
  {
    id: 'smooth-min', title: '光滑下界', cat: 'special', kind: 'cartesian',
    texts: ['\\frac{x - \\sqrt{x^2 + s^2}}{2}'],
    params: { s: { v: 1, min: 0.1, max: 4, animOn: true } },
    anim: { duration: 6 },
    // 不要用 loop:'pingpong'：单程折返的取值范围是「当前值 ↔ 上限」，
    // s 只会走到 [1,4]，而 s → 0 逼近硬折角 min(x,0) 恰恰是这条最该看的
    view: { xMin: -6, xMax: 6, yMin: -7, yMax: 1, autoY: false },
  },
  // ---------- 信号与波动（补充） ----------
  {
    id: 'square-wave', title: '方波（符号正弦）', cat: 'signals', kind: 'cartesian',
    texts: ['\\operatorname{sign}(\\sin(x))'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -8, xMax: 8, yMin: -1.2, yMax: 1.2 },
  },
  {
    id: 'hann-window', title: '汉宁窗', cat: 'signals', kind: 'cartesian',
    // 频谱分析里的窗函数：两端压到 0，减小频谱泄漏
    texts: ['\\frac{1 - \\cos(\\pi x)}{2}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: 0, xMax: 2, yMin: -0.05, yMax: 1.05 },
  },
  {
    id: 'tri-pulse', title: '三角脉冲', cat: 'signals', kind: 'cartesian',
    texts: ['\\max(0, 1 - \\left|x\\right|)'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -3, xMax: 3, yMin: -0.05, yMax: 1.05 },
  },
  // ---------- 经典曲线（补充） ----------
  {
    id: 'ellipse-param', title: '椭圆（参数方程）', cat: 'curves', kind: 'parametric',
    texts: ['a\\cos(t)', 'b\\sin(t)'],
    params: { a: { v: 2, min: 0.5, max: 3, animOn: true }, b: { v: 1, min: 0.3, max: 2, animOn: true } },
    anim: { duration: 7 },
    tDomain: [0, TAU],
    view: { xMin: -3.2, xMax: 3.2, yMin: -2.2, yMax: 2.2 },
  },
  {
    id: 'cathcart', title: '卡特林曲线', cat: 'curves', kind: 'parametric',
    // x = cos t/cosh t，y = sin t/cosh t
    // 半径 r = √(x²+y²) = 1/cosh t = sech t：t → ±∞ 时 r → 0，
    // 两端都旋进原点（不是「渐近于 x 轴」——那会儿曲线的两端会跑到无穷远）
    texts: ['\\frac{\\cos(t)}{\\cosh(t)}', '\\frac{\\sin(t)}{\\cosh(t)}'],
    params: {},
    anim: { duration: 8 },
    tDomain: [-4, 4],
    view: { xMin: -1.05, xMax: 1.05, yMin: -0.62, yMax: 0.62 },
  },
  {
    id: 'hypotrochoid', title: '内旋轮线', cat: 'curves', kind: 'parametric',
    texts: ['a\\cos(t) + b\\cos(2t)', 'a\\sin(t) - b\\sin(2t)'],
    params: { a: { v: 1, min: 0.3, max: 1.4 }, b: { v: 0.4, min: 0.1, max: 0.7, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, TAU * 2],
    view: { xMin: -2.2, xMax: 2.2, yMin: -2.2, yMax: 2.2 },
  },
  {
    id: 'procycloid', title: '反摆线（余摆线）', cat: 'curves', kind: 'parametric',
    // x = t + sin t，y = 1 - cos t：摆线关于水平线 y = 1 的镜像（尖点朝上）
    texts: ['t + \\sin(t)', '1 - \\cos(t)'],
    params: {},
    anim: { duration: 8 },
    tDomain: [0, TAU],
    // 与摆线同理：拱是宽扁的，等比例窗口里它缩成一条扁带
    equalAspect: false,
    view: { xMin: -0.5, xMax: 7, yMin: -0.35, yMax: 2.35 },
  },
  {
    id: 'nephroid', title: '月牙线（Nephroid）', cat: 'curves', kind: 'parametric',
    // 外摆线的一个特例：两尖点在 x 轴上，最宽处 x = ±2√2、上下各到 ±4
    texts: ['3\\cos(t) - \\cos(3t)', '3\\sin(t) - \\sin(3t)'],
    params: {},
    anim: { duration: 8 },
    tDomain: [0, TAU],
    view: { xMin: -3, xMax: 3, yMin: -4.1, yMax: 4.1 },
  },
  // ---------- 3D 曲面（补充） ----------
  {
    id: 'hemisphere', title: '半球（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['\\sqrt{9 - x^{2} - y^{2}}'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'torus', title: '圆环面（3D）', cat: 'surfaces', kind: 'surface',
    // 环半径 2、管半径 1：z = √(1 - (2 - ρ)²)，只在 ρ ∈ [1, 3] 上有值
    texts: ['\\sqrt{1 - \\left(2 - \\sqrt{x^{2} + y^{2}}\\right)^{2}}'],
    params: {},
    view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 },
  },
  {
    id: 'cone-surface', title: '圆锥面（3D）', cat: 'surfaces', kind: 'surface',
    texts: ['\\sqrt{x^{2} + y^{2}}'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'sin-cylinder', title: '正弦柱面（3D）', cat: 'surfaces', kind: 'surface',
    // 沿 y 方向不变的波形：柱面
    texts: ['a\\sin(b x)'],
    params: { a: { v: 1, min: 0.2, max: 2 }, b: { v: 2, min: 0.5, max: 6, animOn: true } },
    anim: { duration: 7 },
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'fisher-sphere', title: '费马球（3D）', cat: 'surfaces', kind: 'surface',
    // z = 1/√(1 + x² + y²)：正方形采样域里的「球面」
    texts: ['\\frac{1}{\\sqrt{1 + x^{2} + y^{2}}}'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'petal-surface', title: '极坐标花瓣面（3D）', cat: 'surfaces', kind: 'surface',
    // z = cos(3θ)·(1 - r/4)：三瓣的锥形曲面
    texts: ['\\cos(3\\operatorname{atan2}(y, x))\\left(1 - \\frac{\\sqrt{x^{2} + y^{2}}}{4}\\right)'],
    params: {},
    view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 },
  },
  // __TAIL__
];
