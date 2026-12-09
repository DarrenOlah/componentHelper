import { describe, it, expect } from 'vitest'
import {
  generateSlideshowHtml,
  generateSlideshowPreviewHtml,
  coerceSlideshowSnapshot,
  clampInterval,
  nearestRatio,
  ratiosMatch,
  safeSlideshowId,
  newSlideshowId,
  makeDefaultSlide,
  placeholderSvg,
  imageWidthLimit,
  maxWidthForImages,
  MAX_SLIDES,
  type GenerateSlideshowInput,
  type SlideContent,
} from './slideshow'

const slide = (over: Partial<SlideContent> = {}): SlideContent => ({
  ...makeDefaultSlide(),
  imageSrc: '/portals/153/a.jpg',
  imageAlt: 'Alpha',
  ...over,
})

const base: GenerateSlideshowInput = {
  id: 'ss-test01',
  ratio: '16:9',
  letterbox: 'blur',
  letterboxColor: '#000000',
  captionPosition: 'overlay',
  autoplay: true,
  intervalSec: 5,
  maxWidthPx: null,
  slides: [slide(), slide({ imageSrc: 'https://media.defense.gov/b.png', imageAlt: 'Beta' })],
}

const gen = (over: Partial<GenerateSlideshowInput> = {}, opts = {}) => generateSlideshowHtml({ ...base, ...over }, opts)

describe('generateSlideshowHtml — structure', () => {
  it('emits a Bootstrap 4 carousel wired to its own id', () => {
    const html = gen()
    expect(html).toContain('<div class="carousel slide" id="ss-test01" data-ride="carousel" data-interval="5000">')
    expect(html).toContain('<li class="active" data-target="#ss-test01" data-slide-to="0"></li>')
    expect(html).toContain('<li data-target="#ss-test01" data-slide-to="1"></li>')
    expect(html).toContain('href="#ss-test01" role="button" data-slide="prev"')
    expect(html).toContain('href="#ss-test01" role="button" data-slide="next"')
    expect(html.match(/class="carousel-item active"/g)).toHaveLength(1)
    expect(html.match(/class="carousel-item/g)).toHaveLength(2)
  })

  it('shows visible arrow icons with screen-reader labels', () => {
    const html = gen()
    expect(html).toContain('<span class="carousel-control-prev-icon" aria-hidden="true"></span><span class="sr-only">Previous slide</span>')
    expect(html).toContain('<span class="carousel-control-next-icon" aria-hidden="true"></span><span class="sr-only">Next slide</span>')
  })

  it('keeps Bootstrap’s default thin-bar indicators (no indicator styling)', () => {
    const html = gen()
    expect(html).toContain('<ol class="carousel-indicators" aria-hidden="true">')
    expect(html).not.toMatch(/carousel-indicators li\{/)
  })

  it('locks every slide to the chosen ratio and letterboxes with object-fit: contain', () => {
    const html = gen({ ratio: '3:2' })
    expect(html).toContain('#ss-test01 .ss-frame{position:relative;aspect-ratio:3/2;overflow:hidden;background:#000000}')
    expect(html).toContain('#ss-test01 .ss-frame img{object-fit:contain}')
  })

  it('blur letterbox: a cropped, blurred copy of the same image behind it', () => {
    const html = gen()
    expect(html).toContain('<img class="ss-bg" src="/portals/153/a.jpg" alt="" />')
    expect(html).toContain('.ss-bg{object-fit:cover;filter:blur(20px)')
  })

  it('color letterbox: no backdrop image, the chosen color behind the image', () => {
    const html = gen({ letterbox: 'color', letterboxColor: '#221F20' })
    expect(html).not.toContain('ss-bg')
    expect(html).toContain('background:#221F20}')
  })

  it('images that all fit: the letterbox setting changes nothing in the code', () => {
    const blur = gen({ imagesFit: true })
    const color = gen({ imagesFit: true, letterbox: 'color', letterboxColor: '#221F20' })
    expect(color).toBe(blur)
    expect(blur).not.toContain('ss-bg')
    expect(blur).not.toContain('background:#')
    expect(blur).not.toContain('blur(')
    expect(blur).toContain('#ss-test01 .ss-frame{position:relative;aspect-ratio:16/9;overflow:hidden}')
    // Covers the frame, so a within-tolerance mismatch can't leave a hairline bar.
    expect(blur).toContain('#ss-test01 .ss-frame img{object-fit:cover}')
  })

  it('autoplay off → data-interval="false" (still data-ride, so swipe works)', () => {
    expect(gen({ autoplay: false })).toContain('data-ride="carousel" data-interval="false"')
  })

  it('clamps the interval and emits milliseconds', () => {
    expect(gen({ intervalSec: 7.5 })).toContain('data-interval="7500"')
    expect(gen({ intervalSec: 0.2 })).toContain('data-interval="2000"')
    expect(gen({ intervalSec: 999 })).toContain('data-interval="30000"')
  })

  it('a single slide has no indicators, arrows, or carousel wiring', () => {
    const html = gen({ slides: [slide()] })
    expect(html).not.toContain('data-ride')
    expect(html).not.toContain('carousel-indicators')
    expect(html).not.toContain('carousel-control')
    expect(html).toContain('carousel-item active')
  })

  it('skips slides with no image', () => {
    const html = gen({ slides: [slide(), slide({ imageSrc: '  ' }), slide({ imageAlt: 'Gamma' })] })
    expect(html.match(/class="carousel-item/g)).toHaveLength(2)
    expect(html).toContain('data-slide-to="1"')
    expect(html).not.toContain('data-slide-to="2"')
  })

  it('is XHTML-valid: self-closed images, no @font-face, no <script>', () => {
    const html = gen({ slides: [slide({ title: 'T', text: 'x' }), slide()] })
    expect(html).not.toMatch(/<img(?![^>]*\/>)/)
    expect(html).not.toContain('@font-face')
    expect(html).not.toContain('<script')
  })
})

describe('generateSlideshowHtml — links and captions', () => {
  it('links the image; new tab adds target, rel, and an announcement', () => {
    const html = gen({ slides: [slide({ href: '/News/x' }), slide({ href: 'https://a.example/', newTab: true })] })
    expect(html).toContain('<a href="/News/x"><img src="/portals/153/a.jpg" alt="Alpha" /></a>')
    expect(html).toContain(
      '<a href="https://a.example/" target="_blank" rel="noopener"><img src="/portals/153/a.jpg" alt="Alpha" /><span class="sr-only"> (opens in a new tab)</span></a>',
    )
  })

  it('overlay captions use Bootstrap’s carousel-caption with a scrim', () => {
    const html = gen({ slides: [slide({ title: 'Hello', text: 'Line 1\nLine 2' }), slide()] })
    expect(html).toContain('<div class="carousel-caption ss-cap"><p class="ss-title">Hello</p><p>Line 1<br />Line 2</p></div>')
    expect(html).toContain('.ss-cap{left:0;right:0;bottom:0;')
  })

  it('a blank caption emits nothing for that slide', () => {
    const html = gen({ slides: [slide({ title: 'Only one' }), slide()] })
    expect(html.match(/ss-cap"/g)).toHaveLength(1)
  })

  it('no captions anywhere → no caption CSS', () => {
    expect(gen()).not.toContain('.ss-cap')
  })

  it('captions below: equal-height slides, indicators + arrows kept on the image', () => {
    const html = gen({ captionPosition: 'below', slides: [slide({ text: 'Below' }), slide()] })
    expect(html).toContain('<div class="ss-cap"><p>Below</p></div>')
    expect(html).toContain('#ss-test01 .carousel-item{display:block;visibility:hidden}')
    expect(html).toContain('#ss-test01 .carousel-indicators{top:0;bottom:auto;margin-top:calc(56.25% - 2.5rem)}')
    expect(html).toContain('aspect-ratio:15/56.25}')
  })

  it('escapes text, attributes, and neutralizes unsafe URLs', () => {
    const html = gen({
      slides: [
        slide({ imageSrc: 'javascript:alert(1)', imageAlt: '"><script>', href: 'javascript:x()', title: '<b>&' }),
        slide(),
      ],
    })
    expect(html).not.toContain('javascript:')
    expect(html).toContain('alt="&quot;&gt;&lt;script&gt;"')
    expect(html).toContain('<a href="#">')
    expect(html).toContain('<p class="ss-title">&lt;b&gt;&amp;</p>')
  })

  it('falls back to a safe id and color when given unsafe values', () => {
    const html = gen({ id: 'x"}body{', letterbox: 'color', letterboxColor: 'red;}' })
    expect(html).toContain('id="ss-slideshow"')
    expect(html).toContain('background:#000000}')
  })
})

describe('preview-only options', () => {
  it('activeIndex picks the starting slide and indicator', () => {
    const html = gen({}, { activeIndex: 1 })
    expect(html).toContain('<li class="active" data-target="#ss-test01" data-slide-to="1"></li>')
    expect(html.indexOf('carousel-item active')).toBeGreaterThan(html.indexOf('a.jpg'))
  })

  it('assetOrigin prefixes root-relative image paths only', () => {
    const html = gen({}, { assetOrigin: 'https://www.army.edu' })
    expect(html).toContain('src="https://www.army.edu/portals/153/a.jpg"')
    expect(html).toContain('src="https://media.defense.gov/b.png"')
  })

  it('the preview document loads Bootstrap 4.3.1 + jQuery; the copy output does not', () => {
    const doc = generateSlideshowPreviewHtml(base)
    expect(doc).toContain('vendor/bootstrap-4.3.1/bootstrap.bundle.min.js')
    expect(doc).toContain('vendor/jquery-3.7.1/jquery.min.js')
    expect(doc).toContain('src="https://www.army.edu/portals/153/a.jpg"')
    expect(gen()).not.toContain('vendor/')
  })
})

describe('helpers', () => {
  it('nearestRatio / ratiosMatch', () => {
    expect(nearestRatio(400 / 267)).toBe('3:2')
    expect(nearestRatio(1600 / 900)).toBe('16:9')
    expect(nearestRatio(1)).toBe('1:1')
    expect(ratiosMatch(1600 / 900, '16:9')).toBe(true)
    expect(ratiosMatch(400 / 267, '3:2')).toBe(true)
    expect(ratiosMatch(4 / 3, '16:9')).toBe(false)
  })

  it('clampInterval', () => {
    expect(clampInterval(NaN)).toBe(5)
    expect(clampInterval(4.3)).toBe(4.5)
  })

  it('ids', () => {
    expect(newSlideshowId()).toMatch(/^ss-[a-z0-9]{6}$/)
    expect(safeSlideshowId(' ss-abc ')).toBe('ss-abc')
    expect(safeSlideshowId('1abc')).toBe('ss-slideshow')
  })
})

describe('coerceSlideshowSnapshot', () => {
  it('round-trips a valid snapshot', () => {
    const snap = { ...base, maxWidthPx: undefined, maxWidthMode: 'custom', customMaxWidthPx: 800 }
    delete snap.maxWidthPx
    expect(coerceSlideshowSnapshot(JSON.parse(JSON.stringify(snap)))).toEqual(snap)
  })

  it('defaults the max width to auto (no stretching) for older drafts', () => {
    const out = coerceSlideshowSnapshot({ slides: [] })!
    expect(out.maxWidthMode).toBe('auto')
    expect(out.customMaxWidthPx).toBe(1000)
    expect(coerceSlideshowSnapshot({ slides: [], maxWidthMode: 'x', customMaxWidthPx: 5 })!.customMaxWidthPx).toBe(200)
  })

  it('repairs a junk blob field by field', () => {
    const out = coerceSlideshowSnapshot({
      id: '<bad>',
      ratio: '5:1',
      letterbox: 'x',
      autoplay: 'yes',
      intervalSec: 100,
      slides: [null, { imageSrc: 'a.jpg', newTab: 'true' }, ...Array(30).fill({})],
    })!
    expect(out.id).toBe('ss-slideshow')
    expect(out.ratio).toBe('16:9')
    expect(out.letterbox).toBe('blur')
    expect(out.autoplay).toBe(true)
    expect(out.intervalSec).toBe(30)
    expect(out.slides).toHaveLength(MAX_SLIDES)
    expect(out.slides[0]).toEqual(makeDefaultSlide())
    expect(out.slides[1].newTab).toBe(false)
  })

  it('rejects non-snapshots', () => {
    expect(coerceSlideshowSnapshot(null)).toBeNull()
    expect(coerceSlideshowSnapshot({ slides: 'x' })).toBeNull()
  })
})

describe('preview placeholders', () => {
  const empty: GenerateSlideshowInput = { ...base, slides: [makeDefaultSlide(), slide({ title: 'Cap' }), makeDefaultSlide()] }

  it('shows image-less slides as labeled placeholders in the preview', () => {
    const html = generateSlideshowHtml(empty, { placeholders: true })
    expect(html.match(/class="carousel-item/g)).toHaveLength(3)
    expect(html).toContain('data-slide-to="2"')
    expect(html).toContain(encodeURIComponent('Slide 1</text>'))
    expect(html).toContain(encodeURIComponent('Slide 3</text>'))
    expect(html).toContain(encodeURIComponent('Add an image</text>'))
    // No blurred backdrop for a placeholder.
    expect(html.match(/class="ss-bg"/g)).toHaveLength(1)
  })

  it('never reaches the copy output', () => {
    const html = generateSlideshowHtml(empty)
    expect(html.match(/class="carousel-item/g)).toHaveLength(1)
    expect(html).not.toContain(encodeURIComponent('Add an image'))
    expect(html).not.toContain('data:image/svg+xml')
  })

  it('placeholder matches the slideshow ratio', () => {
    expect(decodeURIComponent(placeholderSvg('16:9', 1))).toContain("width='1600' height='900'")
    expect(decodeURIComponent(placeholderSvg('1:1', 1))).toContain("width='1600' height='1600'")
  })

  it('the preview document turns placeholders on only when asked', () => {
    expect(generateSlideshowPreviewHtml(empty, { placeholders: true })).toContain('data:image/svg+xml')
    expect(generateSlideshowPreviewHtml(empty)).not.toContain('data:image/svg+xml')
  })
})

describe('max width', () => {
  it('caps and centers the slideshow when set', () => {
    expect(gen({ maxWidthPx: 799 })).toContain('#ss-test01{max-width:799px;margin-left:auto;margin-right:auto}')
    expect(gen({ maxWidthPx: 50 })).toContain('max-width:200px;')
    expect(gen()).not.toContain('max-width')
  })

  it('per-image limit: width when fitted by width, height × ratio when fitted by height', () => {
    expect(imageWidthLimit(1600, 900, '16:9')).toBe(1600)
    expect(imageWidthLimit(400, 267, '3:2')).toBe(400)
    // A 3:2 image in a 16:9 frame is fitted by height: 267 × 16/9 ≈ 474.
    expect(imageWidthLimit(400, 267, '16:9')).toBe(474)
    // A 16:9 image in a 4:3 frame is fitted by width.
    expect(imageWidthLimit(1600, 900, '4:3')).toBe(1600)
  })

  it('auto = the smallest per-image limit, or null when nothing was measured', () => {
    expect(maxWidthForImages([{ w: 1600, h: 900 }, { w: 799, h: 533 }, { w: 3200, h: 1800 }], '3:2')).toBe(799)
    expect(maxWidthForImages([], '16:9')).toBeNull()
    expect(maxWidthForImages([{ w: 0, h: 0 }], '16:9')).toBeNull()
  })
})
