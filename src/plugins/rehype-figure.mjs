// 段落里只有一张图片时，把它变成 <figure>，图片的 title（没有就用 alt）当图注。
// ![alt](./a.jpg "图注")  → 图注
// ![alt](./a.jpg "图注" ) 后面紧跟 {wide} 不支持；要宽图请在 MDX 里用 <Figure wide>。
import { visit } from 'unist-util-visit';

export default function rehypeFigure() {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName !== 'p' || !parent || index == null) return;
      const kids = node.children.filter(
        (c) => !(c.type === 'text' && c.value.trim() === ''),
      );
      if (kids.length !== 1 || kids[0].type !== 'element' || kids[0].tagName !== 'img') return;
      const img = kids[0];
      const caption = img.properties?.title || img.properties?.alt;
      if (img.properties?.title) delete img.properties.title;
      const children = [img];
      if (caption) {
        children.push({
          type: 'element',
          tagName: 'figcaption',
          properties: {},
          children: [{ type: 'text', value: String(caption) }],
        });
      }
      parent.children[index] = {
        type: 'element',
        tagName: 'figure',
        properties: {},
        children,
      };
    });
  };
}
