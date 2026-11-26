// 分享链接导入与本地草稿的端到端自检（tests/share-import.html）
//
// 为什么单独起一个浏览器自检：「打开别人的分享链接」这条路径同时经过
// localStorage、地址栏 hash、撤销栈三样浏览器侧的东西 —— node 侧的回归锁
// （tests/regression.test.mjs）一个都碰不到，只能在这里验：
//   ① 本地草稿不被别人的分享内容顶掉（两条导入入口都得验：hashchange / 新标签页）；
//   ② 导入内容只作临时画面，用户真编辑了才落盘；
//   ③ 导入前的工作能一步撤销回来（Ctrl+Z 不许跳过它）。
import { runPageCheck } from './browser-page.mjs';

const { text, pageErrors, skipped } = await runPageCheck('/tests/share-import.html', { timeoutMs: 90000 });
if (skipped) {
  console.log(text);
  process.exit(0);
}
console.log(text);
const failed = /RESULT: FAIL/.test(text) || pageErrors.length > 0;
if (pageErrors.length) console.log('页面异常:\n' + pageErrors.join('\n'));
process.exit(failed ? 1 : 0);
