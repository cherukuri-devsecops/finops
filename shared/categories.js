// Keyword rules, checked in order. The first match wins.
const KEYWORDS = [
  ['Income', 'salary|payroll|interest (paid|credit)|int\\.? ?pd|dividend|cashback'],
  ['Credit Card Payments', 'barclaycard\\w*|creditcard|credit card|credit crd\\w*|cc payment|amex epayment|americanexpress transfer|citi autopay|discover e-payment|natl bk omah\\w*|best buy auto pymt|citi card online\\w*|bank of america payment|bk of amer visa|wells fargo card\\w*|discover payments|applecard\\w*'],
  ['Taxes', 'irs|usataxpymt\\w*|taxation\\w*|tax payment|tax paymnt|taxes'],
  ['Money Sent Abroad', 'taptap|remitly|western union|moneygram|xoom'],
  ['Investments', 'fid bkg svc|moneyline|acorns|zerodha|groww|upstox|mutual fund|sip|nps|ppf|vanguard|fidelity|robinhood|fixed deposit|recurring deposit'],
  ['Insurance', 'insurance|lic of|lic premium|policy premium|geico|allstate'],
  ['Loans', 'emi|loan|hyundai|auto finance|bajaj fin'],
  ['Rent & Mortgage', 'rent|nobroker|landlord|mortgage|pennymac'],
  ['Cash Withdrawal', 'atm|atw|nwd|cash withdrawal|cash wdl'],
  ['Fees & Charges', 'charges?|chrg|fee|penalty|gst|annual maintenance|overdraft'],
  ['Groceries', 'bigbasket|blinkit|zepto|instamart|dmart|jiomart|grocer\\w*|supermarket|kirana|walmart|costco|kroger|whole foods|trader joe|aldi'],
  ['Food & Dining', 'swiggy|zomato|restaurant|cafe|coffee|starbucks|mcdonald\\w*|domino\\w*|pizza|kfc|burger|doordash|grubhub|uber ?eats|bakery|biryani|chai'],
  ['Fuel', 'petrol|fuel|hpcl|bpcl|iocl|indian ?oil|shell|chevron|exxon|gas station'],
  ['Travel', 'irctc|makemytrip|goibibo|cleartrip|airlines?|indigo|air india|vistara|hotel|airbnb|booking\\.com|oyo|expedia|redbus'],
  ['Transport', 'uber|ola|olacabs|rapido|lyft|metro|fastag|toll|parking|taxi|cab'],
  ['Bills & Utilities', 'electricity|bescom|tsspdcl|apspdcl|water bill|gas bill|broadband|airtel|jio|vodafone|bsnl|act fibernet|rocket money|xfinity|recharge|dth|bill ?pay|billdesk|comcast|verizon|at&t|t-mobile|utility'],
  ['Health', 'pharmacy|pharma|apollo|medplus|1mg|pharmeasy|hospital|clinic|diagnostic\\w*|dental|cvs|walgreens|cult\\.?fit|gym'],
  ['Entertainment', 'netflix|spotify|hotstar|prime video|youtube|bookmyshow|pvr|inox|cinema|movie|steam|playstation|disney'],
  ['Education', 'school|college|university|tuition|udemy|coursera|course fee|academy'],
  ['Shopping', 'paypal purchase|amazon|amzn|flipkart|myntra|ajio|meesho|nykaa|ikea|target|best ?buy|decathlon|croma|reliance (digital|trends)|mall|store'],
  ['Transfers', 'acctverify|transfer:|apple cash|self transfer|own account|transfer to self|sweep|neft|imps|rtgs|zelle|venmo|fund transfer'],
].map(([cat, words]) => [cat, new RegExp(`(^|[^a-z])(${words})(?![a-z])`, 'i')]);

export const DEFAULT_CATEGORIES = [
  'Food & Dining', 'Groceries', 'Shopping', 'Transport', 'Fuel', 'Travel', 'Bills & Utilities',
  'Rent & Mortgage', 'Loans', 'Credit Card Payments', 'Taxes', 'Money Sent Abroad', 'Insurance', 'Health', 'Education', 'Entertainment', 'Investments',
  'Cash Withdrawal', 'Fees & Charges', 'Other', 'Income', 'Transfers',
];

const GENERIC = new Set(('EFT UPI NEFT IMPS RTGS POS ACH ECS NACH ATM BIL INB MMT VPS IPS DR CR DEBIT CREDIT CARD PURCHASE ' +
  'PAYMENT PAY TO FROM BY TRANSFER TXN REF NO MOB MB NET BANKING ONLINE P2M P2A THE').split(' '));

// A stable name for the payee, so one correction covers later transactions too.
export function merchantKey(desc) {
  for (const part of desc.toUpperCase().split(/[\/\\|:*_-]+/)) {
    if (part.includes('@')) continue;
    const words = part.replace(/[^A-Z&' ]+/g, ' ').split(' ').filter((w) => w.length > 1 && !GENERIC.has(w));
    const key = words.slice(0, 3).join(' ');
    if (key.length >= 3) return key;
  }
  return desc.toUpperCase().trim();
}

export function categorize(desc, amount, rules) {
  const learned = rules[merchantKey(desc)];
  if (learned) return learned;
  for (const [cat, re] of KEYWORDS) {
    if (cat === 'Income' && amount < 0) continue;
    if (re.test(desc)) return cat;
  }
  return amount > 0 ? 'Income' : 'Other';
}
