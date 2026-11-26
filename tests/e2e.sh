#!/usr/bin/env bash
# 浏览器端冒烟测试：临时把 tests/e2e-inline.js 挂进 index.html，
# 用 headless chromium 打开页面跑一遍，结果通过 console 输出。
# 用法：bash tests/e2e.sh   （可用 CHROME=/path/to/chrome 指定浏览器）
# ⚠ 本脚本会临时改写 index.html（退出时还原）：
#   不要与编辑器/其他会话同时运行，也不要并行跑两份 e2e.sh，
#   否则后还原的一方会把别人的中间状态写回 index.html。
set -uo pipefail
cd "$(dirname "$0")/.."

PORT="${E2E_PORT:-5917}"
# 浏览器探测统一走 tests/chrome-path.sh（名单只在 chrome-path.mjs 一处）
CHROME="$(bash tests/chrome-path.sh)"
if [ -z "$CHROME" ]; then
  echo "找不到 chromium，可用 CHROME=/path/to/chrome 指定"; exit 127
fi

# 上次运行若在注入后被强杀（SIGKILL），留下的 index.html 会带着注入行、.index.bak 也可能
# 是脏的（在污染状态下又跑过一次 cp）。注入行特征明确，直接删除即可完全自愈，
# 不依赖备份是否干净。
if grep -q 'src="/tests/e2e-inline.js"' index.html; then
  echo "⚠ 检测到上次运行残留的注入行，已从 index.html 清除"
  sed -i '\|<script type="module" src="/tests/e2e-inline.js"></script>|d' index.html
fi
# 备份放临时目录并用随机名：两个 e2e 并行/半途崩溃都不会互相覆盖备份
BAK="$(mktemp)"
cp index.html "$BAK" || { echo "无法备份 index.html"; rm -f "$BAK"; exit 1; }
SRV=""
_done=0
cleanup() {
  [ "$_done" = 1 ] && return; _done=1
  [ -n "$SRV" ] && kill "$SRV" 2>/dev/null
  [ -f "$BAK" ] && mv -f "$BAK" index.html
}
# 只 trap EXIT 的话，Ctrl-C / kill 的默认处置会直接终止 bash，不跑 EXIT trap；
# 显式处理信号：清理后按惯例退出码结束（bash 执行完信号 trap 会继续跑，必须自己 exit）
trap cleanup EXIT
trap 'cleanup; exit 130' INT
trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 129' HUP

sed -i 's|</body>|<script type="module" src="/tests/e2e-inline.js"></script>\n</body>|' index.html

python3 -m http.server "$PORT" >/dev/null 2>&1 &
SRV=$!
sleep 1

PROFILE="$(mktemp -d)"
RAW="$("$CHROME" --headless --disable-gpu --no-sandbox \
  --user-data-dir="$PROFILE" \
  --disable-background-timer-throttling --disable-renderer-backgrounding \
  --disable-backgrounding-occluded-windows \
  --virtual-time-budget=60000 \
  --enable-logging=stderr --v=0 --dump-dom "http://localhost:$PORT/index.html" 2>&1 >/dev/null)"
rm -rf "$PROFILE"

# 取出 console 里的内容（不同版本 chromium 的前缀格式略有差异，宽松匹配）
echo "$RAW" | grep -a -E "CONSOLE|e2e-inline" | sed -e 's/^.*CONSOLE[^"]*"\(.*\)", source.*$/\1/' -e 's/^.*CONSOLE[^ ]* //'

if echo "$RAW" | grep -qa "E2E PASS"; then
  echo "→ 浏览器冒烟测试通过"
  exit 0
fi
echo "→ 浏览器冒烟测试失败（没拿到 E2E PASS）"
exit 1
