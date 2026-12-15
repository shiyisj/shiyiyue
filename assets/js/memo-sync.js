/* ============================================================
   备忘录云同步 · 加密存备忘录到 GitHub 仓库
   · 手机优化：低频轮询 / 页面隐藏暂停 / sha 跳过无变化 / 不打断输入
   ============================================================ */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const CONF_KEY = "wb_memo_sync_conf_v1";
  const KEY_STORE = "wb_memo_sync_key_v1"; // 本机记住的密钥（免密自动同步）
  const ADMIN_CFG = "wb_admin_cfg_v1";
  const DOC_PATH = "data/memo-share.json";
  const PULL_MS = 30000;          // 30 秒轮询（原 15 秒，手机省电省流量）
  const PUSH_DELAY = 2500;        // 编辑后防抖写回
  const TIMEOUT_MS = 20000;       // 单请求超时（移动网络留足余量）

  const C = window.WB && WB.crypto;

  let conf = null;
  let key = null;
  let active = false;
  let busy = false;
  let pushTimer = null;
  let pullTimer = null;
  let lastSha = null;             // 上次同步到的文件 sha
  let pendingSnap = null;         // 输入中暂存的远端快照
  let editing = false;            // 备忘录输入框是否聚焦
  let dirty = false;              // 本地有未推送的改动
  let bgCache = null;             // 背景图库导出的缓存（图片压缩较慢，只在变更后重算）
  let pushFailStreak = 0;         // 连续上传失败次数，用来兜底解除阻塞
  let etag = null;                // 上次响应的 ETag，用于条件请求（没变化时不传正文）
  let docSize = 0;                // 云端文件字节数，用于诊断显示
  let lastSyncAt = "";            // 上次成功同步的时间

  const MAX_DOC = 2 * 1024 * 1024; // 明文上限 2MB，加密后约 4MB

  function status(msg, kind) {
    const el = $("sync-status");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "set__hint sync-status" + (kind ? " is-" + kind : "");
    const hint = $("sync-entry-hint");
    if (hint) {
      hint.textContent = active
        ? (msg || "已开启 · 跨设备同步中")
        : "让手机和电脑共享备忘录";
    }
    const dot = $("sync-dot");
    if (dot) dot.hidden = !active;
  }

  function renderDiag() {
    const el = $("sync-diag");
    if (!el) return;
    if (!active) { el.hidden = true; return; }
    const bits = [];
    if (docSize) bits.push(`云端 ${docSize} 字节`);
    if (lastSyncAt) bits.push(`最后同步 ${lastSyncAt}`);
    el.textContent = bits.join(" · ");
    el.hidden = !bits.length;
  }

  function readJSON(k, fallback) {
    try {
      const raw = localStorage.getItem(k);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  }

  /* ---- 本机密钥：输入一次密码后长期记住，之后打开页面自动同步 ---- */

  function saveKey() {
    if (!key || !C) return;
    C.exportKey(key).then((raw) => {
      writeJSON(KEY_STORE, { keyB64: raw, saltB64: conf ? conf.saltB64 : null });
      syncDeviceHint();
    }).catch(() => {});
  }

  function forgetKey() {
    try { localStorage.removeItem(KEY_STORE); } catch {}
    syncDeviceHint();
  }

  function hasSavedKey() {
    const k = readJSON(KEY_STORE, null);
    return !!(k && k.keyB64);
  }

  function syncDeviceHint() {
    const el = $("sync-device");
    if (el) el.hidden = !hasSavedKey();
  }

  /** 新设备上猜一下仓库：owner.github.io/repo → owner/repo */
  function guessRepo() {
    try {
      const m = /^([\w-]+)\.github\.io$/i.exec(location.hostname);
      if (!m) return "";
      const seg = location.pathname.split("/").filter(Boolean)[0];
      return m[1] + "/" + (seg || m[1] + ".github.io");
    } catch { return ""; }
  }

  function fillForm() {
    const admin = readJSON(ADMIN_CFG, null) || {};
    const saved = readJSON(CONF_KEY, null) || {};
    const set = (id, val) => { const el = $(id); if (el) el.value = val || ""; };
    set("sync-repo", saved.repo || admin.repo || guessRepo());
    set("sync-branch", saved.branch || admin.branch || "main");
    set("sync-token", saved.token || admin.token || "");
  }

  function getForm() {
    const v = (id) => ($(id) ? $(id).value.trim() : "");
    return {
      repo: v("sync-repo"),
      branch: v("sync-branch") || "main",
      token: v("sync-token"),
      password: ($("sync-password") ? $("sync-password").value : ""),
    };
  }

  function currentMemos() {
    try { return JSON.parse(localStorage.getItem("wb_memo_v1") || "[]"); }
    catch { return []; }
  }

  /** 带超时的 fetch */
  async function fetchTimeout(url, options, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms || TIMEOUT_MS);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal, cache: "no-store" });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 带重试的 fetch：移动网络访问 api.github.com 经常超时，
   * 单次失败不代表真的不通，退避重试两次能救回大部分情况。
   */
  async function fetchRetry(url, options, tries) {
    const n = tries || 2;   // 两次足够：真不通时再多也是白等
    let lastErr;
    for (let i = 0; i < n; i++) {
      try {
        return await fetchTimeout(url, options, TIMEOUT_MS + i * 6000);
      } catch (e) {
        lastErr = e;
        if (i < n - 1) await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
      }
    }
    throw lastErr;
  }

  /** 把底层网络错误翻译成用户看得懂的话 */
  function friendlyErr(e) {
    const msg = e && e.message ? e.message : "网络错误";
    if (/abort/i.test(msg)) return "请求超时（手机网络可能访问不了 api.github.com）";
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "网络不通，请确认能打开 api.github.com";
    return msg;
  }

  function apiHeaders() {
    return {
      Authorization: `Bearer ${conf.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
  }

  function b64ToText(b64) {
    const bin = atob(String(b64 || "").replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /** 读远端：返回 { doc, sha }；不存在返回 null */
  async function ghGet() {
    const [owner, repo] = conf.repo.split("/");
    if (!owner || !repo) throw new Error("仓库格式应为 owner/repo");
    const base = `https://api.github.com/repos/${owner}/${repo}`;
    const api = `${base}/contents/${DOC_PATH}`;
    const headers = apiHeaders();

    if (etag) headers["If-None-Match"] = etag;

    const res = await fetchRetry(`${api}?ref=${encodeURIComponent(conf.branch)}&t=${Date.now()}`, {
      headers,
    });
    if (res.status === 404) return null;
    // 304：内容没变，服务端不返回正文，省掉几百 KB 流量
    if (res.status === 304) return { notModified: true };
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.message || "拉取失败 " + res.status);
    }
    const tag = res.headers.get("ETag");
    if (tag) etag = tag;
    const meta = await res.json();

    let text = "";
    if (meta.content) {
      text = b64ToText(meta.content);
    } else if (meta.sha) {
      // 文件超过 1MB 时 Contents API 不返回正文，改走 Git Blobs API
      const bres = await fetchRetry(`${base}/git/blobs/${meta.sha}`, { headers });
      if (!bres.ok) throw new Error("云端文件读取失败 " + bres.status);
      const bj = await bres.json();
      if (!bj.content) throw new Error("云端文件内容为空");
      text = b64ToText(bj.content);
    } else {
      throw new Error("云端文件不可读");
    }

    try { return { doc: JSON.parse(text), sha: meta.sha, size: meta.size || text.length }; }
    catch { throw new Error("云端文件格式损坏"); }
  }

  /** 写远端；sha 过期（别处刚提交）时自动取最新 sha 重试一次 */
  async function ghPut(content) {
    const [owner, repo] = conf.repo.split("/");
    const api = `https://api.github.com/repos/${owner}/${repo}/contents/${DOC_PATH}`;
    const headers = apiHeaders();

    const payload = {
      message: "content: update memo-share",
      content: C.bytesToB64(new TextEncoder().encode(content)),
      branch: conf.branch,
    };

    async function latestSha() {
      const head = await fetchRetry(`${api}?ref=${encodeURIComponent(conf.branch)}`, { headers });
      if (head.ok) return (await head.json()).sha;
      if (head.status === 404) return null;
      throw new Error("读取远端失败 " + head.status);
    }

    async function attempt(sha) {
      const body = { ...payload };
      if (sha) body.sha = sha;
      return fetchRetry(api, { method: "PUT", headers, body: JSON.stringify(body) });
    }

    let sha = lastSha || (await latestSha());
    let res = await attempt(sha);

    // 409 冲突 / 422 校验失败：多半是 sha 已过期，取最新的再试一次
    if (res.status === 409 || res.status === 422) {
      sha = await latestSha();
      res = await attempt(sha);
    }

    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.message || "提交失败 " + res.status);
    }
    const out = await res.json().catch(() => ({}));
    if (out.content && out.content.sha) lastSha = out.content.sha;
    etag = null;   // 内容变了，旧 ETag 作废
  }

  function hhmm() {
    return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  function applyRemote(memos) {
    window.dispatchEvent(new CustomEvent("memo-remote", { detail: { memos } }));
  }

  /** 收集当前要同步的全部数据：备忘录 + 快捷链接 + 搜索引擎 + 背景图库 */
  async function collectSnapshot() {
    const snap = { v: 2, memos: currentMemos(), updated: new Date().toISOString() };

    const H = window.WB && WB.home;
    if (H) {
      try {
        snap.links = H.getLinks();
        snap.engine = H.getEngine();
      } catch { /* 首页未就绪 */ }
    }

    const B = window.WB && WB.bg;
    if (B && B.exportState) {
      if (bgCache === null) {
        try { bgCache = await B.exportState(); }
        catch { bgCache = { customs: [] }; }
      }
      snap.bg = bgCache;
    }

    return snap;
  }

  /** 把云端快照分发到各个模块 */
  async function applySnapshot(snap) {
    if (!snap) return;

    if (Array.isArray(snap.memos)) {
      if (editing) pendingSnap = snap;   // 正在打字，等失焦再套用
      else applyRemote(snap.memos);
    }

    const H = window.WB && WB.home;
    if (H) {
      try {
        if (Array.isArray(snap.links)) H.setLinks(snap.links);
        if (snap.engine) H.setEngine(snap.engine);
      } catch { /* ignore */ }
    }

    const B = window.WB && WB.bg;
    if (B && B.importState && snap.bg) {
      try { await B.importState(snap.bg); } catch { /* ignore */ }
    }

    window.dispatchEvent(new CustomEvent("sync-applied"));
  }

  /** 真正写回：加密 + PUT */
  async function doPush() {
    if (!active || !key) return false;
    if (busy) { pushTimer = setTimeout(doPush, 1500); return false; } // 正在同步，稍后重试
    busy = true;
    try {
      const snap = await collectSnapshot();
      let text = JSON.stringify(snap);
      let dropped = 0;

      // 超过体积上限：先丢本地图片，链接和设置照常同步
      if (text.length > MAX_DOC && snap.bg && Array.isArray(snap.bg.customs)) {
        const keep = snap.bg.customs.filter((c) => c.type !== "file");
        dropped = snap.bg.customs.length - keep.length;
        snap.bg = { customs: keep };
        text = JSON.stringify(snap);
      }
      if (text.length > MAX_DOC) {
        delete snap.bg;
      }

      const sealed = await C.sealVault(key, conf.saltB64, snap);
      await ghPut(JSON.stringify(sealed, null, 2) + "\n");
      dirty = false;
      pushFailStreak = 0;
      lastSyncAt = hhmm();
      renderDiag();
      status(
        dropped
          ? `已同步 ${hhmm()} · ${dropped} 张本地背景过大未上传`
          : "已同步 " + hhmm(),
        "ok"
      );
      return true;
    } catch (e) {
      pushFailStreak += 1;
      status("上传失败：" + friendlyErr(e), "err");
      return false;
    } finally { busy = false; }
  }

  /** 任意数据变更后触发；bgChanged 表示图库变了，需要重新导出 */
  function pushAll(bgChanged) {
    if (!active) return;
    if (bgChanged === true) bgCache = null;
    dirty = true;
    clearTimeout(pushTimer);
    if (document.hidden) { doPush(); return; }
    pushTimer = setTimeout(doPush, PUSH_DELAY);
  }

  /** 拉取：sha 相同直接跳过；输入中不打断 */
  async function pull(manual) {
    if (!active || busy) return;

    // 本地有未推送的改动，先推上去，避免被远端覆盖
    if (dirty) {
      const ok = await doPush();
      if (!ok && pushFailStreak < 3) return;   // 先给几次重试机会
      if (!ok) {
        // 连续失败太多次，放弃本地改动，否则会永远拉不到别人的更新
        dirty = false;
        status("本地改动多次上传失败，已改用云端数据", "err");
      }
    }

    busy = true;
    try {
      const got = await ghGet();
      if (!got) {
        status("仓库还没有同步文件，改动一条即可创建", "err");
        return;
      }
      if (got.notModified) {
        lastSyncAt = hhmm();
        renderDiag();
        status("已同步 · " + (manual ? "刚刚" : lastSyncAt), "ok");
        return;
      }
      if (got.sha && got.sha === lastSha && !manual) {
        // 云端没变化，但这一轮确实核对过了，时间要往前走，否则看起来像同步停了
        lastSyncAt = hhmm();
        renderDiag();
        status("已同步 · " + lastSyncAt, "ok");
        return;
      }

      let plain;
      try {
        plain = await C.open(key, got.doc.iv, got.doc.ct);
      } catch {
        // 解不开：本机密钥已失效（别处改过密码）
        active = false;
        key = null;
        lastSha = null;
        clearInterval(pullTimer);
        forgetKey();
        writeJSON(CONF_KEY, { repo: conf.repo, branch: conf.branch, token: conf.token });
        status("同步密码已在其他设备变更，请重新输入密码", "err");
        return;
      }

      lastSha = got.sha || null;
      if (got.doc.salt) conf.saltB64 = got.doc.salt; // 保持盐与云端一致
      docSize = got.size || 0;

      await applySnapshot(plain);
      lastSyncAt = hhmm();
      renderDiag();
      status("已同步 · " + (manual ? "刚刚" : lastSyncAt), "ok");
    } catch (e) {
      status("拉取失败：" + friendlyErr(e), "err");
    } finally { busy = false; }
  }

  function startPull() {
    clearInterval(pullTimer);
    pullTimer = setInterval(() => {
      if (active && !busy && !document.hidden) pull();
    }, PULL_MS);
  }

  /** 监听备忘录输入状态，结束时套用暂存的远端数据 */
  function watchEditing() {
    const list = $("memo-list");
    if (!list) return;
    list.addEventListener("focusin", (e) => {
      if (e.target.classList && e.target.classList.contains("memo__text")) editing = true;
    });
    list.addEventListener("focusout", () => {
      editing = false;
      if (pendingSnap) {
        const snap = pendingSnap;
        pendingSnap = null;
        applySnapshot(snap);
      }
    });
  }

  /**
   * 用密码解锁：远端已有文档就用它的盐派生密钥并验证；没有就新建盐。
   * 返回远端文档（没有则 null）。
   */
  async function unlock(password) {
    // 解锁必须拿到云端完整文档：清掉上次同步留下的 ETag，
    // 否则条件请求可能返回 304，got.doc 为空并触发 salt 读取异常。
    etag = null;
    const got = await ghGet();
    if (got && got.notModified) throw new Error("云端读取异常，请重试");
    if (got) {
      const salt = got.doc.salt;
      const iter = got.doc.iter || C.ITER;
      const k = await C.deriveKey(password, salt, iter);
      try {
        await C.open(k, got.doc.iv, got.doc.ct); // 解不开 = 密码不对
      } catch {
        throw new Error("密码不正确");
      }
      key = k;
      conf.saltB64 = salt;
      lastSha = got.sha || null;
      return got;
    }

    // 首次：生成盐，密钥仅用于这次之后的加解密
    const salt = crypto.getRandomValues(new Uint8Array(16));
    conf.saltB64 = C.bytesToB64(salt);
    key = await C.deriveKey(password, conf.saltB64, C.ITER);
    lastSha = null;
    return null;
  }

  async function enable() {
    const form = getForm();
    if (!/^[\w.-]+\/[\w.-]+$/.test(form.repo)) return status("仓库格式应为 owner/repo", "err");
    if (!form.token) return status("请填 GitHub Token", "err");
    if (!C) return status("加密组件未加载", "err");
    if (!form.password) {
      // 本机已经记住密钥：不用再输密码，直接恢复同步
      if (hasSavedKey()) { status("正在用本机密钥恢复同步…"); return restore(); }
      return status("请填同步密码（用于加密，不会上传）", "err");
    }

    status("正在解锁…");
    try {
      conf = { repo: form.repo, branch: form.branch, token: form.token, saltB64: null };
      const got = await unlock(form.password);
      writeJSON(CONF_KEY, { repo: conf.repo, branch: conf.branch, token: conf.token });
      saveKey();            // 记住密钥：这台设备以后不用再输密码
      active = true;
      const pw = $("sync-password");
      if (pw) pw.value = "";

      if (got) {
        // 远端已有：用云端内容覆盖本地
        const plain = await C.open(key, got.doc.iv, got.doc.ct);
        await applySnapshot(plain);
        status("已同步 · 已载入云端数据", "ok");
      } else {
        // 首次：把本地备忘录加密上传，建立云端文档
        status("首次同步，正在上传本地备忘录…");
        await doPush();
      }
      startPull();
    } catch (e) {
      active = false;
      status("开启失败：" + (e && e.message ? e.message : "未知错误"), "err");
    }
  }

  function disable() {
    active = false;
    key = null;
    lastSha = null;
    pendingSnap = null;
    dirty = false;
    etag = null;           // 停用后下次解锁必须重新拉完整文档
    bgCache = null;
    pushFailStreak = 0;
    clearInterval(pullTimer);
    clearTimeout(pushTimer);
    localStorage.removeItem(CONF_KEY);
    forgetKey();           // 同时清掉本机记住的密钥
    docSize = 0;
    lastSyncAt = "";
    renderDiag();
    status("已关闭云同步（备忘录仍在本机）");
  }

  /**
   * 打开页面时自动恢复：本机存过密钥就直接用，不再要求输入密码。
   * 密钥解不开云端文件时会自动作废并提示重新输入密码。
   */
  async function restore() {
    const saved = readJSON(CONF_KEY, null);
    const stored = readJSON(KEY_STORE, null);
    if (!saved || !saved.repo || !saved.token || !stored || !stored.keyB64) return;
    if (!C) return;

    try {
      conf = {
        repo: saved.repo,
        branch: saved.branch || "main",
        token: saved.token,
        saltB64: stored.saltB64 || null,
      };
      key = await C.importKey(stored.keyB64);
      active = true;
      status("正在自动同步…");
      await pull(true);        // 立刻拉一次，把云端备忘录取回来
      if (active) startPull();
    } catch (e) {
      active = false;
      key = null;
      forgetKey();
      status("自动同步失败，请重新输入密码", "err");
    }
  }

  /* ---------------- 面板切换 ---------------- */

  const sheet = $("sheet");
  const syncSheet = $("sync-sheet");
  function openSync() {
    if (sheet) sheet.hidden = true;
    if (syncSheet) syncSheet.hidden = false;
    document.body.style.overflow = "hidden";
    fillForm();
    if (window.WB && WB.a11y && WB.a11y.syncModalState) WB.a11y.syncModalState();
  }
  function closeSync(toSettings) {
    if (syncSheet) syncSheet.hidden = true;
    if (toSettings && sheet) sheet.hidden = false;
    if (!toSettings) document.body.style.overflow = "";
    if (window.WB && WB.a11y && WB.a11y.syncModalState) WB.a11y.syncModalState();
  }

  const entry = $("sync-entry");
  if (entry) entry.addEventListener("click", openSync);
  const back = $("sync-back");
  if (back) back.addEventListener("click", () => closeSync(true));
  document.querySelectorAll("[data-sync-close]").forEach((el) => {
    el.addEventListener("click", () => closeSync(false));
  });

  const enableBtn = $("sync-enable");
  if (enableBtn) enableBtn.addEventListener("click", enable);
  const nowBtn = $("sync-now");
  if (nowBtn) nowBtn.addEventListener("click", () => {
    if (!active) return status("请先开启同步", "err");
    pull(true);
  });
  const offBtn = $("sync-off");
  if (offBtn) offBtn.addEventListener("click", disable);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && syncSheet && !syncSheet.hidden) closeSync(false);
  });

  /* ---------------- 启动 ---------------- */

  document.addEventListener("DOMContentLoaded", watchEditing);
  if (document.readyState !== "loading") watchEditing();

  window.WB = window.WB || {};
  WB.memoSync = { pushAll, pushMemos: pushAll, isActive: () => active, disable };

  const saved = readJSON(CONF_KEY, null);
  fillForm();
  syncDeviceHint();
  if (hasSavedKey()) {
    // 这台设备已经解锁过，直接自动同步，不用再输密码
    restore();
  } else if (saved && saved.repo && saved.token) {
    status("已保存配置，输入同步密码点「开启同步」继续");
  }
})();
