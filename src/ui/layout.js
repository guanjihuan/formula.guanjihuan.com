// 布局装配：侧栏折叠等「不涉及状态」的界面开关。
// 单独成文件是为了让 panels.js（参数/视图面板）不必兼职管顶栏布局。
const SIDE_KEY = 'formula-animation-lab:sidebar-collapsed';
// 项目改名前用的 key：老用户的侧栏偏好还在这里，读到就顺手搬到新 key（见 state.js 同款迁移）
const LEGACY_SIDE_KEY = 'formula-animate:sidebar-collapsed';

export function wireLayout() {
  const btn = document.getElementById('btn-sidebar');
  if (!btn) return () => {};
  // 用户的偏好（localStorage）与当前生效状态分开存：
  // 窄屏强制展开只是「这一次不生效」，不能把用户自己的偏好抹掉，
  // 否则回到宽屏后侧栏再也不回到他收起的样子（要刷新页面才恢复）。
  const readPref = () => {
    try {
      let v = localStorage.getItem(SIDE_KEY);
      if (v === null) {
        // 改名迁移：新 key 还没有、旧 key 有 → 搬一次（搬不动就按旧值读）
        const legacy = localStorage.getItem(LEGACY_SIDE_KEY);
        if (legacy !== null) {
          try {
            localStorage.setItem(SIDE_KEY, legacy);
            localStorage.removeItem(LEGACY_SIDE_KEY);
          } catch { /* 忽略 */ }
          v = legacy;
        }
      }
      return v === '1';
    } catch { return false; /* 隐私模式：忽略 */ }
  };
  let collapsed = false;
  const apply = (on, persist = true) => {
    collapsed = on;
    document.body.classList.toggle('sidebar-collapsed', collapsed);
    btn.setAttribute('aria-pressed', String(collapsed));
    const label = collapsed ? '展开侧栏' : '收起侧栏';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    if (persist) { try { localStorage.setItem(SIDE_KEY, collapsed ? '1' : '0'); } catch { /* 忽略 */ } }
  };
  // 窄屏下侧栏本来就是抽屉式的，收起状态没有意义：强制展开（但不动偏好）
  const mq = window.matchMedia('(max-width: 900px)');
  const sync = () => apply(mq.matches ? false : readPref(), false);
  sync();
  // 折叠按钮在任何宽度下都能用：窄屏的「强制展开」只管初始状态与跨断点复位
  // （见上面的 readPref 注释：强制展开不抹掉用户自己的偏好）。
  // 按钮本身在窄屏照常工作 —— e2e 的「点击后侧栏折叠状态切换 / 折叠状态写入
  // localStorage」两条锁依赖这一点。
  const onClick = () => apply(!collapsed);
  btn.addEventListener('click', onClick);
  mq.addEventListener('change', sync);
  // 资源释放契约：App 建立的全局监听由 App 统一拆除（见 main.js 的 destroy）。
  // MediaQueryList 的监听虽然不在 window 上，同样会把闭包（连带按钮元素）
  // 一直挂着 —— 不拆的话 destroy() 之后点侧栏按钮仍然会折叠/展开侧栏。
  const dispose = () => {
    btn.removeEventListener('click', onClick);
    mq.removeEventListener('change', sync);
  };
  // 「展开侧栏」的程序化入口：空状态里的「浏览预设案例」要点它。
  // 不走这里而是自己 remove('sidebar-collapsed') 的话，按钮的 aria-pressed
  // 与 title 仍停在「收起」态（读屏念的是错的），而且下一次点按钮会先
  // 「展开」（状态没同步）——用户要点两下才收得起来。
  // 与窄屏的「强制展开」同一套规矩：只是这一次不生效，不改用户自己的偏好。
  const expand = () => apply(false, false);
  return { dispose, expand };
}
