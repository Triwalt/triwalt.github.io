// GitHub REST API v3 客户端：默认读写私有内容仓 Triwalt/blog-content，并可触发公开站部署。

export interface RepoConfig {
  owner: string;
  repo: string;      // 内容仓（默认 blog-content）
  siteRepo: string;  // 公开站点仓（默认 triwalt.github.io）
  branch: string;
  token: string;
}

export interface RemoteFileEntry {
  path: string;
  name: string;
  sha: string;
  size: number;
}

export interface CommitFileChange {
  path: string;
  encoding: 'utf-8' | 'base64';
  content: string;
}

export interface DeployRunStatus {
  id: number;
  status: 'queued' | 'in_progress' | 'completed' | string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
}

const API = 'https://api.github.com';

export function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function ghFetch<T>(cfg: RepoConfig, endpoint: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  const res = await fetch(`${API}${endpoint}`, { ...init, headers, cache: 'no-store' });
  if (!res.ok) {
    let detail = '';
    try {
      const data = await res.json();
      detail = data.message || '';
    } catch {
      detail = res.statusText;
    }
    if (res.status === 401) throw new Error('Token 无效或已过期');
    if (res.status === 403) throw new Error(`权限不足（403）：${detail || '需 Contents: Read and write'}`);
    if (res.status === 404) throw new Error(`未找到目标（404）：${detail || endpoint}`);
    throw new Error(`请求失败（${res.status}）：${detail}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function verifyConnection(cfg: RepoConfig): Promise<{
  fullName: string;
  defaultBranch: string;
  canPush: boolean;
}> {
  const data = await ghFetch<{
    full_name: string;
    default_branch: string;
    permissions?: { push?: boolean };
  }>(cfg, `/repos/${cfg.owner}/${cfg.repo}`);
  return {
    fullName: data.full_name,
    defaultBranch: data.default_branch,
    canPush: Boolean(data.permissions?.push),
  };
}

/** 支持独立内容仓（posts/ now/ about.md site.json）和单仓模式（src/content/...）自动识别 */
export async function listRepoMarkdownFiles(cfg: RepoConfig): Promise<{
  posts: RemoteFileEntry[];
  nows: RemoteFileEntry[];
  aboutPath: string | null;
  sitePath: string | null;
  isSplitRepo: boolean;
}> {
  const ref = await ghFetch<{ object: { sha: string } }>(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${cfg.branch}`,
  );
  const tree = await ghFetch<{
    tree: Array<{ path: string; type: string; sha: string; size?: number }>;
  }>(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/trees/${ref.object.sha}?recursive=1`);

  const hasLegacySrc = tree.tree.some((i) => i.path === 'astro.config.mjs');
  const isSplitRepo = !hasLegacySrc;

  const posts: RemoteFileEntry[] = [];
  const nows: RemoteFileEntry[] = [];
  let aboutPath: string | null = null;
  let sitePath: string | null = null;

  for (const item of tree.tree) {
    if (item.type !== 'blob') continue;
    if (isSplitRepo) {
      if (item.path === 'about.md') {
        aboutPath = 'about.md';
      } else if (item.path === 'site.json') {
        sitePath = 'site.json';
      } else if (/^posts\/.+\.(md|mdx)$/i.test(item.path)) {
        posts.push({
          path: item.path,
          name: item.path.replace(/^posts\//, ''),
          sha: item.sha,
          size: item.size ?? 0,
        });
      } else if (/^now\/.+\.md$/i.test(item.path)) {
        nows.push({
          path: item.path,
          name: item.path.replace(/^now\//, ''),
          sha: item.sha,
          size: item.size ?? 0,
        });
      }
    } else {
      if (item.path === 'src/pages/about.md') {
        aboutPath = 'src/pages/about.md';
      } else if (/^src\/content\/posts\/.+\.(md|mdx)$/i.test(item.path)) {
        posts.push({
          path: item.path,
          name: item.path.replace(/^src\/content\/posts\//, ''),
          sha: item.sha,
          size: item.size ?? 0,
        });
      } else if (/^src\/content\/now\/.+\.md$/i.test(item.path)) {
        nows.push({
          path: item.path,
          name: item.path.replace(/^src\/content\/now\//, ''),
          sha: item.sha,
          size: item.size ?? 0,
        });
      }
    }
  }
  nows.sort((a, b) => b.name.localeCompare(a.name));
  return { posts, nows, aboutPath, sitePath, isSplitRepo };
}

export async function readFileContent(
  cfg: RepoConfig,
  path: string,
): Promise<{ content: string; sha: string }> {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const data = await ghFetch<{ content: string; sha: string }>(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/contents/${encodedPath}?ref=${encodeURIComponent(cfg.branch)}`,
  );
  return { content: decodeBase64Utf8(data.content), sha: data.sha };
}

export async function commitChanges(
  cfg: RepoConfig,
  opts: {
    files: CommitFileChange[];
    deletePaths?: string[];
    message: string;
  },
): Promise<{ commitSha: string; commitUrl: string }> {
  const ref = await ghFetch<{ object: { sha: string } }>(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${cfg.branch}`,
  );
  const parentSha = ref.object.sha;

  const parentCommit = await ghFetch<{ tree: { sha: string } }>(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/git/commits/${parentSha}`,
  );
  const baseTreeSha = parentCommit.tree.sha;

  const treeEntries: Array<{
    path: string;
    mode: '100644';
    type: 'blob';
    sha: string | null;
  }> = [];

  for (const file of opts.files) {
    const blob = await ghFetch<{ sha: string }>(
      cfg,
      `/repos/${cfg.owner}/${cfg.repo}/git/blobs`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: file.content, encoding: file.encoding }),
      },
    );
    treeEntries.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  for (const delPath of opts.deletePaths ?? []) {
    if (opts.files.some((f) => f.path === delPath)) continue;
    treeEntries.push({ path: delPath, mode: '100644', type: 'blob', sha: null });
  }

  const newTree = await ghFetch<{ sha: string }>(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/git/trees`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    },
  );

  const newCommit = await ghFetch<{ sha: string; html_url: string }>(
    cfg,
    `/repos/${cfg.owner}/${cfg.repo}/git/commits`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: opts.message, tree: newTree.sha, parents: [parentSha] }),
    },
  );

  await ghFetch(cfg, `/repos/${cfg.owner}/${cfg.repo}/git/refs/heads/${cfg.branch}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sha: newCommit.sha, force: false }),
  });

  return { commitSha: newCommit.sha, commitUrl: newCommit.html_url };
}

/** 双仓模式下，提交私有内容仓后主动触发公开站工作流重建 */
export async function triggerSiteBuild(cfg: RepoConfig): Promise<boolean> {
  const targetRepo = cfg.siteRepo || 'triwalt.github.io';
  if (targetRepo === cfg.repo) return true;
  try {
    await ghFetch(
      cfg,
      `/repos/${cfg.owner}/${targetRepo}/actions/workflows/deploy.yml/dispatches`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: cfg.branch }),
      },
    );
    return true;
  } catch {
    return false;
  }
}

export async function getLatestDeployRun(cfg: RepoConfig): Promise<DeployRunStatus | null> {
  const targetRepo = cfg.siteRepo || cfg.repo;
  try {
    const data = await ghFetch<{ workflow_runs: DeployRunStatus[] }>(
      cfg,
      `/repos/${cfg.owner}/${targetRepo}/actions/runs?branch=${encodeURIComponent(cfg.branch)}&per_page=1`,
    );
    return data.workflow_runs?.[0] ?? null;
  } catch {
    return null;
  }
}
