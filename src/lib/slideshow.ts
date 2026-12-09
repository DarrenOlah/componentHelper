// Pure helpers driving componentHelper's Slideshow input → output contract.
// Kept free of React/DOM so they can be unit-tested with literal inputs (mirrors
// drawer.ts / cards.ts).
//
// The output is a Bootstrap 4 carousel (the live ArmyTheme2 skin loads Bootstrap
// 4.3.1 + jQuery on every page, so `data-ride="carousel"` starts it with no script of
// ours) plus one small id-scoped <style> that fixes what the hand-made carousels got
// wrong: every slide shares one aspect ratio (a mismatched image is letterboxed —
// blurred backdrop or solid color — instead of changing the slideshow's height),
// the prev/next arrows are visible, and optional captions never make it jump.

import { HELPER_URL, LIVE_SITE_ORIGIN } from './config'
import { escapeHtmlAttr, escapeHtmlText, safeHref, safeColor, safeImageSrc } from './sanitize'
import { previewFontFaceCss } from './previewFonts'

export const SLIDE_RATIOS = ['21:9', '2:1', '16:9', '3:2', '4:3', '1:1'] as const
export type SlideRatio = (typeof SLIDE_RATIOS)[number]

// How a slide fills the area its image doesn't cover (only visible when the image's
// ratio differs from the slideshow's): a blurred, cropped copy of the same image
// (same URL, so no extra download), or a solid color.
export const LETTERBOX_MODES = ['blur', 'color'] as const
export type LetterboxMode = (typeof LETTERBOX_MODES)[number]

// One caption placement for the whole slideshow, so its height stays predictable.
export const CAPTION_POSITIONS = ['overlay', 'below'] as const
export type CaptionPosition = (typeof CAPTION_POSITIONS)[number]

// How wide the slideshow may get. It always fills its column up to the cap and is
// centered beyond it. 'auto' caps it at the largest width that doesn't stretch any
// image (measured in the editor, see maxWidthForImages); 'custom' is a fixed px cap;
// 'full' fills the column at any width.
export const MAX_WIDTH_MODES = ['auto', 'custom', 'full'] as const
export type MaxWidthMode = (typeof MAX_WIDTH_MODES)[number]

export interface SlideContent {
  imageSrc: string
  imageAlt: string
  // Optional: the whole image links here.
  href: string
  newTab: boolean
  // Optional caption; either part may be blank (a fully blank caption emits nothing).
  title: string
  text: string
}

export interface GenerateSlideshowInput {
  // The carousel's element id; scopes the CSS and wires the controls. Unique per
  // slideshow so two on one page don't drive each other.
  id: string
  ratio: SlideRatio
  letterbox: LetterboxMode
  letterboxColor: string
  // Every image is known to match `ratio` (measured in the editor, see ratiosMatch):
  // nothing is letterboxed, so the letterbox setting emits nothing — no backdrop
  // image, no frame color — and the image covers the frame (cropping at most the
  // RATIO_TOLERANCE sliver instead of leaving a hairline bar). Not stored; the
  // editor resolves it before generating, like maxWidthPx.
  imagesFit?: boolean
  captionPosition: CaptionPosition
  autoplay: boolean
  intervalSec: number
  // Resolved cap in px (centered), or null to fill the column. The editor resolves
  // its MaxWidthMode to this before generating.
  maxWidthPx: number | null
  slides: SlideContent[]
}

// Rendering tweaks that apply to the preview but never the copy output.
export interface RenderOptions {
  // Which slide starts active (so the preview can follow the slide being edited).
  activeIndex?: number
  // Prefix for root-relative image paths ('/portals/…'), so the preview can show
  // images that live on the real site. The copy output keeps paths as entered.
  assetOrigin?: string
  // Show slides that have no image yet as labeled placeholders, so the preview works
  // before any image is chosen. Never set for the copy output, which leaves out
  // image-less slides.
  placeholders?: boolean
}

// ---- Defaults -------------------------------------------------------------
export const MAX_SLIDES = 20
export const DEFAULT_RATIO: SlideRatio = '16:9'
export const DEFAULT_LETTERBOX: LetterboxMode = 'blur'
export const DEFAULT_LETTERBOX_COLOR = '#000000'
export const DEFAULT_CAPTION_POSITION: CaptionPosition = 'overlay'
export const DEFAULT_INTERVAL_SEC = 5
export const MIN_INTERVAL_SEC = 2
export const MAX_INTERVAL_SEC = 30
export const DEFAULT_MAX_WIDTH_MODE: MaxWidthMode = 'auto'
export const DEFAULT_CUSTOM_MAX_WIDTH = 1000
export const MIN_MAX_WIDTH = 200
export const MAX_MAX_WIDTH = 4000
// Images narrower than this look soft at the desktop content width (~1,018px).
export const MIN_SHARP_WIDTH = 1000
// Ratios within this fraction of the slideshow's count as a match (no letterbox warning).
export const RATIO_TOLERANCE = 0.02

export function makeDefaultSlide(): SlideContent {
  return { imageSrc: '', imageAlt: '', href: '', newTab: false, title: '', text: '' }
}

// A short random id like "ss-k3f9q2" for a new slideshow.
export function newSlideshowId(): string {
  return `ss-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}`
}

// Ids land in a CSS selector and attribute values, so only a plain identifier
// survives; anything else falls back to a fixed id.
const SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/
export function safeSlideshowId(raw: string): string {
  const v = raw.trim()
  return SAFE_ID.test(v) ? v : 'ss-slideshow'
}

export function ratioParts(ratio: SlideRatio): [number, number] {
  const [w, h] = ratio.split(':').map(Number)
  return [w, h]
}

export function ratioValue(ratio: SlideRatio): number {
  const [w, h] = ratioParts(ratio)
  return w / h
}

// The preset nearest to a measured width/height ratio (used to suggest a ratio
// that fits most of the images).
export function nearestRatio(value: number): SlideRatio {
  let best: SlideRatio = DEFAULT_RATIO
  let bestDiff = Infinity
  for (const r of SLIDE_RATIOS) {
    const diff = Math.abs(Math.log(ratioValue(r) / value))
    if (diff < bestDiff) {
      best = r
      bestDiff = diff
    }
  }
  return best
}

export function ratiosMatch(value: number, ratio: SlideRatio): boolean {
  return Math.abs(value / ratioValue(ratio) - 1) <= RATIO_TOLERANCE
}

export function clampMaxWidth(px: number): number {
  const v = Number.isFinite(px) ? px : DEFAULT_CUSTOM_MAX_WIDTH
  return Math.round(Math.min(Math.max(v, MIN_MAX_WIDTH), MAX_MAX_WIDTH))
}

// The widest a slideshow of `ratio` can be before this image is shown larger than its
// natural size. A wider image is fitted by width (limit = its width); a narrower one
// is fitted by height, so the frame can be wider: limit = its height × the ratio.
export function imageWidthLimit(w: number, h: number, ratio: SlideRatio): number {
  return Math.floor(w * Math.max(1, ratioValue(ratio) / (w / h)))
}

// 'auto' max width: the smallest per-image limit, or null when nothing was measured.
export function maxWidthForImages(images: { w: number; h: number }[], ratio: SlideRatio): number | null {
  const limits = images.filter(i => i.w > 0 && i.h > 0).map(i => imageWidthLimit(i.w, i.h, ratio))
  return limits.length ? Math.min(...limits) : null
}

export function clampInterval(sec: number): number {
  const v = Number.isFinite(sec) ? Math.min(Math.max(sec, MIN_INTERVAL_SEC), MAX_INTERVAL_SEC) : DEFAULT_INTERVAL_SEC
  return Math.round(v * 2) / 2 // half-second steps
}

// The slides that make it into the output: those with an image.
export function outputSlides(slides: SlideContent[]): SlideContent[] {
  return slides.filter(s => s.imageSrc.trim() !== '')
}

function hasCaption(s: SlideContent): boolean {
  return s.title.trim() !== '' || s.text.trim() !== ''
}

// Trim a number for CSS output (56.25 stays 56.25, 100 stays 100).
function num(n: number): string {
  return String(parseFloat(n.toFixed(4)))
}

// Escape a multi-line caption, turning newlines into XHTML <br />.
function escapeMultiline(text: string): string {
  return text.split(/\r?\n/).map(escapeHtmlText).join('<br />')
}

// Preview-only: point root-relative image paths at the live site.
function resolveSrc(src: string, assetOrigin?: string): string {
  if (assetOrigin && src.startsWith('/') && !src.startsWith('//')) return assetOrigin + src
  return src
}

// ---- CSS ------------------------------------------------------------------
function buildCss(id: string, input: GenerateSlideshowInput, slides: SlideContent[]): string {
  const s = `#${id}`
  const [w, h] = ratioParts(input.ratio)
  const pct = num((h / w) * 100) // frame height as a % of the slideshow's width
  const fit = input.imagesFit === true
  const bg = input.letterbox === 'color' ? safeColor(input.letterboxColor, DEFAULT_LETTERBOX_COLOR) : DEFAULT_LETTERBOX_COLOR
  const captions = slides.some(hasCaption)
  const multi = slides.length > 1

  const rules: string[] = []
  if (input.maxWidthPx != null) {
    // Fills the column up to the cap, centered beyond it.
    rules.push(`${s}{max-width:${clampMaxWidth(input.maxWidthPx)}px;margin-left:auto;margin-right:auto}`)
  }
  rules.push(
    // Every slide is the same shape; the image is fit inside it (letterboxed when
    // its ratio differs) instead of setting the slideshow's height.
    `${s} .ss-frame{position:relative;aspect-ratio:${w}/${h};overflow:hidden${fit ? '' : `;background:${bg}`}}`,
    `${s} .ss-frame a,${s} .ss-frame img{position:absolute;top:0;left:0;width:100%;height:100%}`,
    `${s} .ss-frame img{object-fit:${fit ? 'cover' : 'contain'}}`,
  )
  if (input.letterbox === 'blur' && !fit) {
    rules.push(`${s} .ss-frame .ss-bg{object-fit:cover;filter:blur(20px);transform:scale(1.15)}`)
  }
  if (multi) {
    // Bootstrap's arrows are white; a soft shadow keeps them visible on light images.
    rules.push(`${s} .carousel-control-prev-icon,${s} .carousel-control-next-icon{filter:drop-shadow(0 0 2px rgba(0,0,0,.9))}`)
  }
  if (captions) {
    rules.push(`${s} .ss-cap p{margin:0}`, `${s} .ss-title{font-family:var(--textBold,inherit);font-size:1.25rem}`)
    if (input.captionPosition === 'overlay') {
      // Full-width scrim along the bottom; bottom padding keeps text clear of the
      // indicator bars (which sit above the caption).
      rules.push(
        `${s} .ss-cap{left:0;right:0;bottom:0;padding:2.5rem 15% 3rem;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.75))}`,
      )
    } else {
      rules.push(`${s} .ss-cap{padding:.75rem 0}`)
      if (multi) {
        // Captions below vary in length, so keep every slide laid out (Bootstrap's
        // float stack already overlaps them) and hide the inactive ones: the
        // slideshow is then always as tall as its tallest slide — no jumping, even
        // when some captions are blank. The indicators and arrows stay on the image:
        // a %-margin and an aspect-ratio resolve against the width, like the frame.
        rules.push(
          `${s} .carousel-item{display:block;visibility:hidden}`,
          `${s} .carousel-item.active,${s} .carousel-item-next,${s} .carousel-item-prev{visibility:visible}`,
          `${s} .carousel-indicators{top:0;bottom:auto;margin-top:calc(${pct}% - 2.5rem)}`,
          `${s} .carousel-control-prev,${s} .carousel-control-next{bottom:auto;aspect-ratio:15/${pct}}`,
        )
      }
    }
  }
  return rules.join('\n')
}

// ---- Preview placeholder ----------------------------------------------------
// A mid-gray (so Bootstrap's white bars and arrows show as they would on a photo),
// diagonally striped SVG drawn at the slideshow's own ratio (edge to edge — the
// area a photo fills; no inset border to suggest otherwise), labeled with the
// slide number and "Add an image" — so it reshapes with the Shape setting and
// can't be mistaken for a real image. Preview only (see RenderOptions.placeholders).
export function placeholderSvg(ratio: SlideRatio, slideNumber: number): string {
  const [rw, rh] = ratioParts(ratio)
  const w = 1600
  const h = Math.round((w * rh) / rw)
  const fs = Math.round(Math.min(w * 0.08, h * 0.14))
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>` +
    `<defs><pattern id='s' width='48' height='48' patternUnits='userSpaceOnUse' patternTransform='rotate(45)'>` +
    `<rect width='48' height='48' fill='#6b7280'/><rect width='24' height='48' fill='#737b88'/></pattern></defs>` +
    `<rect width='${w}' height='${h}' fill='url(#s)'/>` +
    `<g font-family='Arial,Helvetica,sans-serif' text-anchor='middle' fill='#f3f4f6'>` +
    `<text x='${w / 2}' y='${Math.round(h / 2)}' font-size='${fs}' font-weight='bold'>Slide ${slideNumber}</text>` +
    `<text x='${w / 2}' y='${Math.round(h / 2 + fs * 0.85)}' font-size='${Math.round(fs * 0.4)}'>Add an image</text>` +
    `</g></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

// ---- Markup ---------------------------------------------------------------
function slideMarkup(
  slide: SlideContent,
  index: number,
  active: boolean,
  input: GenerateSlideshowInput,
  opts: RenderOptions,
): string {
  const placeholder = opts.placeholders && slide.imageSrc.trim() === ''
  const src = escapeHtmlAttr(
    placeholder ? placeholderSvg(input.ratio, index + 1) : resolveSrc(safeImageSrc(slide.imageSrc), opts.assetOrigin),
  )
  const alt = escapeHtmlAttr(slide.imageAlt.trim())
  const bg = input.letterbox === 'blur' && !input.imagesFit && !placeholder ? `\n        <img class="ss-bg" src="${src}" alt="" />` : ''

  let img = `<img src="${src}" alt="${alt}" />`
  const href = safeHref(slide.href)
  if (href) {
    // A new tab is announced to screen readers; rel="noopener" severs window.opener.
    img = slide.newTab
      ? `<a href="${escapeHtmlAttr(href)}" target="_blank" rel="noopener">${img}<span class="sr-only"> (opens in a new tab)</span></a>`
      : `<a href="${escapeHtmlAttr(href)}">${img}</a>`
  }

  let cap = ''
  if (hasCaption(slide)) {
    const cls = input.captionPosition === 'overlay' ? 'carousel-caption ss-cap' : 'ss-cap'
    const title = slide.title.trim() ? `<p class="ss-title">${escapeHtmlText(slide.title.trim())}</p>` : ''
    const text = slide.text.trim() ? `<p>${escapeMultiline(slide.text.trim())}</p>` : ''
    cap = `\n      <div class="${cls}">${title}${text}</div>`
  }

  return `    <div class="carousel-item${active ? ' active' : ''}">
      <div class="ss-frame">${bg}
        ${img}
      </div>${cap}
    </div>`
}

// Full <style> + markup snippet to paste into a DNN Text/HTML module.
export function generateSlideshowHtml(input: GenerateSlideshowInput, opts: RenderOptions = {}): string {
  const id = safeSlideshowId(input.id)
  const slides = opts.placeholders ? input.slides : outputSlides(input.slides)
  const multi = slides.length > 1
  const active = Math.min(Math.max(Math.trunc(opts.activeIndex ?? 0), 0), Math.max(slides.length - 1, 0))

  // data-ride starts the carousel on load (it also enables swipe before any click).
  // Autoplay off is data-interval="false". A single slide needs no carousel wiring.
  const interval = input.autoplay ? String(clampInterval(input.intervalSec) * 1000) : 'false'
  const attrs = multi ? ` data-ride="carousel" data-interval="${interval}"` : ''

  // The thin bar indicators are Bootstrap's defaults (decorative: the arrows and
  // swipe/keyboard are the accessible controls, so they're hidden from readers).
  const indicators = multi
    ? `  <ol class="carousel-indicators" aria-hidden="true">
${slides.map((_, i) => `    <li${i === active ? ' class="active"' : ''} data-target="#${id}" data-slide-to="${i}"></li>`).join('\n')}
  </ol>
`
    : ''
  const controls = multi
    ? `
  <a class="carousel-control-prev" href="#${id}" role="button" data-slide="prev"><span class="carousel-control-prev-icon" aria-hidden="true"></span><span class="sr-only">Previous slide</span></a>
  <a class="carousel-control-next" href="#${id}" role="button" data-slide="next"><span class="carousel-control-next-icon" aria-hidden="true"></span><span class="sr-only">Next slide</span></a>`
    : ''

  return `<!-- Generated by componentHelper v${__APP_VERSION__} — ${HELPER_URL}#/slideshow -->
<style>
${buildCss(id, input, slides)}
</style>
<div class="carousel slide" id="${id}"${attrs}>
${indicators}  <div class="carousel-inner">
${slides.map((s, i) => slideMarkup(s, i, i === active, input, opts)).join('\n')}
  </div>${controls}
</div>`
}

// Wrap the snippet in a full document for the preview iframe. It loads the same
// Bootstrap 4.3.1 + jQuery the live site does (vendored under public/vendor/), so
// the carousel runs for real. A tiny preview-only script reports the document's
// height to the parent (the iframe is sandboxed without same-origin, so the parent
// can't measure it) — the body's own height, since the root's scrollHeight never
// shrinks below the iframe's current height. None of this is in the copy output.
// The sandbox gives the preview a "null" origin, so the brand fonts load only where
// the host sends CORS headers (GitHub Pages does; the Vite dev server doesn't, so
// dev previews fall back to Arial).
export function generateSlideshowPreviewHtml(input: GenerateSlideshowInput, opts: RenderOptions = {}): string {
  const base = import.meta.env.BASE_URL
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="stylesheet" href="${base}vendor/bootstrap-4.3.1/bootstrap.min.css" />
<style>
  ${previewFontFaceCss()}
  html, body { margin: 0; background: #fff; }
  body { padding: 16px; font-family: "GI-400", Arial, Helvetica, sans-serif; --textBold: "GI-530", Arial, Helvetica, sans-serif; }
</style>
</head>
<body class="at2-app">
${generateSlideshowHtml(input, { assetOrigin: LIVE_SITE_ORIGIN, ...opts })}
<script src="${base}vendor/jquery-3.7.1/jquery.min.js"></script>
<script src="${base}vendor/bootstrap-4.3.1/bootstrap.bundle.min.js"></script>
<script>
  (function () {
    var send = function () { parent.postMessage({ type: 'ss-preview-height', height: Math.ceil(document.body.getBoundingClientRect().height) }, '*'); };
    new ResizeObserver(send).observe(document.body);
    window.addEventListener('load', send);
  })();
</script>
</body>
</html>`
}

// ---- Persistence: validation / coercion -----------------------------------
// localStorage I/O lives in the component; these pure helpers validate whatever was
// read back, so a stale or hand-edited blob can never crash the tool.

// The editable state: the unit the autosave draft stores. It keeps the max-width
// *mode* (the generator input carries only the resolved px) and never `imagesFit`
// (re-measured each session).
export interface SlideshowSnapshot extends Omit<GenerateSlideshowInput, 'maxWidthPx' | 'imagesFit'> {
  maxWidthMode: MaxWidthMode
  customMaxWidthPx: number
}

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null
}
function str(x: unknown, fallback = ''): string {
  return typeof x === 'string' ? x : fallback
}
function oneOf<T>(x: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(x as T) ? (x as T) : fallback
}

function coerceSlide(raw: unknown): SlideContent {
  if (!isObj(raw)) return makeDefaultSlide()
  return {
    imageSrc: str(raw.imageSrc),
    imageAlt: str(raw.imageAlt),
    href: str(raw.href),
    newTab: raw.newTab === true,
    title: str(raw.title),
    text: str(raw.text),
  }
}

export function coerceSlideshowSnapshot(raw: unknown): SlideshowSnapshot | null {
  if (!isObj(raw) || !Array.isArray(raw.slides)) return null
  return {
    id: safeSlideshowId(str(raw.id)),
    ratio: oneOf(raw.ratio, SLIDE_RATIOS, DEFAULT_RATIO),
    letterbox: oneOf(raw.letterbox, LETTERBOX_MODES, DEFAULT_LETTERBOX),
    letterboxColor: str(raw.letterboxColor, DEFAULT_LETTERBOX_COLOR),
    captionPosition: oneOf(raw.captionPosition, CAPTION_POSITIONS, DEFAULT_CAPTION_POSITION),
    autoplay: typeof raw.autoplay === 'boolean' ? raw.autoplay : true,
    intervalSec: typeof raw.intervalSec === 'number' ? clampInterval(raw.intervalSec) : DEFAULT_INTERVAL_SEC,
    maxWidthMode: oneOf(raw.maxWidthMode, MAX_WIDTH_MODES, DEFAULT_MAX_WIDTH_MODE),
    customMaxWidthPx:
      typeof raw.customMaxWidthPx === 'number' ? clampMaxWidth(raw.customMaxWidthPx) : DEFAULT_CUSTOM_MAX_WIDTH,
    slides: raw.slides.slice(0, MAX_SLIDES).map(coerceSlide),
  }
}
