# GUAN 公式动画实验室 · Formula Animation Lab

输入一个公式 → 自动识别参数 → 拖滑块调参 → 播放动画 → 导出 GIF / MP4 / PNG。

纯前端、零构建：依赖（math.js、KaTeX、gifenc、mp4-muxer）已内置在 `libs/`，克隆后用任意静态服务器打开即可，无需 `npm install`。

## 快速开始

```bash
npm start   # 即 python3 -m http.server 5173，然后访问 http://localhost:5173
```

> 必须走 HTTP：ES Module 在 `file://` 下加载不了。依赖缺失时页面会给出说明与修复步骤，不会白屏。

四步上手：在「公式」页输入表达式（如 `A e^{-a x} \sin(\omega x)`）→ 到「参数」页拖滑块 → 勾上「动画」按 <kbd>空格</kbd> 播放 → 右上角「导出」。

公式写法（LaTeX 与普通写法自动判别、记号表、系数规则）见 [docs/syntax.md](docs/syntax.md)。

## 单文件版（双击即用）

需要「离线可跑、可直接转发」时，打一个内联了 JS / CSS / 字体 / 图标的单文件包（约 2 MB，功能与线上一致）：

```bash
node tools/build-standalone.mjs   # 产出 dist/index.html
bash tools/check-standalone.sh    # 用 headless chrome 以 file:// 打开做冒烟验证
```

产物是生成物（文件头有注明），改 `src/` 后要重新打包；打包器 esbuild 由 `npx` 临时拉取，首次构建需联网，项目本身零依赖。

## 核心功能

- **四种坐标系**：直角 / 极坐标 / 参数方程 / 3D 曲面，顶栏只列公式画得出的那几种
- **公式输入**：LaTeX 与普通写法自动判别；参数方程写两行 `x(t)` / `y(t)`；实时 KaTeX 预览可「粘回」
- **符号键盘**：133 个常用记号，点一下插到光标处
- **参数**：自动识别自由符号并生成滑块（值 / 上下限 / 步长 / 动画开关 / 相位），可筛选、批量动画与复位
- **动画**：时长、缓动、循环、倒放、多参数相位错开
- **视图**：平移、缩放、双指捏合、双击重置、等比例轴、自动适配 y
- **轨迹拖影**：关闭 / 渐隐残影 / 累积保持，导出时一起带上
- **曲线管理**：复制 / 隐藏 / 删除（最多 12 条），多余曲线自动暂存
- **导出**：PNG / GIF / MP4（上限与语义见 [docs/export.md](docs/export.md)）
- **其它**：分享链接、本地草稿自动保存、撤销重做、亮暗主题、读屏支持

## 常用快捷键

<kbd>空格</kbd> 播放/暂停 · <kbd>←</kbd>/<kbd>→</kbd> 快退/快进 5% · <kbd>R</kbd> 重置视图 · <kbd>T</kbd> 切换主题 · <kbd>E</kbd> 导出 · <kbd>H</kbd> 帮助 · <kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销 · <kbd>Ctrl</kbd>+<kbd>Y</kbd> 重做 · <kbd>Esc</kbd> 关闭弹层

## 预设

「预设」页签含 284 个可直接载入的例题，分 14 类，可按标题 / 公式 / 分类 / 坐标系搜索与筛选。清单见 [docs/presets.md](docs/presets.md)。

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/features.md](docs/features.md) | 各功能模块的行为与边界 |
| [docs/syntax.md](docs/syntax.md) | 公式语法：两种写法、记号表、系数规则 |
| [docs/animation.md](docs/animation.md) | 动画取值模型：循环、缓动、相位 |
| [docs/export.md](docs/export.md) | 导出语义与各项上限 |
| [docs/limits.md](docs/limits.md) | 限制、保留名与安全边界 |
| [docs/presets.md](docs/presets.md) | 284 个预设案例清单 |
| [docs/architecture.md](docs/architecture.md) | 目录结构与数据流 |
| [docs/testing.md](docs/testing.md) | 测试清单与运行方式 |

## 开发

```bash
npm test          # Node 测试（13 步），无需浏览器
npm run e2e       # 浏览器端冒烟测试（需 headless chromium）
npm run test:xxx  # 浏览器端自检，xxx 为脚本名
```

目录：`index.html` 页面骨架 · `src/` 源码（`app/` `render/` `ui/` `lib/`）· `css/`、`libs/` 样式与内置依赖 · `tools/` 单文件打包与冒烟 · `tests/` 三层测试 · `docs/` 详细文档 · `dist/`、`build/` 单文件版产物（已 gitignore）。
