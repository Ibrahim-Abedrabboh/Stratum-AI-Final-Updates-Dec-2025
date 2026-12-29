/** Every tour string exists in English and Arabic. */
import { describe, expect, it } from 'vitest';
import ar from '@/i18n/locales/ar/translation.json';
import en from '@/i18n/locales/en/translation.json';
import { getAllTours } from './tours';

const lookup = (tree: unknown, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], tree);

describe('tour copy', () => {
  it.each(getAllTours().map((tour) => [tour.id, tour] as const))(
    '%s has English and Arabic copy',
    (_id, tour) => {
      const keys = [tour.nameKey, tour.descriptionKey, ...tour.steps.map((s) => s.contentKey)];
      for (const key of keys) {
        expect(lookup(en, key), key).toEqual(expect.any(String));
        expect(lookup(ar, key), key).toMatch(/[\u0600-\u06FF]/);
      }
    }
  );
});
