// 应用层逻辑测试：node tests/app.test.mjs
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

const { computeValues, EASINGS } = await import('../src/app/anim.js');
const { defaultState, applyPreset, serialize, deserialize, PRESETS, uid } = await import('../src/app/state.js');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
function near(a, b, tol = 1e-9) { return Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)); }

// ---------- 1. 动画取值：起点为当前值 v ----------
function mkState(cfg, extra = {}) {
  const s = defaultState();
  s.paramCfg = { k: { v: 4, min: 1, max: 9, step: 0.01, animOn: true, phase: 0, ...cfg } };
  Object.assign(s.anim, { easing: 'linear', loop: 'loop' }, extra);
  return s;
}
{
  // 循环往复：v → max → min → v（一个周期走满 [min, max]，且首尾连续）
  const s = mkState();
  const v0 = computeValues(s, 0).k;
  ok(near(v0, 4), '动画起点 = 当前值 v', `got ${v0}`);
  ok(near(computeValues(s, 0.3125).k, 9), '循环往复到达上限 max', `got ${computeValues(s, 0.3125).k}`);
  ok(near(computeValues(s, 0.8125).k, 1), '循环往复到达下限 min', `got ${computeValues(s, 0.8125).k}`);
  ok(near(computeValues(s, 1).k, 4), '周期边界连续（回到 v）', `got ${computeValues(s, 1).k}`);
  // 全程不越界
  let inRange = true;
  for (let i = 0; i <= 200; i++) {
    const v = computeValues(s, i / 200).k;
    if (v < 1 - 1e-9 || v > 9 + 1e-9) inRange = false;
  }
  ok(inRange, '循环往复全程不越界');
}
{
  // 单程折返：v → max → v
  const s = mkState({}, { loop: 'pingpong' });
  ok(near(computeValues(s, 0).k, 4), '折返起点 = v');
  ok(near(computeValues(s, 0.5).k, 9), '折返中点 = max', `got ${computeValues(s, 0.5).k}`);
  ok(near(computeValues(s, 0.75).k, 6.5), '折返 3/4 处 = 中间值', `got ${computeValues(s, 0.75).k}`);
  ok(near(computeValues(s, 1).k, 4), '折返末尾 = v', `got ${computeValues(s, 1).k}`);
}
{
  // 未勾选动画的参数固定为 v
  const s = mkState({ animOn: false });
  ok(near(computeValues(s, 0.37).k, 4), '未动画参数恒为 v');
}
{
  // 相位错开：整条曲线沿时间轴平移 phase
  const base = mkState();
  const s = mkState({ phase: 0.25 });
  ok(near(computeValues(s, 0).k, computeValues(base, 0.25).k), '相位偏移生效',
    `got ${computeValues(s, 0).k} vs ${computeValues(base, 0.25).k}`);
}
{
  // 缓动不改变端点，且仍能走满 [min, max]
  for (const name of Object.keys(EASINGS)) {
    const s = mkState({}, { easing: name });
    ok(near(computeValues(s, 0).k, 4), `缓动 ${name} 起点 = v`, `got ${computeValues(s, 0).k}`);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 4000; i++) {
      const v = computeValues(s, i / 4000).k;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    ok(hi > 8.99 && hi <= 9 + 1e-9, `缓动 ${name} 能到达上限`, `got ${hi}`);
    ok(lo < 1.01 && lo >= 1 - 1e-9, `缓动 ${name} 能到达下限`, `got ${lo}`);
  }
}
{
  // v 超出范围时被夹紧
  const s = mkState({ v: 100 });
  ok(near(computeValues(s, 0).k, 9), '越界 v 被夹到上限');
}

// ---------- 2. 预设：动画参数在 t=0 取预设值 ----------
for (const p of PRESETS) {
  const st = defaultState();
  applyPreset(st, p);
  const vals = computeValues(st, 0);
  let allStartAtV = true;
  for (const [name, cfg] of Object.entries(st.paramCfg)) {
    if (cfg.animOn && !near(vals[name], cfg.v)) allStartAtV = false;
  }
  ok(allStartAtV, `预设「${p.title}」动画参数起点为预设值`, JSON.stringify(vals));
}

// ---------- 3. 序列化往返 ----------
{
  const st = defaultState();
  st.kind = 'polar';
  st.plots = [{ id: 'x', text: '\\cos(k\\theta)', text2: '', visible: false }];
  st.paramCfg.k = { v: 3, min: 1, max: 9, step: 0.1, animOn: true, phase: 0.25 };
  st.anim.duration = 9; st.anim.easing = 'sine'; st.anim.loop = 'pingpong';
  st.view2d.xMin = -3; st.view3d.res = 50;
  const back = deserialize(JSON.parse(JSON.stringify(serialize(st))));
  ok(back.kind === st.kind, 'kind 往返');
  ok(back.plots[0].text === st.plots[0].text && back.plots[0].visible === false, 'plots 往返');
  ok(near(back.paramCfg.k.v, 3) && back.paramCfg.k.animOn === true && near(back.paramCfg.k.phase, 0.25), 'paramCfg 往返');
  ok(back.anim.duration === 9 && back.anim.easing === 'sine' && back.anim.loop === 'pingpong', 'anim 往返');
  ok(back.view2d.xMin === -3 && back.view3d.res === 50, 'view 往返');
}

// ---------- 4. 默认状态自洽 ----------
{
  const st = defaultState();
  ok(st.plots.length === 1 && st.anim.duration === 6, '默认状态合理');
  const back = deserialize({});
  ok(back.kind === 'cartesian' && back.plots.length === 1, '空输入得到默认状态');
}

// ---------- 5. 预设的 autoY 语义 ----------
{
  const withY = PRESETS.find((p) => p.view && p.view.yMin !== undefined);
  const onlyX = PRESETS.find((p) => p.view && p.view.yMin === undefined && p.view.xMin !== undefined);
  const st = defaultState();
  st.view2d.yMin = -1.4; st.view2d.yMax = 1.4;   // 模拟上一个预设留下的 y 范围
  applyPreset(st, withY);
  ok(st.view2d.autoY === false, `预设「${withY.title}」给出 y 范围 → 不再自动缩放`);
  // 再把 y 范围设回 -1.4（模拟「上一个预设留下的 y 范围」）：只给 x 范围的预设
  // 不该自己动 y —— 这一段不依赖 withY/onlyX 是哪两个预设（预设顺序会调整）
  st.view2d.yMin = -1.4; st.view2d.yMax = 1.4;
  applyPreset(st, onlyX);
  ok(st.view2d.autoY === true, `预设「${onlyX.title}」只给 x 范围 → y 需要自动适配`);
  ok(st.view2d.yMin === -1.4 && st.view2d.yMax === 1.4, '自动适配前不改动 y 范围（由 autoFit 负责）');
}

// ---------- 6. 存档：暂存曲线与空曲线原样还原 ----------
{
  // 暂存曲线（pk 字段）随存档往返：切参数方程时收起的曲线刷新后必须还在
  const st = defaultState();
  st.plots = [
    { id: uid(), text: 'sin(t)', text2: 'cos(t)', visible: true },
    { id: uid(), text: 'x^2', text: '', visible: false },
  ];
  const parked = { plots: [{ id: uid(), text: 'A*sin(\\omega x)', text2: '', visible: true, colorIdx: 2 }] };
  const raw = serialize(st, parked);
  ok(Array.isArray(raw.pk) && raw.pk.length === 1, 'serialize: 暂存曲线写入 pk 字段', JSON.stringify(raw.pk));
  ok(raw.pk[0][3] === 2, 'serialize: 暂存曲线的颜色槽位一并保存');
  const back = deserialize(JSON.parse(JSON.stringify(raw)));
  ok(Array.isArray(back.parkedPlots) && back.parkedPlots.length === 1, 'deserialize: 暂存曲线还原到 parkedPlots');
  ok(back.parkedPlots[0].text === 'A*sin(\\omega x)' && back.parkedPlots[0].colorIdx === 2,
    'deserialize: 暂存曲线内容与颜色一致', JSON.stringify(back.parkedPlots[0]));
  // 无暂存时不产生 pk 字段（分享链接体积不受影响）
  const raw2 = serialize(defaultState());
  ok(!('pk' in raw2), 'serialize: 无暂存时不写 pk 字段');
  // 中间的空曲线（用户清空了文本、带颜色槽位）不被过滤：否则后续曲线槽位前移
  const st3 = defaultState();
  st3.plots = [
    { id: uid(), text: 'x^2', text2: '', visible: true, colorIdx: 0 },
    { id: uid(), text: '', text2: '', visible: true, colorIdx: 3 },
    { id: uid(), text: 'sin(x)', text2: '', visible: true, colorIdx: 5 },
  ];
  const back3 = deserialize(serialize(st3));
  ok(back3.plots.length === 3, 'deserialize: 中间的空曲线原样保留', String(back3.plots.length));
  ok(back3.plots[1].colorIdx === 3 && back3.plots[2].text === 'sin(x)',
    'deserialize: 空曲线的颜色槽位与后续曲线位置不变');
  // 结构残缺项（非数组、连可见位都没有）仍被剔除
  const back4 = deserialize({ pl: [['sin(x)', '', 1], 'junk', [null]] });
  ok(back4.plots.length === 1, 'deserialize: 残缺项仍被剔除', String(back4.plots.length));
}

console.log(`\n通过 ${pass} / ${pass + fail}`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
