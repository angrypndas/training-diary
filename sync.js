/**
 * Private GitHub Gist Cross-Device Sync Module
 *
 * Automatically discovers an existing secret Gist containing
 * `training-diary-data.json` or creates a new private (secret) Gist.
 * Uses Last-Write-Wins (LWW) per-entry merging with deletion tombstones
 * so edits and deletions stay consistent across devices.
 */

export const GIST_FILENAME = 'training-diary-data.json';
const GIST_DESCRIPTION = 'Training Diary — Private Sync Data';
const API_BASE = 'https://api.github.com';
const SYNC_STORAGE_KEY = 'td_sync_config_v1';
const MAX_DISCOVERY_PAGES = 10;

export function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.token !== 'string' || !parsed.token.trim()) {
      return null;
    }
    return {
      token: parsed.token.trim(),
      gistId: parsed.gistId || null,
      gistUrl: parsed.gistUrl || null,
      username: parsed.username || null,
      lastSyncedAt: parsed.lastSyncedAt || null,
    };
  } catch {
    return null;
  }
}

export function saveSyncConfig(config) {
  if (!config) {
    localStorage.removeItem(SYNC_STORAGE_KEY);
    return;
  }
  localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(config));
}

export function clearSyncConfig() {
  localStorage.removeItem(SYNC_STORAGE_KEY);
}

/**
 * Normalize a raw entry object into the canonical schema.
 */
export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const now = new Date().toISOString();
  const section = raw.section === 'movements' ? 'movements' : 'diary';
  const type = raw.type === 'private' ? 'private' : 'group';
  const category = raw.category === 'thoughts' ? 'thoughts' : 'feedback';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const pinned = Boolean(raw.pinned);
  const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date)
    ? raw.date
    : now.slice(0, 10);
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;

  return {
    id: String(raw.id),
    section,
    type,
    category,
    title,
    pinned,
    date,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    createdAt,
    updatedAt,
    deleted: Boolean(raw.deleted),
  };
}

/**
 * Bi-directional Last-Write-Wins merge preserving deletion tombstones.
 */
export function mergeEntries(localEntries, remoteEntries) {
  const byId = new Map();

  for (const item of remoteEntries || []) {
    const norm = normalizeEntry(item);
    if (norm) byId.set(norm.id, norm);
  }

  for (const item of localEntries || []) {
    const norm = normalizeEntry(item);
    if (!norm) continue;
    const existing = byId.get(norm.id);
    if (!existing) {
      byId.set(norm.id, norm);
    } else {
      const localTs = norm.updatedAt || norm.createdAt || '';
      const remoteTs = existing.updatedAt || existing.createdAt || '';
      if (localTs >= remoteTs) {
        byId.set(norm.id, norm);
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

function canonicalSignature(entries) {
  return JSON.stringify(
    (entries || [])
      .map(normalizeEntry)
      .filter(Boolean)
      .sort((a, b) => a.id.localeCompare(b.id))
  );
}

export function serializeDiaryPayload(entries) {
  return JSON.stringify(
    {
      version: 1,
      updatedAt: new Date().toISOString(),
      entries: (entries || []).map(normalizeEntry).filter(Boolean),
    },
    null,
    2
  );
}

export function parseDiaryPayload(rawText) {
  if (!rawText || !rawText.trim()) return [];
  const parsed = JSON.parse(rawText);
  if (Array.isArray(parsed)) {
    return parsed.map(normalizeEntry).filter(Boolean);
  }
  if (parsed && Array.isArray(parsed.entries)) {
    return parsed.entries.map(normalizeEntry).filter(Boolean);
  }
  return [];
}

async function githubFetch(path, token, options = {}) {
  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  let res;
  try {
    res = await fetch(url, {
      ...options,
      headers,
      cache: 'no-store',
    });
  } catch {
    const err = new Error('Network unavailable. Changes stay saved locally and will sync when online.');
    err.code = 'NETWORK_ERROR';
    throw err;
  }

  if (!res.ok) {
    let apiMessage = '';
    try {
      const errJson = await res.json();
      apiMessage = errJson && errJson.message ? errJson.message : '';
    } catch {
      // ignore non-JSON body
    }

    const err = new Error(formatGitHubError(res.status, apiMessage));
    err.status = res.status;
    err.code = res.status === 401 ? 'AUTH_ERROR' : res.status === 404 ? 'NOT_FOUND' : 'API_ERROR';
    throw err;
  }

  if (res.status === 204) return null;
  return res.json();
}

function formatGitHubError(status, apiMessage) {
  if (status === 401) {
    return 'GitHub rejected this token. Check that it is valid and has not expired.';
  }
  if (status === 403) {
    if (apiMessage && apiMessage.toLowerCase().includes('rate limit')) {
      return 'GitHub API rate limit reached. Please try syncing again in a few minutes.';
    }
    return 'Permission denied. Make sure your token includes the "gist" scope (Read & Write).';
  }
  if (status === 404) {
    return 'Sync Gist not found on GitHub.';
  }
  return apiMessage ? `GitHub error (${status}): ${apiMessage}` : `GitHub sync failed (HTTP ${status}).`;
}

/**
 * Fetch the authenticated user's login if available.
 */
async function fetchUsername(token) {
  try {
    const user = await githubFetch('/user', token);
    return user && user.login ? user.login : null;
  } catch (err) {
    if (err.status === 401) throw err;
    // Fine-grained tokens with Gist-only permissions may not have /user access
    return null;
  }
}

/**
 * Auto-discover an existing Gist containing `training-diary-data.json`.
 * Prefers a private (secret) Gist if multiple match.
 */
async function discoverSyncGist(token) {
  let publicFallback = null;

  for (let page = 1; page <= MAX_DISCOVERY_PAGES; page++) {
    const gists = await githubFetch(`/gists?per_page=100&page=${page}`, token);
    if (!Array.isArray(gists) || gists.length === 0) break;

    for (const gist of gists) {
      if (gist && gist.files && Object.prototype.hasOwnProperty.call(gist.files, GIST_FILENAME)) {
        if (gist.public === false) {
          return gist;
        }
        if (!publicFallback) {
          publicFallback = gist;
        }
      }
    }

    if (gists.length < 100) break;
  }

  return publicFallback;
}

/**
 * Create a new private (secret) Gist containing `training-diary-data.json`.
 */
async function createPrivateSyncGist(token, entries) {
  const payload = serializeDiaryPayload(entries);
  return githubFetch('/gists', token, {
    method: 'POST',
    body: JSON.stringify({
      description: GIST_DESCRIPTION,
      public: false,
      files: {
        [GIST_FILENAME]: {
          content: payload,
        },
      },
    }),
  });
}

/**
 * Fetch the full Gist object and extract `training-diary-data.json` content.
 */
async function readGistEntries(token, gistId) {
  const gist = await githubFetch(`/gists/${encodeURIComponent(gistId)}`, token);
  const file = gist && gist.files ? gist.files[GIST_FILENAME] : null;

  if (!file) {
    return { gist, entries: [], fileMissing: true };
  }

  let content = file.content || '';
  if (file.truncated && file.raw_url) {
    const rawRes = await fetch(file.raw_url, { cache: 'no-store' });
    if (!rawRes.ok) {
      throw new Error(`Failed to fetch full Gist file (HTTP ${rawRes.status}).`);
    }
    content = await rawRes.text();
  }

  let entries = [];
  try {
    entries = parseDiaryPayload(content);
  } catch {
    throw new Error(`Could not parse ${GIST_FILENAME} from your GitHub Gist.`);
  }

  return { gist, entries, fileMissing: false };
}

/**
 * Update the Gist file with merged diary entries.
 */
async function writeGistEntries(token, gistId, entries) {
  const payload = serializeDiaryPayload(entries);
  return githubFetch(`/gists/${encodeURIComponent(gistId)}`, token, {
    method: 'PATCH',
    body: JSON.stringify({
      files: {
        [GIST_FILENAME]: {
          content: payload,
        },
      },
    }),
  });
}

/**
 * Connect with a new PAT: validates token, discovers or creates
 * the private Gist, merges entries, and persists sync configuration.
 */
export async function connectAndSync(token, localEntries) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new Error('Please paste a GitHub personal access token.');
  }

  const username = await fetchUsername(cleanToken);
  let discovered = await discoverSyncGist(cleanToken);
  let gistId;
  let gistUrl;
  let merged;
  let createdNew = false;

  if (discovered) {
    const { gist, entries: remoteEntries, fileMissing } = await readGistEntries(cleanToken, discovered.id);
    gistId = gist.id;
    gistUrl = gist.html_url;
    merged = mergeEntries(localEntries, remoteEntries);

    if (fileMissing || canonicalSignature(merged) !== canonicalSignature(remoteEntries)) {
      await writeGistEntries(cleanToken, gistId, merged);
    }
  } else {
    merged = mergeEntries(localEntries, []);
    const created = await createPrivateSyncGist(cleanToken, merged);
    gistId = created.id;
    gistUrl = created.html_url;
    createdNew = true;
  }

  const resolvedUser =
    username ||
    (discovered && discovered.owner && discovered.owner.login) ||
    'GitHub Account';

  const config = {
    token: cleanToken,
    gistId,
    gistUrl,
    username: resolvedUser,
    lastSyncedAt: new Date().toISOString(),
  };
  saveSyncConfig(config);

  return { config, entries: merged, createdNew };
}

/**
 * Perform a full bi-directional sync using the saved configuration.
 * Automatically re-discovers or recreates the Gist if the cached ID was deleted.
 */
export async function syncWithGist(localEntries) {
  const config = loadSyncConfig();
  if (!config) {
    return null;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new Error('You are currently offline.');
    err.code = 'OFFLINE';
    throw err;
  }

  let gistId = config.gistId;
  let gistUrl = config.gistUrl;
  let username = config.username;
  let remoteEntries = [];
  let fileMissing = false;
  let needsCreate = false;

  if (gistId) {
    try {
      const read = await readGistEntries(config.token, gistId);
      remoteEntries = read.entries;
      fileMissing = read.fileMissing;
      gistUrl = read.gist.html_url || gistUrl;
      if (!username && read.gist.owner && read.gist.owner.login) {
        username = read.gist.owner.login;
      }
    } catch (err) {
      if (err.code === 'NOT_FOUND') {
        gistId = null;
      } else {
        throw err;
      }
    }
  }

  if (!gistId) {
    const discovered = await discoverSyncGist(config.token);
    if (discovered) {
      const read = await readGistEntries(config.token, discovered.id);
      gistId = read.gist.id;
      gistUrl = read.gist.html_url;
      remoteEntries = read.entries;
      fileMissing = read.fileMissing;
      if (!username && read.gist.owner && read.gist.owner.login) {
        username = read.gist.owner.login;
      }
    } else {
      needsCreate = true;
    }
  }

  const merged = mergeEntries(localEntries, remoteEntries);

  if (needsCreate) {
    const created = await createPrivateSyncGist(config.token, merged);
    gistId = created.id;
    gistUrl = created.html_url;
    if (!username && created.owner && created.owner.login) {
      username = created.owner.login;
    }
  } else if (fileMissing || canonicalSignature(merged) !== canonicalSignature(remoteEntries)) {
    const updated = await writeGistEntries(config.token, gistId, merged);
    gistUrl = updated.html_url || gistUrl;
  }

  const updatedConfig = {
    token: config.token,
    gistId,
    gistUrl,
    username: username || 'GitHub Account',
    lastSyncedAt: new Date().toISOString(),
  };
  saveSyncConfig(updatedConfig);

  return {
    config: updatedConfig,
    entries: merged,
    changedLocally: canonicalSignature(merged) !== canonicalSignature(localEntries),
  };
}
