/* ============================================================
   博客：列表页 + 文章页
   ============================================================ */

(function () {
  "use strict";

  const esc = WB.md.escapeHtml;
  const page = document.body.dataset.page;
  const yearEl = document.getElementById("year");
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  async function loadPosts() {
    const res = await fetch("../data/posts.json", { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return Array.isArray(data.posts) ? data.posts : [];
  }

  const publicPosts = (posts) =>
    posts
      .filter((p) => p && p.slug && !p.draft)
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  /* ---------------- 列表页 ---------------- */

  function renderList(posts) {
    const list = document.getElementById("list");
    const subtitle = document.getElementById("subtitle");
    const tag = new URLSearchParams(location.search).get("tag");

    let items = publicPosts(posts);
    if (tag) items = items.filter((p) => (p.tags || []).includes(tag));

    if (subtitle) {
      subtitle.textContent = tag
        ? `标签「${tag}」下共 ${items.length} 篇`
        : `共 ${items.length} 篇 · 关于折腾、设计与代码`;
    }

    if (!items.length) {
      list.innerHTML = '<div class="panel empty">这里还没有文章。</div>';
      return;
    }

    list.innerHTML = items
      .map((p) => {
        const tags = (p.tags || [])
          .map((t) => `<span class="tag">${esc(t)}</span>`)
          .join("");
        const excerpt = p.excerpt || WB.md.plain(p.body, 90);
        return `
          <a class="post-item" href="./post.html?slug=${encodeURIComponent(p.slug)}">
            <div class="post-item__meta">
              <span>${esc(p.date || "")}</span>
              ${tags}
            </div>
            <h2 class="post-item__title">${esc(p.title || "无标题")}</h2>
            <p class="post-item__excerpt">${esc(excerpt)}</p>
          </a>`;
      })
      .join("");
  }

  /* ---------------- 文章页 ---------------- */

  function renderPost(posts) {
    const slug = new URLSearchParams(location.search).get("slug");
    const post = publicPosts(posts).find((p) => p.slug === slug);
    const article = document.getElementById("article");
    const notfound = document.getElementById("notfound");

    if (!post) {
      notfound.hidden = false;
      document.title = "文章不存在 · wuhuobin.top";
      return;
    }

    document.title = `${post.title || "文章"} · wuhuobin.top`;

    const meta = document.getElementById("meta");
    const tags = (post.tags || [])
      .map((t) => `<a class="tag" href="./?tag=${encodeURIComponent(t)}">${esc(t)}</a>`)
      .join("");

    document.getElementById("title").textContent = post.title || "无标题";
    meta.innerHTML = `<span>${esc(post.date || "")}</span>${tags}`;
    document.getElementById("body").innerHTML = WB.md.render(post.body || "");
    article.hidden = false;
  }

  /* ---------------- 启动 ---------------- */

  loadPosts()
    .then((posts) => {
      if (page === "post") renderPost(posts);
      else renderList(posts);
    })
    .catch(() => {
      const list = document.getElementById("list");
      if (list) {
        list.innerHTML =
          '<div class="panel empty">文章数据加载失败，请检查 data/posts.json 是否存在。</div>';
      }
      const subtitle = document.getElementById("subtitle");
      if (subtitle) subtitle.textContent = "加载失败";
      const notfound = document.getElementById("notfound");
      if (notfound) notfound.hidden = false;
    });
})();
