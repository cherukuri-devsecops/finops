const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const DATE_SRC = `(\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[\\/.-]\\d{1,2}[\\/.-](?:\\d{4}|\\d{2})|\\d{1,2}[ \\/.-]?${MONTH}[ \\/.,'-]*(?:\\d{4}|\\d{2})|${MONTH} \\d{1,2},? \\d{4})`;
const LEADING_DATE = new RegExp(`^(?:\\d{1,4}[.)]?\\s+)?${DATE_SRC}(?!\\d)`, 'i');
const MONEY = /^[(+-]?(?:₹|rs\.?|inr|\$|€|£)?-?(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}\)?-?(?:\s?\(?(?:cr|dr)\.?\)?)?$/i;

export function parseDate(value, order = 'DMY') {
  const s = String(value ?? '').trim().toLowerCase();
  let m, y, mo, d;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) [, y, mo, d] = m;
  else if ((m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})(?!\d)/))) {
    [d, mo] = order === 'MDY' ? [m[2], m[1]] : [m[1], m[2]];
    y = m[3];
  } else if ((m = s.match(new RegExp(`^(\\d{1,2})[ \\/.-]?(${MONTH})[ \\/.,'-]*(\\d{4}|\\d{2})(?!\\d)`)))) {
    d = m[1]; mo = MONTHS[m[2].slice(0, 3)]; y = m[3];
  } else if ((m = s.match(new RegExp(`^(${MONTH}) (\\d{1,2}),? (\\d{4})`)))) {
    mo = MONTHS[m[1].slice(0, 3)]; d = m[2]; y = m[3];
  } else return null;
  y = Number(y); mo = Number(mo); d = Number(d);
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1990 || y > 2100 || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

// Returns a signed number, or null when the cell holds no amount.
export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let s = String(value ?? '').trim().toLowerCase();
  if (!s) return null;
  const isDr = /\bdr\b|\ddr\.?\)?$/.test(s);
  const isCr = /\bcr\b|\dcr\.?\)?$/.test(s);
  const negative = /^\(.*\)$/.test(s) || /^[^\d]*-/.test(s) || /\d-$/.test(s);
  s = s.replace(/\b(rs\.?|inr|usd|dr|cr)\b\.?/g, '').replace(/(dr|cr)\.?\)?$/, '').replace(/[₹$€£,\s()+-]/g, '');
  if (!/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  if (isDr) return -n;
  if (isCr) return n;
  return negative ? -n : n;
}

export function detectDateOrder(values, fallback) {
  for (const v of values) {
    const m = String(v).trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-]\d{2,4}/);
    if (!m) continue;
    if (Number(m[1]) > 12) return 'DMY';
    if (Number(m[2]) > 12) return 'MDY';
  }
  return fallback;
}

export function parseDelimited(text) {
  const head = text.split(/\r?\n/).slice(0, 30).join('\n');
  const delimiter = [',', '\t', ';', '|'].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (c === delimiter) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}

const HEADERS = {
  date: [/^(txn|tran|transaction|posting|posted)?\.? ?date/, /date/],
  desc: [/narration|description|particulars|remarks|details|payee|merchant|memo/, /transaction$/],
  debit: [/debit|withdrawal|paid out|money out|^dr\.?( amount)?$/],
  credit: [/(?<!\/ ?)credit(?! card)|deposit|paid in|money in|^cr\.?( amount)?$/],
  amount: [/amount|^amt/],
  type: [/^(dr ?\/ ?cr|cr ?\/ ?dr|type|(txn|transaction) type|debit ?\/ ?credit)/],
  balance: [/balance/],
  section: [/^statement section$/],
};

export function detectColumns(rows) {
  let best = { headerRow: -1, map: {}, score: 0 };
  rows.slice(0, 80).forEach((row, index) => {
    const cells = row.map((c) => String(c ?? '').toLowerCase().replace(/\s+/g, ' ').trim());
    const map = {}, used = new Set();
    for (const field of ['section', 'type', 'balance', 'date', 'desc', 'debit', 'credit', 'amount']) {
      for (const re of HEADERS[field]) {
        const i = cells.findIndex((c, j) => !used.has(j) && c.length < 40 && re.test(c));
        if (i >= 0) { map[field] = i; used.add(i); break; }
      }
    }
    const score = Object.keys(map).length;
    const usable = 'date' in map && ('amount' in map || 'debit' in map || 'credit' in map);
    if (usable && score > best.score) best = { headerRow: index, map, score };
  });
  return best;
}

export function rowsToTransactions(rows, { headerRow, map, dateOrder, invert }) {
  const out = [];
  let skipped = 0;
  for (const row of rows.slice(headerRow + 1)) {
    const date = parseDate(row[map.date], dateOrder);
    let amount = null;
    const debit = map.debit >= 0 ? parseAmount(row[map.debit]) : null;
    const credit = map.credit >= 0 ? parseAmount(row[map.credit]) : null;
    if (debit) amount = -Math.abs(debit);
    else if (credit) amount = Math.abs(credit);
    else if (map.amount >= 0) {
      amount = parseAmount(row[map.amount]);
      const type = map.type >= 0 ? String(row[map.type]).trim().toLowerCase() : '';
      if (amount !== null && /^(d|dr|debit|withdrawal)\b/.test(type)) amount = -Math.abs(amount);
      else if (amount !== null && /^(c|cr|credit|deposit)\b/.test(type)) amount = Math.abs(amount);
      else if (amount !== null && invert) amount = -amount;
    }
    if (!date || !amount) { skipped++; continue; }
    const desc = String(row[map.desc] ?? '').replace(/\s+/g, ' ').trim() || '(no description)';
    const balance = map.balance >= 0 ? parseAmount(row[map.balance]) : null;
    const section = map.section >= 0 ? String(row[map.section] ?? '').trim() : '';
    out.push({ date, desc, amount: Math.round(amount * 100) / 100, balance, ...(section && { section }) });
  }
  return { transactions: out, skipped };
}

const SHORT_DATE = /^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})\b/;
const PERIOD = /\b(\d{2})-\d{2}-(\d{2})\s+to\s+(\d{2})-\d{2}-(\d{2})\b/i;

const titleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

function cleanDescription(desc) {
  return desc.replace(/\s+/g, ' ')
    .replace(/^(EFT ACH|DEBIT CARD DEBIT \d+)\s*/i, '')
    .replace(/^(PAYMENT SHR )?TRANSFER( \d+)? FROM\/TO \d+\s*/i, 'Transfer: ')
    .replace(/\s*~\s*[0-9a-f]{8}-[0-9a-f-]+/i, '')
    .trim();
}

// Credit union statements (such as DCU) that date rows "APR01" and list each share account
// between "PREVIOUS BALANCE" and "NEW BALANCE". Loan activity and the recap tables fall
// outside those markers, so nothing is counted twice. Returns null for other layouts.
export function shareStatementRows(lines) {
  const period = lines.map((l) => l.text.match(PERIOD)).find(Boolean);
  if (!period || !lines.some((l) => /^PREVIOUS BALANCE\s+-?[\d,]*\.\d{2}$/i.test(l.text))) return null;
  const [endMonth, endYear] = [Number(period[3]), 2000 + Number(period[4])];
  const rows = [];
  let section = '', balance = null, current = null;
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim();
    const header = text.match(/^(.+?)(?: Continued)? ACCT# ?\d+$/i);
    if (header) { section = titleCase(header[1]); current = null; continue; }
    const opening = text.match(/^PREVIOUS BALANCE (-?[\d,]*\.\d{2})$/i);
    if (opening) { balance = parseAmount(opening[1]); current = null; continue; }
    if (balance === null) continue;
    const closing = text.match(/\bNEW BALANCE (-?[\d,]*\.\d{2})$/i);
    if (closing) {
      if (Math.abs(parseAmount(closing[1]) - balance) > 0.005) throw new Error(`The ${section} transactions do not add up to its new balance.`);
      balance = current = null;
      continue;
    }
    const date = text.match(SHORT_DATE);
    const follows = current && current.page === line.page && current.y - line.y < 16;
    if (!date && (!follows || /^\*/.test(text))) { current = null; continue; }
    const words = (date ? text.slice(date[0].length).trim() : text).split(' ');
    const values = [];
    while (words.length && MONEY.test(words[words.length - 1])) values.unshift(parseAmount(words.pop()));
    if (date) {
      const month = String(MONTHS[date[1].toLowerCase()]).padStart(2, '0');
      // A row can fall just outside the period (JUL01 on a June statement), so only a gap of
      // more than half a year means it belongs to the neighbouring year.
      const gap = Number(month) - endMonth;
      const year = gap > 6 ? endYear - 1 : gap < -6 ? endYear + 1 : endYear;
      current = { row: [`${year}-${month}-${date[2]}`, words.join(' '), null, null, section], label: date[0] };
    } else current.row[1] += ` ${words.join(' ')}`;
    current.page = line.page;
    current.y = line.y;
    // The amount and balance are usually on the dated line, but may sit on a line below it.
    if (current.row[2] === null && values.length >= 2) {
      const [amount, after] = values.slice(-2);
      if (Math.abs(balance + amount - after) > 0.005) throw new Error(`A ${section} row does not match the running balance (${current.label}).`);
      balance = after;
      current.row.splice(2, 2, amount.toFixed(2), after.toFixed(2));
      rows.push(current.row);
    }
  }
  for (const row of rows) row[1] = cleanDescription(row[1]);
  return rows;
}

const BANKS = [
  ['DCU', /digital federal credit union|dcu\.org/i], ['Chase', /jpmorgan chase|chase\.com/i],
  ['Bank of America', /bank of america|bankofamerica\.com/i], ['Wells Fargo', /wells fargo|wellsfargo\.com/i],
  ['Capital One', /capital one|capitalone\.com/i], ['Citi', /citibank|citi\.com/i], ['Discover', /discover bank|discover\.com/i],
  ['American Express', /american express|americanexpress\.com/i], ['PNC', /pnc bank|pnc\.com/i], ['Truist', /truist/i],
  ['U.S. Bank', /u\.s\. bank|usbank\.com/i], ['TD Bank', /td bank|tdbank\.com/i], ['Navy Federal', /navy federal|navyfederal\.org/i],
];

// The issuing bank, read from the statement heading only: transaction lines name other banks.
export function bankName(lines) {
  const first = lines.findIndex((l) => /^(PREVIOUS BALANCE|DATE\b)/i.test(l.text) || SHORT_DATE.test(l.text) || LEADING_DATE.test(l.text));
  const heading = lines.slice(0, first < 0 ? 30 : first).map((l) => l.text.replace(/\s+/g, ' ')).join('\n');
  return BANKS.find(([, re]) => re.test(heading))?.[0] ?? '';
}

export function linesToRows(lines) {
  const records = [];
  let columns = null, current = null;
  for (const line of lines) {
    const find = (re) => line.items.find((i) => re.test(i.text));
    const debitHead = find(/^(withdrawals?|debits?)\b/i), creditHead = find(/^(deposits?|credits?)\b/i);
    if (debitHead && creditHead) { columns = { debit: debitHead.right, credit: creditHead.right }; current = null; continue; }

    const dateMatch = line.text.match(LEADING_DATE);
    // Join "1,234.00" and "Cr" when the PDF stores them separately.
    const items = [];
    for (const item of line.items) {
      const last = items[items.length - 1];
      if (last && /^\(?(cr|dr)\.?\)?$/i.test(item.text) && MONEY.test(last.text)) {
        items[items.length - 1] = { ...last, text: `${last.text} ${item.text}` };
      } else items.push(item);
    }
    const money = [];
    const words = [];
    for (const item of items) {
      const parts = item.text.split(/\s+(?!\(?(?:cr|dr)\b)/i);
      if (parts.every((t) => MONEY.test(t))) parts.forEach((text) => money.push({ text, right: item.right }));
      else words.push(item.text);
    }

    if (dateMatch && money.length) {
      let desc = words.join(' ').replace(dateMatch[0], '').trim();
      // Drop a second (value) date column.
      desc = desc.replace(new RegExp(`(^|\\s)${DATE_SRC}(?=\\s|$)`, 'gi'), ' ').replace(/\s+/g, ' ').trim();
      current = { date: dateMatch[1], desc, money, page: line.page, y: line.y, extra: 0 };
      records.push(current);
    } else if (current && !dateMatch && !money.length && current.page === line.page && current.y - line.y < 16 && current.extra < 3) {
      if (!/page \d|statement|total|balance|^\*/i.test(line.text)) current.desc += ` ${line.text}`;
      current.y = line.y;
      current.extra++;
    } else current = null;
    if (current) current.columns = columns;
  }

  const hasBalance = records.filter((r) => r.money.length >= 2).length > records.length * 0.6;
  for (const r of records) {
    r.balance = hasBalance && r.money.length >= 2 ? parseAmount(r.money[r.money.length - 1].text) : null;
    const candidates = r.balance === null ? r.money : r.money.slice(0, -1);
    const chosen = [...candidates].reverse().find((m) => parseAmount(m.text) !== 0) || candidates[candidates.length - 1];
    r.value = parseAmount(chosen.text);
    r.chosen = chosen;
  }

  const order = detectDateOrder(records.map((r) => r.date), 'MDY');
  return records.map((r, i) => {
    const amount = Math.abs(r.value);
    const matches = (other, sign) => other && other.balance !== null && r.balance !== null &&
      Math.abs(r.balance - other.balance - sign * amount) < 0.011;
    let sign = 0;
    if (/cr\.?\)?$/i.test(r.chosen.text)) sign = 1;
    else if (/dr\.?\)?$/i.test(r.chosen.text) || r.value < 0) sign = -1;
    // Running balance: statements list either oldest first or newest first.
    if (!sign) {
      const newestFirst = records.length > 1 && parseDate(records[0].date, order) > parseDate(records[records.length - 1].date, order);
      const previous = records[newestFirst ? i + 1 : i - 1];
      sign = matches(previous, 1) ? 1 : matches(previous, -1) ? -1 : 0;
    }
    if (!sign && r.columns) {
      sign = Math.abs(r.chosen.right - r.columns.credit) < Math.abs(r.chosen.right - r.columns.debit) ? 1 : -1;
    }
    if (!sign) sign = /salary|payroll|direct dep|deposit|interest|refund|cashback|reversal|received|\bcr\b/i.test(r.desc) ? 1 : -1;
    return [r.date, r.desc, (sign * amount).toFixed(2), r.balance === null ? '' : r.balance.toFixed(2)];
  });
}
