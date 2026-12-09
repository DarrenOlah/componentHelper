// Best-effort importer for the Slideshow: recover the editable fields from pasted
// HTML. DOM-aware (DOMParser), so it lives apart from the pure slideshow.ts,
// mirroring parseCards.ts / parseDrawer.ts.
//
// Two sources are understood:
//  • this tool's own output (whole block or markup only) — every setting recovered;
//  • older hand-made Bootstrap carousels (the `myCarousel` snippet pasted around
//    the site) — images, alt text, links, captions, and autoplay are recovered, and
//    the result is upgraded to the new markup when re-copied.
// Every setting degrades to its default independently; null means no carousel
// slides were recognizable at all.

import {
  SLIDE_RATIOS,
  DEFAULT_RATIO,
  DEFAULT_LETTERBOX,
  DEFAULT_LETTERBOX_COLOR,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_INTERVAL_SEC,
  MAX_SLIDES,
  clampInterval,
  clampMaxWidth,
  safeSlideshowId,
  type GenerateSlideshowInput,
  type SlideContent,
  type SlideRatio,
} from './slideshow'
import { safeColor } from './sanitize'

export interface SlideshowImport {
  // `id` is null for a legacy carousel: the caller assigns a fresh unique one (the
  // old snippets all share `myCarousel`).
  input: Omit<GenerateSlideshowInput, 'id'> & { id: string | null }
  // True when the paste was this tool's output (vs. an older hand-made carousel).
  generated: boolean
  // Whether the paste carried this tool's <style> block (ratio + letterbox color).
  hasStyle: boolean
  // 1-based slide numbers whose image URL had stray markup stuck to it (repaired).
  repaired: number[]
  // Slides beyond MAX_SLIDES that were dropped, and items with no image skipped.
  dropped: number
  skipped: number
}

// A src with markup glued on, e.g. `photo.jpg?ver=abc%3d%3d style=` (an attribute
// that lost its opening quote in the editor). URLs never contain raw whitespace
// followed by `name=`, so cut there.
const STRAY_ATTR = /\s+[a-z][a-z-]*=.*$/is

function cleanSrc(raw: string): { src: string; repaired: boolean } {
  const trimmed = raw.trim()
  const src = trimmed.replace(STRAY_ATTR, '').trim()
  return { src, repaired: src !== trimmed }
}

// Text of an element with <br> turned back into newlines.
function textWithBreaks(el: Element): string {
  const clone = el.cloneNode(true) as Element
  clone.querySelectorAll('br').forEach(br => br.replaceWith('\n'))
  return (clone.textContent ?? '')
    .split('\n')
    .map(l => l.replace(/\s+/g, ' ').trim())
    .join('\n')
    .trim()
}

function captionOf(item: Element): { title: string; text: string } {
  const cap = item.querySelector('.ss-cap, .carousel-caption')
  if (!cap) return { title: '', text: '' }
  const titleEl = cap.querySelector('.ss-title, h1, h2, h3, h4, h5, h6')
  const title = titleEl ? textWithBreaks(titleEl) : ''
  const parts = Array.from(cap.querySelectorAll('p'))
    .filter(p => p !== titleEl)
    .map(textWithBreaks)
    .filter(Boolean)
  let text = parts.join('\n')
  // A caption that's just loose text (no <p>/<h*>).
  if (!titleEl && parts.length === 0) text = textWithBreaks(cap)
  return { title, text }
}

function ratioFromCss(css: string): SlideRatio | undefined {
  const m = css.match(/\.ss-frame\s*\{[^}]*aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/)
  if (!m) return undefined
  const r = `${m[1]}:${m[2]}` as SlideRatio
  return SLIDE_RATIOS.includes(r) ? r : undefined
}

// The carousel's own `#id{max-width:Npx;…}` rule (the only rule on the bare id).
function maxWidthFromCss(css: string, id: string): number | null {
  if (!id) return null
  const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const m = css.match(new RegExp('#' + esc + '\\s*\\{[^}]*max-width:\\s*(\\d+)px'))
  return m ? clampMaxWidth(parseInt(m[1], 10)) : null
}

function frameColorFromCss(css: string): string | undefined {
  const m = css.match(/\.ss-frame\s*\{[^}]*background:\s*(#[0-9a-fA-F]{3,6})/)
  return m ? m[1] : undefined
}

export function parseSlideshowHtml(html: string): SlideshowImport | null {
  if (typeof DOMParser === 'undefined') return null
  if (!/carousel-item/.test(html)) return null

  const doc = new DOMParser().parseFromString(html, 'text/html')
  const root = doc.querySelector('.carousel')
  const scope: ParentNode = root ?? doc
  const items = Array.from(scope.querySelectorAll('.carousel-item'))
  if (items.length === 0) return null

  const generated = scope.querySelector('.ss-frame') !== null
  const styles = Array.from(doc.querySelectorAll('style'))
  const css = styles.map(s => s.textContent ?? '').join('\n')
  const hasStyle = generated && /\.ss-frame/.test(css)

  const slides: SlideContent[] = []
  const repaired: number[] = []
  let skipped = 0
  for (const item of items) {
    const img = Array.from(item.querySelectorAll('img')).find(i => !i.classList.contains('ss-bg'))
    const rawSrc = img?.getAttribute('src') ?? ''
    if (!img || !rawSrc.trim()) {
      skipped++
      continue
    }
    const { src, repaired: fixed } = cleanSrc(rawSrc)
    const link = img.closest('a')
    const { title, text } = captionOf(item)
    slides.push({
      imageSrc: src,
      imageAlt: (img.getAttribute('alt') ?? '').trim(),
      href: (link?.getAttribute('href') ?? '').trim(),
      newTab: link?.getAttribute('target') === '_blank',
      title,
      text,
    })
    if (fixed) repaired.push(slides.length)
  }
  if (slides.length === 0) return null

  // Autoplay: data-interval="false" is off; a number is the delay in ms. Without one,
  // Bootstrap autoplays every 5s only when data-ride="carousel" starts it.
  const intervalAttr = root?.getAttribute('data-interval')
  const ride = root?.getAttribute('data-ride') === 'carousel'
  const ms = intervalAttr != null ? parseFloat(intervalAttr) : NaN
  // (A single generated slide has no carousel attributes: keep the default, on.)
  let autoplay: boolean
  if (intervalAttr === 'false') autoplay = false
  else if (Number.isFinite(ms)) autoplay = ms > 0
  else autoplay = ride || (generated && slides.length < 2)
  const intervalSec = Number.isFinite(ms) && ms > 0 ? clampInterval(ms / 1000) : DEFAULT_INTERVAL_SEC

  // Caption placement shows in the markup itself: overlay captions carry Bootstrap's
  // carousel-caption class; this tool's "below" captions are a bare .ss-cap.
  const anyCap = scope.querySelector('.ss-cap, .carousel-caption')
  const captionPosition = anyCap
    ? anyCap.classList.contains('carousel-caption')
      ? 'overlay'
      : 'below'
    : DEFAULT_CAPTION_POSITION

  // A backdrop image means blur. Without one: a frame color in the <style> means
  // color; a <style> with no frame color means every image fit, so the code carried no
  // letterbox setting → the default. (Markup only can't tell → color, as before.)
  const letterbox = !generated || scope.querySelector('.ss-bg')
    ? 'blur'
    : !hasStyle || frameColorFromCss(css)
      ? 'color'
      : DEFAULT_LETTERBOX
  const rootId = root?.getAttribute('id') ?? ''

  return {
    generated,
    hasStyle,
    repaired,
    dropped: Math.max(0, slides.length - MAX_SLIDES),
    skipped,
    input: {
      id: generated && rootId && safeSlideshowId(rootId) === rootId ? rootId : null,
      ratio: (hasStyle && ratioFromCss(css)) || DEFAULT_RATIO,
      letterbox,
      letterboxColor: safeColor((hasStyle && frameColorFromCss(css)) || '', DEFAULT_LETTERBOX_COLOR),
      captionPosition,
      autoplay,
      intervalSec,
      maxWidthPx: hasStyle ? maxWidthFromCss(css, rootId) : null,
      slides: slides.slice(0, MAX_SLIDES),
    },
  }
}
