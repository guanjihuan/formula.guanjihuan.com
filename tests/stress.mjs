// 交互压力自检的驱动（tests/stress.html）
//
// 这一组不验「某个功能的结果对不对」，只验「点下去会不会炸」：
// 把界面上每条路径都走一遍，盯住应用窗口里的运行时错误与未处理的
// Promise 拒绝。别的自检各自覆盖一两个功能，这里覆盖的是「组合起来
// 也能跑」。
import { runPageCheck } from './browser-page.mjs';

const { text, pageErrors, skipped } = await runPageCheck('/tests/stress.html', { timeoutMs: 180000 });
if (skipped) {
  console.log(text);
  process.exit(0);
}
console.log(text);
const failed = /RESULT: FAIL/.test(text) || pageErrors.length > 0;
if (pageErrors.length) console.log('页面异常:\n' + pageErrors.join('\n'));
process.exit(failed ? 1 : 0);
