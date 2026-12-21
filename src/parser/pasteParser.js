const RE_TIME = /^\d{1,2}:\d{2}(:\d{2})?(\s*(AM|PM))?$/i;
const RE_DATE = /^(?:\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{2,4})$/;
const RE_DATE_OR_TIME_CELL = /^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?|(?:\d{1,2}[.\/-]\d{1,2}[.\/-]\d{2,4}|\d{4}[.\/-]\d{1,2}[.\/-]\d{1,2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?)$/i;
const RE_ALLOWED_NUM_CHARS = /^[A-Za-z0-9._\-\/]+$/;
const RE_LEADING_SEPARATORS = /^[\s\-–—:|·•]+/;

export function normalizeNumberKey(num) {
  if (!num) return '';
  return String(num).trim().replace(/^#/, '').toUpperCase();
}

const TRAILING_TOKEN_PUNCT = ']):,;-|';

export function extractTokenNumber(rawToken) {
  if (!rawToken) return null;
  let cleaned = rawToken.replace(/^[#[(]+/, '');
  let end = cleaned.length;
  while (end > 0 && TRAILING_TOKEN_PUNCT.includes(cleaned[end - 1])) {
    end -= 1;
  }
  cleaned = cleaned.slice(0, end);

  if (cleaned.length < 3) return null;
  if (!/\d/.test(cleaned)) return null;
  if (!RE_ALLOWED_NUM_CHARS.test(cleaned)) return null;
  if (RE_TIME.test(cleaned) || RE_DATE.test(cleaned)) return null;
  return cleaned;
}

export function isDateOrTimeCell(cell) {
  return RE_DATE_OR_TIME_CELL.test(cell.trim());
}

export function parseLine(rawLine, customPatterns = [], tabHeaderColumns = null) {
  const cleaned = String(rawLine).replace(/\u00A0/g, ' ').trim();
  if (!cleaned) return null;

  // Rule 1: Custom regex patterns (optional, from Settings)
  for (let i = 0; i < customPatterns.length; i++) {
    const patternStr = customPatterns[i];
    if (!patternStr) continue;
    try {
      const re = new RegExp(patternStr);
      const m = re.exec(cleaned);
      if (m && m.groups && m.groups.number) {
        const num = m.groups.number.trim().replace(/^#/, '');
        if (num) {
          let header;
          if (typeof m.groups.header === 'string') {
            header = m.groups.header.trim();
          } else {
            const idx = cleaned.indexOf(m.groups.number);
            const remainder = idx >= 0
              ? (cleaned.slice(0, idx) + ' ' + cleaned.slice(idx + m.groups.number.length))
              : cleaned;
            header = remainder.trim().replace(RE_LEADING_SEPARATORS, '').trim();
          }
          return {
            number: num,
            numberKey: normalizeNumberKey(num),
            header,
            rawLine: cleaned,
            rule: `Custom pattern #${i + 1}`
          };
        }
      }
    } catch (_) {
      // Invalid custom regex is skipped safely
    }
  }

  // Rule 2: Tab-separated line (copied from a grid/table)
  if (cleaned.includes('\t')) {
    const cells = cleaned.split('\t').map(c => c.trim()).filter(Boolean);
    let numIdx = -1;
    let foundNum = null;
    for (let i = 0; i < cells.length; i++) {
      const candidate = extractTokenNumber(cells[i]);
      if (candidate) {
        numIdx = i;
        foundNum = candidate;
        break;
      }
    }
    if (foundNum) {
      let header = '';
      let headerIdx = -1;
      const override = tabHeaderColumns && typeof tabHeaderColumns[String(cells.length)] === 'number'
        ? tabHeaderColumns[String(cells.length)]
        : null;

      if (override !== null && override >= 0 && override < cells.length && override !== numIdx) {
        header = cells[override];
        headerIdx = override;
      } else {
        for (let j = numIdx + 1; j < cells.length; j++) {
          const cell = cells[j];
          if (!extractTokenNumber(cell) && !isDateOrTimeCell(cell)) {
            header = cell;
            headerIdx = j;
            break;
          }
        }
      }
      return {
        number: foundNum,
        numberKey: normalizeNumberKey(foundNum),
        header,
        rawLine: cleaned,
        rule: 'Tab-separated',
        tabInfo: {
          cells,
          colCount: cells.length,
          numIdx,
          headerIdx
        }
      };
    }
  }

  // Rule 3: Plain line — inspect first 3 whitespace-separated tokens
  const tokens = [];
  const tokenRe = /\S+/g;
  let match;
  while ((match = tokenRe.exec(cleaned)) !== null && tokens.length < 3) {
    tokens.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }

  for (let i = 0; i < tokens.length; i++) {
    const candidate = extractTokenNumber(tokens[i].text);
    if (candidate) {
      const after = cleaned.slice(tokens[i].end);
      const header = after.replace(RE_LEADING_SEPARATORS, '').trim();
      return {
        number: candidate,
        numberKey: normalizeNumberKey(candidate),
        header,
        rawLine: cleaned,
        rule: 'Plain line'
      };
    }
  }

  return {
    number: null,
    numberKey: null,
    header: cleaned,
    rawLine: cleaned,
    rule: 'Skipped'
  };
}

export function parseBulkText(text, existingTickets, customPatterns = [], tabHeaderColumns = null) {
  const lines = String(text || '').split(/\r\n|\n|\r/);
  const existingByKey = new Map();
  for (const t of existingTickets) {
    existingByKey.set(t.numberKey, t);
  }
  const seenInPaste = new Set();
  const items = [];

  for (const raw of lines) {
    const parsed = parseLine(raw, customPatterns, tabHeaderColumns);
    if (!parsed) continue;

    if (!parsed.number) {
      items.push({
        ...parsed,
        result: 'skipped',
        selected: false,
        existingTicketId: null,
        customerId: null,
        customerOverridden: false
      });
      continue;
    }

    if (seenInPaste.has(parsed.numberKey)) {
      items.push({
        ...parsed,
        result: 'dup',
        selected: false,
        existingTicketId: null,
        customerId: null,
        customerOverridden: false
      });
      continue;
    }
    seenInPaste.add(parsed.numberKey);

    const existing = existingByKey.get(parsed.numberKey);
    if (!existing) {
      items.push({
        ...parsed,
        result: 'new',
        selected: true,
        existingTicketId: null,
        customerId: null,
        customerOverridden: false
      });
    } else if (existing.completedAt) {
      items.push({
        ...parsed,
        result: 'reopen',
        selected: true,
        existingTicketId: existing.id,
        customerId: existing.customerId,
        customerOverridden: false
      });
    } else if (parsed.header && parsed.header !== existing.header) {
      items.push({
        ...parsed,
        result: 'update',
        selected: true,
        existingTicketId: existing.id,
        customerId: existing.customerId,
        customerOverridden: false
      });
    } else {
      items.push({
        ...parsed,
        result: 'exists',
        selected: false,
        existingTicketId: existing.id,
        customerId: existing.customerId,
        customerOverridden: false
      });
    }
  }
  return items;
}

/**
 * Inspects parsed bulk items for tab-separated rows with 3+ columns so the Paste Preview
 * can offer a Header column selector (PASTE-PARSING.md Option B).
 */
export function detectTabColumnOptions(items) {
  const firstTab = (items || []).find(i => i.tabInfo && i.tabInfo.colCount >= 3);
  if (!firstTab) return null;

  const { cells, colCount, numIdx, headerIdx } = firstTab.tabInfo;
  const columns = cells.map((sample, idx) => ({
    idx,
    sample,
    isNumber: idx === numIdx
  }));
  return {
    colCount,
    numIdx,
    currentHeaderIdx: headerIdx,
    columns
  };
}
