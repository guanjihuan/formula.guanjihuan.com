#!/usr/bin/env bash
# 单文件版冒烟测试：用 headless chrome 以 file:// 打开 dist/index.html，
# 收集运行期错误并检查关键功能是否真的起来了。
#
# 用法：bash tools/check-standalone.sh
# （可用 CHROME=/path/to/chrome 指定浏览器；默认从 tests/chrome-path.sh 探测）

set -uo pipefail
cd "$(dirname "$0")/.."

OUT="dist/index.html"
if [ ! -f "$OUT" ]; then
  echo "✗ 找不到 $OUT，先跑：node tools/build-standalone.mjs"
  exit 1
fi

CHROME="${CHROME:-$(bash tests/chrome-path.sh)}"
if [ -z "$CHROME" ]; then
  echo "✗ 找不到 chromium，可用 CHROME=/path/to/chrome 指定"
  exit 127
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 复制一份并在末尾追加检查脚本：收集 error / console.error，跑几秒后把结论写进 DOM
cp "$OUT" "$TMP/page.html"
cat >> "$TMP/page.html" <<'EOF'
<script>
(function () {
  var errs = [];
  window.addEventListener('error', function (e) { errs.push(String(e.message)); });
  window.addEventListener('unhandledrejection', function (e) { errs.push('rejection: ' + e.reason); });
  var ce = console.error;
  console.error = function () {
    errs.push(Array.prototype.map.call(arguments, String).join(' '));
    ce.apply(console, arguments);
  };
  setTimeout(function () {
    var out = {
      errors: errs,
      hasMath: typeof window.math === 'object',
      hasKatex: typeof window.katex === 'object',
      canvas: !!document.querySelector('canvas'),
      sliders: document.querySelectorAll('input[type=range]').length,
      presets: document.querySelectorAll('[data-preset],.preset-card,.preset').length,
      katexRendered: !!document.querySelector('.katex')
    };
    out.ok = out.errors.length === 0 && out.hasMath && out.hasKatex &&
             out.canvas && out.katexRendered && out.sliders > 0 && out.presets > 100;
    document.title = 'CHECK:' + JSON.stringify(out);
  }, 2500);
})();
</script>
EOF

# Git Bash 的 /tmp 不是 Windows 路径，chrome 不认 —— 要转成 C:/... 形式
PAGE_URL="file:///$(cygpath -m "$TMP/page.html" 2>/dev/null || echo "$TMP/page.html")"

"$CHROME" --headless --disable-gpu --no-sandbox --virtual-time-budget=8000 \
  --dump-dom "$PAGE_URL" 2>/dev/null | grep -o 'CHECK:{[^<]*' | head -1 \
  | sed 's/^CHECK://' > "$TMP/result.json"

if [ ! -s "$TMP/result.json" ]; then
  echo "✗ 没拿到检查结果（chrome 可能没输出 DOM）"
  exit 1
fi

node -e "
const r = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8'));
console.log('  运行期错误:', r.errors.length ? r.errors : '无');
console.log('  math.js:', r.hasMath, '| katex:', r.hasKatex, '| canvas:', r.canvas);
console.log('  参数滑块:', r.sliders, '| 预设:', r.presets, '| KaTeX 已渲染:', r.katexRendered);
if (!r.ok) { console.log('✗ 冒烟失败'); process.exit(1); }
console.log('✓ 单文件版冒烟通过（file:// 下可用）');
" "$TMP/result.json"
