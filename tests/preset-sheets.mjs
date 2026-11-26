// 预设联系表（contact sheet）：把预设逐个渲染成小图，拼成一张大图，
// 供人眼一次扫过几十条预设 —— 静态审计管「对不对」，这一手管「好不好看」
// （曲线缩在角落、大半画面是空的、图例压住曲线…）。
//
// 用法：
//   node tests/preset-sheets.mjs <起始下标> <张数> <输出文件>
//     例：node tests/preset-sheets.mjs 24 24 tests/tmp-shots/sheet-24.png
//   node tests/preset-sheets.mjs ids:amdahl,fourier <输出文件>
//     按 id 取指定的几条，每条一张大图（细节看得清）
//
// 产物是 PNG（默认写到 tests/tmp-shots/ 下，不进版本库）。
import fs from 'fs';
import os from 'os';
import net from 'net';
import path from 'path';
import { spawn } from 'child_process';
import http from 'http';
import { fileURLToPath } from 'url';
import { findChrome } from './chrome-path.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404).end('nf'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const bin = findChrome();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-'));
const dbgPort = await new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const chrome = spawn(bin, ['--headless', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`, `--remote-debugging-port=${dbgPort}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore', detached: true });
let ws, msgId = 0; const pending = new Map();
const send = (method, params = {}) => { const i = ++msgId; ws.send(JSON.stringify({ id: i, method, params })); return new Promise((res, rej) => { pending.set(i, res); setTimeout(() => { if (pending.delete(i)) rej(new Error(method + ' timeout')); }, 120000); }); };
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
  return r.result?.result?.value;
};
const from = Number(process.argv[2] || 0);
const count = Number(process.argv[3] || 24);
const out = process.argv[4] || 'tests/tmp-shots/sheet.png';
try {
  for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${dbgPort}/json/version`); if (r.ok) break; } catch { /* 等 */ } await new Promise((r) => setTimeout(r, 200)); }
  const targets = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('连不上')); });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html` });
  for (let i = 0; i < 150; i++) { const ok = await evaluate('!!(window.__app && document.querySelector(".cv-main"))'); if (ok) break; await new Promise((r) => setTimeout(r, 200)); }
  const dataUrl = await evaluate(`(async () => {
    const { PRESETS } = await import('/src/app/state.js');
    const app = window.__app;
    const cv = document.querySelector('.cv-main');
    const sel = ${JSON.stringify(String(process.argv[2] || ''))};
    const list = sel.startsWith('ids:') ? sel.slice(4).split(',').map((id) => PRESETS.find((p) => p.id === id)).filter(Boolean)
      : PRESETS.slice(${from}, ${from} + ${count});
    const TW = sel.startsWith('ids:') ? 1100 : 300, TH = sel.startsWith('ids:') ? 700 : 200, PAD = 6, LBL = 16;
    const cols = sel.startsWith('ids:') ? 1 : 4, rows = Math.ceil(list.length / cols);
    const sheet = document.createElement('canvas');
    sheet.width = cols * (TW + PAD) + PAD;
    sheet.height = rows * (TH + LBL + PAD) + PAD;
    const g = sheet.getContext('2d');
    g.fillStyle = '#101418'; g.fillRect(0, 0, sheet.width, sheet.height);
    g.font = '12px sans-serif'; g.textBaseline = 'top';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      app.applyPreset(p);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const x = PAD + (i % cols) * (TW + PAD);
      const y = PAD + Math.floor(i / cols) * (TH + LBL + PAD);
      g.fillStyle = '#7fd'; g.fillText(p.title + '  [' + p.id + ']', x, y);
      g.drawImage(cv, x, y + LBL, TW, TH);
      g.strokeStyle = '#2a3038'; g.strokeRect(x, y + LBL, TW, TH);
    }
    return sheet.toDataURL('image/png');
  })()`);
  fs.mkdirSync(path.dirname(path.join(ROOT, out)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, out), Buffer.from(String(dataUrl).split(',')[1], 'base64'));
  console.log('saved', out);
} finally {
  try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* */ }
  try { chrome.kill('SIGKILL'); } catch { /* */ }
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* */ }
  server.close();
}
