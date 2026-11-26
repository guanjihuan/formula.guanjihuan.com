// 撤销 / 重做链的 node 端自检：node tests/history.test.mjs
//
// 盯的是三件事：
//   ① 撤销之后**等过 700ms 提交窗口**再按 Ctrl+Y，重做链还在（以前会被
//      还原流程末尾的落盘标记当成「用户的新编辑」清掉）；
//   ② 那次落账不会往撤销栈里多压一条重复条目（以前多压一条 → 下一次
//      Ctrl+Z 按了没反应）；
//   ③ 基本链路：撤销 → 重做 → 再撤销，状态来回对得上。
//
// 用真模块（state.js / model.js / history.js），只把界面回调换成
// 「重新编译 + 自动适配」那一段 —— 还原流程里改写 y 窗口的正是它。
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
vm.runInThisContext(fs.readFileSync(path.join(root, 'libs/math.js'), 'utf8'), { filename: 'math.js' });

// history.js 把 Ctrl+Z 绑在全局 keydown 上；node 里没有 window，补一个最小的。
globalThis.window = { addEventListener() {}, removeEventListener() {} };

const { defaultState } = await import('../src/app/state.js');
const { compileAll, syncParams, autoFit } = await import('../src/app/model.js');
const { History } = await import('../src/app/history.js');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 造一个「有界面回调」的 app：restore = 重新编译 + 自动适配（会改写 y 窗口）
function makeApp(text) {
  const state = defaultState();
  state.plots[0].text = text;
  const app = { state };
  const recompile = () => {
    app.compiled = compileAll(app.state);
    syncParams(app.state, false, app.compiled);
    app.values = [];
    autoFit(app.state, app.compiled, app.values);
  };
  const history = new History(app, {
    restore: () => { recompile(); history.markDirty(); },   // 还原后界面重建 → 落盘标记
  });
  recompile();
  return { app, history, recompile };
}

// ---------- ① 撤销后等过 700ms，重做链仍在 ----------
{
  const { app, history, recompile } = makeApp('x^2');
  app.state.plots[0].text = 'x^3';
  recompile();
  history.markDirty();
  await sleep(900);                       // 提交去抖窗口过去 → 条目落账
  ok(history.undoStack.length === 1, '编辑后有一条撤销记录', `undo=${history.undoStack.length}`);
  history.undo();
  ok(app.state.plots[0].text === 'x^2', '撤销回到 x^2', app.state.plots[0].text);
  ok(history.canRedo, '撤销后重做链可用', `canRedo=${history.canRedo}`);
  await sleep(900);                       // 还原流程末尾那次落账在此触发
  ok(history.canRedo, '撤销后等过 700ms，重做链仍然可用', `canRedo=${history.canRedo}`);
  ok(history.undoStack.length === 0, '那次落账没有往撤销栈里多压条目', `undo=${history.undoStack.length}`);
  ok(history.redo(), '重做成功', `canRedo=${history.canRedo}`);
  ok(app.state.plots[0].text === 'x^3', '重做回到 x^3', app.state.plots[0].text);
}

// ---------- ② 撤销 → 重做 → 再撤销 ----------
{
  const { app, history, recompile } = makeApp('sin(x)');
  app.state.plots[0].text = 'cos(x)';
  recompile();
  history.markDirty();
  await sleep(900);
  history.undo();
  await sleep(900);
  history.redo();
  await sleep(900);
  ok(app.state.plots[0].text === 'cos(x)', '撤销后再重做回到 cos(x)', app.state.plots[0].text);
  ok(history.undo(), '重做后还能再撤销');
  await sleep(900);
  ok(app.state.plots[0].text === 'sin(x)', '再撤销回到 sin(x)', app.state.plots[0].text);
}

// ---------- ③ 连续编辑合并成一步 ----------
{
  const { app, history, recompile } = makeApp('a');
  for (const t of ['b', 'c', 'd']) {
    app.state.plots[0].text = t;
    recompile();
    history.markDirty();
    await sleep(60);                      // 三次都在去抖窗口内
  }
  await sleep(900);
  ok(history.undoStack.length === 1, '连续三次输入合并成一步', `undo=${history.undoStack.length}`);
  history.undo();
  ok(app.state.plots[0].text === 'a', '撤一步回到最初', app.state.plots[0].text);
}

console.log(fail ? `\n${failures.join('\n')}\n\n失败 ${pass + fail} / ${pass + fail}` : `\n通过 ${pass} / ${pass}`);
if (fail) process.exit(1);
