import {
  detectTabColumnOptions,
  normalizeNumberKey,
  parseLine,
  parseBulkText
} from '../src/parser/pasteParser.js';
import {
  buildHandoverText,
  collectNewlyDueFollowUps,
  createDefaultState,
  getGroupedOpenTickets,
  getSortedCustomers,
  isCheckedThisShift,
  isFollowUpDue,
  normalizeLoadedState,
  reorderCustomer,
  reorderTicketInGroup,
  shouldShowNewShiftBanner
} from '../src/domain/logic.js';
import { formatShortcut, isLinux, isMacOS } from '../src/platform/bridge.js';

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertTrue(cond, msg) {
  if (!cond) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

export function runFrontendTests() {
  const results = [];

  function test(name, fn) {
    const start = performance.now();
    try {
      fn();
      results.push({ name, pass: true, durationMs: +(performance.now() - start).toFixed(2) });
    } catch (err) {
      results.push({
        name,
        pass: false,
        durationMs: +(performance.now() - start).toFixed(2),
        error: err && err.message ? err.message : String(err)
      });
    }
  }

  // -------------------------------------------------------------------
  // 1. All 14 test cases from docs/PASTE-PARSING.md
  // -------------------------------------------------------------------
  test('PASTE-PARSING cases 1-13 (single-line parser)', () => {
    const cases = [
      [1, 'T20261215.0042 Printer offline', 'T20261215.0042', 'Printer offline'],
      [2, 'T20261215.0042 - Printer offline', 'T20261215.0042', 'Printer offline'],
      [3, '#48213 - VPN not connecting', '48213', 'VPN not connecting'],
      [4, 'SD-1234: Mailbox full', 'SD-1234', 'Mailbox full'],
      [5, 'Ticket 48213 VPN not connecting', '48213', 'VPN not connecting'],
      [6, '[INC0012345] Outlook crashes', 'INC0012345', 'Outlook crashes'],
      [7, 'T20261215.0042\tContoso\tPrinter offline\t15.12.2026', 'T20261215.0042', 'Contoso'],
      [8, '15.12.2026\tT20261215.0042\tPrinter offline', 'T20261215.0042', 'Printer offline'],
      [9, 'T20261215.0042', 'T20261215.0042', ''],
      [10, 'Printer offline in Warsaw', null, 'Printer offline in Warsaw'],
      [11, '14:30 call back customer', null, '14:30 call back customer'],
      [12, 'Server 2019 upgrade', '2019', 'upgrade']
    ];

    for (const [id, input, expNum, expHeader] of cases) {
      const parsed = parseLine(input);
      assertTrue(parsed !== null, `Case ${id} returned null`);
      assertEqual(parsed.number, expNum, `Case ${id} number`);
      assertEqual(parsed.header, expHeader, `Case ${id} header`);
    }

    // Case 13: whitespace-only line ignored silently
    assertEqual(parseLine('   '), null, 'Case 13 empty line');
  });

  test('PASTE-PARSING case 14 (duplicate in same paste & normalisation)', () => {
    assertEqual(normalizeNumberKey(' #48213 '), '48213', 'strip # and trim');
    assertEqual(normalizeNumberKey('t20261215.0042'), 'T20261215.0042', 'uppercase');

    const items = parseBulkText('48213 VPN\n#48213 VPN down', []);
    assertEqual(items.length, 2, 'two items');
    assertEqual(items[0].result, 'new', 'first is new');
    assertEqual(items[0].number, '48213', 'first number');
    assertEqual(items[0].header, 'VPN', 'first header');
    assertEqual(items[1].result, 'dup', 'second is duplicate in paste');
    assertEqual(items[1].selected, false, 'duplicate unselected');
  });

  test('PASTE-PARSING custom regex patterns take priority over built-in rules', () => {
    const patterns = ['^(?<number>T\\d{8}\\.\\d{4})\\t[^\\t]+\\t(?<header>[^\\t]+)\\t'];
    const parsed = parseLine('T20261215.0042\tContoso\tPrinter offline\t15.12.2026', patterns);
    assertEqual(parsed.number, 'T20261215.0042', 'custom regex number');
    assertEqual(parsed.header, 'Printer offline', 'custom regex header');
    assertEqual(parsed.rule, 'Custom pattern #1', 'rule name');

    // Invalid regex is skipped safely
    const fallback = parseLine('SD-1234: Mailbox full', ['[invalid(regex']);
    assertEqual(fallback.number, 'SD-1234', 'fallback number after invalid regex');
  });

  test('FR-P1..P7 bulk reconciliation (new, update, exists, reopen, skipped)', () => {
    const existing = [
      { id: 't1', number: 'T100', numberKey: 'T100', header: 'Old title', customerId: 'c1', completedAt: null },
      { id: 't2', number: 'T200', numberKey: 'T200', header: 'Same title', customerId: 'c1', completedAt: null },
      { id: 't3', number: 'T300', numberKey: 'T300', header: 'Closed ticket', customerId: 'c2', completedAt: '2026-12-15T18:00:00+01:00' }
    ];
    const bulk = [
      'T100 - Updated title',
      'T200 - Same title',
      'T300 - Reopened title',
      'T400 - Brand new ticket',
      'Not a ticket line at all'
    ].join('\n');

    const items = parseBulkText(bulk, existing);
    assertEqual(items.map(i => i.result).join(','), 'update,exists,reopen,new,skipped', 'classified results');
    assertEqual(items[0].selected, true, 'update selected');
    assertEqual(items[1].selected, false, 'exists unselected');
    assertEqual(items[2].selected, true, 'reopen selected by default');
    assertEqual(items[3].selected, true, 'new selected');
    assertEqual(items[4].selected, false, 'skipped unselected');
  });

  // -------------------------------------------------------------------
  // 2. Shift logic & midnight crossing (FR-SH2, FR-SH3)
  // -------------------------------------------------------------------
  test('FR-SH2 shift checked status survives midnight until next Start shift', () => {
    const state = createDefaultState();
    state.shift.startedAt = '2026-12-15T16:00:00+01:00';

    const checkedLate = { checkedAt: '2026-12-15T23:50:00+01:00' };
    const checkedBefore = { checkedAt: '2026-12-15T15:59:59+01:00' };
    const unchecked = { checkedAt: null };

    assertEqual(isCheckedThisShift(state, checkedLate), true, 'checked at 23:50 stays checked');
    assertEqual(isCheckedThisShift(state, checkedBefore), false, 'checked before shift start is unchecked');
    assertEqual(isCheckedThisShift(state, unchecked), false, 'null checkedAt is unchecked');

    // Start new shift on day 2 at 16:01 -> previously checked ticket becomes unchecked
    state.shift.startedAt = '2026-12-16T16:01:00+01:00';
    assertEqual(isCheckedThisShift(state, checkedLate), false, 'new shift invalidates older checkedAt');
  });

  test('FR-SH3 new-shift banner table from DATA-MODEL.md', () => {
    const state = createDefaultState();
    state.settings.usualShiftStart = '16:00';
    state.shift.startedAt = new Date(2026, 11, 15, 16, 2, 0).toISOString();

    assertEqual(shouldShowNewShiftBanner(state, false, new Date(2026, 11, 15, 16, 5)), false, 'Day 1 16:05');
    assertEqual(shouldShowNewShiftBanner(state, false, new Date(2026, 11, 16, 0, 30)), false, 'Day 2 00:30');
    assertEqual(shouldShowNewShiftBanner(state, false, new Date(2026, 11, 16, 10, 0)), false, 'Day 2 10:00');
    assertEqual(shouldShowNewShiftBanner(state, false, new Date(2026, 11, 16, 15, 58)), false, 'Day 2 15:58');
    assertEqual(shouldShowNewShiftBanner(state, false, new Date(2026, 11, 16, 16, 1)), true, 'Day 2 16:01');
    assertEqual(shouldShowNewShiftBanner(state, true, new Date(2026, 11, 16, 16, 1)), false, 'Dismissed banner stays hidden');
  });

  // -------------------------------------------------------------------
  // 3. Follow-up due, stable sortOrder (FR-S5), handover formatting (FR-V4)
  // -------------------------------------------------------------------
  test('FR-T7 follow-up due detection ignores completed tickets', () => {
    const nowMs = Date.parse('2026-12-15T17:00:00+01:00');
    assertEqual(isFollowUpDue({ followUpAt: '2026-12-15T16:55:00+01:00', completedAt: null }, nowMs), true, 'past follow-up is due');
    assertEqual(isFollowUpDue({ followUpAt: '2026-12-15T17:05:00+01:00', completedAt: null }, nowMs), false, 'future follow-up not due');
    assertEqual(isFollowUpDue({ followUpAt: '2026-12-15T16:55:00+01:00', completedAt: '2026-12-15T16:59:00+01:00' }, nowMs), false, 'completed ticket never due');
  });

  test('FR-S5 stable grouping puts Unassigned first, customers alphabetical, rows by sortOrder', () => {
    const state = normalizeLoadedState({
      customers: [
        { id: 'c-z', name: 'Zeta' },
        { id: 'c-a', name: 'Alpha' }
      ],
      tickets: [
        { id: 't2', number: 'T002', header: 'Second', customerId: 'c-a', status: 'action', sortOrder: 1 },
        { id: 't1', number: 'T001', header: 'First', customerId: 'c-a', status: 'monitoring', sortOrder: 0 },
        { id: 't3', number: 'T003', header: 'Unassigned item', customerId: null, status: 'waiting', sortOrder: 0 },
        { id: 't4', number: 'T004', header: 'Zeta item', customerId: 'c-z', status: 'scheduled', sortOrder: 0 }
      ]
    });

    const groups = getGroupedOpenTickets(state, state.tickets);
    assertEqual(groups.map(g => g.name).join(','), 'Unassigned,Alpha,Zeta', 'group order');
    assertEqual(groups[1].tickets.map(t => t.number).join(','), 'T001,T002', 'row sortOrder preserved regardless of status');
  });

  test('FR-V4 handover text excludes monitoring and notes by default', () => {
    const state = normalizeLoadedState({
      shift: { startedAt: '2026-12-15T16:00:00+01:00' },
      customers: [{ id: 'c1', name: 'Contoso' }],
      tickets: [
        { id: 't1', number: 'T1001', header: 'Printer offline', customerId: 'c1', status: 'action', nextAction: 'Call Anna', notes: 'IP 10.0.0.5', sortOrder: 0 },
        { id: 't2', number: 'T1002', header: 'Watch disk', customerId: 'c1', status: 'monitoring', nextAction: '', notes: 'Check Friday', sortOrder: 1 }
      ]
    });

    const basic = buildHandoverText(state, false, false);
    assertTrue(basic.includes('== Contoso (1) =='), 'only non-monitoring counted in section');
    assertTrue(basic.includes('[ACTION]    T1001  Printer offline'), 'action line formatted');
    assertTrue(basic.includes('→ Call Anna'), 'nextAction included');
    assertTrue(!basic.includes('T1002'), 'monitoring excluded by default');
    assertTrue(!basic.includes('IP 10.0.0.5'), 'notes excluded by default');

    const full = buildHandoverText(state, true, true);
    assertTrue(full.includes('== Contoso (2) =='), 'monitoring included when enabled');
    assertTrue(full.includes('· IP 10.0.0.5'), 'notes included when enabled');
  });

  // -------------------------------------------------------------------
  // 4. Performance benchmark (NFR-P1 & NFR-P3)
  // -------------------------------------------------------------------
  test('NFR-P1 & NFR-P3 scale benchmark: 100 customers, 1000 tickets, 200-line paste < 1000ms', () => {
    const customers = Array.from({ length: 100 }, (_, i) => ({
      id: `c-${i}`,
      name: `Customer ${String(i).padStart(3, '0')}`
    }));
    const tickets = Array.from({ length: 1000 }, (_, i) => ({
      id: `t-${i}`,
      number: `T20261215.${String(i + 1).padStart(4, '0')}`,
      header: `Sample incident ticket #${i + 1}`,
      customerId: customers[i % 100].id,
      status: ['action', 'waiting', 'scheduled', 'monitoring'][i % 4],
      nextAction: 'Follow up during shift',
      completedAt: i >= 850 ? '2026-12-15T15:00:00+01:00' : null,
      sortOrder: Math.floor(i / 100)
    }));

    const state = normalizeLoadedState({ customers, tickets });
    const pasteLines = Array.from({ length: 200 }, (_, i) =>
      `T20261218.${String(i + 1).padStart(4, '0')} - Incoming batch ticket number ${i + 1}`
    ).join('\n');

    const t0 = performance.now();
    const open = state.tickets.filter(t => !t.completedAt);
    const groups = getGroupedOpenTickets(state, open);
    const parsed = parseBulkText(pasteLines, state.tickets);
    const elapsed = performance.now() - t0;

    assertEqual(groups.length, 100, 'all 100 customers grouped');
    assertEqual(parsed.length, 200, 'all 200 pasted lines parsed');
    assertTrue(elapsed < 1000, `200-line paste + 1000-ticket grouping took ${elapsed.toFixed(1)} ms (>= 1000 ms)`);
  });

  // -------------------------------------------------------------------
  // 5. Phase 2 features: Manual ordering (FR-C6), Tab column selector, Follow-up notifications (FR-T8)
  // -------------------------------------------------------------------
  test('FR-C6 manual customer and ticket drag reordering', () => {
    const state = normalizeLoadedState({
      customers: [
        { id: 'c1', name: 'Alpha' },
        { id: 'c2', name: 'Bravo' },
        { id: 'c3', name: 'Charlie' }
      ],
      tickets: [
        { id: 't1', number: 'T101', header: 'First', customerId: 'c1', sortOrder: 0 },
        { id: 't2', number: 'T102', header: 'Second', customerId: 'c1', sortOrder: 1 },
        { id: 't3', number: 'T103', header: 'Third', customerId: 'c1', sortOrder: 2 },
        { id: 't4', number: 'T201', header: 'Other cust', customerId: 'c2', sortOrder: 0 }
      ]
    });

    assertEqual(getSortedCustomers(state).map(c => c.name).join(','), 'Alpha,Bravo,Charlie', 'default alphabetical');
    assertTrue(reorderCustomer(state, 'c3', 'c1', false), 'move Charlie before Alpha');
    assertEqual(state.settings.customerSortMode, 'manual', 'switched to manual sort mode');
    assertEqual(getSortedCustomers(state).map(c => c.name).join(','), 'Charlie,Alpha,Bravo', 'manual customer order applied');

    // Reorder tickets within Alpha: move Third before First
    assertTrue(reorderTicketInGroup(state, 't3', 't1', false), 'move t3 before t1');
    const groups1 = getGroupedOpenTickets(state, state.tickets);
    const alphaGroup = groups1.find(g => g.id === 'c1');
    assertEqual(alphaGroup.tickets.map(t => t.number).join(','), 'T103,T101,T102', 'manual ticket order within group');

    // Reorder across groups: drop t4 after t1 inside Alpha
    assertTrue(reorderTicketInGroup(state, 't4', 't1', true), 'move t4 into Alpha after t1');
    const alphaAfter = getGroupedOpenTickets(state, state.tickets).find(g => g.id === 'c1');
    assertEqual(alphaAfter.tickets.map(t => t.number).join(','), 'T103,T101,T201,T102', 'cross-group drag moves and inserts in order');
  });

  test('PASTE-PARSING Option B tab-separated header column selector & memory', () => {
    const raw = 'T20261215.0042\tContoso\tPrinter offline\t15.12.2026\nT20261215.0043\tFabrikam\tVPN down\t15.12.2026';
    const defaultItems = parseBulkText(raw, []);
    assertEqual(defaultItems[0].header, 'Contoso', 'default rule picks first text cell');

    const opts = detectTabColumnOptions(defaultItems);
    assertTrue(opts !== null, 'tab column options detected');
    assertEqual(opts.colCount, 4, '4 columns detected');
    assertEqual(opts.currentHeaderIdx, 1, 'default header idx is 1');

    // User selects column 3 (index 2: "Printer offline") for 4-column pastes
    const overridden = parseBulkText(raw, [], [], { '4': 2 });
    assertEqual(overridden[0].header, 'Printer offline', 'row 1 uses selected header column');
    assertEqual(overridden[1].header, 'VPN down', 'row 2 uses selected header column');
  });

  test('FR-T8 follow-up notifications deduplicate and re-arm on reschedule', () => {
    const state = normalizeLoadedState({
      tickets: [
        { id: 't1', number: 'T100', header: 'Call customer', followUpAt: '2026-12-18T16:00:00+01:00', completedAt: null },
        { id: 't2', number: 'T200', header: 'Future item', followUpAt: '2026-12-18T18:00:00+01:00', completedAt: null },
        { id: 't3', number: 'T300', header: 'Done item', followUpAt: '2026-12-18T15:00:00+01:00', completedAt: '2026-12-18T15:30:00+01:00' }
      ]
    });
    const notified = new Map();
    const now1 = Date.parse('2026-12-18T16:05:00+01:00');

    const firstPass = collectNewlyDueFollowUps(state, notified, now1);
    assertEqual(firstPass.map(t => t.id).join(','), 't1', 'only open due ticket notified');

    // Second pass at same time must NOT duplicate notification
    const secondPass = collectNewlyDueFollowUps(state, notified, now1 + 30000);
    assertEqual(secondPass.length, 0, 'deduplicated on repeat poll');

    // Reschedule t1 to 17:00 -> should re-arm and notify again at 17:01
    state.tickets[0].followUpAt = '2026-12-18T17:00:00+01:00';
    assertEqual(collectNewlyDueFollowUps(state, notified, Date.parse('2026-12-18T16:30:00+01:00')).length, 0, 'not due before 17:00');
    const afterReschedule = collectNewlyDueFollowUps(state, notified, Date.parse('2026-12-18T17:01:00+01:00'));
    assertEqual(afterReschedule.map(t => t.id).join(','), 't1', 're-armed notification fires at new follow-up time');
  });

  test('Phase 3/4 platform detection (macOS, Linux, Windows) and Cmd vs Ctrl shortcut formatting', () => {
    assertEqual(isMacOS({ platform: 'MacIntel' }), true, 'MacIntel detected as macOS');
    assertEqual(isMacOS({ userAgentData: { platform: 'macOS' } }), true, 'UA-CH macOS detected');
    assertEqual(isMacOS({ platform: 'Win32' }), false, 'Win32 not macOS');

    assertEqual(isLinux({ platform: 'Linux x86_64' }), true, 'Linux x86_64 detected');
    assertEqual(isLinux({ platform: 'Win32' }), false, 'Win32 not Linux');
    assertEqual(isLinux({ platform: 'MacIntel' }), false, 'MacIntel not Linux');

    assertEqual(formatShortcut('V', true), '⌘V', 'macOS paste label');
    assertEqual(formatShortcut('Enter', true), '⌘Enter', 'macOS complete label');
    assertEqual(formatShortcut('V', false), 'Ctrl+V', 'Windows/Linux paste label');
    assertEqual(formatShortcut('Enter', false), 'Ctrl+Enter', 'Windows/Linux complete label');
  });

  const passed = results.filter(r => r.pass).length;
  const failed = results.filter(r => !r.pass).length;
  return { passed, failed, total: results.length, results };
}
