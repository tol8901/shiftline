import {
  escapeHtml,
  formatCompletedAt,
  formatFileSize,
  formatFollowUpShort,
  formatShiftStart,
  formatTimeOnly,
  generateId,
  toDatetimeLocalValue,
  toLocalISOString
} from './utils/format.js';
import {
  detectTabColumnOptions,
  extractTokenNumber,
  normalizeNumberKey,
  parseBulkText,
  parseLine
} from './parser/pasteParser.js';
import {
  buildHandoverText,
  collectNewlyDueFollowUps,
  createDefaultState,
  createDemoPayload,
  getCustomerById,
  getCustomerName,
  getGroupedOpenTickets,
  getNextSortOrder,
  getSortedCustomers,
  isCheckedThisShift,
  isFollowUpDue,
  NEW_CUSTOMER_SENTINEL,
  normalizeLoadedState,
  reorderCustomer,
  reorderTicketInGroup,
  shouldShowNewShiftBanner,
  STATUS_META,
  STATUS_ORDER,
  UNASSIGNED_VALUE
} from './domain/logic.js';
import { playCompletionSound } from './media/audio.js';
import { bridge, formatShortcut, isLinux, isMacOS } from './platform/bridge.js';

const IS_MAC = isMacOS();
const IS_LINUX = isLinux();
const SC_PASTE = formatShortcut('V', IS_MAC);
const SC_SEARCH = formatShortcut('F', IS_MAC);
const SC_COMPLETE = formatShortcut('Enter', IS_MAC);

// Expose parser for deterministic testing
window.__shiftlineParser = {
  normalizeNumberKey,
  extractTokenNumber,
  parseLine,
  parseBulkText
};

/* ===================================================================
   Runtime State & Persistence Coordinator
   =================================================================== */
let state = createDefaultState();
let storageLocked = false; // True when corrupted or unsupported_version until resolved
let dirty = false;
let saveTimer = null;
let scheduledBackupState = null; // Latest ScheduledBackupStatusResponse from desktop backend
let scheduledDraftCloudCheck = null;

const notifiedFollowUps = new Map();

const ui = {
  activeView: 'all',
  searchQuery: '',
  selectedTicketId: null,
  bannerDismissed: false,
  completingIds: new Set(),
  pasteItems: [],
  pasteDefaultCustomerId: null,
  pasteRawOpen: false,
  pasteTabColCount: null,
  dragContext: null
};

function saveState(immediate = false) {
  if (storageLocked) return;
  dirty = true;

  const flush = () => {
    dirty = false;
    bridge.saveState(state).catch((err) => {
      showToast(`Save failed: ${err?.message || err}`);
    });
  };

  if (immediate) {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    flush();
  } else {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flush();
    }, 200);
  }
}

window.addEventListener('beforeunload', () => {
  if (saveTimer && !storageLocked) {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!bridge.isDesktop()) {
      try { localStorage.setItem('shiftline', JSON.stringify(state)); } catch (_) {}
    }
  }
});

/* ===================================================================
   Clipboard & Toast Utilities
   =================================================================== */
async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

function showToast(message, options = {}) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = 'toast';

  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);

  let timer = null;
  const dismiss = () => {
    if (timer) clearTimeout(timer);
    if (el.parentNode) el.parentNode.removeChild(el);
  };

  if (options.actionLabel && typeof options.onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = options.actionLabel;
    btn.addEventListener('click', () => {
      options.onAction();
      dismiss();
    });
    el.appendChild(btn);
  }

  container.appendChild(el);
  timer = setTimeout(dismiss, options.duration || 3200);
}

/* ===================================================================
   Theme Synchronization (CSS + Native Windows 11 Title Bar)
   =================================================================== */
function applyTheme() {
  const t = state.settings.theme || 'system';
  if (t === 'light' || t === 'dark') {
    document.documentElement.setAttribute('data-theme', t);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  void bridge.setWindowTheme(t);
}

/* ===================================================================
   Filtering & View Helpers
   =================================================================== */
function getActiveCustomerContext() {
  if (ui.activeView.startsWith('customer:')) {
    const id = ui.activeView.slice('customer:'.length);
    return id === UNASSIGNED_VALUE ? null : id;
  }
  return null;
}

function matchesSearch(ticket, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  if (ticket.number.toLowerCase().includes(q)) return true;
  if (ticket.header.toLowerCase().includes(q)) return true;
  if (ticket.nextAction.toLowerCase().includes(q)) return true;
  if (getCustomerName(state, ticket.customerId).toLowerCase().includes(q)) return true;
  return false;
}

function getFilteredTickets() {
  const q = ui.searchQuery.trim();
  let list;
  if (ui.activeView === 'completed') {
    list = state.tickets.filter(t => Boolean(t.completedAt));
    if (q) list = list.filter(t => matchesSearch(t, q));
    list.sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
    return list;
  }

  list = state.tickets.filter(t => !t.completedAt);

  if (ui.activeView === 'unchecked') {
    list = list.filter(t => !isCheckedThisShift(state, t));
  } else if (ui.activeView === 'action') {
    list = list.filter(t => t.status === 'action');
  } else if (ui.activeView === 'waiting') {
    list = list.filter(t => t.status === 'waiting');
  } else if (ui.activeView === 'followup') {
    list = list.filter(t => isFollowUpDue(t));
  } else if (ui.activeView.startsWith('customer:')) {
    const targetId = getActiveCustomerContext();
    list = list.filter(t => t.customerId === targetId);
  }

  if (q) list = list.filter(t => matchesSearch(t, q));
  return list;
}

function getVisibleTicketIdsInOrder() {
  const filtered = getFilteredTickets();
  if (ui.activeView === 'completed') {
    return filtered.map(t => t.id);
  }
  if (ui.activeView.startsWith('customer:')) {
    const sorted = [...filtered].sort((a, b) =>
      a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
    return sorted.map(t => t.id);
  }
  const groups = getGroupedOpenTickets(state, filtered);
  const searching = Boolean(ui.searchQuery.trim());
  const ids = [];
  for (const g of groups) {
    if (searching || !g.collapsed) {
      for (const t of g.tickets) ids.push(t.id);
    }
  }
  return ids;
}

function pruneOldCompletedTickets() {
  const days = state.settings.autoRemoveCompletedDays;
  if (!days || days <= 0) return 0;
  const cutoff = Date.now() - days * 86400000;
  const before = state.tickets.length;
  state.tickets = state.tickets.filter(t => {
    if (!t.completedAt) return true;
    const ts = Date.parse(t.completedAt);
    return Number.isNaN(ts) || ts >= cutoff;
  });
  const removed = before - state.tickets.length;
  if (removed > 0) saveState(true);
  return removed;
}

/* ===================================================================
   Core Mutations
   =================================================================== */
function createCustomer(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return { error: 'Customer name cannot be empty.' };
  if (trimmed.toLowerCase() === 'unassigned') {
    return { error: '"Unassigned" is a built-in group name.' };
  }
  const dup = state.customers.find(c => c.name.toLowerCase() === trimmed.toLowerCase());
  if (dup) return { error: `Customer "${dup.name}" already exists.` };

  const customer = {
    id: generateId('c'),
    name: trimmed,
    collapsed: false,
    sortOrder: state.customers.length,
    createdAt: toLocalISOString(new Date())
  };
  state.customers.push(customer);
  saveState(true);
  return { customer };
}

function renameCustomer(customerId, newName) {
  const cust = getCustomerById(state, customerId);
  if (!cust) return { error: 'Customer not found.' };
  const trimmed = String(newName || '').trim();
  if (!trimmed) return { error: 'Customer name cannot be empty.' };
  if (trimmed.toLowerCase() === 'unassigned') {
    return { error: '"Unassigned" is a built-in group name.' };
  }
  const dup = state.customers.find(c => c.id !== customerId && c.name.toLowerCase() === trimmed.toLowerCase());
  if (dup) return { error: `Customer "${dup.name}" already exists.` };

  cust.name = trimmed;
  saveState(true);
  return { customer: cust };
}

function deleteCustomer(customerId, mode) {
  const cust = getCustomerById(state, customerId);
  if (!cust) return;
  const nowIso = toLocalISOString(new Date());

  if (mode === 'delete') {
    const removedIds = new Set(state.tickets.filter(t => t.customerId === customerId).map(t => t.id));
    state.tickets = state.tickets.filter(t => t.customerId !== customerId);
    if (removedIds.has(ui.selectedTicketId)) ui.selectedTicketId = null;
  } else {
    let nextOrder = getNextSortOrder(state, null);
    for (const t of state.tickets) {
      if (t.customerId === customerId) {
        t.customerId = null;
        if (!t.completedAt) t.sortOrder = nextOrder++;
        t.updatedAt = nowIso;
      }
    }
  }

  state.customers = state.customers.filter(c => c.id !== customerId);
  if (ui.activeView === `customer:${customerId}`) {
    ui.activeView = 'all';
  }
  saveState(true);
  renderAll();
}

function toggleTicketChecked(ticketId) {
  const t = state.tickets.find(x => x.id === ticketId);
  if (!t || t.completedAt) return;
  const nowIso = toLocalISOString(new Date());
  t.checkedAt = isCheckedThisShift(state, t) ? null : nowIso;
  t.updatedAt = nowIso;
  saveState(true);
  renderAll();
}

function setTicketStatus(ticketId, status) {
  if (!STATUS_ORDER.includes(status)) return;
  const t = state.tickets.find(x => x.id === ticketId);
  if (!t || t.completedAt) return;
  t.status = status;
  t.updatedAt = toLocalISOString(new Date());
  saveState(true);
  renderAll();
}

function moveTicketToCustomer(ticketId, customerId, announce = false) {
  const t = state.tickets.find(x => x.id === ticketId);
  if (!t) return;
  const normalizedTarget = customerId || null;
  if (t.customerId === normalizedTarget) return;
  t.customerId = normalizedTarget;
  if (!t.completedAt) {
    t.sortOrder = getNextSortOrder(state, normalizedTarget);
  }
  t.updatedAt = toLocalISOString(new Date());
  saveState(true);
  renderAll();
  if (announce) {
    showToast(`Moved ${t.number} to ${getCustomerName(state, normalizedTarget)}`);
  }
}

function completeTicket(ticketId) {
  const t = state.tickets.find(x => x.id === ticketId);
  if (!t || t.completedAt || ui.completingIds.has(ticketId)) return;

  ui.completingIds.add(ticketId);
  playCompletionSound(state.settings.completionSound);

  const rowEl = document.querySelector(`.ticket-row[data-ticket-id="${CSS.escape(ticketId)}"]`);
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const finishComplete = () => {
    ui.completingIds.delete(ticketId);
    const ticket = state.tickets.find(x => x.id === ticketId);
    if (!ticket) return;

    const prevCompletedAt = ticket.completedAt;
    const nowIso = toLocalISOString(new Date());
    ticket.completedAt = nowIso;
    ticket.updatedAt = nowIso;

    if (ui.selectedTicketId === ticketId && ui.activeView !== 'completed') {
      const visible = getVisibleTicketIdsInOrder();
      const idx = visible.indexOf(ticketId);
      ui.selectedTicketId = visible[idx + 1] || visible[idx - 1] || null;
      if (ui.selectedTicketId === ticketId) ui.selectedTicketId = null;
    }

    saveState(true);
    renderAll();

    showToast(`Completed ${ticket.number}`, {
      actionLabel: 'Undo',
      duration: 5000,
      onAction: () => {
        const target = state.tickets.find(x => x.id === ticketId);
        if (target) {
          target.completedAt = prevCompletedAt;
          target.updatedAt = toLocalISOString(new Date());
          saveState(true);
          renderAll();
        }
      }
    });
  };

  if (rowEl && !reducedMotion) {
    rowEl.classList.add('completing');
    setTimeout(() => {
      rowEl.classList.add('completing-fade');
      setTimeout(finishComplete, 280);
    }, 150);
  } else {
    finishComplete();
  }
}

function reopenTicket(ticketId) {
  const t = state.tickets.find(x => x.id === ticketId);
  if (!t || !t.completedAt) return;
  const nowIso = toLocalISOString(new Date());
  t.completedAt = null;
  t.checkedAt = null;
  t.sortOrder = getNextSortOrder(state, t.customerId);
  t.updatedAt = nowIso;
  saveState(true);
  renderAll();
  showToast(`Reopened ${t.number} in ${getCustomerName(state, t.customerId)}`);
}

function deleteTicketPermanent(ticketId) {
  const t = state.tickets.find(x => x.id === ticketId);
  if (!t) return;
  openConfirmDialog({
    title: 'Delete ticket',
    message: `Permanently delete ${t.number}${t.header ? ' — ' + t.header : ''}? This cannot be undone.`,
    confirmLabel: 'Delete',
    danger: true,
    onConfirm: () => {
      state.tickets = state.tickets.filter(x => x.id !== ticketId);
      if (ui.selectedTicketId === ticketId) ui.selectedTicketId = null;
      saveState(true);
      renderAll();
      showToast(`Deleted ${t.number}`);
    }
  });
}

function startNewShift(skipConfirm = false) {
  const openTickets = state.tickets.filter(t => !t.completedAt);
  const uncheckedCount = openTickets.filter(t => !isCheckedThisShift(state, t)).length;

  const doStart = () => {
    let startMs = Date.now();
    for (const t of state.tickets) {
      if (t.checkedAt) {
        const cMs = Date.parse(t.checkedAt);
        if (!Number.isNaN(cMs) && cMs + 1000 > startMs) {
          startMs = cMs + 1000;
        }
      }
    }
    state.shift.startedAt = toLocalISOString(new Date(startMs));
    ui.bannerDismissed = false;
    saveState(true);
    renderAll();

    // FR-M3: Automatic local backup on every shift start (keeps last 10)
    if (bridge.isDesktop()) {
      bridge.createShiftBackup(state).catch((err) => {
        showToast(`Shift started, but automatic backup failed: ${err?.message || err}`);
      });
      // Optional Scheduled Backup cadence: "On New Shift" (strictly passive on error)
      void runPassiveScheduledBackupCheck('new_shift');
    }
    showToast('New shift started');
  };

  if (!skipConfirm && uncheckedCount > 0) {
    openConfirmDialog({
      title: 'Start a new shift?',
      message: `${uncheckedCount} open ${uncheckedCount === 1 ? 'ticket is' : 'tickets are'} still not checked in the current shift. Starting a new shift will mark all tickets as not checked for the new shift.`,
      confirmLabel: 'Start shift',
      onConfirm: doStart
    });
  } else {
    doStart();
  }
}

function markAllCheckedForCustomer(customerId) {
  const targetTickets = state.tickets.filter(
    t => !t.completedAt && t.customerId === customerId && !isCheckedThisShift(state, t)
  );
  if (targetTickets.length === 0) {
    showToast('All tickets in this customer are already checked.');
    return;
  }
  const custName = getCustomerName(state, customerId);
  openConfirmDialog({
    title: 'Mark all checked',
    message: `Mark ${targetTickets.length} unchecked ${targetTickets.length === 1 ? 'ticket' : 'tickets'} in ${custName} as checked this shift?`,
    confirmLabel: 'Mark all checked',
    onConfirm: () => {
      const nowIso = toLocalISOString(new Date());
      for (const t of targetTickets) {
        t.checkedAt = nowIso;
        t.updatedAt = nowIso;
      }
      saveState(true);
      renderAll();
      showToast(`Marked ${targetTickets.length} checked in ${custName}`);
    }
  });
}

function clearCompletedTickets() {
  const count = state.tickets.filter(t => Boolean(t.completedAt)).length;
  if (count === 0) return;
  openConfirmDialog({
    title: 'Clear completed tickets',
    message: `Permanently delete all ${count} completed ${count === 1 ? 'ticket' : 'tickets'}? This cannot be undone.`,
    confirmLabel: 'Clear completed',
    danger: true,
    onConfirm: () => {
      const removedIds = new Set(state.tickets.filter(t => t.completedAt).map(t => t.id));
      state.tickets = state.tickets.filter(t => !t.completedAt);
      if (removedIds.has(ui.selectedTicketId)) ui.selectedTicketId = null;
      saveState(true);
      renderAll();
      showToast(`Cleared ${count} completed ${count === 1 ? 'ticket' : 'tickets'}`);
    }
  });
}

function toggleGroupCollapsed(customerId) {
  if (customerId === null) {
    state.settings.unassignedCollapsed = !state.settings.unassignedCollapsed;
  } else {
    const c = getCustomerById(state, customerId);
    if (c) c.collapsed = !c.collapsed;
  }
  saveState(true);
  renderTicketList();
}

function setGroupCollapsed(customerId, collapsed) {
  if (customerId === null) {
    if (state.settings.unassignedCollapsed === collapsed) return;
    state.settings.unassignedCollapsed = collapsed;
  } else {
    const c = getCustomerById(state, customerId);
    if (!c || c.collapsed === collapsed) return;
    c.collapsed = collapsed;
  }
  saveState(true);
  renderTicketList();
}

function quickAddSingleLine(rawText) {
  const items = parseBulkText(
    rawText,
    state.tickets,
    state.settings.customParsePatterns,
    state.settings.tabHeaderColumns
  );
  if (items.length === 0) return;
  const item = items[0];

  if (item.result === 'skipped') {
    showToast('No ticket number found in that line.');
    return;
  }

  const nowIso = toLocalISOString(new Date());
  if (item.result === 'new') {
    const customerId = getActiveCustomerContext();
    const ticket = {
      id: generateId('t'),
      number: item.number,
      numberKey: item.numberKey,
      header: item.header,
      rawLine: item.rawLine,
      customerId,
      status: 'action',
      nextAction: '',
      notes: '',
      followUpAt: null,
      checkedAt: null,
      completedAt: null,
      sortOrder: getNextSortOrder(state, customerId),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    state.tickets.push(ticket);
    ui.selectedTicketId = ticket.id;
    if (ui.activeView === 'completed') ui.activeView = 'all';
    saveState(true);
    renderAll();
    showToast(`Added ${ticket.number} to ${getCustomerName(state, customerId)}`);
  } else if (item.result === 'update') {
    const existing = state.tickets.find(t => t.id === item.existingTicketId);
    if (existing) {
      existing.header = item.header;
      existing.rawLine = item.rawLine;
      existing.updatedAt = nowIso;
      ui.selectedTicketId = existing.id;
      saveState(true);
      renderAll();
      showToast(`Updated header for ${existing.number}`);
    }
  } else if (item.result === 'reopen') {
    const existing = state.tickets.find(t => t.id === item.existingTicketId);
    if (existing) {
      existing.completedAt = null;
      existing.checkedAt = null;
      if (item.header) existing.header = item.header;
      existing.sortOrder = getNextSortOrder(state, existing.customerId);
      existing.updatedAt = nowIso;
      ui.selectedTicketId = existing.id;
      if (ui.activeView === 'completed') ui.activeView = 'all';
      saveState(true);
      renderAll();
      showToast(`Reopened ${existing.number}`);
    }
  } else if (item.result === 'exists') {
    const existing = state.tickets.find(t => t.id === item.existingTicketId);
    if (existing) {
      ui.selectedTicketId = existing.id;
      renderAll();
      showToast(`${existing.number} is already in your list.`);
    }
  }
}

/* ===================================================================
   Customer Dropdown Helper (with "+ New customer…", FR-C8)
   =================================================================== */
function populateCustomerSelect(selectEl, selectedCustomerId) {
  selectEl.innerHTML = '';

  const optUnassigned = document.createElement('option');
  optUnassigned.value = UNASSIGNED_VALUE;
  optUnassigned.textContent = 'Unassigned';
  selectEl.appendChild(optUnassigned);

  for (const c of getSortedCustomers(state)) {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    selectEl.appendChild(opt);
  }

  const optSep = document.createElement('option');
  optSep.disabled = true;
  optSep.textContent = '──────────────';
  selectEl.appendChild(optSep);

  const optNew = document.createElement('option');
  optNew.value = NEW_CUSTOMER_SENTINEL;
  optNew.textContent = '+ New customer…';
  selectEl.appendChild(optNew);

  selectEl.value = selectedCustomerId || UNASSIGNED_VALUE;
}

/* ===================================================================
   Rendering: Top Bar, Banner, Sidebar, Ticket List, Detail Pane
   =================================================================== */
function renderTopBarAndBanner() {
  const openTickets = state.tickets.filter(t => !t.completedAt);
  const total = openTickets.length;
  const checked = openTickets.filter(t => isCheckedThisShift(state, t)).length;
  const pct = total > 0 ? Math.round((checked / total) * 100) : 0;

  document.getElementById('shift-started-label').textContent =
    `Shift started ${formatShiftStart(state.shift.startedAt)}`;
  document.getElementById('shift-progress-fill').style.width = `${pct}%`;
  document.getElementById('shift-progress-text').textContent =
    `Checked ${checked} of ${total}`;

  const bannerEl = document.getElementById('shift-banner');
  bannerEl.classList.toggle('visible', shouldShowNewShiftBanner(state, ui.bannerDismissed));
}

function renderSidebar() {
  const openTickets = state.tickets.filter(t => !t.completedAt);
  const counts = {
    all: openTickets.length,
    unchecked: openTickets.filter(t => !isCheckedThisShift(state, t)).length,
    action: openTickets.filter(t => t.status === 'action').length,
    waiting: openTickets.filter(t => t.status === 'waiting').length,
    followup: openTickets.filter(t => isFollowUpDue(t)).length,
    completed: state.tickets.filter(t => Boolean(t.completedAt)).length
  };

  const smartViews = [
    { id: 'all',       icon: '☰', label: 'All open',               count: counts.all },
    { id: 'unchecked', icon: '○', label: 'Not checked this shift', count: counts.unchecked },
    { id: 'action',    icon: '●', label: 'Action required',        count: counts.action, iconColor: 'var(--status-action)', alert: counts.action > 0 },
    { id: 'waiting',   icon: '⏸', label: 'Waiting',                count: counts.waiting, iconColor: 'var(--status-waiting)' },
    { id: 'followup',  icon: '⏰', label: 'Follow-up due',          count: counts.followup, iconColor: 'var(--status-scheduled)', alert: counts.followup > 0 },
    { id: 'completed', icon: '✔', label: 'Completed',              count: counts.completed, iconColor: 'var(--checked-color)' }
  ];

  const svList = document.getElementById('smart-views-list');
  svList.innerHTML = '';
  for (const v of smartViews) {
    const li = document.createElement('li');
    li.className = 'nav-item' + (ui.activeView === v.id ? ' active' : '');
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', ui.activeView === v.id ? 'true' : 'false');
    li.innerHTML = `
      <span class="nav-icon" style="${v.iconColor ? 'color:' + v.iconColor : ''}" aria-hidden="true">${v.icon}</span>
      <span class="nav-label">${escapeHtml(v.label)}</span>
      <span class="nav-count${v.alert ? ' alert' : ''}">${v.count}</span>
    `;
    li.addEventListener('click', () => {
      ui.activeView = v.id;
      renderAll();
    });
    svList.appendChild(li);
  }

  const custList = document.getElementById('customers-list');
  custList.innerHTML = '';

  const unassignedCount = openTickets.filter(t => t.customerId === null).length;
  custList.appendChild(createCustomerNavItem(null, 'Unassigned', unassignedCount, false));

  for (const cust of getSortedCustomers(state)) {
    const cnt = openTickets.filter(t => t.customerId === cust.id).length;
    custList.appendChild(createCustomerNavItem(cust.id, cust.name, cnt, true));
  }
}

function createCustomerNavItem(customerId, name, count, editable) {
  const viewKey = `customer:${customerId || UNASSIGNED_VALUE}`;
  const li = document.createElement('li');
  li.className = 'nav-item' + (ui.activeView === viewKey ? ' active' : '');
  li.setAttribute('role', 'option');
  li.setAttribute('aria-selected', ui.activeView === viewKey ? 'true' : 'false');
  li.dataset.dropCustomerId = customerId || UNASSIGNED_VALUE;

  const iconSpan = document.createElement('span');
  iconSpan.className = 'nav-icon';
  iconSpan.setAttribute('aria-hidden', 'true');
  iconSpan.textContent = editable ? '🏢' : '📥';
  li.appendChild(iconSpan);

  const labelSpan = document.createElement('span');
  labelSpan.className = 'nav-label';
  labelSpan.textContent = name;
  labelSpan.title = name;
  li.appendChild(labelSpan);

  const countSpan = document.createElement('span');
  countSpan.className = 'nav-count' + (editable ? ' hide-on-hover' : '');
  countSpan.textContent = String(count);
  li.appendChild(countSpan);

  if (editable) {
    const actions = document.createElement('span');
    actions.className = 'nav-item-actions';

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'mini-icon-btn';
    renameBtn.title = 'Rename customer';
    renameBtn.setAttribute('aria-label', `Rename ${name}`);
    renameBtn.textContent = '✎';
    renameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openRenameCustomerDialog(customerId);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-icon-btn danger';
    delBtn.title = 'Delete customer';
    delBtn.setAttribute('aria-label', `Delete ${name}`);
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openDeleteCustomerDialog(customerId);
    });

    actions.appendChild(renameBtn);
    actions.appendChild(delBtn);
    li.appendChild(actions);
  }

  if (editable) {
    li.draggable = true;
    li.addEventListener('dragstart', (e) => {
      ui.dragContext = { type: 'customer', id: customerId };
      e.dataTransfer.setData('application/x-shiftline-customer', customerId);
      e.dataTransfer.effectAllowed = 'move';
      li.classList.add('dragging');
    });
    li.addEventListener('dragend', () => {
      ui.dragContext = null;
      li.classList.remove('dragging', 'drop-before', 'drop-after', 'drag-over');
    });
  }

  li.addEventListener('click', () => {
    ui.activeView = viewKey;
    renderAll();
  });

  attachCustomerDropTarget(li, customerId, editable);
  return li;
}

function attachCustomerDropTarget(el, targetCustomerId, allowCustomerReorder = false) {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (allowCustomerReorder && ui.dragContext?.type === 'customer' && ui.dragContext.id !== targetCustomerId) {
      const rect = el.getBoundingClientRect();
      const after = e.clientY >= rect.top + rect.height / 2;
      el.classList.remove('drag-over');
      el.classList.toggle('drop-before', !after);
      el.classList.toggle('drop-after', after);
    } else if (!ui.dragContext || ui.dragContext.type === 'ticket') {
      el.classList.remove('drop-before', 'drop-after');
      el.classList.add('drag-over');
    }
  });
  el.addEventListener('dragleave', () => {
    el.classList.remove('drag-over', 'drop-before', 'drop-after');
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    const after = e.clientY >= rect.top + rect.height / 2;
    el.classList.remove('drag-over', 'drop-before', 'drop-after');

    const draggedCustomerId =
      e.dataTransfer.getData('application/x-shiftline-customer') ||
      (ui.dragContext?.type === 'customer' ? ui.dragContext.id : '');
    if (allowCustomerReorder && draggedCustomerId && draggedCustomerId !== targetCustomerId) {
      const wasAlpha = state.settings.customerSortMode !== 'manual';
      if (reorderCustomer(state, draggedCustomerId, targetCustomerId, after)) {
        saveState(true);
        renderAll();
        if (wasAlpha) {
          showToast('Customer order switched to Manual (change in Settings)');
        }
      }
      ui.dragContext = null;
      return;
    }

    const ticketId =
      e.dataTransfer.getData('application/x-shiftline-ticket') ||
      e.dataTransfer.getData('text/plain') ||
      (ui.dragContext?.type === 'ticket' ? ui.dragContext.id : '');
    if (ticketId) {
      moveTicketToCustomer(ticketId, targetCustomerId, true);
    }
    ui.dragContext = null;
  });
}

function renderViewHeader() {
  const titleEl = document.getElementById('view-title');
  const subEl = document.getElementById('view-subtitle');
  const actionsEl = document.getElementById('view-actions');
  const quickAddWrap = document.getElementById('quick-add-wrap');

  const titles = {
    all: 'All open',
    unchecked: 'Not checked this shift',
    action: 'Action required',
    waiting: 'Waiting',
    followup: 'Follow-up due',
    completed: 'Completed'
  };

  let title = titles[ui.activeView] || '';
  let customerIdCtx = null;
  if (ui.activeView.startsWith('customer:')) {
    customerIdCtx = getActiveCustomerContext();
    title = getCustomerName(state, customerIdCtx);
  }

  titleEl.textContent = title;

  const filtered = getFilteredTickets();
  subEl.textContent = ui.searchQuery.trim()
    ? `${filtered.length} matching "${ui.searchQuery.trim()}"`
    : `${filtered.length} ${filtered.length === 1 ? 'ticket' : 'tickets'}`;

  quickAddWrap.style.display = ui.activeView === 'completed' ? 'none' : '';
  actionsEl.innerHTML = '';

  if (ui.activeView === 'completed') {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn btn-sm btn-danger';
    clearBtn.textContent = 'Clear completed';
    clearBtn.disabled = state.tickets.filter(t => Boolean(t.completedAt)).length === 0;
    clearBtn.addEventListener('click', clearCompletedTickets);
    actionsEl.appendChild(clearBtn);
  } else {
    if (ui.activeView.startsWith('customer:')) {
      const markAllBtn = document.createElement('button');
      markAllBtn.type = 'button';
      markAllBtn.className = 'btn btn-sm';
      markAllBtn.textContent = '✓ Mark all checked';
      markAllBtn.addEventListener('click', () => markAllCheckedForCustomer(customerIdCtx));
      actionsEl.appendChild(markAllBtn);

      if (customerIdCtx) {
        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'btn btn-sm';
        renameBtn.textContent = 'Rename';
        renameBtn.addEventListener('click', () => openRenameCustomerDialog(customerIdCtx));
        actionsEl.appendChild(renameBtn);
      }
    }

    const pasteBtn = document.createElement('button');
    pasteBtn.type = 'button';
    pasteBtn.className = 'btn btn-sm btn-primary';
    pasteBtn.textContent = 'Paste';
    pasteBtn.title = `Paste ticket lines (${SC_PASTE})`;
    pasteBtn.addEventListener('click', handlePasteButtonClick);
    actionsEl.appendChild(pasteBtn);

    const handoverBtn = document.createElement('button');
    handoverBtn.type = 'button';
    handoverBtn.className = 'btn btn-sm';
    handoverBtn.textContent = 'Handover';
    handoverBtn.title = 'Generate shift handover text (H)';
    handoverBtn.addEventListener('click', openHandoverModal);
    actionsEl.appendChild(handoverBtn);
  }
}

function renderTicketList() {
  const container = document.getElementById('ticket-list-container');
  const filtered = getFilteredTickets();
  const totalAllTickets = state.tickets.length;

  container.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';

    if (ui.searchQuery.trim()) {
      empty.innerHTML = `
        <div class="empty-state-icon">🔍</div>
        <div class="empty-state-title">No tickets match "${escapeHtml(ui.searchQuery.trim())}"</div>
        <div class="empty-state-sub">Try searching by ticket number, header, next action, or customer name.</div>
      `;
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn btn-sm';
      clearBtn.textContent = 'Clear search';
      clearBtn.addEventListener('click', () => {
        ui.searchQuery = '';
        document.getElementById('search-input').value = '';
        document.getElementById('search-clear').classList.remove('visible');
        renderAll();
      });
      empty.appendChild(clearBtn);
    } else if (totalAllTickets === 0 && ui.activeView !== 'completed') {
      empty.innerHTML = `
        <div class="empty-state-icon">📋</div>
        <div class="empty-state-title">Copy ticket lines from your ticketing system and press ${SC_PASTE} here.</div>
        <div class="empty-state-sub">Works with any PSA (Autotask, ConnectWise, HaloPSA, ServiceNow…). Everything stays strictly local on this machine.</div>
      `;
      const actWrap = document.createElement('div');
      actWrap.className = 'empty-state-actions';

      const pasteBtn = document.createElement('button');
      pasteBtn.type = 'button';
      pasteBtn.className = 'btn btn-primary';
      pasteBtn.textContent = 'Paste tickets';
      pasteBtn.addEventListener('click', handlePasteButtonClick);

      const demoBtn = document.createElement('button');
      demoBtn.type = 'button';
      demoBtn.className = 'btn';
      demoBtn.textContent = 'Load demo data';
      demoBtn.addEventListener('click', loadDemoData);

      const restoreFirstRunBtn = document.createElement('button');
      restoreFirstRunBtn.type = 'button';
      restoreFirstRunBtn.className = 'btn';
      restoreFirstRunBtn.id = 'btn-first-run-restore';
      restoreFirstRunBtn.textContent = 'Restore from backup…';
      restoreFirstRunBtn.title = 'Restoring from another machine? Import a .slbak or .json backup';
      restoreFirstRunBtn.addEventListener('click', handleRestoreBackupFlow);

      actWrap.appendChild(pasteBtn);
      actWrap.appendChild(restoreFirstRunBtn);
      actWrap.appendChild(demoBtn);
      empty.appendChild(actWrap);

      const restoreHint = document.createElement('div');
      restoreHint.className = 'empty-state-sub';
      restoreHint.style.marginTop = '10px';
      restoreHint.textContent = 'Restoring from another machine? Import a .slbak (encrypted) or .json backup.';
      empty.appendChild(restoreHint);
    } else {
      const viewEmptyMessages = {
        all:       { icon: '🎉', title: 'No open tickets', sub: `Paste new ticket lines with ${SC_PASTE} or use the quick-add box above.` },
        unchecked: { icon: '✓',  title: 'Everything checked this shift ✓', sub: 'All open tickets have been reviewed since this shift started.' },
        action:    { icon: '✓',  title: 'No tickets require action', sub: 'You are caught up on action-required items.' },
        waiting:   { icon: '⏸', title: 'No tickets waiting', sub: 'Tickets marked Waiting appear here.' },
        followup:  { icon: '⏰', title: 'No follow-ups due right now', sub: 'Tickets whose follow-up time has arrived will appear here.' },
        completed: { icon: '✔',  title: 'No completed tickets', sub: 'Completed tickets appear here newest first and can be reopened anytime.' }
      };
      const msg = viewEmptyMessages[ui.activeView] || {
        icon: '📂',
        title: `No open tickets in ${getCustomerName(state, getActiveCustomerContext())}`,
        sub: 'Paste ticket lines here or drag tickets onto this customer in the sidebar.'
      };
      empty.innerHTML = `
        <div class="empty-state-icon">${msg.icon}</div>
        <div class="empty-state-title">${escapeHtml(msg.title)}</div>
        <div class="empty-state-sub">${escapeHtml(msg.sub)}</div>
      `;
    }

    container.appendChild(empty);
    return;
  }

  if (ui.activeView === 'completed') {
    const listWrap = document.createElement('div');
    listWrap.className = 'group-tickets';
    for (const t of filtered) {
      listWrap.appendChild(createCompletedTicketRow(t));
    }
    container.appendChild(listWrap);
    return;
  }

  if (ui.activeView.startsWith('customer:')) {
    const sorted = [...filtered].sort((a, b) =>
      a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
    const listWrap = document.createElement('div');
    listWrap.className = 'group-tickets';
    for (const t of sorted) {
      listWrap.appendChild(createOpenTicketRow(t));
    }
    container.appendChild(listWrap);
    return;
  }

  const groups = getGroupedOpenTickets(state, filtered);
  const searching = Boolean(ui.searchQuery.trim());
  for (const group of groups) {
    const groupEl = document.createElement('section');
    const isCollapsed = !searching && group.collapsed;
    groupEl.className = 'customer-group' + (isCollapsed ? ' collapsed' : '');
    groupEl.dataset.customerKey = group.key;

    const openCount = group.tickets.length;
    const uncheckedCount = group.tickets.filter(t => !isCheckedThisShift(state, t)).length;
    const actionCount = group.tickets.filter(t => t.status === 'action').length;

    const headerEl = document.createElement('div');
    headerEl.className = 'group-header';
    headerEl.setAttribute('role', 'button');
    headerEl.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    headerEl.innerHTML = `
      <span class="group-chevron" aria-hidden="true">▾</span>
      <span class="group-name">${escapeHtml(group.name)}</span>
      <span class="group-counts">
        <span>${openCount} open</span>
        <span>·</span>
        <span class="${uncheckedCount > 0 ? 'cnt-unchecked' : ''}" title="${uncheckedCount} not checked this shift">${uncheckedCount} ○</span>
        <span>·</span>
        <span class="${actionCount > 0 ? 'cnt-action' : ''}" title="${actionCount} action required">${actionCount} ●</span>
      </span>
    `;

    const headerActions = document.createElement('div');
    headerActions.className = 'group-header-actions';
    if (uncheckedCount > 0) {
      const markBtn = document.createElement('button');
      markBtn.type = 'button';
      markBtn.className = 'btn btn-sm btn-ghost';
      markBtn.textContent = '✓ Mark all checked';
      markBtn.title = `Mark all tickets in ${group.name} checked this shift`;
      markBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        markAllCheckedForCustomer(group.id);
      });
      headerActions.appendChild(markBtn);
    }
    headerEl.appendChild(headerActions);

    headerEl.addEventListener('click', () => toggleGroupCollapsed(group.id));
    attachCustomerDropTarget(headerEl, group.id);

    const ticketsWrap = document.createElement('div');
    ticketsWrap.className = 'group-tickets';
    for (const t of group.tickets) {
      ticketsWrap.appendChild(createOpenTicketRow(t));
    }

    groupEl.appendChild(headerEl);
    groupEl.appendChild(ticketsWrap);
    container.appendChild(groupEl);
  }
}

function createOpenTicketRow(ticket) {
  const checked = isCheckedThisShift(state, ticket);
  const selected = ui.selectedTicketId === ticket.id;
  const meta = STATUS_META[ticket.status] || STATUS_META.action;
  const due = isFollowUpDue(ticket);

  const row = document.createElement('div');
  row.className =
    'ticket-row ' +
    (checked ? 'checked' : 'unchecked') +
    (selected ? ' selected' : '') +
    (ui.completingIds.has(ticket.id) ? ' completing' : '');
  row.dataset.ticketId = ticket.id;
  row.dataset.status = ticket.status;
  row.draggable = true;

  row.addEventListener('dragstart', (e) => {
    ui.dragContext = { type: 'ticket', id: ticket.id };
    e.dataTransfer.setData('application/x-shiftline-ticket', ticket.id);
    e.dataTransfer.setData('text/plain', ticket.id);
    e.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', () => {
    ui.dragContext = null;
    row.classList.remove('dragging', 'drop-before', 'drop-after');
  });
  row.addEventListener('dragover', (e) => {
    if (ui.dragContext?.type !== 'ticket' || ui.dragContext.id === ticket.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = row.getBoundingClientRect();
    const after = e.clientY >= rect.top + rect.height / 2;
    row.classList.toggle('drop-before', !after);
    row.classList.toggle('drop-after', after);
  });
  row.addEventListener('dragleave', () => {
    row.classList.remove('drop-before', 'drop-after');
  });
  row.addEventListener('drop', (e) => {
    if (ui.dragContext?.type !== 'ticket' || ui.dragContext.id === ticket.id) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = row.getBoundingClientRect();
    const after = e.clientY >= rect.top + rect.height / 2;
    row.classList.remove('drop-before', 'drop-after');
    const draggedId =
      e.dataTransfer.getData('application/x-shiftline-ticket') ||
      e.dataTransfer.getData('text/plain') ||
      ui.dragContext.id;
    ui.dragContext = null;
    if (draggedId && draggedId !== ticket.id) {
      if (reorderTicketInGroup(state, draggedId, ticket.id, after)) {
        saveState(true);
        renderAll();
      }
    }
  });

  const checkBtn = document.createElement('button');
  checkBtn.type = 'button';
  checkBtn.className = 'check-btn' + (checked ? ' is-checked' : '');
  checkBtn.textContent = checked ? '✓' : '○';
  checkBtn.title = checked
    ? `Checked at ${formatTimeOnly(ticket.checkedAt)} — click or Space to uncheck`
    : 'Not checked this shift — click or Space to mark checked';
  checkBtn.setAttribute('aria-pressed', checked ? 'true' : 'false');
  checkBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleTicketChecked(ticket.id);
  });
  row.appendChild(checkBtn);

  const body = document.createElement('div');
  body.className = 'ticket-body';

  const line1 = document.createElement('div');
  line1.className = 'ticket-line-1';

  const glyph = document.createElement('span');
  glyph.className = 'status-glyph';
  glyph.textContent = meta.icon;
  glyph.title = `Status: ${meta.label}`;
  line1.appendChild(glyph);

  const numEl = document.createElement('span');
  numEl.className = 'ticket-number';
  numEl.textContent = ticket.number;
  line1.appendChild(numEl);

  const headerEl = document.createElement('span');
  headerEl.className = 'ticket-header-text' + (ticket.header ? '' : ' empty-title');
  headerEl.textContent = ticket.header || '(no title)';
  headerEl.title = ticket.header || '(no title)';
  line1.appendChild(headerEl);

  body.appendChild(line1);

  const firstNextActionLine = (ticket.nextAction || '')
    .split(/\r?\n/)
    .map(s => s.trim())
    .find(Boolean);
  if (firstNextActionLine) {
    const nextEl = document.createElement('div');
    nextEl.className = 'ticket-next-action';
    nextEl.textContent = `→ ${firstNextActionLine}`;
    nextEl.title = ticket.nextAction;
    body.appendChild(nextEl);
  }

  row.appendChild(body);

  const right = document.createElement('div');
  right.className = 'ticket-meta-right';

  if (ticket.followUpAt) {
    const chip = document.createElement('span');
    chip.className = 'followup-chip' + (due ? ' due' : '');
    chip.textContent = due
      ? `⏰ Due ${formatFollowUpShort(ticket.followUpAt)}`
      : `⏰ ${formatFollowUpShort(ticket.followUpAt)}`;
    chip.title = `Follow-up: ${new Date(ticket.followUpAt).toLocaleString()}`;
    right.appendChild(chip);
  }

  const completeBtn = document.createElement('button');
  completeBtn.type = 'button';
  completeBtn.className = 'complete-btn';
  completeBtn.textContent = '✔';
  completeBtn.title = `Complete ticket (${SC_COMPLETE})`;
  completeBtn.setAttribute('aria-label', `Complete ${ticket.number}`);
  completeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    completeTicket(ticket.id);
  });
  right.appendChild(completeBtn);

  row.appendChild(right);

  row.addEventListener('click', () => {
    ui.selectedTicketId = ticket.id;
    renderSelectionAndDetail();
  });

  return row;
}

function createCompletedTicketRow(ticket) {
  const selected = ui.selectedTicketId === ticket.id;
  const meta = STATUS_META[ticket.status] || STATUS_META.action;

  const row = document.createElement('div');
  row.className = 'ticket-row checked' + (selected ? ' selected' : '');
  row.dataset.ticketId = ticket.id;
  row.dataset.status = ticket.status;

  const doneMark = document.createElement('span');
  doneMark.className = 'check-btn is-checked';
  doneMark.textContent = '✔';
  doneMark.title = 'Completed';
  row.appendChild(doneMark);

  const body = document.createElement('div');
  body.className = 'ticket-body';

  const line1 = document.createElement('div');
  line1.className = 'ticket-line-1';

  const glyph = document.createElement('span');
  glyph.className = 'status-glyph';
  glyph.textContent = meta.icon;
  glyph.title = `Status: ${meta.label}`;
  line1.appendChild(glyph);

  const numEl = document.createElement('span');
  numEl.className = 'ticket-number';
  numEl.textContent = ticket.number;
  line1.appendChild(numEl);

  const headerEl = document.createElement('span');
  headerEl.className = 'ticket-header-text' + (ticket.header ? '' : ' empty-title');
  headerEl.textContent = ticket.header || '(no title)';
  headerEl.title = ticket.header || '(no title)';
  line1.appendChild(headerEl);

  body.appendChild(line1);
  row.appendChild(body);

  const right = document.createElement('div');
  right.className = 'ticket-meta-right';

  const custPill = document.createElement('span');
  custPill.className = 'customer-pill';
  custPill.textContent = getCustomerName(state, ticket.customerId);
  right.appendChild(custPill);

  const timeEl = document.createElement('span');
  timeEl.className = 'completed-time';
  timeEl.textContent = formatCompletedAt(ticket.completedAt);
  right.appendChild(timeEl);

  const reopenBtn = document.createElement('button');
  reopenBtn.type = 'button';
  reopenBtn.className = 'btn btn-sm';
  reopenBtn.textContent = '↺ Reopen';
  reopenBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    reopenTicket(ticket.id);
  });
  right.appendChild(reopenBtn);

  row.appendChild(right);

  row.addEventListener('click', () => {
    ui.selectedTicketId = ticket.id;
    renderSelectionAndDetail();
  });

  return row;
}

function renderDetailPane() {
  const pane = document.getElementById('detail-pane');
  const ticket = ui.selectedTicketId
    ? state.tickets.find(t => t.id === ui.selectedTicketId)
    : null;

  if (!ticket) {
    pane.innerHTML = `
      <div class="cheat-sheet">
        <h3>Keyboard shortcuts</h3>
        <table class="cheat-table">
          <tr><td><kbd>↑</kbd> <kbd>↓</kbd></td><td>Move selection</td></tr>
          <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>Collapse / expand group</td></tr>
          <tr><td><kbd>Space</kbd></td><td>Toggle checked this shift</td></tr>
          <tr><td><kbd>1</kbd>–<kbd>4</kbd></td><td>Action / Wait / Sched / Monitor</td></tr>
          <tr><td><kbd>Enter</kbd></td><td>Edit Next action</td></tr>
          <tr><td><kbd>${SC_COMPLETE}</kbd></td><td>Complete ticket</td></tr>
          <tr><td><kbd>${SC_PASTE}</kbd></td><td>Paste tickets (preview)</td></tr>
          <tr><td><kbd>N</kbd></td><td>Quick-add ticket line</td></tr>
          <tr><td><kbd>${SC_SEARCH}</kbd> / <kbd>/</kbd></td><td>Search</td></tr>
          <tr><td><kbd>C</kbd></td><td>Copy ticket number</td></tr>
          <tr><td><kbd>M</kbd></td><td>Move to customer</td></tr>
          <tr><td><kbd>H</kbd></td><td>Shift handover text</td></tr>
          <tr><td><kbd>Delete</kbd></td><td>Delete ticket</td></tr>
          <tr><td><kbd>Esc</kbd></td><td>Close / clear / deselect</td></tr>
        </table>
        <div style="margin-top:auto; font-size:12px; color:var(--text-muted); border-top:1px solid var(--border-subtle); padding-top:10px;">
          Tip: Drag any ticket row onto a customer in the sidebar to reassign it.
        </div>
      </div>
    `;
    return;
  }

  const checked = isCheckedThisShift(state, ticket);
  const isCompleted = Boolean(ticket.completedAt);

  pane.innerHTML = '';

  const scroll = document.createElement('div');
  scroll.className = 'detail-scroll';

  const topRow = document.createElement('div');
  topRow.className = 'detail-top-row';

  const numInput = document.createElement('input');
  numInput.id = 'detail-number-input';
  numInput.className = 'detail-number-input';
  numInput.type = 'text';
  numInput.value = ticket.number;
  numInput.setAttribute('aria-label', 'Ticket number');

  const copyNumBtn = document.createElement('button');
  copyNumBtn.type = 'button';
  copyNumBtn.className = 'btn btn-sm btn-icon';
  copyNumBtn.textContent = '⧉';
  copyNumBtn.title = 'Copy ticket number (C)';
  copyNumBtn.addEventListener('click', async () => {
    await copyToClipboard(ticket.number);
    showToast(`Copied ${ticket.number}`);
  });

  const copyFullBtn = document.createElement('button');
  copyFullBtn.type = 'button';
  copyFullBtn.className = 'btn btn-sm';
  copyFullBtn.textContent = 'Copy line';
  copyFullBtn.title = 'Copy "number header"';
  copyFullBtn.addEventListener('click', async () => {
    const full = ticket.header ? `${ticket.number} ${ticket.header}` : ticket.number;
    await copyToClipboard(full);
    showToast('Copied ticket line');
  });

  topRow.appendChild(numInput);
  topRow.appendChild(copyNumBtn);
  topRow.appendChild(copyFullBtn);
  scroll.appendChild(topRow);

  const numError = document.createElement('div');
  numError.className = 'detail-number-error';
  scroll.appendChild(numError);

  numInput.addEventListener('input', () => {
    const val = numInput.value.trim();
    if (!val) {
      numError.textContent = 'Ticket number cannot be empty.';
      numError.classList.add('visible');
      return;
    }
    const key = normalizeNumberKey(val);
    const dup = state.tickets.find(t => t.id !== ticket.id && t.numberKey === key);
    if (dup) {
      numError.textContent = `Ticket ${dup.number} already exists.`;
      numError.classList.add('visible');
      return;
    }
    numError.classList.remove('visible');
    ticket.number = val;
    ticket.numberKey = key;
    ticket.updatedAt = toLocalISOString(new Date());
    saveState();
    updateRowTextInPlace(ticket);
  });

  numInput.addEventListener('blur', () => {
    if (numError.classList.contains('visible')) {
      numInput.value = ticket.number;
      numError.classList.remove('visible');
    }
  });

  const headerInput = document.createElement('textarea');
  headerInput.id = 'detail-header-input';
  headerInput.className = 'detail-header-input';
  headerInput.placeholder = '(no title)';
  headerInput.value = ticket.header;
  headerInput.rows = 2;
  headerInput.setAttribute('aria-label', 'Ticket header');
  headerInput.addEventListener('input', () => {
    ticket.header = headerInput.value;
    ticket.updatedAt = toLocalISOString(new Date());
    saveState();
    updateRowTextInPlace(ticket);
  });
  scroll.appendChild(headerInput);

  const custGroup = document.createElement('div');
  custGroup.className = 'field-group';
  const custLabel = document.createElement('label');
  custLabel.className = 'field-label';
  custLabel.htmlFor = 'detail-customer-select';
  custLabel.textContent = 'Customer';
  const custSelect = document.createElement('select');
  custSelect.id = 'detail-customer-select';
  custSelect.className = 'field-select';
  populateCustomerSelect(custSelect, ticket.customerId);
  custSelect.addEventListener('change', () => {
    if (custSelect.value === NEW_CUSTOMER_SENTINEL) {
      custSelect.value = ticket.customerId || UNASSIGNED_VALUE;
      openNewCustomerDialog((newCustomer) => {
        moveTicketToCustomer(ticket.id, newCustomer.id, false);
        showToast(`Created "${newCustomer.name}" and assigned ${ticket.number}`);
      });
      return;
    }
    const targetId = custSelect.value === UNASSIGNED_VALUE ? null : custSelect.value;
    moveTicketToCustomer(ticket.id, targetId, false);
  });
  custGroup.appendChild(custLabel);
  custGroup.appendChild(custSelect);
  scroll.appendChild(custGroup);

  const statusGroup = document.createElement('div');
  statusGroup.className = 'field-group';
  const statusLabel = document.createElement('span');
  statusLabel.className = 'field-label';
  statusLabel.textContent = 'Status';
  const statusGrid = document.createElement('div');
  statusGrid.className = 'status-grid';

  for (const sKey of STATUS_ORDER) {
    const meta = STATUS_META[sKey];
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'status-pill' + (ticket.status === sKey ? ' active' : '');
    pill.dataset.status = sKey;
    pill.disabled = isCompleted;
    pill.innerHTML = `
      <span class="pill-icon" aria-hidden="true">${meta.icon}</span>
      <span>${escapeHtml(meta.short)}</span>
      <span class="pill-key">${meta.key}</span>
    `;
    pill.title = `${meta.label} (Key ${meta.key})`;
    pill.addEventListener('click', () => setTicketStatus(ticket.id, sKey));
    statusGrid.appendChild(pill);
  }
  statusGroup.appendChild(statusLabel);
  statusGroup.appendChild(statusGrid);
  scroll.appendChild(statusGroup);

  if (!isCompleted) {
    const checkToggle = document.createElement('button');
    checkToggle.type = 'button';
    checkToggle.className = 'checked-toggle-btn' + (checked ? ' is-checked' : '');
    checkToggle.textContent = checked
      ? `✓ Checked this shift (${formatTimeOnly(ticket.checkedAt)})`
      : '○ Not checked this shift — Mark checked';
    checkToggle.title = 'Toggle checked this shift (Space)';
    checkToggle.addEventListener('click', () => toggleTicketChecked(ticket.id));
    scroll.appendChild(checkToggle);
  } else {
    const compNotice = document.createElement('div');
    compNotice.style.cssText = 'font-size:12.5px; color:var(--checked-color); background:var(--checked-bg); padding:8px 10px; border-radius:var(--radius-md); font-weight:500;';
    compNotice.textContent = `✔ Completed ${formatCompletedAt(ticket.completedAt)}`;
    scroll.appendChild(compNotice);
  }

  const nextGroup = document.createElement('div');
  nextGroup.className = 'field-group';
  const nextLabel = document.createElement('label');
  nextLabel.className = 'field-label';
  nextLabel.htmlFor = 'detail-next-action';
  nextLabel.textContent = 'Next action';
  const nextArea = document.createElement('textarea');
  nextArea.id = 'detail-next-action';
  nextArea.className = 'field-textarea';
  nextArea.placeholder = 'What needs to be done next? (First line shows in the list)';
  nextArea.value = ticket.nextAction;
  nextArea.addEventListener('input', () => {
    ticket.nextAction = nextArea.value;
    ticket.updatedAt = toLocalISOString(new Date());
    saveState();
    updateRowTextInPlace(ticket);
  });
  nextGroup.appendChild(nextLabel);
  nextGroup.appendChild(nextArea);
  scroll.appendChild(nextGroup);

  const fuGroup = document.createElement('div');
  fuGroup.className = 'field-group';
  const fuLabel = document.createElement('label');
  fuLabel.className = 'field-label';
  fuLabel.htmlFor = 'detail-followup';
  fuLabel.innerHTML = '<span>Follow-up</span>' +
    (isFollowUpDue(ticket) ? '<span style="color:var(--status-action);">Due now</span>' : '');
  const fuRow = document.createElement('div');
  fuRow.className = 'followup-row';

  const fuInput = document.createElement('input');
  fuInput.id = 'detail-followup';
  fuInput.className = 'field-control';
  fuInput.type = 'datetime-local';
  fuInput.value = toDatetimeLocalValue(ticket.followUpAt);
  fuInput.addEventListener('change', () => {
    ticket.followUpAt = fuInput.value ? toLocalISOString(new Date(fuInput.value)) : null;
    ticket.updatedAt = toLocalISOString(new Date());
    saveState(true);
    renderSidebar();
    renderTicketList();
    renderViewHeader();
    fuLabel.innerHTML = '<span>Follow-up</span>' +
      (isFollowUpDue(ticket) ? '<span style="color:var(--status-action);">Due now</span>' : '');
  });

  const fuClear = document.createElement('button');
  fuClear.type = 'button';
  fuClear.className = 'btn btn-sm';
  fuClear.textContent = 'Clear';
  fuClear.title = 'Clear follow-up time';
  fuClear.addEventListener('click', () => {
    ticket.followUpAt = null;
    ticket.updatedAt = toLocalISOString(new Date());
    saveState(true);
    renderAll();
  });

  fuRow.appendChild(fuInput);
  fuRow.appendChild(fuClear);

  const presets = document.createElement('div');
  presets.className = 'followup-presets';
  const presetDefs = [
    { label: '+1h', fn: () => new Date(Date.now() + 3600 * 1000) },
    { label: '+3h', fn: () => new Date(Date.now() + 3 * 3600 * 1000) },
    { label: 'Tomorrow 09:00', fn: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d;
    }}
  ];
  for (const p of presetDefs) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'preset-chip';
    chip.textContent = p.label;
    chip.addEventListener('click', () => {
      const d = p.fn();
      d.setSeconds(0, 0);
      ticket.followUpAt = toLocalISOString(d);
      ticket.updatedAt = toLocalISOString(new Date());
      saveState(true);
      renderAll();
    });
    presets.appendChild(chip);
  }

  fuGroup.appendChild(fuLabel);
  fuGroup.appendChild(fuRow);
  fuGroup.appendChild(presets);
  scroll.appendChild(fuGroup);

  const notesGroup = document.createElement('div');
  notesGroup.className = 'field-group';
  const notesLabel = document.createElement('label');
  notesLabel.className = 'field-label';
  notesLabel.htmlFor = 'detail-notes';
  notesLabel.textContent = 'Notes';
  const notesArea = document.createElement('textarea');
  notesArea.id = 'detail-notes';
  notesArea.className = 'field-textarea notes-area';
  notesArea.placeholder = 'Extra context (not shown in the ticket list)';
  notesArea.value = ticket.notes;
  notesArea.addEventListener('input', () => {
    ticket.notes = notesArea.value;
    ticket.updatedAt = toLocalISOString(new Date());
    saveState();
  });
  notesGroup.appendChild(notesLabel);
  notesGroup.appendChild(notesArea);
  scroll.appendChild(notesGroup);

  if (ticket.rawLine) {
    const rawBox = document.createElement('div');
    rawBox.className = 'raw-line-box';
    rawBox.innerHTML = `<div>Original pasted line</div><div class="raw-line-code">${escapeHtml(ticket.rawLine)}</div>`;
    scroll.appendChild(rawBox);
  }

  pane.appendChild(scroll);

  const footer = document.createElement('div');
  footer.className = 'detail-footer';

  if (!isCompleted) {
    const completeMainBtn = document.createElement('button');
    completeMainBtn.type = 'button';
    completeMainBtn.className = 'btn btn-success btn-complete-main';
    completeMainBtn.textContent = 'Complete ✔';
    completeMainBtn.title = `Complete ticket (${SC_COMPLETE})`;
    completeMainBtn.addEventListener('click', () => completeTicket(ticket.id));
    footer.appendChild(completeMainBtn);
  } else {
    const reopenMainBtn = document.createElement('button');
    reopenMainBtn.type = 'button';
    reopenMainBtn.className = 'btn btn-primary btn-complete-main';
    reopenMainBtn.textContent = '↺ Reopen ticket';
    reopenMainBtn.addEventListener('click', () => reopenTicket(ticket.id));
    footer.appendChild(reopenMainBtn);
  }

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'btn btn-danger btn-icon';
  delBtn.textContent = '🗑';
  delBtn.title = 'Delete ticket permanently (Delete)';
  delBtn.setAttribute('aria-label', 'Delete ticket permanently');
  delBtn.addEventListener('click', () => deleteTicketPermanent(ticket.id));
  footer.appendChild(delBtn);

  pane.appendChild(footer);
}

function updateRowTextInPlace(ticket) {
  const row = document.querySelector(`.ticket-row[data-ticket-id="${CSS.escape(ticket.id)}"]`);
  if (!row) return;
  const numEl = row.querySelector('.ticket-number');
  if (numEl) numEl.textContent = ticket.number;
  const headerEl = row.querySelector('.ticket-header-text');
  if (headerEl) {
    headerEl.textContent = ticket.header || '(no title)';
    headerEl.title = ticket.header || '(no title)';
    headerEl.classList.toggle('empty-title', !ticket.header);
  }

  const body = row.querySelector('.ticket-body');
  if (body) {
    const firstLine = (ticket.nextAction || '').split(/\r?\n/).map(s => s.trim()).find(Boolean);
    let nextEl = body.querySelector('.ticket-next-action');
    if (firstLine) {
      if (!nextEl) {
        nextEl = document.createElement('div');
        nextEl.className = 'ticket-next-action';
        body.appendChild(nextEl);
      }
      nextEl.textContent = `→ ${firstLine}`;
      nextEl.title = ticket.nextAction;
    } else if (nextEl) {
      nextEl.remove();
    }
  }
}

function renderSelectionAndDetail() {
  const rows = document.querySelectorAll('.ticket-row');
  for (const r of rows) {
    r.classList.toggle('selected', r.dataset.ticketId === ui.selectedTicketId);
  }
  renderDetailPane();
}

function renderAll() {
  applyTheme();
  renderTopBarAndBanner();
  renderSidebar();
  renderViewHeader();
  renderTicketList();
  renderDetailPane();
}

/* ===================================================================
   Modals & Dialogs
   =================================================================== */
function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

function getOpenModalId() {
  const all = document.querySelectorAll('.modal-backdrop.open');
  return all.length > 0 ? all[all.length - 1].id : null;
}

function openConfirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  const titleEl = document.getElementById('modal-dialog-title');
  const bodyEl = document.getElementById('modal-dialog-body');
  const footerEl = document.getElementById('modal-dialog-footer');

  titleEl.textContent = title;
  bodyEl.innerHTML = `<p style="margin:0; font-size:13.5px; color:var(--text-secondary); line-height:1.5;">${escapeHtml(message)}</p>`;
  footerEl.innerHTML = '';

  const right = document.createElement('div');
  right.className = 'modal-footer-right';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => closeModal('modal-dialog'));

  const okBtn = document.createElement('button');
  okBtn.type = 'button';
  okBtn.className = 'btn ' + (danger ? 'btn-danger-solid' : 'btn-primary');
  okBtn.textContent = confirmLabel;
  okBtn.addEventListener('click', () => {
    closeModal('modal-dialog');
    if (onConfirm) onConfirm();
  });

  right.appendChild(cancelBtn);
  right.appendChild(okBtn);
  footerEl.appendChild(right);

  openModal('modal-dialog');
  okBtn.focus();
}

function openNewCustomerDialog(onCreated) {
  const titleEl = document.getElementById('modal-dialog-title');
  const bodyEl = document.getElementById('modal-dialog-body');
  const footerEl = document.getElementById('modal-dialog-footer');

  titleEl.textContent = 'New customer';
  bodyEl.innerHTML = `
    <div class="field-group">
      <label class="field-label" for="dialog-cust-name">Customer name</label>
      <input id="dialog-cust-name" class="field-control" type="text" placeholder="e.g. Contoso" autocomplete="off">
      <span id="dialog-cust-err" style="font-size:12px; color:var(--status-action); display:none;"></span>
    </div>
  `;
  footerEl.innerHTML = '';

  const input = document.getElementById('dialog-cust-name');
  const errEl = document.getElementById('dialog-cust-err');

  const submit = () => {
    const res = createCustomer(input.value);
    if (res.error) {
      errEl.textContent = res.error;
      errEl.style.display = 'block';
      input.focus();
      return;
    }
    closeModal('modal-dialog');
    if (onCreated) {
      onCreated(res.customer);
    } else {
      renderAll();
      showToast(`Created customer "${res.customer.name}"`);
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });

  const right = document.createElement('div');
  right.className = 'modal-footer-right';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => closeModal('modal-dialog'));

  const createBtn = document.createElement('button');
  createBtn.type = 'button';
  createBtn.className = 'btn btn-primary';
  createBtn.textContent = 'Create';
  createBtn.addEventListener('click', submit);

  right.appendChild(cancelBtn);
  right.appendChild(createBtn);
  footerEl.appendChild(right);

  openModal('modal-dialog');
  setTimeout(() => input.focus(), 10);
}

function openRenameCustomerDialog(customerId) {
  const cust = getCustomerById(state, customerId);
  if (!cust) return;

  const titleEl = document.getElementById('modal-dialog-title');
  const bodyEl = document.getElementById('modal-dialog-body');
  const footerEl = document.getElementById('modal-dialog-footer');

  titleEl.textContent = 'Rename customer';
  bodyEl.innerHTML = `
    <div class="field-group">
      <label class="field-label" for="dialog-cust-name">New name</label>
      <input id="dialog-cust-name" class="field-control" type="text" autocomplete="off">
      <span id="dialog-cust-err" style="font-size:12px; color:var(--status-action); display:none;"></span>
    </div>
  `;
  footerEl.innerHTML = '';

  const input = document.getElementById('dialog-cust-name');
  input.value = cust.name;
  const errEl = document.getElementById('dialog-cust-err');

  const submit = () => {
    const res = renameCustomer(customerId, input.value);
    if (res.error) {
      errEl.textContent = res.error;
      errEl.style.display = 'block';
      input.focus();
      return;
    }
    closeModal('modal-dialog');
    renderAll();
    showToast(`Renamed to "${res.customer.name}"`);
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });

  const right = document.createElement('div');
  right.className = 'modal-footer-right';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => closeModal('modal-dialog'));

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'btn btn-primary';
  saveBtn.textContent = 'Rename';
  saveBtn.addEventListener('click', submit);

  right.appendChild(cancelBtn);
  right.appendChild(saveBtn);
  footerEl.appendChild(right);

  openModal('modal-dialog');
  setTimeout(() => { input.focus(); input.select(); }, 10);
}

function openDeleteCustomerDialog(customerId) {
  const cust = getCustomerById(state, customerId);
  if (!cust) return;
  const custTickets = state.tickets.filter(t => t.customerId === customerId);

  if (custTickets.length === 0) {
    openConfirmDialog({
      title: `Delete "${cust.name}"?`,
      message: 'This customer has no tickets.',
      confirmLabel: 'Delete',
      danger: true,
      onConfirm: () => {
        deleteCustomer(customerId, 'move');
        showToast(`Deleted customer "${cust.name}"`);
      }
    });
    return;
  }

  const titleEl = document.getElementById('modal-dialog-title');
  const bodyEl = document.getElementById('modal-dialog-body');
  const footerEl = document.getElementById('modal-dialog-footer');

  titleEl.textContent = `Delete "${cust.name}"?`;
  bodyEl.innerHTML = `
    <p style="margin:0; font-size:13.5px; color:var(--text-secondary); line-height:1.5;">
      This customer has <strong>${custTickets.length} ${custTickets.length === 1 ? 'ticket' : 'tickets'}</strong>. What should happen to them?
    </p>
  `;
  footerEl.innerHTML = '';

  const right = document.createElement('div');
  right.className = 'modal-footer-right';
  right.style.flexWrap = 'wrap';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => closeModal('modal-dialog'));

  const delTicketsBtn = document.createElement('button');
  delTicketsBtn.type = 'button';
  delTicketsBtn.className = 'btn btn-danger';
  delTicketsBtn.textContent = 'Delete tickets too';
  delTicketsBtn.addEventListener('click', () => {
    closeModal('modal-dialog');
    deleteCustomer(customerId, 'delete');
    showToast(`Deleted "${cust.name}" and ${custTickets.length} tickets`);
  });

  const moveBtn = document.createElement('button');
  moveBtn.type = 'button';
  moveBtn.className = 'btn btn-primary';
  moveBtn.textContent = 'Move to Unassigned';
  moveBtn.addEventListener('click', () => {
    closeModal('modal-dialog');
    deleteCustomer(customerId, 'move');
    showToast(`Deleted "${cust.name}"; moved ${custTickets.length} tickets to Unassigned`);
  });

  right.appendChild(cancelBtn);
  right.appendChild(delTicketsBtn);
  right.appendChild(moveBtn);
  footerEl.appendChild(right);

  openModal('modal-dialog');
  moveBtn.focus();
}

/* ===================================================================
   Corrupted / Unsupported Schema Recovery Dialog (NFR-R3, NFR-R4)
   =================================================================== */
function showLoadRecoveryDialog(loadRes) {
  const titleEl = document.getElementById('modal-dialog-title');
  const bodyEl = document.getElementById('modal-dialog-body');
  const footerEl = document.getElementById('modal-dialog-footer');

  const isUnsupported = loadRes.status === 'unsupported_version';
  titleEl.textContent = isUnsupported ? 'Newer Shiftline data version' : 'Data file could not be read';

  const latestBackup = (loadRes.backups && loadRes.backups.length > 0) ? loadRes.backups[0] : null;
  let details = `<p style="margin:0; font-size:13.5px; color:var(--text-secondary); line-height:1.5;">${escapeHtml(loadRes.error || 'Saved Shiftline data could not be loaded.')}</p>`;
  if (loadRes.corruptedFile) {
    details += `<div class="raw-line-code" style="margin-top:8px;">Broken file preserved at:<br>${escapeHtml(loadRes.corruptedFile)}</div>`;
  }
  if (latestBackup) {
    details += `<p style="margin:6px 0 0; font-size:13px; color:var(--text-primary);">Latest local backup available: <code>${escapeHtml(latestBackup.filename)}</code></p>`;
  }

  bodyEl.innerHTML = details;
  footerEl.innerHTML = '';

  const right = document.createElement('div');
  right.className = 'modal-footer-right';
  right.style.flexWrap = 'wrap';

  if (bridge.isDesktop()) {
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn';
    openBtn.textContent = 'Open folder';
    openBtn.addEventListener('click', () => bridge.openDataFolder());
    right.appendChild(openBtn);
  } else if (loadRes.rawCorrupted) {
    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'btn';
    dlBtn.textContent = 'Download raw data';
    dlBtn.addEventListener('click', () => {
      const blob = new Blob([loadRes.rawCorrupted], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'shiftline-corrupted-data.json';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    right.appendChild(dlBtn);
  }

  if (latestBackup && bridge.isDesktop()) {
    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn btn-primary';
    restoreBtn.textContent = 'Restore latest backup';
    restoreBtn.addEventListener('click', async () => {
      try {
        const restored = await bridge.restoreBackup(latestBackup.path);
        storageLocked = false;
        state = normalizeLoadedState(restored);
        closeModal('modal-dialog');
        renderAll();
        showToast(`Restored ${latestBackup.filename}`);
      } catch (err) {
        showToast(`Restore failed: ${err?.message || err}`);
      }
    });
    right.appendChild(restoreBtn);
  }

  if (!isUnsupported) {
    const freshBtn = document.createElement('button');
    freshBtn.type = 'button';
    freshBtn.className = 'btn btn-danger';
    freshBtn.textContent = 'Start fresh';
    freshBtn.addEventListener('click', () => {
      storageLocked = false;
      state = createDefaultState();
      saveState(true);
      closeModal('modal-dialog');
      renderAll();
    });
    right.appendChild(freshBtn);
  }

  footerEl.appendChild(right);
  openModal('modal-dialog');
}

/* ===================================================================
   Paste Preview Modal
   =================================================================== */
async function handlePasteButtonClick() {
  let clipText = '';
  try {
    if (navigator.clipboard && navigator.clipboard.readText) {
      clipText = await navigator.clipboard.readText();
    }
  } catch (_) {}
  openPasteModal(clipText, !clipText.trim());
}

function openPasteModal(rawText, showRawEditor = false) {
  ui.pasteDefaultCustomerId = getActiveCustomerContext();
  ui.pasteRawOpen = Boolean(showRawEditor);

  const rawWrap = document.getElementById('paste-raw-wrap');
  const rawInput = document.getElementById('paste-raw-input');
  const toggleBtn = document.getElementById('btn-toggle-raw-paste');

  rawInput.value = rawText || '';
  rawWrap.style.display = ui.pasteRawOpen ? 'block' : 'none';
  toggleBtn.textContent = ui.pasteRawOpen ? 'Hide raw text' : 'Edit pasted text';

  const custSelect = document.getElementById('paste-customer-select');
  populateCustomerSelect(custSelect, ui.pasteDefaultCustomerId);

  reparsePasteModal(rawInput.value);
  openModal('modal-paste');

  if (ui.pasteRawOpen) {
    setTimeout(() => rawInput.focus(), 10);
  } else {
    setTimeout(() => document.getElementById('btn-paste-import').focus(), 10);
  }
}

function reparsePasteModal(rawText, preserveOverrides = false) {
  const prevByKey = new Map();
  if (preserveOverrides) {
    for (const prev of ui.pasteItems) {
      if (prev.numberKey) {
        prevByKey.set(prev.numberKey, {
          customerId: prev.customerId,
          customerOverridden: prev.customerOverridden,
          selected: prev.selected
        });
      }
    }
  }

  const items = parseBulkText(
    rawText,
    state.tickets,
    state.settings.customParsePatterns,
    state.settings.tabHeaderColumns
  );
  for (const item of items) {
    if (item.result === 'new') {
      const prev = preserveOverrides && item.numberKey ? prevByKey.get(item.numberKey) : null;
      if (prev && prev.customerOverridden) {
        item.customerId = prev.customerId;
        item.customerOverridden = true;
      } else {
        item.customerId = ui.pasteDefaultCustomerId;
        item.customerOverridden = false;
      }
      if (prev) item.selected = prev.selected;
    } else if (preserveOverrides && item.numberKey && prevByKey.has(item.numberKey)) {
      const actionable = item.result === 'update' || item.result === 'reopen';
      if (actionable) item.selected = prevByKey.get(item.numberKey).selected;
    }
  }
  ui.pasteItems = items;
  renderPasteTabColumnSelector(items);
  renderPastePreviewTable();
}

function renderPasteTabColumnSelector(items) {
  const wrap = document.getElementById('paste-tab-col-wrap');
  const sel = document.getElementById('paste-tab-col-select');
  if (!wrap || !sel) return;

  const opts = detectTabColumnOptions(items);
  if (!opts) {
    ui.pasteTabColCount = null;
    wrap.style.display = 'none';
    return;
  }

  ui.pasteTabColCount = opts.colCount;
  sel.innerHTML = '';
  for (const col of opts.columns) {
    if (col.isNumber) continue;
    const option = document.createElement('option');
    option.value = String(col.idx);
    const preview = col.sample.length > 26 ? `${col.sample.slice(0, 26)}…` : col.sample;
    option.textContent = `Col ${col.idx + 1}: "${preview}"`;
    sel.appendChild(option);
  }
  if (opts.currentHeaderIdx >= 0) {
    sel.value = String(opts.currentHeaderIdx);
  }
  wrap.style.display = 'inline-flex';
}

function renderPastePreviewTable() {
  const tbody = document.getElementById('paste-preview-tbody');
  tbody.innerHTML = '';

  const badgeMeta = {
    new:     { cls: 'new',     text: '✚ New' },
    update:  { cls: 'update',  text: '✎ Update' },
    reopen:  { cls: 'reopen',  text: '↺ Reopen' },
    exists:  { cls: 'exists',  text: '• Exists' },
    skipped: { cls: 'skipped', text: '⊘ Skipped' },
    dup:     { cls: 'dup',     text: '⊘ Dup in paste' }
  };

  if (ui.pasteItems.length === 0) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">Paste ticket lines in the box above to preview how they will be parsed.</td>`;
    tbody.appendChild(tr);
  } else {
    ui.pasteItems.forEach((item) => {
      const tr = document.createElement('tr');
      if (item.result === 'skipped') tr.className = 'row-skipped';
      else if (item.result === 'exists') tr.className = 'row-exists';
      else if (item.result === 'dup') tr.className = 'row-dup';

      const tdCheck = document.createElement('td');
      const actionable = item.result === 'new' || item.result === 'update' || item.result === 'reopen';
      if (actionable) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = item.selected;
        cb.setAttribute('aria-label', `Include ${item.number}`);
        cb.addEventListener('change', () => {
          item.selected = cb.checked;
          updatePasteSummary();
        });
        tdCheck.appendChild(cb);
      }
      tr.appendChild(tdCheck);

      const tdRes = document.createElement('td');
      const b = badgeMeta[item.result] || badgeMeta.skipped;
      tdRes.innerHTML = `<span class="paste-badge ${b.cls}">${b.text}</span>`;
      tr.appendChild(tdRes);

      const tdNum = document.createElement('td');
      if (item.result === 'new') {
        const numIn = document.createElement('input');
        numIn.type = 'text';
        numIn.className = 'paste-inline-input mono';
        numIn.value = item.number || '';
        numIn.addEventListener('input', () => {
          item.number = numIn.value.trim();
          item.numberKey = normalizeNumberKey(item.number);
        });
        tdNum.appendChild(numIn);
      } else {
        tdNum.innerHTML = `<span style="font-family:var(--font-mono);">${escapeHtml(item.number || '—')}</span>`;
      }
      tr.appendChild(tdNum);

      const tdHeader = document.createElement('td');
      if (actionable) {
        const hdrIn = document.createElement('input');
        hdrIn.type = 'text';
        hdrIn.className = 'paste-inline-input';
        hdrIn.value = item.header || '';
        hdrIn.placeholder = '(no title)';
        hdrIn.addEventListener('input', () => {
          item.header = hdrIn.value;
        });
        tdHeader.appendChild(hdrIn);
      } else {
        tdHeader.textContent = item.result === 'skipped' ? `"${item.rawLine}"` : (item.header || '(no title)');
      }
      tr.appendChild(tdHeader);

      const tdCust = document.createElement('td');
      if (item.result === 'new') {
        const sel = document.createElement('select');
        sel.className = 'paste-row-select';
        sel.setAttribute('aria-label', `Customer for ${item.number}`);
        populateCustomerSelect(sel, item.customerId);
        sel.addEventListener('change', () => {
          if (sel.value === NEW_CUSTOMER_SENTINEL) {
            sel.value = item.customerId || UNASSIGNED_VALUE;
            openNewCustomerDialog((newCustomer) => {
              item.customerId = newCustomer.id;
              item.customerOverridden = true;
              populateCustomerSelect(document.getElementById('paste-customer-select'), ui.pasteDefaultCustomerId);
              renderSidebar();
              renderPastePreviewTable();
            });
            return;
          }
          item.customerId = sel.value === UNASSIGNED_VALUE ? null : sel.value;
          item.customerOverridden = true;
        });
        tdCust.appendChild(sel);
      } else if (item.existingTicketId) {
        tdCust.style.color = 'var(--text-muted)';
        tdCust.textContent = getCustomerName(state, item.customerId);
      } else {
        tdCust.style.color = 'var(--text-muted)';
        tdCust.textContent = '—';
      }
      tr.appendChild(tdCust);

      tbody.appendChild(tr);
    });
  }

  updatePasteSummary();
}

function updatePasteSummary() {
  let nNew = 0, nUpd = 0, nReopen = 0, nSkip = 0, nExists = 0, nDup = 0;
  let selectedCount = 0;

  for (const item of ui.pasteItems) {
    if (item.result === 'new') { nNew++; if (item.selected) selectedCount++; }
    else if (item.result === 'update') { nUpd++; if (item.selected) selectedCount++; }
    else if (item.result === 'reopen') { nReopen++; if (item.selected) selectedCount++; }
    else if (item.result === 'skipped') nSkip++;
    else if (item.result === 'exists') nExists++;
    else if (item.result === 'dup') nDup++;
  }

  const parts = [];
  if (nNew) parts.push(`${nNew} new`);
  if (nUpd) parts.push(`${nUpd} update`);
  if (nReopen) parts.push(`${nReopen} reopen`);
  if (nExists) parts.push(`${nExists} already exist`);
  if (nSkip) parts.push(`${nSkip} skipped`);
  if (nDup) parts.push(`${nDup} duplicate in paste`);

  document.getElementById('paste-summary').textContent = parts.join(' · ') || 'Nothing to import';
  const importBtn = document.getElementById('btn-paste-import');
  importBtn.textContent = `Import (${selectedCount})`;
  importBtn.disabled = selectedCount === 0;
}

function commitPasteImport() {
  const nowIso = toLocalISOString(new Date());
  let added = 0, updated = 0, reopened = 0;
  let lastTouchedId = null;

  const existingKeys = new Set(state.tickets.map(t => t.numberKey));

  for (const item of ui.pasteItems) {
    if (!item.selected) continue;

    if (item.result === 'new') {
      if (!item.number || !item.numberKey || existingKeys.has(item.numberKey)) continue;
      const customerId = item.customerId || null;
      const ticket = {
        id: generateId('t'),
        number: item.number,
        numberKey: item.numberKey,
        header: item.header || '',
        rawLine: item.rawLine,
        customerId,
        status: 'action',
        nextAction: '',
        notes: '',
        followUpAt: null,
        checkedAt: null,
        completedAt: null,
        sortOrder: getNextSortOrder(state, customerId),
        createdAt: nowIso,
        updatedAt: nowIso
      };
      state.tickets.push(ticket);
      existingKeys.add(ticket.numberKey);
      lastTouchedId = ticket.id;
      added++;
    } else if (item.result === 'update') {
      const t = state.tickets.find(x => x.id === item.existingTicketId);
      if (t && item.header) {
        t.header = item.header;
        t.rawLine = item.rawLine;
        t.updatedAt = nowIso;
        lastTouchedId = t.id;
        updated++;
      }
    } else if (item.result === 'reopen') {
      const t = state.tickets.find(x => x.id === item.existingTicketId);
      if (t) {
        t.completedAt = null;
        t.checkedAt = null;
        if (item.header && item.header !== t.header) {
          t.header = item.header;
        }
        t.sortOrder = getNextSortOrder(state, t.customerId);
        t.updatedAt = nowIso;
        lastTouchedId = t.id;
        reopened++;
      }
    }
  }

  closeModal('modal-paste');
  if (added + updated + reopened > 0) {
    if (lastTouchedId) ui.selectedTicketId = lastTouchedId;
    if (ui.activeView === 'completed') ui.activeView = 'all';
    saveState(true);
    renderAll();

    const summary = [];
    if (added) summary.push(`${added} added`);
    if (updated) summary.push(`${updated} updated`);
    if (reopened) summary.push(`${reopened} reopened`);
    showToast(`Imported: ${summary.join(', ')}`);
  }
}

/* ===================================================================
   Handover Modal
   =================================================================== */
function openHandoverModal() {
  const incMon = document.getElementById('handover-inc-monitoring');
  const incNotes = document.getElementById('handover-inc-notes');
  const textarea = document.getElementById('handover-text');

  incMon.checked = false;
  incNotes.checked = false;
  textarea.value = buildHandoverText(state, false, false);
  openModal('modal-handover');
  setTimeout(() => document.getElementById('btn-handover-copy').focus(), 10);
}

/* ===================================================================
   Settings Modal, Storage Info, Cloud Guard (NFR-L4) & Export/Import
   =================================================================== */
async function openSettingsModal() {
  document.getElementById('setting-shift-start').value = state.settings.usualShiftStart || '16:00';
  document.getElementById('setting-theme').value = state.settings.theme || 'system';
  document.getElementById('setting-sound').checked = Boolean(state.settings.completionSound);
  document.getElementById('setting-customer-sort').value = state.settings.customerSortMode || 'alpha';
  document.getElementById('setting-followup-notifications').checked = state.settings.followUpNotifications !== false;
  document.getElementById('setting-notifications-row').style.display = bridge.isDesktop() ? '' : 'none';
  document.getElementById('setting-auto-remove-days').value = state.settings.autoRemoveCompletedDays || '';
  document.getElementById('pattern-new-input').value = '';
  document.getElementById('pattern-error').style.display = 'none';
  document.getElementById('pattern-test-input').value = '';
  document.getElementById('pattern-test-result').style.display = 'none';

  renderPatternList();
  await refreshDesktopStorageUI();
  await refreshScheduledBackupUI();
  openModal('modal-settings');
}

function updatePassiveBackupIndicator(config) {
  const dot = document.getElementById('settings-backup-alert-dot');
  const btn = document.getElementById('btn-settings');
  if (!dot || !btn) return;
  const hasErr = Boolean(config && config.enabled && config.lastError);
  dot.classList.toggle('visible', hasErr);
  if (hasErr) {
    const when = config.lastErrorAt ? ` (${formatCompletedAt(config.lastErrorAt)})` : '';
    btn.title = `Last scheduled backup failed${when}: ${config.lastError}`;
  } else {
    btn.title = 'Settings';
  }
}

async function runPassiveScheduledBackupCheck(trigger) {
  if (!bridge.isDesktop() || storageLocked) return;
  try {
    const res = await bridge.evaluateScheduledBackup(state, trigger);
    if (res && res.config) {
      if (scheduledBackupState) {
        scheduledBackupState.config = res.config;
      }
      updatePassiveBackupIndicator(res.config);
    }
  } catch (_) {
    // Passive only: never interrupt active shift work with modal popups
  }
}

function syncScheduledBackupFormUI() {
  const mode = document.getElementById('sched-backup-mode').value;
  const cadence = document.getElementById('sched-backup-cadence').value;
  const dir = document.getElementById('sched-backup-dir').value.trim();
  const isEncrypted = mode === 'encrypted';
  const isEnabled = cadence !== 'off';

  document.getElementById('sched-plaintext-warning').style.display = isEncrypted ? 'none' : 'block';

  const prevMode = scheduledBackupState?.config?.lastBackupMode || scheduledBackupState?.config?.mode;
  const showModeSwitch = isEncrypted && prevMode === 'unencrypted';
  document.getElementById('sched-mode-switch-notice').style.display = showModeSwitch ? 'block' : 'none';

  const secretPanel = document.getElementById('sched-secret-panel');
  secretPanel.style.display = (isEncrypted && isEnabled) ? 'flex' : 'none';

  const openBtn = document.getElementById('btn-sched-open-folder');
  openBtn.disabled = !dir || !bridge.isDesktop();

  const runNowBtn = document.getElementById('btn-sched-run-now');
  runNowBtn.disabled = !bridge.isDesktop() || !scheduledBackupState?.config?.enabled || !scheduledBackupState?.config?.destinationDir;

  const cloudBanner = document.getElementById('sched-cloud-banner');
  const cloud = scheduledDraftCloudCheck;
  if (cloud?.isCloudSynced) {
    cloudBanner.style.display = 'block';
    if (isEncrypted) {
      cloudBanner.className = 'info-banner';
      cloudBanner.textContent = `🔒 Cloud-synced folder detected (${cloud.provider}). Backups are encrypted locally with Argon2id + XChaCha20-Poly1305 before writing.`;
    } else {
      cloudBanner.className = 'cloud-warning';
      cloudBanner.textContent = `⚠ Cloud-synced folder detected (${cloud.provider}): ${cloud.reason} Unencrypted backups saved here will be readable in plain text on the sync service.`;
    }
  } else {
    cloudBanner.style.display = 'none';
  }
}

async function refreshScheduledBackupUI() {
  const statusBanner = document.getElementById('sched-backup-status-banner');
  const errEl = document.getElementById('sched-backup-error');
  const keyringEl = document.getElementById('sched-keyring-status');
  const clearSecretBtn = document.getElementById('btn-sched-clear-secret');
  const secretInput = document.getElementById('sched-backup-secret');
  const listWrap = document.getElementById('sched-backup-list-wrap');
  const listEl = document.getElementById('sched-backup-list');

  errEl.style.display = 'none';
  secretInput.value = '';
  secretInput.type = 'password';

  if (!bridge.isDesktop()) {
    scheduledBackupState = null;
    scheduledDraftCloudCheck = null;
    document.getElementById('sched-backup-mode').value = 'encrypted';
    document.getElementById('sched-backup-cadence').value = 'off';
    document.getElementById('sched-backup-dir').value = '';
    statusBanner.className = 'info-banner';
    statusBanner.textContent = 'Scheduled backups are available in the Shiftline desktop app (Windows, macOS & Linux).';
    keyringEl.className = 'info-banner';
    keyringEl.textContent = 'OS credential store caching is used in the desktop app.';
    clearSecretBtn.style.display = 'none';
    listWrap.style.display = 'none';
    document.getElementById('btn-sched-choose-folder').disabled = true;
    document.getElementById('btn-sched-save').disabled = true;
    syncScheduledBackupFormUI();
    return;
  }

  document.getElementById('btn-sched-choose-folder').disabled = false;
  document.getElementById('btn-sched-save').disabled = false;

  try {
    const info = await bridge.getScheduledBackupStatus();
    scheduledBackupState = info;
    scheduledDraftCloudCheck = info?.cloudCheck || null;
    const cfg = info?.config || {};
    const kr = info?.keyringStatus || {};

    updatePassiveBackupIndicator(cfg);

    document.getElementById('sched-backup-mode').value = cfg.mode === 'unencrypted' ? 'unencrypted' : 'encrypted';
    document.getElementById('sched-backup-cadence').value = cfg.cadence || 'off';
    document.getElementById('sched-backup-dir').value = cfg.destinationDir || '';

    if (cfg.enabled && cfg.lastError) {
      statusBanner.className = 'cloud-warning';
      const when = cfg.lastErrorAt ? ` (${formatCompletedAt(cfg.lastErrorAt)})` : '';
      statusBanner.textContent = `⚠ Last backup failed${when}: ${cfg.lastError}`;
    } else if (cfg.enabled) {
      statusBanner.className = 'info-banner';
      const lastWhen = cfg.lastBackupAt ? formatCompletedAt(cfg.lastBackupAt) : 'pending';
      const modeLabel = cfg.mode === 'unencrypted' ? 'Unencrypted (.json)' : 'Encrypted (.slbak)';
      statusBanner.textContent = `✓ Backups active (${modeLabel}) · Last verified backup: ${lastWhen}`;
    } else {
      statusBanner.className = 'info-banner';
      statusBanner.textContent = 'Scheduled backups are off (opt-in). Choose a folder and schedule below to activate.';
    }

    if (kr.available) {
      keyringEl.className = 'info-banner';
      keyringEl.textContent = kr.hasStoredSecret
        ? `✓ Encryption secret cached in ${kr.providerLabel}. Leave the field blank to keep the existing secret, or enter a new one to rotate it.`
        : `✓ ${kr.providerLabel} is available to cache your encryption secret for silent scheduled backups.`;
      clearSecretBtn.style.display = kr.hasStoredSecret ? 'inline-flex' : 'none';
    } else {
      keyringEl.className = 'cloud-warning';
      keyringEl.textContent = `⚠ ${kr.unavailableReason || 'OS credential store is unavailable. Use manual encrypted export/restore or opt into scheduled unencrypted backups.'}`;
      clearSecretBtn.style.display = 'none';
    }

    const backups = info?.managedBackups || [];
    listEl.innerHTML = '';
    if (backups.length === 0) {
      listWrap.style.display = 'none';
    } else {
      listWrap.style.display = 'flex';
      for (const b of backups) {
        const row = document.createElement('div');
        row.className = 'backup-item';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'backup-item-name';
        nameSpan.textContent = `${b.encrypted ? '🔒' : '📄'} ${b.filename} (${formatFileSize(b.sizeBytes)})`;
        nameSpan.title = b.path;

        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'btn btn-sm';
        restoreBtn.textContent = 'Restore';
        restoreBtn.addEventListener('click', async () => {
          if (b.encrypted) {
            openDecryptRestoreDialog({ path: b.path, filename: b.filename, inspection: { encrypted: true } });
          } else {
            try {
              const preview = await bridge.previewRestoreBackup(b.path, null);
              confirmDesktopRestore(b.path, null, preview);
            } catch (err) {
              showToast(`Restore failed: ${err?.message || err}`);
            }
          }
        });

        row.appendChild(nameSpan);
        row.appendChild(restoreBtn);
        listEl.appendChild(row);
      }
    }

    syncScheduledBackupFormUI();
  } catch (err) {
    errEl.textContent = `Could not load scheduled backup status: ${err?.message || err}`;
    errEl.style.display = 'block';
  }
}

async function refreshDesktopStorageUI() {
  const section = document.getElementById('desktop-storage-section');
  if (!bridge.isDesktop()) {
    section.style.display = 'none';
    return;
  }
  section.style.display = 'flex';

  try {
    const info = await bridge.getStorageInfo(state.settings.backupFolder);
    if (!info) return;
    document.getElementById('setting-data-path').value = info.dataFile;
    document.getElementById('setting-backup-path').value = info.activeBackupDir;

    const checkUpdatesBtn = document.getElementById('btn-check-updates');
    const storeUpdatesNote = document.getElementById('settings-store-updates-note');
    if (checkUpdatesBtn && storeUpdatesNote) {
      const isStoreMsix = Boolean(info.isPackagedMsix);
      checkUpdatesBtn.style.display = isStoreMsix ? 'none' : '';
      storeUpdatesNote.style.display = isStoreMsix ? 'inline' : 'none';
    }

    const warnEl = document.getElementById('backup-cloud-warning');
    if (info.backupCloudCheck?.isCloudSynced) {
      warnEl.style.display = 'block';
      warnEl.textContent = `⚠ Cloud-synced folder detected (${info.backupCloudCheck.provider}): ${info.backupCloudCheck.reason} Backups saved here may leave this machine.`;
    } else {
      warnEl.style.display = 'none';
    }

    const listEl = document.getElementById('backup-list');
    listEl.innerHTML = '';
    if (!info.backups || info.backups.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:12px; color:var(--text-muted); font-style:italic;';
      empty.textContent = 'No automatic backups yet (created automatically on Start shift).';
      listEl.appendChild(empty);
    } else {
      for (const b of info.backups) {
        const row = document.createElement('div');
        row.className = 'backup-item';
        const nameSpan = document.createElement('span');
        nameSpan.className = 'backup-item-name';
        nameSpan.textContent = `${b.filename} (${formatFileSize(b.sizeBytes)})`;
        nameSpan.title = b.path;

        const restoreBtn = document.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'btn btn-sm';
        restoreBtn.textContent = 'Restore';
        restoreBtn.addEventListener('click', () => {
          openConfirmDialog({
            title: 'Restore local backup?',
            message: `Replace all current Shiftline data with backup "${b.filename}"?`,
            confirmLabel: 'Restore',
            danger: true,
            onConfirm: async () => {
              try {
                const data = await bridge.restoreBackup(b.path);
                storageLocked = false;
                state = normalizeLoadedState(data);
                ui.selectedTicketId = null;
                ui.activeView = 'all';
                closeModal('modal-settings');
                renderAll();
                showToast(`Restored backup ${b.filename}`);
              } catch (err) {
                showToast(`Restore failed: ${err?.message || err}`);
              }
            }
          });
        });

        row.appendChild(nameSpan);
        row.appendChild(restoreBtn);
        listEl.appendChild(row);
      }
    }
  } catch (err) {
    showToast(`Could not inspect local storage: ${err?.message || err}`);
  }
}

function renderPatternList() {
  const list = document.getElementById('pattern-list');
  list.innerHTML = '';
  const patterns = state.settings.customParsePatterns || [];
  if (patterns.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'font-size:12px; color:var(--text-muted); font-style:italic;';
    empty.textContent = 'No custom patterns configured.';
    list.appendChild(empty);
    return;
  }
  patterns.forEach((pat, idx) => {
    const item = document.createElement('div');
    item.className = 'pattern-item';
    const code = document.createElement('code');
    code.textContent = pat;
    code.title = pat;
    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'mini-icon-btn danger';
    rmBtn.textContent = '✕';
    rmBtn.title = 'Remove pattern';
    rmBtn.addEventListener('click', () => {
      state.settings.customParsePatterns.splice(idx, 1);
      saveState(true);
      renderPatternList();
      updatePatternTester();
    });
    item.appendChild(code);
    item.appendChild(rmBtn);
    list.appendChild(item);
  });
}

function updatePatternTester() {
  const input = document.getElementById('pattern-test-input').value;
  const out = document.getElementById('pattern-test-result');
  if (!input.trim()) {
    out.style.display = 'none';
    return;
  }
  const res = parseLine(input, state.settings.customParsePatterns, state.settings.tabHeaderColumns);
  out.style.display = 'block';
  if (!res || !res.number) {
    out.textContent = 'Result: Skipped (no ticket number found)';
  } else {
    out.textContent = `Rule: ${res.rule} | Number: ${res.number} (key: ${res.numberKey}) | Header: ${res.header || '(empty)'}`;
  }
}

async function openExportBackupModal(defaultMode = 'encrypted') {
  const mode = defaultMode === 'unencrypted' ? 'unencrypted' : 'encrypted';
  document.getElementById('export-mode-encrypted').checked = mode === 'encrypted';
  document.getElementById('export-mode-unencrypted').checked = mode === 'unencrypted';
  document.getElementById('export-secret-type-passphrase').checked = true;
  document.getElementById('export-secret-type-recovery').checked = false;
  document.getElementById('export-passphrase').value = '';
  document.getElementById('export-passphrase-confirm').value = '';
  document.getElementById('export-backup-error').style.display = 'none';

  try {
    document.getElementById('export-recovery-key').value = await bridge.generateRecoveryKey();
  } catch (_) {
    document.getElementById('export-recovery-key').value = '';
  }

  syncExportBackupModalUI();
  openModal('modal-export-backup');
  if (mode === 'encrypted') {
    setTimeout(() => document.getElementById('export-passphrase').focus(), 10);
  }
}

function syncExportBackupModalUI() {
  const isEncrypted = document.getElementById('export-mode-encrypted').checked;
  const isRecovery = document.getElementById('export-secret-type-recovery').checked;

  document.getElementById('export-choice-encrypted-card').classList.toggle('selected', isEncrypted);
  document.getElementById('export-choice-unencrypted-card').classList.toggle('selected', !isEncrypted);
  document.getElementById('export-plaintext-warning').style.display = isEncrypted ? 'none' : 'block';
  document.getElementById('export-secret-panel').style.display = isEncrypted ? 'flex' : 'none';
  document.getElementById('export-passphrase-fields').style.display = isRecovery ? 'none' : 'flex';
  document.getElementById('export-recovery-fields').style.display = isRecovery ? 'flex' : 'none';
  document.getElementById('export-backup-error').style.display = 'none';
}

async function submitExportBackupModal() {
  const errEl = document.getElementById('export-backup-error');
  const submitBtn = document.getElementById('btn-export-backup-submit');
  const isEncrypted = document.getElementById('export-mode-encrypted').checked;
  const mode = isEncrypted ? 'encrypted' : 'unencrypted';
  let secret = null;

  if (isEncrypted) {
    const isRecovery = document.getElementById('export-secret-type-recovery').checked;
    if (isRecovery) {
      secret = document.getElementById('export-recovery-key').value.trim();
      if (!secret) {
        errEl.textContent = 'Could not generate a Recovery Key. Click "New key" and try again.';
        errEl.style.display = 'block';
        return;
      }
    } else {
      const p1 = document.getElementById('export-passphrase').value;
      const p2 = document.getElementById('export-passphrase-confirm').value;
      if (!p1.trim()) {
        errEl.textContent = 'Please enter a passphrase (or switch to Generate Recovery Key).';
        errEl.style.display = 'block';
        document.getElementById('export-passphrase').focus();
        return;
      }
      if (p1 !== p2) {
        errEl.textContent = 'Passphrases do not match.';
        errEl.style.display = 'block';
        document.getElementById('export-passphrase-confirm').focus();
        return;
      }
      secret = p1;
    }
  }

  errEl.style.display = 'none';
  submitBtn.disabled = true;
  const prevText = submitBtn.textContent;
  submitBtn.textContent = isEncrypted ? 'Encrypting…' : 'Exporting…';
  try {
    const res = await bridge.exportBackupDialog(state, mode, secret);
    if (res && !res.cancelled) {
      closeModal('modal-export-backup');
      showToast(`Exported ${isEncrypted ? 'encrypted' : 'unencrypted'} backup to ${res.path}`);
    }
  } catch (err) {
    errEl.textContent = `Export failed: ${err?.message || err}`;
    errEl.style.display = 'block';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = prevText;
  }
}

async function handleExportJson() {
  const configuredMode =
    scheduledBackupState?.config?.enabled && scheduledBackupState?.config?.mode === 'unencrypted'
      ? 'unencrypted'
      : 'encrypted';
  await openExportBackupModal(configuredMode);
}

async function handleRestoreBackupFlow() {
  if (bridge.isDesktop()) {
    try {
      const picked = await bridge.pickRestoreBackupDialog();
      if (!picked || picked.cancelled || !picked.path || !picked.inspection) return;

      if (picked.inspection.encrypted) {
        openDecryptRestoreDialog(picked);
      } else {
        const preview = await bridge.previewRestoreBackup(picked.path, null);
        confirmDesktopRestore(picked.path, null, preview);
      }
    } catch (err) {
      showToast(`Restore failed: ${err?.message || err}`);
    }
    return;
  }
  const f = document.getElementById('file-import-json');
  f.value = '';
  f.click();
}

function openDecryptRestoreDialog(picked) {
  const titleEl = document.getElementById('modal-dialog-title');
  const bodyEl = document.getElementById('modal-dialog-body');
  const footerEl = document.getElementById('modal-dialog-footer');

  const label = picked.filename || 'selected backup';
  titleEl.textContent = 'Decrypt & Restore Backup';
  bodyEl.innerHTML = `
    <p style="margin:0; font-size:13.5px; color:var(--text-secondary); line-height:1.5;">
      Enter the passphrase or Recovery Key for <code>${escapeHtml(label)}</code>.
      Shiftline will verify the backup before replacing your current data and will save a local safety copy (<code>data.pre-restore.json</code>).
    </p>
    <div class="field-group">
      <label class="field-label" for="dialog-restore-secret">Passphrase or Recovery Key</label>
      <input id="dialog-restore-secret" class="field-control" type="password" placeholder="Passphrase or SHFT-XXXX-XXXX-XXXX-XXXX" autocomplete="off">
      <span id="dialog-restore-err" class="form-error-text" style="display:none;"></span>
    </div>
  `;
  footerEl.innerHTML = '';

  const input = document.getElementById('dialog-restore-secret');
  const errEl = document.getElementById('dialog-restore-err');

  const right = document.createElement('div');
  right.className = 'modal-footer-right';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => closeModal('modal-dialog'));

  const unlockBtn = document.createElement('button');
  unlockBtn.type = 'button';
  unlockBtn.className = 'btn btn-primary';
  unlockBtn.textContent = 'Verify & continue';

  const submit = async () => {
    const secret = input.value.trim();
    if (!secret) {
      errEl.textContent = 'Please enter your passphrase or Recovery Key.';
      errEl.style.display = 'block';
      input.focus();
      return;
    }
    errEl.style.display = 'none';
    unlockBtn.disabled = true;
    unlockBtn.textContent = 'Verifying…';
    try {
      const preview = await bridge.previewRestoreBackup(picked.path, secret);
      closeModal('modal-dialog');
      confirmDesktopRestore(picked.path, secret, preview);
    } catch (err) {
      errEl.textContent = String(err?.message || err);
      errEl.style.display = 'block';
      input.focus();
      input.select();
    } finally {
      unlockBtn.disabled = false;
      unlockBtn.textContent = 'Verify & continue';
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    }
  });
  unlockBtn.addEventListener('click', () => { void submit(); });

  right.appendChild(cancelBtn);
  right.appendChild(unlockBtn);
  footerEl.appendChild(right);

  openModal('modal-dialog');
  setTimeout(() => input.focus(), 10);
}

function confirmDesktopRestore(backupPath, secret, preview) {
  const kindLabel = preview.encrypted ? 'encrypted backup' : 'unencrypted backup';
  openConfirmDialog({
    title: 'Restore Shiftline backup?',
    message: `Replace all current data with ${preview.customerCount} customers and ${preview.ticketCount} tickets from ${kindLabel} "${preview.filename}"? A local safety copy (data.pre-restore.json) will be saved before replacing live data.`,
    confirmLabel: 'Restore data',
    danger: true,
    onConfirm: async () => {
      try {
        const res = await bridge.restoreBackupFile(backupPath, secret);
        storageLocked = false;
        state = normalizeLoadedState(res.data);
        ui.selectedTicketId = null;
        ui.activeView = 'all';
        closeModal('modal-settings');
        renderAll();
        showToast(`Restored ${state.tickets.length} tickets from ${res.filename}`);
      } catch (err) {
        showToast(`Restore failed: ${err?.message || err}`);
      }
    }
  });
}

async function handleImportJson() {
  await handleRestoreBackupFlow();
}

function importJsonFromBrowserFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try {
      parsed = JSON.parse(String(reader.result));
    } catch (_) {
      showToast('Restore failed: invalid JSON file.');
      return;
    }
    if (parsed && parsed.format === 'shiftline-backup') {
      if (parsed.encrypted) {
        showToast('Encrypted .slbak backups must be restored in the Shiftline desktop app.');
        return;
      }
      if (!parsed.payload || !parsed.payload.data || !Array.isArray(parsed.payload.data.tickets)) {
        showToast('Restore failed: malformed Shiftline backup envelope.');
        return;
      }
      confirmAndReplaceImportedData(parsed.payload.data, file.name);
      return;
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tickets) || !Array.isArray(parsed.customers)) {
      showToast('Restore failed: not a valid Shiftline backup file.');
      return;
    }
    confirmAndReplaceImportedData(parsed, file.name);
  };
  reader.readAsText(file);
}

function confirmAndReplaceImportedData(parsed, label) {
  const normalized = normalizeLoadedState(parsed);
  openConfirmDialog({
    title: 'Import Shiftline data?',
    message: `Replace all current data with ${normalized.customers.length} customers and ${normalized.tickets.length} tickets from "${label}"?`,
    confirmLabel: 'Replace data',
    danger: true,
    onConfirm: () => {
      storageLocked = false;
      state = normalized;
      ui.selectedTicketId = null;
      ui.activeView = 'all';
      saveState(true);
      closeModal('modal-settings');
      renderAll();
      showToast(`Imported ${state.tickets.length} tickets`);
    }
  });
}

function loadDemoData() {
  const doLoad = () => {
    const demo = createDemoPayload();
    state.shift.startedAt = demo.startedAt;
    state.customers = demo.customers;
    state.tickets = demo.tickets;
    ui.activeView = 'all';
    ui.selectedTicketId = state.tickets[0].id;
    ui.bannerDismissed = false;
    saveState(true);
    closeModal('modal-settings');
    renderAll();
    showToast('Loaded fictional demo data (Contoso, Fabrikam, Northwind)');
  };

  if (state.tickets.length > 0 || state.customers.length > 0) {
    openConfirmDialog({
      title: 'Load demo data?',
      message: 'This will replace your current customers and tickets with sample data.',
      confirmLabel: 'Load demo data',
      danger: true,
      onConfirm: doLoad
    });
  } else {
    doLoad();
  }
}

/* ===================================================================
   Keyboard Shortcuts & Global Events
   =================================================================== */
function isTextInputFocused() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function moveSelection(delta) {
  const ids = getVisibleTicketIdsInOrder();
  if (ids.length === 0) return;
  const idx = ids.indexOf(ui.selectedTicketId);
  let nextIdx;
  if (idx === -1) {
    nextIdx = delta > 0 ? 0 : ids.length - 1;
  } else {
    nextIdx = Math.max(0, Math.min(ids.length - 1, idx + delta));
  }
  ui.selectedTicketId = ids[nextIdx];
  renderSelectionAndDetail();

  const row = document.querySelector(`.ticket-row[data-ticket-id="${CSS.escape(ui.selectedTicketId)}"]`);
  if (row) row.scrollIntoView({ block: 'nearest' });
}

document.addEventListener('keydown', (e) => {
  const openModalId = getOpenModalId();

  if (e.key === 'Escape') {
    if (openModalId) {
      if (openModalId === 'modal-dialog' && storageLocked) return;
      e.preventDefault();
      closeModal(openModalId);
      return;
    }
    if (isTextInputFocused()) {
      const active = document.activeElement;
      if (active && active.id === 'search-input' && ui.searchQuery) {
        ui.searchQuery = '';
        active.value = '';
        document.getElementById('search-clear').classList.remove('visible');
        renderAll();
      }
      active.blur();
      return;
    }
    if (ui.searchQuery) {
      ui.searchQuery = '';
      document.getElementById('search-input').value = '';
      document.getElementById('search-clear').classList.remove('visible');
      renderAll();
      return;
    }
    if (ui.selectedTicketId) {
      ui.selectedTicketId = null;
      renderSelectionAndDetail();
    }
    return;
  }

  if (openModalId === 'modal-paste') {
    if (e.key === 'Enter' && ((e.ctrlKey || e.metaKey) || document.activeElement?.id !== 'paste-raw-input')) {
      const importBtn = document.getElementById('btn-paste-import');
      if (!importBtn.disabled && document.activeElement?.tagName !== 'SELECT') {
        e.preventDefault();
        commitPasteImport();
      }
    }
    return;
  }

  if (openModalId) return;

  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    const s = document.getElementById('search-input');
    s.focus();
    s.select();
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    if (ui.selectedTicketId) {
      e.preventDefault();
      completeTicket(ui.selectedTicketId);
    }
    return;
  }

  if (isTextInputFocused() || e.ctrlKey || e.metaKey || e.altKey) return;

  const key = e.key;
  const lower = key.toLowerCase();

  if (key === 'ArrowDown') {
    e.preventDefault();
    moveSelection(1);
  } else if (key === 'ArrowUp') {
    e.preventDefault();
    moveSelection(-1);
  } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (ui.selectedTicketId && !ui.activeView.startsWith('customer:') && ui.activeView !== 'completed') {
      const t = state.tickets.find(x => x.id === ui.selectedTicketId);
      if (t) {
        e.preventDefault();
        setGroupCollapsed(t.customerId, key === 'ArrowLeft');
      }
    }
  } else if (key === ' ') {
    if (ui.selectedTicketId) {
      e.preventDefault();
      toggleTicketChecked(ui.selectedTicketId);
    }
  } else if (key === '1' || key === '2' || key === '3' || key === '4') {
    if (ui.selectedTicketId) {
      e.preventDefault();
      setTicketStatus(ui.selectedTicketId, STATUS_ORDER[Number(key) - 1]);
    }
  } else if (key === 'Enter') {
    if (ui.selectedTicketId) {
      e.preventDefault();
      const nextField = document.getElementById('detail-next-action');
      if (nextField) nextField.focus();
    }
  } else if (lower === 'n') {
    e.preventDefault();
    const qa = document.getElementById('quick-add-input');
    if (qa && qa.offsetParent !== null) qa.focus();
  } else if (key === '/') {
    e.preventDefault();
    const s = document.getElementById('search-input');
    s.focus();
    s.select();
  } else if (lower === 'c') {
    if (ui.selectedTicketId) {
      const t = state.tickets.find(x => x.id === ui.selectedTicketId);
      if (t) {
        e.preventDefault();
        void copyToClipboard(t.number).then(() => showToast(`Copied ${t.number}`)).catch(() => {});
      }
    }
  } else if (lower === 'm') {
    if (ui.selectedTicketId) {
      e.preventDefault();
      const sel = document.getElementById('detail-customer-select');
      if (sel) {
        sel.focus();
        if (typeof sel.showPicker === 'function') {
          try { sel.showPicker(); } catch (_) {}
        }
      }
    }
  } else if (lower === 'h') {
    e.preventDefault();
    openHandoverModal();
  } else if (key === 'Delete') {
    if (ui.selectedTicketId) {
      e.preventDefault();
      deleteTicketPermanent(ui.selectedTicketId);
    }
  }
});

document.addEventListener('paste', (e) => {
  if (getOpenModalId()) return;
  if (isTextInputFocused()) return;
  const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
  if (!text || !text.trim()) return;
  e.preventDefault();
  openPasteModal(text, false);
});

// Keep desktop context menu native-feeling: allow standard menu inside editable fields only
document.addEventListener('contextmenu', (e) => {
  if (!bridge.isDesktop()) return;
  const el = e.target;
  const editable = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  if (!editable) {
    e.preventDefault();
  }
});

/* ===================================================================
   Static DOM Event Wiring
   =================================================================== */
function initEvents() {
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.closeModal === 'modal-dialog' && storageLocked) return;
      closeModal(btn.dataset.closeModal);
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop && !(backdrop.id === 'modal-dialog' && storageLocked)) {
        closeModal(backdrop.id);
      }
    });
  });

  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  searchInput.addEventListener('input', () => {
    ui.searchQuery = searchInput.value;
    searchClear.classList.toggle('visible', Boolean(ui.searchQuery));
    renderViewHeader();
    renderTicketList();
  });
  searchClear.addEventListener('click', () => {
    ui.searchQuery = '';
    searchInput.value = '';
    searchClear.classList.remove('visible');
    renderViewHeader();
    renderTicketList();
    searchInput.focus();
  });

  const qaInput = document.getElementById('quick-add-input');
  qaInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = qaInput.value.trim();
      if (!val) return;
      quickAddSingleLine(val);
      qaInput.value = '';
    }
  });
  qaInput.addEventListener('paste', (e) => {
    const text = e.clipboardData ? e.clipboardData.getData('text/plain') : '';
    if (text && /\r?\n/.test(text.trim())) {
      e.preventDefault();
      openPasteModal(text, false);
    }
  });

  document.getElementById('btn-new-customer').addEventListener('click', () => openNewCustomerDialog());
  document.getElementById('btn-settings').addEventListener('click', openSettingsModal);

  document.getElementById('btn-start-shift').addEventListener('click', () => startNewShift(false));
  document.getElementById('btn-banner-start').addEventListener('click', () => startNewShift(false));
  document.getElementById('btn-banner-dismiss').addEventListener('click', () => {
    ui.bannerDismissed = true;
    renderTopBarAndBanner();
  });

  document.getElementById('paste-customer-select').addEventListener('change', (e) => {
    const sel = e.target;
    if (sel.value === NEW_CUSTOMER_SENTINEL) {
      sel.value = ui.pasteDefaultCustomerId || UNASSIGNED_VALUE;
      openNewCustomerDialog((newCustomer) => {
        ui.pasteDefaultCustomerId = newCustomer.id;
        for (const item of ui.pasteItems) {
          if (item.result === 'new' && !item.customerOverridden) {
            item.customerId = newCustomer.id;
          }
        }
        populateCustomerSelect(sel, ui.pasteDefaultCustomerId);
        renderSidebar();
        renderPastePreviewTable();
      });
      return;
    }
    ui.pasteDefaultCustomerId = sel.value === UNASSIGNED_VALUE ? null : sel.value;
    for (const item of ui.pasteItems) {
      if (item.result === 'new' && !item.customerOverridden) {
        item.customerId = ui.pasteDefaultCustomerId;
      }
    }
    renderPastePreviewTable();
  });

  document.getElementById('paste-tab-col-select').addEventListener('change', (e) => {
    const colIdx = Number.parseInt(e.target.value, 10);
    if (ui.pasteTabColCount && !Number.isNaN(colIdx) && colIdx >= 0) {
      if (!state.settings.tabHeaderColumns || typeof state.settings.tabHeaderColumns !== 'object') {
        state.settings.tabHeaderColumns = {};
      }
      state.settings.tabHeaderColumns[String(ui.pasteTabColCount)] = colIdx;
      saveState(true);
      const rawText = document.getElementById('paste-raw-input').value;
      reparsePasteModal(rawText, true);
    }
  });

  document.getElementById('btn-toggle-raw-paste').addEventListener('click', () => {
    ui.pasteRawOpen = !ui.pasteRawOpen;
    document.getElementById('paste-raw-wrap').style.display = ui.pasteRawOpen ? 'block' : 'none';
    document.getElementById('btn-toggle-raw-paste').textContent = ui.pasteRawOpen ? 'Hide raw text' : 'Edit pasted text';
    if (ui.pasteRawOpen) document.getElementById('paste-raw-input').focus();
  });

  document.getElementById('paste-raw-input').addEventListener('input', (e) => {
    reparsePasteModal(e.target.value);
  });

  document.getElementById('btn-paste-import').addEventListener('click', commitPasteImport);

  const refreshHandover = () => {
    const incMon = document.getElementById('handover-inc-monitoring').checked;
    const incNotes = document.getElementById('handover-inc-notes').checked;
    document.getElementById('handover-text').value = buildHandoverText(state, incMon, incNotes);
  };
  document.getElementById('handover-inc-monitoring').addEventListener('change', refreshHandover);
  document.getElementById('handover-inc-notes').addEventListener('change', refreshHandover);
  document.getElementById('btn-handover-copy').addEventListener('click', async () => {
    const text = document.getElementById('handover-text').value;
    await copyToClipboard(text);
    showToast('Handover text copied to clipboard');
  });

  // Settings controls
  document.getElementById('setting-shift-start').addEventListener('change', (e) => {
    if (/^\d{2}:\d{2}$/.test(e.target.value)) {
      state.settings.usualShiftStart = e.target.value;
      ui.bannerDismissed = false;
      saveState(true);
      renderTopBarAndBanner();
    }
  });

  document.getElementById('setting-theme').addEventListener('change', (e) => {
    state.settings.theme = e.target.value;
    saveState(true);
    applyTheme();
  });

  document.getElementById('setting-sound').addEventListener('change', (e) => {
    state.settings.completionSound = e.target.checked;
    saveState(true);
  });

  document.getElementById('btn-preview-sound').addEventListener('click', () => {
    playCompletionSound(true);
  });

  document.getElementById('setting-customer-sort').addEventListener('change', (e) => {
    state.settings.customerSortMode = e.target.value === 'manual' ? 'manual' : 'alpha';
    saveState(true);
    renderAll();
  });

  document.getElementById('setting-followup-notifications').addEventListener('change', (e) => {
    state.settings.followUpNotifications = e.target.checked;
    saveState(true);
  });

  document.getElementById('btn-test-notification').addEventListener('click', async () => {
    const ok = await bridge.sendFollowUpNotification(
      ui.selectedTicketId,
      'Shiftline Follow-up Test',
      'Local desktop notifications are working (zero network).'
    );
    showToast(ok ? 'Sent local desktop notification' : 'Desktop notifications are available in the desktop app.');
  });

  document.getElementById('setting-auto-remove-days').addEventListener('change', (e) => {
    const val = Number.parseInt(e.target.value, 10);
    state.settings.autoRemoveCompletedDays = (!Number.isNaN(val) && val > 0) ? val : null;
    e.target.value = state.settings.autoRemoveCompletedDays || '';
    saveState(true);
    const removed = pruneOldCompletedTickets();
    if (removed > 0) {
      renderAll();
      showToast(`Removed ${removed} old completed ${removed === 1 ? 'ticket' : 'tickets'}`);
    }
  });

  document.getElementById('btn-add-pattern').addEventListener('click', () => {
    const input = document.getElementById('pattern-new-input');
    const errEl = document.getElementById('pattern-error');
    const pat = input.value.trim();
    if (!pat) return;
    try {
      new RegExp(pat);
    } catch (err) {
      errEl.textContent = `Invalid regex: ${err.message}`;
      errEl.style.display = 'block';
      return;
    }
    if (!pat.includes('(?<number>')) {
      errEl.textContent = 'Pattern must include a named group (?<number>…).';
      errEl.style.display = 'block';
      return;
    }
    errEl.style.display = 'none';
    state.settings.customParsePatterns.push(pat);
    input.value = '';
    saveState(true);
    renderPatternList();
    updatePatternTester();
  });

  document.getElementById('pattern-test-input').addEventListener('input', updatePatternTester);

  // Desktop storage & backup buttons
  document.getElementById('btn-open-data-folder').addEventListener('click', () => {
    bridge.openDataFolder().catch(err => showToast(`Could not open folder: ${err?.message || err}`));
  });

  document.getElementById('btn-open-backup-folder').addEventListener('click', () => {
    bridge.openBackupFolder(state.settings.backupFolder).catch(err => showToast(`Could not open folder: ${err?.message || err}`));
  });

  document.getElementById('btn-choose-backup-folder').addEventListener('click', async () => {
    try {
      const res = await bridge.chooseBackupFolder(state.settings.backupFolder);
      if (!res || !res.path) return;

      const applyFolder = () => {
        state.settings.backupFolder = res.path;
        saveState(true);
        void refreshDesktopStorageUI();
        showToast('Backup folder updated');
      };

      // NFR-L4: Explicit warning and confirmation for cloud-synced folders
      if (res.cloudCheck?.isCloudSynced) {
        openConfirmDialog({
          title: 'Cloud-synced folder warning',
          message: `${res.cloudCheck.reason} Storing Shiftline backups inside ${res.cloudCheck.provider} means customer ticket data will leave this machine. Use this folder anyway?`,
          confirmLabel: 'Use cloud folder anyway',
          danger: true,
          onConfirm: applyFolder
        });
      } else {
        applyFolder();
      }
    } catch (err) {
      showToast(`Could not pick folder: ${err?.message || err}`);
    }
  });

  document.getElementById('btn-reset-backup-folder').addEventListener('click', () => {
    state.settings.backupFolder = '';
    saveState(true);
    void refreshDesktopStorageUI();
    showToast('Backup folder reset to local default');
  });

  document.getElementById('btn-backup-now').addEventListener('click', async () => {
    try {
      const entry = await bridge.createShiftBackup(state);
      await refreshDesktopStorageUI();
      if (entry) showToast(`Saved backup ${entry.filename}`);
    } catch (err) {
      showToast(`Backup failed: ${err?.message || err}`);
    }
  });

  document.getElementById('btn-export-json').addEventListener('click', handleExportJson);
  document.getElementById('btn-import-json').addEventListener('click', handleImportJson);
  document.getElementById('file-import-json').addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      importJsonFromBrowserFile(e.target.files[0]);
    }
  });
  document.getElementById('btn-load-sample').addEventListener('click', loadDemoData);
  document.getElementById('btn-check-updates').addEventListener('click', async () => {
    try {
      await bridge.openReleasesPage();
      showToast('Opened GitHub Releases in your browser (Shiftline stays 100% offline)');
    } catch (err) {
      showToast(`Could not open browser: ${err?.message || err}`);
    }
  });

  // Export Backup Modal controls
  document.getElementById('export-mode-encrypted').addEventListener('change', syncExportBackupModalUI);
  document.getElementById('export-mode-unencrypted').addEventListener('change', syncExportBackupModalUI);
  document.getElementById('export-secret-type-passphrase').addEventListener('change', syncExportBackupModalUI);
  document.getElementById('export-secret-type-recovery').addEventListener('change', syncExportBackupModalUI);
  document.getElementById('btn-copy-export-key').addEventListener('click', async () => {
    const key = document.getElementById('export-recovery-key').value;
    if (key) {
      await copyToClipboard(key);
      showToast('Recovery Key copied to clipboard');
    }
  });
  document.getElementById('btn-regen-export-key').addEventListener('click', async () => {
    try {
      document.getElementById('export-recovery-key').value = await bridge.generateRecoveryKey();
    } catch (_) {}
  });
  document.getElementById('btn-export-backup-submit').addEventListener('click', submitExportBackupModal);

  // Scheduled Portable Backups controls (Phase 2)
  document.getElementById('sched-backup-mode').addEventListener('change', syncScheduledBackupFormUI);
  document.getElementById('sched-backup-cadence').addEventListener('change', syncScheduledBackupFormUI);

  document.getElementById('btn-sched-choose-folder').addEventListener('click', async () => {
    try {
      const current = document.getElementById('sched-backup-dir').value.trim();
      const res = await bridge.chooseBackupFolder(current || null);
      if (!res || !res.path) return;

      const mode = document.getElementById('sched-backup-mode').value;
      const applyDest = () => {
        document.getElementById('sched-backup-dir').value = res.path;
        scheduledDraftCloudCheck = res.cloudCheck || null;
        syncScheduledBackupFormUI();
      };

      if (res.cloudCheck?.isCloudSynced && mode === 'unencrypted') {
        openConfirmDialog({
          title: 'Cloud-synced folder warning (Unencrypted)',
          message: `${res.cloudCheck.reason} Saving UNENCRYPTED .json backups inside ${res.cloudCheck.provider} exposes customer ticket data in plain text on the sync service. Switch to Encrypted (.slbak) or confirm you accept this risk.`,
          confirmLabel: 'Use cloud folder anyway',
          danger: true,
          onConfirm: applyDest
        });
      } else {
        applyDest();
      }
    } catch (err) {
      showToast(`Could not choose backup folder: ${err?.message || err}`);
    }
  });

  document.getElementById('btn-sched-open-folder').addEventListener('click', () => {
    const dir = document.getElementById('sched-backup-dir').value.trim();
    if (dir) {
      bridge.openBackupFolder(dir).catch(err => showToast(`Could not open folder: ${err?.message || err}`));
    }
  });

  document.getElementById('btn-sched-gen-key').addEventListener('click', async () => {
    try {
      const key = await bridge.generateRecoveryKey();
      const input = document.getElementById('sched-backup-secret');
      input.type = 'text';
      input.value = key;
      input.focus();
      input.select();
    } catch (err) {
      showToast(`Could not generate Recovery Key: ${err?.message || err}`);
    }
  });

  document.getElementById('btn-sched-copy-key').addEventListener('click', async () => {
    const val = document.getElementById('sched-backup-secret').value.trim();
    if (!val) {
      showToast('Enter a passphrase or generate a Recovery Key first.');
      return;
    }
    await copyToClipboard(val);
    showToast('Backup secret copied to clipboard');
  });

  document.getElementById('btn-sched-clear-secret').addEventListener('click', async () => {
    try {
      await bridge.clearStoredBackupSecret();
      await refreshScheduledBackupUI();
      showToast('Removed cached backup secret from OS credential store');
    } catch (err) {
      showToast(`Could not clear cached secret: ${err?.message || err}`);
    }
  });

  document.getElementById('btn-sched-save').addEventListener('click', async () => {
    const errEl = document.getElementById('sched-backup-error');
    const saveBtn = document.getElementById('btn-sched-save');
    const mode = document.getElementById('sched-backup-mode').value;
    const cadence = document.getElementById('sched-backup-cadence').value;
    const destinationDir = document.getElementById('sched-backup-dir').value.trim();
    const secret = document.getElementById('sched-backup-secret').value.trim();
    const enabled = cadence !== 'off';

    errEl.style.display = 'none';
    if (enabled && !destinationDir) {
      errEl.textContent = 'Please choose a backup destination folder first.';
      errEl.style.display = 'block';
      return;
    }

    saveBtn.disabled = true;
    const prevLabel = saveBtn.textContent;
    saveBtn.textContent = enabled ? 'Verifying…' : 'Saving…';
    try {
      const updated = await bridge.configureScheduledBackup(
        {
          enabled,
          destinationDir,
          mode,
          cadence,
          retentionCount: 15,
          clearStoredSecret: false
        },
        secret || null,
        state
      );
      scheduledBackupState = updated;
      await refreshScheduledBackupUI();
      showToast(enabled ? 'Backups active (Day-1 verification passed)' : 'Scheduled backups disabled');
    } catch (err) {
      errEl.textContent = String(err?.message || err);
      errEl.style.display = 'block';
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = prevLabel;
    }
  });

  document.getElementById('btn-sched-run-now').addEventListener('click', async () => {
    const btn = document.getElementById('btn-sched-run-now');
    btn.disabled = true;
    try {
      const res = await bridge.runScheduledBackupNow(state);
      await refreshScheduledBackupUI();
      if (res?.entry) {
        showToast(`Backup saved: ${res.entry.filename}`);
      }
    } catch (err) {
      await refreshScheduledBackupUI();
      showToast(`Backup failed: ${err?.message || err}`);
    } finally {
      btn.disabled = false;
    }
  });

  // Periodic refresh for follow-up "due" markers, notifications & new-shift banner
  setInterval(() => {
    renderTopBarAndBanner();
    renderSidebar();
    checkAndNotifyDueFollowUps();
    if (ui.activeView === 'followup') {
      renderTicketList();
    } else {
      document.querySelectorAll('.ticket-row').forEach(row => {
        const t = state.tickets.find(x => x.id === row.dataset.ticketId);
        if (!t || !t.followUpAt || t.completedAt) return;
        const chip = row.querySelector('.followup-chip');
        if (!chip) return;
        const due = isFollowUpDue(t);
        chip.classList.toggle('due', due);
        chip.textContent = due
          ? `⏰ Due ${formatFollowUpShort(t.followUpAt)}`
          : `⏰ ${formatFollowUpShort(t.followUpAt)}`;
      });
    }
  }, 30000);

  // Periodic 60-minute change-aware overdue scheduled backup check
  setInterval(() => {
    void runPassiveScheduledBackupCheck('periodic');
  }, 60 * 60 * 1000);

  // Re-evaluate new-shift banner on tab visibility restore
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ui.bannerDismissed = false;
      renderTopBarAndBanner();
    }
  });

  // React to live OS dark/light theme changes when Theme is "System"
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', () => {
        if ((state.settings.theme || 'system') === 'system') {
          void bridge.setWindowTheme('system');
        }
      });
    }
  }
}

function checkAndNotifyDueFollowUps() {
  if (!bridge.isDesktop() || state.settings.followUpNotifications === false) return;
  const newlyDue = collectNewlyDueFollowUps(state, notifiedFollowUps);
  if (newlyDue.length === 0) return;

  if (newlyDue.length === 1) {
    const t = newlyDue[0];
    const cust = getCustomerName(state, t.customerId);
    const title = `Follow-up due: ${t.number}`;
    const body = `${cust} — ${t.header || '(no title)'}${t.nextAction ? `\n→ ${t.nextAction.split(/\r?\n/)[0]}` : ''}`;
    void bridge.sendFollowUpNotification(t.id, title, body);
  } else {
    const first = newlyDue[0];
    const title = `${newlyDue.length} follow-ups are due`;
    const body = newlyDue.slice(0, 3).map(t => `${t.number} — ${t.header || '(no title)'}`).join('\n');
    void bridge.sendFollowUpNotification(first.id, title, body);
  }
}

function focusTicketFromNotification(ticketId) {
  if (!ticketId) return;
  const ticket = state.tickets.find(t => t.id === ticketId);
  if (!ticket) return;

  ui.selectedTicketId = ticket.id;
  if (ticket.completedAt) {
    ui.activeView = 'completed';
  } else {
    const visible = getVisibleTicketIdsInOrder();
    if (!visible.includes(ticket.id)) {
      ui.activeView = 'all';
      ui.searchQuery = '';
      const searchEl = document.getElementById('search-input');
      if (searchEl) searchEl.value = '';
      document.getElementById('search-clear')?.classList.remove('visible');
    }
    if (ticket.customerId) {
      const cust = getCustomerById(state, ticket.customerId);
      if (cust) cust.collapsed = false;
    } else {
      state.settings.unassignedCollapsed = false;
    }
  }
  renderAll();
  const row = document.querySelector(`.ticket-row[data-ticket-id="${ticket.id}"]`);
  if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ===================================================================
   Async Bootstrap
   =================================================================== */
async function bootstrap() {
  if (IS_MAC) {
    document.documentElement.classList.add('platform-macos');
  } else if (IS_LINUX) {
    document.documentElement.classList.add('platform-linux');
  }
  const qaHint = document.getElementById('quick-add-hint');
  if (qaHint) qaHint.textContent = `Enter to add · ${SC_PASTE} anywhere to paste`;
  const pasteRawInput = document.getElementById('paste-raw-input');
  if (pasteRawInput) pasteRawInput.placeholder = `Paste one or more ticket lines here (${SC_PASTE})…`;

  initEvents();

  if (bridge.isDesktop()) {
    const tag = document.getElementById('brand-mode-tag');
    if (tag) {
      tag.textContent = 'Desktop';
      tag.title = IS_MAC
        ? 'Local-only macOS desktop storage (~/Library/Application Support/Shiftline)'
        : IS_LINUX
          ? 'Local-only Linux desktop storage (~/.local/share/Shiftline)'
          : 'Local-only Windows desktop storage (%LOCALAPPDATA%\\Shiftline)';
    }

    // Listen for Win32 WM_POWERBROADCAST wake-from-sleep events (FR-SH3)
    await bridge.onPowerResume(() => {
      ui.bannerDismissed = false;
      renderTopBarAndBanner();
      renderSidebar();
      checkAndNotifyDueFollowUps();
      void runPassiveScheduledBackupCheck('periodic');
      if (ui.activeView === 'followup') renderTicketList();
    });

    // Listen for clicks on local Windows follow-up notifications (FR-T8)
    await bridge.onNotificationClicked((ticketId) => {
      focusTicketFromNotification(ticketId);
    });

    // Listen for graceful window close to flush any debounced edits (NFR-R1)
    // and run an overdue exit backup (bounded so shutdown never hangs).
    await bridge.onCloseRequested(async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const toFlush = (!storageLocked && dirty) ? state : null;
      dirty = false;
      if (!storageLocked) {
        try {
          await Promise.race([
            bridge.evaluateScheduledBackup(state, 'exit'),
            new Promise((resolve) => setTimeout(resolve, 1800))
          ]);
        } catch (_) {}
      }
      await bridge.confirmCloseWindow(toFlush);
    });
  }

  const loadRes = await bridge.loadState();
  if (loadRes.status === 'ok' && loadRes.data) {
    state = normalizeLoadedState(loadRes.data);
    pruneOldCompletedTickets();
  } else if (loadRes.status === 'fresh') {
    state = createDefaultState();
    saveState(true);
  } else {
    // Corrupted or unsupported_version — lock writes until resolved (NFR-R3 / NFR-R4)
    storageLocked = true;
    state = createDefaultState();
  }

  renderAll();
  if (storageLocked) {
    showLoadRecoveryDialog(loadRes);
  } else {
    checkAndNotifyDueFollowUps();
    if (bridge.isDesktop()) {
      bridge.getScheduledBackupStatus()
        .then((info) => {
          scheduledBackupState = info;
          updatePassiveBackupIndicator(info?.config);
        })
        .catch(() => {});
      void runPassiveScheduledBackupCheck('startup');
    }
  }

  // Reveal main window cleanly after initial render (prevents dark-theme white flash)
  await bridge.showMainWindow();
}

void bootstrap();
