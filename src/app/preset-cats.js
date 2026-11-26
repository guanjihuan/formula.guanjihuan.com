// 预设分类表：画廊的分组顺序 = 预设数组里的分块顺序
//
// 这是唯一的权威清单 —— 画廊（src/ui/dialogs.js 的 PRESET_CATS）与预设数据
// （src/app/state.js 的 PRESETS）都从这儿取顺序，两边不会再各说各话。
//
// 改分类时：① 在这里加一条（id 用小写短词，label 是中文名）；
// ② 预设条目的 cat 字段填同一个 id；
// ③ state.js 会按这张表把 PRESETS 重排成分块的样子 —— 忘了加进表里的分类
// 会被排到最后（画廊里落进「其他」组，不会丢）。
//
// 每个分类三个字段，各管一件事：
//   label  组标题、文档与读屏公告里的分类名（写全）
//   short  筛选 chips 上的短名 —— 侧栏只有 300px 宽，15 个长名要占 5 行，
//          短名能压到 3 行，把位置留给卡片
//   order  组内的完整编排次序 —— 这一类的每一条都要写进来，一条不漏。
//          画廊默认就按它排（排序控件里的「按名称」只是另一种看法）。
//
// order 的排法（284 条全都排过一遍，不是随手堆的）：
//   · 最常用的几条排最前 —— 那是画廊第一屏该看到的东西；
//   · 其余按主题聚拢，主题内从基础到进阶。例如物理里先是统计力学
//     （玻尔兹曼 / 费米-狄拉克 / 玻色-爱因斯坦），再是原子与量子，
//     然后是波动光学与散射，最后才是热力学与相对论；
//   · 同一族的东西挨着放：幂函数族挨着根函数族，三角函数族挨着反三角
//     函数族，螺线挨着螺线，轮线挨着轮线 —— 用户顺着往下翻，看到的
//     顺序有内在逻辑，而不是「谁先写进数据文件谁在前」。
//
// 改顺序只改这一处，不必去动预设数据本身（数据文件里条目在哪个文件、
// 哪一行都不影响画廊次序）。
//
// order 里的 id 必须真实存在、且属于该分类；反过来，该分类的每一条也
// 必须出现在 order 里 —— 漏写会被 tests/preset-audit.mjs 揪出来。

export const PRESET_CATS = [
  { id: 'all', label: '全部', short: '全部' },
  {
    id: 'basic', label: '基础函数', short: '基础',
    order: [
      // 最常用
      'trig-basic', 'quadratic', 'exp-fn', 'log-fn', 'log-fn-dec', 'power-fn', 'linear-fn', 'abs-v', 'reciprocal',
      // 多项式与幂族：一次 → 三次 → 根 → 幂律 → 有理
      'poly-cubic', 'sqrt-fn', 'cbrt-fn', 'root-family', 'power-law', 'rational',
      // 三角函数族：正切 → 反三角 → 倒数三角
      'tan-half', 'arctan', 'inverse-trig', 'sec-csc',
      // 双曲与分段族：双曲 → 整流 → 限幅 → 取整 → 三角波
      'sqrt-quad', 'rectify', 'clamp-fn', 'ceil-fn', 'triangle-wave',
      // 进阶：圆锥曲线（椭圆 / 双曲线 / 抛物线）
      'conic-curves',
    ],
  },
  {
    id: 'views', label: '常用函数', short: '常用',
    order: [
      'gauss', 'sigmoid', 'logistic', 'damped', 'sinc', 'wavelet', 'catenary',
      // 波包家族：啁啾 → 双峰混合 → 孤立波；最后是两种尖峰的对照
      'chirp', 'bimodal', 'sech-deriv', 'gauss-lorentz',
    ],
  },
  {
    id: 'calc', label: '微积分', short: '微积分',
    order: [
      'deriv-integral', 'taylor-sin', 'taylor-exp', 'difference-quotient',
      'chain-rule', 'product-rule', 'func-inverse', 'tangent-secant',
      // 基本求导（exp/log、幂函数）→ 泰勒族续（余弦、ln(1+x)）→ 二项式定理
      'deriv-exp-log', 'deriv-power', 'taylor-cos', 'taylor-log', 'binomial-thm',
      // 高阶与几何应用：二阶导数 → 曲率 → 隐函数 → 微分
      'second-deriv', 'curvature', 'implicit-deriv', 'linear-approx',
      // 极限族收尾：等价无穷小 → 洛必达
      'equiv-inf', 'lhopital',
    ],
  },
  {
    id: 'ml', label: '机器学习', short: '机器学习',
    order: [
      'ml-act-family', 'ml-softmax', 'ml-loss-margin', 'ml-lr-schedule',
      'ml-saturation', 'ml-logreg', 'ml-ridge', 'ml-standardize',
      // 激活函数续 → 损失族续 → 正则化续（L1 对 L2）
      'ml-act-smooth', 'ml-loss-huber', 'ml-l1-lasso',
      // 评估：阈值与精确率召回 → ROC → 核方法
      'ml-threshold', 'ml-roc', 'ml-kernel',
    ],
  },
  {
    id: 'math', label: '数学与定理', short: '数学',
    order: [
      'math-constants', 'hyperbolic', 'erf', 'newton-sqrt2',
      'fib-binet', 'geom-series', 'stirling', 'delta-gauss',
      // 迭代法：不动点 → 连分数
      'fixed-point', 'continued-fraction',
      // 多项式族：切比雪夫 → 切比雪夫与余弦 → 勒让德 → 埃尔米特 → 拉盖尔
      'chebyshev', 'chebyshev-cos', 'legendre', 'hermite', 'laguerre',
      // 特殊函数与逼近：贝塞尔 → 黎曼 ζ → 狄利克雷核 → 帕德 → 高斯积分
      'bessel-j0', 'riemann-zeta', 'dirichlet-kernel', 'pade-tanh', 'gaussian-integral',
      // 数论收尾
      'prime-thm',
    ],
  },
  {
    id: 'prob', label: '概率与统计', short: '统计',
    order: [
      'prob-normal', 'prob-poisson', 'prob-exponential', 'prob-clt',
      'prob-binomial', 'prob-uniform', 'prob-bayes', 'prob-likelihood', 'prob-randomwalk',
      // 连续分布族：对数正态 → 伽马 → Beta → 卡方 → t → 柯西 → 韦布尔（及其生存函数）
      'prob-lognormal', 'prob-gamma', 'prob-beta', 'prob-chi2', 'prob-t', 'prob-cauchy',
      'prob-weibull', 'prob-weibull-survival',
      // 离散分布与极值：几何 → 样本最大值 → 帕累托
      'prob-geometric', 'prob-max-dist', 'prob-pareto',
      // 统计推断：样本量与置信区间 → 最小二乘 → Box-Cox 变换
      'prob-margin', 'prob-least-squares', 'prob-boxcox',
      // 随机过程与信息论收尾
      'prob-markov', 'binary-entropy',
    ],
  },
  {
    id: 'physics', label: '物理', short: '物理',
    order: [
      'radioactive', 'shm-phase', 'projectile', 'photoelectric', 'planck-law',
      'photon-energy', 'standing-wave', 'double-slit', 'pendulum-phase', 'relativity',
      // 统计力学：玻尔兹曼因子 → 麦克斯韦速率 → 费米-狄拉克 → 玻色-爱因斯坦
      'boltzmann', 'maxwell-speed', 'fermi-dirac', 'bose-einstein',
      // 原子与量子：玻尔能级 → 谐振子波函数 → 无限深势阱 → 德布罗意 → 康普顿
      'bohr-levels', 'ho-wavefn', 'infinite-well', 'de-broglie', 'compton',
      // 波动与散射：单缝衍射 → 卢瑟福散射
      'single-slit', 'rutherford',
      // 力学与天体力学：开普勒第三定律 → 引力势
      'kepler-3', 'gravity-potential',
      // 电磁与波动：库仑力 → 多普勒 → 折射
      'coulomb', 'doppler', 'snell-law',
      // 阻尼与暂态：受迫叠加 → 相图螺旋收敛
      'underdamped', 'damped-spiral',
      // 热力学收尾：充电曲线 → 范德瓦耳斯 → 卡诺效率
      'sat-exp', 'vanderwaals', 'carnot-efficiency',
    ],
  },
  {
    id: 'signals', label: '信号与波动', short: '信号',
    order: [
      'fourier', 'sine-sum', 'am-wave', 'fm-wave', 'square-wave',
      'rc-lowpass', 'aliasing', 'hann-window',
      // 傅里叶族续：截断级数 → 三角波 → 锯齿波
      'fourier-n', 'triangle-fs', 'sawtooth-fs',
      // 衍射与干涉：衍射强度 → 多缝包络 → 三角脉冲
      'sinc-pow2', 'pulse-train', 'tri-pulse',
      // 变换性质：卷积 → 频移；最后是二阶系统的共振曲线
      'conv-gauss', 'spectrum-shift', 'resonance-curve',
    ],
  },
  {
    id: 'cs', label: '计算机科学', short: '计算机',
    order: [
      'complexity', 'sort-compare', 'quicksort-ops', 'recursion-blowup',
      'gradient-descent', 'birthday', 'amdahl', 'bloom',
      // 算法与数据结构：逆序对 → 完全图 → 洗牌期望 → B+ 树 → BFS
      'inversions', 'complete-graph', 'shuffle-expected', 'btree-depth', 'bfs-nodes',
      // 网络与传输：慢启动 → 吞吐量 → 传输时间
      'tcp-congestion', 'tcp-throughput', 'net-transfer',
      // 存储与调度：缓存命中 → LRU 缺页 → 负载均衡 → 排队论
      'cache-hit', 'lru-fault', 'load-balance', 'mm1-queue',
    ],
  },
  {
    id: 'econ', label: '经济与金融', short: '经济',
    order: [
      'compound-int', 'supply-demand', 'compound-cont', 'annuity-pv',
      'gordon-model', 'bond-price', 'lorenz-curve', 'black-scholes',
      // 宏观：凯恩斯消费 → 支出乘数 → 货币乘数 → 费雪方程 → 菲利普斯曲线
      'keynes-cons', 'multiplier', 'money-multiplier', 'fisher', 'phillips',
      // 生产与成本：柯布-道格拉斯 → 边际成本与平均成本
      'cobb-douglas', 'cost-curves',
      // 风险与效用收尾：效用形状 → CAPM → 组合波动率
      'utility-shapes', 'capm', 'portfolio-vol',
    ],
  },
  {
    id: 'chem', label: '化学与生物', short: '化学',
    order: [
      'michaelis-menten', 'arrhenius', 'buffer-ph', 'ph-scale',
      'lambda-freq', 'hill-curve', 'pop-growth-rate', 'nernst',
      // 酶动力学续：反应级数 → 竞争性抑制 → 酶活性的 pH 依赖
      'kinetics-order', 'competitive-inhibition', 'enzyme-ph',
      // 药物与体外：药代动力学 → 渗透压 → 溶解度积
      'drug-kinetics', 'vanthoff', 'vanthoff-solubility',
      // 群体与代谢收尾：哈迪-温伯格 → 光合作用
      'hardy-weinberg', 'photosynthesis',
    ],
  },
  {
    id: 'curves', label: '经典曲线', short: '曲线',
    order: [
      'lissajous', 'cardioid', 'rose', 'spiral', 'cycloid', 'trefoil', 'butterfly', 'param-butterfly',
      // 螺线族：对数螺线 → 倒数螺线 → 费马螺线 → 螺旋玫瑰 → 绝对值花瓣
      'log-spiral', 'reciprocal-spiral', 'fermat-spiral', 'spiral-rose', 'flower-abs',
      // 轮线族：外摆线 → 内旋轮线（两型）→ 反摆线 → 月牙线 → 三尖瓣线
      'epicycloid', 'hypotrochoid', 'hypotrochoid-deep', 'procycloid', 'nephroid', 'deltoid',
      // 经典代数曲线：星形线 → 双纽线 → 蚶线 → 卡特林曲线
      'astroid', 'lemniscate', 'limacon', 'cathcart',
      // 几何构造与应用：渐开线 → 贝塞尔 → 开普勒轨道 → 椭圆 → 超椭圆
      'involute', 'bezier-cubic', 'kepler-orbit', 'ellipse-param', 'superellipse',
    ],
  },
  {
    id: 'surfaces', label: '3D 曲面', short: '3D',
    order: [
      'gauss3d', 'surface-wave', 'paraboloid', 'mexican-hat', 'ripple', 'monkey', 'torus', 'saddle2',
      // 波动与干涉：交叉波纹 → 双源干涉 → 正弦鞍纹 → 高斯波脊 → 螺旋面
      'mixwave', 'wave-interf', 'saddle-sin', 'gauss-ripple', 'spiral-surface',
      // 势阱与峰：火山口 → 双峰丘 → 量子双阱 → 引力势阱
      'volcano', 'bumps', 'double-well', 'gravity-well-3d',
      // 基本几何体：半球 → 圆锥面 → 正弦柱面 → 椭球面
      'hemisphere', 'cone-surface', 'sin-cylinder', 'ellipsoid',
      // 二次曲面：椭圆抛物面 → 抛物柱面 → 双曲柱面 → 单叶双曲面
      'elliptic-paraboloid', 'parabolic-cylinder', 'hyperbolic-cylinder', 'hyperboloid',
      // 特殊曲面收尾：极坐标花瓣面 → 费马球 → 二维高斯密度面
      'petal-surface', 'fisher-sphere', 'gauss-2d',
    ],
  },
  {
    id: 'special', label: '分段与特殊函数', short: '分段',
    order: [
      'piecewise', 'heaviside', 'sign-fn', 'staircase', 'abs-sin', 'gamma-fn', 'factorial',
      // 小数部分 → 平滑阶跃 → 光滑上下界（平滑 min/max 挨着放，便于对照）
      'sawtooth-floor', 'soft-step', 'smooth-min', 'smooth-max',
    ],
  },
];
