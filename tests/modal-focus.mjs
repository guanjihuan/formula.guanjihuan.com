// 弹层焦点陷阱的浏览器自检：跑 tests/modal-focus.html
// 用法：node tests/modal-focus.mjs
import { runPageCheck } from './browser-page.mjs';
let failed = 0;
try {
  const { text, pageErrors, skipped } = await runPageCheck('/tests/modal-focus.html');
  if (skipped) { console.log(text); process.exit(0); }
  console.log(text.trim());
  if (!/RESULT: PASS/.test(text)) failed++;
  if (pageErrors.length) { failed++; console.log('FAIL 页面异常 — ' + pageErrors.join(' | ').slice(0, 400)); }
} catch (e) { failed++; console.log('FAIL 跑不起来 — ' + e.message); }
console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS');
process.exit(failed ? 1 : 0);
