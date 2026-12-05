/**
 * A server component rendered below a `"use client"` component inherits a
 * scope id that starts with the client component's id, and the hydration
 * walk resolves a scope's component by that prefix. The host link
 * (`bf-h` / `bf-m`, or the scope comment's `|h=|m=` segment) is what keeps
 * the walk from running the client component's init on it (#4100).
 *
 * The pages are the shapes the conformance fixtures
 * `client-parent-server-child`, `-fragment-child`, `-grandchild` and
 * `-fragment-grandchild` pin on every adapter's server output (their
 * `exposure.hosted`). This spec is the browser half: with the links the
 * init runs once; with the same markup minus the links it runs once per
 * scope, which is the defect the links prevent.
 */

import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { RUNTIME_PATH } from './fixture-host'

const ORIGIN = 'http://bf-server-scope-host-link.test'

interface Shape {
  name: string
  /** `comment: true` on the registered def: a fragment-rooted client component. */
  comment: boolean
  linked: string
  unlinked: string
  /** How many scopes the walk takes for the client component without the links. */
  unlinkedInits: number
}

const ELEMENT_LINKED =
  '<div bf-s="Panel_abc123" bf-r="">' +
  '<section bf-s="Panel_abc123_s0" bf-h="Panel_abc123" bf-m="s0">' +
  '<span bf-s="Panel_abc123_s0_s0" bf-h="Panel_abc123_s0" bf-m="s0">Ada</span>' +
  '</section></div>'

const FRAGMENT_LINKED =
  '<main><!--bf-scope:Panel_abc123--><button>toggle</button>' +
  '<!--bf-scope:Panel_abc123_s0|h=Panel_abc123|m=s0--><i>kind</i>' +
  '<!--bf-scope:Panel_abc123_s0_s1|h=Panel_abc123_s0|m=s1--><b>Ada</b><!--bf-/scope:Panel_abc123_s0_s1-->' +
  '<!--bf-/scope:Panel_abc123_s0--><!--bf-/scope:Panel_abc123--></main>'

const SHAPES: Shape[] = [
  {
    name: 'element-rooted client component, element-rooted server child and grandchild',
    comment: false,
    linked: ELEMENT_LINKED,
    unlinked: ELEMENT_LINKED
      .replace(' bf-h="Panel_abc123" bf-m="s0"', '')
      .replace(' bf-h="Panel_abc123_s0" bf-m="s0"', ''),
    unlinkedInits: 3,
  },
  {
    name: 'fragment-rooted client component, fragment-rooted server child and grandchild',
    comment: true,
    linked: FRAGMENT_LINKED,
    unlinked: FRAGMENT_LINKED.replace('|h=Panel_abc123|m=s0', '').replace('|h=Panel_abc123_s0|m=s1', ''),
    unlinkedInits: 3,
  },
]

async function countInits(page: import('@playwright/test').Page, body: string, comment: boolean): Promise<number> {
  const runtime = readFileSync(RUNTIME_PATH, 'utf8')
  await page.route(`${ORIGIN}/**`, route => {
    if (new URL(route.request().url()).pathname === '/runtime.js') {
      return route.fulfill({ contentType: 'text/javascript', body: runtime })
    }
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body>${body}<script type="module">
        const { hydrate, flushHydration } = await import('/runtime.js');
        window.panelInits = 0;
        hydrate('Panel', { init() { window.panelInits++ }, comment: ${comment} });
        flushHydration();
        requestAnimationFrame(() => requestAnimationFrame(() => { window.panelWalked = true }));
      </script></body>`,
    })
  })
  await page.goto(`${ORIGIN}/`)
  // The walk runs again on the next animation frame; wait past it.
  await page.waitForFunction(() => Reflect.get(window, 'panelWalked') === true)
  return page.evaluate(() => Reflect.get(window, 'panelInits') as number)
}

for (const shape of SHAPES) {
  test(`host links keep the walk off server scopes: ${shape.name}`, async ({ page }) => {
    expect(shape.unlinked).not.toBe(shape.linked)
    expect(await countInits(page, shape.linked, shape.comment)).toBe(1)
  })

  test(`without the links the client init runs on every scope: ${shape.name}`, async ({ page }) => {
    expect(await countInits(page, shape.unlinked, shape.comment)).toBe(shape.unlinkedInits)
  })
}
