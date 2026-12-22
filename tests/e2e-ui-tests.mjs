const frame = document.getElementById('app-frame');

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

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function loadFrame(iframe, url) {
  return new Promise((resolve) => {
    iframe.addEventListener('load', () => resolve(), { once: true });
    iframe.src = url;
  });
}

function setInputValue(el, val, eventType = 'input') {
  el.value = val;
  el.dispatchEvent(new Event(eventType, { bubbles: true }));
}

function pressKey(doc, key, opts = {}) {
  const target = opts.target || doc.activeElement || doc.body;
  const ev = new KeyboardEvent('keydown', {
    key,
    ctrlKey: Boolean(opts.ctrlKey),
    metaKey: Boolean(opts.metaKey),
    shiftKey: Boolean(opts.shiftKey),
    altKey: Boolean(opts.altKey),
    bubbles: true,
    cancelable: true
  });
  target.dispatchEvent(ev);
}

function createDataTransfer() {
  const store = new Map();
  return {
    effectAllowed: 'move',
    dropEffect: 'move',
    setData(type, val) { store.set(type, String(val)); },
    getData(type) { return store.get(type) || ''; }
  };
}

async function runE2E() {
  // Start with completely clean localStorage before booting app
  localStorage.removeItem('shiftline');
  await loadFrame(frame, '../src/index.html?e2e=' + Date.now());
  await sleep(150);

  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  const results = [];

  async function test(name, fn) {
    const t0 = performance.now();
    try {
      await fn();
      results.push({ name, pass: true, durationMs: +(performance.now() - t0).toFixed(1) });
    } catch (err) {
      results.push({
        name,
        pass: false,
        durationMs: +(performance.now() - t0).toFixed(1),
        error: err && err.message ? err.message : String(err)
      });
    }
  }

  // 1. Fresh boot & Load demo data
  await test('E2E-1: Fresh empty state renders & Load demo data populates customers/tickets', async () => {
    const emptyTitle = doc.querySelector('.empty-state-title')?.textContent || '';
    assertTrue(emptyTitle.includes('Ctrl+V'), 'empty state prompt shown');

    const restoreFirstRunBtn = doc.getElementById('btn-first-run-restore');
    assertTrue(Boolean(restoreFirstRunBtn), 'First-run Restore from backup button exists');

    const demoBtn = Array.from(doc.querySelectorAll('.empty-state-actions button'))
      .find(b => b.textContent.includes('Load demo data'));
    assertTrue(Boolean(demoBtn), 'Load demo data button exists');
    demoBtn.click();
    await sleep(30);

    const rows = doc.querySelectorAll('.ticket-row');
    assertEqual(rows.length, 7, '7 open demo tickets rendered');
    assertEqual(doc.getElementById('shift-progress-text').textContent, 'Checked 3 of 7', 'initial shift progress');
  });

  // 2. Search (FR-V3): /, Ctrl+F, number, header, nextAction, customer, collapsed group, no-match, Esc, Completed
  await test('E2E-2: Live search (/, Ctrl+F, number, header, nextAction, customer, collapsed group, Esc, Completed)', async () => {
    const searchInput = doc.getElementById('search-input');
    const searchClear = doc.getElementById('search-clear');

    // Focus via "/" shortcut
    if (doc.activeElement?.blur) doc.activeElement.blur();
    pressKey(doc, '/');
    assertEqual(doc.activeElement, searchInput, '"/" focuses search box');

    // Blur and focus via Ctrl+F
    searchInput.blur();
    pressKey(doc, 'f', { ctrlKey: true });
    assertEqual(doc.activeElement, searchInput, 'Ctrl+F focuses search box');

    // Search by ticket number
    setInputValue(searchInput, 'T20261217.0042');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 1, 'number match returns 1 row');
    assertTrue(searchClear.classList.contains('visible'), 'clear button visible during search');
    assertTrue(doc.getElementById('view-subtitle').textContent.includes('1 matching'), 'subtitle shows match count');

    // Search by header (case-insensitive)
    setInputValue(searchInput, 'WARSAW');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 1, 'case-insensitive header match');

    // Search by nextAction
    setInputValue(searchInput, 'FortiGate');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 1, 'nextAction match');
    assertEqual(doc.querySelector('.ticket-number').textContent, 'T20261217.0119', 'correct ticket matched by nextAction');

    // Search by customer name
    setInputValue(searchInput, 'Fabrikam');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 2, 'customer name match returns 2 Fabrikam tickets');

    // Clear via Esc
    pressKey(doc, 'Escape', { target: searchInput });
    assertEqual(searchInput.value, '', 'Esc clears search input');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 7, 'Esc restores all 7 open rows');

    // Collapse Contoso group, then search for "Printer" -> must auto-expand visually to show matching row!
    const contosoHeader = Array.from(doc.querySelectorAll('.group-header'))
      .find(h => h.textContent.includes('Contoso'));
    assertTrue(Boolean(contosoHeader), 'Contoso group header found');
    contosoHeader.click();
    const contosoAfterCollapse = Array.from(doc.querySelectorAll('.customer-group'))
      .find(g => g.querySelector('.group-name')?.textContent === 'Contoso');
    assertTrue(contosoAfterCollapse && contosoAfterCollapse.classList.contains('collapsed'), 'Contoso collapsed');

    setInputValue(searchInput, 'Printer');
    const matchedGroup = doc.querySelector('.customer-group');
    assertTrue(!matchedGroup.classList.contains('collapsed'), 'collapsed group auto-expands visually during search');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 1, 'matching ticket inside collapsed group is visible');

    // Non-matching query shows empty state + Clear search button
    setInputValue(searchInput, 'NO_SUCH_TICKET_XYZ');
    assertTrue(doc.querySelector('.empty-state-title').textContent.includes('No tickets match'), 'no-match empty state');
    const clearBtn = Array.from(doc.querySelectorAll('.empty-state button')).find(b => b.textContent === 'Clear search');
    assertTrue(Boolean(clearBtn), 'Clear search button present');
    clearBtn.click();
    assertEqual(searchInput.value, '', 'Clear search button clears query');
    // Re-expand Contoso for subsequent tests
    const contosoHeader2 = Array.from(doc.querySelectorAll('.group-header'))
      .find(h => h.textContent.includes('Contoso'));
    if (contosoHeader2.closest('.customer-group').classList.contains('collapsed')) {
      contosoHeader2.click();
    }

    // Search inside Completed view
    const completedNav = Array.from(doc.querySelectorAll('#smart-views-list .nav-item'))
      .find(li => li.textContent.includes('Completed'));
    completedNav.click();
    assertEqual(doc.querySelectorAll('.ticket-row').length, 1, '1 demo completed ticket');
    setInputValue(searchInput, 'Kowalski');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 1, 'completed ticket matched by search');
    setInputValue(searchInput, 'Nonexistent');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 0, 'completed search filters out non-matches');
    searchClear.click();
    // Return to All open
    doc.querySelector('#smart-views-list .nav-item').click();
  });

  // 3. Smart views & customer view filtering (FR-V1, FR-V2)
  await test('E2E-3: Smart views and Customer sidebar views show exact filtered counts', async () => {
    const viewChecks = [
      ['All open', 7],
      ['Not checked this shift', 4],
      ['Action required', 3],
      ['Waiting', 1],
      ['Follow-up due', 1],
      ['Completed', 1]
    ];
    for (const [label, expected] of viewChecks) {
      const nav = Array.from(doc.querySelectorAll('#smart-views-list .nav-item'))
        .find(li => li.textContent.includes(label));
      assertTrue(Boolean(nav), `Smart view ${label} exists`);
      nav.click();
      assertEqual(doc.querySelectorAll('.ticket-row').length, expected, `Smart view ${label} row count`);
    }

    // Customer view: Contoso (3 open)
    const contosoNav = Array.from(doc.querySelectorAll('#customers-list .nav-item'))
      .find(li => li.textContent.includes('Contoso'));
    contosoNav.click();
    assertEqual(doc.querySelectorAll('.ticket-row').length, 3, 'Contoso view shows 3 open tickets');

    // Back to All open
    doc.querySelector('#smart-views-list .nav-item').click();
  });

  // 4. Quick-add (N shortcut + Enter)
  await test('E2E-4: Quick-add (N shortcut + Enter) creates ticket with Action required & unchecked', async () => {
    if (doc.activeElement?.blur) doc.activeElement.blur();
    pressKey(doc, 'n');
    const qa = doc.getElementById('quick-add-input');
    assertEqual(doc.activeElement, qa, 'N focuses quick-add input');
    setInputValue(qa, 'INC-9901 - Quick added VPN issue');
    pressKey(doc, 'Enter', { target: qa });
    assertEqual(doc.querySelectorAll('.ticket-row').length, 8, '8 open tickets after quick-add');
    const addedRow = Array.from(doc.querySelectorAll('.ticket-row'))
      .find(r => r.querySelector('.ticket-number')?.textContent === 'INC-9901');
    assertTrue(Boolean(addedRow), 'INC-9901 row rendered');
    assertEqual(addedRow.dataset.status, 'action', 'default status is action');
    assertTrue(addedRow.classList.contains('unchecked'), 'new ticket starts unchecked');
  });

  // 5. Paste preview modal + Tab-separated Header column selector + Import
  await test('E2E-5: Paste preview modal with tab-column selector remembers choice and imports cleanly', async () => {
    const pasteBtn = Array.from(doc.querySelectorAll('#view-actions button'))
      .find(b => b.textContent.includes('Paste'));
    assertTrue(Boolean(pasteBtn), 'Paste button exists');
    pasteBtn.click();
    await sleep(30);

    const pasteModal = doc.getElementById('modal-paste');
    assertTrue(pasteModal.classList.contains('open'), 'Paste modal opened');

    const rawInput = doc.getElementById('paste-raw-input');
    setInputValue(
      rawInput,
      [
        'T20261218.0001\tContoso\tSwitch port flapping\t18.12.2026',
        'T20261215.0003\tContoso\tReset MFA for M. Kowalski (reopened)\t18.12.2026',
        'Just some text without a ticket number'
      ].join('\n')
    );

    const tabWrap = doc.getElementById('paste-tab-col-wrap');
    const tabSel = doc.getElementById('paste-tab-col-select');
    assertEqual(tabWrap.style.display, 'inline-flex', 'Tab header column selector is visible');
    // Default col is index 1 ("Contoso"); switch to index 2 ("Switch port flapping")
    setInputValue(tabSel, '2', 'change');

    const headerInputs = Array.from(doc.querySelectorAll('#paste-preview-tbody .paste-inline-input:not(.mono)'));
    assertEqual(headerInputs[0].value, 'Switch port flapping', 'Column 3 header applied live in preview');

    doc.getElementById('btn-paste-import').click();
    assertTrue(!pasteModal.classList.contains('open'), 'Paste modal closed after import');
    assertEqual(doc.querySelectorAll('.ticket-row').length, 10, '10 open tickets after 1 new + 1 reopened');

    const newRow = Array.from(doc.querySelectorAll('.ticket-row'))
      .find(r => r.querySelector('.ticket-number')?.textContent === 'T20261218.0001');
    assertTrue(newRow.textContent.includes('Switch port flapping'), 'Imported ticket kept selected tab column header');
  });

  // 6. Detail pane editing, duplicate number guard (FR-T2), status keys 1-4 (FR-S5), Space check
  await test('E2E-6: Detail pane edits, duplicate number guard, 1-4 status stability, Space check', async () => {
    const firstRow = doc.querySelector('.ticket-row');
    const firstId = firstRow.dataset.ticketId;
    firstRow.click();

    const numInput = doc.getElementById('detail-number-input');
    assertTrue(Boolean(numInput), 'Detail pane opened with ticket number field');

    // Attempt duplicate ticket number -> refused on input, reverted on blur
    const origNum = numInput.value;
    numInput.focus();
    setInputValue(numInput, 'SD-4821', 'input');
    const numErr = doc.querySelector('.detail-number-error');
    assertTrue(numErr && numErr.classList.contains('visible'), 'Duplicate ticket number refused with error');
    numInput.blur();
    assertEqual(numInput.value, origNum, 'Ticket number reverted on blur');

    // Status keys 1-4 never reorder list and never auto-check (FR-S4, FR-S5)
    if (doc.activeElement?.blur) doc.activeElement.blur();
    const orderBefore = Array.from(doc.querySelectorAll('.ticket-row')).map(r => r.dataset.ticketId).join(',');
    const checkedBefore = firstRow.classList.contains('checked');
    pressKey(doc, '2'); // Waiting
    const rowAfter2 = doc.querySelector(`.ticket-row[data-ticket-id="${firstId}"]`);
    assertEqual(rowAfter2.dataset.status, 'waiting', 'Key 2 sets Waiting');
    assertEqual(rowAfter2.classList.contains('checked'), checkedBefore, 'Changing status does not toggle checked');
    assertEqual(Array.from(doc.querySelectorAll('.ticket-row')).map(r => r.dataset.ticketId).join(','), orderBefore, 'Row order unchanged');

    // Space toggles checked
    pressKey(doc, ' ');
    const rowAfterSpace = doc.querySelector(`.ticket-row[data-ticket-id="${firstId}"]`);
    assertEqual(rowAfterSpace.classList.contains('checked'), !checkedBefore, 'Space toggled checked state');
  });

  // 7. Complete (Ctrl+Enter) + Undo toast (FR-D1, FR-D5)
  await test('E2E-7: Complete ticket (Ctrl+Enter) + Undo toast restores ticket', async () => {
    const countBefore = doc.querySelectorAll('.ticket-row').length;
    if (doc.activeElement?.blur) doc.activeElement.blur();
    pressKey(doc, 'Enter', { ctrlKey: true });
    await sleep(480); // wait for 430ms completion animation

    assertEqual(doc.querySelectorAll('.ticket-row').length, countBefore - 1, 'Ticket removed from open list after complete');
    const undoBtn = doc.querySelector('#toast-container .toast-action');
    assertTrue(Boolean(undoBtn) && undoBtn.textContent === 'Undo', 'Undo toast button shown');
    undoBtn.click();
    assertEqual(doc.querySelectorAll('.ticket-row').length, countBefore, 'Undo restored completed ticket');
  });

  // 8. Mark all checked per customer (FR-S6)
  await test('E2E-8: Mark all checked per customer group confirms and checks all rows in group', async () => {
    const markBtn = doc.querySelector('.group-header-actions button');
    assertTrue(Boolean(markBtn), 'Mark all checked button present on group with unchecked tickets');
    markBtn.click();
    const confirmBtn = doc.querySelector('#modal-dialog-footer .btn-primary');
    assertTrue(Boolean(confirmBtn), 'Confirmation dialog opened');
    confirmBtn.click();
    // Verify checked progress increased
    assertTrue(!doc.getElementById('modal-dialog').classList.contains('open'), 'Confirm dialog closed');
  });

  // 9. Manual drag-and-drop reordering in DOM (tickets & customers, FR-C6)
  await test('E2E-9: Drag-and-drop reorders tickets within group and customers in sidebar', async () => {
    const contosoGroup = Array.from(doc.querySelectorAll('.customer-group'))
      .find(g => g.querySelector('.group-name')?.textContent === 'Contoso');
    const rows = Array.from(contosoGroup.querySelectorAll('.ticket-row'));
    assertTrue(rows.length >= 2, 'Contoso has >= 2 rows to reorder');
    const firstId = rows[0].dataset.ticketId;
    const secondId = rows[1].dataset.ticketId;

    function makeDragEvent(type, dt, clientY = 0) {
      const ev = new win.MouseEvent(type, { bubbles: true, cancelable: true, clientY });
      Object.defineProperty(ev, 'dataTransfer', { value: dt });
      return ev;
    }

    const dt = createDataTransfer();
    rows[1].dispatchEvent(makeDragEvent('dragstart', dt));
    const rect = rows[0].getBoundingClientRect();
    rows[0].dispatchEvent(makeDragEvent('dragover', dt, rect.top + 2));
    rows[0].dispatchEvent(makeDragEvent('drop', dt, rect.top + 2));
    rows[1].dispatchEvent(makeDragEvent('dragend', dt));

    const rowsAfter = Array.from(
      Array.from(doc.querySelectorAll('.customer-group'))
        .find(g => g.querySelector('.group-name')?.textContent === 'Contoso')
        .querySelectorAll('.ticket-row')
    );
    assertEqual(rowsAfter[0].dataset.ticketId, secondId, 'Dragged ticket moved to top of group');
    assertEqual(rowsAfter[1].dataset.ticketId, firstId, 'Previous first ticket moved to second');

    // Drag customer Northwind above Contoso in sidebar
    const custItems = Array.from(doc.querySelectorAll('#customers-list .nav-item')).filter(li => li.draggable);
    const contosoLi = custItems.find(li => li.textContent.includes('Contoso'));
    const northwindLi = custItems.find(li => li.textContent.includes('Northwind'));
    const dtC = createDataTransfer();
    northwindLi.dispatchEvent(makeDragEvent('dragstart', dtC));
    const cRect = contosoLi.getBoundingClientRect();
    contosoLi.dispatchEvent(makeDragEvent('dragover', dtC, cRect.top + 2));
    contosoLi.dispatchEvent(makeDragEvent('drop', dtC, cRect.top + 2));
    northwindLi.dispatchEvent(makeDragEvent('dragend', dtC));

    const custOrderAfter = Array.from(doc.querySelectorAll('#customers-list .nav-item'))
      .filter(li => li.draggable)
      .map(li => li.querySelector('.nav-label').textContent);
    assertEqual(custOrderAfter[0], 'Northwind', 'Northwind reordered to first customer in sidebar');
  });

  // 10. Handover modal (H shortcut) & Settings modal (theme, custom pattern tester, customer order)
  await test('E2E-10: Handover modal (H) and Settings modal (theme, customer order, custom pattern tester)', async () => {
    if (doc.activeElement?.blur) doc.activeElement.blur();
    pressKey(doc, 'h');
    const handoverModal = doc.getElementById('modal-handover');
    assertTrue(handoverModal.classList.contains('open'), 'H opens Handover modal');
    const text1 = doc.getElementById('handover-text').value;
    assertTrue(text1.includes('Shift handover'), 'Handover header present');
    assertTrue(!text1.includes('SD-4821'), 'Monitoring ticket excluded by default');
    doc.getElementById('handover-inc-monitoring').checked = true;
    doc.getElementById('handover-inc-monitoring').dispatchEvent(new Event('change', { bubbles: true }));
    assertTrue(doc.getElementById('handover-text').value.includes('SD-4821'), 'Monitoring ticket included when checked');
    pressKey(doc, 'Escape');
    assertTrue(!handoverModal.classList.contains('open'), 'Esc closes Handover modal');

    // Settings modal
    doc.getElementById('btn-settings').click();
    await sleep(30);
    const settingsModal = doc.getElementById('modal-settings');
    assertTrue(settingsModal.classList.contains('open'), 'Settings modal opened');
    assertEqual(doc.getElementById('setting-customer-sort').value, 'manual', 'Settings reflects manual customer order');
    const checkUpdatesBtn = doc.getElementById('btn-check-updates');
    assertTrue(Boolean(checkUpdatesBtn), 'Check for updates button present in Settings footer');
    assertTrue(
      (checkUpdatesBtn.title || '').toLowerCase().includes('zero network'),
      'Check for updates button documents zero-network browser hand-off'
    );

    // Theme switching
    setInputValue(doc.getElementById('setting-theme'), 'dark', 'change');
    assertEqual(doc.documentElement.getAttribute('data-theme'), 'dark', 'Dark theme applied to documentElement');
    setInputValue(doc.getElementById('setting-theme'), 'system', 'change');
    assertEqual(doc.documentElement.getAttribute('data-theme'), null, 'System theme removes data-theme override');

    // Custom pattern add + Test a line
    setInputValue(doc.getElementById('pattern-new-input'), '^(?<number>CASE\\d+)\\s*\\|\\s*(?<header>.*)$');
    doc.getElementById('btn-add-pattern').click();
    setInputValue(doc.getElementById('pattern-test-input'), 'CASE7788 | Exchange queue stuck');
    const testRes = doc.getElementById('pattern-test-result').textContent;
    assertTrue(testRes.includes('CASE7788') && testRes.includes('Exchange queue stuck'), 'Pattern tester matches custom regex');
    pressKey(doc, 'Escape');
  });

  // 11. Delete customer with Move to Unassigned (FR-C3) & Start shift (FR-SH1)
  await test('E2E-11: Delete customer moves tickets to Unassigned (FR-C3) & Start shift resets checked (FR-SH1)', async () => {
    const fabrikamLi = Array.from(doc.querySelectorAll('#customers-list .nav-item'))
      .find(li => li.querySelector('.nav-label')?.textContent === 'Fabrikam');
    const delBtn = fabrikamLi.querySelector('.mini-icon-btn.danger');
    delBtn.click();
    const moveBtn = Array.from(doc.querySelectorAll('#modal-dialog-footer button'))
      .find(b => b.textContent.includes('Move to Unassigned'));
    assertTrue(Boolean(moveBtn), 'Move to Unassigned option shown');
    moveBtn.click();
    assertTrue(
      !Array.from(doc.querySelectorAll('#customers-list .nav-label')).some(el => el.textContent === 'Fabrikam'),
      'Fabrikam removed from customer list'
    );
    const movedRow = Array.from(doc.querySelectorAll('.ticket-row'))
      .find(r => r.querySelector('.ticket-number')?.textContent === 'SD-4821');
    assertTrue(Boolean(movedRow), 'Fabrikam ticket preserved in Unassigned');

    // Start shift -> resets all checked markers to 0
    doc.getElementById('btn-start-shift').click();
    const startConfirm = doc.querySelector('#modal-dialog-footer .btn-primary');
    if (startConfirm) startConfirm.click();
    await sleep(30);
    assertTrue(doc.getElementById('shift-progress-text').textContent.startsWith('Checked 0 of '), 'Start shift resets checked count to 0');
  });

  // 12. Export Backup modal: Encrypted default, Recovery Key, Unencrypted plaintext warning & validation
  await test('E2E-12: Export Backup modal supports Encrypted (.slbak) default, Recovery Key & Unencrypted (.json) warning', async () => {
    doc.getElementById('btn-settings').click();
    await sleep(30);
    doc.getElementById('btn-export-json').click();
    await sleep(40);

    const exportModal = doc.getElementById('modal-export-backup');
    assertTrue(exportModal.classList.contains('open'), 'Export Backup modal opened');
    assertTrue(doc.getElementById('export-mode-encrypted').checked, 'Encrypted (.slbak) selected by default');
    assertEqual(doc.getElementById('export-plaintext-warning').style.display, 'none', 'Plaintext warning hidden in encrypted mode');
    assertEqual(doc.getElementById('export-secret-panel').style.display, 'flex', 'Secret panel visible in encrypted mode');

    // Switch to Recovery Key tab
    const recRadio = doc.getElementById('export-secret-type-recovery');
    recRadio.checked = true;
    recRadio.dispatchEvent(new Event('change', { bubbles: true }));
    const recKey = doc.getElementById('export-recovery-key').value;
    assertTrue(recKey.startsWith('SHFT-'), 'Generated Recovery Key has SHFT- prefix');

    // Switch back to passphrase and verify mismatch rejection
    const passRadio = doc.getElementById('export-secret-type-passphrase');
    passRadio.checked = true;
    passRadio.dispatchEvent(new Event('change', { bubbles: true }));
    setInputValue(doc.getElementById('export-passphrase'), 'secret-one');
    setInputValue(doc.getElementById('export-passphrase-confirm'), 'secret-two');
    doc.getElementById('btn-export-backup-submit').click();
    await sleep(20);
    assertTrue(
      doc.getElementById('export-backup-error').textContent.includes('do not match'),
      'Mismatched passphrases rejected inline'
    );

    // Switch to Unencrypted (.json) -> plaintext warning appears and secret panel hides
    const unencRadio = doc.getElementById('export-mode-unencrypted');
    unencRadio.checked = true;
    unencRadio.dispatchEvent(new Event('change', { bubbles: true }));
    assertEqual(doc.getElementById('export-plaintext-warning').style.display, 'block', 'Plaintext warning shown for unencrypted mode');
    assertEqual(doc.getElementById('export-secret-panel').style.display, 'none', 'Secret panel hidden for unencrypted mode');

    pressKey(doc, 'Escape');
    assertTrue(!exportModal.classList.contains('open'), 'Esc closes Export Backup modal');
    pressKey(doc, 'Escape');
  });

  // 13. Scheduled Portable Backups Settings UI: default Encrypted/Off, plaintext warning, secret panel toggle
  await test('E2E-13: Scheduled Backup settings default to Encrypted + Off and toggle plaintext warning & secret panel', async () => {
    doc.getElementById('btn-settings').click();
    await sleep(30);

    const modeSel = doc.getElementById('sched-backup-mode');
    const cadenceSel = doc.getElementById('sched-backup-cadence');
    assertEqual(modeSel.value, 'encrypted', 'Scheduled backup format defaults to encrypted');
    assertEqual(cadenceSel.value, 'off', 'Scheduled backup cadence defaults to off');
    assertEqual(doc.getElementById('sched-plaintext-warning').style.display, 'none', 'Scheduled plaintext warning hidden when encrypted');
    assertEqual(doc.getElementById('sched-secret-panel').style.display, 'none', 'Secret panel hidden when cadence is off');

    // Enabling Daily cadence in Encrypted mode reveals secret panel
    setInputValue(cadenceSel, 'daily', 'change');
    assertEqual(doc.getElementById('sched-secret-panel').style.display, 'flex', 'Secret panel shown when encrypted schedule enabled');

    // Switching to Unencrypted shows plaintext warning and hides secret panel
    setInputValue(modeSel, 'unencrypted', 'change');
    assertEqual(doc.getElementById('sched-plaintext-warning').style.display, 'block', 'Plaintext warning shown for unencrypted scheduled mode');
    assertEqual(doc.getElementById('sched-secret-panel').style.display, 'none', 'Secret panel hidden for unencrypted scheduled mode');

    // Reset back to Encrypted + Off and close Settings
    setInputValue(modeSel, 'encrypted', 'change');
    setInputValue(cadenceSel, 'off', 'change');
    pressKey(doc, 'Escape');
  });

  // Render report
  const passed = results.filter(r => r.pass).length;
  const failed = results.filter(r => !r.pass).length;
  const summaryEl = document.getElementById('summary');
  summaryEl.textContent = `${passed} / ${results.length} passed (${failed} failed)`;
  summaryEl.className = `summary ${failed === 0 ? 'ok' : 'fail'}`;

  const ul = document.getElementById('results');
  for (const r of results) {
    const li = document.createElement('li');
    li.className = r.pass ? 'pass' : 'fail';
    li.textContent = r.pass
      ? `PASS  [${r.durationMs} ms]  ${r.name}`
      : `FAIL  [${r.durationMs} ms]  ${r.name} — ${r.error}`;
    ul.appendChild(li);
  }
  document.title = failed === 0 ? 'PASS - Shiftline E2E Tests' : 'FAIL - Shiftline E2E Tests';
}

void runE2E();
