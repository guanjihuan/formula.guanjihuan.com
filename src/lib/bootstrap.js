// 依赖检查：确保 UMD 库（math.js / katex）已由 index.html 的经典脚本挂到全局。
//
// 这里不能只 throw：模块脚本在 import 期抛错 = 整个应用不起 = 用户只看到一片白，
// 连「为什么白屏」都无从查起（控制台错误在普通用户眼里等于没有提示）。
// 所以先把原因写在页面上，再让启动中止——白屏变成一句能照着做的说明。
const EXPECTED_MATHJS_MAJOR = '15';   // 本项目按 math.js 15.x 适配（内置 15.2.0）

// 没有 DOM（如被 Node 直接 import）时退化为控制台输出，不让检查本身变成新故障
const HAS_DOM = typeof document !== 'undefined' && !!document.body;

function el(tag, style, text) {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  if (text != null) e.textContent = text;
  return e;
}

// 致命错误：整页覆盖，说明「发生了什么 / 怎么修」
function showFatal(title, detail, hints) {
  if (!HAS_DOM) { console.error(title, detail); return; }
  const wrap = el('div', {
    position: 'fixed', inset: '0', zIndex: '99999',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(12,14,20,0.94)', color: '#e8ecf4',
    font: '15px/1.7 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
    padding: '24px',
  });
  const box = el('div', {
    maxWidth: '560px', width: '100%',
    background: '#181c26', border: '1px solid #2b3242', borderRadius: '14px',
    padding: '26px 28px', boxShadow: '0 18px 48px rgba(0,0,0,.45)',
  });
  box.append(el('div', { fontSize: '17px', fontWeight: '600', marginBottom: '10px' }, title));
  box.append(el('div', { opacity: '.85', marginBottom: '14px' }, detail));
  const ul = el('ul', { margin: '0', paddingLeft: '20px', opacity: '.8' });
  for (const h of hints) ul.append(el('li', { margin: '4px 0' }, h));
  box.append(ul);
  wrap.append(box);
  document.body.append(wrap);
}

// 非致命提示：贴在页面底部的窄条，不挡顶栏与侧栏。
// 两条提示可能同时出现（KaTeX 缺失 + math.js 版本不符）。早先每条都是
// position:fixed; bottom:0 —— 两条完全叠在同一处，后一条把前一条盖死，
// 用户只读得到最后一条，另一条的内容永远看不见。
// 现在统一挂到一个自底向上的容器里，天然纵向排开。
let _noticeHost = null;   // 提示条容器（运行时创建，不进 index.html 的 id 表）
function showNotice(text) {
  if (!HAS_DOM) { console.warn(text); return; }
  if (!_noticeHost) {
    _noticeHost = el('div', {
      position: 'fixed', bottom: '0', left: '0', right: '0', zIndex: '99998',
      display: 'flex', flexDirection: 'column',
    });
    _noticeHost.className = 'dep-notices';
    document.body.append(_noticeHost);
  }
  const bar = el('div', {
    background: '#4a3a12', color: '#ffe9b0', borderTop: '1px solid #6b541c',
    padding: '8px 14px', font: '13px/1.5 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
    textAlign: 'center',
  }, text);
  bar.className = 'dep-notice';
  _noticeHost.append(bar);
}

if (typeof globalThis.math === 'undefined') {
  showFatal(
    'math.js 未加载，页面无法启动',
    '公式解析与求值依赖 math.js，它没有成功加载。',
    [
      '确认 libs/math.js 存在（仓库自带，无需 npm install）',
      '必须通过 HTTP 打开页面（python3 -m http.server / npx serve），file:// 下模块脚本会被浏览器拦截',
      '若用 CDN 引入 math.js，请确认版本为 15.x 且加载顺序在本页脚本之前',
    ],
  );
  throw new Error('math.js 未加载：请确认 libs/math.js 存在且已在模块脚本前引入');
}
if (typeof globalThis.katex === 'undefined') {
  showNotice('KaTeX 未加载：公式预览将以纯文本显示（绘图与导出不受影响）。');
}
// 版本不符不致命，但值得说一句：15.x 与 14.x 在若干 API 上有差异，
// 静默跑到一半才出错比当场提醒更难查。
const mv = globalThis.math.version;
if (typeof mv === 'string' && mv.split('.')[0] !== EXPECTED_MATHJS_MAJOR) {
  showNotice(`检测到 math.js ${mv}，本项目按 ${EXPECTED_MATHJS_MAJOR}.x 适配（内置 15.2.0）——个别公式可能解析失败。`);
}
export {};
