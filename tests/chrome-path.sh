#!/usr/bin/env bash
# 浏览器探测的 Shell 入口：名单只在 tests/chrome-path.mjs 一处
# （Node 自检走 findChrome()，Shell 脚本走这里 —— 两边不再各写一份名单；
#  名单散落时，Windows 上「Chrome 装在 %LOCALAPPDATA%」这种位置只有 Node 那份认得）
#
# 用法：CHROME="$(bash tests/chrome-path.sh)"
# 已经显式给了 CHROME 就原样透传（环境变量优先）。
if [ -n "${CHROME:-}" ]; then printf '%s' "$CHROME"; exit 0; fi
# 从仓库根目录调用（三个 .sh 都会先 cd 到根目录）
node -e "import('./tests/chrome-path.mjs').then(m=>process.stdout.write(m.findChrome()||''))" 2>/dev/null
