import { $, el, svg, tooltip, icon } from './ui.js';
import { totals, isSpending } from '/shared/budget.js';
import { merchantKey } from '/shared/categories.js';
import { describeMonths, monthLabel } from '/shared/period.js';

const SLOTS = 7; // Categories with their own color; the rest share gray.
let showEmpty = false;

const titleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// A category keeps its color across months and accounts: slots follow all-time spending.
function colorsFor(transactions) {
  const ranked = Object.entries(totals(transactions).byCategory).sort((a, b) => b[1] - a[1]).slice(0, SLOTS);
  return new Map(ranked.map(([category], i) => [category, i + 1]));
}
const color = (slot) => (slot ? `var(--c${slot})` : 'var(--c-rest)');

function sparkline(values, tone) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / (max - min || 1)) * 26}`).join(' ');
  return svg('svg', { class: `spark ${tone}`, viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svg('polyline', { points }));
}

function renderKpis({ state, money, history, now, before, count, chosen }) {
  const index = history.findIndex((d) => d.m === chosen.at(-1)?.m);
  // One month shows the run-up to it; several show just the chosen months.
  const upTo = count > 1 ? chosen : history.slice(0, index + 1).slice(-6);
  const average = (value) => (count > 1 ? el('span', { className: 'delta', textContent: `${money(value / count)} a month on average` }) : null);
  const delta = (current, previous, moreIsGood) => {
    if (!before || !previous) return null;
    const change = ((current - previous) / Math.abs(previous)) * 100;
    const good = change >= 0 === moreIsGood;
    return el('span', { className: `delta ${good ? 'good' : 'bad'}`, textContent: `${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(0)}% vs last month` });
  };
  const card = (tone, symbol, label, value, note, extra) => el('article', { className: `kpi ${tone}` },
    el('div', { className: 'kpi-head' }, el('span', { className: 'badge', textContent: symbol }), el('span', { textContent: label })),
    el('b', { textContent: value }), note, extra);

  const net = now.income - now.spent;
  const budget = Object.values(state.budgets).reduce((a, b) => a + b, 0) * count;
  const used = Object.keys(state.budgets).reduce((a, c) => a + Math.max(0, now.byCategory[c] || 0), 0);
  const meter = el('div', { className: 'meter' });
  if (budget) {
    const fill = el('div', { className: used > budget ? 'over' : '' });
    fill.style.width = `${Math.min(100, (used / budget) * 100)}%`;
    meter.append(fill);
  }
  const muted = (text) => el('span', { className: 'delta', textContent: text });

  $('kpis').replaceChildren(
    card('in', '↓', 'Income', money(now.income), average(now.income) || delta(now.income, before?.income, true), sparkline(upTo.map((d) => d.income), 'in')),
    card('out', '↑', 'Spending', money(now.spent), average(now.spent) || delta(now.spent, before?.spent, false), sparkline(upTo.map((d) => d.spent), 'out')),
    card(net < 0 ? 'bad' : 'net', '＝', 'Net savings', money(net),
      muted(now.income > 0 ? `${Math.round((net / now.income) * 100)}% of income` : 'No income this month'),
      sparkline(upTo.map((d) => d.income - d.spent), 'net')),
    card('budget', '◎', 'Budget left', budget ? money(budget - used) : '—',
      muted(budget ? `${Math.round((used / budget) * 100)}% of ${money(budget)} used${count > 1 ? ` over ${count} months` : ''}` : 'Set budgets below'), meter),
  );
}

// The statement balance after each account's last transaction up to the end of the month.
function balanceAt(transactions, month) {
  const latest = new Map();
  for (const t of transactions) {
    if (t.balance !== null && t.date.slice(0, 7) <= month && (!latest.has(t.account) || t.date >= latest.get(t.account).date)) latest.set(t.account, t);
  }
  if (!latest.size) return null;
  return { total: [...latest.values()].reduce((a, t) => a + t.balance, 0), accounts: latest.size };
}

function renderHero({ state, money, now, label, selected, mine }) {
  const balance = selected.length ? balanceAt(mine, selected.at(-1)) : null;
  const net = now.income - now.spent;
  const stat = (label, value) => el('div', {}, el('span', { textContent: label }), el('strong', { textContent: value }));
  const budgets = Object.keys(state.budgets).length;
  $('hero').replaceChildren(
    el('div', {}, el('span', { className: 'eyebrow', textContent: balance ? `Balance · ${monthLabel(selected.at(-1))}` : `Net cash flow · ${label}` }),
      el('b', { textContent: money(balance ? balance.total : net) }),
      el('span', { textContent: balance ? `Across ${balance.accounts} account${balance.accounts > 1 ? 's' : ''}, as of the last transaction` : 'Income less spending' })),
    el('div', { className: 'hero-stats' }, stat('Period', label), stat('Money in', money(now.income)), stat('Money out', money(now.spent)), stat('Budgets set', String(budgets))));
}

function renderInsights({ state, money, now, before, count, chosen, list, byCategory, openCategory }) {
  const items = [];
  const add = (tone, mark, title, text, category) => items.push({ tone, mark, title, text, category });
  const ranked = Object.entries(byCategory).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (ranked.length) add('info', icon(ranked[0][0]), `${ranked[0][0]} leads`, `${money(ranked[0][1])}, ${Math.round((ranked[0][1] / ranked.reduce((a, [, v]) => a + v, 0)) * 100)}% of spending`, ranked[0][0]);
  const over = Object.entries(state.budgets).map(([c, limit]) => [c, limit * count]).filter(([c, limit]) => (byCategory[c] || 0) > limit)
    .sort((a, b) => byCategory[b[0]] - b[1] - (byCategory[a[0]] - a[1]));
  if (over.length) add('bad', '🚨', `${over.length} over budget`, `${over[0][0]} by ${money(byCategory[over[0][0]] - over[0][1])}`, over[0][0]);
  else if (Object.keys(state.budgets).length) add('good', '🎯', 'On budget', 'No category is over its limit');
  if (count > 1) {
    const highest = chosen.reduce((a, b) => (b.spent > a.spent ? b : a));
    add('info', '📆', 'Highest month', `${monthLabel(highest.m)}, ${money(highest.spent)} spent`);
  } else if (before) {
    const change = now.spent - before.spent;
    add(change > 0 ? 'bad' : 'good', change > 0 ? '📈' : '📉', `Spending ${change > 0 ? 'up' : 'down'}`, `${money(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than the month before`);
  }
  const largest = list.filter((t) => isSpending(t) && t.amount < 0).sort((a, b) => a.amount - b.amount)[0];
  if (largest) add('info', '💸', 'Largest payment', `${money(-largest.amount)} to ${titleCase(merchantKey(largest.desc))}`, largest.category);
  $('insights').replaceChildren(...items.map((item) => {
    const node = el(item.category ? 'button' : 'div', { className: `insight ${item.tone}` }, el('span', { className: 'avatar', textContent: item.mark }),
      el('span', {}, el('strong', { textContent: item.title }), el('small', { textContent: item.text })));
    if (item.category) node.addEventListener('click', () => openCategory(item.category));
    return node;
  }));
}

// Running total of spending by day, against the month before.
function renderPace({ money, selected, history, mine }) {
  $('paceCard').hidden = selected.length > 1;
  if (selected.length > 1) return;
  const month = selected[0];
  const index = history.findIndex((d) => d.m === month);
  const previous = history[index - 1]?.m;
  const cumulative = (m) => {
    const [year, number] = m.split('-').map(Number);
    const days = Array(new Date(Date.UTC(year, number, 0)).getUTCDate()).fill(0);
    for (const t of mine) if (t.date.startsWith(m) && isSpending(t)) days[Number(t.date.slice(8)) - 1] -= t.amount;
    let sum = 0;
    return days.map((v) => (sum += v));
  };
  if (!month) return $('pace').replaceChildren();
  const current = cumulative(month), prior = previous ? cumulative(previous) : null;
  const max = Math.max(1, ...current, ...(prior || []));
  const length = Math.max(current.length, prior?.length || 0);
  const x = (i) => (i / (length - 1)) * 600;
  const y = (v) => 176 - (Math.max(0, v) / max) * 168;
  const path = (values) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
  const chart = svg('svg', { viewBox: '0 0 600 180', preserveAspectRatio: 'none', role: 'img', 'aria-label': `Spending reached ${money(current.at(-1))}` },
    ...[8, 92, 176].map((level) => svg('line', { x1: 0, x2: 600, y1: level, y2: level, class: 'gridline' })),
    svg('path', { d: `${path(current)}L${x(current.length - 1)},176L0,176Z`, class: 'area' }),
    ...(prior ? [svg('path', { d: path(prior), class: 'line prior' })] : []),
    svg('path', { d: path(current), class: 'line' }));
  const marker = el('div', { className: 'marker', hidden: true });
  const plot = el('div', { className: 'plot' }, chart, marker);
  const tip = $('tooltip');
  plot.addEventListener('mousemove', (e) => {
    const box = plot.getBoundingClientRect();
    const day = Math.max(0, Math.min(length - 1, Math.round(((e.clientX - box.left) / box.width) * (length - 1))));
    marker.hidden = false;
    marker.style.left = `${(day / (length - 1)) * 100}%`;
    tip.textContent = [`Day ${day + 1}`, day < current.length ? `This month: ${money(current[day])}` : null, prior && day < prior.length ? `Month before: ${money(prior[day])}` : null].filter(Boolean).join('\n');
    tip.hidden = false;
    tip.style.left = `${Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${e.clientY - tip.offsetHeight - 8}px`;
  });
  plot.addEventListener('mouseleave', () => { marker.hidden = true; tip.hidden = true; });
  const key = (cls, text) => el('span', {}, el('i', { className: `key ${cls}` }), text);
  $('pace').replaceChildren(
    el('div', { className: 'legend' }, key('', 'This month'), prior ? key('prior', 'Month before') : null, el('span', { className: 'peak', textContent: `Scale to ${money(max)}` })),
    plot, el('div', { className: 'days' }, ...[1, Math.ceil(length / 2), length].map((d) => el('span', { textContent: `Day ${d}` }))));
}

function renderCompare({ money, chosen, byCategory, openCategory }) {
  $('compareCard').hidden = chosen.length < 2;
  if (chosen.length < 2) return $('compare').replaceChildren();
  const cell = (value, tag = 'td') => el(tag, { textContent: value, className: 'num' });
  const line = (first, values, total, cls = '') => el('tr', { className: cls }, el('td', {}, first),
    ...values.map((v) => cell(money(v))), cell(money(total)), cell(money(total / chosen.length)));
  const head = el('tr', {}, el('th', { textContent: 'Category' }), ...chosen.map((d) => cell(monthLabel(d.m), 'th')), cell('Total', 'th'), cell('Average', 'th'));
  const rows = Object.entries(byCategory).sort((a, b) => b[1] - a[1]).map(([category, total]) => {
    const name = el('button', { className: 'link', textContent: `${icon(category)} ${category}` });
    name.addEventListener('click', () => openCategory(category));
    return line(name, chosen.map((d) => d.byCategory[category] || 0), total);
  });
  const sum = (key) => chosen.reduce((a, d) => a + d[key], 0);
  $('compare').replaceChildren(el('table', {}, head, ...rows,
    line('Total spending', chosen.map((d) => d.spent), sum('spent'), 'total'),
    line('Income', chosen.map((d) => d.income), sum('income'), 'total')));
}

function renderDonut({ money, byCategory, colors, openCategory }) {
  const entries = Object.entries(byCategory).filter(([, v]) => v > 0);
  const total = entries.reduce((a, [, v]) => a + v, 0);
  if (!total) return $('donut').replaceChildren(el('p', { className: 'empty', textContent: 'No spending in this period.' }));

  const own = entries.filter(([c]) => colors.has(c)).sort((a, b) => colors.get(a[0]) - colors.get(b[0]))
    .map(([name, value]) => ({ name, value, slot: colors.get(name), category: name }));
  const rest = entries.filter(([c]) => !colors.has(c)).reduce((a, [, v]) => a + v, 0);
  const parts = rest ? [...own, { name: 'Everything else', value: rest, slot: 0 }] : own;

  const R = 70, LENGTH = 2 * Math.PI * R;
  let offset = 0;
  const ring = svg('svg', { viewBox: '0 0 180 180', class: 'ring', role: 'img', 'aria-label': `Spending split, total ${money(total)}` });
  for (const part of parts) {
    const length = (part.value / total) * LENGTH;
    const arc = svg('circle', { cx: 90, cy: 90, r: R, 'stroke-dasharray': `${Math.max(0.5, length - (parts.length > 1 ? 2 : 0))} ${LENGTH}`, 'stroke-dashoffset': -offset, transform: 'rotate(-90 90 90)' });
    arc.style.stroke = color(part.slot);
    tooltip(arc, `${part.name}\n${money(part.value)} (${Math.round((part.value / total) * 100)}%)`);
    if (part.category) arc.addEventListener('click', () => openCategory(part.category));
    ring.append(arc);
    offset += length;
  }
  const center = el('div', { className: 'ring-center' }, el('span', { textContent: 'Spent' }), el('b', { textContent: money(total) }));

  const legend = el('ul', { className: 'donut-legend' }, ...[...parts].sort((a, b) => b.value - a.value).map((part) => {
    const swatch = el('i', { className: 'swatch' });
    swatch.style.background = color(part.slot);
    const row = el(part.category ? 'button' : 'div', { className: 'legend-row' }, swatch,
      el('span', { textContent: part.name }), el('em', { textContent: `${Math.round((part.value / total) * 100)}%` }),
      el('strong', { textContent: money(part.value) }));
    if (part.category) row.addEventListener('click', () => openCategory(part.category));
    return el('li', {}, row);
  }));
  $('donut').replaceChildren(el('div', { className: 'ring-wrap' }, ring, center), legend);
}

function renderTrend({ money, selected, history, selectMonth }) {
  const data = history.slice(-12);
  if (!data.length) {
    $('trendTable').replaceChildren();
    return $('trend').replaceChildren(el('p', { className: 'empty', textContent: 'Upload statements to see the trend.' }));
  }
  const peak = Math.max(1, ...data.flatMap((d) => [d.income, d.spent]));
  const step = 10 ** Math.floor(Math.log10(peak));
  const max = Math.ceil(peak / (step / 2)) * (step / 2);
  const short = (n) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
  const axis = el('div', { className: 'axis' }, ...[max, max / 2, 0].map((v) => el('span', { textContent: short(v) })));
  const label = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' });
  const columns = data.map((d) => {
    const bar = (cls, v) => { const n = el('div', { className: cls }); n.style.height = `${Math.max(0, (v / max) * 100)}%`; return n; };
    const text = `${label(d.m)}\nIncome: ${money(d.income)}\nSpending: ${money(d.spent)}\nNet: ${money(d.income - d.spent)}`;
    const column = el('button', { className: `month${selected.includes(d.m) ? ' selected' : ''}`, ariaLabel: text },
      el('div', { className: 'bars' }, bar('s-in', d.income), bar('s-out', d.spent)), el('span', { textContent: label(d.m) }));
    tooltip(column, text);
    column.addEventListener('click', () => selectMonth(d.m));
    return column;
  });
  $('trend').replaceChildren(axis, el('div', { className: 'columns' }, ...columns));
  const row = (cells, tag = 'td') => el('tr', {}, ...cells.map((c, i) => el(tag, { textContent: c, className: i ? 'num' : '' })));
  $('trendTable').replaceChildren(el('table', {}, row(['Month', 'Income', 'Spending', 'Net'], 'th'),
    ...data.map((d) => row([label(d.m), money(d.income), money(d.spent), money(d.income - d.spent)]))));
}

function renderPayees({ money, list }) {
  const sums = new Map();
  for (const t of list.filter(isSpending)) {
    const key = merchantKey(t.desc);
    const entry = sums.get(key) || { value: 0, count: 0, category: t.category };
    entry.value -= t.amount;
    entry.count++;
    sums.set(key, entry);
  }
  const top = [...sums].filter(([, e]) => e.value > 0).sort((a, b) => b[1].value - a[1].value).slice(0, 6);
  $('payees').replaceChildren(...(top.length ? top.map(([key, e]) => {
    const fill = el('div');
    fill.style.width = `${(e.value / top[0][1].value) * 100}%`;
    return el('li', {}, el('span', { className: 'avatar', textContent: icon(e.category) }),
      el('div', { className: 'payee' },
        el('div', { className: 'between' }, el('span', { textContent: titleCase(key) }), el('strong', { textContent: money(e.value) })),
        el('div', { className: 'meter' }, fill),
        el('small', { textContent: `${e.count} payment${e.count > 1 ? 's' : ''} · ${e.category}` })));
  }) : [el('li', { className: 'empty', textContent: 'Nothing to show for this period.' })]));
}

function renderCategories(context) {
  const { state, money, byCategory, colors, count, openCategory, saveBudget } = context;
  const all = state.categories.filter((c) => c !== 'Income' && c !== 'Transfers')
    .sort((a, b) => (byCategory[b] || 0) - (byCategory[a] || 0) || (state.budgets[b] || 0) - (state.budgets[a] || 0));
  const active = all.filter((c) => byCategory[c] || state.budgets[c]);
  const shown = showEmpty || !active.length ? all : active;
  const toggle = $('toggleEmpty');
  toggle.hidden = !active.length || active.length === all.length;
  toggle.textContent = showEmpty ? 'Hide empty categories' : `Show all ${all.length} categories`;
  toggle.onclick = () => { showEmpty = !showEmpty; renderCategories(context); };

  const spent = Object.values(byCategory).reduce((a, v) => a + Math.max(0, v), 0);
  $('categoryList').replaceChildren(...shown.map((c) => {
    const used = byCategory[c] || 0, monthly = state.budgets[c], limit = monthly && monthly * count;
    const share = spent ? Math.max(0, used) / spent : 0;
    const ratio = limit ? used / limit : share;
    const arc = svg('circle', { cx: 22, cy: 22, r: 18, class: 'value', 'stroke-dasharray': `${Math.min(1, Math.max(0, ratio)) * 113.1} 113.1`, transform: 'rotate(-90 22 22)' });
    const gauge = el('div', { className: 'gauge' }, svg('svg', { viewBox: '0 0 44 44', 'aria-hidden': 'true' }, svg('circle', { cx: 22, cy: 22, r: 18, class: 'track' }), arc),
      el('span', { textContent: `${Math.round(Math.max(0, ratio) * 100)}%` }));
    const [tone, mark, text] = !limit ? ['', '', `${Math.round(share * 100)}% of spending`]
      : used > limit ? ['critical', '▲', `Over by ${money(used - limit)}`]
      : used >= limit * 0.8 ? ['warning', '●', `${Math.round((used / limit) * 100)}% used, ${money(limit - used)} left`]
      : ['good', '✓', `${Math.round((used / limit) * 100)}% used, ${money(limit - used)} left`];
    const input = el('input', { type: 'number', min: 0, step: 'any', value: monthly ?? '', placeholder: 'Set budget', ariaLabel: `Monthly budget for ${c}` });
    input.addEventListener('change', () => saveBudget(c, Math.max(0, Number(input.value) || 0)));
    const dot = el('i', { className: 'swatch' });
    dot.style.background = color(colors.get(c));
    const name = el('button', { className: 'name' }, el('span', { className: 'avatar', textContent: icon(c) }), el('span', { textContent: c }), dot);
    name.addEventListener('click', () => openCategory(c));
    return el('article', { className: `cat ${tone}` }, name,
      el('div', { className: 'between' }, el('b', { textContent: money(used) }), gauge),
      el('div', { className: 'status' }, el('span', { className: `dot ${tone}`, textContent: mark }), text),
      el('label', { className: 'budget-input' }, el('span', { textContent: count > 1 && limit ? `Monthly × ${count} = ${money(limit)}` : 'Monthly budget' }), input));
  }));
}

export function renderDashboard({ state, selected, money, inAccount, selectMonth, openCategory, saveBudget }) {
  const mine = state.transactions.filter(inAccount);
  const months = [...new Set(mine.map((t) => t.date.slice(0, 7)))].sort();
  const history = months.map((m) => ({ m, ...totals(mine.filter((t) => t.date.startsWith(m))) }));
  const list = mine.filter((t) => selected.includes(t.date.slice(0, 7)));
  const now = totals(list);
  const chosen = history.filter((d) => selected.includes(d.m));
  // "Versus the month before" only makes sense for a single month.
  const before = selected.length === 1 ? history[months.indexOf(selected[0]) - 1] : undefined;
  const context = { state, money, selected, history, chosen, now, before, list, mine, selectMonth, openCategory, saveBudget,
    count: Math.max(1, selected.length), label: describeMonths(selected, months),
    byCategory: now.byCategory, colors: colorsFor(state.transactions) };
  renderHero(context);
  renderKpis(context);
  renderInsights(context);
  renderPace(context);
  renderCompare(context);
  renderDonut(context);
  renderTrend(context);
  renderPayees(context);
  renderCategories(context);
}
