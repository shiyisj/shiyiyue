/* ============================================================
   备忘录云同步 · 借后台的 GitHub 配置，把备忘录加密存到仓库
   · 同一仓库、同一后台密码 → 手机和电脑读到同一份备忘录
   · 仓库里只有密文：{ v, alg, iter, salt, iv, ct, updated }
   ============================================================ */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const CONF_KEY = "wb_memo_sync_conf_v1";   // 同步配置（含 token，仅存本机）
  const ADMIN_CFG = "wb_admin_cfg_v1";       // 复用后台已填的仓库/分支/token
  const DOC_PATH = "data/memo-share.json";   // 仓库中的密文文件
  const PULL_MS = 15000;                     // 轮询间隔
  const PUSH_DELAY = 1800;                   // 编辑后防抖写回

  const C = window.WB && WB.crypto;

  let conf = null;        // { repo, branch, token, saltB64 }
  let key = null;         // CryptoKey（派生后只在内存）
  let active = false;     // 是否已开启并解锁
  let busy = false;       // 正在读写
  let pushTimer = null;
  let pullTimer = null;
  let lastRemote = null;  // 上一次拉到的 updated，避免重复渲染

  function status(msg, kind) {
    const el = $("sync-status");
    if (!el) return;
    el.textContent = msg || "";
    el.className = "set__hint sync-status" + (kind ? " is-" + kind : "");
  }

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
      /* ignore */
    }
  }

  function fillForm() {
    const admin = readJSON(ADMIN_CFG, null) || {};
    const saved = readJSON(CONF_KEY, null) || {};
    const set = (id, val) => { const el = $(id); if (el) el.value = val || ""; };
    set("sync-repo", saved.repo || admin.repo || "");
    set("sync-branch", saved.branch || admin.branch || "main");
    set("sync-token", saved.token || admin.token || "");
  }

  function getForm() {
    return {
      repo: ($("sync-repo") ? $("sync-repo").value.trim() : ""),
      branch: ($("sync-branch") ? $("sync-branch").value.trim() || "main" : "main"),
      token: ($("sync-token") ? $("sync-token").value.trim() : ""),
      password: ($("sync-password") ? $("sync-password").value : ""),
    };
  }

  function currentMemos() {
    try {
      return JSON.parse(localStorage.getItem("wb_memo_v1") || "[]");
    } catch {
      return [];
    }
  }

  /** GitHub Contents API：拿 sha + 写回 */
  async function ghPut(path, content) {
    const [owner, repo] = conf.repo.split("/");
    if (!owner || !repo) throw new Error("仓库格式应为 owner/repo");
    const api = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const headers = {
      Authorization: `Bearer ${conf.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };

    let sha = null;
    const head = await fetch(`${api}?ref=${encodeURIComponent(conf.branch)}`, { headers });
    if (head.ok) {
      sha = (await head.json()).sha;
    } else if (head.status !== 404) {
      const j = await head.json().catch(() => ({}));
      throw new Error(j.message || "读取远端失败 " + head.status);
    }

    const body = {
      message: "content: update memo-share",
      content: C.bytesToB64(new TextEncoder().encode(content)),
      branch: conf.branch,
    };
    if (sha) body.sha = sha;

    const res = await fetch(api, { method: "PUT", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.message || "提交失败 " + res.status);
    }
  }

  /** 读取仓库里的密文（走 Contents API，与后台写入同源，避免 raw 域名被墙） */
  async function ghGet() {
    const [owner, repo] = conf.repo.split("/");
    if (!owner || !repo) throw new Error("仓库格式应为 owner/repo");
    const api = `https://api.github.com/repos/${owner}/${repo}/contents/${DOC_PATH}`;
    const headers = {
      Authorization: `Bearer ${conf.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    const res = await fetch(`${api}?ref=${encodeURIComponent(conf.branch)}&t=${Date.now()}`, {
      headers,
      cache: "no-store",
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.message || "拉取失败 " + res.status);
    }
    const j = await res.json();
    // API 返回 base64 内容，解码成 JSON
    let text = "";
    try {
      const bin = atob((j.content || "").replace(/\s/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      text = new TextDecoder().decode(bytes);
    } catch {
      throw new Error("云端文件解码失败");
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("云端文件格式损坏");
    }
  }

  /** 把远端备忘录交给 home.js 渲染 */
  function applyRemote(memos) {
    window.dispatchEvent(new CustomEvent("memo-remote", { detail: { memos } }));
  }

  function hhmm() {
    return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  /** 加密并把当前备忘录写回仓库 */
  async function doPush() {
    if (!active || !key) return;
    busy = true;
    try {
      const memos = currentMemos();
      const sealed = await C.sealVault(key, conf.saltB64, { memos });
      const content = JSON.stringify(sealed, null, 2) + "\n";
      await ghPut(DOC_PATH, content);
      lastRemote = sealed.updated;
      status("已上传 " + hhmm(), "ok");
    } catch (e) {
      status("上传失败：" + (e && e.message ? e.message : "未知错误"), "err");
    } finally {
      busy = false;
    }
  }

  /** home.js 调：编辑后防抖写回 */
  function pushMemos() {
    if (!active) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => doPush(), PUSH_DELAY);
  }

  /** 从仓库拉密文，解密后覆盖本地备忘录 */
  async function pull(manual) {
    if (!active || busy) return;
    busy = true;
    try {
      const doc = await ghGet();
      if (!doc) {
        status("仓库还没有备忘录文件，编辑一条即可创建", "err");
        return;
      }
      if (!doc.iv || !doc.ct) throw new Error("云端文件格式不对");
      if (doc.updated && doc.updated === lastRemote) return;

      const plain = await C.open(key, doc.iv, doc.ct);
      const memos = Array.isArray(plain && plain.memos) ? plain.memos : [];
      lastRemote = doc.updated || null;
      applyRemote(memos);
      status("已同步 · " + (manual ? "刚刚" : hhmm()), "ok");
    } catch (e) {
      status("拉取失败：" + (e && e.message ? e.message : "网络错误"), "err");
    } finally {
      busy = false;
    }
  }

  function startPull() {
    clearInterval(pullTimer);
    pullTimer = setInterval(() => { if (active && !busy) pull(); }, PULL_MS);
  }

  /** 用后台密码派生密钥；密码只用于这一步，不落盘 */
  async function unlock(password) {
    const res = await fetch(`data/auth.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error("读不到后台 auth.json，请确认后台已初始化密码");
    const auth = await res.json();
    key = await C.verifyPassword(password, auth);
    conf.saltB64 = auth.salt;
  }

  async function enable() {
    const form = getForm();
    if (!/^[\w.-]+\/[\w.-]+$/.test(form.repo)) return status("仓库格式应为 owner/repo", "err");
    if (!form.token) return status("请填 GitHub Token", "err");
    if (!form.password) return status("请填后台密码（用于加密，不会上传）", "err");
    if (!C) return status("加密组件未加载", "err");

    status("正在解锁…");
    try {
      conf = { repo: form.repo, branch: form.branch, token: form.token, saltB64: null };
      await unlock(form.password);
      writeJSON(CONF_KEY, { repo: conf.repo, branch: conf.branch, token: conf.token });

      active = true;
      const pw = $("sync-password");
      if (pw) pw.value = "";

      status("已开启，正在拉取云端备忘录…");
      await pull();
      startPull();
    } catch (e) {
      active = false;
      status("开启失败：" + (e && e.message ? e.message : "未知错误"), "err");
    }
  }

  function disable() {
    active = false;
    key = null;
    clearInterval(pullTimer);
    clearTimeout(pushTimer);
    localStorage.removeItem(CONF_KEY);
    status("已关闭云同步（备忘录仍保留在本机）");
  }

  /* ---------------- 启动 ---------------- */

  const enableBtn = $("sync-enable");
  if (enableBtn) enableBtn.addEventListener("click", enable);

  const nowBtn = $("sync-now");
  if (nowBtn) nowBtn.addEventListener("click", () => {
    if (!active) return status("请先开启同步", "err");
    pull(true);
  });

  const offBtn = $("sync-off");
  if (offBtn) offBtn.addEventListener("click", disable);

  window.WB = window.WB || {};
  WB.memoSync = { pushMemos, isActive: () => active };

  const saved = readJSON(CONF_KEY, null);
  fillForm();
  if (saved && saved.repo && saved.token) {
    status("已保存同步配置，输入后台密码点「开启同步」即可继续");
  }
})();
