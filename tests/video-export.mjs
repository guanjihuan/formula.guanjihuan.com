// 视频导出（MP4）的端到端自检：真跑一遍 WebCodecs 编码，验产物本身。
//
// 为什么单独一个脚本，不并进 tests/export-render.sh：
//   那个页面跑在 chromium 的 --virtual-time-budget 下（页面里的 setTimeout
//   走虚拟时钟）。WebCodecs 的编码任务是**真实时间**任务：虚拟时钟会等它，
//   于是页面永远不结束、chromium 不退出（实测挂死 >60s）。
//   所以视频这一路必须用「真实时钟 + CDP」的驱动方式，本文件就是它。
//
// 用法：node tests/video-export.mjs
//   · 有 H.264 编码器 → 校验产物的时长/帧数/体积
//   · 没有（老浏览器 / 无编解码器）→ 打印 SKIP 并以 0 退出（不算失败）
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import net from 'net';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VID_W = 480, VID_FPS = 24, VID_SEC = 1;

// ---------- 静态服务器（把仓库喂给浏览器） ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
};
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
const PORT = server.address().port;

// ---------- 浏览器 ----------
// 名单与验证规则见 tests/chrome-path.mjs（Windows/macOS 的常见安装位置 +
// PATH 里的命令名）：这份名单原来只认 linux 的命令名，在 Windows 上
// 永远「找不到 chromium」→ 视频导出自检直接跳过（等于没跑）。
import { findChrome } from './chrome-path.mjs';
const CHROME = findChrome();
if (!CHROME) { console.log('SKIP  找不到 chromium，跳过视频导出自检'); server.close(); process.exit(0); }

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'videxp-'));
// 固定随机段在并发跑（另一个会话 / CI 任务）时会撞端口：Chrome 端口被占时
// 不开自己的 DevTools 服务，驱动连到的是**别人那个**实例 —— navigate 发去
// 别人的浏览器，本脚本永远等不到应用启动。挑一个当下确实没人监听的端口。
const dbgPort = await new Promise((res, rej) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', rej);
  srv.listen(0, '127.0.0.1', () => {
    const p = srv.address().port;
    srv.close(() => res(p));
  });
});
const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`,
  `--remote-debugging-port=${dbgPort}`, '--window-size=1400,900', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore'], detached: true });

const cleanup = () => {
  // 杀整个进程组：chromium 会拉起一堆子进程（渲染器/zygote），
  // 只杀父进程的话它们会留下来（实测一次跑完能剩几十个）
  try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* 已退出 */ }
  try { chrome.kill('SIGKILL'); } catch { /* 已退出 */ }
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* 忽略 */ }
  try { server.close(); } catch { /* 忽略 */ }
};
process.on('exit', cleanup);

let ws = null, msgId = 0;
const pending = new Map();
const pageErrors = [];
function send(method, params = {}) {
  const i = ++msgId;
  ws.send(JSON.stringify({ id: i, method, params }));
  return new Promise((res, rej) => {
    pending.set(i, res);
    setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} 超时`)); }, 30000);
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) {
    throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  }
  return r.result?.result?.value;
}

let failed = 0;
const check = (cond, name, extra = '') => {
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};

try {
  // 等 devtools 端口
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
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` });
  // 导航归属确认（与 browser-page.mjs 同规）：freePort 与 chrome 绑定之间仍有
  // 被抢窗口，连上别人实例时 __app 永远不出现，白烧 20s 才报「应用没有启动」。
  {
    let here = '';
    for (let i = 0; i < 25; i++) {
      try { here = String(await evaluate('window.location.href') || ''); } catch { /* 帧还没建好 */ }
      if (here) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!here.startsWith(`http://127.0.0.1:${PORT}/`)) {
      throw new Error(`页面落在别人的实例上（实际 ${here || '(空)'}）`);
    }
  }
  for (let i = 0; i < 100; i++) {
    if (await evaluate('!!window.__app')) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!await evaluate('!!window.__app')) throw new Error('应用没有启动');

  // 本机有没有 H.264 编码器
  const h264 = await evaluate(`(async()=>{
    if (typeof VideoEncoder === 'undefined') return false;
    for (const c of ['avc1.640028','avc1.42E01E','avc1.42001F']) {
      try {
        const r = await VideoEncoder.isConfigSupported({codec:c,width:${VID_W},height:320,framerate:${VID_FPS},bitstream:'avc',avc:{format:'avc'}});
        if (r && r.supported) return true;
      } catch {}
    }
    return false;
  })()`);
  if (!h264) {
    console.log('SKIP  本机没有可用的 H.264 编码器，视频导出自检跳过');
    cleanup();
    process.exit(0);
  }

  // 真跑一次导出，截住产物
  const res = await evaluate(`(async()=>{
    const app = window.__app;
    const E = await import('/src/app/export.js');
    let blob = null;
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => { blob = b; return orig(b); };
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function(){};   // 不真的下载
    try {
      const ext = await E.exportMp4(app, {width:${VID_W}, fps:${VID_FPS}, duration:${VID_SEC}});
      if (!blob) return { ext, size: 0, b64: '' };
      const buf = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      const CH = 0x8000;
      for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
      return { ext, size: buf.length, type: blob.type, b64: btoa(s) };
    } catch (e) {
      return { err: String((e && e.message) || e) };
    } finally {
      URL.createObjectURL = orig;
      HTMLAnchorElement.prototype.click = origClick;
    }
  })()`);

  if (res.err) {
    check(false, '视频导出没有抛错', res.err);
  } else {
    check(res.size > 1000, '视频导出产出非空文件', String(res.size));
    check(res.ext === 'mp4' || res.ext === 'webm', '视频导出返回了文件后缀', String(res.ext));
    if (res.ext === 'mp4' && res.size > 0) {
      const meta = parseMp4(Buffer.from(res.b64, 'base64'));
      console.log(`      MP4 容器：时长 ${meta.seconds == null ? '?' : meta.seconds.toFixed(3)}s（时间刻度 ${meta.timescale}），帧数 ${meta.frames}`);
      check(meta.seconds != null && Math.abs(meta.seconds - VID_SEC) <= 1 / VID_FPS + 1e-3,
        '视频成片的时长与请求一致', `${meta.seconds}s vs ${VID_SEC}s`);
      check(meta.frames === VID_FPS * VID_SEC, '视频成片的帧数与请求一致', `${meta.frames} vs ${VID_FPS * VID_SEC}`);
    }
  }
  if (pageErrors.length) {
    check(false, '导出过程中没有未捕获异常', pageErrors.join(' | ').slice(0, 300));
  }
} catch (e) {
  failed++;
  console.log(`FAIL  视频导出自检跑不起来 — ${e.message}`);
}

console.log(failed ? `\nRESULT: FAIL（${failed} 项失败）` : '\nRESULT: PASS');
cleanup();
process.exit(failed ? 1 : 0);

// ---------- MP4 容器解析（只看 box 头，不解码画面） ----------
function parseMp4(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const all = [];
  const walk = (start, end) => {
    let o = start;
    while (o + 8 <= end) {
      let size = dv.getUint32(o);
      const type = String.fromCharCode(buf[o + 4], buf[o + 5], buf[o + 6], buf[o + 7]);
      let hdr = 8;
      if (size === 1) { size = Number(dv.getBigUint64(o + 8)); hdr = 16; }
      if (size === 0) size = end - o;
      if (size < hdr || o + size > end) break;
      all.push({ type, body: o + hdr });
      walk(o + hdr, o + size);
      o += size;
    }
  };
  walk(0, buf.length);
  let seconds = null, timescale = null;
  const mvhd = all.find((b) => b.type === 'mvhd');
  if (mvhd) {
    const v = mvhd.body;
    if (buf[v] === 1) { timescale = dv.getUint32(v + 20); seconds = Number(dv.getBigUint64(v + 24)) / timescale; }
    else { timescale = dv.getUint32(v + 12); seconds = dv.getUint32(v + 16) / timescale; }
  }
  let frames = 0;
  const stts = all.find((b) => b.type === 'stts');
  if (stts) {
    const v = stts.body + 4;
    const n = dv.getUint32(v);
    for (let i = 0; i < n; i++) frames += dv.getUint32(v + 4 + i * 8);
  }
  return { seconds, timescale, frames };
}
