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

import {
  renderMarkdownToElement,
  markdownToPlainExcerpt,
  hasMarkdownTable,
  buildMarkdownTable,
} from './markdown.js';

/* ==========================================================================
   Storage Keys & State
   ========================================================================== */

const KEYS = {
  ENTRIES: 'td_entries_v1',
  THEME: 'td_theme_v1',
  VIEW_MODE: 'td_view_mode_v1',
  TAB: 'td_tab_v1',
};

const state = {
  entries: [],              // includes tombstones (deleted: true) for cross-device sync
  activeTab: 'diary',       // 'diary' | 'movements'
  filter: 'all',            // Diary session filter: 'all' | 'group' | 'private'
  categoryFilter: 'all',    // Diary kind filter: 'all' | 'feedback' | 'thoughts'
  movementFilter: 'all',    // Movements filter: 'all' | 'pinned'
  search: '',
  viewMode: 'compact',      // 'compact' | 'full'
  theme: 'light',           // 'light' | 'dark'

  // Active overlays
  readerEntryId: null,
  editingEntryId: null,
  composerSection: 'diary', // 'diary' | 'movements'
  composerType: 'group',
  composerCategory: 'feedback',
  composerPinned: false,
  composerPreview: false,
  pendingDeleteId: null,
  lastDeletedSnapshot: null,

  // Table builder state
  tableCols: 3,
  tableRows: 3,
  tableHeaders: ['', '', ''],
  tableCells: [
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
  ],

  // Sync runtime state
  syncConfig: null,
  syncStatus: 'idle',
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
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  iconSun: document.getElementById('icon-sun'),
  iconMoon: document.getElementById('icon-moon'),

  // Tabs
  tabDiary: document.getElementById('tab-diary'),
  tabMovements: document.getElementById('tab-movements'),
  tabCountDiary: document.getElementById('tab-count-diary'),
  tabCountMovements: document.getElementById('tab-count-movements'),

  // Controls
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  diaryFilters: document.getElementById('diary-filters'),
  movementsFilters: document.getElementById('movements-filters'),

  filterBtns: Array.from(document.querySelectorAll('[data-filter]')),
  countAll: document.getElementById('count-all'),
  countGroup: document.getElementById('count-group'),
  countPrivate: document.getElementById('count-private'),

  catFilterBtns: Array.from(document.querySelectorAll('[data-category-filter]')),
  countCatAll: document.getElementById('count-cat-all'),
  countFeedback: document.getElementById('count-feedback'),
  countThoughts: document.getElementById('count-thoughts'),

  movFilterBtns: Array.from(document.querySelectorAll('[data-movement-filter]')),
  countMovAll: document.getElementById('count-mov-all'),
  countMovPinned: document.getElementById('count-mov-pinned'),

  viewBtns: Array.from(document.querySelectorAll('[data-view-mode]')),

  // Feed
  entriesList: document.getElementById('entries-list'),
  emptyState: document.getElementById('empty-state'),
  emptyTitle: document.getElementById('empty-title'),
  emptyDesc: document.getElementById('empty-desc'),
  btnEmptyAction: document.getElementById('btn-empty-action'),
  btnNewEntry: document.getElementById('btn-new-entry'),
  fabLabel: document.getElementById('fab-label'),

  // Reader
  readerOverlay: document.getElementById('reader-overlay'),
  readerScroll: document.getElementById('reader-scroll'),
  btnReaderClose: document.getElementById('btn-reader-close'),
  readerBackLabel: document.getElementById('reader-back-label'),
  btnReaderPin: document.getElementById('btn-reader-pin'),
  btnReaderEdit: document.getElementById('btn-reader-edit'),
  btnReaderDelete: document.getElementById('btn-reader-delete'),
  readerBadges: document.getElementById('reader-badges'),
  readerHeading: document.getElementById('reader-heading'),
  readerSubdate: document.getElementById('reader-subdate'),
  readerBody: document.getElementById('reader-body'),
  readerMeta: document.getElementById('reader-meta'),
  btnReaderNewer: document.getElementById('btn-reader-newer'),
  btnReaderOlder: document.getElementById('btn-reader-older'),
  readerNewerLabel: document.getElementById('reader-newer-label'),
  readerOlderLabel: document.getElementById('reader-older-label'),
  readerNewerSub: document.getElementById('reader-newer-sub'),
  readerOlderSub: document.getElementById('reader-older-sub'),
  readerPosition: document.getElementById('reader-position'),

  // Composer
  composerModal: document.getElementById('composer-modal'),
  composerForm: document.getElementById('composer-form'),
  composerTitle: document.getElementById('composer-title'),
  btnComposerCancel: document.getElementById('btn-composer-cancel'),
  btnComposerPin: document.getElementById('btn-composer-pin'),
  btnComposerSave: document.getElementById('btn-composer-save'),
  entryTitleInput: document.getElementById('entry-title-input'),
  composerDiaryMeta: document.getElementById('composer-diary-meta'),
  toggleGroup: document.getElementById('toggle-group'),
  togglePrivate: document.getElementById('toggle-private'),
  toggleFeedback: document.getElementById('toggle-feedback'),
  toggleThoughts: document.getElementById('toggle-thoughts'),
  entryDateInput: document.getElementById('entry-date-input'),
  entryDateHuman: document.getElementById('entry-date-human'),
  btnDateToday: document.getElementById('btn-date-today'),
  formatBtns: Array.from(document.querySelectorAll('[data-fmt]')),
  btnInsertTable: document.getElementById('btn-insert-table'),
  btnModeWrite: document.getElementById('btn-mode-write'),
  btnModePreview: document.getElementById('btn-mode-preview'),
  entryNotesInput: document.getElementById('entry-notes-input'),
  composerPreview: document.getElementById('composer-preview'),
  composerWordCount: document.getElementById('composer-word-count'),

  // Table Builder Modal
  tableModal: document.getElementById('table-modal'),
  btnTableCancel: document.getElementById('btn-table-cancel'),
  btnTableConfirm: document.getElementById('btn-table-confirm'),
  btnColsDec: document.getElementById('btn-cols-dec'),
  btnColsInc: document.getElementById('btn-cols-inc'),
  tableColsVal: document.getElementById('table-cols-val'),
  btnRowsDec: document.getElementById('btn-rows-dec'),
  btnRowsInc: document.getElementById('btn-rows-inc'),
  tableRowsVal: document.getElementById('table-rows-val'),
  tableBuilderGrid: document.getElementById('table-builder-grid'),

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
  const plain = markdownToPlainExcerpt(text || '');
  if (!plain.trim()) return 0;
  return plain.trim().split(/\s+/).length;
}

function typeLabel(type) {
  return type === 'private' ? 'Private Lesson' : 'Group Training';
}

function categoryLabel(category) {
  return category === 'thoughts' ? 'Thoughts' : 'Fencing Feedback';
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

function createPinSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const p1 = document.createElementNS(ns, 'path');
  p1.setAttribute('d', 'M12 17v5');
  const p2 = document.createElementNS(ns, 'path');
  p2.setAttribute(
    'd',
    'M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'
  );
  svg.appendChild(p1);
  svg.appendChild(p2);
  return svg;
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

function sortDiaryEntries(list) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
}

function sortMovementEntries(list) {
  return [...list].sort((a, b) => {
    return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
  });
}

function getActiveEntriesForSection(section) {
  const filtered = state.entries.filter((e) => !e.deleted && e.section === section);
  return section === 'movements' ? sortMovementEntries(filtered) : sortDiaryEntries(filtered);
}

function getVisibleEntries() {
  const section = state.activeTab;
  const active = getActiveEntriesForSection(section);
  const query = state.search.trim().toLowerCase();

  const matching = active.filter((entry) => {
    if (section === 'diary') {
      if (state.filter !== 'all' && entry.type !== state.filter) return false;
      if (state.categoryFilter !== 'all' && entry.category !== state.categoryFilter) return false;
    } else {
      if (state.movementFilter === 'pinned' && !entry.pinned) return false;
    }

    if (!query) return true;

    const titleText = (entry.title || '').toLowerCase();
    const notesText = (entry.notes || '').toLowerCase();
    if (titleText.includes(query) || notesText.includes(query)) return true;

    if (section === 'diary') {
      const fullDate = fmtFullDate.format(parseLocalDate(entry.date)).toLowerCase();
      return (
        entry.date.includes(query) ||
        fullDate.includes(query) ||
        typeLabel(entry.type).toLowerCase().includes(query) ||
        categoryLabel(entry.category).toLowerCase().includes(query)
      );
    }

    return 'fencing movement permanent'.includes(query);
  });

  // Always order pinned entries first so reader sequence matches visual order
  const pinned = matching.filter((e) => e.pinned);
  const regular = matching.filter((e) => !e.pinned);
  return [...pinned, ...regular];
}

/* ==========================================================================
   Theme, Tabs & View Mode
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

function applyViewMode(mode, persist = true) {
  state.viewMode = mode === 'full' ? 'full' : 'compact';
  el.entriesList.dataset.view = state.viewMode;
  for (const btn of el.viewBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.viewMode === state.viewMode));
  }
  if (persist) {
    localStorage.setItem(KEYS.VIEW_MODE, state.viewMode);
  }
  renderFeed();
}

function applyTab(tab, persist = true) {
  state.activeTab = tab === 'movements' ? 'movements' : 'diary';
  el.tabDiary.setAttribute('aria-selected', String(state.activeTab === 'diary'));
  el.tabMovements.setAttribute('aria-selected', String(state.activeTab === 'movements'));

  const isMovements = state.activeTab === 'movements';
  el.diaryFilters.hidden = isMovements;
  el.movementsFilters.hidden = !isMovements;
  el.searchInput.placeholder = isMovements
    ? 'Search movements, footwork, cues, tables…'
    : 'Search notes, drills, feedback, dates…';
  el.fabLabel.textContent = isMovements ? 'New Movement' : 'New Entry';
  el.btnNewEntry.setAttribute('aria-label', isMovements ? 'Add permanent fencing movement' : 'Write new diary entry');

  if (persist) {
    localStorage.setItem(KEYS.TAB, state.activeTab);
  }
  renderFeed();
}

/* ==========================================================================
   Feed Rendering
   ========================================================================== */

function createBadgeElement(className, text) {
  const span = document.createElement('span');
  span.className = `type-badge ${className}`;
  span.textContent = text;
  return span;
}

function buildEntryCard(entry, currentYear) {
  const card = document.createElement('div');
  card.className = 'entry-card';
  card.setAttribute('role', 'button');
  card.setAttribute('tabindex', '0');
  card.dataset.entryId = entry.id;

  const top = document.createElement('div');
  top.className = 'entry-card-top';

  const metaLeft = document.createElement('div');
  metaLeft.className = 'entry-card-meta-left';

  if (entry.section === 'movements') {
    const titleEl = document.createElement('h3');
    titleEl.className = 'entry-card-title';
    renderHighlightedText(titleEl, entry.title || 'Untitled Movement', state.search);
    metaLeft.appendChild(titleEl);

    const badges = document.createElement('div');
    badges.className = 'badge-row';
    badges.appendChild(createBadgeElement('type-movement', 'Fencing Movement'));
    if (state.viewMode === 'compact' && hasMarkdownTable(entry.notes)) {
      badges.appendChild(createBadgeElement('badge-table-hint', 'Table'));
    }
    metaLeft.appendChild(badges);
  } else {
    const dateLine = document.createElement('div');
    dateLine.className = 'entry-date-line';

    const d = parseLocalDate(entry.date);
    const dateEl = document.createElement('span');
    dateEl.className = 'entry-date';
    dateEl.textContent =
      d.getFullYear() === currentYear
        ? fmtShortDate.format(d)
        : `${fmtShortDate.format(d)}, ${d.getFullYear()}`;

    const weekdayEl = document.createElement('span');
    weekdayEl.className = 'entry-weekday';
    weekdayEl.textContent = fmtWeekdayShort.format(d);

    dateLine.appendChild(dateEl);
    dateLine.appendChild(weekdayEl);
    metaLeft.appendChild(dateLine);

    if (entry.title) {
      const titleEl = document.createElement('h3');
      titleEl.className = 'entry-card-title';
      renderHighlightedText(titleEl, entry.title, state.search);
      metaLeft.appendChild(titleEl);
    }

    const badges = document.createElement('div');
    badges.className = 'badge-row';
    badges.appendChild(createBadgeElement(`type-${entry.type}`, typeLabel(entry.type)));
    badges.appendChild(createBadgeElement(`cat-${entry.category}`, categoryLabel(entry.category)));
    if (state.viewMode === 'compact' && hasMarkdownTable(entry.notes)) {
      badges.appendChild(createBadgeElement('badge-table-hint', 'Table'));
    }
    metaLeft.appendChild(badges);
  }

  // Independent pin toggle button
  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.className = 'card-pin-btn';
  pinBtn.dataset.pinEntryId = entry.id;
  pinBtn.setAttribute('aria-pressed', String(Boolean(entry.pinned)));
  pinBtn.setAttribute('aria-label', entry.pinned ? 'Unpin entry' : 'Pin entry');
  pinBtn.title = entry.pinned ? 'Unpin' : 'Pin to top';
  pinBtn.appendChild(createPinSvg());

  top.appendChild(metaLeft);
  top.appendChild(pinBtn);

  const body = document.createElement('div');
  body.className = state.viewMode === 'full' ? 'entry-body md-content' : 'entry-body';

  if (state.viewMode === 'compact') {
    const excerpt = markdownToPlainExcerpt(entry.notes);
    renderHighlightedText(body, excerpt, state.search);
  } else {
    renderMarkdownToElement(body, entry.notes, state.search);
  }

  card.appendChild(top);
  card.appendChild(body);
  return card;
}

function renderGroupSection(label, items, currentYear, isPinned = false) {
  const section = document.createElement('section');
  section.className = 'month-group';

  const heading = document.createElement('h2');
  heading.className = isPinned ? 'month-heading is-pinned-heading' : 'month-heading';
  if (isPinned) {
    heading.appendChild(createPinSvg());
  }
  heading.appendChild(document.createTextNode(label));
  section.appendChild(heading);

  const listWrap = document.createElement('div');
  listWrap.className = 'month-entries';
  for (const entry of items) {
    listWrap.appendChild(buildEntryCard(entry, currentYear));
  }
  section.appendChild(listWrap);
  return section;
}

function renderFeed() {
  const diaryActive = getActiveEntriesForSection('diary');
  const movementsActive = getActiveEntriesForSection('movements');

  el.tabCountDiary.textContent = String(diaryActive.length);
  el.tabCountMovements.textContent = String(movementsActive.length);

  // Diary session counts
  const groupCount = diaryActive.filter((e) => e.type === 'group').length;
  const privateCount = diaryActive.filter((e) => e.type === 'private').length;
  el.countAll.textContent = String(diaryActive.length);
  el.countGroup.textContent = String(groupCount);
  el.countPrivate.textContent = String(privateCount);

  // Diary feedback vs thoughts counts (scoped to current session filter)
  const sessionScoped =
    state.filter === 'all' ? diaryActive : diaryActive.filter((e) => e.type === state.filter);
  const feedbackCount = sessionScoped.filter((e) => e.category === 'feedback').length;
  const thoughtsCount = sessionScoped.filter((e) => e.category === 'thoughts').length;
  el.countCatAll.textContent = String(sessionScoped.length);
  el.countFeedback.textContent = String(feedbackCount);
  el.countThoughts.textContent = String(thoughtsCount);

  // Movements counts
  const pinnedMovCount = movementsActive.filter((e) => e.pinned).length;
  el.countMovAll.textContent = String(movementsActive.length);
  el.countMovPinned.textContent = String(pinnedMovCount);

  for (const btn of el.filterBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.filter === state.filter));
  }
  for (const btn of el.catFilterBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.categoryFilter === state.categoryFilter));
  }
  for (const btn of el.movFilterBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.movementFilter === state.movementFilter));
  }

  const visible = getVisibleEntries();
  el.entriesList.innerHTML = '';

  const isMovements = state.activeTab === 'movements';
  const totalInTab = isMovements ? movementsActive.length : diaryActive.length;

  if (visible.length === 0) {
    el.emptyState.hidden = false;
    if (totalInTab === 0) {
      if (isMovements) {
        el.emptyTitle.textContent = 'Permanent fencing movement notes';
        el.emptyDesc.textContent =
          'Build your lasting reference library for footwork, lunges, parries, distance, and bladework—complete with formatting, tables, and pinned favorites.';
        el.btnEmptyAction.textContent = 'New Movement';
        el.btnEmptyAction.dataset.action = 'new';
      } else {
        el.emptyTitle.textContent = 'Your training log starts here';
        el.emptyDesc.textContent =
          'Capture fencing feedback and thoughts from group training and private lessons. Everything works offline and syncs privately through your own GitHub Gist.';
        el.btnEmptyAction.textContent = 'New Entry';
        el.btnEmptyAction.dataset.action = 'new';
      }
    } else {
      el.emptyTitle.textContent = 'No matching entries';
      const hasSearch = Boolean(state.search.trim());
      el.emptyDesc.textContent = hasSearch
        ? `Nothing matched "${state.search.trim()}". Try a different keyword or reset your filters.`
        : 'No entries match your current filter selection.';
      el.btnEmptyAction.textContent = 'Reset Filters';
      el.btnEmptyAction.dataset.action = 'reset';
    }
    return;
  }

  el.emptyState.hidden = true;

  const frag = document.createDocumentFragment();
  const currentYear = new Date().getFullYear();

  const pinnedItems = visible.filter((e) => e.pinned);
  const unpinnedItems = visible.filter((e) => !e.pinned);

  if (pinnedItems.length > 0) {
    frag.appendChild(renderGroupSection('Pinned', pinnedItems, currentYear, true));
  }

  if (unpinnedItems.length > 0) {
    if (isMovements) {
      frag.appendChild(
        renderGroupSection(
          pinnedItems.length > 0 ? 'All Movements' : 'Permanent Reference',
          unpinnedItems,
          currentYear,
          false
        )
      );
    } else {
      const groups = new Map();
      for (const entry of unpinnedItems) {
        const d = parseLocalDate(entry.date);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (!groups.has(key)) {
          groups.set(key, { label: fmtMonthYear.format(d), items: [] });
        }
        groups.get(key).items.push(entry);
      }

      for (const group of groups.values()) {
        frag.appendChild(renderGroupSection(group.label, group.items, currentYear, false));
      }
    }
  }

  el.entriesList.appendChild(frag);
}

/* ==========================================================================
   Pinning Helper (Works Across Both Tabs)
   ========================================================================== */

function togglePinEntry(entryId) {
  const idx = state.entries.findIndex((e) => e.id === entryId && !e.deleted);
  if (idx === -1) return;

  const nextPinned = !state.entries[idx].pinned;
  state.entries[idx] = {
    ...state.entries[idx],
    pinned: nextPinned,
    updatedAt: new Date().toISOString(),
  };

  persistEntries();
  renderFeed();
  if (state.readerEntryId) {
    renderReader();
  }
  showToast(nextPinned ? 'Pinned to top' : 'Unpinned');
  scheduleAutoSync();
}

/* ==========================================================================
   Distraction-Free Reader
   ========================================================================== */

function getReaderSequence() {
  const visible = getVisibleEntries();
  if (state.readerEntryId && visible.some((e) => e.id === state.readerEntryId)) {
    return visible;
  }
  const entry = state.entries.find((e) => e.id === state.readerEntryId && !e.deleted);
  const section = entry ? entry.section : state.activeTab;
  const all = getActiveEntriesForSection(section);
  return [...all.filter((e) => e.pinned), ...all.filter((e) => !e.pinned)];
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
  const isMovement = entry.section === 'movements';
  const newer = idx > 0 ? seq[idx - 1] : null;
  const older = idx < seq.length - 1 ? seq[idx + 1] : null;

  el.readerBackLabel.textContent = isMovement ? 'Movements' : 'Diary';
  el.btnReaderPin.setAttribute('aria-pressed', String(Boolean(entry.pinned)));
  el.btnReaderPin.setAttribute('aria-label', entry.pinned ? 'Unpin entry' : 'Pin entry');
  el.btnReaderPin.title = entry.pinned ? 'Unpin' : 'Pin to top';

  // Badges
  el.readerBadges.innerHTML = '';
  if (isMovement) {
    el.readerBadges.appendChild(createBadgeElement('type-movement', 'Fencing Movement'));
  } else {
    el.readerBadges.appendChild(createBadgeElement(`type-${entry.type}`, typeLabel(entry.type)));
    el.readerBadges.appendChild(createBadgeElement(`cat-${entry.category}`, categoryLabel(entry.category)));
  }

  // Heading & subdate
  if (isMovement) {
    el.readerHeading.textContent = entry.title || 'Untitled Movement';
    el.readerSubdate.textContent = `Permanent note · Updated ${formatRelativeTime(entry.updatedAt)}`;
    el.readerSubdate.hidden = false;
  } else if (entry.title) {
    el.readerHeading.textContent = entry.title;
    el.readerSubdate.textContent = fmtFullDate.format(parseLocalDate(entry.date));
    el.readerSubdate.hidden = false;
  } else {
    el.readerHeading.textContent = fmtFullDate.format(parseLocalDate(entry.date));
    el.readerSubdate.hidden = true;
  }

  // Rich Markdown & Table body
  renderMarkdownToElement(el.readerBody, entry.notes);

  const words = countWords(entry.notes);
  const metaParts = [`${words} ${words === 1 ? 'word' : 'words'}`];
  if (entry.pinned) metaParts.push('Pinned');
  if (!isMovement && entry.updatedAt && entry.updatedAt !== entry.createdAt) {
    metaParts.push(`Edited ${formatRelativeTime(entry.updatedAt)}`);
  }
  el.readerMeta.textContent = metaParts.join(' · ');

  // Navigation bar
  el.readerNewerLabel.textContent = isMovement ? 'Previous' : 'Newer';
  el.readerOlderLabel.textContent = isMovement ? 'Next' : 'Older';

  el.btnReaderNewer.disabled = !newer;
  el.readerNewerSub.textContent = newer
    ? isMovement
      ? newer.title || 'Untitled'
      : newer.title || fmtShortDate.format(parseLocalDate(newer.date))
    : isMovement
      ? 'First movement'
      : 'Latest entry';

  el.btnReaderOlder.disabled = !older;
  el.readerOlderSub.textContent = older
    ? isMovement
      ? older.title || 'Untitled'
      : older.title || fmtShortDate.format(parseLocalDate(older.date))
    : isMovement
      ? 'Last movement'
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
   Composer / Editor Sheet & Rich Text Formatting
   ========================================================================== */

function setComposerType(type) {
  state.composerType = type === 'private' ? 'private' : 'group';
  el.toggleGroup.setAttribute('aria-pressed', String(state.composerType === 'group'));
  el.togglePrivate.setAttribute('aria-pressed', String(state.composerType === 'private'));
}

function setComposerCategory(category) {
  state.composerCategory = category === 'thoughts' ? 'thoughts' : 'feedback';
  el.toggleFeedback.setAttribute('aria-pressed', String(state.composerCategory === 'feedback'));
  el.toggleThoughts.setAttribute('aria-pressed', String(state.composerCategory === 'thoughts'));
}

function setComposerPinned(pinned) {
  state.composerPinned = Boolean(pinned);
  el.btnComposerPin.setAttribute('aria-pressed', String(state.composerPinned));
  el.btnComposerPin.setAttribute('aria-label', state.composerPinned ? 'Unpin entry' : 'Pin entry');
}

function setComposerPreviewMode(showPreview) {
  state.composerPreview = Boolean(showPreview);
  el.btnModeWrite.setAttribute('aria-pressed', String(!state.composerPreview));
  el.btnModePreview.setAttribute('aria-pressed', String(state.composerPreview));
  el.entryNotesInput.hidden = state.composerPreview;
  el.composerPreview.hidden = !state.composerPreview;

  if (state.composerPreview) {
    const val = el.entryNotesInput.value;
    if (!val.trim()) {
      el.composerPreview.innerHTML = '';
      const empty = document.createElement('p');
      empty.className = 'composer-preview-empty';
      empty.textContent = 'Nothing to preview yet.';
      el.composerPreview.appendChild(empty);
    } else {
      renderMarkdownToElement(el.composerPreview, val);
    }
  } else {
    el.entryNotesInput.focus();
  }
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
  state.editingEntryId = entryId;
  setComposerPreviewMode(false);

  if (entryId) {
    const existing = state.entries.find((e) => e.id === entryId && !e.deleted);
    if (!existing) return;
    state.composerSection = existing.section;
    el.composerTitle.textContent =
      existing.section === 'movements' ? 'Edit Movement' : 'Edit Entry';
    el.entryTitleInput.value = existing.title || '';
    setComposerType(existing.type);
    setComposerCategory(existing.category);
    setComposerPinned(existing.pinned);
    el.entryDateInput.value = existing.date;
    el.entryNotesInput.value = existing.notes;
  } else {
    state.composerSection = state.activeTab;
    const isMovement = state.composerSection === 'movements';
    el.composerTitle.textContent = isMovement ? 'New Movement' : 'New Entry';
    el.entryTitleInput.value = '';
    setComposerType(state.filter === 'private' ? 'private' : 'group');
    setComposerCategory(state.categoryFilter === 'thoughts' ? 'thoughts' : 'feedback');
    setComposerPinned(isMovement && state.movementFilter === 'pinned');
    el.entryDateInput.value = getTodayDateString();
    el.entryNotesInput.value = '';
  }

  const isMovement = state.composerSection === 'movements';
  el.composerDiaryMeta.hidden = isMovement;
  el.entryTitleInput.placeholder = isMovement
    ? 'Movement name (e.g. Lunge & Recovery, Parry 4 Riposte)…'
    : 'Optional title…';
  el.entryNotesInput.placeholder = isMovement
    ? 'Document mechanics, footwork cues, common mistakes, and drills. Use the toolbar above for headings, lists, or tables.'
    : 'Write your training notes… drills, fencing feedback, thoughts, or insert a table.';

  updateComposerDateDisplay();
  updateComposerWordCount();
  el.composerModal.hidden = false;
  updateBodyScrollLock();

  requestAnimationFrame(() => {
    if (isMovement && !el.entryTitleInput.value.trim()) {
      el.entryTitleInput.focus();
    } else {
      el.entryNotesInput.focus();
      const len = el.entryNotesInput.value.length;
      el.entryNotesInput.setSelectionRange(len, len);
    }
  });
}

function closeComposer() {
  state.editingEntryId = null;
  el.composerModal.hidden = true;
  updateBodyScrollLock();
}

function saveComposerEntry() {
  const isMovement = state.composerSection === 'movements';
  const title = el.entryTitleInput.value.trim();
  const notes = el.entryNotesInput.value.trim();
  const date = el.entryDateInput.value || getTodayDateString();

  if (isMovement && !title) {
    showToast('Add a movement name before saving.');
    el.entryTitleInput.focus();
    return;
  }

  if (!notes) {
    showToast('Write a quick note before saving.');
    setComposerPreviewMode(false);
    el.entryNotesInput.focus();
    return;
  }

  const now = new Date().toISOString();

  if (state.editingEntryId) {
    const idx = state.entries.findIndex((e) => e.id === state.editingEntryId);
    if (idx !== -1) {
      state.entries[idx] = {
        ...state.entries[idx],
        section: state.composerSection,
        type: state.composerType,
        category: state.composerCategory,
        title,
        pinned: state.composerPinned,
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
    showToast(isMovement ? 'Movement updated' : 'Entry updated');
    scheduleAutoSync();
    return;
  }

  const newEntry = {
    id: generateId(),
    section: state.composerSection,
    type: state.composerType,
    category: state.composerCategory,
    title,
    pinned: state.composerPinned,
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
  showToast(isMovement ? 'Movement saved' : 'Entry saved');
  scheduleAutoSync();
}

/* ---------- Formatting Actions ---------- */

function replaceTextareaRange(start, end, replacement, selectStart, selectEnd) {
  const ta = el.entryNotesInput;
  const scrollTop = ta.scrollTop;
  const before = ta.value.slice(0, start);
  const after = ta.value.slice(end);
  ta.value = before + replacement + after;
  ta.focus();
  ta.setSelectionRange(selectStart, selectEnd);
  ta.scrollTop = scrollTop;
  updateComposerWordCount();
}

function applyInlineFormat(prefix, suffix, placeholder) {
  if (state.composerPreview) setComposerPreviewMode(false);
  const ta = el.entryNotesInput;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end);

  if (selected) {
    // Toggle off if already wrapped
    if (
      start >= prefix.length &&
      ta.value.slice(start - prefix.length, start) === prefix &&
      ta.value.slice(end, end + suffix.length) === suffix
    ) {
      replaceTextareaRange(
        start - prefix.length,
        end + suffix.length,
        selected,
        start - prefix.length,
        end - prefix.length
      );
      return;
    }
    const wrapped = `${prefix}${selected}${suffix}`;
    replaceTextareaRange(start, end, wrapped, start + prefix.length, start + prefix.length + selected.length);
  } else {
    const inserted = `${prefix}${placeholder}${suffix}`;
    replaceTextareaRange(
      start,
      end,
      inserted,
      start + prefix.length,
      start + prefix.length + placeholder.length
    );
  }
}

function applyLinePrefix(prefixBuilder) {
  if (state.composerPreview) setComposerPreviewMode(false);
  const ta = el.entryNotesInput;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const val = ta.value;

  const lineStart = val.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  let lineEnd = val.indexOf('\n', end);
  if (lineEnd === -1) lineEnd = val.length;

  const block = val.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const updated = lines
    .map((line, i) => `${prefixBuilder(i)}${line}`)
    .join('\n');

  replaceTextareaRange(lineStart, lineEnd, updated, lineStart, lineStart + updated.length);
}

function handleFormatAction(action) {
  switch (action) {
    case 'heading':
      applyLinePrefix(() => '## ');
      break;
    case 'bold':
      applyInlineFormat('**', '**', 'bold text');
      break;
    case 'italic':
      applyInlineFormat('*', '*', 'italic text');
      break;
    case 'underline':
      applyInlineFormat('++', '++', 'underlined text');
      break;
    case 'bullet':
      applyLinePrefix(() => '- ');
      break;
    case 'numbered':
      applyLinePrefix((i) => `${i + 1}. `);
      break;
    case 'checklist':
      applyLinePrefix(() => '- [ ] ');
      break;
    case 'quote':
      applyLinePrefix(() => '> ');
      break;
  }
}

/* ==========================================================================
   Insert Table Builder Modal
   ========================================================================== */

function resizeTableBuffer(newCols, newRows) {
  const cols = Math.max(2, Math.min(6, newCols));
  const rows = Math.max(1, Math.min(10, newRows));

  const headers = [];
  for (let c = 0; c < cols; c++) {
    headers.push(state.tableHeaders[c] || '');
  }

  const cells = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      row.push((state.tableCells[r] && state.tableCells[r][c]) || '');
    }
    cells.push(row);
  }

  state.tableCols = cols;
  state.tableRows = rows;
  state.tableHeaders = headers;
  state.tableCells = cells;
}

function renderTableBuilder() {
  el.tableColsVal.textContent = String(state.tableCols);
  el.tableRowsVal.textContent = String(state.tableRows);
  el.btnColsDec.disabled = state.tableCols <= 2;
  el.btnColsInc.disabled = state.tableCols >= 6;
  el.btnRowsDec.disabled = state.tableRows <= 1;
  el.btnRowsInc.disabled = state.tableRows >= 10;

  el.tableBuilderGrid.innerHTML = '';
  const thead = document.createElement('thead');
  const headTr = document.createElement('tr');
  for (let c = 0; c < state.tableCols; c++) {
    const th = document.createElement('th');
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'table-cell-input is-header';
    inp.placeholder = `Header ${c + 1}`;
    inp.value = state.tableHeaders[c] || '';
    inp.dataset.headerCol = String(c);
    inp.addEventListener('input', () => {
      state.tableHeaders[c] = inp.value;
    });
    th.appendChild(inp);
    headTr.appendChild(th);
  }
  thead.appendChild(headTr);
  el.tableBuilderGrid.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (let r = 0; r < state.tableRows; r++) {
    const tr = document.createElement('tr');
    for (let c = 0; c < state.tableCols; c++) {
      const td = document.createElement('td');
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'table-cell-input';
      inp.placeholder = `Row ${r + 1}`;
      inp.value = (state.tableCells[r] && state.tableCells[r][c]) || '';
      inp.addEventListener('input', () => {
        state.tableCells[r][c] = inp.value;
      });
      td.appendChild(inp);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  el.tableBuilderGrid.appendChild(tbody);
}

function openTableModal() {
  state.tableCols = 3;
  state.tableRows = 3;
  state.tableHeaders = ['', '', ''];
  state.tableCells = [
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
  ];
  renderTableBuilder();
  el.tableModal.hidden = false;
  updateBodyScrollLock();

  requestAnimationFrame(() => {
    const first = el.tableBuilderGrid.querySelector('input');
    if (first) first.focus();
  });
}

function closeTableModal() {
  el.tableModal.hidden = true;
  updateBodyScrollLock();
}

function insertBuiltTable() {
  if (state.composerPreview) setComposerPreviewMode(false);
  const mdTable = buildMarkdownTable(state.tableHeaders, state.tableCells);
  const ta = el.entryNotesInput;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;

  const needsLeadingNewlines = start > 0 && !ta.value.slice(0, start).endsWith('\n\n')
    ? ta.value.slice(0, start).endsWith('\n') ? '\n' : '\n\n'
    : '';
  const needsTrailingNewlines = end < ta.value.length && !ta.value.slice(end).startsWith('\n\n')
    ? '\n\n'
    : '\n';

  const block = `${needsLeadingNewlines}${mdTable}${needsTrailingNewlines}`;
  closeTableModal();
  const cursorPos = start + block.length;
  replaceTextareaRange(start, end, block, cursorPos, cursorPos);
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
  const activeOnly = state.entries.filter((e) => !e.deleted);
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
    const beforeCount = state.entries.filter((e) => !e.deleted).length;
    state.entries = mergeEntries(state.entries, imported);
    persistEntries();
    renderFeed();
    const afterCount = state.entries.filter((e) => !e.deleted).length;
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
    !el.tableModal.hidden ||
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

  // Primary Tabs (Diary vs Movements)
  el.tabDiary.addEventListener('click', () => applyTab('diary'));
  el.tabMovements.addEventListener('click', () => applyTab('movements'));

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

  // Diary Session filters (All / Group / Private)
  for (const btn of el.filterBtns) {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      renderFeed();
    });
  }

  // Diary Category filters (All / Fencing Feedback / Thoughts)
  for (const btn of el.catFilterBtns) {
    btn.addEventListener('click', () => {
      state.categoryFilter = btn.dataset.categoryFilter;
      renderFeed();
    });
  }

  // Movements filters (All / Pinned)
  for (const btn of el.movFilterBtns) {
    btn.addEventListener('click', () => {
      state.movementFilter = btn.dataset.movementFilter;
      renderFeed();
    });
  }

  // Compact / Full-text reading mode
  for (const btn of el.viewBtns) {
    btn.addEventListener('click', () => {
      applyViewMode(btn.dataset.viewMode);
    });
  }

  // Feed click & keyboard activation (card open + inline pin button)
  el.entriesList.addEventListener('click', (e) => {
    const pinBtn = e.target.closest('.card-pin-btn');
    if (pinBtn && pinBtn.dataset.pinEntryId) {
      e.stopPropagation();
      togglePinEntry(pinBtn.dataset.pinEntryId);
      return;
    }
    const card = e.target.closest('.entry-card');
    if (card && card.dataset.entryId) {
      openReader(card.dataset.entryId);
    }
  });

  el.entriesList.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (e.target.closest('.card-pin-btn')) return;
    const card = e.target.closest('.entry-card');
    if (card && card.dataset.entryId) {
      e.preventDefault();
      openReader(card.dataset.entryId);
    }
  });

  // Empty state CTA & Floating New Entry button
  el.btnEmptyAction.addEventListener('click', () => {
    if (el.btnEmptyAction.dataset.action === 'reset') {
      state.search = '';
      el.searchInput.value = '';
      el.searchClear.hidden = true;
      if (state.activeTab === 'movements') {
        state.movementFilter = 'all';
      } else {
        state.filter = 'all';
        state.categoryFilter = 'all';
      }
      renderFeed();
    } else {
      openComposer(null);
    }
  });

  el.btnNewEntry.addEventListener('click', () => openComposer(null));

  // Reader actions & navigation
  el.btnReaderClose.addEventListener('click', closeReader);
  el.btnReaderPin.addEventListener('click', () => {
    if (state.readerEntryId) togglePinEntry(state.readerEntryId);
  });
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
      if (e.target.closest('.md-table-wrap')) return; // let wide tables scroll horizontally
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    },
    { passive: true }
  );
  el.readerScroll.addEventListener(
    'touchend',
    (e) => {
      if (e.changedTouches.length !== 1 || touchStartX === 0) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      touchStartX = 0;
      touchStartY = 0;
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
  el.btnComposerPin.addEventListener('click', () => setComposerPinned(!state.composerPinned));
  el.toggleGroup.addEventListener('click', () => setComposerType('group'));
  el.togglePrivate.addEventListener('click', () => setComposerType('private'));
  el.toggleFeedback.addEventListener('click', () => setComposerCategory('feedback'));
  el.toggleThoughts.addEventListener('click', () => setComposerCategory('thoughts'));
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

  // Formatting toolbar & Write/Preview toggle
  for (const btn of el.formatBtns) {
    btn.addEventListener('click', () => handleFormatAction(btn.dataset.fmt));
  }
  el.btnInsertTable.addEventListener('click', openTableModal);
  el.btnModeWrite.addEventListener('click', () => setComposerPreviewMode(false));
  el.btnModePreview.addEventListener('click', () => setComposerPreviewMode(true));

  // Rich formatting shortcuts inside textarea
  el.entryNotesInput.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      handleFormatAction('bold');
    } else if (key === 'i') {
      e.preventDefault();
      handleFormatAction('italic');
    } else if (key === 'u') {
      e.preventDefault();
      handleFormatAction('underline');
    }
  });

  // Table Builder Modal controls
  el.btnTableCancel.addEventListener('click', closeTableModal);
  el.tableModal.addEventListener('click', (e) => {
    if (e.target === el.tableModal) closeTableModal();
  });
  el.btnTableConfirm.addEventListener('click', insertBuiltTable);
  el.btnColsDec.addEventListener('click', () => {
    resizeTableBuffer(state.tableCols - 1, state.tableRows);
    renderTableBuilder();
  });
  el.btnColsInc.addEventListener('click', () => {
    resizeTableBuffer(state.tableCols + 1, state.tableRows);
    renderTableBuilder();
  });
  el.btnRowsDec.addEventListener('click', () => {
    resizeTableBuffer(state.tableCols, state.tableRows - 1);
    renderTableBuilder();
  });
  el.btnRowsInc.addEventListener('click', () => {
    resizeTableBuffer(state.tableCols, state.tableRows + 1);
    renderTableBuilder();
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
    if (!el.composerModal.hidden && el.tableModal.hidden && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      saveComposerEntry();
      return;
    }

    if (e.key === 'Escape') {
      if (!el.tableModal.hidden) {
        closeTableModal();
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

    if (
      !el.readerOverlay.hidden &&
      el.composerModal.hidden &&
      el.tableModal.hidden &&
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

    if (
      e.key === '/' &&
      el.readerOverlay.hidden &&
      el.composerModal.hidden &&
      el.tableModal.hidden &&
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
  // Remove deprecated font preference key if present
  try {
    localStorage.removeItem('td_font_v1');
  } catch {
    // ignore
  }

  const savedTheme = localStorage.getItem(KEYS.THEME);
  const prefersDark =
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'), false);

  const savedView = localStorage.getItem(KEYS.VIEW_MODE) || 'compact';
  state.viewMode = savedView === 'full' ? 'full' : 'compact';
  el.entriesList.dataset.view = state.viewMode;
  for (const btn of el.viewBtns) {
    btn.setAttribute('aria-pressed', String(btn.dataset.viewMode === state.viewMode));
  }

  const savedTab = localStorage.getItem(KEYS.TAB) || 'diary';

  state.entries = loadEntriesFromStorage();
  state.syncConfig = loadSyncConfig();
  if (state.syncConfig) {
    setSyncStatus(navigator.onLine ? 'synced' : 'offline');
  } else {
    setSyncStatus('idle');
  }

  bindEvents();
  applyTab(savedTab, false);
  updateOnlineIndicator();
  registerServiceWorker();

  if (state.syncConfig && navigator.onLine) {
    runSync({ manual: false });
  }
}

init();
