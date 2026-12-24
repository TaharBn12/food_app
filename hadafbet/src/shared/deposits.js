/** Payment methods and limits of deposit.html. Shared by the server and the browser. */
export const CURRENCIES = {
  DZD: { label: 'د.ج', min: 500, max: 30_000, quick: [800, 900, 1000, 2000, 5000] },
  USD: { label: '$', min: 5, max: 200, quick: [10, 20, 30, 50, 100] },
};

export const DEPOSIT_METHODS = [
  { name: 'Baridi Mob', currency: 'DZD' },
  { name: 'RedotPay', currency: 'USD' },
  { name: 'Binance Pay', currency: 'DZD' },
  { name: 'Bybit Pay', currency: 'DZD' },
  { name: 'SahlaPay', currency: 'DZD' },
  { name: 'Tether on BSC', currency: 'USD' },
  { name: 'Tether on Tron', currency: 'USD' },
];

export const methodSpec = (name) => DEPOSIT_METHODS.find((m) => m.name === name);

/** Points (in hundredths) an approved deposit adds, per whole unit of the currency. */
export const DEPOSIT_RATES = { DZD: 10, USD: 2_000 };
export const depositPoints = (amount, currency) => Math.round((amount / 100) * DEPOSIT_RATES[currency]) * 100;
