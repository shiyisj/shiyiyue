# 十一月小站

> 当前版本 **v1.2** · 2026-12-15

一个浏览器起始页。打开就是时间天气、搜索、常用站点，外加一块随时记两笔的备忘录。

纯静态：**HTML + CSS + 原生 JS**，零依赖、零构建，托管在 GitHub Pages。

## 首页有什么

| 功能 | 说明 |
| --- | --- |
| 工具栏 | 分「学习」和「娱乐」两个板块，各占一行，各自增删；自动抓取站点真实图标，深色 logo（如 GitHub）自动反色 |
| 背景轮换 | 内置「极光」场景；仓库 `assets/img/bg/` 里的图片会自动进图库，电脑手机共用，网页内可直接上传与删除；上传**原图直传不压缩**（单张上限 25MB） |
| 搜索 | 居中偏上，默认 Bing，可切 Google；输入的内容像网址就直接跳转 |
| 时间天气 | 按 IP 定位到城市，地名统一反查成简体中文，显示中文时间（24 小时制）与实时天气（Open-Meteo）；定位缓存 30 分钟、天气缓存 15 分钟，**点天气文字可强制重新定位** |
| 备忘录 | 边打边存，同一设备多标签页实时同步，带完成勾选，刷新不丢 |
| 云同步 | 可选。备忘录 + 快捷链接 + 背景图库加密后存进 GitHub 仓库，手机和电脑共享 |
| 动效 | 背景视差、入场动画、悬停浮起（触屏设备自动降载） |

左上角「十一」方块是设置入口：换背景、管链接、云同步。

## 数据存在哪

全部在这台浏览器里，不上传任何服务器（云同步除外）：

| 内容 | 位置 |
| --- | --- |
| 快捷链接 / 搜索引擎 / 备忘录 | `localStorage`（`wb_links_v1` / `wb_engine_v1` / `wb_memo_v1`） |
| 自定义背景（链接、本地上传） | `localStorage` + `IndexedDB`（图片本体存 IDB，不占 localStorage） |
| 背景轮换顺序 | `localStorage`（`wb_bg_bag_v1`） |
| 定位与天气缓存 | `localStorage`（`wb_env_geo_v3` / `wb_env_weather_v1`） |
| 云同步配置（仓库 / 分支 / Token） | `localStorage`（`wb_memo_sync_conf_v1`） |
| 本机同步密钥（免密自动同步） | `localStorage`（`wb_memo_sync_key_v1`） |

换浏览器或清缓存会丢，设置里的「恢复默认」也能一键清空。

> 天气靠 IP 定位。如果你挂着代理，可能定位到别的城市，这是 IP 归属地的问题，不是代码算错。

## 云同步

设置 → 云同步，填入 GitHub 仓库、分支、Token（fine-grained，权限 **Contents: Read and write**）和**同步密码**（两台设备必须一致）。

同步的内容是**一整份快照**：备忘录、快捷链接、搜索引擎选择、外链背景。

- 全部内容用同步密码派生 AES-256-GCM 密钥加密，仓库里只有密文 `data/memo-share.json`
- **背景图片不进同步文档**——它们由 Git 仓库托管（见下），所以快照通常只有几百字节
- 同步文件超过 1MB 时，Contents API 不返回正文，会自动改走 Git Blobs API 读取
- 请求带 `ETag`，内容没变时服务端只回 304，不重传正文
- 首次开启会把本地内容加密上传；换设备时填同一密码即可读取

### 背景图库走仓库

图片是重资源，塞进加密文档会让手机端拉取超时。所以改成：

- 把图片放进仓库的 `assets/img/bg/` 目录（网页上传或 `git push` 都行）
- 页面打开时读一次目录，自动生成图库；两端看到的是同一份
- 设置里的「上传图片」会直接写进这个目录（需要先配好云同步的 Token），**原图直传、不做二次压缩**，画质与尺寸都保持原样，单张上限 25MB
- 卡片右上角 × 可删除：仓库图会走 GitHub DELETE 接口真删文件，需连点两次确认；外链图与本机图只删本地记录
- 图片通过同域路径加载，由 GitHub Pages 托管，不占同步流量
- 目录列表缓存在 `localStorage` 10 分钟，点「刷新图库」可强制重读
- **每台设备只需输一次密码**：解锁后密钥会留在本机，之后打开页面自动恢复同步
- 编辑后约 2.5 秒自动写回，页面每 30 秒拉取一次；手机端会跳过无变化的内容、输入时不打断
- 在别处改了同步密码，本机密钥会失效，届时提示重新输入一次即可
- 点「关闭」会一并清掉本机记住的密钥

### 安全须知

- **Token 和本机密钥都明文存在 `localStorage`**。这意味着同源下任何脚本（包括将来引入的第三方脚本）都能读到。目前页面零第三方脚本，风险可控；一旦要加统计、评论、搜索这类外部服务，先回头评估这一条。
- Token 请用 **fine-grained PAT**，只授权这一个仓库的 **Contents: Read and write**，并设置过期时间、定期轮换。不要用 classic token，更不要给全仓库权限。
- 云同步的密码只用于派生加密密钥，不上传。但弱密码仍可能被离线爆破（PBKDF2 迭代 31 万次已经提高了成本），别用 `123456` 这类。

## 本地预览

```bash
python -m http.server 8787
```

访问 <http://127.0.0.1:8787>。

> 云同步直接走 GitHub API，不需要额外的后台文件。

## 部署到 GitHub Pages

站点由 GitHub Pages 直接从 `main` 分支根目录发布（仓库里没有额外的 Actions 工作流），改完推上去即可：

```bash
git add .
git commit -m "update"
git push
```

如果以后改用 GitHub Actions 发布，在仓库里加回 `.github/workflows/deploy.yml`，并在 **Settings → Pages → Source** 选 **GitHub Actions**。

当前实际地址：<https://shiyisj.github.io/shiyiyue/>

### 自定义域名（可选）

现在没有绑定自定义域名，站点就跑在 `shiyisj.github.io/shiyiyue/` 下。想绑自己的域名（比如 `wuhuobin.top`）再做这三步：

1. 仓库根目录加一个 `CNAME` 文件，内容只有一行域名；
2. 域名商处加解析：根域名 → 4 条 `A`（`185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`），`www` → `CNAME` 指向 `shiyisj.github.io`；
3. **Settings → Pages → Custom domain** 填域名，勾选 **Enforce HTTPS**。

绑好之后 `404.html` 不用改：它自己判断了 `*.github.io` 和自定义域名两种情况的返回路径。

> 每次更新代码后，记得把 `index.html` 里资源引用的 `?v=` 版本号改一下，避免浏览器继续用旧缓存。

## 404 与抓取

- `404.html` 是 GitHub Pages 的兜底页，**完全自包含**（CSS 和山景都内联）。因为 404 会在任意深度的路径下被返回，相对路径的资源那时全都失效，内联才能保证任何情况下都能正常显示。
- `robots.txt` 里 `Disallow: /`，首页也有 `noindex`：这是私人起始页，没有需要被收录的内容。以后想当公开主页运营，把这两处去掉即可。

## 目录结构

```
.
├── index.html                 起始页
├── 404.html                   兜底页（自包含，不依赖外部资源）
├── manifest.webmanifest       PWA 清单（添加到主屏幕）
├── robots.txt                 禁止搜索引擎抓取
├── assets/
│   ├── css/
│   │   ├── style.css          基础变量 + 场景
│   │   └── home.css           起始页样式
│   ├── js/
│   │   ├── bg.js              背景轮换与存储
│   │   ├── fx.js              背景视差
│   │   ├── home.js            搜索 / 工具栏 / 备忘录 / 设置
│   │   ├── memo-sync.js       备忘录云同步
│   │   └── crypto.js          PBKDF2 + AES-GCM
│   └── img/
└── README.md
```

## 常用改动

| 想改 | 位置 |
| --- | --- |
| 默认快捷链接 | `assets/js/home.js` 的 `DEFAULT_LINKS` |
| 默认搜索引擎 | 同上，`ENGINES` 与 `engine` 初值 |
| 内置背景配色 | `assets/css/home.css` 的 `[data-scene="…"]` |
| 首页布局比例 | `home.css` 的 `.search`（宽度）/ `.center`（垂直位置） |
| 头像 / 图标 | `assets/img/favicon.png`（128px）、`assets/img/apple-touch-icon.png`（180px） |
