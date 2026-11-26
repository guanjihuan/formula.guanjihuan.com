// 「符号键盘：常用符号一个不缺，点一下就插到光标处」的浏览器端自检：
// 真应用内嵌在 iframe 里，由 tests/keypad.html 跑检查，
// 本文件只负责驱动浏览器、收结果。
//
// 用法：node tests/keypad.mjs
//   （浏览器用 CHROME=/path/to/chrome 指定；找不到就打印 SKIP 并以 0 退出）
import { runPageCheck } from './browser-page.mjs';

let failed = 0;
try {
  const { text, pageErrors, skipped } = await runPageCheck('/tests/keypad.html');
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
  console.log(`FAIL  符号键盘自检跑不起来 — ${e.message}`);
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
