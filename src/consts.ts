import siteData from './generated/site.json';

interface SiteOverrides {
  title?: string;
  tagline?: string;
  author?: string;
  description?: string;
  github?: string;
  since?: number;
}

const overrides = siteData as SiteOverrides;

// 站点基本信息（可在私有仓 site.json 或 /write/「主页」里随时编辑）
export const SITE = {
  title: overrides.title || 'Hemios',
  tagline: overrides.tagline ?? '嵌入式、无线通信，与一些长久的问题。',
  author: overrides.author || 'Hemios',
  description: overrides.description || 'Hemios 的个人博客：嵌入式、无线通信、AI 系统与技术随笔。',
  github: overrides.github || 'https://github.com/Triwalt',
  since: overrides.since || 2026,
};

export const NAV = [
  { href: '/', label: '文章' },
  { href: '/now/', label: '近况' },
  { href: '/friends/', label: '友链' },
  { href: '/about/', label: '关于' },
];
