// 分享链接端到端往返自检（tests/share-roundtrip.html）
//
// 为什么要单独起一个浏览器自检：分享链接是本项目的门面功能，载荷要经过
// 「state → serialize → base64 → URL → 另一个页面的 decode → mergeShareState」
// 一整条链。node 侧的回归锁只能验其中一段（state.js 的编解码），
// 验不到「接收方的应用真的按这个状态起起来了」——
// 比如某字段压根没进载荷、或还原时被 autoFit/重编译改写，
// 都会表现成「接收方看到的和分享者不一样」。
import { runPageCheck } from './browser-page.mjs';

const { text, pageErrors, skipped } = await runPageCheck('/tests/share-roundtrip.html', { timeoutMs: 90000 });
if (skipped) {
  console.log(text);
  process.exit(0);
}
console.log(text);
const failed = /RESULT: FAIL/.test(text) || pageErrors.length > 0;
if (pageErrors.length) console.log('页面异常:\n' + pageErrors.join('\n'));
process.exit(failed ? 1 : 0);
