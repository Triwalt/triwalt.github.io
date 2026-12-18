// 代码框：语言标签 + 复制按钮
function enhanceCode() {
  document.querySelectorAll<HTMLPreElement>('.prose pre').forEach((pre) => {
    if (pre.parentElement?.classList.contains('code-block')) return;
    const wrap = document.createElement('div');
    wrap.className = 'code-block';
    if (pre.closest('.wide') === null && pre.classList.contains('wide')) wrap.classList.add('wide');
    pre.replaceWith(wrap);
    wrap.appendChild(pre);
    const tools = document.createElement('div');
    tools.className = 'code-tools';
    const lang = pre.dataset.language;
    const tag = document.createElement('span');
    tag.textContent = lang && lang !== 'plaintext' ? lang : 'text';
    tools.appendChild(tag);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy';
    btn.textContent = '复制';
    btn.addEventListener('click', async () => {
      const code = pre.querySelector('code')?.innerText ?? pre.innerText;
      try {
        await navigator.clipboard.writeText(code);
        btn.textContent = '已复制';
      } catch {
        btn.textContent = '复制失败';
      }
      btn.classList.add('done');
      setTimeout(() => {
        btn.textContent = '复制';
        btn.classList.remove('done');
      }, 1600);
    });
    tools.appendChild(btn);
    wrap.insertBefore(tools, pre);
  });
}

// 侧注：屏幕够宽时，把脚注放到正文右边的空白里，对齐引用它的那一行
function sidenotes() {
  const prose = document.querySelector<HTMLElement>('.prose');
  if (!prose) return;
  prose.querySelectorAll('.sidenote').forEach((n) => n.remove());
  const refs = [...prose.querySelectorAll<HTMLAnchorElement>('a[data-footnote-ref]')];
  const room = window.innerWidth - prose.getBoundingClientRect().right;
  if (!refs.length || room < 300) {
    prose.classList.remove('has-sidenotes');
    return;
  }
  prose.classList.add('has-sidenotes');
  const top0 = prose.getBoundingClientRect().top;
  let floor = 0;
  refs.forEach((ref, i) => {
    const id = decodeURIComponent(ref.getAttribute('href')!.slice(1));
    const li = document.getElementById(id);
    if (!li) return;
    const note = document.createElement('aside');
    note.className = 'sidenote';
    const body = li.cloneNode(true) as HTMLElement;
    body.querySelectorAll('[data-footnote-backref]').forEach((b) => b.remove());
    note.innerHTML = body.innerHTML;
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = ref.textContent || String(i + 1);
    (note.querySelector('p') ?? note).prepend(num);
    prose.appendChild(note);
    const line = ref.getBoundingClientRect().top - top0;
    const top = Math.max(line, floor);
    note.style.top = `${top}px`;
    floor = top + note.offsetHeight + 14;
    const on = () => note.classList.add('hl');
    const off = () => note.classList.remove('hl');
    ref.onmouseenter = on;
    ref.onmouseleave = off;
    ref.onclick = (e) => {
      if (!prose.classList.contains('has-sidenotes')) return;
      e.preventDefault();
      on();
      setTimeout(off, 1500);
    };
  });
}

// 表格外面包一层，窄屏时可以横向滚动
function wrapTables() {
  document.querySelectorAll<HTMLTableElement>('.prose table').forEach((t) => {
    if (t.parentElement?.classList.contains('table-wrap')) return;
    const w = document.createElement('div');
    w.className = 'table-wrap';
    t.replaceWith(w);
    w.appendChild(t);
  });
}

enhanceCode();
wrapTables();
sidenotes();
document.fonts?.ready.then(sidenotes);
window.addEventListener('load', sidenotes);
let t: number | undefined;
window.addEventListener('resize', () => {
  clearTimeout(t);
  t = window.setTimeout(sidenotes, 120);
});
