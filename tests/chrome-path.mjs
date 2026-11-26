// 找一个能用的 chromium / chrome（tests/chrome-path.mjs）
//
// 浏览器端自检（三十三组）都要一个真浏览器。这份名单集中放在一处，
// 别处不再各写一份 —— 之前 browser-page.mjs 与 video-export.mjs 各有一份，
// 两份都只认 linux 的命令名：Windows 上 chromium-browser / google-chrome
// 根本不在 PATH（只有 %ProgramFiles%\...\chrome.exe），名单不补的话
// 这套自检在 Windows 上一律「找不到 chromium」直接跳过 ——
// 等于二十多组检查全都不跑，机器上明明装着 Chrome。
//
// 优先级：CHROME 环境变量 → 平台上的常见安装位置 → PATH 里的命令名。
// 命令名不在 PATH 上时 existsSync 查不到，再逐个 --version 验证一次。
import fs from 'fs';
import { spawnSync } from 'child_process';

export function chromeCandidates() {
  const env = process.env.CHROME;
  if (env) return [env];
  const list = [];
  if (process.platform === 'win32') {
    list.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    );
    if (process.env.LOCALAPPDATA) list.push(`${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`);
    list.push(
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    list.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  }
  list.push(
    'chromium-browser', 'chromium', 'google-chrome', 'google-chrome-stable',
    '/snap/bin/chromium', '/usr/bin/chromium', '/usr/bin/google-chrome',
  );
  return list;
}

export function findChrome() {
  const list = chromeCandidates();
  for (const c of list) {
    try { if (fs.existsSync(c) && fs.statSync(c).isFile()) return c; } catch { /* 忽略 */ }
  }
  // 名单里的命令名不一定在 PATH 上：逐个跑一次 --version 确认它真的能起来
  for (const c of list) {
    try {
      const p = spawnSync(c, ['--version'], { stdio: 'ignore' });
      if (p.status === 0) return c;
    } catch { /* 这个候选起不来，换下一个 */ }
  }
  return null;
}
