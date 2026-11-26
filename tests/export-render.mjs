// 导出渲染的浏览器端自检：跑 tests/export-render.html（真画布）。
// 本文件只负责驱动浏览器、收结果。
//
// 用法：node tests/export-render.mjs
//   （浏览器用 CHROME=/path/to/chrome 指定；找不到就打印 SKIP 并以 0 退出）
//
// 为什么不用 --virtual-time-budget + --dump-dom（老做法，见 tests/export-render.sh）：
//   页面里是整个应用（定时器、动画帧一直有活干），虚拟时钟下 chromium 永远等不到
//   「空闲」—— 页面挂死，--dump-dom 迟迟不返回（实测 >240s 挂住）。
//   docs/testing.md 里记着同一个病根：老版本的 tests/view-reset.sh 就是这样挂住的，
//   已改成 tests/view-reset.mjs（真实时钟 + CDP）。导出渲染这套当时漏改了。
import { runPageCheck } from './browser-page.mjs';

let failed = 0;
try {
  const { text, pageErrors, skipped } = await runPageCheck('/tests/export-render.html');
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
  console.log(`FAIL  导出渲染自检跑不起来 — ${e.message}`);
}

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
