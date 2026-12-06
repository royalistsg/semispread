export const STARTING_BANKROLL = 10000;
export const TRADING_DAYS_PER_YEAR = 252;
export const RISK_FREE_RATE = 0.0425;
export const CONTRACT_MULTIPLIER = 100;
export const SLIPPAGE_PER_SHARE = 0.03;

export const TURNS = [
  { index: 0, label: 'Turn 0: Sunday Setup', shortDate: 'Fri Nov 27', dayLabel: 'Sun Setup', isExpiration: false },
  { index: 1, label: 'Turn 1: Mon Nov 30 Close', shortDate: 'Mon Nov 30', dayLabel: 'Mon Close', isExpiration: false },
  { index: 2, label: 'Turn 2: Tue Dec 1 Close', shortDate: 'Tue Dec 1', dayLabel: 'Tue Close', isExpiration: false },
  { index: 3, label: 'Turn 3: Wed Dec 2 Close', shortDate: 'Wed Dec 2', dayLabel: 'Wed Close', isExpiration: false },
  { index: 4, label: 'Turn 4: Thu Dec 3 Close', shortDate: 'Thu Dec 3', dayLabel: 'Thu Close', isExpiration: false },
  { index: 5, label: 'Turn 5: Fri Dec 4 Expiration', shortDate: 'Fri Dec 4', dayLabel: 'Fri Exp', isExpiration: true },
];

export const TURN_RECAPS = [
  'Sunday Evening Setup: Markets are closed. Review Friday Nov 27 closes, IV baselines, and construct your initial vertical spreads for Monday open.',
  'Mon Nov 30: Broad semiconductor strength to start the week. MU surges +6.7% and TSM gains +3.4%, while ASML slips -0.7%.',
  'Tue Dec 1: Risk-on rally accelerates across semis — AMD jumps +8.4%, MU +6.0%, AVGO +5.4%, and INTC +5.6%.',
  'Wed Dec 2: Mid-week profit-taking hits the sector. TXN (-3.4%), AMAT (-4.1%), LRCX (-3.9%), and NVDA (-3.2%) pull back.',
  'Thu Dec 3: Sharp rebound ahead of Friday expiration — AMD (+7.1%), LRCX (+5.9%), MU (+5.8%), and ASML (+4.3%) rally strongly.',
  'Fri Dec 4 (Expiration): Heavy sector-wide sell-off into the close! NVDA drops -7.8%, AVGO -7.8%, AMD -8.0%, and INTC -7.2%, triggering IV shock and wiping out late-week OTM calls.',
];

export const STOCKS = [
  {
    ticker: 'NVDA',
    company: 'NVIDIA',
    prices: [150.49, 152.55, 156.67, 151.72, 150.57, 138.81],
    baselineIV: 0.624,
    strikeStep: 2.5,
  },
  {
    ticker: 'TSM',
    company: 'TSMC',
    prices: [353.34, 365.37, 378.32, 370.61, 376.05, 358.41],
    baselineIV: 0.440,
    strikeStep: 5.0,
  },
  {
    ticker: 'AVGO',
    company: 'Broadcom',
    prices: [321.50, 324.30, 341.86, 340.36, 344.08, 317.18],
    baselineIV: 0.633,
    strikeStep: 5.0,
  },
  {
    ticker: 'MU',
    company: 'Micron',
    prices: [646.95, 690.46, 731.58, 719.51, 761.10, 727.08],
    baselineIV: 0.817,
    strikeStep: 10.0,
  },
  {
    ticker: 'AMD',
    company: 'AMD',
    prices: [424.54, 427.78, 463.70, 457.75, 490.43, 451.14],
    baselineIV: 0.640,
    strikeStep: 5.0,
  },
  {
    ticker: 'ASML',
    company: 'ASML',
    prices: [1325.82, 1316.13, 1332.50, 1311.45, 1368.22, 1323.35],
    baselineIV: 0.420,
    strikeStep: 10.0,
  },
  {
    ticker: 'INTC',
    company: 'Intel',
    prices: [57.40, 59.20, 62.54, 60.50, 63.06, 58.51],
    baselineIV: 0.580,
    strikeStep: 1.0,
  },
  {
    ticker: 'TXN',
    company: 'Texas Inst.',
    prices: [281.85, 284.44, 295.00, 284.85, 294.63, 282.19],
    baselineIV: 0.360,
    strikeStep: 5.0,
  },
  {
    ticker: 'AMAT',
    company: 'Applied Mat.',
    prices: [322.04, 331.63, 345.56, 331.23, 344.08, 321.60],
    baselineIV: 0.480,
    strikeStep: 5.0,
  },
  {
    ticker: 'LRCX',
    company: 'Lam Research',
    prices: [192.69, 198.08, 207.14, 199.11, 210.94, 196.50],
    baselineIV: 0.500,
    strikeStep: 2.5,
  },
];

export const STRATEGIES = {
  BULL_CALL: {
    id: 'BULL_CALL',
    label: 'Bull Call (Debit)',
    shortLabel: 'Bull Call',
    bias: 'Bull',
    type: 'DEBIT',
    optionType: 'CALL',
    goal: 'Stock closes above K_high on Friday. Max loss capped at net debit paid.',
  },
  BULL_PUT: {
    id: 'BULL_PUT',
    label: 'Bull Put (Credit)',
    shortLabel: 'Bull Put',
    bias: 'Bull',
    type: 'CREDIT',
    optionType: 'PUT',
    goal: 'Stock stays above K_high on Friday (wins even if sideways). Collects upfront credit.',
  },
  BEAR_PUT: {
    id: 'BEAR_PUT',
    label: 'Bear Put (Debit)',
    shortLabel: 'Bear Put',
    bias: 'Bear',
    type: 'DEBIT',
    optionType: 'PUT',
    goal: 'Stock drops below K_low on Friday. Max loss capped at net debit paid.',
  },
  BEAR_CALL: {
    id: 'BEAR_CALL',
    label: 'Bear Call (Credit)',
    shortLabel: 'Bear Call',
    bias: 'Bear',
    type: 'CREDIT',
    optionType: 'CALL',
    goal: 'Stock stays below K_low on Friday (wins even if sideways). Collects upfront credit.',
  },
};
