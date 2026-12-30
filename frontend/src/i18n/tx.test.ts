import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18next from 'i18next';
import { docArticles } from '../views/pages/resources/docs/registry';
import ui from './locales/ar/ui.json';
import { dateLocale, isArabic, loadArabic, tx } from './tx';

const dictionary = ui as Record<string, string>;
const SOURCES = import.meta.glob<string>(['../**/*.tsx', '!../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

const unquote = (literal: string) => literal.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
const placeholders = (text: string) => new Set(text.match(/\{\{\w+\}\}/g) ?? []);

describe('Arabic interface copy', () => {
  it('has an entry for every literal passed to tx()', () => {
    const missing = Object.entries(SOURCES).flatMap(([file, source]) =>
      [...source.matchAll(/\btx\(\s*'((?:[^'\\]|\\.)*)'/g)]
        .map((match) => unquote(match[1]))
        .filter((text) => !Object.prototype.hasOwnProperty.call(dictionary, text))
        .map((text) => `${file}: ${text}`)
    );
    expect(missing).toEqual([]);
  });

  it('covers every help article', () => {
    const missing = Object.values(docArticles).flatMap((article) =>
      [
        article.title,
        article.category,
        article.description,
        article.readTime,
        ...article.blocks.flatMap((block) => [
          'title' in block ? block.title : undefined,
          'text' in block ? block.text : undefined,
          ...('items' in block ? block.items : []),
        ]),
      ].filter((text) => text && !Object.prototype.hasOwnProperty.call(dictionary, text))
    );
    expect(missing).toEqual([]);
  });

  it('keeps every placeholder except the English plural endings', () => {
    const broken = Object.entries(dictionary).filter(([english, arabic]) => {
      const from = placeholders(english);
      const to = placeholders(arabic);
      return (
        [...to].some((name) => !from.has(name)) ||
        [...from].some((name) => !to.has(name) && !/^\{\{s\d*\}\}$/.test(name))
      );
    });
    expect(broken).toEqual([]);
  });
});

describe('tx', () => {
  beforeAll(async () => {
    await i18next.init({ lng: 'en', resources: {} });
    await loadArabic();
  });
  afterEach(() => i18next.changeLanguage('en'));

  it('returns English, with values filled in, outside Arabic', () => {
    expect(tx('Save')).toBe('Save');
    expect(tx('{{count}} of {{total}}', { count: 0, total: null })).toBe('0 of ');
    expect(dateLocale()).toBeUndefined();
  });

  it('returns Arabic for ar and for regional codes such as ar-SA', async () => {
    for (const language of ['ar', 'ar-SA']) {
      await i18next.changeLanguage(language);
      expect(isArabic()).toBe(true);
      expect(tx('Cancel')).toBe('إلغاء');
      expect(new Date(2026, 0, 5).toLocaleDateString(dateLocale(), { month: 'long' })).toBe(
        'يناير'
      );
    }
  });

  it('keeps signed and currency figures in one piece in Arabic only', async () => {
    expect(tx('+3.2%')).toBe('+3.2%');
    await i18next.changeLanguage('ar');
    for (const figure of ['+3.2%', '-0.7%', '4.2×', '$100K', '$1,499']) {
      expect(tx(figure)).toBe(`\u2066${figure}\u2069`);
    }
    for (const plain of ['2026-01-15', '+971-50-123', '12', '2/3', 'user-4x']) {
      expect(tx(plain)).toBe(plain);
    }
  });

  it('leaves unknown text and non-strings alone', async () => {
    await i18next.changeLanguage('ar');
    expect(tx('A campaign a customer named')).toBe('A campaign a customer named');
    expect(tx('constructor')).toBe('constructor');
    expect(tx(42)).toBe(42);
    expect(tx(undefined)).toBeUndefined();
  });
});
