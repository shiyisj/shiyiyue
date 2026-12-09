/* ============================================================
   私密区：密码解锁 → 本机解密 → 阅读
   ============================================================ */

(function () {
  "use strict";

  const esc = WB.md.escapeHtml;
  const gate = document.getElementById("gate");
  const gateForm = document.getElementById("gate-form");
  const pwdInput = document.getElementById("password");
  const submitBtn = document.getElementById("submit");
  const errorEl = document.getElementById("error");

  const content = document.getElementById("content");
  const listEl = document.getElementById("list");
  const headEl = document.getElementById("head");
  const reader = document.getElementById("reader");
  const readerActions = document.getElementById("reader-actions");

  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  let vault = null;
  let auth = null;

  /* ---------- 数据 ---------- */

  async function fetchJson(path) {
    const res = await fetch(path, { cache: "no-store" });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  function gateMessage(title, desc) {
    gate.innerHTML = `
      <div class="gate__icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.4v.2" />
        </svg>
      </div>
      <h1 class="gate__title">${title}</h1>
      <p class="gate__desc">${desc}</p>
      <a class="btn btn--primary" href="../admin/">前往管理后台</a>`;
  }

  async function boot() {
    if (location.protocol === "file:") {
      gateMessage(
        "请用本地服务器打开",
        "file:// 协议下浏览器会拦截数据读取。<br />在本目录运行 <code>python -m http.server 8787</code>，再访问 <code>http://127.0.0.1:8787/private/</code>。"
      );
      return;
    }

    try {
      auth = await fetchJson("../data/auth.json");
    } catch (err) {
      gateMessage(
        "读取数据失败",
        "浏览器拿不到 <code>data/</code> 目录里的文件，请确认站点通过 http 打开且 data/ 已部署。"
      );
      return;
    }

    if (!auth) {
      gate.innerHTML = `
        <div class="gate__icon">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.4v.2" />
          </svg>
        </div>
        <h1 class="gate__title">后台还没初始化</h1>
        <p class="gate__desc">先去管理后台设置一个管理密码，私密区才会启用。</p>
        <a class="btn btn--primary" href="../admin/">前往后台初始化</a>`;
    }
  }

  /* ---------- 解锁 ---------- */

  gateForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const password = pwdInput.value;
    if (!password) return;

    errorEl.textContent = "";
    submitBtn.disabled = true;
    submitBtn.textContent = "正在解密…";

    try {
      const key = await WB.crypto.verifyPassword(password, auth);
      const raw = await fetchJson("../data/vault.json");
      if (!raw) throw new Error("私密数据文件缺失");

      vault = await WB.crypto.open(key, raw.iv, raw.ct);
      if (!vault || !Array.isArray(vault.posts)) vault = { posts: [] };

      pwdInput.value = "";
      gate.hidden = true;
      content.hidden = false;
      renderList();
    } catch (err) {
      const msg = String((err && err.message) || "");
      const isNetwork = /Failed to fetch|NetworkError|Load failed/i.test(msg);
      errorEl.textContent =
        err && err.message === "密码不正确"
          ? "密码不对，再试一次。"
          : isNetwork
          ? "读不到私密数据，请确认是通过 http 打开的。"
          : "解锁失败：" + msg;
      pwdInput.select();
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "解锁";
    }
  });

  /* ---------- 列表 ---------- */

  function renderList() {
    const posts = vault.posts
      .filter((p) => p && p.slug)
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

    headEl.hidden = false;
    reader.hidden = true;
    readerActions.hidden = true;
    listEl.hidden = false;

    document.getElementById("sub").textContent = `已解锁 · 共 ${posts.length} 篇私密内容`;

    if (!posts.length) {
      listEl.innerHTML = '<div class="panel empty">还没有私密内容。</div>';
      return;
    }

    listEl.innerHTML = posts
      .map(
        (p, i) => `
        <a class="post-item" href="#" data-index="${i}">
          <div class="post-item__meta">
            <span>${esc(p.date || "")}</span>
            ${(p.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}
          </div>
          <h2 class="post-item__title">${esc(p.title || "无标题")}</h2>
          <p class="post-item__excerpt">${esc(p.excerpt || WB.md.plain(p.body, 90))}</p>
        </a>`
      )
      .join("");

    listEl.querySelectorAll("[data-index]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.preventDefault();
        openPost(posts[Number(el.dataset.index)]);
      });
    });
  }

  function openPost(post) {
    document.getElementById("reader-title").textContent = post.title || "无标题";
    document.getElementById("reader-meta").innerHTML =
      `<span>${esc(post.date || "")}</span>` +
      (post.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join("");
    document.getElementById("reader-body").innerHTML = WB.md.render(post.body || "");

    headEl.hidden = true;
    listEl.hidden = true;
    reader.hidden = false;
    readerActions.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.getElementById("back").addEventListener("click", renderList);
  document.getElementById("lock").addEventListener("click", () => location.reload());

  boot();
})();
