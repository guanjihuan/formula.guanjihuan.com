#!/usr/bin/env bash
# 视图选择器的浏览器端检查：临时把 tests/ui-view-check.mjs 挂进 index.html，
# 用 headless chromium 打开页面跑一遍，结果从 console 输出里取。
# 用法：bash tests/ui-view-check.sh   （可用 CHROME=/path/to/chrome 指定浏览器）
# ⚠ 本脚本会临时改写 index.html（退出时还原）。
set -uo pipefail
cd "$(dirname "$0")/.."

PORT="${VIEWCHECK_PORT:-5919}"
# 浏览器探测统一走 tests/chrome-path.sh（名单只在 chrome-path.mjs 一处）
CHROME="$(bash tests/chrome-path.sh)"
if [ -z "$CHROME" ]; then
  echo "找不到 chromium，可用 CHROME=/path/to/chrome 指定"; exit 127
fi

BAK="$(mktemp)"
cp index.html "$BAK" || { echo "无法备份 index.html"; rm -f "$BAK"; exit 1; }
SRV=""
_done=0
cleanup() {
  [ "$_done" = 1 ] && return; _done=1
  [ -n "$SRV" ] && kill "$SRV" 2>/dev/null
  [ -f "$BAK" ] && mv -f "$BAK" index.html
}
trap cleanup EXIT

sed -i 's|</body>|<script type="module" src="/tests/ui-view-check.mjs"></script>\n</body>|' index.html

python3 -m http.server "$PORT" >/dev/null 2>&1 &
SRV=$!
sleep 1

PROFILE="$(mktemp -d)"
RAW="$("$CHROME" --headless --disable-gpu --no-sandbox \
  --user-data-dir="$PROFILE" \
  --virtual-time-budget=60000 \
  --enable-logging=stderr --v=0 --dump-dom "http://localhost:$PORT/index.html" 2>&1 >/dev/null)"
rm -rf "$PROFILE"

OUT="$(echo "$RAW" | grep -a "VIEWCHECK" | sed -e 's/^.*VIEWCHECK //')"
echo "$OUT"
# 页面没跑起来时也会「没有输出」——原来那样也返回 0，
# `npm run test:view-picker` 永远显示成功，检查等于没做。
# 这里把「没结果」判成失败。
if [ -z "$OUT" ]; then
  echo "VIEWCHECK 没有输出：页面没跑起来（应用没启动 / 端口 $PORT 被占 / 脚本报错）" >&2
  exit 1
fi
# 页面里现在有真正的断言了（以前只 dump 观测结果，靠人看）——
# 没有 RESULT: PASS 就是失败，不能再「只要页面跑起来就算成功」
if ! echo "$OUT" | grep -qa "RESULT: PASS"; then
  echo "VIEWCHECK 未通过：上面有一条 FAIL" >&2
  exit 1
fi
