// 「三指手势」的浏览器端自检：跑 tests/three-finger.html（真应用内嵌在 iframe 里）。
// 缺陷与修复见 tests/three-finger.html 顶部注释与 src/app/canvas.js 的 _move。
//
// 用法：node tests/three-finger.mjs
//   （浏览器用 CHROME=/path/to/chrome 指定；找不到就打印 SKIP 并以 0 退出）
import { runPageCheck } from './browser-page.mjs';

let failed = 0;
try {
  const { text, pageErrors, skipped } = await runPageCheck('/tests/three-finger.html');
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
  console.log(`FAIL  三指手势自检跑不起来 — ${e.message}`);
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
