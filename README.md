# Component Helper

A small web tool that generates copy-paste **HTML + CSS** for self-contained UI
components to drop into a DotNetNuke (DNN) **Text/HTML module**. Built as a
multi-tool app so more component generators can be added over time.

Sister project to [heroHelper](https://github.com/DarrenOlah/heroHelper) and
shares its stack and conventions.

## Tools

### Drawer
A pure-CSS, zero-JS slide-out drawer: a vertical tab pinned to the right edge of
the screen that slides a panel of links into view when clicked. You provide:

- a **tab label**,
- an arbitrary list of **links** (add / remove / reorder),
- **colors** (tab/background and ink/border/panel), via an Army-brand palette plus custom hex,
- **vertical position** as a percentage (presets 1/3, 1/2, 2/3 or a custom %; never flush to the top/bottom edge),
- **widths** — fixed, or **auto-fit to the longest link**, with an optional max-width cap.

The live preview can be pinned **always expanded** and opened **fullscreen** while
iterating, renders in the real G.I. brand font, and warns when the tab is taller
than the drawer's links.

The generated snippet is hardened for DNN's CKEditor (id-keyed toggle that
survives class-stripping, `normalCheckBox` opt-out, an SVG carat drawn as a
`::before` pseudo-element, XHTML-valid markup). It references the brand font
families `GI-530` / `GI-400` that the DNN page already loads.

### Slideshow
A Bootstrap 4 image slideshow that uses the carousel script the live site already
loads, so the snippet ships no JavaScript. Every slide keeps one shape (21:9 to 1:1).
An image that doesn't match is letterboxed with a blurred copy of itself or a solid
color, so the slideshow never changes height. Each slide has an image, required alt
text, an optional link (with "open in a new tab") and an optional caption, shown over
the image or below it. Autoplay can be turned off or given an interval. By default the width is capped at
the largest size that doesn't stretch any image, filling narrower columns and
centering in wider ones. A custom cap or full width is also available. The arrows are
visible, and the indicators stay Bootstrap's thin bars.

The editor flags low-resolution images and images that don't match the shape, and
suggests a shape most of the images share. **Import** also reads the older hand-made
`myCarousel` blocks on the site, so re-copying upgrades them.

## Develop

```bash
npm install
npm run dev        # Vite dev server
npm run test       # Vitest (watch)
npm run test:run   # Vitest (once)
npm run build      # typecheck + production build
npm run lint
```

## Project layout

```
src/
  App.tsx                  app shell + tool nav (hash routes)
  lib/
    useHashRoute.ts        hash router (drawer | cards | slideshow)
    config.ts              GitHub-Pages URL derivation
    drawer.ts              pure generator: generateDrawerHtml / *PreviewHtml + escaping
    drawer.test.ts         unit tests for the generator
    slideshow.ts           pure Slideshow generator (+ parseSlideshow.ts importer)
  components/
    DrawerTool.tsx         the Drawer tool UI
    SlideshowTool.tsx      the Slideshow tool UI
    ColorField.tsx         Army-brand color palette + custom hex picker
    SectionLabel.tsx       shared numbered section header
  templates/
    drawerCss.ts           static (input-independent) drawer CSS as a string
public/fonts/              brand G.I. woff2 fonts (preview only; not in output)
public/vendor/             Bootstrap 4.3.1 + jQuery 3.7.1 (Slideshow preview only)
demo/                      the original standalone HTML demo + brand fonts
```

The pure generator lives in `src/lib/drawer.ts` and has no React/DOM
dependencies, so it's unit-tested directly.

## Deploy

A tag push (`v*`) triggers the GitHub Actions workflow which builds and publishes
to GitHub Pages. `vite.config.ts` sets `base: '/componentHelper/'` for
project-pages asset paths.
