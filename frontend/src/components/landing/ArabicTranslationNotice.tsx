/**
 * Shown at the top of the legal pages in Arabic only: the English text is the
 * one that governs.
 */
import { isArabic } from '@/i18n/tx';

export function ArabicTranslationNotice() {
  if (!isArabic()) return null;
  return (
    <p className="rounded-xl border border-accent/30 bg-accent/10 p-4 text-body text-foreground/90">
      هذه ترجمة عربية مقدَّمة للتيسير. وعند وجود أي اختلاف بينها وبين النص الإنجليزي، يُعتمد النص الإنجليزي.
    </p>
  );
}
