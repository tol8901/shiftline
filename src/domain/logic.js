import {
  formatHandoverTimestamp,
  generateId,
  localDateKey,
  toLocalISOString
} from '../utils/format.js';
import { normalizeNumberKey } from '../parser/pasteParser.js';

export const SCHEMA_VERSION = 1;
export const NEW_CUSTOMER_SENTINEL = '__NEW__';
export const UNASSIGNED_VALUE = '__UNASSIGNED__';

export const STATUS_META = {
  action:     { label: 'Action required', short: 'Action',   icon: '●', tag: 'ACTION',     key: '1' },
  waiting:    { label: 'Waiting',         short: 'Waiting',  icon: '⏸', tag: 'WAITING',    key: '2' },
  scheduled:  { label: 'Scheduled',       short: 'Sched.',   icon: '⏰', tag: 'SCHEDULED',  key: '3' },
  monitoring: { label: 'Monitoring',      short: 'Monitor',  icon: '👁', tag: 'MONITORING', key: '4' }
};

export const STATUS_ORDER = ['action', 'waiting', 'scheduled', 'monitoring'];

export function createDefaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    shift: {
      startedAt: toLocalISOString(new Date())
    },
    settings: {
      usualShiftStart: '16:00',
      completionSound: true,
      followUpNotifications: true,
      customerSortMode: 'alpha',
      customParsePatterns: [],
      tabHeaderColumns: {},
      autoRemoveCompletedDays: null,
      theme: 'system',
      unassignedCollapsed: false,
      backupFolder: ''
    },
    customers: [],
    tickets: []
  };
}

export function normalizeLoadedState(raw) {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;

  const rawTabCols = raw.settings?.tabHeaderColumns;
  const tabHeaderColumns = {};
  if (rawTabCols && typeof rawTabCols === 'object' && !Array.isArray(rawTabCols)) {
    for (const [k, v] of Object.entries(rawTabCols)) {
      const colCount = Number.parseInt(k, 10);
      const colIdx = typeof v === 'number' ? Math.floor(v) : Number.parseInt(v, 10);
      if (!Number.isNaN(colCount) && colCount >= 2 && !Number.isNaN(colIdx) && colIdx >= 0 && colIdx < colCount) {
        tabHeaderColumns[String(colCount)] = colIdx;
      }
    }
  }

  const settings = {
    usualShiftStart: typeof raw.settings?.usualShiftStart === 'string' && /^\d{2}:\d{2}$/.test(raw.settings.usualShiftStart)
      ? raw.settings.usualShiftStart : def.settings.usualShiftStart,
    completionSound: typeof raw.settings?.completionSound === 'boolean'
      ? raw.settings.completionSound : def.settings.completionSound,
    followUpNotifications: typeof raw.settings?.followUpNotifications === 'boolean'
      ? raw.settings.followUpNotifications : def.settings.followUpNotifications,
    customerSortMode: ['alpha', 'manual'].includes(raw.settings?.customerSortMode)
      ? raw.settings.customerSortMode : 'alpha',
    customParsePatterns: Array.isArray(raw.settings?.customParsePatterns)
      ? raw.settings.customParsePatterns.filter(p => typeof p === 'string') : [],
    tabHeaderColumns,
    autoRemoveCompletedDays: (typeof raw.settings?.autoRemoveCompletedDays === 'number' && raw.settings.autoRemoveCompletedDays > 0)
      ? Math.floor(raw.settings.autoRemoveCompletedDays) : null,
    theme: ['system', 'light', 'dark'].includes(raw.settings?.theme) ? raw.settings.theme : 'system',
    unassignedCollapsed: Boolean(raw.settings?.unassignedCollapsed),
    backupFolder: typeof raw.settings?.backupFolder === 'string' ? raw.settings.backupFolder.trim() : ''
  };

  const customers = Array.isArray(raw.customers) ? raw.customers.map((c, idx) => ({
    id: String(c.id || generateId('c')),
    name: String(c.name || 'Unnamed').trim(),
    collapsed: Boolean(c.collapsed),
    sortOrder: typeof c.sortOrder === 'number' ? c.sortOrder : idx,
    createdAt: c.createdAt || toLocalISOString(new Date())
  })) : [];

  const validCustomerIds = new Set(customers.map(c => c.id));

  const tickets = Array.isArray(raw.tickets) ? raw.tickets.map((t, idx) => {
    const num = String(t.number || '').trim();
    const status = STATUS_ORDER.includes(t.status) ? t.status : 'action';
    return {
      id: String(t.id || generateId('t')),
      number: num,
      numberKey: normalizeNumberKey(t.numberKey || num),
      header: typeof t.header === 'string' ? t.header : '',
      rawLine: typeof t.rawLine === 'string' ? t.rawLine : (num + (t.header ? ' ' + t.header : '')),
      customerId: (t.customerId && validCustomerIds.has(t.customerId)) ? t.customerId : null,
      status,
      nextAction: typeof t.nextAction === 'string' ? t.nextAction : '',
      notes: typeof t.notes === 'string' ? t.notes : '',
      followUpAt: t.followUpAt || null,
      checkedAt: t.checkedAt || null,
      completedAt: t.completedAt || null,
      sortOrder: typeof t.sortOrder === 'number' ? t.sortOrder : idx,
      createdAt: t.createdAt || toLocalISOString(new Date()),
      updatedAt: t.updatedAt || toLocalISOString(new Date())
    };
  }).filter(t => t.number) : [];

  return {
    schemaVersion: SCHEMA_VERSION,
    shift: {
      startedAt: raw.shift?.startedAt || def.shift.startedAt
    },
    settings,
    customers,
    tickets
  };
}

export function isCheckedThisShift(state, ticket) {
  if (!ticket.checkedAt || !state.shift.startedAt) return false;
  return Date.parse(ticket.checkedAt) >= Date.parse(state.shift.startedAt);
}

export function isFollowUpDue(ticket, nowMs = Date.now()) {
  if (!ticket.followUpAt || ticket.completedAt) return false;
  const ts = Date.parse(ticket.followUpAt);
  return !Number.isNaN(ts) && ts <= nowMs;
}

export function shouldShowNewShiftBanner(state, bannerDismissed, now = new Date()) {
  if (bannerDismissed) return false;
  if (!state.shift.startedAt) return false;
  const startedDate = new Date(state.shift.startedAt);
  if (Number.isNaN(startedDate.getTime())) return false;

  if (localDateKey(startedDate) >= localDateKey(now)) return false;

  const [hh, mm] = (state.settings.usualShiftStart || '16:00').split(':').map(Number);
  const threshold = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 0, mm || 0, 0, 0);
  return now.getTime() >= threshold.getTime();
}

export function getSortedCustomers(state) {
  if (state.settings?.customerSortMode === 'manual') {
    return [...state.customers].sort((a, b) => {
      const ao = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
      const bo = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
  }
  return [...state.customers].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

/**
 * Reorders a customer before or after another customer and switches customerSortMode to 'manual' (FR-C6).
 * Returns true if the order changed.
 */
export function reorderCustomer(state, draggedId, targetId, insertAfter = false) {
  if (!draggedId || !targetId || draggedId === targetId) return false;
  const ordered = getSortedCustomers(state);
  const fromIdx = ordered.findIndex(c => c.id === draggedId);
  const toIdx = ordered.findIndex(c => c.id === targetId);
  if (fromIdx < 0 || toIdx < 0) return false;

  const [moved] = ordered.splice(fromIdx, 1);
  let insertIdx = ordered.findIndex(c => c.id === targetId);
  if (insertAfter) insertIdx += 1;
  ordered.splice(insertIdx, 0, moved);

  ordered.forEach((c, idx) => {
    c.sortOrder = idx;
  });
  state.settings.customerSortMode = 'manual';
  return true;
}

/**
 * Reorders an open ticket before or after another open ticket (FR-C6).
 * If dragged across customer groups, also moves the ticket into the target ticket's customer group.
 * Returns true if changed.
 */
export function reorderTicketInGroup(state, draggedTicketId, targetTicketId, insertAfter = false) {
  if (!draggedTicketId || !targetTicketId || draggedTicketId === targetTicketId) return false;
  const dragged = state.tickets.find(t => t.id === draggedTicketId && !t.completedAt);
  const target = state.tickets.find(t => t.id === targetTicketId && !t.completedAt);
  if (!dragged || !target) return false;

  const targetCustomerId = target.customerId || null;
  dragged.customerId = targetCustomerId;

  const groupTickets = state.tickets
    .filter(t => !t.completedAt && (t.customerId || null) === targetCustomerId)
    .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : Date.parse(a.createdAt) - Date.parse(b.createdAt)));

  const fromIdx = groupTickets.findIndex(t => t.id === dragged.id);
  if (fromIdx < 0) return false;
  groupTickets.splice(fromIdx, 1);

  let insertIdx = groupTickets.findIndex(t => t.id === target.id);
  if (insertIdx < 0) return false;
  if (insertAfter) insertIdx += 1;
  groupTickets.splice(insertIdx, 0, dragged);

  groupTickets.forEach((t, idx) => {
    t.sortOrder = idx;
  });
  dragged.updatedAt = toLocalISOString(new Date());
  return true;
}

/**
 * Collects open tickets whose follow-up time is due and hasn't been notified yet for this timestamp (FR-T8).
 * Updates `notifiedMap` (Map<ticketId, followUpAt>) in place to avoid duplicate notifications and
 * automatically re-arms if a ticket's followUpAt is rescheduled.
 */
export function collectNewlyDueFollowUps(state, notifiedMap, nowMs = Date.now()) {
  const activeIds = new Set();
  const newlyDue = [];

  for (const t of state.tickets) {
    if (t.completedAt || !t.followUpAt) continue;
    activeIds.add(t.id);
    if (isFollowUpDue(t, nowMs)) {
      if (notifiedMap.get(t.id) !== t.followUpAt) {
        notifiedMap.set(t.id, t.followUpAt);
        newlyDue.push(t);
      }
    } else if (notifiedMap.has(t.id) && notifiedMap.get(t.id) !== t.followUpAt) {
      // Follow-up was rescheduled to a future time — clear previous stamp so it notifies again when due
      notifiedMap.delete(t.id);
    }
  }

  for (const key of Array.from(notifiedMap.keys())) {
    if (!activeIds.has(key)) notifiedMap.delete(key);
  }
  return newlyDue;
}

export function getCustomerById(state, id) {
  if (!id) return null;
  return state.customers.find(c => c.id === id) || null;
}

export function getCustomerName(state, customerId) {
  if (!customerId) return 'Unassigned';
  const c = getCustomerById(state, customerId);
  return c ? c.name : 'Unassigned';
}

export function getNextSortOrder(state, customerId) {
  let max = -1;
  for (const t of state.tickets) {
    if (!t.completedAt && t.customerId === customerId) {
      if (t.sortOrder > max) max = t.sortOrder;
    }
  }
  return max + 1;
}

export function getGroupedOpenTickets(state, filteredTickets) {
  const byCustomer = new Map();
  for (const t of filteredTickets) {
    const key = t.customerId || UNASSIGNED_VALUE;
    if (!byCustomer.has(key)) byCustomer.set(key, []);
    byCustomer.get(key).push(t);
  }

  for (const arr of byCustomer.values()) {
    arr.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return Date.parse(a.createdAt) - Date.parse(b.createdAt);
    });
  }

  const groups = [];
  if (byCustomer.has(UNASSIGNED_VALUE)) {
    groups.push({
      id: null,
      key: UNASSIGNED_VALUE,
      name: 'Unassigned',
      collapsed: Boolean(state.settings.unassignedCollapsed),
      tickets: byCustomer.get(UNASSIGNED_VALUE)
    });
  }

  for (const cust of getSortedCustomers(state)) {
    if (byCustomer.has(cust.id)) {
      groups.push({
        id: cust.id,
        key: cust.id,
        name: cust.name,
        collapsed: Boolean(cust.collapsed),
        tickets: byCustomer.get(cust.id)
      });
    }
  }
  return groups;
}

export function buildHandoverText(state, includeMonitoring, includeNotes) {
  const openTickets = state.tickets.filter(t => !t.completedAt);
  const actionCount = openTickets.filter(t => t.status === 'action').length;
  const uncheckedCount = openTickets.filter(t => !isCheckedThisShift(state, t)).length;

  const lines = [];
  lines.push(`Shift handover – ${formatHandoverTimestamp(new Date())}`);
  lines.push(`Open: ${openTickets.length} · Action required: ${actionCount} · Not checked this shift: ${uncheckedCount}`);

  const included = includeMonitoring
    ? openTickets
    : openTickets.filter(t => t.status !== 'monitoring');

  const groups = getGroupedOpenTickets(state, included);

  for (const group of groups) {
    lines.push('');
    lines.push(`== ${group.name} (${group.tickets.length}) ==`);
    for (const t of group.tickets) {
      const tag = `[${(STATUS_META[t.status] || STATUS_META.action).tag}]`.padEnd(12, ' ');
      const hdr = t.header || '(no title)';
      lines.push(`${tag}${t.number}  ${hdr}`);

      const nextLines = (t.nextAction || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      for (const nl of nextLines) {
        lines.push(`            → ${nl}`);
      }

      if (includeNotes) {
        const noteLines = (t.notes || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        for (const nt of noteLines) {
          lines.push(`            · ${nt}`);
        }
      }
    }
  }

  if (groups.length === 0) {
    lines.push('');
    lines.push('(No tickets to include)');
  }

  return lines.join('\n');
}

export function createDemoPayload() {
  const now = Date.now();
  const shiftStart = new Date(now - 2 * 3600 * 1000);
  const checkedEarlier = new Date(now - 45 * 60 * 1000);
  const checkedYesterday = new Date(now - 26 * 3600 * 1000);
  const followUpDue = new Date(now - 15 * 60 * 1000);
  const followUpLater = new Date(now + 90 * 60 * 1000);

  const cContoso = { id: generateId('c'), name: 'Contoso', collapsed: false, sortOrder: 0, createdAt: toLocalISOString(checkedYesterday) };
  const cFabrikam = { id: generateId('c'), name: 'Fabrikam', collapsed: false, sortOrder: 1, createdAt: toLocalISOString(checkedYesterday) };
  const cNorthwind = { id: generateId('c'), name: 'Northwind', collapsed: false, sortOrder: 2, createdAt: toLocalISOString(checkedYesterday) };

  const makeTicket = (num, header, customerId, status, nextAction, notes, followUpAt, checkedAt, completedAt, sortOrder) => ({
    id: generateId('t'),
    number: num,
    numberKey: normalizeNumberKey(num),
    header,
    rawLine: `${num} - ${header}`,
    customerId,
    status,
    nextAction,
    notes,
    followUpAt: followUpAt ? toLocalISOString(followUpAt) : null,
    checkedAt: checkedAt ? toLocalISOString(checkedAt) : null,
    completedAt: completedAt ? toLocalISOString(completedAt) : null,
    sortOrder,
    createdAt: toLocalISOString(checkedYesterday),
    updatedAt: toLocalISOString(new Date(now))
  });

  return {
    startedAt: toLocalISOString(shiftStart),
    customers: [cContoso, cFabrikam, cNorthwind],
    tickets: [
      makeTicket('T20261217.0042', 'Printer offline in Warsaw office', cContoso.id, 'action',
        'Call Anna after 17:00, restart print spooler', 'Static IP 10.20.4.18, HP LaserJet Pro.', followUpDue, null, null, 0),
      makeTicket('T20261217.0107', 'New user onboarding: J. Nowak', cContoso.id, 'waiting',
        'Waiting for M365 Business Premium licence approval', 'Manager emailed at 14:10.', null, checkedEarlier, null, 1),
      makeTicket('T20261217.0119', 'VPN drops every 20 minutes for finance team', cContoso.id, 'action',
        'Check FortiGate phase-2 lifetime & packet loss logs', '', null, null, null, 2),
      makeTicket('T20261216.0011', 'Backup failed on NAS-02', cFabrikam.id, 'scheduled',
        'Run manual verification after maintenance window', 'Disk 3 SMART OK; VSS writer timeout.', followUpLater, checkedEarlier, null, 0),
      makeTicket('SD-4821', 'Shared mailbox full (invoices@fabrikam.example)', cFabrikam.id, 'monitoring',
        'Auto-expanding archive enabled; verify size tomorrow', '', null, checkedEarlier, null, 1),
      makeTicket('INC0012345', 'Outlook crashes when opening PDF attachments', cNorthwind.id, 'action',
        'Disable Adobe preview handler and test safe mode', '', null, checkedYesterday, null, 0),
      makeTicket('48213', 'Firewall certificate renewal reminder', null, 'scheduled',
        'Assign to customer and schedule cutover', '', followUpLater, null, null, 0),
      makeTicket('T20261215.0003', 'Reset MFA for M. Kowalski', cContoso.id, 'action',
        '', 'Verified identity by phone.', null, checkedYesterday, checkedEarlier, 3)
    ]
  };
}
