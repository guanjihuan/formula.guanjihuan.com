(() => {
  // src/lib/bootstrap.js
  var EXPECTED_MATHJS_MAJOR = "15";
  var HAS_DOM = typeof document !== "undefined" && !!document.body;
  function el(tag, style, text) {
    const e = document.createElement(tag);
    Object.assign(e.style, style);
    if (text != null) e.textContent = text;
    return e;
  }
  function showFatal(title, detail, hints) {
    if (!HAS_DOM) {
      console.error(title, detail);
      return;
    }
    const wrap = el("div", {
      position: "fixed",
      inset: "0",
      zIndex: "99999",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: "rgba(12,14,20,0.94)",
      color: "#e8ecf4",
      font: '15px/1.7 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      padding: "24px"
    });
    const box2 = el("div", {
      maxWidth: "560px",
      width: "100%",
      background: "#181c26",
      border: "1px solid #2b3242",
      borderRadius: "14px",
      padding: "26px 28px",
      boxShadow: "0 18px 48px rgba(0,0,0,.45)"
    });
    box2.append(el("div", { fontSize: "17px", fontWeight: "600", marginBottom: "10px" }, title));
    box2.append(el("div", { opacity: ".85", marginBottom: "14px" }, detail));
    const ul = el("ul", { margin: "0", paddingLeft: "20px", opacity: ".8" });
    for (const h2 of hints) ul.append(el("li", { margin: "4px 0" }, h2));
    box2.append(ul);
    wrap.append(box2);
    document.body.append(wrap);
  }
  var _noticeHost = null;
  function showNotice(text) {
    if (!HAS_DOM) {
      console.warn(text);
      return;
    }
    if (!_noticeHost) {
      _noticeHost = el("div", {
        position: "fixed",
        bottom: "0",
        left: "0",
        right: "0",
        zIndex: "99998",
        display: "flex",
        flexDirection: "column"
      });
      _noticeHost.className = "dep-notices";
      document.body.append(_noticeHost);
    }
    const bar = el("div", {
      background: "#4a3a12",
      color: "#ffe9b0",
      borderTop: "1px solid #6b541c",
      padding: "8px 14px",
      font: '13px/1.5 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
      textAlign: "center"
    }, text);
    bar.className = "dep-notice";
    _noticeHost.append(bar);
  }
  if (typeof globalThis.math === "undefined") {
    showFatal(
      "math.js 未加载，页面无法启动",
      "公式解析与求值依赖 math.js，它没有成功加载。",
      [
        "确认 libs/math.js 存在（仓库自带，无需 npm install）",
        "必须通过 HTTP 打开页面（python3 -m http.server / npx serve），file:// 下模块脚本会被浏览器拦截",
        "若用 CDN 引入 math.js，请确认版本为 15.x 且加载顺序在本页脚本之前"
      ]
    );
    throw new Error("math.js 未加载：请确认 libs/math.js 存在且已在模块脚本前引入");
  }
  if (typeof globalThis.katex === "undefined") {
    showNotice("KaTeX 未加载：公式预览将以纯文本显示（绘图与导出不受影响）。");
  }
  var mv = globalThis.math.version;
  if (typeof mv === "string" && mv.split(".")[0] !== EXPECTED_MATHJS_MAJOR) {
    showNotice(`检测到 math.js ${mv}，本项目按 ${EXPECTED_MATHJS_MAJOR}.x 适配（内置 15.2.0）——个别公式可能解析失败。`);
  }

  // src/render/util.js
  function selectKth(a, k) {
    let lo = 0, hi = a.length - 1;
    while (lo < hi) {
      const pivot = a[lo + hi >> 1];
      let i = lo, j2 = hi;
      while (i <= j2) {
        while (a[i] < pivot) i++;
        while (a[j2] > pivot) j2--;
        if (i <= j2) {
          const t = a[i];
          a[i] = a[j2];
          a[j2] = t;
          i++;
          j2--;
        }
      }
      if (k <= j2) {
        hi = j2;
        continue;
      }
      if (k >= i) {
        lo = i;
        continue;
      }
      break;
    }
    return a[k];
  }
  function pow10(k) {
    if (Number.isInteger(k) && Math.abs(k) <= 22) return Number(`1e${k}`);
    return Math.pow(10, k);
  }
  function niceTicks(min, max, target = 8) {
    const span2 = max - min;
    if (!(span2 > 0) || !Number.isFinite(span2)) return { step: 1, ticks: [0], minor: [] };
    const raw = span2 / target;
    const mag = pow10(Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    let step;
    if (norm < 1.5) step = 1;
    else if (norm < 3.5) step = 2;
    else if (norm < 7.5) step = 5;
    else step = 10;
    step *= mag;
    if (!Number.isFinite(step) || !(step > 0)) return { step: 1, ticks: [0], minor: [] };
    const ticks = [];
    const k = min / step;
    const tol = Math.max(1e-9, Math.abs(k) * 1e-15);
    const kr = Math.round(k);
    const kStart = Math.abs(k - kr) <= tol ? kr : Math.ceil(k);
    const start = kStart * step;
    let tprev = NaN;
    for (let n = 0; n < 1e3; n++) {
      const v = start + n * step;
      if (v > max + step * 1e-6) break;
      if (n > 0 && v === tprev) continue;
      ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
      tprev = v;
    }
    const ticksIn = ticks.filter((t) => t >= min);
    const minor = [];
    const snorm = step / mag;
    const mstep = step / (Math.abs(snorm - 2) < 1e-9 ? 4 : 5);
    const mk = min / mstep;
    const mtol = Math.max(1e-9, Math.abs(mk) * 1e-15);
    const mkr = Math.round(mk);
    const mkStart = Math.abs(mk - mkr) <= mtol ? mkr : Math.ceil(mk);
    const mstart = mkStart * mstep;
    let mprev = NaN;
    for (let n = 0, v = mstart; n < 5e3; n++) {
      if (v > max + mstep * 1e-9) break;
      if (n > 0 && v === mprev) break;
      if (!ticksIn.some((t) => Math.abs(t - v) < mstep * 1e-6)) minor.push(v);
      mprev = v;
      v = mstart + (n + 1) * mstep;
    }
    return { step, ticks: ticksIn, minor };
  }
  var NEARLY_ZERO = (v, step) => Math.abs(v) < step * 1e-9;
  function axisScale(ticks) {
    let m = 0;
    for (const t of ticks) {
      const a = Math.abs(t);
      if (a > m) m = a;
    }
    return m;
  }
  function formatTick(v, step, axisMax) {
    if (!Number.isFinite(v)) return "—";
    if (v === 0) return "0";
    if (NEARLY_ZERO(v, step)) return "0";
    const a = Math.abs(v);
    const sci = a >= 1e5 || a < 1e-4 || axisMax !== void 0 && axisMax >= 1e5 && a >= 1e-4;
    if (sci) {
      const st2 = Number.isFinite(step) && step > 0 ? step : 1;
      const rel = st2 / a;
      let prec = Math.min(17, Math.max(2, rel > 0 && rel < 1 ? Math.ceil(-Math.log10(rel)) : 2));
      if (rel < 2 ** -52) prec = Math.max(prec, 16);
      const { m: ms, e } = exactMantissa(a, prec);
      const mm = Number(ms);
      if (Math.abs(mm) >= 10) return `${v < 0 ? "-" : ""}${trimNum(mm / 10, prec)}e${e + 1}`;
      return `${v < 0 ? "-" : ""}${ms}e${e}`;
    }
    const st = Number.isFinite(step) && step > 0 ? step : 1;
    let d = Math.min(20, Math.max(0, Math.ceil(-Math.log10(st))));
    if (st < 2 * ulpOf(a)) {
      const intDigits = Math.max(1, Math.floor(Math.log10(a)) + 1);
      d = Math.max(d, Math.min(20, 17 - intDigits));
    }
    let s = v.toFixed(d);
    if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s;
  }
  function ulpOf(a) {
    if (!(a > 0)) return Number.MIN_VALUE;
    return Math.pow(2, Math.floor(Math.log2(a)) - 52);
  }
  function exactMantissa(a, prec) {
    const s = a.toExponential(prec);
    let e = Number(s.slice(s.indexOf("e") + 1));
    const mFull = s.slice(0, s.indexOf("e"));
    const dot = mFull.indexOf(".");
    let mInt = dot >= 0 ? mFull.slice(0, dot) : mFull;
    let mFrac = dot >= 0 ? mFull.slice(dot + 1) : "";
    if (Number(mInt) >= 10) {
      mInt = mInt[0];
      mFrac = mFrac + "0";
      e += 1;
    }
    mFrac = mFrac.replace(/0+$/, "");
    return { m: mFrac ? `${mInt}.${mFrac}` : mInt, e };
  }
  function trimNum(x, prec = 3) {
    if (Number.isInteger(x)) return String(x);
    return String(Number(x.toFixed(prec)));
  }
  function fmtNum(v, prec = 4) {
    if (v === void 0 || v === null || Number.isNaN(v)) return "—";
    if (!Number.isFinite(v)) return v > 0 ? "+∞" : "−∞";
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e6 || a < 1e-4)) return v.toExponential(2);
    const need = a > 0 ? Math.ceil(-Math.log10(a)) + 2 : 0;
    const d = Math.min(15, Math.max(prec, need));
    const f = Math.pow(10, d);
    return String(Math.round(v * f) / f);
  }
  var GREEK = Object.assign(/* @__PURE__ */ Object.create(null), {
    alpha: "α",
    beta: "β",
    gamma: "γ",
    delta: "δ",
    epsilon: "ϵ",
    varepsilon: "ε",
    zeta: "ζ",
    eta: "η",
    theta: "θ",
    vartheta: "ϑ",
    iota: "ι",
    kappa: "κ",
    lambda: "λ",
    mu: "μ",
    nu: "ν",
    xi: "ξ",
    omicron: "ο",
    pi: "π",
    rho: "ρ",
    sigma: "σ",
    tau: "τ",
    upsilon: "υ",
    phi: "ϕ",
    varphi: "φ",
    chi: "χ",
    psi: "ψ",
    omega: "ω",
    Gamma: "Γ",
    Delta: "Δ",
    Theta: "Θ",
    Lambda: "Λ",
    Xi: "Ξ",
    Pi: "Π",
    Sigma: "Σ",
    Upsilon: "Υ",
    Phi: "Φ",
    Psi: "Ψ",
    Omega: "Ω",
    // ς / Χ（ς 的词形、Chi 的大写）与 ο：解析层认这三个名字（§91 给普通写法与
    // LaTeX 通道补齐了 SYMBOLS），显示层没跟上 → 滑块标签渲染成斜体英文单词
    // （mathit{varsigma} / mathit{Chi} / mathit{omicron}），而不是希腊字形。
    // 名字对不上是「解析层与显示层各认一半」的典型漏项：这里补齐，
    // §94 的回归锁会盯住「解析层能产出的每个希腊名都必须在这张表里」。
    varsigma: "ς",
    Chi: "Χ",
    Infinity: "∞"
  });
  function prettyName(name) {
    if (typeof name !== "string") return "";
    return Object.hasOwn(GREEK, name) ? GREEK[name] : name;
  }
  var GREEK_TEX = { Infinity: "\\infty" };
  function greekTex(name) {
    if (Object.hasOwn(GREEK_TEX, name)) return GREEK_TEX[name];
    return Object.hasOwn(GREEK, name) ? `\\${name}` : null;
  }
  var SHELL_CMDS = "mathrm|mathbf|mathit|mathbb|mathcal|mathsf|mathtt|textrm|textbf|textit|text|emph|operatorname";
  var REL_OPS = {
    le: "≤",
    leq: "≤",
    ge: "≥",
    geq: "≥",
    ne: "≠",
    neq: "≠",
    pm: "±",
    mp: "∓",
    approx: "≈",
    sim: "∼",
    propto: "∝",
    equiv: "≡",
    times: "×",
    div: "÷"
  };
  var GREEK_CMDS = "Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|Chi|varsigma|vartheta|varepsilon|infty|inf|pi|theta|alpha|beta|gamma|delta|epsilon|zeta|eta|iota|kappa|lambda|mu|nu|xi|omicron|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|hbar";
  var FN_CMDS = "arsinh|arcosh|artanh|arcsin|arccos|arctan|arccot|arcsec|arccsc|asinh|acosh|atanh|asin|acos|atan|acot|asec|acsc|sinh|cosh|tanh|coth|sech|csch|sin|cos|tan|sec|csc|cot|nthRoot|max|min|gcd|lcm|hypot|cbrt|floor|ceil|round|sign|abs|erf|factorial|exp|atan2|log10|log2|log|ln|lg";
  function shortLabel(text, max = 34) {
    let s = String(text ?? "").replace(/\s+/g, " ").replace(/\*/g, "·").trim();
    let prev = null;
    for (let pass = 0; pass < 4 && s !== prev; pass++) {
      prev = s;
      s = s.replace(new RegExp(`\\\\(?:${SHELL_CMDS})\\s*\\{([^{}]*)\\}`, "g"), "$1").replace(/\\[,;:!]/g, " ").replace(/\\(?:begin|end)\s*\{[^{}]*\}/g, " ").replace(/\\(?:scriptscriptstyle|displaystyle|textstyle|scriptstyle|nolimits|qquad|quad|limits|relax)/g, " ").replace(/\\left|\\right/g, "").replace(/\\(?:Bigg|bigg|Big|big)(?:l?r?m?)?(?=[\s()[\]{}|.]|\\|$)/g, "").replace(/\\(?:lvert|rvert|lVert|rVert|vert|mid)(?![a-zA-Z])/g, "|").replace(/\\\|/g, "|").replace(/\\\{|\\lbrace(?![a-zA-Z])/g, "(").replace(/\\\}|\\rbrace(?![a-zA-Z])/g, ")").replace(/\\(?:nicefrac|dfrac|tfrac|cfrac)(?![a-zA-Z])/g, "\\frac").replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "(($1)/($2))").replace(/\\frac\{([^{}]+)\}([a-zA-Z0-9])/g, "(($1)/($2))").replace(/\\frac([a-zA-Z0-9])\{([^{}]+)\}/g, "(($1)/($2))").replace(/\\frac([a-zA-Z0-9])([a-zA-Z0-9])/g, "(($1)/($2))").replace(/\\lfloor\s*/g, "⌊").replace(/\\rfloor\s*/g, "⌋").replace(/\\lceil\s*/g, "⌈").replace(/\\rceil\s*/g, "⌉").replace(new RegExp(`\\\\(${FN_CMDS})(?![a-zA-Z])`, "g"), "$1").replace(/\s*\\(?:bmod|mod)\s*/g, " mod ").replace(/\\pmod\s*\{([^{}]*)\}/g, " mod ($1)").replace(/\s*\\pmod\s*/g, " mod ").replace(/\\%/g, " mod ").replace(/\\(?:cdot|times|ast|star)(?![a-zA-Z])/g, "·").replace(/\\(?:div|slash)(?![a-zA-Z])/g, "÷").replace(
        new RegExp(`\\\\(${GREEK_CMDS})(?![a-zA-Z])`, "g"),
        (m, n) => Object.hasOwn(GREEK, n) ? GREEK[n] : n === "infty" ? "∞" : n
      ).replace(
        /\\(le|leq|ge|geq|ne|neq|pm|mp|approx|sim|propto|equiv|times|div)(?![a-zA-Z])/g,
        (m, n) => REL_OPS[n]
      ).replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, "√[$1]($2)").replace(/\\sqrt\{([^{}]*)\}/g, "√($1)").replace(/\\sqrt([0-9]+(?:\.[0-9]+)?)/g, "√($1)").replace(/\\sqrt([a-zA-Z])/g, "√($1)").replace(/\\sqrt\[([^\]]*)\]([0-9a-zA-Z])/g, "√[$1]($2)");
      s = s.replace(/ {2,}/g, " ").trim();
    }
    if (/^(?:[^{}]*\{[^{}]*\})*[^{}]*$/.test(s)) {
      s = s.replace(/([_^])\{([^{}]{2,})\}(?=[a-zA-Z0-9{\\])/g, "$1$2 ");
      s = s.replace(/[{}]/g, "");
    }
    s = s.replace(/\b([a-zA-Z]+)\b/g, (m) => m === "sqrt" ? "√" : Object.hasOwn(GREEK, m) ? GREEK[m] : m);
    if (s.length > max) s = s.slice(0, max - 1) + "…";
    return s;
  }
  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }
  function alignPx(px, scale) {
    if (!Number.isFinite(scale) || scale <= 0) return Math.round(px) + 0.5;
    const k = Math.round(px * scale - scale / 2);
    return (k + scale / 2) / scale;
  }

  // src/app/anim.js
  var EASINGS = {
    linear: { label: "线性", fn: (t) => t },
    easeInOut: { label: "缓入缓出", fn: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 },
    sine: { label: "正弦往复", fn: (t) => (1 - Math.cos(t * Math.PI)) / 2 }
  };
  function frac(x) {
    const r = x % 1;
    return r < 0 ? r + 1 : r;
  }
  function tri(p) {
    return p < 0.5 ? p * 2 : 2 - p * 2;
  }
  function easeInv(fn, t) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (fn(m) < t) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }
  function anchorOf(cfg) {
    return Number.isFinite(cfg?._anchor) ? cfg._anchor : 0;
  }
  function setAnchor(cfg, progress) {
    if (!cfg) return;
    cfg._anchor = Number.isFinite(progress) ? progress : 0;
  }
  function clearAnchors(state) {
    for (const cfg of Object.values(state.paramCfg || {})) delete cfg._anchor;
  }
  function waveSpec(shape, cfg) {
    const min = Math.min(cfg.min, cfg.max);
    const max = Math.max(cfg.min, cfg.max);
    const v = clamp(cfg.v, min, max);
    const span2 = max - min;
    const ease = (EASINGS[shape.easing] || EASINGS.linear).fn;
    const rev = shape.reverse ? -1 : 1;
    const phase = cfg.phase || 0;
    if (!(span2 > 0)) return { base: v, amp: 0, ease, phase, p0: 0, rev };
    if (shape.loop === "pingpong" && v < max) return { base: v, amp: max - v, ease, phase, p0: 0, rev };
    const key = `${shape.easing}|${v}|${min}|${max}`;
    let p0;
    if (cfg._p0 && cfg._p0.k === key) p0 = cfg._p0.v;
    else {
      p0 = easeInv(ease, (v - min) / span2) / 2;
      cfg._p0 = { k: key, v: p0 };
    }
    return { base: min, amp: span2, ease, phase, p0, rev };
  }
  function waveValue(spec, anchor, progress) {
    if (!(spec.amp > 0)) return spec.base;
    const P = spec.rev * (progress - anchor);
    const u = tri(frac(P + spec.phase + spec.p0));
    return spec.base + spec.amp * spec.ease(u);
  }
  function computeValues(state, progress) {
    const values = /* @__PURE__ */ Object.create(null);
    const shape = { easing: state.anim.easing, loop: state.anim.loop, reverse: state.anim.reverse };
    for (const [name, cfg] of Object.entries(state.paramCfg)) {
      if (!cfg.animOn) {
        const min = Math.min(cfg.min, cfg.max), max = Math.max(cfg.min, cfg.max);
        values[name] = clamp(cfg.v, min, max);
        continue;
      }
      const spec = waveSpec(shape, cfg);
      values[name] = waveValue(spec, anchorOf(cfg), progress);
    }
    return values;
  }
  function waveSnapshot(state) {
    const params = /* @__PURE__ */ Object.create(null);
    for (const [name, cfg] of Object.entries(state.paramCfg || {})) {
      if (!cfg) continue;
      params[name] = {
        v: cfg.v,
        min: cfg.min,
        max: cfg.max,
        phase: cfg.phase || 0,
        anchor: anchorOf(cfg)
      };
    }
    return {
      easing: state.anim.easing,
      loop: state.anim.loop,
      reverse: !!state.anim.reverse,
      params
    };
  }
  function solveAnchor(oldSpec, newSpec, oldAnchor, progress, x) {
    if (!(newSpec.amp > 0)) return progress;
    let s = (x - newSpec.base) / newSpec.amp;
    if (!(s >= 0)) s = 0;
    else if (s > 1) s = 1;
    const t = easeInv(newSpec.ease, s);
    const fOld = frac(oldSpec.rev * (progress - oldAnchor) + oldSpec.phase + oldSpec.p0);
    const fNew = fOld < 0.5 ? t / 2 : 1 - t / 2;
    return frac(progress - newSpec.rev * (fNew - newSpec.phase - newSpec.p0));
  }
  function morphAnchors(state, snap, names = null) {
    if (!snap) return;
    const progress = state.anim.progress;
    const shape = { easing: state.anim.easing, loop: state.anim.loop, reverse: state.anim.reverse };
    const list = names || Object.keys(state.paramCfg || {});
    for (const name of list) {
      const cfg = state.paramCfg?.[name];
      if (!cfg || !cfg.animOn) continue;
      const old = snap.params?.[name];
      if (!old) continue;
      const oldSpec = waveSpec(snap, old);
      const newSpec = waveSpec(shape, cfg);
      const x = waveValue(oldSpec, old.anchor, progress);
      setAnchor(cfg, solveAnchor(oldSpec, newSpec, old.anchor, progress, x));
    }
  }
  function morphAnchor(state, name, snap) {
    morphAnchors(state, snap, [name]);
  }

  // src/lib/latex2math.js
  var LatexError = class extends Error {
    constructor(message, pos = -1, relative = false) {
      super(message);
      this.name = "LatexError";
      this.pos = pos;
      this.relative = relative;
    }
  };
  var SYMBOLS = Object.assign(/* @__PURE__ */ Object.create(null), {
    alpha: "alpha",
    beta: "beta",
    gamma: "gamma",
    delta: "delta",
    epsilon: "epsilon",
    varepsilon: "varepsilon",
    zeta: "zeta",
    eta: "eta",
    theta: "theta",
    vartheta: "vartheta",
    iota: "iota",
    kappa: "kappa",
    lambda: "lambda",
    mu: "mu",
    nu: "nu",
    xi: "xi",
    omicron: "omicron",
    pi: "pi",
    rho: "rho",
    sigma: "sigma",
    tau: "tau",
    upsilon: "upsilon",
    phi: "phi",
    varphi: "varphi",
    chi: "chi",
    psi: "psi",
    omega: "omega",
    Delta: "Delta",
    Theta: "Theta",
    Lambda: "Lambda",
    Xi: "Xi",
    Pi: "Pi",
    Sigma: "Sigma",
    Upsilon: "Upsilon",
    Phi: "Phi",
    Psi: "Psi",
    Omega: "Omega",
    infty: "Infinity",
    inf: "Infinity",
    i: "i",
    hbar: "hbar",
    // ς / Χ（ς 的词形、Chi 的大写）：普通写法通道把它们归一成参数 varsigma / Chi，
    // LaTeX 通道此前却报「未知的命令」——同一个字符两条通道一个出滑块一个报错。
    // （\chi 小写一直是参数 chi；大写 Χ 此前漏了，普通写法的 Χ 却是参数 Chi。）
    varsigma: "varsigma",
    Chi: "Chi",
    // ℓ：TeX 里表示「花体 l」（\ell x）。它只是排版上的 l，不是新符号，
    // 折成参数名 ell（面板上是一根滑块），与手打 l 不同名。
    ell: "ell"
  });
  var GREEK_WORDS = new Set(
    Object.keys(SYMBOLS).filter((k) => !["infty", "inf", "i", "hbar"].includes(k))
  );
  var THETA_IS_T = /* @__PURE__ */ new Set(["polar", "parametric"]);
  var FUNCTIONS = Object.assign(/* @__PURE__ */ Object.create(null), {
    sin: "sin",
    cos: "cos",
    tan: "tan",
    cot: "cot",
    sec: "sec",
    csc: "csc",
    arcsin: "asin",
    arccos: "acos",
    arctan: "atan",
    arccot: "acot",
    arcsec: "asec",
    arccsc: "acsc",
    sinh: "sinh",
    cosh: "cosh",
    tanh: "tanh",
    coth: "coth",
    sech: "sech",
    csch: "csch",
    arsinh: "asinh",
    arcosh: "acosh",
    artanh: "atanh",
    // arc-h 全称：常见拼法，漏掉会报「未知的命令 \arcsinh」——与 arcsin 全称同族
    arcsinh: "asinh",
    arccosh: "acosh",
    arctanh: "atanh",
    asinh: "asinh",
    acosh: "acosh",
    atanh: "atanh",
    exp: "exp",
    max: "max",
    min: "min",
    abs: "abs",
    floor: "floor",
    ceil: "ceil",
    round: "round",
    sign: "sign",
    gcd: "gcd",
    lcm: "lcm",
    // \Gamma(x) 视作 gamma 函数（TeX 惯例）；小写 \gamma 仍是变量（SYMBOLS 先查）
    // 「是否函数」不在这张表里定：\Gamma 只有紧跟括号时才是函数，否则是大写字母 Γ
    // （参数）——与 \Delta / \Omega 及普通通道（Gamma → 参数）一致，见 parseCommand。
    gamma: "gamma",
    Gamma: "gamma",
    factorial: "factorial",
    erf: "erf",
    hypot: "hypot",
    atan2: "atan2",
    cbrt: "cbrt",
    log2: "log2",
    log10: "log10",
    // \nthRoot(x, n)：与其余多参函数（\hypot \min \max \gcd \atan2）同族，
    // 此前只有 \operatorname{nthRoot} 与 \sqrt[n]{} 两条路可写，裸 \nthRoot
    // 落到「未知的命令」——偏偏报错提示里的范例就是 \nthRoot(x, 3)（PARENS_EX），
    // 用户照着提示改还是错。math.js 有 nthRoot，白名单里也有，直接放行即可。
    nthRoot: "nthRoot"
  });
  var NEEDS_PARENS = /* @__PURE__ */ new Set(["hypot", "min", "max", "nthRoot"]);
  var PARENS_EX = { hypot: "\\hypot(3, 4)", min: "\\min(x, 5)", max: "\\max(x, 1)", nthRoot: "\\nthRoot(x, 3)" };
  var FUNC_WORDS = (() => {
    const set = new Set(Object.keys(FUNCTIONS));
    ["ln", "lg", "log"].forEach((w) => set.add(w));
    ["asin", "acos", "atan", "asec", "acsc", "acot", "sqrt"].forEach((w) => set.add(w));
    set.add("pi");
    return [...set].sort((a, b) => b.length - a.length);
  })();
  var CONST_WORDS = Object.assign(/* @__PURE__ */ Object.create(null), { pi: "pi" });
  var PLAIN_FN_NAMES = /* @__PURE__ */ new Set([
    "mod",
    "pow",
    "square",
    "fix",
    "unfix",
    "trunc",
    "acoth",
    "re",
    "im",
    "arg",
    "conj"
  ]);
  function isFunctionWord(w) {
    if (FUNCTIONS[w] !== void 0 || w === "log" || w === "ln" || w === "lg") return true;
    return !!(globalThis.math && typeof globalThis.math[w] === "function");
  }
  var NOT_SUPPORTED = Object.assign(/* @__PURE__ */ Object.create(null), {
    sum: "\\sum（求和）",
    prod: "\\prod（连乘）",
    int: "\\int（积分）",
    iint: "\\iint",
    oint: "\\oint",
    lim: "\\lim（极限）",
    partial: "\\partial（偏导）",
    nabla: "\\nabla",
    in: "\\in",
    notin: "\\notin",
    subset: "\\subset",
    subseteq: "\\subseteq",
    cup: "\\cup",
    cap: "\\cap",
    forall: "\\forall",
    exists: "\\exists",
    sim: "\\sim",
    propto: "\\propto",
    rightarrow: "\\rightarrow",
    to: "\\to",
    get: "\\gets",
    mapsto: "\\mapsto",
    pm: "\\pm（正负号请拆成两个表达式）",
    mp: "\\mp",
    matrix: "矩阵环境",
    end: "环境结束符",
    case: "分段函数",
    cases: "分段函数",
    binom: "\\binom（组合数）",
    choose: "\\choose"
  });
  var ACCENT_CMDS = /* @__PURE__ */ new Set([
    "hat",
    "widehat",
    "tilde",
    "widetilde",
    "bar",
    "overline",
    "underline",
    "vec",
    "dot",
    "ddot",
    "overrightarrow",
    "overleftarrow",
    "overleftrightarrow",
    "overbrace",
    "underbrace",
    "overparen",
    "underparen"
  ]);
  var OVERSET_CMDS = /* @__PURE__ */ new Set(["overset", "underset", "stackrel"]);
  var SKIP_NAMES = /* @__PURE__ */ new Set(["quad", "qquad", "displaystyle", "textstyle", "scriptstyle", "scriptscriptstyle", "nolimits", "limits", "relax"]);
  var INVERSE_OF = Object.assign(/* @__PURE__ */ Object.create(null), {
    sin: "asin",
    cos: "acos",
    tan: "atan",
    sec: "asec",
    csc: "acsc",
    cot: "acot",
    sinh: "asinh",
    cosh: "acosh",
    tanh: "atanh",
    coth: "acoth"
  });
  var OP_TOKENS = /* @__PURE__ */ new Set(["+", "-", "*", "/", "%"]);
  var OPERATOR_CMDS = /^(cdot|times|ast|star|div|slash|mod|bmod|pmod|pm|mp)\b/;
  var SET_LITERAL_MSG = "暂不支持集合/列表写法（如 {1, 2}）——本网页只绘制单个数值表达式";
  function hasTopLevelComma(text) {
    const s = String(text);
    let nest = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "\\") {
        i++;
        if (i < s.length && /[a-zA-Z]/.test(s[i])) {
          while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
          i--;
        }
        continue;
      }
      if (c === "(" || c === "[" || c === "{") nest++;
      else if (c === ")" || c === "]" || c === "}") nest = Math.max(0, nest - 1);
      else if (c === "," && nest === 0) return true;
    }
    return false;
  }
  function topLevelCommaIndex(text) {
    const s = String(text);
    let nest = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "\\") {
        i++;
        if (i < s.length && /[a-zA-Z]/.test(s[i])) {
          while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
          i--;
        }
        continue;
      }
      if (c === "(" || c === "[" || c === "{") nest++;
      else if (c === ")" || c === "]" || c === "}") nest = Math.max(0, nest - 1);
      else if (c === "," && nest === 0) return i;
    }
    return -1;
  }
  function hasTopLevelTernary(text) {
    const s = String(text);
    let nest = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === "\\") {
        i++;
        if (i < s.length && /[a-zA-Z]/.test(s[i])) {
          while (i < s.length && /[a-zA-Z]/.test(s[i])) i++;
          i--;
        }
        continue;
      }
      if (c === "(" || c === "[" || c === "{") nest++;
      else if (c === ")" || c === "]" || c === "}") nest = Math.max(0, nest - 1);
      else if ((c === "?" || c === ":") && nest === 0) return true;
    }
    return false;
  }
  function delimLabel(d) {
    if (d === "") return ".";
    if (d === "{") return "\\{";
    if (d === "}") return "\\}";
    if (d === "(") return "(";
    if (d === ")") return ")";
    if (d === "[") return "[";
    if (d === "]") return "]";
    return d;
  }
  var GROUP_PAIR = { "(": ")", "[": "]", "{": "}" };
  var GROUP_DELIMS = /* @__PURE__ */ new Set(["(", ")", "[", "]", "{", "}"]);
  var OPEN_OF = { rfloor: "lfloor", rceil: "lceil", rvert: "lvert", rVert: "lVert" };
  var Converter = class _Converter {
    constructor(src, opts = {}) {
      this.s = src;
      this.i = 0;
      this.indep = new Set(opts.indep || []);
      this.eqEq = !!opts.eqEq;
      this.kind = opts.kind || "";
      this.nested = !!opts.nested;
    }
    // 子组转换器：必须继承独立变量集合，否则 \sin ax 进入 {…}/(…)/^{…} 后
    // 「谁是系数、谁是自变量」的判断失效，会静默算成 sin(a)·x
    child(src, extra) {
      return new _Converter(src, { indep: [...this.indep], kind: this.kind, nested: true, ...extra });
    }
    // θ / ϑ 的最终名字：极坐标、参数方程下折成自变量 t，其余场合自成一个参数
    thetaName(variant) {
      return THETA_IS_T.has(this.kind) ? "t" : variant;
    }
    error(msg, pos = this.i) {
      throw new LatexError(msg, Math.max(0, Math.min(pos, this.s.length)), !!this.nested);
    }
    peek(k = 0) {
      return this.s[this.i + k];
    }
    eof() {
      return this.i >= this.s.length;
    }
    // \mod / \bmod / \pmod 是二元运算符：右边必须有操作数。
    // 缺了右操作数时不能让它落到 math.js 的「百分号」后缀上——
    // 「x \bmod」会被读成 x% = x/100，画出一条与用户所写完全不同的曲线（静默错值）。
    // （\% 不在此列：TeX 里 \% 是百分号，「50\%」= 0.5 是正当用法。）
    requireModOperand(cmd, pos) {
      const save = this.i;
      this.skipWs();
      const c = this.peek();
      const hasOperand = c !== void 0 && c !== "}" && c !== ")" && c !== "]";
      this.i = save;
      if (!hasOperand) this.error(`取模运算 ${cmd} 缺少右操作数（如 x ${cmd} 3）`, pos);
    }
    // ---------- 主入口 ----------
    parseExprRaw() {
      const toks = [];
      let lastPower = null;
      for (; ; ) {
        this.skipWs();
        if (this.eof()) break;
        const c = this.peek();
        const prevPower = lastPower;
        lastPower = null;
        if (c === "}") this.error("多余的右大括号 }");
        if (c === ")") this.error("多余的右括号 )");
        if (OP_TOKENS.has(c)) {
          this.i++;
          toks.push(c);
          continue;
        }
        if (c === "^") {
          this.i++;
          const base = this.popAtom(toks);
          const exp = this.parsePowerTarget();
          toks.push(powerOn(base, exp));
          lastPower = { base, exp };
          continue;
        }
        if (c === "_") {
          this.i++;
          const base = this.popAtom(toks);
          if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(base)) {
            if (prevPower && /^[A-Za-z][A-Za-z0-9_]*$/.test(prevPower.base)) {
              const sub2 = this.parseSubscript();
              toks.push(powerOn(`${prevPower.base}_${sub2}`, prevPower.exp));
              continue;
            }
            this.error(`下标 _ 只能接在变量名后，不能接在 “${base}” 后`);
          }
          const sub = this.parseSubscript();
          toks.push(`${base}_${sub}`);
          continue;
        }
        if (c === "!") {
          if (this.peek(1) === "=") {
            this.i += 2;
            toks.push("!=");
            continue;
          }
          this.i++;
          const base = this.popAtom(toks);
          toks.push(`(${base})!`);
          continue;
        }
        if (c === "<" || c === ">") {
          let op = c;
          this.i++;
          if (this.peek() === "=") {
            op += "=";
            this.i++;
          }
          toks.push(op);
          continue;
        }
        if (c === ",") {
          this.i++;
          toks.push(",");
          continue;
        }
        if (c === "=") {
          if (this.peek(1) === "=") {
            this.i += 2;
            toks.push("==");
            continue;
          }
          if (this.eqEq) {
            this.i++;
            toks.push("==");
            continue;
          }
          this.error("等号只能出现在开头（如 y= …）。若要画圆 / 椭圆等隐式曲线，请切换到“参数方程”模式");
        }
        const degLen = this.degCmdLen(this.i);
        if (degLen) {
          this.i += degLen;
          const prev = toks[toks.length - 1];
          if (prev === void 0 || OP_TOKENS.has(prev)) this.error("\\deg 前面要有数字（如 30\\deg）");
          const base = this.popAtom(toks);
          toks.push(`((${base}) * pi / 180)`);
          continue;
        }
        let atom = this.parseAtom();
        if (!this._symAtom && atom !== "and" && atom !== "or" && atom !== "not" && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(atom) && atom.length > 1 && isFunctionWord(atom)) {
          const fn = FUNCTIONS[atom] || atom;
          const save = this.i;
          this.skipWs();
          if (this.peek() === "(") {
            const inner = this.readBalanced("(", ")");
            atom = `${fn}(${this.child(inner).parseExprRaw()})`;
          } else if (this._opFn) {
            const hasGroup = this.peek() === "\\" && this.s.startsWith("\\left", this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || "");
            if (NEEDS_PARENS.has(fn) && !hasGroup) {
              this.error(`「${fn}」请用括号写全参数（裸写会把后随内容乘上去），如 ${PARENS_EX[fn]}`);
            }
            this.i = save;
            atom = `${fn}(${this.parseTrailingArg()})`;
          } else this.i = save;
        }
        toks.push(atom);
      }
      if (!toks.length) this.error("表达式为空");
      return joinTokens(toks);
    }
    popAtom(toks) {
      const prev = toks.pop();
      if (prev === void 0 || OP_TOKENS.has(prev)) this.error("幂运算 ^ / 阶乘 ! 缺少底数");
      return prev;
    }
    // ---------- 原子 ----------
    parseAtom() {
      this.skipWs();
      this._symAtom = false;
      this._opFn = false;
      const c = this.peek();
      if (c === void 0) this.error("表达式意外结束");
      if (c === "(") {
        const inner = this.readBalanced("(", ")");
        return `(${this.child(inner).parseExprRaw()})`;
      }
      if (c === "{") {
        const gStart = this.i;
        const inner = this.readBalanced("{", "}");
        if (hasTopLevelComma(inner)) this.error(SET_LITERAL_MSG, gStart);
        return `(${this.child(inner).parseExprRaw()})`;
      }
      if (/[0-9.]/.test(c)) {
        const n = this.scanNumber();
        if (!/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(n)) this.error(`数字格式错误 “${n}”`);
        return n;
      }
      if (/[a-zA-Z]/.test(c)) {
        const w = this.matchFuncWord();
        if (w) return this.handleFuncWord(w);
        const call = this.matchPlainFnCall();
        if (call) return call;
        let j2 = this.i, word = "";
        while (j2 < this.s.length && /[a-zA-Z]/.test(this.s[j2])) {
          word += this.s[j2];
          j2++;
        }
        if (word.length > 1 && (GREEK_WORDS.has(word) || /[ei]/.test(word))) {
          this.i = j2;
          this._symAtom = true;
          if (word === "theta") return this.thetaName("theta");
          if (word === "vartheta") return this.thetaName("vartheta");
          return word;
        }
        this.i++;
        return c;
      }
      if (c === "|") return this.parseBarAbs();
      if (c === "\\") return this.parseCommand();
      this.error(`无法识别的字符 “${c}”`);
    }
    // 平衡读取 (…) / {…}，返回不含外层定界符的内容
    readBalanced(open, close) {
      const start = this.i;
      if (this.peek() !== open) this.error(`缺少 ${open}`);
      this.i++;
      let depth = 1;
      let out = "";
      while (!this.eof()) {
        const c = this.peek();
        if (c === "\\" && (this.peek(1) === close || this.peek(1) === open)) {
          out += this.s[this.i + 1];
          this.i += 2;
          continue;
        }
        if (c === open) depth++;
        else if (c === close) {
          depth--;
          if (!depth) {
            this.i++;
            return out;
          }
        }
        out += c;
        this.i++;
      }
      this.error(`缺少配对的 ${close}`, start);
    }
    // |expr| → abs(expr)
    parseBarAbs() {
      const start = this.i;
      this.i++;
      let depth = 0;
      let j2 = this.i;
      while (j2 < this.s.length) {
        const c = this.s[j2];
        if (c === "{" || c === "(" || c === "[") depth++;
        else if (c === "}" || c === ")" || c === "]") depth--;
        else if (c === "\\" && /\s/.test(this.s[j2 + 1] || "x")) {
          j2 += 2;
          continue;
        } else if (c === "|" && depth === 0) {
          const inner = this.s.slice(this.i, j2);
          this.i = j2 + 1;
          return `abs(${this.child(inner).parseExprRaw()})`;
        }
        j2++;
      }
      this.error("缺少配对的竖线 |", start);
    }
    // ---------- 裸函数名/常量 ----------
    matchFuncWord() {
      for (const w of FUNC_WORDS) {
        if (this.s.startsWith(w, this.i)) {
          const after = this.s[this.i + w.length];
          if (after && /[a-zA-Z]/.test(after)) continue;
          if (after === "_" && w !== "log" && w !== "ln" && w !== "lg") continue;
          this.i += w.length;
          return w;
        }
      }
      return null;
    }
    // 裸写的函数名 + 紧跟的括号：square(x) / mod(x, 3) / pow(x, 2) …
    // 不认它就会退化成「字母并置乘积」（square → s·q·u·a·r·e），
    // 语义整个变样还凭空多出几根幽灵滑块。
    matchPlainFnCall() {
      const save = this.i;
      let w = "";
      while (!this.eof() && /[a-zA-Z]/.test(this.peek())) w += this.s[this.i++];
      if (!w || !PLAIN_FN_NAMES.has(w)) {
        this.i = save;
        return null;
      }
      this.skipWs();
      if (this.peek() === "(") {
        const inner = this.readBalanced("(", ")");
        return `${w}(${this.child(inner).parseExprRaw()})`;
      }
      if (this.peek() === "\\" && this.s.startsWith("\\left", this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || "")) {
        const s2 = this.i;
        this.i += 5;
        const ld = this.parseDelimChar();
        if (ld === "(") {
          const content = this.readUntilRight(ld);
          return `${w}(${this.child(content.text).parseExprRaw()})`;
        }
        this.i = s2;
      }
      this.i = save;
      return null;
    }
    handleFuncWord(w) {
      if (CONST_WORDS[w]) return CONST_WORDS[w];
      if (w === "Gamma") {
        if (this.nextIsParenArg()) return this.parseFuncArg("gamma");
        this._symAtom = true;
        return "Gamma";
      }
      if (w === "ln") {
        if (this.peek() === "_") {
          this.i++;
          const base = this.parseLogBase();
          const arg = this.parseTrailingArg();
          return `log(${arg}, (${base}))`;
        }
        return this.parseFuncArg("log");
      }
      if (w === "lg") {
        if (this.peek() === "_") {
          this.i++;
          const base = this.parseLogBase();
          const arg = this.parseTrailingArg();
          return `log(${arg}, (${base}))`;
        }
        return this.parseFuncArg("log10");
      }
      if (w === "log") {
        const c = this.peek();
        if (c !== void 0 && /[0-9]/.test(c)) {
          const n = this.scanNumber();
          const arg = this.parseTrailingArg();
          return `log(${arg}, (${n}))`;
        }
        return this.parseLog();
      }
      if (w === "sqrt") return `sqrt(${this.parseRadicalArg()})`;
      const js = FUNCTIONS[w] || w;
      return this.parseFuncArg(js);
    }
    // ---------- 排版/空白 ----------
    // 数字字面量（含科学计数法）的最长扫描：1 / 1.5 / .5 / 1e-3 / 1.5E+2。
    // 只扫 [0-9.] 会把指数部分拆成「系数 × 名字 e」：1e-3 → 1·e−3（静默差几百倍），
    // 同一含义换个通道就换一个值还不报错。普通通道（src/lib/expr.js 的 scanNumber）
    // 早就按 math.js 原生语义实现了科学计数法，这里必须同语义。
    // 边界：e/E 后必须紧跟带符号整数且整体能 parseFloat 成有限数，否则按原样
    // 只取数字部分（1ex 的 e 是名字 x 的邻居）。
    scanNumber() {
      let j2 = this.i;
      while (j2 < this.s.length && /[0-9.]/.test(this.s[j2])) j2++;
      let text = this.s.slice(this.i, j2);
      const m = /^[0-9]*\.?[0-9]*[eE][+-]?[0-9]+/.exec(this.s.slice(this.i));
      if (m && Number.isFinite(parseFloat(m[0]))) {
        text = m[0];
        j2 = this.i + m[0].length;
      }
      this.i = j2;
      return text;
    }
    skipWs() {
      for (; ; ) {
        while (!this.eof() && /\s/.test(this.s[this.i])) this.i++;
        if (this.peek() === "\\" && /[,;:! ]/.test(this.peek(1) || "")) {
          this.i += 2;
          continue;
        }
        return;
      }
    }
    readCmdName() {
      let name = "";
      while (!this.eof() && /[a-zA-Z]/.test(this.peek())) name += this.s[this.i++];
      return name;
    }
    // ---------- 命令 ----------
    parseCommand() {
      const backPos = this.i;
      this.i++;
      if (this.eof()) this.error("反斜杠后缺少命令");
      const c = this.peek();
      if (!/[a-zA-Z]/.test(c)) {
        this.i++;
        if (c === "{") {
          const start = this.i;
          while (!this.eof()) {
            if (this.s[this.i] === "\\" && this.s[this.i + 1] === "}") {
              const text = this.s.slice(start, this.i);
              this.i += 2;
              if (hasTopLevelComma(text)) this.error(SET_LITERAL_MSG, start - 1);
              return `(${this.child(text).parseExprRaw()})`;
            }
            this.i++;
          }
          this.error("缺少与 \\{ 配对的 \\}", start);
        }
        if (c === "}") return ")";
        if (c === "|") return this.parseVertAbs("esc", "\\| 缺少配对的 \\|");
        if (c === "%") return "%";
        if (c === "$" || c === "&" || c === "_") return c;
        this.error(`不支持的转义字符 \\${c}`);
      }
      let name = this.readCmdName();
      if (/[0-9]/.test(this.peek() || "")) {
        const m = /^([0-9]+)/.exec(this.s.slice(this.i));
        if (m && FUNCTIONS[name + m[1]]) {
          this.i += m[0].length;
          name = name + m[1];
        }
      }
      if (SKIP_NAMES.has(name)) return "";
      if (name === "mod" || name === "bmod" || name === "pmod") {
        const save = this.i;
        this.skipWs();
        if (this.peek() === "(") {
          const inner = this.readBalanced("(", ")");
          return `mod(${this.child(inner).parseExprRaw()})`;
        }
        this.i = save;
        this.requireModOperand(`\\${name}`, backPos);
        return "%";
      }
      if (name === "lbrace") {
        const start = this.i;
        let depth = 0;
        while (!this.eof()) {
          if (this.s[this.i] === "\\") {
            const save = this.i;
            this.i++;
            const n2 = this.readCmdName();
            if (n2 === "lbrace") depth++;
            else if (n2 === "rbrace" && depth === 0) {
              const text = this.s.slice(start, save);
              if (hasTopLevelComma(text)) this.error(SET_LITERAL_MSG, backPos);
              return `(${this.child(text).parseExprRaw()})`;
            } else if (n2 === "rbrace") depth--;
          } else this.i++;
        }
        this.error("缺少与 \\lbrace 配对的 \\rbrace", start);
      }
      if (name === "left") return this.parseLeft();
      if (name === "right") this.error("\\right 前缺少 \\left", backPos);
      if (/^(bigg?|Bigg?)l?r?m?$/.test(name)) return this.parseBigDelim();
      if (name === "frac" || name === "dfrac" || name === "tfrac" || name === "cfrac" || name === "nicefrac") {
        const a = this.parseGroupArg(true);
        const b = this.parseGroupArg(true);
        return `((${a})/(${b}))`;
      }
      if (name === "sqrt") {
        const opt = this.readOptionalBracket();
        const arg = this.parseGroupArg();
        if (opt != null) return `nthRoot(${arg}, (${this.child(opt).parseExprRaw()}))`;
        return `sqrt(${arg})`;
      }
      if (name === "text" || name === "mathrm" || name === "mathbf" || name === "mathbb" || name === "mathcal" || name === "mathit" || name === "textrm" || name === "textbf" || name === "emph") {
        const raw = this.readBracedRaw();
        if (raw == null) this.error(`\\${name} 缺少 {…}`);
        if (name === "mathit" || name === "mathrm") {
          const t = raw.trim().replace(/\\_/g, "_");
          if (!/^[\p{L}][\p{L}\p{N}_]*$/u.test(t)) {
            this.error(`\\${name}{${raw.trim()}} 仅支持单个标识符；文本请改用变量名或 \\operatorname{…}`, backPos);
          }
          return t;
        }
        this.error(`暂不支持 \\${name}（文本）——请用变量名，或用 \\operatorname{…} 表示函数`, backPos);
      }
      if (name === "operatorname") {
        const raw = this.readBracedRaw();
        if (raw == null) this.error("\\operatorname 缺少 {…}");
        const t = raw.trim();
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(t)) this.error(`\\operatorname{${t}} 仅支持字母数字函数名`);
        if (!isFunctionWord(t)) this.error(`\\operatorname{${t}}：不认识这个函数（sech、lcm、arsinh 等名单内的可用）`, backPos);
        this._opFn = true;
        return t === "ln" ? "log" : t === "lg" ? "log10" : t;
      }
      if (name === "lfloor") {
        const inner = this.parseUntilClose("rfloor", "\\lfloor 缺少 \\rfloor");
        return `floor(${inner})`;
      }
      if (name === "lceil") {
        const inner = this.parseUntilClose("rceil", "\\lceil 缺少 \\rceil");
        return `ceil(${inner})`;
      }
      if (name === "lvert") return this.parseVertAbs("lvert", "\\lvert 缺少配对的 \\rvert");
      if (name === "rvert") this.error("\\rvert 前缺少配对的 \\lvert", backPos);
      if (name === "lVert") return this.parseVertAbs("lVert", "\\lVert 缺少配对的 \\rVert");
      if (name === "rVert") this.error("\\rVert 前缺少配对的 \\lVert", backPos);
      if (name === "Vert") return this.parseVertAbs("Vert", "\\Vert 缺少配对的 \\Vert");
      if (name === "vert") return this.parseVertAbs("vert", "\\vert 缺少配对的 \\vert");
      if (name === "abs") {
        const arg = this.parseGroupArg();
        return `abs(${arg})`;
      }
      if (name === "leq" || name === "le" || name === "leqslant") return "<=";
      if (name === "geq" || name === "ge" || name === "geqslant") return ">=";
      if (name === "neq" || name === "ne") return "!=";
      if (name === "approx" || name === "simeq" || name === "approxeq" || name === "cong" || name === "equiv") return "==";
      if (ACCENT_CMDS.has(name)) return this.parseAccentArg(name, backPos);
      if (OVERSET_CMDS.has(name)) return this.parseOverset(name, backPos);
      if (name === "deg" || name === "degree") {
        this.skipWs();
        let arg;
        if (this.peek() === "(") {
          const inner = this.readBalanced("(", ")");
          arg = this.child(inner).parseExprRaw();
        } else {
          arg = this.parseTrailingArg();
        }
        return `(((${arg})) * pi / 180)`;
      }
      if (name === "land") return "and";
      if (name === "lor") return "or";
      if (name === "neg") return "not";
      if (name === "begin") {
        this.skipWs();
        if (this.peek() !== "{") this.error("\\begin 后需紧跟 {环境名}", backPos);
        const env = this.readBalanced("{", "}").trim();
        if (env !== "cases") this.error(`暂不支持 ${env || "?"} 环境——本网页仅绘制可求值的表达式`, backPos);
        return this.parseCases();
      }
      if (NOT_SUPPORTED[name]) this.error(`暂不支持 ${NOT_SUPPORTED[name]}——本网页仅绘制可求值的表达式`, backPos);
      if (name === "Gamma") {
        if (this.nextIsParenArg()) return this.parseFuncArg("gamma");
        this._symAtom = true;
        return "Gamma";
      }
      if (SYMBOLS[name]) {
        this._symAtom = true;
        if (name === "theta") return this.thetaName("theta");
        if (name === "vartheta") return this.thetaName("vartheta");
        return SYMBOLS[name];
      }
      if (name === "cdot" || name === "times" || name === "ast" || name === "star") return "*";
      if (name === "div" || name === "slash") return "/";
      if (name === "ln") {
        if (this.peek() === "_") {
          this.i++;
          const base = this.parseLogBase();
          const arg = this.parseTrailingArg();
          return `log(${arg}, (${base}))`;
        }
        return this.parseFuncArg("log");
      }
      if (name === "lg") {
        if (this.peek() === "_") {
          this.i++;
          const base = this.parseLogBase();
          const arg = this.parseTrailingArg();
          return `log(${arg}, (${base}))`;
        }
        return this.parseFuncArg("log10");
      }
      if (name === "log") return this.parseLog();
      if (FUNCTIONS[name]) return this.parseFuncArg(FUNCTIONS[name]);
      if (/^[a-z][a-z0-9]*$/.test(name) && globalThis.math && globalThis.math[name]) return this.parseFuncArg(name);
      this.error(`未知的命令 \\${name}`, backPos);
    }
    // \bigl( … \bigr)、\big( … \big) 等尺寸定界符：语义上与 (…) 分组相同
    parseBigDelim() {
      this.skipWs();
      const ld0 = this.parseDelimChar();
      const ld = ld0 === "{" ? "(" : ld0 === "}" ? ")" : ld0;
      const start = this.i;
      let depth = 0;
      const isBig = (n) => /^(big|Big|bigg|Bigg)(l|r|m)?$/.test(n);
      while (this.i < this.s.length) {
        if (this.s[this.i] === "\\") {
          const save = this.i;
          this.i++;
          const n = this.readCmdName();
          if (n === "left" || isBig(n) && /l$/.test(n)) depth++;
          else if (n === "right") {
            if (depth > 0) depth--;
          } else if (isBig(n)) {
            if (depth > 0) {
              depth--;
              continue;
            }
            const text = this.s.slice(start, save);
            this.skipWs();
            const rd0 = this.parseDelimChar();
            const rd = rd0 === "{" ? "(" : rd0 === "}" ? ")" : rd0;
            if (ld0 === "{" && hasTopLevelComma(text)) this.error(SET_LITERAL_MSG, save);
            if (ld === "|" && rd === "|") return `abs(${this.child(text).parseExprRaw()})`;
            if (ld === "⌊" && rd === "⌋") return `floor(${this.child(text).parseExprRaw()})`;
            if (ld === "⌈" && rd === "⌉") return `ceil(${this.child(text).parseExprRaw()})`;
            if (ld !== "" && "⌊⌋⌈⌉".includes(ld) || rd !== "" && "⌊⌋⌈⌉".includes(rd)) {
              this.error("取整定界符必须成对（\\lfloor 配 \\rfloor、\\lceil 配 \\rceil）", save);
            }
            if (ld === "" && rd === "|" || ld === "|" && rd === "") {
              return `abs(${this.child(text).parseExprRaw()})`;
            }
            if (ld === "|" !== (rd === "|")) {
              this.error(`定界符不成对：\\bigl${delimLabel(ld)} 与 \\bigr${delimLabel(rd)} 不匹配`, save);
            }
            if (GROUP_DELIMS.has(ld0) && GROUP_DELIMS.has(rd0) && GROUP_PAIR[ld0] !== rd0) {
              this.error(`定界符不成对：\\bigl${delimLabel(ld0)} 与 \\bigr${delimLabel(rd0)} 不匹配（括号配括号、方括号配方括号、花括号配花括号）`, save);
            }
            return `(${this.child(text).parseExprRaw()})`;
          }
        } else this.i++;
      }
      this.error("\\big 系列缺少配对的闭合定界符（如 \\bigr）", start);
    }
    // \begin{cases} v₁ & \text{若 } c₁ \\ v₂ & \text{否则} \end{cases} → 嵌套三元（右结合）。
    // ast2latex 对条件式的预览正是这个形态，接受回灌才闭合「预览文本可粘回输入框」原则；
    // 「若/如果/if/when」「否则/不然/else/otherwise」之外的条件形态明确报错，不静默错图。
    parseCases() {
      const start = this.i;
      let endIdx = -1;
      {
        let env = 1;
        for (let k = start; k < this.s.length; k++) {
          if (this.s[k] !== "\\") continue;
          if (this.s.startsWith("\\end", k) && !/[a-zA-Z]/.test(this.s[k + 4] || "")) {
            env--;
            if (env === 0) {
              endIdx = k;
              break;
            }
            k += 3;
            continue;
          }
          const m = /^[a-zA-Z]*/.exec(this.s.slice(k + 1));
          if (m[0] === "begin") env++;
          if (m) k += m[0].length;
        }
      }
      if (endIdx < 0) this.error("cases 环境缺少 \\end{cases}", start);
      this.i = endIdx + 4;
      this.skipWs();
      if (this.peek() === "{") {
        const endName = this.readBalanced("{", "}").trim();
        if (endName && endName !== "cases") this.error(`cases 环境的闭合应为 \\end{cases}，实际是 \\end{${endName}}`, start);
      }
      const body = this.s.slice(start, endIdx);
      const cuts = [];
      {
        let d = 0;
        let ed = 0;
        for (let k = 0; k < body.length; k++) {
          const ch2 = body[k];
          if (ch2 === "\\") {
            if (body[k + 1] === "\\") {
              if (d === 0 && ed === 0) cuts.push(k);
              k++;
              continue;
            }
            const m = /^[a-zA-Z]*/.exec(body.slice(k + 1));
            if (m[0] === "begin") ed++;
            else if (m[0] === "end" && ed > 0) ed--;
            if (m) k += m[0].length;
            continue;
          }
          if (ch2 === "{") d++;
          else if (ch2 === "}") d--;
        }
      }
      const bounds = [0, ...cuts, body.length];
      const rows = [];
      for (let r = 0; r < bounds.length - 1; r++) {
        const seg = body.slice(bounds[r] + (r > 0 ? 2 : 0), bounds[r + 1]);
        if (!seg.trim()) continue;
        let d = 0, amp = -1, ed = 0;
        for (let k = 0; k < seg.length; k++) {
          const ch2 = seg[k];
          if (ch2 === "\\") {
            const m = /^[a-zA-Z]*/.exec(seg.slice(k + 1));
            if (m[0] === "begin") ed++;
            else if (m[0] === "end" && ed > 0) ed--;
            if (m) k += m[0].length;
            continue;
          }
          if (ch2 === "{") d++;
          else if (ch2 === "}") d--;
          else if (ch2 === "&" && d === 0 && ed === 0) {
            amp = k;
            break;
          }
        }
        if (amp < 0) {
          if (r === bounds.length - 2) {
            rows.push([seg, ""]);
            continue;
          }
          this.error("cases 每行需写作「值 & 条件」", start);
        }
        rows.push([seg.slice(0, amp), seg.slice(amp + 1)]);
      }
      if (!rows.length) this.error("cases 环境为空", start);
      const MARK = /^\s*\\text\s*\{\s*([^}]*)\s*\}/;
      const arms = [];
      for (let r = 0; r < rows.length; r++) {
        const [vs, cs] = rows[r];
        const last2 = r === rows.length - 1;
        const m = MARK.exec(cs);
        let kind = null, condText = "";
        if (m) {
          const t0 = m[1].trim();
          if (/^(若|如果|当|if|when)/i.test(t0)) {
            kind = "if";
            condText = cs.slice(m[0].length);
          } else if (/^(否则|不然|else|otherwise)/i.test(t0)) {
            kind = "else";
            if (cs.slice(m[0].length).trim()) this.error("cases「否则」之后不应再有内容", start);
          } else this.error(`cases 条件仅支持「若/if …」或「否则/otherwise」，实际 “${t0}”`, start);
        } else if (cs.trim()) {
          kind = "if";
          condText = cs;
        } else if (last2) kind = "else";
        else this.error("cases 行缺少条件（& 后为空）", start);
        if (kind === "else" && !last2) this.error("cases 的「否则」只能位于最后一行", start);
        arms.push({ val: this.child(vs).parseExprRaw(), cond: kind === "if" ? this.child(condText, { eqEq: true }).parseExprRaw() : null });
      }
      if (arms.length === 1 && arms[0].cond) this.error("cases 只有一行时「若 …」条件无意义：请补一行「否则」支，或直接写三元式", start);
      if (arms[arms.length - 1].cond !== null) this.error("cases 最后一行不能带「若」条件——它被当作其余情况的默认值：请去掉它的条件，或补一行「否则」", start);
      const paren = (t) => hasTopLevelTernary(t) ? `(${t})` : t;
      let out = arms[arms.length - 1].val;
      for (let r = arms.length - 2; r >= 0; r--) {
        out = `${paren(arms[r].cond)} ? ${paren(arms[r].val)} : ${paren(out)}`;
      }
      return `(${out})`;
    }
    parseDelimChar() {
      if (this.peek() === "\\") {
        const save = this.i;
        this.i++;
        const esc = this.peek();
        if (esc === "{") {
          this.i++;
          return "{";
        }
        if (esc === "}") {
          this.i++;
          return "}";
        }
        if (esc === "|") {
          this.i++;
          return "|";
        }
        if (esc === ".") {
          this.i++;
          return "";
        }
        const n = this.readCmdName();
        if (n === "lbrace") return "{";
        if (n === "rbrace") return "}";
        if (n === "langle") return "(";
        if (n === "rangle") return ")";
        if (n === "vert" || n === "mid") return "|";
        if (n === "lfloor") return "⌊";
        if (n === "rfloor") return "⌋";
        if (n === "lceil") return "⌈";
        if (n === "rceil") return "⌉";
        this.i = save;
        this.error(`定界符 \\${n || esc} 暂不支持`);
      }
      const c = this.peek();
      if (c === void 0 || !"()[]|.{}".includes(c)) this.error(`定界符位置应为 ( ) [ ] | . \\{ \\} 之一，实际是 “${c ?? "结尾"}”`);
      this.i++;
      if (c === ".") return "";
      if (c === "{") return "{";
      if (c === "}") return "}";
      return c;
    }
    // \left X ... \right Y
    parseLeft() {
      this.skipWs();
      const ld = this.parseDelimChar();
      const content = this.readUntilRight(ld);
      if (ld === "|" && content.delim === "|") {
        return `abs(${this.child(content.text).parseExprRaw()})`;
      }
      if (ld === "⌊" && content.delim === "⌋") {
        return `floor(${this.child(content.text).parseExprRaw()})`;
      }
      if (ld === "⌈" && content.delim === "⌉") {
        return `ceil(${this.child(content.text).parseExprRaw()})`;
      }
      if (ld !== "" && "⌊⌋⌈⌉".includes(ld) || content.delim !== "" && "⌊⌋⌈⌉".includes(content.delim)) {
        this.error("取整定界符必须成对（\\left\\lfloor 须配 \\right\\rfloor、\\left\\lceil 须配 \\right\\rceil）");
      }
      if (ld === "" && content.delim === "|" || ld === "|" && content.delim === "") {
        return `abs(${this.child(content.text).parseExprRaw()})`;
      }
      if (ld === "|" !== (content.delim === "|")) {
        this.error(`定界符不成对：\\left${delimLabel(ld)} 与 \\right${delimLabel(content.delim)} 不匹配（分组用 ( )、[ ]、{ }，绝对值用 | |）`);
      }
      if (ld === "{" || content.delim === "}") {
        if (ld !== "{" || content.delim !== "}") {
          this.error(`定界符不成对：\\left${delimLabel(ld)} 与 \\right${delimLabel(content.delim)} 不匹配（花括号必须成对：\\left\\{ … \\right\\}）`);
        }
        if (hasTopLevelComma(content.text)) this.error(SET_LITERAL_MSG);
      }
      if (GROUP_DELIMS.has(ld) && GROUP_DELIMS.has(content.delim) && GROUP_PAIR[ld] !== content.delim) {
        this.error(`定界符不成对：\\left${delimLabel(ld)} 与 \\right${delimLabel(content.delim)} 不匹配（括号配括号、方括号配方括号、花括号配花括号）`);
      }
      if (hasTopLevelComma(content.text)) this.error(SET_LITERAL_MSG);
      return `(${this.child(content.text).parseExprRaw()})`;
    }
    readUntilRight() {
      let depth = 0;
      const start = this.i;
      while (this.i < this.s.length) {
        if (this.s[this.i] === "\\") {
          const save = this.i;
          this.i++;
          const name = this.readCmdName();
          if (name === "left") depth++;
          else if (name === "right") {
            if (depth === 0) {
              const text = this.s.slice(start, save);
              this.skipWs();
              const rd = this.parseDelimChar();
              return { text, delim: rd };
            }
            depth--;
          }
        } else this.i++;
      }
      this.error("\\left 缺少配对的 \\right", start);
    }
    // 在原始串上找 \name 并返回其间内容（供 \lfloor … \rfloor）。
    // 深度计三样：\left/\right（分组嵌套）、同名开命令（\lfloor \lfloor x \rfloor
    // \rfloor 的内层不吃掉外层的闭合——先行的 \rfloor 让外层提前收摊，剩下的
    // \rfloor 成孤儿，报出「缺少 \rfloor」这种两个都在的自相矛盾）。
    parseUntilClose(cmdName, errMsg) {
      const start = this.i;
      let depth = 0;
      const open = OPEN_OF[cmdName];
      while (this.i < this.s.length) {
        if (this.s[this.i] === "\\") {
          const save = this.i;
          this.i++;
          const name = this.readCmdName();
          if (name === "left") depth++;
          else if (name === "right") depth = Math.max(0, depth - 1);
          else if (open && name === open) depth++;
          else if (name === cmdName) {
            if (depth > 0) depth--;
            else {
              const content = this.s.slice(start, save);
              return this.child(content).parseExprRaw();
            }
          }
        } else this.i++;
      }
      this.error(errMsg, start);
    }
    // |x| 的各种 TeX 写法：\|x\|、\vert x \vert、\lvert x \rvert、\lVert x \rVert。
    // 竖线必须成对：不配对时早先落进 math.js 变成「| * x * |」，报「缺少数值」，
    // 用户看不出是自己的竖线少了一个。
    // \lvert/\lVert 的同名嵌套要计深（\lvert \lvert x\rvert \rvert 的内层
    // \rvert 不能提前收掉外层）；\vert 与 \| 首吃（token 二义，见 parseBarAbs）。
    parseVertAbs(mode, errMsg) {
      const start = this.i;
      const CLOSE = { lvert: "rvert", lVert: "rVert", vert: "vert", Vert: "Vert" };
      const closes = CLOSE[mode] || null;
      const open = closes && OPEN_OF[closes];
      let depth = 0;
      while (this.i < this.s.length) {
        const c = this.s[this.i];
        if (c === "\\") {
          const save = this.i;
          this.i++;
          if (closes === null) {
            if (this.s[this.i] === "|") {
              this.i++;
              const inner = this.s.slice(start, save);
              return `abs(${this.child(inner).parseExprRaw()})`;
            }
            this.readCmdName();
            continue;
          }
          const name = this.readCmdName();
          if (open && name === open) depth++;
          else if (name === closes) {
            if (open && depth > 0) {
              depth--;
              continue;
            }
            const inner = this.s.slice(start, save);
            return `abs(${this.child(inner).parseExprRaw()})`;
          }
          continue;
        }
        this.i++;
      }
      this.error(errMsg, start);
    }
    // \sin 等：支持 \sin^2 x、\sin(x+1)、\sin x、\sin 2x；\sin^{-1} 视为反正弦
    parseFuncArg(jsName) {
      let power = null;
      const save = this.i;
      this.skipWs();
      if (this.peek() === "^") {
        this.i++;
        power = this.parsePowerTarget();
        for (; ; ) {
          const s2 = this.i;
          this.skipWs();
          if (this.peek() !== "^") {
            this.i = s2;
            break;
          }
          this.i++;
          power = nestPow(power, this.parsePowerTarget());
        }
      } else this.i = save;
      if (power != null) {
        const p2 = power.replace(/[()\s]/g, "");
        if (p2 === "-1" && INVERSE_OF[jsName]) {
          jsName = INVERSE_OF[jsName];
          power = null;
        }
      }
      if (NEEDS_PARENS.has(jsName)) {
        const s0 = this.i;
        this.skipWs();
        const nx = this.peek();
        this.i = s0;
        if (nx !== "(" && nx !== "\\") this.error(`「${jsName}」请用括号写全参数（裸写会把后随内容乘上去），如 ${PARENS_EX[jsName]}`);
      }
      const arg = this.parseTrailingArg();
      const deg = this.tryConsumeDegSuffix();
      let call = `${jsName}(${deg ? `(((${arg}) * pi / 180))` : arg})`;
      if (power != null) call = `(${call})^(${power})`;
      return call;
    }
    // 「度」后缀命令的长度（\deg = 4，\degree = 6）：位置不在就返回 0。
    // \degree 是 \deg 的别名（用户常写）；函数形态（\deg(30)、\degree(30)）返回 0，
    // 交给 parseCommand 展开。
    degCmdLen(at2) {
      if (this.s.startsWith("\\deg", at2) && !/[a-zA-Z]/.test(this.s[at2 + 4] || "") && this.s[at2 + 4] !== "(") return 4;
      if (this.s.startsWith("\\degree", at2) && !/[a-zA-Z]/.test(this.s[at2 + 7] || "") && this.s[at2 + 7] !== "(") return 7;
      return 0;
    }
    // 吃掉紧跟在当前位置的「度」后缀（\deg / \degree / °），成功返回 true。
    // 不动位置返回 false。位置不对就返回 false，交给上层的报错文案。
    tryConsumeDegSuffix() {
      const save = this.i;
      this.skipWs();
      const dl = this.degCmdLen(this.i);
      if (dl) {
        this.i += dl;
        return true;
      }
      if (this.peek() === "°") {
        this.i += 1;
        return true;
      }
      this.i = save;
      return false;
    }
    // 当前位置之后是否是「带括号的实参」：( 或 \left( —— \Gamma 的函数/参数分流要用
    // 只看不改：判断完把游标拨回去（parseDelimChar 可能抛错，吞掉当作「不是括号」）
    nextIsParenArg() {
      const save = this.i;
      this.skipWs();
      let ok = false;
      if (this.peek() === "(") ok = true;
      else if (this.peek() === "\\" && this.s.startsWith("\\left", this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || "")) {
        this.i += 5;
        try {
          ok = this.parseDelimChar() === "(";
        } catch {
          ok = false;
        }
      }
      this.i = save;
      return ok;
    }
    // 根号的作用域跟着系数规则走（README：「根号的作用域跟着系数规则走」）：
    //   sqrt 2x = √2·x（不是 √(2x)）——与普通写法的 √2x、命令式的 \sqrt{2}x 同一语义。
    // 以前裸写的 sqrt 走的是「函数 + 数字系数」的规则（parseTrailingArg）→ √(2x)，
    // 于是同一条式子换个写法就换一个值：√2x 是 √2·x，sqrt 2x 却是 √(2x)。
    // 实参取「一项」：一个数，或一个名字（整串字母是一个名字，不是 x·y）。
    parseRadicalArg() {
      this.skipWs();
      const c = this.peek();
      if (c === void 0) this.error("函数缺少参数");
      if (c === "(") {
        const inner = this.readBalanced("(", ")");
        return this.child(inner).parseExprRaw();
      }
      if (/[0-9.]/.test(c)) {
        return this.scanNumber();
      }
      if (/[a-zA-Z]/.test(c)) {
        let j2 = this.i, word = "";
        while (j2 < this.s.length && /[a-zA-Z]/.test(this.s[j2])) {
          word += this.s[j2];
          j2++;
        }
        this.i = j2;
        this._symAtom = true;
        if (word === "theta") return this.thetaName("theta");
        if (word === "vartheta") return this.thetaName("vartheta");
        let name = word;
        if (this.peek() === "_") {
          this.i++;
          const sub = this.parseSubscript();
          name = `${word}_${sub}`;
        }
        return name;
      }
      return this.parseTrailingArg();
    }
    parseTrailingArg() {
      this.skipWs();
      const c = this.peek();
      if (c === void 0) this.error("函数缺少参数");
      if (c === "-" || c === "+") {
        this.i++;
        const inner = this.parseTrailingArg();
        return c === "-" ? `-(${inner})` : inner;
      }
      if (c === "(") {
        const inner = this.readBalanced("(", ")");
        return this.child(inner).parseExprRaw();
      }
      if (c === "\\" && this.s.startsWith("\\left", this.i) && !/[a-zA-Z]/.test(this.s[this.i + 5] || "")) {
        const save = this.i;
        this.i += 5;
        const ld = this.parseDelimChar();
        if (ld === "(") {
          const content = this.readUntilRight(ld);
          return this.child(content.text).parseExprRaw();
        }
        this.i = save;
      }
      const start = this.i;
      let atom = this.parseAtom();
      if (/^[A-Za-z]$/.test(atom) && this.peek() === "_") {
        this.i++;
        const sub = this.parseSubscript();
        atom = `${atom}_${sub}`;
      }
      let coeff = null;
      const fromCmd = this.s[start] === "\\";
      const isNumAtom = (s) => /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s);
      const isVarAtom = (s) => /^[A-Za-z][A-Za-z0-9_]*$/.test(s);
      const isNameAtom = (s) => s.length > 1 && isVarAtom(s);
      const absorbNext = (allowCmd) => {
        const save = this.i;
        this.skipWs();
        const ch2 = this.peek();
        if (ch2 === void 0) {
          this.i = save;
          return;
        }
        if (ch2 === "\\" && OPERATOR_CMDS.test(this.s.slice(this.i + 1, this.i + 12))) {
          this.i = save;
          return;
        }
        if (ch2 === "\\" && /^deg(?![a-zA-Z])/.test(this.s.slice(this.i + 1, this.i + 4))) {
          this.i = save;
          return;
        }
        const okNext = allowCmd ? /[a-zA-Z\\]/ : /[a-zA-Z]/;
        if (!okNext.test(ch2)) {
          this.i = save;
          return;
        }
        const s2 = this.i;
        const id = this.parseAtom();
        const idFromCmd = this.s[s2] === "\\";
        if (isVarAtom(id) && !id.includes("(") || allowCmd && idFromCmd && !id.includes("(")) {
          coeff = atom;
          atom = id;
          return;
        }
        this.i = save;
      };
      if (isNumAtom(atom)) {
        absorbNext(true);
      } else if (isNameAtom(atom) || fromCmd) {
        absorbNext(false);
      } else if (isVarAtom(atom) && !fromCmd) {
        if (!this.indep.has(atom)) {
          const save = this.i;
          this.skipWs();
          if (/[a-zA-Z]/.test(this.peek() || "")) {
            const id = this.parseAtom();
            if (isVarAtom(id) && this.indep.has(id)) {
              coeff = atom;
              atom = id;
            } else this.i = save;
          } else this.i = save;
        }
      }
      if (coeff != null && /^[A-Za-z]$/.test(atom) && this.peek() === "_") {
        this.i++;
        const sub = this.parseSubscript();
        atom = `${atom}_${sub}`;
      }
      this.skipWs();
      if (this.peek() === "^") {
        this.i++;
        const exp = this.parsePowerTarget();
        atom = powerOn(atom, exp);
      }
      if (coeff != null) atom = `(${coeff})*(${atom})`;
      return atom;
    }
    // \log_{b} x → log(x, b)；\log 2 x → log(x, 2)（数字底数，与普通写法一致）；\log x → log10(x)
    parseLog() {
      let base = null;
      const save = this.i;
      this.skipWs();
      if (this.peek() === "_") {
        this.i++;
        base = this.parseLogBase();
      } else if (/[0-9]/.test(this.peek() || "")) {
        const nPos = this.i;
        const n = this.scanNumber();
        this.skipWs();
        const ch2 = this.peek();
        const isOpCmd = ch2 === "\\" && OPERATOR_CMDS.test(this.s.slice(this.i + 1, this.i + 12));
        if (ch2 !== void 0 && !isOpCmd && /[a-zA-Z0-9({[\\]/.test(ch2)) base = n;
        else this.i = nPos;
      } else this.i = save;
      const arg = this.parseTrailingArg();
      if (base != null) return `log(${arg}, (${base}))`;
      const ci = topLevelCommaIndex(arg);
      if (ci > 0) return `log(${arg.slice(0, ci)}, (${arg.slice(ci + 1)}))`;
      return `log10(${arg})`;
    }
    // \log_b x 的底数 b：底数是「一个参数名」，不是 TeX 的单 token。
    // TeX 里 \log_theta 的底数只取到 t（后面的 heta 跑出对数之外），
    // 于是 \log_theta 8 被读成 log(heta, t)·8 —— 8 掉出对数、真值全错，
    // 还凭空多出 heta / t 两根幽灵滑块。
    // 普通写法（plain 通道）早就把 log_theta 8 读成 log(8, theta)，两条通道必须一致。
    parseLogBase() {
      this.skipWs();
      const c = this.peek();
      if (c === "{") return this.parsePowerTarget();
      if (/[A-Za-z]/.test(c || "")) {
        let raw = "";
        while (!this.eof() && /[A-Za-z0-9_]/.test(this.peek())) raw += this.s[this.i++];
        return raw;
      }
      return this.parsePowerTarget();
    }
    // 下标内容：仅允许字母/数字（如 a_{max}、x_1、v_{x}）
    parseSubscript() {
      this.skipWs();
      let raw;
      const c = this.peek();
      if (c === "{") {
        raw = this.readBalanced("{", "}");
      } else if (/[0-9A-Za-z]/.test(c || "")) {
        raw = "";
        while (!this.eof() && /[0-9A-Za-z]/.test(this.peek())) raw += this.s[this.i++];
        if (this.peek() === ".") this.error("下标不支持小数点（x_1.5 实际会被读成 x_1·0.5，要这语义请显式写 (x_1)*0.5）");
      } else if (c === "\\") {
        raw = null;
        const tok = this.parseCommand();
        if (!/^[A-Za-z0-9_]+$/.test(tok)) this.error(`下标 “${tok}” 过于复杂，仅支持字母/数字`);
        return tok;
      } else this.error("下标 _ 后缺少内容");
      if (!/^[A-Za-z0-9_]+$/.test(raw)) this.error(`下标 “${raw}” 过于复杂，仅支持字母/数字/下划线`);
      return raw;
    }
    // ^ / _ 的目标
    parsePowerTarget() {
      this.skipWs();
      const c = this.peek();
      if (c === void 0) this.error("缺少上标/下标内容");
      if (c === "{") {
        const inner = this.readBalanced("{", "}");
        return this.child(inner).parseExprRaw();
      }
      if (c === "(") {
        const inner = this.readBalanced("(", ")");
        return this.child(inner).parseExprRaw();
      }
      if (c === "\\") return this.parseCommand();
      if (/[0-9.]/.test(c)) {
        return this.scanNumber();
      }
      if (/[a-zA-Z]/.test(c)) {
        this.i++;
        return c;
      }
      if (c === "-") {
        this.i++;
        const n = this.parsePowerTarget();
        return `-(${n})`;
      }
      this.error(`上标/下标内容无法识别 “${c}”`);
    }
    // 标注类命令的参数：\hat{x}、\bar y、\vec\theta
    // 与 \frac 的参数不同：标注只是排版装饰，参数本身就是一个表达式，
    // 原样取出即可（\hat{x} → x），不做任何数值变换。
    parseAccentArg(name, backPos) {
      this.skipWs();
      const c = this.peek();
      if (c === void 0) this.error(`\\${name} 缺少参数（如 \\${name}{x}）`, backPos);
      if (c === "{") {
        const inner = this.readBalanced("{", "}");
        return this.child(inner).parseExprRaw();
      }
      if (c === "\\") return this.parseCommand();
      if (/[0-9.]/.test(c)) {
        return this.scanNumber();
      }
      if (/[a-zA-Z]/.test(c)) {
        this.i++;
        return c;
      }
      this.error(`\\${name} 的参数请写成 {…}（如 \\${name}{x}）`, backPos);
    }
    // \overset{说明}{底}：要算的是「底」，说明只是标注
    // 说明里常写 \text{…}（不能解析），所以只读不解析，直接丢掉。
    parseOverset(name, backPos) {
      this.skipWs();
      if (this.peek() !== "{") this.error(`\\${name} 需要写成 \\${name}{说明}{底}`, backPos);
      this.readBalanced("{", "}");
      return this.parseGroupArg();
    }
    // {…} 或单原子作为命令参数（\frac12、\sqrt2）
    // oneToken = true 时按 TeX 的「单 token」规则只取一个字符（\frac12 → 1/2）
    parseGroupArg(oneToken = false) {
      this.skipWs();
      const c = this.peek();
      if (c === "{") {
        const inner = this.readBalanced("{", "}");
        return this.child(inner).parseExprRaw();
      }
      if (c === void 0) this.error("命令缺少参数");
      if (c === "\\") return this.parseCommand();
      if (/[0-9.]/.test(c)) {
        if (oneToken) {
          this.i++;
          return c;
        }
        return this.scanNumber();
      }
      if (/[a-zA-Z]/.test(c)) {
        this.i++;
        return c;
      }
      if (c === "(") {
        const inner = this.readBalanced("(", ")");
        return this.child(inner).parseExprRaw();
      }
      this.error(`命令参数无法识别 “${c}”`);
    }
    // [ … ] 可选参数（\sqrt[3]{x}）
    readOptionalBracket() {
      const save = this.i;
      this.skipWs();
      if (this.peek() !== "[") {
        this.i = save;
        return null;
      }
      const inner = this.readBalanced("[", "]");
      return inner;
    }
    readBracedRaw() {
      const save = this.i;
      this.skipWs();
      if (this.peek() !== "{") {
        this.i = save;
        return null;
      }
      return this.readBalanced("{", "}");
    }
  };
  function splitPow(tok) {
    if (!tok || tok[0] !== "(" || tok[tok.length - 1] !== ")") return null;
    let d = 0, close = -1;
    for (let k = 0; k < tok.length; k++) {
      if (tok[k] === "(") d++;
      else if (tok[k] === ")") {
        d--;
        if (!d) {
          close = k;
          break;
        }
      }
    }
    if (close < 0 || tok[close + 1] !== "^" || tok[close + 2] !== "(") return null;
    return { base: tok.slice(1, close), exp: tok.slice(close + 3, tok.length - 1) };
  }
  function nestPow(prevExp, exp) {
    const p = splitPow(prevExp);
    if (p) return `(${p.base})^(${nestPow(p.exp, exp)})`;
    return `(${prevExp})^(${exp})`;
  }
  function powerOn(baseTok, exp) {
    const p = splitPow(baseTok);
    if (p) return `(${p.base})^(${nestPow(p.exp, exp)})`;
    return `(${baseTok})^(${exp})`;
  }
  function joinTokens(toks) {
    const isBinOp = (t) => t === "+" || t === "-" || t === "*" || t === "/" || t === "%";
    const isRel = (t) => t === "<" || t === ">" || t === "<=" || t === ">=" || t === "!=" || t === "==";
    const isOpWord = (t) => t === "and" || t === "or" || t === "not";
    let s = "";
    let prev = null;
    for (const t of toks) {
      if (t === "") continue;
      if (s === "") {
        s = t;
      } else if (isBinOp(t) || isRel(t) || isOpWord(t)) s += " " + t + " ";
      else if (prev !== null && (isBinOp(prev) || isRel(prev))) s += t;
      else if (t === ",") s += " , ";
      else if (prev === ",") s += " " + t;
      else if (prev !== null && isOpWord(prev)) s += " " + t;
      else s += " * " + t;
      prev = t;
    }
    return s;
  }
  function isLatexLike(text) {
    if (/\\[a-zA-Z{,;%| ]/.test(text)) return true;
    if (/[_^]\{/.test(text)) return true;
    if (/\|/.test(text)) return true;
    return false;
  }
  function latexToMath(text, opts = {}) {
    const conv = new Converter(text, opts);
    const out = conv.parseExprRaw();
    return out;
  }

  // src/lib/ast2latex.js
  var FN_LATEX = {
    sin: "\\sin",
    cos: "\\cos",
    tan: "\\tan",
    cot: "\\cot",
    sec: "\\sec",
    csc: "\\csc",
    asin: "\\arcsin",
    acos: "\\arccos",
    atan: "\\arctan",
    // KaTeX 只内置 \arcsin/\arccos/\arctan；\arccot 等是未定义控制序列，预览直接抛错
    acot: "\\operatorname{arccot}",
    asec: "\\operatorname{arcsec}",
    acsc: "\\operatorname{arccsc}",
    sinh: "\\sinh",
    cosh: "\\cosh",
    tanh: "\\tanh",
    coth: "\\coth",
    sech: "\\operatorname{sech}",
    csch: "\\operatorname{csch}",
    asinh: "\\operatorname{arsinh}",
    acosh: "\\operatorname{arcosh}",
    atanh: "\\operatorname{artanh}",
    exp: null,
    sqrt: null,
    abs: null,
    log: "\\ln",
    log10: "\\log",
    log2: "\\log_2",
    min: "\\min",
    max: "\\max",
    gcd: "\\gcd",
    lcm: "\\operatorname{lcm}",
    sign: "\\operatorname{sign}",
    floor: "\\lfloor",
    ceil: "\\lceil",
    gamma: "\\Gamma",
    factorial: "\\operatorname{factorial}",
    erf: "\\operatorname{erf}"
  };
  var MUST_PAREN_ARG = /* @__PURE__ */ new Set(["min", "max", "hypot", "gamma"]);
  var SYM_LATEX = {
    pi: "\\pi",
    tau: "\\tau",
    Infinity: "\\infty",
    i: "i",
    e: "e",
    phi: "\\phi",
    alpha: "\\alpha",
    beta: "\\beta",
    gamma: "\\gamma",
    delta: "\\delta",
    epsilon: "\\epsilon",
    theta: "\\theta",
    zeta: "\\zeta",
    eta: "\\eta",
    iota: "\\iota",
    kappa: "\\kappa",
    lambda: "\\lambda",
    mu: "\\mu",
    nu: "\\nu",
    xi: "\\xi",
    rho: "\\rho",
    sigma: "\\sigma",
    upsilon: "\\upsilon",
    varphi: "\\varphi",
    chi: "\\chi",
    psi: "\\psi",
    omega: "\\omega",
    Gamma: "\\Gamma",
    Delta: "\\Delta",
    Theta: "\\Theta",
    Lambda: "\\Lambda",
    Xi: "\\Xi",
    Pi: "\\Pi",
    Sigma: "\\Sigma",
    Upsilon: "\\Upsilon",
    Phi: "\\Phi",
    Psi: "\\Psi",
    Omega: "\\Omega",
    vartheta: "\\vartheta",
    varepsilon: "\\varepsilon",
    // omicron 输出裸 'o' 的话粘回就丢名：'o x' 重解析成标识符 o（参数从 omicron
    // 变成 o，README「预览可原样粘回」断链）。KaTeX 认识 \omicron（渲染成希腊
    // 字形 ο），粘回时 latex2math 的 SYMBOLS 里有 \omicron → 参数还是 omicron。
    omicron: "\\omicron",
    // varsigma（ς 的词形）与 Chi（Χ 的大写）：两条通道都认这两个名字
    // （latex2math 的 SYMBOLS / expr.js 的 PLAIN_REPL 里都有），
    // 但这张表以前漏了它们 → 预览渲染成 \mathit{varsigma}（斜体单词）而不是字形，
    // 与同一句里的 \omega 观感不一致。粘回语义安全（还是同一个参数名）。
    varsigma: "\\varsigma",
    Chi: "\\Chi"
  };
  var PREC = {
    "+": 1,
    "-": 1,
    "*": 2,
    "/": 2,
    "%": 2,
    mod: 2,
    "^": 4,
    "unary": 3,
    "fact": 5,
    "not": 3,
    "==": 0,
    equal: 0,
    "!=": 0,
    unequal: 0,
    "<": 0,
    ">": 0,
    "<=": 0,
    ">=": 0,
    and: -1,
    or: -2
  };
  var OP_LATEX = {
    // 相等判断必须回显成 == 而不是裸 =：裸 = 在输入框里是「等号只能出现在开头」
    // 的方程写法，预览粘回直接报错（README 承诺的「预览可原样粘回」断链），
    // 而且预览成 = 还会把「判断相等」误表示成「一条方程」
    "==": "==",
    equal: "==",
    "!=": "\\neq",
    unequal: "\\neq",
    "<": "<",
    ">": ">",
    "<=": "\\leq",
    ">=": "\\geq",
    and: "\\land",
    or: "\\lor",
    not: "\\neg"
  };
  function fmtNum2(v) {
    if (typeof v === "string") {
      if (v === "Infinity") return "\\infty";
      const safe2 = v.replace(/[\\{}$&#^_%~]/g, (c) => `\\${c}`);
      return `\\text{${safe2}}`;
    }
    if (typeof v === "boolean") return v ? "1" : "0";
    if (v === null) return "\\mathrm{NaN}";
    if (Number.isNaN(v)) return "\\mathrm{NaN}";
    if (!Number.isFinite(v)) return v > 0 ? "\\infty" : "-\\infty";
    let s = String(v);
    if (/e/i.test(s)) {
      const [m, e] = s.split(/e/i);
      return `${m} \\times 10^{${e.replace("+", "")}}`;
    }
    return s;
  }
  function nodeToLatex(node, prec = 0, opts = {}) {
    const vars = opts.vars || {};
    const s = render(node, prec, vars, false);
    return s;
    function render(n, parentPrec, vmap, braced = false, juxt = false) {
      if (!n) return "";
      const t = n.type;
      switch (t) {
        case "ConstantNode":
          return fmtNum2(n.value);
        case "SymbolNode": {
          const name = n.name;
          if (Object.hasOwn(vmap, name)) return vmap[name];
          if (Object.hasOwn(SYM_LATEX, name)) return SYM_LATEX[name];
          if (name === "e") return "e";
          if (name === "pi") return "\\pi";
          if (name === "Infinity") return "\\infty";
          const m = /^([A-Za-z])_(.+)$/.exec(name);
          if (m) return `${m[1]}_{${m[2]}}`;
          if (/^[\p{L}][\p{L}\p{N}_]*$/u.test(name)) {
            return `\\mathit{${name.replace(/_/g, "\\_")}}`;
          }
          return name.replace(/_/g, "\\_").replace(/([A-Za-z][A-Za-z0-9]*)/g, "\\mathit{$1}");
        }
        case "ParenthesisNode": {
          const div = n.content && n.content.type === "OperatorNode" ? n.content : null;
          const fracShell = div && div.op === "/" && div.args && div.args.length === 2 && div.args[0].type === "ParenthesisNode" && div.args[1].type === "ParenthesisNode";
          let content = n.content;
          while (content && content.type === "ParenthesisNode") content = content.content;
          if (content.type === "ConstantNode" || content.type === "SymbolNode") {
            return render(content, parentPrec, vmap);
          }
          if (content.type === "ConditionalNode" || fracShell && !braced && parentPrec < PREC["^"]) {
            return render(content, 0, vmap);
          }
          if (braced) return render(content, 0, vmap);
          return `\\left(${render(content, 0, vmap)}\\right)`;
        }
        case "OperatorNode": {
          const op = n.op;
          const args = n.args;
          if (op === "-" && args.length === 1) {
            const inner = render(args[0], PREC.unary, vmap, false, juxt);
            const out = `-${inner}`;
            return needParen(PREC.unary, parentPrec) ? `\\left(${out}\\right)` : out;
          }
          if (op === "+" && args.length === 1) return render(args[0], parentPrec, vmap, false, juxt);
          if (op === "^") {
            const ri = rootIndex(args[1]);
            if (ri) return `\\sqrt[${ri}]{${render(args[0], 0, vmap)}}`;
            const base = render(args[0], PREC["^"] + 1, vmap, false, juxt);
            const exp = render(args[1], 0, vmap, true);
            const out = `${wrapIfComplex(args[0], base)}^{${exp}}`;
            return needParen(PREC["^"], parentPrec) ? `\\left(${out}\\right)` : out;
          }
          if (op === "!" || op === "fact") {
            const inner = render(args[0], PREC.fact, vmap, false, juxt);
            return `${inner}!`;
          }
          if (op === "mod" || op === "%") {
            const a0 = render(args[0], PREC[op], vmap);
            const a = /^-/.test(a0) ? `\\left(${a0}\\right)` : a0;
            const b = render(args[1], PREC[op] + 1, vmap);
            const out = `${a} \\bmod ${b}`;
            return parentPrec > 0 ? `\\left(${out}\\right)` : out;
          }
          if (op === "*" || op === "/" || op === "+" || op === "-") {
            const latexOp = op === "*" ? " \\cdot " : op === "/" ? "" : ` ${op === "+" ? "+" : "-"} `;
            if (op === "/") {
              const a = render(args[0], 0, vmap, true);
              const b = render(args[1], 0, vmap, true);
              const out2 = `\\frac{${a}}{${b}}`;
              return needParen(PREC[op], parentPrec) ? `\\left(${out2}\\right)` : out2;
            }
            const parts = [];
            for (let k = 0; k < args.length; k++) {
              const childPrec = k === 0 ? PREC[op] : PREC[op] + (op === "-" || op === "+" || op === "*" ? 0 : 1);
              const rr = render(args[k], childPrec, vmap, false, true);
              parts.push(rr);
            }
            let out;
            if (op === "*") {
              out = parts.reduce((acc, p, k) => {
                if (k === 0) return p;
                const prev = parts[k - 1];
                const clash = /[0-9]$/.test(prev) && /^[0-9]/.test(p);
                const part = /^-/.test(p) ? `\\left(${p}\\right)` : p;
                return acc + (clash ? " \\cdot " : " ") + part;
              }, "");
            } else {
              out = parts.join(latexOp);
            }
            return needParen(PREC[op], parentPrec) ? `\\left(${out}\\right)` : out;
          }
          if (Object.hasOwn(OP_LATEX, op)) {
            const myPrec = PREC[op] ?? PREC.unary;
            if (op === "not" && args.length === 1) {
              const out = `${OP_LATEX[op]}\\left(${render(args[0], 0, vmap, true)}\\right)`;
              return needParen(myPrec, parentPrec) ? `\\left(${out}\\right)` : out;
            }
            if (args.length === 2) {
              const out = `${render(args[0], myPrec + 1, vmap)} ${OP_LATEX[op]} ${render(args[1], myPrec + 1, vmap)}`;
              return needParen(myPrec, parentPrec) ? `\\left(${out}\\right)` : out;
            }
          }
          return args.map((a) => render(a, 0, vmap)).join(` ${op} `);
        }
        case "FunctionNode": {
          const fname = n.fn && n.fn.name;
          if (fname === "mod" && n.args.length === 2) {
            const a0 = render(n.args[0], PREC.mod, vmap);
            const a = /^-/.test(a0) ? `\\left(${a0}\\right)` : a0;
            const b = render(n.args[1], PREC.mod + 1, vmap);
            const out = `${a} \\bmod ${b}`;
            return parentPrec > 0 ? `\\left(${out}\\right)` : out;
          }
          const args = n.args.map((a) => render(a, 0, vmap, true));
          if (fname === "sqrt") return `\\sqrt{${args[0]}}`;
          if (fname === "abs") return `\\left|${args[0]}\\right|`;
          if (fname === "exp") return `\\exp\\left(${args[0]}\\right)`;
          if (fname === "nthRoot" && args.length === 2) {
            const idx = args[1];
            const idxTeX = /^\d+$/.test(idx) ? idx : `{${idx}}`;
            return `\\sqrt[${idxTeX}]{${args[0]}}`;
          }
          if (fname === "nthRoot" && args.length === 1) return `\\sqrt{${args[0]}}`;
          if (fname === "log" && args.length === 2) return `\\log_{${args[1]}}\\left(${args[0]}\\right)`;
          if (fname === "floor" || fname === "ceil") {
            if (args.length === 1) {
              return fname === "floor" ? `\\left\\lfloor ${args[0]} \\right\\rfloor` : `\\left\\lceil ${args[0]} \\right\\rceil`;
            }
            return `\\operatorname{${fname}}\\left(${args.join(",\\, ")}\\right)`;
          }
          const disp = Object.hasOwn(FN_LATEX, fname) ? FN_LATEX[fname] : `\\operatorname{${fname}}`;
          if (disp === null) return `\\operatorname{${fname}}\\left(${args.join(",\\, ")}\\right)`;
          const arg = args[0] || "";
          const needArgParen = juxt || MUST_PAREN_ARG.has(fname);
          if (args.length === 1 && isSimpleStr(args[0]) && !needArgParen) return `${disp}\\, ${arg}`;
          return `${disp}\\left(${args.join(",\\, ")}\\right)`;
        }
        case "ConditionalNode":
          return `\\begin{cases} ${render(n.trueExpr, 0, vmap)} & \\text{若 } ${render(n.condition, 0, vmap)} \\\\ ${render(n.falseExpr, 0, vmap)} & \\text{否则} \\end{cases}`;
        case "RangeNode":
          return `${render(n.start, 0, vmap)} : ${n.step ? render(n.step, 0, vmap) + " : " : ""}${render(n.end, 0, vmap)}`;
        default:
          return String(n.toString ? n.toString() : n);
      }
    }
    function needParen(myPrec, parentPrec) {
      return parentPrec > myPrec;
    }
    function rootIndex(expNode) {
      const unwrap = (nd) => {
        while (nd && nd.type === "ParenthesisNode") nd = nd.content;
        return nd;
      };
      const node2 = unwrap(expNode);
      if (!node2 || node2.type !== "OperatorNode" || node2.op !== "/") return null;
      const a = unwrap(node2.args[0]);
      const b = unwrap(node2.args[1]);
      if (!a || !b || a.type !== "ConstantNode" || b.type !== "ConstantNode") return null;
      if (a.value !== 1) return null;
      if (!Number.isInteger(b.value) || b.value < 2 || b.value > 9) return null;
      return b.value;
    }
    function isSimpleStr(s2) {
      return /^\\?[a-zA-Z0-9]+$/.test(s2.replace(/\\(pi|tau|theta|vartheta|infty|mathit\{[^}]*\}|[a-zA-Z]+)/g, "x"));
    }
    function wrapIfComplex(baseNode, baseLatex) {
      if (baseNode.type === "ConstantNode" || baseNode.type === "SymbolNode" || baseNode.type === "ParenthesisNode") {
        return baseLatex;
      }
      return `\\left(${baseLatex}\\right)`;
    }
  }
  function astToLatex(node, opts = {}) {
    return nodeToLatex(node, 0, opts);
  }

  // src/lib/expr.js
  var math = globalThis.math;
  var KINDS = {
    cartesian: { indep: ["x"], label: "直角坐标 y=f(x)" },
    polar: { indep: ["t"], label: "极坐标 r=f(θ)" },
    parametric: { indep: ["t"], label: "参数方程 (x,y)(t)" },
    surface: { indep: ["x", "y"], label: "三维曲面 z=f(x,y)" }
  };
  var CONST_NAMES = /* @__PURE__ */ new Set([
    "pi",
    "e",
    "i",
    "tau",
    "Infinity",
    "NaN",
    "true",
    "false",
    "null",
    "LN2",
    "LN10",
    "LOG2E",
    "LOG10E",
    "SQRT1_2",
    "SQRT2"
  ]);
  var CONST_VALUES = Object.assign(/* @__PURE__ */ Object.create(null), {
    pi: "Math.PI",
    e: "Math.E",
    tau: "(2*Math.PI)",
    Infinity: "Infinity",
    i: "NaN",
    // math.js 的另外几个常量：与 CONST_NAMES 同一份名单，两边必须对齐 ——
    // 名单里有而这里没有，JIT 路径就会去作用域里找一个不存在的符号（→ NaN）。
    LN2: "Math.LN2",
    LN10: "Math.LN10",
    LOG2E: "Math.LOG2E",
    LOG10E: "Math.LOG10E",
    SQRT1_2: "Math.SQRT1_2",
    SQRT2: "Math.SQRT2"
  });
  var LHS_RE = /^\s*(\\?[\p{L}][\p{L}\p{N}_]*)\s*=(?!=)/u;
  var LHS_FN_RE = /^\s*(\\?[\p{L}][\p{L}\p{N}_]*)\s*\(([^()]*)\)\s*=(?!=)/u;
  var IDENT_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
  var MATH_FN_NAMES = /* @__PURE__ */ new Set([
    "sin",
    "cos",
    "tan",
    "cot",
    "sec",
    "csc",
    "sinh",
    "cosh",
    "tanh",
    "coth",
    "asin",
    "acos",
    "atan",
    "asec",
    "acsc",
    "acot",
    "arcsin",
    "arccos",
    "arctan",
    "arcsec",
    "arccsc",
    "arccot",
    "asinh",
    "acosh",
    "atanh",
    "sech",
    "csch",
    // ar- 全称（FN_WORD_LIST / LaTeX FUNCTIONS 都认的拼写）：漏掉会让
    // 「arsinh(x) = 0」被当成函数定义剥掉左端，静默画出常数线 y=0
    "arsinh",
    "arcosh",
    "artanh",
    "arcsinh",
    "arccosh",
    "arctanh",
    "log",
    "ln",
    "lg",
    "log2",
    "log10",
    "exp",
    "sqrt",
    "cbrt",
    "abs",
    "sign",
    "floor",
    "ceil",
    "round",
    "min",
    "max",
    "gcd",
    "lcm",
    "factorial",
    "gamma",
    "erf",
    "atan2",
    "hypot",
    "nthRoot",
    "pow",
    "square",
    "fix",
    "unfix",
    "trunc",
    "not",
    // 与 ALLOWED_FNS 对齐补齐：漏一个就会让「acoth(x) = 0」这类方程被当成函数定义，
    // 画成一条常数线，用户完全看不出自己写错了
    "acoth",
    "mod",
    "re",
    "im",
    "arg",
    "conj"
  ]);
  var OUTPUT_NAMES = {
    cartesian: ["y"],
    polar: ["r"],
    parametric: ["x", "y"],
    surface: ["z"]
  };
  var THETA_IS_SELF = (kind) => kind === "polar" || kind === "parametric";
  var eqError = (lhs, kind = "cartesian") => {
    const out = { cartesian: "y", polar: "r", parametric: "x(t) 或 y(t)", surface: "z" }[kind] || "y";
    return {
      msg: `等号左边 “${lhs}” 看起来是一条方程，而不是函数定义。若要绘制隐式曲线（如 x²+y²=1），请切换到「参数方程」模式；若只是想画常数函数，请把左边改成 “${out}”。`
    };
  };
  var roleError = (role, lhs) => {
    const other = role === "x" ? "y" : "x";
    return {
      msg: `第一行是 ${role}(t) 那一式，你写的却是 “${lhs}”：两式多半填反了 —— 请把 “${lhs}” 放到第二行（第二行是 ${other}(t)），或把左端改成 ${role}(t)。`
    };
  };
  function stripLhs(text, kind = "cartesian", role = "") {
    const mfn = LHS_FN_RE.exec(text);
    if (mfn) {
      const args = mfn[2].split(",").map((s) => s.trim()).filter((s) => s.length).map((a) => {
        const m2 = /^\\?(theta|vartheta)$/i.exec(a);
        if (!m2) return a === "θ" ? THETA_IS_SELF(kind) ? "t" : "theta" : a;
        return THETA_IS_SELF(kind) ? "t" : m2[1].toLowerCase();
      });
      const allIdents = args.length > 0 && args.every((a) => IDENT_RE.test(a));
      const fname = mfn[1].trim().replace(/^\\/, "");
      if (allIdents && !MATH_FN_NAMES.has(fname.toLowerCase())) {
        if ((fname === "x" || fname === "y") && args.includes("t") && kind !== "parametric") {
          const alt = kind === "polar" ? "r = …" : kind === "surface" ? "z = …（自变量用 x、y）" : "y = f(x)";
          return { body: text, lhs: null, lhsError: {
            msg: `“${fname}(t)=…” 是参数方程的写法：请切换到「参数方程」模式（可分别填 x(t) 与 y(t)）；当前模式下请直接写 ${alt}。`
          } };
        }
        if (role && (fname === "x" || fname === "y") && fname !== role) {
          return { body: text, lhs: null, lhsError: roleError(role, `${fname}(${args.join(", ")})`) };
        }
        return { body: text.slice(mfn[0].length), lhs: `${mfn[1]}(${args.join(", ")})` };
      }
      return { body: text, lhs: null, lhsError: eqError(`${fname}(${mfn[2].trim()})`, kind) };
    }
    const m = LHS_RE.exec(text);
    if (!m) return { body: text, lhs: null };
    const raw = m[1].trim();
    const name = raw.replace(/^\\/, "");
    if ((KINDS[kind]?.indep || []).includes(name)) {
      return { body: text, lhs: null, lhsError: eqError(name, kind) };
    }
    if (THETA_IS_SELF(kind) && /^\\?theta$/i.test(name)) {
      return { body: text, lhs: null, lhsError: eqError(name, kind) };
    }
    if (role && (name === "x" || name === "y") && name !== role) {
      return { body: text, lhs: null, lhsError: roleError(role, raw) };
    }
    const outs = OUTPUT_NAMES[kind] || [];
    if (!outs.includes(name)) {
      return { body: text, lhs: null, lhsError: eqError(raw, kind) };
    }
    return { body: text.slice(m[0].length), lhs: raw };
  }
  var PLAIN_REPL = [
    [/π/g, " pi "],
    [/φ/g, " phi "],
    [/ϕ/g, " phi "],
    [/ω/g, " omega "],
    [/Δ/g, " Delta "],
    [/δ/g, " delta "],
    [/λ/g, " lambda "],
    [/μ/g, " mu "],
    [/σ/g, " sigma "],
    [/α/g, " alpha "],
    [/β/g, " beta "],
    [/ε/g, " epsilon "],
    [/ζ/g, " zeta "],
    [/η/g, " eta "],
    [/ι/g, " iota "],
    [/κ/g, " kappa "],
    [/ν/g, " nu "],
    [/ξ/g, " xi "],
    [/ο/g, " omicron "],
    [/ρ/g, " rho "],
    [/ς/g, " varsigma "],
    [/τ/g, " tau "],
    [/υ/g, " upsilon "],
    [/χ/g, " chi "],
    [/ψ/g, " psi "],
    [/γ/g, " gamma "],
    [/Γ/g, " Gamma "],
    [/Θ/g, " Theta "],
    [/Λ/g, " Lambda "],
    [/Ξ/g, " Xi "],
    [/Π/g, " Pi "],
    [/Σ/g, " Sigma "],
    [/Υ/g, " Upsilon "],
    [/Φ/g, " Phi "],
    [/Χ/g, " Chi "],
    [/Ψ/g, " Psi "],
    [/Ω/g, " Omega "],
    // 常用符号：∞ 是 math.js 的常量名；≠ ≤ ≥ 直接写成 math.js 认识的关系运算符
    // ≈ 归到 ==：它只出现在条件里，条件里本来只有真假可言
    [/∞/g, " Infinity "],
    [/≠/g, " != "],
    [/≤/g, " <= "],
    [/≥/g, " >= "],
    [/≈/g, " == "],
    [/·/g, " * "],
    [/×/g, " * "],
    [/÷/g, " / "],
    [/−/g, " - "],
    [/–/g, "-"],
    [/²/g, "^2"],
    [/³/g, "^3"],
    [/⁴/g, "^4"],
    [/⁵/g, "^5"],
    // 度：30° = 30·π/180（弧度）。不换算的话 sin(30°) 会画成 sin(30)——差 6 倍
    //
    // 「数字 + 度」必须换算成**一个整体**（(30*pi/180)），不能换算成「30 * pi/180」：
    // 后者与后面「裸函数调用补括号」（sin x → sin(x)）的顺序撞车 ——
    // sin 30° 先被换成 sin 30 * pi/180，补括号时只吃掉 30，剩下的 * pi/180
    // 落在括号外：sin(30)·π/180 ≈ -0.017，而正确值是 0.5（差 30 倍），
    // 而且加不加括号结果不同（sin(30°) 是对的），全程没有任何报错。
    // 整体化之后两种写法都落到 sin((30*pi/180))。
    // 左边要有边界：x2° 里的「2」不是独立的度数（老规矩是 x2*pi/180）。
    [/(?<![A-Za-z0-9_.])(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*°/g, "($1*pi/180)"],
    // 前面没跟着数字的 °（x°）：按老规矩乘 π/180（没有数字可包）
    [/°/g, " * pi/180 "],
    [/\*\*/g, "^"],
    // √ 的根号只吃「一个数」或「一个名字」：跟普通写法的系数规则一致 ——
    // 「2x」是 2·x，那么「√2x」也应是 √2·x，而不是 √(2x)。
    // 早先这里用贪婪的 /√([a-zA-Z0-9_.]+)/，把「2x」整个吞成根号里的真数，
    // 于是 √2x = √(2x)，跟同一条式子里的 2x 含义打架，也跟 LaTeX 通道的
    // \sqrt{2}x = √2·x 对不上：换个通道同一个式子就画出不同的曲线。
    // 想要 √(2x) 就显式写括号。
    [/√(\d+\.?\d*|\.\d+)/g, "sqrt($1)"],
    [/√([a-zA-Z_][a-zA-Z0-9_]*)/g, "sqrt($1)"],
    [/√/g, "sqrt "],
    [/\{/g, "("],
    [/\}/g, ")"]
  ];
  var FN_WORD_LIST = [
    // arc-h 全称放最前：arcsinh 必须先于 arcsin / asinh 命中（FN_WORD_SORTED
    // 按长度排序已保证，这里保持名单可读）。漏掉它们会让 arcsinh(x) 报
    // 「未知函数」、裸写 arcsinh x 变成幽灵参数 + 整条 NaN 空白曲线
    // —— arc-h 全称是常见拼法（与 arcsin/arccos/arctan 全称同族）。
    "arcsinh",
    "arccosh",
    "arctanh",
    "arcsin",
    "arccos",
    "arctan",
    "arcsec",
    "arccsc",
    "arccot",
    "arsinh",
    "arcosh",
    "artanh",
    "asinh",
    "acosh",
    "atanh",
    "csch",
    "sech",
    "acoth",
    "sinh",
    "cosh",
    "tanh",
    "coth",
    "asin",
    "acos",
    "atan",
    "asec",
    "acsc",
    "acot",
    "sin",
    "cos",
    "tan",
    "cot",
    "sec",
    "csc",
    "log10",
    "log2",
    "sqrt",
    "cbrt",
    "exp",
    "abs",
    "sign",
    "floor",
    "ceil",
    "round",
    "min",
    "max",
    "erf",
    "factorial",
    "square",
    "fix",
    // 单参的复数类函数（re / im / arg / conj）也在名单里：漏掉会让「arg x」
    // 变成参数 arg 与 x 的乘积（幽灵滑块），而 LaTeX 通道的 \arg x 是函数。
    "re",
    "im",
    "arg",
    "conj",
    "log",
    "ln",
    "lg"
  ];
  var FN_WORD_SET = new Set(FN_WORD_LIST);
  var BARE_MULTI_ARG = /* @__PURE__ */ new Set(["min", "max"]);
  var BARE_MULTI_ARG_EX = { min: "min(x, 5)", max: "max(x, 1)" };
  var PLAIN_NEEDS_PARENS = /* @__PURE__ */ new Set(["pow", "mod", "gcd", "lcm", "hypot", "atan2", "nthRoot"]);
  var PLAIN_PARENS_EX = {
    pow: "pow(x, y)",
    mod: "mod(x, y)",
    gcd: "gcd(x, y)",
    lcm: "lcm(x, y)",
    hypot: "hypot(x, y)",
    atan2: "atan2(x, y)",
    nthRoot: "nthRoot(x, n)"
  };
  var FN_WORD_SORTED = [...FN_WORD_LIST].sort((a, b) => b.length - a.length);
  var INVERSE_OF2 = Object.assign(/* @__PURE__ */ Object.create(null), {
    sin: "asin",
    cos: "acos",
    tan: "atan",
    sec: "asec",
    csc: "acsc",
    cot: "acot",
    sinh: "asinh",
    cosh: "acosh",
    tanh: "atanh",
    coth: "acoth"
  });
  var ARC_ALL = {
    arcsin: "asin",
    arccos: "acos",
    arctan: "atan",
    arcsec: "asec",
    arccsc: "acsc",
    arccot: "acot",
    arsinh: "asinh",
    arcosh: "acosh",
    artanh: "atanh",
    arcsinh: "asinh",
    arccosh: "acosh",
    arctanh: "atanh"
  };
  var RE_IDENT_START = /[A-Za-z]/;
  var RE_IDENT_CHAR = /[A-Za-z0-9_]/;
  function readIdent(s, p) {
    if (p >= s.length || !RE_IDENT_START.test(s[p])) return null;
    let j2 = p + 1;
    while (j2 < s.length && RE_IDENT_CHAR.test(s[j2])) j2++;
    return { text: s.slice(p, j2), end: j2 };
  }
  function skipSpace(s, p) {
    while (p < s.length && /\s/.test(s[p])) p++;
    return p;
  }
  function scanNumber(s, q2) {
    let j2 = q2;
    while (j2 < s.length && /[0-9.]/.test(s[j2])) j2++;
    let text = s.slice(q2, j2);
    const m = /^[0-9]*\.?[0-9]*[eE][+-]?[0-9]+/.exec(s.slice(q2));
    if (m && Number.isFinite(parseFloat(m[0]))) {
      text = m[0];
      j2 = q2 + m[0].length;
    }
    return { text, end: j2 };
  }
  function peekToken(s, p) {
    const q2 = skipSpace(s, p);
    if (q2 >= s.length) return null;
    const c = s[q2];
    if (RE_IDENT_START.test(c)) {
      const id = readIdent(s, q2);
      return { type: FN_WORD_SET.has(id.text) ? "fn" : "ident", text: id.text, start: q2, end: id.end };
    }
    if (/[0-9]/.test(c)) {
      const n = scanNumber(s, q2);
      return { type: "num", text: n.text, start: q2, end: n.end };
    }
    return null;
  }
  function readGroup(s, p) {
    if (s[p] !== "(") return null;
    let depth = 0;
    for (let j2 = p; j2 < s.length; j2++) {
      if (s[j2] === "(") depth++;
      else if (s[j2] === ")") {
        depth--;
        if (depth === 0) return { text: s.slice(p + 1, j2), end: j2 + 1 };
      }
    }
    return null;
  }
  function readIdentWithPow(s, p) {
    const id = readIdent(s, p);
    let text = id.text;
    let end = id.end;
    const q2 = skipSpace(s, end);
    if (s[q2] === "^") {
      const pow = readPowTarget(s, q2 + 1);
      if (pow) {
        text = `(${text})^(${pow.text})`;
        end = pow.end;
      }
    }
    return { text, end };
  }
  function readPowTarget(s, p) {
    const q2 = skipSpace(s, p);
    if (q2 >= s.length) return null;
    if (s[q2] === "(") {
      const g = readGroup(s, q2);
      if (!g) return null;
      return { text: `(${g.text})`, end: g.end };
    }
    if (s[q2] === "-") {
      const r = readPowTarget(s, q2 + 1);
      if (!r) return null;
      return { text: `-(${r.text})`, end: r.end };
    }
    if (/[0-9]/.test(s[q2])) {
      const n = scanNumber(s, q2);
      return { text: n.text, end: n.end };
    }
    if (RE_IDENT_START.test(s[q2])) {
      const id = readIdent(s, q2);
      return { text: id.text, end: id.end };
    }
    return null;
  }
  function parseBareArg(s, p, indep, depth) {
    if (depth > 4) return null;
    const q0 = skipSpace(s, p);
    if (s[q0] === "-" || s[q0] === "+") {
      const r = parseBareArg(s, q0 + 1, indep, depth + 1);
      if (!r) return null;
      return { text: s[q0] === "-" ? `-(${r.text})` : r.text, end: r.end };
    }
    const tok = peekToken(s, p);
    if (!tok) return null;
    if (tok.type === "fn") {
      const inner = parseFnArg(s, tok.end, indep, depth + 1);
      if (!inner) return null;
      return { text: `${tok.text}(${inner.text})`, end: inner.end };
    }
    if (tok.type === "num") {
      const nxt2 = peekToken(s, tok.end);
      if (nxt2 && nxt2.type === "ident") {
        const v = readIdentWithPow(s, nxt2.start);
        return { text: `(${tok.text})*(${v.text})`, end: v.end };
      }
      if (s[skipSpace(s, tok.end)] === "^") {
        const pow = readPowTarget(s, skipSpace(s, tok.end) + 1);
        if (pow) return { text: `(${tok.text})^(${pow.text})`, end: pow.end };
      }
      return { text: tok.text, end: tok.end };
    }
    const nxt = peekToken(s, tok.end);
    if (nxt && nxt.type === "ident") {
      const isName = tok.text.length > 1;
      if (isName || !indep.has(tok.text) && indep.has(nxt.text)) {
        const v = readIdentWithPow(s, nxt.start);
        return { text: `(${tok.text})*(${v.text})`, end: v.end };
      }
    }
    if (tok.type === "ident") {
      const nx = skipSpace(s, tok.end);
      if (s[nx] === "(") {
        const g = readGroup(s, nx);
        if (g) {
          const fname = FN_NAME_ALIAS[tok.text] || tok.text;
          return { text: `${fname}(${g.text})`, end: g.end };
        }
      }
      return readIdentWithPow(s, tok.start);
    }
    return { text: tok.text, end: tok.end };
  }
  var FN_NAME_ALIAS = { Gamma: "gamma" };
  function parseRadicalArg(s, p) {
    const q2 = skipSpace(s, p);
    if (s[q2] === "(") return readGroup(s, q2);
    const tok = peekToken(s, q2);
    if (!tok) return null;
    if (tok.type === "num") return { text: tok.text, end: tok.end };
    if (tok.type === "ident") {
      const id = readIdent(s, tok.start);
      return { text: id.text, end: id.end };
    }
    return null;
  }
  function parseFnArg(s, p, indep, depth) {
    const q2 = skipSpace(s, p);
    if (s[q2] === "(") {
      const g = readGroup(s, q2);
      if (!g) return null;
      return g;
    }
    return parseBareArg(s, q2, indep, depth);
  }
  var LOG_FAMILY = /* @__PURE__ */ new Set(["log", "log2", "log10"]);
  var DIGIT_FN_NAMES = /* @__PURE__ */ new Set(["atan2", "log2", "log10"]);
  function matchFnWord(s, i) {
    if (i > 0 && /[A-Za-z_]/.test(s[i - 1])) return null;
    const id = readIdent(s, i);
    if (id && FN_WORD_SET.has(id.text)) return { word: id.text, end: id.end };
    for (const w of FN_WORD_SORTED) {
      if (!s.startsWith(w, i)) continue;
      const after = s[i + w.length];
      if (after !== void 0 && RE_IDENT_CHAR.test(after)) {
        const isDigit = after >= "0" && after <= "9";
        if (!isDigit || LOG_FAMILY.has(w)) continue;
        let j2 = i + w.length;
        while (j2 < s.length && s[j2] >= "0" && s[j2] <= "9") j2++;
        if (DIGIT_FN_NAMES.has(s.slice(i, j2))) continue;
      }
      return { word: w, end: i + w.length };
    }
    return null;
  }
  function rewriteBareCalls(s, indep) {
    let out = "";
    let i = 0;
    while (i < s.length) {
      if (!RE_IDENT_CHAR.test(s[i - 1] || " ")) {
        const id = readIdent(s, i);
        const afterId = id ? skipSpace(s, id.end) : -1;
        if (id && s[afterId] === "*") {
        } else if (id && PLAIN_NEEDS_PARENS.has(id.text) && afterId < s.length && s[afterId] !== "(" && !/[+\-*/^,)=]/.test(s[afterId])) {
          const prevChar = s.slice(0, i).trimEnd().slice(-1);
          const infixOk = id.text === "mod" && /[0-9A-Za-z_)\]}]/.test(prevChar);
          if (!infixOk) {
            throw new Error(`「${id.text}」是内置函数名：请用括号写全参数，如 ${PLAIN_PARENS_EX[id.text]}；若它只是参数，请写成 ${id.text}*(...) 明确乘法`);
          }
        }
      }
      if (s.startsWith("Gamma", i) && !RE_IDENT_CHAR.test(s[i - 1] || " ") && s[skipSpace(s, i + 5)] === "(") {
        out += "gamma";
        i += 5;
        continue;
      }
      const m = matchFnWord(s, i);
      if (!m) {
        if (/[0-9]/.test(out.slice(-1) || "")) {
          const pid = readIdent(s, i);
          if (pid && pid.text === "mod" && s[skipSpace(s, pid.end)] === "(") {
            out += "*mod";
            i = pid.end;
            continue;
          }
        }
        out += s[i];
        i++;
        continue;
      }
      let word = ARC_ALL[m.word] || m.word;
      if (s[m.end] === "*" || s[skipSpace(s, m.end)] === "*") {
        out += m.word;
        i = m.end;
        continue;
      }
      if (s[skipSpace(s, m.end)] === "(") {
        out += word;
        i = m.end;
        continue;
      }
      let pow = null;
      let argStart = m.end;
      const q2 = skipSpace(s, m.end);
      if (s[q2] === "^") {
        const p = readPowTarget(s, q2 + 1);
        if (!p) throw new Error(`函数 “${m.word}” 的上标写得不完整（“^” 后面缺少指数）`);
        let powText = p.text;
        let powEnd = p.end;
        const q22 = skipSpace(s, powEnd);
        if (s[q22] === "^") {
          const p2 = readPowTarget(s, q22 + 1);
          if (!p2) throw new Error(`函数 “${m.word}” 的上标写得不完整（“^” 后面缺少指数）`);
          powText = `(${powText}^(${p2.text}))`;
          powEnd = p2.end;
        }
        pow = { text: powText, end: powEnd };
        argStart = powEnd;
        const powBare = powText.replace(/[()\s]/g, "");
        if (powBare === "-1" && INVERSE_OF2[word]) {
          word = INVERSE_OF2[word];
          pow = null;
        }
      }
      if (m.word === "log" && !pow) {
        const nt2 = peekToken(s, m.end);
        if (nt2 && nt2.type === "num") {
          const gq = skipSpace(s, nt2.end);
          const after = s[gq];
          if (after !== "+" && after !== "-") {
            const arg2 = after === "(" ? readGroup(s, gq) : parseBareArg(s, gq, indep, 0);
            if (arg2) {
              out += `log(${arg2.text}, (${nt2.text}))`;
              i = arg2.end;
              continue;
            }
          }
        }
      }
      const arg = m.word === "sqrt" ? parseRadicalArg(s, argStart) || parseFnArg(s, argStart, indep, 0) : parseFnArg(s, argStart, indep, 0);
      if (!arg) {
        const after = skipSpace(s, argStart);
        if (after >= s.length || /[+\-*/^,)=]/.test(s[after])) {
          throw new Error(`函数 “${m.word}” 缺少参数，请写成 ${m.word}(x) 或 ${m.word} x`);
        }
        return null;
      }
      if (BARE_MULTI_ARG.has(m.word) && s.slice(arg.end).trim()) {
        throw new Error(`「${m.word}」请用括号写全参数（裸写会把后随内容乘上去），如 ${BARE_MULTI_ARG_EX[m.word]}`);
      }
      const call = `${word}(${arg.text})`;
      out += pow ? `(${call})^(${pow.text})` : call;
      i = arg.end;
    }
    return out;
  }
  function rewritePlainLog(src) {
    return src.replace(/(?<![a-zA-Z_])(log|ln|lg)\s*\(/g, (m, name, off) => {
      const open = off + m.length - 1;
      let depth = 0, close = -1;
      for (let j2 = open; j2 < src.length; j2++) {
        if (src[j2] === "(") depth++;
        else if (src[j2] === ")") {
          depth--;
          if (depth === 0) {
            close = j2;
            break;
          }
        }
      }
      if (close < 0) return m;
      const inner = src.slice(open + 1, close);
      if (name === "ln") return "log(";
      if (name === "lg") return "log10(";
      return hasTopLevelComma(inner) ? "log(" : "log10(";
    });
  }
  function rejectPercentPlusMinus(src) {
    for (let i = 0; i < src.length; i++) {
      if (src[i] !== "%") continue;
      const j2 = skipSpace(src, i + 1);
      if (src[j2] === "+" || src[j2] === "-") {
        throw new Error("「%」后的 + / - 有歧义（会被读成取模 x % (+3)，不是百分号加 3）：请加括号写明，如 (50%) + 3、50 % (-2)；取模请写 mod(x, 3)");
      }
    }
  }
  function expandFnStarGroups(src) {
    let out = "";
    let i = 0;
    while (i < src.length) {
      const m = /^([A-Za-z][A-Za-z0-9_]*)\s*\*\s*\(/.exec(src.slice(i));
      if (!m || i > 0 && /[A-Za-z_]/.test(src[i - 1])) {
        out += src[i];
        i++;
        continue;
      }
      const name = m[1];
      const open = i + m[0].length - 1;
      let depth = 0;
      let close = -1;
      for (let k = open; k < src.length; k++) {
        if (src[k] === "(") depth++;
        else if (src[k] === ")") {
          depth--;
          if (depth === 0) {
            close = k;
            break;
          }
        }
      }
      if (close < 0) {
        out += src[i];
        i++;
        continue;
      }
      const inner = src.slice(open + 1, close);
      const parts = [];
      let nest = 0;
      let seg = "";
      for (const c of inner) {
        if (c === "(") nest++;
        else if (c === ")") nest--;
        if (c === "," && nest === 0) {
          parts.push(seg);
          seg = "";
        } else seg += c;
      }
      parts.push(seg);
      const prefixed = /[0-9.]/.test(out.slice(-1) || "");
      if (parts.length > 1) {
        const first = `(${name}*((${parts[0].trim()})))`;
        const rest = parts.slice(1).map((p) => `(${p.trim()})`);
        out += (prefixed ? "*" : "") + [first, ...rest].join(" * ");
        i = close + 1;
      } else {
        if (prefixed) out += `*(${name}*(${inner.trim()}))`;
        else out += src.slice(i, close + 1);
        i = close + 1;
      }
    }
    return out;
  }
  function rewriteLogBase(src, indep) {
    let out = "";
    let i = 0;
    while (i < src.length) {
      const wordM = /^(ln|lg|log(?![A-Za-z]))/.exec(src.slice(i));
      if (wordM && !/[A-Za-z_]/.test(src[i - 1] || " ")) {
        const w = wordM[1];
        let j2 = i + w.length;
        const underscored = src[j2] === "_";
        if (underscored) j2++;
        const ds = j2;
        {
          const n = scanNumber(src, j2);
          j2 = n.end;
        }
        let base = src.slice(ds, j2);
        if (underscored && !base && /[A-Za-z]/.test(src[j2] || "")) {
          let k = j2;
          while (k < src.length && /[A-Za-z_0-9]/.test(src[k])) k++;
          base = src.slice(j2, k);
          j2 = k;
        }
        if (base) {
          const next = src[j2];
          const aq = skipSpace(src, j2);
          const after = src[aq];
          const argBad = after === "+" || after === "-" || after === "*";
          const isBaseForm = underscored || w === "log" && !argBad && next !== void 0 && /[A-Za-z]/.test(next);
          if (underscored && argBad) {
            throw new Error(`「${w}_${base}」缺少真数，请写成 ${w}_${base} x 或 ${w}_${base}(x)`);
          }
          if (isBaseForm) {
            const arg = parseFnArg(src, aq, indep, 0);
            if (arg) {
              out += `log(${arg.text}, ${base})`;
              i = arg.end;
              continue;
            }
            if (underscored) {
              throw new Error(`「${w}_${base}」缺少真数，请写成 ${w}_${base} x 或 ${w}_${base}(x)`);
            }
          }
        } else if (underscored) {
          throw new Error(`「${w}_」的下标不完整，请写底数：${w}_2 x（以 2 为底）`);
        }
      }
      out += src[i];
      i++;
    }
    return out;
  }
  function hasBraceSetLiteral(text) {
    let brace = 0, nest = 0;
    for (const c of String(text)) {
      if (c === "{") brace++;
      else if (c === "}") brace = Math.max(0, brace - 1);
      else if (c === "(" || c === "[") nest++;
      else if (c === ")" || c === "]") nest = Math.max(0, nest - 1);
      else if (c === "," && brace > 0 && nest === 0) return true;
    }
    return false;
  }
  function preprocessPlain(text, opts = {}) {
    const indep = new Set(opts.indep || []);
    let out = text;
    const strM = /"([^"]*)"/.exec(out);
    if (strM && !/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$|^-?Infinity$/.test(strM[1])) {
      throw new Error(`公式里不支持字符串常量（如 “${strM[1]}”）——请用变量名或数值代替`);
    }
    const thetaIsSelf = THETA_IS_SELF(opts.kind);
    out = out.replace(/θ/g, thetaIsSelf ? " t " : " theta ");
    if (hasBraceSetLiteral(out)) throw new Error(SET_LITERAL_MSG);
    for (const [re, rep] of PLAIN_REPL) out = out.replace(re, rep);
    out = expandFnStarGroups(out);
    if (thetaIsSelf) out = out.replace(/(?<![a-zA-Z0-9_])theta(?![a-zA-Z0-9_])/gi, " t ");
    const subDot = /(?<![A-Za-z0-9_])[A-Za-z]_[A-Za-z0-9_]*\s*\.\s*[0-9]/.exec(out);
    if (subDot) {
      throw new Error(`下标名不支持小数点（「${subDot[0].replace(/\s+/g, "")}」实际会被读成下标参数 × 小数，要这语义请显式写括号）`);
    }
    out = rewriteLogBase(out, indep);
    const rewritten = rewriteBareCalls(out, indep);
    if (rewritten === null) {
      throw new Error("函数嵌套过深（裸函数连写超过 5 层），请给内层加括号，如 sin(sin(sin(sin(x))))");
    }
    out = rewritten;
    out = rewritePlainLog(out);
    return out;
  }
  var RESERVED_NAMES = /* @__PURE__ */ new Set([
    "__proto__",
    "constructor",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toLocaleString",
    // Object.prototype 上同样存在的四个访问器：math.js 的作用域里一样会撞上，
    // 而面板的显示名映射（GREEK 表）以前是普通对象 → 命中 Object.prototype 上的
    // 函数 → 面板调 .toLowerCase() 抛 TypeError，整个应用起不来（分享链接即可远程触发）
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__"
  ]);
  var LOGIC_WORDS = Object.assign(/* @__PURE__ */ Object.create(null), {
    and: "\\land",
    or: "\\lor",
    xor: "\\oplus",
    not: "\\neg"
  });
  function logicExample(word, mode) {
    const latex = mode === "latex";
    if (word === "not") return latex ? "x > 0 \\land \\neg(x < 1)" : "x > 0 and not(x < 1)";
    if (word === "and") return latex ? "x > 0 \\land x < 1" : "x > 0 and x < 1";
    if (word === "or") return latex ? "x > 0 \\lor x < 1" : "x > 0 or x < 1";
    return null;
  }
  function logicErrorMsg(word, mode) {
    const ex = logicExample(word, mode);
    return ex ? `「${word}」是逻辑运算符，不能单独作为变量；请给它操作数，如 ${ex}` : `「${word}」是逻辑运算符，不能单独作为变量；本工具暂不支持 ${word}，请改用 and / or`;
  }
  function hasFnCall(node) {
    if (!node || typeof node.traverse !== "function") return true;
    let risky = false;
    node.traverse((n) => {
      if (risky) return;
      if (n.type === "FunctionNode" || n.type === "IndexNode" || n.type === "AssignmentNode" || n.type === "BlockNode" || n.type === "RangeNode" || n.type === "OperatorNode" && n.op === "to") {
        risky = true;
      }
    });
    return risky;
  }
  function collectInfo(ast, kindKey = "cartesian", mode = "plain") {
    const symbols = /* @__PURE__ */ new Set();
    const fnNames = /* @__PURE__ */ new Set();
    const fnParamNames = /* @__PURE__ */ new Set();
    const fnStarNames = /* @__PURE__ */ new Set();
    let err = null;
    ast.traverse((node, path, parent) => {
      if (err) return;
      switch (node.type) {
        case "SymbolNode":
          if (RESERVED_NAMES.has(node.name)) {
            err = { msg: `「${node.name}」是 JavaScript/math.js 的保留属性名，不能作为变量或函数；请换个名字（如 myCtor）` };
            break;
          }
          if (node.name === "i") {
            err = { msg: "「i」是虚数单位，本项目只绘制实值函数，无法画出含 i 的式子；请换个变量名（如 idx、k）" };
            break;
          }
          if (parent && parent.type === "FunctionNode" && parent.fn === node) {
            fnNames.add(node.name);
          } else if (LOGIC_WORDS[node.name]) {
            err = { msg: logicErrorMsg(node.name, mode) };
            break;
          } else {
            symbols.add(node.name);
            if (ALLOWED_FNS.has(node.name) && node.name !== "gamma" && !KINDS[kindKey].indep.includes(node.name)) {
              fnParamNames.add(node.name);
            }
          }
          break;
        case "OperatorNode":
          if (node.op === "*" && node.args.length === 2 && node.args[0].type === "SymbolNode" && ALLOWED_FNS.has(node.args[0].name) && node.args[1].type === "ParenthesisNode") {
            fnStarNames.add(node.args[0].name);
          }
          if (node.op === "to") {
            err = { msg: "不支持单位换算写法（如 x cm to m）——本工具只做纯数值计算；请把单位换算成系数（如 x*0.01）" };
          }
          break;
        case "FunctionNode": {
          const fname = node.fn && node.fn.name;
          if (fname === "log" && node.args.length === 2) {
            let bv;
            if (!hasFnCall(node.args[1])) {
              try {
                bv = node.args[1].compile().evaluate({});
              } catch {
                bv = void 0;
              }
            }
            if (typeof bv === "number" && (Number.isNaN(bv) || !Number.isFinite(bv) || bv <= 0 || bv === 1)) {
              const why = Number.isNaN(bv) ? "不是一个数（NaN）" : !Number.isFinite(bv) ? "是无穷大" : bv <= 0 ? "要大于 0" : "不能等于 1";
              err = { msg: `对数的底数${why}（底数要是一个不为 1 的正数），这条曲线画不出任何点；请换一个底数，或把底数写成参数（如 log(x, b)）用滑块调` };
              break;
            }
          }
          const ar = fname ? ARITY[fname] : null;
          if (ar) {
            const k = node.args.length;
            if (k < ar[0] || ar[1] !== null && k > ar[1]) {
              err = { msg: ar[1] === null ? `函数 ${fname} 至少需要 ${ar[0]} 个参数（实得 ${k} 个）` : ar[0] === ar[1] ? `函数 ${fname} 需要 ${ar[0]} 个参数（实得 ${k} 个）` : `函数 ${fname} 需要 ${ar[0]}~${ar[1]} 个参数（实得 ${k} 个）` };
            }
          }
          break;
        }
        case "ConstantNode": {
          const v = node.value;
          if (typeof v === "string" && !/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) && v !== "Infinity") {
            err = { msg: `公式里不支持字符串常量（如 “${v}”）——请用变量名或数值代替` };
          }
          break;
        }
        case "AssignmentNode":
        case "FunctionAssignmentNode":
          err = { msg: "不支持定义/赋值，请在右侧只写表达式" };
          break;
        case "ArrayNode":
          err = { msg: "暂不支持数组写法（如 [0,1]）；要画区间曲线请用「参数方程」模式，或写成分段函数（\\begin{cases} … \\end{cases}）" };
          break;
        case "ObjectNode":
          err = { msg: "暂不支持集合/对象写法" };
          break;
        case "IndexNode":
          err = { msg: "暂不支持下标访问写法（如 a[1]）" };
          break;
        case "RangeNode":
          err = { msg: "不支持范围写法 1:5，请使用具体表达式" };
          break;
        case "RelationalNode":
          err = { msg: mode === "latex" ? "不支持链式比较（如 x<1<2）——单个比较可以画成 0/1 的「开关曲线」；要按条件取值请写进分段函数：\\begin{cases} x & \\text{若 } x > 0 \\\\ … \\end{cases}" : "不支持链式比较（如 x<1<2）——单个比较可以画成 0/1 的「开关曲线」；要按条件取值请写成条件表达式，如 (x > 0 ? x : -x)" };
          break;
        case "BlockNode":
          err = { msg: "公式里不能有「;」——那是语句分隔符，不是一条表达式；要分段请用条件式 (x > 0 ? x : -x) 或 \\begin{cases} … \\end{cases}" };
          break;
        default:
          break;
      }
    });
    for (const n of fnStarNames) fnParamNames.delete(n);
    return { symbols, fnNames, fnParamNames, err };
  }
  var ALLOWED_FNS = /* @__PURE__ */ new Set([
    "sin",
    "cos",
    "tan",
    "cot",
    "sec",
    "csc",
    "asin",
    "acos",
    "atan",
    "acot",
    "asec",
    "acsc",
    "sinh",
    "cosh",
    "tanh",
    "coth",
    "sech",
    "csch",
    "asinh",
    "acosh",
    "atanh",
    "acoth",
    "sqrt",
    "cbrt",
    "nthRoot",
    "pow",
    "square",
    "exp",
    "log",
    "log10",
    "log2",
    "abs",
    "sign",
    "floor",
    "ceil",
    "round",
    "fix",
    "min",
    "max",
    "gcd",
    "lcm",
    "mod",
    "gamma",
    "factorial",
    "erf",
    "hypot",
    "atan2",
    "re",
    "im",
    "arg",
    "conj"
  ]);
  var ARITY = {
    sin: [1, 1],
    cos: [1, 1],
    tan: [1, 1],
    cot: [1, 1],
    sec: [1, 1],
    csc: [1, 1],
    asin: [1, 1],
    acos: [1, 1],
    atan: [1, 1],
    acot: [1, 1],
    asec: [1, 1],
    acsc: [1, 1],
    sinh: [1, 1],
    cosh: [1, 1],
    tanh: [1, 1],
    coth: [1, 1],
    sech: [1, 1],
    csch: [1, 1],
    asinh: [1, 1],
    acosh: [1, 1],
    atanh: [1, 1],
    acoth: [1, 1],
    sqrt: [1, 1],
    cbrt: [1, 1],
    abs: [1, 1],
    sign: [1, 1],
    square: [1, 1],
    exp: [1, 1],
    log10: [1, 1],
    log2: [1, 1],
    gamma: [1, 1],
    factorial: [1, 1],
    erf: [1, 1],
    re: [1, 1],
    im: [1, 1],
    arg: [1, 1],
    conj: [1, 1],
    log: [1, 2],
    floor: [1, 2],
    ceil: [1, 2],
    round: [1, 2],
    fix: [1, 2],
    nthRoot: [1, 2],
    atan2: [2, 2],
    mod: [2, 2],
    pow: [2, 2],
    gcd: [2, null],
    lcm: [2, null],
    hypot: [1, null],
    min: [1, null],
    max: [1, null]
  };
  var PARAM_NAME_OK = /^[\p{L}_][\p{L}\p{N}_]*$/u;
  var PARAM_NAME_MAX = 256;
  function paramNameOk(name) {
    return typeof name === "string" && name.length <= PARAM_NAME_MAX && PARAM_NAME_OK.test(name);
  }
  function validateFunctions(fnNames) {
    for (const f of fnNames) {
      if (!ALLOWED_FNS.has(f)) {
        if (typeof math[f] === "function") {
          return `不支持函数 ${f}(...)：绘图只开放标量数学函数（矩阵/序列类如 ones、zeros、range 会卡死页面）`;
        }
        if (f.length === 1) {
          return `「${f}(...)」读成了函数调用：数学惯例里这是乘法，请写 ${f}*(...)（如 ${f}*(x + 1)）`;
        }
        return `未知函数 ${f}(...) — 若它是参数，请写 ${f}*(...) 明确乘法`;
      }
      if (typeof math[f] !== "function") {
        return `未知函数 ${f}(...) — 若它是参数，请写 ${f}*(...) 明确乘法`;
      }
    }
    return null;
  }
  function detectParams(symbols, kind) {
    const indep = new Set(KINDS[kind].indep);
    const list = [];
    for (const s of symbols) {
      if (indep.has(s)) continue;
      if (CONST_NAMES.has(s)) continue;
      list.push(s);
    }
    list.sort();
    return list;
  }
  var FN_JS1 = {
    sin: "Math.sin",
    cos: "Math.cos",
    tan: "Math.tan",
    asin: "Math.asin",
    acos: "Math.acos",
    atan: "Math.atan",
    sinh: "Math.sinh",
    cosh: "Math.cosh",
    tanh: "Math.tanh",
    asinh: "Math.asinh",
    acosh: "Math.acosh",
    atanh: "Math.atanh",
    sqrt: "Math.sqrt",
    cbrt: "Math.cbrt",
    abs: "Math.abs",
    exp: "Math.exp",
    sign: "Math.sign",
    floor: "Math.floor",
    ceil: "Math.ceil",
    round: "Math.round",
    log10: "Math.log10",
    log2: "Math.log2"
  };
  var FN_JS2 = {
    pow: "_R.powReal",
    atan2: "Math.atan2",
    hypot: "Math.hypot"
    // pow 与 ^ 同一实数域闸（见 powReal）
  };
  var FN_NARY = {
    min: "Math.min",
    max: "Math.max"
  };
  function jitCompile(node) {
    const src = emit(node);
    if (src === null) return null;
    try {
      const f = new Function("_s", "_R", `"use strict";return (${src});`);
      return f;
    } catch {
      return null;
    }
    function emit(n) {
      switch (n.type) {
        case "ConstantNode": {
          const v = n.value;
          if (typeof v === "number") return String(v);
          if (typeof v === "string" && /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)) {
            const num2 = Number(v);
            return Number.isFinite(num2) ? String(num2) : null;
          }
          if (v === "Infinity") return "Infinity";
          if (typeof v === "boolean") return v ? "1" : "0";
          if (v === null) return "NaN";
          return null;
        }
        case "SymbolNode": {
          const name = n.name;
          if (CONST_VALUES[name]) return CONST_VALUES[name];
          if (name === "NaN") return "NaN";
          if (name === "true") return "1";
          if (name === "false") return "0";
          return `_s[${JSON.stringify(name)}]`;
        }
        case "ParenthesisNode":
          return emit(n.content);
        case "OperatorNode": {
          const a = n.args.map(emit);
          if (a.some((x) => x === null)) return null;
          const op = n.op;
          if (op === "+" && a.length === 2) return `(${a[0]})+(${a[1]})`;
          if (op === "-" && a.length === 2) return `(${a[0]})-(${a[1]})`;
          if (op === "-" && a.length === 1) return `-(${a[0]})`;
          if (op === "+" && a.length === 1) return `+(${a[0]})`;
          if (op === "*" && a.length === 2) return `(${a[0]})*(${a[1]})`;
          if (op === "/" && a.length === 2) return `(${a[0]})/(${a[1]})`;
          if (op === "^") return `_R.powReal(${a[0]},${a[1]})`;
          if (op === "%" || op === "mod") return `_R.mod(${a[0]},${a[1]})`;
          if (op === "!" || op === "factorial") return `_R.factorial(${a[0]})`;
          if (["<", ">", "<=", ">=", "==", "!=", "equal"].includes(op)) return `(${a[0]})${op === "equal" ? "==" : op}(${a[1]})?1:0`;
          if (op === "and") return `((${a[0]})&&(${a[1]}))?1:0`;
          if (op === "or") return `((${a[0]})||(${a[1]}))?1:0`;
          if (op === "not" && a.length === 1) return `(${a[0]})?0:1`;
          return null;
        }
        case "FunctionNode": {
          const name = n.fn && n.fn.name;
          const args = n.args.map(emit);
          if (!name || args.some((x) => x === null)) return null;
          if (name === "log") {
            if (n.args.length === 1) return `Math.log(${args[0]})`;
            if (n.args.length === 2) return `Math.log(${args[0]})/Math.log(${args[1]})`;
            return null;
          }
          if (name === "ln") return `Math.log(${args[0]})`;
          if (name === "lg") return `Math.log10(${args[0]})`;
          if (name === "exp") return `Math.exp(${args[0]})`;
          if (name === "square") return `(${args[0]})*(${args[0]})`;
          if (name === "round" && args.length === 1) {
            return `Math.round(Math.abs(${args[0]}))*(${args[0]}<0?-1:1)`;
          }
          if (FN_JS1[name] && args.length === 1) return `${FN_JS1[name]}(${args[0]})`;
          if (FN_JS2[name] && args.length === 2) return `${FN_JS2[name]}(${args[0]},${args[1]})`;
          if (FN_NARY[name]) return `${FN_NARY[name]}(${args.join(",")})`;
          if (name === "nthRoot") {
            if (n.args.length === 1) return `_R.nthRoot(${args[0]})`;
            return `_R.nthRoot(${args[0]},${args[1]})`;
          }
          if (name === "sec") return `1/Math.cos(${args[0]})`;
          if (name === "csc") return `1/Math.sin(${args[0]})`;
          if (name === "cot") return `1/Math.tan(${args[0]})`;
          if (name === "asec") return `_R.asec(${args[0]})`;
          if (name === "acsc") return `_R.acsc(${args[0]})`;
          if (name === "acot") return `Math.atan(1/(${args[0]}))`;
          if (name === "sech") return `1/Math.cosh(${args[0]})`;
          if (name === "csch") return `1/Math.sinh(${args[0]})`;
          if (name === "coth") return `Math.cosh(${args[0]})/Math.sinh(${args[0]})`;
          if (ALLOWED_FNS.has(name) && typeof math[name] === "function") return `_R[${JSON.stringify(name)}](${args.join(",")})`;
          return null;
        }
        case "ConditionalNode": {
          const t = emit(n.condition), a = emit(n.trueExpr), b = emit(n.falseExpr);
          if (t === null || a === null || b === null) return null;
          return `((${t})?(${a}):(${b}))`;
        }
        default:
          return null;
      }
    }
  }
  var ODD_INV = /* @__PURE__ */ new Set([1 / 3, 1 / 5, 1 / 7, 1 / 9, 1 / 11, 1 / 13, 1 / 15]);
  function powReal(base, expo) {
    if (base < 0 && ODD_INV.has(expo)) return -Math.pow(-base, expo);
    return Math.pow(base, expo);
  }
  function makeRuntime() {
    const cache2 = /* @__PURE__ */ Object.create(null);
    cache2.powReal = powReal;
    return new Proxy(cache2, {
      get(t, prop) {
        if (typeof prop !== "string") return void 0;
        if (!(prop in t)) {
          if (typeof math[prop] === "function") t[prop] = (...args) => math[prop](...args);
          else return void 0;
        }
        return t[prop];
      }
    });
  }
  var RUNTIME = typeof math !== "undefined" ? makeRuntime() : null;
  var LATEX_UNI = [
    [/π/g, "\\pi "],
    [/∞/g, "\\infty "],
    [/≠/g, "\\neq "],
    [/≤/g, "\\leq "],
    [/≥/g, "\\geq "],
    [/≈/g, "\\approx "],
    [/×/g, "\\times "],
    [/·/g, "\\cdot "],
    [/÷/g, "\\div "],
    [/−/g, "-"],
    [/–/g, "-"],
    [/°/g, "\\deg "],
    // 30^\circ：LaTeX 里写度数最标准的写法（\circ 是「度」的上标符号）。
    // 不认它就报「未知的命令 \circ」——用户写 30^\circ 是最自然的写法之一。
    // 换算成弧度：30^\circ = 30·π/180（与 30\deg、30° 同一口径）。
    [/(\d+(?:\.\d+)?)\s*\^\s*\{?\s*\\circ\s*\}?/g, "($1*pi/180)"],
    [/²/g, "^{2}"],
    [/³/g, "^{3}"],
    [/⁴/g, "^{4}"],
    [/⁵/g, "^{5}"],
    // 根号：只吃「一个数」或「一个名字」（与普通写法的 √2x = √2·x 同一语义）
    [/√(\d+\.?\d*|\.\d+)/g, "\\sqrt{$1}"],
    [/√([a-zA-Z_][a-zA-Z0-9_]*)/g, "\\sqrt{$1}"],
    [/√/g, "\\sqrt "],
    // 希腊字母（大小写各自对应命令；\Gamma 与普通写法的 Γ 同名）
    // ϕ 与 φ 都归到 \phi：普通写法通道把这两个字符都归一成参数 phi（PLAIN_REPL），
    // 这里若把 ϕ 归到 \varphi，同一字符两条通道会开出两个不同名的滑块
    // （TeX 惯例上 ϕ 是 \varphi，但本应用「两通道同名同参」优先；\varphi 仍可用命令写）。
    [/φ/g, "\\phi "],
    [/ϕ/g, "\\phi "],
    [/ω/g, "\\omega "],
    [/Δ/g, "\\Delta "],
    [/δ/g, "\\delta "],
    [/λ/g, "\\lambda "],
    [/μ/g, "\\mu "],
    [/σ/g, "\\sigma "],
    [/α/g, "\\alpha "],
    [/β/g, "\\beta "],
    [/ε/g, "\\epsilon "],
    [/ζ/g, "\\zeta "],
    [/η/g, "\\eta "],
    [/ι/g, "\\iota "],
    [/κ/g, "\\kappa "],
    [/ν/g, "\\nu "],
    [/ξ/g, "\\xi "],
    [/ο/g, "\\omicron "],
    [/ρ/g, "\\rho "],
    [/ς/g, "\\varsigma "],
    [/τ/g, "\\tau "],
    [/υ/g, "\\upsilon "],
    [/χ/g, "\\chi "],
    [/ψ/g, "\\psi "],
    [/γ/g, "\\gamma "],
    [/Γ/g, "\\Gamma "],
    [/Θ/g, "\\Theta "],
    [/Λ/g, "\\Lambda "],
    [/Ξ/g, "\\Xi "],
    [/Π/g, "\\Pi "],
    [/Σ/g, "\\Sigma "],
    [/Υ/g, "\\Upsilon "],
    [/Φ/g, "\\Phi "],
    [/Χ/g, "\\Chi "],
    [/Ψ/g, "\\Psi "],
    [/Ω/g, "\\Omega "]
  ];
  var MAX_LEN = 4e3;
  function parseFormula(text, { mode = "auto", kind = "cartesian", role = "" } = {}) {
    if (!math) return { ok: false, error: { msg: "math.js 未加载" } };
    if (!KINDS[kind]) kind = "cartesian";
    const trimmed = (text || "").trim();
    if (!trimmed) return { ok: false, empty: true };
    if (trimmed.length > MAX_LEN) {
      return { ok: false, error: { msg: `公式太长（${trimmed.length} 字，上限 ${MAX_LEN} 字），请拆成更短的式子` } };
    }
    let effectiveMode = mode;
    if (mode === "auto") effectiveMode = isLatexLike(trimmed) ? "latex" : "plain";
    let converted;
    let bodyRef = "";
    let latexFaithful = false;
    let lhsLen = 0;
    try {
      const { body, lhsError } = stripLhs(trimmed, kind, role);
      if (lhsError) return { ok: false, error: { msg: lhsError.msg, source: "lhs" } };
      if (!body.trim()) return { ok: false, error: { msg: "等号右边是空的，请补上表达式" } };
      lhsLen = trimmed.length - body.length;
      bodyRef = body;
      const indep = KINDS[kind]?.indep || [];
      if (effectiveMode === "latex") {
        let pre = body.replace(/θ/g, "\\theta ");
        for (const [re, rep] of LATEX_UNI) pre = pre.replace(re, rep);
        latexFaithful = pre === body;
        converted = latexToMath(pre, { indep, kind });
      } else {
        converted = preprocessPlain(body, { indep, kind });
      }
    } catch (err) {
      if (err instanceof LatexError) {
        const raw = Number.isFinite(err.pos) ? err.pos : 0;
        const pos = Math.min(raw + (lhsLen || 0), Math.max(0, trimmed.length - 1));
        const relative = !!err.relative;
        const withPos = latexFaithful && !relative;
        return { ok: false, error: { msg: `LaTeX ${withPos ? `第 ${pos + 1} 个字符附近：` : ""}${err.message}`, source: "latex", pos: withPos ? pos : void 0 } };
      }
      return { ok: false, error: { msg: err.message } };
    }
    let ast;
    try {
      rejectPercentPlusMinus(converted);
    } catch (err) {
      return { ok: false, converted, error: { msg: err.message } };
    }
    const bareLogic = /(?<![A-Za-z0-9_])(not|xor)(?![A-Za-z0-9_])(?!\s*\()/.exec(converted);
    if (bareLogic) {
      return { ok: false, converted, error: { msg: logicErrorMsg(bareLogic[1], effectiveMode) } };
    }
    try {
      ast = math.parse(converted);
    } catch (err) {
      if (err instanceof RangeError) {
        return { ok: false, converted, error: { msg: describeCrash(err), source: "parse" } };
      }
      const col = converted === bodyRef && Number.isFinite(err.char) && err.char >= 0 ? err.char + lhsLen : null;
      const ch2 = col != null && col >= 1 && col <= trimmed.length ? `（第 ${col} 个字符附近）` : "";
      return { ok: false, converted, error: { msg: `${translateMathjsError(err.message)}${ch2}`, source: "parse" } };
    }
    let info;
    try {
      info = collectInfo(ast, kind, effectiveMode);
    } catch (err) {
      return { ok: false, converted, error: { msg: describeCrash(err), source: "parse" } };
    }
    if (info.err) return { ok: false, converted, error: { msg: info.err.msg } };
    if (info.fnParamNames.size) {
      const first = [...info.fnParamNames].sort()[0];
      return { ok: false, converted, error: { msg: `「${first}」是内置函数名：把它当参数用会与函数调用混淆，请给它换个名字（如 k、c）` } };
    }
    const fnErr = validateFunctions(info.fnNames);
    if (fnErr) return { ok: false, converted, error: { msg: fnErr } };
    const params = detectParams(info.symbols, kind);
    for (const p of params) {
      if (!paramNameOk(p)) {
        const shown = p.length > 24 ? p.slice(0, 24) + "…" : p;
        const why = p.length > PARAM_NAME_MAX ? `太长（超过 ${PARAM_NAME_MAX} 个字符）` : "含不支持的字符：只能用字母、数字、下划线（且不能以数字开头）";
        return { ok: false, converted, error: { msg: `参数名「${shown}」${why}，请改名` } };
      }
    }
    let fn, fallback = null, jit = null;
    try {
      jit = jitCompile(ast);
      if (jit) fn = (s, R2) => jit(s, R2 || RUNTIME);
      else {
        fallback = ast.compile();
        if (!fallback || typeof fallback.evaluate !== "function") {
          return { ok: false, converted, error: { msg: "这个表达式暂时无法编译", source: "compile" } };
        }
        fn = (_s) => fallback.evaluate(_s);
      }
    } catch (err) {
      return { ok: false, converted, error: { msg: describeCrash(err), source: "compile" } };
    }
    let latex = "";
    try {
      latex = astToLatex(ast, { vars: displayVarMap(kind) });
    } catch {
      latex = "";
    }
    return { ok: true, ast, fn, params, latex, converted, mode: effectiveMode, jit: !!jit };
  }
  function displayVarMap(kind) {
    if (kind === "polar" || kind === "parametric") return { t: "\\theta" };
    return {};
  }
  function runtime() {
    return RUNTIME;
  }
  function describeCrash(err) {
    if (err instanceof RangeError && /call stack/i.test(err.message || "")) {
      return "表达式过于复杂（嵌套太深），无法编译，请拆成更短的式子";
    }
    return err && err.message ? err.message : "表达式无法编译";
  }
  function translateMathjsError(msg) {
    if (/Undefined symbol/.test(msg)) return msg.replace(/Undefined symbol “(.+)”/, "未知符号 “$1”");
    if (/Undefined function/.test(msg)) return msg.replace(/Undefined function (.+)/, "未知函数 $1");
    if (/Unexpected part/.test(msg)) return "表达式中有多余内容";
    if (/^Syntax error in part "(.*)" \(char \d+\)$/.test(msg)) return `表达式中出现多余内容 "${/^Syntax error in part "(.*)" \(char/.exec(msg)[1]}"`;
    if (/Invalid left hand side/.test(msg)) return "等号左边只能是单个变量名（如 y = …）；式中的相等判断请写 ==";
    if (/Value expected/.test(msg)) return "缺少数值";
    if (/Unexpected operator/.test(msg)) return "运算符位置不对";
    if (/Parenthesis (.) expected/.test(msg)) return `缺少 “${msg.match(/Parenthesis (.) expected/)[1]}”`;
    if (/Unexpected end of expression/.test(msg)) return "表达式意外结束";
    if (/Empty expression/.test(msg)) return "表达式为空";
    if (/Invalid expression/.test(msg)) return "表达式无效";
    return `解析失败：${msg}`;
  }

  // src/app/presets-extra.js
  var TAU = Math.PI * 2;
  var EXTRA_PRESETS = [
    // ---------- 基础函数（直角坐标） ----------
    {
      id: "power-fn",
      title: "幂函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["x^{2}", "x^{3}", "x^{4}"],
      params: {},
      anim: { duration: 6 },
      // x 收到 ±2：x⁴ 在 ±2.5 处已经到 39，autoFit 按它定界后
      // x² 只剩画面底部一条线，三条曲线看不出「指数越大涨得越快」
      view: { xMin: -2, xMax: 2 }
    },
    {
      id: "exp-fn",
      title: "指数函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["a^{x}"],
      params: { a: { v: 2, min: 0.5, max: 3, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "log-fn",
      title: "对数函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\log_{a}(x)"],
      // 底数 a 的下限收到 1.05：a = 1 时对数没有定义（ln x / ln 1 → ±∞），
      // 滑块能停在 1.00 的话整条曲线会变成一片空白。a < 1 的递减情形见下一条
      params: { a: { v: 2, min: 1.05, max: 4, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: 0.05, xMax: 12 }
    },
    {
      id: "log-fn-dec",
      title: "对数函数（底数 < 1）",
      cat: "basic",
      kind: "cartesian",
      // 底数 a < 1 时曲线是减函数 —— 这是「换底数」最容易被忽略的一面。
      // 单独列一条，是因为底数 a 必须在 1 的两侧各占一条滑块，
      // 而 a = 1 无定义，两条混在一条里滑块一定会经过 1
      texts: ["\\log_{a}(x)"],
      params: { a: { v: 0.5, min: 0.2, max: 0.95, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: 0.05, xMax: 12 }
    },
    {
      id: "quadratic",
      title: "二次函数（抛物线）",
      cat: "basic",
      kind: "cartesian",
      texts: ["a x^{2} + b x + c"],
      params: {
        a: { v: 1, min: -2, max: 2, animOn: true },
        b: { v: 0, min: -4, max: 4 },
        c: { v: 0, min: -3, max: 3 }
      },
      anim: { duration: 6 },
      view: { xMin: -5, xMax: 5 }
    },
    {
      id: "poly-cubic",
      title: "三次多项式",
      cat: "basic",
      kind: "cartesian",
      texts: ["x^3 - a x"],
      params: { a: { v: 1.2, min: 0, max: 6, animOn: true } },
      anim: { duration: 7, loop: "pingpong" },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "linear-fn",
      title: "线性函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["a x + b"],
      params: { a: { v: 1, min: -3, max: 3, animOn: true }, b: { v: 0, min: -5, max: 5 } },
      anim: { duration: 6 },
      view: { xMin: -5, xMax: 5 }
    },
    {
      id: "trig-basic",
      title: "正弦与余弦",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\sin(x)", "\\cos(x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -7, xMax: 7 }
    },
    {
      id: "tan-half",
      title: "正切曲线",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\tan(a x)"],
      params: { a: { v: 1, min: 0.3, max: 3, animOn: true } },
      anim: { duration: 7, easing: "linear" },
      // yClip：窗口故意只收中间那一段 —— 正切的两条渐近线冲出画面才是重点，
      // 全收进窗口反而看不出「tan 在这里没有定义」
      yClip: true,
      view: { xMin: -2.6, xMax: 2.6, yMin: -4.6, yMax: 4.6, autoY: false }
    },
    {
      id: "inverse-trig",
      title: "反三角函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\arcsin(x)", "\\arccos(x)", "\\arctan(x)"],
      params: {},
      anim: { duration: 6 },
      // 窗口收到 [-1,1]：arcsin / arccos 在 |x|>1 处没有实数值，
      // 窗口开大了会有三成画面是空的（画布上看着像「曲线断了」）
      view: { xMin: -1, xMax: 1 }
    },
    {
      id: "arctan",
      title: "反正切函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\arctan(a x)"],
      params: { a: { v: 1, min: 0.2, max: 5, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -8, xMax: 8 }
    },
    {
      id: "sqrt-fn",
      title: "平方根函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\sqrt{x}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 10, yMin: -0.2, yMax: 3.4 }
    },
    {
      id: "cbrt-fn",
      title: "立方根函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\sqrt[3]{x}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -5, xMax: 5, yMin: -1.9, yMax: 1.9 }
    },
    {
      id: "abs-v",
      title: "绝对值（V 形折线）",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\left|x\\right|", "\\left|x - 2\\right|"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 6 }
    },
    {
      id: "reciprocal",
      title: "反比例函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\frac{a}{x}"],
      // 窗口从 x=0.4 起：x 更小时 a/x 会冲出画面（a 取上限 3 时）
      params: { a: { v: 1, min: 0.5, max: 3, animOn: true } },
      anim: { duration: 6 },
      // 不写死 y 窗口（autoY 跟着 a 走）：a 从 0.5 涨到 3 时 a/x 的高度差 6 倍，
      // 写死窗口的话低 a 时曲线只占画面底部一条线
      view: { xMin: 0.4, xMax: 4 }
    },
    {
      id: "rational",
      title: "有理函数",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\frac{x^2 - 1}{x^2 + 1}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -5, xMax: 5, yMin: -1.3, yMax: 1.3, autoY: false }
    },
    {
      id: "sqrt-quad",
      title: "双曲线上支",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\sqrt{x^2 + 1}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "rectify",
      title: "整流（斜坡函数）",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\max(0, x)", "\\min(0, x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "ceil-fn",
      title: "上取整（阶梯）",
      cat: "basic",
      kind: "cartesian",
      texts: ["\\lceil x \\rceil"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "triangle-wave",
      title: "三角波（折叠正弦）",
      cat: "basic",
      kind: "cartesian",
      // arcsin(sin x) 把一个正弦「折」成三角波：周期 2π
      // 幅度：arcsin(sin x) 本身是 ±π/2，除以 π/2（那个 2/π）归一化成 ±1
      texts: ["\\frac{2}{\\pi}\\arcsin(\\sin(x))"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -7, xMax: 7 }
    },
    // ---------- 微积分（直角坐标） ----------
    {
      id: "deriv-integral",
      title: "导数与原函数",
      cat: "calc",
      kind: "cartesian",
      // f(x) = 1 - cos x，它的导数是 sin x；而 x - sin x 是 1 - cos x 的原函数
      // （sin x 积分两次的结果）—— 求导与求原函数互为逆运算，三条曲线放在一起看
      texts: ["1 - \\cos(x)", "\\sin(x)", "x - \\sin(x)"],
      params: {},
      anim: { duration: 6 },
      // x 收到 4：x - sin x 在 x=7 时已到 6.34，autoY 会把窗口撑到 ±7，
      // 两条导数曲线（幅度 ±1~2）就被压成贴地的细线
      view: { xMin: -1, xMax: 4 }
    },
    {
      id: "second-deriv",
      title: "二阶导数（凹凸性）",
      cat: "calc",
      kind: "cartesian",
      // sin x 的二阶导是 -sin x：它与 sin x 的零点相同、符号相反，
      // 凹凸交替出现的那些点就是拐点
      texts: ["\\sin(x)", "-\\sin(x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -7, xMax: 7 }
    },
    {
      id: "tangent-secant",
      title: "切线与割线（中值定理）",
      cat: "calc",
      kind: "cartesian",
      // 中值定理：割线的斜率 (sin b − sin a)/(b − a) 恰好等于区间内某点的导数 cos c，
      // 即「割线与 c 点处的切线平行」。所以切线必须画在 c 上，
      // 而 c = arccos((sin b − sin a)/(b − a))（由 cos c = 割线斜率 反解）。
      // 画在端点 a 上是另一条切线 —— 它与割线并不平行，定理就讲不成了。
      // 三条线一起看：sin x 的曲线、过 (a,sin a)(b,sin b) 的割线、
      // 以及与割线平行、贴在曲线上的那条切线。
      texts: [
        "\\sin(x)",
        "\\frac{\\sin(b) - \\sin(a)}{b - a}(x - a) + \\sin(a)",
        "\\sin(\\arccos(\\frac{\\sin(b) - \\sin(a)}{b - a})) + \\cos(\\arccos(\\frac{\\sin(b) - \\sin(a)}{b - a}))(x - \\arccos(\\frac{\\sin(b) - \\sin(a)}{b - a}))"
      ],
      params: {
        a: { v: 0.6, min: -1.4, max: 1.4, animOn: true },
        b: { v: 2.2, min: 1.6, max: 3, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: -2, xMax: 4 }
    },
    {
      id: "func-inverse",
      title: "函数与反函数",
      cat: "calc",
      kind: "cartesian",
      texts: ["\\sin(x)", "\\arcsin(x)"],
      params: {},
      anim: { duration: 6 },
      // 窗口开成近似正方形 [-1.6, 1.6]：「互为反函数」讲的是两条曲线关于
      // y = x 对称，要看出这一点，x、y 两个方向得同时看到 sin 的整个值域
      // （±1.57）与 arcsin 的定义域（±1）—— 只截 [-1,1] 时两条曲线挤在
      // 一角，对称关系完全看不出来
      view: { xMin: -1.6, xMax: 1.6 }
    },
    {
      id: "taylor-sin",
      title: "正弦的泰勒逼近",
      cat: "calc",
      kind: "cartesian",
      texts: ["x - \\frac{x^3}{6} + \\frac{x^5}{120}", "\\sin(x)"],
      params: {},
      anim: { duration: 6 },
      // yClip：泰勒多项式在 |x| 大于 4 处发散冲出画面 —— 那正是这个例子的看点
      yClip: true,
      // x 收到 ±6：多项式要到 |x| ≈ 4.3 才冲出 y=±2.6 的窗口，
      // 只收到 ±4 的话整条曲线从头到尾都在画面里，「发散」根本看不到
      view: { xMin: -6, xMax: 6, yMin: -2.6, yMax: 2.6, autoY: false }
    },
    {
      id: "taylor-exp",
      title: "e^x 的泰勒逼近",
      cat: "calc",
      kind: "cartesian",
      // 泰勒级数从常数项 1 开始：1、1+x、1+x+x²/2、1+x+x²/2+x³/6 …
      // （此前从 x 起步，少了常数项，画的是 e^x − 1 的部分和）
      texts: ["1", "1 + x", "1 + x + \\frac{x^{2}}{2}", "1 + x + \\frac{x^{2}}{2} + \\frac{x^{3}}{6}", "e^{x}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -3, xMax: 3, yMin: -6, yMax: 22, autoY: false }
    },
    {
      id: "taylor-cos",
      title: "余弦的泰勒逼近",
      cat: "calc",
      kind: "cartesian",
      texts: ["1 - \\frac{x^{2}}{2} + \\frac{x^{4}}{24} - \\frac{x^{6}}{720}", "\\cos(x)"],
      params: {},
      anim: { duration: 6 },
      // yClip：泰勒多项式在 |x| 大于 4 处发散冲出画面 —— 那正是这个例子的看点
      yClip: true,
      // x 收到 ±6：多项式在 ±4 以内始终待在 y=±2.6 里（最大 |p| ≈ 2.0），
      // 收不到 ±6 就看不到发散的那一段
      view: { xMin: -6, xMax: 6, yMin: -2.6, yMax: 2.6 }
    },
    {
      id: "taylor-log",
      title: "ln(1+x) 的泰勒逼近",
      cat: "calc",
      kind: "cartesian",
      texts: ["x - \\frac{x^{2}}{2} + \\frac{x^{3}}{3} - \\frac{x^{4}}{4}", "\\ln(1 + x)"],
      params: {},
      anim: { duration: 6 },
      // yClip：级数只在 |x| < 1 收敛，x 稍大就发散 —— 收敛半径是这一幕的重点
      yClip: true,
      // x 下限收到 -0.95：ln(1+x) 在 x ≤ -1 处没有实数值，
      // 留 -1.2 会让真值曲线左边缺一段（看着像断线）；
      // 上限 2.4：级数从这里开始往下冲出画面，发散的过程看得见
      view: { xMin: -0.95, xMax: 2.4, yMin: -2.6, yMax: 1.4 }
    },
    {
      id: "binomial-thm",
      title: "二项式定理",
      cat: "calc",
      kind: "cartesian",
      // (1+x)^n 的 n 次幂与它的一阶展开 1 + n x 并排：n 小的时候两者贴合
      texts: ["\\left(1 + x\\right)^{n}", "1 + n x"],
      // n 的初值取 2：n=1 时两条曲线完全重合（(1+x)¹ ≡ 1+x），
      // 载入预设看到的是两条一模一样的线，定理反而看不出来
      params: { n: { v: 2, min: 0.5, max: 6, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -0.9, xMax: 2 }
    },
    {
      id: "equiv-inf",
      title: "极限：余弦的等价无穷小",
      cat: "calc",
      kind: "cartesian",
      // x → 0 时 (1 - cos x)/x² → 1/2。x = 0 处原式是 0/0（画出来是个洞），
      // 而这个洞恰好落在极限点上 —— 用 cases 把 x=0 处的值补成极限值 1/2，
      // 曲线才连得上（采样点数为奇数时 x=0 正好是个采样点，洞会露出来）
      texts: ["\\begin{cases} \\frac{1}{2} & \\text{若 } x = 0 \\\\ \\frac{1 - \\cos(x)}{x^{2}} & \\text{否则} \\end{cases}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -6, xMax: 6 }
    },
    {
      id: "deriv-exp-log",
      title: "导数：exp 与 log",
      cat: "calc",
      kind: "cartesian",
      // (e^x)' = e^x（自己导自己）；(ln x)' = 1/x
      texts: ["e^{x}", "\\frac{1}{x}"],
      params: {},
      anim: { duration: 6 },
      // x 上限收到 2.5：e^x 到 5 时已到 148，autoY 把窗口撑到 ±160，
      // 1/x 那条（幅度 ≤3.3）就被压成一条贴地的平线
      view: { xMin: 0.3, xMax: 2.5 }
    },
    {
      id: "curvature",
      title: "曲率公式",
      cat: "calc",
      kind: "cartesian",
      // 抛物线 y = x² 的曲率 κ = 2/(1 + 4x²)^{3/2}：顶点最弯，两边趋于平直
      texts: ["\\frac{2}{\\left(1 + 4x^{2}\\right)^{3/2}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "deriv-power",
      title: "幂函数的导数",
      cat: "calc",
      kind: "cartesian",
      // d/dx(a·xⁿ) = a·n·xⁿ⁻¹ —— 系数 a 和幂次 n 都要带；
      // 少了 n 那条曲线画的是 a·xⁿ⁻¹，看着像但不是导数
      texts: ["a n x^{n - 1}", "a x^{n}"],
      params: { a: { v: 2, min: 0.5, max: 4 }, n: { v: 3, min: 1, max: 6, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.2, xMax: 5 }
    },
    // ---------- 化学与生物（直角坐标） ----------
    {
      id: "michaelis-menten",
      title: "酶动力学（Michaelis-Menten）",
      cat: "chem",
      kind: "cartesian",
      // v = V·[S]/(K + [S])：底物浓度趋于饱和，最大反应速率是 V
      texts: ["\\frac{V x}{K + x}"],
      params: { V: { v: 1, min: 0.2, max: 3, animOn: true }, K: { v: 1, min: 0.2, max: 5, animOn: true } },
      anim: { duration: 7 },
      // y 交给 autoY：饱和值就是 V（上限 3），写死 ±3.2 的窗口时初值 V=1
      // 的曲线只占画面底部三分之一
      view: { xMin: 0, xMax: 12 }
    },
    {
      id: "arrhenius",
      title: "Arrhenius 方程（速率-温度）",
      cat: "chem",
      kind: "cartesian",
      // k ∝ e^(-E/RT)：横轴是绝对温度 T（K），0.008314 是 R = 8.314 J/(mol·K)
      // 换算到 kJ/(mol·K) 后的值，E 是活化能（kJ/mol）
      texts: ["e^{-E / (0.008314 x)}"],
      params: { E: { v: 5, min: 1, max: 10, animOn: true } },
      anim: { duration: 7 },
      // y 交给 autoY：E=5 时 k 只有 0.05~0.37，窗口开到 ±1 的话曲线贴在底边
      view: { xMin: 200, xMax: 600 }
    },
    {
      id: "buffer-ph",
      title: "缓冲公式（Henderson-Hasselbalch）",
      cat: "chem",
      kind: "cartesian",
      // pH = pKa + log([碱]/[酸])：比值差 10 倍，pH 就差 1
      // 参数名用单字母 K（pKa）：LaTeX 通道里裸写的多字母词会按「字母并置＝乘积」
      // 拆开（pKa → p·K·a），想用多字母名得写成 \命令 或含 e/i 的名字
      texts: ["\\log_{10}(x) + K"],
      params: { K: { v: 7.4, min: 2, max: 12, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.01, xMax: 100, yMin: -3, yMax: 14 }
    },
    {
      id: "vanthoff",
      title: "渗透压与浓度（范特霍夫）",
      cat: "chem",
      kind: "cartesian",
      // π = cRT：浓度 c 线性影响渗透压，R 是气体常数、T 是绝对温度
      // 纵轴画的是渗透压本身（cRT），所以公式是 R·T·x —— 不要再乘一个 π：
      // 那个 π 是渗透压这个物理量的符号，不是数学常量 3.14159。
      // 此前写成 \pi R T x，纵轴数值整整大了 3.14 倍
      // （R=0.082、T=310、c=1 时画出来是 79.9，实际渗透压是 25.4）
      texts: ["R T x"],
      params: { R: { v: 0.082, min: 0.02, max: 0.2 }, T: { v: 310, min: 250, max: 400, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 5 }
    },
    {
      id: "lambda-freq",
      title: "波长与频率",
      cat: "chem",
      kind: "cartesian",
      // c = λν：波长越短，频率越高。
      // 横轴 x 是波长（单位 10⁻⁷ m），纵轴是频率（单位 10¹⁴ Hz），
      // 所以 x = 5、c = 3 对应的就是可见光里波长 500 nm、频率 6×10¹⁴ Hz 那一片
      texts: ["\\frac{c}{x}"],
      params: { c: { v: 3, min: 1, max: 6, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 1, xMax: 10, yMin: -0.1, yMax: 6.2 }
    },
    {
      id: "ph-scale",
      title: "pH 与氢离子浓度",
      cat: "chem",
      kind: "cartesian",
      texts: ["10^{-x}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 14, yMin: -0.05, yMax: 1.05 }
    },
    {
      id: "hill-curve",
      title: "氧解离曲线（Hill 方程）",
      cat: "chem",
      kind: "cartesian",
      // 氧饱和度 = x^n/(x^n + P50^n)：n 是协同性，n 越大曲线越陡
      texts: ["\\frac{x^{n}}{x^{n} + P^{n}}"],
      params: { n: { v: 2.5, min: 1, max: 5, animOn: true }, P: { v: 27, min: 5, max: 60, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 100, yMin: -0.05, yMax: 1.05 }
    },
    {
      id: "pop-growth-rate",
      title: "种群净增长（逻辑斯蒂速率）",
      cat: "chem",
      kind: "cartesian",
      // dN/dt = r·N·(1 - N/K)：增长最快点在 N = K/2
      texts: ["r x \\left(1 - \\frac{x}{K}\\right)"],
      params: { r: { v: 1, min: 0.1, max: 3, animOn: true }, K: { v: 100, min: 20, max: 200 } },
      anim: { duration: 7 },
      // K 的上限收到 200：增长最快点在 N = K/2，K = 500 时那个点在 N = 250
      // （画面外），整条曲线退化成一条单调上升的直线，logistic 的 S 形就没了
      view: { xMin: 0, xMax: 120 }
    },
    {
      id: "drug-kinetics",
      title: "药物浓度-时间（一室模型）",
      cat: "chem",
      kind: "cartesian",
      // 口服给药的一室模型：C(t) = D·κ/(κ−k)·(e^{−kx} − e^{−κx})
      // （吸收速率 κ 大于消除速率 k，浓度先升后降）
      // 前因子必须是 κ/(κ−k)：此前写成 D/k，峰值整整高了 4 倍，
      // 而且 k → 0 时会发散（标准式在 k → 0 时收敛到 D(1−e^{−κt})）
      texts: ["\\frac{D \\kappa}{\\kappa - k}\\left(e^{-k x} - e^{-\\kappa x}\\right)"],
      params: {
        D: { v: 100, min: 20, max: 400 },
        k: { v: 0.2, min: 0.05, max: 0.5, animOn: true },
        kappa: { v: 1, min: 0.6, max: 2, animOn: true }
      },
      anim: { duration: 8 },
      view: { xMin: 0, xMax: 30 }
    },
    // ---------- 经济与金融（直角坐标） ----------
    {
      id: "compound-int",
      title: "复利",
      cat: "econ",
      kind: "cartesian",
      // 本金按 (1+r)^n 增长；r 取上限 0.2 时 20 期是 38.3 倍
      texts: ["\\left(1 + r\\right)^{x}"],
      params: { r: { v: 0.05, min: 0, max: 0.2, animOn: true } },
      anim: { duration: 7 },
      // 不写死 y 窗口（autoY 跟着 r 走）：r 从 0 涨到 0.2 时曲线的高度
      // 差 40 倍，写死窗口的话低 r 时曲线只占画面底部一条线
      view: { xMin: 0, xMax: 20 }
    },
    {
      id: "compound-cont",
      title: "连续复利",
      cat: "econ",
      kind: "cartesian",
      texts: ["e^{r x}"],
      params: { r: { v: 0.05, min: 0, max: 0.25, animOn: true } },
      anim: { duration: 7 },
      // 同「复利」：autoY 跟着 r 走，r 涨到 0.25 时曲线高 148 倍
      view: { xMin: 0, xMax: 20 }
    },
    {
      id: "annuity-pv",
      title: "年金现值",
      cat: "econ",
      kind: "cartesian",
      // 等额年金的现值：(1 - (1+r)^-n)/r；r 越小，n 越大，现值越接近 n
      texts: ["\\frac{1 - (1 + r)^{-x}}{r}"],
      params: { r: { v: 0.05, min: 0.01, max: 0.15, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 1, xMax: 30, yMin: 0, yMax: 30 }
    },
    {
      id: "gordon-model",
      title: "戈登增长模型（永续增长）",
      cat: "econ",
      kind: "cartesian",
      // P = D/(r - g)：折现率 r 越接近增长率 g，估值越趋于无穷
      texts: ["\\frac{D}{x - g}"],
      params: { D: { v: 2, min: 0.5, max: 5 }, g: { v: 0.02, min: 5e-3, max: 0.03, animOn: true } },
      anim: { duration: 7 },
      // g 的上限收到 0.03：g 逼近 x 的下限时 D/(x−g) 会甩成一根竖墙，
      // 把整条曲线压扁（g=0.04 时 x=0.05 处的值是 200）
      view: { xMin: 0.05, xMax: 0.25 }
    },
    {
      id: "bond-price",
      title: "债券定价（贴现）",
      cat: "econ",
      kind: "cartesian",
      texts: ["\\frac{C}{(1 + r)^{x}}"],
      params: { C: { v: 100, min: 10, max: 500 }, r: { v: 0.05, min: 0.01, max: 0.15, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 30 }
    },
    {
      id: "keynes-cons",
      title: "凯恩斯消费函数",
      cat: "econ",
      kind: "cartesian",
      // 消费 C = A + B·Y 与 45° 线的交点就是均衡产出
      texts: ["A + B x", "x"],
      params: { A: { v: 1, min: 0, max: 2 }, B: { v: 0.8, min: 0.2, max: 0.85, animOn: true } },
      anim: { duration: 7 },
      // 均衡产出 Y* = A/(1−B)：A 上限 5、B 上限 0.95 时 Y* 能到 100，
      // 交点直接飞出画面。A/B 的上限收到 2 / 0.85（Y* ≤ 13.3），x 收到 15
      view: { xMin: 0, xMax: 15 }
    },
    {
      id: "lorenz-curve",
      title: "洛伦兹曲线（不平等）",
      cat: "econ",
      kind: "cartesian",
      // L(p) = p^a/(p^a + (1-p)^a)：a=1 是完全平等，a 越大越不平等
      texts: ["\\frac{x^{a}}{x^{a} + (1 - x)^{a}}", "x"],
      // 初值取 1.8：a=1 时 L(x) ≡ x，两条曲线完全重合（完全平等），
      // 载入预设看到的是一条线，看不出「洛伦兹曲线在等分线下方」
      params: { a: { v: 1.8, min: 1, max: 4, animOn: true } },
      anim: { duration: 7 },
      // a 的下限取 1（而不是 0.5）：a < 1 时洛伦兹曲线会跑到 45° 等分线的
      // 上方，与「洛伦兹曲线 = 更不平等」的叙事正好相反。真实的洛伦兹曲线
      // 必在等分线下方
      view: { xMin: 0.01, xMax: 0.99, yMin: -0.05, yMax: 1.05 }
    },
    {
      id: "cobb-douglas",
      title: "柯布-道格拉斯生产函数",
      cat: "econ",
      kind: "cartesian",
      // Y = A·x^b：产出随投入递增（b>0）、边际报酬递减
      // 注意规模报酬：把投入整体乘以 λ，产出乘以 λ^b。
      // b < 1 时 λ^b < λ，所以规模报酬是「递减」而不是递增
      // （不减的规模报酬要求 b ≥ 1，而本预设把 b 限制在 0.1~0.9）
      texts: ["A x^{b}"],
      params: { A: { v: 1, min: 0.2, max: 3 }, b: { v: 0.3, min: 0.1, max: 0.9, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 10 }
    },
    {
      id: "cost-curves",
      title: "边际成本与平均成本",
      cat: "econ",
      kind: "cartesian",
      // TC = F + c·x²/2，于是 MC = c·x、AC = F/x + c·x/2：
      // 平均成本先降后升（U 形），谷底 x = √(2F/c) 处 MC 正好穿过 AC
      // （此前 MC 写成常数 c、AC 写成 F/x + c —— 那条 AC 单调递减，
      // 永远升不回来，也永远与 MC 不相交，经典的 U 形图根本没出现）
      texts: ["c x", "\\frac{F}{x} + \\frac{c x}{2}"],
      params: { c: { v: 2, min: 0.5, max: 5, animOn: true }, F: { v: 4, min: 1, max: 10, animOn: true } },
      anim: { duration: 7 },
      // y 交给 autoY：MC = c·x 在 x=10 处能到 50（上限档），
      // 写死窗口的话初值下两条线都缩在画面底部
      view: { xMin: 0.5, xMax: 10 }
    },
    {
      id: "supply-demand",
      title: "供给与需求",
      cat: "econ",
      kind: "cartesian",
      // 两条线的交点就是均衡点：A 抬高（需求整体上移）时，
      // 均衡价格与均衡数量同时上升 —— 解 1+x = A−2x 得 x* = (A−1)/3、P* = 1+x*
      texts: ["1 + x", "A - 2x"],
      params: { A: { v: 8, min: 8, max: 12, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 5, yMin: -2.5, yMax: 12.5 }
    },
    // ---------- 数学与定理（补充） ----------
    {
      id: "math-constants",
      title: "数学常数",
      cat: "math",
      kind: "cartesian",
      // π、e、黄金比 φ、√2 画成四条水平线：一眼看出它们各自落在哪
      texts: ["\\pi", "e", "\\frac{1 + \\sqrt{5}}{2}", "\\sqrt{2}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1, xMax: 1, yMin: 1.3, yMax: 3.3 }
    },
    {
      id: "riemann-zeta",
      title: "黎曼 ζ 函数（部分和）",
      cat: "math",
      kind: "cartesian",
      // ζ(x) = Σ_{n≥1} 1/n^x（取前四项）：第一项是 n=1 的 1/1^x = 1，
      // 别写成 1/x² —— 那是把首项的下标错开了（ζ(2) 会算成 0.67，真值 1.64）
      texts: ["1 + \\frac{1}{2^{x}} + \\frac{1}{3^{x}} + \\frac{1}{4^{x}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 1.5, xMax: 10, yMin: -0.05, yMax: 1.8 }
    },
    {
      id: "bessel-j0",
      title: "贝塞尔函数 J₀（截断级数）",
      cat: "math",
      kind: "cartesian",
      // J₀(x) = Σ (-1)^k (x²/4)^k / (k!)² —— 取到 k=6 的截断
      texts: ["1 - \\frac{x^{2}}{4} + \\frac{x^{4}}{64} - \\frac{x^{6}}{2304} + \\frac{x^{8}}{147456} - \\frac{x^{10}}{14745600} + \\frac{x^{12}}{2123366400}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -3.5, xMax: 3.5, yMin: -0.55, yMax: 1.15 }
    },
    {
      id: "newton-sqrt2",
      title: "牛顿迭代求 √2",
      cat: "math",
      kind: "cartesian",
      // x_{n+1} = (x + 2/x)/2：不管初值落在哪，一条几轮就压到 √2
      // 第二条是 y = x：牛顿迭代的不动点就是它与对角线的交点（x = √2）
      texts: ["\\frac{1}{2}\\left(x + \\frac{2}{x}\\right)", "x"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0.3, xMax: 4, yMin: -0.2, yMax: 4.2 }
    },
    {
      id: "fixed-point",
      title: "不动点迭代（黄金比）",
      cat: "math",
      kind: "cartesian",
      // x_{n+1} = 1 + 1/x 的不动点正是黄金比 φ = (1+√5)/2
      texts: ["\\frac{1 + x}{x}", "\\frac{1 + \\sqrt{5}}{2}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0.2, xMax: 8, yMin: 0.5, yMax: 7 }
    },
    // ---------- 物理（补充） ----------
    {
      id: "infinite-well",
      title: "一维无限深势阱",
      cat: "physics",
      kind: "cartesian",
      // 定态波函数 ψ_n ∝ sin(nπx/L)：阱壁是波函数为零的边界
      texts: ["\\sin(n \\pi x)"],
      params: { n: { v: 1, min: 1, max: 6, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 1, yMin: -1.2, yMax: 1.2 }
    },
    {
      id: "standing-wave",
      title: "驻波（行波叠加）",
      cat: "physics",
      kind: "cartesian",
      // 两个反向行波叠加出驻波：包络不动，节点位置固定
      // （第三条是叠加结果 2·sin(x)·cos(k)，驻波本身一眼可见）
      texts: ["\\sin(x + k)", "\\sin(x - k)", "2 \\sin(x) \\cos(k)"],
      params: { k: { v: 1, min: 0.2, max: 6, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -20, xMax: 20 }
    },
    {
      id: "pendulum-phase",
      title: "单摆的相位轨迹",
      cat: "physics",
      kind: "parametric",
      // 相平面 (θ, ω)：摆角 θ(t) = a·cos(t)，角速度 ω(t) = −a·sin(t)，
      // 于是轨迹是一个绕原点的椭圆 —— 这是小角度下简谐近似的写法
      // （真实单摆的相轨迹不是椭圆）。θ 是自变量 t，不能拿来当参数名 —— 用 a
      texts: ["a \\cos(t)", "-a \\sin(t)"],
      // 初值取 0.9：半径 0.6 的圆在 ±1.3 的窗口里只占一半，缩在中间
      params: { a: { v: 0.9, min: 0.1, max: 1.2, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, TAU * 2],
      view: { xMin: -1.25, xMax: 1.25, yMin: -1.25, yMax: 1.25 }
    },
    {
      id: "single-slit",
      title: "单缝衍射",
      cat: "physics",
      kind: "cartesian",
      // I ∝ (sin(ax)/ax)²：中央主瓣最亮，两侧明暗相间
      // （x = 0 处是 0/0，用 cases 补成极限值 1，否则主瓣正中留个洞）
      texts: ["\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\left(\\frac{\\sin(a x)}{a x}\\right)^{2} & \\text{否则} \\end{cases}"],
      params: { a: { v: 1, min: 0.3, max: 3, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -10, xMax: 10, yMin: -0.1, yMax: 1.2 }
    },
    {
      id: "double-slit",
      title: "双缝干涉",
      cat: "physics",
      kind: "cartesian",
      // 两缝到屏上各点的路径差随位置线性增长，δ 就是「每单位距离的相位差」：
      //   cos(x) + cos(x + δx) = 2·cos(δx/2)·cos(x + δx/2)
      // 包络的零点间距 = 2π/δ —— δ 越大（缝距越大）条纹越密，δ → 0 时两波
      // 完全同相、看不到条纹。
      // （此前写的是 cos(x)+cos(x+δ)：相位差是常数，条纹间距恒为 2π，
      //  δ 只会改整体振幅（δ=π 时两波完全相消），与「条纹疏密」无关）
      texts: ["\\cos(x) + \\cos(x + \\delta x)"],
      params: { delta: { v: 1, min: 0.5, max: 3.14, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -12, xMax: 12 }
    },
    {
      id: "planck-law",
      title: "普朗克黑体辐射",
      cat: "physics",
      kind: "cartesian",
      // B(ν,T) ∝ ν³/(e^{ν/T}-1)：这是「按频率 ν」写的普朗克公式
      // （按波长 λ 写是 λ⁻⁵·(e^{hc/λkT}-1)⁻¹，两者等价但峰值移动方向相反）
      // 这里横轴是频率：T 越大峰值 ν 越大（实测 T=0.5/1/2.5 时峰在 1.41/2.82/7.05），
      // 对应的波长 λ = c/ν 反而变短 —— 「温度越高，峰值向短波方向移」仍然成立
      texts: ["\\frac{x^{3}}{e^{x/T} - 1}"],
      params: { T: { v: 1, min: 0.5, max: 2.5, animOn: true } },
      anim: { duration: 7 },
      // 不写死 y 窗口（autoY 跟着 T 走）：峰值随 T 从 0.18 涨到 22，
      // 写死窗口的话低 T 时曲线只占画面底部一条线
      view: { xMin: 0.5, xMax: 12 }
    },
    {
      id: "ho-wavefn",
      title: "量子谐振子波函数",
      cat: "physics",
      kind: "cartesian",
      // n = 0 与 n = 1 的定态：基态没有节点，第一激发态在原点有一个节点
      texts: ["\\frac{1}{\\pi^{1/4}}e^{-x^{2}/2}", "\\frac{\\sqrt{2}x}{\\pi^{1/4}}e^{-x^{2}/2}"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -5, xMax: 5 }
    },
    {
      id: "damped-spiral",
      title: "阻尼振子相图（螺旋收敛）",
      cat: "physics",
      kind: "parametric",
      // 相平面上，阻尼振动是一条螺旋线：振幅逐圈变小，最后停在原点
      texts: ["e^{-a t}\\cos(t)", "e^{-a t}\\sin(t)"],
      params: { a: { v: 0.3, min: 0.05, max: 1, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, 12],
      // 窗口偏到螺旋线所在的 +x 一侧：曲线实际只占 x∈[-0.41,1]、y∈[-0.25,0.65]；
      // a 取下限时螺旋更靠外（x∈[-0.86,1]、y∈[-0.79,0.93]），窗口要包得住那一档
      view: { xMin: -0.9, xMax: 1.15, yMin: -0.95, yMax: 0.95 }
    },
    // ---------- 计算机科学（补充） ----------
    {
      id: "cache-hit",
      title: "缓存：至少命中一次的概率",
      cat: "cs",
      kind: "cartesian",
      // 访问 n 次、单次命中率 p：至少命中一次的概率 1 - (1-p)^n
      // （注意这不是「命中率」本身 —— 命中率恒为 p，期望命中次数是 px）
      texts: ["1 - (1 - p)^{x}"],
      params: { p: { v: 0.2, min: 0.05, max: 0.9, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 30, yMin: -0.05, yMax: 1.05 }
    },
    {
      id: "net-transfer",
      title: "网络传输时间",
      cat: "cs",
      kind: "cartesian",
      // 总耗时 = (包头 S + 数据 D·x) / 带宽 B
      // （x 是数据单元数，D 是每单元的数据量：一条消息只付一次包头）
      texts: ["\\frac{S + D x}{B}"],
      params: {
        S: { v: 100, min: 0, max: 2e3, animOn: true },
        D: { v: 40, min: 1, max: 500 },
        B: { v: 100, min: 1, max: 1e3 }
      },
      anim: { duration: 7 },
      // 动画动的是 S 而不是 B：B 只是把整条曲线同比缩放，而 y 窗口是 autoY
      // （也跟着同比缩放），动画播起来画面一模一样；包头占比变了，
      // 曲线才真的换了个形状
      view: { xMin: 0, xMax: 50 }
    },
    {
      id: "recursion-blowup",
      title: "递归的指数爆炸",
      cat: "cs",
      kind: "cartesian",
      // 朴素递归的调用次数是 2^n，与线性做法天差地别
      texts: ["2^{x}", "x"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 12, yMin: -2, yMax: 4200 }
    },
    {
      id: "gradient-descent",
      title: "梯度下降轨迹",
      cat: "cs",
      kind: "parametric",
      // 带动量的梯度下降在 y = x²/2 上的相图（画的是 (x_k, x_{k-1})）：
      //   v_{k+1} = β·v_k − η·x_k，x_{k+1} = x_k + v_{k+1}
      //   ⇒ x_{k+1} = (1+β−η)·x_k − β·x_{k-1}
      // 取 β = η = 1/2 时特征根是 (1±i)/2：每步绕原点转 45°、同时缩到 1/√2，
      // 于是相图画出一条螺旋线，螺旋着收进极小点 (0,0)
      // 闭式解（t 为迭代步数）：
      //   x_k   = 2^(−t/2)·(cos(πt/4) + sin(πt/4))
      //   x_{k−1} = 2·2^(−t/2)·sin(πt/4)
      // （与逐步递推核对过，最大偏差 1.1e-16）
      //
      // 此前写的是 cos(t)e^{−t}, sin(t)e^{−t}：那只是任意一条阻尼螺旋，
      // 不是任何梯度下降的轨迹（注释说的「在 y=x² 上做梯度下降」与公式无关）
      texts: [
        "2^{-t / 2}\\left(\\cos(\\frac{\\pi t}{4}) + \\sin(\\frac{\\pi t}{4})\\right)",
        "2 \\cdot 2^{-t / 2} \\sin(\\frac{\\pi t}{4})"
      ],
      params: {},
      anim: { duration: 8 },
      tDomain: [0, 8],
      // 螺旋的半径从 1 缩到 0.06，窗口按它包住（x、y 的取值范围都是 ±1.1）
      view: { xMin: -0.4, xMax: 1.2, yMin: -0.4, yMax: 1.2 }
    },
    // ---------- 特殊函数与分段（补充） ----------
    {
      id: "sign-fn",
      title: "符号函数",
      cat: "special",
      kind: "cartesian",
      texts: ["\\operatorname{sign}(x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4, yMin: -1.3, yMax: 1.3 }
    },
    {
      id: "heaviside",
      title: "单位阶跃",
      cat: "special",
      kind: "cartesian",
      // (1 + sign x)/2：sign(0) = 0，所以 x = 0 处取 1/2 ——
      // 这是 H(0) = 1/2 的对称约定，不是 bug
      texts: ["\\frac{1 + \\operatorname{sign}(x)}{2}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4, yMin: -0.2, yMax: 1.2 }
    },
    {
      id: "soft-step",
      title: "平滑阶跃（tanh）",
      cat: "special",
      kind: "cartesian",
      // k 越大越接近真正的阶跃：数字电路里用它替代不连续的开关
      texts: ["\\frac{1 + \\tanh(k x)}{2}"],
      params: { k: { v: 1, min: 0.2, max: 5, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -6, xMax: 6, yMin: -0.05, yMax: 1.05 }
    },
    {
      id: "factorial",
      title: "阶乘（含插值）",
      cat: "special",
      kind: "cartesian",
      texts: ["x!"],
      params: {},
      anim: { duration: 6 },
      // yClip：阶乘增长极快，x=6.5 已经到 1871 —— 冲出画面正是「增长有多快」的演示
      yClip: true,
      // x 下限取 0：math.js 的 x! 在 x < 0 时直接抛错（负数没有阶乘），
      // 留 -0.6 会让左边一小段是空白，看着像曲线断了一截。
      // 「含插值」指 Γ(x+1) 在非整数处的延拓，对 x ≥ 0 才成立
      view: { xMin: 0, xMax: 6.5, yMin: 0.5, yMax: 130, autoY: false }
    },
    {
      id: "gamma-fn",
      title: "Γ 函数",
      cat: "special",
      kind: "cartesian",
      texts: ["\\Gamma(x / 2 + 1)"],
      params: {},
      anim: { duration: 6 },
      // yClip：Γ 在 x=-2 处有极点，两侧的分支冲出画面是函数本身的性质
      yClip: true,
      // y 下限收到 -6：负分支最深只到 -3.54（x ≈ -3），原来的 -3.2
      // 把整条负分支切没了；上限 12 就够（正分支最大 Γ(4) = 6）
      view: { xMin: -4, xMax: 6, yMin: -6, yMax: 12, autoY: false }
    },
    {
      id: "smooth-min",
      title: "光滑下界",
      cat: "special",
      kind: "cartesian",
      texts: ["\\frac{x - \\sqrt{x^2 + s^2}}{2}"],
      params: { s: { v: 1, min: 0.1, max: 4, animOn: true } },
      anim: { duration: 6 },
      // 不要用 loop:'pingpong'：单程折返的取值范围是「当前值 ↔ 上限」，
      // s 只会走到 [1,4]，而 s → 0 逼近硬折角 min(x,0) 恰恰是这条最该看的
      view: { xMin: -6, xMax: 6, yMin: -7, yMax: 1, autoY: false }
    },
    // ---------- 信号与波动（补充） ----------
    {
      id: "square-wave",
      title: "方波（符号正弦）",
      cat: "signals",
      kind: "cartesian",
      texts: ["\\operatorname{sign}(\\sin(x))"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -8, xMax: 8, yMin: -1.2, yMax: 1.2 }
    },
    {
      id: "hann-window",
      title: "汉宁窗",
      cat: "signals",
      kind: "cartesian",
      // 频谱分析里的窗函数：两端压到 0，减小频谱泄漏
      texts: ["\\frac{1 - \\cos(\\pi x)}{2}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 2, yMin: -0.05, yMax: 1.05 }
    },
    {
      id: "tri-pulse",
      title: "三角脉冲",
      cat: "signals",
      kind: "cartesian",
      texts: ["\\max(0, 1 - \\left|x\\right|)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -3, xMax: 3, yMin: -0.05, yMax: 1.05 }
    },
    // ---------- 经典曲线（补充） ----------
    {
      id: "ellipse-param",
      title: "椭圆（参数方程）",
      cat: "curves",
      kind: "parametric",
      texts: ["a\\cos(t)", "b\\sin(t)"],
      params: { a: { v: 2, min: 0.5, max: 3, animOn: true }, b: { v: 1, min: 0.3, max: 2, animOn: true } },
      anim: { duration: 7 },
      tDomain: [0, TAU],
      view: { xMin: -3.2, xMax: 3.2, yMin: -2.2, yMax: 2.2 }
    },
    {
      id: "cathcart",
      title: "卡特林曲线",
      cat: "curves",
      kind: "parametric",
      // x = cos t/cosh t，y = sin t/cosh t
      // 半径 r = √(x²+y²) = 1/cosh t = sech t：t → ±∞ 时 r → 0，
      // 两端都旋进原点（不是「渐近于 x 轴」——那会儿曲线的两端会跑到无穷远）
      texts: ["\\frac{\\cos(t)}{\\cosh(t)}", "\\frac{\\sin(t)}{\\cosh(t)}"],
      params: {},
      anim: { duration: 8 },
      tDomain: [-4, 4],
      view: { xMin: -1.05, xMax: 1.05, yMin: -0.62, yMax: 0.62 }
    },
    {
      id: "hypotrochoid",
      title: "内旋轮线",
      cat: "curves",
      kind: "parametric",
      texts: ["a\\cos(t) + b\\cos(2t)", "a\\sin(t) - b\\sin(2t)"],
      params: { a: { v: 1, min: 0.3, max: 1.4 }, b: { v: 0.4, min: 0.1, max: 0.7, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, TAU * 2],
      view: { xMin: -2.2, xMax: 2.2, yMin: -2.2, yMax: 2.2 }
    },
    {
      id: "procycloid",
      title: "反摆线（余摆线）",
      cat: "curves",
      kind: "parametric",
      // x = t + sin t，y = 1 - cos t：摆线关于水平线 y = 1 的镜像（尖点朝上）
      texts: ["t + \\sin(t)", "1 - \\cos(t)"],
      params: {},
      anim: { duration: 8 },
      tDomain: [0, TAU],
      // 与摆线同理：拱是宽扁的，等比例窗口里它缩成一条扁带
      equalAspect: false,
      view: { xMin: -0.5, xMax: 7, yMin: -0.35, yMax: 2.35 }
    },
    {
      id: "nephroid",
      title: "月牙线（Nephroid）",
      cat: "curves",
      kind: "parametric",
      // 外摆线的一个特例：两尖点在 x 轴上，最宽处 x = ±2√2、上下各到 ±4
      texts: ["3\\cos(t) - \\cos(3t)", "3\\sin(t) - \\sin(3t)"],
      params: {},
      anim: { duration: 8 },
      tDomain: [0, TAU],
      view: { xMin: -3, xMax: 3, yMin: -4.1, yMax: 4.1 }
    },
    // ---------- 3D 曲面（补充） ----------
    {
      id: "hemisphere",
      title: "半球（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["\\sqrt{9 - x^{2} - y^{2}}"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "torus",
      title: "圆环面（3D）",
      cat: "surfaces",
      kind: "surface",
      // 环半径 2、管半径 1：z = √(1 - (2 - ρ)²)，只在 ρ ∈ [1, 3] 上有值
      texts: ["\\sqrt{1 - \\left(2 - \\sqrt{x^{2} + y^{2}}\\right)^{2}}"],
      params: {},
      view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 }
    },
    {
      id: "cone-surface",
      title: "圆锥面（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["\\sqrt{x^{2} + y^{2}}"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "sin-cylinder",
      title: "正弦柱面（3D）",
      cat: "surfaces",
      kind: "surface",
      // 沿 y 方向不变的波形：柱面
      texts: ["a\\sin(b x)"],
      params: { a: { v: 1, min: 0.2, max: 2 }, b: { v: 2, min: 0.5, max: 6, animOn: true } },
      anim: { duration: 7 },
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "fisher-sphere",
      title: "费马球（3D）",
      cat: "surfaces",
      kind: "surface",
      // z = 1/√(1 + x² + y²)：正方形采样域里的「球面」
      texts: ["\\frac{1}{\\sqrt{1 + x^{2} + y^{2}}}"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "petal-surface",
      title: "极坐标花瓣面（3D）",
      cat: "surfaces",
      kind: "surface",
      // z = cos(3θ)·(1 - r/4)：三瓣的锥形曲面
      texts: ["\\cos(3\\operatorname{atan2}(y, x))\\left(1 - \\frac{\\sqrt{x^{2} + y^{2}}}{4}\\right)"],
      params: {},
      view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 }
    }
    // __TAIL__
  ];

  // src/app/presets-extra2.js
  var TAU2 = Math.PI * 2;
  var EXTRA_PRESETS2 = [
    // ---------- 基础函数（补充） ----------
    {
      id: "sec-csc",
      title: "正割与余割（倒数三角函数）",
      cat: "basic",
      kind: "cartesian",
      // sec x = 1/cos x、csc x = 1/sin x：两条曲线在各自的奇点处发散，
      // 窗口故意只收中间一段 —— 冲出画面的那两支正是这个例子的看点
      texts: ["\\frac{1}{\\cos(x)}", "\\frac{1}{\\sin(x)}"],
      params: {},
      anim: { duration: 7 },
      yClip: true,
      view: { xMin: -4.4, xMax: 4.4, yMin: -2.2, yMax: 2.2, autoY: false }
    },
    {
      id: "root-family",
      title: "根函数族（1/n 次方）",
      cat: "basic",
      kind: "cartesian",
      // 偶次根只在 x ≥ 0 上有值（另一半画不出来，是数学事实不是 bug）；
      // 奇次根（∛x、⁵√x）在 x < 0 上其实也有实值，只是被窗口收掉了
      texts: ["\\sqrt{x}", "\\sqrt[3]{x}", "\\sqrt[5]{x}"],
      params: {},
      anim: { duration: 7 },
      // x 下限取 0：偶次根在 x<0 上没有实值，左半边整片是空的；
      // 根号族的差别在「根越低越平」——x≥0 这一段就够看出三者的陡缓
      view: { xMin: 0, xMax: 2.2 }
    },
    {
      id: "power-law",
      title: "幂律函数",
      cat: "basic",
      kind: "cartesian",
      // x^a：a 越大越「陡」，a < 1 时在 0 附近有无穷大的斜率（Zipf 定律那一族）
      texts: ["x^{a}"],
      params: { a: { v: 1.5, min: 0.2, max: 3, animOn: true } },
      anim: { duration: 7 },
      // x 下限收到 0.03：a < 1 时在 0 附近有无穷大的斜率（Zipf 定律那一族），
      // 下限 0.1 时那条竖直切线看不到
      view: { xMin: 0.03, xMax: 6 }
    },
    {
      id: "clamp-fn",
      title: "限幅（钳位）函数",
      cat: "basic",
      kind: "cartesian",
      // 把输入夹在 [−1, 1] 里：信号处理与数值计算里最常见的一步「削峰」
      texts: ["\\begin{cases} -1 & \\text{若 } x < -1 \\\\ x & \\text{若 } x \\le 1 \\\\ 1 & \\text{否则} \\end{cases}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "conic-curves",
      title: "圆锥曲线（椭圆 / 双曲线 / 抛物线）",
      cat: "basic",
      kind: "cartesian",
      // 椭圆 x²/4 + y² = 1（上下两支）、双曲线 y² − x²/4 = 1（上下两支）、
      // 抛物线 y = x²/4 —— 圆锥曲线的三种类型。
      // 上下两支都画：只画上半支时看到的是「一个穹顶 + 两截残根」，
      // 认不出那是椭圆和双曲线
      texts: [
        "\\sqrt{1 - \\frac{x^{2}}{4}}",
        "-\\sqrt{1 - \\frac{x^{2}}{4}}",
        "\\sqrt{\\frac{x^{2}}{4} - 1}",
        "-\\sqrt{\\frac{x^{2}}{4} - 1}",
        "\\frac{x^{2}}{4}"
      ],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -3, xMax: 3 }
    },
    // ---------- 常用函数（补充） ----------
    {
      id: "gauss-lorentz",
      title: "高斯与洛伦兹（尖峰厚尾）",
      cat: "views",
      kind: "cartesian",
      // 两条都是归一化过的密度（积分都是 1）：高斯衰减极快，洛伦兹是幂律厚尾
      texts: ["\\frac{1}{\\sqrt{\\pi}} e^{-x^{2}}", "\\frac{1}{\\pi (1 + x^{2})}"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -5, xMax: 5 }
    },
    // ---------- 微积分（补充） ----------
    {
      id: "chain-rule",
      title: "链式法则",
      cat: "calc",
      kind: "cartesian",
      // d/dx·sin(x²) = 2x·cos(x²)：外层正弦套内层平方，导数是两处因子相乘
      texts: ["\\sin(x^{2})", "2x\\cos(x^{2})"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -2, xMax: 2 }
    },
    {
      id: "product-rule",
      title: "乘积法则",
      cat: "calc",
      kind: "cartesian",
      // d/dx·(sin x·cos x) = cos²x − sin²x：两条曲线的交点就是导数为零的位置
      texts: ["\\sin(x)\\cos(x)", "\\cos^{2}(x) - \\sin^{2}(x)"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "lhopital",
      title: "洛必达法则（0/0 型极限）",
      cat: "calc",
      kind: "cartesian",
      // sin x / x 与 (eˣ−1)/x 在 x→0 处都是 0/0，极限都是 1 ——
      // 洛必达把「求极限」变成「求导」
      // x = 0 处用 cases 补上极限值（采样点数为奇数时 x=0 正好落在采样点上，
      // 不补的话两个洞就画在极限点上）
      texts: [
        "\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{\\sin(x)}{x} & \\text{否则} \\end{cases}",
        "\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{e^{x} - 1}{x} & \\text{否则} \\end{cases}",
        "1"
      ],
      params: {},
      anim: { duration: 7 },
      // x 收到 ±1.5：e^x 那条在 x=6 时已到 67，autoY 把窗口撑到 ±72，
      // sin(x)/x（幅度 ±1）和那条 y=1 的极限线就被压成贴地的细线 ——
      // 而「极限都是 1」正是这一例要讲的事
      view: { xMin: -1.5, xMax: 1.5 }
    },
    // ---------- 概率与统计（补充） ----------
    {
      id: "prob-binomial",
      title: "二项分布",
      cat: "prob",
      kind: "cartesian",
      // n 次独立试验里成功 k 次的概率：x 即 k，n 次试验、成功率 p
      // 支撑集是 0 ≤ k ≤ n：两头都要归零
      // （x > n 处组合数没意义；x < 0 处阶乘按 Γ(x+1) 求值会得到一个
      //  很小但不为 0 的值（x = −0.5 时约 2e-4），严格说那是支撑集外的
      //  「尾巴」，不该画出来 —— 用 \land 把两个条件合起来守卫）
      // 非整数 x 处阶乘按 Γ(x+1) 求值，曲线因此是光滑的插值
      texts: ["\\begin{cases} \\frac{n!}{x!(n - x)!} p^{x} (1 - p)^{n - x} & \\text{若 } x \\geq 0 \\land x \\leq n \\\\ 0 & \\text{否则} \\end{cases}"],
      params: {
        n: { v: 10, min: 4, max: 20 },
        p: { v: 0.5, min: 0.05, max: 0.95, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 20 }
    },
    {
      id: "prob-uniform",
      title: "均匀分布",
      cat: "prob",
      kind: "cartesian",
      // 区间 [a, b] 上处处等密度：最简单、也最能说明「密度 = 面积」的一支
      texts: ["\\begin{cases} \\frac{1}{b - a} & \\text{若 } \\left|x - \\frac{a + b}{2}\\right| < \\frac{b - a}{2} \\\\ 0 & \\text{否则} \\end{cases}"],
      params: {
        a: { v: -2, min: -4, max: 0, animOn: true },
        b: { v: 4, min: 1, max: 8 }
      },
      anim: { duration: 7 },
      // 动画动的是 a：盒子左端移动而高度自动变成 1/(b−a)，面积恒为 1
      view: { xMin: -6, xMax: 10 }
    },
    {
      id: "prob-geometric",
      title: "几何分布",
      cat: "prob",
      kind: "cartesian",
      // 「直到第一次成功为止」的次数：每次成功的概率 p，记忆只留成功率
      texts: ["p\\,(1 - p)^{x - 1}"],
      params: { p: { v: 0.4, min: 0.05, max: 0.95, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 1, xMax: 12 }
    },
    {
      id: "prob-t",
      title: "学生 t 分布",
      cat: "prob",
      kind: "cartesian",
      // 自由度 ν 越大越像正态；ν → 0 时尾巴厚得离谱（这正是 t 检验存在的理由）
      texts: ["\\frac{\\Gamma((\\nu + 1)/2)}{\\sqrt{\\nu \\pi} \\Gamma(\\nu/2)} \\left(1 + \\frac{x^{2}}{\\nu}\\right)^{-\\frac{\\nu + 1}{2}}"],
      params: { nu: { v: 1, min: 1, max: 30, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -6, xMax: 6 }
    },
    {
      id: "prob-lognormal",
      title: "对数正态分布",
      cat: "prob",
      kind: "cartesian",
      // ln X 服从正态的随机变量：乘积与复利问题的标准分布（右偏、恒为正）
      texts: ["\\frac{1}{x \\sigma \\sqrt{2 \\pi}} e^{-\\frac{(\\ln(x) - \\mu)^{2}}{2 \\sigma^{2}}}"],
      params: {
        sigma: { v: 0.5, min: 0.1, max: 1.5, animOn: true },
        mu: { v: 0, min: -2, max: 2 }
      },
      anim: { duration: 7 },
      view: { xMin: 0.05, xMax: 8 }
    },
    {
      id: "prob-weibull",
      title: "韦布尔分布（可靠性）",
      cat: "prob",
      kind: "cartesian",
      // 形状参数 k 决定「会不会突然坏掉」：k<1 早期失效率高，k>1 越用越耐用
      texts: ["\\frac{k}{\\lambda}\\left(\\frac{x}{\\lambda}\\right)^{k - 1} e^{-\\left(\\frac{x}{\\lambda}\\right)^{k}}"],
      params: {
        k: { v: 2, min: 0.5, max: 5, animOn: true },
        lambda: { v: 2, min: 0.5, max: 5 }
      },
      anim: { duration: 7 },
      view: { xMin: 0.05, xMax: 10 }
    },
    {
      id: "prob-gamma",
      title: "伽马分布",
      cat: "prob",
      kind: "cartesian",
      // 形状 k、尺度 θ：等待 k 个「泊松事件」发生的时间（卡方分布是它的特例）
      texts: ["\\frac{x^{k - 1} e^{-x/\\theta}}{\\Gamma(k) \\theta^{k}}"],
      params: {
        k: { v: 3, min: 0.5, max: 8, animOn: true },
        theta: { v: 2, min: 0.5, max: 5 }
      },
      anim: { duration: 7 },
      view: { xMin: 0.05, xMax: 12 }
    },
    {
      id: "prob-cauchy",
      title: "柯西分布（厚尾）",
      cat: "prob",
      kind: "cartesian",
      // 与高斯同源的「钟形」，但尾巴是幂律：均值不存在、方差发散
      texts: ["\\frac{1}{\\pi} \\frac{\\gamma}{(x - x_0)^{2} + \\gamma^{2}}"],
      params: {
        gamma: { v: 1, min: 0.2, max: 4, animOn: true },
        x_0: { v: 0, min: -3, max: 3 }
      },
      anim: { duration: 7 },
      view: { xMin: -8, xMax: 8 }
    },
    {
      id: "prob-randomwalk",
      title: "随机游走的扩散",
      cat: "prob",
      kind: "cartesian",
      // 每步方差 σ² 的随机游走，n 步后的位置标准差是 σ√n（不是 n）
      texts: ["\\sigma\\sqrt{x}", "\\sigma^{2} x"],
      params: { sigma: { v: 1, min: 0.2, max: 3, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.02, xMax: 20 }
    },
    {
      id: "prob-likelihood",
      title: "似然函数与最大似然估计",
      cat: "prob",
      kind: "cartesian",
      // L(x) = C(10,k)·xᵏ(1−x)ⁿ⁻ᵏ（n 固定 10）：曲线在 x = k/n 处最高，那一点就是 MLE。
      // 带上二项式系数（否则峰值只有 0.002，在画面上根本看不见）
      // 第二条是 MLE 处的似然值（水平参考线）：曲线正好碰到它，
      // 「最大」这件事才看得见
      // 自变量必须是 x —— 把 p 写成参数的话整条曲线会退化成一条水平线
      texts: [
        "\\frac{10!}{k! (10 - k)!} x^{k}(1 - x)^{10 - k}",
        "\\frac{10!}{k! (10 - k)!} \\left(\\frac{k}{10}\\right)^{k}\\left(1 - \\frac{k}{10}\\right)^{10 - k}"
      ],
      params: { k: { v: 3, min: 1, max: 10, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.02, xMax: 1 }
    },
    {
      id: "prob-margin",
      title: "样本量与置信区间宽度",
      cat: "prob",
      kind: "cartesian",
      // 95% 置信区间的半宽 ≈ 1.96/√n：样本量翻四倍，误差才减半
      texts: ["\\frac{1.96}{\\sqrt{x}}"],
      params: {},
      anim: { duration: 7 },
      // x 收到 30：x 到 200 时半宽只剩 0.14，曲线在画面右侧压成一条贴地的线
      view: { xMin: 1, xMax: 30 }
    },
    // ---------- 信号与波动（补充） ----------
    {
      id: "aliasing",
      title: "采样混叠（欠采样）",
      cat: "signals",
      kind: "cartesian",
      // 采样率 x 不够时，高频信号会「折叠」成低频假信号（走带机、车轮倒转都是它）：
      // 混叠频率 = |f − x·round(f/x)|，低于奈奎斯特频率（x > 2f）时与 f 重合
      texts: ["f", "\\left|f - x\\operatorname{round}(\\frac{f}{x})\\right|"],
      // f 的下限收到 2：x 窗口从 0.5 起，f=0.5 时整个折叠区（x < f/2 = 0.25）
      // 都在窗口左侧，画面上只有两条水平线，混叠结构根本看不到
      params: { f: { v: 7, min: 2, max: 20, animOn: true } },
      anim: { duration: 8 },
      view: { xMin: 0.5, xMax: 20 }
    },
    {
      id: "fm-wave",
      title: "调频波（FM）",
      cat: "signals",
      kind: "cartesian",
      // 相位随信号变化：频率被「拉宽」成一片，而不是像调幅那样只改包络
      // 载波 sin(x) 的频率是 1，调制频率 f 必须远低于它（收在 1 以下）；
      // 真正体现「频谱被展宽」的是调频指数 m，所以动画动的是 m
      texts: ["\\sin(x + m \\sin(f x))"],
      params: {
        m: { v: 3, min: 0, max: 8, animOn: true },
        f: { v: 0.4, min: 0.15, max: 0.8 }
      },
      anim: { duration: 7 },
      view: { xMin: -12, xMax: 12 }
    },
    {
      id: "rc-lowpass",
      title: "RC 低通滤波器的频率响应",
      cat: "signals",
      kind: "cartesian",
      // |H(f)| = 1/√(1+(2πfT)²)：截止频率 1/(2πT) 处正好掉到 −3dB
      // （时间常数用 T 不用 tau —— tau 是内置常量，同名的话滑块拨了没反应）
      texts: ["\\frac{1}{\\sqrt{1 + (2 \\pi x T)^{2}}}"],
      params: { T: { v: 0.1, min: 0.01, max: 0.5, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 20 }
    },
    {
      id: "conv-gauss",
      title: "卷积：矩形窗与高斯核",
      cat: "signals",
      kind: "cartesian",
      // 矩形窗（高度 1/2a，面积 1）与归一化高斯卷积：得到一条边缘被「磨圆」的梯形 ——
      // 滤波的直观含义就是拿一个核去卷
      //
      // 归一化因子：矩形窗与高斯核的卷积 = (1/2a)·∫_{-a}^{a} N(x-u; s) du，
      // 其中 N 是标准正态密度。代换后得到
      //   (1/2a)·[Φ((x+a)/s) − Φ((x−a)/s)]
      // 而 Φ(z) = ½(1 + erf(z/√2))，所以
      //   = (1/4a)·[erf((x+a)/(s√2)) − erf((x−a)/(s√2))]
      // 少写那个 ½ 就等于把整条曲线的高度翻倍（峰值 1 → 0.5 不对、2 → 1 也不对，
      // 实测面积会变成 2 而不是 1）；少写 √2 则高斯核的宽度差一个 √2 倍
      // （erf 里的分母是 s√2，不是 s）。两者都直接决定曲线的形状与高度。
      texts: [
        "\\begin{cases} \\frac{1}{2a} & \\text{若 } \\left|x\\right| < a \\\\ 0 & \\text{否则} \\end{cases}",
        "\\frac{1}{4a}(\\operatorname{erf}(\\frac{x + a}{s \\sqrt{2}}) - \\operatorname{erf}(\\frac{x - a}{s \\sqrt{2}}))"
      ],
      params: {
        a: { v: 1, min: 0.2, max: 3 },
        s: { v: 0.3, min: 0.05, max: 1.5, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: -5, xMax: 5 }
    },
    // ---------- 计算机科学（补充） ----------
    {
      id: "btree-depth",
      title: "B+ 树（索引）的高度",
      cat: "cs",
      kind: "cartesian",
      // 扇出 b 的 B+ 树存 n 条记录只要 ⌈log_b n⌉ + 1 层：数据库索引为什么快
      texts: ["\\log_{b}(x) + 1"],
      params: { b: { v: 10, min: 2, max: 100, animOn: true } },
      anim: { duration: 7 },
      // x 收到 1000：原窗口是 10 ~ 1e6，而画布是线性轴，
      // log_b(x) 的全部上升都挤在最左端 0.01% 处，曲线看着就是一条平线
      view: { xMin: 10, xMax: 1e3 }
    },
    {
      id: "mm1-queue",
      title: "排队论：M/M/1 排队等待时间 Wq",
      cat: "cs",
      kind: "cartesian",
      // 利用率 ρ → 1 时排队等待时间 Wq = ρ/(1−ρ) 爆炸（x 即 ρ）——
      // 扩容要留余量的原因（系统停留时间 W = 1/(1−ρ) 比它多一个服务时间）
      texts: ["\\frac{x}{1 - x}"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 0.95 }
    },
    {
      id: "lru-fault",
      title: "LRU 缺页率与缓存帧数",
      cat: "cs",
      kind: "cartesian",
      // 共 L 个页面、访问近似均匀随机，缓存 m 帧时 LRU 的缺页率
      // 约等于 1 − m/L：缓存帧数越多，缺页越少（m = L 时完全不缺页）
      // 此前写的是 L/(m+1)：它可以大于 1（缺页率 167% 不可能）
      texts: ["1 - \\frac{x}{L}"],
      params: { L: { v: 20, min: 10, max: 30, animOn: true } },
      anim: { duration: 7 },
      // x 是缓存帧数（上限 10），L 至少 10 —— 否则 1 − x/L 会跑到负数去
      view: { xMin: 0, xMax: 10, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "load-balance",
      title: "负载均衡：每个节点分到的请求",
      cat: "cs",
      kind: "cartesian",
      // x 个请求分给 n 台机器：节点越多，人均越少（线性负载均衡的上限）
      texts: ["\\frac{x}{n}"],
      params: { n: { v: 4, min: 1, max: 20, animOn: true } },
      anim: { duration: 7 },
      // y 窗口写死：autoY 会跟着 n 同比缩放，动画播起来画面一模一样
      view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100, autoY: false }
    },
    {
      id: "sort-compare",
      title: "快排 / 归并 / 堆排序的比较次数",
      cat: "cs",
      kind: "cartesian",
      // 三者的常数项不同：快排的常数最大（平均 2n ln n = 1.386 n log₂n）、
      // 归并省常数（n log₂n − 1.26n）、堆排最费（2n log₂n − 2.85n），但阶都是 n log n
      // 快排那条不能写成 n log₂n：那样它会看起来比归并还便宜，
      // 与「快排的常数项最大」这个事实相反
      texts: ["1.39 x\\log_{2}(x)", "x\\log_{2}(x) - 1.26 x", "2 x\\log_{2}(x) - 2.85 x"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: 2, xMax: 64 }
    },
    // ---------- 化学与生物（补充） ----------
    {
      id: "nernst",
      title: "能斯特方程（电极电位）",
      cat: "chem",
      kind: "cartesian",
      // E = E⁰ + (0.0592/n)·log(氧化态/还原态)：浓度变一个数量级，电位挪 60/n mV。
      // 参数 E 就是标准电位 E⁰（第一条是它自己那条水平线）
      texts: ["E", "E + \\frac{0.0592}{n}\\log_{10}(x)"],
      params: {
        E: { v: 0.5, min: -1, max: 1.5 },
        n: { v: 2, min: 1, max: 4, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 1e-3, xMax: 1e3 }
    },
    {
      id: "hardy-weinberg",
      title: "哈迪-温伯格平衡",
      cat: "chem",
      kind: "cartesian",
      // 等位基因频率 p 下三种基因型的频率：p²、2p(1−p)、(1−p)²（x 即 p）
      texts: ["x^{2}", "2\\,x(1 - x)", "(1 - x)^{2}"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 1 }
    },
    {
      id: "photosynthesis",
      title: "光合作用：光限制与光饱和",
      cat: "chem",
      kind: "cartesian",
      // 弱光下速率与光强成正比，强光下被暗反应限住（饱和曲线）
      texts: ["a x", "\\frac{V x}{K + x}"],
      params: {
        a: { v: 0.2, min: 0.01, max: 1 },
        V: { v: 10, min: 1, max: 30 },
        K: { v: 5, min: 0.5, max: 20, animOn: true }
      },
      anim: { duration: 7 },
      // x 收到 50：光限制线 a·x 与饱和线 Vx/(K+x) 的交点在 x = V/a − K = 45，
      // 窗口只到 40 的话「从光限制转向饱和」的转折点正好在画面外
      view: { xMin: 0, xMax: 50 }
    },
    {
      id: "competitive-inhibition",
      title: "竞争性抑制对酶速率的影响",
      cat: "chem",
      kind: "cartesian",
      // 抑制剂占住活性位点：表观 Km 变大（曲线右移），Vmax 不变。
      // I 的初值不能取 0 —— I = 0 时 I/K_I 恒为 0，K_I 那根滑块拨了没反应
      texts: ["\\frac{V x}{K + x}", "\\frac{V x}{K (1 + I / K_I) + x}"],
      params: {
        V: { v: 10, min: 1, max: 30 },
        K: { v: 2, min: 0.2, max: 10 },
        I: { v: 5, min: 0, max: 20, animOn: true },
        K_I: { v: 1, min: 0.1, max: 10, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 30 }
    },
    // ---------- 经济与金融（补充） ----------
    {
      id: "capm",
      title: "CAPM：预期收益与 β",
      cat: "econ",
      kind: "cartesian",
      // E[R] = r_f + β(r_m − r_f)：证券市场线，x 即 β（系统性风险）
      texts: ["r_f + x\\,(r_m - r_f)"],
      params: {
        r_f: { v: 0.03, min: 0, max: 0.1 },
        r_m: { v: 0.08, min: 0.05, max: 0.2, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 2 }
    },
    {
      id: "fisher",
      title: "费雪方程（名义利率 ≈ 实际利率 + 通胀）",
      cat: "econ",
      kind: "cartesian",
      // 名义利率 = (1+r)(1+π) − 1 ≈ r + π：横轴 x 是通胀率 π，
      // r 是实际利率（动画里从 0 涨到 0.15）。
      // 之前写的是 (1+r)(1+infl)−1 与 r+infl —— 式子里既没有 x 也没有自变量，
      // 画出来是两条与横轴无关的水平线，看着像加载失败。
      // r 越大，两条曲线在右上角分得越开（近似只在利率很小时成立）。
      texts: ["(1 + r)(1 + x) - 1", "r + x"],
      params: {
        r: { v: 0.05, min: 0, max: 0.15, animOn: true }
      },
      anim: { duration: 7 },
      // y 上限 0.42：r 取上限 0.15、x 取 0.2 时精确式最大 (1.15)(1.2)−1 = 0.38
      view: { xMin: 0, xMax: 0.2, yMin: -0.02, yMax: 0.42, autoY: false }
    },
    {
      id: "multiplier",
      title: "凯恩斯支出乘数",
      cat: "econ",
      kind: "cartesian",
      // 一笔投资 I 在边际消费倾向 c 下会滚成 I/(1−c)：乘数效应（x 即初始投资）
      texts: ["\\frac{x}{1 - c}"],
      params: { c: { v: 0.75, min: 0.1, max: 0.95, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 100 }
    },
    {
      id: "utility-shapes",
      title: "效用函数的形状：凹、线性与凸",
      cat: "econ",
      kind: "cartesian",
      // 同一个「财富」在三种偏好下的效用：凹（怕风险）、线性（无所谓）、凸（爱风险）
      texts: ["\\sqrt{x}", "x", "x^{2}"],
      params: {},
      anim: { duration: 7 },
      // x 收到 2.5：x² 在 x=10 时到 100，autoY 把窗口撑到 ±108，
      // √x 那条（幅度 ≤3.2）就被压成一条贴地的平线 —— 凹的那条恰恰是要看的
      view: { xMin: 0.05, xMax: 2.5 }
    },
    {
      id: "black-scholes",
      title: "看涨期权定价（Black-Scholes）",
      cat: "econ",
      kind: "cartesian",
      // x 为标的价格：期权价随标的价格单调上升，但永远低于「线性外推」的想象；
      // 第二条曲线是内在价值 max(0, x−K)，两者之差就是时间价值
      texts: [
        "x \\frac{1 + \\operatorname{erf}(\\frac{\\ln(x/K) + (r + \\sigma^{2}/2) T}{\\sigma \\sqrt{T} \\sqrt{2}})}{2} - K e^{-r T} \\frac{1 + \\operatorname{erf}(\\frac{\\ln(x/K) + (r + \\sigma^{2}/2) T}{\\sigma \\sqrt{T} \\sqrt{2}} - \\frac{\\sigma \\sqrt{T}}{\\sqrt{2}})}{2}",
        "\\max(0, x - K)"
      ],
      params: {
        K: { v: 100, min: 50, max: 150 },
        r: { v: 0.05, min: 0, max: 0.2 },
        T: { v: 1, min: 0.1, max: 3 },
        sigma: { v: 0.2, min: 0.05, max: 0.8, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 40, xMax: 180 }
    },
    // ---------- 物理（补充） ----------
    {
      id: "vanderwaals",
      title: "范德瓦耳斯方程与理想气体",
      cat: "physics",
      kind: "cartesian",
      // p = RT/(V−b) − a/V²：分子间引力和分子体积两个修正。
      // 压缩端（V 小）比理想气体低（分子相互吸引）；
      // 大体积端分子体积修正 b 占优，反而略高于理想气体线
      texts: ["\\frac{0.08314 T}{x - 0.03} - \\frac{a}{x^{2}}", "\\frac{0.08314 T}{x}"],
      params: {
        T: { v: 300, min: 100, max: 600, animOn: true },
        a: { v: 1.37, min: 0, max: 6 }
      },
      anim: { duration: 7 },
      view: { xMin: 0.4, xMax: 3 }
    },
    {
      id: "rutherford",
      title: "卢瑟福散射（∝ csc⁴(θ/2)）",
      cat: "physics",
      kind: "cartesian",
      // 微分截面 ∝ 1/sin⁴(θ/2)：正碰（θ→0）时暴涨到无穷
      texts: ["\\frac{1}{\\sin^{4}(x / 2)}"],
      params: {},
      anim: { duration: 7 },
      yClip: true,
      // y 收到 20、x 下限提到 0.6：窗口里那段曲线从 19 降到 1，
      // 左上角「顶进来」的那一段（θ→0 时冲到无穷）正是这个例子的看点，
      // 原来的 y 收到 3 会把它整段切掉
      view: { xMin: 0.6, xMax: 3.14, yMin: 0, yMax: 20, autoY: false }
    },
    {
      id: "de-broglie",
      title: "德布罗意波长与加速电压",
      cat: "physics",
      kind: "cartesian",
      // λ = h/√(2mE) = 1.226/√V nm：电子加速到百伏，波长就是埃级
      texts: ["\\frac{1.226}{\\sqrt{x}}"],
      params: {},
      anim: { duration: 7 },
      // x 收到 10：100 V 时波长已到 0.12 nm，后面三个数量级是一条贴地的线
      view: { xMin: 0.01, xMax: 10 }
    },
    {
      id: "photon-energy",
      title: "光子能量 E = hc/λ",
      cat: "physics",
      kind: "cartesian",
      // 1240 eV·nm：可见光 400~700 nm（1.8~3.1 eV），紫外线一个光子就能打断化学键
      texts: ["\\frac{1240}{x}"],
      params: {},
      anim: { duration: 7 },
      // x 收到 700：窗口开到 2000 时可见光（400~700 nm）只占中间一小段
      view: { xMin: 100, xMax: 700 }
    },
    {
      id: "doppler",
      title: "多普勒效应（声源接近）",
      cat: "physics",
      kind: "cartesian",
      // 声源以速度 v_s 运动时，接收频率 f' = f·v/(v − v_s·cos x)：
      // x 是「声源方向与观察方向的夹角」，x = 0 是正对着逼近（频率最高），
      // x = π 是背着走（频率最低）。v_s 参与动画，接近/远离的变化看得见
      texts: ["f", "f \\frac{340}{340 - v_s \\cos(x)}"],
      params: { f: { v: 440, min: 100, max: 1e3 }, v_s: { v: 34, min: 0, max: 100, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 3.14159 }
    },
    {
      id: "snell-law",
      title: "折射角（斯涅尔定律）",
      cat: "physics",
      kind: "cartesian",
      // sin i / sin r = n：x 为入射角，第二条曲线是折射后的角 r = arcsin(sin x / n)
      // （此前画的是 sin r 而不是 r —— 两条都是正弦值，看不出「折射角」）
      texts: ["\\sin(x)", "\\arcsin(\\frac{\\sin(x)}{n})"],
      params: { n: { v: 1.5, min: 1, max: 2.5, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 1.5 }
    },
    // ---------- 数学与定理（补充） ----------
    {
      id: "gaussian-integral",
      title: "高斯积分与 erf 原函数",
      cat: "math",
      kind: "cartesian",
      // ∫₀^∞ e^(−x²)dx = √π/2：erf 曲线爬到 √π/2 就不动了，
      // 那条水平线就是高斯积分的值
      texts: ["e^{-x^{2}}", "\\frac{\\sqrt{\\pi}}{2} \\operatorname{erf}(x)"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "chebyshev-cos",
      title: "切比雪夫多项式与余弦",
      cat: "math",
      kind: "cartesian",
      // T₃(cos θ) = cos 3θ、T₅(cos θ) = cos 5θ：多项式版的多倍角公式。
      // 多项式的自变量必须是 cos x 而不是 x —— 写成 4x³−3x 的话它与
      // cos 3x 完全是两条曲线，恒等式就看不出来了
      texts: [
        "\\cos(3x)",
        "4\\cos^{3}(x) - 3\\cos(x)",
        "\\cos(5x)",
        "16\\cos^{5}(x) - 20\\cos^{3}(x) + 5\\cos(x)"
      ],
      params: {},
      anim: { duration: 8 },
      // x 收到 ±π：cos(3x)/cos(5x) 要走满一整个周期才看得出「绕了几圈」，
      // 只看 [-1,1] 只走完六分之一圈
      view: { xMin: -3.14159, xMax: 3.14159 }
    },
    {
      id: "pade-tanh",
      title: "tanh 的帕德（有理）逼近",
      cat: "math",
      kind: "cartesian",
      // [3/3] 帕德逼近 x(15+x²)/(15+6x²)：在 x=0 附近与 tanh 的泰勒级数
      // 一直吻合到 x⁵（x=0.5 处误差 5×10⁻⁶），比单纯的截断级数准得多
      texts: ["\\tanh(x)", "\\frac{x(15 + x^{2})}{15 + 6x^{2}}"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -2, xMax: 2 }
    },
    // ---------- 特殊函数与分段（补充） ----------
    {
      id: "smooth-max",
      title: "光滑上界（smooth max）",
      cat: "special",
      kind: "cartesian",
      // max 的光滑版本：s 越小越贴近折角，越大越平缓
      // （与「光滑下界」用同一组参数范围与窗口，方便对照看）
      texts: ["\\frac{x + \\sqrt{x^{2} + s^{2}}}{2}"],
      params: { s: { v: 1, min: 0.1, max: 4, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -6, xMax: 6 }
    },
    // ---------- 经典曲线（补充） ----------
    {
      id: "superellipse",
      title: "超椭圆（Lamé 曲线）",
      cat: "curves",
      kind: "parametric",
      // |x|ⁿ + |y|ⁿ = 1：n=2 是椭圆，n→∞ 趋向方形（CAD 里的「圆角矩形」）
      texts: ["\\operatorname{sign}(\\cos(t))\\left|\\cos(t)\\right|^{2/n}", "\\operatorname{sign}(\\sin(t))\\left|\\sin(t)\\right|^{2/n}"],
      params: { n: { v: 4, min: 1.1, max: 8, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, TAU2],
      view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 }
    },
    {
      id: "deltoid",
      title: "三尖瓣线（Deltoid）",
      cat: "curves",
      kind: "parametric",
      // x = 2cos t + cos 2t、y = 2sin t − sin 2t：三尖的 hypocycloid
      texts: ["2\\cos(t) + \\cos(2t)", "2\\sin(t) - \\sin(2t)"],
      params: {},
      anim: { duration: 8 },
      tDomain: [0, TAU2],
      view: { xMin: -3.2, xMax: 3.2, yMin: -3.2, yMax: 3.2 }
    },
    // ---------- 3D 曲面（补充） ----------
    {
      id: "ellipsoid",
      title: "椭球面",
      cat: "surfaces",
      kind: "surface",
      // z = c√(1 − x²/a² − y²/b²)：椭圆绕 z 轴旋转出来的封闭曲面（只画上半）
      texts: ["\\sqrt{c^{2}(1 - \\frac{x^{2}}{a^{2}} - \\frac{y^{2}}{b^{2}})}"],
      params: {
        a: { v: 3, min: 1, max: 3 },
        b: { v: 2, min: 1, max: 2 },
        c: { v: 2, min: 0.5, max: 5, animOn: true }
      },
      anim: { duration: 7 },
      // a、b 的上限与采样域一致（x ∈ ±3、y ∈ ±2）：
      // 上限开到 5 时椭球的 x/y 半轴超出采样域，曲面被裁掉一块
      view3: { xMin: -3, xMax: 3, yMin: -2, yMax: 2 }
    },
    {
      id: "gauss-2d",
      title: "二维高斯分布的概率密度面",
      cat: "surfaces",
      kind: "surface",
      // σ 越小，峰越高越窄：总概率恒为 1，所以峰与「体积」互相补偿
      texts: ["\\frac{1}{2 \\pi \\sigma^{2}} e^{-(x^{2} + y^{2})/(2\\sigma^{2})}"],
      params: { sigma: { v: 1, min: 0.3, max: 2, animOn: true } },
      view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 }
    },
    {
      id: "parabolic-cylinder",
      title: "抛物柱面",
      cat: "surfaces",
      kind: "surface",
      // z = x²：沿 y 方向不重复的「弯曲的墙」
      texts: ["x^{2}"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "hyperbolic-cylinder",
      title: "双曲柱面",
      cat: "surfaces",
      kind: "surface",
      // z = cosh x：两支向上张开的柱面
      texts: ["\\cosh(x)"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    }
  ];

  // src/app/presets-extra3.js
  var TAU3 = Math.PI * 2;
  var EXTRA_PRESETS3 = [
    // ---------- 数学与定理（补充） ----------
    {
      id: "geom-series",
      title: "几何级数的部分和",
      cat: "math",
      kind: "cartesian",
      // 1 + x + x² + … + xⁿ⁻¹ = (1−xⁿ)/(1−x)：项数越多越贴近 1/(1−x)，
      // 这就是 |x|<1 时几何级数收敛到 1/(1−x) 的来历
      texts: ["\\frac{1 - x^{n}}{1 - x}", "\\frac{1}{1 - x}"],
      params: { n: { v: 3, min: 1, max: 20, step: 1, animOn: true } },
      anim: { duration: 8 },
      // x 只取正半轴：n 在动画里是连续插值的，负底数配非整数指数会整段变 NaN
      view: { xMin: 0.05, xMax: 0.95 }
    },
    {
      id: "stirling",
      title: "Stirling 近似与阶乘的对数",
      cat: "math",
      kind: "cartesian",
      // ln(n!) ≈ ½ln(2πn) + n·ln n − n：估算巨大阶乘的标准手法
      texts: ["\\ln(\\Gamma(x + 1))", "\\frac{1}{2}\\ln(2 \\pi x) + x\\ln(x) - x"],
      params: {},
      anim: { duration: 7 },
      // x 下限收到 1：Stirling 近似只对 n 充分大才准，x=0.5 时误差近 0.15，
      // 看着像「公式错了」；从 1 起误差才小到可以放心对比
      view: { xMin: 1, xMax: 12 }
    },
    {
      id: "continued-fraction",
      title: "连分数逼近 1/φ",
      cat: "math",
      kind: "cartesian",
      // 连分数 [0; 1, 1, 1, …]：层数越深，值越贴近 1/φ ≈ 0.618034。
      // 三条曲线分别是 4 / 8 / 12 层，第四条是极限 1/φ 的水平线 ——
      // 4 层的渐近线还是 2/3（≈0.667），8 层已到 13/21（≈0.619），
      // 12 层几乎就贴在 1/φ 上了（差 2×10⁻⁵）。
      // 之前画的是「固定 4 层」的式子，标题说的逼近根本没发生。
      texts: [
        "\\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + x}}}}",
        "\\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + x}}}}}}}}",
        "\\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + \\frac{1}{1 + x}}}}}}}}}}}}",
        "\\frac{\\sqrt{5} - 1}{2}"
      ],
      params: {},
      anim: { duration: 7 },
      // y 窗口收到 1/φ 附近：四条曲线全在 [0.600, 0.662] 这一小段里，
      // 开到 [0,1] 的话它们会挤成一条线，看不出「层数越深越贴近 1/φ」
      view: { xMin: 0, xMax: 20, yMin: 0.595, yMax: 0.668, autoY: false }
    },
    // ---------- 微积分（补充） ----------
    {
      id: "difference-quotient",
      title: "导数的定义（差商）",
      cat: "calc",
      kind: "cartesian",
      // (sin(x+h) − sin x)/h → cos x：h 越小越贴近切线斜率，
      // 也顺带演示了浮点相减的「灾难性抵消」
      texts: ["\\frac{\\sin(x + h) - \\sin(x)}{h}", "\\cos(x)"],
      params: { h: { v: 0.5, min: 0.01, max: 2, animOn: true } },
      anim: { duration: 8 },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "implicit-deriv",
      title: "隐函数求导（圆的切线斜率）",
      cat: "calc",
      kind: "cartesian",
      // 圆 x²+y²=1，上半支 y=√(1−x²)：切线斜率 dy/dx = −x/y = −x/√(1−x²)
      // 靠近端点时斜率冲出画面
      // 符号要留意：y 取的是上半支（正的 √），所以 −x/y 是 −x/√(1−x²)，
      // 写成 +x/√(1−x²) 就成了斜率的相反数（那条曲线是下半支圆的斜率）
      texts: ["\\sqrt{1 - x^{2}}", "-\\frac{x}{\\sqrt{1 - x^{2}}}"],
      params: {},
      anim: { duration: 7 },
      yClip: true,
      view: { xMin: -0.98, xMax: 0.98, yMin: -3, yMax: 3, autoY: false }
    },
    {
      id: "linear-approx",
      title: "微分与线性近似",
      cat: "calc",
      kind: "cartesian",
      // f(x) ≈ f(a) + f′(a)(x−a)：在 a 附近用切线代替曲线，误差是二阶的
      texts: ["e^{x}", "e^{a}(1 + x - a)"],
      params: { a: { v: 0, min: -2, max: 2, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -3, xMax: 3 }
    },
    // ---------- 概率与统计（补充） ----------
    {
      id: "prob-pareto",
      title: "帕累托分布（幂律尾部）",
      cat: "prob",
      kind: "cartesian",
      // f(x) = α·m^α / x^(α+1)（x ≥ m）：财富、销售量的重尾分布，
      // α 越小尾巴越重（「二八法则」的连续版）。
      // 支撑集是 x ≥ m —— 低于 m 处密度为 0，不加守卫的话 m 调到 3
      // 而窗口从 1 起，曲线会在 x<m 的地方画出一条本不该有的尖峰
      texts: ["\\begin{cases} \\frac{\\alpha m^{\\alpha}}{x^{\\alpha + 1}} & \\text{若 } x \\geq m \\\\ 0 & \\text{否则} \\end{cases}"],
      params: {
        alpha: { v: 2, min: 1, max: 6, animOn: true },
        m: { v: 1, min: 0.2, max: 3 }
      },
      anim: { duration: 7 },
      view: { xMin: 1, xMax: 20 }
    },
    {
      id: "prob-bayes",
      title: "贝叶斯更新：先验 × 似然",
      cat: "prob",
      kind: "cartesian",
      // 先验 N(m₀,s₀²)、似然 N(m₁,s₁²)：两条曲线相乘（未归一化）就是后验的形状
      texts: [
        "\\exp(-\\frac{(x - m_0)^{2}}{2 s_0^{2}})",
        "\\exp(-\\frac{(x - m_1)^{2}}{2 s_1^{2}})",
        "\\exp(-\\frac{(x - m_0)^{2}}{2 s_0^{2}} - \\frac{(x - m_1)^{2}}{2 s_1^{2}})"
      ],
      params: {
        m_0: { v: -1, min: -3, max: 3 },
        s_0: { v: 1, min: 0.2, max: 3 },
        m_1: { v: 1, min: -3, max: 3, animOn: true },
        s_1: { v: 1, min: 0.2, max: 3 }
      },
      anim: { duration: 7 },
      view: { xMin: -5, xMax: 5 }
    },
    {
      id: "prob-markov",
      title: "马尔可夫链：转移映射与不动点",
      cat: "prob",
      kind: "cartesian",
      // 两状态链：p → a·p + b·(1−p)。映射曲线与对角线 y=x 的交点就是平稳分布
      texts: ["x\\,a + (1 - x)\\,b", "x"],
      params: {
        a: { v: 0.9, min: 0.5, max: 0.99 },
        b: { v: 0.2, min: 0.05, max: 0.9, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 1 }
    },
    {
      id: "prob-max-dist",
      title: "n 个样本的最大值（VaR 的分布）",
      cat: "prob",
      kind: "cartesian",
      // F_max(x) = Φ(x)ⁿ：n 越大，最大值越往右移 ——
      // 金融里的 VaR 对应的就是这类极值分布在给定分位点上的取值
      texts: ["\\left(\\frac{1}{2}(1 + \\operatorname{erf}(x / \\sqrt{2}))\\right)^{n}"],
      params: { n: { v: 2, min: 1, max: 20, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "prob-boxcox",
      title: "Box-Cox 变换",
      cat: "prob",
      kind: "cartesian",
      // (x^λ−1)/λ：λ→0 时趋于 ln x。把偏态数据拉回正态的常用变换
      texts: ["\\frac{x^{\\lambda} - 1}{\\lambda}", "\\ln(x)"],
      params: { lambda: { v: 0.5, min: 0.2, max: 2, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.05, xMax: 8 }
    },
    {
      id: "prob-weibull-survival",
      title: "生存函数：Weibull 的可靠度",
      cat: "prob",
      kind: "cartesian",
      // S(t) = e^(−(t/λ)^k)：与 pdf 那条互补 —— 概率密度讲「多密」，
      // 生存函数讲「还剩多少」
      texts: ["e^{-(x / \\lambda)^{k}}"],
      params: {
        k: { v: 2, min: 0.5, max: 5, animOn: true },
        lambda: { v: 3, min: 0.5, max: 6 }
      },
      anim: { duration: 7 },
      view: { xMin: 0.05, xMax: 12 }
    },
    {
      id: "prob-least-squares",
      title: "最小二乘：残差平方和",
      cat: "prob",
      kind: "cartesian",
      // 两个数据点 (1, p) 与 (2, q)，直线 y = a + b·x；
      // 残差平方和 SSE(b) = (p − a − b)² + (q − a − 2b)² 关于 b 是一条抛物线，
      // 最低点的横坐标 b* = (p + 2q − 3a)/5 正是最小二乘拟合出的斜率
      //
      // 此前写的是 (y − a − b x)²：那是「一个点到一条直线的残差平方」，
      // 关于 x 的最低点在 x = (y−a)/b（直线正好穿过该点的位置），
      // 与「最佳拟合的斜率」无关 —— 注释说的与画的不是一回事
      texts: ["(p - a - x)^{2} + (q - a - 2 x)^{2}"],
      params: {
        p: { v: 1, min: -3, max: 3, animOn: true },
        q: { v: 3, min: -3, max: 3 },
        a: { v: 0, min: -3, max: 3 }
      },
      anim: { duration: 7 },
      // 横轴是待定的斜率 b，最低点落在 b* ∈ [-3.6, 3.6]
      view: { xMin: -4, xMax: 4 }
    },
    // ---------- 信号与波动（补充） ----------
    {
      id: "spectrum-shift",
      title: "频移性质：脉冲频谱的平移",
      cat: "signals",
      kind: "cartesian",
      // 频域里沿频率轴平移 f₀（等价于时域乘 e^{j2πf₀t}）：
      // 时移 x(t−t₀) 并不挪动频谱，只在频谱上乘一个相位因子 e^{−jωt₀}
      // x = 0 与 x = f₀ 处原式都是 0/0（两个脉冲的峰顶各被挖了个洞），
      // 用 cases 补成 1（极限值）
      texts: [
        "\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{\\sin(\\pi x)}{\\pi x} & \\text{否则} \\end{cases}",
        "\\begin{cases} 1 & \\text{若 } x = f_0 \\\\ \\frac{\\sin(\\pi (x - f_0))}{\\pi (x - f_0)} & \\text{否则} \\end{cases}"
      ],
      // f_0 的上限收到 5：上限 8 时脉冲中心正好落在窗口右边缘，一半在画面外
      params: { f_0: { v: 3, min: 0.5, max: 5, animOn: true } },
      anim: { duration: 8 },
      view: { xMin: -8, xMax: 8 }
    },
    {
      id: "resonance-curve",
      title: "二阶系统的共振曲线",
      cat: "signals",
      kind: "cartesian",
      // |H(jω)| = 1/√((1−ω²)² + (2rω)²)（ω_n 取 1）：
      // 阻尼比 r 小于 1/√2 时在 ω = √(1−2r²) 处出现共振峰，峰高 1/(2r√(1−r²))
      // （此前把 (1−ω²) 写成了 (1−r²)：那条曲线在 ω=0 处最大、
      //  随 ω 单调下降，根本没有共振峰）
      texts: ["\\frac{1}{\\sqrt{(1 - x^{2})^{2} + (2 r x)^{2}}}"],
      params: { r: { v: 0.1, min: 0.1, max: 0.95, animOn: true } },
      anim: { duration: 7 },
      // y 窗口写死（0~5.5）：autoY 会让共振峰永远顶到画面上沿，
      // 「阻尼越小峰越高」这件事反而看不出来。
      // 整个参数范围内最高的一点点是 r = 0.1 时的 1/(2r√(1−r²)) = 5.03
      // （r = 0.95 已经过了 1/√2，没有峰，x = 0 处就是 1），
      // 窗口留一点余量即可 —— 开到 11 的话峰值只占画面高度的 46%
      view: { xMin: 0, xMax: 4, yMin: 0, yMax: 5.5, autoY: false }
    },
    // ---------- 计算机科学（补充） ----------
    {
      id: "amdahl",
      title: "阿姆达尔定律：并行能快多少",
      cat: "cs",
      kind: "cartesian",
      // 加速比 S(n) = 1/((1−p) + p/n)：可并行部分 p 不到 1，再多的核也白搭。
      // x 就是核数 n —— 公式里必须出现 x：之前写的是 1/((1−p) + p/n) 而 n 是
      // 参数，式子里没有 x，画出来是一条与横轴无关的平线（看着像加载失败）。
      texts: ["\\frac{1}{(1 - p) + p / x}"],
      params: {
        p: { v: 0.5, min: 0, max: 0.99, animOn: true }
      },
      anim: { duration: 7 },
      // y 交给 autoY：p 越小加速比越贴近 1，窗口跟着数据走才不会半屏是空的
      view: { xMin: 1, xMax: 32 }
    },
    {
      id: "tcp-throughput",
      title: "TCP 吞吐量：窗口 ÷ RTT",
      cat: "cs",
      kind: "cartesian",
      // 吞吐 = 窗口 / 往返时延，但受链路速率 C 限制：x 即 RTT。
      // 加上这个上限，窗口开大时曲线会「顶到天花板」而不是无限往上走，
      // 动画里才看得出「窗口再大也没用，瓶颈在链路」
      texts: ["\\min(\\frac{w}{x}, C)"],
      params: { w: { v: 64, min: 8, max: 1024, animOn: true }, C: { v: 1e4, min: 1e3, max: 5e4 } },
      anim: { duration: 7 },
      view: { xMin: 5e-3, xMax: 0.5 }
    },
    {
      id: "bfs-nodes",
      title: "满二叉树里 BFS 访问的节点数",
      cat: "cs",
      kind: "cartesian",
      // 满二叉树里 BFS 走完 k 层要访问 2^k−1 个节点：层数对节点数是指数关系
      texts: ["2^{x} - 1"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 15 }
    },
    // ---------- 化学与生物（补充） ----------
    {
      id: "kinetics-order",
      title: "反应动力学：一级与二级",
      cat: "chem",
      kind: "cartesian",
      // 一级反应 e^(−kt)、二级反应 1/(1+kt)：半衰期一个与浓度无关，一个有关
      texts: ["e^{-k x}", "\\frac{1}{1 + k x}"],
      params: { k: { v: 0.5, min: 0.1, max: 2, animOn: true } },
      anim: { duration: 7 },
      // k 的下限收到 0.1：一级半衰期 ln2/k = 6.9、二级半衰期 1/k = 10，
      // 下限 0.05 时半衰期是 13.9 / 20，全都落在 x=12 的窗口之外，
      // 「半衰期」这个看点永远看不见
      view: { xMin: 0, xMax: 12 }
    },
    {
      id: "vanthoff-solubility",
      title: "溶解度积与温度（范特霍夫方程，ln K）",
      cat: "chem",
      kind: "cartesian",
      // ln K = −ΔH/(RT) + ΔS/R：吸热反应的溶解度随温度上升。
      // 画的是 ln K（对 K 取对数）：K 本身横跨十几个数量级，
      // 直接画 K 那条曲线在画面上根本看不出随温度的变化；
      // 取了对数之后它是一条直线，斜率就是 −ΔH/R
      // 焓变用 H、熵变用 S —— LaTeX 通道里 d_H 会被当成「d 带下标 H」，
      // 多字母参数名一律不认（详见文件头的约定）
      texts: ["-\\frac{H}{8.314 x} + \\frac{S}{8.314}"],
      params: {
        H: { v: 15e3, min: 5e3, max: 4e4 },
        S: { v: 60, min: 20, max: 150, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 200, xMax: 500 }
    },
    {
      id: "enzyme-ph",
      title: "酶活性的 pH 依赖性",
      cat: "chem",
      kind: "cartesian",
      // 最适 pH 两侧活性骤降：活性对 pH 的依赖是个倒 U 形。
      // 最适 pH 用 p（p_opt 会被拆成 p 带下标 opt）
      texts: ["\\frac{1}{1 + \\left(\\frac{x - p}{w}\\right)^{2}}"],
      params: {
        p: { v: 6.5, min: 2, max: 9, animOn: true },
        w: { v: 2, min: 0.5, max: 3 }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 14 }
    },
    // ---------- 经济与金融（补充） ----------
    {
      id: "phillips",
      title: "菲利普斯曲线：通胀与失业",
      cat: "econ",
      kind: "cartesian",
      // π = π* − α(u − u*)：失业率越高，通胀越低（短期权衡）。
      // 横轴是失业率 u，所以自变量写 x；π* 与 u* 用单字母 a / b
      // （p_star、u_star 这样的多字母名会被 LaTeX 通道拆开）
      texts: ["a - \\alpha (x - b)"],
      params: {
        a: { v: 0.03, min: 0, max: 0.1 },
        b: { v: 0.05, min: 0, max: 0.15 },
        alpha: { v: 0.5, min: 0, max: 2, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 0.2 }
    },
    {
      id: "money-multiplier",
      title: "货币乘数",
      cat: "econ",
      kind: "cartesian",
      // 1/(准备金率 + 现金漏出)：准备金率 10% 时基础货币能派生出十倍货币
      texts: ["\\frac{1 + c}{x + c}"],
      params: { c: { v: 0, min: 0, max: 0.5, animOn: true } },
      anim: { duration: 7 },
      // x 收到 0.02~0.3：准备金率 0.5% 时乘数是 200，5%~20% 这段有意思的
      // 区间全挤在最左边
      view: { xMin: 0.02, xMax: 0.3 }
    },
    {
      id: "portfolio-vol",
      title: "两资产组合的波动率",
      cat: "econ",
      kind: "cartesian",
      // σ_p(w) = √(w²σ₁² + (1−w)²σ₂² + 2w(1−w)ρσ₁σ₂)：
      // 最低点就是最小方差组合（x 即权重 w）
      texts: ["\\sqrt{x^{2} \\sigma_1^{2} + (1 - x)^{2} \\sigma_2^{2} + 2 x (1 - x) \\rho \\sigma_1 \\sigma_2}"],
      params: {
        sigma_1: { v: 0.2, min: 0.02, max: 0.6 },
        sigma_2: { v: 0.3, min: 0.02, max: 0.6 },
        rho: { v: 0.3, min: -0.9, max: 0.9, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 1 }
    },
    // ---------- 物理（补充） ----------
    {
      id: "projectile",
      title: "抛体轨迹（斜抛）",
      cat: "physics",
      kind: "cartesian",
      // y = x·tanθ − g·x²/(2v²cos²θ)：θ 决定射程与最高点，v 决定尺度
      //
      // θ 的滑块范围是 25~65、初值 45 —— 那是「度」，不是弧度。
      // 但 tan/cos 吃的是弧度：直接写 tan(θ) 时 θ=45 被当成 45 弧度
      // （≡ 58.3°），画出来的射程与最高点都不是滑块上那个角度。
      // 乘 π/180 把度换算成弧度：tan(θ·π/180)、cos²(θ·π/180)
      texts: ["x \\tan(\\theta \\pi / 180) - \\frac{g x^{2}}{2 v^{2} \\cos^{2}(\\theta \\pi / 180)}"],
      params: {
        theta: { v: 45, min: 25, max: 65, animOn: true },
        v: { v: 20, min: 15, max: 25 },
        g: { v: 9.8, min: 9, max: 10.5 }
      },
      anim: { duration: 8 },
      // x 收到 55：默认 v=20、θ=45° 时射程 R = v²sin2θ/g = 40.8 m，
      // 顶点 (20.4, 10.2) —— 窗口只到 30 的话落地点永远在画面外，
      // 「抛物线落地」这个关键特征看不到
      view: { xMin: 0, xMax: 55 }
    },
    {
      id: "carnot-efficiency",
      title: "卡诺效率：1 − Tc/Th",
      cat: "physics",
      kind: "cartesian",
      // 两条等温线之间的温差越大效率越高，但永远卡在 100% 以下。
      // x 是冷端温度 Tc（K），必须小于热端温度 T_h
      texts: ["1 - \\frac{x}{T_h}"],
      params: { T_h: { v: 600, min: 350, max: 900, animOn: true } },
      anim: { duration: 7 },
      // x 用开尔文（100~350）：原来写成 0~1，效率恒在 0.997~1 之间，
      // 「永远卡在 100% 以下」这个要点根本看不出来
      view: { xMin: 100, xMax: 350 }
    },
    {
      id: "compton",
      title: "康普顿散射：波长偏移",
      cat: "physics",
      kind: "cartesian",
      // Δλ = 2.426(1 − cos θ) pm：电子的康普顿波长，正碰时偏移最大
      texts: ["2.426\\,(1 - \\cos(x))"],
      params: {},
      anim: { duration: 7 },
      // x 收到 π：偏移的最大值在 θ = π（背散射）处，是 2×2.426 = 4.85 pm，
      // 只画到 π/2 就只能看到一半
      view: { xMin: 0, xMax: 3.14159 }
    },
    {
      id: "coulomb",
      title: "库仑力与电势",
      cat: "physics",
      kind: "cartesian",
      // F = kq/x²、V = kq/x：同一个 kq，力比电势多一个 1/x。
      // k = 8.99×10⁹ N·m²/C²，这里把 10⁹ 提出来写进 8.99，
      // 所以 x 以 m 计、q 以 C 计、纵轴的力是 10⁹ N（电势是 10⁹ V）
      texts: ["\\frac{8.99 q}{x^{2}}", "\\frac{8.99 q}{x}"],
      params: { q: { v: 1, min: 0.2, max: 5, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.5, xMax: 5 }
    },
    // ---------- 机器学习（补充） ----------
    {
      id: "ml-l1-lasso",
      title: "L1 正则化（Lasso）",
      cat: "ml",
      kind: "cartesian",
      // 与岭回归的 L2 罚项对照：L1 的拐角会把解推到坐标轴上（系数正好为 0）
      texts: ["\\frac{1}{2}(x - w_0)^{2} + \\lambda \\left|x\\right|"],
      params: {
        w_0: { v: 1, min: -2, max: 2 },
        lambda: { v: 0.2, min: 0, max: 2, animOn: true }
      },
      anim: { duration: 7 },
      view: { xMin: -3, xMax: 3 }
    },
    {
      id: "ml-standardize",
      title: "标准化前后的分布",
      cat: "ml",
      kind: "cartesian",
      // 减去均值、除以标准差：同一份数据换个刻度，形状不变、位置归零。
      // 第一条是标准化之后的结果（均值 0、方差 1），
      // 第二条是标准化之前（均值 m、标准差 s）—— 两条都带归一化因子，
      // 面积都是 1（此前第一条少了 1/√(2π)、第二条少了 1/(s√(2π))，
      // 两条画出来根本不在一个量级上，「形状不变、位置归零」反而看不出来）
      texts: ["\\frac{1}{\\sqrt{2 \\pi}} e^{-x^{2}/2}", "\\frac{1}{s \\sqrt{2 \\pi}} e^{-\\left(\\frac{x - m}{s}\\right)^{2}/2}"],
      params: {
        m: { v: 2, min: -2, max: 4, animOn: true },
        s: { v: 1.5, min: 0.3, max: 3 }
      },
      anim: { duration: 7 },
      view: { xMin: -5, xMax: 9 }
    },
    // ---------- 3D 曲面（补充） ----------
    {
      id: "elliptic-paraboloid",
      title: "椭圆抛物面",
      cat: "surfaces",
      kind: "surface",
      // z = x²/a² + y²/b²：开口向上的碗，两个方向的曲率可以不同。
      // b 参与动画：两个方向的「胖瘦」一起变才看得出这是个椭圆抛物面
      texts: ["\\frac{x^{2}}{a^{2}} + \\frac{y^{2}}{b^{2}}"],
      params: {
        a: { v: 2, min: 0.5, max: 4 },
        b: { v: 3, min: 0.5, max: 4, animOn: true }
      },
      anim: { duration: 7 },
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "hyperboloid",
      title: "单叶双曲面（3D）",
      cat: "surfaces",
      kind: "surface",
      // z = c·√(x²/a² + y²/b² − 1)：单叶双曲面 x²/a² + y²/b² − z²/c² = 1 的上半支
      //
      // 此前写的是 √(x² − y²)，那是 z² = x² − y² ⟺ x² = y² + z²，
      // 也就是一个「圆锥」（顶点在原点、张开角 90°），不是双曲面：
      // 圆锥沿 x 轴收成一个尖点，双曲面则是在 z=0 处有一个「腰带」状的最小半径
      //
      // 单叶双曲面的 x/y 半径随 |z| 增大而增大，所以拿 z 当函数画不出来
      // （同一个 (x,y) 对应两个 z）。要画成高度场只能取上半支：
      //   z = c·√(x²/a² + y²/b² − 1)，定义域是 x²/a² + y²/b² ≥ 1
      // 即中间留一个洞（正是「收腰」的位置），z 从腰上往上张
      texts: ["\\sqrt{\\frac{x^{2}}{9} + \\frac{y^{2}}{4} - 1}"],
      params: {},
      // 采样域开到 x ±8、y ±5：原来的 ±4 里 z 最高只有 0.75，
      // 画面上是一圈贴地的薄边，「收腰 + 张开」的形态完全看不出来
      view3: { xMin: -8, xMax: 8, yMin: -5, yMax: 5 }
    }
  ];

  // src/app/preset-cats.js
  var PRESET_CATS = [
    { id: "all", label: "全部", short: "全部" },
    {
      id: "basic",
      label: "基础函数",
      short: "基础",
      order: [
        // 最常用
        "trig-basic",
        "quadratic",
        "exp-fn",
        "log-fn",
        "log-fn-dec",
        "power-fn",
        "linear-fn",
        "abs-v",
        "reciprocal",
        // 多项式与幂族：一次 → 三次 → 根 → 幂律 → 有理
        "poly-cubic",
        "sqrt-fn",
        "cbrt-fn",
        "root-family",
        "power-law",
        "rational",
        // 三角函数族：正切 → 反三角 → 倒数三角
        "tan-half",
        "arctan",
        "inverse-trig",
        "sec-csc",
        // 双曲与分段族：双曲 → 整流 → 限幅 → 取整 → 三角波
        "sqrt-quad",
        "rectify",
        "clamp-fn",
        "ceil-fn",
        "triangle-wave",
        // 进阶：圆锥曲线（椭圆 / 双曲线 / 抛物线）
        "conic-curves"
      ]
    },
    {
      id: "views",
      label: "常用函数",
      short: "常用",
      order: [
        "gauss",
        "sigmoid",
        "logistic",
        "damped",
        "sinc",
        "wavelet",
        "catenary",
        // 波包家族：啁啾 → 双峰混合 → 孤立波；最后是两种尖峰的对照
        "chirp",
        "bimodal",
        "sech-deriv",
        "gauss-lorentz"
      ]
    },
    {
      id: "calc",
      label: "微积分",
      short: "微积分",
      order: [
        "deriv-integral",
        "taylor-sin",
        "taylor-exp",
        "difference-quotient",
        "chain-rule",
        "product-rule",
        "func-inverse",
        "tangent-secant",
        // 基本求导（exp/log、幂函数）→ 泰勒族续（余弦、ln(1+x)）→ 二项式定理
        "deriv-exp-log",
        "deriv-power",
        "taylor-cos",
        "taylor-log",
        "binomial-thm",
        // 高阶与几何应用：二阶导数 → 曲率 → 隐函数 → 微分
        "second-deriv",
        "curvature",
        "implicit-deriv",
        "linear-approx",
        // 极限族收尾：等价无穷小 → 洛必达
        "equiv-inf",
        "lhopital"
      ]
    },
    {
      id: "ml",
      label: "机器学习",
      short: "机器学习",
      order: [
        "ml-act-family",
        "ml-softmax",
        "ml-loss-margin",
        "ml-lr-schedule",
        "ml-saturation",
        "ml-logreg",
        "ml-ridge",
        "ml-standardize",
        // 激活函数续 → 损失族续 → 正则化续（L1 对 L2）
        "ml-act-smooth",
        "ml-loss-huber",
        "ml-l1-lasso",
        // 评估：阈值与精确率召回 → ROC → 核方法
        "ml-threshold",
        "ml-roc",
        "ml-kernel"
      ]
    },
    {
      id: "math",
      label: "数学与定理",
      short: "数学",
      order: [
        "math-constants",
        "hyperbolic",
        "erf",
        "newton-sqrt2",
        "fib-binet",
        "geom-series",
        "stirling",
        "delta-gauss",
        // 迭代法：不动点 → 连分数
        "fixed-point",
        "continued-fraction",
        // 多项式族：切比雪夫 → 切比雪夫与余弦 → 勒让德 → 埃尔米特 → 拉盖尔
        "chebyshev",
        "chebyshev-cos",
        "legendre",
        "hermite",
        "laguerre",
        // 特殊函数与逼近：贝塞尔 → 黎曼 ζ → 狄利克雷核 → 帕德 → 高斯积分
        "bessel-j0",
        "riemann-zeta",
        "dirichlet-kernel",
        "pade-tanh",
        "gaussian-integral",
        // 数论收尾
        "prime-thm"
      ]
    },
    {
      id: "prob",
      label: "概率与统计",
      short: "统计",
      order: [
        "prob-normal",
        "prob-poisson",
        "prob-exponential",
        "prob-clt",
        "prob-binomial",
        "prob-uniform",
        "prob-bayes",
        "prob-likelihood",
        "prob-randomwalk",
        // 连续分布族：对数正态 → 伽马 → Beta → 卡方 → t → 柯西 → 韦布尔（及其生存函数）
        "prob-lognormal",
        "prob-gamma",
        "prob-beta",
        "prob-chi2",
        "prob-t",
        "prob-cauchy",
        "prob-weibull",
        "prob-weibull-survival",
        // 离散分布与极值：几何 → 样本最大值 → 帕累托
        "prob-geometric",
        "prob-max-dist",
        "prob-pareto",
        // 统计推断：样本量与置信区间 → 最小二乘 → Box-Cox 变换
        "prob-margin",
        "prob-least-squares",
        "prob-boxcox",
        // 随机过程与信息论收尾
        "prob-markov",
        "binary-entropy"
      ]
    },
    {
      id: "physics",
      label: "物理",
      short: "物理",
      order: [
        "radioactive",
        "shm-phase",
        "projectile",
        "photoelectric",
        "planck-law",
        "photon-energy",
        "standing-wave",
        "double-slit",
        "pendulum-phase",
        "relativity",
        // 统计力学：玻尔兹曼因子 → 麦克斯韦速率 → 费米-狄拉克 → 玻色-爱因斯坦
        "boltzmann",
        "maxwell-speed",
        "fermi-dirac",
        "bose-einstein",
        // 原子与量子：玻尔能级 → 谐振子波函数 → 无限深势阱 → 德布罗意 → 康普顿
        "bohr-levels",
        "ho-wavefn",
        "infinite-well",
        "de-broglie",
        "compton",
        // 波动与散射：单缝衍射 → 卢瑟福散射
        "single-slit",
        "rutherford",
        // 力学与天体力学：开普勒第三定律 → 引力势
        "kepler-3",
        "gravity-potential",
        // 电磁与波动：库仑力 → 多普勒 → 折射
        "coulomb",
        "doppler",
        "snell-law",
        // 阻尼与暂态：受迫叠加 → 相图螺旋收敛
        "underdamped",
        "damped-spiral",
        // 热力学收尾：充电曲线 → 范德瓦耳斯 → 卡诺效率
        "sat-exp",
        "vanderwaals",
        "carnot-efficiency"
      ]
    },
    {
      id: "signals",
      label: "信号与波动",
      short: "信号",
      order: [
        "fourier",
        "sine-sum",
        "am-wave",
        "fm-wave",
        "square-wave",
        "rc-lowpass",
        "aliasing",
        "hann-window",
        // 傅里叶族续：截断级数 → 三角波 → 锯齿波
        "fourier-n",
        "triangle-fs",
        "sawtooth-fs",
        // 衍射与干涉：衍射强度 → 多缝包络 → 三角脉冲
        "sinc-pow2",
        "pulse-train",
        "tri-pulse",
        // 变换性质：卷积 → 频移；最后是二阶系统的共振曲线
        "conv-gauss",
        "spectrum-shift",
        "resonance-curve"
      ]
    },
    {
      id: "cs",
      label: "计算机科学",
      short: "计算机",
      order: [
        "complexity",
        "sort-compare",
        "quicksort-ops",
        "recursion-blowup",
        "gradient-descent",
        "birthday",
        "amdahl",
        "bloom",
        // 算法与数据结构：逆序对 → 完全图 → 洗牌期望 → B+ 树 → BFS
        "inversions",
        "complete-graph",
        "shuffle-expected",
        "btree-depth",
        "bfs-nodes",
        // 网络与传输：慢启动 → 吞吐量 → 传输时间
        "tcp-congestion",
        "tcp-throughput",
        "net-transfer",
        // 存储与调度：缓存命中 → LRU 缺页 → 负载均衡 → 排队论
        "cache-hit",
        "lru-fault",
        "load-balance",
        "mm1-queue"
      ]
    },
    {
      id: "econ",
      label: "经济与金融",
      short: "经济",
      order: [
        "compound-int",
        "supply-demand",
        "compound-cont",
        "annuity-pv",
        "gordon-model",
        "bond-price",
        "lorenz-curve",
        "black-scholes",
        // 宏观：凯恩斯消费 → 支出乘数 → 货币乘数 → 费雪方程 → 菲利普斯曲线
        "keynes-cons",
        "multiplier",
        "money-multiplier",
        "fisher",
        "phillips",
        // 生产与成本：柯布-道格拉斯 → 边际成本与平均成本
        "cobb-douglas",
        "cost-curves",
        // 风险与效用收尾：效用形状 → CAPM → 组合波动率
        "utility-shapes",
        "capm",
        "portfolio-vol"
      ]
    },
    {
      id: "chem",
      label: "化学与生物",
      short: "化学",
      order: [
        "michaelis-menten",
        "arrhenius",
        "buffer-ph",
        "ph-scale",
        "lambda-freq",
        "hill-curve",
        "pop-growth-rate",
        "nernst",
        // 酶动力学续：反应级数 → 竞争性抑制 → 酶活性的 pH 依赖
        "kinetics-order",
        "competitive-inhibition",
        "enzyme-ph",
        // 药物与体外：药代动力学 → 渗透压 → 溶解度积
        "drug-kinetics",
        "vanthoff",
        "vanthoff-solubility",
        // 群体与代谢收尾：哈迪-温伯格 → 光合作用
        "hardy-weinberg",
        "photosynthesis"
      ]
    },
    {
      id: "curves",
      label: "经典曲线",
      short: "曲线",
      order: [
        "lissajous",
        "cardioid",
        "rose",
        "spiral",
        "cycloid",
        "trefoil",
        "butterfly",
        "param-butterfly",
        // 螺线族：对数螺线 → 倒数螺线 → 费马螺线 → 螺旋玫瑰 → 绝对值花瓣
        "log-spiral",
        "reciprocal-spiral",
        "fermat-spiral",
        "spiral-rose",
        "flower-abs",
        // 轮线族：外摆线 → 内旋轮线（两型）→ 反摆线 → 月牙线 → 三尖瓣线
        "epicycloid",
        "hypotrochoid",
        "hypotrochoid-deep",
        "procycloid",
        "nephroid",
        "deltoid",
        // 经典代数曲线：星形线 → 双纽线 → 蚶线 → 卡特林曲线
        "astroid",
        "lemniscate",
        "limacon",
        "cathcart",
        // 几何构造与应用：渐开线 → 贝塞尔 → 开普勒轨道 → 椭圆 → 超椭圆
        "involute",
        "bezier-cubic",
        "kepler-orbit",
        "ellipse-param",
        "superellipse"
      ]
    },
    {
      id: "surfaces",
      label: "3D 曲面",
      short: "3D",
      order: [
        "gauss3d",
        "surface-wave",
        "paraboloid",
        "mexican-hat",
        "ripple",
        "monkey",
        "torus",
        "saddle2",
        // 波动与干涉：交叉波纹 → 双源干涉 → 正弦鞍纹 → 高斯波脊 → 螺旋面
        "mixwave",
        "wave-interf",
        "saddle-sin",
        "gauss-ripple",
        "spiral-surface",
        // 势阱与峰：火山口 → 双峰丘 → 量子双阱 → 引力势阱
        "volcano",
        "bumps",
        "double-well",
        "gravity-well-3d",
        // 基本几何体：半球 → 圆锥面 → 正弦柱面 → 椭球面
        "hemisphere",
        "cone-surface",
        "sin-cylinder",
        "ellipsoid",
        // 二次曲面：椭圆抛物面 → 抛物柱面 → 双曲柱面 → 单叶双曲面
        "elliptic-paraboloid",
        "parabolic-cylinder",
        "hyperbolic-cylinder",
        "hyperboloid",
        // 特殊曲面收尾：极坐标花瓣面 → 费马球 → 二维高斯密度面
        "petal-surface",
        "fisher-sphere",
        "gauss-2d"
      ]
    },
    {
      id: "special",
      label: "分段与特殊函数",
      short: "分段",
      order: [
        "piecewise",
        "heaviside",
        "sign-fn",
        "staircase",
        "abs-sin",
        "gamma-fn",
        "factorial",
        // 小数部分 → 平滑阶跃 → 光滑上下界（平滑 min/max 挨着放，便于对照）
        "sawtooth-floor",
        "soft-step",
        "smooth-min",
        "smooth-max"
      ]
    }
  ];

  // src/app/state.js
  var _uid = 1;
  function uid() {
    return "p" + Date.now().toString(36) + _uid++;
  }
  var EASING_IDS = Object.keys(EASINGS);
  var TAU4 = Math.PI * 2;
  var ANIM_DEFAULTS = { playing: false, progress: 0, duration: 6, easing: "linear", loop: "loop", reverse: false };
  var DEFAULT_VIEW2D = { xMin: -10, xMax: 10, yMin: -6, yMax: 6, autoY: true };
  var DEFAULT_VIEW3D = { xMin: -3, xMax: 3, yMin: -3, yMax: 3, zMin: null, zMax: null };
  var DEFAULT_VIEW3D_CAM = {
    res: 36,
    yaw: 0.7,
    pitch: 0.5,
    zoom: 1,
    shade: true,
    wire: true,
    colorZ: true,
    autorotate: false,
    zRatio: 1
  };
  var ROT_SPEED = 0.24;
  var TRACE_MODES = /* @__PURE__ */ new Set(["off", "fade", "keep"]);
  var KIND_IDS = /* @__PURE__ */ new Set(["cartesian", "polar", "parametric", "surface"]);
  function num(v, fallback, { min = -1e12, max = 1e12 } = {}) {
    const n = typeof v === "number" ? v : parseFloat(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  }
  function bool(v) {
    return v === true;
  }
  function span(raw, lo, hi) {
    const a = num(raw?.[0], lo), b = num(raw?.[1], hi);
    return b > a ? [a, b] : [lo, hi];
  }
  var BASE_KEYS_2D = ["xMin", "xMax", "yMin", "yMax"];
  var BASE_KEYS_3D = ["xMin", "xMax", "yMin", "yMax"];
  function pickBase(src, keys) {
    if (!src || typeof src !== "object") return null;
    const o = {};
    for (const k of keys) {
      const v = src[k];
      if (typeof v === "number" && Number.isFinite(v)) o[k] = Math.min(1e12, Math.max(-1e12, v));
    }
    return Object.keys(o).length ? o : null;
  }
  function pickBaseT(raw) {
    if (!Array.isArray(raw) || raw.length !== 2) return null;
    const a = raw[0], b = raw[1];
    if (typeof a !== "number" || typeof b !== "number" || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (b <= a) return null;
    return [Math.min(1e12, Math.max(-1e12, a)), Math.min(1e12, Math.max(-1e12, b))];
  }
  function clearViewBase(state) {
    state.viewBase = { v2: null, v3: null, t: null };
    return state;
  }
  function baseSnapshot(base) {
    const v2 = pickBase(base?.v2, BASE_KEYS_2D);
    const v3 = pickBase(base?.v3, BASE_KEYS_3D);
    const t = pickBaseT(base?.t);
    if (!v2 && !v3 && !t) return null;
    return { v2, v3, t };
  }
  function defaultState() {
    return {
      version: 1,
      theme: "dark",
      // 'light' | 'dark'（默认深色；旧存档的 'auto' 读侧清为默认）
      kind: "cartesian",
      // 'cartesian' | 'polar' | 'parametric' | 'surface'
      plots: [{ id: uid(), text: "", text2: "", visible: true }],
      // null 原型：公式里合法出现 __proto__ / constructor 这类符号名时，
      // 普通对象上 `if (!paramCfg[name])` 读到原型恒为真 → 参数永不创建、
      // 求值恒 NaN，曲线整条空白且无任何报错
      paramCfg: /* @__PURE__ */ Object.create(null),
      // name → { v, min, max, step, animOn, phase }
      // 切到参数方程/曲面时暂存的多余曲线（serialize 传入后写入存档 pk 字段）
      parkedPlots: null,
      // 暂存曲线所属的坐标系：暂存曲线是用「切走之前」的那套解析规则写的，
      // 用当前坐标系重新解析会得到完全不同的参数集（见 model.js 的 syncParams）
      parkedKind: null,
      anim: { ...ANIM_DEFAULTS },
      view2d: { ...DEFAULT_VIEW2D, tMin: 0, tMax: TAU4 },
      view3d: { ...DEFAULT_VIEW3D, ...DEFAULT_VIEW3D_CAM },
      // 「重置视图」的还原目标：当前这条公式/预设自带的显示范围。
      // 预设的窗口是按公式的尺度挑的（阻尼振荡 x∈[-1,12]、玫瑰线 ±1.15、
      // 高斯丘 x/y ±4），拿通用出厂值重置会把它们缩成中间一小团。
      // null = 该项没有自带范围，用出厂默认；公式一改就作废（见 clearViewBase）。
      viewBase: { v2: null, v3: null, t: null },
      // lineWidth 必须落在样式页滑块的步进格上（min 1、step 0.2）：2.25 会让
      // 滑块实际值与状态值不一致，且读数 toFixed(1) 显示 2.3 与滑块的 2.2 打架
      style: { grid: true, minor: true, labels: true, lineWidth: 2.2, equalAspect: false, trace: "off", legend: true }
    };
  }
  function defaultParamCfg() {
    return { v: 1, min: -5, max: 5, step: 0.01, animOn: false, phase: 0 };
  }
  function snapParamValue(cfg, v, opts = {}) {
    if (!Number.isFinite(v)) return v;
    const min = Number.isFinite(cfg?.min) ? cfg.min : 0;
    const max = Number.isFinite(cfg?.max) ? cfg.max : min + 1;
    const step = Number.isFinite(cfg?.step) && cfg.step > 0 ? cfg.step : 1;
    let n = Math.round((v - min) / step);
    if (opts.clamp !== false) {
      const nMax = Math.max(0, Math.floor((max - min) / step + 1e-9));
      if (n < 0) n = 0;
      if (n > nMax) n = nMax;
    }
    const snapped = Number((min + n * step).toFixed(12));
    if (opts.clamp === false) return snapped;
    if (snapped < min) return min;
    if (snapped > max) return max;
    return snapped;
  }
  var PRESETS = [
    // ---------- 常用函数（直角坐标） ----------
    {
      id: "gauss",
      title: "高斯函数",
      cat: "views",
      kind: "cartesian",
      texts: ["\\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}"],
      params: { mu: { v: 0, min: -4, max: 4, animOn: true }, sigma: { v: 0.7, min: 0.15, max: 2.5 } },
      anim: { duration: 5 },
      view: { xMin: -6, xMax: 6 }
    },
    {
      id: "sigmoid",
      title: "Sigmoid 函数",
      cat: "views",
      kind: "cartesian",
      texts: ["\\frac{1}{1 + e^{-k x}}"],
      params: { k: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -8, xMax: 8 }
    },
    {
      id: "logistic",
      title: "Logistic 增长",
      cat: "views",
      kind: "cartesian",
      texts: ["\\frac{L}{1 + A e^{-k x}}"],
      params: { L: { v: 5, min: 0.5, max: 10 }, A: { v: 8, min: 1, max: 40 }, k: { v: 1.2, min: 0.1, max: 6, animOn: true } },
      anim: { duration: 5 },
      view: { xMin: -12, xMax: 12 }
    },
    {
      id: "catenary",
      title: "悬链线",
      cat: "views",
      kind: "cartesian",
      texts: ["a\\cosh\\left(\\frac{x}{a}\\right)"],
      // a 的范围收到 0.6~1.6 并让它参与动画：
      // a = 0.4 时 x/a 达 6.5，画面上只剩近乎垂直的一小段（y 冲到 133）；
      // a = 2.5 时 x/a 只有 ±1.04，又是底部一小截，都看不出「悬链」
      params: { a: { v: 1, min: 0.6, max: 1.6, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -2.6, xMax: 2.6 }
    },
    {
      id: "sinc",
      title: "Sinc 函数",
      cat: "views",
      kind: "cartesian",
      // x = 0 处原式是 0/0（画出来是峰顶上有个洞），用 cases 补成 a ——
      // 采样点数为奇数时 x=0 正好落在采样点上，洞会露出来
      texts: ["\\begin{cases} a & \\text{若 } x = 0 \\\\ \\frac{\\sin(a x)}{x} & \\text{否则} \\end{cases}"],
      params: { a: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -12, xMax: 12 }
    },
    {
      id: "damped",
      title: "阻尼振荡",
      cat: "views",
      kind: "cartesian",
      texts: ["A e^{-a x} \\sin(\\omega x)"],
      // A 的范围收到 ±1.4：包络 A·e^{-a x} 在 x=0 处最大，等于 |A|，
      // 窗口固定在 ±1.4，A 再大就把曲线推出画面了（拖滑块时看不见）
      params: { A: { v: 1, min: -1.4, max: 1.4 }, a: { v: 0.35, min: 0, max: 1.5 }, omega: { v: 7, min: 1, max: 20, animOn: true } },
      anim: { duration: 7, easing: "linear", loop: "pingpong" },
      // x 从 0 起：e^{-a x} 在 x<0 时是 e^{a|x|}（越往回越大），
      // 阻尼振子往回看是发散的，负半轴本来就不该画
      view: { xMin: 0, xMax: 10, yMin: -1.45, yMax: 1.45, autoY: false }
    },
    {
      id: "wavelet",
      title: "波包",
      cat: "views",
      kind: "cartesian",
      texts: ["\\sin(a x) e^{-x^2 / 4}"],
      params: { a: { v: 4, min: 1, max: 10, animOn: true } },
      anim: { duration: 7, loop: "pingpong" },
      view: { xMin: -9, xMax: 9, yMin: -1.1, yMax: 1.1, autoY: false }
    },
    {
      id: "chirp",
      title: "线性啁啾",
      cat: "views",
      kind: "cartesian",
      texts: ["\\sin\\left(x^2 / 8\\right)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -14, xMax: 14, yMin: -1.2, yMax: 1.2, autoY: false }
    },
    {
      id: "bimodal",
      title: "双峰混合",
      cat: "views",
      kind: "cartesian",
      texts: ["e^{-x^2} + b e^{-(x - 2)^2}"],
      params: { b: { v: 0.55, min: 0, max: 1.5, animOn: true } },
      anim: { duration: 6, loop: "pingpong" },
      view: { xMin: -4, xMax: 6 }
    },
    {
      id: "sech-deriv",
      title: "孤立波",
      cat: "views",
      kind: "cartesian",
      texts: ["\\frac{k}{\\cosh^2\\left(k x / 2\\right)}"],
      params: { k: { v: 1, min: 0.3, max: 3, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -6, xMax: 6 }
    },
    // ---------- 机器学习（直角坐标 / 参数方程 / 3D 曲面） ----------
    {
      id: "ml-act-family",
      title: "常用激活函数对比",
      cat: "ml",
      kind: "cartesian",
      // 深度网络里最常见的六条激活曲线：ReLU / Leaky ReLU / ELU / GELU /
      // Swish(SiLU) / Softplus。x 较大时它们都近似 y = x，差别全在负半轴与原点附近
      texts: [
        "\\max(0, x)",
        "\\max(\\alpha x, x)",
        "\\max(0, x) + \\min(0, e^{x} - 1)",
        "x \\frac{1 + \\operatorname{erf}(x / \\sqrt{2})}{2}",
        "x \\frac{1}{1 + e^{-x}}",
        "\\ln(1 + e^{x})"
      ],
      // α 是 Leaky ReLU 的负半轴斜率：它平时取 0.01，但在整幅画面里
      // 与 ReLU 几乎重合（x=-4 时只差 0.04），所以给它一根能拨的滑块
      params: { alpha: { v: 0.1, min: 0.01, max: 0.25, animOn: true } },
      anim: { duration: 8 },
      // 负半轴最深的是 ELU（-0.98），正半轴最高的是 Softplus（4.02）
      view: { xMin: -4, xMax: 4, yMin: -1.05, yMax: 4.1, autoY: false }
    },
    {
      id: "ml-act-smooth",
      title: "饱和激活函数对比",
      cat: "ml",
      kind: "cartesian",
      // Sigmoid 与 tanh：k 决定饱和速度，k 大了就是典型的 S 形。
      // 注意两者在原点的斜率并不相同（sigmoid 是 k/4，tanh 是 k）——
      // 形状像，但不是同一个函数的两种写法
      texts: ["\\frac{1}{1 + e^{-k x}}", "\\tanh(k x)"],
      params: { k: { v: 1, min: 0.3, max: 5, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -4, xMax: 4, yMin: -1.05, yMax: 1.05, autoY: false }
    },
    {
      id: "ml-softmax",
      title: "Softmax 与温度",
      cat: "ml",
      kind: "cartesian",
      // 两个 logit 相差 2x 时 softmax 的分配；温度 T 越低越「自信」（趋近 0/1）
      texts: ["\\frac{1}{1 + e^{-2x/T}}", "\\frac{1}{1 + e^{2x/T}}"],
      params: { T: { v: 1, min: 0.2, max: 3, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -6, xMax: 6, yMin: -0.03, yMax: 1.03, autoY: false }
    },
    {
      id: "ml-loss-margin",
      title: "分类损失对比（间隔）",
      cat: "ml",
      kind: "cartesian",
      // 间隔 m = y·f(x)：m>0 即预测正确。0-1 损失、hinge、交叉熵三条曲线
      // 说明「同样判对的样本，置信度不同会罚得差多少」
      texts: [
        "\\begin{cases} 0 & \\text{若 } x > 0 \\\\ 1 & \\text{否则} \\end{cases}",
        "\\max(0, 1 - x)",
        "\\ln(1 + e^{-x})"
      ],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -2, xMax: 4, yMin: -0.05, yMax: 3.1, autoY: false }
    },
    {
      id: "ml-loss-huber",
      title: "Huber 损失与平方、绝对损失",
      cat: "ml",
      kind: "cartesian",
      // 残差 x：平方损失处处光滑但 outlier 主导，绝对损失抗噪却在 0 处不可导，
      // Huber 取两者的折中（阈值 δ）。
      // 平方损失写成 ½x²（教科书里梯度下降常用的那个带 1/2 的版本）：
      // 这样 Huber 在 |x| ≤ δ 与它完全重合，|x| > δ 才切到线性
      texts: [
        "0.5 x^{2}",
        "\\left|x\\right|",
        "\\begin{cases} 0.5 x^{2} & \\text{若 } x^{2} \\le \\delta^{2} \\\\ \\left|x\\right| - \\frac{\\delta}{2} & \\text{否则} \\end{cases}"
      ],
      params: { delta: { v: 1, min: 0.2, max: 3, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -3, xMax: 3, yMin: -0.05, yMax: 4.8, autoY: false }
    },
    {
      id: "ml-threshold",
      title: "阈值、精确率、召回率与 F1",
      cat: "ml",
      kind: "cartesian",
      // 模型：正例 100 个、负例 100·r 个（r = 类别不平衡程度，默认 10），
      // 阈值 θ = x。正例的分数均匀铺在 [0,1] 里，负例的分数集中在低分端：
      //   TP = 100(1−θ)、FP = 100·r·(1−θ)²、FN = 100θ
      // 于是精确率 = TP/(TP+FP) = 1/(1 + r(1−θ))（随 θ 上升），
      // 召回率 = TP/100 = 1−θ（随 θ 下降），
      // F1 = 2TP/(2TP + FP + FN) = 2(1−θ)/(2(1−θ) + r(1−θ)² + θ)。
      // 阈值抬高 → 召回掉、精确率涨，正是「精确率-召回率权衡」
      texts: [
        "\\frac{1}{1 + r (1 - x)}",
        "1 - x",
        "\\frac{2 (1 - x)}{2 (1 - x) + r (1 - x)^{2} + x}"
      ],
      params: { r: { v: 10, min: 1, max: 50, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 1, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "ml-roc",
      title: "ROC 曲线",
      cat: "ml",
      kind: "parametric",
      // FPR = t，TPR = t^b：b=1 是随机猜测的对角线，b<1 越弯越好
      // （b 的上限收到 1：b>1 时曲线跑到对角线下方，AUC < 0.5，
      //  那不是一条可能出现的 ROC）
      texts: ["t", "t^{b}"],
      params: { b: { v: 0.5, min: 0.15, max: 1, animOn: true } },
      anim: { duration: 7 },
      tDomain: [0, 1],
      view: { xMin: 0, xMax: 1, yMin: 0, yMax: 1 }
    },
    {
      id: "ml-saturation",
      title: "梯度消失（sigmoid 的导数）",
      cat: "ml",
      kind: "cartesian",
      // 三条 sigmoid 的导数（都按各自的峰值归一化到 1，所以能画在一起比）：
      //   σ'(kx) = k/(4cosh²(kx/2))，除掉峰值 k/4 后就是 1/cosh²(kx/2)
      // 输入尺度 k 一大，同一个 |x| 处导数就趋近 0 —— 梯度消失的直观来源。
      // （此前画的是 sigmoid 本身，标题说的「梯度消失」在图上根本看不到）
      texts: ["\\frac{1}{\\cosh^{2}(x / 2)}", "\\frac{1}{\\cosh^{2}(5 x / 2)}", "\\frac{1}{\\cosh^{2}(x / 10)}"],
      params: {},
      anim: { duration: 7 },
      view: { xMin: -4, xMax: 4, yMin: -0.03, yMax: 1.03, autoY: false }
    },
    {
      id: "ml-lr-schedule",
      title: "学习率退火（余弦）",
      cat: "ml",
      kind: "cartesian",
      // η/2·(1+cos(π·min(t/T,1)))：从 η 退火到 0（min 夹住 t/T，
      // 让训练步数超过 T 之后保持 0，而不是继续来回摆）
      texts: ["\\frac{\\eta}{2} (1 + \\cos(\\pi \\min(x / T, 1)))"],
      params: { eta: { v: 0.1, min: 0.01, max: 0.5 }, T: { v: 20, min: 5, max: 40, animOn: true } },
      anim: { duration: 8 },
      // T 的上限收到 40（与 x 窗口同宽）：T > 40 时 min(x/T,1) 在窗口里
      // 永远取不到 1，曲线降不到 0，「退火到 0」这个看点被裁在画面外。
      // T 的初值是 20，余弦正好占满窗口的一半，后半程是一条 y=0 的平线
      // y 交给 autoY：η 的初值 0.1，窗口按 0.55 开的话曲线只占底部两成
      view: { xMin: 0, xMax: 40 }
    },
    {
      id: "ml-ridge",
      title: "L2 正则化（岭回归）",
      cat: "ml",
      kind: "cartesian",
      // 目标函数 J(w) = ½(w-w₀)² + λw²：λ 越大，最优解被拉得越靠近 0
      // （偏差-方差权衡里「收缩」的那一半）
      texts: ["\\frac{1}{2} (x - w_0)^{2} + \\lambda x^{2}"],
      params: { w_0: { v: 1, min: -2, max: 2 }, lambda: { v: 1, min: 0, max: 10, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "ml-kernel",
      title: "RBF 核相似度",
      cat: "ml",
      kind: "cartesian",
      // 高斯核 k(d) = exp(-d²/2σ²) 与指数核 k(d) = exp(-|d|/σ)：
      // 两条共用同一个带宽 σ，才好比较「同样的 σ 下谁更平坦」；
      // σ 越小越「挑剔」（只认几乎相同的样本）
      texts: ["e^{-x^{2} / (2 \\sigma^{2})}", "e^{-\\left|x\\right| / \\sigma}"],
      params: { sigma: { v: 1, min: 0.3, max: 3, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -5, xMax: 5, yMin: -0.03, yMax: 1.05, autoY: false }
    },
    {
      id: "ml-logreg",
      title: "逻辑回归概率面（3D）",
      cat: "ml",
      kind: "surface",
      // σ(w·x + b·y)：决策面在三维里被压成一张概率曲面，
      // 0.5 的那条等高线其实是直线 w·x + b·y = 0（从原点出发的那个平面），
      // 两端趋于 0 / 1
      texts: ["\\frac{1}{1 + e^{-(w x + b y)}}"],
      params: { w: { v: 1, min: 0.2, max: 3, animOn: true }, b: { v: 1, min: 0.2, max: 3 } },
      anim: { duration: 7 },
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    // ---------- 数学与定理（直角坐标） ----------
    {
      id: "hyperbolic",
      title: "双曲函数",
      cat: "math",
      kind: "cartesian",
      texts: ["\\sinh(x)", "\\cosh(x)", "\\tanh(x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -2.5, xMax: 2.5, yMin: -7, yMax: 7, autoY: false }
    },
    {
      id: "erf",
      title: "误差函数与正态 CDF",
      cat: "math",
      kind: "cartesian",
      // erf(x) = 2Φ(x√2) − 1：第二条是标准正态的 CDF Φ(x)，
      // 与第一条摆在一起才看得出「误差函数就是正态 CDF 的另一种写法」
      texts: ["\\operatorname{erf}(a x)", "\\frac{1}{2}(1 + \\operatorname{erf}(x / \\sqrt{2}))"],
      params: { a: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4 }
    },
    {
      id: "delta-gauss",
      title: "δ 函数的高斯近似",
      cat: "math",
      kind: "cartesian",
      // δ 的三种高斯近似：a/√π·e^{−a²x²}（a = 1, 2, 4）——
      // 三条都按「面积为 1」归一化，a 越大峰越高、越窄
      texts: ["\\frac{1}{\\sqrt{\\pi}} e^{-x^{2}}", "\\frac{2}{\\sqrt{\\pi}} e^{-4 x^{2}}", "\\frac{4}{\\sqrt{\\pi}} e^{-16 x^{2}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1.5, xMax: 1.5, yMin: -0.2, yMax: 2.5, autoY: false }
    },
    {
      id: "dirichlet-kernel",
      title: "狄利克雷核",
      cat: "math",
      kind: "cartesian",
      // D₆(x) = 1 + 2Σcos(kx)：主瓣高 13、宽度只有 2π/13 ≈ 0.48。
      // x 窗口收到 ±1.5：开到 ±15 的话主瓣细成一根针，
      // 「主瓣高、旁瓣迅速衰减」这个特征完全看不出来
      texts: ["1 + 2\\cos(x) + 2\\cos(2x) + 2\\cos(3x) + 2\\cos(4x) + 2\\cos(5x) + 2\\cos(6x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1.5, xMax: 1.5, yMin: -3.2, yMax: 14, autoY: false }
    },
    {
      id: "fib-binet",
      title: "斐波那契通项公式",
      cat: "math",
      kind: "cartesian",
      // 邦内公式的第二根是负数 (1-√5)/2：负底数的非整数次幂在实数域是 NaN，
      // 整条曲线会静默变成空白。写成 |ψ|^x·cos(πx)（整数 x 上与 ψ^x 完全等价）
      // 才能在实数域连续画出来。
      texts: ["\\frac{\\left(\\frac{1 + \\sqrt{5}}{2}\\right)^{x} - \\left(\\frac{\\sqrt{5} - 1}{2}\\right)^{x} \\cos(\\pi x)}{\\sqrt{5}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 25, yMin: -2e3, yMax: 8e4, autoY: false }
    },
    {
      id: "chebyshev",
      title: "切比雪夫多项式",
      cat: "math",
      kind: "cartesian",
      // T₃ 与 T₅：同一族里放两条，才看得出「次数越高波越多」
      texts: ["4 x^{3} - 3 x", "16 x^{5} - 20 x^{3} + 5 x"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1, xMax: 1, yMin: -1.15, yMax: 1.15, autoY: false }
    },
    {
      id: "legendre",
      title: "勒让德多项式",
      cat: "math",
      kind: "cartesian",
      texts: ["\\frac{1}{2}\\left(3 x^{2} - 1\\right)", "\\frac{1}{2}\\left(5 x^{3} - 3 x\\right)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1.02, xMax: 1.02, yMin: -1.15, yMax: 1.15, autoY: false }
    },
    {
      id: "hermite",
      title: "埃尔米特多项式",
      cat: "math",
      kind: "cartesian",
      // 用的是物理学家约定（H₂ = 4x²−2、H₄ = 16x⁴−48x²+12）；
      // 概率学家约定（He₂ = x²−1）是另一个族，别对着书核错
      texts: ["4 x^{2} - 2", "16 x^{4} - 48 x^{2} + 12"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1.4, xMax: 1.4, yMin: -26, yMax: 13, autoY: false }
    },
    {
      id: "laguerre",
      title: "拉盖尔多项式",
      cat: "math",
      kind: "cartesian",
      texts: ["1 - 2 x + \\frac{x^{2}}{2}", "1 - 3 x + \\frac{3 x^{2}}{2} - \\frac{x^{3}}{6}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 4, yMin: -1.5, yMax: 3.5, autoY: false }
    },
    {
      id: "prime-thm",
      title: "素数定理近似 π(x)",
      cat: "math",
      kind: "cartesian",
      texts: ["\\frac{x}{\\ln(x)}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 2, xMax: 120, yMin: -1, yMax: 30, autoY: false }
    },
    // ---------- 概率与统计（直角坐标） ----------
    {
      id: "prob-normal",
      title: "标准正态分布",
      cat: "prob",
      kind: "cartesian",
      // 概率密度 φ(x) 与累积分布 Φ(x)：曲线下的面积就是概率
      texts: ["\\frac{1}{\\sqrt{2\\pi}} e^{-x^{2}/2}", "\\frac{1}{2} (1 + \\operatorname{erf}(x / \\sqrt{2}))"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -4, xMax: 4, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "prob-poisson",
      title: "泊松分布",
      cat: "prob",
      kind: "cartesian",
      // P(X=k) = e^{-λ}λ^k/k!：λ 是均值，也是方差
      texts: ["\\frac{e^{-\\lambda} \\lambda^{x}}{x!}"],
      params: { lambda: { v: 3, min: 1, max: 10, animOn: true } },
      anim: { duration: 7 },
      // λ=1 时 P(0)=P(1)=0.368 是最高点；λ=10 时峰值降到 0.13 并右移到 k≈10
      view: { xMin: 0, xMax: 12, yMin: -5e-3, yMax: 0.45, autoY: false }
    },
    {
      id: "prob-exponential",
      title: "指数分布",
      cat: "prob",
      kind: "cartesian",
      // f(t) = λe^{-λt}：等待下一次事件的时间，无记忆性
      texts: ["\\lambda e^{-\\lambda x}"],
      params: { lambda: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 8, yMin: -0.05, yMax: 4.2, autoY: false }
    },
    {
      id: "prob-beta",
      title: "Beta 分布",
      cat: "prob",
      kind: "cartesian",
      // B(a,b) = Γ(a)Γ(b)/Γ(a+b) 的归一化版本；a=b 是对称的，
      // a、b 一大一小就偏向区间的一端
      texts: ["\\frac{\\Gamma(a + b)}{\\Gamma(a) \\Gamma(b)} x^{a - 1} (1 - x)^{b - 1}"],
      params: { a: { v: 2, min: 0.5, max: 6, animOn: true }, b: { v: 3, min: 0.5, max: 6 } },
      anim: { duration: 7 },
      // y 交给 autoY：a、b 往两端走时端点处会冲到 8.65，写死窗口的话
      // 初值（a=2、b=3，峰值 1.78）只占画面底部一小条
      view: { xMin: 0.02, xMax: 0.98 }
    },
    {
      id: "prob-chi2",
      title: "卡方分布",
      cat: "prob",
      kind: "cartesian",
      // k 个标准正态的平方和：f(x) = x^{k/2-1}e^{-x/2} / (2^{k/2}Γ(k/2))
      texts: ["\\frac{x^{k/2 - 1} e^{-x/2}}{2^{k/2} \\Gamma(k/2)}"],
      params: { k: { v: 2, min: 1, max: 8, animOn: true } },
      anim: { duration: 7 },
      // y 交给 autoY：k=1 时密度在原点发散（x=0.1 处就到 1.2），k=8 时峰值不到 0.03，
      // 写死窗口的话只有 k=1 那一档好看，其余全是贴地的线
      view: { xMin: 0.1, xMax: 20 }
    },
    {
      id: "prob-clt",
      title: "均匀和与正态近似",
      cat: "prob",
      kind: "cartesian",
      // 两个 U(0,1) 之和的累积分布（分段抛物线）与其正态近似 N(1, 1/6)：
      // 这正是中心极限定理的起点 —— 但 n = 2 恰恰是最不像正态的一端，
      // 加的项越多，和的分布才越贴近正态。
      // CDF 在 x ≥ 2 处恒为 1 —— 少写那一支的话，抛物线会在 x > 2 处往回掉
      texts: [
        "\\begin{cases} 0 & \\text{若 } x < 0 \\\\ \\frac{x^{2}}{2} & \\text{若 } x < 1 \\\\ 1 - \\frac{(2 - x)^{2}}{2} & \\text{若 } x < 2 \\\\ 1 & \\text{否则} \\end{cases}",
        "\\frac{1}{2} (1 + \\operatorname{erf}((x - 1) \\sqrt{3}))"
      ],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -1, xMax: 3, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "binary-entropy",
      title: "二元熵与困惑度",
      cat: "prob",
      kind: "cartesian",
      // H(p) = -p log₂p - (1-p)log₂(1-p)，困惑度 = 2^H（上限 2）——
      // 分类器有多「难猜」的两个刻度
      // 第二条 1/(x^x (1-x)^(1-x)) = e^{H(自然对数)} = 2^{H(比特)}，
      // 峰值恰为 2（p = 0.5 时 H = 1 bit）。注释里若写 e^H 指的是自然对数口径的 H，
      // 与上面按比特定义的 H 混用会读成「上限 e」
      texts: ["-x \\log_{2}(x) - (1 - x)\\log_{2}(1 - x)", "\\frac{1}{x^{x} (1 - x)^{1 - x}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0.02, xMax: 0.98, yMin: -0.05, yMax: 2.1, autoY: false }
    },
    // ---------- 物理（直角坐标 / 参数方程） ----------
    {
      id: "radioactive",
      title: "放射性衰变",
      cat: "physics",
      kind: "cartesian",
      // T 是半衰期：半衰期翻倍，剩余量就变成 1/4
      // 公式要写成 2^(−x/T) 而不是 e^(−x/T)：后者的时间常数是「平均寿命」
      // （x = T 时剩 1/e ≈ 0.37，不是 0.5），与注释说的半衰期对不上
      // 参数不能叫 tau —— tau 是内置常量（2π），同名的话滑块拨了没反应
      texts: ["2^{-x/T}"],
      params: { T: { v: 3, min: 0.5, max: 10, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 20, yMin: -0.05, yMax: 1.1, autoY: false }
    },
    {
      id: "fermi-dirac",
      title: "费米-狄拉克分布",
      cat: "physics",
      kind: "cartesian",
      texts: ["\\frac{1}{e^{x/T} + 1}"],
      params: { T: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: -8, xMax: 8, yMin: -0.05, yMax: 1.1, autoY: false }
    },
    {
      id: "boltzmann",
      title: "玻尔兹曼因子",
      cat: "physics",
      kind: "cartesian",
      texts: ["e^{-x/T}"],
      params: { T: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 10, yMin: -0.05, yMax: 1.1, autoY: false }
    },
    {
      id: "bose-einstein",
      title: "玻色-爱因斯坦分布",
      cat: "physics",
      kind: "cartesian",
      texts: ["\\frac{1}{e^{x/T} - 1}"],
      // y 交给 autoY：T 取上限 2 时 x=0.4 处 1/(e^{x/T}-1) 已到 4.5，
      // 写死那个窗口的话初值 T=1（峰值 2.04）只占画面高度的一半
      params: { T: { v: 1, min: 0.5, max: 2, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0.4, xMax: 10 }
    },
    {
      id: "maxwell-speed",
      title: "麦克斯韦速率分布",
      cat: "physics",
      kind: "cartesian",
      // 只画分布的「形状」（比例）：完整密度还要乘上前因子
      // 4π(m/2πkT)^{3/2}，那个因子只与温度有关、不影响形状
      texts: ["x^{2} e^{-x^{2}/(2T)}"],
      // T 取上限 4 时峰值 x^2 e^{-x^2/8} 在 x=2.83 处到 2.94；
      // T 取下限 0.2 时峰值只有 0.147 —— 写死 y 窗口的话低 T 时
      // 曲线会被压成贴地的一条线，所以 y 交给 autoY
      params: { T: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 6 }
    },
    {
      id: "bohr-levels",
      title: "玻尔氢原子能级",
      cat: "physics",
      kind: "cartesian",
      // E_n = −13.6/n² eV，能级是「离散」的：所以用 ceil(x) 把 x 段成台阶，
      // 而不是画一条连续曲线 −13.6/x²（那条会让人以为能级连续）
      texts: ["-\\frac{13.6}{\\lceil x \\rceil^{2}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 1, xMax: 10, yMin: -14, yMax: 0.5, autoY: false }
    },
    {
      id: "photoelectric",
      title: "光电效应",
      cat: "physics",
      kind: "cartesian",
      // 光电子最大初动能 K_max = max(hν − W, 0)：x 是光子能量（eV），W 是逸出功。
      // 低于阈值时根本没有电子被射出，动能取 0（此前写成 x − W，
      // 会画出负动能 —— 那段其实什么也没发生）
      texts: ["\\max(x - W, 0)"],
      params: { W: { v: 2, min: 0.5, max: 5, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 8, yMin: -0.5, yMax: 8, autoY: false }
    },
    {
      id: "relativity",
      title: "洛伦兹因子与相对论动能",
      cat: "physics",
      kind: "cartesian",
      // 第一条是洛伦兹因子 γ = 1/√(1−v²/c²)（x 是 v/c）；
      // 第二条是 γ−1 —— 那是「每单位静能 mc² 的动能」，
      // 真正的动能要再乘上 mc²（例如电子 mc² = 0.511 MeV）
      texts: ["\\frac{1}{\\sqrt{1 - x^{2}}}", "\\frac{1}{\\sqrt{1 - x^{2}}} - 1"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 0.95, yMin: -0.1, yMax: 4.5, autoY: false }
    },
    {
      id: "shm-phase",
      title: "简谐振动相图",
      cat: "physics",
      kind: "parametric",
      texts: ["\\cos(t)", "\\sin(t)"],
      params: {},
      anim: { duration: 8 },
      tDomain: [0, TAU4],
      view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 }
    },
    {
      id: "underdamped",
      title: "欠阻尼受迫叠加",
      cat: "physics",
      kind: "cartesian",
      texts: ["e^{-a x} \\sin(f x) + \\sin(x)"],
      params: { a: { v: 0.2, min: 0, max: 0.6, animOn: true }, f: { v: 8, min: 1, max: 16 } },
      anim: { duration: 8, easing: "linear" },
      // 窗口从 x=0 起：阻尼瞬态只在 t ≥ 0 存在，
      // 负时间上 e^{-a x} 是指数增长（物理上是假的）
      view: { xMin: 0, xMax: 24, yMin: -2.2, yMax: 2.2, autoY: false }
    },
    {
      id: "sat-exp",
      title: "饱和充电曲线",
      cat: "physics",
      kind: "cartesian",
      texts: ["1 - e^{-k x}"],
      params: { k: { v: 0.6, min: 0.1, max: 2.5, animOn: true } },
      anim: { duration: 6 },
      // 充电曲线的定义域是 t ≥ 0；带上负 t 会让 1-e^{-kt} 甩到 -11（k 取上限时）
      view: { xMin: 0, xMax: 8, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "kepler-3",
      title: "开普勒第三定律",
      cat: "physics",
      kind: "cartesian",
      // T² ∝ a³ ⇒ T = K·a^{3/2}，K = 2π/√μ 与中心天体质量有关：
      // 同一个太阳的行星共用一个 K，换一颗恒星就得换 K
      texts: ["K x^{3/2}"],
      params: { K: { v: 1, min: 0.3, max: 2, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: 0.5, xMax: 12 }
    },
    {
      id: "gravity-potential",
      title: "引力势与平方反比",
      cat: "physics",
      kind: "cartesian",
      texts: ["-\\frac{1}{x}", "-\\frac{1}{x^{2}}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0.3, xMax: 5, yMin: -12, yMax: 0.2, autoY: false }
    },
    // ---------- 信号与波动（直角坐标） ----------
    {
      id: "fourier",
      title: "方波傅里叶叠加",
      cat: "signals",
      kind: "cartesian",
      // 参考线是理想方波 (π/4)·sign(sin x)：峰高 π/4 ≈ 0.785
      // 此前第二条画的是常数 π/4 —— 那是方波的「峰高」，
      // 不是它的形状：照着看会以为级数收敛到一条水平线
      // （实际是 ±π/4 交替的方波，级数只在跳变处有吉布斯振荡）
      texts: [
        "\\sin(x)+\\frac{\\sin(3x)}{3}+\\frac{\\sin(5x)}{5}+\\frac{\\sin(7x)}{7}+\\frac{\\sin(9x)}{9}",
        "\\frac{\\pi}{4}\\operatorname{sign}(\\sin(x))"
      ],
      params: {},
      view: { xMin: -7, xMax: 7 }
    },
    {
      id: "triangle-fs",
      title: "三角波傅里叶叠加",
      cat: "signals",
      kind: "cartesian",
      // 参考线是理想三角波 (π/4)·arcsin(sin x)：峰高 π²/8 ≈ 1.234
      // 此前第二条画的是常数 π²/8 —— 那是三角波的「峰高」，
      // 不是它的形状：照着看会以为级数收敛到一条水平线（实际逐点都差着形状）
      texts: [
        "\\sin(x) - \\frac{\\sin(3x)}{9} + \\frac{\\sin(5x)}{25} - \\frac{\\sin(7x)}{49} + \\frac{\\sin(9x)}{81}",
        "\\frac{\\pi}{4}\\arcsin(\\sin(x))"
      ],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -7, xMax: 7, yMin: -1.5, yMax: 1.5, autoY: false }
    },
    {
      id: "sawtooth-fs",
      title: "锯齿波傅里叶叠加",
      cat: "signals",
      kind: "cartesian",
      // 参考线是周期化的锯齿：x/2 − π·round(x/2π)
      // 级数 Σ(−1)^(n+1)·sin(nx)/n 只在 |x| < π 上等于 x/2；在 π 之外它收敛到
      // 周期延拓的锯齿（每过一个周期整体下移 π）。直接画 x/2 的话，
      // |x| > π 的那一段参考线与级数完全对不上（x = 5 处级数是 −0.64，x/2 却是 2.5）
      texts: [
        "\\sin(x) - \\frac{\\sin(2x)}{2} + \\frac{\\sin(3x)}{3} - \\frac{\\sin(4x)}{4} + \\frac{\\sin(5x)}{5}",
        "\\frac{x}{2} - \\pi \\operatorname{round}(\\frac{x}{2 \\pi})"
      ],
      params: {},
      anim: { duration: 6 },
      // y 窗口要包住理想锯齿（取值恒在 ±π/2 ≈ ±1.57 以内，5 项部分和的
      // 过冲峰值实测 1.583），原来的 ±3.7 让两条曲线只占画面中间四成
      view: { xMin: -7, xMax: 7, yMin: -1.9, yMax: 1.9, autoY: false }
    },
    {
      id: "fourier-n",
      title: "方波傅里叶级数（基频缩放）",
      cat: "signals",
      kind: "cartesian",
      // 同一个方波级数，但基频换成 k：周期 2π/k。
      // （此前标题写「截断傅里叶级数」，可 k 动的是频率、不是项数 ——
      //  真正的「截断」要能改项数，而引擎不支持 \sum 求和）
      texts: ["\\sin(k x) + \\frac{\\sin(3 k x)}{3} + \\frac{\\sin(5 k x)}{5} + \\frac{\\sin(7 k x)}{7} + \\frac{\\sin(9 k x)}{9}"],
      params: { k: { v: 1, min: 0.5, max: 3, animOn: true } },
      anim: { duration: 8, easing: "linear" },
      view: { xMin: -7, xMax: 7 }
    },
    {
      id: "sine-sum",
      title: "拍频（双波叠加）",
      cat: "signals",
      kind: "cartesian",
      texts: ["\\sin(x)+\\sin(f x)"],
      params: { f: { v: 1.15, min: 0.8, max: 3, animOn: true } },
      anim: { duration: 9 },
      view: { xMin: -20, xMax: 20 }
    },
    {
      id: "am-wave",
      title: "调幅波",
      cat: "signals",
      kind: "cartesian",
      // 载波 sin(x)（频率 1）被频率 f 的包络调制：
      // 调幅的前提是载波频率远高于调制频率，所以 f 收在 1 以下
      // （此前 f 是 1~15，比载波还高，看起来像「用高频去调制低频」）
      texts: ["\\left(1 + m \\sin(f x)\\right) \\sin(x)"],
      params: { m: { v: 0.6, min: 0, max: 1.5, animOn: true }, f: { v: 0.4, min: 0.15, max: 0.8 } },
      anim: { duration: 7 },
      view: { xMin: -21, xMax: 21, yMin: -2.6, yMax: 2.6, autoY: false }
    },
    {
      id: "sinc-pow2",
      title: "衍射强度",
      cat: "signals",
      kind: "cartesian",
      // x = 0 处原式是 0/0（中央主极大被挖了个洞），用 cases 补成 1 ——
      // 采样点正好落在 x = 0 时，那个洞会露出来
      texts: ["\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\frac{\\sin^2(x)}{x^2} & \\text{否则} \\end{cases}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -14, xMax: 14, yMin: -0.15, yMax: 1.1, autoY: false }
    },
    {
      id: "pulse-train",
      title: "多缝干涉包络",
      cat: "signals",
      kind: "cartesian",
      // m 条缝的阵列因子是 sin(Nβ)/(N sin β)：分母的 β 与分子的 Nβ 必须是同一个 β。
      // 这里分母写的是 sin(x/2)（β = x/2），分子就该是 sin(m·x/2)；
      // 此前分子写成 sin(m·x)，相当于分子的 β 是分母的两倍，
      // 条纹密度翻了一倍（m=6 时主极大之间本该 5 个极小，实测 11 个）
      // x = 0 处原式是 0/0（中央主极大被挖了个洞），用 cases 补成 1
      // （极限值：分子分母的 N 抵消，剩下的 β 比值为 1）
      texts: ["\\begin{cases} 1 & \\text{若 } x = 0 \\\\ \\left|\\frac{\\sin(m x / 2)}{m \\sin(x / 2)}\\right| & \\text{否则} \\end{cases}"],
      params: { m: { v: 6, min: 2, max: 12, animOn: true } },
      anim: { duration: 9, easing: "linear" },
      // 阵列因子的峰值恒为 1（分母的 N 抵消分子的 N），窗口按它取
      view: { xMin: -25, xMax: 25, yMin: -0.1, yMax: 1.1, autoY: false }
    },
    // ---------- 计算机科学（直角坐标） ----------
    {
      id: "complexity",
      title: "算法复杂度对比",
      cat: "cs",
      kind: "cartesian",
      // 二次 / n log n / 指数：指数那条要到 x ≈ 43 才追上 x²，
      // 所以窗口开到 44 —— 只到 32 的话指数曲线全程在下面，
      // 「指数增长压过多项式」这个看点反而看不到
      texts: ["x^{2}", "x\\log_{2}(x)", "2^{x/4}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 1, xMax: 44, yMin: -50, yMax: 2200, autoY: false }
    },
    {
      id: "quicksort-ops",
      title: "快速排序比较次数",
      cat: "cs",
      kind: "cartesian",
      // 快排的平均比较次数 ≈ 1.39·n·log₂n（Knuth，即 2n ln n）
      texts: ["1.39 x\\log_{2}(x)"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 2, xMax: 64, yMin: -10, yMax: 560, autoY: false }
    },
    {
      id: "inversions",
      title: "逆序对期望",
      cat: "cs",
      kind: "cartesian",
      texts: ["\\frac{x(x - 1)}{4}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 50, yMin: -15, yMax: 640, autoY: false }
    },
    {
      id: "complete-graph",
      title: "完全图边数",
      cat: "cs",
      kind: "cartesian",
      texts: ["\\frac{x(x - 1)}{2}"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 0, xMax: 40, yMin: -20, yMax: 800, autoY: false }
    },
    {
      id: "shuffle-expected",
      title: "洗牌期望移动次数",
      cat: "cs",
      kind: "cartesian",
      texts: ["x - \\ln(x) - 0.5772"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: 1, xMax: 60, yMin: -1, yMax: 58, autoY: false }
    },
    {
      id: "birthday",
      title: "生日悖论碰撞概率",
      cat: "cs",
      kind: "cartesian",
      texts: ["1 - e^{-x^{2}/(2N)}"],
      params: { N: { v: 365, min: 30, max: 2e3, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 60, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "bloom",
      title: "布隆过滤器误判率",
      cat: "cs",
      kind: "cartesian",
      // 误判率 = (1 − e^{−kx/m})^k：位数组 m 固定，k 个哈希函数。
      // 动的是 k（哈希函数个数）：它决定误判率先降后升，
      // 对固定的元素数 x，最优 k ≈ (m/x)·ln2 —— 这才是这条曲线的好看点。
      // （此前动的是 m，而 m 变化只是把整条曲线同比缩放，看不出什么）
      texts: ["\\left(1 - e^{-k x/m}\\right)^{k}"],
      params: { k: { v: 10, min: 3, max: 20, animOn: true }, m: { v: 1e3, min: 100, max: 5e3 } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 400, yMin: -0.05, yMax: 1.05, autoY: false }
    },
    {
      id: "tcp-congestion",
      title: "TCP 慢启动与拥塞避免",
      cat: "cs",
      kind: "cartesian",
      // 慢启动阶段每 RTT 翻倍（2^x），越过门限 s 后每 RTT 只加 1（2^s + x − s）：
      // 指数段接线性段，两段在 x = s 处连续。
      // （此前慢启动段是线性的、拥塞避免段斜率 1/2，两段的特征都反了）
      texts: ["\\begin{cases} 2^{x} & \\text{若 } x \\le s \\\\ 2^{s} + (x - s) & \\text{否则} \\end{cases}"],
      // s（慢启动门限）取上限 6 时，x=64 处的窗口值是 2⁶ + 58 = 122
      params: { s: { v: 4, min: 2, max: 6, animOn: true } },
      anim: { duration: 7 },
      view: { xMin: 0, xMax: 64, yMin: -2, yMax: 130, autoY: false }
    },
    // ---------- 特殊函数与分段（直角坐标） ----------
    {
      id: "piecewise",
      title: "分段函数",
      cat: "special",
      kind: "cartesian",
      texts: ["\\begin{cases} x^2 & \\text{若 } x < 0 \\\\ \\sin(x) & \\text{否则} \\end{cases}"],
      params: {},
      anim: { duration: 6 },
      // 左支是 x^2：x=-4 时已到 16，窗口按 x ∈ [-2.5, 8] 取（x^2 ≤ 6.25）
      view: { xMin: -2.5, xMax: 8, yMin: -1.6, yMax: 6.6, autoY: false }
    },
    {
      id: "abs-sin",
      title: "全波整流",
      cat: "special",
      kind: "cartesian",
      texts: ["\\left|\\sin(k x)\\right|"],
      params: { k: { v: 1, min: 0.2, max: 4, animOn: true } },
      anim: { duration: 6 },
      view: { xMin: -7, xMax: 7, yMin: -0.2, yMax: 1.3, autoY: false }
    },
    {
      id: "staircase",
      title: "阶梯波",
      cat: "special",
      kind: "cartesian",
      // 台阶高度 = floor(x)，每个台阶的末尾 20% 宽度内用一条斜边升到下一级
      // （min/max 夹出这段过渡），其余是水平的台面 —— 读起来就是一级级的台阶
      //
      // 此前写 floor(x) + sin(πx)/2 + 0.5：那个正弦项在每个整数区间里
      // 一会儿正一会儿负（相邻格子的符号相反），画出来是一串交替上下的鼓包，
      // 既不是台阶，台阶高度也不是 floor(x)（整数处取到的是 n + 0.5）
      texts: ["\\lfloor x \\rfloor + \\min(1, \\max(0, (x - \\lfloor x \\rfloor - 0.8) \\cdot 5))"],
      params: {},
      anim: { duration: 6 },
      // 台阶高度就是 floor(x)：x ∈ [-5.5, 5.5] 上值域是整数 −6…5
      // （floor(−5.5) = −6；而 x = 5.5 处爬坡刚开始，最大只到 5）
      view: { xMin: -5.5, xMax: 5.5, yMin: -6.5, yMax: 6, autoY: false }
    },
    {
      id: "sawtooth-floor",
      title: "小数部分",
      cat: "special",
      kind: "cartesian",
      texts: ["x - \\lfloor x \\rfloor"],
      params: {},
      anim: { duration: 6 },
      view: { xMin: -2.5, xMax: 3.5, yMin: -0.2, yMax: 1.2, autoY: false }
    },
    // ---------- 经典曲线（极坐标 / 参数方程） ----------
    {
      id: "lissajous",
      title: "Lissajous 曲线",
      cat: "curves",
      kind: "parametric",
      texts: ["\\sin(a t + \\delta)", "\\sin(b t)"],
      params: { a: { v: 3, min: 1, max: 9 }, b: { v: 4, min: 1, max: 9 }, delta: { v: 0, min: 0, max: TAU4, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, TAU4],
      view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 }
    },
    {
      id: "cardioid",
      title: "心形线",
      cat: "curves",
      kind: "polar",
      // 心形线（cardioid）：r = a(1 + cos θ)，a 只是整体缩放，
      // 形状始终是心形（θ=π 处 r=0，尖点指向左）
      // 此前写的是 1 + a·cos θ：那是蚶线（limaçon）的一族 ——
      // 两个系数不相等时就不是心形了，a > 1 还会多出一个内环
      // （蚶线族另有一条预设：limacon）
      texts: ["a (1 + \\cos(\\theta))"],
      params: { a: { v: 1, min: 0.2, max: 1.2, animOn: true } },
      anim: { duration: 6 },
      tDomain: [0, TAU4],
      // 曲线范围 x ∈ [-0.3, 2.4]、y ∈ [-1.56, 1.56]（a 取上限 1.2 时）
      view: { xMin: -0.5, xMax: 2.6, yMin: -1.8, yMax: 1.8 }
    },
    {
      id: "rose",
      title: "玫瑰线",
      cat: "curves",
      kind: "polar",
      texts: ["\\cos(k \\theta)"],
      params: { k: { v: 4, min: 1, max: 9, animOn: true } },
      anim: { duration: 10 },
      tDomain: [0, TAU4],
      view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 }
    },
    {
      id: "astroid",
      title: "星形线",
      cat: "curves",
      kind: "parametric",
      texts: ["a\\cos^3(t)", "a\\sin^3(t)"],
      params: { a: { v: 1, min: 0.4, max: 1.4, animOn: true } },
      anim: { duration: 6, loop: "pingpong" },
      tDomain: [0, TAU4],
      // ±1.5：星形线的半径就是 a（初值 1，上限 1.4），±2.2 的窗口里
      // 它只占中间一半，看着像一颗小菱形
      view: { xMin: -1.5, xMax: 1.5, yMin: -1.5, yMax: 1.5 }
    },
    {
      id: "lemniscate",
      title: "双纽线",
      cat: "curves",
      kind: "polar",
      texts: ["a\\sqrt{\\cos(2\\theta)}"],
      params: { a: { v: 1, min: 0.3, max: 1.4, animOn: true } },
      anim: { duration: 6, loop: "pingpong" },
      tDomain: [0, TAU4],
      // y 窗口收到 ±0.6：双纽线的 y 极值只有 ±0.354a（a=1.4 时 ±0.5），
      // 原来的 ±1 让曲线只占画面高度的四分之一
      view: { xMin: -1.6, xMax: 1.6, yMin: -0.6, yMax: 0.6 }
    },
    {
      id: "cycloid",
      title: "摆线",
      cat: "curves",
      kind: "parametric",
      texts: ["t - \\sin(t)", "1 - \\cos(t)"],
      params: {},
      tDomain: [0, TAU4],
      // 不等比例：一个拱宽 6.28、高 2，本来就是宽扁的形状，
      // 等比例会把窗口撑成正方形，拱缩成中间一条扁带
      equalAspect: false,
      view: { xMin: -0.5, xMax: 7, yMin: -0.35, yMax: 2.35 }
    },
    {
      id: "trefoil",
      title: "三叶结",
      cat: "curves",
      kind: "parametric",
      // 三叶结的投影要用频率对 (1, 2)：x = sin t + b·sin 2t、y = cos t − b·cos 2t
      // 用 3t 得到的是四重对称的曲线（四个交点、四瓣），不是三叶
      // b 要够大（≳0.6）才出现交点 —— 交点正是「结」的标志
      texts: ["\\sin(t) + b\\sin(2t)", "\\cos(t) - b\\cos(2t)"],
      params: { b: { v: 2, min: 1.4, max: 2.5, animOn: true } },
      anim: { duration: 7, loop: "pingpong" },
      tDomain: [0, TAU4],
      // b 取上限 2.5 时曲线张到 ±3.23（x）与 -3.5~2.55（y），窗口按它包住
      view: { xMin: -3.4, xMax: 3.4, yMin: -3.7, yMax: 2.75 }
    },
    {
      id: "spiral",
      title: "阿基米德螺线",
      cat: "curves",
      kind: "polar",
      texts: ["a \\theta"],
      // a 的上限收到 0.36：θ 走到 8π 时 r = a·8π，a=1 时是 25，
      // 早就冲出了 ±9.2 的窗口（滑块一拨到底曲线就没了）。
      // a 参与动画：螺距的变化是这条曲线唯一能动的量
      params: { a: { v: 0.35, min: 0.05, max: 0.36, animOn: true } },
      anim: { duration: 7 },
      tDomain: [0, 8 * Math.PI],
      view: { xMin: -9.2, xMax: 9.2, yMin: -9.2, yMax: 9.2 }
    },
    {
      id: "log-spiral",
      title: "对数螺线",
      cat: "curves",
      kind: "polar",
      texts: ["e^{a \\theta}"],
      // a 的上限收到 0.15：θ 走到 4π 时 r = e^{4πa}，a=0.35 时是 81，
      // 远远超出 ±7.2 的窗口（曲线整个跑到画面外）
      params: { a: { v: 0.15, min: 0.05, max: 0.15, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, 4 * Math.PI],
      view: { xMin: -7.2, xMax: 7.2, yMin: -7.2, yMax: 7.2 }
    },
    {
      id: "limacon",
      title: "蚶线",
      cat: "curves",
      kind: "polar",
      texts: ["2 + a\\cos(\\theta)"],
      params: { a: { v: 1.4, min: 0.4, max: 2, animOn: true } },
      anim: { duration: 6, loop: "pingpong" },
      tDomain: [0, TAU4],
      view: { xMin: -1.6, xMax: 4.6, yMin: -3.3, yMax: 3.3 }
    },
    {
      id: "spiral-rose",
      title: "螺旋玫瑰",
      cat: "curves",
      kind: "polar",
      texts: ["e^{a \\theta} \\cos(k \\theta)"],
      // a 的上限收到 0.09：r ≤ e^{4πa}，a=0.1 时是 3.5，已经超出 ±3.3 的窗口，
      // 初值也会把外圈切掉一截
      params: { a: { v: 0.08, min: 0.02, max: 0.09 }, k: { v: 5, min: 1, max: 9, animOn: true } },
      anim: { duration: 8 },
      tDomain: [0, 4 * Math.PI],
      view: { xMin: -3.3, xMax: 3.3, yMin: -3.3, yMax: 3.3 }
    },
    {
      id: "flower-abs",
      title: "绝对值花瓣",
      cat: "curves",
      kind: "polar",
      texts: ["\\left|\\sin(k \\theta)\\right|"],
      params: { k: { v: 5, min: 1, max: 9, animOn: true } },
      anim: { duration: 10 },
      tDomain: [0, TAU4],
      view: { xMin: -1.15, xMax: 1.15, yMin: -1.15, yMax: 1.15 }
    },
    {
      id: "butterfly",
      title: "蝴蝶曲线（极坐标）",
      cat: "curves",
      kind: "polar",
      texts: ["e^{\\sin \\theta} - 2\\cos(4\\theta) + \\sin^5\\left(\\frac{2\\theta - \\pi}{15}\\right)"],
      params: {},
      // θ 收到 12π：这条曲线的周期是 15π/2 的整数倍关系，经典画法是 0 ≤ θ ≤ 12π，
      // 取到 24π 只是把同一段轨迹多描一遍
      tDomain: [0, 12 * Math.PI],
      view: { xMin: -3.9, xMax: 3.9, yMin: -2.65, yMax: 4.02 }
    },
    {
      id: "param-butterfly",
      title: "蝴蝶曲线（参数方程）",
      cat: "curves",
      kind: "parametric",
      texts: ["\\sin(t)(e^{\\cos t} - 2\\cos(4t) - \\sin^5\\left(\\frac{t}{12}\\right))", "\\cos(t)(e^{\\cos t} - 2\\cos(4t) - \\sin^5\\left(\\frac{t}{12}\\right))"],
      params: {},
      anim: { duration: 9 },
      tDomain: [0, TAU4 * 12],
      // 曲线实际张到 x ≈ ±3.65、y ≈ ±4.0：窗口开到 ±3.8 / ±4.6，
      // 否则左右两只翅膀各被切掉 0.35
      view: { xMin: -3.8, xMax: 3.8, yMin: -4.6, yMax: 4.6 }
    },
    {
      id: "epicycloid",
      title: "外摆线",
      cat: "curves",
      kind: "parametric",
      // 外摆线：半径 r 的圆在半径 R 的圆外滚动，描点画在滚动圆的圆周上。
      // 标准的参数式（固定外半径 A = R + r，尖点数 n = R/r）：
      //   x = A·cos t − r·cos((n+1)·t)，其中 r = A/(n+1)
      //   y = A·sin t − r·sin((n+1)·t)
      // n 必须是整数（否则尖点数不是整数，曲线闭不上），所以用 step: 1 的滑块。
      // 固定 A 的好处：拨 n 时曲线大小不变，只是尖点数从 1 变到 6
      //
      // 此前写的是 a·cos t + h·cos(a/b·t)：h 与 b 彼此独立，
      // 于是描点不在滚动圆周上（h ≠ b），曲线画不出外摆线该有的尖点
      // （实测 40 万个采样点里一个尖点都没有）
      texts: [
        "A \\cos(t) - \\frac{A}{n + 1}\\cos((n + 1) t)",
        "A \\sin(t) - \\frac{A}{n + 1}\\sin((n + 1) t)"
      ],
      params: {
        n: { v: 3, min: 1, max: 6, step: 1, animOn: true },
        A: { v: 4, min: 1, max: 4 }
      },
      anim: { duration: 8 },
      // 周期就是 2π（cos t 与 cos((n+1)t) 的公共周期），描三遍是多余的
      tDomain: [0, TAU4],
      // 曲线最大半径 A + A/(n+1) ≤ 5（A=4、n=1 时），窗口按它包住
      // （A 的上限收到 4：上限 8 时半径会到 12，直接冲出窗口）
      view: { xMin: -6.3, xMax: 6.3, yMin: -6.3, yMax: 6.3 }
    },
    {
      id: "involute",
      title: "圆的渐开线",
      cat: "curves",
      kind: "parametric",
      texts: ["a(\\cos(t) + t\\sin(t))", "a(\\sin(t) - t\\cos(t))"],
      // a 的上限收到 1：曲线的最大半径约 a√(1+t²)，t=4π 时是 12.6a，
      // a=2 时是 25.3，早就冲出 ±14.2 的窗口了
      params: { a: { v: 1, min: 0.4, max: 1, animOn: true } },
      anim: { duration: 7 },
      tDomain: [0, 4 * Math.PI],
      view: { xMin: -14.2, xMax: 14.2, yMin: -14.2, yMax: 14.2 }
    },
    {
      id: "hypotrochoid-deep",
      title: "内旋轮线变体",
      cat: "curves",
      kind: "parametric",
      texts: ["\\cos(a t) + c\\cos(b t)", "\\sin(a t) - c\\sin(b t)"],
      params: { a: { v: 1, min: 1, max: 5 }, b: { v: 6, min: 2, max: 12, animOn: true }, c: { v: 0.4, min: 0.1, max: 0.6 } },
      anim: { duration: 8 },
      // 周期就是 2π，描两遍是多余的
      tDomain: [0, TAU4],
      // c 的上限收到 0.6：半径上界是 1 + c，c=1 时是 2.0，滑块一拨就出窗
      view: { xMin: -1.6, xMax: 1.6, yMin: -1.6, yMax: 1.6 }
    },
    {
      id: "bezier-cubic",
      title: "三次贝塞尔曲线",
      cat: "curves",
      kind: "parametric",
      texts: [
        "3\\left(1 - t\\right)^{2} t + 9\\left(1 - t\\right) t^{2} + 4 t^{3}",
        "6\\left(1 - t\\right)^{2} t - 3\\left(1 - t\\right) t^{2} + t^{3}"
      ],
      params: {},
      anim: { duration: 8 },
      tDomain: [0, 1],
      // 这条贝塞尔本来就是宽扁的（x∈[0,4]、y∈[0,1]），不等比例才填得满画面
      equalAspect: false,
      view: { xMin: -0.3, xMax: 4.3, yMin: -0.3, yMax: 1.3 }
    },
    {
      id: "kepler-orbit",
      title: "开普勒轨道（极坐标）",
      cat: "curves",
      kind: "polar",
      // 轨道方程 r = p/(1 + e·cosθ)，p 是半通径（semi-latus rectum）。
      // 写成 a(1−e²)/(1 + e·cosθ) 时，a 才是半长轴（semi-major axis）：
      // 近点 a(1−e)、远点 a(1+e)，两者中点正好是 a。
      // 此前写 a/(1 + e·cosθ) 时 a 只是半通径，实际半长轴是 a/(1−e²)
      // （e = 0.5 时是 1.333 而不是 1 —— 滑块上的数与轨道大小对不上）
      texts: ["\\frac{a (1 - ecc^{2})}{1 + ecc\\cos(\\theta)}"],
      params: { a: { v: 1, min: 0.6, max: 1.2 }, ecc: { v: 0.5, min: 0.3, max: 0.6, animOn: true } },
      anim: { duration: 8, loop: "pingpong" },
      tDomain: [0, TAU4],
      // 窗口收到轨道实际所在的位置（椭圆偏在 -x 一侧，太阳在焦点即原点）：
      // 原来 ±3.4 的窗口里，轨道只占中间三分之一
      view: { xMin: -2.2, xMax: 1.2, yMin: -1.1, yMax: 1.1 }
    },
    {
      id: "reciprocal-spiral",
      title: "倒数螺线",
      cat: "curves",
      kind: "polar",
      texts: ["\\frac{1}{a \\theta}"],
      // a 的下限 0.8：r = 1/(aθ) 随 θ 迅速变小，θ 起点越靠前，外圈就越大
      params: { a: { v: 1, min: 0.8, max: 2 } },
      anim: { duration: 8 },
      // θ 从 1 开始：θ=0.25 时外圈半径 4，而内圈的圈半径只有 0.04 ——
      // 外圈把画面撑满，内圈缩成一个点，看着只有一小截钩子。
      // 从 θ=1 起，外圈半径 1，七八圈螺纹都落在同一个尺度上，整条螺线填满画面
      tDomain: [1, 8 * Math.PI],
      view: { xMin: -1.35, xMax: 1.35, yMin: -1.35, yMax: 1.35 }
    },
    {
      id: "fermat-spiral",
      title: "费马螺线",
      cat: "curves",
      kind: "polar",
      texts: ["a \\theta^{2}"],
      // a 的上限 0.06：r = aθ² 在 θ=3π 处最大，a=0.1 时外圈半径 8.88，
      // 窗口要开到 ±9.2，曲线（初值 a=0.05 时半径 4.44）只占中间一小块
      params: { a: { v: 0.05, min: 0.02, max: 0.06 } },
      anim: { duration: 8 },
      tDomain: [0, 3 * Math.PI],
      view: { xMin: -5.6, xMax: 5.6, yMin: -5.6, yMax: 5.6 }
    },
    // ---------- 3D 曲面 ----------
    {
      id: "gauss3d",
      title: "高斯丘（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["a e^{-(x^2 + y^2) / (2 s^2)}"],
      params: { a: { v: 2, min: 0.2, max: 4 }, s: { v: 1, min: 0.3, max: 2.5, animOn: true } },
      anim: { duration: 6, loop: "pingpong" },
      view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 }
    },
    {
      id: "surface-wave",
      title: "波面（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["a \\cos\\left(k \\sqrt{x^2 + y^2}\\right)"],
      params: { a: { v: 1, min: -2, max: 2 }, k: { v: 4, min: 0, max: 10, animOn: true } },
      anim: { duration: 6 },
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "monkey",
      title: "猴鞍面（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["x^3 - 3 x y^2"],
      params: {},
      view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
    },
    {
      id: "saddle2",
      title: "双曲抛物面（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["x^2 - y^2"],
      params: {},
      view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
    },
    {
      id: "mexican-hat",
      title: "墨西哥帽（3D）",
      cat: "surfaces",
      kind: "surface",
      // 原点处原式是 sin(0)/0 = NaN（帽顶被挖了个洞），用 cases 补成极限值 k
      texts: ["\\begin{cases} k & \\text{若 } x = 0 \\land y = 0 \\\\ \\sin\\left(k \\sqrt{x^2 + y^2}\\right) / \\sqrt{x^2 + y^2} & \\text{否则} \\end{cases}"],
      params: { k: { v: 6, min: 2, max: 12, animOn: true } },
      anim: { duration: 7 },
      // 采样域收到 ±2：k=6 时第一圈零点在 r=0.52，±8 的域里挤了十几圈环，
      // 帽顶（正中间那一顶）根本看不见
      view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
    },
    {
      id: "paraboloid",
      title: "旋转抛物面（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["(x^2 + y^2) / 4"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "ripple",
      title: "水波纹（3D）",
      cat: "surfaces",
      kind: "surface",
      // 波纹的疏密由 k 决定（k 是波数），振幅由 a 决定。
      // 此前 k 被写死成 1、动画又只动 a，播放时只有波高在变
      texts: ["a \\sin\\left(k \\sqrt{x^2 + y^2}\\right)"],
      params: { a: { v: 1, min: 0.2, max: 2 }, k: { v: 1, min: 0.3, max: 3, animOn: true } },
      anim: { duration: 6 },
      view3: { xMin: -3 * Math.PI, xMax: 3 * Math.PI, yMin: -3 * Math.PI, yMax: 3 * Math.PI }
    },
    {
      id: "mixwave",
      title: "交叉波纹（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["\\sin(x + y) + \\cos(x - y)"],
      params: {},
      view3: { xMin: -Math.PI, xMax: Math.PI, yMin: -Math.PI, yMax: Math.PI }
    },
    {
      id: "wave-interf",
      title: "双源干涉（3D）",
      cat: "surfaces",
      kind: "surface",
      // 两个点源到各点的距离决定相位：条纹随 d 移动
      // （此前两条都除了一个 k：波高会随 k 反向变化，
      //  「条纹变密」和「整体变扁」互相抵消掉了）
      texts: ["\\sin\\left(k \\sqrt{(x - d)^2 + y^2}\\right) + \\sin\\left(k \\sqrt{(x + d)^2 + y^2}\\right)"],
      params: { k: { v: 2, min: 0.5, max: 6, animOn: true }, d: { v: 4, min: 1, max: 8 } },
      anim: { duration: 8 },
      view3: { xMin: -3 * Math.PI, xMax: 3 * Math.PI, yMin: -3 * Math.PI, yMax: 3 * Math.PI }
    },
    {
      id: "saddle-sin",
      title: "正弦鞍纹（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["\\sin(x) \\cos(y)"],
      params: {},
      view3: { xMin: -Math.PI, xMax: Math.PI, yMin: -Math.PI, yMax: Math.PI }
    },
    {
      id: "gauss-ripple",
      title: "高斯波脊（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["a \\cos(k x) e^{-y^2 / 2}"],
      params: { a: { v: 1, min: 0.2, max: 2 }, k: { v: 3, min: 0.5, max: 8, animOn: true } },
      anim: { duration: 7, loop: "pingpong" },
      view3: { xMin: -4, xMax: 4, yMin: -3, yMax: 3 }
    },
    {
      id: "volcano",
      title: "火山口（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["\\left(x^2 + y^2\\right) e^{-(x^2 + y^2)}"],
      params: {},
      view3: { xMin: -2.5, xMax: 2.5, yMin: -2.5, yMax: 2.5 }
    },
    {
      id: "bumps",
      title: "双峰丘（3D）",
      cat: "surfaces",
      kind: "surface",
      // 两个峰的宽度要一致（都是 σ=1 的高斯），否则第二个峰尖得像是笔误
      texts: ["a e^{-(x^2 + y^2) / 2} + 0.7 e^{-((x - 2)^2 + (y - 1)^2) / 2} + 0.2"],
      params: { a: { v: 1, min: 0.2, max: 2, animOn: true } },
      anim: { duration: 6, loop: "pingpong" },
      view3: { xMin: -3, xMax: 4, yMin: -3, yMax: 3 }
    },
    {
      id: "double-well",
      title: "量子双阱势（3D）",
      cat: "surfaces",
      kind: "surface",
      // 双阱势 V(x) = (x² − 1)²：两个极小点在 x = ±1（阱底），
      // x = 0 处是势垒（垒顶），粒子要从一个阱跳到另一个阱得越过它
      // 此前写的是 2 − (x² − 1)²：那是把双阱上下翻过来的「双峰」
      // （x=0 变成阱底、x=±1 变成垒顶），与「双阱」正好相反
      texts: ["(x^{2} - 1)^{2}"],
      params: {},
      view3: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 }
    },
    {
      id: "spiral-surface",
      title: "螺旋面（3D）",
      cat: "surfaces",
      kind: "surface",
      // 经典的螺旋面（helicoid）：z = a·θ，θ = atan2(y, x)。
      // atan2 沿负 x 轴跳变 2π，所以那里有一圈「接缝」（立体图形里常见）。
      // 此前写的是 x·atan2(y,x)：那是「螺旋坡面」，不是螺旋面
      texts: ["1.5 \\operatorname{atan2}(y, x)"],
      params: {},
      view3: { xMin: -3, xMax: 3, yMin: -3, yMax: 3 }
    },
    {
      id: "gravity-well-3d",
      title: "引力势阱（3D）",
      cat: "surfaces",
      kind: "surface",
      texts: ["-\\frac{1}{\\sqrt{x^{2} + y^{2}} + 1}"],
      params: {},
      view3: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 }
    }
  ];
  PRESETS.push(...EXTRA_PRESETS);
  PRESETS.push(...EXTRA_PRESETS2);
  PRESETS.push(...EXTRA_PRESETS3);
  {
    const rank = new Map(PRESET_CATS.map((c, i) => [c.id, i]));
    const order = (p) => rank.has(p.cat) ? rank.get(p.cat) : Number.MAX_SAFE_INTEGER;
    const seq = /* @__PURE__ */ new Map();
    for (const c of PRESET_CATS) (c.order || []).forEach((id, i) => seq.set(id, i));
    const seqOf = (p) => seq.has(p.id) ? seq.get(p.id) : Number.MAX_SAFE_INTEGER;
    const born = new Map(PRESETS.map((p, i) => [p.id, i]));
    const tie = (a, b) => (born.get(a.id) ?? 0) - (born.get(b.id) ?? 0);
    PRESETS.sort((a, b) => order(a) - order(b) || seqOf(a) - seqOf(b) || tie(a, b));
  }
  function applyPreset(state, preset) {
    state.kind = preset.kind;
    state.plots = preset.texts.map((t) => ({ id: uid(), text: t, text2: "", visible: true }));
    if (preset.kind === "parametric") {
      state.plots = [{ id: uid(), text: preset.texts[0], text2: preset.texts[1], visible: true }];
    }
    state.paramCfg = /* @__PURE__ */ Object.create(null);
    for (const [name, cfg] of Object.entries(preset.params || {})) {
      const c = { ...defaultParamCfg(), ...cfg };
      if (c.min > c.max) {
        const t = c.min;
        c.min = c.max;
        c.max = t;
      }
      c.v = Math.min(c.max, Math.max(c.min, c.v));
      c.v = snapParamValue(c, c.v);
      state.paramCfg[name] = c;
    }
    Object.assign(state.anim, ANIM_DEFAULTS, preset.anim || {}, { playing: false, progress: 0 });
    Object.assign(state.view2d, preset.view || {});
    const hasYRange = !!preset.view && (preset.view.yMin !== void 0 || preset.view.yMax !== void 0);
    state.view2d.autoY = !hasYRange;
    if (preset.tDomain) {
      state.view2d.tMin = preset.tDomain[0];
      state.view2d.tMax = preset.tDomain[1];
    } else {
      state.view2d.tMin = 0;
      state.view2d.tMax = TAU4;
    }
    Object.assign(state.view3d, DEFAULT_VIEW3D_CAM, preset.view3 || {});
    state.viewBase = {
      v2: preset.view ? pickBase(preset.view, BASE_KEYS_2D) : null,
      v3: preset.view3 ? pickBase(preset.view3, BASE_KEYS_3D) : null,
      t: preset.tDomain ? pickBaseT(preset.tDomain) : null
    };
    state.view3d.zMin = null;
    state.view3d.zMax = null;
    state.style.equalAspect = preset.equalAspect ?? (preset.kind === "polar" || preset.kind === "parametric");
    state.parkedPlots = null;
    state.parkedKind = null;
    return state;
  }
  var SINGLE_PLOT_KINDS = /* @__PURE__ */ new Set(["parametric", "surface"]);
  function mergeShareState(target, src) {
    target.kind = src.kind;
    target.theme = src.theme;
    target.plots = src.plots;
    target.paramCfg = src.paramCfg;
    target.parkedPlots = src.parkedPlots ?? null;
    target.parkedKind = src.parkedKind ?? null;
    Object.assign(target.view2d, src.view2d);
    Object.assign(target.view3d, src.view3d);
    if (src.viewBase) {
      target.viewBase = {
        v2: src.viewBase.v2 ?? null,
        v3: src.viewBase.v3 ?? null,
        t: src.viewBase.t ?? null
      };
    }
    Object.assign(target.style, src.style);
    Object.assign(target.anim, src.anim);
    return target;
  }
  function applySnapshot(state, raw) {
    const d = deserialize(raw);
    state.kind = d.kind;
    state.theme = d.theme;
    state.plots = d.plots;
    state.paramCfg = d.paramCfg;
    state.parkedPlots = d.parkedPlots ?? null;
    state.parkedKind = d.parkedKind ?? null;
    Object.assign(state.view2d, d.view2d);
    Object.assign(state.view3d, d.view3d);
    state.viewBase = { v2: d.viewBase?.v2 ?? null, v3: d.viewBase?.v3 ?? null, t: d.viewBase?.t ?? null };
    Object.assign(state.style, d.style);
    Object.assign(state.anim, d.anim);
    return state;
  }
  function plotEntry(p) {
    return [
      String(p.text ?? "").slice(0, MAX_TEXT_LEN),
      String(p.text2 ?? "").slice(0, MAX_TEXT_LEN),
      p.visible ? 1 : 0,
      Number.isInteger(p.colorIdx) && p.colorIdx >= 0 && p.colorIdx < 64 ? p.colorIdx : null
    ];
  }
  function hasPlotInfo(p) {
    return p[2] !== void 0 || !!String(p[0] ?? "").trim() || !!String(p[1] ?? "").trim();
  }
  function clampViewNums(o) {
    const r = {};
    for (const [k, val] of Object.entries(o)) r[k] = typeof val === "number" ? Math.min(1e12, Math.max(-1e12, val)) : val;
    return r;
  }
  function serialize(state, parked = null) {
    let pkSrc = parked ?? (Array.isArray(state.parkedPlots) ? { plots: state.parkedPlots, kind: state.parkedKind ?? null } : null);
    let plSrc = state.plots.slice(0, 12);
    if (SINGLE_PLOT_KINDS.has(state.kind) && plSrc.length > 1) {
      const extra = plSrc.slice(1);
      plSrc = plSrc.slice(0, 1);
      pkSrc = pkSrc && Array.isArray(pkSrc.plots) && pkSrc.plots.length ? { plots: pkSrc.plots.concat(extra), kind: pkSrc.kind ?? null } : { plots: extra, kind: state.kind };
    }
    const out = {
      v: state.version,
      th: state.theme,
      // 只写 'light' | 'dark'；读侧把旧值 'auto' 清洗为默认深色
      k: state.kind,
      // 每条曲线：[文本, 文本2, 是否可见, 颜色槽位]
      // 颜色槽位是用户点色块设出来的，属于真实状态，必须一起存档/分享，
      // 否则刷新页面或打开分享链接后颜色就悄悄变回默认
      // 写侧与读侧同限 12（读侧 slice(0,12)）：添加按钮已在 UI 封顶，这里兜住历史脏数据
      // 文本写侧同截 4000（读侧规则）：只截读侧会「存得下 6000、刷新悄悄变 4000」
      pl: plSrc.map(plotEntry),
      pc: serializeParams(state.paramCfg),
      an: [state.anim.duration, state.anim.easing, state.anim.loop, state.anim.reverse ? 1 : 0],
      // 数值同夹 ±1e12、且不落活引用（序列化快照不该被后续拖动改写）
      v2: clampViewNums(state.view2d),
      v3: clampViewNums(state.view3d),
      // 样式同样要快照：state.style 是活对象，直接挂上去等于把「序列化结果」
      // 变成 state 的别名——此后任何一次拖线宽/切网格都会改写已经取出的快照，
      // 与上面「序列化快照不该被后续拖动改写」的自述相悖。
      st: { ...state.style }
    };
    const vb = baseSnapshot(state.viewBase);
    if (vb) out.vb = vb;
    if (pkSrc && Array.isArray(pkSrc.plots) && pkSrc.plots.length) {
      out.pk = pkSrc.plots.slice(0, 12).map(plotEntry);
      if (KIND_IDS.has(pkSrc.kind)) out.pkKind = pkSrc.kind;
    }
    return out;
  }
  function serializeParams(paramCfg) {
    const out = /* @__PURE__ */ Object.create(null);
    for (const [name, cfg] of Object.entries(paramCfg || {})) {
      out[name] = {
        // 值先对齐到滑块的步长网格再写出去：写侧与读侧（deserialize）同规则，
        // 存档往返才逐字段一致（§108 的对称性锁）。值本来就在网格上时是恒等变换。
        v: snapParamValue(cfg, cfg.v),
        min: cfg.min,
        max: cfg.max,
        step: cfg.step,
        animOn: cfg.animOn,
        phase: cfg.phase
      };
    }
    return out;
  }
  var STYLE_BOOLS = ["grid", "minor", "labels", "legend", "equalAspect"];
  var V3_BOOLS = ["shade", "wire", "colorZ", "autorotate"];
  function deserialize(raw) {
    const s = defaultState();
    try {
      if (!raw || typeof raw !== "object") return s;
      if (raw.v !== void 0 && !(Number(raw.v) <= 1)) return s;
      if (raw.th === "light" || raw.th === "dark") s.theme = raw.th;
      if (KIND_IDS.has(raw.k)) s.kind = raw.k;
      if (Array.isArray(raw.pl)) {
        const plots = raw.pl.filter((p) => Array.isArray(p) && hasPlotInfo(p)).slice(0, 12).map((p) => ({
          id: uid(),
          text: String(p[0] ?? "").slice(0, MAX_TEXT_LEN),
          text2: String(p[1] ?? "").slice(0, MAX_TEXT_LEN),
          // 写侧发的是 0/1；布尔 false 手改进来的话 `false !== 0` 会被判「可见」——两种假都要认
          visible: !(p[2] === 0 || p[2] === false || p[2] === null),
          // 颜色槽位（旧存档没有这一项时留空 → 用默认槽位）
          ...Number.isInteger(p[3]) && p[3] >= 0 && p[3] < 64 ? { colorIdx: p[3] } : {}
        }));
        if (plots.length) s.plots = plots;
      }
      if (Array.isArray(raw.pk)) {
        const pk = raw.pk.filter((p) => Array.isArray(p) && hasPlotInfo(p)).slice(0, 12).map((p) => ({
          id: uid(),
          text: String(p[0] ?? "").slice(0, MAX_TEXT_LEN),
          text2: String(p[1] ?? "").slice(0, MAX_TEXT_LEN),
          visible: !(p[2] === 0 || p[2] === false || p[2] === null),
          ...Number.isInteger(p[3]) && p[3] >= 0 && p[3] < 64 ? { colorIdx: p[3] } : {}
        }));
        if (pk.length) s.parkedPlots = pk;
      }
      if (KIND_IDS.has(raw.pkKind)) s.parkedKind = raw.pkKind;
      if (raw.pc && typeof raw.pc === "object") {
        const entries = Object.entries(raw.pc).filter(([name]) => paramNameOk(name) && !RESERVED_NAMES.has(name) && !CONST_NAMES.has(name)).slice(0, 48);
        for (const [name, cfg] of entries) {
          if (typeof cfg !== "object" || cfg === null) continue;
          const c = { ...defaultParamCfg() };
          c.v = num(cfg.v, c.v);
          let mn = num(cfg.min, c.min), mx = num(cfg.max, c.max);
          if (!(mx > mn)) {
            mn = c.min;
            mx = c.max;
          }
          c.min = mn;
          c.max = mx;
          c.v = Math.min(mx, Math.max(mn, c.v));
          c.step = num(cfg.step, c.step, { min: 1e-6, max: 10 });
          c.v = snapParamValue(c, c.v);
          c.animOn = bool(cfg.animOn);
          c.phase = num(cfg.phase, 0, { min: 0, max: 0.99 });
          const canonical = String(name) === "γ" ? "gamma" : String(name);
          if (canonical !== String(name) && s.paramCfg[canonical]) continue;
          s.paramCfg[canonical] = c;
        }
      }
      if (Array.isArray(raw.an)) {
        const [d, e, l, r] = raw.an;
        const dd = num(d, NaN, { min: 0.5, max: 60 });
        if (Number.isFinite(dd)) s.anim.duration = dd;
        if (EASING_IDS.includes(e)) s.anim.easing = e;
        if (l === "loop" || l === "pingpong") s.anim.loop = l;
        if (r === 1 || r === true) s.anim.reverse = true;
      }
      if (raw.vb && typeof raw.vb === "object") {
        s.viewBase = {
          v2: pickBase(raw.vb.v2, BASE_KEYS_2D),
          v3: pickBase(raw.vb.v3, BASE_KEYS_3D),
          t: pickBaseT(raw.vb.t)
        };
      }
      if (raw.v2 && typeof raw.v2 === "object") {
        const [x0, x1] = span([raw.v2.xMin, raw.v2.xMax], s.view2d.xMin, s.view2d.xMax);
        const [y0, y1] = span([raw.v2.yMin, raw.v2.yMax], s.view2d.yMin, s.view2d.yMax);
        const [t0, t1] = span([raw.v2.tMin, raw.v2.tMax], s.view2d.tMin, s.view2d.tMax);
        Object.assign(s.view2d, { xMin: x0, xMax: x1, yMin: y0, yMax: y1, tMin: t0, tMax: t1 });
        s.view2d.autoY = raw.v2.autoY === void 0 ? s.view2d.autoY : bool(raw.v2.autoY);
      }
      if (raw.v3 && typeof raw.v3 === "object") {
        const [x0, x1] = span([raw.v3.xMin, raw.v3.xMax], s.view3d.xMin, s.view3d.xMax);
        const [y0, y1] = span([raw.v3.yMin, raw.v3.yMax], s.view3d.yMin, s.view3d.yMax);
        Object.assign(s.view3d, {
          xMin: x0,
          xMax: x1,
          yMin: y0,
          yMax: y1,
          res: num(raw.v3.res, s.view3d.res, { min: 8, max: 90 }),
          yaw: num(raw.v3.yaw, s.view3d.yaw, { min: -1e4, max: 1e4 }),
          pitch: num(raw.v3.pitch, s.view3d.pitch, { min: -1.45, max: 1.45 }),
          zoom: num(raw.v3.zoom, s.view3d.zoom, { min: 0.2, max: 6 }),
          zRatio: num(raw.v3.zRatio, s.view3d.zRatio, { min: 0.2, max: 3 })
        });
        for (const key of ["zMin", "zMax"]) {
          const val = raw.v3[key];
          if (val === null || val === void 0) {
            s.view3d[key] = null;
            continue;
          }
          const zn = parseFloat(val);
          s.view3d[key] = Number.isFinite(zn) && Math.abs(zn) <= 1e12 ? zn : null;
        }
        if (s.view3d.zMin != null && s.view3d.zMax != null && s.view3d.zMin >= s.view3d.zMax) {
          s.view3d.zMin = null;
          s.view3d.zMax = null;
        }
        for (const key of V3_BOOLS) s.view3d[key] = raw.v3[key] === void 0 ? s.view3d[key] : bool(raw.v3[key]);
      }
      if (raw.st && typeof raw.st === "object") {
        s.style.lineWidth = num(raw.st.lineWidth, s.style.lineWidth, { min: 1, max: 6 });
        if (TRACE_MODES.has(raw.st.trace)) s.style.trace = raw.st.trace;
        for (const key of STYLE_BOOLS) s.style[key] = raw.st[key] === void 0 ? s.style[key] : bool(raw.st[key]);
      }
    } catch {
      return defaultState();
    }
    if (SINGLE_PLOT_KINDS.has(s.kind) && s.plots.length > 1) {
      const extra = s.plots.slice(1);
      s.plots = s.plots.slice(0, 1);
      if (!s.parkedPlots?.length) {
        s.parkedPlots = extra;
        s.parkedKind = s.kind;
      } else {
        s.parkedPlots = s.parkedPlots.concat(extra).slice(0, 12);
      }
    }
    return s;
  }
  var STATE_FIELDS = ["v", "th", "k", "pl", "pc", "an", "v2", "v3", "st", "pk", "pkKind"];
  function deserializeOrNull(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (!STATE_FIELDS.some((f) => raw[f] !== void 0)) return null;
    if (raw.v !== void 0 && !(Number(raw.v) <= 1)) return null;
    return deserialize(raw);
  }
  var MAX_TEXT_LEN = 4e3;
  var STORAGE_KEY = "formula-animation-lab:state:v1";
  var LEGACY_STORAGE_KEY = "formula-animate:state:v1";
  function saveLocal(state, parked = null) {
    const pk = parked?.plots?.length ? parked : state.parkedPlots?.length ? { plots: state.parkedPlots, kind: state.parkedKind ?? null } : null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(state, pk)));
      return true;
    } catch {
      return false;
    }
  }
  function loadLocal() {
    try {
      let raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          try {
            localStorage.setItem(STORAGE_KEY, legacy);
            localStorage.removeItem(LEGACY_STORAGE_KEY);
          } catch {
          }
          raw = legacy;
        }
      }
      return raw ? deserializeOrNull(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  }
  function encodeShareUrl(state, parked = null) {
    const json = JSON.stringify(serialize(state, parked));
    const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const origin = location.origin && location.origin !== "null" ? location.origin : null;
    const base = origin ? `${origin}${location.pathname}${location.search}` : location.href.split("#")[0].split("?")[0];
    return `${base}#s=${b64}`;
  }
  var SHARE_URL_WARN_LEN = 2e3;
  function shareUrlWarning(url2) {
    const n = typeof url2 === "string" ? url2.length : 0;
    if (n <= SHARE_URL_WARN_LEN) return null;
    return `链接有 ${n} 个字符，部分聊天软件会截断长链接 —— 对方打开可能提示「链接已损坏」。可以减少曲线条数、或只分享其中几条再分享。`;
  }
  function decodeShareUrl() {
    const m = /^#s=([A-Za-z0-9\-_]+)$/.exec(location.hash || "");
    if (!m) return null;
    try {
      let b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const json = decodeURIComponent(escape(atob(b64)));
      return deserializeOrNull(JSON.parse(json));
    } catch {
      return null;
    }
  }
  function badShareMessage() {
    if (!/^#s=/.test(location.hash || "")) return null;
    const m = /^#s=([A-Za-z0-9\-_]+)&/.exec(location.hash || "");
    if (m) {
      return "分享链接后带有追加的内容（如 &from=…），无法直接还原 —— 请把链接里 #s= 之后、第一个 & 之前的部分保留，删掉 & 起的尾巴后再试";
    }
    return "分享链接已损坏或被截断，未能还原";
  }

  // src/app/empty-examples.js
  var ES_POOL = {
    cartesian: [
      { label: "正弦", texts: ["\\sin(x)"] },
      { label: "抛物线", texts: ["x^2-4"] },
      { label: "高斯钟形", texts: ["e^{-x^2/8}"] },
      { label: "阻尼振荡", texts: ["e^{-0.3 x}\\sin(5 x)"] },
      { label: "双曲线", texts: ["1/x"] },
      { label: "正切", texts: ["\\tan(x)"] },
      { label: "三次曲线", texts: ["x^3-3x"] }
    ],
    polar: [
      { label: "心形线", texts: ["1+\\cos(\\theta)"] },
      { label: "螺线", texts: ["a\\theta"], params: { a: 1 } },
      { label: "玫瑰线", texts: ["\\cos(3\\theta)"] },
      { label: "四瓣玫瑰", texts: ["2\\cos(2\\theta)"] },
      { label: "椭圆", texts: ["1/(1+0.5\\cos(\\theta))"] },
      { label: "五瓣玫瑰", texts: ["\\cos(5\\theta)"] }
    ],
    parametric: [
      { label: "圆", texts: ["\\cos(t)", "\\sin(t)"] },
      { label: "Lissajous", texts: ["\\sin(3t)", "\\sin(2t)"] },
      { label: "摆线", texts: ["t-\\sin(t)", "1-\\cos(t)"] },
      { label: "螺旋线", texts: ["t\\cos(t)", "t\\sin(t)"] },
      // 三叶玫瑰：r = cos(3t) 的参数式是 x = cos(3t)·cos t、y = cos(3t)·sin t。
      // 此前写的是 (cos 3t, sin 3t) —— 那是 x²+y²=1 的单位圆被走了三遍，
      // 画出来是个圆，与「三叶玫瑰」这个文案对不上。
      { label: "三叶玫瑰", texts: ["\\cos(3t)\\cos(t)", "\\cos(3t)\\sin(t)"] },
      { label: "抛物线", texts: ["t", "t^2"] }
    ],
    surface: [
      { label: "波面", texts: ["a\\cos(k\\sqrt{x^2+y^2})"], params: { a: 1, k: 1 } },
      { label: "猴鞍面", texts: ["x^3 - 3 x y^2"] },
      { label: "高斯碗", texts: ["e^{-(x^2+y^2)/2}"] },
      { label: "鞍面", texts: ["x^2-y^2"] },
      { label: "双曲抛物面", texts: ["x y"] },
      { label: "锥面", texts: ["\\sqrt{x^2+y^2}"] }
    ]
  };
  function pickEmptyExamples(kind, n = 2, exclude = [], rnd = Math.random) {
    const pool = ES_POOL[kind] || [];
    const rest = pool.filter((e) => !exclude.includes(e));
    const bag = (rest.length >= n ? rest : pool).slice();
    const out = [];
    while (out.length < n && bag.length) {
      const i = Math.min(bag.length - 1, Math.floor(rnd() * bag.length));
      out.push(bag.splice(i, 1)[0]);
    }
    return out;
  }

  // src/app/model.js
  var cache = /* @__PURE__ */ new Map();
  var CACHE_MAX = 300;
  var PARKED_KINDS = /* @__PURE__ */ new Set(["cartesian", "polar", "parametric", "surface"]);
  function parseCached(text, kind, role = "") {
    const key = `${kind}|${role}|${text}`;
    let r = cache.get(key);
    if (r !== void 0) {
      cache.delete(key);
      cache.set(key, r);
      return r;
    }
    r = parseFormula(text, { mode: "auto", kind, role });
    if (cache.size >= CACHE_MAX) {
      const first = cache.keys().next().value;
      cache.delete(first);
    }
    cache.set(key, r);
    return r;
  }
  function splitLines(text) {
    return String(text ?? "").split(/\r?\n/).map((s) => s.trim()).filter((s) => s.length);
  }
  function mergeLines(text) {
    return String(text ?? "").replace(/\s*\r?\n\s*/g, " ");
  }
  function freeSymbols(result) {
    const out = /* @__PURE__ */ new Set();
    const ast = result?.ast;
    if (!ast || typeof ast.traverse !== "function") return out;
    ast.traverse((node, path, parent) => {
      if (!node || node.type !== "SymbolNode") return;
      if (parent && parent.type === "FunctionNode" && parent.fn === node) return;
      out.add(node.name);
    });
    return out;
  }
  function paramExprs(plot) {
    let text = plot?.text || "";
    let text2 = plot?.text2 || "";
    const lines = splitLines(text);
    if (lines.length >= 2) {
      text = lines[0];
      text2 = mergeLines(lines.slice(1).join("\n"));
    }
    return [text, text2];
  }
  function compilePlot(plot, kind) {
    const results = [];
    const mk = (text3, role = "") => parseCached(text3 || "", kind, role);
    let text = plot.text || "";
    let text2 = plot.text2 || "";
    if (kind === "parametric") {
      [text, text2] = paramExprs(plot);
      text2 = mergeLines(text2);
      const rx = mk(text, "x");
      const ry = mk(text2, "y");
      results.push({ role: "x", ...rx }, { role: "y", ...ry });
      const hasX = !!text.trim(), hasY = !!text2.trim();
      let err = rx.error || ry.error;
      if (!err && hasX !== hasY) err = { msg: "参数方程需要同时填写 x(t) 与 y(t) 两式" };
      return { plot, kind, results, ok: rx.ok && ry.ok && hasX && hasY, error: err };
    }
    const flat = mergeLines(text);
    const r = mk(flat);
    let error = text.trim() ? r.error : null;
    if (!r.ok) {
      const lines = splitLines(text);
      if (lines.length >= 2) {
        const px = parseCached(lines[0], "parametric", "x");
        const py = parseCached(lines.slice(1).join("\n"), "parametric", "y");
        if (px.ok && py.ok) {
          error = { msg: "这两行是两式写法：请切到「参数方程」视图（第一行 x(t)、第二行 y(t)）" };
        }
      }
    }
    return { plot, kind, results: [r], ok: r.ok && text.trim().length > 0, error };
  }
  function compileAll(state) {
    return state.plots.map((p) => compilePlot(p, state.kind));
  }
  function syncParams(state, prune = false, compiled = null) {
    compiled = compiled || compileAll(state);
    const detected = /* @__PURE__ */ new Set();
    for (const c of compiled) {
      for (const r of c.results) {
        if (r.ok && r.params) for (const p of r.params) detected.add(p);
      }
    }
    if (prune && Array.isArray(state.parkedPlots)) {
      const pkKind = PARKED_KINDS.has(state.parkedKind) ? state.parkedKind : state.kind;
      for (const p of state.parkedPlots) {
        const c = compilePlot({ ...p, visible: true }, pkKind);
        for (const r of c.results) if (r.ok && r.params) for (const n of r.params) detected.add(n);
      }
    }
    if (prune) {
      for (const name of Object.keys(state.paramCfg)) {
        if (!detected.has(name)) delete state.paramCfg[name];
      }
    }
    for (const name of detected) {
      if (!state.paramCfg[name]) {
        if (Object.keys(state.paramCfg).length >= 48) continue;
        state.paramCfg[name] = { ...defaultParamCfg() };
      }
    }
    return [...detected].sort();
  }
  function visibleParamNames(compiled) {
    const s = /* @__PURE__ */ new Set();
    for (const c of compiled || []) {
      if (!c || !c.ok || !c.plot || !c.plot.visible) continue;
      for (const r of c.results || []) {
        if (r && r.ok && r.params) for (const p of r.params) s.add(p);
      }
    }
    return s;
  }
  var POLE_K = 4;
  var POLE_EPS = 1e-6;
  var VIEW_LIMIT = 1e12;
  function clampViewRange(lo, hi) {
    let a = Math.min(lo, hi), b = Math.max(lo, hi);
    a = Math.min(VIEW_LIMIT, Math.max(-VIEW_LIMIT, a));
    b = Math.min(VIEW_LIMIT, Math.max(-VIEW_LIMIT, b));
    if (!(b - a > 1e-9)) {
      if (b >= VIEW_LIMIT) a = b - 1;
      else if (a <= -VIEW_LIMIT) b = a + 1;
      else {
        a -= 0.5;
        b += 0.5;
      }
    }
    return [a, b];
  }
  function fitRange(arr) {
    if (arr.length < 8) return null;
    const work = arr.slice();
    const k01 = Math.round(0.01 * (work.length - 1));
    const k99 = Math.round(0.99 * (work.length - 1));
    const q99 = selectKth(work, k99);
    const q01 = selectKth(work, k01);
    let lo = q01, hi = q99;
    const negligible = Math.max(Math.abs(q01), Math.abs(q99)) * POLE_EPS;
    const isPole = (i) => {
      const v = arr[i];
      const p = i > 0 ? arr[i - 1] : void 0;
      const n = i + 1 < arr.length ? arr[i + 1] : void 0;
      if (p === void 0 || n === void 0) {
        const nb = p !== void 0 ? Math.abs(p) : n !== void 0 ? Math.abs(n) : 0;
        return nb > negligible && Math.abs(v) > POLE_K * nb;
      }
      return p * n < 0;
    };
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] >= q01 && arr[i] <= q99) continue;
      if (isPole(i)) continue;
      if (arr[i] < lo) lo = arr[i];
      if (arr[i] > hi) hi = arr[i];
    }
    if (hi - lo < 1e-9) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.08;
    return [lo - pad, hi + pad];
  }
  function constantOf(arr) {
    if (!arr || !arr.length) return null;
    let lo = Infinity, hi = -Infinity;
    for (const v of arr) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!(hi - lo < 1e-9)) return null;
    return (lo + hi) / 2;
  }
  function curveFitRange(pts, kind) {
    if (!pts || !pts.length) return null;
    const cxs = [], cys = [];
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i], y = pts[i + 1];
      if (kind === "cartesian") {
        if (Number.isFinite(y)) cys.push(y);
      } else if (Number.isFinite(x) && Number.isFinite(y)) {
        cxs.push(x);
        cys.push(y);
      }
    }
    const cy = constantOf(cys);
    const cx = kind === "cartesian" ? null : constantOf(cxs);
    const ry = cy == null ? fitRange(cys) : null;
    const rx = kind === "cartesian" || cx != null ? null : fitRange(cxs);
    if (!ry && !rx && cy == null && cx == null) return null;
    return { y: ry, x: rx, cy, cx };
  }
  var frameFitMemo = null;
  function lastFrameFit() {
    return frameFitMemo;
  }
  function clearFrameFit() {
    frameFitMemo = null;
  }
  function frameFitRange(frame) {
    if (!frame || frame.kind === "surface" || frame.degenerate) return null;
    const curves = frame.curves;
    if (!curves || !curves.length) return null;
    const kind = frame.kind || "cartesian";
    let yLo = Infinity, yHi = -Infinity, xLo = Infinity, xHi = -Infinity;
    let anyY = false, anyX = false;
    for (const c of curves) {
      const r = curveFitRange(c?.pts, kind);
      if (!r) continue;
      if (r.y) {
        yLo = Math.min(yLo, r.y[0]);
        yHi = Math.max(yHi, r.y[1]);
        anyY = true;
      }
      if (r.x) {
        xLo = Math.min(xLo, r.x[0]);
        xHi = Math.max(xHi, r.x[1]);
        anyX = true;
      }
    }
    if (!anyY && !anyX) return null;
    return {
      yMin: anyY ? yLo : null,
      yMax: anyY ? yHi : null,
      xMin: anyX ? xLo : null,
      xMax: anyX ? xHi : null
    };
  }
  function autoFit(state, compiled, values, floor = null) {
    const v2 = state.view2d;
    const rt = runtime();
    const N = 400;
    let yLo = Infinity, yHi = -Infinity, xLo = Infinity, xHi = -Infinity;
    let anyY = false, anyX = false;
    const yAdjustable = !(state.kind === "cartesian" && v2.autoY === false);
    if (state.kind === "cartesian" && !yAdjustable) return false;
    const scope = { ...values };
    const xsBuf = [], ysBuf = [];
    const constYs = [], constXs = [];
    for (const c of compiled) {
      if (!c.ok || !c.plot.visible) continue;
      const xs = xsBuf, ys = ysBuf;
      xs.length = 0;
      ys.length = 0;
      if (state.kind === "cartesian") {
        const fn = c.results[0].fn;
        for (let i = 0; i <= N; i++) {
          scope.x = v2.xMin + (v2.xMax - v2.xMin) * (i / N);
          const y = safe(fn, scope, rt);
          if (Number.isFinite(y)) ys.push(y);
        }
      } else if (state.kind === "polar") {
        const fn = c.results[0].fn;
        for (let i = 0; i <= N; i++) {
          const tt2 = v2.tMin + (v2.tMax - v2.tMin) * (i / N);
          scope.t = tt2;
          const r = safe(fn, scope, rt);
          if (Number.isFinite(r)) {
            xs.push(r * Math.cos(tt2));
            ys.push(r * Math.sin(tt2));
          }
        }
      } else if (state.kind === "parametric") {
        const fx = c.results[0].fn, fy = c.results[1].fn;
        for (let i = 0; i <= N; i++) {
          const tt2 = v2.tMin + (v2.tMax - v2.tMin) * (i / N);
          scope.t = tt2;
          const x = safe(fx, scope, rt), y = safe(fy, scope, rt);
          if (Number.isFinite(x) && Number.isFinite(y)) {
            xs.push(x);
            ys.push(y);
          }
        }
      }
      const cy = yAdjustable ? constantOf(ys) : null;
      const cx = state.kind !== "cartesian" ? constantOf(xs) : null;
      if (cy != null) constYs.push(cy);
      else {
        const ry = fitRange(ys);
        if (ry && yAdjustable) {
          yLo = Math.min(yLo, ry[0]);
          yHi = Math.max(yHi, ry[1]);
          anyY = true;
        }
      }
      if (state.kind !== "cartesian") {
        if (cx != null) constXs.push(cx);
        else {
          const rx = fitRange(xs);
          if (rx) {
            xLo = Math.min(xLo, rx[0]);
            xHi = Math.max(xHi, rx[1]);
            anyX = true;
          }
        }
      }
    }
    if (anyY && constYs.length) {
      const m = Math.max(yHi - yLo, 1e-12) * 0.02;
      for (const v of constYs) {
        yLo = Math.min(yLo, v - m);
        yHi = Math.max(yHi, v + m);
      }
    } else if (!anyY && constYs.length) {
      yLo = Math.min(...constYs);
      yHi = Math.max(...constYs);
      anyY = true;
    }
    if (anyX && constXs.length) {
      const m = Math.max(xHi - xLo, 1e-12) * 0.02;
      for (const v of constXs) {
        xLo = Math.min(xLo, v - m);
        xHi = Math.max(xHi, v + m);
      }
    } else if (!anyX && constXs.length) {
      xLo = Math.min(...constXs);
      xHi = Math.max(...constXs);
      anyX = true;
    }
    if (floor) {
      if (anyY && Number.isFinite(floor.yMin) && Number.isFinite(floor.yMax)) {
        yLo = Math.min(yLo, floor.yMin);
        yHi = Math.max(yHi, floor.yMax);
      }
      if (anyX && Number.isFinite(floor.xMin) && Number.isFinite(floor.xMax)) {
        xLo = Math.min(xLo, floor.xMin);
        xHi = Math.max(xHi, floor.xMax);
      }
    }
    const was = { yMin: v2.yMin, yMax: v2.yMax, xMin: v2.xMin, xMax: v2.xMax };
    if (anyY) {
      const [a, b] = clampViewRange(yLo, yHi);
      v2.yMin = a;
      v2.yMax = b;
    }
    if (anyX) {
      const [a, b] = clampViewRange(xLo, xHi);
      v2.xMin = a;
      v2.xMax = b;
    }
    if (state.kind === "polar" && (anyY || anyX)) {
      const half = Math.max(Math.abs(v2.xMin), Math.abs(v2.xMax), Math.abs(v2.yMin), Math.abs(v2.yMax));
      const lim = Math.min(VIEW_LIMIT, half);
      v2.xMin = -lim;
      v2.xMax = lim;
      v2.yMin = -lim;
      v2.yMax = lim;
    }
    return was.yMin !== v2.yMin || was.yMax !== v2.yMax || was.xMin !== v2.xMin || was.xMax !== v2.xMax;
  }
  function refineFitFromFrame(state, frame) {
    const v2 = state.view2d;
    if (!frame || frame.kind === "surface" || frame.degenerate) {
      frameFitMemo = null;
      return false;
    }
    const curves = frame.curves;
    if (!curves || !curves.length) {
      frameFitMemo = null;
      return false;
    }
    let yChanged = false, xChanged = false;
    let yLo = Infinity, yHi = -Infinity, xLo = Infinity, xHi = -Infinity;
    let anyY = false, anyX = false;
    for (const c of curves) {
      const r = curveFitRange(c?.pts, state.kind);
      if (!r) continue;
      if (r.cy != null) {
        const m = Math.max(v2.yMax - v2.yMin, 0) * 0.02 || 0.5;
        if (r.cy - m < v2.yMin) {
          v2.yMin = r.cy - m;
          yChanged = true;
        }
        if (r.cy + m > v2.yMax) {
          v2.yMax = r.cy + m;
          yChanged = true;
        }
      }
      if (r.cx != null) {
        const m = Math.max(v2.xMax - v2.xMin, 0) * 0.02 || 0.5;
        if (r.cx - m < v2.xMin) {
          v2.xMin = r.cx - m;
          xChanged = true;
        }
        if (r.cx + m > v2.xMax) {
          v2.xMax = r.cx + m;
          xChanged = true;
        }
      }
      const ry = r.y;
      if (ry) {
        yLo = Math.min(yLo, ry[0]);
        yHi = Math.max(yHi, ry[1]);
        anyY = true;
        const [a, b] = clampViewRange(ry[0], ry[1]);
        const ySpan = Math.max(v2.yMax - v2.yMin, 0) || 1;
        if (a < v2.yMin - ySpan * 0.01 || b > v2.yMax + ySpan * 0.01 || !(v2.yMax > v2.yMin)) {
          if (a < v2.yMin || !(v2.yMax > v2.yMin)) v2.yMin = a;
          if (b > v2.yMax || !(v2.yMax > v2.yMin)) v2.yMax = b;
          yChanged = true;
        }
      }
      if (state.kind !== "cartesian") {
        const rx = r.x;
        if (rx) {
          xLo = Math.min(xLo, rx[0]);
          xHi = Math.max(xHi, rx[1]);
          anyX = true;
          const [a, b] = clampViewRange(rx[0], rx[1]);
          const xSpan = Math.max(v2.xMax - v2.xMin, 0) || 1;
          if (a < v2.xMin - xSpan * 0.01 || b > v2.xMax + xSpan * 0.01 || !(v2.xMax > v2.xMin)) {
            if (a < v2.xMin || !(v2.xMax > v2.xMin)) v2.xMin = a;
            if (b > v2.xMax || !(v2.xMax > v2.xMin)) v2.xMax = b;
            xChanged = true;
          }
          if (state.kind === "polar" && (yChanged || xChanged)) {
            const half = Math.max(Math.abs(v2.xMin), Math.abs(v2.xMax), Math.abs(v2.yMin), Math.abs(v2.yMax));
            const lim = Math.min(VIEW_LIMIT, half);
            v2.xMin = -lim;
            v2.xMax = lim;
            v2.yMin = -lim;
            v2.yMax = lim;
          }
        }
      }
    }
    frameFitMemo = anyY || anyX ? { yMin: anyY ? yLo : null, yMax: anyY ? yHi : null, xMin: anyX ? xLo : null, xMax: anyX ? xHi : null } : null;
    return yChanged || xChanged;
  }
  function safe(fn, scope, rt) {
    try {
      const v = fn(scope, rt);
      return typeof v === "number" ? v : NaN;
    } catch {
      return NaN;
    }
  }

  // src/app/detect.js
  var VIEW_KINDS = ["cartesian", "polar", "parametric", "surface"];
  var VIEW_LABEL = {
    cartesian: "直角坐标",
    polar: "极坐标",
    parametric: "参数方程",
    surface: "3D 曲面"
  };
  var INDEP_NAMES = {
    cartesian: ["x"],
    polar: ["t", "theta"],
    parametric: ["t", "theta"],
    surface: ["x", "y"]
  };
  var SINGLE = /* @__PURE__ */ new Set(["parametric", "surface"]);
  var THETA_RE = /(\\theta|\\vartheta|\btheta\b|\bvartheta\b|[θϑ])/i;
  var XY_VARS = /* @__PURE__ */ new Set(["x", "y"]);
  var T_VARS = /* @__PURE__ */ new Set(["t", "theta"]);
  function evalKindRaw(plots, kind) {
    const out = { compiles: true, syms: /* @__PURE__ */ new Set(), params: /* @__PURE__ */ new Set(), noSelfT: false };
    if (SINGLE.has(kind) && plots.length > 1) {
      out.compiles = false;
      out.why = "这种坐标系一次只画一条曲线";
      return out;
    }
    for (const p of plots) {
      const c = compilePlot(p, kind);
      if (!c.ok) {
        out.compiles = false;
        out.why = c.error?.msg || "这条式子画不出来";
        out.error = c.error;
        return out;
      }
      for (const r of c.results) {
        const rs = freeSymbols(r);
        for (const s of rs) out.syms.add(s);
        for (const q2 of r.params || []) out.params.add(q2);
        if (kind === "parametric" && !rs.has("t")) {
          out.noSelfT = true;
          out.why = "参数方程的两式里都要用到自变量 t";
          return out;
        }
      }
    }
    return out;
  }
  var REQ_SELF = { cartesian: ["x"], polar: ["t"], surface: ["x", "y"] };
  function decideApplicable(raw, kind, all) {
    const r = raw[kind];
    if (!r.compiles) return { applicable: false, why: r.why, error: r.error };
    if (r.noSelfT) return { applicable: false, why: r.why, syms: r.syms, params: r.params };
    const req = REQ_SELF[kind] || [];
    const missing = req.filter((v) => !r.syms.has(v));
    if (!missing.length) return { applicable: true, syms: r.syms, params: r.params, how: "own" };
    const missText = `公式里没有 ${req.join("、")}`;
    if (req.some((v) => r.syms.has(v))) {
      return { applicable: false, why: missText, syms: r.syms, params: r.params };
    }
    if ([...r.syms].some((s) => XY_VARS.has(s) && !(INDEP_NAMES[kind] || []).includes(s))) {
      return { applicable: false, why: missText, syms: r.syms, params: r.params };
    }
    const hasT = [...r.syms].some((s) => T_VARS.has(s));
    if (hasT) {
      const rival = ["polar", "parametric"].some((k) => all[k].compiles && !all[k].noSelfT && (INDEP_NAMES[k] || []).some((v) => r.syms.has(v)));
      if (rival) return { applicable: false, why: missText, syms: r.syms, params: r.params };
      return { applicable: true, syms: r.syms, params: r.params, how: "param" };
    }
    return { applicable: true, syms: r.syms, params: r.params, how: "const" };
  }
  function detectViews(state) {
    const all = state.plots || [];
    const vis = all.filter((p) => p && p.visible !== false);
    const withText = vis.filter((p) => (p.text || "").trim() || (p.text2 || "").trim());
    if (!withText.length) {
      return { applicable: /* @__PURE__ */ new Set(), recommended: null, reason: "", currentApplicable: true, perKind: {}, empty: true };
    }
    const raw = {};
    for (const k of VIEW_KINDS) raw[k] = evalKindRaw(withText, k);
    const perKind = {};
    for (const k of VIEW_KINDS) perKind[k] = decideApplicable(raw, k, raw);
    const applicable = new Set(VIEW_KINDS.filter((k) => perKind[k].applicable));
    const twoLine = withText.some((p) => splitLines(p.text).length >= 2);
    const thetaish = withText.some((p) => THETA_RE.test(p.text || ""));
    let recommended = null, reason = "";
    const howOf = (k) => perKind[k]?.how;
    const CONST_WHY = "公式与自变量无关（画成一条常数曲线）";
    const PARAM_WHY = "公式里的 θ / t 在这里是一根滑块（不是极坐标的自变量）";
    if (applicable.has("parametric")) {
      recommended = "parametric";
      reason = twoLine ? "公式写了两行：第一行 x(t)、第二行 y(t)" : "公式是一对参数式";
    } else if (applicable.has("surface")) {
      recommended = "surface";
      reason = "公式用到了两个自变量 x、y";
    } else if (applicable.has("polar") && (thetaish || !applicable.has("cartesian"))) {
      recommended = "polar";
      reason = howOf("polar") === "own" ? thetaish ? "公式里写的是 θ（极坐标的自变量）" : "公式里没有 x，只有 t" : howOf("polar") === "param" ? PARAM_WHY : CONST_WHY;
    } else if (applicable.has("cartesian")) {
      recommended = "cartesian";
      reason = howOf("cartesian") === "own" ? "公式用到了自变量 x" : howOf("cartesian") === "param" ? PARAM_WHY : CONST_WHY;
    } else if (applicable.has("polar")) {
      recommended = "polar";
      reason = howOf("polar") === "own" ? "公式用到了自变量 t" : howOf("polar") === "param" ? PARAM_WHY : CONST_WHY;
    }
    const current = state.kind;
    return {
      applicable,
      recommended,
      reason,
      twoLine,
      currentApplicable: applicable.has(current),
      perKind,
      empty: false
    };
  }
  function demotesCurrent(state, det) {
    const cur = state.kind;
    const rec = det.recommended;
    if (!rec || rec === cur) return false;
    const info = det.perKind?.[cur];
    if (!info || !info.syms) return false;
    const curNames = new Set(INDEP_NAMES[cur] || []);
    return (INDEP_NAMES[rec] || []).some((n) => !curNames.has(n) && info.syms.has(n));
  }
  function decideSwitch(state, det) {
    if (det.empty || !det.recommended) return { action: "keep", det };
    if (!det.currentApplicable) return { action: "switch", force: true, det };
    if (det.twoLine && det.applicable.has("parametric") && state.kind !== "parametric") {
      return { action: "switch", force: false, det };
    }
    if (demotesCurrent(state, det)) return { action: "switch", force: false, det };
    return { action: "keep", det };
  }

  // src/app/scrub.js
  function addScrubPhase(phase, d) {
    return ((phase + d) % 1 + 1) % 1;
  }
  function wrapProgress(base, phase) {
    const p = base + phase;
    return p - Math.floor(p);
  }

  // src/render/theme.js
  var SERIES_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e878a4", "#008300", "#4a3aa7", "#e34948"];
  var SERIES_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
  var SERIES_DASH = [
    [8, 4],
    // 长划
    [3, 3],
    // 短划
    [12, 4, 3, 4],
    // 长划 + 点
    [2, 4],
    // 点划
    [6, 2],
    // 短长划
    [1, 3],
    // 点线
    [10, 3, 2, 3],
    // 长划 + 点划
    [4, 2, 1, 2],
    // 短划 + 点
    [16, 6],
    // 超长划
    [2, 2, 2, 6],
    // 三点划
    [5, 5, 1, 5]
    // 疏点划
  ];
  var SERIES_COUNT = SERIES_LIGHT.length;
  function dashPlan(colorIdxs) {
    const out = new Array(colorIdxs.length).fill(null);
    const groups = /* @__PURE__ */ new Map();
    const usedGlobally = /* @__PURE__ */ new Set();
    for (let i = 0; i < colorIdxs.length; i++) {
      const c = colorIdxs[i];
      let group = groups.get(c);
      if (!group) {
        groups.set(c, /* @__PURE__ */ new Set());
        continue;
      }
      let pick = -1;
      for (let d = 0; d < SERIES_DASH.length && pick < 0; d++) {
        if (group.has(d) || usedGlobally.has(d)) continue;
        pick = d;
      }
      if (pick < 0) {
        for (let d = 0; d < SERIES_DASH.length && pick < 0; d++) {
          if (!group.has(d)) pick = d;
        }
      }
      if (pick < 0) pick = 0;
      group.add(pick);
      usedGlobally.add(pick);
      out[i] = SERIES_DASH[pick];
    }
    return out;
  }
  var RAMP_BLUE = [
    [0, "#cde2fb"],
    [0.15, "#9ec5f4"],
    [0.3, "#6da7ec"],
    [0.45, "#3987e5"],
    [0.6, "#256abf"],
    [0.75, "#184f95"],
    [0.9, "#104281"],
    [1, "#0d366b"]
  ];
  function hexToRgb(h2) {
    const n = parseInt(h2.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  var RAMP_STEPS = 512;
  var _rampTables = /* @__PURE__ */ new Map();
  function rampRgb(t, dark) {
    t = Math.max(0, Math.min(1, t));
    const tt2 = dark ? 1 - t : t;
    let a = RAMP_BLUE[0], b = RAMP_BLUE[RAMP_BLUE.length - 1];
    for (let i = 0; i < RAMP_BLUE.length - 1; i++) {
      if (tt2 >= RAMP_BLUE[i][0] && tt2 <= RAMP_BLUE[i + 1][0]) {
        a = RAMP_BLUE[i];
        b = RAMP_BLUE[i + 1];
        break;
      }
    }
    const f = (tt2 - a[0]) / Math.max(1e-6, b[0] - a[0]);
    const ca = hexToRgb(a[1]), cb = hexToRgb(b[1]);
    return [
      Math.round(ca[0] + (cb[0] - ca[0]) * f),
      Math.round(ca[1] + (cb[1] - ca[1]) * f),
      Math.round(ca[2] + (cb[2] - ca[2]) * f)
    ];
  }
  function rampTable(dark) {
    const key = dark ? "d" : "l";
    let t = _rampTables.get(key);
    if (t) return t;
    t = new Uint8Array(RAMP_STEPS * 3);
    for (let i = 0; i < RAMP_STEPS; i++) {
      const c = rampRgb(i / (RAMP_STEPS - 1), dark);
      t[i * 3] = c[0];
      t[i * 3 + 1] = c[1];
      t[i * 3 + 2] = c[2];
    }
    _rampTables.set(key, t);
    return t;
  }
  function ch(v) {
    const r = Math.round(v);
    return r < 0 ? 0 : r > 255 ? 255 : r;
  }
  function rgbStr(r, g, b) {
    return `rgb(${ch(r)},${ch(g)},${ch(b)})`;
  }
  function colorRgb(c) {
    const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(c);
    if (m) return [+m[1], +m[2], +m[3]];
    return hexToRgb(c);
  }
  var _shadedCache = /* @__PURE__ */ new Map();
  function rampColorShaded(t, dark, mul) {
    const tab = rampTable(dark);
    let idx = Math.round(t * (RAMP_STEPS - 1));
    if (!(idx >= 0)) idx = 0;
    else if (idx > RAMP_STEPS - 1) idx = RAMP_STEPS - 1;
    const o = idx * 3;
    const m = mul == null ? 1 : mul;
    const r = ch(tab[o] * m), g = ch(tab[o + 1] * m), b = ch(tab[o + 2] * m);
    const key = r << 16 | g << 8 | b;
    let s = _shadedCache.get(key);
    if (s === void 0) {
      s = `rgb(${r},${g},${b})`;
      if (_shadedCache.size > 65536) _shadedCache.clear();
      _shadedCache.set(key, s);
    }
    return s;
  }
  function tokens(themeMode) {
    const dark = themeMode === "dark";
    return {
      dark,
      surface: dark ? "#1a1a19" : "#fcfcfb",
      page: dark ? "#0d0d0d" : "#f9f9f7",
      textPrimary: dark ? "#ffffff" : "#0b0b0b",
      textSecondary: dark ? "#c3c2b7" : "#52514e",
      // 浅色下 #898781 对白底只有 3.6:1（AA 要求 4.5:1），压深一档；深色底上原值达标不动
      muted: dark ? "#898781" : "#71706a",
      grid: dark ? "#2c2c2a" : "#e1e0d9",
      gridMinor: dark ? "#222220" : "#f0efec",
      axis: dark ? "#383835" : "#c3c2b7",
      axisStrong: dark ? "#6b6a64" : "#8f8e88",
      // 与 css/style.css 的 --border（0.12）一致：绘图区边框紧挨面板边框，两者必须同深浅
      border: dark ? "rgba(255,255,255,0.12)" : "rgba(11,11,11,0.12)",
      series: dark ? SERIES_DARK : SERIES_LIGHT,
      tooltipBg: dark ? "rgba(38,38,36,0.96)" : "rgba(255,255,255,0.97)",
      // 图例底：此前硬编码在 scene.js（0.88 白 / 0.85 黑）—— 浅色下白底 88%
      // 盖在 #fcfcfb 的绘图区上几乎看不出有框（边框只有 12% 黑）。收进来统一管：
      // 浅色压低不透明度并加深、深色维持原来的黑，两边都比 tooltipBg 更透
      // （图例下面是曲线，透一点才不显得糊了一块）。
      legendBg: dark ? "rgba(30,30,28,0.92)" : "rgba(252,252,250,0.94)",
      crosshair: dark ? "rgba(255,255,255,0.28)" : "rgba(11,11,11,0.22)"
    };
  }
  function resolveTheme(pref) {
    return pref === "light" ? "light" : "dark";
  }

  // src/render/plot2d.js
  function makeArea(cssW, cssH, opts = {}) {
    const padL = opts.padL ?? 52, padR = opts.padR ?? 18, padT = opts.padT ?? 16, padB = opts.padB ?? 38;
    return { l: padL, t: padT, w: cssW - padL - padR, h: cssH - padT - padB, cssW, cssH };
  }
  function yLabelGutter(ctx, view2, area) {
    if (!ctx || typeof ctx.measureText !== "function") return 52;
    const yt2 = niceTicks(view2.yMin, view2.yMax, Math.max(3, Math.round(area.h / 70)));
    ctx.save();
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    let w = 0;
    const yMax = axisScale(yt2.ticks);
    for (const v of yt2.ticks) {
      const t = formatTick(v, yt2.step, yMax);
      const m = ctx.measureText(t);
      if (m && Number.isFinite(m.width)) w = Math.max(w, m.width);
    }
    ctx.restore();
    return Math.max(52, Math.ceil(w) + 12);
  }
  function equalizeAspect(view2, area) {
    const sx = area.w / (view2.xMax - view2.xMin);
    const sy = area.h / (view2.yMax - view2.yMin);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0) return { ...view2 };
    const cx = (view2.xMin + view2.xMax) / 2, cy = (view2.yMin + view2.yMax) / 2;
    const s = Math.min(sx, sy);
    const xSpan = area.w / s, ySpan = area.h / s;
    return { ...view2, xMin: cx - xSpan / 2, xMax: cx + xSpan / 2, yMin: cy - ySpan / 2, yMax: cy + ySpan / 2 };
  }
  function makeTransform(view2, area) {
    let kx = area.w / (view2.xMax - view2.xMin);
    let ky = area.h / (view2.yMax - view2.yMin);
    const degenerate = !Number.isFinite(kx) || !Number.isFinite(ky) || kx <= 0 || ky <= 0;
    if (degenerate) {
      kx = area.w / 2 || 1;
      ky = area.h / 2 || 1;
    }
    return {
      sx: (x) => area.l + (x - view2.xMin) * kx,
      sy: (y) => area.t + (view2.yMax - y) * ky,
      ix: (px) => view2.xMin + (px - area.l) / kx,
      iy: (py) => view2.yMax - (py - area.t) / ky,
      kx,
      ky,
      view: view2,
      area,
      degenerate
    };
  }
  function inArea(area, px, py, margin = 2) {
    return px >= area.l - margin && px <= area.l + area.w + margin && py >= area.t - margin && py <= area.t + area.h + margin;
  }
  function sampleCurve(fn, scopeBase, indepName, from, to, n, runtime2, out) {
    const pts = out && out.length === n * 2 ? out : new Float64Array(n * 2);
    const scope = { ...scopeBase };
    for (let i = 0; i < n; i++) {
      const t = from + (to - from) * (i / (n - 1));
      scope[indepName] = t;
      let y;
      try {
        y = fn(scope, runtime2);
      } catch {
        y = NaN;
      }
      if (typeof y !== "number") y = NaN;
      pts[i * 2] = t;
      pts[i * 2 + 1] = y;
    }
    return pts;
  }
  function samplePolar(fn, scopeBase, from, to, n, runtime2, out) {
    const pts = out && out.length === n * 2 ? out : new Float64Array(n * 2);
    const scope = { ...scopeBase };
    for (let i = 0; i < n; i++) {
      const th = from + (to - from) * (i / (n - 1));
      scope.t = th;
      let r;
      try {
        r = fn(scope, runtime2);
      } catch {
        r = NaN;
      }
      if (typeof r !== "number") r = NaN;
      pts[i * 2] = r * Math.cos(th);
      pts[i * 2 + 1] = r * Math.sin(th);
    }
    return pts;
  }
  function sampleParametric(fnX, fnY, scopeBase, from, to, n, runtime2, out) {
    const pts = out && out.length === n * 2 ? out : new Float64Array(n * 2);
    const scope = { ...scopeBase };
    for (let i = 0; i < n; i++) {
      const tt2 = from + (to - from) * (i / (n - 1));
      scope.t = tt2;
      let x, y;
      try {
        x = fnX(scope, runtime2);
      } catch {
        x = NaN;
      }
      try {
        y = fnY(scope, runtime2);
      } catch {
        y = NaN;
      }
      pts[i * 2] = typeof x === "number" ? x : NaN;
      pts[i * 2 + 1] = typeof y === "number" ? y : NaN;
    }
    return pts;
  }
  function drawGrid(ctx, tr, tok, opts = {}) {
    const { view: view2, area } = tr;
    const { showMinor = true, showLabels = true } = opts;
    const xt2 = niceTicks(view2.xMin, view2.xMax, Math.max(4, Math.round(area.w / 90)));
    const yt2 = niceTicks(view2.yMin, view2.yMax, Math.max(3, Math.round(area.h / 70)));
    let scale = 1, scaleY = 1;
    try {
      const m = ctx.getTransform ? ctx.getTransform() : null;
      if (m && Number.isFinite(m.a) && m.a > 0) scale = m.a;
      if (m && Number.isFinite(m.d) && m.d > 0) scaleY = m.d;
      else scaleY = scale;
    } catch {
    }
    ctx.save();
    if (showMinor) {
      ctx.strokeStyle = tok.gridMinor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const v of xt2.minor) {
        const px = alignPx(tr.sx(v), scale);
        if (px < area.l || px > area.l + area.w) continue;
        ctx.moveTo(px, area.t);
        ctx.lineTo(px, area.t + area.h);
      }
      for (const v of yt2.minor) {
        const py = alignPx(tr.sy(v), scaleY);
        if (py < area.t || py > area.t + area.h) continue;
        ctx.moveTo(area.l, py);
        ctx.lineTo(area.l + area.w, py);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = tok.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const v of xt2.ticks) {
      const px = alignPx(tr.sx(v), scale);
      if (px < area.l - 1 || px > area.l + area.w + 1) continue;
      ctx.moveTo(px, area.t);
      ctx.lineTo(px, area.t + area.h);
    }
    for (const v of yt2.ticks) {
      const py = alignPx(tr.sy(v), scaleY);
      if (py < area.t - 1 || py > area.t + area.h + 1) continue;
      ctx.moveTo(area.l, py);
      ctx.lineTo(area.l + area.w, py);
    }
    ctx.stroke();
    ctx.strokeStyle = tok.axisStrong;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (view2.yMin < 0 && view2.yMax > 0) {
      const py = alignPx(tr.sy(0), scaleY);
      ctx.moveTo(area.l, py);
      ctx.lineTo(area.l + area.w, py);
    }
    if (view2.xMin < 0 && view2.xMax > 0) {
      const px = alignPx(tr.sx(0), scale);
      ctx.moveTo(px, area.t);
      ctx.lineTo(px, area.t + area.h);
    }
    ctx.stroke();
    ctx.strokeStyle = tok.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(
      alignPx(area.l, scale),
      alignPx(area.t, scaleY),
      alignPx(area.l + area.w, scale) - alignPx(area.l, scale),
      alignPx(area.t + area.h, scaleY) - alignPx(area.t, scaleY)
    );
    if (showLabels) {
      const xHasZero = view2.xMin < 0 && view2.xMax > 0;
      const yHasZero = view2.yMin < 0 && view2.yMax > 0;
      ctx.fillStyle = tok.muted;
      ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      let lastRight = -Infinity;
      const xMax = axisScale(xt2.ticks), yMax = axisScale(yt2.ticks);
      for (const v of xt2.ticks) {
        if (Math.abs(v) < xt2.step * 1e-9 && xHasZero) continue;
        const px = tr.sx(v);
        if (px < area.l + 6 || px > area.l + area.w - 6) continue;
        const txt = formatTick(v, xt2.step, xMax);
        const m = ctx.measureText ? ctx.measureText(txt) : null;
        const half = m && Number.isFinite(m.width) ? m.width / 2 : txt.length * 3;
        if (px - half < lastRight + 4) continue;
        lastRight = px + half;
        ctx.fillText(txt, px, area.t + area.h + 6);
      }
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (const v of yt2.ticks) {
        if (Math.abs(v) < yt2.step * 1e-9 && yHasZero) continue;
        const py = tr.sy(v);
        if (py < area.t + 6 || py > area.t + area.h - 6) continue;
        ctx.fillText(formatTick(v, yt2.step, yMax), area.l - 8, py);
      }
      if (xHasZero && yHasZero) {
        ctx.textAlign = "right";
        ctx.textBaseline = "top";
        ctx.fillText("0", tr.sx(0) - 4, tr.sy(0) + 4);
      } else if (xHasZero) {
        const px = tr.sx(0);
        if (px >= area.l + 6 && px <= area.l + area.w - 6) {
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText("0", px, area.t + area.h + 6);
        }
      } else if (yHasZero) {
        const py = tr.sy(0);
        if (py >= area.t + 6 && py <= area.t + area.h - 6) {
          ctx.textAlign = "right";
          ctx.textBaseline = "middle";
          ctx.fillText("0", area.l - 8, py);
        }
      }
    }
    ctx.restore();
  }
  function drawPoints(ctx, pts, tr, color, width, dash = null) {
    const { area } = tr;
    const n = pts.length / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.l, area.t, area.w, area.h);
    ctx.clip();
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (dash) ctx.setLineDash(dash);
    let started = false;
    let prevPx = 0, prevPy = 0;
    let prevX = 0, prevY = 0, prevPrevY = 0, havePrevPrev = false;
    for (let i = 0; i < n; i++) {
      const x = pts[i * 2], y = pts[i * 2 + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        started = false;
        havePrevPrev = false;
        continue;
      }
      const px = tr.sx(x), py = tr.sy(y);
      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        started = false;
        havePrevPrev = false;
        continue;
      }
      const top = area.t, bot = area.t + area.h;
      if (started) {
        const bothAbove = py < top - area.h && prevPy < top - area.h;
        const bothBelow = py > bot + area.h && prevPy > bot + area.h;
        if (bothAbove || bothBelow) {
          prevPx = px;
          prevPy = py;
          prevX = x;
          prevPrevY = prevY;
          prevY = y;
          havePrevPrev = true;
          continue;
        }
        const hPole = Math.abs(px - prevPx) > area.w && prevX * x < 0;
        if (!hPole && Math.abs(py - prevPy) > area.h) {
          const jump = y - prevY;
          const isPoleJump = !havePrevPrev || jump * (prevY - prevPrevY) <= 0;
          if (!isPoleJump) {
            ctx.moveTo(prevPx, prevPy);
            ctx.lineTo(px, py);
            ctx.stroke();
            ctx.beginPath();
          }
          started = false;
        } else if (hPole) {
          started = false;
        }
      }
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else ctx.lineTo(px, py);
      prevPx = px;
      prevPy = py;
      prevX = x;
      prevPrevY = prevY;
      prevY = y;
      havePrevPrev = true;
    }
    ctx.stroke();
    ctx.restore();
  }
  function drawTrailCurve(ctx, curve, tr, width) {
    drawPoints(ctx, curve.pts, tr, curve.color, width, curve.dash || null);
  }
  function drawPolarGuides(ctx, tr, tok, showLabels, avoidRect = null) {
    const { view: view2, area } = tr;
    const cx = tr.sx(0), cy = tr.sy(0);
    const rMax = Math.max(view2.xMax, view2.yMax, -view2.xMin, -view2.yMin);
    const t = niceTicks(0, rMax, 6);
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.l, area.t, area.w, area.h);
    ctx.clip();
    ctx.strokeStyle = tok.gridMinor;
    ctx.lineWidth = 1;
    for (const r of t.ticks) {
      if (r <= 0) continue;
      ctx.beginPath();
      if (typeof ctx.ellipse === "function") ctx.ellipse(cx, cy, r * tr.kx, r * tr.ky, 0, 0, Math.PI * 2);
      else ctx.arc(cx, cy, r * tr.kx, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = tok.grid;
    const rRay = Math.max(
      Math.hypot(view2.xMin, view2.yMin),
      Math.hypot(view2.xMin, view2.yMax),
      Math.hypot(view2.xMax, view2.yMin),
      Math.hypot(view2.xMax, view2.yMax)
    );
    for (let k = 0; k < 12; k++) {
      const a = k * Math.PI / 6;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tr.sx(Math.cos(a) * rRay), tr.sy(Math.sin(a) * rRay));
      ctx.stroke();
    }
    if (showLabels) drawPolarLabels(ctx, tr, tok, avoidRect);
    ctx.restore();
  }
  function drawPolarLabels(ctx, tr, tok, avoidRect = null, opts = {}) {
    const { view: view2, area } = tr;
    const cx = tr.sx(0), cy = tr.sy(0);
    const rMax = Math.max(view2.xMax, view2.yMax, -view2.xMin, -view2.yMin);
    const t = niceTicks(0, rMax, 6);
    const rTickMax = axisScale(t.ticks);
    const halo = opts.halo !== false;
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.l, area.t, area.w, area.h);
    ctx.clip();
    ctx.fillStyle = tok.muted;
    if (halo) {
      ctx.strokeStyle = tok.surface || "#fcfcfb";
      ctx.lineWidth = 3;
    }
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const ang = Math.PI / 4;
    const dx = Math.cos(ang), dy = -Math.sin(ang);
    for (const r of t.ticks) {
      if (r <= 0) continue;
      const px = cx + dx * r * tr.kx, py = cy + dy * r * tr.ky;
      if (px < area.l + 4 || px > area.l + area.w - 26 || py < area.t + 4 || py > area.t + area.h - 4) continue;
      if (avoidRect) {
        const bx = px + 3, by = py - 9, bw = 40, bh = 12, m = 4;
        const hit = bx < avoidRect.x + avoidRect.w + m && bx + bw > avoidRect.x - m && by < avoidRect.y + avoidRect.h + m && by + bh > avoidRect.y - m;
        if (hit) continue;
      }
      const txt = formatTick(r, t.step, rTickMax);
      if (halo && ctx.strokeText) ctx.strokeText(txt, px + 3, py - 3);
      ctx.fillText(txt, px + 3, py - 3);
    }
    ctx.restore();
  }

  // src/render/plot3d.js
  var LIGHT = normalize([0.35, -0.5, 0.85]);
  var _zsCache = null;
  var _zRangeCache = null;
  var _nodesBuf = null;
  var _quadPool = [];
  var _quads = [];
  function normalize(v) {
    const l = Math.hypot(...v);
    return v.map((x) => x / l);
  }
  var POLE_K2 = 8;
  function robustZRange(zs, stride) {
    const idxs = [];
    const vals = [];
    for (let k = 0; k < zs.length; k++) if (Number.isFinite(zs[k])) {
      idxs.push(k);
      vals.push(zs[k]);
    }
    if (!idxs.length) return null;
    const k01 = clamp(Math.round(0.01 * (vals.length - 1)), 0, vals.length - 1);
    const k99 = clamp(Math.round(0.99 * (vals.length - 1)), 0, vals.length - 1);
    const q99 = selectKth(vals, k99);
    const q01 = selectKth(vals, k01);
    let lo = q01, hi = q99;
    const at2 = (i, j2) => i < 0 || j2 < 0 || i >= stride || j2 >= stride ? void 0 : zs[j2 * stride + i];
    for (const k of idxs) {
      const v = zs[k];
      if (v >= q01 && v <= q99) continue;
      const i = k % stride, j2 = (k - i) / stride;
      const nb = [at2(i - 1, j2), at2(i + 1, j2), at2(i, j2 - 1), at2(i, j2 + 1)];
      if (nb.some((n) => n !== void 0 && !Number.isFinite(n))) continue;
      const fin = nb.filter((n) => Number.isFinite(n));
      const xl = nb[0], xr = nb[1], yd = nb[2], yu = nb[3];
      if (Number.isFinite(xl) && Number.isFinite(xr) && xl * xr < 0) continue;
      if (Number.isFinite(yd) && Number.isFinite(yu) && yd * yu < 0) continue;
      const edge = xl === void 0 || xr === void 0 || yd === void 0 || yu === void 0;
      if (edge && fin.length >= 2) {
        let mx = 0;
        for (const n of fin) mx = Math.max(mx, Math.abs(n));
        if (mx > 0 && Math.abs(v) > POLE_K2 * mx && fin.every((n) => n * v > 0)) continue;
      }
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return [lo, hi];
  }
  function render3d(ctx, w, h2, state, values, tok, plotsEval, opts = {}) {
    const v3 = state.view3d;
    const res = clamp(Math.round(v3.res), 8, 90);
    const { xMin, xMax, yMin, yMax } = v3;
    const stride = res + 1;
    const p0 = plotsEval[0];
    const zsCache = _zsCache;
    let zs = null;
    let anyFinite = false;
    if (!p0) {
    } else if (zsCache && zsCache.fn === p0.fn && zsCache.values === values && zsCache.res === res && zsCache.xMin === xMin && zsCache.xMax === xMax && zsCache.yMin === yMin && zsCache.yMax === yMax) {
      zs = zsCache.zs;
      anyFinite = zsCache.anyFinite;
    } else {
      zs = new Float64Array(stride * stride);
      const scope = { ...values };
      anyFinite = false;
      for (let j2 = 0; j2 < stride; j2++) {
        const y = yMin + (yMax - yMin) * (j2 / res);
        for (let i = 0; i < stride; i++) {
          const x = xMin + (xMax - xMin) * (i / res);
          scope.x = x;
          scope.y = y;
          let z = NaN;
          try {
            z = p0.fn(scope, p0.runtime);
            if (typeof z !== "number") z = NaN;
          } catch {
            z = NaN;
          }
          zs[j2 * stride + i] = z;
          if (Number.isFinite(z)) anyFinite = true;
        }
      }
      _zsCache = { fn: p0.fn, values, res, xMin, xMax, yMin, yMax, zs, anyFinite };
    }
    ctx.save();
    if (!opts.transparent) {
      ctx.fillStyle = tok.surface;
      ctx.fillRect(0, 0, w, h2);
    }
    if (!anyFinite) {
      if (!opts.transparent) {
        ctx.fillStyle = tok.textSecondary;
        ctx.font = "13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("当前区域内没有有效数值", w / 2, h2 / 2);
      }
      ctx.restore();
      return { empty: true };
    }
    let zLo, zHi;
    if (v3.zMin != null && v3.zMax != null && v3.zMax > v3.zMin) {
      zLo = v3.zMin;
      zHi = v3.zMax;
    } else {
      const zc = _zRangeCache;
      if (zc && zc.zs === zs && zc.zMin === v3.zMin && zc.zMax === v3.zMax) {
        zLo = zc.zLo;
        zHi = zc.zHi;
      } else {
        const rr = robustZRange(zs, stride);
        const dLo = rr ? rr[0] : 0, dHi = rr ? rr[1] : 1;
        zLo = v3.zMin != null && v3.zMin < dHi ? v3.zMin : dLo;
        zHi = v3.zMax != null && v3.zMax > zLo ? v3.zMax : dHi;
        _zRangeCache = { zs, zMin: v3.zMin, zMax: v3.zMax, zLo, zHi };
      }
    }
    let halfSpan = Math.abs(zLo / 2 - zHi / 2);
    if (v3.zMin == null && Math.abs(zLo) <= 2e-6 * halfSpan) zLo = 0;
    if (!(halfSpan > 5e-13)) {
      const c = zLo / 2 + zHi / 2;
      zLo = c - 1;
      zHi = c + 1;
      halfSpan = Math.abs(zLo / 2 - zHi / 2);
    }
    const cx = (xMin + xMax) / 2, cy = (yMin + yMax) / 2, cz = zLo / 2 + zHi / 2;
    const hx = Math.max(1e-9, (xMax - xMin) / 2), hy = Math.max(1e-9, (yMax - yMin) / 2), hz = Math.max(1e-9, halfSpan) / (v3.zRatio || 1);
    const clipZ = v3.zMin != null || v3.zMax != null ? v3.zRatio || 1 : null;
    const cy1 = Math.cos(v3.yaw), sy1 = Math.sin(v3.yaw);
    const cp = Math.cos(v3.pitch), sp = Math.sin(v3.pitch);
    function rot(x, y, z) {
      const x1 = x * cy1 - y * sy1;
      const y1 = x * sy1 + y * cy1;
      const y2 = y1 * cp + z * sp;
      const z2 = -y1 * sp + z * cp;
      return [x1, y2, z2];
    }
    const dist = 4.2;
    const REF_YAW = 0.7, REF_PITCH = 0.5;
    const refZ = Math.abs(v3.zRatio || 1) || 1;
    const fitBase = (() => {
      const ry = Math.cos(REF_YAW), rs = Math.sin(REF_YAW);
      const rp = Math.cos(REF_PITCH), rq = Math.sin(REF_PITCH);
      let maxU = 0, maxV = 0;
      for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-refZ, refZ]) {
        const x1 = a * ry - b * rs, y1 = a * rs + b * ry;
        const y2 = y1 * rp + c * rq, z2 = -y1 * rq + c * rp;
        const den = Math.max(1, dist - z2);
        maxU = Math.max(maxU, Math.abs(x1 / den));
        maxV = Math.max(maxV, Math.abs(y2 / den));
      }
      return Math.min(w * 0.86 / 2 / (maxU || 1), h2 * 0.86 / 2 / (maxV || 1));
    })();
    const base = fitBase * (v3.zoom || 1);
    const proj = (p) => {
      const s = base / Math.max(1, dist - p[2]);
      return [w / 2 + p[0] * s, h2 / 2 - p[1] * s, p[2], s];
    };
    const need = stride * stride * 3;
    if (!_nodesBuf || _nodesBuf.length !== need) _nodesBuf = new Float64Array(need);
    const nodes = _nodesBuf;
    for (let j2 = 0; j2 < stride; j2++) {
      const y = (yMin + (yMax - yMin) * (j2 / res) - cy) / hy;
      for (let i = 0; i < stride; i++) {
        const x = (xMin + (xMax - xMin) * (i / res) - cx) / hx;
        const z = (zs[j2 * stride + i] - cz) / hz;
        const idx = (j2 * stride + i) * 3;
        if (!Number.isFinite(z)) {
          nodes[idx] = NaN;
          nodes[idx + 1] = NaN;
          nodes[idx + 2] = NaN;
          continue;
        }
        const X2 = clamp(x, -4, 4), Y = clamp(y, -4, 4);
        const Z2 = clipZ == null ? clamp(z, -1e3, 1e3) : clamp(z, -clipZ, clipZ);
        const x1 = X2 * cy1 - Y * sy1;
        const y1 = X2 * sy1 + Y * cy1;
        nodes[idx] = x1;
        nodes[idx + 1] = y1 * cp + Z2 * sp;
        nodes[idx + 2] = -y1 * sp + Z2 * cp;
      }
    }
    const quads = _quads;
    let qn = 0;
    for (let j2 = 0; j2 < res; j2++) {
      for (let i = 0; i < res; i++) {
        const a = (j2 * stride + i) * 3, b = a + 3, c = a + 3 + stride * 3, d = a + stride * 3;
        if (Number.isNaN(nodes[a]) || Number.isNaN(nodes[b]) || Number.isNaN(nodes[c]) || Number.isNaN(nodes[d])) continue;
        const depth = (nodes[a + 2] + nodes[b + 2] + nodes[c + 2] + nodes[d + 2]) / 4;
        const zi = (zs[j2 * stride + i] + zs[j2 * stride + i + 1] + zs[(j2 + 1) * stride + i] + zs[(j2 + 1) * stride + i + 1]) / 4;
        const norm = clamp((zi / 2 - zLo / 2) / halfSpan, 0, 1);
        const e1x = nodes[b] - nodes[a], e1y = nodes[b + 1] - nodes[a + 1], e1z = nodes[b + 2] - nodes[a + 2];
        const e2x = nodes[d] - nodes[a], e2y = nodes[d + 1] - nodes[a + 1], e2z = nodes[d + 2] - nodes[a + 2];
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        const dot = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / nl;
        let quad;
        if (qn < _quadPool.length) quad = _quadPool[qn];
        else {
          quad = { a: 0, b: 0, c: 0, d: 0, depth: 0, norm: 0, lit: 1 };
          _quadPool.push(quad);
        }
        quad.a = a;
        quad.b = b;
        quad.c = c;
        quad.d = d;
        quad.depth = depth;
        quad.norm = norm;
        quad.lit = clamp(0.55 + 0.45 * dot, 0.25, 1.15);
        quads[qn++] = quad;
      }
    }
    quads.length = qn;
    quads.sort((p, q2) => p.depth - q2.depth);
    const solid = plotsEval[0]?.color || tok.series[0];
    const solidRgb = colorRgb(solid);
    ctx.save();
    ctx.lineJoin = "round";
    for (const quad of quads) {
      const qa = quad.a, qb = quad.b, qc = quad.c, qd = quad.d;
      const sa = base / Math.max(1, dist - nodes[qa + 2]);
      const sb = base / Math.max(1, dist - nodes[qb + 2]);
      const sc = base / Math.max(1, dist - nodes[qc + 2]);
      const sd = base / Math.max(1, dist - nodes[qd + 2]);
      ctx.beginPath();
      ctx.moveTo(w / 2 + nodes[qa] * sa, h2 / 2 - nodes[qa + 1] * sa);
      ctx.lineTo(w / 2 + nodes[qb] * sb, h2 / 2 - nodes[qb + 1] * sb);
      ctx.lineTo(w / 2 + nodes[qc] * sc, h2 / 2 - nodes[qc + 1] * sc);
      ctx.lineTo(w / 2 + nodes[qd] * sd, h2 / 2 - nodes[qd + 1] * sd);
      ctx.closePath();
      let col;
      if (v3.colorZ) {
        col = v3.shade ? rampColorShaded(quad.norm, tok.dark, quad.lit) : rampColorShaded(quad.norm, tok.dark, 1);
      } else {
        const m = v3.shade ? quad.lit : 1;
        col = rgbStr(solidRgb[0] * m, solidRgb[1] * m, solidRgb[2] * m);
      }
      ctx.fillStyle = col;
      ctx.fill();
      if (v3.wire) {
        ctx.strokeStyle = tok.dark ? "rgba(26,26,25,0.4)" : "rgba(252,252,251,0.55)";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.restore();
    drawAxes3d();
    function drawAxes3d() {
      const corners = [];
      for (const xv of [xMin, xMax]) for (const yv of [yMin, yMax]) for (const zv of [zLo, zHi]) {
        const nx = (xv - cx) / hx, ny = (yv - cy) / hy, nz = (zv - cz) / hz;
        const r = rot(nx, ny, nz);
        corners.push({ r, xv, yv, zv });
      }
      let far = corners[0];
      for (const c of corners) if (c.r[2] < far.r[2]) far = c;
      const ox = far.xv === xMin ? xMax : xMin;
      const oy = far.yv === yMin ? yMax : yMin;
      const oz = far.zv === zLo ? zHi : zLo;
      const lines = [
        [{ x: far.xv, y: far.yv, z: far.zv }, { x: ox, y: far.yv, z: far.zv }, "x"],
        [{ x: far.xv, y: far.yv, z: far.zv }, { x: far.xv, y: oy, z: far.zv }, "y"],
        [{ x: far.xv, y: far.yv, z: far.zv }, { x: far.xv, y: far.yv, z: oz }, "z"]
      ];
      ctx.save();
      ctx.strokeStyle = tok.axisStrong;
      ctx.fillStyle = tok.textSecondary;
      ctx.lineWidth = 1.4;
      const geo = lines.map(([a, b, axis]) => {
        const pa = projPoint(a), pb = projPoint(b);
        const dx = pb[0] - pa[0], dy = pb[1] - pa[1];
        const dl = Math.hypot(dx, dy) || 1;
        return { axis, a, b, pa, pb, ux: dx / dl, uy: dy / dl };
      });
      ctx.font = "11px system-ui, sans-serif";
      const labelW = (v) => {
        const s = fmtNum(v, 3);
        const m = typeof ctx.measureText === "function" ? ctx.measureText(s) : null;
        return m && m.width || s.length * 6.5;
      };
      const R2 = Math.max(12, ...lines.map(([, , axis]) => {
        const g = geo.find((q2) => q2.axis === axis);
        return labelW(g.a[axis]) / 2 + 6;
      }));
      const GAP = Math.max(24, ...lines.map(([, , axis]) => {
        const g = geo.find((q2) => q2.axis === axis);
        return (labelW(g.a[axis]) + labelW(g.b[axis])) / 2 + 10;
      }));
      const distToSeg = (p, s, e) => {
        const vx = e[0] - s[0], vy = e[1] - s[1];
        const wx = p[0] - s[0], wy = p[1] - s[1];
        const L2 = vx * vx + vy * vy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
        return Math.hypot(p[0] - (s[0] + vx * t), p[1] - (s[1] + vy * t));
      };
      for (const g of geo) {
        const nx = -g.uy, ny = g.ux;
        let best = null;
        for (const s of [1, -1]) {
          const c = [g.pa[0] - g.ux * R2 + nx * s * R2, g.pa[1] - g.uy * R2 + ny * s * R2];
          let m = Infinity;
          for (const o of geo) {
            if (o === g) continue;
            m = Math.min(m, distToSeg(c, o.pa, o.pb));
          }
          if (!best || m > best.m) best = { m, c };
        }
        g.start = best.c;
      }
      const LINE_CLEAR = 7;
      const closestOn = (p, s, e) => {
        const vx = e[0] - s[0], vy = e[1] - s[1];
        const wx = p[0] - s[0], wy = p[1] - s[1];
        const L2 = vx * vx + vy * vy;
        const t = L2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / L2)) : 0;
        return [s[0] + vx * t, s[1] + vy * t];
      };
      for (let it2 = 0; it2 < 24; it2++) {
        let moved = false;
        for (let i = 0; i < geo.length; i++) {
          for (let j2 = i + 1; j2 < geo.length; j2++) {
            const A = geo[i].start, B = geo[j2].start;
            let dx = B[0] - A[0], dy = B[1] - A[1];
            let d = Math.hypot(dx, dy);
            if (d >= GAP) continue;
            if (d < 1e-6) {
              dx = 1;
              dy = 0;
              d = 1;
            }
            const push = (GAP - d) / 2 + 0.5;
            const ux = dx / d, uy = dy / d;
            A[0] -= ux * push;
            A[1] -= uy * push;
            B[0] += ux * push;
            B[1] += uy * push;
            moved = true;
          }
        }
        for (let i = 0; i < geo.length; i++) {
          const P = geo[i].start;
          for (const o of geo) {
            if (o === geo[i]) continue;
            const q2 = closestOn(P, o.pa, o.pb);
            let dx = P[0] - q2[0], dy = P[1] - q2[1];
            let d = Math.hypot(dx, dy);
            if (d >= LINE_CLEAR) continue;
            if (d < 1e-6) {
              dx = 0;
              dy = -1;
              d = 1;
            }
            const push = LINE_CLEAR - d + 0.5;
            P[0] += dx / d * push;
            P[1] += dy / d * push;
            moved = true;
          }
        }
        if (!moved) break;
      }
      for (const g of geo) {
        ctx.beginPath();
        ctx.moveTo(g.pa[0], g.pa[1]);
        ctx.lineTo(g.pb[0], g.pb[1]);
        ctx.stroke();
      }
      for (let i = 0; i < geo.length; i++) {
        const g = geo[i];
        const pa = g.pa, pb = g.pb;
        const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
        ctx.font = "12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = tok.textSecondary;
        const off = g.axis === "x" ? [0, 10] : g.axis === "y" ? [0, 10] : [12, 0];
        ctx.fillText(g.axis, mid[0] + off[0], mid[1] + off[1]);
        const nx = -g.uy, ny = g.ux;
        ctx.font = "11px system-ui, sans-serif";
        ctx.fillStyle = tok.muted;
        const sTxt = fmtNum(g.a[g.axis], 3);
        const eTxt = fmtNum(g.b[g.axis], 3);
        const sPos = g.start;
        const eM = typeof ctx.measureText === "function" ? ctx.measureText(eTxt) : null;
        const eOut = (eM && eM.width || eTxt.length * 6.5) / 2 + 6;
        const ePos = [pb[0] + g.ux * eOut + nx * 9, pb[1] + g.uy * eOut + ny * 9];
        const halo = opts.transparent || typeof ctx.strokeText !== "function" ? null : tok.surface;
        if (halo) {
          ctx.lineJoin = "round";
          ctx.lineWidth = 3;
          ctx.strokeStyle = halo;
          ctx.strokeText(sTxt, sPos[0], sPos[1]);
          ctx.strokeText(eTxt, ePos[0], ePos[1]);
        }
        ctx.fillText(sTxt, sPos[0], sPos[1]);
        ctx.fillText(eTxt, ePos[0], ePos[1]);
      }
      ctx.restore();
    }
    function projPoint(pw) {
      const nx = (pw.x - cx) / hx, ny = (pw.y - cy) / hy, nz = (pw.z - cz) / hz;
      const r = rot(nx, ny, nz);
      return proj(r);
    }
    ctx.restore();
    return { empty: false, zLo, zHi };
  }

  // src/render/scene.js
  function paramLabel(plot) {
    const [ex, ey] = paramExprs(plot);
    return `${shortLabel(ex)}, ${shortLabel(ey)}`;
  }
  function singleLabel(plot) {
    return shortLabel(mergeLines(plot?.text));
  }
  function renderScene(ctx, cssW, cssH, state, values, compiled, tok, opts = {}) {
    if (state.kind === "surface") {
      const slot = /* @__PURE__ */ new Map();
      compiled.forEach((c, i) => slot.set(c.plot, i));
      const plotsEval = compiled.filter((c) => c.ok && c.plot.visible).map((c) => ({
        fn: c.results[0].fn,
        color: tok.series[(c.plot.colorIdx ?? slot.get(c.plot) ?? 0) % tok.series.length],
        runtime: runtime()
      }));
      if (!plotsEval.length) {
        if (!opts.transparent) {
          ctx.fillStyle = tok.surface;
          ctx.fillRect(0, 0, cssW, cssH);
        }
        return { kind: "surface", empty: true };
      }
      const r = render3d(ctx, cssW, cssH, state, values, tok, plotsEval, opts);
      return { kind: "surface", ...r, barren: !!r.empty };
    }
    ctx.fillStyle = opts.transparent ? "rgba(0,0,0,0)" : tok.surface;
    if (!opts.transparent) ctx.fillRect(0, 0, cssW, cssH);
    const baseArea = makeArea(cssW, cssH);
    const viewFor = (a) => opts.view && opts.view.xMax > opts.view.xMin ? opts.view : state.style.equalAspect ? equalizeAspect(state.view2d, a) : state.view2d;
    let gutter = yLabelGutter(ctx, viewFor(baseArea), baseArea);
    let area = makeArea(cssW, cssH, { padL: Math.min(cssW * 0.45, Math.max(baseArea.l, gutter)) });
    if (state.style.equalAspect && !(opts.view && opts.view.xMax > opts.view.xMin)) {
      gutter = Math.max(gutter, yLabelGutter(ctx, viewFor(area), baseArea));
      area = makeArea(cssW, cssH, { padL: Math.min(cssW * 0.45, Math.max(baseArea.l, gutter)) });
    }
    if (area.w < 40 || area.h < 40) return { kind: state.kind, degenerate: true };
    const view2 = viewFor(area);
    const tr = makeTransform(view2, area);
    let legend = null;
    let legendLabels = null;
    let legendBox = null;
    if (state.style.legend && compiled.filter((c) => c.ok && c.plot.visible).length >= 2) {
      legendLabels = compiled.filter((c) => c.ok && c.plot.visible).map((c) => state.kind === "parametric" ? paramLabel(c.plot) : singleLabel(c.plot));
      legendBox = legendSize(ctx, area, tok, legendLabels);
      legend = legendRect(ctx, area, tok, legendLabels, "tr", legendBox);
    }
    if (state.style.grid) {
      if (state.kind === "polar") {
        drawPolarGuides(ctx, tr, tok, false, legend);
        drawGrid(ctx, tr, tok, { showMinor: state.style.minor, showLabels: false });
      } else {
        drawGrid(ctx, tr, tok, { showMinor: state.style.minor, showLabels: state.style.labels });
      }
    }
    const rt = runtime();
    const curves = [];
    const nColors = tok.series.length;
    const slots = compiled.map((c, i) => (c.plot.colorIdx ?? i) % nColors);
    const dashes = dashPlan(slots);
    let si = 0;
    let finiteTotal = 0;
    let sampledTotal = 0;
    const sampleScale = opts.sampleScale || 1;
    const n = Math.round(Math.min(2400, Math.max(700, area.w * 1.4)) * sampleScale);
    const xSample = state.kind === "cartesian" ? {
      min: state.view2d.xMin,
      max: state.view2d.xMax,
      step: (state.view2d.xMax - state.view2d.xMin) / Math.max(1, n - 1)
    } : null;
    for (const c of compiled) {
      const color = tok.series[slots[si]];
      const dash = dashes[si];
      si++;
      if (!c.ok || !c.plot.visible) continue;
      const bufKey = opts.bufKey || "screen";
      const bufs = c._bufs || (c._bufs = /* @__PURE__ */ new Map());
      let buf = bufs.get(bufKey);
      if (!buf || buf.length !== n * 2) {
        buf = new Float64Array(n * 2);
        bufs.set(bufKey, buf);
      }
      c._buf = buf;
      let pts;
      if (state.kind === "cartesian") {
        pts = sampleCurve(c.results[0].fn, values, "x", state.view2d.xMin, state.view2d.xMax, n, rt, c._buf);
      } else if (state.kind === "polar") {
        pts = samplePolar(c.results[0].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, c._buf);
      } else {
        pts = sampleParametric(c.results[0].fn, c.results[1].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, c._buf);
      }
      let finCount = 0, finX = 0, finY = 0;
      for (let k = 0; k < pts.length; k += 2) {
        sampledTotal++;
        if (Number.isFinite(pts[k]) && Number.isFinite(pts[k + 1])) {
          finiteTotal++;
          finCount++;
          finX = pts[k];
          finY = pts[k + 1];
        }
      }
      drawPoints(ctx, pts, tr, color, state.style.lineWidth, dash);
      if (finCount === 1) {
        const px = tr.sx(finX), py = tr.sy(finY);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          ctx.save();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(2, state.style.lineWidth), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      const label = state.kind === "parametric" ? paramLabel(c.plot) : singleLabel(c.plot);
      curves.push({ plot: c.plot, pts, color, label, dash });
    }
    if (legend && curves.length) {
      const { w, h: h2 } = legendBox;
      const corner = pickLegendCorner(curves, tr, area, w, h2);
      legend = legendRect(ctx, area, tok, legendLabels, corner, legendBox);
    }
    if (state.style.grid && state.kind === "polar" && state.style.labels) {
      drawPolarLabels(ctx, tr, tok, legend, { halo: !opts.transparent });
    }
    if (state.style.legend && curves.length >= 2) {
      drawLegend(ctx, area, tok, curves, opts, legend);
    }
    if (sampledTotal > 0 && finiteTotal === 0 && !opts.transparent) {
      ctx.save();
      ctx.fillStyle = tok.textSecondary;
      ctx.font = '13px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("公式在该区域没有可画的点（值为 NaN 或无穷大）", cssW / 2, hTextY(area));
      ctx.restore();
    }
    const tSample = state.kind === "polar" ? { min: state.view2d.tMin, max: state.view2d.tMax } : null;
    return { kind: state.kind, tr, area, curves, view: view2, xSample, tSample, barren: sampledTotal > 0 && finiteTotal === 0 };
  }
  function hTextY(area) {
    return area.t + area.h / 2;
  }
  function clipLegend(ctx, text, maxW) {
    if (maxW <= 10) return "…";
    if (ctx.measureText(text).width <= maxW) return text;
    let lo = 0, hi = text.length;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (ctx.measureText(text.slice(0, mid) + "…").width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? text.slice(0, lo) + "…" : "…";
  }
  function legendSize(ctx, area, tok, labels) {
    ctx.save();
    ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
    const w = Math.min(area.w * 0.55, Math.max(...labels.map((r) => ctx.measureText(r).width)) + 42);
    const h2 = labels.length * 20 + 12;
    ctx.restore();
    return { w, h: h2 };
  }
  function legendRect(ctx, area, tok, labels, corner = "tr", size = null) {
    const { w, h: h2 } = size || legendSize(ctx, area, tok, labels);
    const x = corner.endsWith("l") ? area.l + 10 : area.l + area.w - w - 10;
    const y = corner.startsWith("b") ? area.t + area.h - h2 - 10 : area.t + 10;
    return { x, y, w, h: h2 };
  }
  function pickLegendCorner(curves, tr, area, w, h2) {
    const cands = [
      { corner: "tr", x: area.l + area.w - w - 10, y: area.t + 10 },
      { corner: "tl", x: area.l + 10, y: area.t + 10 },
      { corner: "br", x: area.l + area.w - w - 10, y: area.t + area.h - h2 - 10 },
      { corner: "bl", x: area.l + 10, y: area.t + area.h - h2 - 10 }
    ];
    const counts = [0, 0, 0, 0];
    for (const cv of curves) {
      const p = cv.pts;
      for (let i = 0; i < p.length; i += 2) {
        const px = tr.sx(p[i]), py = tr.sy(p[i + 1]);
        for (let k = 0; k < 4; k++) {
          const c = cands[k];
          if (px >= c.x && px <= c.x + w && py >= c.y && py <= c.y + h2) counts[k]++;
        }
      }
    }
    let best = 0;
    for (let k = 1; k < 4; k++) if (counts[k] < counts[best]) best = k;
    return cands[best].corner;
  }
  function drawLegend(ctx, area, tok, curves, opts = {}, rect = null) {
    ctx.save();
    ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
    const rows = curves.map((c) => c.label);
    const { x, y, w, h: h2 } = rect || legendRect(ctx, area, tok, rows);
    const maxW = w - 42;
    if (!opts.transparent) {
      ctx.fillStyle = tok.legendBg;
      ctx.strokeStyle = tok.border;
      roundRect(ctx, x, y, w, h2, 6);
      ctx.fill();
      ctx.stroke();
    }
    rows.forEach((label, i) => {
      const cy = y + 16 + i * 20;
      ctx.strokeStyle = curves[i].color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash(curves[i].dash || []);
      ctx.beginPath();
      ctx.moveTo(x + 10, cy);
      ctx.lineTo(x + 26, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = tok.textSecondary;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(clipLegend(ctx, label, maxW), x + 32, cy);
    });
    ctx.restore();
  }
  function roundRect(ctx, x, y, w, h2, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h2, r);
    ctx.arcTo(x + w, y + h2, x, y + h2, r);
    ctx.arcTo(x, y + h2, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function hoverQuery(frame, cssX, cssY) {
    if (!frame || frame.kind === "surface" || !frame.tr) return null;
    const { tr, curves, kind } = frame;
    if (!inArea(tr.area, cssX, cssY, 4)) return null;
    if (kind === "cartesian") {
      const x = tr.ix(cssX);
      const hits2 = [];
      const maxDx = frame.xSample ? Math.abs(frame.xSample.step) * 4 + 1e-9 : Infinity;
      for (const c of curves) {
        const n = c.pts.length / 2;
        if (!n) continue;
        let lo = 0, hi = n - 1;
        while (lo < hi) {
          const mid = lo + hi >> 1;
          if (c.pts[mid * 2] < x) lo = mid + 1;
          else hi = mid;
        }
        let bestI = -1, bestD = Infinity;
        for (let k = Math.max(0, lo - 4); k <= Math.min(n - 1, lo + 4); k++) {
          const px = c.pts[k * 2], py = c.pts[k * 2 + 1];
          if (!Number.isFinite(py) || !Number.isFinite(px)) continue;
          const d = Math.abs(px - x);
          if (d < bestD) {
            bestD = d;
            bestI = k;
          }
        }
        if (bestI < 0) continue;
        if (bestD > maxDx) continue;
        hits2.push({ color: c.color, label: c.label, value: c.pts[bestI * 2 + 1], x: c.pts[bestI * 2] });
      }
      if (!hits2.length) return null;
      return { x, y: null, hits: hits2, px: cssX, vertical: true };
    }
    const hits = [];
    let best = null;
    for (const c of curves) {
      const n = c.pts.length / 2;
      const strideN = Math.max(1, Math.floor(n / 900));
      let cb = null;
      for (let i = 0; i < n; i += strideN) {
        const wx = c.pts[i * 2], wy = c.pts[i * 2 + 1];
        if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
        const px = tr.sx(wx), py = tr.sy(wy);
        const d = (px - cssX) ** 2 + (py - cssY) ** 2;
        if (!cb || d < cb.d) cb = { d, px, py, wx, wy, i, color: c.color, label: c.label };
      }
      if (cb && strideN > 1) {
        for (let i = Math.max(0, cb.i - strideN); i <= Math.min(n - 1, cb.i + strideN); i++) {
          const wx = c.pts[i * 2], wy = c.pts[i * 2 + 1];
          if (!Number.isFinite(wx) || !Number.isFinite(wy)) continue;
          const px = tr.sx(wx), py = tr.sy(wy);
          const d = (px - cssX) ** 2 + (py - cssY) ** 2;
          if (d < cb.d) cb = { d, px, py, wx, wy, i, color: c.color, label: c.label };
        }
      }
      if (!cb || Math.sqrt(cb.d) > 14) continue;
      let value = cb.wy;
      if (kind === "polar" && frame.tSample) {
        const th = frame.tSample.min + (frame.tSample.max - frame.tSample.min) * (cb.i / Math.max(1, n - 1));
        const r = cb.wx * Math.cos(th) + cb.wy * Math.sin(th);
        if (Number.isFinite(r)) value = r;
      }
      hits.push({ color: cb.color, label: cb.label, value, x: cb.wx });
      if (!best || cb.d < best.d) best = cb;
    }
    if (!best) return null;
    return { x: best.wx, y: best.wy, hits, px: best.px, py: best.py, vertical: false };
  }

  // src/ui/dom.js
  function h(tag, attrs = {}, ...kids) {
    const el2 = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") el2.className = v;
      else if (k === "html") el2.innerHTML = v;
      else if (k.startsWith("on") && typeof v === "function") el2.addEventListener(k.slice(2), v);
      else if (v !== null && v !== void 0 && v !== false) el2.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === void 0 || kid === false) continue;
      el2.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el2;
  }
  function clear(el2) {
    while (el2.firstChild) el2.removeChild(el2.firstChild);
  }
  function listen(el2, type, fn, opts) {
    if (!el2) return () => {
    };
    el2.addEventListener(type, fn, opts);
    return () => el2.removeEventListener(type, fn, opts);
  }
  function toast(msg, kind = "", replaceKey = "") {
    const wrap = document.getElementById("toast-wrap");
    if (!wrap) return;
    for (const old of [...wrap.children]) {
      if (old.textContent === msg || replaceKey && old._rkey === replaceKey) old.remove();
    }
    const t = h("div", { class: `toast ${kind}` }, msg);
    if (replaceKey) t._rkey = replaceKey;
    wrap.append(t);
    setTimeout(() => {
      t.style.opacity = "0";
      t.style.transition = "opacity .3s";
      setTimeout(() => t.remove(), 320);
    }, kind === "error" ? 4200 : 2600);
    while (wrap.children.length > 4) wrap.firstChild.remove();
  }
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var d_active = () => document.activeElement;
  function openModal(id) {
    const m = document.getElementById(id);
    if (!m) return;
    if (!m.hidden) return;
    m._restoreFocus = document.activeElement;
    m.hidden = false;
    m.querySelectorAll("[data-close]").forEach((b) => {
      if (!b._bound) {
        b._bound = true;
        b.addEventListener("click", () => closeModal(m));
      }
    });
    if (!m._boundBack) {
      m._boundBack = true;
      m.addEventListener("click", (e) => {
        if (e.target === m) closeModal(m);
      });
    }
    bindModalKeys();
    const card = m.querySelector(".modal-card");
    if (card) {
      card.setAttribute("tabindex", "-1");
      const focusFirst = () => {
        const items = [...m.querySelectorAll(FOCUSABLE)].filter((el2) => el2.offsetParent !== null);
        const inView = (el2) => {
          const r = el2.getBoundingClientRect();
          const vh = window.innerHeight || 1e9, vw = window.innerWidth || 1e9;
          return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
        };
        const prefer = items.filter((el2) => !el2.hasAttribute("data-close"));
        const target = prefer.find(inView) || items.find(inView) || card;
        if (target === d_active()) return;
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
      };
      focusFirst();
      requestAnimationFrame(focusFirst);
    }
  }
  var _modalKeysBound = false;
  function onModalKey(e) {
    if (e.key !== "Tab") return;
    const open = [...document.querySelectorAll(".modal")].filter((x) => !x.hidden);
    const m = open[open.length - 1];
    if (!m) return;
    const items = [...m.querySelectorAll(FOCUSABLE)].filter((el2) => el2.offsetParent !== null);
    if (!items.length) {
      e.preventDefault();
      return;
    }
    const first = items[0], last2 = items[items.length - 1];
    const active = document.activeElement;
    if (!m.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last2 : first).focus();
      return;
    }
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last2.focus();
    } else if (!e.shiftKey && active === last2) {
      e.preventDefault();
      first.focus();
    }
  }
  function bindModalKeys() {
    if (_modalKeysBound) return;
    _modalKeysBound = true;
    document.addEventListener("keydown", onModalKey, true);
  }
  function unbindModalKeys() {
    if (!_modalKeysBound) return;
    const open = [...document.querySelectorAll(".modal")].filter((x) => !x.hidden);
    if (open.length) return;
    _modalKeysBound = false;
    document.removeEventListener("keydown", onModalKey, true);
  }
  function closeModal(m) {
    if (!m || m.hidden) return;
    if (m._lock) {
      toast("正在导出，请稍候…", "info");
      return;
    }
    m.hidden = true;
    unbindModalKeys();
    const back = m._restoreFocus;
    m._restoreFocus = null;
    if (back && typeof back.focus === "function" && document.contains(back)) {
      try {
        back.focus({ preventScroll: true });
      } catch {
        back.focus();
      }
    }
  }
  function anyModalOpen() {
    return ![...document.querySelectorAll(".modal")].every((m) => m.hidden);
  }
  function closeTopModal() {
    const open = [...document.querySelectorAll(".modal")].filter((m) => !m.hidden);
    if (open.length) {
      closeModal(open[open.length - 1]);
      return true;
    }
    return false;
  }
  function confirmDialog(message, { title = "请确认", confirmText = "确定", cancelText = "取消", danger = false } = {}) {
    const existing = document.getElementById("modal-confirm");
    if (existing && !existing.hidden) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      let mo = null;
      const settle = (v) => {
        if (done) return;
        done = true;
        mo?.disconnect();
        closeModal(m);
        m.remove();
        resolve(v);
      };
      const cancelBtn = h("button", { class: "btn", type: "button", "data-close": "" }, cancelText);
      const okBtn = h("button", { class: `btn primary${danger ? " danger" : ""}`, type: "button" }, confirmText);
      const lines = String(message).split("\n").filter((ln) => ln.trim());
      const body = h(
        "div",
        { class: "confirm-msg" },
        lines.map((ln, i) => h("div", { class: i === 0 ? "confirm-main" : "confirm-sub" }, ln))
      );
      const m = h(
        "div",
        {
          class: "modal",
          role: "alertdialog",
          "aria-modal": "true",
          "aria-labelledby": "confirm-title",
          "aria-describedby": "confirm-msg-box"
        },
        h(
          "div",
          { class: "modal-card confirm-card" },
          h("div", { class: "modal-head" }, h("h3", { id: "confirm-title" }, title)),
          h("div", { id: "confirm-msg-box" }, body),
          h("div", { class: "row-btns right confirm-btns" }, cancelBtn, okBtn)
        )
      );
      m.addEventListener("click", (e) => {
        if (e.target === m) settle(false);
      });
      m.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          settle(false);
        }
      });
      okBtn.addEventListener("click", () => settle(true));
      m.id = "modal-confirm";
      document.body.append(m);
      mo = new MutationObserver(() => {
        if (m.hidden) settle(false);
      });
      mo.observe(m, { attributes: true, attributeFilter: ["hidden"] });
      openModal("modal-confirm");
      okBtn.focus({ preventScroll: true });
    });
  }
  function katexTo(el2, tex, { throwOnError = false, displayMode = false } = {}) {
    if (!el2) return;
    if (typeof katex === "undefined") {
      el2.textContent = tex;
      return;
    }
    try {
      katex.render(tex || "", el2, { throwOnError, displayMode });
    } catch {
      el2.textContent = tex;
    }
  }
  function fmtVal(n, sig = 4) {
    if (!Number.isFinite(n)) return String(n);
    if (n === 0) return "0";
    const a = Math.abs(n);
    if (a >= 1e7 || a < 1e-4) return n.toExponential(2);
    if (a >= 100) return n.toFixed(Math.max(0, sig - 3));
    return String(parseFloat(n.toPrecision(sig)));
  }
  function debounce(fn, ms) {
    let t = 0;
    const run = (...args) => {
      clearTimeout(t);
      t = setTimeout(() => {
        t = 0;
        fn(...args);
      }, ms);
    };
    run.flush = (...args) => {
      if (!t) return;
      clearTimeout(t);
      t = 0;
      fn(...args);
    };
    run.cancel = () => {
      clearTimeout(t);
      t = 0;
    };
    return run;
  }

  // src/app/canvas.js
  function canvasScale(ctx) {
    try {
      const m = ctx.getTransform ? ctx.getTransform() : null;
      if (m && Number.isFinite(m.a) && m.a > 0) return m.a;
    } catch {
    }
    return 1;
  }
  var FADE_TAIL_MS = 1200;
  var PlotCanvas = class {
    constructor(container, hooks) {
      this.hooks = hooks;
      this.container = container;
      const mk = (cls) => {
        const c = document.createElement("canvas");
        c.className = cls;
        container.appendChild(c);
        return c;
      };
      this.main = mk("cv-main");
      this.trail = mk("cv-trail");
      this.overlay = mk("cv-overlay");
      this.main.setAttribute("role", "img");
      this.main.setAttribute("aria-label", "公式图形绘图区");
      this.main.setAttribute("aria-describedby", "plot-help");
      this.main.setAttribute("tabindex", "0");
      this.trail.setAttribute("aria-hidden", "true");
      this.overlay.setAttribute("aria-hidden", "true");
      this.mctx = this.main.getContext("2d");
      this.tctx = this.trail.getContext("2d");
      this.octx = this.overlay.getContext("2d");
      this.cssW = 0;
      this.cssH = 0;
      this.frame = null;
      this.pointers = /* @__PURE__ */ new Map();
      this.hover = null;
      this._hoverXY = null;
      this._lastFadeAt = 0;
      this._fadeUntil = 0;
      this._drag = null;
      this._onResize = () => {
        this.resize();
        if (hooks.onResize) hooks.onResize();
        else this.render(false);
      };
      if (typeof ResizeObserver !== "undefined") {
        this._ro = new ResizeObserver(this._onResize);
        this._ro.observe(container);
      } else {
        window.addEventListener("resize", this._onResize);
      }
      this._onDown = (e) => this._down(e);
      this._onWinMove = (e) => this._move(e);
      this._onWinUp = (e) => this._up(e);
      this._onWheel = (e) => this._wheel(e);
      this._onDbl = () => hooks.onResetView && hooks.onResetView();
      this._onLeave = (e) => {
        if (e.pointerType !== "mouse") return;
        this._hoverXY = null;
        this._setHover(null);
      };
      this._onKey = (e) => this._key(e);
      this._onScroll = () => this._invalidateRect();
      window.addEventListener("scroll", this._onScroll, { passive: true, capture: true });
      this.main.addEventListener("pointerdown", this._onDown);
      window.addEventListener("pointermove", this._onWinMove);
      window.addEventListener("pointerup", this._onWinUp);
      window.addEventListener("pointercancel", this._onWinUp);
      this.main.addEventListener("wheel", this._onWheel, { passive: false });
      this.main.addEventListener("dblclick", this._onDbl);
      this.main.addEventListener("pointerleave", this._onLeave);
      this.main.addEventListener("keydown", this._onKey);
      this.resize();
    }
    resize() {
      this._invalidateRect();
      const r = this.container.getBoundingClientRect();
      const cssW = Math.max(80, Math.floor(r.width));
      const cssH = Math.max(80, Math.floor(r.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (cssW === this.cssW && cssH === this.cssH && dpr === this._dpr) return;
      this.cssW = cssW;
      this.cssH = cssH;
      this._dpr = dpr;
      for (const c of [this.main, this.trail, this.overlay]) {
        c.width = Math.round(cssW * dpr);
        c.height = Math.round(cssH * dpr);
        c.style.width = cssW + "px";
        c.style.height = cssH + "px";
      }
      const scaleX = this.main.width / cssW;
      const scaleY = this.main.height / cssH;
      for (const ctx of [this.mctx, this.tctx, this.octx]) ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      this.clearTrail();
    }
    render(animating = false) {
      const { getState, getCompiled, getValues, getTokens } = this.hooks;
      const tok = getTokens();
      if (!tok || !getState()) return;
      if (Math.min(window.devicePixelRatio || 1, 2.5) !== this._dpr) this.resize();
      const frame = renderScene(this.mctx, this.cssW, this.cssH, getState(), getValues(), getCompiled(), tok);
      this.frame = frame;
      const st = getState();
      if (st.style.trace === "fade") {
        const nowF = performance.now();
        if (animating || this.trailFading) {
          const dtF = this._lastFadeAt ? Math.max(0, Math.min(100, nowF - this._lastFadeAt)) : 100 / 6;
          this._lastFadeAt = nowF;
          this._fadeStep(dtF);
        } else if (this._fadeUntil > 0) {
          this._clearTrailPixels();
          this._fadeUntil = 0;
        }
      }
      if (animating && st.style.trace !== "off" && frame.curves) {
        for (const c of frame.curves) drawTrailCurve(this.tctx, c, frame.tr, Math.max(1, st.style.lineWidth * 0.8));
        if (st.style.trace === "fade") this._fadeUntil = performance.now() + FADE_TAIL_MS;
      }
      if (animating && this._hoverInside && this._hoverXY && frame && frame.tr && !anyModalOpen()) {
        const hv = hoverQuery(frame, this._hoverXY.x, this._hoverXY.y);
        const lost = hv === null && this.hover !== null;
        this.hover = hv;
        if (hv || lost) {
          this._emitHover(hv);
        }
      }
      this._drawOverlay();
      return frame;
    }
    // 残影还在淡出吗：暂停后主循环靠它继续出帧（淡完了就停）
    get trailFading() {
      return this._fadeUntil > 0 && performance.now() < this._fadeUntil;
    }
    // 残影层还有残留要处理（正在淡，或到期后还差一次抹除）
    get trailPending() {
      return this._fadeUntil > 0;
    }
    // 只清残影层的像素：不动 hover 读数（clearTrail 会连它一起作废，
    // 而「残影淡完了」不该顺带把鼠标读数也抹掉）
    _clearTrailPixels() {
      this.tctx.save();
      this.tctx.setTransform(1, 0, 0, 1, 0, 0);
      this.tctx.clearRect(0, 0, this.trail.width, this.trail.height);
      this.tctx.restore();
    }
    // 渐隐残影的一步衰减（destination-out）：按真实经过的时间算要抹掉多少 alpha。
    // 抽成方法是为了能单独测这段算术（残影寿命 = 衰减率的函数）。
    _fadeStep(dtF) {
      this.tctx.save();
      this.tctx.globalCompositeOperation = "destination-out";
      this.tctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(0.925, dtF / (100 / 6))).toFixed(4)})`;
      this.tctx.fillRect(0, 0, this.cssW, this.cssH);
      this.tctx.restore();
    }
    clearTrail() {
      this._setHover(null);
      this._hoverXY = null;
      this._lastFadeAt = 0;
      this._fadeUntil = 0;
      this.tctx.save();
      this.tctx.setTransform(1, 0, 0, 1, 0, 0);
      this.tctx.clearRect(0, 0, this.trail.width, this.trail.height);
      this.tctx.restore();
    }
    _drawOverlay() {
      const o = this.octx;
      o.clearRect(0, 0, this.cssW, this.cssH);
      const hv = this.hover;
      if (!hv || !this.frame || !this.frame.tr) return;
      const tok = this.hooks.getTokens();
      const { area, tr } = this.frame;
      o.save();
      o.strokeStyle = tok.crosshair || "rgba(128,128,128,0.55)";
      o.lineWidth = 1;
      o.setLineDash([4, 4]);
      if (hv.vertical) {
        const px = alignPx(tr.sx(hv.x), canvasScale(o));
        o.beginPath();
        o.moveTo(px, area.t);
        o.lineTo(px, area.t + area.h);
        o.stroke();
      }
      o.setLineDash([]);
      for (const h2 of hv.hits) {
        if (h2.value === void 0 || !Number.isFinite(h2.value)) continue;
        const cx = hv.vertical ? tr.sx(h2.x) : hv.px;
        const cy = hv.vertical ? tr.sy(h2.value) : hv.py;
        if (cy < area.t - 2 || cy > area.t + area.h + 2) continue;
        o.beginPath();
        o.arc(cx, cy, 4.5, 0, Math.PI * 2);
        o.fillStyle = h2.color;
        o.globalAlpha = 0.25;
        o.fill();
        o.globalAlpha = 1;
        o.strokeStyle = h2.color;
        o.lineWidth = 2;
        o.stroke();
      }
      o.restore();
    }
    // 画布在视口里的位置：缓存一份。
    //
    // 指针事件挂在 window 上（指针移出画布也要继续跟），而 pointermove
    // 最高能到 120Hz —— 每次都 getBoundingClientRect 就是一次「读几何属性」，
    // 与浏览器的其它布局读写交替时会逼出同步重排。同一段代码里别处
    // （main.showTooltip）早就改用缓存的 cssW/cssH 了，这里是漏网的。
    //
    // 缓存何时失效：尺寸变化（resize）、页面滚动、窗口尺寸变化、手势开始
    // （pointerdown）时重读；另加一个 250ms 的上限兜底 —— 布局在没有
    // 滚动/尺寸变化时也可能挪动画布（侧栏收起等），那一刻没有事件可挂。
    _rect() {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (!this._rectCache || now - this._rectAt > 250) {
        this._rectCache = this.main.getBoundingClientRect();
        this._rectAt = now;
      }
      return this._rectCache;
    }
    _invalidateRect() {
      this._rectCache = null;
      this._rectAt = 0;
    }
    _localXY(e) {
      const r = this._rect();
      return [e.clientX - r.left, e.clientY - r.top];
    }
    _down(e) {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this._invalidateRect();
      const [x, y] = this._localXY(e);
      this.pointers.set(e.pointerId, { x, y });
      try {
        this.main.setPointerCapture?.(e.pointerId);
      } catch {
      }
      this._setHover(null);
      this._hoverXY = null;
      try {
        this.main.focus({ preventScroll: true });
      } catch {
      }
      const st = this.hooks.getState();
      this._drag = st.kind === "surface" ? { mode: "rotate", lastX: x, lastY: y } : { mode: "pan", lastX: x, lastY: y, moved: false };
      this.main.style.cursor = st.kind === "surface" ? "grabbing" : "move";
      e.preventDefault();
    }
    _move(e) {
      if (e.pointerType === "mouse" && this.pointers.size && e.buttons === 0) {
        this._up(e);
      }
      if (!this.pointers.has(e.pointerId)) {
        if (e.pointerType === "mouse" && !this._drag && this.frame) {
          const [x2, y2] = this._localXY(e);
          const inside = x2 >= 0 && y2 >= 0 && x2 <= this.cssW && y2 <= this.cssH;
          if (anyModalOpen()) {
            if (this.hover || this._hoverInside) {
              this._hoverXY = null;
              this._setHover(null);
            }
            return;
          }
          this._hoverXY = { x: x2, y: y2 };
          this._scheduleHover(inside);
        }
        return;
      }
      const [x, y] = this._localXY(e);
      this.pointers.set(e.pointerId, { x, y });
      if (this.pointers.size === 2) {
        this._pinch();
        return;
      }
      if (this.pointers.size > 2) return;
      if (!this._drag) return;
      const st = this.hooks.getState();
      if (this._drag.mode === "rotate") {
        st.view3d.yaw += (x - this._drag.lastX) * 8e-3;
        if (Math.abs(st.view3d.yaw) > Math.PI * 4) st.view3d.yaw %= Math.PI * 2;
        st.view3d.pitch = clamp(st.view3d.pitch + (y - this._drag.lastY) * 8e-3, -1.45, 1.45);
        this._drag.lastX = x;
        this._drag.lastY = y;
        this._changed(false);
      } else {
        const tr = this.frame && this.frame.tr;
        if (!tr) return;
        const dx = x - this._drag.lastX, dy = y - this._drag.lastY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this._drag.moved = true;
        this._panBy(-dx / tr.kx, dy / tr.ky);
        this._drag.lastX = x;
        this._drag.lastY = y;
        this._changed(true);
      }
    }
    _up(e) {
      const before = this.pointers.size;
      const tap = e.pointerType !== "mouse" && this._drag && !this._drag.moved && this.pointers.size === 1;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this._pinchState = null;
      if (before > 2 && this.pointers.size === 2) this._pinchState = null;
      if (this.pointers.size === 1 && this._drag) {
        const rest = [...this.pointers.values()][0];
        this._drag.lastX = rest.x;
        this._drag.lastY = rest.y;
        this._drag.moved = true;
      }
      if (!this.pointers.size) this._drag = null;
      if (tap && this.frame) {
        const [x, y] = this._localXY(e);
        if (x >= 0 && y >= 0 && x <= this.cssW && y <= this.cssH) {
          this._hoverXY = { x, y };
          this._setHover(hoverQuery(this.frame, x, y));
        }
      }
      const st = this.hooks.getState();
      this.main.style.cursor = st && st.kind === "surface" ? "grab" : "crosshair";
    }
    _pinch() {
      if (this.pointers.size !== 2) return;
      const pts = [...this.pointers.values()];
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const prev = this._pinchState;
      if (!prev) {
        this._pinchState = { d, mid };
        return;
      }
      if (!prev.d) return;
      const ratio = d / prev.d;
      if (!(ratio > 0) || !Number.isFinite(ratio)) return;
      this._pinchState = { d, mid };
      const st = this.hooks.getState();
      if (st.kind === "surface") {
        st.view3d.zoom = clamp(st.view3d.zoom * (d / prev.d), 0.2, 6);
      } else {
        const tr = this.frame && this.frame.tr;
        if (tr) this._zoomAt(mid.x, mid.y, d / prev.d);
      }
      this._changed(st.kind !== "surface");
    }
    _wheel(e) {
      e.preventDefault();
      const st = this.hooks.getState();
      const [x, y] = this._localXY(e);
      const lineH = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 0.8 : 16e-4;
      const f = Math.exp(-e.deltaY * lineH);
      if (st.kind === "surface") {
        st.view3d.zoom = clamp(st.view3d.zoom * f, 0.2, 6);
        this._changed(false);
      } else {
        this._zoomAt(x, y, f);
        this._changed(true);
      }
    }
    _zoomAt(px, py, f) {
      const st = this.hooks.getState();
      const v = st.view2d;
      v.autoY = false;
      const tr = this.frame && this.frame.tr;
      f = clamp(f, 0.2, 5);
      if (!tr) return;
      const fs = 1 / f;
      const area = tr.area;
      const cx = v.xMin + (px - area.l) / area.w * (v.xMax - v.xMin);
      const cy = v.yMax - (py - area.t) / area.h * (v.yMax - v.yMin);
      let [a, b] = clampWin(zoomSpan(v.xMin, v.xMax, cx, fs));
      v.xMin = a;
      v.xMax = b;
      [a, b] = clampWin(zoomSpan(v.yMin, v.yMax, cy, fs));
      v.yMin = a;
      v.yMax = b;
    }
    _panBy(dx, dy) {
      const st = this.hooks.getState();
      const v = st.view2d;
      st.view2d.autoY = false;
      let [a, b] = clampWin([v.xMin + dx, v.xMax + dx]);
      v.xMin = a;
      v.xMax = b;
      [a, b] = clampWin([v.yMin + dy, v.yMax + dy]);
      v.yMin = a;
      v.yMax = b;
    }
    // 悬停查询按帧合并（pointermove 频率 ≫ 帧率）
    _scheduleHover(inside) {
      this._hoverInside = inside;
      if (this._hoverRaf) return;
      this._hoverRaf = requestAnimationFrame(() => {
        this._hoverRaf = 0;
        if (!this.frame || !this._hoverXY) return;
        const hv = this._hoverInside ? hoverQuery(this.frame, this._hoverXY.x, this._hoverXY.y) : null;
        if (hv === null && this.hover === null) return;
        this._setHover(hv);
      });
    }
    // 画布的键盘操作。刻意不与全局快捷键抢键：
    //   ← →      全局是「动画进度 ±5%」（main.js），画布上照旧留给它
    //   Shift+方向 画布平移（2D）/ 旋转（3D）
    //   + / -     以画布中心缩放
    //   0         重置视图
    _key(e) {
      const st = this.hooks.getState();
      if (!st) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k === "0") {
        e.preventDefault();
        e.stopPropagation();
        this.hooks.onResetView?.();
        return;
      }
      if (k === "+" || k === "=") {
        e.preventDefault();
        e.stopPropagation();
        this._zoomKey(st, 1.2);
        return;
      }
      if (k === "-" || k === "_") {
        e.preventDefault();
        e.stopPropagation();
        this._zoomKey(st, 1 / 1.2);
        return;
      }
      if (!e.shiftKey) return;
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const d = dirs[k];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      if (st.kind === "surface") {
        st.view3d.yaw += d[0] * 0.12;
        st.view3d.pitch = clamp(st.view3d.pitch + d[1] * 0.1, -1.45, 1.45);
        this._changed(false);
        return;
      }
      const tr = this.frame && this.frame.tr;
      if (!tr) return;
      const step = 12;
      this._panBy(-d[0] * step / tr.kx, d[1] * step / tr.ky);
      this._changed(true);
    }
    _zoomKey(st, f) {
      if (st.kind === "surface") {
        st.view3d.zoom = clamp(st.view3d.zoom * f, 0.2, 6);
        this._changed(false);
        return;
      }
      this._zoomAt(this.cssW / 2, this.cssH / 2, f);
      this._changed(true);
    }
    _changed(viewChanged) {
      this._pendingMoved = this._pendingMoved || viewChanged;
      if (this._viewRaf) return;
      this._viewRaf = requestAnimationFrame(() => {
        this._viewRaf = 0;
        const moved = this._pendingMoved;
        this._pendingMoved = false;
        this.hooks.onViewChange(!!moved);
      });
    }
    // 悬停读数回调的限流（~15Hz）+ 尾随更新：
    // 读数面板每次重建 DOM 并读 offsetWidth（强制布局），跟着 120Hz 的
    // pointermove 跑会明显吃 CPU；限流后鼠标停下时仍会补上最终值。
    _emitHover(hv) {
      if (!hv) {
        this.hooks.onHover(null, this.frame ? this.frame.tr : null);
        return;
      }
      const now = performance.now();
      const wait = 66 - (now - (this._hoverAt || 0));
      if (wait <= 0) {
        this._hoverAt = now;
        this.hooks.onHover(hv, this.frame ? this.frame.tr : null);
        return;
      }
      if (this._hoverTrail) return;
      this._hoverTrail = setTimeout(() => {
        this._hoverTrail = 0;
        this._hoverAt = performance.now();
        if (this.hover) this.hooks.onHover(this.hover, this.frame ? this.frame.tr : null);
      }, wait);
    }
    _setHover(hv) {
      this.hover = hv;
      this._drawOverlay();
      if (hv === null) {
        if (this._hoverTrail) {
          clearTimeout(this._hoverTrail);
          this._hoverTrail = 0;
        }
        this.hooks.onHover(null, this.frame ? this.frame.tr : null);
        return;
      }
      this._emitHover(hv);
    }
    destroy() {
      this._ro ? this._ro.disconnect() : window.removeEventListener("resize", this._onResize);
      window.removeEventListener("scroll", this._onScroll, { capture: true });
      window.removeEventListener("pointermove", this._onWinMove);
      window.removeEventListener("pointerup", this._onWinUp);
      window.removeEventListener("pointercancel", this._onWinUp);
      this.main.removeEventListener("pointerdown", this._onDown);
      this.main.removeEventListener("wheel", this._onWheel);
      this.main.removeEventListener("dblclick", this._onDbl);
      this.main.removeEventListener("pointerleave", this._onLeave);
      this.main.removeEventListener("keydown", this._onKey);
      if (this._viewRaf) cancelAnimationFrame(this._viewRaf);
      if (this._hoverRaf) cancelAnimationFrame(this._hoverRaf);
      if (this._hoverTrail) clearTimeout(this._hoverTrail);
    }
  };
  var VIEW_LIM = 1e12;
  function clampWin([a, b]) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return [a, b];
    let lo = a, hi = b;
    if (hi > VIEW_LIM) {
      lo -= hi - VIEW_LIM;
      hi = VIEW_LIM;
    }
    if (lo < -VIEW_LIM) {
      hi += -VIEW_LIM - lo;
      lo = -VIEW_LIM;
    }
    if (hi > VIEW_LIM) hi = VIEW_LIM;
    return [lo, hi];
  }
  function zoomSpan(a, b, center, f) {
    const s = (b - a) * f;
    if (!Number.isFinite(center) || !Number.isFinite(s) || s <= 0) return [a, b];
    if (s < 1e-6 && f < 1) return [a, b];
    if (s > 2e12 && f > 1) return [a, b];
    return [center + (a - center) * f, center + (b - center) * f];
  }

  // src/ui/keypad.js
  var KP_GROUPS = [
    ["结构", [
      ["\\frac{a}{b}", "\\frac{}{}"],
      ["\\sqrt{x}", "\\sqrt{}"],
      ["\\sqrt[n]{x}", "\\sqrt[n]{}"],
      ["x^{n}", "^{}"],
      ["x_{n}", "_{}"],
      ["\\left(\\,\\right)", "\\left(\\right)", 6],
      ["\\left[\\,\\right]", "\\left[\\right]", 6],
      ["\\left\\{\\,\\right\\}", "\\left\\{\\right\\}", 7],
      ["\\left|\\,\\right|", "\\left|\\right|", 6],
      ["\\left\\|x\\right\\|", "\\left\\|\\right\\|", 7],
      ["\\lfloor x \\rfloor", "\\lfloor\\rfloor", 7],
      ["\\lceil x \\rceil", "\\lceil\\rceil", 6],
      ["x!", "!", void 0, "post"],
      [
        "\\begin{cases} y_1 & x>0 \\\\ y_2 & \\text{否则} \\end{cases}",
        "\\begin{cases} {} & \\text{若 } {} \\\\ {} & \\text{否则} \\end{cases}"
      ]
    ]],
    ["三角函数", [
      ["\\sin", "\\sin()"],
      ["\\cos", "\\cos()"],
      ["\\tan", "\\tan()"],
      ["\\cot", "\\cot()"],
      ["\\sec", "\\sec()"],
      ["\\csc", "\\csc()"],
      ["\\arcsin", "\\arcsin()"],
      ["\\arccos", "\\arccos()"],
      ["\\arctan", "\\arctan()"],
      ["\\operatorname{arccot}", "\\arccot()"],
      ["\\operatorname{arcsec}", "\\arcsec()"],
      ["\\operatorname{arccsc}", "\\arccsc()"],
      ["\\sinh", "\\sinh()"],
      ["\\cosh", "\\cosh()"],
      ["\\tanh", "\\tanh()"],
      ["\\coth", "\\coth()"],
      ["\\operatorname{arsinh}", "\\arsinh()"],
      ["\\operatorname{arcosh}", "\\arcosh()"],
      ["\\operatorname{artanh}", "\\artanh()"],
      ["\\sin^{-1}", "\\sin^{-1}()"],
      ["\\cos^{-1}", "\\cos^{-1}()"],
      ["\\tan^{-1}", "\\tan^{-1}()"],
      ["\\sin^2 x", "\\sin^2()"],
      ["\\cos^2 x", "\\cos^2()"],
      ["\\tan^2 x", "\\tan^2()"]
    ]],
    ["指数 / 对数", [
      ["e^{x}", "e^{}"],
      ["2^{x}", "2^{}"],
      ["10^{x}", "10^{}"],
      ["\\ln", "\\ln()"],
      ["\\log", "\\log()"],
      // 光标偏移要落在「底数」那一对花括号里（索引 5-6，不是 7-8）：
      // 落错了就永远停在真数那个空槽上，底数槽空着 ——
      // latex2math 对空底数直接报「LaTeX 表达式为空」，
      // 于是这个键插进去的公式永远解析不了（对照下一行的 \log_{2} 键：
      // 它把底数写死成 2、真数用括号，caret 自动落在括号里）。
      ["\\log_{b}", "\\log_{}{}", 6],
      ["\\lg", "\\lg()"],
      ["\\log_{2}", "\\log_{2}()"],
      ["\\log_{10}", "\\log_{10}()"],
      ["\\exp", "\\exp()"]
    ]],
    ["常用函数", [
      ["|x|", "\\abs()"],
      ["\\min", "\\min()"],
      ["\\max", "\\max()"],
      ["\\operatorname{floor}", "\\floor()"],
      ["\\operatorname{ceil}", "\\ceil()"],
      ["\\operatorname{round}", "\\operatorname{round}()"],
      ["\\operatorname{sign}", "\\operatorname{sign}()"],
      ["\\operatorname{gcd}", "\\operatorname{gcd}()"],
      ["\\operatorname{lcm}", "\\operatorname{lcm}()"],
      ["\\operatorname{erf}", "\\operatorname{erf}()"],
      ["\\operatorname{factorial}", "\\operatorname{factorial}()"],
      ["\\operatorname{nthRoot}", "\\operatorname{nthRoot}()"],
      ["\\operatorname{hypot}", "\\operatorname{hypot}()"],
      ["\\operatorname{atan2}", "\\operatorname{atan2}()"],
      ["\\Gamma(n)", "\\Gamma()"],
      ["\\sqrt[3]{x}", "\\cbrt()"],
      ["\\operatorname{sech}", "\\operatorname{sech}()"],
      ["\\operatorname{csch}", "\\operatorname{csch}()"],
      ["\\operatorname{deg}", "\\deg()"]
    ]],
    ["标注", [
      ["\\hat{x}", "\\hat{}"],
      ["\\bar{x}", "\\bar{}"],
      ["\\vec{x}", "\\vec{}"],
      ["\\overline{x}", "\\overline{}"],
      ["\\underline{x}", "\\underline{}"],
      ["\\tilde{x}", "\\tilde{}"],
      ["\\dot{x}", "\\dot{}"],
      ["\\ddot{x}", "\\ddot{}"]
    ]],
    ["关系 / 逻辑", [
      ["x \\leq y", "\\leq ", void 0, "cond"],
      ["x \\geq y", "\\geq ", void 0, "cond"],
      ["x \\neq y", "\\neq ", void 0, "cond"],
      ["x = y", " = ", void 0, "cond"],
      ["x \\approx y", "\\approx ", void 0, "cond"],
      ["x \\equiv y", "\\equiv ", void 0, "cond"],
      ["\\land", "\\land ", void 0, "cond"],
      ["\\lor", "\\lor ", void 0, "cond"],
      ["\\neg", "\\neg ", void 0, "cond"]
    ]],
    ["运算符", [
      ["+", " + ", void 0, "frag"],
      ["-", " - ", void 0, "frag"],
      ["\\times", " \\times ", void 0, "frag"],
      ["\\div", " \\div ", void 0, "frag"],
      ["\\cdot", " \\cdot ", void 0, "frag"],
      ["\\bmod", " \\bmod ", void 0, "frag"],
      ["\\%", " % ", void 0, "frag"]
    ]],
    ["希腊字母", [
      ["\\alpha", "\\alpha "],
      ["\\beta", "\\beta "],
      ["\\gamma", "\\gamma "],
      ["\\delta", "\\delta "],
      ["\\epsilon", "\\epsilon "],
      ["\\varepsilon", "\\varepsilon "],
      ["\\zeta", "\\zeta "],
      ["\\eta", "\\eta "],
      ["\\theta", "\\theta "],
      ["\\vartheta", "\\vartheta "],
      ["\\iota", "\\iota "],
      ["\\kappa", "\\kappa "],
      ["\\lambda", "\\lambda "],
      ["\\mu", "\\mu "],
      ["\\nu", "\\nu "],
      ["\\xi", "\\xi "],
      ["\\pi", "\\pi "],
      ["\\rho", "\\rho "],
      ["\\sigma", "\\sigma "],
      ["\\tau", "\\tau "],
      ["\\upsilon", "\\upsilon "],
      ["\\phi", "\\phi "],
      ["\\varphi", "\\varphi "],
      ["\\chi", "\\chi "],
      ["\\psi", "\\psi "],
      ["\\omega", "\\omega "],
      ["\\Gamma", "\\Gamma "],
      ["\\Delta", "\\Delta "],
      ["\\Theta", "\\Theta "],
      ["\\Lambda", "\\Lambda "],
      ["\\Xi", "\\Xi "],
      ["\\Pi", "\\Pi "],
      ["\\Sigma", "\\Sigma "],
      ["\\Upsilon", "\\Upsilon "],
      ["\\Phi", "\\Phi "],
      ["\\Psi", "\\Psi "],
      ["\\Omega", "\\Omega "]
    ]],
    // π 放在「希腊字母」组里（字母表要完整），这里不再重复放一个同款按钮。
    // i 不给：本项目只画实值函数，含 i 的式子一律报错——给一个必然报错的键没有意义。
    ["常数与符号", [
      ["e", "e"],
      ["\\infty", "\\infty "],
      ["\\hbar", "\\hbar "],
      ["\\ell", "\\ell "]
    ]]
  ];
  function buildKeypad(container, panel) {
    clear(container);
    const offs = [];
    for (const [groupName, items] of KP_GROUPS) {
      container.append(h("div", { class: "kp-group" }, groupName));
      for (const [tex, insert, caret] of items) {
        const label = h("span");
        katexTo(label, tex, { displayMode: false });
        const btn = h("button", { class: "kp", title: insert }, label);
        offs.push(listen(btn, "click", (e) => {
          e.preventDefault();
          insertAt(panel, insert, caret);
        }));
        container.append(btn);
      }
    }
    return () => {
      for (const off of offs) off();
      offs.length = 0;
      clear(container);
    };
  }
  function insertAt(panel, snippet, caretOffset) {
    let ta = panel.activeInput;
    if (!ta || !ta.isConnected) ta = panel.root.querySelector("textarea.f-input");
    if (!ta || !ta.isConnected) return;
    ta.focus();
    const s = ta.selectionStart ?? ta.value.length;
    const e = ta.selectionEnd ?? s;
    ta.value = ta.value.slice(0, s) + snippet + ta.value.slice(e);
    let caret = -1;
    if (Number.isFinite(caretOffset)) {
      caret = s + caretOffset;
    } else {
      const mBrace = /\{\}/.exec(snippet);
      const mParen = /\(\)/.exec(snippet);
      if (mBrace) caret = s + mBrace.index + 1;
      else if (mParen) caret = s + mParen.index + 1;
    }
    if (caret < 0) caret = s + snippet.length;
    ta.focus();
    ta.setSelectionRange(caret, caret);
    autoGrow(ta);
    const plotId = ta.closest(".plot-item")?.getAttribute("data-id");
    const plot = panel.app.state.plots.find((p) => p.id === plotId);
    if (plot) panel.writeBox(plot, ta.value);
    panel.app.onFormulaInput();
  }
  function autoGrow(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight + 2, 120) + "px";
  }

  // src/ui/plots.js
  var KIND_META = {
    cartesian: { prefix: "y =", ph: "A\\sin(\\omega x)\\,e^{-ax}  或  sin(x)/x" },
    polar: { prefix: "r =", ph: "1 + \\cos(k\\theta)" },
    parametric: { prefix: "两行：第一行 x(t)，第二行 y(t)", ph: "\\cos(t)\n\\sin(t)" },
    surface: { prefix: "z =", ph: "a\\cos\\left(k\\sqrt{x^2+y^2}\\right)" }
  };
  var PlotsPanel = class {
    constructor(app, root) {
      this.app = app;
      this.root = root;
      this.items = /* @__PURE__ */ new Map();
      this.activeInput = null;
      this._destroyed = false;
      this._offs = [];
      this._rootOffs = [];
      this.build();
    }
    build() {
      if (this._destroyed) return;
      for (const off of this._offs) off();
      this._offs = [];
      clear(this.root);
      this.items.clear();
      const meta = KIND_META[this.app.state.kind];
      for (const [i, plot] of this.app.state.plots.entries()) {
        this.root.append(this.makeItem(plot, i, meta));
      }
    }
    makeItem(plot, index, meta) {
      const errEl = h("div", { class: "f-error" });
      const badge = h("span", { class: "mode-badge", hidden: true });
      const preview = h("div", { class: "f-preview" });
      const swatch = h("button", {
        class: "swatch",
        title: "点击更换颜色",
        "aria-label": `更换第 ${index + 1} 条曲线的颜色`
      });
      this._offs.push(listen(swatch, "click", () => {
        const n = this.app.tok.series.length;
        plot.colorIdx = ((plot.colorIdx ?? index) + 1) % n;
        this.updateSwatches();
        this.app.canvas.clearTrail();
        this.app.rerender();
        this.app.dirty();
      }));
      const EYE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>';
      const visBtn = h("button", { title: "显示 / 隐藏", class: "vis", "aria-label": `显示或隐藏第 ${index + 1} 条曲线`, "aria-pressed": String(plot.visible), html: EYE_SVG });
      this._offs.push(listen(visBtn, "click", () => {
        plot.visible = !plot.visible;
        visBtn.classList.toggle("off", !plot.visible);
        visBtn.setAttribute("aria-pressed", String(plot.visible));
        this.app.canvas.clearTrail();
        this.app.valuesChanged();
      }));
      visBtn.classList.toggle("off", !plot.visible);
      const rmBtn = h("button", { title: "删除此曲线", "aria-label": `删除第 ${index + 1} 条曲线` }, "✕");
      if (this.app.state.plots.length <= 1) {
        rmBtn.disabled = true;
        rmBtn.title = "至少保留一条曲线";
      }
      this._offs.push(listen(rmBtn, "click", () => {
        const st = this.app.state;
        if (st.plots.length <= 1) return;
        st.plots = st.plots.filter((p) => p.id !== plot.id);
        this.app.structuralChange();
      }));
      const COPY_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/></svg>';
      const copyBtn = h("button", { title: "复制这条曲线", "aria-label": `复制第 ${index + 1} 条曲线`, html: COPY_SVG });
      this._offs.push(listen(copyBtn, "click", () => {
        const st = this.app.state;
        if (SINGLE_PLOT_KINDS.has(st.kind)) {
          toast("此坐标系只显示一条曲线，无法复制", "error");
          return;
        }
        if (st.plots.length >= 12) {
          toast("最多 12 条曲线：请先删除一部分", "error");
          return;
        }
        const idx = st.plots.findIndex((p) => p.id === plot.id);
        if (idx < 0) return;
        const src = st.plots[idx];
        st.plots.splice(idx + 1, 0, { id: uid(), text: src.text, text2: src.text2, visible: src.visible });
        this.app.structuralChange(false);
      }));
      const backBtn = h("button", {
        class: "back",
        hidden: true,
        title: "把预览里的公式（LaTeX）写回输入框",
        "aria-label": `把第 ${index + 1} 条曲线的预览公式写回输入框`
      }, "粘回");
      this._offs.push(listen(backBtn, "click", () => {
        const rec = this.items.get(plot.id);
        const payload = rec?.backPayload;
        const ta = rec?.item?.querySelector(".f-input");
        if (!rec || !payload || !ta) return;
        ta.value = payload;
        this.writeBox(plot, payload);
        autoGrow(ta);
        this.app.onFormulaInput();
        ta.focus();
        toast("已把预览里的公式写回输入框", "ok");
      }));
      const mkArea = () => {
        const ta = h("textarea", {
          class: "f-input",
          rows: "1",
          spellcheck: "false",
          autocapitalize: "off",
          autocomplete: "off",
          placeholder: meta.ph,
          // 无障碍名要指明是哪一条：所有曲线的输入框都叫「公式」的话，
          // 读屏用户在多曲线之间分不清自己在编辑哪一条
          "aria-label": `第 ${index + 1} 条曲线的公式`
        });
        ta.value = this.boxValue(plot);
        this._offs.push(listen(ta, "input", () => {
          this.writeBox(plot, ta.value);
          autoGrow(ta);
          this.app.onFormulaInput();
        }));
        this._offs.push(listen(ta, "focus", () => {
          this.activeInput = ta;
        }));
        this._offs.push(listen(ta, "keydown", (e) => {
          if (e.key === "Enter" && this.app.state.kind === "parametric") {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              ta.blur();
              this.app.onFormulaInput.flush();
            }
            return;
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            ta.blur();
            this.app.onFormulaInput.flush();
          }
        }));
        return ta;
      };
      const parts = [];
      parts.push(h("div", { class: "f-prefix" }, h("span", {}, meta.prefix)));
      parts.push(mkArea());
      const item = h(
        "div",
        { class: "plot-item", "data-id": plot.id },
        h(
          "div",
          { class: "plot-head" },
          swatch,
          h("span", { class: "plot-title" }, `${kindName(this.app.state.kind)} ${index + 1}`),
          badge,
          h("span", { class: "plot-tools" }, backBtn, visBtn, copyBtn, rmBtn)
        ),
        ...parts,
        preview,
        errEl
      );
      requestAnimationFrame(() => item.querySelectorAll(".f-input").forEach((t) => autoGrow(t)));
      this.items.set(plot.id, { swatch, badge, preview, errEl, item, backBtn, backPayload: "" });
      this.bindKeypadFocus();
      return item;
    }
    // 输入框里的文本 ↔ state 里的 text / text2
    //
    // 参数方程视图：一个框两式（第一行 x(t)、第二行 y(t)）；
    // 其余视图：一个框一式 —— 换行只是排版，编译时折成空格。
    // 这样四种坐标系共用同一个输入框，视图的差别交给顶栏的选择器
    // （见 app/detect.js 的自动判定）。
    boxValue(plot) {
      if (this.app.state.kind === "parametric") {
        const [t1, t2] = paramExprs(plot);
        if (splitLines(plot.text).length >= 2) return plot.text;
        return t2 ? t1 + "\n" + t2 : t1;
      }
      return plot.text || "";
    }
    writeBox(plot, v) {
      if (this.app.state.kind === "parametric") {
        const lines = String(v).split(/\r?\n/);
        plot.text = lines[0] ?? "";
        plot.text2 = lines.slice(1).join("\n");
      } else {
        plot.text = v;
      }
    }
    // 焦点委托挂在列表容器上（一次性）：重建列表也不失效，
    // 记录最后一个聚焦的公式输入框，作为符号键盘的插入目标
    bindKeypadFocus() {
      if (this._focusBound) return;
      this._focusBound = true;
      this._rootOffs.push(listen(this.root, "focusin", (e) => {
        if (e.target.classList?.contains("f-input")) this.activeInput = e.target;
      }));
    }
    updateSwatches() {
      const plots = this.app.state.plots;
      const n = this.app.tok.series.length;
      const slots = plots.map((p, i) => (p.colorIdx ?? i) % n);
      const dashes = dashPlan(slots);
      plots.forEach((p, i) => {
        const rec = this.items.get(p.id);
        if (!rec) return;
        const color = this.app.tok.series[slots[i]];
        const dashed = !!dashes[i];
        rec.swatch.style.background = dashed ? `repeating-linear-gradient(90deg, ${color} 0 4px, transparent 4px 7px)` : color;
        rec.swatch.title = dashed ? "点击更换颜色（此曲线与前面某条同色，用虚线区分）" : "点击更换颜色";
        rec.swatch.setAttribute("aria-label", dashed ? `更换第 ${i + 1} 条曲线的颜色（此曲线用虚线与同色曲线区分）` : `更换第 ${i + 1} 条曲线的颜色`);
      });
    }
    refreshResults(compiled) {
      this.app.state.plots.forEach((p, i) => {
        const rec = this.items.get(p.id);
        const c = compiled[i];
        if (!rec || !c) return;
        const empty = c.results.every((x) => x.empty);
        const errMsg = c.error?.msg || c.results.find((x) => x.error)?.error?.msg || null;
        rec.item.classList.toggle("invalid", !empty && !!errMsg);
        if (empty) {
          rec.badge.hidden = true;
          clear(rec.preview);
          rec.errEl.textContent = "";
          rec.backBtn.hidden = true;
          rec.backPayload = "";
          return;
        }
        const okPart = c.results.find((x) => x.ok);
        if (okPart) {
          rec.badge.hidden = false;
          rec.badge.textContent = okPart.mode === "latex" ? "LaTeX" : "普通";
          katexTo(rec.preview, okPart.latex || "");
          let payload = okPart.latex || "";
          if (c.kind === "parametric" && okPart.role === "x") {
            const ry = c.results[1];
            if (ry.ok && ry.latex) {
              katexTo(rec.preview, `${okPart.latex},; ${ry.latex}`);
              payload = `${okPart.latex}
${ry.latex}`;
            }
          }
          rec.backPayload = payload;
          rec.backBtn.hidden = !payload;
        } else {
          rec.badge.hidden = true;
          clear(rec.preview);
          rec.backPayload = "";
          rec.backBtn.hidden = true;
        }
        rec.errEl.textContent = errMsg || "";
      });
    }
    // App 销毁时拆掉公式栏上的监听：
    // 不拆的话，销毁后再点色块 / 眼睛 / 删除 / 复制，或用符号键盘插一个符号，
    // 仍会改状态并触发落盘 —— 把死应用的存档覆盖掉（§135 契约）。
    destroy() {
      if (this._destroyed) return;
      this._destroyed = true;
      for (const off of this._offs) off();
      for (const off of this._rootOffs) off();
      this._offs = [];
      this._rootOffs = [];
      this.items.clear();
      this.activeInput = null;
    }
    structuralChange() {
      const doc = this.root.ownerDocument;
      const prevFocus = doc.activeElement;
      let focusRow = -1, focusSel = "";
      if (prevFocus && prevFocus !== doc.body) {
        const row = prevFocus.closest?.(".plot-item");
        if (row) {
          focusRow = [...this.root.children].indexOf(row);
          focusSel = ["textarea.f-input", ".swatch", ".vis", ".back"].find((sel) => prevFocus.matches?.(sel)) || "";
          if (!focusSel) {
            const lbl = prevFocus.getAttribute?.("aria-label") || "";
            focusSel = lbl.includes("删除") ? 'button[title="删除此曲线"]' : lbl.includes("复制") ? 'button[title="复制这条曲线"]' : "";
          }
        }
      }
      if (this.activeInput && !this.activeInput.isConnected) this.activeInput = null;
      this.items.clear();
      this.build();
      this.updateSwatches();
      if (this.app.compiled?.length) this.refreshResults(this.app.compiled);
      if (focusRow >= 0 && focusSel) {
        const rows = [...this.root.children];
        const target = rows[Math.min(focusRow, rows.length - 1)];
        const el2 = target?.querySelector(focusSel);
        if (el2) {
          try {
            el2.focus();
          } catch {
          }
        }
      }
    }
  };
  function kindName(kind) {
    return { cartesian: "曲线", polar: "极径", parametric: "参数", surface: "曲面" }[kind] || "曲线";
  }

  // src/app/history.js
  var LIMIT = 60;
  var COMMIT_MS = 700;
  var History = class {
    // opts.notify：撤销/重做结果提示（文案由界面层给）
    // opts.restore：状态还原后重建界面（由界面层给，它才知道该刷哪些控件）
    constructor(app, opts = {}) {
      this.app = app;
      this.notify = opts.notify || (() => {
      });
      this.restore = opts.restore || (() => {
      });
      this.undoStack = [];
      this.redoStack = [];
      this._base = this.snapshot();
      this._baseKey = this._key(this._base);
      this._timer = 0;
      this._bindKeys();
      app._history = this;
    }
    // 当前状态快照（对象：serialize 的结果 + 两项会话态）
    //
    // 快照除了序列化状态，还带两样「不进存档」的东西：
    //   · 时间轴进度：只还原存档字段的话，撤销会把进度拉回 0（进度不在存档格式里），
    //     动画参数的值在撤销瞬间跳变，曲线肉眼可见地弹一下；
    //   · 参数锚点 _anchor：参数动画的时间原点。丢了它，动画参数在撤销后
    //     从「当前值」重新起算，取值同样会跳。
    // 这两项都不影响 _key（历史条目的判等只看序列化状态）——否则拖一下时间轴
    // 就会多出一条历史记录。
    snapshot() {
      const anchors = {};
      for (const [name, cfg] of Object.entries(this.app.state.paramCfg || {})) {
        if (cfg && Number.isFinite(cfg._anchor)) anchors[name] = cfg._anchor;
      }
      return {
        // 暂存曲线与它们的坐标系都在 state 里（state.parkedPlots / parkedKind），
        // serialize 的兜底分支会把两者一起写进 pk / pkKind
        s: serialize(this.app.state),
        progress: this.app.state.anim.progress,
        anchors
      };
    }
    _key(snap) {
      return JSON.stringify(snap.s);
    }
    // 由 app._scheduleSave 包装调用：状态可能变了，但还不知道「变完了」
    markDirty() {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this.commit(), COMMIT_MS);
    }
    // 立刻把去抖窗口里的改动落账（不需要等那 700ms）
    // 导入分享内容前用：整块换掉 state 会把窗口里的改动吞掉 ——
    // 既没进撤销栈，也没落盘，用户的那一下编辑就凭空没了
    flush() {
      if (this._timer) this.commit();
    }
    // 提交一次变更：把上一份快照压入撤销栈
    commit() {
      clearTimeout(this._timer);
      this._timer = 0;
      const snap = this.snapshot();
      const key = this._key(snap);
      if (key === this._baseKey) {
        this._base.progress = snap.progress;
        this._base.anchors = snap.anchors;
        return;
      }
      this.undoStack.push(this._base);
      if (this.undoStack.length > LIMIT) this.undoStack.shift();
      this.redoStack.length = 0;
      this._base = snap;
      this._baseKey = key;
    }
    // 同步「会话态」（时间轴进度、参数锚点）到基线 —— 播放推进时由调用方调。
    // 为什么单独开一个口：进度不进序列化键（拖一下时间轴不该多出一条历史），
    // 但它又是撤销要还原的东西（「撤销还原时间轴进度」）。
    // 播放期间进度一直在走，若不同步，撤销就会把时间轴弹回上次提交时的位置 ——
    // 用户明明停在 70%，撤销一次却回到 0%，曲线整条跳回起点。
    noteSession() {
      const st = this.app.state;
      this._base.progress = st.anim?.progress;
      const anchors = {};
      for (const [name, cfg] of Object.entries(st.paramCfg || {})) {
        if (cfg && Number.isFinite(cfg._anchor)) anchors[name] = cfg._anchor;
      }
      this._base.anchors = anchors;
    }
    get canUndo() {
      return this.undoStack.length > 0;
    }
    get canRedo() {
      return this.redoStack.length > 0;
    }
    // 导入分享内容后的记账：把「导入前的状态」留在撤销栈里，基线换成导入后的状态。
    // 为什么必须单独记一笔：导入是整块换掉 state，撤销栈若没有导入前那一份，
    // 用户按 Ctrl+Z 会跳过自己的导入前工作（直接退到更早的一步，那一步再也回不来）。
    // before 由调用方在合并「之前」拍（snapshot()），afterImport 在合并「之后」调。
    afterImport(before) {
      if (!before) return;
      this.undoStack.push(before);
      if (this.undoStack.length > LIMIT) this.undoStack.shift();
      this.redoStack.length = 0;
      const cur = this.snapshot();
      this._base = cur;
      this._baseKey = this._key(cur);
    }
    // 压入一条「指定状态」的撤销条目（启动时用：画面已经是分享内容，
    // 但用户自己的本地草稿还在 —— 把它放进撤销栈，Ctrl+Z 一下就回到自己的工作，
    // 不必删掉地址栏 hash 重开一次）
    pushPreviousState(state) {
      if (!state) return false;
      const s = serialize(state);
      const key = JSON.stringify(s);
      if (key === this._baseKey) return false;
      this.undoStack.push({
        s,
        progress: Number.isFinite(state.anim?.progress) ? state.anim.progress : 0,
        // 草稿的锚点无从还原（不序列化）：null 表示「不知道」，
        // 还原时保持现有锚点不动 —— 见 _restore 的说明
        anchors: null
      });
      if (this.undoStack.length > LIMIT) this.undoStack.shift();
      this.redoStack.length = 0;
      return true;
    }
    // 还原一份快照：序列化字段交给 applySnapshot，进度与锚点单独写回
    _restore(snap) {
      const keep = snap.anchors == null ? this._currentAnchors() : null;
      applySnapshot(this.app.state, snap.s);
      const an = this.app.state.anim;
      if (Number.isFinite(snap.progress)) an.progress = snap.progress;
      const anchors = snap.anchors ?? keep;
      for (const [name, cfg] of Object.entries(this.app.state.paramCfg || {})) {
        if (!cfg) continue;
        const a = anchors?.[name];
        if (Number.isFinite(a)) cfg._anchor = a;
        else delete cfg._anchor;
      }
    }
    // 当前状态里的动画锚点（参数名 → 原点进度）
    _currentAnchors() {
      const out = {};
      for (const [name, cfg] of Object.entries(this.app.state.paramCfg || {})) {
        if (cfg && Number.isFinite(cfg._anchor)) out[name] = cfg._anchor;
      }
      return out;
    }
    // 还原之后把基线重新对齐到**当前状态**。
    //
    // 还原会把状态写回去，紧接着界面重建会做「自动适配」（autoFit）——
    // 它会改写 y 窗口。于是「还原后的状态」与「刚压进撤销栈的那一份」在
    // 窗口上对不上：还原流程末尾的落盘标记（700ms 去抖）触发一次提交，
    // 提交一看「当前键 ≠ 基线键」就当成「用户在还原之后又改了一笔」→
    //   · 重做链被清空（Ctrl+Y 变成「没有可重做的操作」）；
    //   · 基线被再压一次（下一步 Ctrl+Z 按了没反应）。
    // 这两件事以前只在「撤销后 700ms 内按 Ctrl+Y」那条路上被绕过
    // （redo() 里的挂起分支），等过了 700ms 就照常发生。
    //
    // 对齐之后：当前状态 == 基线 → 那次落账在提交时是「状态没变」，
    // 不产生历史条目、不清重做链；下一次编辑才把基线压栈。
    rebaseAfterRestore() {
      const snap = this.snapshot();
      this._base = snap;
      this._baseKey = this._key(snap);
    }
    undo() {
      this.flush();
      if (!this.undoStack.length) return false;
      const cur = this.snapshot();
      const prev = this.undoStack.pop();
      this.redoStack.push(cur);
      this._base = prev;
      this._baseKey = this._key(prev);
      this._restore(prev);
      this.restore();
      this.rebaseAfterRestore();
      return true;
    }
    redo() {
      if (this._timer) {
        clearTimeout(this._timer);
        this._timer = 0;
        const snap = this.snapshot();
        if (this._key(snap) !== this._baseKey) {
          this.undoStack.push(this._base);
          if (this.undoStack.length > LIMIT) this.undoStack.shift();
          this._base = snap;
          this._baseKey = this._key(snap);
        }
      }
      if (!this.redoStack.length) return false;
      const cur = this.snapshot();
      const next = this.redoStack.pop();
      this.undoStack.push(cur);
      this._base = next;
      this._baseKey = this._key(next);
      this._restore(next);
      this.restore();
      this.rebaseAfterRestore();
      return true;
    }
    _bindKeys() {
      this._onKey = (e) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const k = (e.key || "").toLowerCase();
        if (k !== "z" && k !== "y") return;
        const t = e.target;
        const tag = (t.tagName || "").toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select" || t.isContentEditable) return;
        if (this.app._inExport) return;
        if (this.app.shortcutsBlocked?.()) return;
        e.preventDefault();
        if (k === "y" || e.shiftKey) {
          this.notify(this.redo() ? "已重做" : "没有可重做的操作");
        } else {
          this.notify(this.undo() ? "已撤销" : "没有可撤销的操作");
        }
      };
      window.addEventListener("keydown", this._onKey);
    }
    // 释放：拆掉全局监听与待提交的定时器（destroy 契约：不留尾巴）
    destroy() {
      if (this._onKey) window.removeEventListener?.("keydown", this._onKey);
      this._onKey = null;
      clearTimeout(this._timer);
      this._timer = 0;
    }
  };

  // src/ui/layout.js
  var SIDE_KEY = "formula-animation-lab:sidebar-collapsed";
  var LEGACY_SIDE_KEY = "formula-animate:sidebar-collapsed";
  function wireLayout() {
    const btn = document.getElementById("btn-sidebar");
    if (!btn) return () => {
    };
    const readPref = () => {
      try {
        let v = localStorage.getItem(SIDE_KEY);
        if (v === null) {
          const legacy = localStorage.getItem(LEGACY_SIDE_KEY);
          if (legacy !== null) {
            try {
              localStorage.setItem(SIDE_KEY, legacy);
              localStorage.removeItem(LEGACY_SIDE_KEY);
            } catch {
            }
            v = legacy;
          }
        }
        return v === "1";
      } catch {
        return false;
      }
    };
    let collapsed = false;
    const apply = (on, persist = true) => {
      collapsed = on;
      document.body.classList.toggle("sidebar-collapsed", collapsed);
      btn.setAttribute("aria-pressed", String(collapsed));
      const label = collapsed ? "展开侧栏" : "收起侧栏";
      btn.title = label;
      btn.setAttribute("aria-label", label);
      if (persist) {
        try {
          localStorage.setItem(SIDE_KEY, collapsed ? "1" : "0");
        } catch {
        }
      }
    };
    const mq = window.matchMedia("(max-width: 900px)");
    const sync = () => apply(mq.matches ? false : readPref(), false);
    sync();
    const onClick = () => apply(!collapsed);
    btn.addEventListener("click", onClick);
    mq.addEventListener("change", sync);
    const dispose = () => {
      btn.removeEventListener("click", onClick);
      mq.removeEventListener("change", sync);
    };
    const expand = () => apply(false, false);
    return { dispose, expand };
  }

  // src/ui/panels.js
  var PARAM_LIMIT = 1e12;
  var ParamPanel = class {
    constructor(app, root) {
      this.app = app;
      this.root = root;
      this.items = root.querySelector("#param-items") || root;
      this.names = [];
      this.used = /* @__PURE__ */ new Set();
      this.refs = null;
      this.filter = "";
      this._banner = null;
      this._advIds = /* @__PURE__ */ new Map();
      this._offs = [];
      this._destroyed = false;
      this.bindToolbar();
    }
    // 筛选框 + 批量操作（参数最多 48 个，逐条勾选/复位太慢）
    bindToolbar() {
      const f = document.getElementById("param-filter");
      if (f) {
        this._offs.push(listen(f, "input", () => {
          this.filter = f.value;
          this.applyFilter();
        }));
        this._offs.push(listen(f, "keydown", (e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          f.value = "";
          this.filter = "";
          this.applyFilter();
        }));
      }
      const on = (id, fn) => {
        const el2 = document.getElementById(id);
        if (el2) this._offs.push(listen(el2, "click", fn));
      };
      const usedCfgs = () => this.names.filter((n) => this.used.has(n)).map((n) => this.app.state.paramCfg[n]).filter(Boolean);
      on("btn-anim-all", () => {
        const cfgs = usedCfgs();
        if (!cfgs.length) {
          toast("当前画面上没有可动画的参数", "error");
          return;
        }
        let n = 0;
        for (const cfg of cfgs) {
          if (cfg.animOn) continue;
          cfg.animOn = true;
          setAnchor(cfg, this.app.state.anim.progress);
          n++;
        }
        this.app.valuesChanged();
        toast(n ? `已为 ${n} 个参数开启动画` : "当前画面用到的参数都已开启动画", "ok");
      });
      on("btn-anim-none", () => {
        let n = 0;
        for (const cfg of usedCfgs()) {
          if (!cfg.animOn) continue;
          cfg.animOn = false;
          n++;
        }
        this.app.valuesChanged();
        toast(n ? `已关闭 ${n} 个参数的动画` : "当前画面上没有开启动画的参数", "ok");
      });
      on("btn-param-reset", () => {
        let n = 0;
        for (const name of this.names) {
          const cfg = this.app.state.paramCfg[name];
          if (!cfg) continue;
          cfg.v = snapParamValue(cfg, (cfg.min + cfg.max) / 2);
          setAnchor(cfg, this.app.state.anim.progress);
          n++;
        }
        this.app.valuesChanged();
        toast(`已把 ${n} 个参数复位到区间中值`, "ok");
      });
    }
    // usedNames：当前公式真正用到的参数。
    // 传 undefined 表示「没给信息」→ 全部当作已用；传空数组表示「当前公式一个参数都没用」
    // → 所有滑块都要标「未用」（这两种情况必须区分，否则公式改成无参表达式后旧参数会伪装成在用）
    sync(usedNames) {
      if (this._destroyed) return;
      const pc = this.app.state.paramCfg;
      const names = Object.keys(pc).sort();
      const used = new Set(usedNames ? usedNames : names);
      const sameUsed = used.size === this.used.size && [...used].every((n) => this.used.has(n));
      const sameObjs = !!this.refs && names.length === this.refs.length && names.every((n, i) => pc[n] === this.refs[i]);
      if (names.join(",") === this.names.join(",") && sameUsed && sameObjs) {
        this.refresh();
        return;
      }
      this.names = names;
      this.used = used;
      this.refs = names.map((n) => pc[n]);
      this.build();
    }
    build() {
      for (const item of this.items.querySelectorAll(".param-item")) {
        for (const off of item._offs || []) off();
      }
      clear(this.items);
      this._banner = null;
      if (!this.names.length) {
        this.items.append(h("p", { class: "hint" }, "输入含字母参数（如 A、ω、k）的公式后，这里会自动生成滑块；也可点顶部「预设」体验。"));
        return;
      }
      this._banner = h("div", { class: "param-banner" });
      this.items.append(this._banner);
      for (const name of this.names) {
        const item = this.makeParam(name);
        if (!this.used.has(name)) item.classList.add("unused");
        this.items.append(item);
      }
      this.applyFilter();
    }
    // 筛选：按参数名（原始名或显示名，如 omega / ω）做子串匹配
    applyFilter() {
      const q2 = (this.filter || "").trim().toLowerCase();
      let shown = 0;
      for (const item of this.items.querySelectorAll(".param-item")) {
        const n = item._name || "";
        const disp = (prettyName(n) || "").toLowerCase();
        const hit = !q2 || n.toLowerCase().includes(q2) || disp.includes(q2);
        item.hidden = !hit;
        if (hit) shown++;
      }
      if (this._banner) {
        const usedNames = this.names.filter((n) => this.used.has(n));
        clear(this._banner);
        if (q2) {
          this._banner.append(`筛选「${this.filter.trim()}」：匹配 ${shown} / ${this.names.length} 个参数`);
        } else {
          if (usedNames.length) {
            this._banner.append(
              `已自动识别 ${usedNames.length} 个参数：`,
              h("span", { class: "mono" }, usedNames.map(prettyName).join("、"))
            );
          } else if (this.names.length) {
            this._banner.append(
              "当前画面的曲线没有引用参数（公式没引用，或曲线被隐藏/暂存）：",
              h("span", { class: "mono" }, this.names.map(prettyName).join("、"))
            );
          } else {
            this._banner.append("当前公式没有用到参数：");
          }
        }
      }
      if (this._empty) {
        this._empty.remove();
        this._empty = null;
      }
      if (q2 && shown === 0 && this.names.length) {
        this._empty = h("p", { class: "hint" }, "没有匹配的参数。");
        this.items.append(this._empty);
      }
    }
    // 范围面板里某个控件的稳定 id（标签的 for 指向它）
    _advId(name, key) {
      const k = `${name}|${key}`;
      let id = this._advIds.get(k);
      if (!id) {
        id = `p-adv-${this._advIds.size}-${key}`;
        this._advIds.set(k, id);
      }
      return id;
    }
    makeParam(name) {
      const app = this.app;
      const cfg = app.state.paramCfg[name];
      const offs = [];
      const nameEl = h("span", { class: "p-name" });
      katexTo(nameEl, texName(name));
      const valOut = h("span", { class: "p-val mono", title: "当前取值：公式此刻用到的值（播放时随波形变化）" });
      const slider = h("input", { class: "p-slider", type: "range", min: cfg.min, max: cfg.max, step: cfg.step, "aria-label": `参数 ${name}` });
      slider.value = cfg.v;
      const numIn = h("input", { type: "number", class: "p-num", step: cfg.step, title: "精确输入数值", "aria-label": `参数 ${name} 的数值` });
      numIn.value = fmtVal(cfg.v, 6);
      const onSet = (v) => {
        if (!Number.isFinite(v)) return;
        const nv = snapParamValue(cfg, v, { clamp: false });
        cfg.v = nv;
        if (nv < cfg.min) cfg.min = nv;
        if (nv > cfg.max) cfg.max = nv;
        slider.min = cfg.min;
        slider.max = cfg.max;
        slider.value = nv;
        if (parseFloat(numIn.value) !== nv) numIn.value = fmtVal(nv, 6);
        valOut.textContent = fmtVal(nv, 5);
        if (onSet.advMin) onSet.advMin.value = fmtVal(cfg.min, 6);
        if (onSet.advMax) onSet.advMax.value = fmtVal(cfg.max, 6);
        app.reanchorParam(name);
        app.valuesChanged();
      };
      offs.push(listen(slider, "input", () => onSet(parseFloat(slider.value))));
      offs.push(listen(numIn, "change", () => {
        const v = parseFloat(numIn.value);
        if (Number.isFinite(v) && Math.abs(v) <= PARAM_LIMIT) onSet(v);
        else {
          toast(numIn.value.trim() === "" || Number.isNaN(v) ? "请输入数字，已恢复当前值" : "参数值超出 ±1e12 上限，已恢复当前值", "error");
          numIn.value = fmtVal(cfg.v, 6);
        }
      }));
      const animChk = h("input", { type: "checkbox", id: `p-anim-${name}`, "aria-label": `参数 ${name} 的动画` });
      animChk.checked = cfg.animOn;
      offs.push(listen(animChk, "change", () => {
        cfg.animOn = animChk.checked;
        phase.disabled = !cfg.animOn;
        item.classList.toggle("animating", cfg.animOn);
        if (cfg.animOn) app.reanchorParam(name);
        app.valuesChanged();
      }));
      const phase = h("input", { class: "p-phase", type: "range", min: 0, max: 0.99, step: 0.01, id: `p-phase-${name}`, "aria-label": `参数 ${name} 的相位`, title: "多参数动画错相" });
      phase.value = cfg.phase;
      phase.disabled = !cfg.animOn;
      offs.push(listen(phase, "input", () => {
        cfg.phase = parseFloat(phase.value);
        app.valuesChanged();
      }));
      const mkNum = (labelText, key) => {
        const inp = h("input", {
          type: "number",
          step: "any",
          value: cfg[key],
          id: this._advId(name, key),
          // 无障碍名要带上参数名：所有参数的「下限」框都叫「下限」的话，
          // 读屏用户在多参数之间分不清自己改的是哪个
          "aria-label": `${name} 的${labelText}`
        });
        if (key === "min") onSet.advMin = inp;
        else onSet.advMax = inp;
        offs.push(listen(inp, "change", () => {
          const v = parseFloat(inp.value);
          const revert = (why) => {
            toast(`${labelText}修改无效：${why}，已还原`, "error");
            inp.value = cfg[key];
          };
          if (!Number.isFinite(v) || Math.abs(v) > PARAM_LIMIT) {
            revert("需为 ±1e12 内的数字");
            return;
          }
          if (key === "min" && v >= cfg.max) {
            revert(`需小于最大值 ${cfg.max}`);
            return;
          }
          if (key === "max" && v <= cfg.min) {
            revert(`需大于最小值 ${cfg.min}`);
            return;
          }
          const snap = waveSnapshot(app.state);
          cfg[key] = v;
          slider.min = cfg.min;
          slider.max = cfg.max;
          cfg.v = snapParamValue(cfg, Math.min(cfg.max, Math.max(cfg.min, cfg.v)));
          slider.value = cfg.v;
          valOut.textContent = fmtVal(cfg.v, 5);
          morphAnchor(app.state, name, snap);
          app.valuesChanged();
          app.dirty();
        }));
        return inp;
      };
      const stepSel = h("select", { "aria-label": `${name} 的步长`, id: this._advId(name, "step") });
      const STEP_OPTS = ["0.001", "0.01", "0.05", "0.1", "0.5", "1"];
      for (const o of STEP_OPTS) stepSel.append(h("option", { value: o }, o));
      const stepStr = String(cfg.step);
      if (!STEP_OPTS.includes(stepStr)) stepSel.append(h("option", { value: stepStr }, stepStr));
      stepSel.value = stepStr;
      offs.push(listen(stepSel, "change", () => {
        cfg.step = parseFloat(stepSel.value);
        slider.step = cfg.step;
        numIn.step = cfg.step;
        const before = cfg.v;
        cfg.v = snapParamValue(cfg, cfg.v);
        slider.value = cfg.v;
        if (cfg.v !== before) {
          toast(`步长改为 ${cfg.step} 后，值已对齐到滑块网格：${fmtVal(before, 6)} → ${fmtVal(cfg.v, 6)}`, "info");
        }
        app.valuesChanged();
      }));
      const advBtn = h("button", { class: "p-toggle", title: "调整范围", "aria-label": `调整 ${name} 的范围`, "aria-expanded": "false", "aria-controls": `p-adv-${name}` }, "⚙");
      offs.push(listen(advBtn, "click", () => advBtn.setAttribute("aria-expanded", String(item.classList.toggle("open")))));
      const resetBtn = h("button", { class: "p-toggle", title: "复位到中间值", "aria-label": `把 ${name} 复位到中间值` }, "↺");
      offs.push(listen(resetBtn, "click", () => {
        onSet((cfg.min + cfg.max) / 2);
      }));
      const advGrp = (labelText, ctrl) => h("span", { class: "p-adv-grp" }, h("label", { for: ctrl.id }, labelText), ctrl);
      const adv = h(
        "div",
        { class: "p-adv", id: `p-adv-${name}` },
        advGrp("下限", mkNum("下限", "min")),
        advGrp("上限", mkNum("上限", "max")),
        advGrp("步长", stepSel)
      );
      const item = h(
        "div",
        { class: "param-item" + (cfg.animOn ? " animating" : "") },
        h(
          "div",
          { class: "p-row p-head" },
          nameEl,
          h("span", { class: "p-unused", title: "当前画面上用不到这个参数（公式没引用，或对应曲线被隐藏/暂存），滑块设置仍会保留" }, "未用"),
          numIn,
          advBtn,
          resetBtn
        ),
        h("div", { class: "p-row p-slider-row" }, slider, valOut),
        h(
          "div",
          { class: "p-row p-second" },
          animChk,
          h("label", { class: "anim-lbl", for: `p-anim-${name}` }, "动画"),
          h("label", { for: `p-phase-${name}` }, "相位"),
          phase
        ),
        adv
      );
      item._out = valOut;
      item._slider = slider;
      item._name = name;
      item._num = numIn;
      item._anim = animChk;
      item._phase = phase;
      item._offs = offs;
      valOut.textContent = fmtVal(cfg.v, 5);
      return item;
    }
    refresh() {
      if (this._destroyed) return;
      for (const item of this.root.querySelectorAll(".param-item")) {
        const cfg = this.app.state.paramCfg[item._name];
        if (!cfg) continue;
        const v = this.app.values[item._name] !== void 0 ? this.app.values[item._name] : cfg.v;
        const txt = fmtVal(v, 5);
        if (item._out.textContent !== txt) item._out.textContent = txt;
        const target = cfg.animOn ? v : cfg.v;
        if (item._slider) {
          const snapped = snapParamValue(cfg, target);
          const cur = parseFloat(item._slider.value);
          if (!(Math.abs(cur - snapped) <= 1e-9)) item._slider.value = snapped;
        }
        if (item._num && document.activeElement !== item._num) {
          const s = fmtVal(cfg.v, 6);
          if (item._num.value !== s) item._num.value = s;
        }
        if (item._anim && item._anim.checked !== cfg.animOn) {
          item._anim.checked = cfg.animOn;
          item.classList.toggle("animating", cfg.animOn);
          if (item._phase) item._phase.disabled = !cfg.animOn;
        }
      }
    }
    // App 销毁后，面板上的控件不再能改状态（§135）：
    // 拆掉静态控件与滑块行的监听，并让 sync / refresh 变成空操作。
    // 不拆的话：App 已经销毁，拖滑块却还在改 state、还在落盘、还在重画 ——
    // 一个「死掉的应用」照样在改用户的存档。
    destroy() {
      if (this._destroyed) return;
      this._destroyed = true;
      for (const item of this.items.querySelectorAll(".param-item")) {
        for (const off of item._offs || []) off();
      }
      for (const off of this._offs) off();
      this._offs = [];
    }
  };
  function texName(name) {
    for (const cmd of Object.keys(GREEK)) {
      if (cmd === name) {
        const t = greekTex(cmd);
        if (t) return t;
      }
    }
    for (const cmd of Object.keys(GREEK)) {
      if (cmd.toLowerCase() === name.toLowerCase() && /^[a-zA-Z]+$/.test(name)) {
        const t = greekTex(cmd);
        if (t) return t;
      }
    }
    if (/^[a-zA-Z]$/.test(name)) return name;
    const sub = /^([A-Za-z])_([A-Za-z0-9]+)$/.exec(name);
    if (sub) return `${sub[1]}_{${sub[2]}}`;
    return `\\mathit{${name}}`;
  }
  function wireViewPanel(app) {
    const v2 = app.state.view2d, v3 = app.state.view3d, st = app.state.style, an = app.state.anim;
    const offs = [];
    const on = (el2, type, fn) => {
      offs.push(listen(el2, type, fn));
    };
    const bindNum = (id, obj, key, is2d) => {
      const el2 = document.getElementById(id);
      on(el2, "change", () => {
        let v = parseFloat(el2.value);
        if (!Number.isFinite(v) || Math.abs(v) > PARAM_LIMIT) {
          toast("范围需为 ±1e12 内的数字，已还原", "error");
          el2.value = fmtVal(obj[key], 6);
          return;
        }
        const pairs = { xMin: "xMax", xMax: "xMin", yMin: "yMax", yMax: "yMin", tMin: "tMax", tMax: "tMin" };
        const CN = { xMin: "x 最小", xMax: "x 最大", yMin: "y 最小", yMax: "y 最大", tMin: "t 起点", tMax: "t 终点" };
        const other = pairs[key];
        if (other && (key.endsWith("Min") || key === "tMin" ? v >= obj[other] : v <= obj[other])) {
          toast(`${CN[key] || key} 需${key.endsWith("Min") || key === "tMin" ? "小于" : "大于"} ${CN[other] || other}（当前 ${obj[other]}），已还原`, "error");
          el2.value = fmtVal(obj[key], 6);
          return;
        }
        obj[key] = v;
        if (is2d && key !== "tMin" && key !== "tMax") app.onViewEdit();
        else if (is2d) app.onDomainEdit();
        else {
          app.canvas.clearTrail();
          app.rerender();
        }
        app.dirty();
      });
    };
    [
      "v-xmin:v2.xMin",
      "v-xmax:v2.xMax",
      "v-ymin:v2.yMin",
      "v-ymax:v2.yMax",
      "v-tmin:v2.tMin",
      "v-tmax:v2.tMax",
      "v3-xmin:v3.xMin",
      "v3-xmax:v3.xMax",
      "v3-ymin:v3.yMin",
      "v3-ymax:v3.yMax"
    ].forEach((spec) => {
      const [id, path] = spec.split(":");
      const [objName, key] = path.split(".");
      bindNum(id, objName === "v2" ? v2 : v3, key, objName === "v2");
    });
    for (const id of ["v3-zmin", "v3-zmax"]) {
      const el2 = document.getElementById(id);
      on(el2, "change", () => {
        const key = id === "v3-zmin" ? "zMin" : "zMax";
        const t = el2.value.trim();
        const z = t === "" ? null : parseFloat(t);
        if (z !== null && (!Number.isFinite(z) || Math.abs(z) > PARAM_LIMIT)) {
          toast(t === "" ? "z 范围需为数字或留空（留空＝自动），已还原" : "z 范围超出 ±1e12 上限或不是数字，已还原", "error");
          el2.value = v3[key] == null ? "" : v3[key];
          return;
        }
        const prev = v3[key];
        v3[key] = Number.isFinite(z) && Math.abs(z) <= PARAM_LIMIT ? z : null;
        if (v3.zMin != null && v3.zMax != null && v3.zMin >= v3.zMax) {
          v3[key] = prev;
          const otherKey = key === "zMin" ? "zMax" : "zMin";
          const other = key === "zMin" ? v3.zMax : v3.zMin;
          toast(`${key} 必须小于 ${otherKey}（${other}）：本次输入已还原为` + (prev == null ? "「自动」" : ` ${prev}`), "error");
        }
        el2.value = v3[key] == null ? "" : v3[key];
        app.rerender();
        app.dirty();
      });
    }
    const bindRange = (id, obj, key, outId, fmt, onChange) => {
      const el2 = document.getElementById(id);
      const o = outId ? document.getElementById(outId) : null;
      el2.value = obj[key];
      if (o) o.textContent = fmt ? fmt(obj[key]) : obj[key];
      on(el2, "input", () => {
        obj[key] = parseFloat(el2.value);
        if (o) o.textContent = fmt ? fmt(obj[key]) : el2.value;
        if (onChange) onChange();
        else app.rerender();
        app.dirty();
      });
    };
    bindRange("v3-res", v3, "res", "res-out");
    bindRange("v3-zratio", v3, "zRatio", "zr-out", (x) => x.toFixed(1));
    bindRange("style-lw", st, "lineWidth", "lw-out", (x) => x.toFixed(1));
    bindRange(
      "anim-duration",
      an,
      "duration",
      "dur-out",
      (x) => `${x} 秒`,
      () => {
        app.rerender();
        app.updateTimeRead();
      }
    );
    const bindChk = (id, obj, key, extra) => {
      const el2 = document.getElementById(id);
      el2.checked = !!obj[key];
      on(el2, "change", () => {
        obj[key] = el2.checked;
        if (extra) extra();
        app.rerender();
        app.dirty();
      });
    };
    bindChk("v3-shade", v3, "shade");
    bindChk("v3-wire", v3, "wire");
    bindChk("v3-colorz", v3, "colorZ");
    bindChk("v3-autorotate", v3, "autorotate");
    bindChk("style-grid", st, "grid");
    bindChk("style-minor", st, "minor");
    bindChk("style-labels", st, "labels");
    bindChk("style-legend", st, "legend");
    bindChk("style-equal", st, "equalAspect", () => app.canvas.clearTrail());
    const autoYEl = document.getElementById("v-autoy");
    if (autoYEl) {
      autoYEl.checked = !!v2.autoY;
      on(autoYEl, "change", () => {
        const turned = autoYEl.checked !== !!app.state.view2d.autoY;
        app.state.view2d.autoY = autoYEl.checked;
        if (autoYEl.checked) {
          app._fitKey = null;
          app._fitComp = null;
          app.canvas.clearTrail();
          autoFit(app.state, app.compiled, app.values, app._fitFloor);
          app.rerender();
          syncViewInputs(app);
        } else if (turned) {
          app.dirty();
        }
        app.dirty();
      });
    }
    const traceSel = document.getElementById("style-trace");
    traceSel.value = st.trace;
    on(traceSel, "change", () => {
      st.trace = traceSel.value;
      app.canvas.clearTrail();
      app.rerender();
      app.dirty();
    });
    const easeSel = document.getElementById("anim-easing");
    easeSel.value = an.easing;
    on(easeSel, "change", () => {
      const snap = waveSnapshot(app.state);
      an.easing = easeSel.value;
      morphAnchors(app.state, snap);
      app.valuesChanged();
      app.dirty();
    });
    const loopSel = document.getElementById("anim-loop");
    loopSel.value = an.loop;
    on(loopSel, "change", () => {
      const snap = waveSnapshot(app.state);
      an.loop = loopSel.value;
      morphAnchors(app.state, snap);
      app.valuesChanged();
      app.dirty();
    });
    const revEl = document.getElementById("anim-reverse");
    if (revEl) {
      revEl.checked = !!an.reverse;
      on(revEl, "change", () => {
        const snap = waveSnapshot(app.state);
        an.reverse = revEl.checked;
        morphAnchors(app.state, snap);
        app.valuesChanged();
        app.dirty();
      });
    }
    wireHistory(app);
    app._offLayout?.();
    const layout = wireLayout();
    app._offLayout = layout.dispose;
    app._layout = layout;
    return () => {
      for (const off of offs) off();
    };
  }
  function wireHistory(app) {
    if (app.history) return app.history;
    const history2 = new History(app, {
      notify: (msg) => toast(msg, "info"),
      // 还原后重建界面：与 main.js 的 applyPreset 同一条链路
      restore: () => {
        app.pause();
        app.onFormulaInput?.cancel?.();
        app._kindPinned = false;
        app.recomputeTheme();
        app.recompile(true, false, { skipResults: true });
        app.plots.structuralChange();
        app.syncKindUI();
        syncViewInputs(app);
        app.updateTimelineUI();
        app.rerender();
        if (app._afterRestore) app._afterRestore();
        else app._scheduleSave();
      }
    });
    app.history = history2;
    const orig = app._scheduleSave;
    app._scheduleSave = () => {
      orig();
      history2.markDirty();
    };
    return history2;
  }
  function syncViewInputs(app) {
    const v2 = app.state.view2d, v3 = app.state.view3d, st = app.state.style, an = app.state.anim;
    const set = (id, val) => {
      const el2 = document.getElementById(id);
      if (!el2 || document.activeElement === el2) return;
      const s = typeof val === "number" ? fmtVal(val, 6) : val == null ? "" : val;
      if (el2.value !== s) el2.value = s;
    };
    set("v-xmin", v2.xMin);
    set("v-xmax", v2.xMax);
    set("v-ymin", v2.yMin);
    set("v-ymax", v2.yMax);
    set("v-tmin", v2.tMin);
    set("v-tmax", v2.tMax);
    set("v3-xmin", v3.xMin);
    set("v3-xmax", v3.xMax);
    set("v3-ymin", v3.yMin);
    set("v3-ymax", v3.yMax);
    const ayEl = document.getElementById("v-autoy");
    if (ayEl && ayEl.checked !== !!v2.autoY) ayEl.checked = !!v2.autoY;
    set("v3-zmin", v3.zMin);
    set("v3-zmax", v3.zMax);
    const setTxt = (id, val) => {
      const el2 = document.getElementById(id);
      if (el2 && el2.textContent !== val) el2.textContent = val;
    };
    setTxt("res-out", String(v3.res));
    setTxt("zr-out", (+v3.zRatio).toFixed(1));
    setTxt("lw-out", (+st.lineWidth).toFixed(1));
    setTxt("dur-out", `${an.duration} 秒`);
    const setNum = (id, val) => {
      const el2 = document.getElementById(id);
      if (!el2 || document.activeElement === el2) return;
      const s = String(val);
      if (el2.value !== s) el2.value = s;
    };
    setNum("style-lw", st.lineWidth);
    setNum("v3-res", v3.res);
    setNum("v3-zratio", v3.zRatio);
    setNum("anim-duration", an.duration);
    for (const [id, obj, key] of [
      ["v3-shade", v3, "shade"],
      ["v3-wire", v3, "wire"],
      ["v3-colorz", v3, "colorZ"],
      ["v3-autorotate", v3, "autorotate"],
      ["style-grid", st, "grid"],
      ["style-minor", st, "minor"],
      ["style-labels", st, "labels"],
      ["style-legend", st, "legend"],
      ["style-equal", st, "equalAspect"]
    ]) {
      const el2 = document.getElementById(id);
      if (el2 && el2.checked !== !!obj[key]) el2.checked = !!obj[key];
    }
    const trace = document.getElementById("style-trace");
    if (trace && document.activeElement !== trace && trace.value !== String(st.trace)) trace.value = st.trace;
    const easing = document.getElementById("anim-easing");
    if (easing && easing.value !== an.easing) easing.value = an.easing;
    const loop = document.getElementById("anim-loop");
    if (loop && loop.value !== an.loop) loop.value = an.loop;
    const rev = document.getElementById("anim-reverse");
    if (rev && rev.checked !== !!an.reverse) rev.checked = !!an.reverse;
  }

  // libs/gifenc.js
  var X = { signature: "GIF", version: "89a", trailer: 59, extensionIntroducer: 33, applicationExtensionLabel: 255, graphicControlExtensionLabel: 249, imageSeparator: 44, signatureSize: 3, versionSize: 3, globalColorTableFlagMask: 128, colorResolutionMask: 112, sortFlagMask: 8, globalColorTableSizeMask: 7, applicationIdentifierSize: 8, applicationAuthCodeSize: 3, disposalMethodMask: 28, userInputFlagMask: 2, transparentColorFlagMask: 1, localColorTableFlagMask: 128, interlaceFlagMask: 64, idSortFlagMask: 32, localColorTableSizeMask: 7 };
  function F(t = 256) {
    let e = 0, s = new Uint8Array(t);
    return { get buffer() {
      return s.buffer;
    }, reset() {
      e = 0;
    }, bytesView() {
      return s.subarray(0, e);
    }, bytes() {
      return s.slice(0, e);
    }, writeByte(r) {
      n(e + 1), s[e] = r, e++;
    }, writeBytes(r, o = 0, i = r.length) {
      n(e + i);
      for (let c = 0; c < i; c++) s[e++] = r[c + o];
    }, writeBytesView(r, o = 0, i = r.byteLength) {
      n(e + i), s.set(r.subarray(o, o + i), e), e += i;
    } };
    function n(r) {
      var o = s.length;
      if (o >= r) return;
      var i = 1024 * 1024;
      r = Math.max(r, o * (o < i ? 2 : 1.125) >>> 0), o != 0 && (r = Math.max(r, 256));
      let c = s;
      s = new Uint8Array(r), e > 0 && s.set(c.subarray(0, e), 0);
    }
  }
  var O = 12;
  var J = 5003;
  var lt = [0, 1, 3, 7, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095, 8191, 16383, 32767, 65535];
  function at(t, e, s, n, r = F(512), o = new Uint8Array(256), i = new Int32Array(J), c = new Int32Array(J)) {
    let x = i.length, a = Math.max(2, n);
    o.fill(0), c.fill(0), i.fill(-1);
    let l = 0, f = 0, g = a + 1, h2 = g, b = false, w = h2, _ = (1 << w) - 1, u = 1 << g - 1, k = u + 1, B = u + 2, p = 0, A = s[0], z = 0;
    for (let y = x; y < 65536; y *= 2) ++z;
    z = 8 - z, r.writeByte(a), I(u);
    let d = s.length;
    for (let y = 1; y < d; y++) {
      t: {
        let m = s[y], v = (m << O) + A, M = m << z ^ A;
        if (i[M] === v) {
          A = c[M];
          break t;
        }
        let V = M === 0 ? 1 : x - M;
        for (; i[M] >= 0; ) if (M -= V, M < 0 && (M += x), i[M] === v) {
          A = c[M];
          break t;
        }
        I(A), A = m, B < 1 << O ? (c[M] = B++, i[M] = v) : (i.fill(-1), B = u + 2, b = true, I(u));
      }
    }
    return I(A), I(k), r.writeByte(0), r.bytesView();
    function I(y) {
      for (l &= lt[f], f > 0 ? l |= y << f : l = y, f += w; f >= 8; ) o[p++] = l & 255, p >= 254 && (r.writeByte(p), r.writeBytesView(o, 0, p), p = 0), l >>= 8, f -= 8;
      if ((B > _ || b) && (b ? (w = h2, _ = (1 << w) - 1, b = false) : (++w, _ = w === O ? 1 << w : (1 << w) - 1)), y == k) {
        for (; f > 0; ) o[p++] = l & 255, p >= 254 && (r.writeByte(p), r.writeBytesView(o, 0, p), p = 0), l >>= 8, f -= 8;
        p > 0 && (r.writeByte(p), r.writeBytesView(o, 0, p), p = 0);
      }
    }
  }
  var $ = at;
  function D(t, e, s) {
    return t << 8 & 63488 | e << 2 & 992 | s >> 3;
  }
  function G(t, e, s, n) {
    return t >> 4 | e & 240 | (s & 240) << 4 | (n & 240) << 8;
  }
  function j(t, e, s) {
    return t >> 4 << 8 | e & 240 | s >> 4;
  }
  function R(t, e, s) {
    return t < e ? e : t > s ? s : t;
  }
  function T(t) {
    return t * t;
  }
  function tt(t, e, s) {
    var n = 0, r = 1e100;
    let o = t[e], i = o.cnt, c = o.ac, x = o.rc, a = o.gc, l = o.bc;
    for (var f = o.fw; f != 0; f = t[f].fw) {
      let h2 = t[f], b = h2.cnt, w = i * b / (i + b);
      if (!(w >= r)) {
        var g = 0;
        s && (g += w * T(h2.ac - c), g >= r) || (g += w * T(h2.rc - x), !(g >= r) && (g += w * T(h2.gc - a), !(g >= r) && (g += w * T(h2.bc - l), !(g >= r) && (r = g, n = f))));
      }
    }
    o.err = r, o.nn = n;
  }
  function Q() {
    return { ac: 0, rc: 0, gc: 0, bc: 0, cnt: 0, nn: 0, fw: 0, bk: 0, tm: 0, mtm: 0, err: 0 };
  }
  function ut(t, e) {
    let s = e === "rgb444" ? 4096 : 65536, n = new Array(s), r = t.length;
    if (e === "rgba4444") for (let o = 0; o < r; ++o) {
      let i = t[o], c = i >> 24 & 255, x = i >> 16 & 255, a = i >> 8 & 255, l = i & 255, f = G(l, a, x, c), g = f in n ? n[f] : n[f] = Q();
      g.rc += l, g.gc += a, g.bc += x, g.ac += c, g.cnt++;
    }
    else if (e === "rgb444") for (let o = 0; o < r; ++o) {
      let i = t[o], c = i >> 16 & 255, x = i >> 8 & 255, a = i & 255, l = j(a, x, c), f = l in n ? n[l] : n[l] = Q();
      f.rc += a, f.gc += x, f.bc += c, f.cnt++;
    }
    else for (let o = 0; o < r; ++o) {
      let i = t[o], c = i >> 16 & 255, x = i >> 8 & 255, a = i & 255, l = D(a, x, c), f = l in n ? n[l] : n[l] = Q();
      f.rc += a, f.gc += x, f.bc += c, f.cnt++;
    }
    return n;
  }
  function H(t, e, s = {}) {
    let { format: n = "rgb565", clearAlpha: r = true, clearAlphaColor: o = 0, clearAlphaThreshold: i = 0, oneBitAlpha: c = false } = s;
    if (!t || !t.buffer) throw new Error("quantize() expected RGBA Uint8Array data");
    if (!(t instanceof Uint8Array) && !(t instanceof Uint8ClampedArray)) throw new Error("quantize() expected RGBA Uint8Array data");
    let x = new Uint32Array(t.buffer), a = s.useSqrt !== false, l = n === "rgba4444", f = ut(x, n), g = f.length, h2 = g - 1, b = new Uint32Array(g + 1);
    for (var w = 0, u = 0; u < g; ++u) {
      let C = f[u];
      if (C != null) {
        var _ = 1 / C.cnt;
        l && (C.ac *= _), C.rc *= _, C.gc *= _, C.bc *= _, f[w++] = C;
      }
    }
    T(e) / w < 0.022 && (a = false);
    for (var u = 0; u < w - 1; ++u) f[u].fw = u + 1, f[u + 1].bk = u, a && (f[u].cnt = Math.sqrt(f[u].cnt));
    a && (f[u].cnt = Math.sqrt(f[u].cnt));
    var k, B, p;
    for (u = 0; u < w; ++u) {
      tt(f, u, false);
      var A = f[u].err;
      for (B = ++b[0]; B > 1 && (p = B >> 1, !(f[k = b[p]].err <= A)); B = p) b[B] = k;
      b[B] = u;
    }
    var z = w - e;
    for (u = 0; u < z; ) {
      for (var d; ; ) {
        var I = b[1];
        if (d = f[I], d.tm >= d.mtm && f[d.nn].mtm <= d.tm) break;
        d.mtm == h2 ? I = b[1] = b[b[0]--] : (tt(f, I, false), d.tm = u);
        var A = f[I].err;
        for (B = 1; (p = B + B) <= b[0] && (p < b[0] && f[b[p]].err > f[b[p + 1]].err && p++, !(A <= f[k = b[p]].err)); B = p) b[B] = k;
        b[B] = I;
      }
      var y = f[d.nn], m = d.cnt, v = y.cnt, _ = 1 / (m + v);
      l && (d.ac = _ * (m * d.ac + v * y.ac)), d.rc = _ * (m * d.rc + v * y.rc), d.gc = _ * (m * d.gc + v * y.gc), d.bc = _ * (m * d.bc + v * y.bc), d.cnt += y.cnt, d.mtm = ++u, f[y.bk].fw = y.fw, f[y.fw].bk = y.bk, y.mtm = h2;
    }
    let M = [];
    var V = 0;
    for (u = 0; ; ++V) {
      let L = R(Math.round(f[u].rc), 0, 255), C = R(Math.round(f[u].gc), 0, 255), Y = R(Math.round(f[u].bc), 0, 255), E = 255;
      if (l) {
        if (E = R(Math.round(f[u].ac), 0, 255), c) {
          let st = typeof c == "number" ? c : 127;
          E = E <= st ? 0 : 255;
        }
        r && E <= i && (L = C = Y = o, E = 0);
      }
      let K = l ? [L, C, Y, E] : [L, C, Y];
      if (xt(M, K) || M.push(K), (u = f[u].fw) == 0) break;
    }
    return M;
  }
  function xt(t, e) {
    for (let s = 0; s < t.length; s++) {
      let n = t[s], r = n[0] === e[0] && n[1] === e[1] && n[2] === e[2], o = n.length >= 4 && e.length >= 4 ? n[3] === e[3] : true;
      if (r && o) return true;
    }
    return false;
  }
  function nt(t, e, s = "rgb565") {
    if (!t || !t.buffer) throw new Error("quantize() expected RGBA Uint8Array data");
    if (!(t instanceof Uint8Array) && !(t instanceof Uint8ClampedArray)) throw new Error("quantize() expected RGBA Uint8Array data");
    if (e.length > 256) throw new Error("applyPalette() only works with 256 colors or less");
    let n = new Uint32Array(t.buffer), r = n.length, o = s === "rgb444" ? 4096 : 65536, i = new Uint8Array(r), c = new Array(o), x = s === "rgba4444";
    if (s === "rgba4444") for (let a = 0; a < r; a++) {
      let l = n[a], f = l >> 24 & 255, g = l >> 16 & 255, h2 = l >> 8 & 255, b = l & 255, w = G(b, h2, g, f), _ = w in c ? c[w] : c[w] = gt(b, h2, g, f, e);
      i[a] = _;
    }
    else {
      let a = s === "rgb444" ? j : D;
      for (let l = 0; l < r; l++) {
        let f = n[l], g = f >> 16 & 255, h2 = f >> 8 & 255, b = f & 255, w = a(b, h2, g), _ = w in c ? c[w] : c[w] = bt(b, h2, g, e);
        i[l] = _;
      }
    }
    return i;
  }
  function gt(t, e, s, n, r) {
    let o = 0, i = 1e100;
    for (let c = 0; c < r.length; c++) {
      let x = r[c], a = x[3], l = q(a - n);
      if (l > i) continue;
      let f = x[0];
      if (l += q(f - t), l > i) continue;
      let g = x[1];
      if (l += q(g - e), l > i) continue;
      let h2 = x[2];
      l += q(h2 - s), !(l > i) && (i = l, o = c);
    }
    return o;
  }
  function bt(t, e, s, n) {
    let r = 0, o = 1e100;
    for (let i = 0; i < n.length; i++) {
      let c = n[i], x = c[0], a = q(x - t);
      if (a > o) continue;
      let l = c[1];
      if (a += q(l - e), a > o) continue;
      let f = c[2];
      a += q(f - s), !(a > o) && (o = a, r = i);
    }
    return r;
  }
  function q(t) {
    return t * t;
  }
  function ct(t = {}) {
    let { initialCapacity: e = 4096, auto: s = true } = t, n = F(e), r = 5003, o = new Uint8Array(256), i = new Int32Array(r), c = new Int32Array(r), x = false;
    return { reset() {
      n.reset(), x = false;
    }, finish() {
      n.writeByte(X.trailer);
    }, bytes() {
      return n.bytes();
    }, bytesView() {
      return n.bytesView();
    }, get buffer() {
      return n.buffer;
    }, get stream() {
      return n;
    }, writeHeader: a, writeFrame(l, f, g, h2 = {}) {
      let { transparent: b = false, transparentIndex: w = 0, delay: _ = 0, palette: u = null, repeat: k = 0, colorDepth: B = 8, dispose: p = -1 } = h2, A = false;
      if (s ? x || (A = true, a(), x = true) : A = Boolean(h2.first), f = Math.max(0, Math.floor(f)), g = Math.max(0, Math.floor(g)), A) {
        if (!u) throw new Error("First frame must include a { palette } option");
        pt(n, f, g, u, B), it(n, u), k >= 0 && dt(n, k);
      }
      let z = Math.round(_ / 10);
      wt(n, p, z, b, w);
      let d = Boolean(u) && !A;
      ht(n, f, g, d ? u : null), d && it(n, u), yt(n, l, f, g, B, o, i, c);
    } };
    function a() {
      ft(n, "GIF89a");
    }
  }
  function wt(t, e, s, n, r) {
    t.writeByte(33), t.writeByte(249), t.writeByte(4), r < 0 && (r = 0, n = false);
    var o, i;
    n ? (o = 1, i = 2) : (o = 0, i = 0), e >= 0 && (i = e & 7), i <<= 2;
    let c = 0;
    t.writeByte(0 | i | c | o), S(t, s), t.writeByte(r || 0), t.writeByte(0);
  }
  function pt(t, e, s, n, r = 8) {
    let o = 1, i = 0, c = Z(n.length) - 1, x = o << 7 | r - 1 << 4 | i << 3 | c, a = 0, l = 0;
    S(t, e), S(t, s), t.writeBytes([x, a, l]);
  }
  function dt(t, e) {
    t.writeByte(33), t.writeByte(255), t.writeByte(11), ft(t, "NETSCAPE2.0"), t.writeByte(3), t.writeByte(1), S(t, e), t.writeByte(0);
  }
  function it(t, e) {
    let s = 1 << Z(e.length);
    for (let n = 0; n < s; n++) {
      let r = [0, 0, 0];
      n < e.length && (r = e[n]), t.writeByte(r[0]), t.writeByte(r[1]), t.writeByte(r[2]);
    }
  }
  function ht(t, e, s, n) {
    if (t.writeByte(44), S(t, 0), S(t, 0), S(t, e), S(t, s), n) {
      let r = 0, o = 0, i = Z(n.length) - 1;
      t.writeByte(128 | r | o | 0 | i);
    } else t.writeByte(0);
  }
  function yt(t, e, s, n, r = 8, o, i, c) {
    $(s, n, e, r, t, o, i, c);
  }
  function S(t, e) {
    t.writeByte(e & 255), t.writeByte(e >> 8 & 255);
  }
  function ft(t, e) {
    for (var s = 0; s < e.length; s++) t.writeByte(e.charCodeAt(s));
  }
  function Z(t) {
    return Math.max(Math.ceil(Math.log2(t)), 1);
  }

  // libs/mp4-muxer.js
  var __accessCheck = (obj, member, msg) => {
    if (!member.has(obj))
      throw TypeError("Cannot " + msg);
  };
  var __privateGet = (obj, member, getter) => {
    __accessCheck(obj, member, "read from private field");
    return getter ? getter.call(obj) : member.get(obj);
  };
  var __privateAdd = (obj, member, value) => {
    if (member.has(obj))
      throw TypeError("Cannot add the same private member more than once");
    member instanceof WeakSet ? member.add(obj) : member.set(obj, value);
  };
  var __privateSet = (obj, member, value, setter) => {
    __accessCheck(obj, member, "write to private field");
    setter ? setter.call(obj, value) : member.set(obj, value);
    return value;
  };
  var __privateWrapper = (obj, member, setter, getter) => ({
    set _(value) {
      __privateSet(obj, member, value, setter);
    },
    get _() {
      return __privateGet(obj, member, getter);
    }
  });
  var __privateMethod = (obj, member, method) => {
    __accessCheck(obj, member, "access private method");
    return method;
  };
  var bytes = new Uint8Array(8);
  var view = new DataView(bytes.buffer);
  var u8 = (value) => {
    return [(value % 256 + 256) % 256];
  };
  var u16 = (value) => {
    view.setUint16(0, value, false);
    return [bytes[0], bytes[1]];
  };
  var i16 = (value) => {
    view.setInt16(0, value, false);
    return [bytes[0], bytes[1]];
  };
  var u24 = (value) => {
    view.setUint32(0, value, false);
    return [bytes[1], bytes[2], bytes[3]];
  };
  var u32 = (value) => {
    view.setUint32(0, value, false);
    return [bytes[0], bytes[1], bytes[2], bytes[3]];
  };
  var i32 = (value) => {
    view.setInt32(0, value, false);
    return [bytes[0], bytes[1], bytes[2], bytes[3]];
  };
  var u64 = (value) => {
    view.setUint32(0, Math.floor(value / 2 ** 32), false);
    view.setUint32(4, value, false);
    return [bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7]];
  };
  var fixed_8_8 = (value) => {
    view.setInt16(0, 2 ** 8 * value, false);
    return [bytes[0], bytes[1]];
  };
  var fixed_16_16 = (value) => {
    view.setInt32(0, 2 ** 16 * value, false);
    return [bytes[0], bytes[1], bytes[2], bytes[3]];
  };
  var fixed_2_30 = (value) => {
    view.setInt32(0, 2 ** 30 * value, false);
    return [bytes[0], bytes[1], bytes[2], bytes[3]];
  };
  var ascii = (text, nullTerminated = false) => {
    let bytes2 = Array(text.length).fill(null).map((_, i) => text.charCodeAt(i));
    if (nullTerminated)
      bytes2.push(0);
    return bytes2;
  };
  var last = (arr) => {
    return arr && arr[arr.length - 1];
  };
  var lastPresentedSample = (samples) => {
    let result = void 0;
    for (let sample of samples) {
      if (!result || sample.presentationTimestamp > result.presentationTimestamp) {
        result = sample;
      }
    }
    return result;
  };
  var intoTimescale = (timeInSeconds, timescale, round = true) => {
    let value = timeInSeconds * timescale;
    return round ? Math.round(value) : value;
  };
  var rotationMatrix = (rotationInDegrees) => {
    let theta = rotationInDegrees * (Math.PI / 180);
    let cosTheta = Math.cos(theta);
    let sinTheta = Math.sin(theta);
    return [
      cosTheta,
      sinTheta,
      0,
      -sinTheta,
      cosTheta,
      0,
      0,
      0,
      1
    ];
  };
  var IDENTITY_MATRIX = rotationMatrix(0);
  var matrixToBytes = (matrix) => {
    return [
      fixed_16_16(matrix[0]),
      fixed_16_16(matrix[1]),
      fixed_2_30(matrix[2]),
      fixed_16_16(matrix[3]),
      fixed_16_16(matrix[4]),
      fixed_2_30(matrix[5]),
      fixed_16_16(matrix[6]),
      fixed_16_16(matrix[7]),
      fixed_2_30(matrix[8])
    ];
  };
  var deepClone = (x) => {
    if (!x)
      return x;
    if (typeof x !== "object")
      return x;
    if (Array.isArray(x))
      return x.map(deepClone);
    return Object.fromEntries(Object.entries(x).map(([key, value]) => [key, deepClone(value)]));
  };
  var isU32 = (value) => {
    return value >= 0 && value < 2 ** 32;
  };
  var box = (type, contents, children) => ({
    type,
    contents: contents && new Uint8Array(contents.flat(10)),
    children
  });
  var fullBox = (type, version, flags, contents, children) => box(
    type,
    [u8(version), u24(flags), contents ?? []],
    children
  );
  var ftyp = (details) => {
    let minorVersion = 512;
    if (details.fragmented)
      return box("ftyp", [
        ascii("iso5"),
        // Major brand
        u32(minorVersion),
        // Minor version
        // Compatible brands
        ascii("iso5"),
        ascii("iso6"),
        ascii("mp41")
      ]);
    return box("ftyp", [
      ascii("isom"),
      // Major brand
      u32(minorVersion),
      // Minor version
      // Compatible brands
      ascii("isom"),
      details.holdsAvc ? ascii("avc1") : [],
      ascii("mp41")
    ]);
  };
  var mdat = (reserveLargeSize) => ({ type: "mdat", largeSize: reserveLargeSize });
  var free = (size) => ({ type: "free", size });
  var moov = (tracks, creationTime, fragmented = false) => box("moov", null, [
    mvhd(creationTime, tracks),
    ...tracks.map((x) => trak(x, creationTime)),
    fragmented ? mvex(tracks) : null
  ]);
  var mvhd = (creationTime, tracks) => {
    let duration = intoTimescale(Math.max(
      0,
      ...tracks.filter((x) => x.samples.length > 0).map((x) => {
        const lastSample = lastPresentedSample(x.samples);
        return lastSample.presentationTimestamp + lastSample.duration;
      })
    ), GLOBAL_TIMESCALE);
    let nextTrackId = Math.max(...tracks.map((x) => x.id)) + 1;
    let needsU64 = !isU32(creationTime) || !isU32(duration);
    let u32OrU64 = needsU64 ? u64 : u32;
    return fullBox("mvhd", +needsU64, 0, [
      u32OrU64(creationTime),
      // Creation time
      u32OrU64(creationTime),
      // Modification time
      u32(GLOBAL_TIMESCALE),
      // Timescale
      u32OrU64(duration),
      // Duration
      fixed_16_16(1),
      // Preferred rate
      fixed_8_8(1),
      // Preferred volume
      Array(10).fill(0),
      // Reserved
      matrixToBytes(IDENTITY_MATRIX),
      // Matrix
      Array(24).fill(0),
      // Pre-defined
      u32(nextTrackId)
      // Next track ID
    ]);
  };
  var trak = (track, creationTime) => box("trak", null, [
    tkhd(track, creationTime),
    mdia(track, creationTime)
  ]);
  var tkhd = (track, creationTime) => {
    let lastSample = lastPresentedSample(track.samples);
    let durationInGlobalTimescale = intoTimescale(
      lastSample ? lastSample.presentationTimestamp + lastSample.duration : 0,
      GLOBAL_TIMESCALE
    );
    let needsU64 = !isU32(creationTime) || !isU32(durationInGlobalTimescale);
    let u32OrU64 = needsU64 ? u64 : u32;
    let matrix;
    if (track.info.type === "video") {
      matrix = typeof track.info.rotation === "number" ? rotationMatrix(track.info.rotation) : track.info.rotation;
    } else {
      matrix = IDENTITY_MATRIX;
    }
    return fullBox("tkhd", +needsU64, 3, [
      u32OrU64(creationTime),
      // Creation time
      u32OrU64(creationTime),
      // Modification time
      u32(track.id),
      // Track ID
      u32(0),
      // Reserved
      u32OrU64(durationInGlobalTimescale),
      // Duration
      Array(8).fill(0),
      // Reserved
      u16(0),
      // Layer
      u16(0),
      // Alternate group
      fixed_8_8(track.info.type === "audio" ? 1 : 0),
      // Volume
      u16(0),
      // Reserved
      matrixToBytes(matrix),
      // Matrix
      fixed_16_16(track.info.type === "video" ? track.info.width : 0),
      // Track width
      fixed_16_16(track.info.type === "video" ? track.info.height : 0)
      // Track height
    ]);
  };
  var mdia = (track, creationTime) => box("mdia", null, [
    mdhd(track, creationTime),
    hdlr(track.info.type === "video" ? "vide" : "soun"),
    minf(track)
  ]);
  var mdhd = (track, creationTime) => {
    let lastSample = lastPresentedSample(track.samples);
    let localDuration = intoTimescale(
      lastSample ? lastSample.presentationTimestamp + lastSample.duration : 0,
      track.timescale
    );
    let needsU64 = !isU32(creationTime) || !isU32(localDuration);
    let u32OrU64 = needsU64 ? u64 : u32;
    return fullBox("mdhd", +needsU64, 0, [
      u32OrU64(creationTime),
      // Creation time
      u32OrU64(creationTime),
      // Modification time
      u32(track.timescale),
      // Timescale
      u32OrU64(localDuration),
      // Duration
      u16(21956),
      // Language ("und", undetermined)
      u16(0)
      // Quality
    ]);
  };
  var hdlr = (componentSubtype) => fullBox("hdlr", 0, 0, [
    ascii("mhlr"),
    // Component type
    ascii(componentSubtype),
    // Component subtype
    u32(0),
    // Component manufacturer
    u32(0),
    // Component flags
    u32(0),
    // Component flags mask
    ascii("mp4-muxer-hdlr", true)
    // Component name
  ]);
  var minf = (track) => box("minf", null, [
    track.info.type === "video" ? vmhd() : smhd(),
    dinf(),
    stbl(track)
  ]);
  var vmhd = () => fullBox("vmhd", 0, 1, [
    u16(0),
    // Graphics mode
    u16(0),
    // Opcolor R
    u16(0),
    // Opcolor G
    u16(0)
    // Opcolor B
  ]);
  var smhd = () => fullBox("smhd", 0, 0, [
    u16(0),
    // Balance
    u16(0)
    // Reserved
  ]);
  var dinf = () => box("dinf", null, [
    dref()
  ]);
  var dref = () => fullBox("dref", 0, 0, [
    u32(1)
    // Entry count
  ], [
    url()
  ]);
  var url = () => fullBox("url ", 0, 1);
  var stbl = (track) => {
    const needsCtts = track.compositionTimeOffsetTable.length > 1 || track.compositionTimeOffsetTable.some((x) => x.sampleCompositionTimeOffset !== 0);
    return box("stbl", null, [
      stsd(track),
      stts(track),
      stss(track),
      stsc(track),
      stsz(track),
      stco(track),
      needsCtts ? ctts(track) : null
    ]);
  };
  var stsd = (track) => fullBox("stsd", 0, 0, [
    u32(1)
    // Entry count
  ], [
    track.info.type === "video" ? videoSampleDescription(
      VIDEO_CODEC_TO_BOX_NAME[track.info.codec],
      track
    ) : soundSampleDescription(
      AUDIO_CODEC_TO_BOX_NAME[track.info.codec],
      track
    )
  ]);
  var videoSampleDescription = (compressionType, track) => box(compressionType, [
    Array(6).fill(0),
    // Reserved
    u16(1),
    // Data reference index
    u16(0),
    // Pre-defined
    u16(0),
    // Reserved
    Array(12).fill(0),
    // Pre-defined
    u16(track.info.width),
    // Width
    u16(track.info.height),
    // Height
    u32(4718592),
    // Horizontal resolution
    u32(4718592),
    // Vertical resolution
    u32(0),
    // Reserved
    u16(1),
    // Frame count
    Array(32).fill(0),
    // Compressor name
    u16(24),
    // Depth
    i16(65535)
    // Pre-defined
  ], [
    VIDEO_CODEC_TO_CONFIGURATION_BOX[track.info.codec](track),
    track.info.decoderConfig.colorSpace ? colr(track) : null
  ]);
  var COLOR_PRIMARIES_MAP = {
    "bt709": 1,
    // ITU-R BT.709
    "bt470bg": 5,
    // ITU-R BT.470BG
    "smpte170m": 6
    // ITU-R BT.601 525 - SMPTE 170M
  };
  var TRANSFER_CHARACTERISTICS_MAP = {
    "bt709": 1,
    // ITU-R BT.709
    "smpte170m": 6,
    // SMPTE 170M
    "iec61966-2-1": 13
    // IEC 61966-2-1
  };
  var MATRIX_COEFFICIENTS_MAP = {
    "rgb": 0,
    // Identity
    "bt709": 1,
    // ITU-R BT.709
    "bt470bg": 5,
    // ITU-R BT.470BG
    "smpte170m": 6
    // SMPTE 170M
  };
  var colr = (track) => box("colr", [
    ascii("nclx"),
    // Colour type
    u16(COLOR_PRIMARIES_MAP[track.info.decoderConfig.colorSpace.primaries]),
    // Colour primaries
    u16(TRANSFER_CHARACTERISTICS_MAP[track.info.decoderConfig.colorSpace.transfer]),
    // Transfer characteristics
    u16(MATRIX_COEFFICIENTS_MAP[track.info.decoderConfig.colorSpace.matrix]),
    // Matrix coefficients
    u8((track.info.decoderConfig.colorSpace.fullRange ? 1 : 0) << 7)
    // Full range flag
  ]);
  var avcC = (track) => track.info.decoderConfig && box("avcC", [
    // For AVC, description is an AVCDecoderConfigurationRecord, so nothing else to do here
    ...new Uint8Array(track.info.decoderConfig.description)
  ]);
  var hvcC = (track) => track.info.decoderConfig && box("hvcC", [
    // For HEVC, description is a HEVCDecoderConfigurationRecord, so nothing else to do here
    ...new Uint8Array(track.info.decoderConfig.description)
  ]);
  var vpcC = (track) => {
    if (!track.info.decoderConfig) {
      return null;
    }
    let decoderConfig = track.info.decoderConfig;
    if (!decoderConfig.colorSpace) {
      throw new Error(`'colorSpace' is required in the decoder config for VP9.`);
    }
    let parts = decoderConfig.codec.split(".");
    let profile = Number(parts[1]);
    let level = Number(parts[2]);
    let bitDepth = Number(parts[3]);
    let chromaSubsampling = 0;
    let thirdByte = (bitDepth << 4) + (chromaSubsampling << 1) + Number(decoderConfig.colorSpace.fullRange);
    let colourPrimaries = 2;
    let transferCharacteristics = 2;
    let matrixCoefficients = 2;
    return fullBox("vpcC", 1, 0, [
      u8(profile),
      // Profile
      u8(level),
      // Level
      u8(thirdByte),
      // Bit depth, chroma subsampling, full range
      u8(colourPrimaries),
      // Colour primaries
      u8(transferCharacteristics),
      // Transfer characteristics
      u8(matrixCoefficients),
      // Matrix coefficients
      u16(0)
      // Codec initialization data size
    ]);
  };
  var av1C = () => {
    let marker = 1;
    let version = 1;
    let firstByte = (marker << 7) + version;
    return box("av1C", [
      firstByte,
      0,
      0,
      0
    ]);
  };
  var soundSampleDescription = (compressionType, track) => box(compressionType, [
    Array(6).fill(0),
    // Reserved
    u16(1),
    // Data reference index
    u16(0),
    // Version
    u16(0),
    // Revision level
    u32(0),
    // Vendor
    u16(track.info.numberOfChannels),
    // Number of channels
    u16(16),
    // Sample size (bits)
    u16(0),
    // Compression ID
    u16(0),
    // Packet size
    fixed_16_16(track.info.sampleRate)
    // Sample rate
  ], [
    AUDIO_CODEC_TO_CONFIGURATION_BOX[track.info.codec](track)
  ]);
  var esds = (track) => {
    let description = new Uint8Array(track.info.decoderConfig.description);
    return fullBox("esds", 0, 0, [
      // https://stackoverflow.com/a/54803118
      u32(58753152),
      // TAG(3) = Object Descriptor ([2])
      u8(32 + description.byteLength),
      // length of this OD (which includes the next 2 tags)
      u16(1),
      // ES_ID = 1
      u8(0),
      // flags etc = 0
      u32(75530368),
      // TAG(4) = ES Descriptor ([2]) embedded in above OD
      u8(18 + description.byteLength),
      // length of this ESD
      u8(64),
      // MPEG-4 Audio
      u8(21),
      // stream type(6bits)=5 audio, flags(2bits)=1
      u24(0),
      // 24bit buffer size
      u32(130071),
      // max bitrate
      u32(130071),
      // avg bitrate
      u32(92307584),
      // TAG(5) = ASC ([2],[3]) embedded in above OD
      u8(description.byteLength),
      // length
      ...description,
      u32(109084800),
      // TAG(6)
      u8(1),
      // length
      u8(2)
      // data
    ]);
  };
  var dOps = (track) => {
    let preskip = 3840;
    let gain = 0;
    const description = track.info.decoderConfig?.description;
    if (description) {
      if (description.byteLength < 18) {
        throw new TypeError("Invalid decoder description provided for Opus; must be at least 18 bytes long.");
      }
      const view2 = ArrayBuffer.isView(description) ? new DataView(description.buffer, description.byteOffset, description.byteLength) : new DataView(description);
      preskip = view2.getUint16(10, true);
      gain = view2.getInt16(14, true);
    }
    return box("dOps", [
      u8(0),
      // Version
      u8(track.info.numberOfChannels),
      // OutputChannelCount
      u16(preskip),
      u32(track.info.sampleRate),
      // InputSampleRate
      fixed_8_8(gain),
      // OutputGain
      u8(0)
      // ChannelMappingFamily
    ]);
  };
  var stts = (track) => {
    return fullBox("stts", 0, 0, [
      u32(track.timeToSampleTable.length),
      // Number of entries
      track.timeToSampleTable.map((x) => [
        // Time-to-sample table
        u32(x.sampleCount),
        // Sample count
        u32(x.sampleDelta)
        // Sample duration
      ])
    ]);
  };
  var stss = (track) => {
    if (track.samples.every((x) => x.type === "key"))
      return null;
    let keySamples = [...track.samples.entries()].filter(([, sample]) => sample.type === "key");
    return fullBox("stss", 0, 0, [
      u32(keySamples.length),
      // Number of entries
      keySamples.map(([index]) => u32(index + 1))
      // Sync sample table
    ]);
  };
  var stsc = (track) => {
    return fullBox("stsc", 0, 0, [
      u32(track.compactlyCodedChunkTable.length),
      // Number of entries
      track.compactlyCodedChunkTable.map((x) => [
        // Sample-to-chunk table
        u32(x.firstChunk),
        // First chunk
        u32(x.samplesPerChunk),
        // Samples per chunk
        u32(1)
        // Sample description index
      ])
    ]);
  };
  var stsz = (track) => fullBox("stsz", 0, 0, [
    u32(0),
    // Sample size (0 means non-constant size)
    u32(track.samples.length),
    // Number of entries
    track.samples.map((x) => u32(x.size))
    // Sample size table
  ]);
  var stco = (track) => {
    if (track.finalizedChunks.length > 0 && last(track.finalizedChunks).offset >= 2 ** 32) {
      return fullBox("co64", 0, 0, [
        u32(track.finalizedChunks.length),
        // Number of entries
        track.finalizedChunks.map((x) => u64(x.offset))
        // Chunk offset table
      ]);
    }
    return fullBox("stco", 0, 0, [
      u32(track.finalizedChunks.length),
      // Number of entries
      track.finalizedChunks.map((x) => u32(x.offset))
      // Chunk offset table
    ]);
  };
  var ctts = (track) => {
    return fullBox("ctts", 0, 0, [
      u32(track.compositionTimeOffsetTable.length),
      // Number of entries
      track.compositionTimeOffsetTable.map((x) => [
        // Time-to-sample table
        u32(x.sampleCount),
        // Sample count
        u32(x.sampleCompositionTimeOffset)
        // Sample offset
      ])
    ]);
  };
  var mvex = (tracks) => {
    return box("mvex", null, tracks.map(trex));
  };
  var trex = (track) => {
    return fullBox("trex", 0, 0, [
      u32(track.id),
      // Track ID
      u32(1),
      // Default sample description index
      u32(0),
      // Default sample duration
      u32(0),
      // Default sample size
      u32(0)
      // Default sample flags
    ]);
  };
  var moof = (sequenceNumber, tracks) => {
    return box("moof", null, [
      mfhd(sequenceNumber),
      ...tracks.map(traf)
    ]);
  };
  var mfhd = (sequenceNumber) => {
    return fullBox("mfhd", 0, 0, [
      u32(sequenceNumber)
      // Sequence number
    ]);
  };
  var fragmentSampleFlags = (sample) => {
    let byte1 = 0;
    let byte2 = 0;
    let byte3 = 0;
    let byte4 = 0;
    let sampleIsDifferenceSample = sample.type === "delta";
    byte2 |= +sampleIsDifferenceSample;
    if (sampleIsDifferenceSample) {
      byte1 |= 1;
    } else {
      byte1 |= 2;
    }
    return byte1 << 24 | byte2 << 16 | byte3 << 8 | byte4;
  };
  var traf = (track) => {
    return box("traf", null, [
      tfhd(track),
      tfdt(track),
      trun(track)
    ]);
  };
  var tfhd = (track) => {
    let tfFlags = 0;
    tfFlags |= 8;
    tfFlags |= 16;
    tfFlags |= 32;
    tfFlags |= 131072;
    let referenceSample = track.currentChunk.samples[1] ?? track.currentChunk.samples[0];
    let referenceSampleInfo = {
      duration: referenceSample.timescaleUnitsToNextSample,
      size: referenceSample.size,
      flags: fragmentSampleFlags(referenceSample)
    };
    return fullBox("tfhd", 0, tfFlags, [
      u32(track.id),
      // Track ID
      u32(referenceSampleInfo.duration),
      // Default sample duration
      u32(referenceSampleInfo.size),
      // Default sample size
      u32(referenceSampleInfo.flags)
      // Default sample flags
    ]);
  };
  var tfdt = (track) => {
    return fullBox("tfdt", 1, 0, [
      u64(intoTimescale(track.currentChunk.startTimestamp, track.timescale))
      // Base Media Decode Time
    ]);
  };
  var trun = (track) => {
    let allSampleDurations = track.currentChunk.samples.map((x) => x.timescaleUnitsToNextSample);
    let allSampleSizes = track.currentChunk.samples.map((x) => x.size);
    let allSampleFlags = track.currentChunk.samples.map(fragmentSampleFlags);
    let allSampleCompositionTimeOffsets = track.currentChunk.samples.map((x) => intoTimescale(x.presentationTimestamp - x.decodeTimestamp, track.timescale));
    let uniqueSampleDurations = new Set(allSampleDurations);
    let uniqueSampleSizes = new Set(allSampleSizes);
    let uniqueSampleFlags = new Set(allSampleFlags);
    let uniqueSampleCompositionTimeOffsets = new Set(allSampleCompositionTimeOffsets);
    let firstSampleFlagsPresent = uniqueSampleFlags.size === 2 && allSampleFlags[0] !== allSampleFlags[1];
    let sampleDurationPresent = uniqueSampleDurations.size > 1;
    let sampleSizePresent = uniqueSampleSizes.size > 1;
    let sampleFlagsPresent = !firstSampleFlagsPresent && uniqueSampleFlags.size > 1;
    let sampleCompositionTimeOffsetsPresent = uniqueSampleCompositionTimeOffsets.size > 1 || [...uniqueSampleCompositionTimeOffsets].some((x) => x !== 0);
    let flags = 0;
    flags |= 1;
    flags |= 4 * +firstSampleFlagsPresent;
    flags |= 256 * +sampleDurationPresent;
    flags |= 512 * +sampleSizePresent;
    flags |= 1024 * +sampleFlagsPresent;
    flags |= 2048 * +sampleCompositionTimeOffsetsPresent;
    return fullBox("trun", 1, flags, [
      u32(track.currentChunk.samples.length),
      // Sample count
      u32(track.currentChunk.offset - track.currentChunk.moofOffset || 0),
      // Data offset
      firstSampleFlagsPresent ? u32(allSampleFlags[0]) : [],
      track.currentChunk.samples.map((_, i) => [
        sampleDurationPresent ? u32(allSampleDurations[i]) : [],
        // Sample duration
        sampleSizePresent ? u32(allSampleSizes[i]) : [],
        // Sample size
        sampleFlagsPresent ? u32(allSampleFlags[i]) : [],
        // Sample flags
        // Sample composition time offsets
        sampleCompositionTimeOffsetsPresent ? i32(allSampleCompositionTimeOffsets[i]) : []
      ])
    ]);
  };
  var mfra = (tracks) => {
    return box("mfra", null, [
      ...tracks.map(tfra),
      mfro()
    ]);
  };
  var tfra = (track, trackIndex) => {
    let version = 1;
    return fullBox("tfra", version, 0, [
      u32(track.id),
      // Track ID
      u32(63),
      // This specifies that traf number, trun number and sample number are 32-bit ints
      u32(track.finalizedChunks.length),
      // Number of entries
      track.finalizedChunks.map((chunk) => [
        u64(intoTimescale(chunk.startTimestamp, track.timescale)),
        // Time
        u64(chunk.moofOffset),
        // moof offset
        u32(trackIndex + 1),
        // traf number
        u32(1),
        // trun number
        u32(1)
        // Sample number
      ])
    ]);
  };
  var mfro = () => {
    return fullBox("mfro", 0, 0, [
      // This value needs to be overwritten manually from the outside, where the actual size of the enclosing mfra box
      // is known
      u32(0)
      // Size
    ]);
  };
  var VIDEO_CODEC_TO_BOX_NAME = {
    "avc": "avc1",
    "hevc": "hvc1",
    "vp9": "vp09",
    "av1": "av01"
  };
  var VIDEO_CODEC_TO_CONFIGURATION_BOX = {
    "avc": avcC,
    "hevc": hvcC,
    "vp9": vpcC,
    "av1": av1C
  };
  var AUDIO_CODEC_TO_BOX_NAME = {
    "aac": "mp4a",
    "opus": "Opus"
  };
  var AUDIO_CODEC_TO_CONFIGURATION_BOX = {
    "aac": esds,
    "opus": dOps
  };
  var Target = class {
  };
  var ArrayBufferTarget = class extends Target {
    constructor() {
      super(...arguments);
      this.buffer = null;
    }
  };
  var StreamTarget = class extends Target {
    constructor(options) {
      super();
      this.options = options;
      if (typeof options !== "object") {
        throw new TypeError("StreamTarget requires an options object to be passed to its constructor.");
      }
      if (options.onData) {
        if (typeof options.onData !== "function") {
          throw new TypeError("options.onData, when provided, must be a function.");
        }
        if (options.onData.length < 2) {
          throw new TypeError(
            "options.onData, when provided, must be a function that takes in at least two arguments (data and position). Ignoring the position argument, which specifies the byte offset at which the data is to be written, can lead to broken outputs."
          );
        }
      }
      if (options.chunked !== void 0 && typeof options.chunked !== "boolean") {
        throw new TypeError("options.chunked, when provided, must be a boolean.");
      }
      if (options.chunkSize !== void 0 && (!Number.isInteger(options.chunkSize) || options.chunkSize < 1024)) {
        throw new TypeError("options.chunkSize, when provided, must be an integer and not smaller than 1024.");
      }
    }
  };
  var FileSystemWritableFileStreamTarget = class extends Target {
    constructor(stream, options) {
      super();
      this.stream = stream;
      this.options = options;
      if (!(stream instanceof FileSystemWritableFileStream)) {
        throw new TypeError("FileSystemWritableFileStreamTarget requires a FileSystemWritableFileStream instance.");
      }
      if (options !== void 0 && typeof options !== "object") {
        throw new TypeError("FileSystemWritableFileStreamTarget's options, when provided, must be an object.");
      }
      if (options) {
        if (options.chunkSize !== void 0 && (!Number.isInteger(options.chunkSize) || options.chunkSize <= 0)) {
          throw new TypeError("options.chunkSize, when provided, must be a positive integer");
        }
      }
    }
  };
  var _helper;
  var _helperView;
  var Writer = class {
    constructor() {
      this.pos = 0;
      __privateAdd(this, _helper, new Uint8Array(8));
      __privateAdd(this, _helperView, new DataView(__privateGet(this, _helper).buffer));
      this.offsets = /* @__PURE__ */ new WeakMap();
    }
    /** Sets the current position for future writes to a new one. */
    seek(newPos) {
      this.pos = newPos;
    }
    writeU32(value) {
      __privateGet(this, _helperView).setUint32(0, value, false);
      this.write(__privateGet(this, _helper).subarray(0, 4));
    }
    writeU64(value) {
      __privateGet(this, _helperView).setUint32(0, Math.floor(value / 2 ** 32), false);
      __privateGet(this, _helperView).setUint32(4, value, false);
      this.write(__privateGet(this, _helper).subarray(0, 8));
    }
    writeAscii(text) {
      for (let i = 0; i < text.length; i++) {
        __privateGet(this, _helperView).setUint8(i % 8, text.charCodeAt(i));
        if (i % 8 === 7)
          this.write(__privateGet(this, _helper));
      }
      if (text.length % 8 !== 0) {
        this.write(__privateGet(this, _helper).subarray(0, text.length % 8));
      }
    }
    writeBox(box2) {
      this.offsets.set(box2, this.pos);
      if (box2.contents && !box2.children) {
        this.writeBoxHeader(box2, box2.size ?? box2.contents.byteLength + 8);
        this.write(box2.contents);
      } else {
        let startPos = this.pos;
        this.writeBoxHeader(box2, 0);
        if (box2.contents)
          this.write(box2.contents);
        if (box2.children) {
          for (let child of box2.children)
            if (child)
              this.writeBox(child);
        }
        let endPos = this.pos;
        let size = box2.size ?? endPos - startPos;
        this.seek(startPos);
        this.writeBoxHeader(box2, size);
        this.seek(endPos);
      }
    }
    writeBoxHeader(box2, size) {
      this.writeU32(box2.largeSize ? 1 : size);
      this.writeAscii(box2.type);
      if (box2.largeSize)
        this.writeU64(size);
    }
    measureBoxHeader(box2) {
      return 8 + (box2.largeSize ? 8 : 0);
    }
    patchBox(box2) {
      let endPos = this.pos;
      this.seek(this.offsets.get(box2));
      this.writeBox(box2);
      this.seek(endPos);
    }
    measureBox(box2) {
      if (box2.contents && !box2.children) {
        let headerSize = this.measureBoxHeader(box2);
        return headerSize + box2.contents.byteLength;
      } else {
        let result = this.measureBoxHeader(box2);
        if (box2.contents)
          result += box2.contents.byteLength;
        if (box2.children) {
          for (let child of box2.children)
            if (child)
              result += this.measureBox(child);
        }
        return result;
      }
    }
  };
  _helper = /* @__PURE__ */ new WeakMap();
  _helperView = /* @__PURE__ */ new WeakMap();
  var _target;
  var _buffer;
  var _bytes;
  var _maxPos;
  var _ensureSize;
  var ensureSize_fn;
  var ArrayBufferTargetWriter = class extends Writer {
    constructor(target) {
      super();
      __privateAdd(this, _ensureSize);
      __privateAdd(this, _target, void 0);
      __privateAdd(this, _buffer, new ArrayBuffer(2 ** 16));
      __privateAdd(this, _bytes, new Uint8Array(__privateGet(this, _buffer)));
      __privateAdd(this, _maxPos, 0);
      __privateSet(this, _target, target);
    }
    write(data) {
      __privateMethod(this, _ensureSize, ensureSize_fn).call(this, this.pos + data.byteLength);
      __privateGet(this, _bytes).set(data, this.pos);
      this.pos += data.byteLength;
      __privateSet(this, _maxPos, Math.max(__privateGet(this, _maxPos), this.pos));
    }
    finalize() {
      __privateMethod(this, _ensureSize, ensureSize_fn).call(this, this.pos);
      __privateGet(this, _target).buffer = __privateGet(this, _buffer).slice(0, Math.max(__privateGet(this, _maxPos), this.pos));
    }
  };
  _target = /* @__PURE__ */ new WeakMap();
  _buffer = /* @__PURE__ */ new WeakMap();
  _bytes = /* @__PURE__ */ new WeakMap();
  _maxPos = /* @__PURE__ */ new WeakMap();
  _ensureSize = /* @__PURE__ */ new WeakSet();
  ensureSize_fn = function(size) {
    let newLength = __privateGet(this, _buffer).byteLength;
    while (newLength < size)
      newLength *= 2;
    if (newLength === __privateGet(this, _buffer).byteLength)
      return;
    let newBuffer = new ArrayBuffer(newLength);
    let newBytes = new Uint8Array(newBuffer);
    newBytes.set(__privateGet(this, _bytes), 0);
    __privateSet(this, _buffer, newBuffer);
    __privateSet(this, _bytes, newBytes);
  };
  var DEFAULT_CHUNK_SIZE = 2 ** 24;
  var MAX_CHUNKS_AT_ONCE = 2;
  var _target2;
  var _sections;
  var _chunked;
  var _chunkSize;
  var _chunks;
  var _writeDataIntoChunks;
  var writeDataIntoChunks_fn;
  var _insertSectionIntoChunk;
  var insertSectionIntoChunk_fn;
  var _createChunk;
  var createChunk_fn;
  var _flushChunks;
  var flushChunks_fn;
  var StreamTargetWriter = class extends Writer {
    constructor(target) {
      super();
      __privateAdd(this, _writeDataIntoChunks);
      __privateAdd(this, _insertSectionIntoChunk);
      __privateAdd(this, _createChunk);
      __privateAdd(this, _flushChunks);
      __privateAdd(this, _target2, void 0);
      __privateAdd(this, _sections, []);
      __privateAdd(this, _chunked, void 0);
      __privateAdd(this, _chunkSize, void 0);
      __privateAdd(this, _chunks, []);
      __privateSet(this, _target2, target);
      __privateSet(this, _chunked, target.options?.chunked ?? false);
      __privateSet(this, _chunkSize, target.options?.chunkSize ?? DEFAULT_CHUNK_SIZE);
    }
    write(data) {
      __privateGet(this, _sections).push({
        data: data.slice(),
        start: this.pos
      });
      this.pos += data.byteLength;
    }
    flush() {
      if (__privateGet(this, _sections).length === 0)
        return;
      let chunks = [];
      let sorted = [...__privateGet(this, _sections)].sort((a, b) => a.start - b.start);
      chunks.push({
        start: sorted[0].start,
        size: sorted[0].data.byteLength
      });
      for (let i = 1; i < sorted.length; i++) {
        let lastChunk = chunks[chunks.length - 1];
        let section = sorted[i];
        if (section.start <= lastChunk.start + lastChunk.size) {
          lastChunk.size = Math.max(lastChunk.size, section.start + section.data.byteLength - lastChunk.start);
        } else {
          chunks.push({
            start: section.start,
            size: section.data.byteLength
          });
        }
      }
      for (let chunk of chunks) {
        chunk.data = new Uint8Array(chunk.size);
        for (let section of __privateGet(this, _sections)) {
          if (chunk.start <= section.start && section.start < chunk.start + chunk.size) {
            chunk.data.set(section.data, section.start - chunk.start);
          }
        }
        if (__privateGet(this, _chunked)) {
          __privateMethod(this, _writeDataIntoChunks, writeDataIntoChunks_fn).call(this, chunk.data, chunk.start);
          __privateMethod(this, _flushChunks, flushChunks_fn).call(this);
        } else {
          __privateGet(this, _target2).options.onData?.(chunk.data, chunk.start);
        }
      }
      __privateGet(this, _sections).length = 0;
    }
    finalize() {
      if (__privateGet(this, _chunked)) {
        __privateMethod(this, _flushChunks, flushChunks_fn).call(this, true);
      }
    }
  };
  _target2 = /* @__PURE__ */ new WeakMap();
  _sections = /* @__PURE__ */ new WeakMap();
  _chunked = /* @__PURE__ */ new WeakMap();
  _chunkSize = /* @__PURE__ */ new WeakMap();
  _chunks = /* @__PURE__ */ new WeakMap();
  _writeDataIntoChunks = /* @__PURE__ */ new WeakSet();
  writeDataIntoChunks_fn = function(data, position) {
    let chunkIndex = __privateGet(this, _chunks).findIndex((x) => x.start <= position && position < x.start + __privateGet(this, _chunkSize));
    if (chunkIndex === -1)
      chunkIndex = __privateMethod(this, _createChunk, createChunk_fn).call(this, position);
    let chunk = __privateGet(this, _chunks)[chunkIndex];
    let relativePosition = position - chunk.start;
    let toWrite = data.subarray(0, Math.min(__privateGet(this, _chunkSize) - relativePosition, data.byteLength));
    chunk.data.set(toWrite, relativePosition);
    let section = {
      start: relativePosition,
      end: relativePosition + toWrite.byteLength
    };
    __privateMethod(this, _insertSectionIntoChunk, insertSectionIntoChunk_fn).call(this, chunk, section);
    if (chunk.written[0].start === 0 && chunk.written[0].end === __privateGet(this, _chunkSize)) {
      chunk.shouldFlush = true;
    }
    if (__privateGet(this, _chunks).length > MAX_CHUNKS_AT_ONCE) {
      for (let i = 0; i < __privateGet(this, _chunks).length - 1; i++) {
        __privateGet(this, _chunks)[i].shouldFlush = true;
      }
      __privateMethod(this, _flushChunks, flushChunks_fn).call(this);
    }
    if (toWrite.byteLength < data.byteLength) {
      __privateMethod(this, _writeDataIntoChunks, writeDataIntoChunks_fn).call(this, data.subarray(toWrite.byteLength), position + toWrite.byteLength);
    }
  };
  _insertSectionIntoChunk = /* @__PURE__ */ new WeakSet();
  insertSectionIntoChunk_fn = function(chunk, section) {
    let low = 0;
    let high = chunk.written.length - 1;
    let index = -1;
    while (low <= high) {
      let mid = Math.floor(low + (high - low + 1) / 2);
      if (chunk.written[mid].start <= section.start) {
        low = mid + 1;
        index = mid;
      } else {
        high = mid - 1;
      }
    }
    chunk.written.splice(index + 1, 0, section);
    if (index === -1 || chunk.written[index].end < section.start)
      index++;
    while (index < chunk.written.length - 1 && chunk.written[index].end >= chunk.written[index + 1].start) {
      chunk.written[index].end = Math.max(chunk.written[index].end, chunk.written[index + 1].end);
      chunk.written.splice(index + 1, 1);
    }
  };
  _createChunk = /* @__PURE__ */ new WeakSet();
  createChunk_fn = function(includesPosition) {
    let start = Math.floor(includesPosition / __privateGet(this, _chunkSize)) * __privateGet(this, _chunkSize);
    let chunk = {
      start,
      data: new Uint8Array(__privateGet(this, _chunkSize)),
      written: [],
      shouldFlush: false
    };
    __privateGet(this, _chunks).push(chunk);
    __privateGet(this, _chunks).sort((a, b) => a.start - b.start);
    return __privateGet(this, _chunks).indexOf(chunk);
  };
  _flushChunks = /* @__PURE__ */ new WeakSet();
  flushChunks_fn = function(force = false) {
    for (let i = 0; i < __privateGet(this, _chunks).length; i++) {
      let chunk = __privateGet(this, _chunks)[i];
      if (!chunk.shouldFlush && !force)
        continue;
      for (let section of chunk.written) {
        __privateGet(this, _target2).options.onData?.(
          chunk.data.subarray(section.start, section.end),
          chunk.start + section.start
        );
      }
      __privateGet(this, _chunks).splice(i--, 1);
    }
  };
  var FileSystemWritableFileStreamTargetWriter = class extends StreamTargetWriter {
    constructor(target) {
      super(new StreamTarget({
        onData: (data, position) => target.stream.write({
          type: "write",
          data,
          position
        }),
        chunked: true,
        chunkSize: target.options?.chunkSize
      }));
    }
  };
  var GLOBAL_TIMESCALE = 1e3;
  var SUPPORTED_VIDEO_CODECS = ["avc", "hevc", "vp9", "av1"];
  var SUPPORTED_AUDIO_CODECS = ["aac", "opus"];
  var TIMESTAMP_OFFSET = 2082844800;
  var FIRST_TIMESTAMP_BEHAVIORS = ["strict", "offset", "cross-track-offset"];
  var _options;
  var _writer;
  var _ftypSize;
  var _mdat;
  var _videoTrack;
  var _audioTrack;
  var _creationTime;
  var _finalizedChunks;
  var _nextFragmentNumber;
  var _videoSampleQueue;
  var _audioSampleQueue;
  var _finalized;
  var _validateOptions;
  var validateOptions_fn;
  var _writeHeader;
  var writeHeader_fn;
  var _computeMoovSizeUpperBound;
  var computeMoovSizeUpperBound_fn;
  var _prepareTracks;
  var prepareTracks_fn;
  var _generateMpeg4AudioSpecificConfig;
  var generateMpeg4AudioSpecificConfig_fn;
  var _createSampleForTrack;
  var createSampleForTrack_fn;
  var _addSampleToTrack;
  var addSampleToTrack_fn;
  var _validateTimestamp;
  var validateTimestamp_fn;
  var _finalizeCurrentChunk;
  var finalizeCurrentChunk_fn;
  var _finalizeFragment;
  var finalizeFragment_fn;
  var _maybeFlushStreamingTargetWriter;
  var maybeFlushStreamingTargetWriter_fn;
  var _ensureNotFinalized;
  var ensureNotFinalized_fn;
  var Muxer = class {
    constructor(options) {
      __privateAdd(this, _validateOptions);
      __privateAdd(this, _writeHeader);
      __privateAdd(this, _computeMoovSizeUpperBound);
      __privateAdd(this, _prepareTracks);
      __privateAdd(this, _generateMpeg4AudioSpecificConfig);
      __privateAdd(this, _createSampleForTrack);
      __privateAdd(this, _addSampleToTrack);
      __privateAdd(this, _validateTimestamp);
      __privateAdd(this, _finalizeCurrentChunk);
      __privateAdd(this, _finalizeFragment);
      __privateAdd(this, _maybeFlushStreamingTargetWriter);
      __privateAdd(this, _ensureNotFinalized);
      __privateAdd(this, _options, void 0);
      __privateAdd(this, _writer, void 0);
      __privateAdd(this, _ftypSize, void 0);
      __privateAdd(this, _mdat, void 0);
      __privateAdd(this, _videoTrack, null);
      __privateAdd(this, _audioTrack, null);
      __privateAdd(this, _creationTime, Math.floor(Date.now() / 1e3) + TIMESTAMP_OFFSET);
      __privateAdd(this, _finalizedChunks, []);
      __privateAdd(this, _nextFragmentNumber, 1);
      __privateAdd(this, _videoSampleQueue, []);
      __privateAdd(this, _audioSampleQueue, []);
      __privateAdd(this, _finalized, false);
      __privateMethod(this, _validateOptions, validateOptions_fn).call(this, options);
      options.video = deepClone(options.video);
      options.audio = deepClone(options.audio);
      options.fastStart = deepClone(options.fastStart);
      this.target = options.target;
      __privateSet(this, _options, {
        firstTimestampBehavior: "strict",
        ...options
      });
      if (options.target instanceof ArrayBufferTarget) {
        __privateSet(this, _writer, new ArrayBufferTargetWriter(options.target));
      } else if (options.target instanceof StreamTarget) {
        __privateSet(this, _writer, new StreamTargetWriter(options.target));
      } else if (options.target instanceof FileSystemWritableFileStreamTarget) {
        __privateSet(this, _writer, new FileSystemWritableFileStreamTargetWriter(options.target));
      } else {
        throw new Error(`Invalid target: ${options.target}`);
      }
      __privateMethod(this, _prepareTracks, prepareTracks_fn).call(this);
      __privateMethod(this, _writeHeader, writeHeader_fn).call(this);
    }
    addVideoChunk(sample, meta, timestamp, compositionTimeOffset) {
      if (!(sample instanceof EncodedVideoChunk)) {
        throw new TypeError("addVideoChunk's first argument (sample) must be of type EncodedVideoChunk.");
      }
      if (meta && typeof meta !== "object") {
        throw new TypeError("addVideoChunk's second argument (meta), when provided, must be an object.");
      }
      if (timestamp !== void 0 && (!Number.isFinite(timestamp) || timestamp < 0)) {
        throw new TypeError(
          "addVideoChunk's third argument (timestamp), when provided, must be a non-negative real number."
        );
      }
      if (compositionTimeOffset !== void 0 && !Number.isFinite(compositionTimeOffset)) {
        throw new TypeError(
          "addVideoChunk's fourth argument (compositionTimeOffset), when provided, must be a real number."
        );
      }
      let data = new Uint8Array(sample.byteLength);
      sample.copyTo(data);
      this.addVideoChunkRaw(
        data,
        sample.type,
        timestamp ?? sample.timestamp,
        sample.duration,
        meta,
        compositionTimeOffset
      );
    }
    addVideoChunkRaw(data, type, timestamp, duration, meta, compositionTimeOffset) {
      if (!(data instanceof Uint8Array)) {
        throw new TypeError("addVideoChunkRaw's first argument (data) must be an instance of Uint8Array.");
      }
      if (type !== "key" && type !== "delta") {
        throw new TypeError("addVideoChunkRaw's second argument (type) must be either 'key' or 'delta'.");
      }
      if (!Number.isFinite(timestamp) || timestamp < 0) {
        throw new TypeError("addVideoChunkRaw's third argument (timestamp) must be a non-negative real number.");
      }
      if (!Number.isFinite(duration) || duration < 0) {
        throw new TypeError("addVideoChunkRaw's fourth argument (duration) must be a non-negative real number.");
      }
      if (meta && typeof meta !== "object") {
        throw new TypeError("addVideoChunkRaw's fifth argument (meta), when provided, must be an object.");
      }
      if (compositionTimeOffset !== void 0 && !Number.isFinite(compositionTimeOffset)) {
        throw new TypeError(
          "addVideoChunkRaw's sixth argument (compositionTimeOffset), when provided, must be a real number."
        );
      }
      __privateMethod(this, _ensureNotFinalized, ensureNotFinalized_fn).call(this);
      if (!__privateGet(this, _options).video)
        throw new Error("No video track declared.");
      if (typeof __privateGet(this, _options).fastStart === "object" && __privateGet(this, _videoTrack).samples.length === __privateGet(this, _options).fastStart.expectedVideoChunks) {
        throw new Error(`Cannot add more video chunks than specified in 'fastStart' (${__privateGet(this, _options).fastStart.expectedVideoChunks}).`);
      }
      let videoSample = __privateMethod(this, _createSampleForTrack, createSampleForTrack_fn).call(this, __privateGet(this, _videoTrack), data, type, timestamp, duration, meta, compositionTimeOffset);
      if (__privateGet(this, _options).fastStart === "fragmented" && __privateGet(this, _audioTrack)) {
        while (__privateGet(this, _audioSampleQueue).length > 0 && __privateGet(this, _audioSampleQueue)[0].decodeTimestamp <= videoSample.decodeTimestamp) {
          let audioSample = __privateGet(this, _audioSampleQueue).shift();
          __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _audioTrack), audioSample);
        }
        if (videoSample.decodeTimestamp <= __privateGet(this, _audioTrack).lastDecodeTimestamp) {
          __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _videoTrack), videoSample);
        } else {
          __privateGet(this, _videoSampleQueue).push(videoSample);
        }
      } else {
        __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _videoTrack), videoSample);
      }
    }
    addAudioChunk(sample, meta, timestamp) {
      if (!(sample instanceof EncodedAudioChunk)) {
        throw new TypeError("addAudioChunk's first argument (sample) must be of type EncodedAudioChunk.");
      }
      if (meta && typeof meta !== "object") {
        throw new TypeError("addAudioChunk's second argument (meta), when provided, must be an object.");
      }
      if (timestamp !== void 0 && (!Number.isFinite(timestamp) || timestamp < 0)) {
        throw new TypeError(
          "addAudioChunk's third argument (timestamp), when provided, must be a non-negative real number."
        );
      }
      let data = new Uint8Array(sample.byteLength);
      sample.copyTo(data);
      this.addAudioChunkRaw(data, sample.type, timestamp ?? sample.timestamp, sample.duration, meta);
    }
    addAudioChunkRaw(data, type, timestamp, duration, meta) {
      if (!(data instanceof Uint8Array)) {
        throw new TypeError("addAudioChunkRaw's first argument (data) must be an instance of Uint8Array.");
      }
      if (type !== "key" && type !== "delta") {
        throw new TypeError("addAudioChunkRaw's second argument (type) must be either 'key' or 'delta'.");
      }
      if (!Number.isFinite(timestamp) || timestamp < 0) {
        throw new TypeError("addAudioChunkRaw's third argument (timestamp) must be a non-negative real number.");
      }
      if (!Number.isFinite(duration) || duration < 0) {
        throw new TypeError("addAudioChunkRaw's fourth argument (duration) must be a non-negative real number.");
      }
      if (meta && typeof meta !== "object") {
        throw new TypeError("addAudioChunkRaw's fifth argument (meta), when provided, must be an object.");
      }
      __privateMethod(this, _ensureNotFinalized, ensureNotFinalized_fn).call(this);
      if (!__privateGet(this, _options).audio)
        throw new Error("No audio track declared.");
      if (typeof __privateGet(this, _options).fastStart === "object" && __privateGet(this, _audioTrack).samples.length === __privateGet(this, _options).fastStart.expectedAudioChunks) {
        throw new Error(`Cannot add more audio chunks than specified in 'fastStart' (${__privateGet(this, _options).fastStart.expectedAudioChunks}).`);
      }
      let audioSample = __privateMethod(this, _createSampleForTrack, createSampleForTrack_fn).call(this, __privateGet(this, _audioTrack), data, type, timestamp, duration, meta);
      if (__privateGet(this, _options).fastStart === "fragmented" && __privateGet(this, _videoTrack)) {
        while (__privateGet(this, _videoSampleQueue).length > 0 && __privateGet(this, _videoSampleQueue)[0].decodeTimestamp <= audioSample.decodeTimestamp) {
          let videoSample = __privateGet(this, _videoSampleQueue).shift();
          __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _videoTrack), videoSample);
        }
        if (audioSample.decodeTimestamp <= __privateGet(this, _videoTrack).lastDecodeTimestamp) {
          __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _audioTrack), audioSample);
        } else {
          __privateGet(this, _audioSampleQueue).push(audioSample);
        }
      } else {
        __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _audioTrack), audioSample);
      }
    }
    /** Finalizes the file, making it ready for use. Must be called after all video and audio chunks have been added. */
    finalize() {
      if (__privateGet(this, _finalized)) {
        throw new Error("Cannot finalize a muxer more than once.");
      }
      if (__privateGet(this, _options).fastStart === "fragmented") {
        for (let videoSample of __privateGet(this, _videoSampleQueue))
          __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _videoTrack), videoSample);
        for (let audioSample of __privateGet(this, _audioSampleQueue))
          __privateMethod(this, _addSampleToTrack, addSampleToTrack_fn).call(this, __privateGet(this, _audioTrack), audioSample);
        __privateMethod(this, _finalizeFragment, finalizeFragment_fn).call(this, false);
      } else {
        if (__privateGet(this, _videoTrack))
          __privateMethod(this, _finalizeCurrentChunk, finalizeCurrentChunk_fn).call(this, __privateGet(this, _videoTrack));
        if (__privateGet(this, _audioTrack))
          __privateMethod(this, _finalizeCurrentChunk, finalizeCurrentChunk_fn).call(this, __privateGet(this, _audioTrack));
      }
      let tracks = [__privateGet(this, _videoTrack), __privateGet(this, _audioTrack)].filter(Boolean);
      if (__privateGet(this, _options).fastStart === "in-memory") {
        let mdatSize;
        for (let i = 0; i < 2; i++) {
          let movieBox2 = moov(tracks, __privateGet(this, _creationTime));
          let movieBoxSize = __privateGet(this, _writer).measureBox(movieBox2);
          mdatSize = __privateGet(this, _writer).measureBox(__privateGet(this, _mdat));
          let currentChunkPos = __privateGet(this, _writer).pos + movieBoxSize + mdatSize;
          for (let chunk of __privateGet(this, _finalizedChunks)) {
            chunk.offset = currentChunkPos;
            for (let { data } of chunk.samples) {
              currentChunkPos += data.byteLength;
              mdatSize += data.byteLength;
            }
          }
          if (currentChunkPos < 2 ** 32)
            break;
          if (mdatSize >= 2 ** 32)
            __privateGet(this, _mdat).largeSize = true;
        }
        let movieBox = moov(tracks, __privateGet(this, _creationTime));
        __privateGet(this, _writer).writeBox(movieBox);
        __privateGet(this, _mdat).size = mdatSize;
        __privateGet(this, _writer).writeBox(__privateGet(this, _mdat));
        for (let chunk of __privateGet(this, _finalizedChunks)) {
          for (let sample of chunk.samples) {
            __privateGet(this, _writer).write(sample.data);
            sample.data = null;
          }
        }
      } else if (__privateGet(this, _options).fastStart === "fragmented") {
        let startPos = __privateGet(this, _writer).pos;
        let mfraBox = mfra(tracks);
        __privateGet(this, _writer).writeBox(mfraBox);
        let mfraBoxSize = __privateGet(this, _writer).pos - startPos;
        __privateGet(this, _writer).seek(__privateGet(this, _writer).pos - 4);
        __privateGet(this, _writer).writeU32(mfraBoxSize);
      } else {
        let mdatPos = __privateGet(this, _writer).offsets.get(__privateGet(this, _mdat));
        let mdatSize = __privateGet(this, _writer).pos - mdatPos;
        __privateGet(this, _mdat).size = mdatSize;
        __privateGet(this, _mdat).largeSize = mdatSize >= 2 ** 32;
        __privateGet(this, _writer).patchBox(__privateGet(this, _mdat));
        let movieBox = moov(tracks, __privateGet(this, _creationTime));
        if (typeof __privateGet(this, _options).fastStart === "object") {
          __privateGet(this, _writer).seek(__privateGet(this, _ftypSize));
          __privateGet(this, _writer).writeBox(movieBox);
          let remainingBytes = mdatPos - __privateGet(this, _writer).pos;
          __privateGet(this, _writer).writeBox(free(remainingBytes));
        } else {
          __privateGet(this, _writer).writeBox(movieBox);
        }
      }
      __privateMethod(this, _maybeFlushStreamingTargetWriter, maybeFlushStreamingTargetWriter_fn).call(this);
      __privateGet(this, _writer).finalize();
      __privateSet(this, _finalized, true);
    }
  };
  _options = /* @__PURE__ */ new WeakMap();
  _writer = /* @__PURE__ */ new WeakMap();
  _ftypSize = /* @__PURE__ */ new WeakMap();
  _mdat = /* @__PURE__ */ new WeakMap();
  _videoTrack = /* @__PURE__ */ new WeakMap();
  _audioTrack = /* @__PURE__ */ new WeakMap();
  _creationTime = /* @__PURE__ */ new WeakMap();
  _finalizedChunks = /* @__PURE__ */ new WeakMap();
  _nextFragmentNumber = /* @__PURE__ */ new WeakMap();
  _videoSampleQueue = /* @__PURE__ */ new WeakMap();
  _audioSampleQueue = /* @__PURE__ */ new WeakMap();
  _finalized = /* @__PURE__ */ new WeakMap();
  _validateOptions = /* @__PURE__ */ new WeakSet();
  validateOptions_fn = function(options) {
    if (typeof options !== "object") {
      throw new TypeError("The muxer requires an options object to be passed to its constructor.");
    }
    if (!(options.target instanceof Target)) {
      throw new TypeError("The target must be provided and an instance of Target.");
    }
    if (options.video) {
      if (!SUPPORTED_VIDEO_CODECS.includes(options.video.codec)) {
        throw new TypeError(`Unsupported video codec: ${options.video.codec}`);
      }
      if (!Number.isInteger(options.video.width) || options.video.width <= 0) {
        throw new TypeError(`Invalid video width: ${options.video.width}. Must be a positive integer.`);
      }
      if (!Number.isInteger(options.video.height) || options.video.height <= 0) {
        throw new TypeError(`Invalid video height: ${options.video.height}. Must be a positive integer.`);
      }
      const videoRotation = options.video.rotation;
      if (typeof videoRotation === "number" && ![0, 90, 180, 270].includes(videoRotation)) {
        throw new TypeError(`Invalid video rotation: ${videoRotation}. Has to be 0, 90, 180 or 270.`);
      } else if (Array.isArray(videoRotation) && (videoRotation.length !== 9 || videoRotation.some((value) => typeof value !== "number"))) {
        throw new TypeError(`Invalid video transformation matrix: ${videoRotation.join()}`);
      }
      if (options.video.frameRate !== void 0 && (!Number.isInteger(options.video.frameRate) || options.video.frameRate <= 0)) {
        throw new TypeError(
          `Invalid video frame rate: ${options.video.frameRate}. Must be a positive integer.`
        );
      }
    }
    if (options.audio) {
      if (!SUPPORTED_AUDIO_CODECS.includes(options.audio.codec)) {
        throw new TypeError(`Unsupported audio codec: ${options.audio.codec}`);
      }
      if (!Number.isInteger(options.audio.numberOfChannels) || options.audio.numberOfChannels <= 0) {
        throw new TypeError(
          `Invalid number of audio channels: ${options.audio.numberOfChannels}. Must be a positive integer.`
        );
      }
      if (!Number.isInteger(options.audio.sampleRate) || options.audio.sampleRate <= 0) {
        throw new TypeError(
          `Invalid audio sample rate: ${options.audio.sampleRate}. Must be a positive integer.`
        );
      }
    }
    if (options.firstTimestampBehavior && !FIRST_TIMESTAMP_BEHAVIORS.includes(options.firstTimestampBehavior)) {
      throw new TypeError(`Invalid first timestamp behavior: ${options.firstTimestampBehavior}`);
    }
    if (typeof options.fastStart === "object") {
      if (options.video) {
        if (options.fastStart.expectedVideoChunks === void 0) {
          throw new TypeError(`'fastStart' is an object but is missing property 'expectedVideoChunks'.`);
        } else if (!Number.isInteger(options.fastStart.expectedVideoChunks) || options.fastStart.expectedVideoChunks < 0) {
          throw new TypeError(`'expectedVideoChunks' must be a non-negative integer.`);
        }
      }
      if (options.audio) {
        if (options.fastStart.expectedAudioChunks === void 0) {
          throw new TypeError(`'fastStart' is an object but is missing property 'expectedAudioChunks'.`);
        } else if (!Number.isInteger(options.fastStart.expectedAudioChunks) || options.fastStart.expectedAudioChunks < 0) {
          throw new TypeError(`'expectedAudioChunks' must be a non-negative integer.`);
        }
      }
    } else if (![false, "in-memory", "fragmented"].includes(options.fastStart)) {
      throw new TypeError(`'fastStart' option must be false, 'in-memory', 'fragmented' or an object.`);
    }
    if (options.minFragmentDuration !== void 0 && (!Number.isFinite(options.minFragmentDuration) || options.minFragmentDuration < 0)) {
      throw new TypeError(`'minFragmentDuration' must be a non-negative number.`);
    }
  };
  _writeHeader = /* @__PURE__ */ new WeakSet();
  writeHeader_fn = function() {
    __privateGet(this, _writer).writeBox(ftyp({
      holdsAvc: __privateGet(this, _options).video?.codec === "avc",
      fragmented: __privateGet(this, _options).fastStart === "fragmented"
    }));
    __privateSet(this, _ftypSize, __privateGet(this, _writer).pos);
    if (__privateGet(this, _options).fastStart === "in-memory") {
      __privateSet(this, _mdat, mdat(false));
    } else if (__privateGet(this, _options).fastStart === "fragmented") {
    } else {
      if (typeof __privateGet(this, _options).fastStart === "object") {
        let moovSizeUpperBound = __privateMethod(this, _computeMoovSizeUpperBound, computeMoovSizeUpperBound_fn).call(this);
        __privateGet(this, _writer).seek(__privateGet(this, _writer).pos + moovSizeUpperBound);
      }
      __privateSet(this, _mdat, mdat(true));
      __privateGet(this, _writer).writeBox(__privateGet(this, _mdat));
    }
    __privateMethod(this, _maybeFlushStreamingTargetWriter, maybeFlushStreamingTargetWriter_fn).call(this);
  };
  _computeMoovSizeUpperBound = /* @__PURE__ */ new WeakSet();
  computeMoovSizeUpperBound_fn = function() {
    if (typeof __privateGet(this, _options).fastStart !== "object")
      return;
    let upperBound = 0;
    let sampleCounts = [
      __privateGet(this, _options).fastStart.expectedVideoChunks,
      __privateGet(this, _options).fastStart.expectedAudioChunks
    ];
    for (let n of sampleCounts) {
      if (!n)
        continue;
      upperBound += (4 + 4) * Math.ceil(2 / 3 * n);
      upperBound += 4 * n;
      upperBound += (4 + 4 + 4) * Math.ceil(2 / 3 * n);
      upperBound += 4 * n;
      upperBound += 8 * n;
    }
    upperBound += 4096;
    return upperBound;
  };
  _prepareTracks = /* @__PURE__ */ new WeakSet();
  prepareTracks_fn = function() {
    if (__privateGet(this, _options).video) {
      __privateSet(this, _videoTrack, {
        id: 1,
        info: {
          type: "video",
          codec: __privateGet(this, _options).video.codec,
          width: __privateGet(this, _options).video.width,
          height: __privateGet(this, _options).video.height,
          rotation: __privateGet(this, _options).video.rotation ?? 0,
          decoderConfig: null
        },
        // The fallback contains many common frame rates as factors
        timescale: __privateGet(this, _options).video.frameRate ?? 57600,
        samples: [],
        finalizedChunks: [],
        currentChunk: null,
        firstDecodeTimestamp: void 0,
        lastDecodeTimestamp: -1,
        timeToSampleTable: [],
        compositionTimeOffsetTable: [],
        lastTimescaleUnits: null,
        lastSample: null,
        compactlyCodedChunkTable: []
      });
    }
    if (__privateGet(this, _options).audio) {
      __privateSet(this, _audioTrack, {
        id: __privateGet(this, _options).video ? 2 : 1,
        info: {
          type: "audio",
          codec: __privateGet(this, _options).audio.codec,
          numberOfChannels: __privateGet(this, _options).audio.numberOfChannels,
          sampleRate: __privateGet(this, _options).audio.sampleRate,
          decoderConfig: null
        },
        timescale: __privateGet(this, _options).audio.sampleRate,
        samples: [],
        finalizedChunks: [],
        currentChunk: null,
        firstDecodeTimestamp: void 0,
        lastDecodeTimestamp: -1,
        timeToSampleTable: [],
        compositionTimeOffsetTable: [],
        lastTimescaleUnits: null,
        lastSample: null,
        compactlyCodedChunkTable: []
      });
      if (__privateGet(this, _options).audio.codec === "aac") {
        let guessedCodecPrivate = __privateMethod(this, _generateMpeg4AudioSpecificConfig, generateMpeg4AudioSpecificConfig_fn).call(
          this,
          2,
          // Object type for AAC-LC, since it's the most common
          __privateGet(this, _options).audio.sampleRate,
          __privateGet(this, _options).audio.numberOfChannels
        );
        __privateGet(this, _audioTrack).info.decoderConfig = {
          codec: __privateGet(this, _options).audio.codec,
          description: guessedCodecPrivate,
          numberOfChannels: __privateGet(this, _options).audio.numberOfChannels,
          sampleRate: __privateGet(this, _options).audio.sampleRate
        };
      }
    }
  };
  _generateMpeg4AudioSpecificConfig = /* @__PURE__ */ new WeakSet();
  generateMpeg4AudioSpecificConfig_fn = function(objectType, sampleRate, numberOfChannels) {
    let frequencyIndices = [96e3, 88200, 64e3, 48e3, 44100, 32e3, 24e3, 22050, 16e3, 12e3, 11025, 8e3, 7350];
    let frequencyIndex = frequencyIndices.indexOf(sampleRate);
    let channelConfig = numberOfChannels;
    let configBits = "";
    configBits += objectType.toString(2).padStart(5, "0");
    configBits += frequencyIndex.toString(2).padStart(4, "0");
    if (frequencyIndex === 15)
      configBits += sampleRate.toString(2).padStart(24, "0");
    configBits += channelConfig.toString(2).padStart(4, "0");
    let paddingLength = Math.ceil(configBits.length / 8) * 8;
    configBits = configBits.padEnd(paddingLength, "0");
    let configBytes = new Uint8Array(configBits.length / 8);
    for (let i = 0; i < configBits.length; i += 8) {
      configBytes[i / 8] = parseInt(configBits.slice(i, i + 8), 2);
    }
    return configBytes;
  };
  _createSampleForTrack = /* @__PURE__ */ new WeakSet();
  createSampleForTrack_fn = function(track, data, type, timestamp, duration, meta, compositionTimeOffset) {
    let presentationTimestampInSeconds = timestamp / 1e6;
    let decodeTimestampInSeconds = (timestamp - (compositionTimeOffset ?? 0)) / 1e6;
    let durationInSeconds = duration / 1e6;
    let adjusted = __privateMethod(this, _validateTimestamp, validateTimestamp_fn).call(this, presentationTimestampInSeconds, decodeTimestampInSeconds, track);
    presentationTimestampInSeconds = adjusted.presentationTimestamp;
    decodeTimestampInSeconds = adjusted.decodeTimestamp;
    if (meta?.decoderConfig) {
      if (track.info.decoderConfig === null) {
        track.info.decoderConfig = meta.decoderConfig;
      } else {
        Object.assign(track.info.decoderConfig, meta.decoderConfig);
      }
    }
    let sample = {
      presentationTimestamp: presentationTimestampInSeconds,
      decodeTimestamp: decodeTimestampInSeconds,
      duration: durationInSeconds,
      data,
      size: data.byteLength,
      type,
      // Will be refined once the next sample comes in
      timescaleUnitsToNextSample: intoTimescale(durationInSeconds, track.timescale)
    };
    return sample;
  };
  _addSampleToTrack = /* @__PURE__ */ new WeakSet();
  addSampleToTrack_fn = function(track, sample) {
    if (__privateGet(this, _options).fastStart !== "fragmented") {
      track.samples.push(sample);
    }
    const sampleCompositionTimeOffset = intoTimescale(sample.presentationTimestamp - sample.decodeTimestamp, track.timescale);
    if (track.lastTimescaleUnits !== null) {
      let timescaleUnits = intoTimescale(sample.decodeTimestamp, track.timescale, false);
      let delta = Math.round(timescaleUnits - track.lastTimescaleUnits);
      track.lastTimescaleUnits += delta;
      track.lastSample.timescaleUnitsToNextSample = delta;
      if (__privateGet(this, _options).fastStart !== "fragmented") {
        let lastTableEntry = last(track.timeToSampleTable);
        if (lastTableEntry.sampleCount === 1) {
          lastTableEntry.sampleDelta = delta;
          lastTableEntry.sampleCount++;
        } else if (lastTableEntry.sampleDelta === delta) {
          lastTableEntry.sampleCount++;
        } else {
          lastTableEntry.sampleCount--;
          track.timeToSampleTable.push({
            sampleCount: 2,
            sampleDelta: delta
          });
        }
        const lastCompositionTimeOffsetTableEntry = last(track.compositionTimeOffsetTable);
        if (lastCompositionTimeOffsetTableEntry.sampleCompositionTimeOffset === sampleCompositionTimeOffset) {
          lastCompositionTimeOffsetTableEntry.sampleCount++;
        } else {
          track.compositionTimeOffsetTable.push({
            sampleCount: 1,
            sampleCompositionTimeOffset
          });
        }
      }
    } else {
      track.lastTimescaleUnits = 0;
      if (__privateGet(this, _options).fastStart !== "fragmented") {
        track.timeToSampleTable.push({
          sampleCount: 1,
          sampleDelta: intoTimescale(sample.duration, track.timescale)
        });
        track.compositionTimeOffsetTable.push({
          sampleCount: 1,
          sampleCompositionTimeOffset
        });
      }
    }
    track.lastSample = sample;
    let beginNewChunk = false;
    if (!track.currentChunk) {
      beginNewChunk = true;
    } else {
      let currentChunkDuration = sample.presentationTimestamp - track.currentChunk.startTimestamp;
      if (__privateGet(this, _options).fastStart === "fragmented") {
        let mostImportantTrack = __privateGet(this, _videoTrack) ?? __privateGet(this, _audioTrack);
        const chunkDuration = __privateGet(this, _options).minFragmentDuration ?? 1;
        if (track === mostImportantTrack && sample.type === "key" && currentChunkDuration >= chunkDuration) {
          beginNewChunk = true;
          __privateMethod(this, _finalizeFragment, finalizeFragment_fn).call(this);
        }
      } else {
        beginNewChunk = currentChunkDuration >= 0.5;
      }
    }
    if (beginNewChunk) {
      if (track.currentChunk) {
        __privateMethod(this, _finalizeCurrentChunk, finalizeCurrentChunk_fn).call(this, track);
      }
      track.currentChunk = {
        startTimestamp: sample.presentationTimestamp,
        samples: []
      };
    }
    track.currentChunk.samples.push(sample);
  };
  _validateTimestamp = /* @__PURE__ */ new WeakSet();
  validateTimestamp_fn = function(presentationTimestamp, decodeTimestamp, track) {
    const strictTimestampBehavior = __privateGet(this, _options).firstTimestampBehavior === "strict";
    const noLastDecodeTimestamp = track.lastDecodeTimestamp === -1;
    const timestampNonZero = decodeTimestamp !== 0;
    if (strictTimestampBehavior && noLastDecodeTimestamp && timestampNonZero) {
      throw new Error(
        `The first chunk for your media track must have a timestamp of 0 (received DTS=${decodeTimestamp}).Non-zero first timestamps are often caused by directly piping frames or audio data from a MediaStreamTrack into the encoder. Their timestamps are typically relative to the age of thedocument, which is probably what you want.

If you want to offset all timestamps of a track such that the first one is zero, set firstTimestampBehavior: 'offset' in the options.
`
      );
    } else if (__privateGet(this, _options).firstTimestampBehavior === "offset" || __privateGet(this, _options).firstTimestampBehavior === "cross-track-offset") {
      if (track.firstDecodeTimestamp === void 0) {
        track.firstDecodeTimestamp = decodeTimestamp;
      }
      let baseDecodeTimestamp;
      if (__privateGet(this, _options).firstTimestampBehavior === "offset") {
        baseDecodeTimestamp = track.firstDecodeTimestamp;
      } else {
        baseDecodeTimestamp = Math.min(
          __privateGet(this, _videoTrack)?.firstDecodeTimestamp ?? Infinity,
          __privateGet(this, _audioTrack)?.firstDecodeTimestamp ?? Infinity
        );
      }
      decodeTimestamp -= baseDecodeTimestamp;
      presentationTimestamp -= baseDecodeTimestamp;
    }
    if (decodeTimestamp < track.lastDecodeTimestamp) {
      throw new Error(
        `Timestamps must be monotonically increasing (DTS went from ${track.lastDecodeTimestamp * 1e6} to ${decodeTimestamp * 1e6}).`
      );
    }
    track.lastDecodeTimestamp = decodeTimestamp;
    return { presentationTimestamp, decodeTimestamp };
  };
  _finalizeCurrentChunk = /* @__PURE__ */ new WeakSet();
  finalizeCurrentChunk_fn = function(track) {
    if (__privateGet(this, _options).fastStart === "fragmented") {
      throw new Error("Can't finalize individual chunks if 'fastStart' is set to 'fragmented'.");
    }
    if (!track.currentChunk)
      return;
    track.finalizedChunks.push(track.currentChunk);
    __privateGet(this, _finalizedChunks).push(track.currentChunk);
    if (track.compactlyCodedChunkTable.length === 0 || last(track.compactlyCodedChunkTable).samplesPerChunk !== track.currentChunk.samples.length) {
      track.compactlyCodedChunkTable.push({
        firstChunk: track.finalizedChunks.length,
        // 1-indexed
        samplesPerChunk: track.currentChunk.samples.length
      });
    }
    if (__privateGet(this, _options).fastStart === "in-memory") {
      track.currentChunk.offset = 0;
      return;
    }
    track.currentChunk.offset = __privateGet(this, _writer).pos;
    for (let sample of track.currentChunk.samples) {
      __privateGet(this, _writer).write(sample.data);
      sample.data = null;
    }
    __privateMethod(this, _maybeFlushStreamingTargetWriter, maybeFlushStreamingTargetWriter_fn).call(this);
  };
  _finalizeFragment = /* @__PURE__ */ new WeakSet();
  finalizeFragment_fn = function(flushStreamingWriter = true) {
    if (__privateGet(this, _options).fastStart !== "fragmented") {
      throw new Error("Can't finalize a fragment unless 'fastStart' is set to 'fragmented'.");
    }
    let tracks = [__privateGet(this, _videoTrack), __privateGet(this, _audioTrack)].filter((track) => track && track.currentChunk);
    if (tracks.length === 0)
      return;
    let fragmentNumber = __privateWrapper(this, _nextFragmentNumber)._++;
    if (fragmentNumber === 1) {
      let movieBox = moov(tracks, __privateGet(this, _creationTime), true);
      __privateGet(this, _writer).writeBox(movieBox);
    }
    let moofOffset = __privateGet(this, _writer).pos;
    let moofBox = moof(fragmentNumber, tracks);
    __privateGet(this, _writer).writeBox(moofBox);
    {
      let mdatBox = mdat(false);
      let totalTrackSampleSize = 0;
      for (let track of tracks) {
        for (let sample of track.currentChunk.samples) {
          totalTrackSampleSize += sample.size;
        }
      }
      let mdatSize = __privateGet(this, _writer).measureBox(mdatBox) + totalTrackSampleSize;
      if (mdatSize >= 2 ** 32) {
        mdatBox.largeSize = true;
        mdatSize = __privateGet(this, _writer).measureBox(mdatBox) + totalTrackSampleSize;
      }
      mdatBox.size = mdatSize;
      __privateGet(this, _writer).writeBox(mdatBox);
    }
    for (let track of tracks) {
      track.currentChunk.offset = __privateGet(this, _writer).pos;
      track.currentChunk.moofOffset = moofOffset;
      for (let sample of track.currentChunk.samples) {
        __privateGet(this, _writer).write(sample.data);
        sample.data = null;
      }
    }
    let endPos = __privateGet(this, _writer).pos;
    __privateGet(this, _writer).seek(__privateGet(this, _writer).offsets.get(moofBox));
    let newMoofBox = moof(fragmentNumber, tracks);
    __privateGet(this, _writer).writeBox(newMoofBox);
    __privateGet(this, _writer).seek(endPos);
    for (let track of tracks) {
      track.finalizedChunks.push(track.currentChunk);
      __privateGet(this, _finalizedChunks).push(track.currentChunk);
      track.currentChunk = null;
    }
    if (flushStreamingWriter) {
      __privateMethod(this, _maybeFlushStreamingTargetWriter, maybeFlushStreamingTargetWriter_fn).call(this);
    }
  };
  _maybeFlushStreamingTargetWriter = /* @__PURE__ */ new WeakSet();
  maybeFlushStreamingTargetWriter_fn = function() {
    if (__privateGet(this, _writer) instanceof StreamTargetWriter) {
      __privateGet(this, _writer).flush();
    }
  };
  _ensureNotFinalized = /* @__PURE__ */ new WeakSet();
  ensureNotFinalized_fn = function() {
    if (__privateGet(this, _finalized)) {
      throw new Error("Cannot add new video or audio chunks after the file has been finalized.");
    }
  };

  // src/app/export.js
  var REVOKE_MS = 6e4;
  function download(blob, name) {
    const a = document.createElement("a");
    const url2 = URL.createObjectURL(blob);
    a.href = url2;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url2);
      a.remove();
    }, REVOKE_MS);
  }
  function makeCanvas(w, h2) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h2;
    return c;
  }
  var TRACE_FADE_BASE = 0.925;
  var TRACE_FADE_UNIT = 100 / 6;
  function trailFadeAlpha(dtMs) {
    const dt2 = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : TRACE_FADE_UNIT;
    const a = 1 - Math.pow(TRACE_FADE_BASE, dt2 / TRACE_FADE_UNIT);
    return Math.max(0, Math.min(1, a));
  }
  var ExportTrail = class {
    constructor(layout) {
      this.layout = layout;
      this.canvas = makeCanvas(layout.w, layout.h);
      this.ctx = this.canvas.getContext("2d");
      this.ctx.setTransform(layout.k, 0, 0, layout.k, 0, 0);
    }
    // 把屏幕上的拖影层搬进来（PNG 单帧导出用）：屏幕上正在显示的残影，
    // 导出图里也该有，否则「所见即所得」不成立
    seed(screenCanvas) {
      if (!screenCanvas) return;
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.restore();
      this.ctx.drawImage(screenCanvas, 0, 0, this.layout.cssW, this.layout.cssH);
    }
    // 叠到导出画布上（残影层在主画面之上，与屏幕层序一致）
    composite(ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.canvas, 0, 0);
      ctx.restore();
    }
    // 把本帧的曲线记进残影层（下一帧再叠上去）
    accumulate(frame, state, dtMs) {
      if (!frame || !frame.curves || !frame.tr) return;
      const tctx = this.ctx;
      if (state.style.trace === "fade") {
        tctx.save();
        tctx.globalCompositeOperation = "destination-out";
        tctx.fillStyle = `rgba(0,0,0,${trailFadeAlpha(dtMs).toFixed(4)})`;
        tctx.fillRect(0, 0, this.layout.cssW + 2, this.layout.cssH + 2);
        tctx.restore();
      }
      for (const c of frame.curves) {
        drawTrailCurve(tctx, c, frame.tr, Math.max(1, state.style.lineWidth * 0.8));
      }
    }
    // 一帧的完整流程：先把残影叠到画面上，再把本帧记进去
    apply(ctx, frame, state, dtMs, accumulate = true) {
      this.composite(ctx);
      if (accumulate) this.accumulate(frame, state, dtMs);
    }
  };
  var MAX_EXPORT_PIXELS = {
    png: 12e6,
    gif: 16e5,
    mp4: 26e5
  };
  function exportLayout(app, targetWidth, opts = {}) {
    const { even = true, maxPixels = 0 } = opts;
    const sw = Math.round(app?.canvas?.cssW || 0);
    const sh = Math.round(app?.canvas?.cssH || 0);
    const useScreen = sw >= 80 && sh >= 80;
    let cssW = useScreen ? sw : Math.max(64, Math.round(targetWidth));
    let cssH = useScreen ? sh : Math.max(64, Math.round(targetWidth * app.aspect()));
    let virtual = false;
    if (useScreen && targetWidth < cssW * 0.5) {
      const f = targetWidth / (cssW * 0.5);
      cssW *= f;
      cssH *= f;
      virtual = true;
    }
    let w = Math.max(64, Math.round(cssW * (targetWidth / cssW)));
    if (even) w -= w % 2;
    let k = w / cssW;
    let h2 = Math.max(64, Math.round(cssH * k));
    if (even) h2 -= h2 % 2;
    if (maxPixels > 0 && w * h2 > maxPixels) {
      const f = Math.sqrt(maxPixels / (w * h2));
      w = Math.max(64, Math.floor(w * f));
      h2 = Math.max(64, Math.floor(h2 * f));
      if (even) {
        w -= w % 2;
        h2 -= h2 % 2;
      }
      k = w / cssW;
    }
    return { w, h: h2, k, cssW, cssH, virtual };
  }
  function screenView(app) {
    const fr = app.canvas && app.canvas.frame;
    return fr && fr.view && fr.view.xMax > fr.view.xMin ? { ...fr.view } : void 0;
  }
  function renderExportFrame(ctx, layout, state, values, compiled, tok, opts = {}) {
    const { w, h: h2, k, cssW, cssH } = layout;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!opts.transparent) {
      ctx.fillStyle = tok.surface;
      ctx.fillRect(0, 0, w, h2);
    }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const frame = renderScene(
      ctx,
      cssW,
      cssH,
      state,
      values,
      compiled,
      tok,
      { bufKey: "export", sampleScale: k, ...opts }
    );
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (opts.trail) {
      opts.trail.apply(ctx, frame, state, opts.trailDt || 0, opts.trailAccumulate !== false);
    }
    return frame;
  }
  function assertDrawable(frame, layout) {
    if (!frame) throw new Error("导出失败：这一帧没有渲染出来");
    if (frame.degenerate) {
      throw new Error("导出画布太小（绘图区被挤没了），画不出内容：请调大导出尺寸或把窗口拉大");
    }
    if (frame.empty) {
      throw new Error(frame.barren ? "导出失败：曲面在当前采样域内没有有效数值（取值是 NaN 或无穷大），请换一个式子或调整曲面范围" : "导出失败：当前没有可画的内容（公式为空或编译失败），请先修好公式再导出");
    }
    if (!layout.w || !layout.h) throw new Error("导出尺寸无效，请重新选择导出宽度");
  }
  function actualSizeNote(requested, layout) {
    if (!layout || !Number.isFinite(requested) || requested <= 0) return null;
    const { w, h: h2 } = layout;
    if (!Number.isFinite(w) || !Number.isFinite(h2) || w <= 0 || h2 <= 0) return null;
    if (w >= requested - 1) return null;
    return `实际导出 ${w}×${h2}（超出浏览器画布上限，已等比缩小）`;
  }
  function notifyActualSize(requested, layout) {
    const msg = actualSizeNote(requested, layout);
    if (msg) toast(msg, "info");
    return msg;
  }
  async function exportPng(app, opts) {
    const target = clamp(Math.round(opts.width) || 2048, 64, 4096);
    const layout = exportLayout(app, target, { even: false, maxPixels: MAX_EXPORT_PIXELS.png });
    const canvas = makeCanvas(layout.w, layout.h);
    const ctx = canvas.getContext("2d");
    const values = computeValues(app.state, app.state.anim.progress);
    const tok = app.tok;
    const compiled = app.compiled;
    const traceOn = app.state.style.trace !== "off" && app.state.kind !== "surface";
    const trail = traceOn ? new ExportTrail(layout) : null;
    if (trail && !layout.virtual) trail.seed(app.canvas && app.canvas.trail);
    const frame = renderExportFrame(ctx, layout, app.state, values, compiled, tok, {
      transparent: opts.transparent,
      view: screenView(app),
      trail,
      trailAccumulate: false
    });
    assertDrawable(frame, layout);
    const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
    if (!blob || !blob.size) throw new Error("画布导出失败（可能超出浏览器的画布尺寸限制），请降低导出宽度");
    download(blob, `plot-${Date.now()}.png`);
    notifyActualSize(target, layout);
  }
  function exportProgress(elapsedSec, cycleSec) {
    if (!Number.isFinite(elapsedSec) || elapsedSec < 0) return 0;
    if (!Number.isFinite(cycleSec) || cycleSec <= 0) return 0;
    return elapsedSec / cycleSec;
  }
  function fitProbeFrame(state, compiled, values, cssW, cssH, ctx, opts = {}) {
    const baseArea = makeArea(cssW, cssH);
    const gutter = ctx ? yLabelGutter(ctx, state.view2d, baseArea) : baseArea.l;
    const padL = Math.min(cssW * 0.45, Math.max(baseArea.l, gutter));
    const area = makeArea(cssW, cssH, { padL });
    const sampleScale = opts.sampleScale || 1;
    const n = Math.round(Math.min(2400, Math.max(700, area.w * 1.4)) * sampleScale);
    const rt = runtime();
    const curves = [];
    for (const c of compiled) {
      if (!c.ok || !c.plot.visible) continue;
      if (!c._probeBuf || c._probeBuf.length !== n * 2) c._probeBuf = new Float64Array(n * 2);
      const out = c._probeBuf;
      let pts;
      if (state.kind === "cartesian") {
        pts = sampleCurve(c.results[0].fn, values, "x", state.view2d.xMin, state.view2d.xMax, n, rt, out);
      } else if (state.kind === "polar") {
        pts = samplePolar(c.results[0].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, out);
      } else {
        pts = sampleParametric(c.results[0].fn, c.results[1].fn, values, state.view2d.tMin, state.view2d.tMax, n, rt, out);
      }
      curves.push({ pts });
    }
    return { kind: state.kind, curves };
  }
  function* frameGen(app, layout, frames, dur, canvasIn, opts = {}) {
    const { pick = null, dtMs = 0, timeSource = null, until = null } = opts;
    const canvas = canvasIn || makeCanvas(layout.w, layout.h);
    const ctx = canvas.getContext("2d");
    const wasPlaying = app.state.anim.playing;
    const origProgress = app.state.anim.progress;
    if (wasPlaying) app.pause();
    const autoY2d = app.state.kind !== "surface" && app.state.view2d.autoY;
    const rot3d = app.state.kind === "surface" && app.state.view3d.autorotate;
    const yaw0 = rot3d ? app.state.view3d.yaw : 0;
    const view2 = screenView(app);
    const tok = app.tok;
    const compiled = app.compiled;
    const cycle = app.state.anim.duration > 0 ? app.state.anim.duration : dur;
    const traceOn = app.state.style.trace !== "off" && app.state.kind !== "surface";
    const trail = traceOn ? new ExportTrail(layout) : null;
    const trailDt = dtMs > 0 ? dtMs : frames > 0 ? dur * 1e3 / frames : 0;
    let fitFloor = app._fitFloor || null;
    const prevInExport = app._inExport;
    app._inExport = true;
    try {
      for (let i = 0; i < frames; i++) {
        if (pick && !pick.has(i)) continue;
        if (until && until()) break;
        const t = i / frames;
        const elapsed = timeSource ? timeSource() : t * dur;
        const p = exportProgress(elapsed, cycle);
        const values = computeValues(app.state, p);
        if (autoY2d) {
          const state = { ...app.state, view2d: { ...app.state.view2d } };
          autoFit(state, compiled, values, fitFloor);
          let probe = fitProbeFrame(state, compiled, values, layout.cssW, layout.cssH, ctx, { sampleScale: layout.k });
          if (refineFitFromFrame(state, probe)) {
            probe = fitProbeFrame(state, compiled, values, layout.cssW, layout.cssH, ctx, { sampleScale: layout.k });
            refineFitFromFrame(state, probe);
          }
          fitFloor = frameFitRange(probe);
          yield { canvas, ctx, values, state, view: void 0, i, p, elapsed, tok, compiled, trail, trailDt };
        } else if (rot3d) {
          const state = { ...app.state, view3d: { ...app.state.view3d, yaw: yaw0 + ROT_SPEED * elapsed } };
          yield { canvas, ctx, values, state, view: view2, i, p, elapsed, tok, compiled, trail, trailDt };
        } else {
          yield { canvas, ctx, values, state: app.state, view: view2, i, p, elapsed, tok, compiled, trail, trailDt };
        }
      }
    } finally {
      app._inExport = prevInExport;
      if (app.state.anim.progress === origProgress) app.values = computeValues(app.state, origProgress);
    }
  }
  function nextTick() {
    return new Promise((res) => setTimeout(res, 0));
  }
  function gifTiming(fps, dur) {
    const delayUnits = Math.max(1, Math.round(1e3 / fps / 10));
    const delay = delayUnits * 10;
    const frames = Math.max(2, Math.round(dur * 1e3 / delay));
    const fitUnits = Math.max(1, Math.round(dur * 1e3 / frames / 10));
    return { delay: fitUnits * 10, frames, delayUnits: fitUnits };
  }
  function gifSizeEstimate(w, h2, frames) {
    return Math.round(w * h2 * frames * 0.18);
  }
  var GIF_MAX_BYTES = 60 * 1024 * 1024;
  var GIF_PALETTE_PROBES = 6;
  var GIF_SAMPLE_PER_FRAME = 3e5;
  function buildGifPalette(app, layout, frames, dur) {
    const { w, h: h2 } = layout;
    const n = Math.max(1, Math.min(GIF_PALETTE_PROBES, frames));
    const probeIdx = /* @__PURE__ */ new Set();
    for (let k = 0; k < n; k++) {
      probeIdx.add(n === 1 ? 0 : Math.round(k * (frames - 1) / (n - 1)));
    }
    const stride = Math.max(1, Math.floor(w * h2 / GIF_SAMPLE_PER_FRAME));
    const perFrame = Math.ceil(w * h2 / stride);
    const cap = 4 * perFrame * n;
    const buf = new Uint8Array(cap);
    let len = 0;
    for (const f of frameGen(app, layout, frames, dur, null, { pick: probeIdx })) {
      const frame = renderExportFrame(f.ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
      assertDrawable(frame, layout);
      const { data } = f.ctx.getImageData(0, 0, w, h2);
      for (let p = 0; p + 3 < data.length; p += 4 * stride) {
        if (len + 4 > cap) break;
        buf[len++] = data[p];
        buf[len++] = data[p + 1];
        buf[len++] = data[p + 2];
        buf[len++] = 255;
      }
    }
    const palette = H(buf.slice(0, len), 256, { format: "rgb565" });
    if (!palette || !palette.length) throw new Error("GIF 调色板生成失败，请重试或改用 PNG / MP4");
    return palette;
  }
  async function exportGif(app, opts, onProgress) {
    const fps = clamp(opts.fps || 15, 5, 30);
    const dur = clamp(opts.duration || app.state.anim.duration, 0.5, 60);
    const layout = exportLayout(app, clamp(opts.width || 640, 128, 1600), { maxPixels: MAX_EXPORT_PIXELS.gif });
    const { w, h: h2 } = layout;
    const { delay, frames } = gifTiming(fps, dur);
    const est = gifSizeEstimate(w, h2, frames);
    if (est > GIF_MAX_BYTES) {
      throw new Error(`预计产物约 ${(est / 1048576).toFixed(0)}MB，超过 ${(GIF_MAX_BYTES / 1048576).toFixed(0)}MB 上限：请降低宽度、缩短时长或降低帧率`);
    }
    const palette = buildGifPalette(app, layout, frames, dur);
    const gif = ct();
    let i = 0;
    for (const f of frameGen(app, layout, frames, dur, null, { dtMs: delay })) {
      const frame = renderExportFrame(f.ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
      assertDrawable(frame, layout);
      const { data } = f.ctx.getImageData(0, 0, w, h2);
      const index = nt(data, palette, "rgb565");
      gif.writeFrame(index, w, h2, i === 0 ? { palette, delay, repeat: 0 } : { delay, repeat: 0 });
      if (++i % 2 === 0) {
        onProgress && onProgress(i / frames);
        await nextTick();
      }
    }
    gif.finish();
    onProgress && onProgress(1);
    const bytes2 = gif.bytesView();
    download(new Blob([bytes2], { type: "image/gif" }), `animation-${Date.now()}.gif`);
    notifyActualSize(clamp(opts.width || 640, 128, 1600), layout);
    return bytes2.length;
  }
  async function exportMp4(app, opts, onProgress) {
    const fps = clamp(opts.fps || 30, 5, 60);
    const dur = clamp(opts.duration || app.state.anim.duration, 0.5, 60);
    opts.width = clamp(opts.width || 1280, 256, 1920);
    const frames = Math.max(2, Math.round(fps * dur));
    const layout = exportLayout(app, opts.width, { maxPixels: MAX_EXPORT_PIXELS.mp4 });
    const { w, h: h2 } = layout;
    let codec = null;
    try {
      codec = await pickCodec(fps, w, h2);
    } catch {
    }
    let ext;
    if (codec) {
      try {
        ext = await encodeWebCodecs(app, layout, { fps, dur, frames, codec }, onProgress);
      } catch (e) {
        console.warn("WebCodecs 编码失败，改用 MediaRecorder：", e);
        ext = await encodeMediaRecorder(app, layout, { fps, dur, frames }, onProgress);
      }
    } else {
      ext = await encodeMediaRecorder(app, layout, { fps, dur, frames }, onProgress);
    }
    notifyActualSize(opts.width, layout);
    return ext;
  }
  async function pickCodec(fps, w, h2) {
    const candidates = ["avc1.640028", "avc1.42E01E", "avc1.42001F"];
    for (const c of candidates) {
      const cfg = { codec: c, width: w, height: h2, framerate: fps, bitstream: "avc", avc: { format: "avc" } };
      try {
        const r = await VideoEncoder.isConfigSupported(cfg);
        if (r && r.supported) return c;
      } catch {
      }
    }
    return null;
  }
  async function encodeWebCodecs(app, layout, { fps, dur, frames, codec }, onProgress) {
    const { w, h: h2 } = layout;
    const bitrate = clamp(Math.round(w * h2 * fps * 0.12), 8e5, 24e6);
    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      // mp4-muxer 5.x 把 codec 名从 'h264' 改成了 'avc'：写 'h264' 会在构造
      // Muxer 时同步抛 TypeError，整条 WebCodecs 硬编码路径静默失效、
      // 每次都退回 MediaRecorder（编码器探测、码率、质量全部白做）
      video: { codec: "avc", width: w, height: h2, frameRate: fps },
      fastStart: "in-memory"
    });
    let encodeError = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (e) => {
        encodeError = e;
      }
    });
    let i = 0;
    try {
      encoder.configure({
        codec,
        width: w,
        height: h2,
        bitrate,
        framerate: fps,
        avc: { format: "avc" },
        latencyMode: "quality"
      });
      const frameDur = 1e6 / fps;
      for (const f of frameGen(app, layout, frames, dur)) {
        if (encodeError) break;
        const frame = renderExportFrame(f.ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
        assertDrawable(frame, layout);
        const vf = new VideoFrame(f.canvas, { timestamp: Math.round(i * frameDur), duration: Math.round(frameDur) });
        encodeVideoFrame(encoder, vf, i % 60 === 0);
        i++;
        if (queueSize(encoder) > 24) {
          await flushSome(encoder, () => encodeError);
        }
        if (i % 10 === 0) {
          onProgress && onProgress(i / frames * 0.95);
          await nextTick();
        }
      }
      try {
        await encoder.flush();
      } catch (e) {
        throw encodeError || e;
      }
      if (encodeError) throw encodeError;
    } finally {
      try {
        encoder.close();
      } catch {
      }
    }
    muxer.finalize();
    onProgress && onProgress(1);
    const buf = muxer.target.buffer;
    if (!buf || !buf.byteLength) throw new Error("视频编码没有产出任何数据，请换用其他格式或调小尺寸");
    download(new Blob([buf], { type: "video/mp4" }), `animation-${Date.now()}.mp4`);
    return "mp4";
  }
  function encodeVideoFrame(encoder, vf, keyFrame) {
    try {
      encoder.encode(vf, { keyFrame: !!keyFrame });
    } finally {
      try {
        vf.close();
      } catch {
      }
    }
  }
  function flushSome(encoder, getError, timeoutMs = 15e3) {
    return new Promise((res) => {
      const t0 = Date.now();
      const check = () => {
        if (getError && getError()) return res();
        if (queueSize(encoder) < 8) return res();
        if (Date.now() - t0 > timeoutMs) return res();
        setTimeout(check, 30);
      };
      check();
    });
  }
  function queueSize(encoder) {
    const n = encoder.encodeQueueSize;
    return Number.isFinite(n) ? n : 0;
  }
  async function encodeMediaRecorder(app, layout, { fps, dur, frames }, onProgress) {
    const { w, h: h2 } = layout;
    const canvas = makeCanvas(w, h2);
    const ctx = canvas.getContext("2d");
    const parts = [];
    let rec = null;
    let stream = null;
    try {
      stream = canvas.captureStream(fps);
      const types = ["video/mp4;codecs=avc1", "video/webm;codecs=h264", "video/webm"];
      const mimeType = typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported ? types.find((t) => MediaRecorder.isTypeSupported(t)) : null;
      const recOpts = { videoBitsPerSecond: clamp(w * h2 * fps * 0.15, 8e5, 2e7) };
      if (mimeType) recOpts.mimeType = mimeType;
      rec = new MediaRecorder(stream, recOpts);
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      const done = new Promise((res, rej) => {
        rec.onstop = res;
        rec.onerror = (e) => {
          const err = e?.error || e;
          rej(new Error(`视频录制失败：${err?.message || "编码器出错（可尝试换用 GIF 或降低尺寸）"}`));
        };
      });
      rec.start(200);
      const t0 = performance.now();
      const deadline = t0 + dur * 1e3;
      const step = dur * 1e3 / frames;
      const timeSource = () => Math.min(dur, Math.max(0, (performance.now() - t0) / 1e3));
      const until = () => performance.now() >= deadline;
      let i = 0;
      for (const f of frameGen(app, layout, frames, dur, canvas, { timeSource, until })) {
        const frame = renderExportFrame(ctx, layout, f.state, f.values, f.compiled, f.tok, { view: f.view, trail: f.trail, trailDt: f.trailDt });
        assertDrawable(frame, layout);
        const now = performance.now();
        const slot = t0 + (Math.floor((now - t0) / step) + 1) * step;
        if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
        else await nextTick();
        i++;
        onProgress && onProgress(Math.min(0.97, (performance.now() - t0) / (dur * 1e3)));
      }
      await new Promise((r) => setTimeout(r, 250));
      rec.stop();
      await done;
    } catch (e) {
      try {
        if (rec && rec.state !== "inactive") rec.stop();
      } catch {
      }
      throw e;
    } finally {
      if (stream) for (const t of stream.getTracks()) {
        try {
          t.stop();
        } catch {
        }
      }
    }
    onProgress && onProgress(1);
    if (!parts.length || !parts.reduce((n, p) => n + p.size, 0)) {
      throw new Error("视频录制没有产出任何数据，请换用 GIF 或降低尺寸");
    }
    const actualType = rec.mimeType || "video/webm";
    const ext = actualType.includes("mp4") ? "mp4" : "webm";
    download(new Blob(parts, { type: actualType }), `animation-${Date.now()}.${ext}`);
    return ext;
  }
  function videoCodecSupported() {
    return typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
  }

  // src/ui/dialogs.js
  var KIND_LABEL = { cartesian: "直角坐标", polar: "极坐标", parametric: "参数方程", surface: "3D 曲面" };
  var KIND_SHORT = { cartesian: "直角", polar: "极坐标", parametric: "参数", surface: "3D" };
  function buildPresetGrid(app, root) {
    clear(root);
    const offs = [];
    const cats = PRESET_CATS.filter((c) => c.id === "all" || PRESETS.some((p) => p.cat === c.id));
    const knownCats = new Set(cats.filter((c) => c.id !== "all").map((c) => c.id));
    const catOf = (p) => knownCats.has(p.cat) ? p.cat : null;
    const catLabel = (id) => (PRESET_CATS.find((c) => c.id === id) || { label: "其他" }).label;
    const groups = [];
    for (const c of cats) {
      if (c.id === "all") continue;
      const items = PRESETS.filter((p) => catOf(p) === c.id);
      if (items.length) groups.push({ cat: c.id, label: c.label, items });
    }
    const others = PRESETS.filter((p) => !catOf(p));
    if (others.length) groups.push({ cat: null, label: "其他", items: others });
    const KIND_ORDER = ["cartesian", "polar", "parametric", "surface"];
    const kindOf = (p) => KIND_ORDER.includes(p.kind) ? p.kind : "";
    const kinds = KIND_ORDER.filter((k) => PRESETS.some((p) => kindOf(p) === k));
    let activeKind = "all";
    let activeCat = "all";
    let query = "";
    const chipEls = [];
    const kindChipEls = [];
    const live = h("span", { class: "sr-only", role: "status", "aria-live": "polite" });
    const haystack = new Map(PRESETS.map((p) => [
      p.id,
      `${p.title} ${p.texts.join(" ")} ${catLabel(p.cat)} ${KIND_LABEL[p.kind] || ""}`.toLowerCase()
    ]));
    const matchesQuery = (p) => !query || haystack.get(p.id).includes(query);
    const emptyEl = h(
      "div",
      { class: "preset-empty", hidden: true },
      "没有匹配的预设。换个词试试，或点「全部」清掉筛选。"
    );
    const matchesKind = (p, k) => k === "all" || kindOf(p) === k;
    const matchesCat = (p, c) => c === "all" || catOf(p) === c;
    const setCount = (chip, n) => {
      const el2 = chip.querySelector(".preset-chip-count");
      if (el2) el2.textContent = String(n);
    };
    function updateCounts() {
      for (const chip of chipEls) {
        const c = chip.dataset.cat;
        const n = c === "all" ? PRESETS.filter((p) => matchesKind(p, activeKind) && matchesQuery(p)).length : PRESETS.filter((p) => catOf(p) === c && matchesKind(p, activeKind) && matchesQuery(p)).length;
        setCount(chip, n);
      }
      for (const chip of kindChipEls) {
        const k = chip.dataset.kind;
        const n = k === "all" ? PRESETS.filter((p) => matchesCat(p, activeCat) && matchesQuery(p)).length : PRESETS.filter((p) => kindOf(p) === k && matchesCat(p, activeCat) && matchesQuery(p)).length;
        setCount(chip, n);
      }
    }
    function applyFilter() {
      for (const chip of chipEls) chip.setAttribute("aria-pressed", chip.dataset.cat === activeCat ? "true" : "false");
      for (const chip of kindChipEls) chip.setAttribute("aria-pressed", chip.dataset.kind === activeKind ? "true" : "false");
      let n = 0;
      for (const g of rendered) {
        let any = false;
        for (const it2 of g.items) {
          const vis = (activeCat === "all" || it2.cat === activeCat) && (activeKind === "all" || it2.kind === activeKind) && matchesQuery(it2.p);
          it2.cardEl.hidden = !vis;
          if (vis) {
            any = true;
            n++;
          }
        }
        g.titleEl.hidden = !any;
      }
      emptyEl.hidden = n > 0;
      const catText = PRESET_CATS.find((c) => c.id === activeCat) || { label: "其他" };
      const kindLabel = activeKind === "all" ? "全部坐标系" : KIND_LABEL[activeKind] || activeKind;
      const q2 = query ? `（搜索「${query}」）` : "";
      live.textContent = `已筛选「${catText.label} · ${kindLabel}」：显示 ${n} 个预设${q2}`;
      updateCounts();
    }
    const onChipKey = (list) => (e) => {
      const keys = { ArrowLeft: -1, ArrowRight: 1 };
      const dir = keys[e.key];
      if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const target = e.key === "Home" ? list[0] : list[list.length - 1];
        target?.focus();
        return;
      }
      if (!dir) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement);
      const next = list[(Math.max(i, 0) + dir + list.length) % list.length];
      next.focus();
    };
    const searchInput = h("input", {
      class: "preset-search",
      type: "search",
      placeholder: "搜索预设…",
      "aria-label": "搜索预设（标题、公式、分类）",
      autocomplete: "off",
      spellcheck: "false"
    });
    const collator = new Intl.Collator("zh-Hans-CN", { numeric: true });
    const SORTERS = {
      cat: null,
      // 编排顺序（不排）：常用的已排在前面
      title: (a, b) => collator.compare(a.p.title, b.p.title)
    };
    const sortSel = h(
      "select",
      { class: "preset-sort", "aria-label": "预设排序方式" },
      h("option", { value: "cat" }, "按编排顺序"),
      h("option", { value: "title" }, "按名称")
    );
    const topRow = h(
      "div",
      { class: "preset-sort-row preset-search-row" },
      searchInput,
      h("span", { class: "preset-sort-label" }, "排序"),
      sortSel
    );
    root.append(topRow);
    offs.push(listen(searchInput, "input", () => {
      query = searchInput.value.trim().toLowerCase();
      applyFilter();
    }));
    const chipsRow = h("div", { class: "preset-cats", role: "group", "aria-label": "按分类筛选预设" });
    for (const c of cats) {
      const chip = h(
        "button",
        {
          class: "btn small ghost preset-cat",
          "data-cat": c.id,
          "aria-pressed": c.id === "all" ? "true" : "false",
          title: c.label
        },
        c.short || c.label,
        h("span", { class: "preset-chip-count" }, "0")
      );
      offs.push(listen(chip, "click", () => {
        activeCat = c.id;
        applyFilter();
      }));
      offs.push(listen(chip, "keydown", onChipKey(chipEls)));
      chipEls.push(chip);
      chipsRow.append(chip);
    }
    chipsRow.append(live);
    root.append(chipsRow);
    const kindRow = h("div", { class: "preset-kinds", role: "group", "aria-label": "按坐标系筛选预设" });
    const kindAll = h(
      "button",
      {
        class: "btn small ghost preset-kind-chip",
        "data-kind": "all",
        "aria-pressed": "true",
        title: "全部坐标系"
      },
      "全部",
      h("span", { class: "preset-chip-count" }, "0")
    );
    offs.push(listen(kindAll, "click", () => {
      activeKind = "all";
      applyFilter();
    }));
    kindChipEls.push(kindAll);
    kindRow.append(kindAll);
    for (const k of kinds) {
      const chip = h(
        "button",
        {
          class: "btn small ghost preset-kind-chip",
          "data-kind": k,
          "aria-pressed": "false",
          title: KIND_LABEL[k]
        },
        KIND_SHORT[k] || KIND_LABEL[k],
        h("span", { class: "preset-chip-count" }, "0")
      );
      offs.push(listen(chip, "click", () => {
        activeKind = k;
        applyFilter();
      }));
      kindChipEls.push(chip);
      kindRow.append(chip);
    }
    for (const chip of kindChipEls) offs.push(listen(chip, "keydown", onChipKey(kindChipEls)));
    root.append(kindRow);
    updateCounts();
    const rendered = [];
    for (const g of groups) {
      const titleEl = h(
        "div",
        { class: "group-title preset-group-title", "data-cat": g.cat ?? "" },
        g.label,
        h("span", { class: "preset-group-count" }, String(g.items.length))
      );
      root.append(titleEl);
      const items = [];
      for (const p of g.items) {
        const tex = p.kind === "parametric" ? `${p.texts[0]},\\; ${p.texts[1]}` : p.texts[0];
        const texEl = h("div", { class: "pc-tex" });
        katexTo(texEl, tex);
        const card = h(
          "div",
          { class: "preset-card", role: "button", tabindex: "0", "data-cat": catOf(p) ?? "", "data-kind": kindOf(p) },
          h(
            "div",
            { class: "pc-head" },
            h("div", { class: "pc-title" }, p.title),
            h("span", { class: "pc-kind" }, KIND_SHORT[p.kind] || p.kind)
          ),
          texEl
        );
        const use = async () => {
          if (app._touched && !await confirmDialog(
            `载入预设「${p.title}」会替换当前全部公式、参数与视图。
之后可用 Ctrl+Z 撤销。`,
            { title: "载入预设", confirmText: "载入" }
          )) return;
          app.applyPreset(p);
          toast(`已载入预设「${p.title}」`, "ok");
        };
        offs.push(listen(card, "click", use));
        offs.push(listen(card, "keydown", (e) => {
          if (e.key === "Enter" || e.key === " " || e.code === "Space") {
            e.preventDefault();
            use();
          }
        }));
        root.append(card);
        items.push({ p, cardEl: card, cat: catOf(p), kind: kindOf(p) });
      }
      rendered.push({ cat: g.cat, label: g.label, titleEl, items });
    }
    const applySort = () => {
      const cmp = SORTERS[sortSel.value] || SORTERS.cat;
      rendered.forEach((g, gi) => {
        const anchor = rendered[gi + 1]?.titleEl ?? emptyEl;
        const items = cmp ? [...g.items].sort(cmp) : g.items;
        for (const it2 of items) root.insertBefore(it2.cardEl, anchor);
      });
    };
    offs.push(listen(sortSel, "change", applySort));
    root.append(emptyEl);
    return () => {
      for (const off of offs) off();
    };
  }
  var EXPORT_FIELDS = {
    png: [
      { id: "width", label: "画面宽度（像素）", type: "select", opts: [["1280", "1280"], ["2048", "2048（推荐）"], ["3200", "3200"], ["4096", "4096"]], def: "2048" },
      { id: "transparent", label: "透明背景", type: "check", def: false }
    ],
    gif: [
      { id: "width", label: "画面宽度（像素）", type: "select", opts: [["480", "480"], ["640", "640（推荐）"], ["800", "800"]], def: "640" },
      { id: "fps", label: "帧率", type: "select", opts: [["12", "12 fps"], ["15", "15 fps（推荐）"], ["20", "20 fps"], ["24", "24 fps"]], def: "15" },
      { id: "duration", label: "时长（秒，视频总长）", type: "number", def: null, ph: "默认取动画时长" }
    ],
    mp4: [
      // 档位只写「画面宽」，不写 720p/1080p：导出高度按当前窗口的宽高比算
      // （exportLayout 里 h = cssH × k，cssH/cssW 取自画布实测尺寸），
      // 窗口不是 16:9 时，1280 拿到的就是 1280×746 而不是 1280×720。
      // 写成「720p」会让用户拿到的产物和预期不符——宁可只承诺宽度。
      { id: "width", label: "画面宽度（像素）", type: "select", opts: [["960", "960"], ["1280", "1280（推荐）"], ["1920", "1920"]], def: "1280" },
      { id: "fps", label: "帧率", type: "select", opts: [["24", "24 fps"], ["30", "30 fps（推荐）"], ["60", "60 fps"]], def: "30" },
      { id: "duration", label: "时长（秒，视频总长）", type: "number", def: null, ph: "默认取动画时长" }
    ]
  };
  var ExportDialog = class {
    constructor(app, root, bodyEl, runBtn, progWrap) {
      this.app = app;
      this.root = root;
      this.body = bodyEl;
      this.run = runBtn;
      this.prog = progWrap;
      this.fill = progWrap.querySelector(".fill");
      this.status = document.getElementById("export-status");
      this.fmt = "png";
      this.busy = false;
      this._offs = [];
      this._bodyOffs = [];
      root.querySelectorAll(".seg").forEach((b) => {
        this._offs.push(listen(b, "click", () => {
          if (this.busy) return;
          root.querySelectorAll(".seg").forEach((x) => {
            x.classList.remove("active");
            x.setAttribute("aria-pressed", "false");
          });
          b.classList.add("active");
          b.setAttribute("aria-pressed", "true");
          this.fmt = b.getAttribute("data-fmt");
          this.renderBody();
        }));
      });
      root.querySelectorAll(".seg").forEach((x) => {
        x.setAttribute("aria-pressed", x.classList.contains("active") ? "true" : "false");
      });
      this._offs.push(listen(runBtn, "click", () => this.run_()));
      this._onResize = () => {
        const m = document.getElementById("modal-export");
        if (!m || m.hidden) return;
        clearTimeout(this._sizeT);
        this._sizeT = setTimeout(() => this.updateSizeNote(), 80);
      };
      window.addEventListener("resize", this._onResize);
    }
    // App.destroy() 的契约：全局监听不留尾巴。弹层销毁后窗口尺寸再变，
    // 还会跑 updateSizeNote() 去算一个已经脱离文档的 body，并把整个 App 拖住不放
    destroy() {
      window.removeEventListener("resize", this._onResize);
      clearTimeout(this._sizeT);
      clearTimeout(this._closeT);
      for (const off of this._offs || []) off();
      this._offs = [];
      for (const off of this._bodyOffs || []) off();
      this._bodyOffs = [];
    }
    open() {
      clearTimeout(this._closeT);
      this.app.onFormulaInput?.flush?.();
      this.renderBody();
      this.prog.hidden = !this.busy;
      openModal("modal-export");
    }
    renderBody() {
      for (const off of this._bodyOffs || []) off();
      this._bodyOffs = [];
      clear(this.body);
      if (this.fmt === "mp4" && !videoCodecSupported()) {
        this.body.append(h("p", { class: "hint" }, "提示：当前浏览器不支持 WebCodecs 硬编码，将使用 MediaRecorder 录制（输出可能为 .webm，可正常播放与转换）。"));
      }
      const vis = this.app.visibleParams();
      const usedAnim = Object.entries(this.app.state.paramCfg).some(([n, c]) => c.animOn && vis.has(n));
      if (this.fmt !== "png" && !usedAnim) {
        this.body.append(h("p", { class: "hint" }, "提示：尚未勾选任何参数的「动画」，导出将是静止画面。可到「参数」页勾选，或直接导出 PNG。"));
      }
      const hasContent = (p) => (p && p.text || "").trim() || (p && p.text2 || "").trim();
      const bad = (this.app.compiled || []).map((c, i) => c && !c.ok && hasContent(c.plot) ? i + 1 : 0).filter(Boolean);
      if (bad.length) {
        this.body.append(h(
          "p",
          { class: "hint" },
          `提示：第 ${bad.join("、")} 条公式有解析错误，不会出现在导出结果里（错误在左侧「公式」页的提示条里）。`
        ));
      }
      const hidden = (this.app.state && this.app.state.plots || []).filter((p) => p && p.visible === false).length || 0;
      if (hidden) {
        this.body.append(h(
          "p",
          { class: "hint" },
          `提示：${hidden} 条曲线被隐藏（公式页的眼睛开关关着），不会出现在导出结果里。`
        ));
      }
      const parked = (this.app.state && this.app.state.parkedPlots || []).length || 0;
      if (parked) {
        this.body.append(h(
          "p",
          { class: "hint" },
          `提示：${parked} 条暂存的曲线（切走坐标系时收起的）当前不在画面上，不会出现在导出结果里。`
        ));
      }
      this.body.append(h("p", { class: "hint" }, this.fmt === "png" ? "提示：分辨率按屏幕布局整体放大——留白、线宽、字号随画面一起放大，导出图就是屏幕那张图的高清版。画面高度按当前窗口的宽高比算，实际像素见下方。" : `提示：「时长」是视频总长——动画周期 ${this.cycleSec()} 秒、导出 ${this.durSec()} 秒 = 视频里有 ${(this.durSec() / this.cycleSec()).toFixed(1)} 个循环，速度与屏幕一致。分辨率同样按屏幕布局整体放大，实际像素见下方。`));
      for (const f of EXPORT_FIELDS[this.fmt]) {
        if (f.type === "select") {
          const sel = h("select", { id: `ex-${f.id}` });
          for (const [v, label] of f.opts) sel.append(h("option", { value: v }, label));
          sel.value = f.def;
          this.body.append(h("div", { class: "field" }, h("label", { for: `ex-${f.id}` }, f.label), sel));
          if (f.id === "width") {
            this._bodyOffs.push(listen(sel, "change", () => this.updateSizeNote()));
            this.body.append(h("p", { class: "hint ex-size", id: "ex-size", role: "status", "aria-live": "polite" }));
            sel.setAttribute("aria-describedby", "ex-size");
          }
          if (f.id === "fps") this._bodyOffs.push(listen(sel, "change", () => this.updateSizeNote()));
        } else if (f.type === "check") {
          const chk = h("input", { type: "checkbox", id: `ex-${f.id}` });
          chk.checked = f.def;
          this.body.append(h("div", { class: "checks" }, h("label", {}, chk, f.label)));
        } else if (f.type === "number") {
          const inp = h("input", { type: "number", id: `ex-${f.id}`, step: "0.5", min: "0.5", max: "60", placeholder: f.ph || "" });
          this.body.append(h("div", { class: "field" }, h("label", { for: `ex-${f.id}` }, f.label), inp));
          if (f.id === "duration") this._bodyOffs.push(listen(inp, "input", () => this.updateSizeNote()));
        }
      }
      this.updateSizeNote();
    }
    // 表单当前值（时长留空时取动画时长——与 export.js 的兜底一致）
    formValue(id, dflt) {
      const el2 = this.body.querySelector(`#ex-${id}`);
      if (!el2) return dflt;
      const v = parseFloat(el2.value);
      return Number.isFinite(v) ? v : dflt;
    }
    // 动画周期（秒）：屏幕上一轮动画的长度。提示里不能写死「6 秒」——
    // 周期是用户可调滑块（0.5–60 秒），预设里也多是 5/7/8/9 秒。
    cycleSec() {
      const d = this.app?.state?.anim?.duration;
      return Number.isFinite(d) && d > 0 ? d : 6;
    }
    // 导出时长（秒）：填了就用填的，没填就用动画周期；夹取范围与 export.js 一致
    durSec() {
      return Math.min(60, Math.max(0.5, this.formValue("duration", this.cycleSec())));
    }
    // 实际导出尺寸：高度按当前窗口的宽高比算（exportLayout 与导出共用同一函数，
    // 这里只读不改），所以窗口一变就得重算
    sizeNoteText() {
      const f = EXPORT_FIELDS[this.fmt].find((x) => x.id === "width");
      if (!f) return null;
      const target = parseInt(this.formValue("width", 0), 10) || parseInt(f.def, 10);
      if (!Number.isFinite(target) || target <= 0) return null;
      const layout = exportLayout(this.app, target, {
        even: this.fmt !== "png",
        // PNG 不取偶数（PNG 无编码限制）
        maxPixels: MAX_EXPORT_PIXELS[this.fmt] || 0
      });
      if (!layout || !layout.w || !layout.h) return null;
      const head = `将导出 ${layout.w}×${layout.h} 像素`;
      const sw = Math.round(this.app?.canvas?.cssW || 0);
      const sh = Math.round(this.app?.canvas?.cssH || 0);
      const tail = layout.w < target - 1 ? `浏览器画布有像素上限，比 ${target} 宽自动等比缩小` : sw >= 80 && sh >= 80 ? `高度按当前窗口 ${sw}×${sh} 的宽高比算` : "高度按窗口的宽高比算";
      let note = `${head}（${tail}）`;
      if (this.fmt === "gif") {
        const fps = Math.min(30, Math.max(5, this.formValue("fps", 15) || 15));
        const dur = this.durSec();
        const { frames, delay } = gifTiming(fps, dur);
        const est = gifSizeEstimate(layout.w, layout.h, frames);
        const mb = (est / 1048576).toFixed(0);
        const cap = (GIF_MAX_BYTES / 1048576).toFixed(0);
        const real = frames * delay / 1e3;
        const realTxt = `，实际播放 ${real.toFixed(2)} 秒`;
        note = est > GIF_MAX_BYTES ? `${head}，但预计 GIF 约 ${mb}MB，超过 ${cap}MB 上限——请调小宽度、缩短时长或降低帧率` : `${note}，预计 GIF 约 ${mb}MB（上限 ${cap}MB）${realTxt}`;
      }
      return note;
    }
    updateSizeNote() {
      const el2 = this.body.querySelector(".ex-size");
      if (!el2) return;
      const text = this.sizeNoteText();
      el2.textContent = text || "";
      el2.hidden = !text;
    }
    opts() {
      const out = {};
      for (const f of EXPORT_FIELDS[this.fmt]) {
        const el2 = document.getElementById(`ex-${f.id}`);
        if (!el2) continue;
        if (f.type === "number") {
          let v = parseFloat(el2.value);
          if (Number.isFinite(v) && (v < 0.5 || v > 60)) {
            v = Math.min(60, Math.max(0.5, v));
            el2.value = String(v);
            toast(`时长需在 0.5–60 秒之间，已夹到 ${v} 秒`, "error");
          }
          out[f.id] = Number.isFinite(v) ? v : void 0;
          continue;
        }
        out[f.id] = f.type === "check" ? el2.checked : f.id === "width" ? parseInt(el2.value) : parseFloat(el2.value);
      }
      return out;
    }
    progress(p, msg) {
      this.prog.hidden = false;
      this.fill.style.width = `${Math.round(p * 100)}%`;
      const bar = this.fill.parentElement;
      if (bar) bar.setAttribute("aria-valuenow", String(Math.round(p * 100)));
      this.status.textContent = msg ?? `${Math.round(p * 100)}%`;
    }
    // 导出中：把焦点收回弹层内。禁用「开始导出」按钮会把焦点甩到 body ——
    // 模态的 Tab 焦点陷阱挂在弹层上（keydown 冒泡），焦点一旦跑到 body，
    // Tab 就能走到遮罩后面的界面（Enter 触发「载入预设」「重置视图」…），
    // 产物会「前半公式 A 后半公式 B」。_lock 只挡「关掉弹层」，挡不住键盘摸到后面。
    keepFocusInModal() {
      const m = document.getElementById("modal-export");
      const card = m && m.querySelector(".modal-card");
      if (!card) return;
      try {
        card.focus({ preventScroll: true });
      } catch {
        card.focus();
      }
    }
    async run_() {
      if (this.busy) return;
      this.busy = true;
      clearTimeout(this._closeT);
      this.run.disabled = true;
      this.root.querySelectorAll(".seg").forEach((b) => b.setAttribute("aria-disabled", "true"));
      const modalEl = document.getElementById("modal-export");
      if (modalEl) modalEl._lock = true;
      const prevInExport = this.app._inExport;
      this.app._inExport = true;
      this.keepFocusInModal();
      let wasPlaying = this.app.state.anim.playing;
      try {
        this.app.onFormulaInput.flush();
        wasPlaying = this.app.state.anim.playing;
        if (this.fmt === "png") {
          this.progress(0.3, "正在渲染…");
          await exportPng(this.app, this.opts());
          this.progress(1, "完成");
          toast("PNG 已导出", "ok");
        } else if (this.fmt === "gif") {
          if (wasPlaying) this.app.pause();
          const bytes2 = await exportGif(this.app, this.opts(), (p) => this.progress(p, `GIF ${Math.round(p * 100)}%`));
          const mb = (bytes2 / 1048576).toFixed(1);
          toast(bytes2 > GIF_MAX_BYTES ? `GIF 已导出（实际 ${mb}MB，超过 ${(GIF_MAX_BYTES / 1048576).toFixed(0)}MB 上限）` : `GIF 已导出（${mb}MB）`, "ok");
        } else {
          if (wasPlaying) this.app.pause();
          this.progress(0.02, "准备编码器…");
          const ext = await exportMp4(this.app, this.opts(), (p) => this.progress(p, `编码 ${Math.round(p * 100)}%`));
          toast(ext === "webm" ? "视频已导出（webm 格式）" : "MP4 已导出", "ok");
        }
        this._closeT = setTimeout(() => closeModal(document.getElementById("modal-export")), 600);
      } catch (e) {
        console.error(e);
        toast(`导出失败：${String(e?.message || e).slice(0, 80)}——可尝试更换格式、调小尺寸或缩短时长`, "error");
        this.progress(0, "失败");
      } finally {
        this.busy = false;
        this.run.disabled = false;
        this.root.querySelectorAll(".seg").forEach((b) => b.removeAttribute("aria-disabled"));
        if (modalEl) modalEl._lock = false;
        this.app._inExport = prevInExport;
        if (wasPlaying) this.app.play();
        try {
          this.run.focus({ preventScroll: true });
        } catch {
        }
      }
    }
  };
  function buildHelp(root) {
    clear(root);
    root.innerHTML = `
  <p class="help-lead">写公式 → 调参数 → 播动画 → 存结果，四步就够了。下面按卡片分块捡你需要的看。</p>

  <ol class="help-steps">
    <li class="help-step"><span class="help-step-no">1</span><p><strong>写公式</strong>　左侧「公式」页输入表达式，LaTeX 与普通写法都能用</p></li>
    <li class="help-step"><span class="help-step-no">2</span><p><strong>调参数</strong>　到「参数」页拖滑块，公式里的字母自动变成滑块</p></li>
    <li class="help-step"><span class="help-step-no">3</span><p><strong>播动画</strong>　勾上参数的「动画」，按 <kbd>空格</kbd> 开始播放</p></li>
    <li class="help-step"><span class="help-step-no">4</span><p><strong>存结果</strong>　点「导出」存 GIF / MP4 / PNG，或「分享」把链接发给对方</p></li>
  </ol>
  <p class="help-tip">想先看效果？「预设」页签有现成例题，点一张卡片即可载入，载入后仍可 <kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销。</p>

  <div class="help-cols">
    <section class="help-card">
      <h4>公式怎么写</h4>
      <div class="help-syntax">
        <p class="hs-tag">LaTeX 写法</p>
        <p class="hs-code"><code>\\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}</code></p>
        <p class="hs-note">含反斜杠命令时按 LaTeX 解析</p>
      </div>
      <div class="help-syntax">
        <p class="hs-tag">普通写法</p>
        <p class="hs-code"><code>A sin(omega x) e^(-0.2x)</code></p>
        <p class="hs-note">支持隐式乘法：<code>2x</code>、<code>A sin x</code></p>
      </div>
      <p>自变量由坐标系决定：直角坐标 <code>x</code>、极坐标 <code>\\theta</code>、参数方程 <code>t</code>、3D 曲面 <code>x</code> 与 <code>y</code>；
      公式里其余字母都会变成可调参数。</p>
      <p>左端可以写 <code>y = …</code> 或 <code>f(x) = …</code>；参数方程在同一个输入框里写两行——第一行 <code>x(t)</code>、第二行 <code>y(t)</code>。</p>
      <details class="help-more">
        <summary>「公式」页下方的符号键盘能插什么？</summary>
        <p>点一下就把常用记号插到光标处：分式、根号、上下标、各类定界符、三角与反三角、对数与幂函数、标注（<code>\\hat</code> <code>\\bar</code> <code>\\vec</code>）、关系与逻辑、运算符、全部希腊字母。鼠标悬停每个键能看到它插入的写法。</p>
      </details>
    </section>

    <section class="help-card">
      <h4>视图与画布</h4>
      <p><strong>视图跟着公式走</strong>：顶栏只列这条公式画得出的坐标系，画不出的收在「更多视图」里；带 ★ 的是更贴切、但当前也能画的推荐，点一下即可切过去。</p>
      <p>画布上：拖拽平移，滚轮（或双指捏合）缩放，双击重置，悬停曲线可看数值。
      3D 曲面可拖拽旋转，或勾「自动旋转」。</p>
      <p><strong>「自动适配 y」</strong>（图形页的勾选框）让 y 范围跟着曲线走：改公式、调参数、播放时窗口自动撑到刚好包住曲线。拖动画布、滚轮缩放或手改范围都会把它关掉（窗口改由你接管），勾回来即恢复跟随；「自动适配」按钮是立即按当前曲线重适配一次。</p>
      <p>「等比例轴」让 x、y 的单位长度一致（圆不会被拉成椭圆），此时显示范围会自动撑开以容纳整条曲线。</p>
    </section>

    <section class="help-card">
      <h4>参数与曲线</h4>
      <p>参数页顶部可按名称筛选滑块（<kbd>Esc</kbd> 清空）；「全部动画 / 停用动画」只对画面上用到的参数生效，「全部复位」则把所有参数都复位到区间中值。</p>
      <p>参数值总落在滑块步长的网格上；改了上下限或步长，数值会自动对齐到新的网格。</p>
      <p>每条曲线右侧可复制、隐藏、删除，最多 12 条；切到参数方程或 3D 时，多余的曲线自动暂存，切回即恢复。</p>
    </section>

    <section class="help-card">
      <h4>动画</h4>
      <p>勾上参数的「动画」，播放时它从当前值出发在区间内往返：「循环往复」走满下限 ↔ 上限，「单程折返」只在当前值 ↔ 上限之间往返。</p>
      <p>「相位」把某个参数的波形整体平移，用来错开多个参数的节奏；「倒放」让整条时间轴反向展开，波形形状不变。</p>
      <p>「图形」页的<strong>轨迹拖影</strong>可选渐隐残影或累积保持，导出 GIF / MP4 时会一并带上。</p>
    </section>

    <section class="help-card">
      <h4>导出与分享</h4>
      <p>导出可选 PNG 静帧、GIF 动图、MP4 视频（浏览器不支持编码时回退 WebM）。</p>
      <p>面板里的「时长」是<strong>视频总长</strong>，不是单个循环的长度；分辨率按屏幕布局整体放大，面板会实时写出实际像素。</p>
      <p>「分享」复制一条含公式、参数与视图的链接，对方打开即还原；你的编辑也会自动存在本地，刷新不丢。</p>
    </section>
  </div>

  <section class="help-card help-full">
      <h4>快捷键</h4>
      <table>
        <thead><tr><th>按键</th><th>作用</th><th>按键</th><th>作用</th></tr></thead>
        <tbody>
          <tr><td><kbd>空格</kbd></td><td>播放 / 暂停</td><td><kbd>←</kbd> <kbd>→</kbd></td><td>快退 / 快进 5%</td></tr>
          <tr><td><kbd>R</kbd></td><td>重置视图</td><td><kbd>T</kbd></td><td>切换主题</td></tr>
          <tr><td><kbd>E</kbd></td><td>导出</td><td><kbd>H</kbd> / <kbd>?</kbd></td><td>帮助</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>Z</kbd></td><td>撤销</td><td><kbd>Ctrl</kbd>+<kbd>Y</kbd></td><td>重做</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>关闭弹层</td><td><kbd>双击画布</kbd></td><td>重置视图</td></tr>
        </tbody>
      </table>
      <p>点一下画布让它获得焦点后，还可用：<kbd>Shift</kbd>+方向键平移（3D 为旋转视角）、<kbd>+</kbd> / <kbd>-</kbd> 缩放、<kbd>0</kbd> 重置视图。</p>
  </section>

  <div class="help-foot">开发者：关济寰 <a href="https://www.guanjihuan.com/about" target="_blank" rel="noopener">https://www.guanjihuan.com/about</a></div>`;
  }

  // src/main.js
  var KINDS2 = [
    ["cartesian", "直角坐标"],
    ["polar", "极坐标"],
    ["parametric", "参数方程"],
    ["surface", "3D 曲面"]
  ];
  var T_DOMAIN_DEFAULT = { polar: [0, TAU4], parametric: [0, TAU4] };
  var App = class {
    constructor() {
      this._seq = 0;
      this._editSeq = 0;
      this._shareSeq = 0;
      const flushSave = debounce(() => {
        if (!saveLocal(this.state, this._parkedPayload())) this._warnStorage();
        if (location.hash && location.hash.startsWith("#s=") && this._editSeq > this._shareSeq) {
          try {
            history.replaceState(null, "", location.pathname + location.search);
          } catch {
          }
        }
      }, 500);
      this._imported = false;
      this._keepDraft = false;
      this._scheduleSave = () => {
        this._imported = false;
        this._keepDraft = false;
        this._editSeq = ++this._seq;
        this._touched = true;
        flushSave();
      };
      this._flushSave = flushSave;
      this._afterRestore = () => {
        if (this._imported) return;
        this._scheduleSave();
      };
      this._onPageHide = () => {
        if (this._imported && this._keepDraft) return;
        if (!saveLocal(this.state, this._parkedPayload())) this._warnStorage();
      };
      window.addEventListener("pagehide", this._onPageHide);
      this._onHash = () => {
        if (this._inExport) return;
        const sh = decodeShareUrl();
        if (!sh) {
          const bad = badShareMessage();
          if (bad) toast(bad, "error");
          return;
        }
        this._settlePendingEdits();
        this._history?.flush();
        const beforeImport = this._history?.snapshot();
        mergeShareState(this.state, sh);
        this._imported = true;
        this._keepDraft = !!loadLocal();
        this._kindPinned = false;
        this.recomputeTheme();
        this.pause();
        this.recompile(true, false, { skipResults: true });
        this._paramToastAt?.clear();
        this.plots.structuralChange();
        this.syncKindUI();
        syncViewInputs(this);
        this.updateTimelineUI();
        this.canvas.clearTrail();
        this._history?.afterImport(beforeImport);
        try {
          history.replaceState(null, "", location.pathname + location.search);
        } catch {
        }
        toast("已从分享链接还原", "ok");
      };
      window.addEventListener("hashchange", this._onHash);
      this._settlePendingEdits = () => {
        this.onFormulaInput?.flush?.();
        this._flushSave?.flush?.();
      };
      const shared = decodeShareUrl();
      this._badShare = !shared && /^#s=/.test(location.hash || "");
      const localDraft = loadLocal();
      const draft = shared ? null : localDraft;
      this._touched = !!draft;
      this.state = shared || draft || applyPreset(defaultState(), PRESETS.find((p) => p.id === "damped"));
      if (shared) {
        this._imported = true;
        this._keepDraft = !!localDraft;
      }
      if (shared) {
        try {
          history.replaceState(null, "", location.pathname + location.search);
        } catch {
        }
      }
      this._fromShare = !!shared;
      this.values = {};
      this.compiled = [];
      this._fitKey = null;
      this._fitComp = null;
      this._fitFloor = null;
      this._scrubPhase = 0;
      this.tok = tokens("light");
      this.canvas = new PlotCanvas(document.getElementById("plot-wrap"), {
        getState: () => this.state,
        getCompiled: () => this.compiled,
        getValues: () => this.values,
        getTokens: () => this.tok,
        onViewChange: (moved) => this.onViewChange(moved),
        onResize: () => this.rerender(),
        onHover: (hv, tr) => this.showTooltip(hv, tr),
        onResetView: () => this.resetView()
      });
      this.plots = new PlotsPanel(this, document.getElementById("plot-list"));
      this.params = new ParamPanel(this, document.getElementById("param-list"));
      this._offKeypad = buildKeypad(document.getElementById("keypad"), this.plots);
      this._offView = wireViewPanel(this);
      if (shared && localDraft) this._history?.pushPreviousState(localDraft);
      this._offPresets = buildPresetGrid(this, document.getElementById("preset-grid"));
      buildHelp(document.getElementById("help-body"));
      this.exportDlg = new ExportDialog(
        this,
        document.querySelector("#modal-export .export-tabs"),
        document.getElementById("export-body"),
        document.getElementById("btn-do-export"),
        document.querySelector("#modal-export .export-progress")
      );
      this._offs = [];
      this.buildKindTabs();
      this.bindTopbar();
      this.bindSidebarTabs();
      this.bindAnim();
      this.bindKeyboard();
      this.bindAddPlot();
      this.bindEmptyState();
      this.recomputeTheme();
      this.onFormulaInput = debounce(() => {
        clearViewBase(this.state);
        this.recompile(false, false, { autoKind: true });
      }, 260);
      this.refreshAll();
      this._raf = requestAnimationFrame((t) => this.loop(t));
    }
    // ---------- 主题 ----------
    // 主题按钮的两个档位图标：内联 SVG（§151）。Unicode 字形 ☾（月牙）在
    // 13px 下只有 ~7% 着墨、笔画随系统字体漂移，深色底上几乎看不见；
    // SVG 笔画粗细可控、三平台渲染一致。填色 currentColor 跟随按钮配色。
    _themeIcon(mode) {
      const paths = {
        light: '<circle cx="12" cy="12" r="4.6"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>',
        dark: '<path d="M19.5 13.5A8 8 0 0 1 10.5 4.5 8 8 0 1 0 19.5 13.5Z" fill="currentColor" stroke="none"/>'
      };
      return `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[mode] || paths.dark}</svg>`;
    }
    recomputeTheme() {
      const mode = resolveTheme(this.state.theme);
      const dark = mode === "dark";
      document.documentElement.setAttribute("data-theme", mode);
      this.tok = tokens(mode);
      this.plots.updateSwatches();
      const themeBtn = document.getElementById("btn-theme");
      themeBtn.innerHTML = this._themeIcon(mode);
      const thName = dark ? "深色" : "浅色";
      themeBtn.setAttribute("aria-label", `主题：${thName}，点击切换`);
      themeBtn.title = `主题：${thName}（T）`;
      this.canvas?.clearTrail();
    }
    // 配额满/隐私模式下 localStorage 静默失败 = 关标签页全丢且用户无从得知
    // （README 承诺「本地草稿自动保存」）。一次会话只提示一次，error 级较长停留
    _warnStorage() {
      if (this._storageWarned) return;
      this._storageWarned = true;
      toast("本地存储不可用或已满，改动不会被保存，请用「分享」备份", "error");
    }
    // ---------- 编译 / 渲染 ----------
    // opts.skipResults：紧随其后的 plots.structuralChange() 会用最新 compiled 兜底刷新
    // 预览，这里再刷一遍就是双倍工作；opts.skipFit：调用方稍后会重置视图再 autoFit
    // （切换类型/加载示例），对旧视图的这次适配注定被覆盖，纯属无用功
    recompile(initial = false, pruneParams = false, opts = {}) {
      const before = new Set(Object.keys(this.state.paramCfg));
      this.compiled = compileAll(this.state);
      this._detect = detectViews(this.state);
      const used = syncParams(this.state, pruneParams, this.compiled);
      if (pruneParams) this._paramToastAt?.clear();
      this.values = computeValues(this.state, this.state.anim.progress);
      this._fitFloor = null;
      clearFrameFit();
      if (this.state.view2d.autoY && !opts.skipFit) autoFit(this.state, this.compiled, this.values);
      if (!opts.skipResults) this.plots.refreshResults(this.compiled);
      this.params.sync(this.visibleParams());
      this.params.refresh();
      this.updateErrorStrip();
      this.renderKindTabs();
      const switched = opts.autoKind ? this.autoPickView() : false;
      this.canvas.clearTrail();
      this.rerender();
      if (!initial) {
        this._scheduleSave();
      }
      if (!initial && !switched) {
        const added = Object.keys(this.state.paramCfg).filter((n) => !before.has(n));
        const now = Date.now();
        this._paramToastAt ?? (this._paramToastAt = /* @__PURE__ */ new Map());
        const fresh = added.filter((n) => now - (this._paramToastAt.get(n) ?? -1e12) > 1e4);
        for (const n of fresh) this._paramToastAt.set(n, now);
        if (fresh.length) toast(`识别到新参数：${fresh.join("、")}（可在「参数」页调整）`, "ok");
        const capped = used.filter((n) => !this.state.paramCfg[n]);
        if (capped.length && now - (this._paramToastAt.get("\0cap") ?? -1e12) > 1e4) {
          this._paramToastAt.set("\0cap", now);
          toast(`参数数量已达 48 上限：${capped.join("、")} 不可调节，请精简参数名`, "error");
        }
      }
      this._warnOutOfWindow();
    }
    // 「曲线在窗口外」的一次性提醒（autoY 关闭 + recompile 路径专用）。
    // 判据用 201 点采样（N=200；比 autoFit 的 401 点疏一倍——提醒不需要
    // 那么准，省一半求值）：可见曲线的有限样本里，
    // 有意义的比例落在 y 窗口外（且不在窗口同一侧的无穷方向上——
    // 那是 tan 这类渐近线，窗口本来就装不下，说了也白说）。
    _warnOutOfWindow() {
      const st = this.state;
      if (st.kind !== "cartesian" || st.view2d.autoY) return;
      const now = Date.now();
      this._oowToastAt ?? (this._oowToastAt = 0);
      if (now - this._oowToastAt < 1e4) return;
      const v2 = st.view2d;
      const span2 = Math.max(v2.yMax - v2.yMin, 1e-12);
      const N = 200;
      let total = 0, outside = 0;
      let sawAbove = false, sawBelow = false;
      const rt = runtime();
      const scope = { ...this.values };
      for (const c of this.compiled) {
        if (!c.ok || !c.plot.visible) continue;
        const fn = c.results[0].fn;
        for (let i = 0; i <= N; i++) {
          scope.x = v2.xMin + (v2.xMax - v2.xMin) * (i / N);
          let y;
          try {
            y = fn(scope, rt);
          } catch {
            continue;
          }
          if (typeof y !== "number" || !Number.isFinite(y)) continue;
          total++;
          if (y > v2.yMax + span2 * 0.15) {
            outside++;
            sawAbove = true;
          } else if (y < v2.yMin - span2 * 0.15) {
            outside++;
            sawBelow = true;
          }
        }
      }
      if (total < 40 || outside < total * 0.5) return;
      this._oowToastAt = now;
      toast(
        sawAbove && sawBelow ? "曲线明显超出当前 y 范围：「自动适配 y」已关闭（拖过画布或改过范围会关掉它），可勾回「图形」页的该开关或点「自动适配」" : "曲线有一大段落在当前 y 范围之外：「自动适配 y」已关闭，可勾回「图形」页的该开关或点「自动适配」",
        "info",
        "oow"
      );
    }
    // 公式改了以后自动挑一个画得出来的视图：
    //   · 当前视图根本画不出这条公式 → 必须换（不然用户盯着一条空画面）
    //   · 当前视图还画得出来，但把公式的自变量降级成了参数 → 也换
    //     （「x·y」在直角坐标下 y 只是根滑块，而在曲面下 x、y 都是自变量）
    // 用户手动选过的视图（this._kindPinned）在「还能画」时不被抢：
    // 只有当前视图彻底画不出来时才换 —— 那不是抢，是救。
    autoPickView() {
      const det = this._detect;
      if (!det || det.empty) return false;
      const dec = decideSwitch(this.state, det);
      if (dec.action !== "switch") return false;
      if (!dec.force && this._kindPinned) return false;
      const to = dec.det.recommended;
      if (!to || to === this.state.kind) return false;
      if (dec.force) this._kindPinned = false;
      this._kindReason = dec.det.reason;
      this.setKind(to);
      return true;
    }
    // 把某个参数动画的时间原点移到当前进度（手动改值时调用）：
    // 动画波形在此处正好取到该值，曲线不会跳变
    reanchorParam(name) {
      const cfg = this.state.paramCfg[name];
      if (!cfg) return;
      setAnchor(cfg, this.state.anim.progress);
    }
    // 当前画面（看得见的曲线）真正用到的参数名集合。
    // 隐藏的曲线、暂存的曲线都不算：它们的参数照样留在 paramCfg 里
    // （切回来时滑块值不丢），但动画不能作用在看不见的东西上。
    visibleParams() {
      return visibleParamNames(this.compiled);
    }
    valuesChanged() {
      this.values = computeValues(this.state, this.state.anim.progress);
      if (this.state.view2d.autoY && !this.state.anim.playing) autoFit(this.state, this.compiled, this.values, this._fitFloor);
      this.rerender();
      this.params?.sync(this.visibleParams());
      this.params?.refresh();
      this._scheduleSave();
    }
    rerender() {
      this.updateEmptyState();
      this.canvas.render(this.state.anim.playing);
      if (this.state.view2d.autoY && this.state.kind !== "surface" && refineFitFromFrame(this.state, this.canvas.frame)) {
        this.canvas.render(this.state.anim.playing);
      }
      if (this.state.view2d.autoY && this.state.kind !== "surface") {
        this._fitFloor = lastFrameFit();
      }
      this.updateEmptyState();
      const sig = this.viewSig();
      if (sig !== this._viewSig) {
        this._viewSig = sig;
        syncViewInputs(this);
      }
      this.updateEqHint();
    }
    // 等比例轴会撑大可视窗口（输入框里保留的是用户请求的范围），
    // 把画面上「实际显示」的范围提示出来，避免面板与画面看起来对不上
    updateEqHint() {
      const el2 = document.getElementById("view-eq-hint");
      if (!el2) return;
      const st = this.state;
      const fr = this.canvas && this.canvas.frame;
      let txt = "";
      if (st.style.equalAspect && st.kind !== "surface" && fr && fr.view) {
        const v = fr.view, s = st.view2d;
        const diff = Math.abs(v.xMin - s.xMin) > 1e-9 || Math.abs(v.xMax - s.xMax) > 1e-9 || Math.abs(v.yMin - s.yMin) > 1e-9 || Math.abs(v.yMax - s.yMax) > 1e-9;
        if (diff) {
          txt = `等比例轴：画面实际显示 x ${fmtVal(v.xMin, 4)} ~ ${fmtVal(v.xMax, 4)}，y ${fmtVal(v.yMin, 4)} ~ ${fmtVal(v.yMax, 4)}（上面的输入框是你请求的范围）`;
        }
      }
      if (el2.textContent !== txt) el2.textContent = txt;
      el2.hidden = !txt;
    }
    // 「图形」页里那些会显示出来的视图数值的指纹（变了才需要刷新面板）。
    // autoY 必须进指纹：它有自己的界面开关（#v-autoy），拖画布/缩放/手改范围
    // 会把它静默关掉 —— 不进指纹的话，关掉之后勾选框永远停在「勾着」，
    // 用户看到的设置与实际行为分家（这正是这条开关要消灭的事）。
    viewSig() {
      const v = this.state.view2d, v3 = this.state.view3d;
      return [
        v.xMin,
        v.xMax,
        v.yMin,
        v.yMax,
        v.tMin,
        v.tMax,
        v.autoY,
        v3.xMin,
        v3.xMax,
        v3.yMin,
        v3.yMax,
        v3.zMin,
        v3.zMax,
        v3.res,
        v3.zRatio
      ].join("|");
    }
    refreshAll() {
      this.recomputeTheme();
      this.recompile(true);
      syncViewInputs(this);
      syncDomainVisibility(this);
      this.updateTimelineUI();
    }
    structuralChange(pruneParams = true) {
      this._cancelPendingFormula();
      this.recompile(false, pruneParams, { skipResults: true });
      this.plots.structuralChange();
      this._scheduleSave();
    }
    // 结构变化（增删曲线、清空全部、载入空状态示例）要让挂起的公式重编译作废：
    //
    // 那个回调（clearViewBase + recompile(autoKind)）带的是「用户改公式」的语义 ——
    // autoKind 会按新公式重判视图。而结构变化不该把用户的视图抢走
    // （main.js 里 recompile 的注释就是这么写的：「增删曲线、载入预设、
    // 撤销重做都不该把用户的视图抢走」）。
    //
    // 以前只有载入预设与撤销还原两条路径会取消它，添加曲线 / 清空 / 示例都没有 ——
    // 于是用户在 260ms 防抖窗口里打完字就点「添加曲线」，排队的回调随后落地：
    // 自动跳到别的坐标系，并把用户刚加的那条曲线暂存起来（提示「已暂存 1 条曲线」），
    // 与用户做的事毫无关系。
    //
    // 取消是安全的：公式文本是「立即」写进 state 的（plots.js 的 writeBox），
    // 结构变化自己的重编译会把这份文本一并编译进去。
    _cancelPendingFormula() {
      this.onFormulaInput?.cancel?.();
    }
    updateErrorStrip() {
      const strip = document.getElementById("error-strip");
      const errs = [];
      for (const c of this.compiled) {
        if (c.ok) continue;
        const msg = c.error?.msg || c.results.find((x) => x && x.error)?.error?.msg;
        if (msg) errs.push(msg);
      }
      if (errs.length) {
        const msg = "⚠ " + errs[0] + (errs.length > 1 ? `（另有 ${errs.length - 1} 条公式也有错误）` : "");
        strip.hidden = false;
        if (strip.textContent !== msg) strip.textContent = msg;
      } else strip.hidden = true;
    }
    // 空状态：没有可绘制曲线时给出引导；并同步一条读屏用的文字描述
    updateEmptyState() {
      const el2 = document.getElementById("empty-state");
      const status = document.getElementById("plot-status");
      let count = 0;
      for (const c of this.compiled) if (c.ok && c.plot.visible) count++;
      const has = count > 0;
      const anyText = this.state.plots.some((p) => (p.text || "").trim() || (p.text2 || "").trim());
      const hide = has || anyText;
      if (el2 && el2.hidden !== hide) {
        el2.hidden = hide;
        if (!hide) {
          this.rollEmptyExamples();
          this.syncEmptyExamples();
        }
      }
      if (status) {
        let txt;
        if (!has) {
          if (anyText && this.state.plots.every((p) => !p.visible)) {
            txt = "所有曲线已被隐藏：点曲线行右侧的眼睛图标重新显示。";
          } else if (anyText) {
            const firstErr = this.compiled.find((c) => !c.ok);
            const msg = firstErr?.error?.msg || firstErr?.results?.find((x) => x && x.error)?.error?.msg;
            txt = msg ? `已输入的公式无法绘制：${msg}` : "已输入的公式暂时画不出来：请检查左侧的公式。";
          } else {
            txt = "绘图区为空：请在左侧输入一个公式。";
          }
        } else {
          const kindName2 = { cartesian: "直角坐标曲线", polar: "极坐标曲线", parametric: "参数曲线", surface: "3D 曲面" }[this.state.kind] || "图形";
          const names = [];
          for (const c of this.compiled) {
            if (c.ok && c.plot.visible) {
              const [ex, ey] = paramExprs(c.plot);
              const label = this.state.kind === "parametric" && ey ? `${ex}, ${ey}` : ex || ey || "";
              if (label.trim()) names.push(label);
            }
            if (names.length >= 6) break;
          }
          const fr = this.canvas && this.canvas.frame;
          if (fr && fr.barren) {
            txt = this.state.kind === "surface" ? "当前区域内没有有效数值：曲面在采样域内的取值是 NaN 或无穷大，请换一个式子或调整曲面范围。" : `已输入的公式画不出点：在当前区域内取值是 NaN 或无穷大（如 1/0、√(-1)），请换一个式子或调整区域。`;
          } else {
            txt = `当前显示 ${count} 条${kindName2}：${names.join("；")}`;
          }
        }
        if (status.textContent !== txt) status.textContent = txt;
      }
      return has;
    }
    // 空状态里的快捷入口
    bindEmptyState() {
      const box2 = document.getElementById("empty-state");
      if (!box2) return;
      this._esPicks ?? (this._esPicks = /* @__PURE__ */ new Map());
      this.onEl(box2, "click", (e) => {
        const btn = e.target.closest("button");
        if (!btn) return;
        if (btn.dataset.es === "presets") {
          this.showPresetsTab();
          return;
        }
        const slot = btn.dataset.esSlot;
        if (slot === void 0) return;
        const ex = this._esPicks.get(this.state.kind)?.[Number(slot)];
        if (!ex) return;
        const st = this.state;
        if (!st.plots.length) st.plots = [{ id: uid(), text: "", text2: "", visible: true }];
        st.plots[0].text = ex.texts[0] || "";
        st.plots[0].text2 = ex.texts[1] || "";
        this.applyExampleParams(ex);
        this._cancelPendingFormula();
        clearViewBase(st);
        this.recompile(false, true, { skipResults: true, skipFit: true });
        this.plots.structuralChange();
        if (st.view2d.autoY || st.kind !== "cartesian") {
          const keepAutoY = st.view2d.autoY;
          Object.assign(st.view2d, DEFAULT_VIEW2D, { autoY: keepAutoY });
          autoFit(st, this.compiled, this.values);
          this.rerender();
        }
        this._scheduleSave();
        const ta = this.plots.root.querySelector(".plot-item .f-input");
        if (ta) {
          ta.focus();
          ta.setSelectionRange(ta.value.length, ta.value.length);
        }
      });
      this.syncEmptyExamples();
    }
    // 按当前坐标系更新空状态里的示例按钮文案
    syncEmptyExamples() {
      const kind = this.state.kind;
      const picks = this._esPicks?.get(kind) || this.rollEmptyExamples(kind);
      document.querySelectorAll("#empty-state [data-es-slot]").forEach((btn) => {
        const i = Number(btn.dataset.esSlot);
        const ex = picks[i];
        btn.textContent = ex ? `示例：${ex.label}` : "示例";
        btn.title = ex ? ex.texts.join("，") : "";
        btn.hidden = !ex;
      });
    }
    // 随机抽一组示例（避开当前展示的那两条，保证「换个花样」而不是反复同一对）
    rollEmptyExamples(kind = this.state.kind) {
      this._esPicks ?? (this._esPicks = /* @__PURE__ */ new Map());
      const prev = this._esPicks.get(kind) || [];
      const picks = pickEmptyExamples(kind, 2, prev);
      this._esPicks.set(kind, picks);
      return picks;
    }
    // 点示例时把这条示例的参数初值写进参数表：
    // 按钮文案说的是「三瓣玫瑰」，参数表里的 k 却还是 1，画出来就是五瓣 ——
    // 文案与画面对不上。滑块区间也要容得下这个初值（默认区间 ±5，
    // 初值在外面就把区间撑开，而不是把初值夹回区间里改掉含义）。
    applyExampleParams(ex) {
      const params = ex?.params;
      if (!params) return;
      const cfg = this.state.paramCfg;
      for (const [name, v] of Object.entries(params)) {
        if (!Number.isFinite(v)) continue;
        if (!Object.prototype.hasOwnProperty.call(cfg, name)) {
          cfg[name] = { ...defaultParamCfg() };
        }
        const c = cfg[name];
        if (v < c.min) c.min = v;
        if (v > c.max) c.max = v;
        c.v = snapParamValue(c, v);
      }
    }
    // ---------- 画布回调 ----------
    onViewChange(moved) {
      if (moved) {
        this.state.view2d.autoY = false;
        this.canvas.clearTrail();
      }
      this.rerender();
      this._scheduleSave();
      syncViewInputs(this);
    }
    onViewEdit() {
      this.state.view2d.autoY = false;
      this.canvas.clearTrail();
      this.rerender();
    }
    // t 起点/终点的改动：t 是「采样域」（极坐标/参数方程里曲线按 t 采样），
    // 不是显示窗口。改它不等于「用户接管了窗口」——不能顺手关掉自动适配 y：
    // 那是一个用户没要求过的设置改动，还会进存档与分享链接。
    // 正确做法：autoY 保持原样，按新的采样域把窗口重新适配一遍
    // （极坐标/参数方程下曲线挪了位，窗口要跟着走）。
    onDomainEdit() {
      this.canvas.clearTrail();
      if (this.state.view2d.autoY) autoFit(this.state, this.compiled, this.values, this._fitFloor);
      this.rerender();
    }
    resetView() {
      if (this.state.kind === "surface") {
        const base3 = this.state.viewBase?.v3 || null;
        Object.assign(this.state.view3d, DEFAULT_VIEW3D, base3 || {});
        this.state.view3d.zMin = null;
        this.state.view3d.zMax = null;
        this.state.view3d.yaw = 0.7;
        this.state.view3d.pitch = 0.5;
        this.state.view3d.zoom = 1;
        this.canvas.clearTrail();
      } else {
        const keepAutoY = this.state.view2d.autoY;
        const base2 = this.state.viewBase?.v2 || null;
        Object.assign(this.state.view2d, DEFAULT_VIEW2D, base2 || {}, { autoY: keepAutoY });
        const td = this.state.viewBase?.t || T_DOMAIN_DEFAULT[this.state.kind];
        if (td) {
          this.state.view2d.tMin = td[0];
          this.state.view2d.tMax = td[1];
        }
        autoFit(this.state, this.compiled, this.values);
        this.canvas.clearTrail();
      }
      this.rerender();
      syncViewInputs(this);
      this._scheduleSave();
    }
    showTooltip(hv, tr) {
      const tip = document.getElementById("tooltip");
      if (!hv) {
        tip.hidden = true;
        return;
      }
      tip.hidden = false;
      const rows = hv.hits.map((hit) => h(
        "div",
        { class: "t-row" },
        h("span", { class: "t-dot", style: `background:${hit.color}` }),
        h("span", {}, `${hit.label}: `),
        h("span", { class: "mono" }, fmtVal(hit.value))
      ));
      const head = h("div", { class: "t-x mono" }, hv.vertical ? `x = ${fmtVal(hv.x)}` : `(${fmtVal(hv.x)}, ${fmtVal(hv.y)})`);
      clear(tip);
      tip.append(head, ...rows);
      const cw = this.canvas.cssW, chH = this.canvas.cssH;
      const px = tr ? tr.sx(hv.x) : hv.px;
      let left = (hv.vertical ? px : hv.px) + 14;
      let top = hv.vertical ? 24 : (hv.py ?? 24) + 14;
      const tw = tip.offsetWidth || 120, th = tip.offsetHeight || 40;
      if (left + tw > cw) left = (hv.vertical ? px : hv.px) - tw - 14;
      if (top + th > chH) top = chH - th - 8;
      tip.style.left = Math.max(4, left) + "px";
      tip.style.top = Math.max(4, top) + "px";
    }
    // ---------- 顶栏 / 类型切换 ----------
    // 挂一个界面监听并记账：destroy() 时统一拆掉（§135）
    onEl(el2, type, fn, opts) {
      if (!el2) return;
      this._offs.push(listen(el2, type, fn, opts));
    }
    buildKindTabs() {
      const nav = document.getElementById("kind-tabs");
      if (!nav) return;
      nav.setAttribute("role", "radiogroup");
      nav.setAttribute("aria-label", "图形类型");
      this._kindSig = null;
      this._kindChips = /* @__PURE__ */ new Map();
      this._chipOffs = [];
      this._menuOffs = [];
      this.renderKindTabs();
      const more = document.getElementById("btn-kind-more");
      const menuEl = document.getElementById("kind-menu");
      if (more) {
        this.onEl(more, "click", (e) => {
          e.stopPropagation();
          this.toggleKindMenu();
        });
        this.onEl(more, "keydown", (e) => {
          if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            this.openKindMenu();
          }
        });
      }
      this.onEl(document, "click", (e) => {
        if (!this._kindMenuOpen) return;
        if (e.target?.closest?.("#kind-picker")) return;
        this.closeKindMenu();
      });
      this.onEl(menuEl, "focusout", (e) => {
        if (!this._kindMenuOpen) return;
        const to = e.relatedTarget;
        if (to && (menuEl?.contains(to) || more?.contains(to))) return;
        this.closeKindMenu();
      });
      this.onEl(document, "keydown", (e) => {
        if (e.key === "Escape") this.closeKindMenu(true);
      });
    }
    // 顶栏只列「这条公式画得出」的那几种坐标系（判定见 app/detect.js）。
    // 其余的进「更多视图」——顶栏因此不再是一排写死的标签，
    // 而是跟着公式走的一组可选项。
    renderKindTabs() {
      const nav = document.getElementById("kind-tabs");
      if (!nav) return;
      const det = this._detect || detectViews(this.state);
      const cur = this.state.kind;
      const list = KINDS2.map(([k]) => k).filter((k) => det.applicable.has(k) || k === cur);
      const sig = list.join(",");
      if (sig !== this._kindSig) {
        this._kindSig = sig;
        for (const off of this._chipOffs) off();
        this._chipOffs = [];
        clear(nav);
        this._kindChips = /* @__PURE__ */ new Map();
        for (const [k, label] of KINDS2) {
          if (!list.includes(k)) continue;
          const b = h("button", {
            class: "kind-tab",
            "data-k": k,
            role: "radio",
            "aria-checked": "false",
            tabindex: "-1"
          }, label);
          this._chipOffs.push(listen(b, "click", () => this.pickKind(k)));
          this._chipOffs.push(listen(b, "keydown", (e) => this.onTabKey(
            e,
            nav,
            ".kind-tab",
            (el2) => this.pickKind(el2.getAttribute("data-k"))
          )));
          nav.append(b);
          this._kindChips.set(k, b);
        }
      }
      for (const [k, b] of this._kindChips) {
        const on = k === cur;
        b.classList.toggle("active", on);
        b.setAttribute("aria-checked", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
        const rec = !on && det.recommended === k;
        b.classList.toggle("rec", rec);
        b.title = rec ? `推荐：${det.reason}` : "";
      }
      this.renderKindMenu(det);
    }
    // 「更多视图」下拉里的四项：当前项打勾，画不出来的项说明原因
    // （用户仍可点，只是公式会被按那个坐标系的规则解释）
    renderKindMenu(det) {
      const menu = document.getElementById("kind-menu");
      if (!menu) return;
      const cur = this.state.kind;
      const sig = KINDS2.map(([k]) => k).join(",") + "|" + cur + "|" + [...det.applicable].join(",") + "|" + (det.recommended || "");
      if (sig === this._menuSig) return;
      this._menuSig = sig;
      for (const off of this._menuOffs || []) off();
      this._menuOffs = [];
      clear(menu);
      for (const [k, label] of KINDS2) {
        const on = k === cur;
        const ok = det.applicable.has(k);
        const why = det.perKind?.[k]?.why || "";
        const item = h(
          "button",
          {
            class: "km-item",
            role: "menuitemradio",
            "aria-checked": on ? "true" : "false",
            "data-k": k,
            title: ok ? "" : why
          },
          h("span", { class: "km-name" }, label),
          h("span", { class: "km-mark" }, on ? "✓" : ok ? "" : "不可用")
        );
        this._menuOffs.push(listen(item, "click", () => {
          this.closeKindMenu(true);
          this.pickKind(k);
        }));
        this._menuOffs.push(listen(item, "keydown", (e) => {
          const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
          if (e.key === "Home" || e.key === "End") {
            e.preventDefault();
            const items2 = [...menu.querySelectorAll(".km-item")];
            const target = e.key === "Home" ? items2[0] : items2[items2.length - 1];
            target?.focus();
            return;
          }
          const dir = keys[e.key];
          if (!dir) return;
          e.preventDefault();
          const items = [...menu.querySelectorAll(".km-item")];
          const i = items.indexOf(document.activeElement);
          if (i < 0) {
            items[0]?.focus();
            return;
          }
          items[(i + dir + items.length) % items.length]?.focus();
        }));
        menu.append(item);
      }
    }
    toggleKindMenu() {
      this._kindMenuOpen ? this.closeKindMenu(true) : this.openKindMenu();
    }
    openKindMenu() {
      const menu = document.getElementById("kind-menu");
      const more = document.getElementById("btn-kind-more");
      if (!menu) return;
      this.renderKindMenu(this._detect || detectViews(this.state));
      menu.hidden = false;
      this._kindMenuOpen = true;
      more?.setAttribute("aria-expanded", "true");
      const first = menu.querySelector(".km-item");
      if (first) first.focus();
    }
    // restore：把焦点还给「更多视图」按钮。
    // 点菜单外面关闭时不还 —— 焦点该留在用户刚点的地方，
    // 抢回来等于把用户从刚点的输入框里踢出去。
    closeKindMenu(restore = false) {
      const menu = document.getElementById("kind-menu");
      const more = document.getElementById("btn-kind-more");
      if (!menu || menu.hidden) return;
      menu.hidden = true;
      this._kindMenuOpen = false;
      more?.setAttribute("aria-expanded", "false");
      if (restore) more?.focus();
    }
    // 方向键在一组同类按钮间移动焦点（roving tabindex）
    onTabKey(e, container, sel, activate) {
      const keys = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 };
      if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const items2 = [...container.querySelectorAll(sel)];
        const target = e.key === "Home" ? items2[0] : items2[items2.length - 1];
        if (target) {
          target.focus();
          activate(target);
        }
        return;
      }
      const dir = keys[e.key];
      if (!dir) return;
      e.preventDefault();
      const items = [...container.querySelectorAll(sel)];
      const i = items.indexOf(document.activeElement);
      if (i < 0) return;
      const next = items[(i + dir + items.length) % items.length];
      next.focus();
      activate(next);
    }
    // 暂存曲线的存档/分享载荷：曲线 + 它们所属的坐标系
    // （坐标系必须一起走：读侧要用它按原坐标系重新解析这些曲线）
    _parkedPayload() {
      const st = this.state;
      if (!st.parkedPlots?.length) return null;
      return { plots: st.parkedPlots, kind: st.parkedKind ?? null };
    }
    // 用户自己在顶栏 /「更多视图」里选的视图：记住这个选择
    // （this._kindPinned）—— 公式还能用当前视图画出来时，自动判定不再抢用户的决定
    pickKind(k) {
      this._kindPinned = true;
      this.setKind(k);
    }
    setKind(k) {
      const reason = this._kindReason || "";
      this._kindReason = "";
      if (k === this.state.kind) return;
      this.pause();
      const st = this.state;
      const oldKind = st.kind;
      st.kind = k;
      if (SINGLE_PLOT_KINDS.has(k) && st.plots.length > 1) {
        const extra = st.plots.slice(1);
        const hadParked = !!st.parkedPlots?.length;
        const before = hadParked ? st.parkedPlots.length : 0;
        st.parkedPlots = (hadParked ? st.parkedPlots.concat(extra) : extra).slice(0, 12);
        if (!hadParked) st.parkedKind = oldKind;
        st.plots = st.plots.slice(0, 1);
        const dropped = before + extra.length - st.parkedPlots.length;
        toast(dropped ? `已暂存 ${st.parkedPlots.length} 条曲线（另有 ${dropped} 条超出暂存上限 12，已被丢弃）` : `已暂存 ${st.parkedPlots.length} 条曲线（此类型只显示第一条），切回直角/极坐标自动恢复`, "info");
      } else if (!SINGLE_PLOT_KINDS.has(k) && st.parkedPlots?.length) {
        const room = Math.max(0, 12 - st.plots.length);
        const take = st.parkedPlots.slice(0, room);
        const left = st.parkedPlots.slice(room);
        st.plots = st.plots.concat(take);
        st.parkedPlots = left.length ? left : null;
        if (!left.length) st.parkedKind = null;
        toast(left.length ? `已恢复暂存的 ${take.length} 条曲线（还有 ${left.length} 条超过 12 条上限，仍在暂存位）` : `已恢复暂存的 ${take.length} 条曲线`, "ok");
      }
      this.recompile(false, true, { skipResults: true, skipFit: true });
      this.plots.structuralChange();
      st.style.equalAspect = k === "polar" || k === "parametric";
      const keepAutoY = st.view2d.autoY;
      Object.assign(st.view2d, DEFAULT_VIEW2D, { autoY: keepAutoY });
      clearViewBase(st);
      const td = T_DOMAIN_DEFAULT[k];
      if (td) {
        st.view2d.tMin = td[0];
        st.view2d.tMax = td[1];
      }
      autoFit(st, this.compiled, this.values);
      this.canvas.clearTrail();
      this.syncKindUI();
      syncViewInputs(this);
      this.rerender();
      this._scheduleSave();
      if (reason) toast(`已切到「${VIEW_LABEL[k] || k}」：${reason}`, "info", "kind");
    }
    // 类型相关的 UI 同步（顶栏标签 / 添加曲线按钮 / 视图范围面板）
    syncKindUI() {
      const k = this.state.kind;
      this.renderKindTabs();
      document.getElementById("btn-add-plot").hidden = SINGLE_PLOT_KINDS.has(k);
      const eq = document.getElementById("style-equal");
      if (eq) {
        if (this._equalTitle === void 0) {
          this._equalTitle = eq.closest("label")?.getAttribute("title") || eq.getAttribute("title") || "";
        }
        eq.disabled = k === "surface";
        eq.title = eq.disabled ? "等比例轴只对 2D 坐标系有意义" : this._equalTitle;
      }
      if (this.canvas?.main) this.canvas.main.style.cursor = k === "surface" ? "grab" : "crosshair";
      this.syncEmptyExamples();
      syncDomainVisibility(this);
    }
    bindTopbar() {
      this.onEl(document.getElementById("btn-theme"), "click", () => {
        this.state.theme = this.state.theme === "dark" ? "light" : "dark";
        this.recomputeTheme();
        this.rerender();
        this._scheduleSave();
        toast(`主题：${this.state.theme === "dark" ? "深色" : "浅色"}`, "info", "theme");
      });
      this.onEl(document.getElementById("btn-help"), "click", () => openModal("modal-help"));
      this.onEl(document.getElementById("btn-export"), "click", () => this.exportDlg.open());
      this.onEl(document.getElementById("btn-share"), "click", () => this.share());
      this.onEl(document.getElementById("btn-autofit"), "click", () => {
        this.state.view2d.autoY = true;
        this._fitKey = null;
        this._fitComp = null;
        autoFit(this.state, this.compiled, this.values, this._fitFloor);
        this.canvas.clearTrail();
        this.rerender();
        syncViewInputs(this);
        this._scheduleSave();
      });
      this.onEl(document.getElementById("btn-reset-view"), "click", () => this.resetView());
    }
    share() {
      const url2 = encodeShareUrl(this.state, this._parkedPayload());
      const done = () => toast("分享链接已复制到剪贴板", "ok");
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url2).then(done, () => fallbackCopy(url2, done));
      else fallbackCopy(url2, done);
      const warn = shareUrlWarning(url2);
      if (warn) toast(warn, "info");
      this._shareSeq = ++this._seq;
      try {
        history.replaceState(null, "", url2);
      } catch {
      }
    }
    applyPreset(preset) {
      this.onFormulaInput?.cancel?.();
      applyPreset(this.state, preset);
      this.pause();
      this._kindPinned = false;
      this.recompile(true, false, { skipResults: true });
      this._paramToastAt?.clear();
      this.plots.structuralChange();
      this.syncKindUI();
      syncViewInputs(this);
      this.updateTimelineUI();
      this.canvas.clearTrail();
      this._scheduleSave();
    }
    // ---------- 曲线增删 ----------
    bindAddPlot() {
      const st = this.state;
      this.onEl(document.getElementById("btn-add-plot"), "click", () => {
        if (SINGLE_PLOT_KINDS.has(st.kind)) return;
        if (st.plots.length >= 12) {
          toast("最多 12 条曲线：请先删除或清空一部分", "error");
          return;
        }
        st.plots.push({ id: uid(), text: "", text2: "", visible: true });
        this.structuralChange(false);
        const last2 = this.plots.root.querySelector(".plot-item:last-child .f-input");
        if (last2) last2.focus();
      });
      this.onEl(document.getElementById("btn-clear-all"), "click", async () => {
        if (st.plots.length === 1 && !(st.plots[0].text || "").trim() && !(st.plots[0].text2 || "").trim()) return;
        const hasContent = st.plots.some((p) => (p.text || "").trim() || (p.text2 || "").trim()) || !!st.parkedPlots?.length;
        if (hasContent && !await confirmDialog(
          "清空会删除全部曲线文本与暂存曲线。\n之后可用 Ctrl+Z 撤销。",
          { title: "清空全部曲线", confirmText: "清空", danger: true }
        )) return;
        st.plots = [{ id: uid(), text: "", text2: "", visible: true }];
        st.parkedPlots = null;
        st.parkedKind = null;
        this._cancelPendingFormula();
        this._kindPinned = false;
        clearViewBase(st);
        this.recompile(false, true, { skipResults: true });
        this.plots.structuralChange();
        this._scheduleSave();
      });
    }
    // ---------- 侧栏标签 ----------
    bindSidebarTabs() {
      const strip = document.getElementById("tab-strip");
      const select = (t) => {
        const tab = t.getAttribute("data-tab");
        document.querySelectorAll(".side-tab").forEach((x) => {
          const on = x === t;
          x.classList.toggle("active", on);
          x.setAttribute("aria-selected", on ? "true" : "false");
          x.tabIndex = on ? 0 : -1;
        });
        for (const id of ["math", "params", "view", "presets"]) {
          document.getElementById("tab-" + id).hidden = id !== tab;
        }
      };
      document.querySelectorAll(".side-tab").forEach((t) => {
        this.onEl(t, "click", () => select(t));
        this.onEl(t, "keydown", (e) => this.onTabKey(e, strip, ".side-tab", (el2) => select(el2)));
      });
      const active = strip.querySelector(".side-tab.active") || strip.querySelector(".side-tab");
      if (active) select(active);
    }
    // 切到侧栏「预设」页签（空状态入口用）。侧栏收起时先展开，
    // 否则点了入口什么都看不见
    showPresetsTab() {
      const tab = document.querySelector('.side-tab[data-tab="presets"]');
      if (!tab) return;
      this._layout?.expand?.();
      tab.click();
    }
    // ---------- 播放控制 ----------
    bindAnim() {
      this.playBtn = document.getElementById("btn-play");
      this.timeline = document.getElementById("timeline");
      this.onEl(this.playBtn, "click", () => this.state.anim.playing ? this.pause() : this.play());
      this.onEl(this.timeline, "pointerdown", () => {
        this._scrubbing = true;
        this.pause();
      });
      this.onEl(this.timeline, "input", () => {
        if (this.state.anim.playing) this.pause();
        this.state.anim.progress = parseInt(this.timeline.value, 10) / 1e3;
        this.values = computeValues(this.state, this.state.anim.progress);
        if (this.state.view2d.autoY) autoFit(this.state, this.compiled, this.values, this._fitFloor);
        this.rerender();
        this.params.refresh();
        this.updateTimeRead();
      });
      this.onEl(this.timeline, "change", () => {
        this._scrubbing = false;
        this._scheduleSave();
      });
      for (const ev of ["pointerup", "pointercancel"]) {
        this.onEl(this.timeline, ev, () => {
          this._scrubbing = false;
        });
      }
      this.onEl(document.getElementById("btn-snap"), "click", () => {
        this.pause();
        this.state.anim.progress = 0;
        clearAnchors(this.state);
        this.values = computeValues(this.state, 0);
        if (this.state.view2d.autoY) autoFit(this.state, this.compiled, this.values, this._fitFloor);
        this.rerender();
        this.params.refresh();
        this.updateTimelineUI();
      });
    }
    play() {
      const vis = this.visibleParams();
      const hasAnim = Object.entries(this.state.paramCfg).some(([n, c]) => c.animOn && vis.has(n));
      if (!hasAnim) {
        const usedNames = this.params.names.filter((n) => vis.has(n));
        const first = usedNames[0];
        if (!first) {
          toast("当前画面上没有可动画的参数，请先输入含参数的公式", "error");
          return;
        }
        this.state.paramCfg[first].animOn = true;
        setAnchor(this.state.paramCfg[first], this.state.anim.progress);
        this._scheduleSave();
        toast(`已自动开启参数「${first}」的动画`, "ok");
        this.params.refresh();
      }
      if (this.state.anim.progress >= 1) {
        this.state.anim.progress = 0;
        clearAnchors(this.state);
      }
      this._scrubbing = false;
      this._scrubPhase = 0;
      this.state.anim.playing = true;
      this.playBtn.classList.add("playing");
      this.playBtn.setAttribute("aria-pressed", "true");
      this.playBtn.setAttribute("aria-label", "暂停");
      this._t0 = performance.now() - this.state.anim.progress * this.state.anim.duration * 1e3;
    }
    pause() {
      this.state.anim.playing = false;
      if (this.playBtn) {
        this.playBtn.classList.remove("playing");
        this.playBtn.setAttribute("aria-pressed", "false");
        this.playBtn.setAttribute("aria-label", "播放");
      }
    }
    loop() {
      this._raf = requestAnimationFrame((t) => this.loop(t));
      if (this._inExport) return;
      const now = performance.now();
      const dt2 = Math.min(100, now - (this._lastT || now));
      this._lastT = now;
      if (this.state.anim.playing && !this._scrubbing) {
        if (this._lastDur !== this.state.anim.duration) {
          const p2 = this.state.anim.progress;
          this._t0 = now - p2 * this.state.anim.duration * 1e3;
          this._scrubPhase = 0;
          this._lastDur = this.state.anim.duration;
        }
        const dur = this.state.anim.duration * 1e3;
        let p = Math.max(0, now - this._t0) % dur / dur;
        if (this._scrubPhase) {
          p = wrapProgress(p, this._scrubPhase);
        }
        if (!(p >= 0)) p = 0;
        if (p >= 1) p = 0;
        this.state.anim.progress = p;
        this._history?.noteSession();
        this.values = computeValues(this.state, p);
        if (this.state.view2d.autoY) {
          const key = this._autoFitKey();
          if (key !== this._fitKey || this.compiled !== this._fitComp) {
            autoFit(this.state, this.compiled, this.values, this._fitFloor);
            this._fitKey = key;
            this._fitComp = this.compiled;
          }
        }
        if (this.state.kind === "surface" && this.state.view3d.autorotate) this._advanceYaw(dt2);
        this.rerender();
        this.params.refresh();
        this.updateTimelineUI();
      } else if (this.state.kind === "surface" && this.state.view3d.autorotate) {
        this._advanceYaw(dt2);
        this.rerender();
      } else if (this.canvas.trailPending) {
        this.rerender();
      }
    }
    // yaw 只增不减：连续自动旋转数小时后量级破 1e4 rad —— sin/cos 开始丢精度，
    // 且 deserialize 的 ±1e4 夹取会把转了半天的视角静默跳回原点（「保存的值」与
    // 「刷新后看到的」从此不一致）。过阈取模：三角函数恒等，夹取守卫只挡恶意链接。
    _advanceYaw(dt2) {
      const v3 = this.state.view3d;
      v3.yaw += ROT_SPEED * dt2 / 1e3;
      if (Math.abs(v3.yaw) > TAU4 * 2) v3.yaw %= TAU4;
    }
    // autoFit 输入指纹：坐标系类型 + 采样域 + 全部参数值。
    // yMin/yMax 是 autoFit 的「输出」，绝不能进指纹（否则每帧自比较永远在变）；
    // 非直角坐标的采样域是 t 参数区间，其 x/y 窗口同样由 autoFit 写出。
    _autoFitKey() {
      const st = this.state, v2 = st.view2d;
      const dom = st.kind === "cartesian" ? `${v2.xMin},${v2.xMax}` : `${v2.tMin},${v2.tMax}`;
      let vis = "";
      for (const c of this.compiled) vis += c.ok && c.plot.visible ? "1" : "0";
      let s = `${st.kind}|${vis}|${dom}|`;
      for (const n of Object.keys(this.values).sort()) s += `${n}=${this.values[n]};`;
      return s;
    }
    updateTimeRead() {
      const el2 = document.getElementById("time-read");
      el2.textContent = `${(this.state.anim.progress * this.state.anim.duration).toFixed(1)}s`;
    }
    updateTimelineUI() {
      if (!this._scrubbing) this.timeline.value = Math.round(this.state.anim.progress * 1e3);
      this.updateTimeRead();
    }
    // ---------- 快捷键 ----------
    // 全局快捷键是否该让位：弹层（帮助/预设/导出）打开时，画布快捷键一律不响应，
    // 撤销/重做这类「全局」快捷键也要问同一句（app/history.js 调用）
    shortcutsBlocked() {
      return anyModalOpen();
    }
    bindKeyboard() {
      this._onKey = (e) => {
        const tag = (e.target.tagName || "").toLowerCase();
        const typing = tag === "input" || tag === "textarea" || tag === "select";
        if (e.key === "Escape") {
          if (closeTopModal()) return;
        }
        if (typing) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (anyModalOpen()) return;
        if (this._kindMenuOpen) return;
        if (e.defaultPrevented) return;
        if (e.code === "Space") {
          const tag2 = (e.target.tagName || "").toUpperCase();
          if (tag2 === "BUTTON" || tag2 === "A" || tag2 === "SUMMARY") return;
          e.preventDefault();
          this.state.anim.playing ? this.pause() : this.play();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          this.scrub(-0.05);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          this.scrub(0.05);
        } else if (e.key === "r" || e.key === "R") this.resetView();
        else if (e.key === "t" || e.key === "T") document.getElementById("btn-theme").click();
        else if (e.key === "e" || e.key === "E") this.exportDlg.open();
        else if (e.key === "h" || e.key === "H") openModal("modal-help");
        else if (e.key === "?") openModal("modal-help");
      };
      window.addEventListener("keydown", this._onKey);
    }
    // 资源释放契约：App 建立的全局监听与 RAF 由 App 统一拆除。整页应用卸载时浏览器
    // 本就会回收，故当前没有调用方；保留此方法供测试与未来嵌入场景（多实例共存）使用
    destroy() {
      if (this._raf) {
        cancelAnimationFrame(this._raf);
        this._raf = 0;
      }
      this._flushSave.cancel();
      this.onFormulaInput?.cancel();
      this._history?.destroy?.();
      window.removeEventListener("keydown", this._onKey);
      window.removeEventListener("pagehide", this._onPageHide);
      window.removeEventListener("hashchange", this._onHash);
      this.exportDlg?.destroy?.();
      this._offLayout?.();
      this._offView?.();
      this.params?.destroy?.();
      this.plots?.destroy?.();
      this._offKeypad?.();
      this._offPresets?.();
      for (const off of this._offs || []) off();
      this._offs = [];
      for (const off of this._chipOffs || []) off();
      this._chipOffs = [];
      for (const off of this._menuOffs || []) off();
      this._menuOffs = [];
      this.canvas?.destroy();
    }
    scrub(d) {
      if (this.state.anim.playing) {
        this._scrubPhase = addScrubPhase(this._scrubPhase, d);
      } else {
        this.state.anim.progress = Math.max(0, Math.min(1, this.state.anim.progress + d));
        this.valuesChanged();
        this.updateTimelineUI();
        this.params.refresh();
      }
    }
    aspect() {
      return this.canvas.cssH / Math.max(1, this.canvas.cssW);
    }
    dirty() {
      this._scheduleSave();
    }
  };
  function fallbackCopy(text, done) {
    const ta = h("textarea", { style: "position:fixed;left:-9999px" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    try {
      if (document.execCommand("copy")) done();
      else toast("复制失败，请手动复制地址栏", "error");
    } catch {
      toast("复制失败，请手动复制地址栏", "error");
    }
    ta.remove();
  }
  function syncDomainVisibility(app) {
    const kind = app.state.kind;
    const is3d = kind === "surface";
    document.getElementById("view-domain-2d").hidden = is3d;
    document.getElementById("view-domain-3d").hidden = !is3d;
    document.getElementById("view-t-domain").hidden = !(kind === "polar" || kind === "parametric");
  }
  window.addEventListener("DOMContentLoaded", () => {
    const app = new App();
    window.__app = app;
    app.syncKindUI();
    app.updateTimelineUI();
    if (app._fromShare) toast("已从分享链接还原", "ok");
    else if (app._badShare) toast(badShareMessage(), "error");
  });
})();
