# 十一月小站

一个浏览器起始页。打开就是时间天气、搜索、常用站点，外加一块随时记两笔的备忘录。

纯静态：**HTML + CSS + 原生 JS**，零依赖、零构建，托管在 GitHub Pages。

## 首页有什么

| 功能 | 说明 |
| --- | --- |
| 工具栏 | 图标方块，点击直达。默认放了豆包、DeepSeek、GitHub、哔哩哔哩、知乎，可自行增删 |
| 背景轮换 | 内置「极光」场景，每次刷新换一张；也可添加图片链接或上传本地图，全部轮完才重复 |
| 搜索 | 居中偏上，默认 Bing，可切 Google；输入的内容像网址就直接跳转 |
| 时间天气 | 按 IP 定位到城市，显示中文时间（24 小时制）与实时天气（Open-Meteo）；结果有缓存，接口失败时显示上次数据 |
| 备忘录 | 边打边存，同一设备多标签页实时同步，带完成勾选，刷新不丢 |
| 云同步 | 可选。备忘录加密后存进 GitHub 仓库，手机和电脑共享 |
| 动效 | 漂浮光点、背景视差、入场动画、悬停浮起（触屏设备自动降载） |

左上角「十一」方块是设置入口：换背景、管链接、云同步。

## 数据存在哪

全部在这台浏览器里，不上传任何服务器（云同步除外）：

| 内容 | 位置 |
| --- | --- |
| 快捷链接 / 搜索引擎 / 备忘录 | `localStorage`（`wb_links_v1` / `wb_engine_v1` / `wb_memo_v1`） |
| 自定义背景（链接、本地上传） | `localStorage` + `IndexedDB`（图片本体存 IDB，不占 localStorage） |
| 背景轮换顺序 | `localStorage`（`wb_bg_bag_v1`） |
| 定位与天气缓存 | `localStorage`（`wb_env_geo_v2` / `wb_env_weather_v1`） |
| 云同步配置（仓库 / 分支 / Token） | `localStorage`（`wb_memo_sync_conf_v1`） |
| 本机同步密钥（免密自动同步） | `localStorage`（`wb_memo_sync_key_v1`） |

换浏览器或清缓存会丢，设置里的「恢复默认」也能一键清空。

> 天气靠 IP 定位。如果你挂着代理，可能定位到别的城市，这是 IP 归属地的问题，不是代码算错。

## 云同步

设置 → 云同步，填入 GitHub 仓库、分支、Token（fine-grained，权限 **Contents: Read and write**）和**同步密码**（两台设备必须一致）。

- 备忘录用同步密码派生 AES-256-GCM 密钥加密，仓库里只有密文 `data/memo-share.json`
- 首次开启会把本地备忘录加密上传；换设备时填同一密码即可读取
- **每台设备只需输一次密码**：解锁后密钥会留在本机，之后打开页面自动恢复同步
- 编辑后约 2.5 秒自动写回，页面每 30 秒拉取一次；手机端会跳过无变化的内容、输入时不打断
- 在别处改了同步密码，本机密钥会失效，届时提示重新输入一次即可
- 点「关闭」会一并清掉本机记住的密钥

## 本地预览

```bash
python -m http.server 8787
```

访问 <http://127.0.0.1:8787>。

> 云同步直接走 GitHub API，不需要额外的后台文件。

## 部署到 GitHub Pages

仓库已配好 `.github/workflows/deploy.yml`：

```bash
git add .
git commit -m "update"
git push
```

**Settings → Pages → Source** 选 **GitHub Actions**，地址为 `https://<用户名>.github.io/<仓库名>/`。

自定义域名：**Settings → Pages → Custom domain** 填 `wuhuobin.top`，域名商处加解析：

- 根域名 → 4 条 `A`：`185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`
- `www` → `CNAME` 指向 `<用户名>.github.io`
- 勾选 **Enforce HTTPS**

> 每次更新代码后，记得把 `index.html` 里资源引用的 `?v=` 版本号改一下，避免浏览器继续用旧缓存。

## 目录结构

```
.
├── index.html                 起始页
├── assets/
│   ├── css/
│   │   ├── style.css          基础变量 + 场景
│   │   └── home.css           起始页样式
│   ├── js/
│   │   ├── scene.js           SVG 山景 + 松林 + 视差
│   │   ├── bg.js              背景轮换与存储
│   │   ├── fx.js              光点与背景视差
│   │   ├── home.js            搜索 / 工具栏 / 备忘录 / 设置
│   │   ├── memo-sync.js       备忘录云同步
│   │   └── crypto.js          PBKDF2 + AES-GCM
│   └── img/
├── .github/workflows/deploy.yml
└── README.md
```

## 常用改动

| 想改 | 位置 |
| --- | --- |
| 默认快捷链接 | `assets/js/home.js` 的 `DEFAULT_LINKS` |
| 默认搜索引擎 | 同上，`ENGINES` 与 `engine` 初值 |
| 内置背景配色 | `assets/css/home.css` 的 `[data-scene="…"]` |
| 首页布局比例 | `home.css` 的 `.search`（宽度）/ `.center`（垂直位置） |
| 头像 / 图标 | `assets/img/favicon.svg` |
