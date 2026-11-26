// 预设清单（第四批）
//
// 第二轮盘点后的补漏：前三批把「最常被画出来」的曲线补齐了，
// 这一批补的是**常用公式/模型**里还欠着的那些（多为教科书里一学就要会、
// 但画廊里一直没有的那些）：
//   几何级数部分和、Stirling 近似、连分数、差商、隐函数求导、线性近似、
//   帕累托分布、贝叶斯更新、马尔可夫不动点、最大值分布（VaR）、Box-Cox、
//   Weibull 生存函数、最小二乘残差、频移性质、共振曲线、阿姆达尔定律、
//   TCP 吞吐、BFS 节点数、反应动力学、范特霍夫溶解度、酶的 pH 依赖性、
//   菲利普斯曲线、货币乘数、组合波动率、斜抛轨迹、卡诺效率、康普顿散射、
//   库仑力与电势、L1 正则化、标准化、椭圆抛物面、单叶双曲面。
//
// 与前三批同样的约定（见 presets-extra.js / presets-extra2.js 顶部）：
//   id / title / cat / kind / texts / params / anim / view / view3 / tDomain / yClip。
//
// 老规矩，踩过的坑写在前面：
//   ① 参数名后面紧跟「(」会被当成函数调用 → 乘号一律显式写「\cdot」或「\,」。
//   ② 动画参数的取值是连续插值的 → 整数指数的公式（x^n）不能配负半轴，
//      也不能把 n 放在会被插值到 0 的位置（1/λ 那类除法）。
//   ③ 该当自变量的量写成 x，参数留给滑块 —— 反过来的话曲线会退化成一条直线。
//   ④ LaTeX 通道里裸写的多字母词按「字母并置＝乘积」拆开：p_opt 变成
//      「p 带下标 opt」、d_H 变成「d 带下标 H」，多字母参数名一律不认。
//      参数名只能用单个字母，或写成 \命令（\alpha、\delta、\kappa…）。
//      （另：tau 是内置常量 2π，当参数名会让滑块彻底失灵。）

const TAU = Math.PI * 2;

export const EXTRA_PRESETS3 = [
  // ---------- 数学与定理（补充） ----------
  {
    id: 'geom-series', title: '几何级数的部分和', cat: 'math', kind: 'cartesian',
    // 1 + x + x² + … + xⁿ⁻¹ = (1−xⁿ)/(1−x)：项数越多越贴近 1/(1−x)，
    // 这就是 |x|<1 时几何级数收敛到 1/(1−x) 的来历
    texts: ['\\frac{1 - x^{n}}{1 - x}', '\\frac{1}{1 - x}'],
    params: { n: { v: 3, min: 1, max: 20, step: 1, animOn: true } },
    anim: { duration: 8 },
    // x 只取正半轴：n 在动画里是连续插值的，负底数配非整数指数会整段变 NaN
    view: { xMin: 0.05, xMax: 0.95 },
  },
  {
    id: 'stirling', title: 'Stirling 近似与阶乘的对数', cat: 'math', kind: 'cartesian',
    // ln(n!) ≈ ½ln(2πn) + n·ln n − n：估算巨大阶乘的标准手法
    texts: ['\\ln(\\Gamma(x + 1))', '\\frac{1}{2}\\ln(2 \\pi x) + x\\ln(x) - x'],
    params: {},
    anim: { duration: 7 },
    // x 下限收到 1：Stirling 近似只对 n 充分大才准，x=0.5 时误差近 0.15，
    // 看着像「公式错了」；从 1 起误差才小到可以放心对比
    view: { xMin: 1, xMax: 12 },
  },
  {
    id: 'continued-fraction', title: '连分数逼近 1/φ', cat: 'math', kind: 'cartesian',
    // 连分数 [0; 1, 1, 1, …]：层数越深，值越贴近 1/φ ≈ 0.618034。
    // 三条曲线分别是 4 / 8 / 12 层，第四条是极限 1/φ 的水平线 ——
    // 4 层的渐近线还是 2/3（≈0.667），8 层已到 13/21（≈0.619），
    // 12 层几乎就贴在 1/φ 上了（差 2×10⁻⁵）。
    // 之前画的是「固定 4 层」的式子，标题说的逼近根本没发生。
    texts: [
      '\\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + x}}}}',
      '\\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + x}}}}}}}}',
      '\\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + x}}}}}}}}}}}}',
      '\\frac{\\sqrt{5} - 1}{2}',
    ],
    params: {},
    anim: { duration: 7 },
    // y 窗口收到 1/φ 附近：四条曲线全在 [0.600, 0.662] 这一小段里，
    // 开到 [0,1] 的话它们会挤成一条线，看不出「层数越深越贴近 1/φ」
    view: { xMin: 0, xMax: 20, yMin: 0.595, yMax: 0.668, autoY: false },
  },
  // ---------- 微积分（补充） ----------
  {
    id: 'difference-quotient', title: '导数的定义（差商）', cat: 'calc', kind: 'cartesian',
    // (sin(x+h) − sin x)/h → cos x：h 越小越贴近切线斜率，
    // 也顺带演示了浮点相减的「灾难性抵消」
    texts: ['\\frac{\\sin(x + h) - \\sin(x)}{h}', '\\cos(x)'],
    params: { h: { v: 0.5, min: 0.01, max: 2, animOn: true } },
    anim: { duration: 8 },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'implicit-deriv', title: '隐函数求导（圆的切线斜率）', cat: 'calc', kind: 'cartesian',
    // 圆 x²+y²=1，上半支 y=√(1−x²)：切线斜率 dy/dx = −x/y = −x/√(1−x²)
    // 靠近端点时斜率冲出画面
    // 符号要留意：y 取的是上半支（正的 √），所以 −x/y 是 −x/√(1−x²)，
    // 写成 +x/√(1−x²) 就成了斜率的相反数（那条曲线是下半支圆的斜率）
    texts: ['\\sqrt{1 - x^{2}}', '-\\frac{x}{\\sqrt{1 - x^{2}}}'],
    params: {},
    anim: { duration: 7 },
    yClip: true,
    view: { xMin: -0.98, xMax: 0.98, yMin: -3, yMax: 3, autoY: false },
  },
  {
    id: 'linear-approx', title: '微分与线性近似', cat: 'calc', kind: 'cartesian',
    // f(x) ≈ f(a) + f′(a)(x−a)：在 a 附近用切线代替曲线，误差是二阶的
    texts: ['e^{x}', 'e^{a}(1 + x - a)'],
    params: { a: { v: 0, min: -2, max: 2, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -3, xMax: 3 },
  },
  // ---------- 概率与统计（补充） ----------
  {
    id: 'prob-pareto', title: '帕累托分布（幂律尾部）', cat: 'prob', kind: 'cartesian',
    // f(x) = α·m^α / x^(α+1)（x ≥ m）：财富、销售量的重尾分布，
    // α 越小尾巴越重（「二八法则」的连续版）。
    // 支撑集是 x ≥ m —— 低于 m 处密度为 0，不加守卫的话 m 调到 3
    // 而窗口从 1 起，曲线会在 x<m 的地方画出一条本不该有的尖峰
    texts: ['\\begin{cases} \\frac{\\alpha m^{\\alpha}}{x^{\\alpha + 1}} & \\text{若 } x \\geq m \\\\ 0 & \\text{否则} \\end{cases}'],
    params: {
      alpha: { v: 2, min: 1, max: 6, animOn: true },
      m: { v: 1, min: 0.2, max: 3 },
    },
    anim: { duration: 7 },
    view: { xMin: 1, xMax: 20 },
  },
  {
    id: 'prob-bayes', title: '贝叶斯更新：先验 × 似然', cat: 'prob', kind: 'cartesian',
    // 先验 N(m₀,s₀²)、似然 N(m₁,s₁²)：两条曲线相乘（未归一化）就是后验的形状
    texts: [
      '\\exp(-\\frac{(x - m_0)^{2}}{2 s_0^{2}})',
      '\\exp(-\\frac{(x - m_1)^{2}}{2 s_1^{2}})',
      '\\exp(-\\frac{(x - m_0)^{2}}{2 s_0^{2}} - \\frac{(x - m_1)^{2}}{2 s_1^{2}})',
    ],
    params: {
      m_0: { v: -1, min: -3, max: 3 },
      s_0: { v: 1, min: 0.2, max: 3 },
      m_1: { v: 1, min: -3, max: 3, animOn: true },
      s_1: { v: 1, min: 0.2, max: 3 },
    },
    anim: { duration: 7 },
    view: { xMin: -5, xMax: 5 },
  },
  {
    id: 'prob-markov', title: '马尔可夫链：转移映射与不动点', cat: 'prob', kind: 'cartesian',
    // 两状态链：p → a·p + b·(1−p)。映射曲线与对角线 y=x 的交点就是平稳分布
    texts: ['x\\,a + (1 - x)\\,b', 'x'],
    params: {
      a: { v: 0.9, min: 0.5, max: 0.99 },
      b: { v: 0.2, min: 0.05, max: 0.9, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 1 },
  },
  {
    id: 'prob-max-dist', title: 'n 个样本的最大值（VaR 的分布）', cat: 'prob', kind: 'cartesian',
    // F_max(x) = Φ(x)ⁿ：n 越大，最大值越往右移 ——
    // 金融里的 VaR 对应的就是这类极值分布在给定分位点上的取值
    texts: ['\\left(\\frac{1}{2}(1 + \\operatorname{erf}(x / \\sqrt{2}))\\right)^{n}'],
    params: { n: { v: 2, min: 1, max: 20, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'prob-boxcox', title: 'Box-Cox 变换', cat: 'prob', kind: 'cartesian',
    // (x^λ−1)/λ：λ→0 时趋于 ln x。把偏态数据拉回正态的常用变换
    texts: ['\\frac{x^{\\lambda} - 1}{\\lambda}', '\\ln(x)'],
    params: { lambda: { v: 0.5, min: 0.2, max: 2, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.05, xMax: 8 },
  },
  {
    id: 'prob-weibull-survival', title: '生存函数：Weibull 的可靠度', cat: 'prob', kind: 'cartesian',
    // S(t) = e^(−(t/λ)^k)：与 pdf 那条互补 —— 概率密度讲「多密」，
    // 生存函数讲「还剩多少」
    texts: ['e^{-(x / \\lambda)^{k}}'],
    params: {
      k: { v: 2, min: 0.5, max: 5, animOn: true },
      lambda: { v: 3, min: 0.5, max: 6 },
    },
    anim: { duration: 7 },
    view: { xMin: 0.05, xMax: 12 },
  },
  {
    id: 'prob-least-squares', title: '最小二乘：残差平方和', cat: 'prob', kind: 'cartesian',
    // 两个数据点 (1, p) 与 (2, q)，直线 y = a + b·x；
    // 残差平方和 SSE(b) = (p − a − b)² + (q − a − 2b)² 关于 b 是一条抛物线，
    // 最低点的横坐标 b* = (p + 2q − 3a)/5 正是最小二乘拟合出的斜率
    //
    // 此前写的是 (y − a − b x)²：那是「一个点到一条直线的残差平方」，
    // 关于 x 的最低点在 x = (y−a)/b（直线正好穿过该点的位置），
    // 与「最佳拟合的斜率」无关 —— 注释说的与画的不是一回事
    texts: ['(p - a - x)^{2} + (q - a - 2 x)^{2}'],
    params: {
      p: { v: 1, min: -3, max: 3, animOn: true },
      q: { v: 3, min: -3, max: 3 },
      a: { v: 0, min: -3, max: 3 },
    },
    anim: { duration: 7 },
    // 横轴是待定的斜率 b，最低点落在 b* ∈ [-3.6, 3.6]
    view: { xMin: -4, xMax: 4 },
  },
  // ---------- 信号与波动（补充） ----------
  {
    id: 'spectrum-shift', title: '频移性质：脉冲频谱的平移', cat: 'signals', kind: 'cartesian',
    // 频域里沿频率轴平移 f₀（等价于时域乘 e^{j2πf₀t}）：
    // 时移 x(t−t₀) 并不挪动频谱，只在频谱上乘一个相位因子 e^{−jωt₀}
    // x = 0 与 x = f₀ 处原式都是 0/0（两个脉冲的峰顶各被挖了个洞），
    // 用 cases 补成 1（极限值）
    texts: [
      '\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{\\sin(\\pi x)}{\\pi x} & \\text{否则} \\end{cases}',
      '\\begin{cases} 1 & \\text{若 } x = f_0 \\\\ \\frac{\\sin(\\pi (x - f_0))}{\\pi (x - f_0)} & \\text{否则} \\end{cases}',
    ],
    // f_0 的上限收到 5：上限 8 时脉冲中心正好落在窗口右边缘，一半在画面外
    params: { f_0: { v: 3, min: 0.5, max: 5, animOn: true } },
    anim: { duration: 8 },
    view: { xMin: -8, xMax: 8 },
  },
  {
    id: 'resonance-curve', title: '二阶系统的共振曲线', cat: 'signals', kind: 'cartesian',
    // |H(jω)| = 1/√((1−ω²)² + (2rω)²)（ω_n 取 1）：
    // 阻尼比 r 小于 1/√2 时在 ω = √(1−2r²) 处出现共振峰，峰高 1/(2r√(1−r²))
    // （此前把 (1−ω²) 写成了 (1−r²)：那条曲线在 ω=0 处最大、
    //  随 ω 单调下降，根本没有共振峰）
    texts: ['\\frac{1}{\\sqrt{(1 - x^{2})^{2} + (2 r x)^{2}}}'],
    params: { r: { v: 0.1, min: 0.1, max: 0.95, animOn: true } },
    anim: { duration: 7 },
    // y 窗口写死（0~5.5）：autoY 会让共振峰永远顶到画面上沿，
    // 「阻尼越小峰越高」这件事反而看不出来。
    // 整个参数范围内最高的一点点是 r = 0.1 时的 1/(2r√(1−r²)) = 5.03
    // （r = 0.95 已经过了 1/√2，没有峰，x = 0 处就是 1），
    // 窗口留一点余量即可 —— 开到 11 的话峰值只占画面高度的 46%
    view: { xMin: 0, xMax: 4, yMin: 0, yMax: 5.5, autoY: false },
  },
  // ---------- 计算机科学（补充） ----------
  {
    id: 'amdahl', title: '阿姆达尔定律：并行能快多少', cat: 'cs', kind: 'cartesian',
    // 加速比 S(n) = 1/((1−p) + p/n)：可并行部分 p 不到 1，再多的核也白搭。
    // x 就是核数 n —— 公式里必须出现 x：之前写的是 1/((1−p) + p/n) 而 n 是
    // 参数，式子里没有 x，画出来是一条与横轴无关的平线（看着像加载失败）。
    texts: ['\\frac{1}{(1 - p) + p / x}'],
    params: {
      p: { v: 0.5, min: 0, max: 0.99, animOn: true },
    },
    anim: { duration: 7 },
    // y 交给 autoY：p 越小加速比越贴近 1，窗口跟着数据走才不会半屏是空的
    view: { xMin: 1, xMax: 32 },
  },
  {
    id: 'tcp-throughput', title: 'TCP 吞吐量：窗口 ÷ RTT', cat: 'cs', kind: 'cartesian',
    // 吞吐 = 窗口 / 往返时延，但受链路速率 C 限制：x 即 RTT。
    // 加上这个上限，窗口开大时曲线会「顶到天花板」而不是无限往上走，
    // 动画里才看得出「窗口再大也没用，瓶颈在链路」
    texts: ['\\min(\\frac{w}{x}, C)'],
    params: { w: { v: 64, min: 8, max: 1024, animOn: true }, C: { v: 10000, min: 1000, max: 50000 } },
    anim: { duration: 7 },
    view: { xMin: 0.005, xMax: 0.5 },
  },
  {
    id: 'bfs-nodes', title: '满二叉树里 BFS 访问的节点数', cat: 'cs', kind: 'cartesian',
    // 满二叉树里 BFS 走完 k 层要访问 2^k−1 个节点：层数对节点数是指数关系
    texts: ['2^{x} - 1'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 15 },
  },
  // ---------- 化学与生物（补充） ----------
  {
    id: 'kinetics-order', title: '反应动力学：一级与二级', cat: 'chem', kind: 'cartesian',
    // 一级反应 e^(−kt)、二级反应 1/(1+kt)：半衰期一个与浓度无关，一个有关
    texts: ['e^{-k x}', '\\frac{1}{1 + k x}'],
    params: { k: { v: 0.5, min: 0.1, max: 2, animOn: true } },
    anim: { duration: 7 },
    // k 的下限收到 0.1：一级半衰期 ln2/k = 6.9、二级半衰期 1/k = 10，
    // 下限 0.05 时半衰期是 13.9 / 20，全都落在 x=12 的窗口之外，
    // 「半衰期」这个看点永远看不见
    view: { xMin: 0, xMax: 12 },
  },
  {
    id: 'vanthoff-solubility', title: '溶解度积与温度（范特霍夫方程，ln K）', cat: 'chem', kind: 'cartesian',
    // ln K = −ΔH/(RT) + ΔS/R：吸热反应的溶解度随温度上升。
    // 画的是 ln K（对 K 取对数）：K 本身横跨十几个数量级，
    // 直接画 K 那条曲线在画面上根本看不出随温度的变化；
    // 取了对数之后它是一条直线，斜率就是 −ΔH/R
    // 焓变用 H、熵变用 S —— LaTeX 通道里 d_H 会被当成「d 带下标 H」，
    // 多字母参数名一律不认（详见文件头的约定）
    texts: ['-\\frac{H}{8.314 x} + \\frac{S}{8.314}'],
    params: {
      H: { v: 15000, min: 5000, max: 40000 },
      S: { v: 60, min: 20, max: 150, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 200, xMax: 500 },
  },
  {
    id: 'enzyme-ph', title: '酶活性的 pH 依赖性', cat: 'chem', kind: 'cartesian',
    // 最适 pH 两侧活性骤降：活性对 pH 的依赖是个倒 U 形。
    // 最适 pH 用 p（p_opt 会被拆成 p 带下标 opt）
    texts: ['\\frac{1}{1 + \\left(\\frac{x - p}{w}\\right)^{2}}'],
    params: {
      p: { v: 6.5, min: 2, max: 9, animOn: true },
      w: { v: 2, min: 0.5, max: 3 },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 14 },
  },
  // ---------- 经济与金融（补充） ----------
  {
    id: 'phillips', title: '菲利普斯曲线：通胀与失业', cat: 'econ', kind: 'cartesian',
    // π = π* − α(u − u*)：失业率越高，通胀越低（短期权衡）。
    // 横轴是失业率 u，所以自变量写 x；π* 与 u* 用单字母 a / b
    // （p_star、u_star 这样的多字母名会被 LaTeX 通道拆开）
    texts: ['a - \\alpha (x - b)'],
    params: {
      a: { v: 0.03, min: 0, max: 0.1 },
      b: { v: 0.05, min: 0, max: 0.15 },
      alpha: { v: 0.5, min: 0, max: 2, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 0.2 },
  },
  {
    id: 'money-multiplier', title: '货币乘数', cat: 'econ', kind: 'cartesian',
    // 1/(准备金率 + 现金漏出)：准备金率 10% 时基础货币能派生出十倍货币
    texts: ['\\frac{1 + c}{x + c}'],
    params: { c: { v: 0, min: 0, max: 0.5, animOn: true } },
    anim: { duration: 7 },
    // x 收到 0.02~0.3：准备金率 0.5% 时乘数是 200，5%~20% 这段有意思的
    // 区间全挤在最左边
    view: { xMin: 0.02, xMax: 0.3 },
  },
  {
    id: 'portfolio-vol', title: '两资产组合的波动率', cat: 'econ', kind: 'cartesian',
    // σ_p(w) = √(w²σ₁² + (1−w)²σ₂² + 2w(1−w)ρσ₁σ₂)：
    // 最低点就是最小方差组合（x 即权重 w）
    texts: ['\\sqrt{x^{2} \\sigma_1^{2} + (1 - x)^{2} \\sigma_2^{2} + 2 x (1 - x) \\rho \\sigma_1 \\sigma_2}'],
    params: {
      sigma_1: { v: 0.2, min: 0.02, max: 0.6 },
      sigma_2: { v: 0.3, min: 0.02, max: 0.6 },
      rho: { v: 0.3, min: -0.9, max: 0.9, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 1 },
  },
  // ---------- 物理（补充） ----------
  {
    id: 'projectile', title: '抛体轨迹（斜抛）', cat: 'physics', kind: 'cartesian',
    // y = x·tanθ − g·x²/(2v²cos²θ)：θ 决定射程与最高点，v 决定尺度
    //
    // θ 的滑块范围是 25~65、初值 45 —— 那是「度」，不是弧度。
    // 但 tan/cos 吃的是弧度：直接写 tan(θ) 时 θ=45 被当成 45 弧度
    // （≡ 58.3°），画出来的射程与最高点都不是滑块上那个角度。
    // 乘 π/180 把度换算成弧度：tan(θ·π/180)、cos²(θ·π/180)
    texts: ['x \\tan(\\theta \\pi / 180) - \\frac{g x^{2}}{2 v^{2} \\cos^{2}(\\theta \\pi / 180)}'],
    params: {
      theta: { v: 45, min: 25, max: 65, animOn: true },
      v: { v: 20, min: 15, max: 25 },
      g: { v: 9.8, min: 9, max: 10.5 },
    },
    anim: { duration: 8 },
    // x 收到 55：默认 v=20、θ=45° 时射程 R = v²sin2θ/g = 40.8 m，
    // 顶点 (20.4, 10.2) —— 窗口只到 30 的话落地点永远在画面外，
    // 「抛物线落地」这个关键特征看不到
    view: { xMin: 0, xMax: 55 },
  },
  {
    id: 'carnot-efficiency', title: '卡诺效率：1 − Tc/Th', cat: 'physics', kind: 'cartesian',
    // 两条等温线之间的温差越大效率越高，但永远卡在 100% 以下。
    // x 是冷端温度 Tc（K），必须小于热端温度 T_h
    texts: ['1 - \\frac{x}{T_h}'],
    params: { T_h: { v: 600, min: 350, max: 900, animOn: true } },
    anim: { duration: 7 },
    // x 用开尔文（100~350）：原来写成 0~1，效率恒在 0.997~1 之间，
    // 「永远卡在 100% 以下」这个要点根本看不出来
    view: { xMin: 100, xMax: 350 },
  },
  {
    id: 'compton', title: '康普顿散射：波长偏移', cat: 'physics', kind: 'cartesian',
    // Δλ = 2.426(1 − cos θ) pm：电子的康普顿波长，正碰时偏移最大
    texts: ['2.426\\,(1 - \\cos(x))'],
    params: {},
    anim: { duration: 7 },
    // x 收到 π：偏移的最大值在 θ = π（背散射）处，是 2×2.426 = 4.85 pm，
    // 只画到 π/2 就只能看到一半
    view: { xMin: 0, xMax: 3.14159 },
  },
  {
    id: 'coulomb', title: '库仑力与电势', cat: 'physics', kind: 'cartesian',
    // F = kq/x²、V = kq/x：同一个 kq，力比电势多一个 1/x。
    // k = 8.99×10⁹ N·m²/C²，这里把 10⁹ 提出来写进 8.99，
    // 所以 x 以 m 计、q 以 C 计、纵轴的力是 10⁹ N（电势是 10⁹ V）
    texts: ['\\frac{8.99 q}{x^{2}}', '\\frac{8.99 q}{x}'],
    params: { q: { v: 1, min: 0.2, max: 5, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.5, xMax: 5 },
  },
  // ---------- 机器学习（补充） ----------
  {
    id: 'ml-l1-lasso', title: 'L1 正则化（Lasso）', cat: 'ml', kind: 'cartesian',
    // 与岭回归的 L2 罚项对照：L1 的拐角会把解推到坐标轴上（系数正好为 0）
    texts: ['\\frac{1}{2}(x - w_0)^{2} + \\lambda \\left|x\\right|'],
    params: {
      w_0: { v: 1, min: -2, max: 2 },
      lambda: { v: 0.2, min: 0, max: 2, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'ml-standardize', title: '标准化前后的分布', cat: 'ml', kind: 'cartesian',
    // 减去均值、除以标准差：同一份数据换个刻度，形状不变、位置归零。
    // 第一条是标准化之后的结果（均值 0、方差 1），
    // 第二条是标准化之前（均值 m、标准差 s）—— 两条都带归一化因子，
    // 面积都是 1（此前第一条少了 1/√(2π)、第二条少了 1/(s√(2π))，
    // 两条画出来根本不在一个量级上，「形状不变、位置归零」反而看不出来）
    texts: ['\\frac{1}{\\sqrt{2 \\pi}} e^{-x^{2}/2}', '\\frac{1}{s \\sqrt{2 \\pi}} e^{-\\left(\\frac{x - m}{s}\\right)^{2}/2}'],
    params: {
      m: { v: 2, min: -2, max: 4, animOn: true },
      s: { v: 1.5, min: 0.3, max: 3 },
    },
    anim: { duration: 7 },
    view: { xMin: -5, xMax: 9 },
  },
  // ---------- 3D 曲面（补充） ----------
  {
    id: 'elliptic-paraboloid', title: '椭圆抛物面', cat: 'surfaces', kind: 'surface',
    // z = x²/a² + y²/b²：开口向上的碗，两个方向的曲率可以不同。
    // b 参与动画：两个方向的「胖瘦」一起变才看得出这是个椭圆抛物面
    texts: ['\\frac{x^{2}}{a^{2}} + \\frac{y^{2}}{b^{2}}'],
    params: {
      a: { v: 2, min: 0.5, max: 4 },
      b: { v: 3, min: 0.5, max: 4, animOn: true },
    },
    anim: { duration: 7 },
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'hyperboloid', title: '单叶双曲面（3D）', cat: 'surfaces', kind: 'surface',
    // z = c·√(x²/a² + y²/b² − 1)：单叶双曲面 x²/a² + y²/b² − z²/c² = 1 的上半支
    //
    // 此前写的是 √(x² − y²)，那是 z² = x² − y² ⟺ x² = y² + z²，
    // 也就是一个「圆锥」（顶点在原点、张开角 90°），不是双曲面：
    // 圆锥沿 x 轴收成一个尖点，双曲面则是在 z=0 处有一个「腰带」状的最小半径
    //
    // 单叶双曲面的 x/y 半径随 |z| 增大而增大，所以拿 z 当函数画不出来
    // （同一个 (x,y) 对应两个 z）。要画成高度场只能取上半支：
    //   z = c·√(x²/a² + y²/b² − 1)，定义域是 x²/a² + y²/b² ≥ 1
    // 即中间留一个洞（正是「收腰」的位置），z 从腰上往上张
    texts: ['\\sqrt{\\frac{x^{2}}{9} + \\frac{y^{2}}{4} - 1}'],
    params: {},
    // 采样域开到 x ±8、y ±5：原来的 ±4 里 z 最高只有 0.75，
    // 画面上是一圈贴地的薄边，「收腰 + 张开」的形态完全看不出来
    view3: { xMin: -8, xMax: 8, yMin: -5, yMax: 5 },
  },
];
