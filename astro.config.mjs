// @ts-check
import fs from 'node:fs';
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeFigure from './src/plugins/rehype-figure.mjs';
import { unified } from '@astrojs/markdown-remark';

function loadHiddenSlugs() {
  try {
    const raw = fs.readFileSync(new URL('./src/generated/hidden-slugs.json', import.meta.url), 'utf8');
    return new Set(JSON.parse(raw));
  } catch {
    return new Set();
  }
}

const hiddenSlugs = loadHiddenSlugs();

export default defineConfig({
  site: 'https://triwalt.github.io',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => {
        if (page.includes('/write')) return false;
        for (const slug of hiddenSlugs) {
          if (page.endsWith(`/posts/${slug}/`) || page.endsWith(`/posts/${encodeURIComponent(slug)}/`)) {
            return false;
          }
        }
        return true;
      },
    }),
  ],
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [
        rehypeFigure,
        [
          rehypeKatex,
          {
            strict: false,
            trust: true,
            macros: {
              '\\R': '\\mathbb{R}',
              '\\C': '\\mathbb{C}',
              '\\Z': '\\mathbb{Z}',
              '\\E': '\\mathbb{E}',
              '\\norm': '\\left\\lVert#1\\right\\rVert',
            },
          },
        ],
      ],
      remarkRehype: {
        footnoteLabel: '注',
        footnoteLabelTagName: 'h2',
        footnoteBackLabel: '回到正文',
      },
    }),
    shikiConfig: {
      themes: { light: 'github-light', dark: 'github-dark-dimmed' },
      defaultColor: false,
      wrap: false,
    },
  },
});
