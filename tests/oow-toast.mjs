// 「曲线在窗口外」提醒（_warnOutOfWindow）的浏览器自检：
// 真应用内嵌在 iframe 里，由 tests/oow-toast.html 跑检查，
// 本文件只负责驱动浏览器、收结果。
//
// 用法：node tests/oow-toast.mjs
import { runPageCheck } from './browser-page.mjs';

let failed = 0;
try {
  const { text, pageErrors, skipped } = await runPageCheck('/tests/oow-toast.html');
  if (skipped) {
    console.log(text);
    process.exit(0);
  }
  console.log(text.trim());
  if (!/RESULT: PASS/.test(text)) failed++;
  if (pageErrors.length) {
    failed++;
    console.log(`FAIL  页面里有未捕获异常 — ${pageErrors.join(' | ').slice(0, 300)}`);
  }
} catch (e) {
  failed++;
  console.log(`FAIL  窗口外提醒自检跑不起来 — ${e.message}`);
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
