/**
 * Scope ids across adapter families: one corpus, the same `bf-s` values as
 * Hono on every adapter, byte for byte (spec/scope-ids.md).
 *
 * `scope-id-conformance.ts` is the comparison; this file runs it for the
 * reference and for all nine template adapters in one process, and holds the
 * ledgers together:
 *
 * - each adapter's own `scopeIdLedger` (its package, next to its
 *   `renderDivergences`) is read here, so removing an adapter's declaration
 *   turns its inputs into hard comparisons with Hono's ids, and a declaration
 *   that is still there after every input matches is a failure;
 * - an adapter whose runtime is not installed is reported on the console
 *   ("NOT compared") and does not fail; its own CI workflow runs the same
 *   suite through `runAdapterConformanceTests` with the real runtime, and is
 *   the evidence for it (`BF_REQUIRE_RENDER=1` turns a missing runtime into a
 *   failure);
 * - Hono's ids are anchored to the shared reference (`mintScopeId`), so the
 *   expectation is the contract and not whatever Hono happens to render.
 *
 * Async domains are Hono-only: a template runtime renders synchronously and no
 * template adapter has an async boundary, so there is no second domain to
 * compare. Hono's own are held by `packages/adapter-hono`'s tests.
 */
import { describe, expect, test } from 'bun:test'
import { DOCUMENT_UNIT, mintScopeId } from '@barefootjs/shared'
import type { ScopeIdLedger, TemplateAdapter } from '@barefootjs/jsx'
import { renderHonoComponent } from '@barefootjs/hono/test-render'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { BladeAdapter } from '@barefootjs/blade/adapter'
import { scopeIdLedger as bladeLedger } from '../../../adapter-blade/src/render-divergences'
import { renderBladeComponent, renderBladeIslands, BladeNotAvailableError } from '@barefootjs/blade/test-render'
import { ErbAdapter } from '@barefootjs/erb/adapter'
import { scopeIdLedger as erbLedger } from '../../../adapter-erb/src/render-divergences'
import { renderErbComponent, renderErbIslands, ErbNotAvailableError } from '@barefootjs/erb/test-render'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { scopeIdLedger as goLedger } from '../../../adapter-go-template/src/render-divergences'
import { renderGoTemplateComponent, renderGoTemplateIslands, GoNotAvailableError } from '@barefootjs/go-template/test-render'
import { JinjaAdapter } from '@barefootjs/jinja/adapter'
import { scopeIdLedger as jinjaLedger } from '../../../adapter-jinja/src/render-divergences'
import { renderJinjaComponent, renderJinjaIslands, PythonNotAvailableError } from '@barefootjs/jinja/test-render'
import { MojoAdapter } from '@barefootjs/mojolicious/adapter'
import { scopeIdLedger as mojoLedger } from '../../../adapter-mojolicious/src/render-divergences'
import { renderMojoComponent, renderMojoIslands, PerlNotAvailableError } from '@barefootjs/mojolicious/test-render'
import { PebbleAdapter } from '@barefootjs/pebble/adapter'
import { scopeIdLedger as pebbleLedger } from '../../../adapter-pebble/src/render-divergences'
import { renderPebbleComponent, renderPebbleIslands, JavaNotAvailableError } from '@barefootjs/pebble/test-render'
import { MinijinjaAdapter } from '@barefootjs/rust/adapter'
import { scopeIdLedger as rustLedger } from '../../../adapter-rust/src/render-divergences'
import { renderMinijinjaComponent, renderMinijinjaIslands, RustNotAvailableError } from '@barefootjs/rust/test-render'
import { TwigAdapter } from '@barefootjs/twig/adapter'
import { scopeIdLedger as twigLedger } from '../../../adapter-twig/src/render-divergences'
import { renderTwigComponent, renderTwigIslands, TwigNotAvailableError } from '@barefootjs/twig/test-render'
import { XslateAdapter } from '@barefootjs/xslate/adapter'
import { scopeIdLedger as xslateLedger } from '../../../adapter-xslate/src/render-divergences'
import { renderXslateComponent, renderXslateIslands, XslateNotAvailableError } from '@barefootjs/xslate/test-render'
import { findLimitation, limitations } from '../../limitations'
import { jsxFixtures } from '../../fixtures'
import { runScopeIdConformance } from '../scope-id-conformance'
import { MINT_ROOT_PROPS, SCOPE_ID_CORPUS, idOfRef, scopeIdsOf } from '../scope-id-corpus'
import type { IslandRenderer } from '../island-conformance'
import type { RenderOptions } from '../jsx-runner'

interface AdapterCase {
  name: string
  factory: () => TemplateAdapter
  render: (options: RenderOptions) => Promise<string>
  renderIslands: IslandRenderer
  ledger: ScopeIdLedger
  /** The error the adapter's harness throws when its runtime is not installed. */
  notAvailable: new (...args: never[]) => Error
  /** Pebble builds its Java runtime with gradle and reports a missing gradle as a plain `Error`. */
  alsoMissing?: RegExp
}

// The ledgers are read from each adapter's source, not from its package entry (`dist`), so an edit shows without a rebuild.
// A tenth template adapter is added here (and states its ledger) as well as
// in its own test file.
const ADAPTERS: readonly AdapterCase[] = [
  { name: 'blade', factory: () => new BladeAdapter(), render: renderBladeComponent, renderIslands: renderBladeIslands, ledger: bladeLedger, notAvailable: BladeNotAvailableError },
  { name: 'erb', factory: () => new ErbAdapter(), render: renderErbComponent, renderIslands: renderErbIslands, ledger: erbLedger, notAvailable: ErbNotAvailableError },
  { name: 'go-template', factory: () => new GoTemplateAdapter(), render: renderGoTemplateComponent, renderIslands: renderGoTemplateIslands, ledger: goLedger, notAvailable: GoNotAvailableError },
  { name: 'jinja', factory: () => new JinjaAdapter(), render: renderJinjaComponent, renderIslands: renderJinjaIslands, ledger: jinjaLedger, notAvailable: PythonNotAvailableError },
  { name: 'mojolicious', factory: () => new MojoAdapter(), render: renderMojoComponent, renderIslands: renderMojoIslands, ledger: mojoLedger, notAvailable: PerlNotAvailableError },
  { name: 'pebble', factory: () => new PebbleAdapter(), render: renderPebbleComponent, renderIslands: renderPebbleIslands, ledger: pebbleLedger, notAvailable: JavaNotAvailableError, alsoMissing: /^gradle not found on PATH/ },
  { name: 'rust', factory: () => new MinijinjaAdapter(), render: renderMinijinjaComponent, renderIslands: renderMinijinjaIslands, ledger: rustLedger, notAvailable: RustNotAvailableError },
  { name: 'twig', factory: () => new TwigAdapter(), render: renderTwigComponent, renderIslands: renderTwigIslands, ledger: twigLedger, notAvailable: TwigNotAvailableError },
  { name: 'xslate', factory: () => new XslateAdapter(), render: renderXslateComponent, renderIslands: renderXslateIslands, ledger: xslateLedger, notAvailable: XslateNotAvailableError },
]

// The reference: determinism and uniqueness for every input.
runScopeIdConformance({
  name: 'hono',
  factory: () => new HonoAdapter(),
  render: renderHonoComponent,
  renderIslands: null,
  ledger: null,
  serial: true,
})

for (const adapter of ADAPTERS) {
  runScopeIdConformance({
    name: adapter.name,
    factory: adapter.factory,
    render: adapter.render,
    renderIslands: adapter.renderIslands,
    ledger: adapter.ledger,
    serial: true,
    onRenderError: err => err instanceof adapter.notAvailable || (adapter.alsoMissing?.test(err.message) ?? false),
  })
}

describe('the ledgers', () => {
  test('all nine template adapters are held to the corpus', () => {
    expect(ADAPTERS.map(a => a.name).sort()).toEqual([
      'blade',
      'erb',
      'go-template',
      'jinja',
      'mojolicious',
      'pebble',
      'rust',
      'twig',
      'xslate',
    ])
  })

  test('a pending adapter cites one registry entry, and every corpus input is listed by it or by the entry that owns its other defect', () => {
    const entry = findLimitation('scope-ids-random-suffix')
    expect(entry?.kind).toBe('silent')
    for (const adapter of ADAPTERS) {
      if (adapter.ledger.pending) expect([adapter.name, adapter.ledger.pending.limitation]).toEqual([adapter.name, entry!.id])
    }
    // The registry claims a fixture once: an input that is also pinned for another defect is listed there.
    const owned = new Set(limitations.filter(l => l.id !== entry!.id).flatMap(l => l.fixtures))
    const listed = new Set(entry!.fixtures)
    expect(SCOPE_ID_CORPUS.map(i => i.fixture).filter(f => !listed.has(f) && !owned.has(f))).toEqual([])
    expect([...listed].filter(f => !SCOPE_ID_CORPUS.some(i => i.fixture === f))).toEqual([])
  })

  test('a byDesign declaration cites a by-design entry that lists the input and says what differs', () => {
    for (const adapter of ADAPTERS) {
      for (const [fixture, { limitation }] of Object.entries(adapter.ledger.byDesign ?? {})) {
        const entry = findLimitation(limitation)
        expect([adapter.name, fixture, entry?.kind]).toEqual([adapter.name, fixture, 'by-design'])
        expect(entry?.actual).toBeDefined()
        expect(entry?.fixtures).toContain(fixture)
      }
    }
  })
})

describe('the reference is the contract', () => {
  // A fixture edit must not silently take a marker out of the comparison.
  test('the corpus makes Hono write every marker the comparison reads', async () => {
    const markers = new Set<string>()
    for (const input of SCOPE_ID_CORPUS.filter(i => i.placement === 'harness')) {
      const fixture = jsxFixtures.find(f => f.id === input.fixture)!
      const html = await renderHonoComponent({
        source: fixture.source,
        adapter: new HonoAdapter(),
        components: fixture.components,
        componentName: fixture.componentName,
        props: { ...(fixture.props ?? {}), ...MINT_ROOT_PROPS },
      })
      for (const ref of scopeIdsOf(html)) markers.add(ref.slice(0, ref.indexOf('=')))
    }
    expect([...markers].sort()).toEqual(['bf-h', 'bf-po', 'bf-s', 'bf-scope', 'bf-scope-host'])
  })

  const rootIdsOf = async (fixtureId: string, calls?: number) => {
    const fixture = jsxFixtures.find(f => f.id === fixtureId)!
    const html = await renderHonoComponent({
      source: fixture.source,
      adapter: new HonoAdapter(),
      components: fixture.components,
      componentName: fixture.componentName,
      ...(calls === undefined
        ? { props: { ...(fixture.props ?? {}), ...MINT_ROOT_PROPS } }
        : { calls: Array.from({ length: calls }, () => ({ ...(fixture.props ?? {}) })) }),
    })
    return scopeIdsOf(html).map(idOfRef)
  }

  test('a harness root is the root id of the shared reference: empty call path, k = 0', async () => {
    const used = new Set<string>()
    const root = mintScopeId(used, 'SlotChildren', { kind: 'root', unit: DOCUMENT_UNIT, path: '' })
    expect(await rootIdsOf('scope-id-slot-children')).toEqual([
      root, `${root}_s0`, root, `${root}_s1`, root, `${root}_s2`, root,
    ])
  })

  test('host-placed roots of one name take k = 0, 1 in render order, with an empty call path', async () => {
    const used = new Set<string>()
    const place = () => mintScopeId(used, 'Clock', { kind: 'root', unit: DOCUMENT_UNIT, path: '' })
    const first = place()
    const second = place()
    expect(first).not.toBe(second)
    expect(await rootIdsOf('scope-id-two-roots', 2)).toEqual([first, second])
  })
})
