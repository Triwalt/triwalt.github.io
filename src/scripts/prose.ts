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
  const prose = document.querySelector<HTMLElement>('.prose:not([hidden])');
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

function enhanceAll() {
  enhanceCode();
  wrapTables();
  sidenotes();
}

// ---------- 口令文章解密（Web Crypto AES-256-GCM） ----------
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptPayload(
  payload: { iter: number; salt: string; iv: string; data: string },
  passcode: string,
): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(passcode), 'PBKDF2', false, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: b64ToBytes(payload.salt),
      iterations: payload.iter,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(payload.iv) },
    aesKey,
    b64ToBytes(payload.data),
  );
  return new TextDecoder('utf-8').decode(plainBuf);
}

function activateInlineScripts(container: HTMLElement) {
  container.querySelectorAll('script').forEach((old) => {
    const next = document.createElement('script');
    for (const attr of old.attributes) next.setAttribute(attr.name, attr.value);
    next.textContent = old.textContent;
    old.replaceWith(next);
  });
}

function initLock() {
  const lockBox = document.getElementById('post-lock');
  if (!lockBox) return;
  const slug = lockBox.dataset.slug || location.pathname;
  const storageKey = `post_pass_${slug}`;
  const cipherEl = document.getElementById('lock-cipher');
  const form = document.getElementById('lock-form') as HTMLFormElement | null;
  const input = document.getElementById('lock-input') as HTMLInputElement | null;
  const errEl = document.getElementById('lock-err');
  const proseEl = document.getElementById('post-prose');
  const endEl = document.getElementById('post-end');
  if (!cipherEl || !form || !input || !proseEl) return;

  const payload = JSON.parse(cipherEl.textContent || '{}');

  const tryUnlock = async (pass: string, silent = false) => {
    try {
      const html = await decryptPayload(payload, pass);
      sessionStorage.setItem(storageKey, pass);
      proseEl.innerHTML = html;
      proseEl.hidden = false;
      if (endEl) endEl.hidden = false;
      lockBox.remove();
      activateInlineScripts(proseEl);
      enhanceAll();
      return true;
    } catch {
      if (!silent && errEl) errEl.textContent = '口令不对';
      return false;
    }
  };

  const cached = sessionStorage.getItem(storageKey);
  if (cached) {
    tryUnlock(cached, true);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (errEl) errEl.textContent = '';
    const pass = input.value.trim();
    if (!pass) return;
    await tryUnlock(pass, false);
  });
}

initLock();
enhanceAll();
document.fonts?.ready.then(sidenotes);
window.addEventListener('load', sidenotes);
let t: number | undefined;
window.addEventListener('resize', () => {
  clearTimeout(t);
  t = window.setTimeout(sidenotes, 120);
});
