/* ============================================================
   背景：内置场景 + 自定义图片（链接 / 本地上传）
   · 每次刷新随机取一张，避免与上次重复
   · 本地上传的图片存在 IndexedDB，不占 localStorage
   ============================================================ */

window.WB = window.WB || {};

WB.bg = (function () {
  "use strict";

  const CUSTOM_KEY = "wb_bg_custom_v1";
  const LAST_KEY = "wb_bg_last_v1";
  const BAG_KEY = "wb_bg_bag_v1";
  const DB_NAME = "wb_home";
  const DB_STORE = "bg";

  const BUILTINS = [
    { id: "aurora", name: "极光", type: "scene" },
  ];

  const el = document.getElementById("bg");
  const scene = document.getElementById("scene");
  const urlCache = new Map();

  let customs = [];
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
      const tx = conn.transaction(DB_STORE, mode);
      const store = tx.objectStore(DB_STORE);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => conn.close();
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
    return BUILTINS.concat(customs);
  }

  function find(id) {
    return list().find((b) => b.id === id) || null;
  }

  /* ---------- 渲染 ---------- */

  async function resolveImage(desc) {
    if (desc.type === "url") return desc.value;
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
      if (scene) scene.hidden = desc.id !== "mountain";
    } else {
      el.dataset.scene = "image";
      el.style.setProperty("--bg-image", `url("${url}")`);
      if (scene) scene.hidden = true;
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
          const limit = maxSide || 1600;
          const scale = Math.min(1, limit / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const cv = document.createElement("canvas");
          cv.width = w;
          cv.height = h;
          const ctx = cv.getContext("2d");
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", 0.82));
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

  /** 导出图库：url 类型原样带链接，file 类型把图片转成 dataURL */
  async function exportState() {
    const out = [];
    for (const c of customs) {
      if (c.type === "url") {
        out.push({ id: c.id, name: c.name, type: "url", value: c.value });
      } else if (c.type === "file") {
        try {
          const blob = await db("readonly", (s) => s.get(c.id));
          if (!blob) continue;
          out.push({ id: c.id, name: c.name, type: "file", data: await blobToDataURL(blob) });
        } catch {
          /* 单张坏图不影响整体 */
        }
      }
    }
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
  };
})();
