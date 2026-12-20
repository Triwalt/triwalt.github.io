import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  loader: glob({ base: './src/content/posts', pattern: '**/*.{md,mdx}' }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    tags: z.array(z.string()).default([]),
    signoff: z.string().optional(),
    // 可见权限：public（公开）| unlisted（仅凭链接访问）| private（仅私仓，不构建）
    visibility: z.enum(['public', 'unlisted', 'private']).default('public'),
    // 可选口令：设值后编译期用 AES-256-GCM 加密正文，不暴露明文
    passcode: z.string().optional(),
    // 兼容旧字段：draft: true 等价于 private
    draft: z.boolean().default(false),
  }),
});

const now = defineCollection({
  loader: glob({ base: './src/content/now', pattern: '**/*.md' }),
  schema: z.object({
    date: z.coerce.date(),
  }),
});

export const collections = { posts, now };
