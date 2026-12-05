import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { openStore } from '../server/store.js';
import { selectMonths, describeMonths } from '../shared/period.js';
import { categorize } from '../shared/categories.js';
import { createApp } from '../server/app.js';
import { readStatement } from '../server/readers.js';
import { detectColumns, rowsToTransactions, parseDelimited, parseDate, parseAmount, linesToRows, shareStatementRows, bankName } from '../shared/statement.js';

let server, base, store;
before(async () => {
  store = openStore(':memory:');
  server = createApp(store).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); store.close(); });

const send = (path, method, body, headers = {}) => fetch(`${base}/api${path}`, {
  method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body),
});
const parse = (rows) => rowsToTransactions(rows, { ...detectColumns(rows), dateOrder: 'DMY' }).transactions;

test('parses dates and amounts', () => {
  assert.equal(parseDate('05-Nov-26'), '2026-11-05');
  assert.equal(parseDate('11/05/2026', 'MDY'), '2026-11-05');
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseAmount('1,20,000.50 Dr'), -120000.5);
  assert.equal(parseAmount('(45.00)'), -45);
});

test('reads CSV with a Dr/Cr column', () => {
  const list = parse(parseDelimited('Date,Description,Amount,Dr/Cr\n13/11/2026,"A, B","1,200.50",DR\n14/11/2026,X,50.00,CR'));
  assert.deepEqual(list.map((t) => t.amount), [-1200.5, 50]);
});

test('reads Excel files', async () => {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Txn Date', 'Description', 'Debit', 'Credit'], ['05 Nov 2026', 'ZOMATO', 250, '']]), 'S');
  for (const bookType of ['xlsx', 'xls']) {
    const list = parse((await readStatement(`a.${bookType}`, XLSX.write(book, { type: 'buffer', bookType }))).rows);
    assert.equal(list[0].amount, -250);
  }
});

test('imports once, categorizes, learns corrections and budgets', async () => {
  const transactions = [
    { date: '2026-10-02', desc: 'UPI-RAVI KUMAR-ravi@ok', amount: -2500 },
    { date: '2026-11-02', desc: 'UPI-RAVI KUMAR-ravi@ok', amount: -2600 },
    { date: '2026-11-03', desc: 'UPI-SWIGGY-swiggy@ok', amount: -400 },
  ];
  const upload = async () => (await send('/import', 'POST', { account: 'Bank', transactions })).json();
  assert.equal((await upload()).added, 3);
  assert.equal((await upload()).added, 0);

  let state = await (await send('/state', 'GET')).json();
  assert.equal(state.transactions.find((t) => t.desc.includes('SWIGGY')).category, 'Food & Dining');
  const result = await (await send(`/transactions/${state.transactions[0].id}`, 'PATCH', { category: 'Education' })).json();
  assert.deepEqual(result, { key: 'RAVI KUMAR', others: 1 });

  assert.equal((await (await send('/budgets/suggest', 'POST')).json()).set, 1);
  await send(`/budgets/${encodeURIComponent('Food & Dining')}`, 'PUT', { amount: 500 });
  state = await (await send('/state', 'GET')).json();
  assert.deepEqual(state.budgets, { Education: 2500, 'Food & Dining': 500 });

  const backup = state;
  await send('/data', 'DELETE');
  assert.equal((await send('/restore', 'POST', backup)).status, 200);
  assert.deepEqual(await (await send('/state', 'GET')).json(), backup);
});

test('rejects bad input and requests from other sites', async () => {
  assert.equal((await send('/import', 'POST', { account: 'x', transactions: [{ date: 'no' }] })).status, 400);
  assert.equal((await send('/restore', 'POST', { transactions: 'no' })).status, 400);
  assert.equal((await send('/data', 'DELETE', null, { Origin: 'https://example.com' })).status, 403);
});

test('explains unsupported files', async () => {
  const response = await fetch(`${base}/api/parse?name=a.doc`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: 'x' });
  assert.equal(response.status, 422);
});

test('shows dollars by default and loads the US sample', async () => {
  await send('/data', 'DELETE');
  assert.equal((await (await send('/sample', 'POST')).json()).added, 45);
  const state = await (await send('/state', 'GET')).json();
  assert.equal(state.currency, 'USD');
  assert.deepEqual([...new Set(state.transactions.map((t) => t.date.slice(0, 7)))], ['2026-09', '2026-10', '2026-11']);
  const of = (name) => state.transactions.find((t) => t.desc.includes(name)).category;
  assert.deepEqual(['PAYROLL', 'RENT', 'WHOLE FOODS', 'DOORDASH', 'VANGUARD', 'SHELL', 'COMCAST', 'AMAZON', 'UBER', 'LOAN', 'ATM', 'CVS', 'CHECK'].map(of),
    ['Income', 'Rent & Mortgage', 'Groceries', 'Food & Dining', 'Investments', 'Fuel', 'Bills & Utilities', 'Shopping', 'Transport', 'Loans', 'Cash Withdrawal', 'Health', 'Other']);
});

test('reads a newest-first US PDF layout', () => {
  const line = (date, desc, amount, balance) => {
    const items = [date, desc, amount, balance].map((text, i) => ({ text, x: i * 100, right: i * 100 + 50 }));
    return { page: 1, y: 0, items, text: items.map((i) => i.text).join(' ') };
  };
  const rows = linesToRows([
    line('11/18/2026', 'ATM WITHDRAWAL', '$100.00', '$7,365.50'),
    line('11/15/2026', 'MOBILE CHECK', '$500.00', '$7,465.50'),
    line('11/03/2026', 'DOORDASH ORDER', '$34.50', '$6,965.50'),
    line('11/01/2026', 'ACME PAYROLL', '$6,500.00', '$7,000.00'),
  ]);
  assert.deepEqual(rows.map((r) => r[2]), ['-100.00', '500.00', '-34.50', '6500.00']);
});

test('reads a multi-account credit union statement without double counting', () => {
  const lines = [
    '1234567 04-01-26 to 04-30-26', 'PRIMARY SAVINGS ACCT# 1', 'PREVIOUS BALANCE 100.00',
    'APR30 DIVIDEND 1.00 101.00', 'APR30 NEW BALANCE 101.00',
    'FREE CHECKING ACCT# 2', 'PREVIOUS BALANCE 5,000.00',
    'APR01 PAYMENT SHR TRANSFER FROM/TO 142 -800.00 4,200.00', 'Monthly car payment ~ 0a1b2c3d-1111-2222',
    'FREE CHECKING Continued ACCT# 2', 'APR06 EFT ACH -100.00 4,100.00', 'MORTGAGE CASH Apr 26',
    'APR30 NEW BALANCE 4,100.00', 'APR01 -800.00 APR06 -100.00',
    'NEW VEHICLE LOAN# 142 PREVIOUS BALANCE: 8,000.00', 'APR01 LOAN PAYMENT TRANSFER 800.00 -764.00 7,236.00',
  ].map((text, i) => ({ text, page: 1, y: 700 - i * 10 }));
  assert.deepEqual(shareStatementRows(lines), [
    ['2026-04-30', 'DIVIDEND', '1.00', '101.00', 'Primary Savings'],
    ['2026-04-01', 'Transfer: Monthly car payment', '-800.00', '4200.00', 'Free Checking'],
    ['2026-04-06', 'MORTGAGE CASH Apr 26', '-100.00', '4100.00', 'Free Checking'],
  ]);
});

test('names the bank from the statement heading, not from transactions', () => {
  const name = (...text) => bankName(text.map((t) => ({ text: t })));
  assert.equal(name('Call: 800 Email: dcu@dcu.org', 'PREVIOUS BALANCE 1.00', 'APR03 CHASE.COM PAYMENT'), 'DCU');
  assert.equal(name('Some statement', 'DATE DESCRIPTION', '04/03/2026 WELLS FARGO CARD 1.00'), '');
});

test('combines months or shows one', () => {
  const months = ['2026-01', '2026-02', '2026-03', '2026-04'];
  assert.deepEqual(selectMonths({ mode: 'latest' }, months), ['2026-04']);
  assert.deepEqual(selectMonths({ mode: 'last3' }, months), months.slice(1));
  assert.deepEqual(selectMonths({ mode: 'last6' }, months), months);
  assert.deepEqual(selectMonths({ mode: 'pick', months: ['2026-03', '2026-01'] }, months), ['2026-01', '2026-03']);
  assert.deepEqual(selectMonths({ mode: 'pick', months: ['2025-12'] }, months), ['2026-04']);
  assert.equal(describeMonths(months.slice(1), months), 'Feb 2026 – Apr 2026');
  assert.equal(describeMonths(['2026-01', '2026-03'], months), '2 chosen months');
});

test('dates rows that fall just outside the statement period', () => {
  const read = (period, date) => shareStatementRows([period, 'FREE CHECKING ACCT# 2', 'PREVIOUS BALANCE 10.00', `${date} X -1.00 9.00`]
    .map((text, i) => ({ text, page: 1, y: 700 - i * 10 })))[0][0];
  assert.equal(read('06-01-26 to 06-30-26', 'JUL01'), '2026-07-01');
  assert.equal(read('12-15-25 to 01-14-26', 'DEC20'), '2025-12-20');
  assert.equal(read('12-01-25 to 12-31-25', 'JAN01'), '2026-01-01');
});

test('recognizes common bank descriptions and re-checks only untouched "Other" rows', async () => {
  const of = (desc) => categorize(desc, -10, {});
  assert.deepEqual(['CITI CARD ONLINEPAYMENT 260703', 'BANK OF AMERICA PAYMENT', 'WELLS FARGO CARDCCPYMT', 'APPLECARD GSBANKPAYMENT',
    'COUNTY TAXES TAX PAYMNT', 'FID BKG SVC LLC MONEYLINE', 'PAYPAL PURCHASE 260708', 'JPMorgan Chase ACCTVERIFY260714 Auth', 'WITHDRAWAL PERSON PAY X'].map(of),
    ['Credit Card Payments', 'Credit Card Payments', 'Credit Card Payments', 'Credit Card Payments', 'Taxes', 'Investments', 'Shopping', 'Transfers', 'Other']);
  await send('/data', 'DELETE');
  const row = (desc) => ({ id: desc, date: '2026-07-01', desc, amount: -5, account: 'A', category: 'Other', manual: desc.endsWith('kept') });
  await send('/restore', 'POST', { transactions: [row('CITI CARD ONLINE a'), row('CITI CARD ONLINE kept')] });
  assert.equal((await (await send('/recategorize', 'POST')).json()).moved, 1);
});
