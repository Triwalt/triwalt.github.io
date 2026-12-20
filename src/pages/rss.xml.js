import rss from '@astrojs/rss';
import { SITE } from '../consts';
import { getPosts } from '../utils';

export async function GET(context) {
  const posts = (await getPosts()).filter((p) => !p.data.passcode);
  return rss({
    title: SITE.title,
    description: SITE.description,
    site: context.site,
    items: posts.map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: `/posts/${p.id}/`,
    })),
    customData: '<language>zh-cn</language>',
  });
}
