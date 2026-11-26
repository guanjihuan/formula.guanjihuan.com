# 目录结构与源码导览

```
index.html            页面骨架（顶栏 / 侧栏 / 画布 / 弹层）
css/style.css         全部样式（含亮暗主题变量）
libs/                 内置依赖：math.js、KaTeX、gifenc、mp4-muxer
src/
  main.js             应用装配：状态 → 编译 → 渲染 → 交互 → 动画 → 持久化
  lib/
    bootstrap.js      依赖加载检查
    expr.js           公式解析、参数识别、JIT 编译、错误提示
    latex2math.js     LaTeX → math.js 表达式（中文错误信息）
    ast2latex.js      math.js AST → LaTeX（用于 KaTeX 预览）
  app/
    state.js          状态定义、预设、序列化（localStorage + 分享链接）
    model.js          编译与求值、参数同步、视图自动适配
    anim.js           动画取值模型（时间轴 → 参数值）
    scrub.js          快退 / 快进的进度取模（纯函数）
    history.js        会话内撤销 / 重做（快照式）
    canvas.js         三层画布（主图 / 拖影 / 交互层）与指针事件
    export.js         PNG / GIF / MP4 导出
    detect.js         公式 → 能画哪几种坐标系（顶栏推荐与「更多视图」菜单）
    preset-cats.js    预设分类表（画廊分组顺序与每类的常用条目）
    presets-extra.js  预设数据（第二批）
    presets-extra2.js 预设数据（第三批）
    presets-extra3.js 预设数据（第四批）
    empty-examples.js 空状态里的随机示例池
  render/
    scene.js          帧编排：网格、坐标轴、曲线、图例、悬停查询
    plot2d.js         2D 采样、渐近线断点、刻度
    plot3d.js         3D 投影、深度排序、光照、高度着色
    theme.js          主题令牌
    util.js           通用工具
  ui/
    dom.js            DOM helpers、toast、弹层
    plots.js          公式列表（输入框、KaTeX 预览）
    keypad.js         符号键盘（键位表 + 插入 + 光标落点）
    panels.js         参数面板、视图面板、动画控件、撤销栈装配
    layout.js         侧栏折叠等纯布局开关
    dialogs.js        预设画廊（渲染进侧栏「预设」页签）、导出对话框、帮助
docs/                 本目录：语法、动画、导出、限制、架构、测试
tests/                Node 测试与浏览器端自检（见 docs/testing.md）
```

---

## 数据流

```
用户输入公式
   ↓  src/lib/latex2math.js   LaTeX / 普通式 → math.js AST
   ↓  src/lib/expr.js         AST → 参数识别 + JIT 编译 + 错误提示
   ↓  src/app/model.js        求值 → 采样点
   ↓  src/render/scene.js     帧编排（网格 / 坐标轴 / 曲线 / 图例）
   ↓  src/app/canvas.js       三层画布（主图 / 拖影 / 交互层）
```

- **解析层**（`src/lib/`）只做「文本 → 可求值的函数」，不碰界面，也不碰画布。
- **状态层**（`src/app/state.js`）是唯一的事实来源：界面与存档 / 分享链接都从这里读写。
- **渲染层**（`src/render/`）是纯函数式的：给状态和采样点，产出帧。
- **界面层**（`src/ui/`）只负责 DOM；业务判断尽量回到 `src/app/`。

## 关键约定

- **参数名是解析期决定的**：`pi`、`e`、`i`、`tau` 等是常量，永远不会变成滑块；
  `__proto__` 等保留名在解析期就被拒绝（详见 [limits.md](limits.md)）。
- **动画只作用在画面上看得见的曲线**：隐藏 / 暂存的曲线不参与播放。
- **拖影是独立的一层**：主图 / 拖影 / 交互三层画布分开，导出时才能把拖影一起带上。
