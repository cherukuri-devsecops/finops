const day = (m) => new Date(`${m}-01T00:00:00Z`);
export const monthLabel = (m, style = 'short') => day(m).toLocaleDateString('en', { month: style, year: 'numeric', timeZone: 'UTC' });

export const PRESETS = { latest: 'Latest month', last3: 'Last 3 months', last6: 'Last 6 months', all: 'All months' };

// period is { mode, months }: a preset name, or 'pick' with the chosen months. available is sorted oldest first.
export function selectMonths(period, available) {
  const counts = { latest: 1, last3: 3, last6: 6, all: available.length };
  if (period.mode in counts) return available.slice(Math.max(0, available.length - counts[period.mode]));
  const chosen = available.filter((m) => period.months.includes(m));
  return chosen.length ? chosen : available.slice(-1);
}

export function describeMonths(selected, available) {
  if (!selected.length) return 'No months';
  if (selected.length === 1) return monthLabel(selected[0]);
  const from = available.indexOf(selected[0]);
  const unbroken = selected.every((m, i) => available[from + i] === m);
  return unbroken ? `${monthLabel(selected[0])} – ${monthLabel(selected.at(-1))}` : `${selected.length} chosen months`;
}
