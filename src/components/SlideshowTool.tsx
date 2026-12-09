import { useState, useMemo, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  generateSlideshowHtml,
  generateSlideshowPreviewHtml,
  coerceSlideshowSnapshot,
  makeDefaultSlide,
  newSlideshowId,
  nearestRatio,
  ratiosMatch,
  SLIDE_RATIOS,
  MAX_SLIDES,
  MIN_SHARP_WIDTH,
  MIN_INTERVAL_SEC,
  MAX_INTERVAL_SEC,
  DEFAULT_RATIO,
  DEFAULT_LETTERBOX,
  DEFAULT_LETTERBOX_COLOR,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_INTERVAL_SEC,
  DEFAULT_MAX_WIDTH_MODE,
  DEFAULT_CUSTOM_MAX_WIDTH,
  MIN_MAX_WIDTH,
  MAX_MAX_WIDTH,
  imageWidthLimit,
  maxWidthForImages,
  clampMaxWidth,
  type MaxWidthMode,
  type SlideContent,
  type SlideRatio,
  type LetterboxMode,
  type CaptionPosition,
  type GenerateSlideshowInput,
  type SlideshowSnapshot,
} from '../lib/slideshow'
import { parseSlideshowHtml, type SlideshowImport } from '../lib/parseSlideshow'
import { safeImageSrc, IMAGE_PLACEHOLDER } from '../lib/sanitize'
import { LIVE_SITE_ORIGIN } from '../lib/config'
import { SectionLabel } from './SectionLabel'
import { MissingFields } from './MissingFields'
import { ToolActions } from './ToolActions'
import { ImportButton, type ImportParseResult } from './ImportButton'
import { ColorField } from './ColorField'

// The working draft autosaves (debounced) so a refresh or tool switch restores it.
const DRAFT_KEY = 'componentHelper-slideshow-draft'
const SAVE_DEBOUNCE_MS = 400

interface Slide extends SlideContent {
  // Render-only key (stable across reorders); never persisted or emitted.
  key: number
}

interface SlideshowState extends Omit<SlideshowSnapshot, 'slides'> {
  slides: Slide[]
}

let nextSlideKey = 0
function makeSlide(content: SlideContent = makeDefaultSlide()): Slide {
  return { ...content, key: nextSlideKey++ }
}

function defaultSettings() {
  return {
    ratio: DEFAULT_RATIO,
    letterbox: DEFAULT_LETTERBOX,
    letterboxColor: DEFAULT_LETTERBOX_COLOR,
    captionPosition: DEFAULT_CAPTION_POSITION,
    autoplay: true,
    intervalSec: DEFAULT_INTERVAL_SEC,
    maxWidthMode: DEFAULT_MAX_WIDTH_MODE,
    customMaxWidthPx: DEFAULT_CUSTOM_MAX_WIDTH,
  }
}

function initialState(): SlideshowState {
  return { id: newSlideshowId(), ...defaultSettings(), slides: [makeSlide(), makeSlide()] }
}

function toSnapshot(state: SlideshowState): SlideshowSnapshot {
  return { ...state, slides: state.slides.map(({ key: _key, ...c }) => c) }
}

// Generator input: the snapshot with its max-width mode resolved to px (or null),
// plus whether every image is known to fit the shape (then no letterbox is emitted).
function toGenInput(state: SlideshowState, autoMaxWidth: number | null, imagesFit: boolean): GenerateSlideshowInput {
  const { maxWidthMode, customMaxWidthPx, ...snap } = toSnapshot(state)
  const maxWidthPx =
    maxWidthMode === 'auto' ? autoMaxWidth : maxWidthMode === 'custom' ? clampMaxWidth(customMaxWidthPx) : null
  return { ...snap, maxWidthPx, imagesFit }
}

function loadDraft(): SlideshowState {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    const snap = raw ? coerceSlideshowSnapshot(JSON.parse(raw)) : null
    if (snap) return { ...snap, slides: snap.slides.length ? snap.slides.map(makeSlide) : [makeSlide()] }
  } catch {
    // unreadable draft → start fresh
  }
  return initialState()
}

const inputCls =
  'w-full px-2 py-1.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-500'

const segBtn = (active: boolean) =>
  `flex-1 px-2 py-1.5 rounded-lg border-2 text-xs font-medium transition-colors ${
    active ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
  }`

const LETTERBOX_OPTS: { id: LetterboxMode; label: string; blurb: string }[] = [
  { id: 'blur', label: 'Blur', blurb: 'A blurred copy of the image fills the bars (same file, no extra download).' },
  { id: 'color', label: 'Color', blurb: 'A solid color fills the bars.' },
]

const MAX_WIDTH_OPTS: { id: MaxWidthMode; label: string }[] = [
  { id: 'auto', label: 'Fit images' },
  { id: 'custom', label: 'Custom' },
  { id: 'full', label: 'Full width' },
]

const CAPTION_OPTS: { id: CaptionPosition; label: string; blurb: string }[] = [
  { id: 'overlay', label: 'Overlay', blurb: 'White text on a dark fade across the bottom of the image.' },
  { id: 'below', label: 'Below image', blurb: 'Text under the image. The slideshow is as tall as its longest caption, so it never jumps.' },
]

// Preview canvases: the live desktop content column (~1,018px) and a phone.
const CANVAS = { desktop: 1050, mobile: 390 } as const
type PreviewDevice = keyof typeof CANVAS

// ---- image checks -----------------------------------------------------------
// Resolve a slide's image the way the preview shows it (root-relative paths from the
// live site). Plain relative paths ('a.jpg') can't be resolved here → not checked.
function checkableSrc(raw: string): string | null {
  const src = safeImageSrc(raw)
  if (src === IMAGE_PLACEHOLDER) return null
  if (/^https?:\/\//i.test(src) || src.startsWith('//')) return src
  if (src.startsWith('/')) return LIVE_SITE_ORIGIN + src
  return null
}

type ImageInfo = { status: 'loading' } | { status: 'ok'; w: number; h: number } | { status: 'error' }

// Load each image once (debounced while typing) to read its natural size.
function useImageInfo(urls: string[]): Record<string, ImageInfo> {
  const [info, setInfo] = useState<Record<string, ImageInfo>>({})
  const started = useRef(new Set<string>())
  const joined = urls.join('\n')
  useEffect(() => {
    const t = setTimeout(() => {
      for (const url of joined.split('\n')) {
        if (!url || started.current.has(url)) continue
        started.current.add(url)
        setInfo(m => ({ ...m, [url]: { status: 'loading' } }))
        const img = new Image()
        img.onload = () => setInfo(m => ({ ...m, [url]: { status: 'ok', w: img.naturalWidth, h: img.naturalHeight } }))
        img.onerror = () => setInfo(m => ({ ...m, [url]: { status: 'error' } }))
        img.src = url
      }
    }, 500)
    return () => clearTimeout(t)
  }, [joined])
  return info
}

// Sizes of the slides' images that loaded (image-less or failed slides don't count).
function measuredImages(slides: SlideContent[], info: Record<string, ImageInfo>): { w: number; h: number }[] {
  const out: { w: number; h: number }[] = []
  for (const s of slides) {
    const u = checkableSrc(s.imageSrc)
    const i = u ? info[u] : undefined
    if (i?.status === 'ok') out.push({ w: i.w, h: i.h })
  }
  return out
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

// ---- preview ----------------------------------------------------------------
// The preview runs the real carousel (Bootstrap + jQuery), so its iframe allows
// scripts but NOT same-origin: the parent can't read its height, so the preview
// document posts it. The canvas renders at a fixed width and is CSS-scaled to fit.
function ScaledPreview({ srcDoc, title, width, boxClass }: { srcDoc: string; title: string; width: number; boxClass: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [boxW, setBoxW] = useState(600)
  const [contentH, setContentH] = useState(400)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const update = () => setBoxW(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return
      const d = e.data as { type?: string; height?: number }
      if (d?.type === 'ss-preview-height' && typeof d.height === 'number' && d.height > 0) setContentH(d.height)
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [])

  const scale = Math.min(1, boxW / width)
  const offsetX = Math.max(0, (boxW - width * scale) / 2)

  return (
    <div ref={boxRef} className={boxClass} style={{ height: contentH * scale, overflow: 'hidden' }}>
      <iframe
        ref={frameRef}
        key={srcDoc}
        srcDoc={srcDoc}
        title={title}
        sandbox="allow-scripts"
        style={{
          width,
          height: contentH,
          marginLeft: offsetX,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          border: 0,
          display: 'block',
          background: '#fff',
        }}
      />
    </div>
  )
}

export function SlideshowTool() {
  const [state, setState] = useState<SlideshowState>(loadDraft)
  const [copied, setCopied] = useState(false)
  const [device, setDevice] = useState<PreviewDevice>('desktop')
  const [isFullscreen, setIsFullscreen] = useState(false)
  // The slide being edited, so the preview starts on it (index into state.slides).
  const [focusIdx, setFocusIdx] = useState(0)
  const [navSlot, setNavSlot] = useState<HTMLElement | null>(null)
  // The slide list scrolls on its own; "+ Add slide" scrolls it to the new slide.
  const listRef = useRef<HTMLDivElement>(null)
  const scrollToEnd = useRef(false)

  const { ratio, letterbox, letterboxColor, captionPosition, autoplay, intervalSec, maxWidthMode, customMaxWidthPx, slides } =
    state

  // ---- derived ----
  // Nothing typed into any slide and every setting at its default: safe to replace
  // without asking (Import) or confirming (Start over).
  const defaults = defaultSettings()
  const settingsAreDefault = (Object.keys(defaults) as (keyof typeof defaults)[]).every(k => state[k] === defaults[k])
  const isPristine =
    slides.every(s => !s.imageSrc && !s.imageAlt && !s.href && !s.newTab && !s.title && !s.text) && settingsAreDefault
  const srcs = slides.map(s => checkableSrc(s.imageSrc))
  const imageInfo = useImageInfo(srcs.filter((u): u is string => u !== null))
  const infoFor = (i: number): ImageInfo | undefined => {
    const u = srcs[i]
    return u ? imageInfo[u] : undefined
  }

  const measured = measuredImages(slides, imageInfo)
  const stillMeasuring = srcs.some(u => u && (!imageInfo[u] || imageInfo[u].status === 'loading'))
  // "Fit images": the widest the slideshow can be without stretching any image.
  const autoMaxWidth = useMemo(() => maxWidthForImages(measuredImages(slides, imageInfo), ratio), [slides, imageInfo, ratio])

  // Every slide's image loaded and matches the shape, so nothing is letterboxed and the
  // letterbox setting is left out of the code. Unmeasured images (loading, failed, or a
  // relative path) can't be vouched for, so they keep the letterbox.
  const imagesFit =
    slides.some(s => s.imageSrc.trim()) &&
    slides.every((s, i) => {
      if (!s.imageSrc.trim()) return true // a preview placeholder, drawn at the shape
      const info = infoFor(i)
      return info?.status === 'ok' && ratiosMatch(info.w / info.h, ratio)
    })

  const genInput: GenerateSlideshowInput = useMemo(
    () => toGenInput(state, autoMaxWidth, imagesFit),
    [state, autoMaxWidth, imagesFit],
  )
  // Every slide needs an image and alt text; no code is generated until they all do.
  // (Image-less slides still preview as placeholders.)
  const missing = slides
    .map((s, i) => {
      const noImage = !s.imageSrc.trim()
      const noAlt = !s.imageAlt.trim()
      const what = noImage && noAlt ? 'an image and alt text' : noImage ? 'an image' : noAlt ? 'alt text' : ''
      return what ? `Add ${what} to slide ${i + 1}.` : ''
    })
    .filter(Boolean)
  const isComplete = missing.length === 0
  // Anything typed into any slide (settings alone don't count).
  const started = slides.some(s => [s.imageSrc, s.imageAlt, s.href, s.title, s.text].some(v => v.trim() !== ''))

  // The preview shows every slide (image-less ones as placeholders), so it can start
  // on exactly the slide being edited.
  const activeIndex = Math.min(focusIdx, slides.length - 1)
  const debouncedInput = useDebounced(genInput, 300)
  const previewHtml = useMemo(
    () => generateSlideshowPreviewHtml(debouncedInput, { activeIndex, placeholders: true }),
    [debouncedInput, activeIndex],
  )
  const html = useMemo(() => (isComplete ? generateSlideshowHtml(genInput) : ''), [isComplete, genInput])

  // Suggest a ratio when most loaded images share one that isn't the current ratio.
  // (Cheap — a handful of slides — so it's computed each render.)
  const ratioSuggestion = ((): { ratio: SlideRatio; count: number; total: number } | null => {
    const loaded = measured
    if (loaded.length === 0) return null
    const counts = new Map<SlideRatio, number>()
    for (const { w, h } of loaded) {
      const r = nearestRatio(w / h)
      if (ratiosMatch(w / h, r)) counts.set(r, (counts.get(r) ?? 0) + 1)
    }
    const [best, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0]
    if (!best || best === ratio || n * 2 < loaded.length) return null
    return { ratio: best, count: n, total: loaded.length }
  })()

  // ---- effects ----
  useEffect(() => {
    const list = listRef.current
    if (list && scrollToEnd.current) list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' })
    scrollToEnd.current = false
  }, [slides.length])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNavSlot(document.getElementById('tool-nav-slot'))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(toSnapshot(state)))
      } catch {
        // ignore quota / disabled-storage errors
      }
    }, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [state])

  useEffect(() => {
    if (!isFullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isFullscreen])

  // ---- handlers ----
  const set = (patch: Partial<SlideshowState>) => setState(s => ({ ...s, ...patch }))

  const updateSlide = (key: number, patch: Partial<SlideContent>) =>
    setState(s => ({ ...s, slides: s.slides.map(sl => (sl.key === key ? { ...sl, ...patch } : sl)) }))

  const addSlide = () => {
    scrollToEnd.current = true
    setState(s => (s.slides.length >= MAX_SLIDES ? s : { ...s, slides: [...s.slides, makeSlide()] }))
    setFocusIdx(slides.length)
  }

  const removeSlide = (key: number) => setState(s => ({ ...s, slides: s.slides.filter(sl => sl.key !== key) }))

  const moveSlide = (index: number, dir: -1 | 1) => {
    const target = index + dir
    if (target < 0 || target >= slides.length) return
    setState(s => {
      const next = [...s.slides]
      ;[next[index], next[target]] = [next[target], next[index]]
      return { ...s, slides: next }
    })
    setFocusIdx(target)
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(html).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  // Start over: a blank slideshow with a fresh id.
  const handleStartOver = () => {
    setState(initialState())
    setFocusIdx(0)
    setCopied(false)
  }

  // Reset only the look settings, keeping the slides.
  const handleResetSettings = () => set(defaultSettings())

  // ---- import ----

  const parseImport = (raw: string): ImportParseResult<SlideshowImport> => {
    const parsed = parseSlideshowHtml(raw)
    if (!parsed) {
      return {
        ok: false,
        error:
          "Couldn't find any slides in that HTML. Paste a slideshow this tool generated, or an existing Bootstrap carousel (the whole block, or at least its carousel-item markup).",
      }
    }
    const { input, generated, hasStyle, repaired, dropped, skipped } = parsed
    const n = input.slides.length
    const notes: string[] = []
    if (!generated) {
      notes.push(
        'This is an older hand-made carousel. It gets a new unique id, visible arrows, and a fixed 16:9 shape — check the ratio suggestion once the images load. Replace the old block with the new code when you copy it.',
      )
    } else if (!hasStyle) {
      notes.push('No <style> block was found, so the ratio and letterbox color used defaults.')
    }
    if (repaired.length > 0) {
      notes.push(
        `Repaired the image URL on slide${repaired.length === 1 ? '' : 's'} ${repaired.join(', ')}: stray markup was stuck to the end of it (this is what made the old slideshow jump).`,
      )
    }
    const noAlt = input.slides.filter(s => !s.imageAlt).length
    if (noAlt > 0) notes.push(`${noAlt} slide${noAlt === 1 ? ' has' : 's have'} no alt text — add it before copying.`)
    if (skipped > 0) notes.push(`${skipped} slide${skipped === 1 ? ' was' : 's were'} skipped because no image was found.`)
    if (dropped > 0) notes.push(`Only the first ${MAX_SLIDES} slides were kept (${dropped} dropped).`)
    const neutralized = input.slides.filter(s => s.href === '#').length
    if (neutralized > 0) notes.push(`${neutralized} slide link${neutralized === 1 ? ' points' : 's point'} to “#”. Check ${neutralized === 1 ? 'it' : 'them'}.`)
    return {
      ok: true,
      value: parsed,
      summary: `Imported ${generated ? 'a slideshow' : 'an older carousel'} with ${n} slide${n === 1 ? '' : 's'}.`,
      notes,
    }
  }

  const applyImport = ({ input, generated }: SlideshowImport) => {
    const { maxWidthPx, ...rest } = input
    setState({
      ...rest,
      id: input.id ?? newSlideshowId(),
      // A cap in the pasted code comes back as a custom width. No cap means this
      // tool's output was full width; an older carousel gets the no-stretch default.
      maxWidthMode: maxWidthPx != null ? 'custom' : generated ? 'full' : DEFAULT_MAX_WIDTH_MODE,
      customMaxWidthPx: maxWidthPx ?? DEFAULT_CUSTOM_MAX_WIDTH,
      slides: input.slides.map(makeSlide),
    })
    setFocusIdx(0)
    setCopied(false)
  }

  // ---- render helpers ----
  const slideWarnings = (i: number): { tone: 'warn' | 'info'; text: string }[] => {
    const info = infoFor(i)
    if (!info || info.status === 'loading') return []
    if (info.status === 'error') {
      return [{ tone: 'warn', text: 'This image didn’t load. Check the URL (paths starting with /portals/… are loaded from www.army.edu).' }]
    }
    const out: { tone: 'warn' | 'info'; text: string }[] = []
    // How wide the slideshow can get before this image is shown larger than its size.
    const limit = imageWidthLimit(info.w, info.h, ratio)
    const want = `Use one at least ${MIN_SHARP_WIDTH.toLocaleString()}px wide`
    if (maxWidthMode === 'full' && limit < MIN_SHARP_WIDTH) {
      out.push({ tone: 'warn', text: `Only ${info.w}px wide, so it’ll look soft stretched across a full-width slideshow. ${want}.` })
    } else if (maxWidthMode === 'custom' && limit < clampMaxWidth(customMaxWidthPx)) {
      out.push({
        tone: 'warn',
        text: `Only ${info.w}px wide, so it’ll be stretched in a slideshow up to ${clampMaxWidth(customMaxWidthPx)}px wide. ${want}, or lower the max width.`,
      })
    } else if (maxWidthMode === 'auto' && limit < MIN_SHARP_WIDTH) {
      out.push({
        tone: 'warn',
        text:
          limit === autoMaxWidth
            ? `Only ${info.w}px wide. As the smallest image, it holds the slideshow to ${limit}px wide. ${want} so it can fill the column.`
            : `Only ${info.w}px wide. ${want} so the slideshow can fill the column.`,
      })
    }
    if (!ratiosMatch(info.w / info.h, ratio)) {
      out.push({
        tone: 'info',
        text: `${info.w}×${info.h} (about ${nearestRatio(info.w / info.h)}) — it’ll be letterboxed in the ${ratio} frame.`,
      })
    }
    return out
  }

  const thumbSrc = (i: number) => srcs[i] ?? null

  return (
    <>
    <ToolActions
      canDiscard={!isPristine || slides.length !== 2}
      onDiscard={handleStartOver}
      discardWhat="every slide and setting"
      onResetSettings={handleResetSettings}
      canResetSettings={!settingsAreDefault}
      resetHint="Shape, letterbox, max width, captions, and autoplay go back to their defaults. Your slides are kept."
    />
    <div className="flex flex-col xl:flex-row gap-4 items-start">
      {navSlot &&
        createPortal(
          <ImportButton
            title="Import a slideshow"
            intro={
              <>
                Paste a slideshow this tool generated, or an existing hand-made Bootstrap carousel (like the{' '}
                <code className="text-[11px]">myCarousel</code> blocks on the site) to upgrade it. Images, alt text,
                links, captions, and autoplay come across.
              </>
            }
            parse={parseImport}
            replaceWarning={isPristine ? null : 'This replaces the slides and settings currently in the editor.'}
            onApply={applyImport}
          />,
          navSlot,
        )}

      {/* ── COLUMN 1: Settings ── */}
      <div className="w-full xl:w-72 shrink-0 space-y-4">
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionLabel number={1} title="Shape" done={true} />
          <div className="grid grid-cols-3 gap-1.5">
            {SLIDE_RATIOS.map(r => (
              <button key={r} type="button" onClick={() => set({ ratio: r })} className={segBtn(ratio === r)}>
                {r}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-400">Every slide uses this shape, so the slideshow never changes height.</p>
          {ratioSuggestion && (
            <div className="mt-2 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1.5 text-xs text-blue-800 flex items-center gap-2">
              <span className="flex-1">
                {ratioSuggestion.count} of {ratioSuggestion.total} images are {ratioSuggestion.ratio}.
              </span>
              <button
                type="button"
                onClick={() => set({ ratio: ratioSuggestion.ratio })}
                className="px-2 py-0.5 rounded bg-blue-600 text-white font-medium hover:bg-blue-700"
              >
                Use {ratioSuggestion.ratio}
              </button>
            </div>
          )}

          <label className="block text-xs font-medium text-gray-700 mb-1 mt-4">Letterbox (when an image doesn’t fit)</label>
          <div className="flex gap-2">
            {LETTERBOX_OPTS.map(o => (
              <button key={o.id} type="button" onClick={() => set({ letterbox: o.id })} className={segBtn(letterbox === o.id)}>
                {o.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-400">{LETTERBOX_OPTS.find(o => o.id === letterbox)?.blurb}</p>
          {imagesFit && (
            <p className="mt-2 rounded-lg bg-green-50 border border-green-200 px-2.5 py-1.5 text-xs text-green-800">
              Every image fits the {ratio} shape, so nothing is letterboxed and this setting isn’t in the code.
            </p>
          )}
          {letterbox === 'color' && (
            <div className="mt-3">
              <ColorField
                label="Letterbox color"
                value={letterboxColor}
                onChange={v => set({ letterboxColor: v })}
                defaultValue={DEFAULT_LETTERBOX_COLOR}
              />
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionLabel number={2} title="Max width" done={true} />
          <div className="flex gap-1.5">
            {MAX_WIDTH_OPTS.map(o => (
              <button key={o.id} type="button" onClick={() => set({ maxWidthMode: o.id })} className={segBtn(maxWidthMode === o.id)}>
                {o.label}
              </button>
            ))}
          </div>
          {maxWidthMode === 'auto' && (
            <p className="mt-2 text-xs text-gray-400">
              {autoMaxWidth != null ? (
                <>
                  Up to <span className="font-medium text-gray-600">{autoMaxWidth.toLocaleString()}px</span> wide, the
                  largest size that doesn’t stretch any image. Fills narrower columns; centered in wider ones.
                  {stillMeasuring && ' (Still measuring some images.)'}
                </>
              ) : stillMeasuring ? (
                'Measuring the images…'
              ) : (
                'No images could be measured yet, so for now it fills its column.'
              )}
            </p>
          )}
          {maxWidthMode === 'custom' && (
            <div className="mt-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Max width (px)</label>
              <input
                type="number"
                step="10"
                min={MIN_MAX_WIDTH}
                max={MAX_MAX_WIDTH}
                value={customMaxWidthPx}
                onChange={e => set({ customMaxWidthPx: parseFloat(e.target.value) })}
                onBlur={() => set({ customMaxWidthPx: clampMaxWidth(customMaxWidthPx) })}
                className={inputCls}
              />
              {autoMaxWidth != null && autoMaxWidth !== clampMaxWidth(customMaxWidthPx) && (
                <div className="mt-2 rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1.5 text-xs text-blue-800 flex items-center gap-2">
                  <span className="flex-1">
                    The smallest image allows {autoMaxWidth.toLocaleString()}px without stretching.
                  </span>
                  <button
                    type="button"
                    onClick={() => set({ customMaxWidthPx: autoMaxWidth })}
                    className="px-2 py-0.5 rounded bg-blue-600 text-white font-medium hover:bg-blue-700 whitespace-nowrap"
                  >
                    Use {autoMaxWidth.toLocaleString()}px
                  </button>
                </div>
              )}
              <p className="mt-2 text-xs text-gray-400">Fills narrower columns; centered in wider ones.</p>
            </div>
          )}
          {maxWidthMode === 'full' && (
            <p className="mt-2 text-xs text-gray-400">
              Always fills its column, however wide.
              {autoMaxWidth != null && ` Images stretch past ${autoMaxWidth.toLocaleString()}px.`}
            </p>
          )}
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionLabel number={3} title="Captions" done={true} />
          <div className="flex gap-2">
            {CAPTION_OPTS.map(o => (
              <button
                key={o.id}
                type="button"
                onClick={() => set({ captionPosition: o.id })}
                className={segBtn(captionPosition === o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-400">{CAPTION_OPTS.find(o => o.id === captionPosition)?.blurb}</p>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <SectionLabel number={4} title="Autoplay" done={true} />
          <label className="flex items-center gap-2 text-xs font-medium text-gray-700">
            <input type="checkbox" checked={autoplay} onChange={e => set({ autoplay: e.target.checked })} />
            Advance slides automatically
          </label>
          {autoplay && (
            <div className="mt-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Seconds per slide</label>
              <input
                type="number"
                step="0.5"
                min={MIN_INTERVAL_SEC}
                max={MAX_INTERVAL_SEC}
                value={intervalSec}
                onChange={e => set({ intervalSec: parseFloat(e.target.value) })}
                className={inputCls}
              />
            </div>
          )}
          <p className="mt-2 text-xs text-gray-400">
            {autoplay
              ? 'Pauses while the pointer is over it. Visitors can always use the arrows or swipe.'
              : 'Visitors move through slides with the arrows or by swiping. Easiest for people sensitive to motion.'}
          </p>
        </div>
      </div>
      {/* ── END COLUMN 1 ── */}

      {/* ── COLUMN 2: Slides — scrolls on its own (and stays put while the page scrolls)
          so the preview stays in view while editing ── */}
      <div className="w-full xl:w-96 shrink-0 xl:sticky xl:top-4">
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 flex flex-col xl:max-h-[calc(100vh-10.5rem)]">
          <SectionLabel number={5} title={`Slides (${slides.length})`} done={isComplete} />
          <div ref={listRef} className="space-y-3 min-h-0 flex-1 xl:overflow-y-auto overscroll-contain -mx-1 px-1 py-0.5">
            {slides.map((slide, i) => {
              const warnings = slideWarnings(i)
              const thumb = thumbSrc(i)
              const needsAlt = slide.imageSrc.trim() !== '' && slide.imageAlt.trim() === ''
              return (
                <div
                  key={slide.key}
                  className={`rounded-lg border p-2 ${focusIdx === i ? 'border-blue-300 bg-blue-50/30' : 'border-gray-200'}`}
                  onFocus={() => setFocusIdx(i)}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-semibold text-gray-400">Slide {i + 1}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveSlide(i, -1)}
                        disabled={i === 0}
                        aria-label={`Move slide ${i + 1} up`}
                        className="px-1.5 py-0.5 text-xs rounded border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSlide(i, 1)}
                        disabled={i === slides.length - 1}
                        aria-label={`Move slide ${i + 1} down`}
                        className="px-1.5 py-0.5 text-xs rounded border border-gray-200 text-gray-500 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSlide(slide.key)}
                        disabled={slides.length === 1}
                        aria-label={`Remove slide ${i + 1}`}
                        className="px-1.5 py-0.5 text-xs rounded border border-red-200 text-red-500 hover:bg-red-50 disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2 mb-1.5">
                    <div className="w-20 h-12 shrink-0 rounded bg-gray-100 overflow-hidden flex items-center justify-center">
                      {thumb ? (
                        <img src={thumb} alt="" className="w-full h-full object-contain" />
                      ) : (
                        <span className="text-[10px] text-gray-400">No image</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <input
                        type="text"
                        value={slide.imageSrc}
                        onChange={e => updateSlide(slide.key, { imageSrc: e.target.value })}
                        placeholder="Image URL (/Portals/… or https://…) *"
                        aria-label={`Slide ${i + 1} image URL`}
                        className={`${inputCls} font-mono`}
                      />
                      <input
                        type="text"
                        value={slide.imageAlt}
                        onChange={e => updateSlide(slide.key, { imageAlt: e.target.value })}
                        placeholder="Alt text (describe the image) *"
                        aria-label={`Slide ${i + 1} alt text`}
                        aria-invalid={needsAlt}
                        className={`${inputCls} ${needsAlt ? 'border-red-400' : ''}`}
                      />
                    </div>
                  </div>

                  {warnings.map(w => (
                    <p
                      key={w.text}
                      className={`mb-1.5 rounded px-2 py-1 text-[11px] ${
                        w.tone === 'warn'
                          ? 'bg-amber-50 border border-amber-200 text-amber-800'
                          : 'bg-gray-50 border border-gray-200 text-gray-600'
                      }`}
                    >
                      {w.tone === 'warn' ? '⚠ ' : ''}
                      {w.text}
                    </p>
                  ))}

                  <details className="group" open={slide.href !== '' || slide.title !== '' || slide.text !== '' || undefined}>
                    <summary className="cursor-pointer text-[11px] font-medium text-gray-500 select-none">
                      Link &amp; caption <span className="font-normal text-gray-400">(optional)</span>
                    </summary>
                    <div className="mt-1.5 space-y-1.5">
                      <input
                        type="text"
                        value={slide.href}
                        onChange={e => updateSlide(slide.key, { href: e.target.value })}
                        placeholder="Link URL — clicking the image goes here"
                        aria-label={`Slide ${i + 1} link URL`}
                        className={`${inputCls} font-mono`}
                      />
                      {slide.href.trim() !== '' && (
                        <label className="flex items-center gap-1.5 text-[11px] text-gray-600">
                          <input
                            type="checkbox"
                            checked={slide.newTab}
                            onChange={e => updateSlide(slide.key, { newTab: e.target.checked })}
                          />
                          Open in a new tab
                        </label>
                      )}
                      <input
                        type="text"
                        value={slide.title}
                        onChange={e => updateSlide(slide.key, { title: e.target.value })}
                        placeholder="Caption title"
                        aria-label={`Slide ${i + 1} caption title`}
                        className={inputCls}
                      />
                      <textarea
                        value={slide.text}
                        onChange={e => updateSlide(slide.key, { text: e.target.value })}
                        placeholder="Caption text"
                        aria-label={`Slide ${i + 1} caption text`}
                        rows={2}
                        className={`${inputCls} resize-y`}
                      />
                    </div>
                  </details>
                </div>
              )
            })}
          </div>
          <button
            type="button"
            onClick={addSlide}
            disabled={slides.length >= MAX_SLIDES}
            className="mt-3 shrink-0 w-full px-3 py-1.5 rounded-lg border-2 border-dashed border-gray-300 text-xs font-medium text-gray-500 hover:border-blue-400 hover:text-blue-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            + Add slide
          </button>
          <p className="mt-2 shrink-0 text-xs text-gray-400">Each slide needs an image and alt text. Links and captions are optional.</p>
        </div>
      </div>
      {/* ── END COLUMN 2 ── */}

      {/* ── COLUMN 3: Live preview + HTML code ── */}
      <div className="w-full xl:flex-1 min-w-0">
        <div className="rounded-xl overflow-hidden border border-gray-200 bg-white shadow-sm">
          <div className="bg-gray-100 px-3 py-1.5 border-b border-gray-200 flex items-center gap-3 flex-wrap">
            <span className="text-xs text-gray-500 font-medium">Live preview</span>
            <div className="flex gap-1" role="group" aria-label="Preview width">
              {(['desktop', 'mobile'] as const).map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDevice(d)}
                  aria-pressed={device === d}
                  className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                    device === d ? 'border-blue-500 bg-white text-blue-700' : 'border-gray-300 text-gray-600 hover:bg-white'
                  }`}
                >
                  {d === 'desktop' ? 'Desktop' : 'Mobile'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="ml-auto text-[11px] font-medium px-2 py-0.5 rounded border border-gray-300 text-gray-600 hover:bg-white"
            >
              ⛶ Fullscreen
            </button>
          </div>
          <ScaledPreview srcDoc={previewHtml} title="Slideshow live preview" width={CANVAS[device]} boxClass="bg-white" />
        </div>
        {/* HTML output, below the preview */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 mt-4">
          <SectionLabel number={6} title="Your HTML code" done={false} />
          {isComplete ? (
            <>
              <p className="text-xs text-gray-500 mb-3">Copy and paste into your DNN Text/HTML module.</p>
              <div className="bg-gray-900 rounded-lg overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700">
                  <span className="text-xs text-gray-400 font-medium">HTML</span>
                  <button
                    onClick={handleCopy}
                    className={`text-xs font-medium px-3 py-1 rounded-md transition-colors ${
                      copied ? 'bg-green-500 text-white' : 'bg-gray-700 text-gray-200 hover:bg-gray-600'
                    }`}
                  >
                    {copied ? '✓ Copied!' : 'Copy to clipboard'}
                  </button>
                </div>
                <pre
                  className="p-3 text-xs text-green-300 overflow-x-auto overflow-y-auto whitespace-pre font-mono leading-relaxed"
                  style={{ maxHeight: '500px' }}
                >
                  {html}
                </pre>
              </div>
            </>
          ) : (
            <MissingFields
              started={started}
              missing={missing}
              idle="Add an image and alt text to each slide to generate the code."
            />
          )}
        </div>
      </div>
      {/* ── END COLUMN 3 ── */}

      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex flex-col p-4" onClick={() => setIsFullscreen(false)}>
          <div className="flex justify-end mb-2">
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="text-sm font-medium px-3 py-1 rounded bg-white text-gray-800 hover:bg-gray-100"
            >
              ✕ Close
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto rounded-lg bg-white" onClick={e => e.stopPropagation()}>
            <ScaledPreview srcDoc={previewHtml} title="Slideshow fullscreen preview" width={CANVAS[device]} boxClass="bg-white" />
          </div>
        </div>
      )}
    </div>
    </>
  )
}
