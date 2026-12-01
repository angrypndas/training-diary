import {
  GIST_FILENAME,
  loadSyncConfig,
  clearSyncConfig,
  normalizeEntry,
  mergeEntries,
  serializeDiaryPayload,
  parseDiaryPayload,
  connectAndSync,
  syncWithGist,
} from './sync.js';

/* ==========================================================================
   Storage Keys & State
   ========================================================================== */

const KEYS = {
  ENTRIES: 'td_entries_v1',
  THEME: 'td_theme_v1',
  FONT: 'td_font_v1',
  VIEW_MODE: 'td_view_mode_v1',
};

const state = {
  entries: [],           // includes tombstones (deleted: true) for cross-device sync
  filter: 'all',         // 'all' | 'group' | 'private'
  search: '',
  viewMode: 'compact',   // 'compact' | 'full'
  theme: 'light',        // 'light' | 'dark'
  font: 'serif',         // 'serif' | 'sans' | 'mono'

  // Active overlays
  readerEntryId: null,
  editingEntryId: null,
  composerType: 'group',
  pendingDeleteId: null,
  lastDeletedSnapshot: null,

  // Sync runtime state
  syncConfig: null,
  syncStatus: 'idle',    // 'idle' | 'synced' | 'syncing' | 'pending' | 'offline' | 'error'
  syncError: '',
  syncInFlight: false,
  syncQueued: false,
  syncDebounceTimer: null,
};

/* ==========================================================================
   DOM References
   ========================================================================== */

const el = {
  themeMeta: document.getElementById('theme-color-meta'),
  offlinePill: document.getElementById('offline-pill'),

  // Header buttons
  btnSync: document.getElementById('btn-sync'),
  syncDot: document.getElementById('sync-dot'),
  btnFontSwitcher: document.getElementById('btn-font-switcher'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  iconSun: document.getElementById('icon-sun'),
  iconMoon: document.getElementById('icon-moon'),

  // Font popover
  fontPopover: document.getElementById('font-popover'),
  fontOptions: Array.from(document.querySelectorAll('[data-font-choice]')),

  // Controls
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  filterBtns: Array.from(document.querySelectorAll('[data-filter]')),
  countAll: document.getElementById('count-all'),
  countGroup: document.getElementById('count-group'),
  countPrivate: document.getElementById('count-private'),
  viewBtns: Array.from(document.querySelectorAll('[data-view-mode]')),

  // Feed
  entriesList: document.getElementById('entries-list'),
  emptyState: document.getElementById('empty-state'),
  emptyTitle: document.getElementById('empty-title'),
  emptyDesc: document.getElementById('empty-desc'),
  btnEmptyAction: document.getElementById('btn-empty-action'),
  btnNewEntry: document.getElementById('btn-new-entry'),

  // Reader
  readerOverlay: document.getElementById('reader-overlay'),
  readerScroll: document.getElementById('reader-scroll'),
  btnReaderClose: document.getElementById('btn-reader-close'),
  btnReaderFont: document.getElementById('btn-reader-font'),
  btnReaderEdit: document.getElementById('btn-reader-edit'),
  btnReaderDelete: document.getElementById('btn-reader-delete'),
  readerBadge: document.getElementById('reader-badge'),
  readerDate: document.getElementById('reader-date'),
  readerBody: document.getElementById('reader-body'),
  readerMeta: document.getElementById('reader-meta'),
  btnReaderNewer: document.getElementById('btn-reader-newer'),
  btnReaderOlder: document.getElementById('btn-reader-older'),
  readerNewerSub: document.getElementById('reader-newer-sub'),
  readerOlderSub: document.getElementById('reader-older-sub'),
  readerPosition: document.getElementById('reader-position'),

  // Composer
  composerModal: document.getElementById('composer-modal'),
  composerForm: document.getElementById('composer-form'),
  composerTitle: document.getElementById('composer-title'),
  btnComposerCancel: document.getElementById('btn-composer-cancel'),
  btnComposerSave: document.getElementById('btn-composer-save'),
  toggleGroup: document.getElementById('toggle-group'),
  togglePrivate: document.getElementById('toggle-private'),
  entryDateInput: document.getElementById('entry-date-input'),
  entryDateHuman: document.getElementById('entry-date-human'),
  btnDateToday: document.getElementById('btn-date-today'),
  entryNotesInput: document.getElementById('entry-notes-input'),
  composerWordCount: document.getElementById('composer-word-count'),

  // Sync Sheet
  syncModal: document.getElementById('sync-modal'),
  btnSyncClose: document.getElementById('btn-sync-close'),
  syncSetupView: document.getElementById('sync-setup-view'),
  syncConnectForm: document.getElementById('sync-connect-form'),
  syncTokenInput: document.getElementById('sync-token-input'),
  btnToggleTokenVisibility: document.getElementById('btn-toggle-token-visibility'),
  syncSetupError: document.getElementById('sync-setup-error'),
  btnSyncConnect: document.getElementById('btn-sync-connect'),

  syncConnectedView: document.getElementById('sync-connected-view'),
  syncStatusBadge: document.getElementById('sync-status-badge'),
  syncAccountName: document.getElementById('sync-account-name'),
  syncGistLink: document.getElementById('sync-gist-link'),
  syncLastTime: document.getElementById('sync-last-time'),
  syncConnectedError: document.getElementById('sync-connected-error'),
  btnSyncNow: document.getElementById('btn-sync-now'),
  btnSyncDisconnect: document.getElementById('btn-sync-disconnect'),

  btnExportJson: document.getElementById('btn-export-json'),
  btnImportJson: document.getElementById('btn-import-json'),
  importFileInput: document.getElementById('import-file-input'),

  // Confirm Dialog
  confirmModal: document.getElementById('confirm-modal'),
  btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
  btnConfirmDelete: document.getElementById('btn-confirm-delete'),

  // Toast
  toast: document.getElementById('toast'),
  toastMessage: document.getElementById('toast-message'),
  toastAction: document.getElementById('toast-action'),
};

/* ==========================================================================
   Utilities
   ========================================================================== */

function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `td_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return new Date();
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const fmtMonthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fmtShortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fmtWeekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const fmtFullDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});
const fmtHumanDate = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

function formatRelativeTime(iso) {
  if (!iso) return 'Never';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function countWords(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function typeLabel(type) {
  return type === 'private' ? 'Private Lesson' : 'Group Training';
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(container, text, query) {
  container.textContent = '';
  const cleanQuery = (query || '').trim();
  if (!cleanQuery) {
    container.textContent = text;
    return;
  }

  const regex = new RegExp(`(${escapeRegExp(cleanQuery)})`, 'gi');
  const parts = text.split(regex);
  const frag = document.createDocumentFragment();

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (i % 2 === 1) {
      const mark = document.createElement('mark');
      mark.className = 'search-mark';
      mark.textContent = part;
      frag.appendChild(mark);
    } else {
      frag.appendChild(document.createTextNode(part));
    }
  }
  container.appendChild(frag);
}

/* ==========================================================================
   Toast Notifications
   ========================================================================== */

let toastTimer = null;
let toastActionHandler = null;

function showToast(message, options = {}) {
  clearTimeout(toastTimer);
  el.toastMessage.textContent = message;

  if (options.actionLabel && typeof options.onAction === 'function') {
    toastActionHandler = options.onAction;
    el.toastAction.textContent = options.actionLabel;
    el.toastAction.hidden = false;
  } else {
    toastActionHandler = null;
    el.toastAction.hidden = true;
  }

  el.toast.classList.add('is-visible');
  toastTimer = setTimeout(() => {
    hideToast();
  }, options.duration || (options.actionLabel ? 5000 : 2800));
}

function hideToast() {
  clearTimeout(toastTimer);
  el.toast.classList.remove('is-visible');
  toastActionHandler = null;
}

/* ==========================================================================
   Storage & Derived Data
   ========================================================================== */

function loadEntriesFromStorage() {
  try {
    const raw = localStorage.getItem(KEYS.ENTRIES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeEntry).filter(Boolean);
  } catch {
    return [];
  }
}

function persistEntries() {
  localStorage.setItem(KEYS.ENTRIES, JSON.stringify(state.entries));
}

function getActiveEntries() {
  return state.entries
    .filter((entry) => !entry.deleted)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
}

function getVisibleEntries() {
  const active = getActiveEntries();
  const query = state.search.trim().toLowerCase();

  return active.filter((entry) => {
    if (state.filter !== 'all' && entry.type !== state.filter) {
      return false;
    }
    if (!query) return true;

    const fullDate = fmtFullDate.format(parseLocalDate(entry.date)).toLowerCase();
    const label = typeLabel(entry.type).toLowerCase();
    return (
      entry.notes.toLowerCase().includes(query) ||
      entry.date.includes(query) ||
      fullDate.includes(query) ||
      label.includes(query)
    );
  });
}

/* ==========================================================================
   Theme, Font & View Mode
   ========================================================================== */

function applyTheme(theme, persist = true) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  el.themeMeta.setAttribute('content', state.theme === 'dark' ? '#171614' : '#F7F4EE');
  el.iconSun.toggleAttribute('hidden', state.theme !== 'dark');
  el.iconMoon.toggleAttribute('hidden', state.theme === 'dark');
  el.btnThemeToggle.setAttribute(
    'aria-label',
    state.theme === 'dark' ? 'Switch to Warm Paper light mode' : 'Switch to Warm Charcoal dark mode'
  );
  if (persist) {
    localStorage.setItem(KEYS.THEME, state.theme);
  }
}

function applyFont(font, persist = true) {
  const valid = font === 'sans' || font === 'mono' ? font : 'serif';
  state.font = valid;
  document.documentElement.setAttribute('data-font', valid);
  for (const opt of el.fontOptions) {
    opt.setAttribute('aria-checked', String(opt.dataset.fontChoice === valid));
  }
  if (persist) {
    localStorage.setItem(KEYS.FONT, valid);
  }
}

function applyViewMode(mode, persist = true) {
  state.viewMode = mode === 'full' ? 'full' : 'compact';
  el.entriesList.dataset.view = state.viewMode;
  for (const btn of el.viewBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.viewMode === state.viewMode));
  }
  if (persist) {
    localStorage.setItem(KEYS.VIEW_MODE, state.viewMode);
  }
}

function toggleFontPopover(forceOpen) {
  const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : el.fontPopover.hidden;
  el.fontPopover.hidden = !shouldOpen;
  el.btnFontSwitcher.setAttribute('aria-expanded', String(shouldOpen));
}

/* ==========================================================================
   Feed Rendering
   ========================================================================== */

function renderFeed() {
  const active = getActiveEntries();
  const groupCount = active.filter((e) => e.type === 'group').length;
  const privateCount = active.filter((e) => e.type === 'private').length;

  el.countAll.textContent = String(active.length);
  el.countGroup.textContent = String(groupCount);
  el.countPrivate.textContent = String(privateCount);

  for (const btn of el.filterBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filter === state.filter));
  }

  const visible = getVisibleEntries();
  el.entriesList.innerHTML = '';

  if (visible.length === 0) {
    el.emptyState.hidden = false;
    if (active.length === 0) {
      el.emptyTitle.textContent = 'Your training log starts here';
      el.emptyDesc.textContent =
        'Capture notes from group training and private lessons. Everything works offline and syncs privately through your own GitHub Gist.';
      el.btnEmptyAction.textContent = 'New Entry';
      el.btnEmptyAction.dataset.action = 'new';
    } else {
      el.emptyTitle.textContent = 'No matching entries';
      el.emptyDesc.textContent = state.search.trim()
        ? `Nothing matched "${state.search.trim()}". Try a different word or clear your filters.`
        : `You haven't logged any ${state.filter === 'private' ? 'private lessons' : 'group training sessions'} yet.`;
      el.btnEmptyAction.textContent = state.search.trim() ? 'Clear Search & Filters' : 'New Entry';
      el.btnEmptyAction.dataset.action = state.search.trim() ? 'reset' : 'new';
    }
    return;
  }

  el.emptyState.hidden = true;

  // Group entries by Year-Month for calm chronological rhythm
  const groups = new Map();
  for (const entry of visible) {
    const d = parseLocalDate(entry.date);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!groups.has(key)) {
      groups.set(key, { label: fmtMonthYear.format(d), items: [] });
    }
    groups.get(key).items.push(entry);
  }

  const frag = document.createDocumentFragment();
  const currentYear = new Date().getFullYear();

  for (const group of groups.values()) {
    const section = document.createElement('section');
    section.className = 'month-group';

    const heading = document.createElement('h2');
    heading.className = 'month-heading';
    heading.textContent = group.label;
    section.appendChild(heading);

    const listWrap = document.createElement('div');
    listWrap.className = 'month-entries';

    for (const entry of group.items) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'entry-card';
      card.dataset.entryId = entry.id;

      const meta = document.createElement('div');
      meta.className = 'entry-card-meta';

      const d = parseLocalDate(entry.date);
      const dateEl = document.createElement('span');
      dateEl.className = 'entry-date';
      const dateLabel =
        d.getFullYear() === currentYear
          ? fmtShortDate.format(d)
          : `${fmtShortDate.format(d)}, ${d.getFullYear()}`;
      dateEl.textContent = dateLabel;

      const weekdayEl = document.createElement('span');
      weekdayEl.className = 'entry-weekday';
      weekdayEl.textContent = fmtWeekdayShort.format(d);
      dateEl.appendChild(weekdayEl);

      const badge = document.createElement('span');
      badge.className = `type-badge type-${entry.type}`;
      badge.textContent = typeLabel(entry.type);

      meta.appendChild(dateEl);
      meta.appendChild(badge);

      const body = document.createElement('div');
      body.className = 'entry-body';
      renderHighlightedText(body, entry.notes, state.search);

      card.appendChild(meta);
      card.appendChild(body);
      listWrap.appendChild(card);
    }

    section.appendChild(listWrap);
    frag.appendChild(section);
  }

  el.entriesList.appendChild(frag);
}

/* ==========================================================================
   Distraction-Free Reader
   ========================================================================== */

function getReaderSequence() {
  const visible = getVisibleEntries();
  if (state.readerEntryId && visible.some((e) => e.id === state.readerEntryId)) {
    return visible;
  }
  return getActiveEntries();
}

function openReader(entryId) {
  const entry = state.entries.find((e) => e.id === entryId && !e.deleted);
  if (!entry) return;

  state.readerEntryId = entryId;
  renderReader();
  el.readerOverlay.hidden = false;
  updateBodyScrollLock();
  el.readerScroll.scrollTop = 0;
}

function closeReader() {
  state.readerEntryId = null;
  el.readerOverlay.hidden = true;
  toggleFontPopover(false);
  updateBodyScrollLock();
}

function renderReader() {
  if (!state.readerEntryId) return;

  const seq = getReaderSequence();
  const idx = seq.findIndex((e) => e.id === state.readerEntryId);
  if (idx === -1) {
    closeReader();
    return;
  }

  const entry = seq[idx];
  const newer = idx > 0 ? seq[idx - 1] : null;
  const older = idx < seq.length - 1 ? seq[idx + 1] : null;

  el.readerBadge.className = `type-badge type-${entry.type}`;
  el.readerBadge.textContent = typeLabel(entry.type);
  el.readerDate.textContent = fmtFullDate.format(parseLocalDate(entry.date));
  el.readerBody.textContent = entry.notes;

  const words = countWords(entry.notes);
  const metaParts = [`${words} ${words === 1 ? 'word' : 'words'}`];
  if (entry.updatedAt && entry.updatedAt !== entry.createdAt) {
    metaParts.push(`Edited ${formatRelativeTime(entry.updatedAt)}`);
  }
  el.readerMeta.textContent = metaParts.join(' · ');

  // Newer / Older Navigation
  el.btnReaderNewer.disabled = !newer;
  el.readerNewerSub.textContent = newer
    ? fmtShortDate.format(parseLocalDate(newer.date))
    : 'Latest entry';

  el.btnReaderOlder.disabled = !older;
  el.readerOlderSub.textContent = older
    ? fmtShortDate.format(parseLocalDate(older.date))
    : 'Oldest entry';

  el.readerPosition.textContent = `${idx + 1} / ${seq.length}`;
}

function navigateReader(direction) {
  if (!state.readerEntryId) return;
  const seq = getReaderSequence();
  const idx = seq.findIndex((e) => e.id === state.readerEntryId);
  if (idx === -1) return;

  const targetIdx = direction === 'newer' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= seq.length) return;

  state.readerEntryId = seq[targetIdx].id;
  renderReader();
  el.readerScroll.scrollTop = 0;
}

/* ==========================================================================
   Composer / Editor Sheet
   ========================================================================== */

function setComposerType(type) {
  state.composerType = type === 'private' ? 'private' : 'group';
  el.toggleGroup.setAttribute('aria-pressed', String(state.composerType === 'group'));
  el.togglePrivate.setAttribute('aria-pressed', String(state.composerType === 'private'));
}

function updateComposerDateDisplay() {
  const val = el.entryDateInput.value;
  if (val && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    el.entryDateHuman.textContent = fmtHumanDate.format(parseLocalDate(val));
  } else {
    el.entryDateHuman.textContent = '';
  }
}

function updateComposerWordCount() {
  const words = countWords(el.entryNotesInput.value);
  el.composerWordCount.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
}

function openComposer(entryId = null) {
  toggleFontPopover(false);
  state.editingEntryId = entryId;

  if (entryId) {
    const existing = state.entries.find((e) => e.id === entryId && !e.deleted);
    if (!existing) return;
    el.composerTitle.textContent = 'Edit Entry';
    setComposerType(existing.type);
    el.entryDateInput.value = existing.date;
    el.entryNotesInput.value = existing.notes;
  } else {
    el.composerTitle.textContent = 'New Entry';
    const defaultType = state.filter === 'private' ? 'private' : 'group';
    setComposerType(defaultType);
    el.entryDateInput.value = getTodayDateString();
    el.entryNotesInput.value = '';
  }

  updateComposerDateDisplay();
  updateComposerWordCount();
  el.composerModal.hidden = false;
  updateBodyScrollLock();

  requestAnimationFrame(() => {
    el.entryNotesInput.focus();
    const len = el.entryNotesInput.value.length;
    el.entryNotesInput.setSelectionRange(len, len);
  });
}

function closeComposer() {
  state.editingEntryId = null;
  el.composerModal.hidden = true;
  updateBodyScrollLock();
}

function saveComposerEntry() {
  const notes = el.entryNotesInput.value.trim();
  const date = el.entryDateInput.value || getTodayDateString();

  if (!notes) {
    showToast('Write a quick note before saving.');
    el.entryNotesInput.focus();
    return;
  }

  const now = new Date().toISOString();

  if (state.editingEntryId) {
    const idx = state.entries.findIndex((e) => e.id === state.editingEntryId);
    if (idx !== -1) {
      state.entries[idx] = {
        ...state.entries[idx],
        type: state.composerType,
        date,
        notes,
        updatedAt: now,
        deleted: false,
      };
    }
    persistEntries();
    renderFeed();
    if (state.readerEntryId === state.editingEntryId) {
      renderReader();
    }
    closeComposer();
    showToast('Entry updated');
    scheduleAutoSync();
    return;
  }

  const newEntry = {
    id: generateId(),
    type: state.composerType,
    date,
    notes,
    createdAt: now,
    updatedAt: now,
    deleted: false,
  };

  state.entries.unshift(newEntry);
  persistEntries();
  renderFeed();
  closeComposer();
  showToast('Entry saved');
  scheduleAutoSync();
}

/* ==========================================================================
   Deletion & Undo
   ========================================================================== */

function requestDeleteEntry(entryId) {
  state.pendingDeleteId = entryId;
  el.confirmModal.hidden = false;
  updateBodyScrollLock();
}

function closeConfirmModal() {
  state.pendingDeleteId = null;
  el.confirmModal.hidden = true;
  updateBodyScrollLock();
}

function confirmDeleteEntry() {
  const id = state.pendingDeleteId;
  if (!id) return;

  const idx = state.entries.findIndex((e) => e.id === id);
  if (idx === -1) {
    closeConfirmModal();
    return;
  }

  const seqBefore = state.readerEntryId === id ? getReaderSequence() : [];
  const readerIdxBefore = seqBefore.findIndex((e) => e.id === id);

  state.lastDeletedSnapshot = { ...state.entries[idx] };
  state.entries[idx] = {
    ...state.entries[idx],
    deleted: true,
    updatedAt: new Date().toISOString(),
  };

  persistEntries();
  closeConfirmModal();
  renderFeed();

  // If deleted from inside the reader, advance smoothly to adjacent entry or close
  if (state.readerEntryId === id) {
    const remaining = seqBefore.filter((e) => e.id !== id);
    if (remaining.length === 0) {
      closeReader();
    } else {
      const nextIdx = Math.min(readerIdxBefore, remaining.length - 1);
      state.readerEntryId = remaining[nextIdx].id;
      renderReader();
    }
  }

  showToast('Entry deleted', {
    actionLabel: 'Undo',
    onAction: undoLastDelete,
  });
  scheduleAutoSync();
}

function undoLastDelete() {
  const snapshot = state.lastDeletedSnapshot;
  if (!snapshot) return;

  const idx = state.entries.findIndex((e) => e.id === snapshot.id);
  const restored = {
    ...snapshot,
    deleted: false,
    updatedAt: new Date().toISOString(),
  };

  if (idx !== -1) {
    state.entries[idx] = restored;
  } else {
    state.entries.unshift(restored);
  }

  state.lastDeletedSnapshot = null;
  persistEntries();
  renderFeed();
  if (state.readerEntryId) {
    renderReader();
  }
  showToast('Entry restored');
  scheduleAutoSync();
}

/* ==========================================================================
   Private GitHub Gist Cross-Device Sync
   ========================================================================== */

function setSyncStatus(status, errorMessage = '') {
  state.syncStatus = status;
  state.syncError = errorMessage;
  el.syncDot.dataset.status = status;
  renderSyncSheet();
}

function renderSyncSheet() {
  const cfg = state.syncConfig;
  const isConnected = Boolean(cfg && cfg.token);

  el.syncSetupView.hidden = isConnected;
  el.syncConnectedView.hidden = !isConnected;

  if (!isConnected) {
    if (state.syncError) {
      el.syncSetupError.textContent = state.syncError;
      el.syncSetupError.hidden = false;
    } else {
      el.syncSetupError.hidden = true;
    }
    return;
  }

  const labelMap = {
    idle: 'Ready',
    synced: 'Synced',
    syncing: 'Syncing…',
    pending: 'Pending sync',
    offline: 'Offline — queued',
    error: 'Sync error',
  };

  el.syncStatusBadge.dataset.status = state.syncStatus;
  el.syncStatusBadge.textContent = labelMap[state.syncStatus] || 'Ready';
  el.syncAccountName.textContent = cfg.username ? `@${cfg.username.replace(/^@/, '')}` : 'Connected';
  el.syncGistLink.textContent = GIST_FILENAME;
  el.syncGistLink.href = cfg.gistUrl || (cfg.gistId ? `https://gist.github.com/${cfg.gistId}` : '#');
  el.syncLastTime.textContent = formatRelativeTime(cfg.lastSyncedAt);

  if (state.syncError) {
    el.syncConnectedError.textContent = state.syncError;
    el.syncConnectedError.hidden = false;
  } else {
    el.syncConnectedError.hidden = true;
  }

  el.btnSyncNow.disabled = state.syncInFlight || !navigator.onLine;
  el.btnSyncNow.textContent = state.syncInFlight ? 'Syncing…' : 'Sync Now';
}

function openSyncModal() {
  toggleFontPopover(false);
  if (!state.syncConfig) {
    el.syncSetupError.hidden = true;
    state.syncError = '';
  }
  renderSyncSheet();
  el.syncModal.hidden = false;
  updateBodyScrollLock();
}

function closeSyncModal() {
  el.syncModal.hidden = true;
  updateBodyScrollLock();
}

async function handleSyncConnect(e) {
  e.preventDefault();
  const token = el.syncTokenInput.value.trim();
  if (!token) {
    state.syncError = 'Please enter a GitHub Personal Access Token with the "gist" scope.';
    renderSyncSheet();
    el.syncTokenInput.focus();
    return;
  }

  el.btnSyncConnect.disabled = true;
  el.btnSyncConnect.textContent = 'Connecting…';
  state.syncError = '';
  el.syncSetupError.hidden = true;
  setSyncStatus('syncing');

  try {
    const result = await connectAndSync(token, state.entries);
    state.syncConfig = result.config;
    state.entries = result.entries;
    persistEntries();
    renderFeed();
    if (state.readerEntryId) renderReader();

    el.syncTokenInput.value = '';
    setSyncStatus('synced');
    showToast(
      result.createdNew
        ? 'Created private Gist & synced'
        : 'Discovered private Gist & synced'
    );
  } catch (err) {
    setSyncStatus('idle', err.message || 'Could not connect to GitHub.');
  } finally {
    el.btnSyncConnect.disabled = false;
    el.btnSyncConnect.textContent = 'Connect & Sync';
  }
}

async function runSync({ manual = false } = {}) {
  if (!state.syncConfig) return;

  if (!navigator.onLine) {
    setSyncStatus('offline');
    if (manual) showToast('Offline — changes will sync automatically when reconnected');
    return;
  }

  if (state.syncInFlight) {
    state.syncQueued = true;
    return;
  }

  state.syncInFlight = true;
  setSyncStatus('syncing');

  try {
    const result = await syncWithGist(state.entries);
    if (result) {
      state.syncConfig = result.config;
      if (result.changedLocally) {
        state.entries = result.entries;
        persistEntries();
        renderFeed();
        if (state.readerEntryId) renderReader();
      }
      setSyncStatus('synced');
      if (manual) showToast('Synced with private GitHub Gist');
    }
  } catch (err) {
    if (err.code === 'OFFLINE' || err.code === 'NETWORK_ERROR') {
      setSyncStatus('offline');
      if (manual) showToast('Offline — saved locally');
    } else {
      setSyncStatus('error', err.message || 'Sync failed.');
      if (manual) showToast('Sync failed — open Sync settings for details');
    }
  } finally {
    state.syncInFlight = false;
    renderSyncSheet();
    if (state.syncQueued) {
      state.syncQueued = false;
      runSync({ manual: false });
    }
  }
}

function scheduleAutoSync() {
  if (!state.syncConfig) return;
  clearTimeout(state.syncDebounceTimer);
  if (!navigator.onLine) {
    setSyncStatus('offline');
    return;
  }
  setSyncStatus('pending');
  state.syncDebounceTimer = setTimeout(() => {
    runSync({ manual: false });
  }, 1400);
}

function handleDisconnectSync() {
  clearTimeout(state.syncDebounceTimer);
  clearSyncConfig();
  state.syncConfig = null;
  setSyncStatus('idle', '');
  showToast('Disconnected from GitHub Gist');
}

/* ==========================================================================
   Local JSON Export / Import
   ========================================================================== */

function exportBackupJson() {
  const activeOnly = getActiveEntries();
  const content = serializeDiaryPayload(activeOnly);
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `training-diary-backup-${getTodayDateString()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Exported JSON backup');
}

async function importBackupJson(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const imported = parseDiaryPayload(text);
    if (imported.length === 0) {
      showToast('No entries found in that JSON file');
      return;
    }
    const beforeCount = getActiveEntries().length;
    state.entries = mergeEntries(state.entries, imported);
    persistEntries();
    renderFeed();
    const afterCount = getActiveEntries().length;
    const added = Math.max(0, afterCount - beforeCount);
    showToast(added > 0 ? `Imported ${added} new ${added === 1 ? 'entry' : 'entries'}` : 'Backup merged');
    scheduleAutoSync();
  } catch {
    showToast('Invalid JSON backup file');
  } finally {
    el.importFileInput.value = '';
  }
}

/* ==========================================================================
   Online / Offline & Scroll Lock
   ========================================================================== */

function updateOnlineIndicator() {
  const online = navigator.onLine !== false;
  el.offlinePill.hidden = online;
  if (!online && state.syncConfig) {
    setSyncStatus('offline');
  } else if (online && state.syncConfig && (state.syncStatus === 'offline' || state.syncStatus === 'pending')) {
    runSync({ manual: false });
  }
}

function updateBodyScrollLock() {
  const locked =
    !el.readerOverlay.hidden ||
    !el.composerModal.hidden ||
    !el.syncModal.hidden ||
    !el.confirmModal.hidden;
  document.body.classList.toggle('no-scroll', locked);
}

/* ==========================================================================
   Event Binding
   ========================================================================== */

function bindEvents() {
  // Theme toggle
  el.btnThemeToggle.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  // Aa Font switcher (from header & reader)
  const handleFontToggleClick = (e) => {
    e.stopPropagation();
    toggleFontPopover();
  };
  el.btnFontSwitcher.addEventListener('click', handleFontToggleClick);
  el.btnReaderFont.addEventListener('click', handleFontToggleClick);

  for (const opt of el.fontOptions) {
    opt.addEventListener('click', () => {
      applyFont(opt.dataset.fontChoice);
      toggleFontPopover(false);
    });
  }

  document.addEventListener('click', (e) => {
    if (
      !el.fontPopover.hidden &&
      !el.fontPopover.contains(e.target) &&
      !el.btnFontSwitcher.contains(e.target) &&
      !el.btnReaderFont.contains(e.target)
    ) {
      toggleFontPopover(false);
    }
  });

  // Search
  el.searchInput.addEventListener('input', () => {
    state.search = el.searchInput.value;
    el.searchClear.hidden = !state.search;
    renderFeed();
  });

  el.searchClear.addEventListener('click', () => {
    state.search = '';
    el.searchInput.value = '';
    el.searchClear.hidden = true;
    renderFeed();
    el.searchInput.focus();
  });

  // Filters (All / Group / Private)
  for (const btn of el.filterBtns) {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      renderFeed();
    });
  }

  // Compact / Full-text reading mode
  for (const btn of el.viewBtns) {
    btn.addEventListener('click', () => {
      applyViewMode(btn.dataset.viewMode);
    });
  }

  // Entry card click -> Open Distraction-Free Reader
  el.entriesList.addEventListener('click', (e) => {
    const card = e.target.closest('.entry-card');
    if (card && card.dataset.entryId) {
      openReader(card.dataset.entryId);
    }
  });

  // Empty state CTA & Floating New Entry button
  el.btnEmptyAction.addEventListener('click', () => {
    if (el.btnEmptyAction.dataset.action === 'reset') {
      state.search = '';
      state.filter = 'all';
      el.searchInput.value = '';
      el.searchClear.hidden = true;
      renderFeed();
    } else {
      openComposer(null);
    }
  });

  el.btnNewEntry.addEventListener('click', () => openComposer(null));

  // Reader actions & Newer/Older navigation
  el.btnReaderClose.addEventListener('click', closeReader);
  el.btnReaderEdit.addEventListener('click', () => {
    if (state.readerEntryId) openComposer(state.readerEntryId);
  });
  el.btnReaderDelete.addEventListener('click', () => {
    if (state.readerEntryId) requestDeleteEntry(state.readerEntryId);
  });
  el.btnReaderNewer.addEventListener('click', () => navigateReader('newer'));
  el.btnReaderOlder.addEventListener('click', () => navigateReader('older'));

  // Reader swipe gestures on mobile
  let touchStartX = 0;
  let touchStartY = 0;
  el.readerScroll.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  el.readerScroll.addEventListener(
    'touchend',
    (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        if (dx > 0) navigateReader('newer');
        else navigateReader('older');
      }
    },
    { passive: true }
  );

  // Composer controls
  el.btnComposerCancel.addEventListener('click', closeComposer);
  el.composerModal.addEventListener('click', (e) => {
    if (e.target === el.composerModal) closeComposer();
  });
  el.toggleGroup.addEventListener('click', () => setComposerType('group'));
  el.togglePrivate.addEventListener('click', () => setComposerType('private'));
  el.entryDateInput.addEventListener('change', updateComposerDateDisplay);
  el.btnDateToday.addEventListener('click', () => {
    el.entryDateInput.value = getTodayDateString();
    updateComposerDateDisplay();
  });
  el.entryNotesInput.addEventListener('input', updateComposerWordCount);
  el.composerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    saveComposerEntry();
  });

  // Sync sheet
  el.btnSync.addEventListener('click', openSyncModal);
  el.btnSyncClose.addEventListener('click', closeSyncModal);
  el.syncModal.addEventListener('click', (e) => {
    if (e.target === el.syncModal) closeSyncModal();
  });
  el.syncConnectForm.addEventListener('submit', handleSyncConnect);
  el.btnToggleTokenVisibility.addEventListener('click', () => {
    const showing = el.syncTokenInput.type === 'text';
    el.syncTokenInput.type = showing ? 'password' : 'text';
    el.btnToggleTokenVisibility.setAttribute('aria-label', showing ? 'Show token' : 'Hide token');
  });
  el.btnSyncNow.addEventListener('click', () => runSync({ manual: true }));
  el.btnSyncDisconnect.addEventListener('click', handleDisconnectSync);

  // Local Export / Import
  el.btnExportJson.addEventListener('click', exportBackupJson);
  el.btnImportJson.addEventListener('click', () => el.importFileInput.click());
  el.importFileInput.addEventListener('change', (e) => {
    importBackupJson(e.target.files && e.target.files[0]);
  });

  // Confirm delete dialog
  el.btnConfirmCancel.addEventListener('click', closeConfirmModal);
  el.confirmModal.addEventListener('click', (e) => {
    if (e.target === el.confirmModal) closeConfirmModal();
  });
  el.btnConfirmDelete.addEventListener('click', confirmDeleteEntry);

  // Toast Undo action
  el.toastAction.addEventListener('click', () => {
    const fn = toastActionHandler;
    hideToast();
    if (fn) fn();
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    // Save shortcut in composer
    if (!el.composerModal.hidden && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      saveComposerEntry();
      return;
    }

    if (e.key === 'Escape') {
      if (!el.fontPopover.hidden) {
        toggleFontPopover(false);
      } else if (!el.confirmModal.hidden) {
        closeConfirmModal();
      } else if (!el.composerModal.hidden) {
        closeComposer();
      } else if (!el.syncModal.hidden) {
        closeSyncModal();
      } else if (!el.readerOverlay.hidden) {
        closeReader();
      }
      return;
    }

    // Reader arrow navigation
    if (
      !el.readerOverlay.hidden &&
      el.composerModal.hidden &&
      el.confirmModal.hidden &&
      el.syncModal.hidden
    ) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateReader('newer');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateReader('older');
      }
      return;
    }

    // Quick search focus with '/'
    if (
      e.key === '/' &&
      el.readerOverlay.hidden &&
      el.composerModal.hidden &&
      el.syncModal.hidden &&
      el.confirmModal.hidden &&
      document.activeElement !== el.searchInput &&
      !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)
    ) {
      e.preventDefault();
      el.searchInput.focus();
    }
  });

  // Online / Offline & Foreground Sync
  window.addEventListener('online', updateOnlineIndicator);
  window.addEventListener('offline', updateOnlineIndicator);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.syncConfig && navigator.onLine) {
      const lastTs = state.syncConfig.lastSyncedAt ? Date.parse(state.syncConfig.lastSyncedAt) : 0;
      if (Date.now() - lastTs > 30_000) {
        runSync({ manual: false });
      }
    }
  });
}

/* ==========================================================================
   Service Worker Registration & App Boot
   ========================================================================== */

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
        // Silently ignore if running under file:// or restricted context
      });
    });
  }
}

function init() {
  // Load persisted preferences
  const savedTheme = localStorage.getItem(KEYS.THEME);
  const prefersDark =
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'), false);

  const savedFont = localStorage.getItem(KEYS.FONT) || 'serif';
  applyFont(savedFont, false);

  const savedView = localStorage.getItem(KEYS.VIEW_MODE) || 'compact';
  applyViewMode(savedView, false);

  // Load entries & sync config
  state.entries = loadEntriesFromStorage();
  state.syncConfig = loadSyncConfig();
  if (state.syncConfig) {
    setSyncStatus(navigator.onLine ? 'synced' : 'offline');
  } else {
    setSyncStatus('idle');
  }

  bindEvents();
  renderFeed();
  updateOnlineIndicator();
  registerServiceWorker();

  // Auto-sync on launch if connected
  if (state.syncConfig && navigator.onLine) {
    runSync({ manual: false });
  }
}

init();
