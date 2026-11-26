// 静态装配检查：node tests/wiring.test.mjs
// 目的：在没有浏览器的环境下，提前发现三类会让应用直接白屏的错误
//   1) import 了目标文件里不存在的导出
//   2) main.js 里调用了 App 上不存在的方法
//   3) 代码里 getElementById / querySelector('#id') 引用了 index.html 里没有的元素
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const srcDir = path.join(root, 'src');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

function walk(d, out = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = walk(srcDir);
const rel = (p) => path.relative(root, p);
const read = (p) => fs.readFileSync(p, 'utf8');

// ---------- 1. import 的导出必须存在 ----------
const exportsOf = new Map();
function collectExports(p) {
  const s = read(p);
  const names = new Set();
  for (const m of s.matchAll(/^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/^export\s+class\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of s.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const t = part.trim();
      if (!t) continue;
      const as = t.split(/\s+as\s+/);
      names.add((as[1] || as[0]).trim());
    }
  }
  if (/^export\s+default/m.test(s)) names.add('default');
  return names;
}
for (const f of files) exportsOf.set(f, collectExports(f));

for (const f of files) {
  const s = read(f);
  const re = /import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of s.matchAll(re)) {
    const target = path.resolve(path.dirname(f), m[2]);
    if (!fs.existsSync(target)) { ok(false, `${rel(f)} 引用了不存在的模块 ${m[2]}`); continue; }
    const exp = exportsOf.get(target) || collectExports(target);
    for (const part of m[1].split(',')) {
      const t = part.trim();
      if (!t) continue;
      const name = t.split(/\s+as\s+/)[0].trim();
      ok(exp.has(name), `${rel(f)} 导入 ${name}`, `（${rel(target)} 未导出）`);
    }
  }
}

// ---------- 2. App 类的方法必须存在 ----------
{
  const s = read(path.join(srcDir, 'main.js'));
  const methods = new Set();
  for (const m of s.matchAll(/^\s{2}([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/gm)) methods.add(m[1]);
  for (const m of s.matchAll(/^\s{2}get\s+([A-Za-z_$][\w$]*)\s*\(\)/gm)) methods.add(m[1]);
  // 构造函数里以属性形式挂上的函数（如 this._scheduleSave = debounce(...)）
  for (const m of s.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*=\s*(?!=)/g)) methods.add(m[1]);
  const called = new Set();
  for (const m of s.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*\(/g)) called.add(m[1]);
  // App 内部互调
  for (const name of called) {
    ok(methods.has(name), `App.this.${name}() 有对应实现`);
  }
}

// ---------- 3. DOM 元素 id 必须存在 ----------
{
  const html = read(path.join(root, 'index.html'));
  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  // 动态创建的 id：confirmDialog 自己建节点再赋 id（dom.js `m.id = 'modal-confirm'`），
  // 不在静态 HTML 里 —— 按「同一文件里先有赋值」的事实豁免静态扫描的误报。
  const dynIds = new Set();
  for (const f of files) {
    const s = read(f);
    for (const m of s.matchAll(/\.id\s*=\s*'([^']+)'/g)) dynIds.add(m[1]);
  }
  for (const f of files) {
    const s = read(f);
    for (const m of s.matchAll(/getElementById\(\s*'([^']+)'\s*\)/g)) {
      ok(htmlIds.has(m[1]) || dynIds.has(m[1]), `${rel(f)} 的 #${m[1]} 在 index.html 中存在`);
    }
    for (const m of s.matchAll(/querySelector(?:All)?\(\s*'#([A-Za-z_][\w-]*)'/g)) {
      ok(htmlIds.has(m[1]) || dynIds.has(m[1]), `${rel(f)} 的 #${m[1]} 在 index.html 中存在`);
    }
  }
}

// ---------- 4. 关键 DOM id 不重复 ----------
{
  const html = read(path.join(root, 'index.html'));
  const seen = new Set(), dup = [];
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) {
    if (seen.has(m[1])) dup.push(m[1]);
    seen.add(m[1]);
  }
  ok(dup.length === 0, 'index.html 中 id 无重复', dup.join(', '));
}

// ---------- 5. 关键 API 用法检查（浏览器 API 名字写错时 Node 里测不到） ----------
{
  const exportSrc = read(path.join(srcDir, 'app/export.js'));
  ok(/\.encodeQueueSize/.test(exportSrc), 'export.js 用 encodeQueueSize 做背压（VideoEncoder 的队列长度）');
  ok(!/\.decodeQueueSize/.test(exportSrc), 'export.js 不用 decodeQueueSize（那是 VideoDecoder 的属性，用了背压永远不触发）');
  const exprSrc = read(path.join(srcDir, 'lib/expr.js'));
  ok(/fallback\.evaluate\(/.test(exprSrc), 'expr.js 的回退路径调用 evaluate()');
  ok(!/fallback\.eval\(/.test(exprSrc), 'expr.js 不用不存在的 fallback.eval()');
}

// ---------- 6. panels.js 动态绑定的控件 id 必须存在 ----------
// §3 只匹配字面量 getElementById('x')；面板的 bindNum/bindChk/bindRange 把 id
// 作为参数传进辅助函数，改名/删元素不会被 §3 抓到，控件会静默失联
{
  const panelsSrc = read(path.join(srcDir, 'ui/panels.js'));
  const html = read(path.join(root, 'index.html'));
  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  // 排除 `class: 'anim-lbl'` 这类 class 名（同样是 kebab-case，但从不按 id 查询）
  const ids = [...new Set([...panelsSrc.matchAll(/(?<!class: )'((?:v3?|style|anim)-[a-z0-9-]+|(?:res|zr|lw|dur)-out)(?=[':])/g)].map((m) => m[1]))];
  ok(ids.length >= 25, `panels.js 控件 id 扫描到合理数量（${ids.length} 个）`);
  for (const id of ids) ok(htmlIds.has(id), `panels.js 绑定的 #${id} 在 index.html 中存在`);
}

console.log(`\n通过 ${pass} / ${pass + fail}`);
if (fail) { console.log(failures.join('\n')); process.exit(1); }
