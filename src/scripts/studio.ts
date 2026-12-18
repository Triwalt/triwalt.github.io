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
} from './studio-markdown';
import {
  arrayBufferToBase64,
  commitChanges,
  getLatestDeployRun,
  listRepoMarkdownFiles,
  readFileContent,
  verifyConnection,
  type CommitFileChange,
  type RemoteFileEntry,
  type RepoConfig,
} from './studio-github';

type DocKind = 'post' | 'now' | 'about';
type ViewMode = 'edit' | 'split' | 'preview';

interface PendingMedia {
  publicUrl: string; // e.g. /media/2026-12/1734500-img.png
  repoPath: string; // e.g. public/media/2026-12/1734500-img.png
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
  draft: boolean;
}

const STORAGE_CFG = 'triwalt_studio_cfg_v1';
const STORAGE_DRAFT = 'triwalt_studio_draft_v1';

const DEFAULT_CFG: RepoConfig = {
  owner: 'Triwalt',
  repo: 'triwalt.github.io',
  branch: 'main',
  token: '',
};

// 状态
let cfg: RepoConfig = loadConfig();
let connected = false;
let currentKind: DocKind = 'post';
let remotePath: string | null = null; // 正在编辑的已有文件路径
let remoteLayout: string | undefined;
let dirty = false;
let slugTouched = false;
let publishing = false;
let deployPollTimer: number | null = null;

const pendingMedia = new Map<string, PendingMedia>();
let remoteDocs: RemoteDocItem[] = [];

// DOM 元素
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
const inputDraft = $<HTMLInputElement>('input-draft');
const inputBody = $<HTMLTextAreaElement>('input-body');
const fieldDate = $<HTMLDivElement>('field-date');
const fieldSlug = $<HTMLDivElement>('field-slug');
const fieldTags = $<HTMLDivElement>('field-tags');
const fieldSignoff = $<HTMLDivElement>('field-signoff');
const draftWrap = $<HTMLLabelElement>('draft-wrap');
const metaExtras = $<HTMLDivElement>('meta-extras');
const btnDelete = $<HTMLButtonElement>('btn-delete');
const statText = $<HTMLSpanElement>('stat-text');
const btnExport = $<HTMLButtonElement>('btn-export');
const mediaTray = $<HTMLDivElement>('media-tray');
const imagePicker = $<HTMLInputElement>('file-image-picker');
const videoPicker = $<HTMLInputElement>('file-video-picker');

// 设置弹窗
const modalSettings = $<HTMLDivElement>('modal-settings');
const cfgToken = $<HTMLInputElement>('cfg-token');
const cfgOwner = $<HTMLInputElement>('cfg-owner');
const cfgRepo = $<HTMLInputElement>('cfg-repo');
const cfgBranch = $<HTMLInputElement>('cfg-branch');
const settingsFeedback = $<HTMLDivElement>('settings-feedback');
const btnSettingsSave = $<HTMLButtonElement>('btn-settings-save');
const btnSettingsCancel = $<HTMLButtonElement>('btn-settings-cancel');
const btnClearToken = $<HTMLButtonElement>('btn-clear-token');

// 视频弹窗
const modalVideo = $<HTMLDivElement>('modal-video');
const vidSource = $<HTMLInputElement>('vid-source');
const vidCaption = $<HTMLInputElement>('vid-caption');
const btnPickLocalVideo = $<HTMLButtonElement>('btn-pick-local-video');
const btnVideoCancel = $<HTMLButtonElement>('btn-video-cancel');
const btnVideoInsert = $<HTMLButtonElement>('btn-video-insert');

// Toast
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

// ---------- 主题切换 ----------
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

// ---------- 视图模式 & 专注模式 ----------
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

// ---------- 文稿类型 UI 切换 ----------
function applyKindUI(kind: DocKind) {
  currentKind = kind;
  document.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.kind === kind));
  });

  const isPost = kind === 'post';
  const isNow = kind === 'now';
  const isAbout = kind === 'about';

  inputTitle.hidden = isNow;
  inputDek.hidden = isNow;
  fieldDate.hidden = isAbout;
  fieldSlug.hidden = !isPost;
  fieldTags.hidden = !isPost;
  fieldSignoff.hidden = !isPost;
  draftWrap.hidden = !isPost;
  metaExtras.hidden = isAbout;
  btnDelete.hidden = !remotePath || isAbout;

  inputBody.classList.toggle('kai-mode', isNow);
  inputBody.placeholder = isNow
    ? '记几句眼下的近况：在折腾什么，在读什么，或者只是窗外的一阵雨……'
    : isAbout
      ? '写一段关于自己和这个网站的介绍……'
      : '从这里开始写吧。支持 Markdown、LaTeX 公式、代码块、脚注；截图可直接粘贴进来，图片和视频也可以拖到这里。';

  if (isAbout && !inputTitle.value) inputTitle.value = '关于';
  if (!inputDate.value) inputDate.value = todayBeijing();

  autoResizeBody();
  updatePublishLabel();
  updateBadges();
  renderPreview();
}

function updatePublishLabel() {
  if (publishing) {
    btnPublish.textContent = '发布中…';
    btnPublish.disabled = true;
    return;
  }
  btnPublish.disabled = false;
  if (currentKind === 'post' && inputDraft.checked) {
    btnPublish.textContent = '存草稿';
  } else if (remotePath) {
    btnPublish.textContent = '更新发布';
  } else {
    btnPublish.textContent = '发布';
  }
}

function updateBadges() {
  if (remotePath) {
    editingBadge.hidden = false;
    editingBadge.textContent = remotePath.replace(/^src\/(content\/posts|content\/now|pages)\//, '');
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
    connLabel.textContent = dirty ? '未发布' : cfg.owner;
  } else {
    connLabel.textContent = window.innerWidth <= 920 ? '连接' : '连接 GitHub';
  }
}

// ---------- 本地自动暂存 ----------
let draftSaveTimer: number | null = null;
function scheduleLocalDraftSave() {
  if (draftSaveTimer) window.clearTimeout(draftSaveTimer);
  saveHint.textContent = '暂存中…';
  draftSaveTimer = window.setTimeout(() => {
    saveLocalDraftNow();
  }, 450);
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
    draft: inputDraft.checked,
    body: inputBody.value,
    savedAt: Date.now(),
  };
  try {
    localStorage.setItem(STORAGE_DRAFT, JSON.stringify(payload));
    const t = new Date();
    const hh = String(t.getHours()).padStart(2, '0');
    const mm = String(t.getMinutes()).padStart(2, '0');
    saveHint.textContent = `已暂存 ${hh}:${mm}`;
  } catch {
    saveHint.textContent = '本地暂存失败';
  }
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
    inputDraft.checked = Boolean(d.draft);
    inputBody.value = d.body ?? '';
    applyKindUI((d.kind as DocKind) || 'post');
    if (d.title || d.body) saveHint.textContent = '已恢复上次草稿';
  } catch {
    inputDate.value = todayBeijing();
    applyKindUI('post');
  }
}

function autoResizeBody() {
  inputBody.style.height = 'auto';
  inputBody.style.height = `${Math.max(380, inputBody.scrollHeight)}px`;
}

// ---------- 实时排版预览 ----------
let previewTimer: number | null = null;
function schedulePreview() {
  if (previewTimer) window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(renderPreview, 90);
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
  statText.textContent = `${stats.chars} 字 · 约 ${stats.minutes} 分钟`;

  const mediaMap = buildMediaPreviewMap();
  const bodyHtml = body.trim() ? renderMarkdown(body, mediaMap) : '';

  if (currentKind === 'now') {
    const dateVal = inputDate.value || todayBeijing();
    if (!bodyHtml) {
      previewRoot.innerHTML = `<p class="preview-empty">在左侧记几句近况，这里会按首页样式实时呈现。</p>`;
      return;
    }
    previewRoot.innerHTML = `
      <section>
        <h2 class="label">近况<span class="note">${escapeHtml(formatDateShort(dateVal))}</span></h2>
        <div class="now-card">${bodyHtml}</div>
      </section>
    `;
    return;
  }

  const title = inputTitle.value.trim();
  const dek = inputDek.value.trim();
  if (!title && !bodyHtml) {
    previewRoot.innerHTML = `<p class="preview-empty">纸已铺好，落笔即见版式。</p>`;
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
    return;
  }

  // 文章预览：1:1 复现 Post.astro 结构
  const dateVal = inputDate.value || todayBeijing();
  const tags = parseTagsInput(inputTags.value);
  const signoff = inputSignoff.value.trim();
  const draftFlag = inputDraft.checked ? '<span>草稿</span>' : '';

  previewRoot.innerHTML = `
    <article>
      <header class="post-header">
        <h1>${escapeHtml(title || '无题')}</h1>
        ${dek ? `<p class="dek">${escapeHtml(dek)}</p>` : ''}
        <div class="meta">
          <span><time>${escapeHtml(formatDateCN(dateVal))}</time></span>
          <span>约 ${stats.minutes} 分钟</span>
          ${tags.length ? `<span>${escapeHtml(tags.join('、'))}</span>` : ''}
          ${draftFlag}
        </div>
      </header>
      <div class="prose">${bodyHtml}</div>
      <footer class="post-end">
        <span class="fleuron" aria-hidden="true">❦</span>
        ${signoff ? `<p class="signoff">${escapeHtml(signoff)}</p>` : ''}
      </footer>
    </article>
  `;
}

// ---------- 输入绑定 ----------
function markDirty() {
  dirty = true;
  autoResizeBody();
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
[inputDek, inputDate, inputTags, inputSignoff, inputBody].forEach((el) => {
  el.addEventListener('input', markDirty);
});
inputDraft.addEventListener('change', () => {
  updatePublishLabel();
  markDirty();
});

// 轻微同步滚动比例
let syncingScroll = false;
editorScroll.addEventListener('scroll', () => {
  if (syncingScroll || shell.dataset.view !== 'split') return;
  const maxE = editorScroll.scrollHeight - editorScroll.clientHeight;
  const maxP = previewPane.scrollHeight - previewPane.clientHeight;
  if (maxE <= 0 || maxP <= 0) return;
  syncingScroll = true;
  previewPane.scrollTop = (editorScroll.scrollTop / maxE) * maxP;
  requestAnimationFrame(() => {
    syncingScroll = false;
  });
});

// ---------- 文本插入工具 ----------
function insertAtCursor(before: string, after = '', placeholder = '') {
  const ta = inputBody;
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  const selected = ta.value.slice(start, end) || placeholder;
  const next = ta.value.slice(0, start) + before + selected + after + ta.value.slice(end);
  ta.value = next;
  ta.focus();
  const selStart = start + before.length;
  ta.setSelectionRange(selStart, selStart + selected.length);
  markDirty();
}

function insertBlock(snippet: string) {
  const ta = inputBody;
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  const beforeChar = start > 0 ? ta.value[start - 1] : '\n';
  const prefix = start === 0 ? '' : beforeChar === '\n' ? '\n' : '\n\n';
  const insert = prefix + snippet + '\n\n';
  ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
  ta.focus();
  const pos = start + insert.length;
  ta.setSelectionRange(pos, pos);
  markDirty();
}

document.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.action;
    switch (act) {
      case 'image':
        imagePicker.click();
        break;
      case 'video':
        openVideoModal();
        break;
      case 'code':
        insertAtCursor('\n```python\n', '\n```\n', '# 在这里写代码');
        break;
      case 'math': {
        const sel = inputBody.value.slice(inputBody.selectionStart, inputBody.selectionEnd);
        if (sel && !sel.includes('\n')) {
          insertAtCursor('$', '$', sel);
        } else {
          insertAtCursor('\n$$\n', '\n$$\n', 'E = mc^2');
        }
        break;
      }
      case 'quote':
        insertAtCursor('\n> ', '\n', '写一段引文……');
        break;
      case 'pull':
        insertAtCursor('\n<p class="pull">', '</p>\n', '一句想单独留白的话');
        break;
      case 'em':
        insertAtCursor('*', '*', '着重文字');
        break;
      case 'footnote': {
        const matches = [...inputBody.value.matchAll(/\[\^(\d+)\]/g)].map((m) => Number(m[1]));
        const nextNum = matches.length ? Math.max(...matches) + 1 : 1;
        const pos = inputBody.selectionEnd;
        const val = inputBody.value;
        const inserted = val.slice(0, pos) + `[^${nextNum}]` + val.slice(pos);
        const suffix = inserted.endsWith('\n') ? '' : '\n';
        inputBody.value = `${inserted}${suffix}\n[^${nextNum}]: 写下这条注脚。\n`;
        inputBody.focus();
        inputBody.setSelectionRange(inputBody.value.length - 7, inputBody.value.length - 1);
        markDirty();
        break;
      }
      case 'hr':
        insertBlock('---');
        break;
      case 'details':
        insertBlock('<details>\n<summary>展开补充</summary>\n\n这里写折叠起来的内容。\n\n</details>');
        break;
    }
  });
});

// 正文 Tab 缩进
inputBody.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = inputBody.selectionStart;
    const end = inputBody.selectionEnd;
    inputBody.value = inputBody.value.slice(0, s) + '  ' + inputBody.value.slice(end);
    inputBody.setSelectionRange(s + 2, s + 2);
    markDirty();
  }
});

// ---------- 图片与视频处理（粘贴 / 拖拽 / 选择） ----------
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
    rm.title = '取消待上传（不删除正文文字）';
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
    showToast('目前支持插入图片或 MP4 / WebM 视频。');
    return;
  }
  if (file.size > 30 * 1024 * 1024) {
    showToast('文件超过 30 MB，建议压缩后再上传，或通过 B 站 / YouTube 嵌入。', 4500);
    return;
  }

  const ym = (inputDate.value || todayBeijing()).slice(0, 7);
  const rawExt = file.name.split('.').pop()?.toLowerCase() || (isVideo ? 'mp4' : 'png');
  const ext = rawExt.replace(/[^a-z0-9]/g, '') || (isVideo ? 'mp4' : 'png');
  const stem = file.name
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || (isVideo ? 'video' : 'image');
  const stamp = Date.now().toString(36).slice(-5);
  const fileName = `${stem}-${stamp}.${ext}`;
  const publicUrl = `/media/${ym}/${fileName}`;
  const repoPath = `public/media/${ym}/${fileName}`;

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
  showToast(`已插入「${fileName}」，发布时将自动一并上传。`);
}

imagePicker.addEventListener('change', async () => {
  const files = [...(imagePicker.files ?? [])];
  for (const f of files) {
    await addLocalMediaFile(f);
  }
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

// 粘贴截图/图片
inputBody.addEventListener('paste', async (e) => {
  const items = [...(e.clipboardData?.items ?? [])];
  const mediaFiles: File[] = [];
  for (const item of items) {
    if (item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/'))) {
      const f = item.getAsFile();
      if (f) mediaFiles.push(f);
    }
  }
  if (mediaFiles.length > 0) {
    e.preventDefault();
    for (const f of mediaFiles) {
      await addLocalMediaFile(f);
    }
  }
});

// 拖拽图片/视频到编辑区
let dragDepth = 0;
editorPane.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
editorPane.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
});
editorPane.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
editorPane.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  const files = [...(e.dataTransfer?.files ?? [])];
  for (const f of files) {
    if (f.type.startsWith('image/') || f.type.startsWith('video/')) {
      await addLocalMediaFile(f);
    }
  }
});

// ---------- 插入视频弹窗 ----------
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
  if (!raw) {
    showToast('请贴入 B 站 / YouTube 链接，或点击左下角选择本地视频。');
    return;
  }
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

  showToast('未能识别该视频链接，请输入完整的 B 站 BV 号、YouTube 链接或 MP4 地址。');
});

// ---------- 文稿新建与切换 ----------
function confirmDiscardIfDirty(): boolean {
  if (!dirty) return true;
  return window.confirm('当前文稿有尚未发布的改动，确定要切换吗？（本地暂存也会被覆盖）');
}

function resetEditor(kind: DocKind) {
  remotePath = null;
  remoteLayout = undefined;
  slugTouched = false;
  dirty = false;
  inputTitle.value = kind === 'about' ? '关于' : '';
  inputDek.value = '';
  inputDate.value = todayBeijing();
  inputSlug.value = '';
  inputTags.value = '';
  inputSignoff.value = '';
  inputDraft.checked = false;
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
      await openRemoteDoc('about', 'src/pages/about.md');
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

// ---------- 抽屉管理 ----------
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
    drawerList.innerHTML = `<p class="drawer-empty">尚未连接 GitHub。点击右上角「连接 GitHub」填入钥匙后，即可在此同步全部文章与近况。</p>`;
    return;
  }
  drawerList.innerHTML = `<p class="drawer-empty">正在读取仓库文稿……</p>`;
  try {
    const { posts, nows, hasAbout } = await listRepoMarkdownFiles(cfg);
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
            draft: meta.draft,
          };
        } catch {
          return {
            kind: 'post',
            path: f.path,
            name: f.name,
            title: f.name,
            date: '',
            draft: false,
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
      draft: false,
    }));

    remoteDocs = [...loadedPosts, ...loadedNows];
    if (hasAbout) {
      remoteDocs.push({
        kind: 'about',
        path: 'src/pages/about.md',
        name: 'about.md',
        title: '关于页',
        date: '',
        draft: false,
      });
    }
    renderDrawerList();
    if (manual) showToast('文稿目录已同步。');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    drawerList.innerHTML = `<p class="drawer-empty">读取失败：${escapeHtml(msg)}</p>`;
  }
}

function renderDrawerList() {
  const q = drawerSearch.value.trim().toLowerCase();
  const filtered = remoteDocs.filter(
    (d) => !q || d.title.toLowerCase().includes(q) || d.name.toLowerCase().includes(q),
  );
  const posts = filtered.filter((d) => d.kind === 'post');
  const nows = filtered.filter((d) => d.kind === 'now');
  const pages = filtered.filter((d) => d.kind === 'about');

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
      const draftTag = item.draft ? `<span class="doc-badge">草稿</span>` : '';
      btn.innerHTML = `
        <span class="drawer-item-title">${escapeHtml(item.title)} ${draftTag}</span>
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

  appendSection('文章', posts);
  appendSection('近况', nows);
  appendSection('页面', pages);

  if (drawerList.children.length === 0) {
    drawerList.innerHTML = `<p class="drawer-empty">没有找到匹配的文稿。</p>`;
  }
}

async function openRemoteDoc(kind: DocKind, path: string) {
  showToast('正在加载文稿…', 0);
  try {
    const { content } = await readFileContent(cfg, path);
    const { meta, body } = parseFrontmatter(content);
    remotePath = path;
    remoteLayout = meta.layout;
    slugTouched = true;
    dirty = false;

    inputTitle.value = meta.title;
    inputDek.value = meta.description;
    inputDate.value = meta.date || todayBeijing();
    inputSlug.value =
      kind === 'post'
        ? path
            .replace(/^src\/content\/posts\//, '')
            .replace(/\/index\.(md|mdx)$/i, '')
            .replace(/\.(md|mdx)$/i, '')
        : '';
    inputTags.value = meta.tags.join('、');
    inputSignoff.value = meta.signoff;
    inputDraft.checked = meta.draft;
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

// ---------- GitHub 设置弹窗 ----------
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
  drawerList.innerHTML = `<p class="drawer-empty">已清除本地保存的钥匙。</p>`;
  settingsFeedback.textContent = '已从本机浏览器清除钥匙。';
  settingsFeedback.className = 'modal-feedback';
});

btnSettingsSave.addEventListener('click', async () => {
  const next: RepoConfig = {
    owner: cfgOwner.value.trim() || DEFAULT_CFG.owner,
    repo: cfgRepo.value.trim() || DEFAULT_CFG.repo,
    branch: cfgBranch.value.trim() || DEFAULT_CFG.branch,
    token: cfgToken.value.trim(),
  };
  if (!next.token) {
    settingsFeedback.textContent = '请粘贴 Personal Access Token。';
    settingsFeedback.className = 'modal-feedback err';
    return;
  }
  btnSettingsSave.disabled = true;
  settingsFeedback.textContent = '正在校验权限……';
  settingsFeedback.className = 'modal-feedback';
  try {
    const info = await verifyConnection(next);
    if (!info.canPush) {
      throw new Error('这把钥匙只有只读权限，请将 Contents 设为 Read and write。');
    }
    saveConfig(next);
    connected = true;
    updateConnUI();
    settingsFeedback.textContent = `已连接 ${info.fullName}，可以随时发布。`;
    settingsFeedback.className = 'modal-feedback ok';
    refreshRemoteList();
    window.setTimeout(closeSettingsModal, 700);
  } catch (err) {
    settingsFeedback.textContent = err instanceof Error ? err.message : String(err);
    settingsFeedback.className = 'modal-feedback err';
  } finally {
    btnSettingsSave.disabled = false;
  }
});

// ---------- 生成当前文稿的目标路径与内容 ----------
function buildOutput(): {
  targetPath: string;
  markdown: string;
  commitMessage: string;
  liveUrl: string;
} {
  const dateVal = inputDate.value || todayBeijing();

  if (currentKind === 'now') {
    const targetPath = remotePath && remotePath.startsWith('src/content/now/')
      ? `src/content/now/${dateVal}.md`
      : `src/content/now/${dateVal}.md`;
    return {
      targetPath,
      markdown: serializeNow(dateVal, inputBody.value),
      commitMessage: `now: 更新近况 ${dateVal}`,
      liveUrl: '/now/',
    };
  }

  if (currentKind === 'about') {
    return {
      targetPath: 'src/pages/about.md',
      markdown: serializeAbout(
        {
          title: inputTitle.value.trim() || '关于',
          description: inputDek.value.trim(),
          date: dateVal,
          updated: '',
          tags: [],
          signoff: '',
          draft: false,
          layout: remoteLayout || '../layouts/Page.astro',
        },
        inputBody.value,
      ),
      commitMessage: 'about: 更新关于页',
      liveUrl: '/about/',
    };
  }

  const title = inputTitle.value.trim();
  const slug = (inputSlug.value.trim() || slugify(title, dateVal))
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.(md|mdx)$/i, '');

  // 若正在编辑原来的目录型文章（如 foo/index.md）且 slug 未改，保留原路径
  let targetPath = `src/content/posts/${slug}.md`;
  if (remotePath && /^src\/content\/posts\/.+\/index\.(md|mdx)$/i.test(remotePath)) {
    const oldSlug = remotePath.replace(/^src\/content\/posts\//, '').replace(/\/index\.(md|mdx)$/i, '');
    if (oldSlug === slug) targetPath = remotePath;
  }

  const isDraft = inputDraft.checked;
  const markdown = serializePost(
    {
      title: title || '无题',
      description: inputDek.value.trim(),
      date: dateVal,
      updated: '',
      tags: parseTagsInput(inputTags.value),
      signoff: inputSignoff.value.trim(),
      draft: isDraft,
    },
    inputBody.value,
  );

  return {
    targetPath,
    markdown,
    commitMessage: `${isDraft ? 'draft' : remotePath ? 'edit' : 'post'}: ${title || slug}`,
    liveUrl: isDraft ? '/' : `/posts/${encodeURIComponent(slug)}/`,
  };
}

// ---------- 发布到 GitHub ----------
async function publishNow() {
  if (publishing) return;
  if (!cfg.token) {
    openSettingsModal();
    showToast('先填入 GitHub 钥匙，之后点发布就能直接上线。', 4000);
    return;
  }
  if (currentKind === 'post' && !inputTitle.value.trim()) {
    showToast('请先写一个标题。');
    inputTitle.focus();
    return;
  }
  if (!inputBody.value.trim()) {
    showToast('正文还是空的。');
    inputBody.focus();
    return;
  }

  const { targetPath, markdown, commitMessage, liveUrl } = buildOutput();
  const files: CommitFileChange[] = [
    { path: targetPath, encoding: 'utf-8', content: markdown },
  ];

  // 只把正文里实际引用到的待上传媒体一并提交
  const usedMediaUrls: string[] = [];
  pendingMedia.forEach((m, url) => {
    if (markdown.includes(url)) {
      files.push({ path: m.repoPath, encoding: 'base64', content: m.base64 });
      usedMediaUrls.push(url);
    }
  });

  const deletePaths: string[] = [];
  if (remotePath && remotePath !== targetPath) {
    deletePaths.push(remotePath);
  }

  publishing = true;
  updatePublishLabel();
  showToast(
    usedMediaUrls.length > 0
      ? `正在提交文稿与 ${usedMediaUrls.length} 个媒体文件……`
      : '正在提交到 GitHub……',
    0,
  );

  try {
    const startIso = new Date().toISOString();
    await commitChanges(cfg, { files, deletePaths, message: commitMessage });

    remotePath = targetPath;
    if (currentKind === 'post') {
      inputSlug.value = targetPath
        .replace(/^src\/content\/posts\//, '')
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

    pollDeployment(startIso, liveUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showToast(`发布失败：${escapeHtml(msg)}`, 6000);
  } finally {
    publishing = false;
    updatePublishLabel();
  }
}

function pollDeployment(sinceIso: string, liveUrl: string) {
  if (deployPollTimer) window.clearInterval(deployPollTimer);
  const actionsUrl = `https://github.com/${cfg.owner}/${cfg.repo}/actions`;
  showToast(`已提交，GitHub Actions 构建中…… <a href="${actionsUrl}" target="_blank" rel="noopener">查看进度</a>`, 0);

  let attempts = 0;
  const check = async () => {
    attempts++;
    const run = await getLatestDeployRun(cfg);
    if (!run) {
      if (attempts >= 2) {
        if (deployPollTimer) window.clearInterval(deployPollTimer);
        showToast(
          `已提交到仓库，约 1 分钟后上线 · <a href="${liveUrl}" target="_blank" rel="noopener">打开页面</a>`,
          8000,
        );
      }
      return;
    }
    const isFresh = new Date(run.created_at).getTime() >= new Date(sinceIso).getTime() - 15_000;
    if (!isFresh) return;

    if (run.status === 'completed') {
      if (deployPollTimer) window.clearInterval(deployPollTimer);
      if (run.conclusion === 'success') {
        showToast(`已上线 · <a href="${liveUrl}" target="_blank" rel="noopener">前往查看 →</a>`, 10000);
      } else {
        showToast(
          `构建未通过（${escapeHtml(run.conclusion || 'error')}）· <a href="${run.html_url}" target="_blank" rel="noopener">查看日志</a>`,
          10000,
        );
      }
    } else if (run.status === 'in_progress') {
      showToast(`正在构建站点…… <a href="${run.html_url}" target="_blank" rel="noopener">查看日志</a>`, 0);
    }

    if (attempts >= 45 && deployPollTimer) {
      window.clearInterval(deployPollTimer);
    }
  };

  deployPollTimer = window.setInterval(check, 4000);
  window.setTimeout(check, 2500);
}

btnPublish.addEventListener('click', publishNow);

// ---------- 删除已有文稿 ----------
btnDelete.addEventListener('click', async () => {
  if (!remotePath || !cfg.token) return;
  const ok = window.confirm(`确定要从仓库删除「${inputTitle.value || remotePath}」吗？删除后网站会自动重新构建。`);
  if (!ok) return;

  btnDelete.disabled = true;
  showToast('正在删除……', 0);
  try {
    await commitChanges(cfg, {
      files: [],
      deletePaths: [remotePath],
      message: `delete: ${remotePath}`,
    });
    const kind = currentKind;
    resetEditor(kind);
    refreshRemoteList();
    showToast('已删除，网站正在自动更新。', 5000);
  } catch (err) {
    showToast(`删除失败：${escapeHtml(err instanceof Error ? err.message : String(err))}`, 5000);
  } finally {
    btnDelete.disabled = false;
  }
});

// ---------- 导出本地 Markdown ----------
btnExport.addEventListener('click', () => {
  const { targetPath, markdown } = buildOutput();
  const fileName = targetPath.split('/').pop() || 'draft.md';
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showToast(`已导出 ${escapeHtml(fileName)}`);
});

// ---------- 全局快捷键与离开提醒 ----------
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    saveLocalDraftNow();
    showToast('已暂存到本机浏览器。', 1800);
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

// ---------- 启动初始化 ----------
async function init() {
  if (window.innerWidth <= 920) {
    setView('edit');
  }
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
