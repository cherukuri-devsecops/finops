import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../pages/backend.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { readStatement } from '../server/readers.js';

test('the browser-only backend answers like the server', async () => {
  const store = openStore(':memory:');
  const server = createApp(store).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const remote = async (path, { method = 'GET', body } = {}) => (await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  })).json();
  const saved = new Map();
  const local = createBackend({ storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) }, readStatement });

  const transactions = [
    { date: '2026-10-02', desc: 'UPI-RAVI KUMAR-a@ok', amount: -25 },
    { date: '2026-11-02', desc: 'UPI-RAVI KUMAR-a@ok', amount: -26 },
    { date: '2026-11-03', desc: 'SWIGGY', amount: -4 },
  ];
  const run = async (api) => {
    const log = [];
    const upload = () => api('/import', { method: 'POST', body: { account: 'Bank', transactions } });
    log.push(await upload(), await upload());
    const first = (await api('/state')).transactions[0].id;
    log.push(await api(`/transactions/${first}`, { method: 'PATCH', body: { category: 'Education' } }));
    log.push(await api('/budgets/suggest', { method: 'POST' }));
    await api(`/budgets/${encodeURIComponent('Food & Dining')}`, { method: 'PUT', body: { amount: 50 } });
    await api('/categories', { method: 'POST', body: { name: 'Pets' } });
    await api('/settings', { method: 'PUT', body: { currency: 'EUR' } });
    await api(`/rules/${encodeURIComponent('RAVI KUMAR')}`, { method: 'DELETE' });
    log.push(await api('/recategorize', { method: 'POST' }));
    const state = await api('/state');
    await api('/data', { method: 'DELETE' });
    await api('/restore', { method: 'POST', body: state });
    log.push(await api('/state'));
    await api('/accounts/Bank', { method: 'DELETE' });
    log.push((await api('/state')).transactions);
    return JSON.parse(JSON.stringify(log, (key, value) => (key === 'id' ? undefined : value)));
  };

  try {
    assert.deepEqual(await run(local), await run(remote));
    await assert.rejects(local('/import', { method: 'POST', body: { account: '', transactions: [] } }), /Account name/);
    const file = new Blob(['Date,Description,Amount\n11/02/2026,X,-1.00']);
    assert.equal((await local('/parse?name=a.csv', { method: 'POST', body: file })).rows.length, 2);
  } finally {
    server.close();
    store.close();
  }
});
