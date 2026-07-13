export type CurrencyCode = 'USD' | 'INR' | 'EUR' | 'GBP' | 'AUD' | 'CAD' | 'JPY' | 'CNY';

export type PaymentMethodId =
  | 'card'
  | 'upi'
  | 'paypal'
  | 'sepa'
  | 'apple_pay'
  | 'alipay'
  | 'wechat_pay'
  | 'konbini';

export type PaymentMethodOption = {
  id: PaymentMethodId;
  label: string;
  hint: string;
};

export type BillingProfile = {
  regionFamily: 'india' | 'europe' | 'north_america' | 'china' | 'japan' | 'global';
  countryCode: string;
  countryLabel: string;
  currencyCode: CurrencyCode;
  taxRate: number;
  paymentMethods: PaymentMethodOption[];
  defaultPaymentMethod: PaymentMethodId;
};

export const FX_FROM_USD: Record<CurrencyCode, number> = {
  USD: 1,
  INR: 83.2,
  EUR: 0.92,
  GBP: 0.79,
  AUD: 1.53,
  CAD: 1.35,
  JPY: 149.5,
  CNY: 7.2,
};

const COUNTRY_TO_CURRENCY: Record<string, CurrencyCode> = {
  IN: 'INR',
  US: 'USD',
  GB: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  JP: 'JPY',
  CN: 'CNY',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  PT: 'EUR',
  NL: 'EUR',
  IE: 'EUR',
};

const COUNTRY_LABELS: Record<string, string> = {
  IN: 'India',
  US: 'United States',
  CA: 'Canada',
  GB: 'United Kingdom',
  DE: 'Germany',
  FR: 'France',
  ES: 'Spain',
  IT: 'Italy',
  PT: 'Portugal',
  NL: 'Netherlands',
  IE: 'Ireland',
  JP: 'Japan',
  CN: 'China',
  AU: 'Australia',
};

const TAX_RATE_BY_COUNTRY: Record<string, number> = {
  IN: 0.18,
  GB: 0.2,
  DE: 0.19,
  FR: 0.2,
  ES: 0.21,
  IT: 0.22,
  PT: 0.23,
  NL: 0.21,
  IE: 0.23,
  AU: 0.1,
  JP: 0.1,
  CA: 0.13,
  US: 0.0,
  CN: 0.13,
};

const EUROPE_COUNTRIES = new Set(['DE', 'FR', 'ES', 'IT', 'PT', 'NL', 'IE', 'GB']);

const INDIA_METHODS: PaymentMethodOption[] = [
  { id: 'card', label: 'Card', hint: 'Visa / Mastercard / Amex' },
  { id: 'upi', label: 'UPI', hint: 'India instant payment' },
];

const EUROPE_METHODS: PaymentMethodOption[] = [
  { id: 'card', label: 'Card', hint: 'Visa / Mastercard / Amex' },
  { id: 'sepa', label: 'SEPA Direct Debit', hint: 'EU bank transfer rails' },
  { id: 'paypal', label: 'PayPal', hint: 'Pay with PayPal account' },
];

const NORTH_AMERICA_METHODS: PaymentMethodOption[] = [
  { id: 'card', label: 'Card', hint: 'Visa / Mastercard / Amex' },
  { id: 'paypal', label: 'PayPal', hint: 'Pay with PayPal account' },
  { id: 'apple_pay', label: 'Apple Pay', hint: 'Fast wallet checkout' },
];

const CHINA_METHODS: PaymentMethodOption[] = [
  { id: 'card', label: 'Card', hint: 'International cards supported' },
  { id: 'alipay', label: 'Alipay', hint: 'China wallet checkout' },
  { id: 'wechat_pay', label: 'WeChat Pay', hint: 'Scan to pay' },
];

const JAPAN_METHODS: PaymentMethodOption[] = [
  { id: 'card', label: 'Card', hint: 'Visa / Mastercard / JCB / Amex' },
  { id: 'konbini', label: 'Konbini', hint: 'Convenience store payment' },
  { id: 'paypal', label: 'PayPal', hint: 'Pay with PayPal account' },
];

const GLOBAL_METHODS: PaymentMethodOption[] = [
  { id: 'card', label: 'Card', hint: 'Global card checkout' },
  { id: 'paypal', label: 'PayPal', hint: 'Pay with PayPal account' },
];

export function normalizeCountryCode(value: unknown) {
  const safe = String(value || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(safe)) return '';
  if (safe === 'XX' || safe === 'ZZ' || safe === 'T1' || safe === 'A1') return '';
  return safe;
}

export function normalizeCurrencyCode(value: unknown): CurrencyCode | '' {
  const safe = String(value || '').trim().toUpperCase();
  if (
    safe === 'USD' ||
    safe === 'INR' ||
    safe === 'EUR' ||
    safe === 'GBP' ||
    safe === 'AUD' ||
    safe === 'CAD' ||
    safe === 'JPY' ||
    safe === 'CNY'
  ) {
    return safe;
  }
  return '';
}

export function detectRegionFromBrowser() {
  if (typeof navigator !== 'undefined') {
    const locales = [navigator.language, ...(navigator.languages || [])].filter(Boolean);
    for (const locale of locales) {
      const match = String(locale).match(/[-_]([A-Za-z]{2})$/);
      if (match?.[1]) return match[1].toUpperCase();
    }
  }

  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (timezone.includes('Kolkata')) return 'IN';
    if (timezone.includes('Tokyo')) return 'JP';
    if (timezone.includes('Shanghai') || timezone.includes('Hong_Kong')) return 'CN';
    if (timezone.includes('London')) return 'GB';
    if (timezone.includes('Berlin') || timezone.includes('Paris') || timezone.includes('Madrid')) return 'DE';
    if (timezone.includes('Toronto') || timezone.includes('Vancouver')) return 'CA';
    if (timezone.includes('Sydney')) return 'AU';
  } catch {
    // Ignore locale detection failures.
  }

  return 'US';
}

function getCountryLabel(countryCode: string) {
  return COUNTRY_LABELS[countryCode] || countryCode || 'United States';
}

function getTaxRate(countryCode: string) {
  return TAX_RATE_BY_COUNTRY[countryCode] || 0;
}

function inferRegionFamily(countryCode: string): BillingProfile['regionFamily'] {
  if (countryCode === 'IN') return 'india';
  if (countryCode === 'US' || countryCode === 'CA') return 'north_america';
  if (countryCode === 'JP') return 'japan';
  if (countryCode === 'CN') return 'china';
  if (EUROPE_COUNTRIES.has(countryCode)) return 'europe';
  return 'global';
}

function methodsByRegion(regionFamily: BillingProfile['regionFamily']) {
  if (regionFamily === 'india') return INDIA_METHODS;
  if (regionFamily === 'north_america') return NORTH_AMERICA_METHODS;
  if (regionFamily === 'europe') return EUROPE_METHODS;
  if (regionFamily === 'china') return CHINA_METHODS;
  if (regionFamily === 'japan') return JAPAN_METHODS;
  return GLOBAL_METHODS;
}

export function resolveBillingProfile(input: {
  countryCode?: unknown;
  currencyCode?: unknown;
}): BillingProfile {
  const resolvedCountry = normalizeCountryCode(input.countryCode) || detectRegionFromBrowser() || 'US';
  const resolvedRegion = inferRegionFamily(resolvedCountry);
  const methods = methodsByRegion(resolvedRegion);
  const detectedCurrency = normalizeCurrencyCode(input.currencyCode);
  const currencyCode = detectedCurrency || COUNTRY_TO_CURRENCY[resolvedCountry] || 'USD';

  return {
    regionFamily: resolvedRegion,
    countryCode: resolvedCountry,
    countryLabel: getCountryLabel(resolvedCountry),
    currencyCode,
    taxRate: getTaxRate(resolvedCountry),
    paymentMethods: methods,
    defaultPaymentMethod: methods[0]?.id || 'card',
  };
}
