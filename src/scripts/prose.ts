// 文章页增强：代码复制、宽屏侧注、自动目录（≥2个标题时浮现）、图片轻灯箱与口令解密（兼容 View Transitions）

let proseAC: AbortController | null = null;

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
      }, 1500);
    });
    tools.appendChild(btn);
    wrap.insertBefore(tools, pre);
  });
}

function wrapTables() {
  document.querySelectorAll<HTMLTableElement>('.prose table').forEach((t) => {
    if (t.parentElement?.classList.contains('table-wrap')) return;
    const w = document.createElement('div');
    w.className = 'table-wrap';
    t.replaceWith(w);
    w.appendChild(t);
  });
}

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

// 轻量自动目录：正文至少有 2 个 h2/h3 时自动生成（宽屏左侧静谧浮现，窄屏右下角图标呼出）
function buildToc(signal: AbortSignal) {
  document.querySelectorAll('.post-toc, .toc-trigger, .toc-popover').forEach((n) => n.remove());
  const prose = document.querySelector<HTMLElement>('.prose:not([hidden])');
  if (!prose) return;
  const headings = [...prose.querySelectorAll<HTMLHeadingElement>('h2, h3')].filter(
    (h) => !h.closest('.footnotes') && (h.textContent?.trim().length ?? 0) > 0,
  );
  if (headings.length < 2) return;

  headings.forEach((h, i) => {
    if (!h.id) h.id = `sec-${i + 1}`;
  });

  const makeLinks = (onPick?: () => void) => {
    const ul = document.createElement('ul');
    for (const h of headings) {
      const li = document.createElement('li');
      if (h.tagName === 'H3') li.className = 'sub';
      const a = document.createElement('a');
      a.href = `#${h.id}`;
      a.dataset.tocId = h.id;
      a.textContent = h.textContent?.trim() ?? '';
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        h.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        history.replaceState(null, '', `#${h.id}`);
        onPick?.();
      });
      li.appendChild(a);
      ul.appendChild(li);
    }
    return ul;
  };

  // 宽屏左侧静态浮动目录
  const nav = document.createElement('nav');
  nav.className = 'post-toc';
  nav.setAttribute('aria-label', '文章目录');
  nav.appendChild(makeLinks());
  document.body.appendChild(nav);

  // 窄屏右下角目录触发钮 + 轻浮层
  const dock = document.getElementById('float-dock');
  let pop: HTMLElement | null = null;
  let trigger: HTMLButtonElement | null = null;
  if (dock) {
    trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'dock-btn toc-trigger visible';
    trigger.setAttribute('aria-label', '目录');
    trigger.title = '目录';
    trigger.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><line x1="2.5" y1="4" x2="13.5" y2="4"/><line x1="2.5" y1="8" x2="11" y2="8"/><line x1="2.5" y1="12" x2="9" y2="12"/></svg>';

    pop = document.createElement('div');
    pop.className = 'toc-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '文章目录');
    pop.appendChild(makeLinks(() => pop?.classList.remove('open')));

    trigger.addEventListener(
      'click',
      (e) => {
        e.stopPropagation();
        pop?.classList.toggle('open');
      },
      { signal },
    );
    document.addEventListener(
      'click',
      (e) => {
        if (pop?.classList.contains('open') && !pop.contains(e.target as Node) && e.target !== trigger) {
          pop.classList.remove('open');
        }
      },
      { signal },
    );
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') pop?.classList.remove('open');
      },
      { signal },
    );
    dock.prepend(trigger);
    document.body.appendChild(pop);
  }

  // 当前阅读章节高亮
  const allLinks = () =>
    [...document.querySelectorAll<HTMLAnchorElement>('.post-toc a, .toc-popover a')];
  const setActive = (id: string) => {
    allLinks().forEach((a) => a.classList.toggle('active', a.dataset.tocId === id));
  };
  setActive(headings[0].id);

  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.filter((e) => e.isIntersecting);
      if (visible.length) {
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        setActive(visible[0].target.id);
      }
    },
    { rootMargin: '-10% 0px -72% 0px', threshold: 0 },
  );
  headings.forEach((h) => io.observe(h));

  signal.addEventListener(
    'abort',
    () => {
      io.disconnect();
      nav.remove();
      trigger?.remove();
      pop?.remove();
    },
    { once: true },
  );
}

// 图片点击放大轻灯箱
function initLightbox(signal: AbortSignal) {
  document.querySelectorAll('.lightbox').forEach((n) => n.remove());
  const imgs = [...document.querySelectorAll<HTMLImageElement>('.prose img')];
  if (!imgs.length) return;

  const overlay = document.createElement('div');
  overlay.className = 'lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '图片预览');
  const stage = document.createElement('figure');
  const big = document.createElement('img');
  const cap = document.createElement('figcaption');
  stage.append(big, cap);
  overlay.appendChild(stage);
  document.body.appendChild(overlay);

  const close = () => {
    overlay.classList.remove('open');
    document.documentElement.classList.remove('lightbox-open');
  };

  overlay.addEventListener('click', close, { signal });
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && overlay.classList.contains('open')) close();
    },
    { signal },
  );

  imgs.forEach((img) => {
    if (img.closest('a')) return;
    img.classList.add('zoomable');
    img.addEventListener(
      'click',
      () => {
        big.src = img.currentSrc || img.src;
        big.alt = img.alt;
        const figCap = img.closest('figure')?.querySelector('figcaption')?.textContent?.trim() || img.alt || '';
        cap.textContent = figCap;
        cap.hidden = !figCap;
        document.documentElement.classList.add('lightbox-open');
        requestAnimationFrame(() => overlay.classList.add('open'));
      },
      { signal },
    );
  });

  signal.addEventListener(
    'abort',
    () => {
      document.documentElement.classList.remove('lightbox-open');
      overlay.remove();
    },
    { once: true },
  );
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
    { name: 'PBKDF2', salt: b64ToBytes(payload.salt), iterations: payload.iter, hash: 'SHA-256' },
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

function initLock(signal: AbortSignal) {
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
      proseEl.classList.add('prose-unlock');
      if (endEl) endEl.hidden = false;
      lockBox.remove();
      activateInlineScripts(proseEl);
      enhanceAll(signal);
      return true;
    } catch {
      if (!silent && errEl) {
        errEl.textContent = '口令不对';
        lockBox.classList.remove('shake');
        void lockBox.offsetWidth;
        lockBox.classList.add('shake');
      }
      return false;
    }
  };

  const cached = sessionStorage.getItem(storageKey);
  if (cached) tryUnlock(cached, true);

  form.addEventListener(
    'submit',
    async (e) => {
      e.preventDefault();
      if (errEl) errEl.textContent = '';
      const pass = input.value.trim();
      if (!pass) return;
      await tryUnlock(pass, false);
    },
    { signal },
  );
}

function enhanceAll(signal: AbortSignal) {
  enhanceCode();
  wrapTables();
  sidenotes();
  buildToc(signal);
  initLightbox(signal);
}

function bootProse() {
  proseAC?.abort();
  proseAC = new AbortController();
  const { signal } = proseAC;

  if (!document.querySelector('.prose')) return;

  initLock(signal);
  enhanceAll(signal);
  document.fonts?.ready.then(() => {
    if (!signal.aborted) sidenotes();
  });

  let resizeTimer: number | undefined;
  window.addEventListener(
    'resize',
    () => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!signal.aborted) sidenotes();
      }, 120);
    },
    { signal },
  );
}

document.addEventListener('astro:page-load', bootProse);
document.addEventListener('astro:before-swap', () => {
  proseAC?.abort();
  proseAC = null;
});
