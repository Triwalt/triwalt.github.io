import {
  countStats,
  formatDateCN,
  formatDateShort,
  parseFrontmatter,
  renderMarkdown,
  serializeAbout,
  serializeNow,
  serializePost,
  slugify,
  todayBeijing,
  type Visibility,
} from './studio-markdown';
import {
  arrayBufferToBase64,
  commitChanges,
  getLatestDeployRun,
  listRepoMarkdownFiles,
  readFileContent,
  triggerSiteBuild,
  verifyConnection,
  type CommitFileChange,
  type RemoteFileEntry,
  type RepoConfig,
} from './studio-github';

type DocKind = 'post' | 'now' | 'about' | 'site';
type ViewMode = 'edit' | 'split' | 'preview';

interface PendingMedia {
  publicUrl: string;
  repoPath: string;
  blobUrl: string;
  base64: string;
  name: string;
  kind: 'image' | 'video';
}

interface RemoteDocItem {
  kind: DocKind;
  path: string;
  name: string;
  title: string;
  date: string;
  visibility: Visibility;
  hasPasscode: boolean;
}

const STORAGE_CFG = 'triwalt_studio_cfg_v2';
const STORAGE_DRAFT = 'triwalt_studio_draft_v2';

const DEFAULT_CFG: RepoConfig = {
  owner: 'Triwalt',
  repo: 'blog-content',
  siteRepo: 'triwalt.github.io',
  branch: 'main',
  token: '',
};

let cfg: RepoConfig = loadConfig();
let connected = false;
let isSplitRepo = true;
let currentKind: DocKind = 'post';
let currentVis: Visibility = 'public';
let remotePath: string | null = null;
let remoteLayout: string | undefined;
let remoteSiteExtra: Record<string, unknown> = {};
let dirty = false;
let slugTouched = false;
let publishing = false;
let deployPollTimer: number | null = null;

const pendingMedia = new Map<string, PendingMedia>();
let remoteDocs: RemoteDocItem[] = [];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const shell = $<HTMLDivElement>('studio-shell');
const btnDrawer = $<HTMLButtonElement>('btn-drawer');
const btnDrawerClose = $<HTMLButtonElement>('btn-drawer-close');
const btnRefreshList = $<HTMLButtonElement>('btn-refresh-list');
const drawer = $<HTMLElement>('studio-drawer');
const drawerBackdrop = $<HTMLDivElement>('drawer-backdrop');
const drawerList = $<HTMLDivElement>('drawer-list');
const drawerSearch = $<HTMLInputElement>('drawer-search');
const btnNewPost = $<HTMLButtonElement>('btn-new-post');
const btnNewNow = $<HTMLButtonElement>('btn-new-now');

const btnFocus = $<HTMLButtonElement>('btn-focus');
const btnFocusExit = $<HTMLButtonElement>('btn-focus-exit');
const btnSettings = $<HTMLButtonElement>('btn-settings');
const connDot = $<HTMLSpanElement>('conn-dot');
const connLabel = $<HTMLSpanElement>('conn-label');
const btnTheme = $<HTMLButtonElement>('btn-theme');
const btnPublish = $<HTMLButtonElement>('btn-publish');

const editorPane = $<HTMLElement>('editor-pane');
const editorScroll = $<HTMLDivElement>('editor-scroll');
const previewPane = $<HTMLElement>('preview-pane');
const previewRoot = $<HTMLDivElement>('preview-root');
const dropOverlay = $<HTMLDivElement>('drop-overlay');

const editingBadge = $<HTMLSpanElement>('editing-badge');
const saveHint = $<HTMLSpanElement>('save-hint');
const inputTitle = $<HTMLInputElement>('input-title');
const inputDek = $<HTMLInputElement>('input-dek');
const inputDate = $<HTMLInputElement>('input-date');
const inputSlug = $<HTMLInputElement>('input-slug');
const inputTags = $<HTMLInputElement>('input-tags');
const inputSignoff = $<HTMLInputElement>('input-signoff');
const inputPasscode = $<HTMLInputElement>('input-passcode');
const bodyMirror = $<HTMLDivElement>('body-mirror');
const bodyGrow = $<HTMLDivElement>('body-grow');
const editorToolbar = $<HTMLDivElement>('editor-toolbar');
const metaGrid = $<HTMLDivElement>('meta-grid');
const inputBody = $<HTMLTextAreaElement>('input-body');
const fieldDate = $<HTMLDivElement>('field-date');
const fieldSlug = $<HTMLDivElement>('field-slug');
const fieldTags = $<HTMLDivElement>('field-tags');
const fieldSignoff = $<HTMLDivElement>('field-signoff');
const permWrap = $<HTMLDivElement>('perm-wrap');
const passcodeWrap = $<HTMLDivElement>('passcode-wrap');
const metaExtras = $<HTMLDivElement>('meta-extras');
const btnDelete = $<HTMLButtonElement>('btn-delete');
const statText = $<HTMLSpanElement>('stat-text');
const btnExport = $<HTMLButtonElement>('btn-export');
const mediaTray = $<HTMLDivElement>('media-tray');
const imagePicker = $<HTMLInputElement>('file-image-picker');
const videoPicker = $<HTMLInputElement>('file-video-picker');

const modalSettings = $<HTMLDivElement>('modal-settings');
const cfgToken = $<HTMLInputElement>('cfg-token');
const cfgOwner = $<HTMLInputElement>('cfg-owner');
const cfgRepo = $<HTMLInputElement>('cfg-repo');
const cfgBranch = $<HTMLInputElement>('cfg-branch');
const settingsFeedback = $<HTMLDivElement>('settings-feedback');
const btnSettingsSave = $<HTMLButtonElement>('btn-settings-save');
const btnSettingsCancel = $<HTMLButtonElement>('btn-settings-cancel');
const btnClearToken = $<HTMLButtonElement>('btn-clear-token');

const modalVideo = $<HTMLDivElement>('modal-video');
const vidSource = $<HTMLInputElement>('vid-source');
const vidCaption = $<HTMLInputElement>('vid-caption');
const btnPickLocalVideo = $<HTMLButtonElement>('btn-pick-local-video');
const btnVideoCancel = $<HTMLButtonElement>('btn-video-cancel');
const btnVideoInsert = $<HTMLButtonElement>('btn-video-insert');

const toastEl = $<HTMLDivElement>('studio-toast');
let toastTimer: number | null = null;

function showToast(html: string, duration = 3600) {
  toastEl.innerHTML = html;
  toastEl.classList.add('show');
  if (toastTimer) window.clearTimeout(toastTimer);
  if (duration > 0) {
    toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), duration);
  }
}

function loadConfig(): RepoConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CFG);
    if (raw) return { ...DEFAULT_CFG, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_CFG };
}

function saveConfig(next: RepoConfig) {
  cfg = next;
  localStorage.setItem(STORAGE_CFG, JSON.stringify(cfg));
}

function syncThemeBtn() {
  const dark = document.documentElement.dataset.theme === 'dark';
  btnTheme.querySelector<HTMLElement>('.to-dark')!.hidden = dark;
  btnTheme.querySelector<HTMLElement>('.to-light')!.hidden = !dark;
  btnTheme.title = dark ? '回到白天' : '入夜';
}
syncThemeBtn();
btnTheme.addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  localStorage.setItem('theme', dark ? 'dark' : 'light');
  syncThemeBtn();
});

function setView(mode: ViewMode) {
  shell.dataset.view = mode;
  document.querySelectorAll<HTMLButtonElement>('[data-set-view]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.setView === mode));
  });
  if (mode !== 'edit') renderPreview();
}

document.querySelectorAll<HTMLButtonElement>('[data-set-view]').forEach((btn) => {
  btn.addEventListener('click', () => setView(btn.dataset.setView as ViewMode));
});

function setFocus(on: boolean) {
  shell.dataset.focus = String(on);
  if (on && window.innerWidth <= 920) setView('edit');
}
btnFocus.addEventListener('click', () => setFocus(shell.dataset.focus !== 'true'));
btnFocusExit.addEventListener('click', () => setFocus(false));

function setVisibility(vis: Visibility) {
  currentVis = vis;
  document.querySelectorAll<HTMLButtonElement>('[data-vis]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.vis === vis));
  });
  passcodeWrap.hidden = vis === 'private';
  updatePublishLabel();
}

document.querySelectorAll<HTMLButtonElement>('[data-vis]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setVisibility(btn.dataset.vis as Visibility);
    markDirty();
  });
});

function syncBodyMirror() {
  // 镜像 div 同步正文撑高，不修改 textarea.style.height，彻底杜绝长文本编辑跳滚
  const val = inputBody.value;
  bodyMirror.textContent = val.endsWith('\n') ? `${val} ` : `${val}\n `;
}

function applyKindUI(kind: DocKind) {
  currentKind = kind;
  document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.kind === kind));
  });

  const isPost = kind === 'post';
  const isNow = kind === 'now';
  const isAbout = kind === 'about';
  const isSite = kind === 'site';

  inputTitle.hidden = isNow;
  inputDek.hidden = isNow;
  metaGrid.hidden = isSite || isAbout;
  fieldDate.hidden = isAbout || isSite;
  fieldSlug.hidden = !isPost;
  fieldTags.hidden = !isPost;
  fieldSignoff.hidden = !isPost;
  permWrap.hidden = !isPost;
  metaExtras.hidden = isAbout || isSite;
  editorToolbar.hidden = isSite;
  bodyGrow.hidden = isSite;
  btnDelete.hidden = !remotePath || isAbout || isSite;

  inputTitle.placeholder = isSite ? '站名（如 Hemios）' : '标题';
  inputDek.placeholder = isSite ? '主页标题下面那句话……' : '导语';
  inputBody.placeholder = isNow ? '近况……' : isAbout ? '关于……' : '正文……';

  if (isAbout && !inputTitle.value) inputTitle.value = '关于';
  if (isSite && !inputTitle.value) inputTitle.value = 'Hemios';
  if (!inputDate.value) inputDate.value = todayBeijing();

  setVisibility(currentVis);
  syncBodyMirror();
  updatePublishLabel();
  updateBadges();
  renderPreview();
}

function updatePublishLabel() {
  if (publishing) {
    btnPublish.textContent = '提交中…';
    btnPublish.disabled = true;
    return;
  }
  btnPublish.disabled = false;
  if (currentKind === 'post' && currentVis === 'private') {
    btnPublish.textContent = '保存私有';
  } else if (remotePath) {
    btnPublish.textContent = '更新';
  } else {
    btnPublish.textContent = '发布';
  }
}

function updateBadges() {
  if (remotePath) {
    editingBadge.hidden = false;
    editingBadge.textContent = remotePath.replace(/^(src\/(content\/posts|content\/now|pages)|posts|now)\//, '');
  } else {
    editingBadge.hidden = true;
  }
  btnDelete.hidden = !remotePath || currentKind === 'about';
  updateConnUI();
}

function updateConnUI() {
  connDot.classList.remove('ok', 'dirty');
  if (connected) {
    connDot.classList.add(dirty ? 'dirty' : 'ok');
    connLabel.textContent = cfg.repo;
  } else {
    connLabel.textContent = '连接';
  }
}

let draftSaveTimer: number | null = null;
function scheduleLocalDraftSave() {
  if (draftSaveTimer) window.clearTimeout(draftSaveTimer);
  draftSaveTimer = window.setTimeout(saveLocalDraftNow, 450);
}

function saveLocalDraftNow() {
  const payload = {
    kind: currentKind,
    remotePath,
    remoteLayout,
    slugTouched,
    title: inputTitle.value,
    dek: inputDek.value,
    date: inputDate.value,
    slug: inputSlug.value,
    tags: inputTags.value,
    signoff: inputSignoff.value,
    visibility: currentVis,
    passcode: inputPasscode.value,
    body: inputBody.value,
    savedAt: Date.now(),
  };
  try {
    localStorage.setItem(STORAGE_DRAFT, JSON.stringify(payload));
    const t = new Date();
    saveHint.textContent = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  } catch {}
}

function restoreLocalDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_DRAFT);
    if (!raw) {
      inputDate.value = todayBeijing();
      applyKindUI('post');
      return;
    }
    const d = JSON.parse(raw);
    remotePath = d.remotePath ?? null;
    remoteLayout = d.remoteLayout;
    slugTouched = Boolean(d.slugTouched);
    inputTitle.value = d.title ?? '';
    inputDek.value = d.dek ?? '';
    inputDate.value = d.date || todayBeijing();
    inputSlug.value = d.slug ?? '';
    inputTags.value = d.tags ?? '';
    inputSignoff.value = d.signoff ?? '';
    currentVis = (d.visibility as Visibility) || 'public';
    inputPasscode.value = d.passcode ?? '';
    inputBody.value = d.body ?? '';
    applyKindUI((d.kind as DocKind) || 'post');
    saveHint.textContent = '';
  } catch {
    inputDate.value = todayBeijing();
    applyKindUI('post');
  }
}

let previewTimer: number | null = null;
function schedulePreview() {
  const stats = countStats(inputBody.value);
  statText.textContent = `${stats.chars} 字`;
  if (shell.dataset.view === 'edit') return;
  if (previewTimer) window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(renderPreview, 160);
}

function parseTagsInput(raw: string): string[] {
  return raw
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildMediaPreviewMap(): Map<string, string> {
  const m = new Map<string, string>();
  pendingMedia.forEach((item, url) => m.set(url, item.blobUrl));
  return m;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPreview() {
  const body = inputBody.value;
  const stats = countStats(body);
  statText.textContent = `${stats.chars} 字`;
  if (shell.dataset.view === 'edit') return;

  const prevScrollTop = previewPane.scrollTop;
  const mediaMap = buildMediaPreviewMap();
  const bodyHtml = body.trim() ? renderMarkdown(body, mediaMap) : '';

  if (currentKind === 'now') {
    const dateVal = inputDate.value || todayBeijing();
    if (!bodyHtml) {
      previewRoot.innerHTML = '';
      return;
    }
    previewRoot.innerHTML = `
      <section>
        <h2 class="label">近况<span class="note">${escapeHtml(formatDateShort(dateVal))}</span></h2>
        <div class="now-card">${bodyHtml}</div>
      </section>
    `;
    previewPane.scrollTop = prevScrollTop;
    return;
  }

  if (currentKind === 'site') {
    const title = inputTitle.value.trim() || 'Hemios';
    const tagline = inputDek.value.trim();
    previewRoot.innerHTML = `
      <section class="masthead">
        <h1>${escapeHtml(title)}</h1>
        ${tagline ? `<p class="tagline">${escapeHtml(tagline)}</p>` : ''}
      </section>
    `;
    previewPane.scrollTop = prevScrollTop;
    return;
  }

  const title = inputTitle.value.trim();
  const dek = inputDek.value.trim();
  if (!title && !bodyHtml) {
    previewRoot.innerHTML = '';
    return;
  }

  if (currentKind === 'about') {
    previewRoot.innerHTML = `
      <article>
        <header class="post-header">
          <h1>${escapeHtml(title || '关于')}</h1>
          ${dek ? `<p class="dek">${escapeHtml(dek)}</p>` : ''}
        </header>
        <div class="prose">${bodyHtml}</div>
      </article>
    `;
    previewPane.scrollTop = prevScrollTop;
    return;
  }

  const dateVal = inputDate.value || todayBeijing();
  const tags = parseTagsInput(inputTags.value);
  const signoff = inputSignoff.value.trim();
  const permNote =
    currentVis === 'private'
      ? '<span>私有</span>'
      : currentVis === 'unlisted'
        ? '<span>仅链接</span>'
        : '';
  const lockNote = currentVis !== 'private' && inputPasscode.value.trim() ? '<span>口令保护</span>' : '';

  previewRoot.innerHTML = `
    <article>
      <header class="post-header">
        <h1>${escapeHtml(title || '无题')}</h1>
        ${dek ? `<p class="dek">${escapeHtml(dek)}</p>` : ''}
        <div class="meta">
          <span><time>${escapeHtml(formatDateCN(dateVal))}</time></span>
          ${tags.length ? `<span>${escapeHtml(tags.join('、'))}</span>` : ''}
          ${permNote}
          ${lockNote}
        </div>
      </header>
      <div class="prose">${bodyHtml}</div>
      <footer class="post-end">
        <span class="end-rule" aria-hidden="true"></span>
        ${signoff ? `<p class="signoff">${escapeHtml(signoff)}</p>` : ''}
      </footer>
    </article>
  `;
  previewPane.scrollTop = prevScrollTop;
}

function markDirty() {
  dirty = true;
  syncBodyMirror();
  updateConnUI();
  scheduleLocalDraftSave();
  schedulePreview();
}

inputTitle.addEventListener('input', () => {
  if (currentKind === 'post' && !remotePath && !slugTouched) {
    inputSlug.value = inputTitle.value.trim() ? slugify(inputTitle.value, inputDate.value || todayBeijing()) : '';
  }
  markDirty();
});
inputSlug.addEventListener('input', () => {
  slugTouched = inputSlug.value.trim().length > 0;
  markDirty();
});
[inputDek, inputDate, inputTags, inputSignoff, inputPasscode, inputBody].forEach((el) => {
  el.addEventListener('input', markDirty);
});

// 仅在用户主动滚动写作区时轻同步右侧预览，打字引发的微小排版变化绝不拉动滚动条
let userScrollingEditor = false;
let userScrollTimer: number | null = null;
let syncRaf: number | null = null;

const markUserScroll = () => {
  userScrollingEditor = true;
  if (userScrollTimer) window.clearTimeout(userScrollTimer);
  userScrollTimer = window.setTimeout(() => {
    userScrollingEditor = false;
  }, 240);
};
editorScroll.addEventListener('wheel', markUserScroll, { passive: true });
editorScroll.addEventListener('touchmove', markUserScroll, { passive: true });
editorScroll.addEventListener('pointerdown', markUserScroll, { passive: true });

editorScroll.addEventListener(
  'scroll',
  () => {
    if (!userScrollingEditor || shell.dataset.view !== 'split') return;
    if (syncRaf) cancelAnimationFrame(syncRaf);
    syncRaf = requestAnimationFrame(() => {
      const maxE = editorScroll.scrollHeight - editorScroll.clientHeight;
      const maxP = previewPane.scrollHeight - previewPane.clientHeight;
      if (maxE <= 0 || maxP <= 0) return;
      previewPane.scrollTop = (editorScroll.scrollTop / maxE) * maxP;
    });
  },
  { passive: true },
);

function mutateBodyPreservingScroll(fn: (ta: HTMLTextAreaElement) => void) {
  const savedScroll = editorScroll.scrollTop;
  fn(inputBody);
  syncBodyMirror();
  inputBody.focus({ preventScroll: true });
  editorScroll.scrollTop = savedScroll;
  requestAnimationFrame(() => {
    editorScroll.scrollTop = savedScroll;
  });
  markDirty();
}

function insertAtCursor(before: string, after = '', placeholder = '') {
  mutateBodyPreservingScroll((ta) => {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = ta.value.slice(start, end) || placeholder;
    ta.value = ta.value.slice(0, start) + before + selected + after + ta.value.slice(end);
    const selStart = start + before.length;
    ta.setSelectionRange(selStart, selStart + selected.length);
  });
}

function insertBlock(snippet: string) {
  mutateBodyPreservingScroll((ta) => {
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const beforeChar = start > 0 ? ta.value[start - 1] : '\n';
    const prefix = start === 0 ? '' : beforeChar === '\n' ? '\n' : '\n\n';
    const insert = prefix + snippet + '\n\n';
    ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
    const pos = start + insert.length;
    ta.setSelectionRange(pos, pos);
  });
}

document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    switch (btn.dataset.action) {
      case 'image':
        imagePicker.click();
        break;
      case 'video':
        openVideoModal();
        break;
      case 'code':
        insertAtCursor('\n```python\n', '\n```\n', '# code');
        break;
      case 'math': {
        const sel = inputBody.value.slice(inputBody.selectionStart, inputBody.selectionEnd);
        if (sel && !sel.includes('\n')) insertAtCursor('$', '$', sel);
        else insertAtCursor('\n$$\n', '\n$$\n', 'E = mc^2');
        break;
      }
      case 'theorem':
        insertBlock('<div class="theorem" data-title="定理">\n\n在此书写命题或推导，支持 $LaTeX$ 公式。\n\n</div>');
        break;
      case 'quote':
        insertAtCursor('\n> ', '\n', '引文');
        break;
      case 'em':
        insertAtCursor('*', '*', '着重');
        break;
      case 'footnote': {
        mutateBodyPreservingScroll((ta) => {
          const matches = [...ta.value.matchAll(/\[\^(\d+)\]/g)].map((m) => Number(m[1]));
          const nextNum = matches.length ? Math.max(...matches) + 1 : 1;
          const pos = ta.selectionEnd;
          const val = ta.value;
          const inserted = val.slice(0, pos) + `[^${nextNum}]` + val.slice(pos);
          const suffix = inserted.endsWith('\n') ? '' : '\n';
          ta.value = `${inserted}${suffix}\n[^${nextNum}]: 注脚内容\n`;
          ta.setSelectionRange(pos + `[^${nextNum}]`.length, pos + `[^${nextNum}]`.length);
        });
        break;
      }
      case 'hr':
        insertBlock('---');
        break;
      case 'details':
        insertBlock('<details>\n<summary>展开</summary>\n\n内容\n\n</details>');
        break;
    }
  });
});

inputBody.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    mutateBodyPreservingScroll((ta) => {
      const s = ta.selectionStart;
      const end = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(end);
      ta.setSelectionRange(s + 2, s + 2);
    });
  }
});

function renderMediaTray() {
  if (pendingMedia.size === 0) {
    mediaTray.hidden = true;
    mediaTray.innerHTML = '';
    return;
  }
  mediaTray.hidden = false;
  mediaTray.innerHTML = '';
  pendingMedia.forEach((item, url) => {
    const chip = document.createElement('span');
    chip.className = 'media-chip';
    chip.innerHTML = `<span>${item.kind === 'video' ? '▶' : '▣'} ${escapeHtml(item.name)}</span>`;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.textContent = '×';
    rm.addEventListener('click', () => {
      URL.revokeObjectURL(item.blobUrl);
      pendingMedia.delete(url);
      renderMediaTray();
      renderPreview();
    });
    chip.appendChild(rm);
    mediaTray.appendChild(chip);
  });
}

async function addLocalMediaFile(file: File, caption = '') {
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  if (!isImage && !isVideo) {
    showToast('仅支持图片或 MP4 / WebM 视频');
    return;
  }
  if (file.size > 30 * 1024 * 1024) {
    showToast('文件超过 30 MB，建议压缩或改用外链', 4500);
    return;
  }

  const ym = (inputDate.value || todayBeijing()).slice(0, 7);
  const rawExt = file.name.split('.').pop()?.toLowerCase() || (isVideo ? 'mp4' : 'png');
  const ext = rawExt.replace(/[^a-z0-9]/g, '') || (isVideo ? 'mp4' : 'png');
  const stem =
    file.name
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || (isVideo ? 'video' : 'image');
  const stamp = Date.now().toString(36).slice(-5);
  const fileName = `${stem}-${stamp}.${ext}`;
  const publicUrl = `/media/${ym}/${fileName}`;
  const repoPath = isSplitRepo ? `media/${ym}/${fileName}` : `public/media/${ym}/${fileName}`;

  const buf = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buf);
  const blobUrl = URL.createObjectURL(file);

  pendingMedia.set(publicUrl, {
    publicUrl,
    repoPath,
    blobUrl,
    base64,
    name: fileName,
    kind: isVideo ? 'video' : 'image',
  });
  renderMediaTray();

  if (isImage) {
    const cap = caption.trim() || '图片说明';
    insertBlock(`![${cap}](${publicUrl} "${cap}")`);
  } else {
    const cap = caption.trim();
    const fc = cap ? `\n  <figcaption>${escapeHtml(cap)}</figcaption>` : '';
    insertBlock(`<figure>\n  <video src="${publicUrl}" controls preload="metadata" playsinline></video>${fc}\n</figure>`);
  }
  showToast(`已插入 ${fileName}`);
}

imagePicker.addEventListener('change', async () => {
  for (const f of [...(imagePicker.files ?? [])]) await addLocalMediaFile(f);
  imagePicker.value = '';
});

videoPicker.addEventListener('change', async () => {
  const file = videoPicker.files?.[0];
  if (file) {
    const cap = vidCaption.value.trim();
    closeVideoModal();
    await addLocalMediaFile(file, cap);
  }
  videoPicker.value = '';
});

inputBody.addEventListener('paste', async (e) => {
  const mediaFiles: File[] = [];
  for (const item of [...(e.clipboardData?.items ?? [])]) {
    if (item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/'))) {
      const f = item.getAsFile();
      if (f) mediaFiles.push(f);
    }
  }
  if (mediaFiles.length > 0) {
    e.preventDefault();
    for (const f of mediaFiles) await addLocalMediaFile(f);
  }
});

let dragDepth = 0;
editorPane.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
editorPane.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
});
editorPane.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
editorPane.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  for (const f of [...(e.dataTransfer?.files ?? [])]) {
    if (f.type.startsWith('image/') || f.type.startsWith('video/')) await addLocalMediaFile(f);
  }
});

function openVideoModal() {
  vidSource.value = '';
  vidCaption.value = '';
  modalVideo.hidden = false;
  vidSource.focus();
}
function closeVideoModal() {
  modalVideo.hidden = true;
}
btnVideoCancel.addEventListener('click', closeVideoModal);
btnPickLocalVideo.addEventListener('click', () => videoPicker.click());
modalVideo.addEventListener('click', (e) => {
  if (e.target === modalVideo) closeVideoModal();
});
btnVideoInsert.addEventListener('click', () => {
  const raw = vidSource.value.trim();
  const cap = vidCaption.value.trim();
  if (!raw) return;
  const fc = cap ? `\n  <figcaption>${escapeHtml(cap)}</figcaption>` : '';
  const bv = raw.match(/BV[0-9A-Za-z]+/);
  if (bv) {
    insertBlock(
      `<figure>\n  <div class="video-frame">\n    <iframe src="https://player.bilibili.com/player.html?bvid=${bv[0]}&autoplay=0&high_quality=1" title="${escapeHtml(cap || 'Bilibili 视频')}" loading="lazy" allowfullscreen sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"></iframe>\n  </div>${fc}\n</figure>`,
    );
    closeVideoModal();
    return;
  }
  const yt =
    raw.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/) ||
    (/^[A-Za-z0-9_-]{11}$/.test(raw) ? [raw, raw] : null);
  if (yt) {
    insertBlock(
      `<figure>\n  <div class="video-frame">\n    <iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}" title="${escapeHtml(cap || 'YouTube 视频')}" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe>\n  </div>${fc}\n</figure>`,
    );
    closeVideoModal();
    return;
  }
  if (/^https?:\/\/|^\//.test(raw)) {
    insertBlock(`<figure>\n  <video src="${escapeHtml(raw)}" controls preload="metadata" playsinline></video>${fc}\n</figure>`);
    closeVideoModal();
    return;
  }
  showToast('未能识别该链接');
});

function confirmDiscardIfDirty(): boolean {
  if (!dirty) return true;
  return window.confirm('当前文稿有尚未提交的改动，确定切换？');
}

function resetEditor(kind: DocKind) {
  remotePath = null;
  remoteLayout = undefined;
  slugTouched = false;
  dirty = false;
  currentVis = 'public';
  inputTitle.value = kind === 'about' ? '关于' : '';
  inputDek.value = '';
  inputDate.value = todayBeijing();
  inputSlug.value = '';
  inputTags.value = '';
  inputSignoff.value = '';
  inputPasscode.value = '';
  inputBody.value = '';
  pendingMedia.forEach((m) => URL.revokeObjectURL(m.blobUrl));
  pendingMedia.clear();
  renderMediaTray();
  applyKindUI(kind);
  saveLocalDraftNow();
}

document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const nextKind = btn.dataset.kind as DocKind;
    if (nextKind === currentKind) return;
    if (nextKind === 'about' && connected) {
      if (!confirmDiscardIfDirty()) return;
      const aboutPath = isSplitRepo ? 'about.md' : 'src/pages/about.md';
      await openRemoteDoc('about', aboutPath);
      return;
    }
    if (nextKind === 'site') {
      if (!confirmDiscardIfDirty()) return;
      if (connected && isSplitRepo) {
        await openRemoteSiteConfig();
      } else {
        resetEditor('site');
      }
      return;
    }
    if (remotePath) {
      if (!confirmDiscardIfDirty()) return;
      resetEditor(nextKind);
    } else {
      applyKindUI(nextKind);
      saveLocalDraftNow();
    }
  });
});

btnNewPost.addEventListener('click', () => {
  if (!confirmDiscardIfDirty()) return;
  resetEditor('post');
  closeDrawer();
  inputTitle.focus();
});

btnNewNow.addEventListener('click', () => {
  if (!confirmDiscardIfDirty()) return;
  resetEditor('now');
  closeDrawer();
  inputBody.focus();
});

function openDrawer() {
  drawer.classList.add('open');
  drawerBackdrop.classList.add('open');
  if (connected && remoteDocs.length === 0) refreshRemoteList();
}
function closeDrawer() {
  drawer.classList.remove('open');
  drawerBackdrop.classList.remove('open');
}
btnDrawer.addEventListener('click', openDrawer);
btnDrawerClose.addEventListener('click', closeDrawer);
drawerBackdrop.addEventListener('click', closeDrawer);
btnRefreshList.addEventListener('click', () => refreshRemoteList(true));
drawerSearch.addEventListener('input', renderDrawerList);

async function refreshRemoteList(manual = false) {
  if (!cfg.token) {
    drawerList.innerHTML = `<p class="drawer-empty">未连接 GitHub</p>`;
    return;
  }
  drawerList.innerHTML = `<p class="drawer-empty">同步中……</p>`;
  try {
    const { posts, nows, aboutPath, sitePath, isSplitRepo: split } = await listRepoMarkdownFiles(cfg);
    isSplitRepo = split;
    const loadedPosts = await Promise.all(
      posts.map(async (f: RemoteFileEntry): Promise<RemoteDocItem> => {
        try {
          const { content } = await readFileContent(cfg, f.path);
          const { meta } = parseFrontmatter(content);
          return {
            kind: 'post',
            path: f.path,
            name: f.name,
            title: meta.title || f.name,
            date: meta.date || '',
            visibility: meta.visibility,
            hasPasscode: Boolean(meta.passcode),
          };
        } catch {
          return {
            kind: 'post',
            path: f.path,
            name: f.name,
            title: f.name,
            date: '',
            visibility: 'public',
            hasPasscode: false,
          };
        }
      }),
    );
    loadedPosts.sort((a, b) => b.date.localeCompare(a.date));

    const loadedNows: RemoteDocItem[] = nows.map((f) => ({
      kind: 'now',
      path: f.path,
      name: f.name,
      title: f.name.replace(/\.md$/i, ''),
      date: f.name.replace(/\.md$/i, ''),
      visibility: 'public',
      hasPasscode: false,
    }));

    remoteDocs = [...loadedPosts, ...loadedNows];
    if (sitePath) {
      remoteDocs.push({
        kind: 'site',
        path: sitePath,
        name: 'site.json',
        title: '主页抬头',
        date: '',
        visibility: 'public',
        hasPasscode: false,
      });
    }
    if (aboutPath) {
      remoteDocs.push({
        kind: 'about',
        path: aboutPath,
        name: 'about.md',
        title: '关于',
        date: '',
        visibility: 'public',
        hasPasscode: false,
      });
    }
    renderDrawerList();
    if (manual) showToast('已同步');
  } catch (err) {
    drawerList.innerHTML = `<p class="drawer-empty">读取失败：${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
  }
}

function renderDrawerList() {
  const q = drawerSearch.value.trim().toLowerCase();
  const filtered = remoteDocs.filter(
    (d) => !q || d.title.toLowerCase().includes(q) || d.name.toLowerCase().includes(q),
  );
  drawerList.innerHTML = '';

  const appendSection = (label: string, items: RemoteDocItem[]) => {
    if (items.length === 0) return;
    const h = document.createElement('div');
    h.className = 'drawer-section-title';
    h.innerHTML = `<span>${label}</span><span>${items.length}</span>`;
    drawerList.appendChild(h);

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'drawer-item' + (remotePath === item.path ? ' current' : '');
      const badges: string[] = [];
      if (item.visibility === 'private') badges.push('<span class="doc-badge">私有</span>');
      else if (item.visibility === 'unlisted') badges.push('<span class="doc-badge">仅链接</span>');
      if (item.hasPasscode && item.visibility !== 'private') badges.push('<span class="doc-badge">口令</span>');
      btn.innerHTML = `
        <span class="drawer-item-title">${escapeHtml(item.title)} ${badges.join('')}</span>
        <span class="drawer-item-sub"><span>${escapeHtml(item.name)}</span><span>${escapeHtml(item.date)}</span></span>
      `;
      btn.addEventListener('click', async () => {
        if (remotePath !== item.path && !confirmDiscardIfDirty()) return;
        await openRemoteDoc(item.kind, item.path);
        closeDrawer();
      });
      drawerList.appendChild(btn);
    }
  };

  appendSection('文章', filtered.filter((d) => d.kind === 'post'));
  appendSection('近况', filtered.filter((d) => d.kind === 'now'));
  appendSection('页面', filtered.filter((d) => d.kind === 'about' || d.kind === 'site'));

  if (drawerList.children.length === 0) {
    drawerList.innerHTML = `<p class="drawer-empty">无匹配文稿</p>`;
  }
}

async function openRemoteSiteConfig() {
  showToast('加载中…', 0);
  try {
    let parsed: Record<string, unknown> = {};
    try {
      const { content } = await readFileContent(cfg, 'site.json');
      parsed = JSON.parse(content);
    } catch {
      parsed = { title: 'Hemios', tagline: '嵌入式、无线通信，与一些长久的问题。' };
    }
    remotePath = 'site.json';
    remoteSiteExtra = parsed;
    dirty = false;
    inputTitle.value = String(parsed.title ?? 'Hemios');
    inputDek.value = String(parsed.tagline ?? '');
    inputBody.value = '';
    applyKindUI('site');
    saveLocalDraftNow();
    renderDrawerList();
    showToast('已打开主页设置');
  } catch (err) {
    showToast(`加载失败：${escapeHtml(err instanceof Error ? err.message : String(err))}`, 4500);
  }
}

async function openRemoteDoc(kind: DocKind, path: string) {
  if (kind === 'site') {
    await openRemoteSiteConfig();
    return;
  }
  showToast('加载中…', 0);
  try {
    const { content } = await readFileContent(cfg, path);
    const { meta, body } = parseFrontmatter(content);
    remotePath = path;
    remoteLayout = meta.layout;
    slugTouched = true;
    dirty = false;
    currentVis = meta.visibility;

    inputTitle.value = meta.title;
    inputDek.value = meta.description;
    inputDate.value = meta.date || todayBeijing();
    inputSlug.value =
      kind === 'post'
        ? path
            .replace(/^(src\/content\/)?posts\//, '')
            .replace(/\/index\.(md|mdx)$/i, '')
            .replace(/\.(md|mdx)$/i, '')
        : '';
    inputTags.value = meta.tags.join('、');
    inputSignoff.value = meta.signoff;
    inputPasscode.value = meta.passcode;
    inputBody.value = body;

    pendingMedia.forEach((m) => URL.revokeObjectURL(m.blobUrl));
    pendingMedia.clear();
    renderMediaTray();

    applyKindUI(kind);
    saveLocalDraftNow();
    renderDrawerList();
    showToast(`已打开「${escapeHtml(meta.title || path)}」`);
  } catch (err) {
    showToast(`加载失败：${escapeHtml(err instanceof Error ? err.message : String(err))}`, 4500);
  }
}

function openSettingsModal() {
  cfgToken.value = cfg.token;
  cfgOwner.value = cfg.owner;
  cfgRepo.value = cfg.repo;
  cfgBranch.value = cfg.branch;
  settingsFeedback.textContent = '';
  settingsFeedback.className = 'modal-feedback';
  modalSettings.hidden = false;
  cfgToken.focus();
}
function closeSettingsModal() {
  modalSettings.hidden = true;
}
btnSettings.addEventListener('click', openSettingsModal);
btnSettingsCancel.addEventListener('click', closeSettingsModal);
modalSettings.addEventListener('click', (e) => {
  if (e.target === modalSettings) closeSettingsModal();
});
btnClearToken.addEventListener('click', () => {
  saveConfig({ ...DEFAULT_CFG });
  connected = false;
  remoteDocs = [];
  cfgToken.value = '';
  updateConnUI();
  drawerList.innerHTML = `<p class="drawer-empty">未连接 GitHub</p>`;
  settingsFeedback.textContent = '已清除';
  settingsFeedback.className = 'modal-feedback';
});
btnSettingsSave.addEventListener('click', async () => {
  const next: RepoConfig = {
    owner: cfgOwner.value.trim() || DEFAULT_CFG.owner,
    repo: cfgRepo.value.trim() || DEFAULT_CFG.repo,
    siteRepo: DEFAULT_CFG.siteRepo,
    branch: cfgBranch.value.trim() || DEFAULT_CFG.branch,
    token: cfgToken.value.trim(),
  };
  if (!next.token) {
    settingsFeedback.textContent = '请输入 Token';
    settingsFeedback.className = 'modal-feedback err';
    return;
  }
  btnSettingsSave.disabled = true;
  settingsFeedback.textContent = '校验中…';
  settingsFeedback.className = 'modal-feedback';
  try {
    const info = await verifyConnection(next);
    if (!info.canPush) throw new Error('Token 缺少写权限（需 Contents: Read and write）');
    saveConfig(next);
    connected = true;
    updateConnUI();
    settingsFeedback.textContent = `已连接 ${info.fullName}`;
    settingsFeedback.className = 'modal-feedback ok';
    refreshRemoteList();
    window.setTimeout(closeSettingsModal, 600);
  } catch (err) {
    settingsFeedback.textContent = err instanceof Error ? err.message : String(err);
    settingsFeedback.className = 'modal-feedback err';
  } finally {
    btnSettingsSave.disabled = false;
  }
});

function buildOutput(): {
  targetPath: string;
  markdown: string;
  commitMessage: string;
  liveUrl: string;
  needsRebuild: boolean;
} {
  const dateVal = inputDate.value || todayBeijing();

  if (currentKind === 'now') {
    const targetPath = isSplitRepo ? `now/${dateVal}.md` : `src/content/now/${dateVal}.md`;
    return {
      targetPath,
      markdown: serializeNow(dateVal, inputBody.value),
      commitMessage: `now: ${dateVal}`,
      liveUrl: '/now/',
      needsRebuild: true,
    };
  }

  if (currentKind === 'site') {
    const nextJson = {
      ...remoteSiteExtra,
      title: inputTitle.value.trim() || 'Hemios',
      tagline: inputDek.value.trim(),
    };
    return {
      targetPath: 'site.json',
      markdown: JSON.stringify(nextJson, null, 2) + '\n',
      commitMessage: 'site: 更新主页抬头',
      liveUrl: '/',
      needsRebuild: true,
    };
  }

  if (currentKind === 'about') {
    return {
      targetPath: isSplitRepo ? 'about.md' : 'src/pages/about.md',
      markdown: serializeAbout(
        {
          title: inputTitle.value.trim() || '关于',
          description: inputDek.value.trim(),
          date: dateVal,
          updated: '',
          tags: [],
          signoff: '',
          visibility: 'public',
          passcode: '',
          draft: false,
          layout: remoteLayout || '../layouts/Page.astro',
        },
        inputBody.value,
      ),
      commitMessage: 'about: update',
      liveUrl: '/about/',
      needsRebuild: true,
    };
  }

  const title = inputTitle.value.trim();
  const slug = (inputSlug.value.trim() || slugify(title, dateVal))
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.(md|mdx)$/i, '');

  const prefix = isSplitRepo ? 'posts/' : 'src/content/posts/';
  let targetPath = `${prefix}${slug}.md`;
  if (remotePath && /\/index\.(md|mdx)$/i.test(remotePath)) {
    const oldSlug = remotePath.replace(/^(src\/content\/)?posts\//, '').replace(/\/index\.(md|mdx)$/i, '');
    if (oldSlug === slug) targetPath = remotePath;
  }

  const markdown = serializePost(
    {
      title: title || '无题',
      description: inputDek.value.trim(),
      date: dateVal,
      updated: '',
      tags: parseTagsInput(inputTags.value),
      signoff: inputSignoff.value.trim(),
      visibility: currentVis,
      passcode: inputPasscode.value.trim(),
      draft: currentVis === 'private',
    },
    inputBody.value,
  );

  return {
    targetPath,
    markdown,
    commitMessage: `${currentVis === 'private' ? 'private' : remotePath ? 'edit' : 'post'}: ${title || slug}`,
    liveUrl: currentVis === 'private' ? '/' : `/posts/${encodeURIComponent(slug)}/`,
    needsRebuild: currentVis !== 'private' || Boolean(remotePath),
  };
}

async function publishNow() {
  if (publishing) return;
  if (!cfg.token) {
    openSettingsModal();
    return;
  }
  if (currentKind === 'post' && !inputTitle.value.trim()) {
    showToast('请先填写标题');
    inputTitle.focus();
    return;
  }
  if (currentKind !== 'site' && !inputBody.value.trim()) {
    showToast('正文为空');
    inputBody.focus();
    return;
  }

  const { targetPath, markdown, commitMessage, liveUrl, needsRebuild } = buildOutput();
  const files: CommitFileChange[] = [{ path: targetPath, encoding: 'utf-8', content: markdown }];

  const usedMediaUrls: string[] = [];
  pendingMedia.forEach((m, url) => {
    if (markdown.includes(url)) {
      files.push({ path: m.repoPath, encoding: 'base64', content: m.base64 });
      usedMediaUrls.push(url);
    }
  });

  const deletePaths: string[] = [];
  if (remotePath && remotePath !== targetPath) deletePaths.push(remotePath);

  publishing = true;
  updatePublishLabel();
  showToast('提交中……', 0);

  try {
    const startIso = new Date().toISOString();
    await commitChanges(cfg, { files, deletePaths, message: commitMessage });

    remotePath = targetPath;
    if (currentKind === 'post') {
      inputSlug.value = targetPath
        .replace(/^(src\/content\/)?posts\//, '')
        .replace(/\/index\.(md|mdx)$/i, '')
        .replace(/\.(md|mdx)$/i, '');
      slugTouched = true;
    }
    dirty = false;
    usedMediaUrls.forEach((url) => {
      const m = pendingMedia.get(url);
      if (m) URL.revokeObjectURL(m.blobUrl);
      pendingMedia.delete(url);
    });
    renderMediaTray();
    saveLocalDraftNow();
    updateBadges();
    refreshRemoteList();

    if (currentVis === 'private' && !needsRebuild) {
      showToast('已存入私有仓库', 4500);
    } else {
      const triggered = await triggerSiteBuild(cfg);
      if (triggered) {
        pollDeployment(startIso, liveUrl);
      } else {
        const actionsUrl = `https://github.com/${cfg.owner}/${cfg.siteRepo}/actions`;
        showToast(
          `已写入内容仓 · <a href="${actionsUrl}" target="_blank" rel="noopener">触发部署 ↗</a>`,
          8000,
        );
      }
    }
  } catch (err) {
    showToast(`提交失败：${escapeHtml(err instanceof Error ? err.message : String(err))}`, 6000);
  } finally {
    publishing = false;
    updatePublishLabel();
  }
}

function pollDeployment(sinceIso: string, liveUrl: string) {
  if (deployPollTimer) window.clearInterval(deployPollTimer);
  const targetRepo = cfg.siteRepo || cfg.repo;
  const actionsUrl = `https://github.com/${cfg.owner}/${targetRepo}/actions`;
  showToast(`已提交，构建中…… <a href="${actionsUrl}" target="_blank" rel="noopener">进度</a>`, 0);

  let attempts = 0;
  const check = async () => {
    attempts++;
    const run = await getLatestDeployRun(cfg);
    if (!run) {
      if (attempts >= 2) {
        if (deployPollTimer) window.clearInterval(deployPollTimer);
        showToast(`已提交，稍后上线 · <a href="${liveUrl}" target="_blank" rel="noopener">打开</a>`, 8000);
      }
      return;
    }
    if (new Date(run.created_at).getTime() < new Date(sinceIso).getTime() - 15_000) return;

    if (run.status === 'completed') {
      if (deployPollTimer) window.clearInterval(deployPollTimer);
      if (run.conclusion === 'success') {
        const link =
          currentVis === 'private'
            ? '已更新'
            : `已上线 · <a href="${liveUrl}" target="_blank" rel="noopener">查看 →</a>`;
        showToast(link, 10000);
      } else {
        showToast(`构建失败 · <a href="${run.html_url}" target="_blank" rel="noopener">日志</a>`, 10000);
      }
    } else if (run.status === 'in_progress') {
      showToast(`构建中…… <a href="${run.html_url}" target="_blank" rel="noopener">日志</a>`, 0);
    }
    if (attempts >= 45 && deployPollTimer) window.clearInterval(deployPollTimer);
  };

  deployPollTimer = window.setInterval(check, 4000);
  window.setTimeout(check, 2500);
}

btnPublish.addEventListener('click', publishNow);

btnDelete.addEventListener('click', async () => {
  if (!remotePath || !cfg.token) return;
  if (!window.confirm(`确定删除「${inputTitle.value || remotePath}」？`)) return;

  btnDelete.disabled = true;
  showToast('删除中……', 0);
  try {
    await commitChanges(cfg, { files: [], deletePaths: [remotePath], message: `delete: ${remotePath}` });
    await triggerSiteBuild(cfg);
    const kind = currentKind;
    resetEditor(kind);
    refreshRemoteList();
    showToast('已删除', 4000);
  } catch (err) {
    showToast(`删除失败：${escapeHtml(err instanceof Error ? err.message : String(err))}`, 5000);
  } finally {
    btnDelete.disabled = false;
  }
});

btnExport.addEventListener('click', () => {
  const { targetPath, markdown } = buildOutput();
  const fileName = targetPath.split('/').pop() || 'draft.md';
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveLocalDraftNow();
    showToast('已暂存', 1600);
  } else if (mod && e.key === 'Enter') {
    e.preventDefault();
    publishNow();
  } else if (e.key === 'Escape') {
    if (!modalSettings.hidden) closeSettingsModal();
    else if (!modalVideo.hidden) closeVideoModal();
    else if (drawer.classList.contains('open')) closeDrawer();
    else if (shell.dataset.focus === 'true') setFocus(false);
  }
});

window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function init() {
  if (window.innerWidth <= 920) setView('edit');
  restoreLocalDraft();
  renderPreview();

  if (cfg.token) {
    try {
      const info = await verifyConnection(cfg);
      connected = info.canPush;
      updateConnUI();
      if (connected) refreshRemoteList();
    } catch {
      connected = false;
      updateConnUI();
    }
  } else {
    updateConnUI();
  }
}

init();
