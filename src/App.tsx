import type { ComponentType } from 'react'
import { DrawerTool } from './components/DrawerTool'
import { CardsTool } from './components/CardsTool'
import { SlideshowTool } from './components/SlideshowTool'
import { useHashRoute, type Route } from './lib/useHashRoute'
import { REPO_URL, HERO_IMAGE_URL, HERO_VIDEO_URL, SIDENAV_URL } from './lib/config'

// One entry per tool: nav label, page heading/blurb, and the component to render.
// Add a tool by extending Route (useHashRoute) and adding an entry here + to NAV_ITEMS.
const TOOLS: Record<Route, { label: string; blurb: string; Component: ComponentType }> = {
  drawer: {
    label: 'Drawer Helper',
    blurb: 'Generate a pure-CSS slide-out drawer for a DNN Text/HTML module.',
    Component: DrawerTool,
  },
  cards: {
    label: 'Card Helper',
    blurb: 'Generate a responsive, brand-styled row of cards for a DNN Text/HTML module.',
    Component: CardsTool,
  },
  slideshow: {
    label: 'Slideshow Helper',
    blurb: 'Generate a Bootstrap image slideshow that keeps one shape, for a DNN Text/HTML module.',
    Component: SlideshowTool,
  },
}

// Shared cross-app menu — kept in the same order across every sister helper
// (Hero Image | Hero Video | Sidenav | Drawer | Cards | Slideshow). This app owns the
// drawer/cards/slideshow routes; the rest link out to the sibling apps.
type NavItem =
  | { kind: 'route'; id: Route; label: string }
  | { kind: 'external'; id: string; label: string; href: string }

const NAV_ITEMS: NavItem[] = [
  { kind: 'external', id: 'image', label: 'Hero Image', href: HERO_IMAGE_URL },
  { kind: 'external', id: 'video', label: 'Hero Video', href: HERO_VIDEO_URL },
  { kind: 'external', id: 'sidenav', label: 'Sidenav', href: SIDENAV_URL },
  { kind: 'route', id: 'drawer', label: 'Drawer' },
  { kind: 'route', id: 'cards', label: 'Cards' },
  { kind: 'route', id: 'slideshow', label: 'Slideshow' },
]

export default function App() {
  const [route] = useHashRoute()
  const { label, blurb, Component } = TOOLS[route]

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-blue-50 flex flex-col">
      <div className="flex-1 w-full py-2 px-4">

        {/* Nav: Hero Image | Hero Video | Sidenav | Drawer | Cards | Slideshow.
            Two portal targets the active tool can render controls into: a centered
            slot (e.g. the Card Helper's open-file name + Save controls) and a right slot
            (each tool's Import button, plus Cards' Collections). */}
        <div className="relative mb-2 min-h-8 flex items-center justify-between gap-3">
          <nav className="text-sm" aria-label="Tool selector">
            {NAV_ITEMS.map((item, i) => (
              <span key={item.id}>
                {i > 0 && <span className="mx-2 text-gray-300">|</span>}
                {item.kind === 'external' ? (
                  <a href={item.href} className="text-gray-500 hover:text-blue-600 hover:underline">{item.label}</a>
                ) : route === item.id ? (
                  <span className="font-semibold text-blue-600" aria-current="page">{item.label}</span>
                ) : (
                  <a href={`#/${item.id}`} className="text-gray-500 hover:text-blue-600 hover:underline">{item.label}</a>
                )}
              </span>
            ))}
          </nav>
          <div id="tool-nav-center" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-2" />
          <div id="tool-nav-slot" className="flex items-center gap-2" />
        </div>

        {/* Header */}
        <header className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h1 className="text-xl font-bold text-gray-900">{label}</h1>
          <p className="text-sm text-gray-500">{blurb}</p>
        </header>

        <Component />

      </div>
      <footer className="sticky bottom-0 px-2 py-1 bg-white border-t border-gray-200 flex-shrink-0 flex justify-center sm:justify-end">
        <span className="text-[10px] text-gray-400 leading-none">Component Helper v{__APP_VERSION__} • <a className="underline hover:text-blue-500" href={REPO_URL} target="_blank" rel="noreferrer">View on GitHub</a></span>
      </footer>
    </div>
  )
}
