import { marked } from 'marked';
import katex from 'katex';

export interface PostMeta {
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  updated: string;
  tags: string[];
  signoff: string;
  draft: boolean;
  layout?: string; // about.md 等页面使用
}

export interface ParsedDoc {
  meta: PostMeta;
  body: string;
}

const CN = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function cnNum(n: number): string {
  if (n < 10) return CN[n];
  if (n === 10) return '十';
  if (n < 20) return '十' + CN[n % 10];
  return CN[Math.floor(n / 10)] + '十' + (n % 10 ? CN[n % 10] : '');
}

export function todayBeijing(): string {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => f.find((p) => p.type === t)?.value ?? '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function formatDateCN(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return iso;
  const year = m[1]
    .split('')
    .map((c) => CN[Number(c)] ?? c)
    .join('');
  return `${year}年${cnNum(Number(m[2]))}月${cnNum(Number(m[3]))}日`;
}

export function formatDateShort(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return iso;
  return `${Number(m[2])}月${Number(m[3])}日`;
}

export function countStats(body: string): { chars: number; minutes: number } {
  const clean = body.replace(/```[\s\S]*?```/g, ' ').replace(/<[^>]+>/g, ' ');
  const cjk = (clean.match(/[\u3400-\u9fff]/g) || []).length;
  const words = (clean.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
  return {
    chars: cjk + words,
    minutes: Math.max(1, Math.round(cjk / 400 + words / 220)),
  };
}

function unquoteYaml(val: string): string {
  const s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1);
    return s.startsWith('"')
      ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
      : inner.replace(/''/g, "'");
  }
  return s;
}

function quoteYaml(val: string): string {
  const s = val.trim();
  if (!s) return '""';
  if (/[:#\[\]{}&*!|>'"%@`,?]|^\s|\s$|^(true|false|null|yes|no|\d+(\.\d+)?)$/i.test(s)) {
    return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return s;
}

export function parseFrontmatter(raw: string): ParsedDoc {
  const text = raw.replace(/\r\n/g, '\n');
  const meta: PostMeta = {
    title: '',
    description: '',
    date: todayBeijing(),
    updated: '',
    tags: [],
    signoff: '',
    draft: false,
  };
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) {
    return { meta, body: text };
  }
  const fm = m[1];
  const body = m[2].replace(/^\n+/, '');
  const lines = fm.split('\n');
  let inTagsList = false;

  for (const line of lines) {
    if (inTagsList) {
      const item = line.match(/^\s*-\s+(.+)$/);
      if (item) {
        meta.tags.push(unquoteYaml(item[1]));
        continue;
      } else if (line.trim() !== '') {
        inTagsList = false;
      }
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const rawVal = kv[2].replace(/\s+#.*$/, '').trim();
    switch (key) {
      case 'title':
        meta.title = unquoteYaml(rawVal);
        break;
      case 'description':
        meta.description = unquoteYaml(rawVal);
        break;
      case 'date':
        meta.date = unquoteYaml(rawVal).slice(0, 10) || todayBeijing();
        break;
      case 'updated':
        meta.updated = unquoteYaml(rawVal).slice(0, 10);
        break;
      case 'signoff':
        meta.signoff = unquoteYaml(rawVal);
        break;
      case 'layout':
        meta.layout = unquoteYaml(rawVal);
        break;
      case 'draft':
        meta.draft = rawVal.toLowerCase() === 'true';
        break;
      case 'tags':
        if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
          const inner = rawVal.slice(1, -1).trim();
          meta.tags = inner
            ? inner
                .split(',')
                .map((x) => unquoteYaml(x))
                .filter(Boolean)
            : [];
        } else if (!rawVal) {
          inTagsList = true;
        } else {
          meta.tags = [unquoteYaml(rawVal)];
        }
        break;
    }
  }
  return { meta, body };
}

export function serializePost(meta: PostMeta, body: string): string {
  const lines: string[] = ['---'];
  lines.push(`title: ${quoteYaml(meta.title || '无题')}`);
  if (meta.description.trim()) lines.push(`description: ${quoteYaml(meta.description)}`);
  lines.push(`date: ${meta.date || todayBeijing()}`);
  if (meta.updated.trim()) lines.push(`updated: ${meta.updated.trim()}`);
  if (meta.tags.length > 0) {
    lines.push(`tags: [${meta.tags.map((t) => quoteYaml(t)).join(', ')}]`);
  }
  if (meta.signoff.trim()) lines.push(`signoff: ${quoteYaml(meta.signoff)}`);
  if (meta.draft) lines.push('draft: true');
  lines.push('---', '');
  return lines.join('\n') + body.trimEnd() + '\n';
}

export function serializeNow(date: string, body: string): string {
  return `---\ndate: ${date || todayBeijing()}\n---\n\n${body.trimEnd()}\n`;
}

export function serializeAbout(meta: PostMeta, body: string): string {
  const lines = [
    '---',
    `layout: ${meta.layout || '../layouts/Page.astro'}`,
    `title: ${quoteYaml(meta.title || '关于')}`,
  ];
  if (meta.description.trim()) lines.push(`description: ${quoteYaml(meta.description)}`);
  lines.push('---', '');
  return lines.join('\n') + body.trimEnd() + '\n';
}

export function slugify(input: string, fallbackDate = todayBeijing()): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return `note-${fallbackDate}`;
  // 如果包含英文数字，优先保留纯 ASCII slug，否则保留简短中文
  const ascii = cleaned
    .replace(/[\u4e00-\u9fff]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length >= 2) return ascii.slice(0, 64);
  return cleaned.slice(0, 48);
}

/**
 * 渲染 Markdown 为与博客正文 .prose 完全一致的 HTML：
 * - 支持行内 $...$ 与块级 $$...$$ 公式（KaTeX）
 * - 支持 Markdown 脚注 [^id]
 * - 支持单图段落自动转 <figure><figcaption>
 * - 支持本地未提交媒体的 blob URL 预览映射
 */
export function renderMarkdown(
  src: string,
  mediaPreviewMap: Map<string, string> = new Map(),
): string {
  const codeTokens: string[] = [];
  const mathTokens: string[] = [];

  // 1. 保护围栏代码块与行内代码，避免其中的 $ 被当成公式
  let text = src.replace(/\r\n/g, '\n');
  text = text.replace(/(^|\n)(```[\s\S]*?\n```|~~~[\s\S]*?\n~~~)/g, (full, pre, block) => {
    const idx = codeTokens.push(block) - 1;
    return `${pre}@@CODE_BLOCK_${idx}@@`;
  });
  text = text.replace(/`[^`\n]+`/g, (inline) => {
    const idx = codeTokens.push(inline) - 1;
    return `@@CODE_INLINE_${idx}@@`;
  });

  // 2. 提取块级公式 $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex: string) => {
    const html = katex.renderToString(tex.trim(), {
      displayMode: true,
      throwOnError: false,
      strict: false,
    });
    const idx = mathTokens.push(html) - 1;
    return `\n\n<div class="math-placeholder" data-m="${idx}"></div>\n\n`;
  });

  // 3. 提取行内公式 $...$（排除货币 $100 这类空格开头或纯数字结尾）
  text = text.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*?[^\s$])?)\$(?!\$)/g, (_, pre: string, tex: string) => {
    const html = katex.renderToString(tex.trim(), {
      displayMode: false,
      throwOnError: false,
      strict: false,
    });
    const idx = mathTokens.push(html) - 1;
    return `${pre}<span class="math-placeholder" data-m="${idx}"></span>`;
  });

  // 4. 提取脚注定义 [^id]: 内容
  const footnoteDefs = new Map<string, string>();
  const lines = text.split('\n');
  const keptLines: string[] = [];
  let currentFnId: string | null = null;

  for (const line of lines) {
    const def = line.match(/^\[\^([^\]]+)\]:\s*(.*)$/);
    if (def) {
      currentFnId = def[1];
      footnoteDefs.set(currentFnId, def[2]);
      continue;
    }
    if (currentFnId && (/^ {2,}|\t/.test(line) || line.trim() === '')) {
      if (line.trim() === '') {
        currentFnId = null;
        keptLines.push(line);
      } else {
        footnoteDefs.set(currentFnId, (footnoteDefs.get(currentFnId) ?? '') + '\n' + line.trim());
      }
      continue;
    }
    currentFnId = null;
    keptLines.push(line);
  }
  text = keptLines.join('\n');

  // 替换正文里的脚注引用 [^id]
  const usedOrder: string[] = [];
  text = text.replace(/\[\^([^\]]+)\]/g, (full, id: string) => {
    if (!footnoteDefs.has(id)) return full;
    let num = usedOrder.indexOf(id) + 1;
    if (num === 0) {
      usedOrder.push(id);
      num = usedOrder.length;
    }
    return `<sup><a href="#preview-fn-${num}" data-footnote-ref>${num}</a></sup>`;
  });

  // 5. 恢复代码块给 marked 解析
  text = text.replace(/@@CODE_INLINE_(\d+)@@/g, (_, i) => codeTokens[Number(i)]);
  text = text.replace(/@@CODE_BLOCK_(\d+)@@/g, (_, i) => codeTokens[Number(i)]);

  // 6. 使用 marked 渲染
  marked.setOptions({ gfm: true, breaks: false });
  let html = marked.parse(text) as string;

  // 7. 还原数学公式占位符
  html = html.replace(/<(div|span) class="math-placeholder" data-m="(\d+)"><\/\1>/g, (_, __, i) => {
    return mathTokens[Number(i)] ?? '';
  });

  // 8. 拼接脚注区
  if (usedOrder.length > 0) {
    const items = usedOrder
      .map((id, i) => {
        const rawDef = footnoteDefs.get(id) ?? '';
        let defHtml = (marked.parseInline(rawDef) as string).replace(
          /<(div|span) class="math-placeholder" data-m="(\d+)"><\/\1>/g,
          (_, __, mIdx) => mathTokens[Number(mIdx)] ?? '',
        );
        return `<li id="preview-fn-${i + 1}"><p>${defHtml}</p></li>`;
      })
      .join('');
    html += `<section class="footnotes"><h2>注</h2><ol>${items}</ol></section>`;
  }

  // 9. DOM 后处理：单图段落转 figure + 预览媒体 URL 替换 + 代码框 + 表格包装
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const root = tpl.content;

  // 独立图片转 <figure>
  root.querySelectorAll('p').forEach((p) => {
    const meaningful = [...p.childNodes].filter(
      (n) => !(n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() === ''),
    );
    if (meaningful.length === 1 && meaningful[0] instanceof HTMLImageElement) {
      const img = meaningful[0];
      const caption = img.getAttribute('title') || img.getAttribute('alt');
      img.removeAttribute('title');
      const fig = document.createElement('figure');
      fig.appendChild(img);
      if (caption) {
        const fc = document.createElement('figcaption');
        fc.textContent = caption;
        fig.appendChild(fc);
      }
      p.replaceWith(fig);
    }
  });

  // 替换本地刚上传/粘贴的媒体 blob URL
  if (mediaPreviewMap.size > 0) {
    root.querySelectorAll<HTMLImageElement | HTMLVideoElement | HTMLSourceElement>('img, video, source').forEach((el) => {
      const srcAttr = el.getAttribute('src');
      if (srcAttr && mediaPreviewMap.has(srcAttr)) {
        el.setAttribute('src', mediaPreviewMap.get(srcAttr)!);
      }
      const poster = el.getAttribute('poster');
      if (poster && mediaPreviewMap.has(poster)) {
        el.setAttribute('poster', mediaPreviewMap.get(poster)!);
      }
    });
  }

  // 代码框统一外观
  root.querySelectorAll('pre').forEach((pre) => {
    if (pre.parentElement?.classList.contains('code-block')) return;
    const code = pre.querySelector('code');
    const langMatch = code?.className.match(/language-([A-Za-z0-9_+-]+)/);
    const lang = langMatch ? langMatch[1] : 'text';
    const wrap = document.createElement('div');
    wrap.className = 'code-block';
    const tools = document.createElement('div');
    tools.className = 'code-tools';
    const tag = document.createElement('span');
    tag.textContent = lang;
    const hint = document.createElement('span');
    hint.textContent = '预览';
    hint.style.opacity = '0.55';
    tools.append(tag, hint);
    pre.replaceWith(wrap);
    wrap.append(tools, pre);
  });

  // 表格包装
  root.querySelectorAll('table').forEach((t) => {
    const w = document.createElement('div');
    w.className = 'table-wrap';
    t.replaceWith(w);
    w.appendChild(t);
  });

  const box = document.createElement('div');
  box.appendChild(root);
  return box.innerHTML;
}
