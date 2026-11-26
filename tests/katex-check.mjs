import fs from 'fs'; import vm from 'vm';
vm.runInThisContext(fs.readFileSync('libs/math.js','utf8'));
vm.runInThisContext(fs.readFileSync('libs/katex/katex.min.js','utf8'));
const { parseFormula } = await import('../src/lib/expr.js');
const samples = JSON.parse(fs.readFileSync('tests/preview-samples.json','utf8'));
let bad = 0;
for (const s of samples) {
  const r = parseFormula(s);
  if (!r.ok) { console.log('PARSE-ERR', s, '=>', r.error?.msg); bad++; continue; }
  try { globalThis.katex.renderToString(r.latex, { throwOnError: true }); }
  catch (e) { console.log('KATEX-ERR', s, '\n  latex:', r.latex, '\n  ', e.message.slice(0,80)); bad++; }
}
console.log(bad === 0 ? `全部 ${samples.length} 条 KaTeX 预览渲染通过` : `${bad} 条失败`);
if (bad) process.exit(1);
