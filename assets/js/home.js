/* ============================================================
   十一月 · 起始页主逻辑
   时钟 / 天气 / 搜索 / 工具栏 / 备忘录 / 设置
   ============================================================ */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  /* ---------------- 弹层焦点管理（设置 / 云同步共用） ---------------- */

  const homeEl = document.querySelector(".home");
  let lastFocus = null;

  function visiblePanel() {
    return document.querySelector(".sheet:not([hidden]) .sheet__panel");
  }

  /** 有弹层时禁用背景内容并把焦点收进弹层；全部关闭后还原焦点 */
  function syncModalState() {
    const panel = visiblePanel();
    if (homeEl) homeEl.inert = !!panel;
    if (panel) {
      if (!lastFocus) lastFocus = document.activeElement;
      if (!panel.contains(document.activeElement)) {
        try { panel.focus({ preventScroll: true }); } catch { panel.focus(); }
      }
    } else if (lastFocus) {
      const el = lastFocus;
      lastFocus = null;
      try { el.focus({ preventScroll: true }); } catch { /* 元素已不存在 */ }
    }
  }

  // Tab 在弹层内循环
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const panel = visiblePanel();
    if (!panel) return;
    const list = Array.from(
      panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ).filter((el) => !el.disabled && el.tabIndex !== -1 && el.offsetParent !== null);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  });

  window.WB = window.WB || {};
  WB.a11y = { syncModalState, visiblePanel };

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });

  /* ---------------- 存储 ---------------- */

  const KEY = {
    links: "wb_links_v1",
    engine: "wb_engine_v1",
    memo: "wb_memo_v1",
    geo: "wb_env_geo_v3",   // v3：地名统一简体中文，旧缓存作废
    weather: "wb_env_weather_v1",
  };

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 忽略配额错误 */
    }
  }

  const GROUPS = [
    { id: "work", label: "学习" },
    { id: "fun", label: "娱乐" },
  ];

  const DEFAULT_LINKS = [
    { name: "豆包", url: "https://www.doubao.com/chat/", group: "work" },
    { name: "DeepSeek", url: "https://chat.deepseek.com/", group: "work" },
    { name: "GitHub", url: "https://github.com/", group: "work" },
    { name: "知乎", url: "https://www.zhihu.com/", group: "work" },
    { name: "哔哩哔哩", url: "https://www.bilibili.com/", group: "fun" },
  ];

  const ENGINES = {
    bing: { label: "Bing", url: "https://www.bing.com/search?q=" },
    google: { label: "Google", url: "https://www.google.com/search?q=" },
  };

  /** 旧数据没有 group 字段，统一归到「学习」 */
  function normalizeLinks(arr) {
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((x) => x && typeof x.url === "string" && x.url)
      .map((x) => ({
        name: String(x.name || x.url).slice(0, 24),
        url: x.url,
        group: x.group === "fun" ? "fun" : "work",
      }));
  }

  let links = normalizeLinks(readJSON(KEY.links, null));
  // 只有从未保存过（null）才用默认链接；空数组是用户主动清空，必须保留
  if (!links) links = DEFAULT_LINKS.slice();

  let engine = readJSON(KEY.engine, "bing");
  if (!ENGINES[engine]) engine = "bing";

  let memos = readJSON(KEY.memo, []);
  if (!Array.isArray(memos)) memos = [];

  /** 带时效的轻量缓存：接口挂掉时也能退回上一次成功的结果 */
  function readCache(key, ttl) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const box = JSON.parse(raw);
      if (!box || typeof box.at !== "number") return null;
      if (Date.now() - box.at > ttl) return null;
      return box.data;
    } catch {
      return null;
    }
  }

  function writeCache(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), data }));
    } catch {
      /* 忽略配额错误 */
    }
  }

  const STALE = Number.MAX_SAFE_INTEGER;

  /* ---------------- 时钟 + 天气 ---------------- */

  const clockEl = $("clock");
  const dateEl = $("date");
  const weatherEl = $("weather");

  let tz = null;
  let timeFmt = null;
  let dateFmt = null;
  let weekFmt = null;

  function buildFormatters() {
    const base = tz ? { timeZone: tz } : {};
    try {
      timeFmt = new Intl.DateTimeFormat("zh-CN", {
        ...base,
        hourCycle: "h23",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      dateFmt = new Intl.DateTimeFormat("zh-CN", { ...base, month: "long", day: "numeric" });
      weekFmt = new Intl.DateTimeFormat("zh-CN", { ...base, weekday: "long" });
    } catch {
      tz = null;
      timeFmt = null;
      dateFmt = null;
      weekFmt = null;
      buildFormatters();
    }
  }

  function tick() {
    const now = new Date();
    if (!timeFmt) buildFormatters();
    if (clockEl) clockEl.textContent = timeFmt.format(now);
    if (dateEl) dateEl.textContent = `${dateFmt.format(now)} ${weekFmt.format(now)}`;
  }

  const WEATHER_TEXT = {
    0: "晴", 1: "晴间多云", 2: "多云", 3: "阴",
    45: "有雾", 48: "雾凇",
    51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨", 56: "冻毛毛雨", 57: "强冻毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨", 66: "冻雨", 67: "强冻雨",
    71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
    80: "阵雨", 81: "强阵雨", 82: "暴雨", 85: "阵雪", 86: "强阵雪",
    95: "雷阵雨", 96: "雷阵雨伴冰雹", 99: "强雷雨伴冰雹",
  };

  async function fetchWithTimeout(url, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms || 6000);
    try {
      return await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    } finally {
      clearTimeout(timer);
    }
  }

  /** 用经纬度反查简体中文地名；失败就退回原始城市名 */
  async function zhPlace(lat, lon, fallback) {
    try {
      const res = await fetchWithTimeout(
        "https://api.bigdatacloud.net/data/reverse-geocode-client" +
          `?latitude=${lat}&longitude=${lon}&localityLanguage=zh-Hans`,
        3500
      );
      const j = await res.json();
      const name = (j && (j.city || j.locality || j.principalSubdivision)) || "";
      if (name && /[\u4e00-\u9fa5]/.test(name)) {
        // 「京都市」→「京都」，「东京都」保持不动
        return name.length >= 3 && /市$/.test(name) ? name.slice(0, -1) : name;
      }
    } catch {
      /* 反查失败就用原文 */
    }
    return fallback || "";
  }

  async function locate() {
    const pick = (j) => {
      if (!j || typeof j.latitude !== "number") throw new Error("bad geo");
      const tz = j.timezone && typeof j.timezone === "object" ? j.timezone.id : j.timezone;
      return { city: j.city || j.region || "", lat: j.latitude, lon: j.longitude, tz: tz || null };
    };

    // 三个来源并行探测，谁先成功用谁（以前串行，最坏要等十几秒）
    const probes = [
      fetchWithTimeout("https://ipwho.is/?lang=zh-CN", 4000)
        .then((r) => r.json())
        .then((j) => {
          if (!j || j.success === false) throw new Error("bad geo");
          return pick(j);
        }),
      fetchWithTimeout("https://api.ip.sb/geoip", 4000)
        .then((r) => r.json())
        .then(pick),
      fetchWithTimeout("https://ipinfo.io/json", 4000)
        .then((r) => r.json())
        .then((j) => {
          const loc = j && typeof j.loc === "string" ? j.loc.split(",").map(Number) : [];
          if (loc.length !== 2 || !loc.every(Number.isFinite)) throw new Error("bad geo");
          return { city: j.city || j.region || "", lat: loc[0], lon: loc[1], tz: j.timezone || null };
        }),
    ];

    let hit = null;
    try {
      hit = await Promise.any(probes);
    } catch {
      return null;
    }
    if (!hit) return null;

    // 已经是中文地名就不再反查；否则统一转成简体中文
    if (!/[\u4e00-\u9fa5]/.test(hit.city || "")) {
      hit.city = await zhPlace(hit.lat, hit.lon, hit.city);
    }
    return hit;
  }

  function showWeather(temp, code, city) {
    if (!weatherEl) return;
    const desc = WEATHER_TEXT[code] || "多云";
    weatherEl.textContent = city ? `${city} · ${desc} ${temp}℃` : `${desc} ${temp}℃`;
  }

  async function loadWeather(lat, lon, city) {
    if (!weatherEl) return;

    const fresh = readCache(KEY.weather, 15 * 60 * 1000);
    if (fresh && typeof fresh.temp === "number") {
      showWeather(fresh.temp, fresh.code, fresh.city || city);
      return;
    }

    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        "&current=temperature_2m,weather_code&timezone=auto";
      const res = await fetchWithTimeout(url, 7000);
      const j = await res.json();
      const cur = j && j.current;
      if (!cur || typeof cur.temperature_2m !== "number") throw new Error("no data");

      const temp = Math.round(cur.temperature_2m);
      showWeather(temp, cur.weather_code, city);
      writeCache(KEY.weather, { temp, code: cur.weather_code, city });
    } catch {
      const stale = readCache(KEY.weather, STALE);
      if (stale && typeof stale.temp === "number") {
        showWeather(stale.temp, stale.code, stale.city || city);
      } else {
        weatherEl.textContent = city ? `${city} · 天气获取失败` : "天气获取失败";
      }
    }
  }

  async function initEnv() {
    // 先在缓存里找位置，时钟第一帧就能用正确时区
    let geo = readCache(KEY.geo, 30 * 60 * 1000);
    // 老缓存里可能是英文地名（Tokyo），直接作废重新定位
    if (geo && !/[\u4e00-\u9fa5]/.test(geo.city || "")) geo = null;
    if (geo) {
      tz = geo.tz || null;
    }
    buildFormatters();
    tick();
    setInterval(tick, 1000);

    if (!geo) {
      geo = await locate();
      if (geo) {
        writeCache(KEY.geo, geo);
      } else {
        geo = readCache(KEY.geo, STALE);
      }
    }

    if (geo) {
      tz = geo.tz || null;
      buildFormatters();
      tick();
      await loadWeather(geo.lat, geo.lon, geo.city);
    } else if (weatherEl) {
      weatherEl.textContent = "定位失败 · 仅显示本地时间";
    }
  }

  /** 点天气文字强制重新定位（清掉缓存，重新走 IP 接口） */
  async function relocalize() {
    if (!weatherEl) return;
    weatherEl.textContent = "正在重新定位…";
    try {
      localStorage.removeItem(KEY.geo);
      localStorage.removeItem(KEY.weather);
    } catch {
      /* ignore */
    }
    const g = await locate();
    if (!g) {
      weatherEl.textContent = "定位失败 · 点我再试";
      return;
    }
    writeCache(KEY.geo, g);
    tz = g.tz || null;
    buildFormatters();
    tick();
    await loadWeather(g.lat, g.lon, g.city);
  }

  if (weatherEl) {
    weatherEl.classList.add("is-clickable");
    weatherEl.title = "点击重新定位";
    weatherEl.addEventListener("click", relocalize);
  }

  /* ---------------- 搜索 ---------------- */

  const form = $("search-form");
  const q = $("q");
  const engineBtn = $("engine-btn");
  const engineMenu = $("engine-menu");
  const engineLabel = $("engine-label");

  function setEngine(name, persist) {
    if (!ENGINES[name]) return;
    engine = name;
    if (engineLabel) engineLabel.textContent = ENGINES[name].label;
    if (engineMenu) {
      engineMenu.querySelectorAll("button").forEach((b) => {
        b.setAttribute("aria-selected", b.dataset.engine === name ? "true" : "false");
      });
    }
    if (persist) writeJSON(KEY.engine, name);
  }

  /** 至少带一个 2 位以上的字母后缀才算网址，避免把 3.14 这类数字误当链接 */
  function looksLikeUrl(text) {
    if (/\s/.test(text)) return false;
    if (/^https?:\/\//i.test(text)) return true;
    if (/^localhost(:\d+)?(\/.*)?$/i.test(text)) return true;
    if (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/[^\s]*)?$/.test(text)) {
      return text.split(/[/:]/)[0].split(".").every((n) => Number(n) <= 255);
    }
    return /^[\w-]+(\.[\w-]+)*\.[a-zA-Z]{2,}(:\d+)?(\/[^\s]*)?$/.test(text);
  }

  function runSearch(text) {
    const value = String(text || "").trim();
    if (!value) return;

    if (looksLikeUrl(value)) {
      window.location.href = /^https?:\/\//i.test(value) ? value : "https://" + value;
      return;
    }

    const conf = ENGINES[engine] || ENGINES.bing;
    window.location.href = conf.url + encodeURIComponent(value);
  }

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      runSearch(q.value);
    });
  }

  function setEngineMenu(open) {
    if (!engineBtn || !engineMenu) return;
    engineMenu.hidden = !open;
    engineBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      const sel = engineMenu.querySelector('[aria-selected="true"]') || engineMenu.querySelector("[data-engine]");
      if (sel) sel.focus();
    }
  }

  if (engineBtn && engineMenu) {
    engineBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setEngineMenu(engineMenu.hidden);
    });

    engineMenu.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-engine]");
      if (!btn) return;
      setEngine(btn.dataset.engine, true);
      setEngineMenu(false);
      q.focus();
    });

    engineMenu.addEventListener("keydown", (e) => {
      const items = Array.from(engineMenu.querySelectorAll("[data-engine]"));
      const i = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        items[(i + 1) % items.length].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        items[(i - 1 + items.length) % items.length].focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === "End") {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setEngineMenu(false);
        engineBtn.focus();
      } else if (e.key === "Tab") {
        setEngineMenu(false);
      }
    });

    document.addEventListener("click", () => {
      if (!engineMenu.hidden) setEngineMenu(false);
    });
  }

  /* ---------------- 工具栏 ---------------- */

  const toolbar = $("toolbar");

  /**
   * 图标候选地址，按优先级排列：
   * 1. favicon.im —— 会解析站点自己的 <link rel="icon">，成功率最高
   * 2. 站点根目录 /favicon.ico —— 直连兜底，不依赖第三方
   * 都拿不到就退回首字母。
   */
  // 这些站的 logo 本身是深色（GitHub 是 #24292E），放深色卡片上等于隐形，需要反色
  const DARK_ICON_HOSTS = [
    "github.com",
    "x.com",
    "twitter.com",
    "medium.com",
    "notion.so",
    "notion.site",
    "vercel.com",
    "openai.com",
    "chatgpt.com",
    "apple.com",
    "threads.net",
    "linear.app",
    "developer.mozilla.org",
  ];

  function isDarkIcon(url) {
    try {
      const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
      return DARK_ICON_HOSTS.some((d) => h === d || h.endsWith("." + d));
    } catch {
      return false;
    }
  }

  function iconSources(url) {
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return [];
      return [
        `https://favicon.im/${u.hostname}?larger=true`,
        u.origin + "/favicon.ico",
      ];
    } catch {
      return [];
    }
  }

  function makeTile(link) {
    const a = document.createElement("a");
    a.className = "tile";
    a.href = link.url;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = link.name;

    const icon = document.createElement("span");
    icon.className = "tile__icon";
    icon.textContent = (link.name || "?").trim().charAt(0);

    const srcs = iconSources(link.url);
    if (srcs.length) {
      const img = document.createElement("img");
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.decoding = "async";
      img.loading = "lazy";
      if (isDarkIcon(link.url)) img.classList.add("is-invert");

      let i = 0;
      img.addEventListener("load", () => {
        icon.classList.add("has-icon");
        img.classList.add("is-loaded");
      });
      img.addEventListener("error", () => {
        i += 1;
        if (i < srcs.length) img.src = srcs[i];
        else img.remove();
      });
      img.src = srcs[0];
      icon.appendChild(img);
    }

    const name = document.createElement("span");
    name.className = "tile__name";
    name.textContent = link.name;

    a.append(icon, name);
    return a;
  }

  function renderToolbar() {
    if (!toolbar) return;
    toolbar.innerHTML = "";

    GROUPS.forEach((g) => {
      const block = document.createElement("div");
      block.className = "tb-group";

      const label = document.createElement("span");
      label.className = "tb-group__label";
      label.textContent = g.label;

      const row = document.createElement("div");
      row.className = "tb-row";

      links.filter((l) => l.group === g.id).forEach((l) => row.appendChild(makeTile(l)));

      const add = document.createElement("button");
      add.type = "button";
      add.className = "tile tile--add";
      add.title = `往「${g.label}」添加链接`;
      add.innerHTML =
        '<span class="tile__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>' +
        '<span class="tile__name">添加</span>';
      add.addEventListener("click", () => {
        openSheet("set-links");
        const input = $("link-name-" + g.id);
        if (input) setTimeout(() => input.focus(), 260);
      });
      row.appendChild(add);

      block.append(label, row);
      toolbar.appendChild(block);
    });
  }

  /* ---------------- 备忘录 ---------------- */

  const memoList = $("memo-list");
  const memoHint = $("memo-hint");
  let saveTimer = null;

  function grow(ta) {
    ta.style.height = "auto";
    ta.style.height = Math.max(22, ta.scrollHeight) + "px";
  }

  function memoStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      writeJSON(KEY.memo, memos);
      if (memoHint) memoHint.textContent = "已保存 " + memoStamp();
      if (WB.memoSync && WB.memoSync.isActive()) WB.memoSync.pushAll();
    }, 350);
  }

  function renderMemo() {
    if (!memoList) return;
    memoList.innerHTML = "";

    if (!memos.length) {
      const empty = document.createElement("div");
      empty.className = "memo__empty";
      empty.textContent = "还没有内容，点右上角 ＋ 记一条";
      memoList.appendChild(empty);
      if (memoHint) memoHint.textContent = "";
      return;
    }

    memos.forEach((memo, index) => {
      const item = document.createElement("div");
      item.className = "memo__item" + (memo.done ? " is-done" : "");

      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "memo__check";
      check.checked = !!memo.done;
      check.addEventListener("change", () => {
        memo.done = check.checked;
        item.classList.toggle("is-done", memo.done);
        queueSave();
      });

      const text = document.createElement("textarea");
      text.className = "memo__text";
      text.rows = 1;
      text.placeholder = "记点什么…";
      text.value = memo.text || "";
      text.addEventListener("input", () => {
        memo.text = text.value;
        grow(text);
        queueSave();
      });
      text.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          addMemo();
        }
      });
      // 新建后没写内容就离开：自动清掉，不留下空条目
      text.addEventListener("blur", () => {
        if (String(memo.text || "").trim()) return;
        const at = memos.indexOf(memo);
        if (at < 0) return;
        memos.splice(at, 1);
        writeJSON(KEY.memo, memos);
        if (memoHint) memoHint.textContent = "已保存 " + memoStamp();
        if (WB.memoSync && WB.memoSync.isActive()) WB.memoSync.pushAll();
        if (!memos.length) renderMemo();
        else item.remove();
      });

      const del = document.createElement("button");
      del.type = "button";
      del.className = "memo__del";
      del.title = "删除";
      del.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      del.addEventListener("click", () => {
        memos.splice(index, 1);
        writeJSON(KEY.memo, memos);
        renderMemo();
        if (WB.memoSync && WB.memoSync.isActive()) WB.memoSync.pushAll();
      });

      item.append(check, text, del);
      memoList.appendChild(item);
      requestAnimationFrame(() => grow(text));
    });
  }

  function addMemo() {
    // 已经有一条空备忘录就直接聚焦它，不重复新增
    const empty = memos.find((m) => m && !m.done && !String(m.text || "").trim());
    if (!empty) {
      memos.push({ id: "m" + Date.now().toString(36), text: "", done: false });
      writeJSON(KEY.memo, memos);
      renderMemo();
      if (WB.memoSync && WB.memoSync.isActive()) WB.memoSync.pushAll();
    }
    const target = empty || memos[memos.length - 1];
    const idx = memos.indexOf(target);
    const items = memoList.querySelectorAll(".memo__text");
    const last = items[idx] || items[items.length - 1];
    if (last) {
      last.focus();
      memoList.scrollTop = memoList.scrollHeight;
    }
  }

  const memoAdd = $("memo-add");
  if (memoAdd) memoAdd.addEventListener("click", addMemo);

  // 云端拉到新备忘录时替换本地视图
  window.addEventListener("memo-remote", (e) => {
    const incoming = e.detail && e.detail.memos;
    if (!Array.isArray(incoming)) return;
    memos = incoming;
    writeJSON(KEY.memo, memos);
    renderMemo();
    if (memoHint) memoHint.textContent = "已同步 " + memoStamp();
  });

  // 另一个标签页改了数据时，当前页实时跟上
  window.addEventListener("storage", (e) => {
    try {
      if (e.key === KEY.memo) {
        const incoming = e.newValue ? JSON.parse(e.newValue) : [];
        if (Array.isArray(incoming)) {
          memos = incoming;
          renderMemo();
          if (memoHint) memoHint.textContent = "已同步 " + memoStamp();
        }
      } else if (e.key === KEY.links && e.newValue) {
        const incoming = JSON.parse(e.newValue);
        if (Array.isArray(incoming)) {
          links = incoming;
          renderToolbar();
          renderLinkList();
        }
      } else if (e.key === KEY.engine && e.newValue) {
        setEngine(JSON.parse(e.newValue), false);
      }
    } catch {
      /* 忽略坏数据 */
    }
  });

  /* ---------------- 设置面板 ---------------- */

  const sheet = $("sheet");

  function openSheet(sectionId) {
    if (!sheet) return;
    const syncSheet = $("sync-sheet");
    if (syncSheet) syncSheet.hidden = true;
    sheet.hidden = false;
    document.body.style.overflow = "hidden";
    syncModalState();
    if (sectionId) {
      const sec = $(sectionId);
      if (sec) setTimeout(() => sec.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
    }
  }

  function closeSheet() {
    if (!sheet) return;
    sheet.hidden = true;
    document.body.style.overflow = "";
    syncModalState();
  }

  document.querySelectorAll("[data-close]").forEach((el) => {
    el.addEventListener("click", closeSheet);
  });

  const settingsBtn = $("settings-btn");
  if (settingsBtn) settingsBtn.addEventListener("click", () => openSheet());

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (engineMenu && !engineMenu.hidden) {
        setEngineMenu(false);
        if (engineBtn) engineBtn.focus();
      }
      if (sheet && !sheet.hidden) closeSheet();
    }
    if (
      e.key === "/" &&
      !visiblePanel() &&
      document.activeElement !== q &&
      !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) &&
      !document.activeElement.isContentEditable
    ) {
      e.preventDefault();
      q.focus();
    }
  });

  /* ---------------- 设置：背景 ---------------- */

  // 启动时会有多处并发调用 renderBgGrid，用序号保证只有最后一次生效，避免卡片重复
  let bgGridSeq = 0;

  async function renderBgGrid() {
    const grid = $("bg-grid");
    if (!grid || !WB.bg) return;

    const seq = ++bgGridSeq;
    const frag = document.createDocumentFragment();

    const all = WB.bg.list();
    const current = WB.bg.current();

    for (const item of all) {
      const card = document.createElement("div");
      card.className = "bg-card" + (current === item.id ? " is-active" : "");

      // 选背景与删除是两个并列的按钮（不再把 button 嵌在 role="button" 里，键盘才删得掉）
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "bg-card__pick";
      pick.setAttribute("aria-label", `使用背景「${item.name}」`);
      if (current === item.id) pick.setAttribute("aria-current", "true");

      const img = document.createElement("span");
      img.className = "bg-card__img";
      const pv = await WB.bg.previewOf(item);
      if (pv.scene) img.dataset.scene = pv.scene;
      else if (pv.image) img.style.backgroundImage = `url("${pv.image}")`;

      const name = document.createElement("span");
      name.className = "bg-card__name";
      name.textContent = item.name;

      pick.append(img, name);

      if (item.type === "repo") {
        const tag = document.createElement("span");
        tag.className = "bg-card__tag";
        tag.textContent = "仓库";
        tag.title = "来自仓库 assets/img/bg/，两端共用";
        pick.appendChild(tag);
      }

      pick.addEventListener("click", async () => {
        await WB.bg.apply(item.id, true);
        renderBgGrid();
      });

      card.appendChild(pick);

      if (item.type !== "scene") {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "bg-card__del";
        del.title = item.type === "repo" ? "从仓库删除" : "删除";
        del.setAttribute("aria-label", `删除背景「${item.name}」`);
        const delIcon =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        del.innerHTML = delIcon;

        let armed = false;
        let armTimer = 0;
        const disarm = () => {
          armed = false;
          clearTimeout(armTimer);
          del.classList.remove("is-armed");
          del.innerHTML = delIcon;
          del.setAttribute("aria-label", `删除背景「${item.name}」`);
        };

        del.addEventListener("click", async (e) => {
          e.stopPropagation();

          // 仓库图是线上文件，删了就没了，先点一次确认
          if (item.type === "repo" && !armed) {
            armed = true;
            del.classList.add("is-armed");
            del.innerHTML = '<span class="bg-card__del-txt">确认</span>';
            del.setAttribute("aria-label", `再点一次确认删除「${item.name}」`);
            bgStatus(`再点一次即可从仓库删除「${item.name}」`, "warn");
            armTimer = setTimeout(disarm, 4000);
            return;
          }

          clearTimeout(armTimer);
          del.disabled = true;

          if (item.type === "repo") {
            bgStatus(`正在从仓库删除「${item.name}」…`);
            try {
              await WB.bg.deleteRepoImage(item.path);
              if (WB.bg.current() === item.id) await WB.bg.random();
              bgStatus(`已从仓库删除「${item.name}」`, "ok");
            } catch (err) {
              bgStatus("删除失败：" + (err && err.message ? err.message : "未知错误"), "err");
              del.disabled = false;
              disarm();
              return;
            }
          } else {
            await WB.bg.remove(item.id);
          }

          renderBgGrid();
        });

        card.appendChild(del);
      }

      if (seq !== bgGridSeq) return;   // 有更新的一次渲染接管了，本次作废
      frag.appendChild(card);
    }

    if (seq !== bgGridSeq) return;
    grid.replaceChildren(frag);
  }

  function bgStatus(msg, kind) {
    const el = $("bg-status");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "set__hint bg-status" + (kind ? " is-" + kind : "");
    el.hidden = !msg;
  }

  const bgRefresh = $("bg-refresh");
  if (bgRefresh) {
    bgRefresh.addEventListener("click", async () => {
      if (!WB.bg) return;
      bgRefresh.disabled = true;
      const old = bgRefresh.textContent;
      bgRefresh.textContent = "刷新中…";
      try {
        const list = await WB.bg.loadRepoImages(true);
        await renderBgGrid();
        bgStatus(`图库已刷新 · 仓库里 ${list.length} 张图`, "ok");
      } catch (err) {
        bgStatus("刷新失败：" + (err && err.message ? err.message : "网络错误"), "err");
      } finally {
        bgRefresh.disabled = false;
        bgRefresh.textContent = old;
      }
    });
  }

  const bgAddUrl = $("bg-add-url");
  if (bgAddUrl) {
    bgAddUrl.addEventListener("click", async () => {
      const input = $("bg-url");
      try {
        const desc = await WB.bg.addUrl(input.value);
        input.value = "";
        await WB.bg.apply(desc.id, true);
        renderBgGrid();
      } catch (err) {
        bgStatus("添加失败：" + (err && err.message ? err.message : "未知错误"), "err");
      }
    });

    const bgUrlInput = $("bg-url");
    if (bgUrlInput) {
      bgUrlInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          bgAddUrl.click();
        }
      });
    }
  }

  const bgFile = $("bg-file");
  if (bgFile) {
    let bgUploading = false;   // 防止同一张图被重复提交（选两次会撞同名）

    bgFile.addEventListener("change", async () => {
      const file = bgFile.files && bgFile.files[0];
      if (!file || bgUploading) return;
      bgUploading = true;

      const mb = (file.size / 1024 / 1024).toFixed(1);
      bgStatus(`正在上传原图（${mb} MB）…`);

      try {
        let desc = null;
        let toRepo = true;
        try {
          // 优先写进仓库：两端共用同一份，不用再同步图片本体
          desc = await WB.bg.uploadRepoImage(file);
        } catch (err) {
          if (!/需要先在/.test(err.message)) throw err;
          // 没配仓库 → 退回本机存储（仅这台设备可见）
          toRepo = false;
          desc = await WB.bg.addFile(file);
        }
        if (desc) await WB.bg.apply(desc.id, true);
        await renderBgGrid();
        bgStatus(
          toRepo
            ? `已上传原图（${mb} MB）· ${desc ? desc.name : ""} · 电脑和手机都能看到`
            : "已存到本机 · 未配置云同步，仅这台设备可见",
          "ok"
        );
      } catch (err) {
        bgStatus("上传失败：" + (err && err.message ? err.message : "未知错误"), "err");
      } finally {
        bgUploading = false;
        bgFile.value = "";
      }
    });
  }

  /* ---------------- 设置：链接 ---------------- */

  /** 链接变动后推一次云同步（未开启时静默跳过） */
  function syncPush() {
    try {
      if (window.WB && WB.memoSync && WB.memoSync.pushAll) WB.memoSync.pushAll();
    } catch {
      /* 云同步未开启 */
    }
  }

  function renderLinkList() {
    GROUPS.forEach((g) => {
      const box = $("link-list-" + g.id);
      if (!box) return;
      box.innerHTML = "";

      const items = links.filter((l) => l.group === g.id);
      if (!items.length) {
        box.innerHTML = '<div class="set__hint" style="margin:0">这个板块还没有链接。</div>';
        return;
      }

      items.forEach((link) => {
        const row = document.createElement("div");
        row.className = "link-row";
        row.innerHTML =
          `<span class="link-row__name">${esc(link.name)}</span>` +
          `<span class="link-row__url">${esc(link.url)}</span>`;

        const del = document.createElement("button");
        del.type = "button";
        del.className = "link-row__del";
        del.title = "删除";
        del.setAttribute("aria-label", `删除链接「${link.name}」`);
        del.innerHTML =
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        del.addEventListener("click", () => {
          links = links.filter((x) => x !== link);   // 按引用删，避免下标错位
          writeJSON(KEY.links, links);
          renderLinkList();
          renderToolbar();
          syncPush();
        });

        row.appendChild(del);
        box.appendChild(row);
      });
    });
  }

  document.querySelectorAll("[data-add-group]").forEach((btn) => {
    const gid = btn.dataset.addGroup;
    const nameInput = $("link-name-" + gid);
    const urlInput = $("link-url-" + gid);

    // 在输入框里按 Enter 直接添加
    [nameInput, urlInput].forEach((el) => {
      if (!el) return;
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          btn.click();
        }
      });
    });

    btn.addEventListener("click", () => {
      if (!nameInput || !urlInput) return;

      const name = nameInput.value.trim();
      let url = urlInput.value.trim();

      if (!name) return nameInput.focus();
      if (!url) return urlInput.focus();
      if (!/^https?:\/\//i.test(url)) url = "https://" + url;

      links.push({ name, url, group: gid });
      writeJSON(KEY.links, links);
      nameInput.value = "";
      urlInput.value = "";
      renderLinkList();
      renderToolbar();
      syncPush();
      nameInput.focus();
    });
  });

  /* ---------------- 恢复默认 ---------------- */

  /** 清掉 IndexedDB 里本地上传的图片（背景图库） */
  function wipeLocalImages() {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.deleteDatabase("wb_home");
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  const resetAll = $("reset-all");
  if (resetAll) {
    resetAll.addEventListener("click", async () => {
      if (!confirm("会清空链接、备忘录、背景设置、本机图片和云同步配置，确定吗？")) return;
      // 先停掉轮询和自动写回，避免清理过程中又向云端提交
      if (window.WB && WB.memoSync && WB.memoSync.disable) WB.memoSync.disable();
      Object.values(KEY).forEach((k) => localStorage.removeItem(k));
      localStorage.removeItem("wb_bg_custom_v1");
      localStorage.removeItem("wb_bg_last_v1");
      localStorage.removeItem("wb_bg_bag_v1");
      localStorage.removeItem("wb_bg_repo_cache_v1");
      localStorage.removeItem("wb_memo_sync_conf_v1");
      localStorage.removeItem("wb_memo_sync_key_v1");
      localStorage.removeItem("wb_admin_cfg_v1");
      await wipeLocalImages();
      location.reload();
    });
  }

  /* ---------------- 启动 ---------------- */

  const yearEl = $("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // 设置面板底部显示当前资源版本，便于确认设备是否已加载到最新代码
  (function showVersion() {
    const el = document.querySelector(".sheet__ver");
    const tag = document.querySelector('script[src*="home.js"]');
    const m = tag && tag.src.match(/[?&]v=([\w]+)/);
    if (el && m) el.textContent += " · v" + m[1];
  })();

  if (WB.bg) {
    WB.bg.hydrateRepoCache();                                  // 先用缓存，首屏不等网络
    WB.bg.random().then(renderBgGrid);
    WB.bg.loadRepoImages(false).then(() => renderBgGrid()).catch(() => {});    // 后台补齐仓库图
  } else {
    renderBgGrid();
  }

  setEngine(engine, false);
  renderToolbar();
  renderLinkList();
  renderMemo();
  initEnv();

  /* ---------------- 供云同步调用 ---------------- */

  window.WB = window.WB || {};
  WB.home = {
    getLinks: () => links.map((l) => ({ name: l.name, url: l.url, group: l.group })),
    setLinks: (arr) => {
      const next = normalizeLinks(arr);
      if (!next) return;
      links = next;
      writeJSON(KEY.links, links);
      renderToolbar();
      renderLinkList();
    },
    getEngine: () => engine,
    setEngine: (name) => setEngine(name, true),
  };

  /* 云端数据套用后，刷新依赖图库/链接的设置面板 */
  window.addEventListener("sync-applied", () => {
    renderBgGrid();
    renderLinkList();
  });

  if (window.matchMedia("(pointer: fine)").matches && q) {
    setTimeout(() => q.focus(), 320);
  }
})();
