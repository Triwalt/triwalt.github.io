import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;

export async function getPosts(): Promise<Post[]> {
  const all = await getCollection('posts', ({ data }) => import.meta.env.DEV || !data.draft);
  return all.sort((a, b) => b.data.date.valueOf() - a.data.date.valueOf());
}

const CN = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

function cnNum(n: number): string {
  if (n < 10) return CN[n];
  if (n === 10) return '十';
  if (n < 20) return '十' + CN[n % 10];
  return CN[Math.floor(n / 10)] + '十' + (n % 10 ? CN[n % 10] : '');
}

// 用北京时间取年月日，避免构建机时区不同导致日期差一天
function parts(d: Date) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => Number(f.find((p) => p.type === t)!.value);
  return { y: get('year'), m: get('month'), d: get('day') };
}

/** 二〇二六年十二月十七日 */
export function dateCN(d: Date): string {
  const { y, m, d: day } = parts(d);
  const year = String(y).split('').map((c) => CN[Number(c)]).join('');
  return `${year}年${cnNum(m)}月${cnNum(day)}日`;
}

/** 12月17日 */
export function dateShort(d: Date): string {
  const { m, d: day } = parts(d);
  return `${m}月${day}日`;
}

export function year(d: Date): number {
  return parts(d).y;
}

export function isoDate(d: Date): string {
  const { y, m, d: day } = parts(d);
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** 粗估阅读时间：中文每分钟约 400 字，英文约 220 词，代码不太算。 */
export function readingMinutes(body = ''): number {
  const text = body.replace(/```[\s\S]*?```/g, ' ').replace(/<[^>]+>/g, ' ');
  const cjk = (text.match(/[㐀-鿿]/g) || []).length;
  const words = (text.replace(/[㐀-鿿]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
  return Math.max(1, Math.round(cjk / 400 + words / 220));
}
