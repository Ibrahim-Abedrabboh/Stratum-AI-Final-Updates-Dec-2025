/**
 * Interface copy, looked up by its English text.
 *
 * `tx('Save changes')` returns the Arabic copy when Arabic is active and the
 * dictionary has it, and the English text otherwise, so a missing entry never
 * shows a raw key. Keyed copy (`t('settings.theme')`) keeps using i18next.
 *
 * Module-level labels stay in English and are translated where they render
 * (`tx(item.label)`), so comparisons and API payloads never change with the
 * language. Values that are not strings pass through untouched.
 */
import i18next from 'i18next';

type Dictionary = Record<string, string>;
export type TxValues = Record<string, unknown>;

let arabic: Dictionary | null = null;
let loading: Promise<void> | null = null;

export const isArabic = (language: string | undefined = i18next.language): boolean =>
  language?.split('-')[0] === 'ar';

/** Fetch the Arabic dictionary once. It is a separate chunk, so English users never download it. */
export function loadArabic(): Promise<void> {
  loading ??= import('./locales/ar/ui.json').then(
    (module) => {
      arabic = module.default as Dictionary;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    }
  );
  return loading;
}

export const arabicReady = (): boolean => arabic !== null;

const fill = (template: string, values?: TxValues): string =>
  values
    ? template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
        const value = values[name];
        // Match what React renders for these inside JSX: nothing.
        return value === null || value === undefined || typeof value === 'boolean'
          ? ''
          : String(value);
      })
    : template;

/**
 * Figures that carry a sign, currency or unit: +3.2%, $100K, 4.2x. Dates, phone
 * numbers and plain counts read correctly without help and are left alone.
 */
const FIGURE =
  /(?<![\w\-/.:,])(?=[+\-−$€£]|[\d.,]+[KMBkx×%+])[+\-−]?[$€£]?\d[\d.,]*(?:[KMBkx×%+]+)?(?![\w\-/:])/g;

/**
 * Right-to-left text reorders such figures ("+3.2%" is drawn as "3.2%+").
 * Invisible isolate marks keep each one in one piece.
 */
const keepFigures = (text: string): string => text.replace(FIGURE, '\u2066$&\u2069');

const lookup = (text: string): string => {
  if (!arabic || !isArabic()) return text;
  return Object.prototype.hasOwnProperty.call(arabic, text) ? arabic[text] : text;
};

export function tx(text: string, values?: TxValues): string;
export function tx<T>(value: T): T;
export function tx(value: unknown, values?: TxValues): unknown {
  if (typeof value !== 'string') return value;
  const text = fill(lookup(value), values);
  return isArabic() ? keepFigures(text) : text;
}

/**
 * Locale for dates: Arabic month and day names with Western digits, matching
 * the rest of the dashboard's figures. Outside Arabic, `fallback` is unchanged.
 */
export function dateLocale(fallback?: Intl.LocalesArgument): Intl.LocalesArgument {
  return isArabic() ? 'ar-u-nu-latn' : fallback;
}

/**
 * The sign in front of a figure ('+', '-' or '' when the number carries its
 * own). In right-to-left text a bare "+3.2%" is drawn as "3.2%+"; an invisible
 * left-to-right mark keeps the figure in order.
 */
export const ltrSign = (sign: string): string => (isArabic() ? `\u200e${sign}` : sign);
