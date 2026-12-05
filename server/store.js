import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { categorize, merchantKey, DEFAULT_CATEGORIES } from '../shared/categories.js';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY, date TEXT NOT NULL, desc TEXT NOT NULL, amount REAL NOT NULL, balance REAL,
    account TEXT NOT NULL, category TEXT NOT NULL, manual INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS budgets (category TEXT PRIMARY KEY, amount REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS rules (key TEXT PRIMARY KEY, category TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS categories (name TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const all = (sql, ...args) => db.prepare(sql).all(...args).map((r) => ({ ...r }));
  const run = (sql, ...args) => db.prepare(sql).run(...args);

  function atomically(work) {
    db.exec('BEGIN');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const addCategory = (name) => run('INSERT OR IGNORE INTO categories (name) VALUES (?)', name);
  const seed = () => DEFAULT_CATEGORIES.forEach(addCategory);
  seed();

  const insert = (t) => run(
    'INSERT INTO transactions (id, date, desc, amount, balance, account, category, manual) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    t.id, t.date, t.desc, t.amount, t.balance ?? null, t.account, t.category, t.manual ? 1 : 0);
  const transactions = () => all('SELECT * FROM transactions ORDER BY date, rowid').map((t) => ({ ...t, manual: Boolean(t.manual) }));
  const rules = () => Object.fromEntries(all('SELECT key, category FROM rules').map((r) => [r.key, r.category]));
  const categories = () => all('SELECT name FROM categories ORDER BY rowid').map((r) => r.name);
  const budgets = () => Object.fromEntries(all('SELECT category, amount FROM budgets').map((r) => [r.category, r.amount]));
  const currency = () => all("SELECT value FROM settings WHERE key = 'currency'")[0]?.value ?? 'USD';

  function wipe() {
    for (const table of ['transactions', 'budgets', 'rules', 'categories', 'settings']) run(`DELETE FROM ${table}`);
  }

  const setBudget = (category, amount) => (amount > 0
    ? run('INSERT INTO budgets VALUES (?, ?) ON CONFLICT (category) DO UPDATE SET amount = excluded.amount', category, amount)
    : run('DELETE FROM budgets WHERE category = ?', category));
  const setCurrency = (value) => run("INSERT INTO settings VALUES ('currency', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", value);
  const setRule = (key, category) => run('INSERT INTO rules VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET category = excluded.category', key, category);

  return {
    state: () => ({ transactions: transactions(), budgets: budgets(), rules: rules(), categories: categories(), currency: currency() }),
    categories, budgets, transactions, setBudget, setCurrency, addCategory,

    // Adds only what is new, so re-uploading an overlapping statement does not double count.
    importTransactions(list, account) {
      return atomically(() => {
        const keyOf = (t) => JSON.stringify([t.date, t.amount, t.desc.toLowerCase(), t.balance ?? null]);
        const existing = {};
        for (const t of all('SELECT * FROM transactions WHERE account = ?', account)) existing[keyOf(t)] = (existing[keyOf(t)] || 0) + 1;
        const learned = rules();
        let added = 0;
        for (const t of list) {
          const key = keyOf(t);
          if (existing[key] > 0) { existing[key]--; continue; }
          insert({ ...t, account, id: randomUUID(), category: categorize(t.desc, t.amount, learned), manual: false });
          added++;
        }
        return added;
      });
    },

    recategorize(id, category) {
      return atomically(() => {
        const [txn] = all('SELECT * FROM transactions WHERE id = ?', id);
        if (!txn) return null;
        const key = merchantKey(txn.desc);
        setRule(key, category);
        run('UPDATE transactions SET category = ?, manual = 1 WHERE id = ?', category, id);
        let others = 0;
        for (const t of all('SELECT * FROM transactions WHERE manual = 0 AND category <> ?', category)) {
          if (merchantKey(t.desc) !== key) continue;
          run('UPDATE transactions SET category = ? WHERE id = ?', category, t.id);
          others++;
        }
        return { key, others };
      });
    },

    // Applies the current keywords to transactions still in "Other". Choices made by hand are kept.
    recheckOther() {
      return atomically(() => {
        const learned = rules();
        let moved = 0;
        for (const t of all("SELECT * FROM transactions WHERE manual = 0 AND category = 'Other'")) {
          const category = categorize(t.desc, t.amount, learned);
          if (category === 'Other') continue;
          run('UPDATE transactions SET category = ? WHERE id = ?', category, t.id);
          moved++;
        }
        return moved;
      });
    },

    removeRule(key) {
      atomically(() => {
        run('DELETE FROM rules WHERE key = ?', key);
        const learned = rules();
        for (const t of transactions()) {
          if (merchantKey(t.desc) === key) run('UPDATE transactions SET category = ?, manual = 0 WHERE id = ?', categorize(t.desc, t.amount, learned), t.id);
        }
      });
    },

    removeAccount: (name) => run('DELETE FROM transactions WHERE account = ?', name),

    clear: () => atomically(() => { wipe(); seed(); }),

    restore(data) {
      atomically(() => {
        wipe();
        seed();
        data.categories.forEach(addCategory);
        for (const t of data.transactions) insert({ ...t, id: t.id || randomUUID() });
        for (const [category, amount] of Object.entries(data.budgets)) setBudget(category, amount);
        for (const [key, category] of Object.entries(data.rules)) setRule(key, category);
        setCurrency(data.currency);
      });
    },

    close: () => db.close(),
  };
}
