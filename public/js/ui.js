export const $ = (id) => document.getElementById(id);

// All text goes in as text nodes, so statement contents are never treated as HTML.
export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

export function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

export function tooltip(node, text) {
  const tip = $('tooltip');
  node.addEventListener('mousemove', (e) => {
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = `${Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${Math.max(8, e.clientY - tip.offsetHeight - 8)}px`;
  });
  node.addEventListener('mouseleave', () => (tip.hidden = true));
  node.addEventListener('click', () => (tip.hidden = true));
}

const ICONS = {
  'Food & Dining': '🍽️', Groceries: '🛒', Shopping: '🛍️', Transport: '🚕', Fuel: '⛽', Travel: '✈️',
  'Bills & Utilities': '💡', 'Rent & Mortgage': '🏠', Loans: '🏦', 'Credit Card Payments': '💳', Taxes: '🧾',
  'Money Sent Abroad': '🌍', Insurance: '🛡️', Health: '🩺', Education: '🎓', Entertainment: '🎬', Investments: '📈',
  'Cash Withdrawal': '💵', 'Fees & Charges': '⚠️', Other: '📦', Income: '💰', Transfers: '🔁',
};
export const icon = (category) => ICONS[category] || '🏷️';
