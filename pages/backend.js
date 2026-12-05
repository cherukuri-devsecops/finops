// The browser-only stand-in for the server: same requests and answers, data kept in browser storage.
import { categorize, merchantKey, DEFAULT_CATEGORIES } from '../shared/categories.js';
import { CURRENCIES, check, isText, isTransaction, checkBackup, suggestBudgets } from '../shared/rules.js';

export const KEY = 'finops-pages-v1';
const empty = () => ({ transactions: [], budgets: {}, rules: {}, categories: [...DEFAULT_CATEGORIES], currency: 'USD' });

export function createBackend({ storage, readStatement, newId = () => crypto.randomUUID() }) {
  const load = () => {
    const saved = storage.getItem(KEY);
    if (!saved) return empty();
    const data = { ...empty(), ...JSON.parse(saved) };
    data.categories = [...new Set([...DEFAULT_CATEGORIES, ...data.categories])];
    return data;
  };
  const save = (data) => {
    try { storage.setItem(KEY, JSON.stringify(data)); }
    catch { throw new Error('Browser storage is full or blocked. Download a backup, then remove old accounts.'); }
  };
  const known = (data, category) => check(data.categories.includes(category), 'Unknown category');

  const routes = {
    'GET state': (data) => data,

    'POST import'(data, { account, transactions }) {
      check(isText(account, 100), 'Account name is required');
      check(Array.isArray(transactions) && transactions.every(isTransaction), 'Invalid transactions');
      const name = account.trim();
      // Adds only what is new, so re-uploading an overlapping statement does not double count.
      const keyOf = (t) => JSON.stringify([t.date, t.amount, t.desc.toLowerCase(), t.balance ?? null]);
      const existing = {};
      for (const t of data.transactions.filter((x) => x.account === name)) existing[keyOf(t)] = (existing[keyOf(t)] || 0) + 1;
      let added = 0;
      for (const t of transactions) {
        const key = keyOf(t);
        if (existing[key] > 0) { existing[key]--; continue; }
        data.transactions.push({ id: newId(), date: t.date, desc: t.desc, amount: t.amount, balance: t.balance ?? null,
          account: name, category: categorize(t.desc, t.amount, data.rules), manual: false });
        added++;
      }
      data.transactions.sort((a, b) => a.date.localeCompare(b.date));
      return { added };
    },

    'PATCH transactions'(data, { category }, id) {
      known(data, category);
      const txn = data.transactions.find((t) => t.id === id);
      check(txn, 'Transaction not found');
      const key = merchantKey(txn.desc);
      data.rules[key] = category;
      Object.assign(txn, { category, manual: true });
      const others = data.transactions.filter((t) => !t.manual && t.category !== category && merchantKey(t.desc) === key);
      for (const t of others) t.category = category;
      return { key, others: others.length };
    },

    'PUT budgets'(data, { amount }, category) {
      known(data, category);
      check(Number.isFinite(amount) && amount >= 0, 'Budget must be zero or more');
      if (amount > 0) data.budgets[category] = amount; else delete data.budgets[category];
      return { ok: true };
    },

    'POST budgets'(data, body, action) {
      check(action === 'suggest', 'Unknown request');
      const { budgets, months } = suggestBudgets(data.transactions, data.budgets);
      for (const [category, amount] of budgets) data.budgets[category] = amount;
      return { set: budgets.length, months };
    },

    'POST recategorize'(data) {
      let moved = 0;
      for (const t of data.transactions.filter((x) => !x.manual && x.category === 'Other')) {
        t.category = categorize(t.desc, t.amount, data.rules);
        if (t.category !== 'Other') moved++;
      }
      return { moved };
    },

    'POST categories'(data, body) {
      const name = body?.name?.trim?.();
      check(isText(name, 60) && !data.categories.some((c) => c.toLowerCase() === name.toLowerCase()), 'Enter a new, unique name.');
      data.categories.push(name);
      return { ok: true };
    },

    'PUT settings'(data, { currency }) {
      check(CURRENCIES.includes(currency), 'Unsupported currency');
      data.currency = currency;
      return { ok: true };
    },

    'DELETE rules'(data, body, key) {
      delete data.rules[key];
      for (const t of data.transactions.filter((x) => merchantKey(x.desc) === key)) {
        Object.assign(t, { category: categorize(t.desc, t.amount, data.rules), manual: false });
      }
      return { ok: true };
    },

    'DELETE accounts'(data, body, name) {
      data.transactions = data.transactions.filter((t) => t.account !== name);
      return { ok: true };
    },

    'DELETE data'(data) {
      Object.assign(data, empty());
      return { ok: true };
    },

    'POST restore'(data, body) {
      const backup = checkBackup(body);
      Object.assign(data, empty(), {
        budgets: backup.budgets, rules: backup.rules, currency: backup.currency,
        categories: [...new Set([...DEFAULT_CATEGORIES, ...backup.categories])],
        transactions: backup.transactions.map((t) => ({ id: String(t.id || newId()), date: t.date, desc: t.desc, amount: t.amount,
          balance: t.balance ?? null, account: t.account, category: t.category, manual: Boolean(t.manual) }))
          .sort((a, b) => a.date.localeCompare(b.date)),
      });
      return { ok: true };
    },
  };

  return async function api(path, { method = 'GET', body, headers = {} } = {}) {
    const url = new URL(path, 'http://local');
    const [, resource, id] = url.pathname.split('/');
    if (method === 'POST' && resource === 'parse') {
      const password = headers['X-Pdf-Password'];
      return readStatement(url.searchParams.get('name'), await body.arrayBuffer(), password && decodeURIComponent(password));
    }
    const route = routes[`${method} ${resource}`];
    check(route, 'Unknown request');
    const data = load();
    // Requests are copied, as they would be when sent to a server.
    const result = route(data, body ? structuredClone(body) : {}, id && decodeURIComponent(id));
    if (method !== 'GET') save(data);
    return result;
  };
}
