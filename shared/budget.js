export const isSpending = (t) => t.category !== 'Income' && t.category !== 'Transfers';

export function totals(list) {
  const byCategory = {};
  let income = 0, spent = 0;
  for (const t of list) {
    if (t.category === 'Income') income += t.amount;
    else if (isSpending(t)) {
      // Refunds reduce the category they came from.
      byCategory[t.category] = (byCategory[t.category] || 0) - t.amount;
      spent -= t.amount;
    }
  }
  return { income, spent, byCategory };
}
