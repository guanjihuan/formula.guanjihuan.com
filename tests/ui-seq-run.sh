#!/usr/bin/env bash
# 视图判定的交互序列自检（同 ui-view-check.sh 的方式，注入 ui-view-seq.mjs）
# 用法：CHROME=/path/to/chrome bash tests/ui-seq-run.sh
set -uo pipefail
cd "$(dirname "$0")/.."
PORT="${VIEWSEQ_PORT:-5923}"
# 浏览器探测统一走 tests/chrome-path.sh（名单只在 chrome-path.mjs 一处）
CHROME="$(bash tests/chrome-path.sh)"
if [ -z "$CHROME" ]; then
  echo "找不到 chromium，可用 CHROME=/path/to/chrome 指定"; exit 127
fi

BAK="$(mktemp)"
cp index.html "$BAK" || { echo "无法备份 index.html"; rm -f "$BAK"; exit 1; }
SRV=""
cleanup() { [ -n "$SRV" ] && kill "$SRV" 2>/dev/null; [ -f "$BAK" ] && mv -f "$BAK" index.html; }
trap cleanup EXIT

sed -i 's|</body>|<script type="module" src="/tests/ui-view-seq.mjs"></script>\n</body>|' index.html

python3 -m http.server "$PORT" >/dev/null 2>&1 &
SRV=$!
sleep 1

PROFILE="$(mktemp -d)"
"$CHROME" --headless --disable-gpu --no-sandbox --user-data-dir="$PROFILE" \
  --virtual-time-budget=30000 \
  --dump-dom "http://127.0.0.1:$PORT/index.html" > /tmp/seq-dom.txt 2>/dev/null
RAW="$(cat /tmp/seq-dom.txt)"
rm -rf "$PROFILE"

# 结果写在 DOM 里（#seq-out）：console 行在 Windows headless 上会被截断。
# 起点只锚「<pre id="seq-out"」不带右尖括号：元素带着 style="display:none"
# （ui-view-seq.mjs 故意藏起来的），写成 `<pre id="seq-out">` 永远匹配不上。
# 多行断言结果要**整段**取出来（以前 head -1 只取第一行，后面那些断言看不见）
OUT="$(printf '%s' "$RAW" | sed -n '/<pre id="seq-out"/,/<\/pre>/p' | sed 's/<[^>]*>//g' | tr '
' ' ')"
echo "$OUT"
if [ -z "$OUT" ]; then
  echo "VIEWSEQ 没有输出：页面没跑起来（应用没启动 / 端口 $PORT 被占 / 脚本报错）" >&2
  exit 1
fi
# 页面里现在有真正的断言了（以前只 dump 观测结果）——
# 没有 RESULT: PASS 就是失败，不能再「只要页面跑起来就算成功」
if ! echo "$OUT" | grep -qa "RESULT: PASS"; then
  echo "VIEWSEQ 未通过：上面有一条 FAIL" >&2
  exit 1
fi
