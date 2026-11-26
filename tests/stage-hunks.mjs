// 只把「指定的 hunk」放进暂存区 —— 同一个仓库里有多个会话同时改同一批文件时用。
//
//   node tests/stage-hunks.mjs <file> <标记1> [标记2 ...]
//   例：node tests/stage-hunks.mjs src/main.js _fitFloor frameFitRange
//
// 做法：取该文件的完整 diff，按 hunk 拆开，只保留正文里含指定标记的 hunk，
// 再用 `git apply --cached` 打到暂存区。
// 效果：工作区里别人的改动原样留着（他们照旧能整文件提交），
// 而我这次提交只带自己的那几段。
//
// 为什么需要它：整文件 `git add` 会把别人的半成品一起提交进去
// （别人的文件与我的文件成对改动时，半截提交是坏的：比如「调用方改了、
// 被调用方没改」）；而完全不提交，自己的改动又可能被并发会话的
// `git checkout`/reset 抹掉。
import { execFileSync } from 'child_process';

const [file, ...markers] = process.argv.slice(2);
if (!file || !markers.length) {
  console.error('用法：node tests/stage-hunks.mjs <file> <标记...>');
  process.exit(2);
}
const diff = execFileSync('git', ['diff', '-U3', '--', file], { encoding: 'utf8' });
const lines = diff.split('\n');
const header = [];
let i = 0;
for (; i < lines.length; i++) {
  if (lines[i].startsWith('@@')) break;
  header.push(lines[i]);
}
const hunks = [];
let cur = null;
for (; i < lines.length; i++) {
  const l = lines[i];
  if (l.startsWith('@@')) { cur = [l]; hunks.push(cur); }
  else if (cur) cur.push(l);
}
const picked = hunks.filter((h) => markers.some((m) => h.join('\n').includes(m)));
if (!picked.length) {
  console.error(`没有 hunk 命中标记：${markers.join(', ')}`);
  process.exit(1);
}
// 末尾补一个换行：git apply 要求补丁以换行结束，否则报「corrupt patch」
const patch = [...header, ...picked.flat()].join('\n').replace(/\n*$/, '\n');
execFileSync('git', ['apply', '--cached', '--recount', '-'], { input: patch, encoding: 'utf8' });
console.log(`已暂存 ${file} 的 ${picked.length} 个 hunk（共 ${hunks.length} 个）`);
