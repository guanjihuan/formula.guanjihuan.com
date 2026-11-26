// 临时自检：主题两档化（默认深色、去掉「跟随系统」档）
// 验证点：
//   ① 全新启动（无存档）首帧即深色
//   ② 按钮循环：dark ⇄ light 两档循环，不再出现第三档
//   ③ T 快捷键同理
//   ④ 旧存档 th:'auto' 读回后清洗为默认深色
//   ⑤ 切到浅色并落盘后，刷新首帧是浅色（防闪烁脚本仍工作）
import { runPageCheck } from './browser-page.mjs';

const { text, pageErrors, skipped } = await runPageCheck('/tests/theme-modes.html');
if (skipped) { console.log(text); process.exit(0); }
console.log(text);
if (pageErrors.length) { console.log('页面异常：', pageErrors.join('\n')); process.exit(1); }
process.exit(text.includes('RESULT: PASS') ? 0 : 1);
