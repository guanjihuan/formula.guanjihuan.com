// 空状态（绘图区还没有可绘制的公式）里的快捷示例
//
// 为什么是「随机」而不是固定的两条：固定的两条把入口锁死在那两条曲线上，
// 每次进来看到的都是同一张图，探索面永远停在起点。改成从池子里随机抽两条 ——
// 每次空状态出现都可能给出没见过的曲线，同时仍按当前坐标系抽，
// 抽到的公式一定能在当前坐标系里画出来（池子里的每条都经过自检）。
//
// 条目字段：
//   label  按钮文案（「示例：心形线」里的「心形线」）
//   texts  公式文本；参数方程给两式（x(t)、y(t)）
//   params 这条示例的参数初值（点下去时写进参数表）：
//          按钮说「三瓣玫瑰」而参数表里的 k 还是 1，画出来就是五瓣 ——
//          文案与画面对不上。给出初值，两者才是同一件事。
export const ES_POOL = {
  cartesian: [
    { label: '正弦', texts: ['\\sin(x)'] },
    { label: '抛物线', texts: ['x^2-4'] },
    { label: '高斯钟形', texts: ['e^{-x^2/8}'] },
    { label: '阻尼振荡', texts: ['e^{-0.3 x}\\sin(5 x)'] },
    { label: '双曲线', texts: ['1/x'] },
    { label: '正切', texts: ['\\tan(x)'] },
    { label: '三次曲线', texts: ['x^3-3x'] },
  ],
  polar: [
    { label: '心形线', texts: ['1+\\cos(\\theta)'] },
    { label: '螺线', texts: ['a\\theta'], params: { a: 1 } },
    { label: '玫瑰线', texts: ['\\cos(3\\theta)'] },
    { label: '四瓣玫瑰', texts: ['2\\cos(2\\theta)'] },
    { label: '椭圆', texts: ['1/(1+0.5\\cos(\\theta))'] },
    { label: '五瓣玫瑰', texts: ['\\cos(5\\theta)'] },
  ],
  parametric: [
    { label: '圆', texts: ['\\cos(t)', '\\sin(t)'] },
    { label: 'Lissajous', texts: ['\\sin(3t)', '\\sin(2t)'] },
    { label: '摆线', texts: ['t-\\sin(t)', '1-\\cos(t)'] },
    { label: '螺旋线', texts: ['t\\cos(t)', 't\\sin(t)'] },
    // 三叶玫瑰：r = cos(3t) 的参数式是 x = cos(3t)·cos t、y = cos(3t)·sin t。
    // 此前写的是 (cos 3t, sin 3t) —— 那是 x²+y²=1 的单位圆被走了三遍，
    // 画出来是个圆，与「三叶玫瑰」这个文案对不上。
    { label: '三叶玫瑰', texts: ['\\cos(3t)\\cos(t)', '\\cos(3t)\\sin(t)'] },
    { label: '抛物线', texts: ['t', 't^2'] },
  ],
  surface: [
    { label: '波面', texts: ['a\\cos(k\\sqrt{x^2+y^2})'], params: { a: 1, k: 1 } },
    { label: '猴鞍面', texts: ['x^3 - 3 x y^2'] },
    { label: '高斯碗', texts: ['e^{-(x^2+y^2)/2}'] },
    { label: '鞍面', texts: ['x^2-y^2'] },
    { label: '双曲抛物面', texts: ['x y'] },
    { label: '锥面', texts: ['\\sqrt{x^2+y^2}'] },
  ],
};

// 从池子里随机抽 n 条示例。
// exclude 是「当前正在展示的那几条」：抽的时候避开它们，保证
// 「重新出现一次空状态就换个花样」，而不是反复给同一对。
// 池子不够抽时退回整池（宁可重复也不能给不出按钮）。
export function pickEmptyExamples(kind, n = 2, exclude = [], rnd = Math.random) {
  const pool = ES_POOL[kind] || [];
  const rest = pool.filter((e) => !exclude.includes(e));
  const bag = (rest.length >= n ? rest : pool).slice();
  const out = [];
  while (out.length < n && bag.length) {
    const i = Math.min(bag.length - 1, Math.floor(rnd() * bag.length));
    out.push(bag.splice(i, 1)[0]);
  }
  return out;
}
