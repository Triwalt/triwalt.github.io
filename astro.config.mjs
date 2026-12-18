// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeFigure from './src/plugins/rehype-figure.mjs';
import { unified } from '@astrojs/markdown-remark';

export default defineConfig({
  site: 'https://triwalt.github.io',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/write'),
    }),
  ],
  markdown: {
    processor: unified({
      remarkPlugins: [remarkMath],
      rehypePlugins: [rehypeFigure, [rehypeKatex, { strict: false }]],
      remarkRehype: {
        footnoteLabel: '注',
        footnoteLabelTagName: 'h2',
        footnoteBackLabel: '回到正文',
      },
    }),
    shikiConfig: {
      themes: { light: 'rose-pine-dawn', dark: 'rose-pine' },
      defaultColor: false,
      wrap: false,
    },
  },
});
