// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { generateSlideshowHtml, makeDefaultSlide, type GenerateSlideshowInput } from './slideshow'
import { parseSlideshowHtml } from './parseSlideshow'

const base: GenerateSlideshowInput = {
  id: 'ss-test01',
  ratio: '16:9',
  letterbox: 'blur',
  letterboxColor: '#000000',
  captionPosition: 'overlay',
  autoplay: true,
  intervalSec: 5,
  maxWidthPx: null,
  slides: [
    { ...makeDefaultSlide(), imageSrc: '/portals/153/a.jpg?ver=x%3d%3d', imageAlt: 'Alpha & co' },
    {
      imageSrc: 'https://media.defense.gov/b.png',
      imageAlt: 'Beta',
      href: '/News/View/Article/1/',
      newTab: true,
      title: 'Title <1>',
      text: 'Line one\nLine two',
    },
    { ...makeDefaultSlide(), imageSrc: 'c.jpg', imageAlt: 'Gamma', href: 'https://x.example/', text: 'Only text' },
  ],
}

const roundTrip = (over: Partial<GenerateSlideshowInput> = {}) => {
  const input = { ...base, ...over }
  return { input, out: parseSlideshowHtml(generateSlideshowHtml(input)) }
}

describe('parseSlideshowHtml — round-trips generated HTML', () => {
  it('recovers every field with default settings', () => {
    const { input, out } = roundTrip()
    expect(out!.generated).toBe(true)
    expect(out!.hasStyle).toBe(true)
    expect(out!.input).toEqual(input)
  })

  it('recovers non-default settings', () => {
    const { input, out } = roundTrip({
      ratio: '3:2',
      letterbox: 'color',
      letterboxColor: '#221F20',
      captionPosition: 'below',
      autoplay: false,
      maxWidthPx: 799,
    })
    expect(out!.input).toEqual(input)
  })

  it('recovers a custom interval', () => {
    expect(roundTrip({ intervalSec: 8.5 }).out!.input.intervalSec).toBe(8.5)
  })

  it('reproduces identical output when regenerated', () => {
    const html = generateSlideshowHtml({ ...base, ratio: '21:9', captionPosition: 'below', intervalSec: 7 })
    const back = parseSlideshowHtml(html)!.input
    expect(generateSlideshowHtml({ ...back, id: back.id! })).toBe(html)
  })

  it('markup-only paste: slides + caption position recovered, ratio defaults', () => {
    const html = generateSlideshowHtml({ ...base, ratio: '4:3', captionPosition: 'below' })
    const out = parseSlideshowHtml(html.slice(html.indexOf('<div class="carousel')))!
    expect(out.hasStyle).toBe(false)
    expect(out.input.slides).toEqual(base.slides)
    expect(out.input.ratio).toBe('16:9')
    expect(out.input.captionPosition).toBe('below')
  })

  it('a single generated slide keeps autoplay on', () => {
    const out = roundTrip({ slides: [base.slides[0]] }).out!
    expect(out.input.autoplay).toBe(true)
    expect(out.input.slides).toHaveLength(1)
  })

  it('code with no letterbox (every image fit) imports the default letterbox', () => {
    const out = parseSlideshowHtml(generateSlideshowHtml({ ...base, letterbox: 'color', imagesFit: true }))!
    expect(out.input.letterbox).toBe('blur')
    expect(out.input.letterboxColor).toBe('#000000')
  })

  it('rejects unsafe colors in a hand-edited style block', () => {
    const html = generateSlideshowHtml({ ...base, letterbox: 'color', letterboxColor: '#123456' }).replace(
      'background:#123456',
      'background:red;}body{x:1',
    )
    expect(parseSlideshowHtml(html)!.input.letterboxColor).toBe('#000000')
  })
})

// Trimmed from the live Know Your World page: slide 2's `style` attribute lost its
// quote in the editor and got glued onto the image URL.
const KNOW_YOUR_WORLD = `<!-- Bootstrap 4 Carousel -->
<div class="carousel slide" data-ride="carousel" id="myCarousel"><!-- Indicators -->
<ol class="carousel-indicators">
 <li class="active" data-slide-to="0" data-target="#myCarousel">&nbsp;</li>
 <li data-slide-to="1" data-target="#myCarousel">&nbsp;</li>
</ol>
<div class="carousel-inner">
<div class="carousel-item active"><img alt="Germany" src="/portals/153/Images/USAWC/International Student/Know Your World/55633295377_4044e1123f_w.jpg?ver=JVllRazWO492EuVfeOxsGw%3d%3d" style="width:100%;" /></div>
<div class="carousel-item"><img alt="Know Your World" src="/portals/153/Images/USAWC/International Student/Know Your World/55634416728_02691e2a9d_c.jpg?ver=8cW7ZE4FT5ZRF4zDWjTlwA%3d%3d style=" width:100="" /></div>
<!-- Controls --><a class="carousel-control-prev" data-slide="prev" href="#myCarousel" role="button"><span class="sr-only">Previous</span> </a> <a class="carousel-control-next" data-slide="next" href="#myCarousel" role="button"> <span class="sr-only">Next</span> </a></div>
</div>`

// Trimmed from the live SRAD page: every slide links to an article in a new tab.
const SRAD = `<div class="carousel slide" data-ride="carousel" id="myCarousel">
<ol class="carousel-indicators"><li class="active" data-slide-to="0" data-target="#myCarousel">&nbsp;</li><li data-slide-to="1" data-target="#myCarousel">&nbsp;</li></ol>
<div class="carousel-inner">
<div class="carousel-item active"><a href="/News/View/Article/4651147/parameters-winter-202627/" target="_blank"><img alt="Parameters | Winter 2026–27" src="https://media.defense.gov/2026/Nov/17/2004028224/-1/-1/0/261117-A-XF210-1002.PNG" style="width:100%;"></a></div>
<div class="carousel-item"><a href="/News/View/Article/4669065/argentinas-organized-crime-and-security-challenges/" target="_blank"><img alt="Argentina’s Organized Crime and Security Challenges | R. Evan Ellis" src="https://media.defense.gov/2026/Dec/04/2004040684/-1/-1/0/261204-A-XF210-1002.PNG" style="width:100%;"></a></div>
</div></div>`

describe('parseSlideshowHtml — legacy hand-made carousels', () => {
  it('Know Your World: recovers slides and repairs the broken image URL', () => {
    const out = parseSlideshowHtml(KNOW_YOUR_WORLD)!
    expect(out.generated).toBe(false)
    expect(out.input.id).toBeNull() // caller assigns a fresh unique id
    expect(out.input.slides.map(s => s.imageAlt)).toEqual(['Germany', 'Know Your World'])
    expect(out.input.slides[1].imageSrc).toBe(
      '/portals/153/Images/USAWC/International Student/Know Your World/55634416728_02691e2a9d_c.jpg?ver=8cW7ZE4FT5ZRF4zDWjTlwA%3d%3d',
    )
    expect(out.repaired).toEqual([2])
    expect(out.input.autoplay).toBe(true) // data-ride, Bootstrap's default 5s
    expect(out.input.intervalSec).toBe(5)
    expect(out.input.letterbox).toBe('blur')
  })

  it('SRAD: recovers links and new-tab targets', () => {
    const out = parseSlideshowHtml(SRAD)!
    expect(out.input.slides).toHaveLength(2)
    expect(out.input.slides[0]).toMatchObject({
      href: '/News/View/Article/4651147/parameters-winter-202627/',
      newTab: true,
      imageAlt: 'Parameters | Winter 2026–27',
    })
    expect(out.repaired).toEqual([])
  })

  it('reads Bootstrap captions (heading + paragraph)', () => {
    const out = parseSlideshowHtml(
      '<div class="carousel slide" data-ride="carousel" data-interval="8000"><div class="carousel-inner"><div class="carousel-item active"><img src="a.jpg" alt="A" /><div class="carousel-caption"><h5>Head</h5><p>Body<br>more</p></div></div></div></div>',
    )!
    expect(out.input.slides[0]).toMatchObject({ title: 'Head', text: 'Body\nmore' })
    expect(out.input.captionPosition).toBe('overlay')
    expect(out.input.intervalSec).toBe(8)
  })

  it('no data-ride and no interval → autoplay off', () => {
    const out = parseSlideshowHtml(
      '<div class="carousel slide"><div class="carousel-inner"><div class="carousel-item active"><img src="a.jpg" alt="A" /></div><div class="carousel-item"><img src="b.jpg" alt="B" /></div></div></div>',
    )!
    expect(out.input.autoplay).toBe(false)
  })

  it('skips items without an image', () => {
    const out = parseSlideshowHtml(
      '<div class="carousel"><div class="carousel-item"><p>text only</p></div><div class="carousel-item"><img src="a.jpg" alt="A" /></div></div>',
    )!
    expect(out.skipped).toBe(1)
    expect(out.input.slides).toHaveLength(1)
  })

  it('returns null for non-carousel HTML', () => {
    expect(parseSlideshowHtml('<p>hello</p>')).toBeNull()
    expect(parseSlideshowHtml('<div class="carousel-item"><p>no image</p></div>')).toBeNull()
    expect(parseSlideshowHtml('')).toBeNull()
  })
})
