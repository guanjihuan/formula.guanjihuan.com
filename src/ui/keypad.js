// 符号键盘：常用数学符号的点击插入。
//
// 每项 [显示用的 tex, 插入串, 光标偏移?, 语义?]：
//  · 显示 tex 只管按键上长什么样（KaTeX 渲染）
//  · 插入串是真正写进输入框的文本（LaTeX 通道能解析的写法）
//  · 光标偏移相对插入点，省略时走 insertAt 里的 {} / () 自动探测
//    （自动探测落在第一个空括号/花括号内部）
//  · 语义只给自检用（tests/keypad.test.mjs），说明这段插入串是
//    完整表达式 / 运算符片段（frag）/ 后缀片段（post）/ 只出现在条件里的片段（cond）
//
// 插入串必须能被 latex2math 解析（不支持的命令会报「暂不支持」）：
// 例如 \sum \int \lim \pm 这些画不出来（求和 / 积分 / 极限 / 正负号），
// 键盘里不给。\hat \bar \vec 这类只改排版的标注是支持的，键盘里有。
// tests/keypad.test.mjs 会把每个插入串跑一遍解析，确保没有打不开的键。

import { h, clear, katexTo, listen } from './dom.js';

const KP_GROUPS = [
  ['结构', [
    ['\\frac{a}{b}', '\\frac{}{}'],
    ['\\sqrt{x}', '\\sqrt{}'],
    ['\\sqrt[n]{x}', '\\sqrt[n]{}'],
    ['x^{n}', '^{}'],
    ['x_{n}', '_{}'],
    ['\\left(\\,\\right)', '\\left(\\right)', 6],
    ['\\left[\\,\\right]', '\\left[\\right]', 6],
    ['\\left\\{\\,\\right\\}', '\\left\\{\\right\\}', 7],
    ['\\left|\\,\\right|', '\\left|\\right|', 6],
    ['\\left\\|x\\right\\|', '\\left\\|\\right\\|', 7],
    ['\\lfloor x \\rfloor', '\\lfloor\\rfloor', 7],
    ['\\lceil x \\rceil', '\\lceil\\rceil', 6],
    ['x!', '!', undefined, 'post'],
    ['\\begin{cases} y_1 & x>0 \\\\ y_2 & \\text{否则} \\end{cases}',
      '\\begin{cases} {} & \\text{若 } {} \\\\ {} & \\text{否则} \\end{cases}'],
  ]],
  ['三角函数', [
    ['\\sin', '\\sin()'], ['\\cos', '\\cos()'], ['\\tan', '\\tan()'],
    ['\\cot', '\\cot()'], ['\\sec', '\\sec()'], ['\\csc', '\\csc()'],
    ['\\arcsin', '\\arcsin()'], ['\\arccos', '\\arccos()'], ['\\arctan', '\\arctan()'],
    ['\\operatorname{arccot}', '\\arccot()'], ['\\operatorname{arcsec}', '\\arcsec()'],
    ['\\operatorname{arccsc}', '\\arccsc()'],
    ['\\sinh', '\\sinh()'], ['\\cosh', '\\cosh()'], ['\\tanh', '\\tanh()'],
    ['\\coth', '\\coth()'], ['\\operatorname{arsinh}', '\\arsinh()'],
    ['\\operatorname{arcosh}', '\\arcosh()'], ['\\operatorname{artanh}', '\\artanh()'],
    ['\\sin^{-1}', '\\sin^{-1}()'], ['\\cos^{-1}', '\\cos^{-1}()'], ['\\tan^{-1}', '\\tan^{-1}()'],
    ['\\sin^2 x', '\\sin^2()'], ['\\cos^2 x', '\\cos^2()'], ['\\tan^2 x', '\\tan^2()'],
  ]],
  ['指数 / 对数', [
    ['e^{x}', 'e^{}'], ['2^{x}', '2^{}'], ['10^{x}', '10^{}'],
    ['\\ln', '\\ln()'], ['\\log', '\\log()'],
    // 光标偏移要落在「底数」那一对花括号里（索引 5-6，不是 7-8）：
    // 落错了就永远停在真数那个空槽上，底数槽空着 ——
    // latex2math 对空底数直接报「LaTeX 表达式为空」，
    // 于是这个键插进去的公式永远解析不了（对照下一行的 \log_{2} 键：
    // 它把底数写死成 2、真数用括号，caret 自动落在括号里）。
    ['\\log_{b}', '\\log_{}{}', 6],
    ['\\lg', '\\lg()'], ['\\log_{2}', '\\log_{2}()'], ['\\log_{10}', '\\log_{10}()'],
    ['\\exp', '\\exp()'],
  ]],
  ['常用函数', [
    ['|x|', '\\abs()'], ['\\min', '\\min()'], ['\\max', '\\max()'],
    ['\\operatorname{floor}', '\\floor()'], ['\\operatorname{ceil}', '\\ceil()'],
    ['\\operatorname{round}', '\\operatorname{round}()'],
    ['\\operatorname{sign}', '\\operatorname{sign}()'],
    ['\\operatorname{gcd}', '\\operatorname{gcd}()'],
    ['\\operatorname{lcm}', '\\operatorname{lcm}()'],
    ['\\operatorname{erf}', '\\operatorname{erf}()'],
    ['\\operatorname{factorial}', '\\operatorname{factorial}()'],
    ['\\operatorname{nthRoot}', '\\operatorname{nthRoot}()'],
    ['\\operatorname{hypot}', '\\operatorname{hypot}()'],
    ['\\operatorname{atan2}', '\\operatorname{atan2}()'],
    ['\\Gamma(n)', '\\Gamma()'],
    ['\\sqrt[3]{x}', '\\cbrt()'], ['\\operatorname{sech}', '\\operatorname{sech}()'],
    ['\\operatorname{csch}', '\\operatorname{csch}()'],
    ['\\operatorname{deg}', '\\deg()'],
  ]],
  ['标注', [
    ['\\hat{x}', '\\hat{}'], ['\\bar{x}', '\\bar{}'], ['\\vec{x}', '\\vec{}'],
    ['\\overline{x}', '\\overline{}'], ['\\underline{x}', '\\underline{}'],
    ['\\tilde{x}', '\\tilde{}'], ['\\dot{x}', '\\dot{}'], ['\\ddot{x}', '\\ddot{}'],
  ]],
  ['关系 / 逻辑', [
    ['x \\leq y', '\\leq ', undefined, 'cond'],
    ['x \\geq y', '\\geq ', undefined, 'cond'],
    ['x \\neq y', '\\neq ', undefined, 'cond'],
    ['x = y', ' = ', undefined, 'cond'],
    ['x \\approx y', '\\approx ', undefined, 'cond'],
    ['x \\equiv y', '\\equiv ', undefined, 'cond'],
    ['\\land', '\\land ', undefined, 'cond'],
    ['\\lor', '\\lor ', undefined, 'cond'],
    ['\\neg', '\\neg ', undefined, 'cond'],
  ]],
  ['运算符', [
    ['+', ' + ', undefined, 'frag'],
    ['-', ' - ', undefined, 'frag'],
    ['\\times', ' \\times ', undefined, 'frag'],
    ['\\div', ' \\div ', undefined, 'frag'],
    ['\\cdot', ' \\cdot ', undefined, 'frag'],
    ['\\bmod', ' \\bmod ', undefined, 'frag'],
    ['\\%', ' % ', undefined, 'frag'],
  ]],
  ['希腊字母', [
    ['\\alpha', '\\alpha '], ['\\beta', '\\beta '], ['\\gamma', '\\gamma '],
    ['\\delta', '\\delta '], ['\\epsilon', '\\epsilon '], ['\\varepsilon', '\\varepsilon '],
    ['\\zeta', '\\zeta '], ['\\eta', '\\eta '], ['\\theta', '\\theta '],
    ['\\vartheta', '\\vartheta '], ['\\iota', '\\iota '], ['\\kappa', '\\kappa '],
    ['\\lambda', '\\lambda '], ['\\mu', '\\mu '], ['\\nu', '\\nu '], ['\\xi', '\\xi '],
    ['\\pi', '\\pi '], ['\\rho', '\\rho '], ['\\sigma', '\\sigma '], ['\\tau', '\\tau '],
    ['\\upsilon', '\\upsilon '], ['\\phi', '\\phi '], ['\\varphi', '\\varphi '],
    ['\\chi', '\\chi '], ['\\psi', '\\psi '], ['\\omega', '\\omega '],
    ['\\Gamma', '\\Gamma '], ['\\Delta', '\\Delta '], ['\\Theta', '\\Theta '],
    ['\\Lambda', '\\Lambda '], ['\\Xi', '\\Xi '], ['\\Pi', '\\Pi '], ['\\Sigma', '\\Sigma '],
    ['\\Upsilon', '\\Upsilon '], ['\\Phi', '\\Phi '], ['\\Psi', '\\Psi '], ['\\Omega', '\\Omega '],
  ]],
  // π 放在「希腊字母」组里（字母表要完整），这里不再重复放一个同款按钮。
  // i 不给：本项目只画实值函数，含 i 的式子一律报错——给一个必然报错的键没有意义。
  ['常数与符号', [
    ['e', 'e'], ['\\infty', '\\infty '], ['\\hbar', '\\hbar '],
    ['\\ell', '\\ell '],
  ]],
];

export { KP_GROUPS };

export function buildKeypad(container, panel) {
  clear(container);
  const offs = [];
  for (const [groupName, items] of KP_GROUPS) {
    container.append(h('div', { class: 'kp-group' }, groupName));
    for (const [tex, insert, caret] of items) {
      const label = h('span');
      katexTo(label, tex, { displayMode: false });
      const btn = h('button', { class: 'kp', title: insert }, label);
      offs.push(listen(btn, 'click', (e) => {
        e.preventDefault();
        insertAt(panel, insert, caret);
      }));
      container.append(btn);
    }
  }
  // 拆卸函数交给 App：符号键盘上的每个键都会写回公式并触发落盘，
  // App 都销毁了还留着这些键，用户随手一点就把死应用的存档覆盖掉（§135）。
  return () => {
    for (const off of offs) off();
    offs.length = 0;
    clear(container);
  };
}

export function insertAt(panel, snippet, caretOffset) {
  let ta = panel.activeInput;
  // 双保险：结构重建后引用可能悬空（structuralChange 已兜底，这里防其他重建路径）
  // 还没点过输入框就直接按键盘：兜底到第一条公式输入框，而不是无声吞掉这次点击
  if (!ta || !ta.isConnected) ta = panel.root.querySelector('textarea.f-input');
  if (!ta || !ta.isConnected) return;
  ta.focus();
  const s = ta.selectionStart ?? ta.value.length;
  const e = ta.selectionEnd ?? s;
  ta.value = ta.value.slice(0, s) + snippet + ta.value.slice(e);
  // 智能光标：优先用按键声明的显式偏移；否则第一个空 {} 或 () 内部
  let caret = -1;
  if (Number.isFinite(caretOffset)) {
    caret = s + caretOffset;
  } else {
    const mBrace = /\{\}/.exec(snippet);
    const mParen = /\(\)/.exec(snippet);
    if (mBrace) caret = s + mBrace.index + 1;
    else if (mParen) caret = s + mParen.index + 1;
  }
  if (caret < 0) caret = s + snippet.length;
  ta.focus();
  ta.setSelectionRange(caret, caret);
  autoGrow(ta);
  const plotId = ta.closest('.plot-item')?.getAttribute('data-id');
  const plot = panel.app.state.plots.find((p) => p.id === plotId);
  // 统一输入框：按当前视图把整段文本写回 state（参数方程按行拆成 x(t)/y(t)）
  if (plot) panel.writeBox(plot, ta.value);
  panel.app.onFormulaInput();
}

export function autoGrow(ta) {
  ta.style.height = 'auto';
  ta.style.height = Math.min(ta.scrollHeight + 2, 120) + 'px';
}
