// 生成单文件版本：dist/index.html
//
// 为什么要它：源码用 ES Module（<script type="module">），浏览器在 file:// 下
// 会因为 origin 为 null 而拒绝加载模块 —— 直接双击 index.html 是打不开的。
// 这个脚本把 JS/CSS/字体/图标全部内联进一个 HTML，双击即用、离线可跑、可转发。
//
// 用法：node tools/build-standalone.mjs
// 依赖：esbuild（通过 npx 调用，不写进 package.json —— 项目刻意保持零依赖）
//
// 打包完成后建议跑一次冒烟：
//   bash tools/check-standalone.sh   （用 headless chrome 打开 file:// 并收集控制台报错）

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const build = path.join(root, 'build');
const dist = path.join(root, 'dist');

const p = (...a) => path.join(root, ...a);
const read = (f) => fs.readFileSync(f, 'utf8');
const write = (f, s) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, s);
  return f;
};

// 内联进 <script>/<style> 的文本里若出现 </script> 会提前闭合标签
const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script');

function esbuild(args) {
  // 走 npm 自带的 npx-cli.js，而不是 PATH 上的 npx：
  // Windows 上 PATH 里的 npx 是个 bash 脚本（Git Bash 版），cmd 拉不起来；
  // 直接用 node 跑 npx-cli.js 最稳，且不依赖 shell。
  const npmCli = path.join(
    path.dirname(process.execPath),
    'node_modules', 'npm', 'bin', 'npx-cli.js'
  );
  const cmd = fs.existsSync(npmCli)
    ? { file: process.execPath, argv: [npmCli, '--yes', 'esbuild', ...args] }
    : { file: 'npx', argv: ['--yes', 'esbuild', ...args] };
  try {
    execFileSync(cmd.file, cmd.argv, {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
  } catch (e) {
    if (e.stdout) process.stdout.write(e.stdout);
    if (e.stderr) process.stderr.write(e.stderr);
    throw e;
  }
}

// ---------- 1. JS：src/main.js → 单个 IIFE ----------
// format=iife 让 esbuild 把模块系统收敛掉，产物是一段普通脚本，file:// 下可用。
// math.js / katex.min.js 不在这里 —— 它们是 UMD，靠 <script> 标签挂全局，
// 稍后单独内联。
esbuild([
  'src/main.js',
  '--bundle',
  '--format=iife',
  '--target=es2020',
  '--charset=utf8', // 中文注释保持可读，不转义成 \uXXXX
  '--legal-comments=none',
  '--outfile=' + path.join(build, 'app.js'),
]);

// ---------- 2. CSS：katex + style → 字体转 base64 ----------
// 先把 katex.min.css 里的 woff / truetype 备选格式删掉，只留 woff2：
// 三种格式全内联会让 HTML 多出约 1MB，而 woff2 已覆盖所有现代浏览器。
const katexDir = p('libs', 'katex');
const katexCss = read(path.join(katexDir, 'katex.min.css'));
const katexCssLite = katexCss.replace(
  /,url\(fonts\/[^)]+\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/g,
  ''
);
const katexCssTmp = path.join(katexDir, 'katex.min.standalone.css');
write(katexCssTmp, katexCssLite);

// 两个 CSS 各自作为入口打包（不能用「JS 入口 import CSS」的形式：
// 那样 esbuild 会为同一个输出路径产出 JS 和 CSS 两个文件而报
// "Two output files share the same path"）。
esbuild([
  'libs/katex/katex.min.standalone.css',
  'css/style.css',
  '--bundle',
  '--charset=utf8',
  '--loader:.woff2=dataurl', // 字体二进制内联成 data URI
  '--outdir=' + path.join(build, 'css'),
]);

fs.rmSync(katexCssTmp, { force: true });

// 拼接顺序必须与 index.html 里的 <link> 顺序一致（katex 在前、style 在后），
// 否则级联结果会变（style.css 需要覆盖 katex 的部分样式）。
const cssKatex = read(path.join(build, 'css', 'libs', 'katex', 'katex.min.standalone.css'));
const cssStyle = read(path.join(build, 'css', 'css', 'style.css'));
const css = cssKatex + '\n' + cssStyle;

// ---------- 3. 组装 HTML ----------
let html = read(p('index.html'));

const iconData =
  'data:image/jpeg;base64,' + fs.readFileSync(p('icon.jpg')).toString('base64');

const mathJs = read(p('libs', 'math.js'));
const katexJs = read(p('libs', 'katex', 'katex.min.js'));
const appJs = read(path.join(build, 'app.js'));

const replace = (needle, withStr, label) => {
  if (!html.includes(needle)) throw new Error(`index.html 里找不到：${label}（${needle}）`);
  // 必须用函数形式的替换：字符串形式的替换会把内容里的 $& / $` / $' 当成
  // 特殊模式（$& = 匹配内容、$` = 匹配之前、$' = 匹配之后），
  // JS 源码里出现这些序列时会把 HTML 撕裂、复制、截断。
  html = html.replace(needle, () => withStr);
};

// 逐个标签替换（不按整块匹配）：index.html 是 CRLF 换行，按 \n 拼多行会匹配不上
replace('<link rel="stylesheet" href="libs/katex/katex.min.css">', '', 'katex 样式表');
replace(
  '<link rel="stylesheet" href="css/style.css">',
  `<style>\n${css}\n</style>`,
  'style.css'
);
replace(
  '<link rel="icon" href="icon.jpg" type="image/jpeg">',
  `<link rel="icon" href="${iconData}" type="image/jpeg">`,
  '图标'
);
replace(
  '<link rel="apple-touch-icon" href="icon.jpg">',
  `<link rel="apple-touch-icon" href="${iconData}">`,
  'apple-touch-icon'
);
// 页头 logo 也是 icon.jpg，单文件版要一并内联
replace('src="icon.jpg"', `src="${iconData}"`, '页头 logo');
// 品牌链接在单文件版里指回目录没意义，改成不跳转
replace('<a class="brand" href="./"', '<a class="brand" href="#"', '品牌链接');
replace('<script src="libs/math.js"></script>', `<script>${safeScript(mathJs)}</script>`, 'math.js');
replace(
  '<script src="libs/katex/katex.min.js"></script>',
  `<script>${safeScript(katexJs)}</script>`,
  'katex.min.js'
);
replace(
  '<script type="module" src="src/main.js"></script>',
  `<script>${safeScript(appJs)}</script>`,
  'main.js 模块'
);

// 顶部注明这是生成物，避免有人直接改它
html = html.replace(
  '<!DOCTYPE html>',
  () =>
    '<!DOCTYPE html>\n<!-- 本文件由 tools/build-standalone.mjs 生成，请勿手改；改 src/ 后重新运行该脚本 -->'
);

const out = path.join(dist, 'index.html');
write(out, html);

const kb = (n) => (n / 1024).toFixed(0) + ' KB';
console.log('✓ ' + path.relative(root, out));
console.log('  总大小 ' + kb(Buffer.byteLength(html)));
console.log('  其中 app.js ' + kb(Buffer.byteLength(appJs)) + ' / app.css ' + kb(Buffer.byteLength(css)));
