# wuhuobin.top

一个建立于 21 世纪的小站，存在于互联网的边缘。

纯静态站点：**HTML + CSS + 原生 JS**，零依赖、零构建，托管在 GitHub Pages 上。
包含公开首页、博客，以及一套**密码保护的后台**与**加密私密区**。

## 页面

| 路径 | 说明 | 谁能看 |
| --- | --- | --- |
| `/` | 首页：山景、语录、时钟天气、导航 | 所有人 |
| `/blog/` | 博客列表，按标签筛选 | 所有人 |
| `/blog/post.html?slug=xxx` | 文章详情（Markdown 渲染） | 所有人 |
| `/private/` | 私密区，密码解锁后本机解密 | 有密码的人 |
| `/admin/` | 管理后台：写文章、发布、改密码 | 有密码的人 |

页脚右侧有个不起眼的「管理」入口，那就是后台。

## 第一次使用（重要）

后台**没有预置密码**，第一次打开 `/admin/` 时由你现场设置：

1. 打开 `/admin/` → 设置密码（至少 8 位）→ 进入。
2. 切到「发布」标签，填三样东西：
   - 仓库：`你的用户名/仓库名`
   - 分支：`main`
   - Token：GitHub Personal Access Token（fine-grained，权限只需 **Contents: Read and write**）
3. 点「立即发布」。它会把 `data/posts.json`、`data/auth.json`、`data/vault.json` 提交到仓库，
   Actions 自动重建，约 1 分钟生效。

> Token 只存在你这台浏览器的 localStorage，不会上传到任何第三方，也不会进仓库。
> 换设备或清缓存后需要重新填一次，仓库地址和分支同理。

如果暂时不想配 Token，也可以点「下载 JSON 手动提交」，把三个文件覆盖到仓库 `data/` 目录。

## 加密是怎么做的

- 密码 → **PBKDF2-SHA256（31 万次迭代）+ 16 字节随机盐** → 派生出 AES-256 密钥
- 密钥只存在内存里（刷新后存在 sessionStorage，关标签页即失效）
- `data/auth.json` 只存盐、迭代次数，以及一段用密钥加密的固定校验串 —— 用来验证密码对不对
- 私密文章用 **AES-256-GCM** 加密后写入 `data/vault.json`
- 密码本身**从不写入任何文件**

所以：

- 把仓库整个 clone 下来，`vault.json` 只是一串密文，没有密码读不出内容
- 改密码会用新盐重新加密全部私密内容
- **忘记密码 = 私密内容永久无法恢复**，请自己备份密码

### 关于边界，需要说清楚

这是纯静态站点，没有服务端，所以「登录」发生在本机：

1. 懂技术的人可以绕过 `/admin/` 的登录界面，但绕过之后**看不到任何私密内容**（是密文），也**改不了线上文件**（写权限在 GitHub Token 手里）。
2. 真正拦住写入的是 GitHub 的权限体系，不是那个密码框。
3. 私密性来自加密，不是来自隐藏。这也是为什么私密文章必须加密存储。

如果你需要「真正的账号体系」（多用户、审计、服务端鉴权），那就得上后端（Cloudflare Workers / Supabase 之类），静态托管做不到。

## 写文章

后台「文章」标签：

- 左上角切换 **公开 / 私密**
- 「新建」→ 填标题、正文（Markdown）、标签 → 「保存」
- 公开文章可勾选「草稿」，草稿不会出现在博客列表
- 保存只写进本机，**要点「发布」才会到线上**

Markdown 支持：标题、粗体、斜体、删除线、行内代码、代码块、引用、有序/无序列表、链接、图片、分割线。

## 本地预览

**Windows 用户**：双击根目录的 `preview.bat`，会自动起服务并打开浏览器。

其他方式：

```bash
python -m http.server 8787
# 或 npx serve .
```

访问 <http://127.0.0.1:8787>。服务没关之前不要关闭那个命令行窗口。

> 必须用本地服务打开，`file://` 下 `fetch` 读不到 `data/` 里的 JSON。
> 后台的加密接口（`crypto.subtle`）也要求安全上下文，`localhost` 算安全上下文，没问题。

## 部署到 GitHub Pages

仓库已配好 `.github/workflows/deploy.yml`：

```bash
git init -b main
git add .
git commit -m "feat: wuhuobin.top"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

然后 **Settings → Pages → Source** 选 **GitHub Actions**。
地址为 `https://<用户名>.github.io/<仓库名>/`。

绑定自定义域名：**Settings → Pages → Custom domain** 填 `wuhuobin.top`，再到域名商加解析：

- 根域名 → 4 条 `A`：`185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`
- `www` → `CNAME` 指向 `<用户名>.github.io`
- 勾选 **Enforce HTTPS**

## 目录结构

```
.
├── index.html                 首页
├── blog/
│   ├── index.html             博客列表
│   └── post.html              文章详情
├── private/index.html         私密区
├── admin/index.html           管理后台
├── data/
│   ├── posts.json             公开文章（明文）
│   ├── auth.json              盐 + 密码校验密文（首次初始化后生成）
│   └── vault.json             私密文章（密文，首次初始化后生成）
├── assets/
│   ├── css/{style,pages,admin}.css
│   ├── js/{scene,main,blog,private,admin,crypto,markdown}.js
│   └── img/{avatar.svg,favicon.svg,noise.png}
└── .github/workflows/deploy.yml
```

- `assets/js/scene.js`：内联 SVG 山景 + 松林生成 + 鼠标视差，任何页面放 `<div class="scene">` 即可
- `assets/js/crypto.js`：PBKDF2 / AES-GCM 封装
- `assets/js/markdown.js`：极简 Markdown 渲染器（先转义再解析）

## 需要你替换的内容

| 位置 | 说明 |
| --- | --- |
| `index.html` 的 `.socials` | 5 个社交图标目前指向平台首页 |
| `index.html` 的 `.nav-grid` | 「统计 / 起始页 / 网站集 / 开发中 / 敬请期待」是占位，`is-soon` 类可去掉 |
| `assets/img/avatar.svg` | 换成自己的头像（同名覆盖即可） |
| `assets/js/main.js` | 天气接口的经纬度（默认武汉 `30.5928, 114.3055`） |
| `index.html` 的 `#weather` | 天气接口失败时的兜底文案 |
