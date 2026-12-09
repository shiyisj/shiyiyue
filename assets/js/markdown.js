/* ============================================================
   极简 Markdown 渲染器
   支持：标题 / 粗体 / 斜体 / 删除线 / 行内代码 / 代码块 /
        引用 / 有序无序列表 / 链接 / 图片 / 分割线
   先转义 HTML，再处理语法，避免注入。
   ============================================================ */

window.WB = window.WB || {};

WB.md = (function () {
  "use strict";

  const escapeHtml = (s) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const safeUrl = (url) => {
    const u = String(url).trim();
    // 带协议的只放行 http / https / mailto，其余（javascript:、data: 等）一律丢弃
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) {
      return /^(https?:|mailto:)/i.test(u) ? u : "#";
    }
    return u || "#";
  };

  /** 行内语法 */
  function inline(text) {
    let out = escapeHtml(text);
    const codes = [];

    // 行内代码先抽出来，避免内部被再次解析
    out = out.replace(/`([^`]+)`/g, (_, code) => {
      codes.push(code);
      return `\u0000${codes.length - 1}\u0000`;
    });

    // 图片 ![alt](url)
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, url) => {
      return `<img src="${safeUrl(url)}" alt="${alt}" loading="lazy" />`;
    });

    // 链接 [text](url)
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const external = /^https?:/i.test(url);
      const attrs = external ? ' target="_blank" rel="noopener"' : "";
      return `<a href="${safeUrl(url)}"${attrs}>${label}</a>`;
    });

    out = out
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<del>$1</del>");

    out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
    return out;
  }

  function render(src) {
    const lines = String(src == null ? "" : src)
      .replace(/\r\n/g, "\n")
      .split("\n");

    const html = [];
    let i = 0;

    const isBlockStart = (line) =>
      /^```/.test(line) ||
      /^#{1,6}\s/.test(line) ||
      /^\s*>\s?/.test(line) ||
      /^\s*[-*+]\s+/.test(line) ||
      /^\s*\d+\.\s+/.test(line) ||
      /^\s*([-*_])\1{2,}\s*$/.test(line);

    while (i < lines.length) {
      const line = lines[i];

      // 代码块
      if (/^```/.test(line)) {
        const lang = line.slice(3).trim();
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++; // 跳过结束 ```
        const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
        html.push(`<pre><code${cls}>${escapeHtml(buf.join("\n"))}</code></pre>`);
        continue;
      }

      // 标题
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        const level = heading[1].length;
        html.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
        i++;
        continue;
      }

      // 分割线
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
        html.push("<hr />");
        i++;
        continue;
      }

      // 引用
      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ""));
          i++;
        }
        html.push(`<blockquote>${inline(buf.join("\n")).replace(/\n/g, "<br />")}</blockquote>`);
        continue;
      }

      // 无序列表
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(`<li>${inline(lines[i].replace(/^\s*[-*+]\s+/, ""))}</li>`);
          i++;
        }
        html.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // 有序列表
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${inline(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
          i++;
        }
        html.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // 空行
      if (line.trim() === "") {
        i++;
        continue;
      }

      // 段落
      const buf = [];
      while (i < lines.length && lines[i].trim() !== "" && !isBlockStart(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      html.push(`<p>${inline(buf.join("\n")).replace(/\n/g, "<br />")}</p>`);
    }

    return html.join("\n");
  }

  /** 去掉 Markdown 记号，用于摘要 */
  function plain(src, max) {
    let t = String(src || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[#>*_`~-]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (max && t.length > max) t = t.slice(0, max) + "…";
    return t;
  }

  return { render, plain, escapeHtml };
})();
