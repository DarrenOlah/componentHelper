# CLAUDE.md

Guidance for working in this repo.

## What this is

**Component Helper** — a Vite + React + TypeScript + Tailwind app that generates
copy-paste HTML/CSS snippets for DNN (DotNetNuke) Text/HTML modules. It mirrors
the architecture of the sister `heroHelper` repo. It's a *multi-tool* app; the
tools today are the **Drawer** (`#/drawer`), the **Card Helper** (`#/cards`), and the
**Slideshow** (`#/slideshow`). All three have an **Import** that recovers editable fields from previously generated HTML;
when a generator's output changes, update its `parse*` importer and round-trip test too.

The repo/app name is `componentHelper`; the working folder is `audienceHelper`.

## Architecture

- `src/App.tsx` — shell: tool nav (`NAV_ITEMS`), header, footer. Add tools here.
- `src/lib/useHashRoute.ts` — hash router. `Route` is `'drawer' | 'cards' | 'slideshow'`;
  widen the union + add to `ROUTES` to add a tool (the heroHelper pattern).
- `src/lib/drawer.ts` — **pure** generator (no React/DOM). `generateDrawerHtml`
  builds the `<style>` + markup; `generateDrawerPreviewHtml` wraps it in a full
  doc for the sandboxed iframe preview. Contains all escaping/sanitization.
- `src/templates/drawerCss.ts` — the static, input-independent drawer CSS as an
  exported string. **Why a `.ts` string, not `.css?raw`:** Vite's CSS pipeline
  intercepts the `.css` extension and `?raw` returns empty under Vitest. Keep
  static CSS here; generate the per-instance rules in `drawer.ts`.
- `src/components/DrawerTool.tsx` — the tool UI, laid out in four columns:
  (1) label + links, (2) colors + vertical position + widths, (3) live iframe
  preview (always-expanded toggle, fullscreen, tab-overflow warning), (4) gated
  HTML output + copy + reset.
- `src/components/ColorField.tsx` — reusable Army-brand color palette (preset
  swatches + custom hex + native picker), used for both drawer colors.
- `src/lib/cards.ts` — **pure** Card Helper generator (mirrors `drawer.ts`), plus
  the persistence coercers (`coerceSnapshot` / `coercePersistedCards` /
  `coerceCollections`) that validate anything read back from storage. DOM-free.
- `src/lib/parseCards.ts` — best-effort **importer** (`parseCardsHtml`): recovers
  editable fields from pasted generated HTML (whole block, markup-only, or a
  rendered-page copy), falling back to defaults rather than failing. Intentionally
  DOM-aware (`DOMParser`), so it lives apart from the pure `cards.ts`; its test sets
  `// @vitest-environment jsdom` (the only jsdom test — `jsdom` is a devDependency).
- `src/components/CardsTool.tsx` — Card Helper UI. Owns the browser-local state it
  manages itself (localStorage I/O stays out of the pure libs): a debounced autosave
  draft (`componentHelper-cards-draft`) and named collections
  (`componentHelper-cards-collections`). "Start over" wipes the draft; "Reset
  settings" resets only the look, keeping cards. Its **Import** / **Saved Card
  Collections** buttons render into App's right-aligned `#tool-nav-slot` via a
  `createPortal`, so the tool keeps state ownership while pinning controls to the nav row
  (`#tool-nav-center` is the centered slot).
- `src/lib/parseDrawer.ts` — Drawer importer (`parseDrawerHtml`), same best-effort,
  DOM-aware pattern as `parseCards.ts` (jsdom test). Targets the current generator's
  output only; older blocks import whatever still matches.
- `src/components/ImportButton.tsx` — shared import UI (nav button + modal + "Imported …"
  flash) used by Cards and Drawer. The tool supplies `parse` → `{ ok, value, summary,
  notes }` and `onApply`. A clean import into an untouched editor applies on paste;
  any `notes` (defaulted/skipped fields) or a `replaceWarning` (unsaved work) show a
  review step first, so nothing changes before the user sees the caveats.
  **heroHelper has a copy** of this component — keep the two in sync.
- `src/components/MissingFields.tsx` — shared "why is there no code yet" notice for each
  tool's output panel: a gray hint until the user has typed something (`started`), then
  a red list of what's still missing. Each tool computes its own `missing` list; once
  `started`, the output card is no longer faded. **heroHelper has a copy** — keep in sync.
- `src/components/ToolActions.tsx` — the tool-wide **Reset settings** (look only, keeps content;
  disabled at defaults) and **Discard and start over** (inline confirmation, disabled when there's
  nothing to lose), pinned above step 1 in every tool. **heroHelper and sidenavHelper have copies** —
  keep them in sync.
- Every tool autosaves a draft to localStorage (debounced) and Discard clears it:
  `componentHelper-drawer-draft` (validated by `coerceDrawerDraft`), `componentHelper-cards-draft`,
  `componentHelper-slideshow-draft`.
- `public/fonts/` — brand G.I. `woff2` fonts, served at `base`. Loaded via
  `@font-face` **into the preview iframe only** (`generateDrawerPreviewHtml`), so
  the preview renders in the real typeface; the copy output stays `@font-face`-free.
- `src/components/IconPicker.tsx` — Font Awesome icon picker (dense, virtualized
  modal) for the **icon/logo/lockup** cards. A card's `iconMode: 'image' | 'fa'` chooses
  between its `imageSrc` image and an FA glyph (`iconClass`, e.g. `fa-solid fa-house`);
  both values persist across toggles. FA mode emits class-based `<i aria-hidden>`
  markup only — **no FA CSS ships** (the live site already loads FA Free 6.4.2).
- **Button card** (`type: 'button'`): a text-only stand-in for when a card image
  isn't ready. It emits the live theme's own classes — `btn-army-<gold|white|black>`
  `[-sm][-arrow]` (+ `btn-block` for full width), one style per block via
  `GenerateCardsInput.button` — plus layout-only scoped CSS (no colors). The body
  becomes a `title=""` tooltip; an optional FA glyph precedes the label. Its scope
  id ignores colors/classes (only grid layout + `btn-block` change its CSS).
- `src/templates/armyButtonsCss.ts` — **preview-only** copy of ArmyTheme2's
  `btn-army-*` rules (extracted verbatim from the live `skin.css`, `.at2-app` branch
  only). The preview `<body>` carries `at2-app` so they match; the copy output never
  ships them. Re-extract rather than hand-edit if the theme changes.
- `src/data/faCatalog.ts` — **generated** compact FA Free 6.4.2 catalog (name +
  free styles + search terms), lazy-imported by IconPicker. Regenerate after a FA
  version bump with `npm run gen:fa` (reads `scripts/genFaCatalog.mjs`); the output
  is committed so `build` needs no generation/network step.
- FA CSS loads in-tool two ways, never in the copy output: the **app UI** (picker +
  editor chips) imports `@fortawesome/fontawesome-free/css/all.min.css` in
  `main.tsx` (bundled — base/HMR-proof); the **preview iframe** (`srcDoc`, can't use
  bundler imports) links `public/fontawesome/css/all.min.css` via `BASE_URL` in
  `generateCardsPreviewHtml`. `public/fontawesome/` holds FA Free 6.4.2 `all.min.css`
  + webfonts (copied from the devDep) for that iframe link. Keep this version,
  `src/data/faCatalog.ts`, and the `@fortawesome/fontawesome-free` pin all matching
  the live site's FA version.
- `src/lib/slideshow.ts` — **pure** Slideshow generator: a Bootstrap 4 carousel (the live
  skin loads Bootstrap 4.3.1 + jQuery 3.7.1 on every page, so `data-ride="carousel"` runs
  it — **no script ships**) plus one id-scoped `<style>`. Every slide shares one
  `aspect-ratio` frame and the image is `object-fit: contain`, so a mismatched image is
  letterboxed (blurred `.ss-bg` copy of the same file, or a solid color) instead of
  changing the height. When the editor has measured **every** image and each matches the
  ratio, it passes `imagesFit` (resolved like `maxWidthPx`, never stored): the letterbox
  setting then emits nothing (no `.ss-bg`, no frame background) and the image uses
  `object-fit: cover`. "Captions below" keeps every `.carousel-item` laid out
  (`display:block; visibility:hidden` on inactive ones — Bootstrap's float stack already
  overlaps them) so the slideshow is always as tall as its tallest slide; indicators and
  arrows are pinned to the image with a %-margin / `aspect-ratio`. The thin-bar indicators
  are Bootstrap's defaults on purpose — don't restyle them. **Max width** (generator input
  `maxWidthPx`, emitted as `#id{max-width:…;margin:auto}` — fills narrower columns,
  centered in wider ones): the editor's default mode `auto` ("Fit images") resolves it to
  the largest width that stretches no image — per image `imageWidthLimit` = its width, or
  height × ratio when it's fitted by height — minimum over the measured images
  (`maxWidthForImages`); `custom` is a fixed px; `full` emits no cap. The snapshot stores
  the mode (`maxWidthMode`, `customMaxWidthPx`), not the resolved px. Autoplay off is
  `data-interval="false"` (keep `data-ride` so swipe works). A pause/play toggle was
  dropped deliberately: Bootstrap's `data-slide="pause"`/`"cycle"` work from markup, but a
  single toggle that shows its state needs JS, and two buttons were rejected.
- `src/lib/parseSlideshow.ts` — Slideshow importer (jsdom test). Reads this tool's output
  **and** the older hand-made `myCarousel` snippets on the live site (legacy → fresh id,
  and an image `src` with markup glued on — e.g. `…%3d%3d style=` — is repaired). Test
  fixtures are trimmed copies of the live Know Your World and SRAD carousels.
- `src/components/SlideshowTool.tsx` — Slideshow UI: slides (image, required alt, optional
  link/new tab, optional caption title/text), shape, letterbox, caption position,
  autoplay; autosaved draft (`componentHelper-slideshow-draft`). Loads each image in the
  parent to warn about low resolution (< 1,000px) or a ratio mismatch, and suggests a
  ratio most images share. Its preview iframe is `sandbox="allow-scripts"` (no
  same-origin) so the real carousel runs; the preview document posts its height back.
  With a "null" origin the brand fonts need CORS — GitHub Pages sends it, the Vite dev
  server doesn't (dev previews fall back to Arial). Root-relative image paths are shown
  from `LIVE_SITE_ORIGIN` (`config.ts`) in the preview only. Slides with no image show
  in the preview as a numbered placeholder SVG drawn at the chosen ratio
  (`RenderOptions.placeholders`); they are **never** stored in state or emitted in the
  copy output (tested). No code is shown until **every** slide has an image and alt text.
- `public/vendor/` — **preview-only** Bootstrap 4.3.1 (`bootstrap.min.css`,
  `bootstrap.bundle.min.js`) and jQuery 3.7.1, copied from the npm packages to match the
  live site's versions. Never referenced by copy output; update if the skin upgrades.
- `demo/` — the original standalone HTML demo and brand fonts. Reference only.

## Conventions

- Keep generation logic pure and in `src/lib/*`; unit-test it (`*.test.ts`, Vitest).
- The Drawer is **position: fixed**, so its preview must be a sandboxed
  `<iframe srcDoc>` (it can't render inline).
- **HTML escaping** for output is entity-based (`escapeHtmlAttr` / `escapeHtmlText`),
  not JS-string escaping. `safeHref` neutralizes non-allowlisted schemes.
- **CSS values** (colors, rem widths) are sanitized before being interpolated
  into `<style>` to prevent injection.
- Preserve the DNN/CKEditor survival traits in any generated markup: id-keyed
  toggle (`#au-drawer-cb:checked ~ #au-drawer-flyout`), `normalCheckBox` on the
  input, the SVG carat as a `::before`, XHTML-valid tags, and **no `@font-face`**
  in output.

## Commands

```bash
npm run dev | test | test:run | build | lint
```

Always run `npm run test:run` and `npm run build` after touching the generators or
their CSS — `src/lib/drawer.ts`, `src/templates/drawerCss.ts`, `src/lib/cards.ts`,
`src/lib/parseCards.ts`, `src/lib/parseDrawer.ts`, `src/templates/cardsCss.ts`, `src/templates/armyButtonsCss.ts`,
`src/lib/slideshow.ts`, or `src/lib/parseSlideshow.ts`.
