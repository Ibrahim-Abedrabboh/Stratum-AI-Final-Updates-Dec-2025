import type { UnsavedText } from '@/hooks/useUnsavedText';
import { dateLocale, tx } from '@/i18n/tx';

/** Says that unsaved text was brought back, and offers the saved version instead. */
export function UnsavedTextNotice({ unsaved }: { unsaved: UnsavedText }) {
  if (!unsaved.restoredAt) return null;
  const time = new Date(unsaved.restoredAt).toLocaleString(dateLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
    >
      <span>{tx('We brought back your unsaved text from {{time}}. It is not saved yet.', { time })}</span>
      <button
        type="button"
        onClick={unsaved.discard}
        className="font-medium underline underline-offset-2 hover:text-white"
      >
        {tx('Discard it')}
      </button>
    </div>
  );
}
