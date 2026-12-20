import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import subsetFont from 'subset-font';

const ROOT = process.cwd();
const POSTS_DIR = path.join(ROOT, 'src/content/posts');
const NOW_DIR = path.join(ROOT, 'src/content/now');
const ABOUT_FILE = path.join(ROOT, 'src/pages/about.md');
const MEDIA_DIR = path.join(ROOT, 'public/media');
const FONTS_OUT = path.join(ROOT, 'public/fonts');
const GENERATED_DIR = path.join(ROOT, 'src/generated');

const NOTO_URL = 'https://github.com/google/fonts/raw/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf';
const CACHE_DIR = process.env.FONT_CACHE_DIR || path.join(os.homedir(), '.cache/triwalt-blog-fonts');
const NOTO_TTF = process.env.NOTO_SERIF_TTF || path.join(CACHE_DIR, 'NotoSerifSC[wght].ttf');

function copyDirClean(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(dst, { withFileTypes: true })) {
    if (entry.name === '.gitkeep') continue;
    fs.rmSync(path.join(dst, entry.name), { recursive: true, force: true });
  }
  if (!fs.existsSync(src)) return;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirClean(s, d);
    else fs.copyFileSync(s, d);
  }
}

function walkFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(p, exts));
    else if (exts.some((e) => entry.name.toLowerCase().endsWith(e))) out.push(p);
  }
  return out;
}

function syncExternalContent() {
  const contentDir =
    process.env.CONTENT_DIR ||
    (fs.existsSync(path.resolve(ROOT, '../blog-content/posts'))
      ? path.resolve(ROOT, '../blog-content')
      : '');
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  const genFriends = path.join(GENERATED_DIR, 'friends.json');
  const genSite = path.join(GENERATED_DIR, 'site.json');
  if (!contentDir || !fs.existsSync(contentDir)) {
    if (!fs.existsSync(genFriends)) fs.writeFileSync(genFriends, '[]\n', 'utf8');
    if (!fs.existsSync(genSite)) fs.writeFileSync(genSite, '{}\n', 'utf8');
    console.log('[prepare] 未指定外部内容目录，使用当前工作区 src/content/');
    return;
  }
  console.log(`[prepare] 同步外部内容目录: ${contentDir}`);
  copyDirClean(path.join(contentDir, 'posts'), POSTS_DIR);
  copyDirClean(path.join(contentDir, 'now'), NOW_DIR);
  copyDirClean(path.join(contentDir, 'media'), MEDIA_DIR);
  const extAbout = path.join(contentDir, 'about.md');
  if (fs.existsSync(extAbout)) {
    let about = fs.readFileSync(extAbout, 'utf8');
    if (!/^---\n[\s\S]*?layout:/m.test(about)) {
      if (about.startsWith('---\n')) {
        about = about.replace(/^---\n/, '---\nlayout: ../layouts/Page.astro\n');
      } else {
        about = `---\nlayout: ../layouts/Page.astro\ntitle: 关于\n---\n\n${about}`;
      }
    }
    fs.writeFileSync(ABOUT_FILE, about, 'utf8');
  }
  const extFriends = path.join(contentDir, 'friends.json');
  if (fs.existsSync(extFriends)) {
    fs.copyFileSync(extFriends, genFriends);
  } else if (!fs.existsSync(genFriends)) {
    fs.writeFileSync(genFriends, '[]\n', 'utf8');
  }
  const extSite = path.join(contentDir, 'site.json');
  if (fs.existsSync(extSite)) {
    fs.copyFileSync(extSite, genSite);
  } else if (!fs.existsSync(genSite)) {
    fs.writeFileSync(genSite, '{}\n', 'utf8');
  }
}

function parseMetaLight(raw) {
  const m = raw.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { visibility: 'public', draft: false, passcode: '', body: raw };
  const fm = m[1];
  const get = (k) => {
    const r = fm.match(new RegExp(`^${k}\\s*:\\s*(.+)$`, 'm'));
    return r ? r[1].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '') : '';
  };
  return {
    visibility: get('visibility') || 'public',
    draft: get('draft').toLowerCase() === 'true',
    passcode: get('passcode'),
    fm,
    body: m[2],
  };
}

function collectPublicTextAndHiddenSlugs() {
  const parts = [
    // 站点固定 UI、导航、中文日期、脚注、口令框与常用标点
    'Hemios文章近况友链关于昼夜返回较新较早注回到正文修订于口令输入口令解锁口令不对复制已复制复制失败这一页走丢了回到首页证明。，、；：？！“”‘’（）《》【】—…·‐-0123456789〇一二三四五六七八九十年月日',
  ];

  // 加入 consts.ts、站点配置、友链数据与所有静态页面的中文文案
  for (const f of ['src/consts.ts', 'src/generated/site.json', 'src/pages/index.astro', 'src/pages/now.astro', 'src/pages/friends.astro', 'src/pages/404.astro', 'src/pages/about.md', 'src/generated/friends.json']) {
    const p = path.join(ROOT, f);
    if (fs.existsSync(p)) parts.push(fs.readFileSync(p, 'utf8'));
  }

  // 扫描 now
  for (const f of walkFiles(NOW_DIR, ['.md'])) {
    parts.push(fs.readFileSync(f, 'utf8'));
  }

  // 扫描 posts，记录 unlisted / passcode 供 sitemap 过滤，跳过 private/draft
  const hiddenSlugs = [];
  for (const f of walkFiles(POSTS_DIR, ['.md', '.mdx'])) {
    const raw = fs.readFileSync(f, 'utf8');
    const info = parseMetaLight(raw);
    const isPrivate = info.draft || info.visibility === 'private';
    if (isPrivate) continue;

    parts.push(raw);
    if (info.visibility === 'unlisted' || info.passcode) {
      const rel = path.relative(POSTS_DIR, f).replace(/\\/g, '/');
      const slug = rel.replace(/\/index\.(md|mdx)$/i, '').replace(/\.(md|mdx)$/i, '');
      hiddenSlugs.push(slug);
    }
  }

  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  fs.writeFileSync(path.join(GENERATED_DIR, 'hidden-slugs.json'), JSON.stringify(hiddenSlugs, null, 2));

  // 包含全套 ASCII 可打印字符 + 站点所有公开非 ASCII 字符（让思源宋体原配中西文 1:1 统一字重与基线）
  const chars = new Set();
  for (let cp = 0x20; cp <= 0x7e; cp++) chars.add(String.fromCodePoint(cp));
  for (const s of parts) {
    for (const ch of s) {
      const cp = ch.codePointAt(0);
      if (cp && cp > 0x7f) chars.add(ch);
    }
  }
  return [...chars].join('');
}

async function ensureNotoTtf() {
  if (fs.existsSync(NOTO_TTF) && fs.statSync(NOTO_TTF).size > 1_000_000) {
    return NOTO_TTF;
  }
  fs.mkdirSync(path.dirname(NOTO_TTF), { recursive: true });
  console.log('[prepare] 下载思源宋体源字体到缓存（仅首次）…');
  const res = await fetch(NOTO_URL);
  if (!res.ok) throw new Error(`下载字体失败: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(NOTO_TTF, buf);
  return NOTO_TTF;
}

async function buildFonts(publicChars) {
  fs.rmSync(FONTS_OUT, { recursive: true, force: true });
  fs.mkdirSync(FONTS_OUT, { recursive: true });

  // 1. 拷贝极轻量的西文可变字体和代码字体（仅 latin，单文件 39-50 KB）
  const staticCopies = [
    [
      'node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2',
      'source-serif-4-latin.woff2',
    ],
    [
      'node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-italic.woff2',
      'source-serif-4-latin-italic.woff2',
    ],
    [
      'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
      'jetbrains-mono-latin.woff2',
    ],
  ];
  for (const [srcRel, dstName] of staticCopies) {
    const src = path.join(ROOT, srcRel);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(FONTS_OUT, dstName));
    }
  }

  // 2. 用 subset-font 将思源宋体按实际公开字符静态实例化为 450 (Book Regular) 与 650 (SemiBold)
  // 文件名自带 8 位内容哈希：只要新文章新增了汉字，URL 立即变化，彻底杜绝浏览器缓存旧子集导致新字回退错乱
  const ttfPath = await ensureNotoTtf();
  const ttfBuf = fs.readFileSync(ttfPath);
  const subset400 = await subsetFont(ttfBuf, publicChars, {
    targetFormat: 'woff2',
    variationAxes: { wght: 450 },
  });
  const subset600 = await subsetFont(ttfBuf, publicChars, {
    targetFormat: 'woff2',
    variationAxes: { wght: 650 },
  });
  const h400 = crypto.createHash('sha256').update(subset400).digest('hex').slice(0, 8);
  const h600 = crypto.createHash('sha256').update(subset600).digest('hex').slice(0, 8);
  const url400 = `/fonts/noto-serif-sc-400.${h400}.woff2`;
  const url600 = `/fonts/noto-serif-sc-600.${h600}.woff2`;

  fs.writeFileSync(path.join(FONTS_OUT, `noto-serif-sc-400.${h400}.woff2`), subset400);
  fs.writeFileSync(path.join(FONTS_OUT, `noto-serif-sc-600.${h600}.woff2`), subset600);

  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(GENERATED_DIR, 'font-manifest.json'),
    JSON.stringify({ noto400: url400, noto600: url600 }, null, 2) + '\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(GENERATED_DIR, 'fonts-public.css'),
    `/* 自动生成：带内容哈希的子集字体声明，发布新文章增字后自动破除浏览器缓存 */
@font-face {
  font-family: 'Noto Serif SC';
  src: url('${url400}') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: 'Noto Serif SC';
  src: url('${url600}') format('woff2');
  font-weight: 500 800;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: 'Source Serif 4';
  src: url('/fonts/source-serif-4-latin.woff2') format('woff2');
  font-weight: 200 900;
  font-style: normal;
  font-display: block;
}
@font-face {
  font-family: 'Source Serif 4';
  src: url('/fonts/source-serif-4-latin-italic.woff2') format('woff2');
  font-weight: 200 900;
  font-style: italic;
  font-display: block;
}
`,
    'utf8',
  );

  console.log(
    `[prepare] 思源宋体子集生成完成：${publicChars.length} 个字符 → ${url400} (${(subset400.length / 1024).toFixed(1)} KB) + ${url600} (${(subset600.length / 1024).toFixed(1)} KB)`,
  );
}

syncExternalContent();
const publicChars = collectPublicTextAndHiddenSlugs();
await buildFonts(publicChars);
