/**
 * BarefootJS Components Renderer
 *
 * Uses hono/jsx-renderer with UnoCSS.
 * BfScripts component renders collected script tags at body end.
 */

import { jsxRenderer, useRequestContext } from 'hono/jsx-renderer'
import { resolveCoreHref, resolveUiHref } from '@barefootjs/site-shared/lib/site-urls'

declare module 'hono' {
  interface ContextRenderer {
    (
      content: string | Promise<string>,
      props?: {
        title?: string
        description?: string
      }
    ): Response | Promise<Response>
  }
}
import { BfScripts } from '../../packages/adapter-hono/src/scripts'
import { BfPortals } from '../../packages/adapter-hono/src/portals'
import { SidebarNav } from '../shared/components/sidebar-page-nav'
import { Header } from '../shared/components/header'
import { MobileMenu } from '@/components/mobile-menu'
import { MobilePageNav } from '../shared/components/mobile-page-nav'
import { getNavLinks } from '@/components/shared/PageNavigation'
import { SearchButton } from '@/components/search-button'
import { ThemeSwitcher } from '@/components/theme-switcher'
import { CommandPalette } from '@/components/command-palette'
import { commandGroups } from './lib/command-groups'
import { Assets } from '@/bf-assets'

/**
 * Predictable instance ID generator for E2E testing.
 * Generates IDs like "ComponentName_0", "ComponentName_1" for stable selectors.
 * The _N suffix is required because client JS uses prefix matching with underscore.
 */
const createPredictableIdGenerator = () => {
  const counters = new Map<string, number>()
  return (name: string) => {
    const count = counters.get(name) || 0
    counters.set(name, count + 1)
    return `${name}_${count}`
  }
}

/**
 * Wrapper component to set up predictable ID generator in context
 */
function WithPredictableIds({ children }: { children: any }) {
  const c = useRequestContext()
  c.set('bfInstanceIdGenerator', createPredictableIdGenerator())
  return <>{children}</>
}

import { themeInitScript } from '@barefootjs/site-shared/lib/theme-init'
import { navSections } from './components/shared/nav-data'

// No import map: under the Vite build, `@barefootjs/client` (and every
// other library the client JS uses — form, chart, xyflow, zod,
// embla-carousel) is an ordinary bundled ESM specifier Rollup folds into
// shared, content-hashed chunks the browser follows on its own. Module
// preloading likewise rides the compiled templates' own
// `registerComponentPreloads` calls instead of a manifest-driven
// `BfPreload`.

export const renderer = jsxRenderer(
  ({ children, title, description }) => {
    const c = useRequestContext()
    const currentPath = c.req.path
    const requestUrl = new URL(c.req.url)
    const logoHref = resolveCoreHref(requestUrl)
    const coreHref = resolveCoreHref(requestUrl, '/docs/introduction')
    const playgroundHref = resolveCoreHref(requestUrl, '/playground')
    const integrationsHref = resolveCoreHref(requestUrl, '/integrations')

    const pageTitle = title ? `${title} | BarefootJS UI` : 'BarefootJS UI'

    const baseUrl = resolveUiHref(requestUrl).replace(/\/$/, '')
    const ogTitle = title ?? 'BarefootJS UI'
    const ogDescription = description ?? 'TSX in. Your stack out.'
    const ogImageUrl = `${baseUrl}/og?title=${encodeURIComponent(ogTitle)}`

    // Resolve prev/next links for mobile page navigation
    const slugMatch = currentPath.match(/\/(?:docs\/)?components\/([^/]+)/)
    const navLinks = slugMatch ? getNavLinks(slugMatch[1]) : {}
    const isGallery = currentPath.startsWith('/gallery/')
    const isStudio = currentPath === '/studio'
    const isChrome = !isStudio && !isGallery
    return (
      <WithPredictableIds>
        <html lang="en">
          <head>
            <meta charset="UTF-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1.0" />
            <link rel="icon" type="image/svg+xml" href="/static/favicon.svg" />
            <link rel="icon" type="image/png" sizes="32x32" href="/static/icon-32.png" />
            <link rel="icon" type="image/png" sizes="64x64" href="/static/icon-64.png" />
            <link rel="icon" type="image/png" sizes="192x192" href="/static/icon-192.png" />
            <title>{pageTitle}</title>
            {description && <meta name="description" content={description} />}
            <meta property="og:title" content={ogTitle} />
            <meta property="og:description" content={ogDescription} />
            <meta property="og:type" content="website" />
            <meta property="og:image" content={ogImageUrl} />
            <meta property="og:site_name" content="BarefootJS UI" />
            <meta name="twitter:card" content="summary_large_image" />
            <meta name="twitter:title" content={ogTitle} />
            <meta name="twitter:description" content={ogDescription} />
            <meta name="twitter:image" content={ogImageUrl} />
            <link rel="author" href="https://kobaken.co" />
            <meta name="author" content="kobaken a.k.a @kfly8" />
            <meta name="creator" content="kobaken a.k.a @kfly8" />
            <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
            <link rel="stylesheet" href="/static/globals.css" />
            <link rel="stylesheet" href="/static/uno.css" />
            <style>{`
              body {
                padding: 5rem 1rem 3rem;
              }
              @media (min-width: 640px) {
                body {
                  padding: 5rem 1.5rem 3rem;
                }
              }
            `}</style>
          </head>
          <body>
            <Header activePage="ui" logoHref={logoHref} coreHref={coreHref} uiHref="/" playgroundHref={playgroundHref} integrationsHref={integrationsHref} searchSlot={<SearchButton />} themeSwitcher={<ThemeSwitcher />} />
            <CommandPalette groups={commandGroups} />
            {/*
              Soft navigation (@barefootjs/router, booted by RouterEntry below)
              swaps the `bf-region`s; everything outside them (header, command
              palette, theme) stays mounted. The router matches regions by id
              and swaps only those whose server-rendered content changed:
                - `sidebar` swaps when the active link moves. The <nav> itself
                  is the region element (and the scroll container), so it
                  survives the swap and keeps its scroll position.
                - `page` carries everything else that is per-route: the mobile
                  menu island (it reads the current path on mount, so it must
                  re-hydrate), the mobile prev/next, the layout wrapper whose
                  classes depend on the route, the page itself, and the portal
                  outlet (portal content belongs to the page's islands).
              The sidebar stays before the page in document order (tab and
              landmark order reach the navigation first); after a swap the
              router focuses the first swapped region with a heading, i.e. the
              page, not the sidebar.
              `/gallery/*` renders no sidebar region, so a navigation between
              it and the docs pages has a different region set and the router
              falls back to a full page load.
              `/studio` renders no region at all: its behaviour ships as inline
              <script>s in the page body, and markup the router swaps in never
              executes its scripts. With no region to swap, every navigation
              into or out of it (including back/forward, which a per-link
              `data-bf-router="false"` could not cover) is a full page load.
            */}
            {isChrome && (
              <nav
                bf-region="sidebar"
                className="hidden sm:block fixed top-14 left-0 w-56 h-[calc(100vh-56px)] overflow-y-auto border-r bg-background p-4"
                aria-label="Main navigation"
                data-sidebar-menu
              >
                {navSections.map((section, i) => (
                  <>
                    {section.heading && (
                      <div className={i === 0 ? '' : 'pt-3 mt-3 border-t'}>
                        <span className="block px-3 pb-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">{section.heading}</span>
                      </div>
                    )}
                    <SidebarNav entries={section.entries} currentPath={currentPath} />
                  </>
                ))}
              </nav>
            )}
            <div bf-region={isStudio ? undefined : 'page'}>
              <MobileMenu />
              <MobilePageNav prev={navLinks.prev} next={navLinks.next} />
              <div className={isChrome ? 'sm:pl-56' : ''}>
                <main
                  className={
                    isStudio
                      ? ''
                      : isGallery
                      ? 'max-w-[1200px] mx-auto px-2 sm:px-4 py-4'
                      : 'max-w-[1000px] mx-auto px-0 sm:px-4'
                  }
                >
                  {children}
                </main>
              </div>
              <BfPortals />
            </div>
            <BfScripts />
            <script type="module" src={Assets.RouterEntry} />
          </body>
        </html>
      </WithPredictableIds>
    )
  }
  // Not `{ stream: true }`: no page here suspends (no <Suspense>, no async
  // component), so streaming sends the same bytes, only with
  // `Content-Encoding: Identity`, which keeps Cloudflare from compressing
  // the HTML (330 KB on /components instead of ~25 KB with brotli). The
  // buffered body is also what `etag()` hashes anyway.
)
