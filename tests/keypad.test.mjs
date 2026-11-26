// 符号键盘自检：node tests/keypad.test.mjs
//
// 三个不变量（键盘上每一个键都要满足）：
//  1. 插入串能被 latex2math 解析 —— 不给用户「按下去就报不支持」的键
//     （\sum \int \lim \pm \hat 这些画不出来的东西一律不许进键盘）
//  2. 显示用的 tex 能被 KaTeX 渲染 —— 按键上不能是一片红字
//  3. 光标落在「该填内容的地方」—— 定界符类按键要停在括号里面，
//     不能停在片段末尾（用户在括号外面打字，公式照样错）
import fs from 'fs';
import vm from 'vm';

vm.runInThisContext(fs.readFileSync('libs/math.js', 'utf8'));            // UMD → globalThis.math
vm.runInThisContext(fs.readFileSync('libs/katex/katex.min.js', 'utf8')); // UMD → globalThis.katex

const { parseFormula } = await import('../src/lib/expr.js');
const { KP_GROUPS } = await import('../src/ui/keypad.js');

let pass = 0, fail = 0;
const failures = [];
function ok(cond, name, extra = '') {
  if (cond) pass++;
  else { fail++; failures.push(`✗ ${name}${extra ? ' — ' + extra : ''}`); }
}

// ---------- 光标位置 ----------
// 与 insertAt 同一套规则：显式偏移优先，否则第一个空 {} / () 内部
function caretOf(snippet, caretOffset) {
  if (Number.isFinite(caretOffset)) return caretOffset;
  const mBrace = /\{\}/.exec(snippet);
  const mParen = /\(\)/.exec(snippet);
  if (mBrace) return mBrace.index + 1;
  if (mParen) return mParen.index + 1;
  return snippet.length;
}

// ---------- 候选公式 ----------
// expr（默认）：在光标处填内容，剩余空位也填上
// frag（运算符片段）：前后各接一个 x
// post（后缀片段，如 !）：接在一个 x 后面
// cond（只出现在条件里的片段）：放进 cases 的条件列
function candidates(insert, caret, kind) {
  if (kind === 'frag') return ['x' + insert + 'x'];
  if (kind === 'post') return ['x' + insert.trim()];
  if (kind === 'cond') {
    const t = insert.trim();
    // 关系符要左右各一个操作数（x \leq x）；逻辑词要布尔操作数
    // （x>0 \land x<1）；\neg 后面必须跟一组（\neg(x<1)）
    const probes = [`x ${t} x`, `x>0 ${t} x<1`, `${t}(x<1)`];
    return probes.map((p) => `\\begin{cases} x & \\text{若 } ${p} \\\\ x & \\text{否则} \\end{cases}`);
  }
  // 单个符号（没有空位、也没有显式光标偏移）自成一条公式：必须原样就能解析。
  // （早前在这里往末尾塞了个 'x' 再解析，等于给插入串改了内容：
  //  键 'i' 会变成 'ix' 混过去 —— 而 i 是虚数单位，插进去必然报错，
  //  这样的死键本该被自检拦下来。）
  if (!/\{\}|\(\)/.test(insert) && !Number.isFinite(caret)) return [insert];
  const c = caretOf(insert, caret);
  const build = (arg) => {
    // \lfloor x \rfloor / \lceil x \rceil 的内容由配对命令界定，不是花括号：
    // 直接在命令名后面插字母会变成「未知命令 \lfloorx」
    const filler = /\\(rfloor|rceil)/.test(insert) ? ` ${arg} ` : arg;
    let s = insert.slice(0, c) + filler + insert.slice(c);
    s = s.replace(/\{\}/g, `{${arg}}`).replace(/\(\)/g, `(${arg})`);
    if (/^[\^_]/.test(s)) s = 'x' + s;   // 上标/下标键需要一个底数
    return s;
  };
  return [build('x'), build('x, y')];
}

// 光标不变量：落在定界符内部（前有开口、后有闭口）
const OPEN_END = /(\{|\(|\[|\\lbrace|\\lceil|\\lfloor|\|)$/;
const CLOSE_START = /^(\}|\)|\]|\\right|\\rfloor|\\rceil)/;

for (const [group, items] of KP_GROUPS) {
  for (const item of items) {
    const [tex, insert, caret, kind] = item;
    const name = `[${group}] ${tex}`;

    // 1. 插入串能解析
    const tries = candidates(insert, caret, kind);
    const parsed = tries.filter((t) => parseFormula(t).ok);
    ok(parsed.length > 0, `${name} 插入串可解析`,
      parsed.length ? '' : `${insert} → 解析失败：${tries.map((t) => parseFormula(t).error?.msg).join(' / ')}`);

    // 2. 显示 tex 能渲染
    try {
      globalThis.katex.renderToString(tex, { throwOnError: true });
      ok(true, `${name} KaTeX 渲染`);
    } catch (e) {
      ok(false, `${name} KaTeX 渲染`, e.message.slice(0, 120));
    }

    // 3. 光标位置：只有「带空位」或「显式声明偏移」的键才谈得上这条不变量
    const hasSlot = /\{\}|\(\)/.test(insert);
    if (hasSlot || Number.isFinite(caret)) {
      const c = caretOf(insert, caret);
      const before = insert.slice(0, c);
      const after = insert.slice(c);
      ok(OPEN_END.test(before) && CLOSE_START.test(after), `${name} 光标位置`,
        `偏移 ${c} 落在 “${before.slice(-6)}|${after.slice(0, 6)}”`);
    }
  }
}

// ---------- 带两个空位的键：光标必须落在「显示 tex 对应的那个槽」 ----------
// 曾经的缺陷：\log_{b} 键插入的是 \log_{}{}（两个空槽：底数 + 真数），
// 光标偏移却指到第二个槽（真数）上 —— 底数槽永远空着，
// 而 latex2math 对空底数直接报「LaTeX 表达式为空」：
// 用户按这个键插进去的公式永远解析不了，曲线当场消失。
{
  const item = KP_GROUPS.flatMap(([, items]) => items).find((i) => i[0] === '\\log_{b}');
  ok(!!item, '键盘里有 \\log_{b} 键');
  if (item) {
    const c = caretOf(item[1], item[2]);
    const before = item[1].slice(0, c);
    ok(/_\{$/.test(before), '[指数/对数] \\log_{b} 光标落在底数槽里（不是真数槽）',
      `落在 “${before}|${item[1].slice(c)}”`);
  }
}

// ---------- 不许有重复的键 ----------
// 两个一模一样的按钮摆在不同组里，用户会以为按错了：要么两个都亮，
// 要么怀疑其中一个是坏的。插入串与显示 tex 都不许重复。
{
  const ins = new Map();
  const tex = new Map();
  for (const [group, items] of KP_GROUPS) {
    for (const [t, s] of items) {
      if (ins.has(s)) ok(false, `插入串不重复：${s}`, `${ins.get(s)} 与 ${group} 各有一个`);
      else ins.set(s, group);
      if (tex.has(t)) ok(false, `显示不重复：${t}`, `${tex.get(t)} 与 ${group} 各有一个`);
      else tex.set(t, group);
    }
  }
  // 键位总数与文档承诺的一致（docs/features.md 说 133 个键）——
  // 以前这里只有一句 ok(true, ...) 的恒真断言：什么都能过，等于没检查
  ok(ins.size === 133, '键位总数与文档一致（133 个）', `实际 ${ins.size}`);
  ok(tex.size === ins.size, '显示名与插入串一一对应', `${tex.size} / ${ins.size}`);
}

console.log(`键位 ${pass} 项通过${fail ? `，${fail} 项失败` : ''}`);
for (const f of failures) console.log(f);
if (fail) process.exit(1);
