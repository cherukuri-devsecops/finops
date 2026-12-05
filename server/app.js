import express from 'express';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readStatement, ReadError } from './readers.js';
import { parseDelimited, detectColumns, rowsToTransactions } from '../shared/statement.js';
import { CURRENCIES, Invalid, check, isText, isTransaction, checkBackup, suggestBudgets } from '../shared/rules.js';

const dir = (path) => fileURLToPath(new URL(path, import.meta.url));

// The server holds bank data, so other websites open in the browser must not be able to reach it.
function guard(req, res, next) {
  const host = req.headers.host || '';
  const origin = req.headers.origin;
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || (origin && origin !== `http://${host}`)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  res.set({
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; form-action 'none'; frame-ancestors 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  next();
}

export function createApp(store) {
  const app = express();
  app.disable('x-powered-by');
  app.use(guard);
  app.use(express.static(dir('../public')));
  app.use('/shared', express.static(dir('../shared')));

  const api = express.Router();
  const json = express.json({ limit: '20mb' });
  const knownCategory = (name) => check(store.categories().includes(name), 'Unknown category');

  api.get('/state', (req, res) => res.json(store.state()));

  api.post('/parse', express.raw({ type: 'application/octet-stream', limit: '20mb' }), async (req, res) => {
    check(isText(req.query.name, 300) && Buffer.isBuffer(req.body), 'No file received');
    const password = req.get('x-pdf-password');
    try {
      res.json(await readStatement(req.query.name, req.body, password && decodeURIComponent(password)));
    } catch (error) {
      res.status(422).json({ error: error.message, code: error instanceof ReadError ? error.code : 'UNREADABLE' });
    }
  });

  api.post('/import', json, (req, res) => {
    const { account, transactions } = req.body ?? {};
    check(isText(account, 100), 'Account name is required');
    check(Array.isArray(transactions) && transactions.every(isTransaction), 'Invalid transactions');
    res.json({ added: store.importTransactions(transactions, account.trim()) });
  });

  api.post('/sample', async (req, res) => {
    const rows = parseDelimited(await readFile(dir('./sample/sample-statement.csv'), 'utf8'));
    const { transactions } = rowsToTransactions(rows, { ...detectColumns(rows), dateOrder: 'MDY' });
    res.json({ added: store.importTransactions(transactions, 'Sample account') });
  });

  api.patch('/transactions/:id', json, (req, res) => {
    knownCategory(req.body?.category);
    const result = store.recategorize(req.params.id, req.body.category);
    if (!result) return res.status(404).json({ error: 'Transaction not found' });
    res.json(result);
  });

  api.post('/recategorize', (req, res) => res.json({ moved: store.recheckOther() }));

  api.put('/budgets/:category', json, (req, res) => {
    knownCategory(req.params.category);
    check(Number.isFinite(req.body?.amount) && req.body.amount >= 0, 'Budget must be zero or more');
    store.setBudget(req.params.category, req.body.amount);
    res.json({ ok: true });
  });

  api.post('/budgets/suggest', (req, res) => {
    const { budgets, months } = suggestBudgets(store.transactions(), store.budgets());
    for (const [category, amount] of budgets) store.setBudget(category, amount);
    res.json({ set: budgets.length, months });
  });

  api.post('/categories', json, (req, res) => {
    const name = req.body?.name?.trim?.();
    check(isText(name, 60) && !store.categories().some((c) => c.toLowerCase() === name.toLowerCase()), 'Enter a new, unique name.');
    store.addCategory(name);
    res.json({ ok: true });
  });

  api.put('/settings', json, (req, res) => {
    check(CURRENCIES.includes(req.body?.currency), 'Unsupported currency');
    store.setCurrency(req.body.currency);
    res.json({ ok: true });
  });

  api.delete('/rules/:key', (req, res) => { store.removeRule(req.params.key); res.json({ ok: true }); });
  api.delete('/accounts/:name', (req, res) => { store.removeAccount(req.params.name); res.json({ ok: true }); });
  api.delete('/data', (req, res) => { store.clear(); res.json({ ok: true }); });

  api.post('/restore', json, (req, res) => {
    store.restore(checkBackup(req.body));
    res.json({ ok: true });
  });

  app.use('/api', api);
  app.use((error, req, res, next) => {
    const status = error instanceof Invalid ? 400 : error.status || 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : error.message });
  });
  return app;
}
