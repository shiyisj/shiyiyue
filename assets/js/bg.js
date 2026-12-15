/* ============================================================
   背景：内置场景 + 仓库图库 + 自定义图片（链接 / 本地上传）
   · 仓库图库：把图片丢进 assets/img/bg/ 就会自动出现，两端共用
   · 每次刷新随机取一张，避免与上次重复
   · 本地上传的图片存在 IndexedDB，不占 localStorage
   ============================================================ */

window.WB = window.WB || {};

WB.bg = (function () {
  "use strict";

  const CUSTOM_KEY = "wb_bg_custom_v1";
  const LAST_KEY = "wb_bg_last_v1";
  const BAG_KEY = "wb_bg_bag_v1";
  const REPO_CACHE = "wb_bg_repo_cache_v1";
  const SYNC_CONF = "wb_memo_sync_conf_v1";
  const REPO_DIR = "assets/img/bg";
  const DB_NAME = "wb_home";
  const DB_STORE = "bg";

  const BUILTINS = [
    { id: "aurora", name: "极光", type: "scene" },
  ];

  const el = document.getElementById("bg");
  const urlCache = new Map();

  let customs = [];
  let repoImages = [];     // 仓库 assets/img/bg/ 下的图片，两端共用
  let currentId = null;

  /* ---------- IndexedDB ---------- */

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(DB_STORE)) {
          req.result.createObjectStore(DB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function db(mode, fn) {
    const conn = await openDB();
    return new Promise((resolve, reject) => {
      let result;
      let tx;
      try {
        tx = conn.transaction(DB_STORE, mode);
        const req = fn(tx.objectStore(DB_STORE));
        req.onsuccess = () => { result = req.result; };
        req.onerror = () => reject(req.error);
        // 写操作以事务真正提交为准，配额不足等提交阶段失败也能抛出来
        tx.oncomplete = () => { conn.close(); resolve(result); };
        tx.onerror = () => { conn.close(); reject(tx.error || req.error || new Error("本机存储失败")); };
        tx.onabort = () => { conn.close(); reject(tx.error || new Error("本机存储空间不足")); };
      } catch (e) {
        try { conn.close(); } catch { /* ignore */ }
        reject(e);
      }
    });
  }

  /* ---------- 存储 ---------- */

  function loadCustoms() {
    try {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_KEY) || "[]");
      customs = Array.isArray(raw) ? raw.filter((x) => x && x.id && x.type) : [];
    } catch {
      customs = [];
    }
  }

  function saveCustoms() {
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(customs));
    } catch {
      /* 忽略配额错误 */
    }
  }

  function list() {
    return BUILTINS.concat(repoImages, customs);
  }

  function find(id) {
    return list().find((b) => b.id === id) || null;
  }

  /* ---------- 仓库图库 ---------- */

  function ghConf() {
    try {
      const c = JSON.parse(localStorage.getItem(SYNC_CONF) || "null");
      if (c && c.repo && c.token) return c;
    } catch {
      /* ignore */
    }
    return null;
  }

  function ghHeaders(conf) {
    return {
      Authorization: `Bearer ${conf.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
  }

  function repoApi(conf, suffix) {
    const [owner, repo] = conf.repo.split("/");
    return `https://api.github.com/repos/${owner}/${repo}${suffix}`;
  }

  function readRepoCache() {
    try {
      const box = JSON.parse(localStorage.getItem(REPO_CACHE) || "null");
      if (box && Array.isArray(box.data)) return box;
    } catch {
      /* ignore */
    }
    return null;
  }

  function writeRepoCache(data) {
    try {
      localStorage.setItem(REPO_CACHE, JSON.stringify({ at: Date.now(), data }));
    } catch {
      /* ignore */
    }
  }

  /** 先把缓存里的列表填上，首屏不用等网络 */
  function hydrateRepoCache() {
    const box = readRepoCache();
    if (box) repoImages = box.data;
    return repoImages;
  }

  /** 卡片上显示的名字：上传图按时间戳转成「12-10 20:29」，其它退回原文件名 */
  function repoDisplayName(fileName) {
    const m = /^bg-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(fileName);
    if (m) return `${+m[2]}-${+m[3]} ${m[4]}:${m[5]}`;
    return fileName.replace(/\.[^.]+$/, "").slice(0, 14);
  }

  /** 拉取仓库目录；force 为 true 时忽略缓存 */
  async function loadRepoImages(force) {
    const conf = ghConf();
    if (!conf) {
      repoImages = [];
      return repoImages;
    }

    const box = readRepoCache();
    if (!force && box && Date.now() - box.at < 10 * 60 * 1000) {
      repoImages = box.data;
      return repoImages;
    }

    try {
    const res = await fetch(
      repoApi(conf, `/contents/${REPO_DIR}?ref=${encodeURIComponent(conf.branch || "main")}&t=${Date.now()}`),
      { headers: ghHeaders(conf), cache: "no-store" }
    );
    if (res.status === 404) {
      // 目录还不存在（404）就当作空图库
      repoImages = [];
      return repoImages;
    }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.message || `读取仓库图库失败 ${res.status}`);
    }
    const arr = await res.json();
    repoImages = (Array.isArray(arr) ? arr : [])
      .filter((f) => f.type === "file" && /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name))
      .map((f) => ({
        id: "repo:" + f.path,
        name: repoDisplayName(f.name),
        type: "repo",
        path: f.path,
        size: f.size || 0,
      }));
    writeRepoCache(repoImages);
    return repoImages;
    } catch (e) {
      // 网络不通 / 超时等：明确抛给调用方，不再把旧列表当成功
      throw e instanceof Error && e.message ? e : new Error("网络异常，读取仓库图库失败");
    }
  }

  /** 把本地图片压好之后直接写进仓库，两端从此共用这一份 */
  /** 原样读成 base64，不经过 canvas，画质和尺寸都保持原图 */
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const s = String(reader.result || "");
        const i = s.indexOf(",");
        resolve(i >= 0 ? s.slice(i + 1) : "");
      };
      reader.onerror = () => reject(new Error("读取图片失败，换一张试试"));
      reader.readAsDataURL(file);
    });
  }

  async function uploadRepoImage(file) {
    const conf = ghConf();
    if (!conf) throw new Error("需要先在「云同步」里配置仓库和 Token");
    if (!file || !/^image\//.test(file.type)) throw new Error("请选择图片文件");

    const EXT = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
      "image/avif": "avif",
    };
    const ext = EXT[file.type];
    if (!ext) throw new Error("只支持 jpg / png / webp / gif / avif");

    // 原图直传，不压缩；GitHub 接口对单文件有上限，先拦住过大的
    const MAX = 25 * 1024 * 1024;
    if (file.size > MAX) {
      throw new Error(`图片 ${(file.size / 1024 / 1024).toFixed(1)}MB，超过 25MB 上限，先压一下再传`);
    }

    const base64 = await fileToBase64(file);
    if (!base64) throw new Error("读取图片失败，换一张试试");

    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp =
      d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());

    let lastErr = null;

    // 同名文件或分支被别的提交推进时，GitHub 会拒绝；换一个名字重试即可
    for (let attempt = 0; attempt < 3; attempt++) {
      const suffix = attempt === 0 ? "" : "-" + Math.random().toString(36).slice(2, 5);
      const name = `bg-${stamp}${suffix}.${ext}`;
      const path = REPO_DIR + "/" + name;

      const res = await fetch(repoApi(conf, `/contents/${path}`), {
        method: "PUT",
        headers: { ...ghHeaders(conf), "Content-Type": "application/json" },
        body: JSON.stringify({
          message: `bg: add ${name}`,
          content: base64,
          branch: conf.branch || "main",
        }),
      });

      if (res.ok) {
        try { await loadRepoImages(true); } catch { /* 列表刷新失败不影响上传结果 */ }
        return find("repo:" + path);
      }

      const j = await res.json().catch(() => ({}));
      lastErr = new Error(j.message || "上传失败 " + res.status);
      if (!/is at .* but expected|sha|already exists|conflict/i.test(j.message || "")) break;
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }

    throw lastErr || new Error("上传失败");
  }

  /** 从仓库里删掉一张图：先取 sha，再 DELETE */
  async function deleteRepoImage(path) {
    const conf = ghConf();
    if (!conf) throw new Error("需要先在设置里配置仓库和 Token");
    if (!path) throw new Error("缺少文件路径");

    const branch = conf.branch || "main";
    const metaRes = await fetch(
      repoApi(conf, `/contents/${path}?ref=${encodeURIComponent(branch)}&t=${Date.now()}`),
      { headers: ghHeaders(conf), cache: "no-store" }
    );
    if (!metaRes.ok) {
      const j = await metaRes.json().catch(() => ({}));
      throw new Error(j.message || `读取文件信息失败 ${metaRes.status}`);
    }
    const meta = await metaRes.json();
    if (!meta || !meta.sha) throw new Error("拿不到文件的 sha，无法删除");

    const res = await fetch(repoApi(conf, `/contents/${path}`), {
      method: "DELETE",
      headers: { ...ghHeaders(conf), "Content-Type": "application/json" },
      body: JSON.stringify({
        message: `bg: delete ${path.split("/").pop()}`,
        sha: meta.sha,
        branch,
      }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      const msg = j.message || `删除失败 ${res.status}`;
      throw new Error(/Resource not accessible|403/.test(msg) ? "Token 没有写权限，换一个有 contents 写权限的 Token" : msg);
    }

    repoImages = repoImages.filter((b) => b.path !== path);
    writeRepoCache(repoImages);
    return true;
  }

  function repoImageCount() {
    return repoImages.length;
  }

  /* ---------- 渲染 ---------- */

  async function resolveImage(desc) {
    if (desc.type === "url") return desc.value;
    // 仓库图：由 GitHub Pages 直接托管，两端都能取
    // 必须转成绝对 URL —— 这个值会被塞进 CSS 变量再交给样式表里的 url()，
    // 相对路径会被按 /assets/css/ 解析，结果 404 只剩底色（看起来就是"图变黑了"）
    if (desc.type === "repo") return new URL(encodeURI(desc.path), location.href).href;
    if (desc.type === "file") {
      if (urlCache.has(desc.id)) return urlCache.get(desc.id);
      const blob = await db("readonly", (s) => s.get(desc.id));
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      urlCache.set(desc.id, url);
      return url;
    }
    return null;
  }

  function render(desc, url) {
    if (!el) return;

    if (desc.type === "scene") {
      el.dataset.scene = desc.id;
      el.style.removeProperty("--bg-image");
    } else {
      el.dataset.scene = "image";
      el.style.setProperty("--bg-image", `url("${url}")`);
    }

    currentId = desc.id;
    document.body.dataset.bg = desc.type === "scene" ? desc.id : "image";
  }

  async function apply(id, animate) {
    const desc = find(id);
    if (!desc) return false;

    const url = desc.type === "scene" ? null : await resolveImage(desc);
    if (desc.type !== "scene" && !url) return false;

    if (animate && el) {
      el.classList.add("is-swapping");
      await new Promise((r) => setTimeout(r, 190));
      render(desc, url);
      el.classList.remove("is-swapping");
    } else {
      render(desc, url);
    }

    try {
      localStorage.setItem(LAST_KEY, id);
    } catch {
      /* ignore */
    }
    return true;
  }

  /** 洗牌袋：把所有背景打乱成队列，全部轮完一遍才会重复 */
  function nextId() {
    const ids = list().map((b) => b.id);
    if (!ids.length) return null;

    let bag = [];
    try {
      bag = JSON.parse(localStorage.getItem(BAG_KEY) || "[]");
    } catch {
      bag = [];
    }
    if (!Array.isArray(bag)) bag = [];

    // 过滤掉已被删除的自定义背景
    bag = bag.filter((id) => ids.includes(id));

    if (!bag.length) {
      bag = ids.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // 新一轮的第一张不要和上一轮最后一张撞车
      let last = null;
      try {
        last = localStorage.getItem(LAST_KEY);
      } catch {
        last = null;
      }
      if (bag.length > 1 && bag[bag.length - 1] === last) {
        const j = Math.floor(Math.random() * (bag.length - 1));
        [bag[bag.length - 1], bag[j]] = [bag[j], bag[bag.length - 1]];
      }
    }

    const pick = bag.pop();
    try {
      localStorage.setItem(BAG_KEY, JSON.stringify(bag));
    } catch {
      /* ignore */
    }
    return pick;
  }

  async function random() {
    const id = nextId();
    if (!id) return;

    const ok = await apply(id, false);
    if (!ok) await apply("aurora", false);
  }

  /* ---------- 增删 ---------- */

  function uid() {
    return "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  async function addUrl(url, name) {
    const clean = String(url || "").trim();
    if (!/^https?:\/\//i.test(clean) && !/^data:image\//i.test(clean)) {
      throw new Error("链接需要以 http(s):// 开头");
    }
    if (/^data:/i.test(clean) && clean.length > 500 * 1024) {
      throw new Error("data 图片过大，请改用图片链接或直接上传");
    }
    const desc = {
      id: uid(),
      name: name || "自定义",
      type: "url",
      value: clean,
    };
    customs.push(desc);
    saveCustoms();
    notifySync();
    return desc;
  }

  async function addFile(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error("请选择图片文件");
    if (file.size > 12 * 1024 * 1024) throw new Error("图片超过 12MB，建议压缩后再传");

    const desc = {
      id: uid(),
      name: (file.name || "本地图片").replace(/\.[^.]+$/, "").slice(0, 12),
      type: "file",
    };
    await db("readwrite", (s) => s.put(file, desc.id));
    customs.push(desc);
    saveCustoms();
    notifySync();
    return desc;
  }

  async function remove(id) {
    const desc = find(id);
    if (!desc || desc.type === "scene") return;
    customs = customs.filter((b) => b.id !== id);
    saveCustoms();
    if (desc.type === "file") {
      try {
        await db("readwrite", (s) => s.delete(id));
      } catch {
        /* ignore */
      }
      if (urlCache.has(id)) {
        URL.revokeObjectURL(urlCache.get(id));
        urlCache.delete(id);
      }
    }
    notifySync();
  }

  /* ---------- 云同步：导出 / 导入图库 ---------- */

  /** 本地图片压到最长边 1600、JPEG 0.82，体积通常 150–350KB，适合塞进同步文档 */
  function blobToDataURL(blob, maxSide) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(blob);
      img.onload = () => {
        try {
          const limit = maxSide || 1280;
          const scale = Math.min(1, limit / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const cv = document.createElement("canvas");
          cv.width = w;
          cv.height = h;
          const ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", 0.8));
        } catch (e) {
          reject(e);
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        reject(new Error("图片解码失败"));
      };
      img.src = objUrl;
    });
  }

  async function dataURLToBlob(dataUrl) {
    const res = await fetch(dataUrl);
    return res.blob();
  }

  /**
   * 导出图库用于云同步。
   * 只导「链接型」自定义图——仓库图两端各自从目录读，本地图不上传，
   * 这样同步文档能一直保持在几百字节。
   */
  async function exportState() {
    const out = customs
      .filter((c) => c.type === "url" && c.value)
      .map((c) => ({ id: c.id, name: c.name, type: "url", value: c.value }));
    return { customs: out };
  }

  /** 导入图库：远端为准；远端缺 data 的本地图保留 */
  async function importState(state) {
    if (!state || !Array.isArray(state.customs)) return false;

    const next = [];
    for (const c of state.customs) {
      if (!c || !c.id || !c.type) continue;

      if (c.type === "url" && c.value) {
        next.push({ id: c.id, name: c.name || "自定义", type: "url", value: c.value });
      } else if (c.type === "file") {
        if (c.data) {
          try {
            const blob = await dataURLToBlob(c.data);
            await db("readwrite", (s) => s.put(blob, c.id));
            next.push({ id: c.id, name: c.name || "本地图片", type: "file" });
          } catch {
            /* 写不进去就跳过这一张 */
          }
        } else {
          const exist = customs.find((x) => x.id === c.id);
          if (exist) next.push(exist);
        }
      }
    }

    customs = next;
    saveCustoms();

    // 当前背景若已不在图库里，退回内置场景
    if (currentId && !find(currentId)) {
      try { await apply("aurora", false); } catch { /* ignore */ }
    }
    return true;
  }

  function notifySync() {
    try {
      if (window.WB && WB.memoSync && WB.memoSync.pushAll) WB.memoSync.pushAll(true);
    } catch {
      /* 云同步未开启 */
    }
  }

  /* ---------- 预览 ---------- */

  async function previewOf(desc) {
    if (desc.type === "scene") return { scene: desc.id };
    const url = await resolveImage(desc);
    return { image: url };
  }

  function current() {
    return currentId;
  }

  /* ---------- 启动 ---------- */

  loadCustoms();

  return {
    BUILTINS,
    list,
    find,
    apply,
    random,
    addUrl,
    addFile,
    remove,
    previewOf,
    current,
    exportState,
    importState,
    loadRepoImages,
    hydrateRepoCache,
    uploadRepoImage,
    deleteRepoImage,
  };
})();
