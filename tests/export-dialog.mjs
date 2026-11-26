// 导出面板的浏览器端自检：跑 tests/export-dialog.html（真应用、真面板）。
// 本文件只负责驱动浏览器、收结果。
//
// 为什么单独一页而不并进 tests/export-render.html：那一页验的是「导出的产物
// 对不对」（像素、调色板、视频容器），这一页验的是「面板说的话对不对」——
// 实际像素、预计体积、实际播放时长、被排除的曲线、导出期间的锁与焦点。
// 两边要驱动的页面结构不同（这一页把整个应用装在 iframe 里）。
//
// 用法：node tests/export-dialog.mjs
//   （浏览器用 CHROME=/path/to/chrome 指定；找不到就打印 SKIP 并以 0 退出）
import { runPageCheck } from './browser-page.mjs';

let failed = 0;
try {
  const { text, pageErrors, skipped } = await runPageCheck('/tests/export-dialog.html', { timeoutMs: 120000 });
  if (skipped) {
    console.log(text);
    process.exit(0);
  }
  console.log(text.trim());
  if (!/RESULT: PASS/.test(text)) failed++;
  if (pageErrors.length) {
    failed++;
    console.log(`FAIL  页面里有未捕获异常 — ${pageErrors.join(' | ').slice(0, 400)}`);
  }
} catch (e) {
  failed++;
  console.log(`FAIL  导出面板自检跑不起来 — ${e.message}`);
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
