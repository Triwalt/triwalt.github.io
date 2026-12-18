# Hemios 的博客

用 Astro 生成的静态站点，推到 `main` 分支后由 GitHub Actions 自动发布到 <https://triwalt.github.io>。

## 在线即时写作（「案头」）

访问 <https://triwalt.github.io/write/>（不在主导航和站点地图中，建议收藏为书签）：

- 首次点击右上角「连接 GitHub」，粘贴一把只授予本仓库 `Contents: Read and write` 权限的 Fine-grained Personal Access Token（仅保存在当前浏览器本地）。
- 支持左写右看实时排版预览（含 KaTeX 公式、代码框、脚注、图注、昼夜模式与专注模式），支持直接粘贴截图或拖拽图片/视频上传，点击「发布」即自动提交并触发上线。
- 支持写文章、存草稿、记近况，以及打开修改已有文稿和关于页。

## 本地写一篇文章

也可以直接在 `src/content/posts/` 下新建 `名字.md`（网址就是 `/posts/名字/`）；有配图时建一个文件夹 `名字/index.md`，图片放在同一个文件夹里。

```markdown
---
title: 标题
description: 标题下面的一句导语（可选）
date: 2026-12-20
tags: [嵌入式]
signoff: 写于某个下雨的晚上（可选，文末落款）
draft: false          # true 时不发布
---

正文……

![图片的 alt](./photo.jpg "这一句会变成图注")

脚注这样写[^1]，宽屏上会显示在右边空白里。

[^1]: 脚注内容。
```

- 公式：行内 `$E=mc^2$`，独立 `$$ … $$`。
- 代码：普通的三个反引号代码块，写上语言名就有高亮和复制按钮。
- 视频：本地文件放在 `public/media/`，Markdown 里直接写
  `<video src="/media/a.mp4" controls></video>`；用 `.mdx` 时可以用组件，
  `<Video src="/media/a.mp4" caption="…" />`、`<Video bilibili="BV…" />`、`<Video youtube="…" />`。
- 宽图（比正文栏宽）：用 `.mdx` 时可用 `<Figure src={图} caption="…" wide />`，纯 `.md` 里也可以直接写 `<figure class="wide"><img src="/media/..." alt="…" /><figcaption>…</figcaption></figure>`。
- 大字引文：`<p class="pull">一句话</p>`；分隔符：单独一行 `---`。

## 近况

在 `src/content/now/` 下按日期加一个 `2026-12-20.md`，首页显示最新一条，`/now/` 显示全部。

## 改站点信息

标题、首页那句话、印章上的字、GitHub 链接都在 `src/consts.ts`；关于页是 `src/pages/about.md`。

## 本地预览

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # 输出到 dist/
```
需要 Node ≥ 22.23.4。
