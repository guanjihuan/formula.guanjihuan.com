// 由 PRESETS + PRESET_CATS 重生成 docs/presets.md
//   node tests/gen-presets-doc.mjs
//
// 预设条目一多，文档里的清单就得跟着改 —— 手抄迟早对不上。
// 这份清单由数据生成：改了预设（加条目 / 改标题 / 换分类）后重跑一次即可。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const { PRESETS } = await import('../src/app/state.js');
const { PRESET_CATS } = await import('../src/app/preset-cats.js');

const KIND_LABEL = { cartesian: '直角坐标', polar: '极坐标', parametric: '参数方程', surface: '3D 曲面' };
const KIND_ORDER = ['cartesian', 'polar', 'parametric', 'surface'];
const SURFACE_NOTE = '（3D 曲面可勾「自动旋转」；「等比例轴」让 x、y 单位等长）';

const cats = PRESET_CATS.filter((c) => c.id !== 'all');
const groups = cats.map((c) => ({
  ...c,
  items: PRESETS.filter((p) => p.cat === c.id),
}));

const anchor = (label, n) => `#${label.toLowerCase().replace(/ /g, '-')}${n}`;
const kindsLine = (items) => {
  const kinds = KIND_ORDER.filter((k) => items.some((p) => p.kind === k));
  const names = kinds.map((k) => KIND_LABEL[k]);
  const note = kinds.includes('surface') ? SURFACE_NOTE : '';
  return `${names.join('、')}${note}。`;
};

const total = PRESETS.length;
const lines = [];
lines.push('# 预设案例');
lines.push('');
lines.push(`左侧栏「预设」页签里可以直接载入的例题，目前共 ${total} 个，按 ${groups.length} 个分类分组；`);
lines.push('顶部第一个框是搜索（标题、公式、分类、坐标系都能搜），下面一行标签按分类筛，再一行按坐标系筛（三者取交集），组内还能按名称重排。');
lines.push('');
lines.push('每个预设自带公式、参数滑块（部分勾好了动画）与匹配的显示范围；');
lines.push('载入会替换当前全部内容，可用 <kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销。');
lines.push('');
lines.push('预设清单由 `src/app/state.js` 的 `PRESETS` 导出（数据分四处：`src/app/state.js` 与 `src/app/presets-extra*.js`），下面的分类与标题以那份数据为准；');
lines.push('分类表在 `src/app/preset-cats.js`（画廊的分组顺序 = 预设数组里的分块顺序；每类还有一份完整的组内编排次序 `order`：常用的排最前，其余按主题聚拢、从基础到进阶），筛选、搜索与排序控件在 `src/ui/dialogs.js` 的 `buildPresetGrid`。');
lines.push('');
lines.push('| 分类 | 数量 | 内容 |');
lines.push('| --- | --- | --- |');
for (const g of groups) {
  lines.push(`| [${g.label}](${anchor(g.label, g.items.length)}) | ${g.items.length} | ${g.items.map((p) => p.title).join('、')} |`);
}
lines.push('');
lines.push('---');
lines.push('');
for (const g of groups) {
  lines.push(`## ${g.label}（${g.items.length}）`);
  lines.push('');
  lines.push(kindsLine(g.items));
  lines.push('');
  lines.push(g.items.map((p) => p.title).join('、'));
  lines.push('');
}
lines.push('---');
lines.push('');
lines.push('## 加新预设');
lines.push('');
lines.push('1. 在 `src/app/state.js` 的 `PRESETS`（或 `src/app/presets-extra.js` 的 `EXTRA_PRESETS`）里追加一条');
lines.push('   （`id` / `title` / `cat` / `kind` / 公式 / 参数 / 视图范围）；');
lines.push('   新分类还要在 `src/app/preset-cats.js` 的 `PRESET_CATS` 里登记（含显示顺序与 chips 上的短名）；');
lines.push('   然后把它写进该分类的 `order` 清单 —— 那是组内的完整编排次序，');
lines.push('   常用的排最前，其余按主题聚拢；漏写会被审计揪出来。');
lines.push('2. 跑 `node tests/preset-audit.mjs`（公式能编译、参数表与公式一致、显示窗口包得住曲线、编排清单一条不漏）；');
lines.push('   极坐标 / 参数方程的预设另需满足「等比例视图包住整条曲线」（见 `tests/regression.test.mjs` §12）。');
lines.push('');
lines.push('相关实现：[src/app/state.js](../src/app/state.js)（预设数据）、');
lines.push('[src/app/presets-extra.js](../src/app/presets-extra.js)（第二批预设）、');
lines.push('[src/app/preset-cats.js](../src/app/preset-cats.js)（分类表）、');
lines.push('[src/ui/dialogs.js](../src/ui/dialogs.js)（画廊渲染、分类筛选、坐标系筛选与组内排序）。');
lines.push('');

const out = lines.join('\n');
const target = path.join(root, 'docs/presets.md');
// --check：只比对不写盘 —— 文档与预设目录的一致性从此有断言
// （以前只有「记得重跑脚本」这条口头约定，加了预设忘了跑就静默过期）。
if (process.argv.includes('--check')) {
  const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (cur !== out) {
    console.error('✗ docs/presets.md 与预设目录不同步 —— 跑 `npm run docs:presets` 重生成');
    process.exit(1);
  }
  console.log(`✓ docs/presets.md 与预设目录同步（${total} 个预设 / ${groups.length} 个分类）`);
  process.exit(0);
}
fs.writeFileSync(target, out, 'utf8');
console.log(`docs/presets.md 已重生成：${total} 个预设 / ${groups.length} 个分类`);
