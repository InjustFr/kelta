export const LOCALES = ['en', 'fr', 'de'] as const;
export type Locale = (typeof LOCALES)[number];
export type Plural = { one: string; other: string };
export type Catalog = Record<string, string | Plural>;
type Params = Record<string, string | number>;

const LOADERS: Record<Exclude<Locale, 'en'>, () => Promise<{ default: Catalog }>> = {
  fr: () => import('./fr.json'),
  de: () => import('./de.json'),
};

function isLocale(v: unknown): v is Locale {
  return LOCALES.includes(v as Locale);
}

export function osLocale(): Locale {
  const lang = typeof navigator === 'undefined' ? 'en' : navigator.language.slice(0, 2).toLowerCase();
  return isLocale(lang) ? lang : 'en';
}

let current = $state<Locale>('en');
let catalog = $state.raw<Catalog>({});
let pending = 0;

export function locale(): Locale {
  return current;
}

export async function setLocale(pref: string | null | undefined): Promise<void> {
  const next = isLocale(pref) ? pref : osLocale();
  const seq = ++pending;
  const loaded = next === 'en' ? {} : (await LOADERS[next]()).default;
  if (seq !== pending) return;
  current = next;
  catalog = loaded;
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function t(key: string, params?: Params): string {
  const v = catalog[key];
  return fill(typeof v === 'string' ? v : key, params);
}

export function tn(one: string, other: string, n: number, params?: Params): string {
  const v = catalog[other];
  const forms = typeof v === 'object' ? v : { one, other };
  const form = new Intl.PluralRules(current).select(n) === 'one' ? forms.one : forms.other;
  return fill(form, { n, ...params });
}

export function msg<S extends string>(key: S): S {
  return key;
}

export function formatDate(d: Date | number, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(current, opts).format(d);
}
