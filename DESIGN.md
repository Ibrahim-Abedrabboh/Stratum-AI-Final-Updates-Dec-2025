---
version: alpha
name: Stratum AI
description: Master design system for Stratum AI. Warm cream or ink pages, one ember accent, one typeface, heavy condensed headlines on public pages and calm, dense screens in the product.
colors:
  primary: "#FF5A1F"
  primary-hover: "#FF8A4A"
  on-primary: "#140C0B"
  accent-text: "#B5340C"
  accent-on-dark: "#FF8A4A"
  paper: "#F5EEE3"
  paper-deep: "#EBE1D1"
  paper-edge: "#DCCDB6"
  card: "#FFFAF1"
  white: "#FFFFFF"
  ink: "#140C0B"
  ink-soft: "#43342F"
  muted: "#6B5D54"
  line: "rgba(20, 12, 11, 0.14)"
  night: "#0B0B0B"
  night-card: "#141414"
  night-line: "rgba(246, 239, 230, 0.14)"
  on-dark: "#F6EFE6"
  muted-on-dark: "#A39A92"
  pass: "#046C4E"
  hold: "#92400E"
  block: "#B91C1C"
  pass-on-dark: "#10B981"
  hold-on-dark: "#F59E0B"
  block-on-dark: "#EF4444"
  whatsapp: "#17834A"
typography:
  hero:
    fontFamily: Bricolage Grotesque
    fontSize: 129.6px
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: -0.02em
    fontVariation: '"wdth" 75'
  display-xl:
    fontFamily: Bricolage Grotesque
    fontSize: 105px
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: -0.015em
    fontVariation: '"wdth" 75'
  display-lg:
    fontFamily: Bricolage Grotesque
    fontSize: 80px
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: -0.015em
    fontVariation: '"wdth" 75'
  display-md:
    fontFamily: Bricolage Grotesque
    fontSize: 49px
    fontWeight: 800
    lineHeight: 0.86
    letterSpacing: -0.015em
    fontVariation: '"wdth" 75'
  page-title:
    fontFamily: Bricolage Grotesque
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  section-title:
    fontFamily: Bricolage Grotesque
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: -0.01em
  card-title:
    fontFamily: Bricolage Grotesque
    fontSize: 17px
    fontWeight: 600
    lineHeight: 1.2
    fontVariation: '"wdth" 90'
  metric-lg:
    fontFamily: Bricolage Grotesque
    fontSize: 54px
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: -0.01em
    fontFeature: '"tnum"'
    fontVariation: '"wdth" 75'
  metric:
    fontFamily: Bricolage Grotesque
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: -0.02em
    fontFeature: '"tnum"'
  lead:
    fontFamily: Bricolage Grotesque
    fontSize: 16.5px
    fontWeight: 400
    lineHeight: 1.5
  body:
    fontFamily: Bricolage Grotesque
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Bricolage Grotesque
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.55
  table:
    fontFamily: Bricolage Grotesque
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
    fontFeature: '"tnum"'
  button:
    fontFamily: Bricolage Grotesque
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.5
  nav:
    fontFamily: Bricolage Grotesque
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.5
  eyebrow:
    fontFamily: Bricolage Grotesque
    fontSize: 12.5px
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: 0.14em
rounded:
  sm: 14px
  card: 18px
  tile: 34px
  section: 57px
  pill: 52px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  gutter-mobile: 16px
  gutter-desktop: 46px
  section-head: 56px
  section-mobile: 80px
  section-desktop: 130px
motion:
  hover:
    duration: 300ms
    timingFunction: ease
  reveal:
    duration: 600ms
    timingFunction: cubic-bezier(0.16, 1, 0.3, 1)
components:
  page:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  page-dark:
    backgroundColor: "{colors.night}"
    textColor: "{colors.on-dark}"
    typography: "{typography.body}"
  nav-bar:
    backgroundColor: "{colors.night-card}"
    textColor: "{colors.on-dark}"
    typography: "{typography.nav}"
    rounded: "{rounded.section}"
    height: 62px
  hero:
    backgroundColor: "{colors.night}"
    textColor: "{colors.white}"
    typography: "{typography.hero}"
    rounded: "{rounded.section}"
  hero-accent-line:
    backgroundColor: "{colors.night}"
    textColor: "{colors.primary}"
    typography: "{typography.hero}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    height: 52px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.on-primary}"
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    height: 52px
  button-app:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.pill}"
    height: 36px
  button-danger:
    backgroundColor: "{colors.block}"
    textColor: "{colors.white}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
  section-title-xl:
    textColor: "{colors.ink}"
    typography: "{typography.display-xl}"
    padding: "{spacing.section-head}"
  section-title-lg:
    textColor: "{colors.ink}"
    typography: "{typography.display-lg}"
  section-title-md:
    textColor: "{colors.ink}"
    typography: "{typography.display-md}"
  app-page-title:
    textColor: "{colors.ink}"
    typography: "{typography.page-title}"
  app-section-title:
    textColor: "{colors.ink}"
    typography: "{typography.section-title}"
  section-eyebrow:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.accent-text}"
    typography: "{typography.eyebrow}"
  eyebrow-dark:
    backgroundColor: "{colors.night}"
    textColor: "{colors.accent-on-dark}"
    typography: "{typography.eyebrow}"
  lead-text:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-soft}"
    typography: "{typography.lead}"
  caption-text:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.muted}"
  caption-dark:
    backgroundColor: "{colors.night}"
    textColor: "{colors.muted-on-dark}"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "{spacing.lg}"
  card-dark:
    backgroundColor: "{colors.night-card}"
    textColor: "{colors.on-dark}"
    rounded: "{rounded.card}"
    padding: "{spacing.lg}"
  card-title:
    textColor: "{colors.ink}"
    typography: "{typography.card-title}"
  kpi-value:
    textColor: "{colors.ink}"
    typography: "{typography.metric}"
  kpi-value-lead:
    textColor: "{colors.ink}"
    typography: "{typography.metric-lg}"
  data-table:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.table}"
    rounded: "{rounded.card}"
  feature-tile:
    backgroundColor: "{colors.night-card}"
    textColor: "{colors.white}"
    rounded: "{rounded.tile}"
    padding: "{spacing.lg}"
  product-screen:
    backgroundColor: "{colors.paper-deep}"
    rounded: "{rounded.tile}"
  status-pass:
    backgroundColor: "{colors.card}"
    textColor: "{colors.pass}"
    rounded: "{rounded.full}"
  status-hold:
    backgroundColor: "{colors.card}"
    textColor: "{colors.hold}"
    rounded: "{rounded.full}"
  status-block:
    backgroundColor: "{colors.card}"
    textColor: "{colors.block}"
    rounded: "{rounded.full}"
  status-pass-dark:
    backgroundColor: "{colors.night-card}"
    textColor: "{colors.pass-on-dark}"
    rounded: "{rounded.full}"
  status-hold-dark:
    backgroundColor: "{colors.night-card}"
    textColor: "{colors.hold-on-dark}"
    rounded: "{rounded.full}"
  status-block-dark:
    backgroundColor: "{colors.night-card}"
    textColor: "{colors.block-on-dark}"
    rounded: "{rounded.full}"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    height: 38px
  divider:
    backgroundColor: "{colors.line}"
    height: 1px
  divider-dark:
    backgroundColor: "{colors.night-line}"
    height: 1px
  quiet-fill:
    backgroundColor: "{colors.paper-edge}"
    textColor: "{colors.ink}"
  footer:
    backgroundColor: "{colors.night}"
    textColor: "{colors.on-dark}"
    rounded: "{rounded.section}"
  whatsapp-button:
    backgroundColor: "{colors.whatsapp}"
    textColor: "{colors.white}"
    rounded: "{rounded.full}"
---

# Stratum AI

This is the master design file for Stratum AI: the public website, sign-in, the product, the client portal, the console, emails and documents. It replaces every earlier design document. Follow it when you add or change anything a person sees.

**Where the code is today.** The app uses this file's colours and typeface. The public pages follow it too. The primitives and older product screens are still moving over; see [Moving the app](#moving-the-app).

- Use the semantic tokens (`bg-card`, `text-foreground`, `text-primary`), the shared primitives and the `Logo` component.
- `bg-primary` is bright ember. `text-primary` and the status text classes use darker values on light pages so words stay readable. Both come from `frontend/src/index.css`.
- Don't type hex values or a font name into a page.

When this file and the code disagree on the look, this file says where to go. For how something behaves, the code and its tests win.

## Overview

Stratum AI is a revenue operating system with Trust-Gated Autopilot. It acts on ad accounts only when the data can be trusted, and it says so when it can't. The design should feel like a calm expert: clear about what is happening, honest about what is not known.

- **Warm:** cream pages or ink pages, dark brown-black or cream text. Never cold grey.
- **Confident:** very large, condensed, uppercase headlines on public pages. Few words.
- **Calm:** one typeface and one accent colour. Data and status bring the rest of the colour.
- **Honest:** the score, its source, its age and what is blocked are easy to find.

Public pages lead with the outcome, then show the product, then the details. Product screens lead with what needs a decision, then the evidence, then the history.

## Colors

| Role | Token | Use |
|---|---|---|
| Ember | `primary` | Main action, logo, eyebrow dot, active marker |
| Light ember | `primary-hover` | Hover on ember |
| Text on ember | `on-primary` | Always ink, never white |
| Ember for text | `accent-text` | Links, eyebrows and other ember words on light pages |
| Ember on dark | `accent-on-dark` | Small ember words on ink pages |
| Cream | `paper` | Page background, light theme |
| Deeper cream | `paper-deep` | Behind product images, chips |
| Cream edge | `paper-edge` | Deepest cream, for quiet fills |
| Card cream | `card` | Cards, tables, inputs |
| Ink | `ink` | Text, dark buttons |
| Soft ink | `ink-soft` | Lead paragraphs |
| Muted | `muted` | Captions, axis labels |
| Line | `line` | Hairlines and outlines |
| Night | `night` | Page background in the dark theme, hero, footer |
| Night card | `night-card` | Cards and menu bar on dark |
| Text on dark | `on-dark` | Text on night |
| Pass, Hold, Block | `pass`, `hold`, `block` | Trust Gate and health status only |
| WhatsApp green | `whatsapp` | WhatsApp actions only |

- Ember means "act" or "this is where you are". Don't use it as decoration.
- **Red is never the brand accent.** Red means blocked, unhealthy or destructive.
- White on ember is 3.1:1, below the 4.5:1 minimum for normal text. Ink on ember is 6.2:1.
- Ember text on cream is 2.7:1. Use `accent-text` (5.3:1) for words and keep ember for shapes and very large headlines on dark.
- Status never relies on colour alone. Always show the word or an icon too.
- Ad platform colours (Meta, Google, TikTok, Snapchat) appear only on that platform's badge or chart series.

### Light and dark

Both themes are complete designs. People can choose light, dark or their system setting.

| Part | Light | Dark |
|---|---|---|
| Page | `paper` | `night` |
| Card | `card` | `night-card` |
| Text | `ink` | `on-dark` |
| Caption | `muted` | `muted-on-dark` |
| Line | `line` | `night-line` |
| Ember words | `accent-text` | `accent-on-dark` |
| Status | `pass`, `hold`, `block` | `pass-on-dark`, `hold-on-dark`, `block-on-dark` |

## Typography

One family: **Bricolage Grotesque** (SIL Open Font License), loaded with its width axis. Contrast comes from width and weight, not from a second font.

- **Public headlines:** weight 800, width 75, uppercase, line height 0.86.
- **Product titles:** weight 600 to 700, width 100, sentence case. Never condensed uppercase inside the product.
- **Card names:** weight 600, width 90, sentence case.
- **Everything else:** width 100, weights 400 to 700.
- **Numbers:** turn on tabular figures (`font-variant-numeric: tabular-nums`) in tables, KPIs and anything that updates, so columns line up.
- **Code:** API keys, SQL and code samples use the system monospaced font (`font-code`, or a `<code>` or `<pre>` element). It is the only exception.
- **Eyebrows:** 12.5px, uppercase, wide spacing, with a 9px ember dot before them.

Public headline tokens are the sizes at 1440px. Make them fluid:

| Level | CSS size | At 390px |
|---|---|---|
| Hero | `clamp(50px, min(9vw, 19svh), 210px)` | 50px |
| Extra large | `clamp(48px, 7.3vw, 110px)` | 48px |
| Large | `clamp(38px, 5.6vw, 96px)` | 38px |
| Medium | `clamp(28px, 3.4vw, 54px)` | 28px |
| Lead | `clamp(15px, 1.15vw, 18px)` | 15px |

Keep lead text to about 42 characters a line.

### Arabic

Arabic is a full language of the product, not a later step. Bricolage Grotesque has no Arabic letters, so Arabic text uses **Cairo**, already loaded.

- No uppercase, no condensed width and no negative letter spacing in Arabic.
- Give Arabic headlines a line height of at least 1.2.
- Mirror the layout. Use `ms-`, `me-`, `ps-`, `pe-`, `start-` and `end-`, and add `rtl-flip` to back and next arrows.
- The logo, product names, plan names and platform names stay in Latin letters and are not mirrored.

## Layout

**Spacing scale.** The Tailwind scale in this project is not the default one:

| Step | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Size | 4px | 8px | 12px | 16px | 24px | 32px | 48px | 64px | 96px | 128px |

So `h-9` is 96px and `h-10` is 128px. Give buttons and inputs their height with padding (`px-4 py-2`), and use `w-7 h-7` for icon boxes.

**Public pages**

- Side margin: `clamp(16px, 3.2vw, 52px)`.
- Space above a section: `clamp(80px, 9vw, 150px)`.
- Section head: eyebrow and headline at the start, a short lead or arrows at the end.
- Features: one large tile beside smaller ones, not equal boxes.
- Alternate night and cream sections to give a long page rhythm.

**Product screens**

- Page header first: title, one line that states the decision, actions at the end. "6 active · 2 held by trust gate" helps. "Manage your campaigns" doesn't.
- Put what needs attention above what is only information.
- Cards sit in a grid with 12px to 16px gaps and at least 24px inside.
- Dense is fine; crowded is not. Remove a border before you remove space.

**Every screen** works at 390px, 768px and 1440px without sideways scrolling. Tab bars scroll inside themselves, button rows wrap, and wide tables scroll inside their card.

## Elevation & Depth

Depth comes from colour, not from shadows.

- Outlines are inset hairlines: `inset 0 0 0 1px` in the line colour, or 1.5px for a stronger edge.
- Only things that float have a shadow: the public menu bar, drawers, dialogs, menus and the assistant buttons.
- The ember glow marks one card on a screen: the one that most needs attention.
- Text on an image needs a dark gradient behind it.

## Shapes

- Buttons, badges, chips, filters and status are full pills.
- Cards and tables: 18px corners. Inputs and thumbnails: 14px.
- Public feature tiles: `clamp(22px, 2.4vw, 38px)`.
- Public night sections have very large corners, about 57px on desktop. The hero rounds at the bottom and the footer at the top.
- The slanted slab belongs to the logo. Don't use it as a pattern or a button shape.

## Motion

- **Hover:** 0.3s colour change.
- **Reveal:** 0.6s with `cubic-bezier(.16, 1, .3, 1)`, on public pages only.
- **Product screens:** motion shows a change, such as a row arriving or a drawer opening. No entrance animations on data.
- **Loading:** use skeletons shaped like the content. Never show a made-up number while waiting.
- Always support `prefers-reduced-motion`. A screen must make sense with no motion at all.

## Voice & Content Strategy

- **Public headlines:** two to four words. "Trust, then act", "Know why", "Spend with proof".
- **Leads:** one or two short sentences that name the benefit for the advertiser.
- **Buttons:** a verb and an object: "Connect account", "Review 2 holds", "Save thresholds".
- **Trust Gate:** always PASS, HOLD or BLOCK, with the reason beside it. Never soften a BLOCK.
- **Missing data:** say "No data yet" or show a dash. Zero means a measured zero.
- **Sample data:** label it, everywhere, every time.
- **Results:** never say "saved" or "sent" unless it was. If it failed, say what to do next.
- **Proof:** no invented customers, quotes, logos or figures. Show social proof only when it is real and approved.
- **Money:** show the currency. Two decimals for most, three for KWD, BHD and JOD. Compact figures (`$24.8K`) in KPIs, full figures in tables.
- **Attribution:** say whose number it is. "Meta reports 3.2x ROAS" is not the same as "ROAS is 3.2x".
- **Both languages:** write the English and Arabic together. Arabic is written, not translated word for word.

## Components

Use the shared primitives in `frontend/src/components/primitives/` before building anything new.

- **Logo (`Logo`, `LogoMark`):** three rising slabs with the "Stratum AI" wordmark. 32px high in headers. Keep clear space of one slab height on every side. The top slab and "AI" are always ember. Don't redraw it, tilt it, outline it, add an effect or place it on a photo.
- **Public menu bar:** a floating night pill, 62px high, with cream links. The current page is ember.
- **Main call to action:** ember pill with ink text and an arrow. One per screen.
- **Second action:** ink pill on light, outlined pill on dark.
- **App button:** the same pill at 36px. One ember button per view; the rest are outlined.
- **Card (`Card`):** unpadded by design. Add `p-5` or `p-6`, or use `Card.Header` and `Card.Body`.
- **KPI (`KPI`):** label, value, change, status. Say what the change is compared with.
- **Status (`StatusPill`):** a coloured dot and a word. For health and gate states only.
- **Platform badge (`PlatformLogo`):** the platform's own logo and colours, with its name beside it. Never recolour it to match the theme.
- **Table (`DataTable`):** numbers aligned to the end with tabular figures, and its own loading, empty and error states.
- **Confirming risky actions (`ConfirmDrawer`):** show what will change and how much spend it affects before the confirm button. Destructive confirms are red, never ember.
- **Sidebar (`Sidebar`):** grouped links. The current page has an ember marker and a quiet fill.
- **Form fields:** 38px high, label above, error below in `block` with the fix.
- **WhatsApp:** green is for WhatsApp actions only.
- **Keyboard focus:** a 2px ember outline, 3px away. Use ink on ember surfaces.

### Imagery

- Lead with the real product. Show real screens with labelled sample data.
- Frame screens on `paper-deep` or `night` with 34px corners, large enough to read.
- No stock photos of people pointing at charts, robots, glowing brains or circuit patterns.
- Never show a customer's data without written permission.

## Do's and Don'ts

**Do**

- Use tokens and primitives, not new hex values.
- Keep one ember main action on each screen.
- Show the score, its age and its reason together.
- Check every screen in light and dark, English and Arabic, at 390px and 1440px, and with the keyboard.

**Don't**

- Put white text on ember.
- Add a second typeface for Latin text, except the monospaced one for code.
- Use condensed uppercase inside the product, or in Arabic.
- Put shadows on cards that don't float.
- Use red, amber or green for anything but status.
- Bring back the old pink, purple or gold themes.

## Moving the app

Do this in separate, reviewed changes. Each one covers light, dark, English and Arabic.

1. **Tokens:** done.
2. **Type:** done. Older static pages in `frontend/public/`, other than `landing.html`, still load their own fonts.
3. **Primitives:** buttons, cards, KPI, table, status and sidebar.
4. **Public pages:** done. Build them from `frontend/src/components/landing/marketing.tsx`, `PageLayout` and the `mkt-` classes in `frontend/src/index.css`.
5. **Product screens:** views that don't use the primitives yet.

### Known issues in the live design

These are in the app now. Fix them rather than copy them.

1. Many older screens hard-code greys and greens (`text-gray-400`, `text-green-500`) that are hard to read on cream.
2. The console Users page is styled for dark only, so its heading nearly disappears in light.
3. CMS screens still use purple for buttons, toggles and loaders.
4. Several older static pages in `frontend/public/` have their own fonts, colours and text logos. No route uses `landing-ar.html` any more; `/ar` opens the home page in Arabic.
5. `frontend/src/components/common/SEO.tsx` points to `/og-image.png`, which doesn't exist, so shared links may have no picture.
6. Case studies, About, plan pages, solution pages, Status and `landing.html` still show customers, quotes, results or uptime figures that nobody has confirmed. Replace or remove them.
