export const PRESETS = [
  { id: 'us100', name: 'All US stocks', w: { MKT: 1 } },
  { id: 's6040', name: '60/40 stocks/bonds', w: { MKT: 0.6, BOND10: 0.4 } },
  { id: 'cons', name: 'Conservative 30/60/10', w: { MKT: 0.3, BOND10: 0.6, CASH: 0.1 } },
  { id: 'tech', name: 'Tech sector only', w: { BusEq: 1 } },
  { id: 'energy', name: 'Energy sector only', w: { Enrgy: 1 } },
  { id: 'defensive', name: 'Defensive sectors', w: { Utils: 0.35, NoDur: 0.35, Hlth: 0.3 } },
  { id: 'ew12', name: 'Equal-weight 12 industries', w: Object.fromEntries(['NoDur', 'Durbl', 'Manuf', 'Enrgy', 'Chems', 'BusEq', 'Telcm', 'Utils', 'Shops', 'Hlth', 'Money', 'Other'].map((k) => [k, 1 / 12])) },
  { id: 'bonds', name: '10-year Treasuries only', w: { BOND10: 1 } },
];
