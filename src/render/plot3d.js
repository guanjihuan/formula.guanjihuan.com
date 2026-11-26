// 3D 曲面渲染器：透视投影 + 画家算法 + 光照着色
import { fmtNum, clamp, selectKth } from './util.js';
import { rampColorShaded, colorRgb, rgbStr } from './theme.js';

const LIGHT = normalize([0.35, -0.5, 0.85]);

// 采样网格缓存：公式/参数值/采样域/密度全同则复用上帧 zs。自动旋转、拖动视角、
// 缩放走的正是这条路（res=90 时每帧 8.3k 次求值纯属白算）；播放期 computeValues
// 每帧新对象，指纹必然 miss，行为与不缓存等价。values 引用身份即内容：全应用
// 只在 computeValues 一处重建 values 对象，无原地突变。
// 比对键取底层函数 p0.fn：scene.js 每帧重建 plotsEval 条目（{fn,color,runtime} 包装
// 对象身份恒变），直接比条目会让自动旋转每一帧都 miss——真链路见 §55 锁定。
let _zsCache = null;

// z 窗口缓存：zLo/zHi 只取决于「采出来的 zs」与「用户手填的 zMin/zMax」，
// 与相机/着色无关。此前每帧都重算一遍（收集全部有限值 + 排序 + 取分位），
// 而默认状态 zMin/zMax 都是 null（用户不手填就走的自适应路径），
// 于是 res=90 时每帧一次 O(n log n) 排序 + 66KB 数组。
// 键用 zs 的对象身份：重采样会换新数组，缓存自然失效。
let _zRangeCache = null;

// 复用的暂存缓冲：res=90 时 nodes 有约 200KB、quads 有 8100 个对象，
// 自动旋转 / 播放时每帧都新建一遍 → 分配与 GC 压力都很可观。
// 缓冲按长度复用（尺寸变了才重建），quad 对象走对象池，稳态下零分配。
let _nodesBuf = null;
const _quadPool = [];
const _quads = [];

function normalize(v) {
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
}

// 自适应 z 窗口：与 2D 的 autoFit（src/app/model.js）同一套「稳健范围」逻辑。
//
// 只用 1%/99% 分位是不够的：窄峰只占极少的样本，分位数根本看不到它 ——
// 高斯丘 s=0.3 时峰顶比 q99 高出 74% 的高度范围，峰顶整个戳在盒子外面，
// 颜色也早早顶到头（颜色按 (z-zLo)/(zHi-zLo) 归一化，超出就饱和）。
// 做法与 2D 一致：以分位为核心区间，再把「不像极点」的越界样本纳入窗口，
// 于是窗口既覆盖真实的峰（盒子包住数据、颜色铺满高度），又不会被
// 1/(x²+y²) 这类真极点撑爆（整个曲面被压平）。
const POLE_K = 8;   // 孤立尖峰比邻居大 8 倍 → 判为极点（与 2D 同一逻辑但阈值不同：2D 的 POLE_K 是 4，此处更严）
export function robustZRange(zs, stride) {
  const idxs = [];
  const vals = [];
  for (let k = 0; k < zs.length; k++) if (Number.isFinite(zs[k])) { idxs.push(k); vals.push(zs[k]); }
  if (!idxs.length) return null;
  // 分位用「选第 k 小」取，不整表排序：res=90 时有 8k+ 个有限值，
  // 播放时每帧都要重算一遍 z 窗口（采样变了 zs 就换了），排序是 O(n log n)。
  const k01 = clamp(Math.round(0.01 * (vals.length - 1)), 0, vals.length - 1);
  const k99 = clamp(Math.round(0.99 * (vals.length - 1)), 0, vals.length - 1);
  const q99 = selectKth(vals, k99);
  const q01 = selectKth(vals, k01);
  let lo = q01, hi = q99;
  // at：越界返回 undefined（不在网格里），网格内返回该样本的值（可能是 NaN）
  const at = (i, j) => (i < 0 || j < 0 || i >= stride || j >= stride ? undefined : zs[j * stride + i]);
  for (const k of idxs) {
    const v = zs[k];
    if (v >= q01 && v <= q99) continue;   // 核心区间内，无需判定
    const i = k % stride, j = (k - i) / stride;
    const nb = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)];
    // 网格内的邻居有非有限值（旁边是 ±Inf 或空洞）→ 本样本挨着奇点，
    // 它的高值是发散的一部分，不是「峰」（1/(x²+y²) 的原点附近就是这样）
    if (nb.some((n) => n !== undefined && !Number.isFinite(n))) continue;
    const fin = nb.filter((n) => Number.isFinite(n));
    // 沿 x / y 方向两侧反号 → 曲面在那里穿过无穷（极点）
    const xl = nb[0], xr = nb[1], yd = nb[2], yu = nb[3];
    if (Number.isFinite(xl) && Number.isFinite(xr) && xl * xr < 0) continue;
    if (Number.isFinite(yd) && Number.isFinite(yu) && yd * yu < 0) continue;
    // 孤立尖峰：邻居符号一致，本样本却比它们大一个量级 → 也是极点。
    // 但这条只在「样本位于网格边界、缺一侧邻居」时成立 —— 与 2D 的 isPole 同规则
    // （src/app/model.js：端点样本用孤立尖峰判定，内部样本只看是否跨零反号）。
    // 早期版本对所有样本都套这条，窄峰会被误判成极点剔掉：
    //   e^{-(x²+y²)/0.005}（σ=0.05，域 [-3,3]）峰顶样本 1.0、邻居 0.0039，
    //   比值 258 > 8 → 峰顶被剔除 → z 窗口塌成 [0, 0.0039]，
    //   峰顶按 258 倍盒高投影，直接冲出画布（同一公式在 2D 的 autoFit 里
    //   yMax=1.08、峰顶保留 —— 两条路径判定相反）。
    const edge = xl === undefined || xr === undefined || yd === undefined || yu === undefined;
    if (edge && fin.length >= 2) {
      let mx = 0;
      for (const n of fin) mx = Math.max(mx, Math.abs(n));
      if (mx > 0 && Math.abs(v) > POLE_K * mx && fin.every((n) => n * v > 0)) continue;
    }
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

export function render3d(ctx, w, h, state, values, tok, plotsEval, opts = {}) {
  const v3 = state.view3d;
  const res = clamp(Math.round(v3.res), 8, 90);
  const { xMin, xMax, yMin, yMax } = v3;

  // 采样网格（命中 _zsCache 时跳过整个重采样段）
  const stride = res + 1;
  // 曲面模式只允许一条公式（切换类型时已裁剪）；防御：多条时取第一条
  const p0 = plotsEval[0];
  const zsCache = _zsCache;
  let zs = null; let anyFinite = false;
  if (!p0) {
    // 没有曲线可渲染：render3d 是导出函数，外部直接调用（plotsEval 为空）时
    // 以前会读 p0.fn 抛 TypeError。按「没有有效数值」处理，与下方 anyFinite=false
    // 分支一致（画空态提示并返回 empty）。
  } else if (zsCache && zsCache.fn === p0.fn && zsCache.values === values && zsCache.res === res
      && zsCache.xMin === xMin && zsCache.xMax === xMax && zsCache.yMin === yMin && zsCache.yMax === yMax) {
    zs = zsCache.zs; anyFinite = zsCache.anyFinite;
  } else {
    zs = new Float64Array(stride * stride);
    const scope = { ...values };
    anyFinite = false;
    for (let j = 0; j < stride; j++) {
      const y = yMin + (yMax - yMin) * (j / res);
      for (let i = 0; i < stride; i++) {
        const x = xMin + (xMax - xMin) * (i / res);
        scope.x = x; scope.y = y;
        let z = NaN;
        try {
          z = p0.fn(scope, p0.runtime);
          if (typeof z !== 'number') z = NaN;
        } catch { z = NaN; }
        zs[j * stride + i] = z;
        if (Number.isFinite(z)) anyFinite = true;
      }
    }
    _zsCache = { fn: p0.fn, values, res, xMin, xMax, yMin, yMax, zs, anyFinite };
  }
  ctx.save();
  if (!opts.transparent) {
    ctx.fillStyle = tok.surface;
    ctx.fillRect(0, 0, w, h);
  }
  if (!anyFinite) {
    // 透明导出不印提示文字：2D 侧同一提示有同一条规矩（scene.js 的
    // !opts.transparent 分支）——不透明的文字会在透明 PNG 上留一块白斑，
    // 用户要的「只有曲线」透明图被塞进了界面提示。
    if (!opts.transparent) {
      ctx.fillStyle = tok.textSecondary;
      ctx.font = '13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('当前区域内没有有效数值', w / 2, h / 2);
    }
    ctx.restore();
    return { empty: true };
  }

  // z 范围（稳健）
  // 用户同时给了 zMin/zMax 且区间合法时直接采用，跳过 O(n log n) 的 finite 收集+排序
  // （res=64 时 zs 有 4k+ 个样本，每帧渲染都做一遍纯属浪费）
  let zLo, zHi;
  if (v3.zMin != null && v3.zMax != null && v3.zMax > v3.zMin) {
    zLo = v3.zMin; zHi = v3.zMax;
  } else {
    // 自适应窗口：只取决于采出来的 zs 与手填的一侧 zMin/zMax → 缓存起来，
    // 相机在转（zs 不变）时不必每帧重排一次
    const zc = _zRangeCache;
    if (zc && zc.zs === zs && zc.zMin === v3.zMin && zc.zMax === v3.zMax) {
      zLo = zc.zLo; zHi = zc.zHi;
    } else {
      // 稳健范围（分位 + 不像极点的越界样本）：见 robustZRange 的说明
      const rr = robustZRange(zs, stride);
      const dLo = rr ? rr[0] : 0, dHi = rr ? rr[1] : 1; // anyFinite 保证 rr 非空
      // 单侧手填 + 另一侧自适应（或存档/链接注入的颠倒对）：手填的那一侧越过
      // 数据边界会得到 zLo>zHi 的反转窗口，±1 撑开救不回超过 2 的反转——hz 为负
      // 会把曲面静默拍成上下两层平板。越界的一侧视同「未填」回退数据范围，
      // 由此构造恒有 zHi ≥ zLo（详见下方逐分支论证被 zMin<dHi / zMax>zLo 两个守卫覆盖）
      zLo = v3.zMin != null && v3.zMin < dHi ? v3.zMin : dLo;
      zHi = v3.zMax != null && v3.zMax > zLo ? v3.zMax : dHi;
      _zRangeCache = { zs, zMin: v3.zMin, zMax: v3.zMax, zLo, zHi };
    }
  }
  // 自适应窗口的下端常常是浮点残渣：高斯丘 a·e^{-r²/2} 的最小采样值是 2.25e-7
  // （数学上是 0），z 轴刻度上标出来就成了「2.25e-7」——用户看到的是一条
  // 看不懂的数字，还以为曲面被抬高了。相对整个 z 跨度可忽略时归零：
  // 盒子底与曲面的距离只差 1e-7，画面上完全一样。
  // 手填的 zMin 不动：那是用户明确给出的值，标多少就该是多少。
  // 一律以「半跨度」halfSpan = |zLo/2 − zHi/2| 为基数（÷2 是 2 的幂运算，
  // 常规域与直算式逐位一致）：值域横跨 ≳1.8e308 时 zHi−zLo 溢出为 Infinity，
  // 直算式会让残渣守卫误判成立（zLo 被改成 0）、hz 变成 Infinity ——
  // 所有顶点归一化后塌成 z=0 的单色平面，z 轴两条棱长度归零。
  // 半跨度在输入有限时永不溢出：曲面照常画出（只是挤满 ±1 盒子）。
  let halfSpan = Math.abs(zLo / 2 - zHi / 2);
  if (v3.zMin == null && Math.abs(zLo) <= 2e-6 * halfSpan) zLo = 0;
  // 走到这里只剩「相等/塌陷」（常数函数、采样全同）：围绕中心撑开一档
  // （halfSpan > 5e-13 ⟺ zHi−zLo > 1e-12，原判定等价）
  if (!(halfSpan > 5e-13)) {
    const c = zLo / 2 + zHi / 2;
    zLo = c - 1; zHi = c + 1;
    // 撑开之后必须重算 halfSpan：窗口已经是 [c−1, c+1]，半跨度是 1。
    // 沿用撑开前的 0 会让 hz = max(1e-9, 0) = 1e-9 —— 归一化分母缩到千万分之一，
    // 盒角 nz = ±1/1e-9 = ±1e9，投影分母被钳死：x/y 轴两端塌进画布正中，
    // z 轴射出一条贯穿画布的巨线，整套 3D 坐标轴报废。
    halfSpan = Math.abs(zLo / 2 - zHi / 2);
  }

  // 变换到 [-1,1] 立方
  // cz/hz 同走减半式（见 halfSpan 说明）：zLo=zHi≈1.7e308 时 (zLo+zHi)/2 会
  // 溢出成 Infinity（先加后除），zLo/2+zHi/2 精确等于 1.7e308。
  const cx = (xMin + xMax) / 2, cy = (yMin + yMax) / 2, cz = zLo / 2 + zHi / 2;
  // zRatio 是「高度拉伸」：调大要让曲面在画面上更高。
  // 归一化用的是 z/hz，所以拉伸系数必须做除数（hz 越小，同样的 z 偏差显示得越大）；
  // 写成乘法的话滑块方向完全反了（3 → 压扁成 1/3 高）
  const hx = Math.max(1e-9, (xMax - xMin) / 2), hy = Math.max(1e-9, (yMax - yMin) / 2), hz = Math.max(1e-9, halfSpan) / (v3.zRatio || 1);
  // 用户手填过 z 下限/上限时，几何要裁到那个窗口里（归一化后窗口 = ±zRatio，
  // 因为 hz 里带了 1/zRatio）。自动窗口时数据本就在窗口内，不裁。
  const clipZ = (v3.zMin != null || v3.zMax != null) ? (v3.zRatio || 1) : null;

  // 旋转矩阵（yaw 绕 z，pitch 绕 x）
  const cy1 = Math.cos(v3.yaw), sy1 = Math.sin(v3.yaw);
  const cp = Math.cos(v3.pitch), sp = Math.sin(v3.pitch);
  // world → view
  // pitch 的符号：绕 x 轴转「−pitch」才是「相机抬到曲面上方俯视」，
  // 于是高度 +z 在屏幕上是朝上的（zRatio 这一档叫「高度拉伸」，方向不能反）。
  // 原实现转的是 +pitch：+z 被投到屏幕下方 —— 山画成了坑，
  // 而且峰值离相机最近却被画在下面（深度与几何自相矛盾）。
  function rot(x, y, z) {
    const x1 = x * cy1 - y * sy1;
    const y1 = x * sy1 + y * cy1;
    const y2 = y1 * cp + z * sp;
    const z2 = -y1 * sp + z * cp;
    return [x1, y2, z2];
  }
  const dist = 4.2;
  // 缩放基准：让模型占满画面。
  // 原来的固定系数（min(w,h)*0.44）还要再经透视除以 dist≈4.2，模型最终只占
  // 画面高度的 ~25% —— 大片空白，3D 看着像「桌上摆了个小摆件」。
  // 投影对 base 是线性的（屏幕偏移 = base · p/(dist−pz)），所以可以反算：
  // 先按「基准朝向」的 8 个角点算出投影偏移的包围盒，再求放得下的最大 base。
  // 用固定朝向（默认视角）而不是当前朝向来算：自动旋转时模型不会忽大忽小。
  const REF_YAW = 0.7, REF_PITCH = 0.5;
  // 参考立方体的 z 范围必须与模型一致。
  // 模型的 z 归一化分母是 hz = (zHi−zLo)/2 / zRatio，于是归一化后的 z 跨度是
  // ±zRatio（自动 z 窗时数据本身就铺满 ±zRatio；手填 z 窗时几何被裁到 ±zRatio）。
  // 原来参考立方固定取 ±1：zRatio > 1 时模型比参考立方高出一截，相机却仍按
  // ±1 适配 → 曲面顶部（连同 3D 轴与刻度）被画布上边界切掉。
  // （「高度拉伸」滑块的量程是 0.2–3.0，超过 1 的那一大半都在切曲面的路上。）
  const refZ = Math.abs(v3.zRatio || 1) || 1;
  const fitBase = (() => {
    const ry = Math.cos(REF_YAW), rs = Math.sin(REF_YAW);
    const rp = Math.cos(REF_PITCH), rq = Math.sin(REF_PITCH);
    let maxU = 0, maxV = 0;
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-refZ, refZ]) {
      const x1 = a * ry - b * rs, y1 = a * rs + b * ry;
      const y2 = y1 * rp + c * rq, z2 = -y1 * rq + c * rp;
      const den = Math.max(1, dist - z2);
      maxU = Math.max(maxU, Math.abs(x1 / den));
      maxV = Math.max(maxV, Math.abs(y2 / den));
    }
    return Math.min((w * 0.86) / 2 / (maxU || 1), (h * 0.86) / 2 / (maxV || 1));
  })();
  const base = fitBase * (v3.zoom || 1);
  const proj = (p) => {
    // 近平面保护：数据尖峰（如 1/(x²+y²)）或极限拉伸让顶点越过相机平面时，
    // 分母变号会把四边形镜像到屏幕中心对侧、还被深度排序钉在最前层。
    // 把分母钳到 ≥1：尖峰变成冲向观者的高墙，但绝不翻面对侧
    const s = base / Math.max(1, dist - p[2]);
    return [w / 2 + p[0] * s, h / 2 - p[1] * s, p[2], s];
  };

  // 变换所有节点
  const need = stride * stride * 3;
  if (!_nodesBuf || _nodesBuf.length !== need) _nodesBuf = new Float64Array(need);
  const nodes = _nodesBuf; // 视图坐标
  for (let j = 0; j < stride; j++) {
    const y = (yMin + (yMax - yMin) * (j / res) - cy) / hy;
    for (let i = 0; i < stride; i++) {
      const x = (xMin + (xMax - xMin) * (i / res) - cx) / hx;
      const z = (zs[j * stride + i] - cz) / hz;
      const idx = (j * stride + i) * 3;
      if (!Number.isFinite(z)) { nodes[idx] = NaN; nodes[idx + 1] = NaN; nodes[idx + 2] = NaN; continue; }
      // z 只防发散（±1e3），不削顶：窗口外的数据值（zRatio 拉伸、用户窗口小于数据范围）
      // 被压到 ±2 会拍平成盒顶/盒底，法线归零、着色和画家排序跟着失真。
      // x/y 归一化后最多略超 [-1,1]，±4 的钳制只挡 NaN/发散残留
      // rot 内联（旋转矩阵分量已在闭包外算好）：每帧 8k 次「返回新数组」的分配直接归零
      // 例外：用户手填过 z 窗口时，窗口外的高度要削到窗口边界上 ——
      // 不削的话它归一化后远超 ±1，会被近平面保护拉成一根冲向观者的巨柱
      // （z∈[0,1] 看 z∈[0,2] 的高斯丘：画面被柱子占满，盒子形同虚设）。
      // 削平（而不是跳过四边形）能保持曲面闭合，不会留下一个洞。
      const X = clamp(x, -4, 4), Y = clamp(y, -4, 4);
      const Z = clipZ == null ? clamp(z, -1e3, 1e3) : clamp(z, -clipZ, clipZ);
      const x1 = X * cy1 - Y * sy1;
      const y1 = X * sy1 + Y * cy1;
      nodes[idx] = x1;
      nodes[idx + 1] = y1 * cp + Z * sp;
      nodes[idx + 2] = -y1 * sp + Z * cp;
    }
  }

  // 构造四边形并排序（quad 对象走对象池：res=90 时有 8100 个，稳态下不再每帧新建）
  const quads = _quads;
  let qn = 0;
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const a = (j * stride + i) * 3, b = a + 3, c = a + 3 + stride * 3, d = a + stride * 3;
      if (Number.isNaN(nodes[a]) || Number.isNaN(nodes[b]) || Number.isNaN(nodes[c]) || Number.isNaN(nodes[d])) continue;
      const depth = (nodes[a + 2] + nodes[b + 2] + nodes[c + 2] + nodes[d + 2]) / 4;
      // 高度（用于着色）：取平均 z 世界值
      const zi = (zs[j * stride + i] + zs[j * stride + i + 1] + zs[(j + 1) * stride + i] + zs[(j + 1) * stride + i + 1]) / 4;
      // 高度归一化同样走半跨度：zHi−zLo 在值域横跨 ≳1.8e308 时溢出成 Infinity，
      // 除出来是 0/NaN，整张曲面会被涂成色带最暗端的一种颜色（几何却是好的）。
      const norm = clamp((zi / 2 - zLo / 2) / halfSpan, 0, 1);
      // 法线（视图空间）：标量三叉积，res=90 时每帧 24k 个临时数组直接省掉
      const e1x = nodes[b] - nodes[a], e1y = nodes[b + 1] - nodes[a + 1], e1z = nodes[b + 2] - nodes[a + 2];
      const e2x = nodes[d] - nodes[a], e2y = nodes[d + 1] - nodes[a + 1], e2z = nodes[d + 2] - nodes[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      // 法线长度用 sqrt 而不是 Math.hypot：V8 的 Math.hypot 每次调用都要分配
      // （实测约 90 B/次），res=90 时每帧 8100 次 → 每帧 244 KB 纯垃圾。
      // 归一化后的坐标都是 O(1)，平方和不会溢出/下溢，语义等价（最多差 1 ULP）。
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      const dot = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nl;
      let quad;
      if (qn < _quadPool.length) quad = _quadPool[qn];
      else { quad = { a: 0, b: 0, c: 0, d: 0, depth: 0, norm: 0, lit: 1 }; _quadPool.push(quad); }
      quad.a = a; quad.b = b; quad.c = c; quad.d = d;
      quad.depth = depth; quad.norm = norm;
      quad.lit = clamp(0.55 + 0.45 * dot, 0.25, 1.15);
      quads[qn++] = quad;
    }
  }
  quads.length = qn; // 裁掉上一帧残留（数量不变时是无操作，不触发底层数组重建）
  // 画家算法：按四边形四个角的平均深度排序，远的先画。
  // 已知局限：曲面自遮挡时（某个四边形跨了很大的深度范围）平均深度会给出
  // 错误的先后关系，局部会出现「后面的面盖住前面的面」。真正的解法是 z 缓冲，
  // 但那要把整个渲染管线改成逐像素深度测试（导出、离屏画布都要跟着改），
  // 代价远大于收益 —— 曲面是高度场（z=f(x,y)，没有真正的「翻折」），
  // 画家算法在这种输入上基本正确，所以这里保留并记录下这个局限。
  quads.sort((p, q2) => p.depth - q2.depth); // 远的先画

  const solid = plotsEval[0]?.color || tok.series[0];
  const solidRgb = colorRgb(solid);   // 每帧解析一次即可（早先每 quad 解析一遍）
  ctx.save();
  ctx.lineJoin = 'round';
  for (const quad of quads) {
    // 投影内联（proj 的分母钳制同式）：每 quad 省 4 个临时数组 + 4 次闭包调用
    const qa = quad.a, qb = quad.b, qc = quad.c, qd = quad.d;
    const sa = base / Math.max(1, dist - nodes[qa + 2]);
    const sb = base / Math.max(1, dist - nodes[qb + 2]);
    const sc = base / Math.max(1, dist - nodes[qc + 2]);
    const sd = base / Math.max(1, dist - nodes[qd + 2]);
    ctx.beginPath();
    ctx.moveTo(w / 2 + nodes[qa] * sa, h / 2 - nodes[qa + 1] * sa);
    ctx.lineTo(w / 2 + nodes[qb] * sb, h / 2 - nodes[qb + 1] * sb);
    ctx.lineTo(w / 2 + nodes[qc] * sc, h / 2 - nodes[qc + 1] * sc);
    ctx.lineTo(w / 2 + nodes[qd] * sd, h / 2 - nodes[qd + 1] * sd);
    ctx.closePath();
    let col;
    if (v3.colorZ) {
      // 一次算完「高度色 + 光照」：不拼中间串、不解析自己刚拼的串
      col = v3.shade
        ? rampColorShaded(quad.norm, tok.dark, quad.lit)
        : rampColorShaded(quad.norm, tok.dark, 1);
    } else {
      const m = v3.shade ? quad.lit : 1;
      col = rgbStr(solidRgb[0] * m, solidRgb[1] * m, solidRgb[2] * m);
    }
    ctx.fillStyle = col;
    ctx.fill();
    if (v3.wire) {
      ctx.strokeStyle = tok.dark ? 'rgba(26,26,25,0.4)' : 'rgba(252,252,251,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
    } else {
      // 缝隙填充：同色描边避免抗锯齿白线
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.restore();

  // 包围盒与刻度（选择离相机最远的角，画三条棱）
  drawAxes3d();

  function drawAxes3d() {
    const corners = [];
    for (const xv of [xMin, xMax]) for (const yv of [yMin, yMax]) for (const zv of [zLo, zHi]) {
      const nx = (xv - cx) / hx, ny = (yv - cy) / hy, nz = (zv - cz) / hz;
      const r = rot(nx, ny, nz);
      corners.push({ r, xv, yv, zv });
    }
    // 最深角
    let far = corners[0];
    for (const c of corners) if (c.r[2] < far.r[2]) far = c;
    // 三条棱必须从最深角伸向各自轴的「另一端」，而不是硬编码的 max 端：
    // 最深角的分量本身可能就在 max 一侧（自动旋转改变 yaw 时周期性发生），
    // 端点写死会让某条棱长度归零，轴名与两个刻度数字叠在同一个点上
    const ox = far.xv === xMin ? xMax : xMin;
    const oy = far.yv === yMin ? yMax : yMin;
    const oz = far.zv === zLo ? zHi : zLo;
    const lines = [
      [{ x: far.xv, y: far.yv, z: far.zv }, { x: ox, y: far.yv, z: far.zv }, 'x'],
      [{ x: far.xv, y: far.yv, z: far.zv }, { x: far.xv, y: oy, z: far.zv }, 'y'],
      [{ x: far.xv, y: far.yv, z: far.zv }, { x: far.xv, y: far.yv, z: oz }, 'z'],
    ];
    ctx.save();
    ctx.strokeStyle = tok.axisStrong;
    ctx.fillStyle = tok.textSecondary;
    ctx.lineWidth = 1.4;
    // 三条棱的几何先算出来：起点数字要避开另外两条棱的轴线，必须用到
    const geo = lines.map(([a, b, axis]) => {
      const pa = projPoint(a), pb = projPoint(b);
      const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
      const dl = Math.hypot(dx, dy) || 1;
      return { axis, a, b, pa, pb, ux: dx / dl, uy: dy / dl };
    });
    // 起点数字的落点：三条棱共用同一个角点，起点数字全挤在角点附近，
    // 直接画会叠成一团（截图里 x 的 "4" 压在竖直的 z 轴上，z 的 "0" 压在网格上）。
    // 规则：
    //   1) 沿轴向后退（离开角点），横向偏移取「离另外两条棱的轴线更远」的一侧；
    //   2) 三个数字之间再做一次去重叠：间距不足的沿连线互推，保证可读。
    // 后退距离/最小间距按实际标签宽度走（§151）：固定 R=12/GAP=24 是按
    // 两位数调的，遇到 "-2.391" 这类五字符标签时中心推开了、字形仍相连，
    // 三个数字依旧黏成一团。字号 11px 下量宽再取半，保证任何内容都放得下。
    ctx.font = '11px system-ui, sans-serif';
    // measureText 在精简环境（测试 stub、导出 worker）可能缺：回退按字符数估宽
    const labelW = (v) => {
      const s = fmtNum(v, 3);
      const m = typeof ctx.measureText === 'function' ? ctx.measureText(s) : null;
      return (m && m.width) || s.length * 6.5;
    };
    const R = Math.max(12, ...lines.map(([, , axis]) => {
      const g = geo.find((q) => q.axis === axis);
      return labelW(g.a[axis]) / 2 + 6;
    }));
    const GAP = Math.max(24, ...lines.map(([, , axis]) => {
      const g = geo.find((q) => q.axis === axis);
      return (labelW(g.a[axis]) + labelW(g.b[axis])) / 2 + 10;
    }));
    const distToSeg = (p, s, e) => {    // 点到线段的距离
      const vx = e[0] - s[0], vy = e[1] - s[1];
      const wx = p[0] - s[0], wy = p[1] - s[1];
      const L2 = vx * vx + vy * vy;
      const t = L2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
      return Math.hypot(p[0] - (s[0] + vx * t), p[1] - (s[1] + vy * t));
    };
    for (const g of geo) {
      const nx = -g.uy, ny = g.ux;      // 轴的法向（两个候选方向）
      let best = null;
      for (const s of [1, -1]) {
        const c = [g.pa[0] - g.ux * R + nx * s * R, g.pa[1] - g.uy * R + ny * s * R];
        // 与另外两条棱轴线的最小距离（越大越不压线）
        let m = Infinity;
        for (const o of geo) {
          if (o === g) continue;
          m = Math.min(m, distToSeg(c, o.pa, o.pb));
        }
        if (!best || m > best.m) best = { m, c };
      }
      g.start = best.c;
    }
    // 去重叠：两两间距不足的沿连线互推；同时避开另外两条棱的轴线
    // （数字压在别人的轴线上同样看不清 —— 截图里 x 的 "4" 就压在了竖直的 z 轴上）
    const LINE_CLEAR = 7;                // 起点数字离别的棱轴线的最小距离（px）
    const closestOn = (p, s, e) => {    // 线段上离 p 最近的点
      const vx = e[0] - s[0], vy = e[1] - s[1];
      const wx = p[0] - s[0], wy = p[1] - s[1];
      const L2 = vx * vx + vy * vy;
      const t = L2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
      return [s[0] + vx * t, s[1] + vy * t];
    };
    for (let it = 0; it < 24; it++) {
      let moved = false;
      for (let i = 0; i < geo.length; i++) {
        for (let j = i + 1; j < geo.length; j++) {
          const A = geo[i].start, B = geo[j].start;
          let dx = B[0] - A[0], dy = B[1] - A[1];
          let d = Math.hypot(dx, dy);
          if (d >= GAP) continue;
          if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
          const push = (GAP - d) / 2 + 0.5;
          const ux = dx / d, uy = dy / d;
          A[0] -= ux * push; A[1] -= uy * push;
          B[0] += ux * push; B[1] += uy * push;
          moved = true;
        }
      }
      for (let i = 0; i < geo.length; i++) {
        const P = geo[i].start;
        for (const o of geo) {
          if (o === geo[i]) continue;
          const q = closestOn(P, o.pa, o.pb);
          let dx = P[0] - q[0], dy = P[1] - q[1];
          let d = Math.hypot(dx, dy);
          if (d >= LINE_CLEAR) continue;
          if (d < 1e-6) { dx = 0; dy = -1; d = 1; }
          const push = LINE_CLEAR - d + 0.5;
          P[0] += (dx / d) * push; P[1] += (dy / d) * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
    // 先把三条棱画完（描边的光晕会改 strokeStyle，边线要先画）
    for (const g of geo) {
      ctx.beginPath();
      ctx.moveTo(g.pa[0], g.pa[1]);
      ctx.lineTo(g.pb[0], g.pb[1]);
      ctx.stroke();
    }
    for (let i = 0; i < geo.length; i++) {
      const g = geo[i];
      const pa = g.pa, pb = g.pb;
      const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
      // 轴名
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = tok.textSecondary;
      const off = g.axis === 'x' ? [0, 10] : g.axis === 'y' ? [0, 10] : [12, 0];
      ctx.fillText(g.axis, mid[0] + off[0], mid[1] + off[1]);
      // 端点刻度值
      const nx = -g.uy, ny = g.ux;
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = tok.muted;
      const sTxt = fmtNum(g.a[g.axis], 3);
      const eTxt = fmtNum(g.b[g.axis], 3);
      const sPos = g.start;
      // end 标签沿轴向外伸半个字宽（§151）：固定 9px 偏移对 "2.34" 够用，
      // 对 "12.58" 这类宽标签会让字形压到曲面/棱线上，光晕救不回可读性
      const eM = typeof ctx.measureText === 'function' ? ctx.measureText(eTxt) : null;
      const eOut = ((eM && eM.width) || eTxt.length * 6.5) / 2 + 6;
      const ePos = [pb[0] + g.ux * eOut + nx * 9, pb[1] + g.uy * eOut + ny * 9];
      // 描边打底：数字压在网格线/曲面上时也能看清（画布底色做光晕）。
      // 透明导出时不能打底 —— 不透明的底色会在透明背景上留下白斑
      const halo = (opts.transparent || typeof ctx.strokeText !== 'function') ? null : tok.surface;
      if (halo) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = halo;
        ctx.strokeText(sTxt, sPos[0], sPos[1]);
        ctx.strokeText(eTxt, ePos[0], ePos[1]);
      }
      ctx.fillText(sTxt, sPos[0], sPos[1]);
      ctx.fillText(eTxt, ePos[0], ePos[1]);
    }
    ctx.restore();
  }

  function projPoint(pw) {
    const nx = (pw.x - cx) / hx, ny = (pw.y - cy) / hy, nz = (pw.z - cz) / hz;
    const r = rot(nx, ny, nz);
    return proj(r);
  }

  ctx.restore();
  return { empty: false, zLo, zHi };
}
