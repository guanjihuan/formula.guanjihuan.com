// 预设清单（第三批）
//
// 背景：前两批（state.js / presets-extra.js）把「教科书里最常被画出来的那批」
// 覆盖得差不多了，这一批补的是**还查得到、但当时漏掉**的常用公式与函数：
// 圆锥曲线、根函数族、链式法则、洛必达、二项/几何/对数正态/韦布尔/伽马/
// t 分布、采样混叠、调频、排队论、缺页率、能斯特、哈迪-温伯格、CAPM、
// Black-Scholes、多普勒、斯涅尔、德布罗意、范德瓦耳斯、超椭圆、椭球面……
//
// 与前两批同样的约定（详见 presets-extra.js 顶部）：
//   id / title / cat / kind / texts / params / anim / view / view3 / tDomain / yClip；
//   由 state.js 用 PRESETS.push(...EXTRA_PRESETS2) 合进总表。
//
// 三条容易踩的坑，写之前先记住：
//   ① 参数名后面紧跟「(」会被当成函数调用（p(1-p) → 未知函数 p）：
//      乘号一律写显式的「\cdot」或「\,」。
//   ② 画布上每个分类的条目顺序 = 数组里的先后（按「常用程度」排），
//      所以每组的第一条要是那组最常被用的例子。
//   ③ 曲线的「自变量」永远是 x（极坐标/参数方程是 t），
//      所以像「CAPM 的 β」「排队论的利用率」这类公式里，
//      该当自变量的量就写成 x，参数留给滑块。

const TAU = Math.PI * 2;

export const EXTRA_PRESETS2 = [
  // ---------- 基础函数（补充） ----------
  {
    id: 'sec-csc', title: '正割与余割（倒数三角函数）', cat: 'basic', kind: 'cartesian',
    // sec x = 1/cos x、csc x = 1/sin x：两条曲线在各自的奇点处发散，
    // 窗口故意只收中间一段 —— 冲出画面的那两支正是这个例子的看点
    texts: ['\\frac{1}{\\cos(x)}', '\\frac{1}{\\sin(x)}'],
    params: {},
    anim: { duration: 7 },
    yClip: true,
    view: { xMin: -4.4, xMax: 4.4, yMin: -2.2, yMax: 2.2, autoY: false },
  },
  {
    id: 'root-family', title: '根函数族（1/n 次方）', cat: 'basic', kind: 'cartesian',
    // 偶次根只在 x ≥ 0 上有值（另一半画不出来，是数学事实不是 bug）；
    // 奇次根（∛x、⁵√x）在 x < 0 上其实也有实值，只是被窗口收掉了
    texts: ['\\sqrt{x}', '\\sqrt[3]{x}', '\\sqrt[5]{x}'],
    params: {},
    anim: { duration: 7 },
    // x 下限取 0：偶次根在 x<0 上没有实值，左半边整片是空的；
    // 根号族的差别在「根越低越平」——x≥0 这一段就够看出三者的陡缓
    view: { xMin: 0, xMax: 2.2 },
  },
  {
    id: 'power-law', title: '幂律函数', cat: 'basic', kind: 'cartesian',
    // x^a：a 越大越「陡」，a < 1 时在 0 附近有无穷大的斜率（Zipf 定律那一族）
    texts: ['x^{a}'],
    params: { a: { v: 1.5, min: 0.2, max: 3, animOn: true } },
    anim: { duration: 7 },
    // x 下限收到 0.03：a < 1 时在 0 附近有无穷大的斜率（Zipf 定律那一族），
    // 下限 0.1 时那条竖直切线看不到
    view: { xMin: 0.03, xMax: 6 },
  },
  {
    id: 'clamp-fn', title: '限幅（钳位）函数', cat: 'basic', kind: 'cartesian',
    // 把输入夹在 [−1, 1] 里：信号处理与数值计算里最常见的一步「削峰」
    texts: ['\\begin{cases} -1 & \\text{若 } x < -1 \\\\ x & \\text{若 } x \\le 1 \\\\ 1 & \\text{否则} \\end{cases}'],
    params: {},
    anim: { duration: 6 },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'conic-curves', title: '圆锥曲线（椭圆 / 双曲线 / 抛物线）', cat: 'basic', kind: 'cartesian',
    // 椭圆 x²/4 + y² = 1（上下两支）、双曲线 y² − x²/4 = 1（上下两支）、
    // 抛物线 y = x²/4 —— 圆锥曲线的三种类型。
    // 上下两支都画：只画上半支时看到的是「一个穹顶 + 两截残根」，
    // 认不出那是椭圆和双曲线
    texts: [
      '\\sqrt{1 - \\frac{x^{2}}{4}}', '-\\sqrt{1 - \\frac{x^{2}}{4}}',
      '\\sqrt{\\frac{x^{2}}{4} - 1}', '-\\sqrt{\\frac{x^{2}}{4} - 1}',
      '\\frac{x^{2}}{4}',
    ],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -3, xMax: 3 },
  },
  // ---------- 常用函数（补充） ----------
  {
    id: 'gauss-lorentz', title: '高斯与洛伦兹（尖峰厚尾）', cat: 'views', kind: 'cartesian',
    // 两条都是归一化过的密度（积分都是 1）：高斯衰减极快，洛伦兹是幂律厚尾
    texts: ['\\frac{1}{\\sqrt{\\pi}} e^{-x^{2}}', '\\frac{1}{\\pi (1 + x^{2})}'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -5, xMax: 5 },
  },
  // ---------- 微积分（补充） ----------
  {
    id: 'chain-rule', title: '链式法则', cat: 'calc', kind: 'cartesian',
    // d/dx·sin(x²) = 2x·cos(x²)：外层正弦套内层平方，导数是两处因子相乘
    texts: ['\\sin(x^{2})', '2x\\cos(x^{2})'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -2, xMax: 2 },
  },
  {
    id: 'product-rule', title: '乘积法则', cat: 'calc', kind: 'cartesian',
    // d/dx·(sin x·cos x) = cos²x − sin²x：两条曲线的交点就是导数为零的位置
    texts: ['\\sin(x)\\cos(x)', '\\cos^{2}(x) - \\sin^{2}(x)'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -3, xMax: 3 },
  },
  {
    id: 'lhopital', title: '洛必达法则（0/0 型极限）', cat: 'calc', kind: 'cartesian',
    // sin x / x 与 (eˣ−1)/x 在 x→0 处都是 0/0，极限都是 1 ——
    // 洛必达把「求极限」变成「求导」
    // x = 0 处用 cases 补上极限值（采样点数为奇数时 x=0 正好落在采样点上，
    // 不补的话两个洞就画在极限点上）
    texts: [
      '\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{\\sin(x)}{x} & \\text{否则} \\end{cases}',
      '\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{e^{x} - 1}{x} & \\text{否则} \\end{cases}',
      '1',
    ],
    params: {},
    anim: { duration: 7 },
    // x 收到 ±1.5：e^x 那条在 x=6 时已到 67，autoY 把窗口撑到 ±72，
    // sin(x)/x（幅度 ±1）和那条 y=1 的极限线就被压成贴地的细线 ——
    // 而「极限都是 1」正是这一例要讲的事
    view: { xMin: -1.5, xMax: 1.5 },
  },
  // ---------- 概率与统计（补充） ----------
  {
    id: 'prob-binomial', title: '二项分布', cat: 'prob', kind: 'cartesian',
    // n 次独立试验里成功 k 次的概率：x 即 k，n 次试验、成功率 p
    // 支撑集是 0 ≤ k ≤ n：两头都要归零
    // （x > n 处组合数没意义；x < 0 处阶乘按 Γ(x+1) 求值会得到一个
    //  很小但不为 0 的值（x = −0.5 时约 2e-4），严格说那是支撑集外的
    //  「尾巴」，不该画出来 —— 用 \land 把两个条件合起来守卫）
    // 非整数 x 处阶乘按 Γ(x+1) 求值，曲线因此是光滑的插值
    texts: ['\\begin{cases} \\frac{n!}{x!(n - x)!} p^{x} (1 - p)^{n - x} & \\text{若 } x \\geq 0 \\land x \\leq n \\\\ 0 & \\text{否则} \\end{cases}'],
    params: {
      n: { v: 10, min: 4, max: 20 },
      p: { v: 0.5, min: 0.05, max: 0.95, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 20 },
  },
  {
    id: 'prob-uniform', title: '均匀分布', cat: 'prob', kind: 'cartesian',
    // 区间 [a, b] 上处处等密度：最简单、也最能说明「密度 = 面积」的一支
    texts: ['\\begin{cases} \\frac{1}{b - a} & \\text{若 } \\left|x - \\frac{a + b}{2}\\right| < \\frac{b - a}{2} \\\\ 0 & \\text{否则} \\end{cases}'],
    params: {
      a: { v: -2, min: -4, max: 0, animOn: true },
      b: { v: 4, min: 1, max: 8 },
    },
    anim: { duration: 7 },
    // 动画动的是 a：盒子左端移动而高度自动变成 1/(b−a)，面积恒为 1
    view: { xMin: -6, xMax: 10 },
  },
  {
    id: 'prob-geometric', title: '几何分布', cat: 'prob', kind: 'cartesian',
    // 「直到第一次成功为止」的次数：每次成功的概率 p，记忆只留成功率
    texts: ['p\\,(1 - p)^{x - 1}'],
    params: { p: { v: 0.4, min: 0.05, max: 0.95, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 1, xMax: 12 },
  },
  {
    id: 'prob-t', title: '学生 t 分布', cat: 'prob', kind: 'cartesian',
    // 自由度 ν 越大越像正态；ν → 0 时尾巴厚得离谱（这正是 t 检验存在的理由）
    texts: ['\\frac{\\Gamma((\\nu + 1)/2)}{\\sqrt{\\nu \\pi} \\Gamma(\\nu/2)} \\left(1 + \\frac{x^{2}}{\\nu}\\right)^{-\\frac{\\nu + 1}{2}}'],
    params: { nu: { v: 1, min: 1, max: 30, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -6, xMax: 6 },
  },
  {
    id: 'prob-lognormal', title: '对数正态分布', cat: 'prob', kind: 'cartesian',
    // ln X 服从正态的随机变量：乘积与复利问题的标准分布（右偏、恒为正）
    texts: ['\\frac{1}{x \\sigma \\sqrt{2 \\pi}} e^{-\\frac{(\\ln(x) - \\mu)^{2}}{2 \\sigma^{2}}}'],
    params: {
      sigma: { v: 0.5, min: 0.1, max: 1.5, animOn: true },
      mu: { v: 0, min: -2, max: 2 },
    },
    anim: { duration: 7 },
    view: { xMin: 0.05, xMax: 8 },
  },
  {
    id: 'prob-weibull', title: '韦布尔分布（可靠性）', cat: 'prob', kind: 'cartesian',
    // 形状参数 k 决定「会不会突然坏掉」：k<1 早期失效率高，k>1 越用越耐用
    texts: ['\\frac{k}{\\lambda}\\left(\\frac{x}{\\lambda}\\right)^{k - 1} e^{-\\left(\\frac{x}{\\lambda}\\right)^{k}}'],
    params: {
      k: { v: 2, min: 0.5, max: 5, animOn: true },
      lambda: { v: 2, min: 0.5, max: 5 },
    },
    anim: { duration: 7 },
    view: { xMin: 0.05, xMax: 10 },
  },
  {
    id: 'prob-gamma', title: '伽马分布', cat: 'prob', kind: 'cartesian',
    // 形状 k、尺度 θ：等待 k 个「泊松事件」发生的时间（卡方分布是它的特例）
    texts: ['\\frac{x^{k - 1} e^{-x/\\theta}}{\\Gamma(k) \\theta^{k}}'],
    params: {
      k: { v: 3, min: 0.5, max: 8, animOn: true },
      theta: { v: 2, min: 0.5, max: 5 },
    },
    anim: { duration: 7 },
    view: { xMin: 0.05, xMax: 12 },
  },
  {
    id: 'prob-cauchy', title: '柯西分布（厚尾）', cat: 'prob', kind: 'cartesian',
    // 与高斯同源的「钟形」，但尾巴是幂律：均值不存在、方差发散
    texts: ['\\frac{1}{\\pi} \\frac{\\gamma}{(x - x_0)^{2} + \\gamma^{2}}'],
    params: {
      gamma: { v: 1, min: 0.2, max: 4, animOn: true },
      x_0: { v: 0, min: -3, max: 3 },
    },
    anim: { duration: 7 },
    view: { xMin: -8, xMax: 8 },
  },
  {
    id: 'prob-randomwalk', title: '随机游走的扩散', cat: 'prob', kind: 'cartesian',
    // 每步方差 σ² 的随机游走，n 步后的位置标准差是 σ√n（不是 n）
    texts: ['\\sigma\\sqrt{x}', '\\sigma^{2} x'],
    params: { sigma: { v: 1, min: 0.2, max: 3, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.02, xMax: 20 },
  },
  {
    id: 'prob-likelihood', title: '似然函数与最大似然估计', cat: 'prob', kind: 'cartesian',
    // L(x) = C(10,k)·xᵏ(1−x)ⁿ⁻ᵏ（n 固定 10）：曲线在 x = k/n 处最高，那一点就是 MLE。
    // 带上二项式系数（否则峰值只有 0.002，在画面上根本看不见）
    // 第二条是 MLE 处的似然值（水平参考线）：曲线正好碰到它，
    // 「最大」这件事才看得见
    // 自变量必须是 x —— 把 p 写成参数的话整条曲线会退化成一条水平线
    texts: [
      '\\frac{10!}{k! (10 - k)!} x^{k}(1 - x)^{10 - k}',
      '\\frac{10!}{k! (10 - k)!} \\left(\\frac{k}{10}\\right)^{k}\\left(1 - \\frac{k}{10}\\right)^{10 - k}',
    ],
    params: { k: { v: 3, min: 1, max: 10, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0.02, xMax: 1 },
  },
  {
    id: 'prob-margin', title: '样本量与置信区间宽度', cat: 'prob', kind: 'cartesian',
    // 95% 置信区间的半宽 ≈ 1.96/√n：样本量翻四倍，误差才减半
    texts: ['\\frac{1.96}{\\sqrt{x}}'],
    params: {},
    anim: { duration: 7 },
    // x 收到 30：x 到 200 时半宽只剩 0.14，曲线在画面右侧压成一条贴地的线
    view: { xMin: 1, xMax: 30 },
  },
  // ---------- 信号与波动（补充） ----------
  {
    id: 'aliasing', title: '采样混叠（欠采样）', cat: 'signals', kind: 'cartesian',
    // 采样率 x 不够时，高频信号会「折叠」成低频假信号（走带机、车轮倒转都是它）：
    // 混叠频率 = |f − x·round(f/x)|，低于奈奎斯特频率（x > 2f）时与 f 重合
    texts: ['f', '\\left|f - x\\operatorname{round}(\\frac{f}{x})\\right|'],
    // f 的下限收到 2：x 窗口从 0.5 起，f=0.5 时整个折叠区（x < f/2 = 0.25）
    // 都在窗口左侧，画面上只有两条水平线，混叠结构根本看不到
    params: { f: { v: 7, min: 2, max: 20, animOn: true } },
    anim: { duration: 8 },
    view: { xMin: 0.5, xMax: 20 },
  },
  {
    id: 'fm-wave', title: '调频波（FM）', cat: 'signals', kind: 'cartesian',
    // 相位随信号变化：频率被「拉宽」成一片，而不是像调幅那样只改包络
    // 载波 sin(x) 的频率是 1，调制频率 f 必须远低于它（收在 1 以下）；
    // 真正体现「频谱被展宽」的是调频指数 m，所以动画动的是 m
    texts: ['\\sin(x + m \\sin(f x))'],
    params: {
      m: { v: 3, min: 0, max: 8, animOn: true },
      f: { v: 0.4, min: 0.15, max: 0.8 },
    },
    anim: { duration: 7 },
    view: { xMin: -12, xMax: 12 },
  },
  {
    id: 'rc-lowpass', title: 'RC 低通滤波器的频率响应', cat: 'signals', kind: 'cartesian',
    // |H(f)| = 1/√(1+(2πfT)²)：截止频率 1/(2πT) 处正好掉到 −3dB
    // （时间常数用 T 不用 tau —— tau 是内置常量，同名的话滑块拨了没反应）
    texts: ['\\frac{1}{\\sqrt{1 + (2 \\pi x T)^{2}}}'],
    params: { T: { v: 0.1, min: 0.01, max: 0.5, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 20 },
  },
  {
    id: 'conv-gauss', title: '卷积：矩形窗与高斯核', cat: 'signals', kind: 'cartesian',
    // 矩形窗（高度 1/2a，面积 1）与归一化高斯卷积：得到一条边缘被「磨圆」的梯形 ——
    // 滤波的直观含义就是拿一个核去卷
    //
    // 归一化因子：矩形窗与高斯核的卷积 = (1/2a)·∫_{-a}^{a} N(x-u; s) du，
    // 其中 N 是标准正态密度。代换后得到
    //   (1/2a)·[Φ((x+a)/s) − Φ((x−a)/s)]
    // 而 Φ(z) = ½(1 + erf(z/√2))，所以
    //   = (1/4a)·[erf((x+a)/(s√2)) − erf((x−a)/(s√2))]
    // 少写那个 ½ 就等于把整条曲线的高度翻倍（峰值 1 → 0.5 不对、2 → 1 也不对，
    // 实测面积会变成 2 而不是 1）；少写 √2 则高斯核的宽度差一个 √2 倍
    // （erf 里的分母是 s√2，不是 s）。两者都直接决定曲线的形状与高度。
    texts: [
      '\\begin{cases} \\frac{1}{2a} & \\text{若 } \\left|x\\right| < a \\\\ 0 & \\text{否则} \\end{cases}',
      '\\frac{1}{4a}(\\operatorname{erf}(\\frac{x + a}{s \\sqrt{2}}) - \\operatorname{erf}(\\frac{x - a}{s \\sqrt{2}}))',
    ],
    params: {
      a: { v: 1, min: 0.2, max: 3 },
      s: { v: 0.3, min: 0.05, max: 1.5, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: -5, xMax: 5 },
  },
  // ---------- 计算机科学（补充） ----------
  {
    id: 'btree-depth', title: 'B+ 树（索引）的高度', cat: 'cs', kind: 'cartesian',
    // 扇出 b 的 B+ 树存 n 条记录只要 ⌈log_b n⌉ + 1 层：数据库索引为什么快
    texts: ['\\log_{b}(x) + 1'],
    params: { b: { v: 10, min: 2, max: 100, animOn: true } },
    anim: { duration: 7 },
    // x 收到 1000：原窗口是 10 ~ 1e6，而画布是线性轴，
    // log_b(x) 的全部上升都挤在最左端 0.01% 处，曲线看着就是一条平线
    view: { xMin: 10, xMax: 1000 },
  },
  {
    id: 'mm1-queue', title: '排队论：M/M/1 排队等待时间 Wq', cat: 'cs', kind: 'cartesian',
    // 利用率 ρ → 1 时排队等待时间 Wq = ρ/(1−ρ) 爆炸（x 即 ρ）——
    // 扩容要留余量的原因（系统停留时间 W = 1/(1−ρ) 比它多一个服务时间）
    texts: ['\\frac{x}{1 - x}'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 0.95 },
  },
  {
    id: 'lru-fault', title: 'LRU 缺页率与缓存帧数', cat: 'cs', kind: 'cartesian',
    // 共 L 个页面、访问近似均匀随机，缓存 m 帧时 LRU 的缺页率
    // 约等于 1 − m/L：缓存帧数越多，缺页越少（m = L 时完全不缺页）
    // 此前写的是 L/(m+1)：它可以大于 1（缺页率 167% 不可能）
    texts: ['1 - \\frac{x}{L}'],
    params: { L: { v: 20, min: 10, max: 30, animOn: true } },
    anim: { duration: 7 },
    // x 是缓存帧数（上限 10），L 至少 10 —— 否则 1 − x/L 会跑到负数去
    view: { xMin: 0, xMax: 10, yMin: -0.05, yMax: 1.05, autoY: false },
  },
  {
    id: 'load-balance', title: '负载均衡：每个节点分到的请求', cat: 'cs', kind: 'cartesian',
    // x 个请求分给 n 台机器：节点越多，人均越少（线性负载均衡的上限）
    texts: ['\\frac{x}{n}'],
    params: { n: { v: 4, min: 1, max: 20, animOn: true } },
    anim: { duration: 7 },
    // y 窗口写死：autoY 会跟着 n 同比缩放，动画播起来画面一模一样
    view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100, autoY: false },
  },
  {
    id: 'sort-compare', title: '快排 / 归并 / 堆排序的比较次数', cat: 'cs', kind: 'cartesian',
    // 三者的常数项不同：快排的常数最大（平均 2n ln n = 1.386 n log₂n）、
    // 归并省常数（n log₂n − 1.26n）、堆排最费（2n log₂n − 2.85n），但阶都是 n log n
    // 快排那条不能写成 n log₂n：那样它会看起来比归并还便宜，
    // 与「快排的常数项最大」这个事实相反
    texts: ['1.39 x\\log_{2}(x)', 'x\\log_{2}(x) - 1.26 x', '2 x\\log_{2}(x) - 2.85 x'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: 2, xMax: 64 },
  },
  // ---------- 化学与生物（补充） ----------
  {
    id: 'nernst', title: '能斯特方程（电极电位）', cat: 'chem', kind: 'cartesian',
    // E = E⁰ + (0.0592/n)·log(氧化态/还原态)：浓度变一个数量级，电位挪 60/n mV。
    // 参数 E 就是标准电位 E⁰（第一条是它自己那条水平线）
    texts: ['E', 'E + \\frac{0.0592}{n}\\log_{10}(x)'],
    params: {
      E: { v: 0.5, min: -1, max: 1.5 },
      n: { v: 2, min: 1, max: 4, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0.001, xMax: 1000 },
  },
  {
    id: 'hardy-weinberg', title: '哈迪-温伯格平衡', cat: 'chem', kind: 'cartesian',
    // 等位基因频率 p 下三种基因型的频率：p²、2p(1−p)、(1−p)²（x 即 p）
    texts: ['x^{2}', '2\\,x(1 - x)', '(1 - x)^{2}'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 1 },
  },
  {
    id: 'photosynthesis', title: '光合作用：光限制与光饱和', cat: 'chem', kind: 'cartesian',
    // 弱光下速率与光强成正比，强光下被暗反应限住（饱和曲线）
    texts: ['a x', '\\frac{V x}{K + x}'],
    params: {
      a: { v: 0.2, min: 0.01, max: 1 },
      V: { v: 10, min: 1, max: 30 },
      K: { v: 5, min: 0.5, max: 20, animOn: true },
    },
    anim: { duration: 7 },
    // x 收到 50：光限制线 a·x 与饱和线 Vx/(K+x) 的交点在 x = V/a − K = 45，
    // 窗口只到 40 的话「从光限制转向饱和」的转折点正好在画面外
    view: { xMin: 0, xMax: 50 },
  },
  {
    id: 'competitive-inhibition', title: '竞争性抑制对酶速率的影响', cat: 'chem', kind: 'cartesian',
    // 抑制剂占住活性位点：表观 Km 变大（曲线右移），Vmax 不变。
    // I 的初值不能取 0 —— I = 0 时 I/K_I 恒为 0，K_I 那根滑块拨了没反应
    texts: ['\\frac{V x}{K + x}', '\\frac{V x}{K (1 + I / K_I) + x}'],
    params: {
      V: { v: 10, min: 1, max: 30 },
      K: { v: 2, min: 0.2, max: 10 },
      I: { v: 5, min: 0, max: 20, animOn: true },
      K_I: { v: 1, min: 0.1, max: 10, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 30 },
  },
  // ---------- 经济与金融（补充） ----------
  {
    id: 'capm', title: 'CAPM：预期收益与 β', cat: 'econ', kind: 'cartesian',
    // E[R] = r_f + β(r_m − r_f)：证券市场线，x 即 β（系统性风险）
    texts: ['r_f + x\\,(r_m - r_f)'],
    params: {
      r_f: { v: 0.03, min: 0, max: 0.1 },
      r_m: { v: 0.08, min: 0.05, max: 0.2, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 2 },
  },
  {
    id: 'fisher', title: '费雪方程（名义利率 ≈ 实际利率 + 通胀）', cat: 'econ', kind: 'cartesian',
    // 名义利率 = (1+r)(1+π) − 1 ≈ r + π：横轴 x 是通胀率 π，
    // r 是实际利率（动画里从 0 涨到 0.15）。
    // 之前写的是 (1+r)(1+infl)−1 与 r+infl —— 式子里既没有 x 也没有自变量，
    // 画出来是两条与横轴无关的水平线，看着像加载失败。
    // r 越大，两条曲线在右上角分得越开（近似只在利率很小时成立）。
    texts: ['(1 + r)(1 + x) - 1', 'r + x'],
    params: {
      r: { v: 0.05, min: 0, max: 0.15, animOn: true },
    },
    anim: { duration: 7 },
    // y 上限 0.42：r 取上限 0.15、x 取 0.2 时精确式最大 (1.15)(1.2)−1 = 0.38
    view: { xMin: 0, xMax: 0.2, yMin: -0.02, yMax: 0.42, autoY: false },
  },
  {
    id: 'multiplier', title: '凯恩斯支出乘数', cat: 'econ', kind: 'cartesian',
    // 一笔投资 I 在边际消费倾向 c 下会滚成 I/(1−c)：乘数效应（x 即初始投资）
    texts: ['\\frac{x}{1 - c}'],
    params: { c: { v: 0.75, min: 0.1, max: 0.95, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 100 },
  },
  {
    id: 'utility-shapes', title: '效用函数的形状：凹、线性与凸', cat: 'econ', kind: 'cartesian',
    // 同一个「财富」在三种偏好下的效用：凹（怕风险）、线性（无所谓）、凸（爱风险）
    texts: ['\\sqrt{x}', 'x', 'x^{2}'],
    params: {},
    anim: { duration: 7 },
    // x 收到 2.5：x² 在 x=10 时到 100，autoY 把窗口撑到 ±108，
    // √x 那条（幅度 ≤3.2）就被压成一条贴地的平线 —— 凹的那条恰恰是要看的
    view: { xMin: 0.05, xMax: 2.5 },
  },
  {
    id: 'black-scholes', title: '看涨期权定价（Black-Scholes）', cat: 'econ', kind: 'cartesian',
    // x 为标的价格：期权价随标的价格单调上升，但永远低于「线性外推」的想象；
    // 第二条曲线是内在价值 max(0, x−K)，两者之差就是时间价值
    texts: [
      'x \\frac{1 + \\operatorname{erf}(\\frac{\\ln(x/K) + (r + \\sigma^{2}/2) T}{\\sigma \\sqrt{T} \\sqrt{2}})}{2}'
      + ' - K e^{-r T} \\frac{1 + \\operatorname{erf}(\\frac{\\ln(x/K) + (r + \\sigma^{2}/2) T}{\\sigma \\sqrt{T} \\sqrt{2}} - \\frac{\\sigma \\sqrt{T}}{\\sqrt{2}})}{2}',
      '\\max(0, x - K)',
    ],
    params: {
      K: { v: 100, min: 50, max: 150 },
      r: { v: 0.05, min: 0, max: 0.2 },
      T: { v: 1, min: 0.1, max: 3 },
      sigma: { v: 0.2, min: 0.05, max: 0.8, animOn: true },
    },
    anim: { duration: 7 },
    view: { xMin: 40, xMax: 180 },
  },
  // ---------- 物理（补充） ----------
  {
    id: 'vanderwaals', title: '范德瓦耳斯方程与理想气体', cat: 'physics', kind: 'cartesian',
    // p = RT/(V−b) − a/V²：分子间引力和分子体积两个修正。
    // 压缩端（V 小）比理想气体低（分子相互吸引）；
    // 大体积端分子体积修正 b 占优，反而略高于理想气体线
    texts: ['\\frac{0.08314 T}{x - 0.03} - \\frac{a}{x^{2}}', '\\frac{0.08314 T}{x}'],
    params: {
      T: { v: 300, min: 100, max: 600, animOn: true },
      a: { v: 1.37, min: 0, max: 6 },
    },
    anim: { duration: 7 },
    view: { xMin: 0.4, xMax: 3 },
  },
  {
    id: 'rutherford', title: '卢瑟福散射（∝ csc⁴(θ/2)）', cat: 'physics', kind: 'cartesian',
    // 微分截面 ∝ 1/sin⁴(θ/2)：正碰（θ→0）时暴涨到无穷
    texts: ['\\frac{1}{\\sin^{4}(x / 2)}'],
    params: {},
    anim: { duration: 7 },
    yClip: true,
    // y 收到 20、x 下限提到 0.6：窗口里那段曲线从 19 降到 1，
    // 左上角「顶进来」的那一段（θ→0 时冲到无穷）正是这个例子的看点，
    // 原来的 y 收到 3 会把它整段切掉
    view: { xMin: 0.6, xMax: 3.14, yMin: 0, yMax: 20, autoY: false },
  },
  {
    id: 'de-broglie', title: '德布罗意波长与加速电压', cat: 'physics', kind: 'cartesian',
    // λ = h/√(2mE) = 1.226/√V nm：电子加速到百伏，波长就是埃级
    texts: ['\\frac{1.226}{\\sqrt{x}}'],
    params: {},
    anim: { duration: 7 },
    // x 收到 10：100 V 时波长已到 0.12 nm，后面三个数量级是一条贴地的线
    view: { xMin: 0.01, xMax: 10 },
  },
  {
    id: 'photon-energy', title: '光子能量 E = hc/λ', cat: 'physics', kind: 'cartesian',
    // 1240 eV·nm：可见光 400~700 nm（1.8~3.1 eV），紫外线一个光子就能打断化学键
    texts: ['\\frac{1240}{x}'],
    params: {},
    anim: { duration: 7 },
    // x 收到 700：窗口开到 2000 时可见光（400~700 nm）只占中间一小段
    view: { xMin: 100, xMax: 700 },
  },
  {
    id: 'doppler', title: '多普勒效应（声源接近）', cat: 'physics', kind: 'cartesian',
    // 声源以速度 v_s 运动时，接收频率 f' = f·v/(v − v_s·cos x)：
    // x 是「声源方向与观察方向的夹角」，x = 0 是正对着逼近（频率最高），
    // x = π 是背着走（频率最低）。v_s 参与动画，接近/远离的变化看得见
    texts: ['f', 'f \\frac{340}{340 - v_s \\cos(x)}'],
    params: { f: { v: 440, min: 100, max: 1000 }, v_s: { v: 34, min: 0, max: 100, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 3.14159 },
  },
  {
    id: 'snell-law', title: '折射角（斯涅尔定律）', cat: 'physics', kind: 'cartesian',
    // sin i / sin r = n：x 为入射角，第二条曲线是折射后的角 r = arcsin(sin x / n)
    // （此前画的是 sin r 而不是 r —— 两条都是正弦值，看不出「折射角」）
    texts: ['\\sin(x)', '\\arcsin(\\frac{\\sin(x)}{n})'],
    params: { n: { v: 1.5, min: 1, max: 2.5, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: 0, xMax: 1.5 },
  },
  // ---------- 数学与定理（补充） ----------
  {
    id: 'gaussian-integral', title: '高斯积分与 erf 原函数', cat: 'math', kind: 'cartesian',
    // ∫₀^∞ e^(−x²)dx = √π/2：erf 曲线爬到 √π/2 就不动了，
    // 那条水平线就是高斯积分的值
    texts: ['e^{-x^{2}}', '\\frac{\\sqrt{\\pi}}{2} \\operatorname{erf}(x)'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -4, xMax: 4 },
  },
  {
    id: 'chebyshev-cos', title: '切比雪夫多项式与余弦', cat: 'math', kind: 'cartesian',
    // T₃(cos θ) = cos 3θ、T₅(cos θ) = cos 5θ：多项式版的多倍角公式。
    // 多项式的自变量必须是 cos x 而不是 x —— 写成 4x³−3x 的话它与
    // cos 3x 完全是两条曲线，恒等式就看不出来了
    texts: [
      '\\cos(3x)', '4\\cos^{3}(x) - 3\\cos(x)',
      '\\cos(5x)', '16\\cos^{5}(x) - 20\\cos^{3}(x) + 5\\cos(x)',
    ],
    params: {},
    anim: { duration: 8 },
    // x 收到 ±π：cos(3x)/cos(5x) 要走满一整个周期才看得出「绕了几圈」，
    // 只看 [-1,1] 只走完六分之一圈
    view: { xMin: -3.14159, xMax: 3.14159 },
  },
  {
    id: 'pade-tanh', title: 'tanh 的帕德（有理）逼近', cat: 'math', kind: 'cartesian',
    // [3/3] 帕德逼近 x(15+x²)/(15+6x²)：在 x=0 附近与 tanh 的泰勒级数
    // 一直吻合到 x⁵（x=0.5 处误差 5×10⁻⁶），比单纯的截断级数准得多
    texts: ['\\tanh(x)', '\\frac{x(15 + x^{2})}{15 + 6x^{2}}'],
    params: {},
    anim: { duration: 7 },
    view: { xMin: -2, xMax: 2 },
  },
  // ---------- 特殊函数与分段（补充） ----------
  {
    id: 'smooth-max', title: '光滑上界（smooth max）', cat: 'special', kind: 'cartesian',
    // max 的光滑版本：s 越小越贴近折角，越大越平缓
    // （与「光滑下界」用同一组参数范围与窗口，方便对照看）
    texts: ['\\frac{x + \\sqrt{x^{2} + s^{2}}}{2}'],
    params: { s: { v: 1, min: 0.1, max: 4, animOn: true } },
    anim: { duration: 7 },
    view: { xMin: -6, xMax: 6 },
  },
  // ---------- 经典曲线（补充） ----------
  {
    id: 'superellipse', title: '超椭圆（Lamé 曲线）', cat: 'curves', kind: 'parametric',
    // |x|ⁿ + |y|ⁿ = 1：n=2 是椭圆，n→∞ 趋向方形（CAD 里的「圆角矩形」）
    texts: ['\\operatorname{sign}(\\cos(t))\\left|\\cos(t)\\right|^{2/n}', '\\operatorname{sign}(\\sin(t))\\left|\\sin(t)\\right|^{2/n}'],
    params: { n: { v: 4, min: 1.1, max: 8, animOn: true } },
    anim: { duration: 8 },
    tDomain: [0, TAU],
    view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 },
  },
  {
    id: 'deltoid', title: '三尖瓣线（Deltoid）', cat: 'curves', kind: 'parametric',
    // x = 2cos t + cos 2t、y = 2sin t − sin 2t：三尖的 hypocycloid
    texts: ['2\\cos(t) + \\cos(2t)', '2\\sin(t) - \\sin(2t)'],
    params: {},
    anim: { duration: 8 },
    tDomain: [0, TAU],
    view: { xMin: -3.2, xMax: 3.2, yMin: -3.2, yMax: 3.2 },
  },
  // ---------- 3D 曲面（补充） ----------
  {
    id: 'ellipsoid', title: '椭球面', cat: 'surfaces', kind: 'surface',
    // z = c√(1 − x²/a² − y²/b²)：椭圆绕 z 轴旋转出来的封闭曲面（只画上半）
    texts: ['\\sqrt{c^{2}(1 - \\frac{x^{2}}{a^{2}} - \\frac{y^{2}}{b^{2}})}'],
    params: {
      a: { v: 3, min: 1, max: 3 },
      b: { v: 2, min: 1, max: 2 },
      c: { v: 2, min: 0.5, max: 5, animOn: true },
    },
    anim: { duration: 7 },
    // a、b 的上限与采样域一致（x ∈ ±3、y ∈ ±2）：
    // 上限开到 5 时椭球的 x/y 半轴超出采样域，曲面被裁掉一块
    view3: { xMin: -3, xMax: 3, yMin: -2, yMax: 2 },
  },
  {
    id: 'gauss-2d', title: '二维高斯分布的概率密度面', cat: 'surfaces', kind: 'surface',
    // σ 越小，峰越高越窄：总概率恒为 1，所以峰与「体积」互相补偿
    texts: ['\\frac{1}{2 \\pi \\sigma^{2}} e^{-(x^{2} + y^{2})/(2\\sigma^{2})}'],
    params: { sigma: { v: 1, min: 0.3, max: 2, animOn: true } },
    view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 },
  },
  {
    id: 'parabolic-cylinder', title: '抛物柱面', cat: 'surfaces', kind: 'surface',
    // z = x²：沿 y 方向不重复的「弯曲的墙」
    texts: ['x^{2}'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
  {
    id: 'hyperbolic-cylinder', title: '双曲柱面', cat: 'surfaces', kind: 'surface',
    // z = cosh x：两支向上张开的柱面
    texts: ['\\cosh(x)'],
    params: {},
    view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 },
  },
];
