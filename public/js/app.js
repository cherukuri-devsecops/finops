import { detectColumns, detectDateOrder, rowsToTransactions } from '/shared/statement.js';
import { $, el, icon } from './ui.js';
import { api } from './api.js';
import { renderDashboard } from './dashboard.js';
import { PRESETS, selectMonths, describeMonths, monthLabel } from '/shared/period.js';

let state = { transactions: [], budgets: {}, rules: {}, categories: [], currency: 'USD' };
let period = { mode: 'latest', months: [] };
let selected = [];
let available = [];
const inPeriod = (t) => selected.includes(t.date.slice(0, 7));
const pick = (...chosen) => ({ mode: 'pick', months: chosen });

async function refresh() {
  state = await api('/state');
  render();
}

// Makes a change on the server, then redraws from what was actually saved.
async function change(path, options) {
  try {
    const result = await api(path, options);
    await refresh();
    return result;
  } catch (error) {
    toast(error.message);
    return null;
  }
}

const option = (value, label = value) => el('option', { value, textContent: label });
const money = (n) => new Intl.NumberFormat(state.currency === 'INR' ? 'en-IN' : 'en-US',
  { style: 'currency', currency: state.currency, maximumFractionDigits: 2 }).format(n);
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const inAccount = (t) => !$('accountFilter').value || t.account === $('accountFilter').value;
const months = () => [...new Set(state.transactions.map((t) => t.date.slice(0, 7)))].sort();

let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}

function renderPeriod() {
  $('periodLabel').textContent = describeMonths(selected, available);
  const single = selected.length === 1;
  const index = available.indexOf(selected[0]);
  $('prevMonth').disabled = !single || index <= 0;
  $('nextMonth').disabled = !single || index >= available.length - 1;
  const presets = Object.entries(PRESETS).map(([mode, text]) => {
    const button = el('button', { textContent: text, className: period.mode === mode ? 'chip active' : 'chip' });
    button.addEventListener('click', () => { period = { mode, months: [] }; $('periodMenu').open = false; render(); });
    return button;
  });
  const rows = [...available].reverse().map((m) => {
    const box = el('input', { type: 'checkbox', checked: selected.includes(m), ariaLabel: `Include ${monthLabel(m)}` });
    box.addEventListener('change', () => {
      const chosen = box.checked ? [...selected, m] : selected.filter((x) => x !== m);
      // At least one month stays selected.
      if (chosen.length) period = pick(...chosen);
      render();
    });
    const only = el('button', { className: 'only', textContent: 'Only', ariaLabel: `Show only ${monthLabel(m)}` });
    only.addEventListener('click', () => { period = pick(m); $('periodMenu').open = false; render(); });
    return el('div', { className: 'month-row' }, el('label', {}, box, monthLabel(m, 'long')), only);
  });
  $('periodPanel').replaceChildren(el('div', { className: 'chips' }, ...presets),
    el('p', { className: 'muted', textContent: 'Tick months to combine them, or choose Only to see one.' }), ...rows);
}

function renderFilters() {
  const accounts = [...new Set(state.transactions.map((t) => t.account))].sort();
  const chosen = $('accountFilter').value;
  $('accountFilter').replaceChildren(option('', 'All accounts'), ...accounts.map((a) => option(a)));
  $('accountFilter').value = accounts.includes(chosen) ? chosen : '';
  // Only offer months the chosen account has data for, so picking an account never shows an empty screen.
  available = [...new Set(state.transactions.filter(inAccount).map((t) => t.date.slice(0, 7)))].sort();
  selected = selectMonths(period, available);
  renderPeriod();
  $('accountList').replaceChildren(...accounts.map((a) => option(a)));
  const category = $('categoryFilter').value;
  $('categoryFilter').replaceChildren(option('', 'All categories'), ...state.categories.map((c) => option(c)));
  $('categoryFilter').value = category;
}

function openCategory(category) {
  $('categoryFilter').value = category;
  showTab('transactions');
  renderTransactions();
  window.scrollTo(0, 0);
}

function drawDashboard() {
  const empty = !state.transactions.length;
  document.body.classList.toggle('empty-state', empty);
  $('budgetNote').textContent = $('accountFilter').value
    ? 'Budgets are monthly totals across all accounts; spending shown is for the selected account only.'
    : 'Type a monthly budget on any card. Click a category to see its transactions.';
  renderDashboard({
    state, selected, money, inAccount, openCategory,
    selectMonth: (m) => { period = pick(m); render(); },
    saveBudget: (category, amount) => change(`/budgets/${encodeURIComponent(category)}`, { method: 'PUT', body: { amount } }),
  });
}

function visibleTransactions() {
  const query = $('search').value.toLowerCase(), category = $('categoryFilter').value;
  return state.transactions
    .filter((t) => inAccount(t) && inPeriod(t) && (!category || t.category === category) && t.desc.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date));
}

function renderTransactions() {
  const list = visibleTransactions();
  $('txnCount').textContent = `${list.length} transactions, net ${money(list.reduce((a, t) => a + t.amount, 0))}`;
  const head = el('tr', {}, ...['Date', 'Description', 'Account', 'Category', 'Amount'].map((h) => el('th', { textContent: h, className: h === 'Amount' ? 'num' : '' })));
  $('txnTable').replaceChildren(head, ...list.map((t) => {
    const select = el('select', { ariaLabel: 'Category' }, ...state.categories.map((c) => option(c)));
    select.value = t.category;
    select.addEventListener('change', () => recategorize(t, select.value));
    return el('tr', {},
      el('td', { className: 'date', textContent: t.date }), el('td', { className: 'desc', textContent: t.desc }),
      el('td', { textContent: t.account }), el('td', {}, el('div', { className: 'category-cell' }, el('span', { textContent: icon(t.category) }), select)),
      el('td', { className: t.amount > 0 ? 'num plus' : 'num', textContent: `${t.amount > 0 ? '+' : ''}${money(t.amount)}` }));
  }));
}

async function recategorize(txn, category) {
  const result = await change(`/transactions/${txn.id}`, { method: 'PATCH', body: { category } });
  if (result) toast(`Saved rule: "${result.key}" → ${category}${result.others ? `, applied to ${result.others} more` : ''}`);
}

function renderSettings() {
  $('currency').value = state.currency;
  const removable = (label, action) => {
    const button = el('button', { textContent: 'Remove' });
    button.addEventListener('click', action);
    return el('div', { className: 'row between' }, el('span', { textContent: label }), button);
  };
  const rules = Object.entries(state.rules).map(([key, cat]) => removable(`${key} → ${cat}`,
    () => change(`/rules/${encodeURIComponent(key)}`, { method: 'DELETE' })));
  $('rules').replaceChildren(...(rules.length ? rules : [el('p', { className: 'muted', textContent: 'None yet.' })]));
  const counts = {};
  for (const t of state.transactions) counts[t.account] = (counts[t.account] || 0) + 1;
  const accounts = Object.entries(counts).map(([name, n]) => removable(`${name} (${n} transactions)`, () => {
    if (confirm(`Delete all ${n} transactions from "${name}"?`)) change(`/accounts/${encodeURIComponent(name)}`, { method: 'DELETE' });
  }));
  $('accounts').replaceChildren(...(accounts.length ? accounts : [el('p', { className: 'muted', textContent: 'No statements imported yet.' })]));
}

function render() { renderFilters(); drawDashboard(); renderTransactions(); renderSettings(); }

function showTab(name) {
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((s) => (s.hidden = s.id !== `tab-${name}`));
  $('upload').hidden = $('filters').hidden = name === 'settings';
  $('pageTitle').textContent = name[0].toUpperCase() + name.slice(1);
}

// Preview of one file. Resolves with the transactions and account name to import, or null if cancelled.
function confirmImport(fileName, rows, suggestedName) {
  const detected = detectColumns(rows);
  const headerRow = detected.headerRow >= 0 ? detected.headerRow : 0;
  const header = rows[headerRow] || [];
  const dialog = $('importDialog');
  const map = { section: -1, date: -1, desc: -1, debit: -1, credit: -1, amount: -1, type: -1, balance: -1, ...detected.map };
  const dateValues = rows.slice(headerRow + 1).map((r) => r[map.date]);
  const order = el('select', {}, option('DMY', 'Day / Month / Year'), option('MDY', 'Month / Day / Year'));
  order.value = detectDateOrder(dateValues, state.currency === 'USD' ? 'MDY' : 'DMY');
  const invert = el('input', { type: 'checkbox' });
  const preview = el('div', { className: 'scroll' });
  const summary = el('p', { className: 'muted' });
  const ok = el('button', { className: 'primary', textContent: 'Import' });
  const cancel = el('button', { textContent: 'Skip this file' });
  let result = [];
  const name = el('input', { value: suggestedName, maxLength: 60 });
  const accountOf = (t) => [name.value.trim() || suggestedName, t.section].filter(Boolean).join(' ');

  const update = () => {
    const parsed = rowsToTransactions(rows, { headerRow, map, dateOrder: order.value, invert: invert.checked });
    result = parsed.transactions;
    const out = result.filter((t) => t.amount < 0), into = result.filter((t) => t.amount > 0);
    const sum = (l) => money(Math.abs(l.reduce((a, t) => a + t.amount, 0)));
    summary.textContent = `${result.length} transactions: ${out.length} debits (${sum(out)}), ${into.length} credits (${sum(into)}). ${parsed.skipped} other rows ignored. Check these totals against your statement.`;
    ok.disabled = !result.length;
    preview.replaceChildren(el('table', {},
      el('tr', {}, ...['Date', 'Description', 'Account', 'Amount'].map((h) => el('th', { textContent: h }))),
      ...result.map((t) => el('tr', {}, el('td', { className: 'date', textContent: t.date }),
        el('td', { className: 'desc', textContent: t.desc }), el('td', { textContent: accountOf(t) }),
        el('td', { className: 'num', textContent: money(t.amount) })))));
  };

  const labels = { date: 'Date', desc: 'Description', debit: 'Debit / withdrawal', credit: 'Credit / deposit', amount: 'Single amount', type: 'Dr/Cr type', balance: 'Balance' };
  const mapping = el('div', { className: 'mapping' }, ...Object.entries(labels).map(([field, label]) => {
    const select = el('select', {}, option('-1', '(none)'), ...header.map((h, i) => option(String(i), String(h) || `Column ${i + 1}`)));
    select.value = String(map[field]);
    select.addEventListener('change', () => { map[field] = Number(select.value); update(); });
    return el('label', {}, label, select);
  }), el('label', {}, 'Date format', order));
  order.addEventListener('change', update);
  name.addEventListener('input', update);
  invert.addEventListener('change', update);

  dialog.replaceChildren(el('h2', { textContent: `Import ${fileName}` }), el('label', {}, 'Account name ', name), mapping,
    el('label', {}, invert, ' Positive amounts are spending (typical for credit card exports)'),
    summary, preview, el('div', { className: 'row' }, ok, cancel));
  update();

  return new Promise((resolve) => {
    const close = (value) => { dialog.onclose = null; dialog.close(); resolve(value); };
    ok.addEventListener('click', () => close({ list: result, accountOf }));
    cancel.addEventListener('click', () => close(null));
    dialog.onclose = () => resolve(null);
    dialog.showModal();
  });
}

// Sends the file to the server, asking for a password when a PDF needs one.
async function parseFile(file) {
  let password = null;
  for (;;) {
    try {
      const headers = password === null ? {} : { 'X-Pdf-Password': encodeURIComponent(password) };
      return await api(`/parse?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, headers });
    } catch (error) {
      if (error.code !== 'PASSWORD') throw error;
      password = prompt(`${error.message} Password for ${file.name}:`);
      if (password === null) return null;
    }
  }
}

async function importFiles(files) {
  for (const file of files) {
    try {
      const parsed = await parseFile(file);
      // A typed name wins, then the bank named on the statement, then the file name.
      const suggested = $('accountName').value.trim() || parsed?.bank || file.name.replace(/\.[^.]+$/, '');
      const choice = parsed && await confirmImport(file.name, parsed.rows, suggested);
      if (!choice) continue;
      const { list, accountOf } = choice;
      // A statement covering several accounts is imported as one account per section.
      const groups = {};
      for (const t of list) (groups[accountOf(t)] ||= []).push(t);
      let added = 0;
      for (const [name, transactions] of Object.entries(groups)) added += (await api('/import', { method: 'POST', body: { account: name, transactions } })).added;
      period = pick(list.map((t) => t.date.slice(0, 7)).sort().pop());
      await refresh();
      toast(`Imported ${added} transactions into ${Object.keys(groups).join(', ')}${list.length > added ? `, skipped ${list.length - added} duplicates` : ''}.`);
    } catch (error) {
      console.error(error);
      alert(`Could not import ${file.name}: ${error.message}`);
    }
  }
}

function download(name, content, type) {
  const a = el('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('fileInput').addEventListener('change', async (e) => { await importFiles([...e.target.files]); e.target.value = ''; });
// Files can be dropped anywhere. Preventing the default also stops the browser opening them.
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  if (e.dataTransfer.files.length && !$('importDialog').open) importFiles([...e.dataTransfer.files]);
});

const stepMonth = (by) => {
  const next = available[available.indexOf(selected[0]) + by];
  if (next) { period = pick(next); render(); }
};
$('prevMonth').addEventListener('click', () => stepMonth(-1));
$('nextMonth').addEventListener('click', () => stepMonth(1));
document.addEventListener('click', (e) => {
  // composedPath still includes the menu when the clicked control has just been redrawn.
  if (!e.composedPath().includes($('periodMenu'))) $('periodMenu').open = false;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('periodMenu').open = false; });

$('accountFilter').addEventListener('change', render);
$('categoryFilter').addEventListener('change', renderTransactions);
$('search').addEventListener('input', renderTransactions);

$('suggestBudgets').addEventListener('click', async () => {
  if (!state.transactions.length) return toast('Upload a statement first.');
  const result = await change('/budgets/suggest', { method: 'POST' });
  if (result) toast(result.set ? `Set ${result.set} empty budgets from ${result.months.map(monthName).join(', ')}.` : 'No empty budgets to fill.');
});

$('exportCsv').addEventListener('click', () => {
  // The leading apostrophe stops spreadsheet apps running a description as a formula.
  const cell = (v) => `"${String(v).replace(/^([=+@\t\r]|-(?!\d))/, "'$1").replace(/"/g, '""')}"`;
  const lines = [['Date', 'Description', 'Account', 'Category', 'Amount'],
    ...visibleTransactions().map((t) => [t.date, t.desc, t.account, t.category, t.amount])];
  download(`transactions-${selected.length > 1 ? `${selected[0]}-to-${selected.at(-1)}` : selected[0] || 'all'}.csv`, lines.map((l) => l.map(cell).join(',')).join('\n'), 'text/csv');
});

$('currency').addEventListener('change', (e) => change('/settings', { method: 'PUT', body: { currency: e.target.value } }));
$('addCategory').addEventListener('click', async () => {
  const name = $('newCategory').value.trim();
  if (!(await change('/categories', { method: 'POST', body: { name } }))) return;
  $('newCategory').value = '';
  toast(`Added "${name}".`);
});
$('recheck').addEventListener('click', async () => {
  const result = await change('/recategorize', { method: 'POST' });
  if (result) toast(result.moved ? `Moved ${result.moved} transactions out of "Other".` : 'Nothing new to categorize.');
});
$('backup').addEventListener('click', () => download('finops-backup.json', JSON.stringify(state), 'application/json'));
$('restore').addEventListener('change', async (e) => {
  try {
    const data = JSON.parse(await e.target.files[0].text());
    if (confirm('Replace current data with this backup?') && await change('/restore', { method: 'POST', body: data })) toast('Backup restored.');
  } catch (error) { alert(`Could not restore: ${error.message}`); }
  finally { e.target.value = ''; }
});
$('clearAll').addEventListener('click', () => {
  if (confirm('Delete all transactions, budgets and rules?')) change('/data', { method: 'DELETE' });
});

// Appearance: follow the system, or force light or dark. Remembered in this browser.
const THEMES = { auto: '🌓 Auto theme', light: '☀️ Light theme', dark: '🌙 Dark theme' };
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('themeToggle').textContent = THEMES[theme];
}
const savedTheme = localStorage.getItem('finops-theme');
applyTheme(savedTheme in THEMES ? savedTheme : 'auto');
$('themeToggle').addEventListener('click', () => {
  const names = Object.keys(THEMES);
  const next = names[(names.indexOf(document.documentElement.dataset.theme) + 1) % names.length];
  localStorage.setItem('finops-theme', next);
  applyTheme(next);
});

// Offers to move data saved in the browser by the earlier version into the database.
async function migrate() {
  const old = localStorage.getItem('finops-v1');
  if (!old || state.transactions.length) return;
  const data = JSON.parse(old);
  if (data.transactions?.length && confirm(`Move ${data.transactions.length} transactions saved in this browser into the database?`)
    && await change('/restore', { method: 'POST', body: data })) localStorage.removeItem('finops-v1');
}

refresh().then(migrate).catch((error) => toast(`Could not load your data: ${error.message}`));
