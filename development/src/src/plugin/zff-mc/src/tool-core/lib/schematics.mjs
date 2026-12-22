// Blueprint (Create .nbt schematic) discovery and download.
//
// Search uses public GitHub repositories that keep Create schematics in-tree. We deliberately do
// not scrape CreateMod.com: its public pages are Cloudflare-protected and its API requires a key.
// The result is a normalized list of raw .nbt files, which the tool core can download and hand to
// the client bridge for installation into <gameDir>/schematics.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const BLUEPRINT_SOURCES = [
  { repo: 'ZwerOxotnik/CreateSchematics', branch: 'main', label: 'ZwerOxotnik/CreateSchematics' },
  { repo: 'JaredWood-Dev/create-schematics', branch: 'main', label: 'JaredWood-Dev/create-schematics' },
  { repo: 'Gustoon/Minecraft-Create-Schematics', branch: 'main', label: 'Gustoon/Minecraft-Create-Schematics' },
  { repo: 'tebukuro-owl/create-schematics', branch: 'main', label: 'tebukuro-owl/create-schematics' },
  { repo: 'xiaohuilanguwu/-wmcs-wu8-minecraft-create-schematics-', branch: 'main', label: 'WMCS' },
];

const TREE_TTL_MS = 10 * 60 * 1000;
const treeCache = new Map(); // repo -> {at, files}

function ghHeaders () {
  const h = { 'user-agent': 'zff-mc-schematic-search/1.0', accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) h.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

function rawUrl (repo, branch, filePath) {
  return `https://raw.githubusercontent.com/${repo}/${branch}/${filePath.split('/').map(encodeURIComponent).join('/')}`;
}

async function fetchTree (source, timeoutMs) {
  const key = source.repo;
  const cached = treeCache.get(key);
  if (cached && Date.now() - cached.at < TREE_TTL_MS) return cached.files;
  const branches = [...new Set([source.branch, 'main', 'master'].filter(Boolean))];
  let lastError = null;
  for (const branch of branches) {
    try {
      const r = await fetch(`https://api.github.com/repos/${source.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
        headers: ghHeaders(), signal: AbortSignal.timeout(timeoutMs),
      });
      if (r.status === 404) continue;
      if (r.status === 403 || r.status === 429) {
        throw new Error(`github_rate_limited:${r.headers.get('x-ratelimit-remaining') ?? '0'}`);
      }
      if (!r.ok) throw new Error(`github_tree_http_${r.status}`);
      const j = await r.json();
      const files = (j.tree || [])
        .filter((x) => x.type === 'blob' && /\.nbt$/i.test(x.path))
        .map((x) => ({
          repo: source.repo,
          branch,
          path: x.path,
          name: x.path.split('/').pop(),
          title: x.path.split('/').pop().replace(/\.nbt$/i, '').replace(/[_-]+/g, ' '),
          size: x.size,
          sha: x.sha,
          rawUrl: rawUrl(source.repo, branch, x.path),
          downloadUrl: `https://api.github.com/repos/${source.repo}/contents/${x.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(branch)}`,
          pageUrl: `https://github.com/${source.repo}/blob/${branch}/${x.path.split('/').map(encodeURIComponent).join('/')}`,
        }));
      treeCache.set(key, { at: Date.now(), files });
      return files;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError || new Error(`no_tree:${source.repo}`);
}

/**
 * Search the configured blueprint repositories. Results are plain files, not repositories.
 * @returns {Promise<{results:Array, sources:Array, rateLimited:boolean}>}
 */
export async function searchBlueprints ({ query = '', limit = 10, timeoutSeconds = 20 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);
  const max = Math.max(1, Math.min(30, Number(limit) || 10));
  const timeoutMs = Math.max(5, Math.min(60, Number(timeoutSeconds) || 20)) * 1000;
  const sources = [];
  const all = [];
  let rateLimited = false;
  for (const source of BLUEPRINT_SOURCES) {
    try {
      const files = await fetchTree(source, timeoutMs);
      sources.push({ repo: source.repo, files: files.length, ok: true });
      all.push(...files);
    } catch (e) {
      const msg = String(e?.message || e);
      if (msg.includes('rate_limited')) rateLimited = true;
      sources.push({ repo: source.repo, ok: false, error: msg });
    }
  }
  const matches = all.filter((f) => {
    const hay = `${f.path} ${f.title}`.toLowerCase();
    return tokens.every((t) => hay.includes(t));
  });
  matches.sort((a, b) => {
    const an = a.title.toLowerCase() === q ? 0 : a.title.toLowerCase().startsWith(q) ? 1 : 2;
    const bn = b.title.toLowerCase() === q ? 0 : b.title.toLowerCase().startsWith(q) ? 1 : 2;
    return an - bn || a.path.length - b.path.length || (a.size || 0) - (b.size || 0);
  });
  return { results: matches.slice(0, max), sources, rateLimited };
}

/**
 * Fetch one .nbt file into a local workspace path. The caller installs it through the bridge.
 */
export async function downloadBlueprint ({ url, repo, filePath, branch, sha, name, destDir, timeoutSeconds = 30 } = {}) {
  let targetUrl = url;
  let suggested = name;
  let github = null;
  if (url) {
    try {
      const u = new URL(url);
      const gh = /^raw\.githubusercontent\.com$/i.test(u.hostname)
        ? u.pathname.split('/').filter(Boolean)
        : null;
      if (gh && gh.length >= 4) github = { repo: `${gh[0]}/${gh[1]}`, branch: gh[2], filePath: gh.slice(3).join('/') };
    } catch { /* handled below */ }
  }
  if (!github && !targetUrl) {
    if (!repo || !filePath) throw new Error('url or repo+path is required');
    github = { repo, branch: branch || 'main', filePath };
  }
  let buf;
  if (github) {
    // raw.githubusercontent.com is often intercepted by a TLS proxy in this environment. GitHub's
    // REST API is reachable, so fetch the file as base64 there and fall back to the contents API.
    const apiBase = `https://api.github.com/repos/${github.repo}`;
    const headers = ghHeaders();
    let r;
    if (sha) {
      r = await fetch(`${apiBase}/git/blobs/${encodeURIComponent(sha)}`, { headers, signal: AbortSignal.timeout(timeoutSeconds * 1000) });
    } else {
      r = await fetch(`${apiBase}/contents/${github.filePath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(github.branch || 'main')}`, { headers, signal: AbortSignal.timeout(timeoutSeconds * 1000) });
    }
    if (!r.ok) throw new Error(`download_http_${r.status}`);
    const j = await r.json();
    if (j.encoding !== 'base64' || typeof j.content !== 'string') throw new Error('github_content_not_base64');
    buf = Buffer.from(j.content.replace(/\s+/g, ''), 'base64');
    suggested = suggested || github.filePath.split('/').pop();
    targetUrl = `https://github.com/${github.repo}/blob/${github.branch || 'main'}/${github.filePath}`;
  } else {
    let parsed;
    try { parsed = new URL(targetUrl); } catch { throw new Error('invalid_url'); }
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('only_http_url');
    const timeoutMs = Math.max(5, Math.min(120, Number(timeoutSeconds) || 30)) * 1000;
    const r = await fetch(parsed, {
      headers: { 'user-agent': 'zff-mc-schematic-download/1.0', accept: '*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) throw new Error(`download_http_${r.status}`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > 32 * 1024 * 1024) throw new Error('schematic_too_large');
    buf = Buffer.from(await r.arrayBuffer());
  }
  if (buf.length < 16) throw new Error('schematic_too_small');
  if (buf.length > 32 * 1024 * 1024) throw new Error('schematic_too_large');
  const gzip = buf[0] === 0x1f && buf[1] === 0x8b;
  if (!gzip && buf[0] !== 0x0a) throw new Error('not_a_gzip_nbt_schematic');
  await fsp.mkdir(destDir, { recursive: true });
  const safe = sanitizeName(suggested || path.basename(targetUrl) || 'blueprint.nbt');
  const out = path.join(destDir, safe);
  await fsp.writeFile(out, buf);
  return { path: out, name: safe, bytes: buf.length, gzip, url: targetUrl };
}

export function sanitizeName (name) {
  let s = path.basename(String(name || 'blueprint.nbt')).replace(/[^\w.\- ()]+/g, '_').trim();
  if (!s) s = 'blueprint.nbt';
  if (!/\.nbt$/i.test(s)) s += '.nbt';
  return s.slice(0, 120);
}
