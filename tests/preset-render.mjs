// 浏览器端自检的驱动（真页面 tests/preset-render.html 跑检查）
// 用法：node tests/preset-render.mjs
import { runPageCheck } from './browser-page.mjs';

// 逐个载入 160+ 个预设，每个都要等一帧再扫画布像素 —— 默认 60s 不够用
const { text, pageErrors, skipped } = await runPageCheck('/tests/preset-render.html', { timeoutMs: 180000 });
// 页面侧会写 RESULT: FAIL —— 不检查它的话，这个自检永远退出 0，
// 红了也是绿的（docs/testing.md 承诺的是「逐个载入都能画出来」的检查）
if (skipped) { console.log(text); process.exit(0); }
console.log(text);
if (pageErrors && pageErrors.length) console.log('页面异常:', pageErrors.slice(0, 5));
process.exit(/RESULT: PASS/.test(text) && !(pageErrors && pageErrors.length) ? 0 : 1);
