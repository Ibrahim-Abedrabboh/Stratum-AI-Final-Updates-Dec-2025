# Stratum Frontend Guide

Follow the root project guide and `.claude/rules/frontend.md`. Checkout or subscription UI must also follow `.claude/rules/paddle-billing.md`.

This directory is the React/Vite client. Reuse shared clients, query hooks, stores, primitives, and theme tokens. Keep types, loading/error/empty states, bilingual copy, RTL, accessibility, and responsive behavior aligned.

Run lint, TypeScript, focused tests, build, and relevant Playwright checks before handoff.

## Interface copy and Arabic

- Wrap visible text in `tx('English text')` from `@/i18n/tx`, and add the Arabic to `src/i18n/locales/ar/ui.json` under the same English text. `src/i18n/tx.test.ts` fails when an entry is missing. Keep whole sentences together with `{{placeholders}}` instead of joining pieces.
- Leave module-level labels in English and translate where they render: `{tx(item.label)}`. Never pass `tx()` output to the API, storage, or a comparison, and do not wrap names customers type.
- Screens already using `t('key')` keep both `translation.json` files in step.
- Use `ms-/me-/ps-/pe-/start-/end-/text-start/text-end`, not left/right classes. Add `rtl-flip` to back/next arrows, `dateLocale()` to date formatting, and `ltrSign()` to a separate `+`/`-`.
- Product, plan, and platform names stay in Latin letters. When legal text changes, update its Arabic in the same change; the legal pages state that the English text governs.
