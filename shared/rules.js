// Input checks and calculations used by both the server and the browser-only build.
import { totals } from './budget.js';

export const CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'];

export class Invalid extends Error {}
export function check(condition, message) {
  if (!condition) throw new Invalid(message);
}

export const isText = (v, max = 200) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
export const isTransaction = (t) => t && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && isText(t.desc, 2000) &&
  Number.isFinite(t.amount) && (t.balance == null || Number.isFinite(t.balance));
const isMap = (v, test) => v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(test);

export function checkBackup(body) {
  const data = { budgets: {}, rules: {}, categories: [], currency: 'USD', ...body };
  check(Array.isArray(data.transactions) && data.transactions.every((t) => isTransaction(t) && isText(t.account, 100) && isText(t.category, 60)) &&
    Array.isArray(data.categories) && data.categories.every((c) => isText(c, 60)) &&
    isMap(data.budgets, Number.isFinite) && isMap(data.rules, (v) => isText(v, 60)) &&
    CURRENCIES.includes(data.currency), 'Not a valid FinOps backup');
  return data;
}

// Budgets from the average of up to three months before the latest one; the latest may be incomplete.
export function suggestBudgets(transactions, current) {
  const months = [...new Set(transactions.map((t) => t.date.slice(0, 7)))].sort();
  const sample = months.length > 1 ? months.slice(0, -1).slice(-3) : months;
  const { byCategory } = totals(transactions.filter((t) => sample.includes(t.date.slice(0, 7))));
  const budgets = Object.entries(byCategory)
    .map(([category, sum]) => [category, Math.ceil(sum / sample.length / 10) * 10])
    .filter(([category, amount]) => amount > 0 && !current[category]);
  return { budgets, months: sample };
}
