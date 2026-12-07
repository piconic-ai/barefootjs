/**
 * Scope ids in a document the router assembles (spec/scope-ids.md), in a real
 * browser, on the Hono blog.
 *
 * What the contract promises, observed through what a visitor can do:
 *
 *  - every id in the live document is unique after each navigation, and each
 *    is spelled with the tag of the unit it lives in (shell: none; a region's
 *    content: the region; a permanent node: its key);
 *  - the shell, a kept region and a permanent node keep their state;
 *  - what a navigation inserts initializes by itself, including a child that
 *    reads state from a layout that stays (requirement 5: any tree shape);
 *  - the same page has the same ids however it is reached.
 *
 * Hydration is asserted by behaviour (click, observe), not by counting markers.
 * Nothing here compares exact suffix characters: they depend on the data. The id
 * grammar itself is pinned by the unit tests and the vectors.
 */

import { test, expect, type Page, type Route } from '@playwright/test'
import { unitTag, type ScopeUnit } from '../../../packages/shared/src/scope-id'
import { E2E_BASE } from './server'

const BLOG = `${E2E_BASE}/blog`
const PAGES = `${BLOG}/pages`
const FIRST_SLUG = 'partial-navigation'

/** The router commits a swap, then hydrates it; the attribute spans both. */
const settled = (page: Page) => page.waitForSelector('html:not([data-bf-navigating])', { timeout: 5000 })

const tagNode = (page: Page, selector: string) =>
  page.$eval(selector, (el) => {
    ;(el as unknown as { __mark?: string }).__mark = 'KEEP'
  })
const tagOf = (page: Page, selector: string) =>
  page.$eval(selector, (el) => (el as unknown as { __mark?: string }).__mark).catch(() => null)

/** A navigation that is a document load leaves its own mark behind. */
const startSoftNavigations = (page: Page) =>
  page.evaluate(() => {
    ;(window as unknown as { __soft?: boolean }).__soft = true
  })
const stillSameDocument = (page: Page) =>
  page.evaluate(() => (window as unknown as { __soft?: boolean }).__soft === true)

/**
 * Load `url` with the page's scripts held back, run `beforeHydration` against the
 * server-rendered document once `parsed` is in it, then let the scripts go and wait for hydration. A node
 * marked in `beforeHydration` that is still in the page afterwards is the node the
 * server rendered, not a replacement with the same content.
 */
async function gotoHoldingScripts(page: Page, url: string, parsed: string, beforeHydration: () => Promise<void>) {
  const scripts = /\/static\/components\/.*\.js(\?.*)?$/
  const held: Route[] = []
  let released = false
  await page.route(scripts, (route) => {
    if (released) return route.continue()
    held.push(route)
  })
  await page.goto(url, { waitUntil: 'commit' })
  // (domcontentloaded waits for the module scripts, which are held: wait for the markup instead.)
  await page.waitForSelector(parsed, { state: 'attached' })
  await beforeHydration()
  released = true
  for (const route of held) await route.continue()
  await page.waitForLoadState('networkidle')
}

// ---------------------------------------------------------------------------
// Reading the ids of the live document
// ---------------------------------------------------------------------------

interface ScopeRecord {
  id: string
  /** The innermost unit around the element carrying the id. */
  unit: ScopeUnit
}

/** Every scope id of the live document: `bf-s` values and `<!--bf-scope:-->` comments. */
async function readScopes(page: Page): Promise<ScopeRecord[]> {
  return page.evaluate(() => {
    const unitOf = (el: Element | null): ScopeUnit => {
      const region = el?.closest('[bf-region]') ?? null
      const permanent = el?.closest('[data-bf-permanent]') ?? null
      if (permanent && (!region || (region !== permanent && region.contains(permanent)))) {
        return { kind: 'permanent', key: permanent.getAttribute('data-bf-permanent') ?? '' }
      }
      if (region) return { kind: 'region', id: region.getAttribute('bf-region') ?? '' }
      return { kind: 'document' }
    }
    const out: { id: string; unit: ScopeUnit }[] = []
    for (const el of Array.from(document.querySelectorAll('[bf-s]'))) {
      out.push({ id: el.getAttribute('bf-s')!, unit: unitOf(el) })
    }
    const walker = document.createTreeWalker(document, NodeFilter.SHOW_COMMENT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const data = (node as Comment).data
      if (data.startsWith('bf-scope:')) {
        out.push({ id: data.slice('bf-scope:'.length).split('|')[0], unit: unitOf((node as Comment).parentElement) })
      }
    }
    return out
  })
}

/** `Name_<6 base36>` + unit tag + async tag, then an optional slot segment `_sN`. */
const SERVER_ID = /^(?<name>[A-Za-z0-9]+)_(?<suffix>[0-9a-z]{6})(?<unit>[.~^][A-Za-z0-9-]*)?(?<async>(?::[0-9a-z]+)*)(?<slot>_s\d+)?$/
/** A component the browser created: `Name_<n>!`. */
const BROWSER_ID = /^[A-Za-z0-9]+_[0-9a-z]{6}!(_s\d+)?$/

/** The ids of the document are unique (including the ones the browser minted). Returns the records. */
async function expectUniqueScopes(page: Page, step: string): Promise<ScopeRecord[]> {
  const records = await readScopes(page)
  const seen = new Set<string>()
  const duplicates = records.map((r) => r.id).filter((id) => (seen.has(id) ? true : (seen.add(id), false)))
  expect(duplicates, `${step}: duplicate scope ids`).toEqual([])
  // The check would pass on an empty document.
  expect(records.length, `${step}: ids found`).toBeGreaterThan(3)
  return records
}

/**
 * The ids of the document are unique, shaped as the grammar says, and every
 * server id ends in the tag of the unit it is in. Returns the records.
 */
async function expectScopeContract(page: Page, step: string): Promise<ScopeRecord[]> {
  const records = await expectUniqueScopes(page, step)
  for (const { id, unit } of records) {
    if (BROWSER_ID.test(id)) continue
    const m = SERVER_ID.exec(id)
    expect(m, `${step}: ${id} is not a scope id`).not.toBeNull()
    expect(m!.groups!.unit ?? '', `${step}: the tag of ${id}`).toBe(unitTag(unit))
  }
  return records
}

const unitKinds = (records: ScopeRecord[]) => new Set(records.map((r) => r.unit.kind))

/**
 * The ids a page gets from its URL alone, sorted: those of one kind of unit, or
 * all but the permanent nodes' (a kept permanent node carries the id of the page it came from).
 */
const pageIds = (records: ScopeRecord[], kind?: ScopeUnit['kind']) =>
  records
    .filter((r) => (kind ? r.unit.kind === kind : r.unit.kind !== 'permanent'))
    .map((r) => r.id)
    .sort()

// ---------------------------------------------------------------------------
// 1. Post -> Home -> Post on the blog
// ---------------------------------------------------------------------------

test.describe('soft navigation on the blog', () => {
  test('post -> home -> post keeps ids unique and shell, toolbar and player state live', async ({ page }) => {
    test.setTimeout(20000)
    await page.goto(`${BLOG}/posts/${FIRST_SLUG}`, { waitUntil: 'networkidle' })
    await startSoftNavigations(page)

    const first = await expectScopeContract(page, 'direct load of the post')
    expect(unitKinds(first)).toEqual(new Set(['document', 'region', 'permanent']))

    // State in every place that must outlive a swap: the shell, a kept region, a permanent node.
    await page.click('.toggle')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.click('.reader-toolbar .rt-btn[aria-label="larger"]')
    await page.click('.reader-toolbar .rt-btn[aria-label="larger"]')
    await expect(page.locator('.reader-toolbar .rt-level')).toHaveText('3')
    await page.click('.now-playing-bar .np-toggle')
    await expect(page.locator('.now-playing-bar .np-toggle')).toHaveAttribute('aria-label', 'pause')
    await tagNode(page, '[data-bf-permanent="now-playing"]')
    await tagNode(page, 'header.shell')
    await page.click('.island.like')
    await expect(page.locator('.island.like .v')).toHaveText('1')

    const player = page.locator('.now-playing-bar .np-time')
    const keptState = async (step: string) => {
      await expect(page.locator('html'), `${step}: theme`).toHaveAttribute('data-theme', 'light')
      await expect(page.locator('.reader-toolbar .rt-level'), `${step}: toolbar`).toHaveText('3')
      expect(await tagOf(page, 'header.shell'), `${step}: shell node`).toBe('KEEP')
      expect(await tagOf(page, '[data-bf-permanent="now-playing"]'), `${step}: player node`).toBe('KEEP')
      // Still playing: the player's own interval and handler are live.
      await expect(page.locator('.now-playing-bar .np-toggle'), `${step}: player`).toHaveAttribute('aria-label', 'pause')
      const t = Number(await player.innerText())
      await expect.poll(async () => Number(await player.innerText()), { message: `${step}: player ticks` }).toBeGreaterThan(t)
    }

    // post -> home
    await page.click('.post .back')
    await page.waitForSelector('.sortable-list li')
    await settled(page)
    const home = await expectScopeContract(page, 'home after a soft navigation')
    expect(unitKinds(home)).toEqual(new Set(['document', 'region', 'permanent']))
    await keptState('home')
    // The list rows are islands of their own, hydrated by the swap.
    await page.click('.sortable-list li:first-child .pin')
    await expect(page.locator('.sortable-list li:first-child')).toHaveClass(/pinned/)

    // home -> post again
    await page.click('.sortable-list li:first-child .item-link')
    await page.waitForSelector('.island.like')
    await settled(page)
    const again = await expectScopeContract(page, 'post after home')
    expect(unitKinds(again)).toEqual(new Set(['document', 'region', 'permanent']))
    await keptState('post again')
    // A fresh like button: new instance, hydrated by the swap, state not carried over.
    await expect(page.locator('.island.like .v')).toHaveText('0')
    await page.click('.island.like')
    await expect(page.locator('.island.like .v')).toHaveText('1')
    await expect.poll(async () => Number(await page.locator('.island.timer .v').innerText())).toBeGreaterThan(0)

    // The player's own handler still works after two swaps.
    await page.click('.now-playing-bar .np-toggle')
    await expect(page.locator('.now-playing-bar .np-toggle')).toHaveAttribute('aria-label', 'play')

    expect(await stillSameDocument(page), 'no document load happened').toBe(true)
  })

  test('a page reached by soft navigation has the ids of a direct load of it', async ({ page, context }) => {
    await page.goto(BLOG, { waitUntil: 'networkidle' })
    const href = (await page.locator('.sortable-list li:first-child .item-link').getAttribute('href'))!
    await startSoftNavigations(page)
    await page.click('.sortable-list li:first-child .item-link')
    await page.waitForSelector('.island.like')
    await settled(page)
    expect(await stillSameDocument(page)).toBe(true)
    const soft = await expectScopeContract(page, 'soft')

    const direct = await context.newPage()
    await direct.goto(href, { waitUntil: 'networkidle' })
    const hard = await expectScopeContract(direct, 'direct')

    // Shell and region content alike; only a kept permanent node carries the id of the page it came from.
    expect(pageIds(soft)).toEqual(pageIds(hard))
    expect(soft.filter((r) => r.unit.kind === 'permanent').map((r) => r.unit)).toEqual(
      hard.filter((r) => r.unit.kind === 'permanent').map((r) => r.unit),
    )
  })
})

// ---------------------------------------------------------------------------
// 3. A page component that wraps the layout, and 4. a child it inserts
// ---------------------------------------------------------------------------

/** The page pair `PostPage = () => <Layout><Post/></Layout>` / `HomePage = () => <Layout><List/></Layout>`. */
async function openPagesHome(page: Page) {
  await page.goto(PAGES, { waitUntil: 'networkidle' })
  await startSoftNavigations(page)
  await expect(page.locator('.sortable-list li')).toHaveCount(10)
}
const layoutInits = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ctxLayoutInits?: number }).__ctxLayoutInits ?? 0)

test.describe('a page component that wraps a layout', () => {
  test('navigating between two such pages keeps the layout, its state and its ids', async ({ page }) => {
    test.setTimeout(20000)
    await openPagesHome(page)
    await expectScopeContract(page, 'home')
    expect(await layoutInits(page)).toBe(1)

    await page.click('.toggle')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await page.click('.ctx-bump')
    await page.click('.ctx-bump')
    await expect(page.locator('.ctx-bump .v')).toHaveText('3')
    await tagNode(page, '.ctx-layout')

    const layoutKept = async (step: string) => {
      await expect(page.locator('html'), `${step}: shell theme`).toHaveAttribute('data-theme', 'light')
      await expect(page.locator('.ctx-bump .v'), `${step}: layout state`).toHaveText('3')
      expect(await tagOf(page, '.ctx-layout'), `${step}: layout node`).toBe('KEEP')
      expect(await layoutInits(page), `${step}: the layout initialized once`).toBe(1)
    }

    // home page -> post page
    await page.click('.sortable-list li:first-child .item-link')
    await page.waitForSelector('.island.like')
    await settled(page)
    await expectScopeContract(page, 'post page')
    await layoutKept('post page')

    // post page -> home page
    await page.click('.post .back')
    await page.waitForSelector('.sortable-list li')
    await settled(page)
    await expectScopeContract(page, 'home again')
    await layoutKept('home again')

    // and the layout is still interactive after both swaps
    await page.click('.ctx-bump')
    await expect(page.locator('.ctx-bump .v')).toHaveText('4')
    expect(await stillSameDocument(page), 'no document load happened').toBe(true)
  })

  test('a child inserted by a navigation initializes on its own and reads the layout it did not render with', async ({
    page,
  }) => {
    test.setTimeout(20000)
    await openPagesHome(page)
    await page.click('.ctx-bump')
    await expect(page.locator('.ctx-bump .v')).toHaveText('2')

    // The probe the home page rendered reads the layout's state through context.
    await expect(page.locator('.ctx-probe .ctx-level')).toHaveText('2')

    await page.click('.sortable-list li:first-child .item-link')
    await page.waitForSelector('.island.like')
    await settled(page)

    // New instances, no host to initialize them: the layout's init did not run again,
    // and they are live all the same.
    expect(await layoutInits(page)).toBe(1)
    await expect(page.locator('.ctx-probe .ctx-level')).toHaveText('2') // read from the kept layout
    await expect(page.locator('.ctx-probe .ctx-clicks .v')).toHaveText('0') // its own state
    await page.click('.ctx-probe .ctx-clicks')
    await expect(page.locator('.ctx-probe .ctx-clicks .v')).toHaveText('1')
    await page.click('.island.like')
    await expect(page.locator('.island.like .v')).toHaveText('1')

    // What the layout owns still drives the inserted child.
    await page.click('.ctx-bump')
    await expect(page.locator('.ctx-bump .v')).toHaveText('3')
    await expect(page.locator('.ctx-probe .ctx-level')).toHaveText('3')

    // The player a post carries is a permanent node inside an independent root of the region.
    await page.click('.now-playing-bar .np-toggle')
    await expect(page.locator('.now-playing-bar .np-toggle')).toHaveAttribute('aria-label', 'pause')

    // Back to the home page: again a new instance that reads the same kept layout.
    await page.click('.post .back')
    await page.waitForSelector('.sortable-list li')
    await settled(page)
    expect(await layoutInits(page)).toBe(1)
    await expect(page.locator('.ctx-probe .ctx-level')).toHaveText('3')
    await page.click('.ctx-bump')
    await expect(page.locator('.ctx-probe .ctx-level')).toHaveText('4')
    await expect(page.locator('.now-playing-bar .np-toggle')).toHaveAttribute('aria-label', 'pause') // the player moved with it
    await expectScopeContract(page, 'home again')
  })

  test('the region has the ids of a direct load of its page, and the layout those of the page it was loaded with', async ({
    page,
    context,
  }) => {
    await openPagesHome(page)
    const href = (await page.locator('.sortable-list li:first-child .item-link').getAttribute('href'))!
    const homeShell = pageIds(await expectScopeContract(page, 'home'), 'document')
    await page.click('.sortable-list li:first-child .item-link')
    await page.waitForSelector('.island.like')
    await settled(page)
    expect(await stillSameDocument(page)).toBe(true)
    const soft = await expectScopeContract(page, 'soft')

    const direct = await context.newPage()
    await direct.goto(href, { waitUntil: 'networkidle' })
    const hard = await expectScopeContract(direct, 'direct')
    expect(pageIds(soft, 'region')).toEqual(pageIds(hard, 'region'))
    // An id is derived from where an instance is rendered, so the layout's id names the page
    // component that rendered it. The layout is kept: it still has the id it was first given.
    expect(pageIds(soft, 'document')).toEqual(homeShell)
  })
})

// ---------------------------------------------------------------------------
// 5. Same URL, same bytes
// ---------------------------------------------------------------------------

test.describe('the same request renders the same bytes', () => {
  // Buffered routes only. A streamed response is not byte-identical in any case
  // (chunk order, Hono's `H:<n>` placeholders); spec/scope-ids.md "Not covered".
  const urls = [
    BLOG,
    `${BLOG}/posts/${FIRST_SLUG}`,
    PAGES,
    `${PAGES}/posts/${FIRST_SLUG}`,
    `${BLOG}/chips`,
    `${BLOG}/deck`,
  ]
  for (const url of urls) {
    test(`GET ${url.slice(E2E_BASE.length)}`, async ({ request }) => {
      const a = await (await request.get(url)).text()
      const b = await (await request.get(url)).text()
      expect(a).toContain('bf-s="')
      expect(b).toBe(a)
    })
  }
})

// ---------------------------------------------------------------------------
// First hydration of a conditional (spec/scope-ids.md, "Ownership across units")
// ---------------------------------------------------------------------------

test.describe('a conditional whose first hydration may rebuild what the server rendered', () => {
  const chip = (page: Page, label: string) => page.locator(`.chip[data-label="${label}"]`)

  test('a hosted and an independent child of one component, and keyed independent rows, each stay one live node', async ({
    page,
  }) => {
    const board = ['hosted', 'independent', 'x', 'y']
    const independent = ['independent', 'x', 'y']
    await gotoHoldingScripts(page, `${BLOG}/chips`, '.chip[data-label="y"]', async () => {
      for (const label of independent) await tagNode(page, `.chip[data-label="${label}"]`)
    })

    // Exactly one node per call: a rebuild of what the server rendered would leave two.
    for (const label of board) await expect(chip(page, label)).toHaveCount(1)
    await expectScopeContract(page, 'chips')

    // Each is live and has a state of its own: a swapped payload, a lost handler
    // or two chips sharing one instance would show here.
    for (const label of board) {
      await chip(page, label).click()
      await chip(page, label).click()
    }
    await chip(page, 'x').click()
    await expect(chip(page, 'hosted')).toHaveText('hosted: 2')
    await expect(chip(page, 'independent')).toHaveText('independent: 2')
    await expect(chip(page, 'x')).toHaveText('x: 3')
    await expect(chip(page, 'y')).toHaveText('y: 2')

    // The server's independent roots are the nodes hydration kept, not copies of them.
    for (const label of independent) expect(await tagOf(page, `.chip[data-label="${label}"]`), label).toBe('KEEP')

    // Only the call that stayed in its host's unit is the host's: an independent
    // root is never given a host link by the rebuild.
    await expect(chip(page, 'hosted')).toHaveAttribute('bf-h', /.+/)
    for (const label of ['independent', 'x', 'y']) await expect(chip(page, label)).not.toHaveAttribute('bf-h', /.*/)
  })

  test('closing and reopening the conditional builds live children again', async ({ page }) => {
    await page.goto(`${BLOG}/chips`, { waitUntil: 'networkidle' })
    await page.click('.chip-toggle')
    await expect(page.locator('.chips-closed')).toBeVisible()
    await expect(page.locator('.chip-board .chip')).toHaveCount(0)

    await page.click('.chip-toggle')
    // The host builds both calls now: a call is independent only where the server rendered it
    // so, and what a host builds in the browser is its own (spec/scope-ids.md, the detached root
    // of a permanent child that a host initializes). So only uniqueness is the contract here.
    for (const label of ['hosted', 'independent']) {
      await expect(chip(page, label)).toHaveCount(1)
      await chip(page, label).click()
      await expect(chip(page, label)).toHaveText(`${label}: 1`)
    }
    await expectUniqueScopes(page, 'chips reopened')
  })

  // The deck the next test is about: the page renders, hydrates without an error, and each
  // chip is in the document once, with a unique id. It passes today, so the expected failure
  // below can only be about which group holds which row, not about a page that did not load.
  test('the deck renders its four rows once each', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto(`${BLOG}/deck`, { waitUntil: 'networkidle' })
    await expect(page.locator('.deck-group')).toHaveCount(2)
    // The first pass reached the groups: it put them in the browser's order, not the server's.
    await expect
      .poll(() => page.locator('.deck-group').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.group)))
      .toEqual(['two', 'one'])
    for (const label of ['one/a', 'one/b', 'two/a', 'two/b']) await expect(chip(page, label)).toHaveCount(1)
    await expectUniqueScopes(page, 'deck')
    expect(errors).toEqual([])
  })

  // KNOWN LIMIT, spec/scope-ids.md "Status" (ownership across units). The groups of the deck
  // reuse the row keys `a` and `b`, and the browser's first pass orders the groups differently
  // from the server (`typeof document`). The server nodes of an independent root are told apart
  // by their call site and the row's own key, and the client has no key of the outer row, so a
  // row of one group adopts the node of the same key in the other: the groups swap their rows.
  //
  // Root fix: carry the row path of the outer loops to the client. This graduates to a registry
  // entry + corpus fixture + pins when a fixture can express a first-pass reorder (the server
  // and the browser order differ only through `typeof document`, which the template adapters
  // refuse with BF101). Until then `test.fail` keeps the CONTRACT assertion in the suite and
  // fails the run the day the limit is gone: delete `test.fail` then.
  test('keyed groups that reuse their row keys keep each group its own rows when the first pass reorders them', async ({
    page,
  }) => {
    test.fail()
    await page.goto(`${BLOG}/deck`, { waitUntil: 'networkidle' })
    for (const group of ['one', 'two']) {
      const rows = page.locator(`.deck-group[data-group="${group}"] .chip`)
      await expect(rows).toHaveText([`${group}/a: 0`, `${group}/b: 0`], { timeout: 1000 })
      // and each is live: a click reaches the chip it lands on
      for (const row of ['a', 'b']) {
        await chip(page, `${group}/${row}`).click()
        await expect(chip(page, `${group}/${row}`)).toHaveText(`${group}/${row}: 1`, { timeout: 1000 })
      }
    }
    await expectScopeContract(page, 'deck')
  })
})
