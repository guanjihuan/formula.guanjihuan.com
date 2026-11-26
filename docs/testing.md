# 测试

测试分三层：Node 端（无需浏览器）、浏览器端冒烟（e2e）、浏览器端自检（`test:*`）。

---

## Node 测试

无需浏览器，直接用 Node 运行：

```bash
npm test        # 或依次执行下面十一条
node tests/expr.test.mjs       # 公式解析 / 数值 / 参数识别 / 错误提示 / JIT 与 math.js 一致性
node tests/app.test.mjs        # 动画模型、预设、序列化往返、默认状态
node tests/regression.test.mjs  # 回归测试：等比例轴（只撑开不裁剪、视图不再逐轮爆掉）、缩放锚点、预设残留、等号剥离、渐近线断点、裁剪矩形不被描边、预设视图包住整条曲线等
node tests/detect.test.mjs     # 视图判定：当前坐标系画不出时该换成哪一种
node tests/katex-check.mjs     # 抽样公式的 KaTeX 预览必须能渲染
node tests/wiring.test.mjs     # 静态装配检查：导入、方法调用、DOM id 是否都存在
node tests/preset-audit.mjs    # 预设静态审计：公式能编译、参数表与公式一致、显示窗口包得住曲线
node tests/hole-check.test.mjs  # 「洞」判据：0/0 的可去奇点算洞、极点不算；参数方程看得出问题的那个分量
node tests/fit-range.test.mjs  # 定界分位：2D 窗口与 3D z 窗口的「选第 k 小」必须与排序取下标逐位相同
node tests/keypad.test.mjs     # 符号键盘：每个键的插入串都能解析、标签能渲染、光标落在定界符内部
node tests/hover.test.mjs      # 悬停读数：采样域之外不编数、只剩一个有限点时曲线仍看得见
```

`tests/expr.test.mjs` 与 `tests/app.test.mjs` 会加载 `libs/math.js`（UMD）到当前上下文，
因此不需要联网或安装任何包。

---

## 浏览器端冒烟测试

需要 headless chromium；脚本会临时把 `tests/e2e-inline.js` 挂进 index.html，跑完自动还原：

```bash
npm run e2e     # 应用启动、画布绘制、回车即时编译、键盘焦点委托、自动旋转的 dt 积分、未使用参数标记、等比例轴视图稳定性、导出面板的实际像素说明、存档写入等
```

浏览器可用 `CHROME=/path/to/chrome npm run e2e` 指定；端口用 `E2E_PORT=xxxx` 指定。
浏览器自检（`npm run test:*`）会自动找浏览器：Windows 上认
`%ProgramFiles%\Google\Chrome\Application\chrome.exe`（以及 Edge），
macOS 上认 `/Applications/Google Chrome.app/...`，Linux 上认 PATH 里的
`chromium` / `google-chrome`。都找不到时可用 `CHROME=...` 指定。

> ⚠ e2e 脚本会临时改写 `index.html`（退出时还原）。不要与编辑器 / 其他会话同时运行，
> 也不要并行跑两份 e2e.sh，否则后还原的一方会把别人的中间状态写回 index.html。

---

## 浏览器端自检

三十五组，各自单独开页面、不动 index.html
（唯一例外是 `test:view-picker`：它与 e2e 一样会临时把脚本挂进 index.html，
跑完还原 —— 同样不要与编辑器或其他会话同时跑）。
清单共 36 行，其中 `test:preset-sheets` 是给人眼看的出图工具、不产 PASS/FAIL：
按「能出 PASS 的自检」数是三十五组。

```bash
npm run test:export   # 导出渲染：按目标宽度出图、检查实际像素说明与导出面板
npm run test:export-dlg  # 导出弹层：档位、时长与体积预估、导出流水线逐条锁住
npm run test:view     # 「重置视图」与撤销快捷键
npm run test:anim     # 动画「形状突变」：换缓动 / 换循环模式 / 开倒放 / 改上下限，切换瞬间取值不得跳变
npm run test:trail    # 渐隐残影：暂停后最后一帧的残影要继续淡出（不能冻在屏幕上）
npm run test:trail-color  # 改色清残影：更换曲线颜色后轨迹层不得残留旧颜色的残影
npm run test:share    # 分享链接：发送方的状态逐字段原样到达接收方
npm run test:share-import  # 分享链接导入：本地草稿不被顶掉、导入可一步撤销
npm run test:stress   # 交互压力：把每条界面路径走一遍，全程不得抛运行时错误
npm run test:video    # 视频导出（MP4）：真跑一遍 WebCodecs，核对成品的时长与帧数
npm run test:pointer  # 指针捕获抛错时平移/旋转手势不失效
npm run test:canvas-pointer  # 画布指针：动画中曲线移开指针后读数自动回来、改公式后读数面板收起、丢失 pointerup 后画面不再自己平移、双指重合的捏合帧被跳过
npm run test:three-finger  # 三指手势：三指在位时移动不引起视图变化（手掌边缘误触不再猛跳）、3→2 后捏合基准重建
npm run test:drag-hover  # 按下/拖动期间悬停读数不复活（播放中按住不动也不冒出来）、松手后悬停恢复
npm run test:redo     # 撤销后重做链不被挂起的重编译作废
npm run test:focus    # 画布按下后拿到键盘焦点（键盘操作不依赖 Tab）
npm run test:undo     # 破坏性操作（清空全部 / 载入预设）的确认措辞与「真的能撤销」
npm run test:notice   # 依赖提示条多条并存时不能互相盖住
npm run test:parked   # 暂存曲线组：切坐标系不被覆盖、恢复后不超过 12 条上限
npm run test:pending-edit  # 挂起的编辑：结构变化不许改视图；「更多视图」下拉失焦要关掉
npm run test:anim-visible  # 动画只作用在画面上看得见的曲线上：隐藏/暂存曲线的参数不能被拿去动画
npm run test:param-grid  # 参数面板：滑块位置、数值框与真实取值必须是同一个数
npm run test:destroy-listeners  # 销毁应用后不留监听尾巴：侧栏开关与界面控件（滑块 / 视图范围 / 导出格式 / 预设卡片）的监听必须被拆掉
npm run test:aria-status  # 读屏状态栏：「没输入公式」与「输入了但画不出来」必须分清
npm run test:modal-focus  # 弹层焦点陷阱：焦点跑到弹层外时，Tab 必须把它拉回来
npm run test:view-picker  # 视图选择器：改公式时顶栏标签与「更多视图」菜单的判定
npm run test:preset-audit  # 预设静态审计（Node 端，同上）
npm run test:preset-render  # 预设画廊：284 个预设逐个载入，错误条不亮、画布上真的有曲线、卡片公式排版无误、常用例子排在前面
npm run test:preset-sheets  # 预设联系表：把预设逐个渲成小图拼成一张大图，供人眼扫（要浏览器出图，产物写到 tests/tmp-shots/）
npm run test:keypad  # 符号键盘：常用符号一个不缺、每个键都插到光标处、键盘敲出的公式没有报错
npm run test:es-examples  # 空状态示例：随机抽取、每条都能画出来、文案与画面对得上
npm run test:preset-filter  # 预设筛选：分类与坐标系两行取交集、按钮上的条数按另一行实时算
npm run test:preset-tex  # 预设卡片的公式：排版没错、没被裁掉
npm run test:autofit-view  # 自动适配：极坐标 / 参数方程下窗口包得住曲线
npm run test:oow-toast  # 自动适配关闭时新公式明显超出 y 窗口 → 一次提醒（10 秒节流，轻微出界不打扰）
npm run test:theme    # 主题两档：默认深色、按钮与 T 键在 dark ⇄ light 间循环、旧存档清洗
```

> 另有**两支** Node 端工具（不开浏览器）：`npm run test:preset-design`（预设的「构图体检」：
> 曲线缩在角落、画面大半是空的这类问题）、`npm run test:preset-audit`（静态审计，
> 与 `npm test` 里那条相同）。
> （`npm run test:preset-sheets` 也要浏览器 —— 它是把预设渲成图片，人工看图用的。）

### 为什么不用虚拟时钟

`test:export`、`test:export-dlg`、`test:video`、`test:anim`、`test:trail`、`test:trail-color`、`test:share`、`test:share-import`、`test:stress`、
`test:pointer`、`test:canvas-pointer`、`test:three-finger`、`test:drag-hover`、`test:redo`、`test:focus`、`test:notice`、`test:parked`、`test:pending-edit`、`test:undo`、
`test:anim-visible`、`test:param-grid`、`test:destroy-listeners`、`test:aria-status`、`test:modal-focus`、`test:preset-render`、`test:keypad`、`test:es-examples`、
`test:preset-filter`、`test:preset-tex`、`test:autofit-view`、`test:theme` 与 `test:view`
用的是「真实时钟 + CDP」，不用虚拟时钟——
WebCodecs 的编码是真实时间任务，而页面里的 iframe（整个应用）也会让虚拟时钟等不到空闲：
放在 `--virtual-time-budget` 下会把页面挂死（老版本的 `tests/view-reset.sh` 就是这样挂住的，
已改成 `tests/view-reset.mjs`）。没有 H.264 编码器时 `test:video` 会打印 SKIP 并以 0 退出。
