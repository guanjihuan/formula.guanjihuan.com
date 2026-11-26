// 主题与设计 token（基于 dataviz 校验过的色板；曲线色为固定槽位顺序，永不循环重排）
const SERIES_LIGHT = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e878a4', '#008300', '#4a3aa7', '#e34948'];
const SERIES_DARK = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'];

// 分类色板只有 8 个槽（dataviz 校验过的上限：同屏 12 条线已无法再按色相
// 互不冲突地铺开，硬加颜色只会破坏已验证的相邻色差门槛）。
// 但曲线数上限是 12 条 → 第 9~12 条必然与前面某条同色；用户还可以点侧栏
// 的色块手动改色，同样可能撞色。图例里两个一模一样的色块，用户根本分不清谁是谁。
// 按 dataviz 的「辅助编码」规则（颜色之外的第二编码：直接标注 / 间隔 / 纹理），
// 给「与前面某条同色」的曲线配一条互不相同的线型：颜色照旧，线型负责区分。
//
// 线型池要够用：曲线上限 12 条，最坏情况 12 条全是同一个颜色 → 需要
// 1 条实线 + 11 条互不相同的虚线才区分得开（每条线型两两不同，且都与实线不同）。
export const SERIES_DASH = [
  [8, 4],           // 长划
  [3, 3],           // 短划
  [12, 4, 3, 4],    // 长划 + 点
  [2, 4],           // 点划
  [6, 2],           // 短长划
  [1, 3],           // 点线
  [10, 3, 2, 3],    // 长划 + 点划
  [4, 2, 1, 2],     // 短划 + 点
  [16, 6],          // 超长划
  [2, 2, 2, 6],     // 三点划
  [5, 5, 1, 5],     // 疏点划
];

// 色板槽数（两条曲线的颜色槽位上限）
export const SERIES_COUNT = SERIES_LIGHT.length;

// 线型分配：按「实际用色」分组，而不是按曲线下标。
//
// 为什么不能按下标分配：色板 8 槽、曲线可达 12 条，按下标给第 9~12 条配虚线
// 只覆盖了「自动配色撞色」这一种情况。用户点一下侧栏色块就能把任意一条曲线
// 改成任意颜色（比如把第 1 条改成第 2 条的颜色），两条同色曲线就画得一模一样 ——
// 线型还是两条实线，图例里还是两个一样的色块，分不出谁是谁。
//
// 不变式：同色的一组曲线里，第 1 条实线，第 2 条及以后必须拿到互不相同的线型。
// 这样「颜色 + 线型」这个组合对任何两条曲线都不重复。
//
// colorIdxs：每条曲线实际占用的色板槽位（调用方负责归一化到 0..色板长度-1）
// 返回与入参等长的数组：null = 实线，其余是 setLineDash 的参数
export function dashPlan(colorIdxs) {
  const out = new Array(colorIdxs.length).fill(null);
  const groups = new Map();      // 色槽 → 该组已占用的线型序号（Set）
  const usedGlobally = new Set(); // 全局已用过的线型序号
  for (let i = 0; i < colorIdxs.length; i++) {
    const c = colorIdxs[i];
    let group = groups.get(c);
    if (!group) {
      groups.set(c, new Set());
      continue;                   // 组内第一条：实线
    }
    // 优先挑「组内没用过、且全局也没用过」的线型：不同色组的虚线样式也各不相同，
    // 12 条曲线同屏时不会全是同一种虚线；全局用完了再退到「组内没用过」
    let pick = -1;
    for (let d = 0; d < SERIES_DASH.length && pick < 0; d++) {
      if (group.has(d) || usedGlobally.has(d)) continue;
      pick = d;
    }
    if (pick < 0) {
      for (let d = 0; d < SERIES_DASH.length && pick < 0; d++) {
        if (!group.has(d)) pick = d;
      }
    }
    // 线型池被同一组用光（>5 条同色）才会到这里：已经无法再区分，只能重复一条
    // （12 条曲线上限 + 4 种线型，正常用不到）
    if (pick < 0) pick = 0;
    group.add(pick);
    usedGlobally.add(pick);
    out[i] = SERIES_DASH[pick];
  }
  return out;
}

// 3D 高度着色：蓝单色序列（100→700），暗色模式下反向着色（高=亮）
export const RAMP_BLUE = [
  [0.0, '#cde2fb'], [0.15, '#9ec5f4'], [0.3, '#6da7ec'], [0.45, '#3987e5'],
  [0.6, '#256abf'], [0.75, '#184f95'], [0.9, '#104281'], [1.0, '#0d366b'],
];

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rampColor(t, dark) {
  t = Math.max(0, Math.min(1, t));
  const tt = dark ? 1 - t : t; // 暗色模式下高值更亮
  let a = RAMP_BLUE[0], b = RAMP_BLUE[RAMP_BLUE.length - 1];
  for (let i = 0; i < RAMP_BLUE.length - 1; i++) {
    if (tt >= RAMP_BLUE[i][0] && tt <= RAMP_BLUE[i + 1][0]) { a = RAMP_BLUE[i]; b = RAMP_BLUE[i + 1]; break; }
  }
  const f = (tt - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const ca = hexToRgb(a[1]), cb = hexToRgb(b[1]);
  const mix = ca.map((v, i) => Math.round(v + (cb[i] - v) * f));
  return `rgb(${mix[0]},${mix[1]},${mix[2]})`;
}

// ---------- 3D 配色的热路径 ----------
// 3D 曲面每个 quad 都要一条 fillStyle 字符串。res=90 时每帧 8100 个 quad，
// 早先的配色链路（rampColor 插值 → 拼一条 rgb 串 → shadeRgb 用正则把这条串
// 解析回来 → 乘光照 → 再拼一条串）光配色就要 ~10ms/帧，占整帧一半以上，
// 而且每 quad 两次字符串分配 + 一次正则匹配 + 三次数组分配。
//
// 改法（视觉上逐像素等价，每通道最多差 2 级，实测 8100 个 quad 里 1347 个通道有差）：
//   ① 高度色带按 512 级预量化成一张查表（每主题一份，懒建）——
//      512 级比色带自身的分辨率（0xcd→0x0d 共 176 级）还细，肉眼无差别，
//      但每个 quad 不用再在 8 个色标里插值、也不用反复 parseInt 解析 hex；
//   ② 光照缩放直接乘在查表结果上，一次拼出最终的 rgb 串（不再解析字符串）。
const RAMP_STEPS = 512;
const _rampTables = new Map();

function rampRgb(t, dark) {
  t = Math.max(0, Math.min(1, t));
  const tt = dark ? 1 - t : t;
  let a = RAMP_BLUE[0], b = RAMP_BLUE[RAMP_BLUE.length - 1];
  for (let i = 0; i < RAMP_BLUE.length - 1; i++) {
    if (tt >= RAMP_BLUE[i][0] && tt <= RAMP_BLUE[i + 1][0]) { a = RAMP_BLUE[i]; b = RAMP_BLUE[i + 1]; break; }
  }
  const f = (tt - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const ca = hexToRgb(a[1]), cb = hexToRgb(b[1]);
  return [
    Math.round(ca[0] + (cb[0] - ca[0]) * f),
    Math.round(ca[1] + (cb[1] - ca[1]) * f),
    Math.round(ca[2] + (cb[2] - ca[2]) * f),
  ];
}

function rampTable(dark) {
  const key = dark ? 'd' : 'l';
  let t = _rampTables.get(key);
  if (t) return t;
  t = new Uint8Array(RAMP_STEPS * 3);
  for (let i = 0; i < RAMP_STEPS; i++) {
    const c = rampRgb(i / (RAMP_STEPS - 1), dark);
    t[i * 3] = c[0]; t[i * 3 + 1] = c[1]; t[i * 3 + 2] = c[2];
  }
  _rampTables.set(key, t);
  return t;
}

// 8 位通道：取整 + 夹到 0..255
function ch(v) { const r = Math.round(v); return r < 0 ? 0 : r > 255 ? 255 : r; }

// 拼一条 rgb 串（通道已由调用方算好）
export function rgbStr(r, g, b) { return `rgb(${ch(r)},${ch(g)},${ch(b)})`; }

// '#rrggbb' 或 'rgb(r,g,b)' → [r,g,b]
export function colorRgb(c) {
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(c);
  if (m) return [+m[1], +m[2], +m[3]];
  return hexToRgb(c);
}

// 3D 热路径：一次算出「高度色 + 光照」的最终颜色串
// 「同一个颜色 → 同一条串」的缓存：最终 rgb 本来就是 8 位整数，
// 同一片曲面上相邻的四边形经常算出同一个颜色 —— 命中缓存就不用再拼串。
// 3D 曲面每帧要给上千个四边形着色（res=90 时 8100 个），每次都拼一条
// 新串就是每帧几百 KB 的垃圾（自动旋转与播放时每帧都产生）。
// 键是最终的三通道值（与主题无关：深浅两套色带算出来的颜色不同就是不同的键）。
const _shadedCache = new Map();
export function rampColorShaded(t, dark, mul) {
  const tab = rampTable(dark);
  let idx = Math.round(t * (RAMP_STEPS - 1));
  if (!(idx >= 0)) idx = 0; else if (idx > RAMP_STEPS - 1) idx = RAMP_STEPS - 1;
  const o = idx * 3;
  const m = mul == null ? 1 : mul;
  const r = ch(tab[o] * m), g = ch(tab[o + 1] * m), b = ch(tab[o + 2] * m);
  const key = (r << 16) | (g << 8) | b;
  let s = _shadedCache.get(key);
  if (s === undefined) {
    s = `rgb(${r},${g},${b})`;
    if (_shadedCache.size > 65536) _shadedCache.clear();   // 兜底：不让缓存无限长
    _shadedCache.set(key, s);
  }
  return s;
}

export function shadeRgb(colorHexOrRgb, mul) {
  // 对颜色做明暗缩放（用于 3D 光照）
  let m = /rgb\((\d+),(\d+),(\d+)\)/.exec(colorHexOrRgb);
  let c;
  if (m) c = [+m[1], +m[2], +m[3]];
  else c = hexToRgb(colorHexOrRgb);
  c = c.map((v) => Math.max(0, Math.min(255, Math.round(v * mul))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function tokens(themeMode) {
  const dark = themeMode === 'dark';
  return {
    dark,
    surface: dark ? '#1a1a19' : '#fcfcfb',
    page: dark ? '#0d0d0d' : '#f9f9f7',
    textPrimary: dark ? '#ffffff' : '#0b0b0b',
    textSecondary: dark ? '#c3c2b7' : '#52514e',
    // 浅色下 #898781 对白底只有 3.6:1（AA 要求 4.5:1），压深一档；深色底上原值达标不动
    muted: dark ? '#898781' : '#71706a',
    grid: dark ? '#2c2c2a' : '#e1e0d9',
    gridMinor: dark ? '#222220' : '#f0efec',
    axis: dark ? '#383835' : '#c3c2b7',
    axisStrong: dark ? '#6b6a64' : '#8f8e88',
    // 与 css/style.css 的 --border（0.12）一致：绘图区边框紧挨面板边框，两者必须同深浅
    border: dark ? 'rgba(255,255,255,0.12)' : 'rgba(11,11,11,0.12)',
    series: dark ? SERIES_DARK : SERIES_LIGHT,
    tooltipBg: dark ? 'rgba(38,38,36,0.96)' : 'rgba(255,255,255,0.97)',
    // 图例底：此前硬编码在 scene.js（0.88 白 / 0.85 黑）—— 浅色下白底 88%
    // 盖在 #fcfcfb 的绘图区上几乎看不出有框（边框只有 12% 黑）。收进来统一管：
    // 浅色压低不透明度并加深、深色维持原来的黑，两边都比 tooltipBg 更透
    // （图例下面是曲线，透一点才不显得糊了一块）。
    legendBg: dark ? 'rgba(30,30,28,0.92)' : 'rgba(252,252,250,0.94)',
    crosshair: dark ? 'rgba(255,255,255,0.28)' : 'rgba(11,11,11,0.22)',
  };
}

// 当前生效主题：只有浅/深两档，默认深色（「跟随系统」档已移除；
// 旧存档/分享链接里的 'auto' 由 state.js 的读侧清洗为默认深色）
export function resolveTheme(pref) {
  return pref === 'light' ? 'light' : 'dark';
}
