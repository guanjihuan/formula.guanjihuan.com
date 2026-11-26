// 浏览器端自检的公共驱动（tests/browser-page.mjs）
//
// 为什么不用 `--virtual-time-budget` + `--dump-dom`（老做法）：
//   虚拟时钟下，页面里的 iframe 会让 chromium 永远等不到「空闲」——
//   iframe 里是整个应用（定时器、动画帧一直有活干），浏览器不退出，
//   页面挂死 >60s（实测：tests/view-reset.html 至今跑不完）。
//   所以改成「真实时钟 + CDP」：页面把结果写进 #out，驱动脚本轮询取回。
//
// 用法：
//   import { runPageCheck } from './browser-page.mjs';
//   const { text, pageErrors } = await runPageCheck('/tests/xxx.html');
//   console.log(text);
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import net from 'net';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
};

// 找一个能用的 chromium：名单与验证规则见 tests/chrome-path.mjs
// （Windows/macOS 的常见安装位置 + PATH 里的命令名，逐个 --version 验证）
import { findChrome } from './chrome-path.mjs';
export { findChrome };

// 找一个当前没人监听的端口再交给 --remote-debugging-port：
// 固定随机段 + 并发跑（另一个会话 / CI 任务）时，两个实例可能抽到同一个端口。
// Chrome 端口被占时不会开自己的 DevTools 服务，驱动一连接就连到了**别人那个**
// 实例 —— Page.navigate 发去别人的浏览器，本页 #out 永远是 RUNNING，
// 自检报「页面没有跑完」（实测 15 连跑 1 次的偶发挂死，根因即此）。
function freePort() {
  return new Promise((res, rej) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => res(p));
    });
  });
}

// 页面写结果进 #out（文本里带 "RESULT: PASS/FAIL"）
export async function runPageCheck(pagePath, opts = {}) {
  const waitMs = opts.timeoutMs ?? 60000;
  const chromeBin = findChrome();

  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || '/').split('?')[0]);
    const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  if (!chromeBin) {
    server.close();
    return { skipped: true, text: 'SKIP  找不到 chromium', pageErrors: [] };
  }

  // profile 必须落在 /home/ubuntu 下：snap 版 chromium 用 /tmp 当私有目录会挂死
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pagechk-'));
  const dbgPort = await freePort();
  const chrome = spawn(chromeBin, [
    '--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`,
    `--remote-debugging-port=${dbgPort}`, '--window-size=1400,900', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore'], detached: true });

  const cleanup = () => {
    try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* 已退出 */ }
    try { chrome.kill('SIGKILL'); } catch { /* 已退出 */ }
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 忽略 */ }
    try { server.close(); } catch { /* 忽略 */ }
  };

  let ws = null, msgId = 0;
  const pending = new Map();
  const pageErrors = [];
  const send = (method, params = {}) => {
    const i = ++msgId;
    ws.send(JSON.stringify({ id: i, method, params }));
    return new Promise((res, rej) => {
      pending.set(i, res);
      setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} 超时`)); }, 30000);
    });
  };
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    }
    return r.result?.result?.value;
  };

  try {
    let ver = null;
    for (let i = 0; i < 100; i++) {
      try { const r = await fetch(`http://127.0.0.1:${dbgPort}/json/version`); if (r.ok) { ver = await r.json(); break; } } catch { /* 还没起来 */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!ver) throw new Error('chromium 的调试端口没起来');
    const targets = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('找不到页面目标');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.exceptionThrown') {
        pageErrors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
      }
    };
    await new Promise((r, rej) => { ws.onopen = r; ws.onerror = () => rej(new Error('连不上 devtools')); });
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${port}${pagePath}` });
    // 导航归属确认：freePort 只保证「抽端口那一刻」没人监听，close() 到 chrome
    // 绑定之间仍有被抢的小窗口；连上别人的实例时本进程的 http server 根本
    // 收不到请求，#out 永远是 RUNNING，白烧满 60s 才报「页面没有跑完」。
    // 导航后立刻回读 location：不是本端口的页面 ⇒ 立刻报错（信息里带上实际
    // 落点），失败可诊断，不等超时。
    {
      let here = '';
      for (let i = 0; i < 25; i++) {
        try { here = String(await evaluate('window.location.href') || ''); } catch { /* 帧还没建好 */ }
        if (here) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const want = `http://127.0.0.1:${port}${pagePath}`;
      if (!here.startsWith(`http://127.0.0.1:${port}/`)) {
        throw new Error(`页面落在别人的实例上（期望 ${want}，实际 ${here || '(空)'}）`);
      }
    }

    let text = '';
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      try {
        text = (await evaluate(`(document.getElementById('out')||{}).textContent || ''`)) || '';
      } catch { /* 页面还没就绪 */ }
      if (text.includes('RESULT:')) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    if (!text.includes('RESULT:')) throw new Error('页面没有跑完（#out 里没有 RESULT）');
    return { text, pageErrors, skipped: false };
  } finally {
    cleanup();
  }
}
