/* ============================================================
   管理后台
   · 首次初始化：本机设置密码，生成 auth.json + vault.json
   · 编辑公开 / 私密文章（私密内容仅在本机明文）
   · 通过 GitHub API 提交三个数据文件
   ============================================================ */

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const C = WB.crypto;
  const esc = WB.md.escapeHtml;

  const LS_STATE = "wb_admin_state_v1";
  const LS_CFG = "wb_admin_cfg_v1";
  const LS_PUB = "wb_admin_published_v1";
  const SS_KEY = "wb_admin_key_v1";

  const state = {
    key: null,
    authDoc: null,
    postsDoc: null,
    privatePosts: [],
    vaultDoc: null,
    repoReady: false,
    scope: "public",
    index: -1,
    dirty: false,      // 有未发布的改动
    unsaved: false,    // 编辑器里有未保存的修改
    slugTouched: false,
  };

  const yearEl = $("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------------- 工具 ---------------- */

  async function fetchJson(path) {
    const res = await fetch(path, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  const today = () => new Date().toISOString().slice(0, 10);

  function slugify(text) {
    const base = String(text || "")
      .trim()
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fa5-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return base || "p-" + Date.now().toString(36);
  }

  function saveLocal() {
    try {
      localStorage.setItem(
        LS_STATE,
        JSON.stringify({
          auth: state.authDoc,
          posts: state.postsDoc,
          vault: state.vaultDoc,
          savedAt: Date.now(),
        })
      );
    } catch (e) {
      /* 配额超了就算了 */
    }
  }

  function loadLocal() {
    try {
      return JSON.parse(localStorage.getItem(LS_STATE) || "null");
    } catch {
      return null;
    }
  }

  function setDirty(v) {
    state.dirty = v;
    const badge = $("draft-badge");
    if (badge) badge.hidden = !v;
  }

  /** 把浏览器原生的英文报错翻译成人话 */
  function friendly(err) {
    const msg = String((err && err.message) || err || "");
    if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(msg)) {
      return "读不到站点数据。请通过本地服务器（python -m http.server）或部署后的网址打开，不要直接双击 HTML 文件。";
    }
    return msg;
  }

  function showFatal(title, desc) {
    const gate = $("setup");
    gate.innerHTML = `
      <div class="gate__icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.4v.2" />
        </svg>
      </div>
      <h1 class="gate__title">${title}</h1>
      <p class="gate__desc">${desc}</p>
      <button class="btn btn--primary" type="button" id="fatal-reload">重新加载</button>`;
    gate.hidden = false;
    $("login").hidden = true;
    const btn = document.getElementById("fatal-reload");
    if (btn) btn.addEventListener("click", () => location.reload());
  }

  function log(text, cls) {
    const box = $("publish-log");
    if (!box) return;
    const row = document.createElement("div");
    if (cls) row.className = cls;
    row.textContent = text;
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
  }

  /* ---------------- 启动 ---------------- */

  async function boot() {
    // file:// 下 fetch 会被浏览器拦截，提前说清楚
    if (location.protocol === "file:") {
      $("env-warning").hidden = true;
      showFatal(
        "请用本地服务器打开",
        "当前是 <code>file://</code> 方式，浏览器会拦截对 <code>data/</code> 的读取，后台无法工作。" +
          "<br /><br />在本目录运行 <code>python -m http.server 8787</code>，" +
          "再访问 <code>http://127.0.0.1:8787/admin/</code>。"
      );
      return;
    }

    let repoAuth = null;
    try {
      repoAuth = await fetchJson("../data/auth.json");
    } catch (err) {
      // 网络/路径问题不能当成「还没初始化」，否则会误让人重新设密码
      showFatal(
        "读取数据失败",
        "浏览器拿不到 <code>data/</code> 目录里的文件：" +
          WB.md.escapeHtml(friendly(err)) +
          "<br /><br />请确认站点是通过 http 打开，并且 data/ 目录已随仓库一起部署。"
      );
      return;
    }

    if (repoAuth) {
      state.repoReady = true;
      const raw = sessionStorage.getItem(SS_KEY);
      if (raw) {
        try {
          const key = await C.importKey(raw);
          await enter(key, repoAuth, null);
          return;
        } catch {
          sessionStorage.removeItem(SS_KEY);
        }
      }
      showLogin(repoAuth, false);
      return;
    }

    // 仓库里还没有 auth.json
    const local = loadLocal();
    if (local && local.auth) {
      showLogin(local.auth, true);
      return;
    }
    $("setup").hidden = false;
  }

  function showLogin(authDoc, fromLocal) {
    $("login").hidden = false;
    $("login-desc").textContent = fromLocal
      ? "检测到本地未发布的初始化数据，输入你刚才设置的密码继续。"
      : "输入管理密码以解锁编辑与私密内容。";

    const form = $("login-form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const pwd = $("login-pwd").value;
      const err = $("login-error");
      const btn = $("login-submit");
      err.textContent = "";
      btn.disabled = true;
      btn.textContent = "正在解密…";

      try {
        const key = await C.verifyPassword(pwd, authDoc);
        await enter(key, authDoc, fromLocal ? loadLocal() : null);
        $("login-pwd").value = "";
      } catch (ex) {
        err.textContent = ex.message === "密码不正确" ? "密码不对，再试一次。" : friendly(ex);
        $("login-pwd").select();
      } finally {
        btn.disabled = false;
        btn.textContent = "解锁";
      }
    };
  }

  /* ---------------- 进入后台 ---------------- */

  async function enter(key, authDoc, localSnapshot) {
    state.key = key;
    state.authDoc = authDoc;

    let vaultDoc = localSnapshot ? localSnapshot.vault : await fetchJson("../data/vault.json");
    let postsDoc = localSnapshot ? localSnapshot.posts : await fetchJson("../data/posts.json");

    if (vaultDoc) {
      // 解不开就中止，绝不覆盖已有密文
      const plain = await C.open(key, vaultDoc.iv, vaultDoc.ct);
      state.privatePosts = Array.isArray(plain.posts) ? plain.posts : [];
      state.vaultDoc = vaultDoc;
    } else {
      state.privatePosts = [];
      state.vaultDoc = await C.sealVault(key, authDoc.salt, { posts: [] });
    }

    state.postsDoc =
      postsDoc && Array.isArray(postsDoc.posts)
        ? postsDoc
        : { version: 1, updated: new Date().toISOString(), posts: [] };

    sessionStorage.setItem(SS_KEY, await C.exportKey(key));

    $("login").hidden = true;
    $("setup").hidden = true;
    $("app").hidden = false;
    $("setup-banner").hidden = state.repoReady;

    // 本地草稿提示（仅当盐一致，说明是同一代密码）
    const local = loadLocal();
    if (!localSnapshot && local && local.auth && local.auth.salt === authDoc.salt) {
      const banner = $("local-banner");
      const when = new Date(local.savedAt).toLocaleString("zh-CN", { hour12: false });
      $("local-banner-text").textContent = `本地还有一份未发布的草稿（${when}）。`;
      banner.hidden = false;
      $("restore-local").onclick = async () => {
        if (!confirm("载入本地草稿会覆盖当前编辑器里的内容，继续？")) return;
        state.postsDoc = local.posts;
        state.privatePosts = [];
        if (local.vault) {
          const plain = await C.open(key, local.vault.iv, local.vault.ct);
          state.privatePosts = plain.posts || [];
          state.vaultDoc = local.vault;
        }
        setDirty(true);
        renderSide();
        closeEditor();
        banner.hidden = true;
      };
    }

    bindApp();
    renderSide();
    loadCfg();
  }

  /* ---------------- 初始化 ---------------- */

  $("setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const p1 = $("setup-pwd").value;
    const p2 = $("setup-pwd2").value;
    const err = $("setup-error");
    err.textContent = "";

    if (p1.length < 8) return (err.textContent = "密码至少 8 位。");
    if (p1 !== p2) return (err.textContent = "两次输入不一致。");

    try {
      const { key, auth } = await C.createAuth(p1);
      const vault = await C.sealVault(key, auth.salt, { posts: [] });

      state.key = key;
      state.authDoc = auth;
      state.vaultDoc = vault;
      try {
        state.postsDoc = await fetchJson("../data/posts.json");
      } catch {
        state.postsDoc = null;
      }
      state.postsDoc = state.postsDoc || {
        version: 1,
        updated: new Date().toISOString(),
        posts: [],
      };
      state.privatePosts = [];
      state.repoReady = false;

      saveLocal();
      sessionStorage.setItem(SS_KEY, await C.exportKey(key));

      $("setup").hidden = true;
      $("app").hidden = false;
      $("setup-banner").hidden = false;

      bindApp();
      renderSide();
      loadCfg();
      setDirty(true);
    } catch (ex) {
      err.textContent = "初始化失败：" + friendly(ex);
    }
  });

  /* ---------------- 界面绑定 ---------------- */

  let bound = false;

  function bindApp() {
    if (bound) return;
    bound = true;

    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-active", t === tab));
        const name = tab.dataset.tab;
        $("panel-posts").hidden = name !== "posts";
        $("panel-publish").hidden = name !== "publish";
        $("panel-security").hidden = name !== "security";
      });
    });

    document.querySelectorAll(".scope__btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.unsaved && !confirm("当前文章有未保存的修改，确定切换？")) return;
        document.querySelectorAll(".scope__btn").forEach((b) => b.classList.toggle("is-active", b === btn));
        state.scope = btn.dataset.scope;
        closeEditor();
        renderSide();
      });
    });

    $("new-post").addEventListener("click", () => {
      const list = currentList();
      const post = {
        slug: "p-" + Date.now().toString(36),
        title: "新文章",
        date: today(),
        tags: [],
        excerpt: "",
        body: "",
        draft: state.scope === "public",
      };
      list.unshift(post);
      state.index = 0;
      renderSide();
      openEditor(0);
      state.slugTouched = false;
      $("f-title").focus();
      $("f-title").select();
    });

    $("editor").addEventListener("submit", (e) => {
      e.preventDefault();
      savePost();
    });

    $("delete-post").addEventListener("click", () => {
      const list = currentList();
      const post = list[state.index];
      if (!post) return;
      if (!confirm(`删除「${post.title || "无标题"}」？此操作不可撤销。`)) return;
      list.splice(state.index, 1);
      persist();
      closeEditor();
      renderSide();
    });

    $("f-title").addEventListener("input", () => {
      if (state.slugTouched) return;
      $("f-slug").value = slugify($("f-title").value);
    });

    $("f-slug").addEventListener("input", () => {
      state.slugTouched = true;
    });

    $("logout").addEventListener("click", () => {
      if ((state.dirty || state.unsaved) && !confirm("还有未发布或未保存的改动，确定退出？")) return;
      sessionStorage.removeItem(SS_KEY);
      location.reload();
    });

    $("save-cfg").addEventListener("click", () => {
      saveCfg();
      log("配置已保存在本机。", "ok");
    });

    $("publish").addEventListener("click", publish);

    $("download").addEventListener("click", downloadAll);

    $("pwd-form").addEventListener("submit", changePassword);

    $("editor").addEventListener("input", () => {
      state.unsaved = true;
    });

    window.addEventListener("beforeunload", (e) => {
      if (!state.dirty && !state.unsaved) return;
      e.preventDefault();
      e.returnValue = "";
    });
  }

  /* ---------------- 列表 ---------------- */

  function currentList() {
    return state.scope === "public" ? state.postsDoc.posts : state.privatePosts;
  }

  function renderSide() {
    const list = currentList();
    const box = $("side-list");

    if (!list.length) {
      box.innerHTML = '<div class="empty" style="padding: 22px 6px">还没有文章</div>';
      return;
    }

    box.innerHTML = list
      .map(
        (p, i) => `
        <button class="admin-item ${i === state.index ? "is-active" : ""}" data-i="${i}" type="button">
          ${esc(p.title || "无标题")}
          <small>${esc(p.date || "未填日期")}${p.draft ? " · 草稿" : ""}</small>
        </button>`
      )
      .join("");

    box.querySelectorAll("[data-i]").forEach((el) => {
      el.addEventListener("click", () => {
        if (state.unsaved && !confirm("当前文章有未保存的修改，确定切换？")) return;
        openEditor(Number(el.dataset.i));
      });
    });
  }

  function closeEditor() {
    state.index = -1;
    state.unsaved = false;
    $("editor").hidden = true;
    $("editor-empty").hidden = false;
    document.querySelectorAll(".admin-item").forEach((el) => el.classList.remove("is-active"));
  }

  function openEditor(i) {
    const post = currentList()[i];
    if (!post) return;

    state.index = i;
    state.unsaved = false;
    state.slugTouched = true;

    $("f-title").value = post.title || "";
    $("f-slug").value = post.slug || "";
    $("f-date").value = post.date || "";
    $("f-tags").value = (post.tags || []).join(", ");
    $("f-excerpt").value = post.excerpt || "";
    $("f-body").value = post.body || "";
    $("f-draft").checked = !!post.draft;

    const isPrivate = state.scope === "private";
    $("draft-wrap").hidden = isPrivate;
    $("editor-hint").textContent = isPrivate
      ? "私密文章会以 AES-256 密文存进 data/vault.json，只有输入密码才能解开。"
      : "公开文章以明文存在 data/posts.json，任何访问者都能读取。";

    $("editor").hidden = false;
    $("editor-empty").hidden = true;

    document.querySelectorAll(".admin-item").forEach((el) => {
      el.classList.toggle("is-active", Number(el.dataset.i) === i);
    });
  }

  function savePost() {
    const post = currentList()[state.index];
    if (!post) return;

    const title = $("f-title").value.trim();
    if (!title) return;

    let slug = ($("f-slug").value.trim() || slugify(title)).replace(/\s+/g, "-");

    // 保证 slug 唯一
    const list = currentList();
    let candidate = slug;
    let n = 2;
    while (list.some((p, i) => i !== state.index && p.slug === candidate)) {
      candidate = `${slug}-${n++}`;
    }
    slug = candidate;

    post.title = title;
    post.slug = slug;
    post.date = $("f-date").value || today();
    post.tags = $("f-tags")
      .value.split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    post.excerpt = $("f-excerpt").value.trim();
    post.body = $("f-body").value;

    if (state.scope === "public") post.draft = $("f-draft").checked;

    $("f-slug").value = slug;
    state.unsaved = false;
    persist();
    renderSide();
    openEditor(state.index);
  }

  /** 写回内存 + 重新加密 + 存本地 */
  async function persist() {
    if (state.scope === "public") {
      state.postsDoc.updated = new Date().toISOString();
    } else {
      state.vaultDoc = await C.sealVault(state.key, state.authDoc.salt, {
        posts: state.privatePosts,
      });
    }
    saveLocal();
    setDirty(true);
  }

  /* ---------------- 发布 ---------------- */

  function cfgKey() {
    return LS_CFG;
  }

  function readCfg() {
    return {
      repo: $("c-repo").value.trim(),
      branch: $("c-branch").value.trim() || "main",
      token: $("c-token").value.trim(),
    };
  }

  function saveCfg() {
    try {
      localStorage.setItem(cfgKey(), JSON.stringify(readCfg()));
    } catch {
      /* ignore */
    }
  }

  function loadCfg() {
    try {
      const cfg = JSON.parse(localStorage.getItem(cfgKey()) || "null");
      if (!cfg) return;
      $("c-repo").value = cfg.repo || "";
      $("c-branch").value = cfg.branch || "main";
      $("c-token").value = cfg.token || "";
    } catch {
      /* ignore */
    }
  }

  async function ghPut(cfg, path, content) {
    const [owner, repo] = cfg.repo.split("/");
    if (!owner || !repo) throw new Error("仓库格式应为 owner/repo");

    const api = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const headers = {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };

    let sha = null;
    const head = await fetch(`${api}?ref=${encodeURIComponent(cfg.branch)}`, { headers });
    if (head.ok) {
      sha = (await head.json()).sha;
    } else if (head.status !== 404) {
      const j = await head.json().catch(() => ({}));
      throw new Error(j.message || "读取文件失败 " + head.status);
    }

    const body = {
      message: `content: update ${path}`,
      content: C.bytesToB64(new TextEncoder().encode(content)),
      branch: cfg.branch,
    };
    if (sha) body.sha = sha;

    const res = await fetch(api, { method: "PUT", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.message || "提交失败 " + res.status);
    }
  }

  async function publish() {
    const cfg = readCfg();
    const btn = $("publish");

    $("publish-log").innerHTML = "";

    if (!cfg.token) {
      log("请先填写 Personal Access Token。", "err");
      return;
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) {
      log("仓库格式应为 owner/repo。", "err");
      return;
    }

    saveCfg();
    btn.disabled = true;
    btn.textContent = "发布中…";

    let last = {};
    try {
      last = JSON.parse(localStorage.getItem(LS_PUB) || "{}");
    } catch {
      last = {};
    }

    const files = [
      ["data/posts.json", JSON.stringify(state.postsDoc, null, 2) + "\n"],
      ["data/auth.json", JSON.stringify(state.authDoc, null, 2) + "\n"],
      ["data/vault.json", JSON.stringify(state.vaultDoc, null, 2) + "\n"],
    ];

    try {
      for (const [path, content] of files) {
        if (last[path] === content) {
          log(`${path} 无变化，跳过`);
          continue;
        }
        log(`${path} 提交中…`, "run");
        await ghPut(cfg, path, content);
        last[path] = content;
        log(`${path} 已提交`, "ok");
      }

      localStorage.setItem(LS_PUB, JSON.stringify(last));
      setDirty(false);
      state.repoReady = true;
      $("setup-banner").hidden = true;
      log("完成。GitHub Actions 会在 1 分钟内重建站点。", "ok");
    } catch (ex) {
      log("失败：" + ex.message, "err");
      log("常见原因：Token 权限不足（需要 Contents: Read and write）、仓库名写错、分支不存在。", "err");
    } finally {
      btn.disabled = false;
      btn.textContent = "立即发布";
    }
  }

  function downloadAll() {
    const files = [
      ["posts.json", state.postsDoc],
      ["auth.json", state.authDoc],
      ["vault.json", state.vaultDoc],
    ];

    files.forEach(([name, data], i) => {
      setTimeout(() => {
        const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], {
          type: "application/json",
        });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, i * 350);
    });

    log("已导出三个文件，覆盖到仓库 data/ 目录即可。", "ok");
  }

  /* ---------------- 修改密码 ---------------- */

  async function changePassword(e) {
    e.preventDefault();
    const err = $("pwd-error");
    const oldPwd = $("p-old").value;
    const p1 = $("p-new").value;
    const p2 = $("p-new2").value;
    err.textContent = "";

    if (p1.length < 8) return (err.textContent = "新密码至少 8 位。");
    if (p1 !== p2) return (err.textContent = "两次输入的新密码不一致。");

    try {
      await C.verifyPassword(oldPwd, state.authDoc);
    } catch {
      return (err.textContent = "当前密码不正确。");
    }

    try {
      const { key, auth } = await C.createAuth(p1);
      state.vaultDoc = await C.sealVault(key, auth.salt, { posts: state.privatePosts });
      state.authDoc = auth;
      state.key = key;
      sessionStorage.setItem(SS_KEY, await C.exportKey(key));

      saveLocal();
      setDirty(true);

      $("pwd-form").reset();
      err.textContent = "";
      log("密码已修改，记得去「发布」提交。", "ok");
      alert("密码已修改。请到「发布」提交，线上才会生效。");
    } catch (ex) {
      err.textContent = "修改失败：" + ex.message;
    }
  }

  boot();
})();
