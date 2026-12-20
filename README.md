# Hemios 博客框架

基于 Astro 7 的极简学术衬线风静态博客框架，采用「公开框架仓 + 私有内容仓」分离架构：

- 框架仓库：`Triwalt/triwalt.github.io`（Public）
- 内容仓库：`Triwalt/blog-content`（Private，存放 `posts/`、`now/`、`media/`、`about.md`）

## 特性

- **极速字体加载**：构建时自动扫描公开页面实际出现的字符，将思源宋体可变字体裁剪为单个几十 KB 的 `.woff2` 文件并 `<link rel="preload">`，消除逐块跳字；写作页 `/write/` 独立加载完整中文字库。
- **四级可见权限**（文章 frontmatter）：
  - `visibility: public`（默认）：公开显示在首页、RSS 与站点地图。
  - `visibility: unlisted`：生成页面但不在列表、RSS、sitemap 中出现，带 `noindex`，仅凭链接访问。
  - `visibility: private`（或 `draft: true`）：不参与公开构建，仅保留在私有内容仓。
  - `passcode: "口令"`：可配合 `public` / `unlisted` 使用，构建期以 PBKDF2 + AES-256-GCM 加密正文，页面不含明文。
- **LaTeX 样式**：支持 KaTeX 行内 `$...$`、块级 `$$...$$`、常用宏（`\R \C \Z \E \norm`）、三线表格，以及 `.theorem` / `.definition` / `.proof` / `.note` 学术环境块。
- **JS 交互组件**：支持在 `.mdx` 中直接 `import` 交互组件（示例见 `src/components/widgets/WaveDemo.astro`），或在 `.md` 中使用 `.widget` 容器与原生 `<script>`。
- **在线写作台**：访问 <https://triwalt.github.io/write/>（`noindex`、不进 sitemap），直连私有内容仓读写文章/近况/关于页、粘贴/拖拽上传媒体，并自动触发站点重建。

## 本地开发

将私有内容仓克隆到同级目录 `../blog-content`（或通过环境变量 `CONTENT_DIR=/path/to/blog-content` 指定），然后运行：

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # 同步内容 + 字体子集化 + 静态构建
```
