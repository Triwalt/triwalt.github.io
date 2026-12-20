// 全局轻量交互与自然动效：昼夜切换、滚动进度与回顶环、视口渐入（兼容 Astro View Transitions）

const RING_C = 2 * Math.PI * 16; // ≈ 100.53
let pageAC: AbortController | null = null;

function initTheme(signal: AbortSignal) {
  const btn = document.querySelector<HTMLButtonElement>('.theme-toggle');
  if (!btn) return;
  const sync = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    const toDark = btn.querySelector<HTMLElement>('.to-dark');
    const toLight = btn.querySelector<HTMLElement>('.to-light');
    if (toDark) toDark.hidden = dark;
    if (toLight) toLight.hidden = !dark;
    btn.title = dark ? '回到白天' : '入夜';
  };
  sync();
  btn.addEventListener(
    'click',
    () => {
      const dark = document.documentElement.dataset.theme !== 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      localStorage.setItem('theme', dark ? 'dark' : 'light');
      btn.classList.remove('spinning');
      void btn.offsetWidth;
      btn.classList.add('spinning');
      sync();
    },
    { signal },
  );
}

function initScrollWidgets(signal: AbortSignal) {
  const backTop = document.getElementById('back-top') as HTMLButtonElement | null;
  const ringFill = backTop?.querySelector<SVGCircleElement>('.ring-fill');
  const readBar = document.getElementById('read-progress') as HTMLElement | null;

  if (ringFill) {
    ringFill.style.strokeDasharray = `${RING_C}`;
    ringFill.style.strokeDashoffset = `${RING_C}`;
  }

  let raf = 0;
  const update = () => {
    raf = 0;
    const y = window.scrollY || document.documentElement.scrollTop;
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;

    if (readBar) {
      readBar.style.transform = `scaleX(${p})`;
      readBar.classList.toggle('active', y > 24 && max > 120);
    }
    if (backTop) {
      backTop.classList.toggle('visible', y > 260);
      if (ringFill) {
        ringFill.style.strokeDashoffset = `${RING_C * (1 - p)}`;
      }
    }
  };

  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  update();
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', onScroll, { passive: true, signal });

  const scrollToTop = (e: Event) => {
    e.preventDefault();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  };

  backTop?.addEventListener('click', scrollToTop, { signal });
  document.querySelectorAll<HTMLElement>('[data-scroll-top]').forEach((el) => {
    el.addEventListener('click', scrollToTop, { signal });
  });
}

function initReveal(signal: AbortSignal) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const targets = [...document.querySelectorAll<HTMLElement>('.prose figure, .prose .widget, .prose .code-block, .now-entry')];
  if (!targets.length || reduce || !('IntersectionObserver' in window)) return;

  const vh = window.innerHeight;
  const pending: HTMLElement[] = [];
  for (const el of targets) {
    const r = el.getBoundingClientRect();
    if (r.top > vh * 0.96) {
      el.classList.add('reveal-item');
      pending.push(el);
    }
  }
  if (!pending.length) return;

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.04 },
  );
  pending.forEach((el) => io.observe(el));
  signal.addEventListener('abort', () => io.disconnect(), { once: true });
}

function boot() {
  pageAC?.abort();
  pageAC = new AbortController();
  const { signal } = pageAC;
  initTheme(signal);
  initScrollWidgets(signal);
  // 留一帧让 prose.ts 包装完 code-block 后再绑定视口渐入
  requestAnimationFrame(() => {
    if (!signal.aborted) initReveal(signal);
  });
}

document.addEventListener('astro:page-load', boot);
document.addEventListener('astro:before-swap', () => {
  pageAC?.abort();
  pageAC = null;
});
