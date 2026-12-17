/**
 * Marker Conformance (#1250 phase 3)
 *
 * For every shared JSX fixture, an adapter lowers the same IR into its
 * target language. The marker ids embedded in that lowering (slot,
 * conditional, loop) are part of the hydration contract: the client
 * runtime navigates by them, so an adapter that drops or renames them
 * silently breaks hydration. Per-adapter HTML conformance can't catch
 * the case where the rendered HTML looks fine but the marker set is
 * missing entries that the IR (and thus the client JS) expects.
 *
 * This suite asserts equivalence between two derivations of the same
 * marker set:
 *
 *   1. IR-side: walk the `ComponentIR` and collect every slot id /
 *      conditional id / loop marker id the IR layer assigned. This is
 *      adapter-independent ground truth — the analyzer computed it
 *      without ever consulting an adapter.
 *
 *   2. Adapter-side: lower the same IR through the adapter under test
 *      and extract the same id classes from the emitted template. The
 *      `bf="X"` / `bf-c="X"` / `loop:X` substrings are constants of the
 *      hydration contract; the wrapping syntax (attribute vs comment,
 *      JSX vs Go-template vs Mojo) is adapter-specific and ignored.
 *
 * Equivalent ⇒ the adapter faithfully translated every marker the IR
 * (and the client JS for the same source) expects to find at hydration
 * time.
 *
 * Design (Open/Closed):
 *
 *   - This module knows no adapter names. Each adapter package wires
 *     this suite up via `runAdapterConformanceTests`, providing its own
 *     factory and (optionally) a skip set for fixtures whose drift it
 *     is consciously tracking. Adding a new adapter is a one-package
 *     edit; no shared-layer file needs to change.
 */

import { describe, test, expect } from 'bun:test'
import { harnessProgramFor } from './harness-program'
import {
  analyzeComponent,
  jsxToIR,
  buildMetadata,
  decideClientOnlyElision,
  planComponentProps,
  resolveComponentPropKeys,
  type ComponentIR,
  type IRProp,
  type IRNode,
  type IRElement,
  type IRConditional,
  type IRLoop,
  type IRComponent,
  type IRFragment,
  type IRIfStatement,
  type IRProvider,
  type IRAsync,
  type IRExpression,
  type TemplateAdapter,
} from '@barefootjs/jsx'
import { jsxFixtures } from '../fixtures'
import type { ExpectedDiagnostic } from './types'

export interface MarkerIdSets {
  slots: Set<string>
  conds: Set<string>
  loops: Set<string>
  /**
   * Loop END markers (`/loop:<id>`), collected separately from the start
   * markers so the suite can assert the boundary PAIR: the client runtime's
   * mapArray() needs both markers to bracket its insertion range, so a
   * start marker without its end (or vice versa) is a hydration break even
   * though the id "appears" in the template. clientOnly loops emit the
   * pair with no items between (#2066); the IR side has a single loop-id
   * set, which both template-side sets must match.
   */
  loopEnds: Set<string>
}

function emptySets(): MarkerIdSets {
  return { slots: new Set(), conds: new Set(), loops: new Set(), loopEnds: new Set() }
}

/**
 * Walk an IR subtree, calling `visit` on every node that is expected
 * to surface in the SSR template.
 *
 * `clientOnly` branches (loops, conditionals) hydrate from the client
 * runtime — their children never reach the SSR template. Walking into
 * them would inflate the IR-side marker set with ids the adapter
 * intentionally omits, producing false-positive drift.
 */
/**
 * The JSX-valued props of `comp` that a later writer of the same key always
 * replaces, per the shared props plan (`<Head header={<i>{x}</i>} {...props} />`
 * with `header` required): never the child's value, so an adapter that
 * resolves the writers at compile time emits none of their markers, while
 * one that spells the call as written (Hono) keeps them. A prop a spread
 * key replaces only when the caller passed it is still the value otherwise,
 * so it is not counted here.
 */
function replacedJsxProps(comp: IRComponent, ir: ComponentIR): Set<IRProp> {
  const out = new Set<IRProp>()
  if (!comp.props.some((p) => p.value.kind === 'jsx-children')) return out
  const plan = planComponentProps(
    { props: comp.props, children: comp.children, slotId: null },
    { propsObjectName: ir.metadata.propsObjectName, propsParams: ir.metadata.propsParams },
  )
  const resolved = resolveComponentPropKeys(plan)
  if (resolved === null) return out
  const keys = new Map(resolved.map((r) => [r.key, r]))
  for (const prop of comp.props) {
    if (prop.value.kind !== 'jsx-children') continue
    const base = keys.get(prop.name)?.base
    if (!base || base.kind === 'children') continue
    if (base.kind === 'named-slot' && base.children === prop.value.children) continue
    out.add(prop)
  }
  return out
}

/**
 * Walk `node`, skipping the JSX of a prop in `skip(comp)` (a component's
 * props that a later writer always replaces, or none).
 */
function walkIRNode(
  node: IRNode,
  visit: (n: IRNode) => void,
  skip: (comp: IRComponent) => ReadonlySet<IRProp> = () => new Set(),
): void {
  visit(node)
  const walk = (n: IRNode) => walkIRNode(n, visit, skip)
  switch (node.type) {
    case 'element':
      for (const c of (node as IRElement).children) walk(c)
      break
    case 'conditional': {
      const cond = node as IRConditional
      if (cond.clientOnly) break
      walk(cond.whenTrue)
      walk(cond.whenFalse)
      break
    }
    case 'loop': {
      const loop = node as IRLoop
      if (loop.clientOnly) break
      for (const c of loop.children) walk(c)
      break
    }
    case 'component': {
      const comp = node as IRComponent
      for (const c of comp.children) walk(c)
      // #2702: a prop value's own `jsx-children` payload (an element,
      // fragment, or conditional passed at a NAMED prop position —
      // `header={<>{cond ? <a/> : <b/>}</>}`) can carry its own slot ids
      // (a `^`-prefixed one, since it's parent-owned) that DO reach the
      // adapter's rendered template. This walker used to only descend
      // through `.children`, silently never seeing any prop-payload
      // marker at all — harmless while every such payload was marker-
      // free (a lone static element), but a false "adapter is missing
      // this marker" failure the moment a payload actually has one
      // (`jsx-element-prop-fragment-conditional`, the first fixture to
      // exercise this combination). Walk every prop's jsx-children
      // payload the same way.
      const replaced = skip(comp)
      for (const prop of comp.props) {
        if (prop.value.kind === 'jsx-children' && !replaced.has(prop)) {
          for (const c of prop.value.children) walk(c)
        }
      }
      break
    }
    case 'fragment':
      for (const c of (node as IRFragment).children) walk(c)
      break
    case 'if-statement': {
      const stmt = node as IRIfStatement
      walk(stmt.consequent)
      if (stmt.alternate) walk(stmt.alternate)
      break
    }
    case 'provider':
      for (const c of (node as IRProvider).children) walk(c)
      break
    case 'async': {
      const a = node as IRAsync
      walk(a.fallback)
      for (const c of a.children) walk(c)
      break
    }
    // text, expression, slot are leaves
  }
}

/**
 * Collect marker ids the IR layer assigned, independent of any adapter.
 *
 *   - slots: `slotId` on `IRElement` (surfaces in the template as
 *     `bf="<id>"`) or `IRExpression` (surfaces as a text-marker call
 *     like `bfText("<id>")`). One IR-level namespace covers both.
 *   - conds: `IRConditional.slotId` is the conditional id (`cN`).
 *   - loops: `IRLoop.markerId` (`lN`) — disambiguates sibling `.map()`
 *     call sites under the same parent (#1087).
 *
 * Intentionally excluded:
 *
 *   - `IRComponent.slotId` is a child-scope identifier used to compute
 *     bf-h / bf-m (slot identity) for `upsertChild` lookups (#1249) —
 *     it carries a different hydration semantic than the `bf="<id>"`
 *     slot, and adapters emit it through a different attribute path.
 *     A future suite can verify it separately when adapters agree on
 *     its shape.
 *   - The dynamic scope id (`bf-s={__scopeId}`) is generated at
 *     render time, not at compile time; there is no IR-level id to
 *     compare against.
 *   - with `skipReplacedJsxProps`, the markers inside a JSX prop that a
 *     later writer of its key always replaces (`replacedJsxProps`): they
 *     may or may not reach a template, so the suite neither requires nor
 *     forbids them.
 */
export function extractIRMarkerIds(ir: ComponentIR, options: { skipReplacedJsxProps?: boolean } = {}): MarkerIdSets {
  const out = emptySets()
  const skip = options.skipReplacedJsxProps ? (comp: IRComponent) => replacedJsxProps(comp, ir) : undefined
  walkIRNode(ir.root, (n) => {
    if (n.type === 'conditional') {
      const id = (n as IRConditional).slotId
      if (id) out.conds.add(id)
      return
    }
    if (n.type === 'loop') {
      const id = (n as IRLoop).markerId
      if (id) out.loops.add(id)
      return
    }
    if (n.type === 'expression') {
      const ex = n as IRExpression
      // Slot unification Step B: a `markerless` slot's whole point is that
      // NO marker reaches the template — `client-only-elision.ts` already
      // proved the claim plan can resolve it from `elidedPath` alone. The
      // IR-side expectation must match that, or every fixture with an
      // elided slot would show as spurious drift here.
      if (ex.slotId && !ex.markerless) out.slots.add(ex.slotId)
      return
    }
    if (n.type === 'element') {
      const el = n as IRElement
      if (el.slotId) out.slots.add(el.slotId)
      return
    }
  }, skip)
  return out
}

/**
 * `actual` without the ids only a replaced JSX prop declares (in `all` but
 * not `required`), so a template may carry them or not.
 */
function withoutOptional(actual: Set<string>, required: Set<string>, all: Set<string>): string[] {
  return [...actual].filter((id) => required.has(id) || !all.has(id)).sort()
}

export function markerIdViolations(actual: MarkerIdSets, expected: MarkerIdSets, all: MarkerIdSets): string[] {
  const violations: string[] = []
  function compare(label: string, found: string[], wanted: string[]) {
    if (found.length !== wanted.length || found.some((id, i) => id !== wanted[i])) {
      violations.push(`${label}: expected ${JSON.stringify(wanted)}, got ${JSON.stringify(found)}`)
    }
  }

  for (const kind of ['slots', 'conds', 'loops', 'loopEnds'] as const) {
    const irKind = kind === 'loopEnds' ? 'loops' : kind
    compare(kind, withoutOptional(actual[kind], expected[irKind], all[irKind]), [...expected[irKind]].sort())
  }
  // Optional loops may be omitted only as a pair.
  compare('loop ends matching emitted starts', [...actual.loopEnds].sort(), [...actual.loops].sort())
  return violations
}

/**
 * Extract marker ids from a target-language template string.
 *
 * The marker shapes:
 *
 *   - slot: `bf="<id>"` attribute (intrinsic element / child component
 *     scope handle) OR a text-marker call whose first arg is `<id>`
 *     (`bfText("s2")`, `text_start("s2")`, `bfTextStart "s2"`). Both
 *     encode the same IR slot id; the choice between the two shapes
 *     is the adapter's call.
 *   - cond: `bf-c="<id>"` attribute OR `cond-start:<id>` substring
 *     inside a comment marker.
 *   - loop: `loop:<id>` substring (NOT preceded by `/`, which would
 *     match the end-marker form). The end-marker form (`/loop:<id>`) is
 *     collected into `loopEnds` so the pair contract is asserted, not
 *     just id presence.
 *
 * Every id pattern above accepts an optional leading `^` (a
 * parent-owned slot/cond/loop id, e.g. an element inside a JSX prop —
 * see `slotId`'s docstring in `types.ts`), matching the slot bullet's
 * `\^?` — a conditional or loop can be parent-owned exactly the same
 * way an element can (#2667: `jsx-element-prop-children-escape` is the
 * first fixture whose reactive conditional is `^`-owned AND reaches a
 * `bf-c=`/`cond-start:`-style marker, which surfaced this regex gap —
 * every adapter's own template output already emitted the marker
 * correctly, only this harness-side extractor missed the caret).
 *
 * The `bf="<id>"` attribute form ALSO accepts a backslash-escaped quote
 * (`bf=\"<id>\"`), matching a marker that landed inside a target-language
 * STRING LITERAL rather than in template markup proper (#3119: the
 * go-template adapter's `ref`-callback SSR-portal pattern renders its
 * flagged element to a string, escapes it for a Go double-quoted literal,
 * and passes it to `.Portals.AddElement`/`bfPortalHTML` — the element's
 * OWN `bf="<id>"` attribute, stamped before that escaping runs, rides
 * along escaped). Go's string-literal unescaping happens once at
 * `go build` time, so the COMPILED template's runtime output carries the
 * unescaped marker exactly as if it had never been wrapped — verified
 * against a real `go run` byte-for-byte match with the Hono reference for
 * the `portal` fixture — only this harness's static-source regex, which
 * inspects the generated Go text before compilation, needs to look
 * through the escaping to find it. Same harness-side-extractor-gap shape
 * as the `^`-caret fix above: the adapter's output was already correct.
 */
export function extractTemplateMarkerIds(template: string): MarkerIdSets {
  const out = emptySets()
  for (const m of template.matchAll(/\bbf="(\^?[\w-]+)"/g)) out.slots.add(m[1])
  for (const m of template.matchAll(/\bbf=\\"(\^?[\w-]+)\\"/g)) out.slots.add(m[1])
  for (const m of template.matchAll(/bfText\("(\^?[\w-]+)"\)/g)) out.slots.add(m[1])
  for (const m of template.matchAll(/text_start\("(\^?[\w-]+)"\)/g)) out.slots.add(m[1])
  for (const m of template.matchAll(/bfTextStart\s+"(\^?[\w-]+)"/g)) out.slots.add(m[1])
  // A text slot inside such a string-literal element (the escaped twin of the line above).
  for (const m of template.matchAll(/bfTextStart\s+\\"(\^?[\w-]+)\\"/g)) out.slots.add(m[1])
  for (const m of template.matchAll(/\bbf-c="(\^?[\w-]+)"/g)) out.conds.add(m[1])
  for (const m of template.matchAll(/\bbf-c=\\"(\^?[\w-]+)\\"/g)) out.conds.add(m[1])
  for (const m of template.matchAll(/cond-start:(\^?[\w-]+)/g)) out.conds.add(m[1])
  for (const m of template.matchAll(/(?:^|[^/])loop:(\^?[\w-]+)/g)) out.loops.add(m[1])
  for (const m of template.matchAll(/\/loop:(\^?[\w-]+)/g)) out.loopEnds.add(m[1])
  return out
}

function buildIRFromSource(source: string, filePath: string): ComponentIR | null {
  const ctx = analyzeComponent(source, filePath, undefined, harnessProgramFor(source, filePath))
  if (!ctx.jsxReturn) return null
  const root = jsxToIR(ctx)
  if (!root) return null
  // Slot unification Step B: `compileJSX` runs this before adapter.generate
  // (see compiler.ts); this suite builds IR by hand, bypassing that call
  // entirely, so it must run it here too or every elided fixture would look
  // like marker drift instead of the intended elision.
  decideClientOnlyElision(root)
  return {
    version: '0.1',
    metadata: buildMetadata(ctx),
    root,
    errors: [],
  }
}

export interface RunMarkerConformanceOptions {
  /** Label used in the `describe` heading (matches `runAdapterConformanceTests.name`). */
  name: string
  /** Fresh-instance factory; one adapter per test, no shared state. */
  factory: () => TemplateAdapter
  /** Known compiler diagnostics for this adapter's fixtures. */
  expectedDiagnostics?: Record<string, ReadonlyArray<ExpectedDiagnostic>>
  /**
   * Fixture ids the adapter under test is consciously skipping (drift
   * tracked outside this suite). Each entry should be paired with a
   * comment at the call site naming the missing marker and the issue
   * tracking the fix. Empty / missing means "skip nothing".
   */
  skipFixtures?: ReadonlySet<string>
}

/**
 * Run the marker conformance suite for a single adapter. Each fixture
 * becomes one test; skipped fixtures stay visible in the test report
 * via `test.skip` so spec drift can't hide as a silent omission.
 */
export function runMarkerConformance(opts: RunMarkerConformanceOptions): void {
  describe(`[${opts.name}] marker conformance (#1250 phase 3)`, () => {
    for (const fixture of jsxFixtures) {
      const skipped = opts.skipFixtures?.has(fixture.id) ?? false
      const t = skipped ? test.skip : test
      t(`${fixture.id}: template marker ids match IR`, () => {
        const ir = buildIRFromSource(fixture.source, `${fixture.id}.tsx`)
        if (!ir) {
          // Fixture can't be lowered at all (e.g. analyzer-error case
          // owned by a different suite). Marker conformance is
          // undefined for such inputs.
          return
        }
        const expected = extractIRMarkerIds(ir, { skipReplacedJsxProps: true })
        const all = extractIRMarkerIds(ir)
        let output: { template: string } | null = null
        try {
          // `siblingTemplatesRegistered: true` suppresses the BF103
          // cross-template diagnostic so fixtures with sibling-imported
          // child components don't trip the gate before we compare
          // markers. Per-adapter `expectedDiagnostics` already covers
          // the diagnostic contract for these fixtures.
          output = opts.factory().generate(ir, { siblingTemplatesRegistered: true })
        } catch {
          // Adapter intentionally refuses to lower this fixture.
          // That refusal is part of its diagnostic contract; marker
          // conformance can't apply when no template was produced.
          return
        }
        // A confirmed refusal has no template to compare. Emitted templates
        // still owe their markers, even when they carry diagnostics.
        if (output.template === '' && opts.expectedDiagnostics?.[fixture.id]?.some(pin =>
          pin.severity === 'error' && ir.errors.some(error => error.code === pin.code && error.severity === pin.severity),
        )) return
        const actual = extractTemplateMarkerIds(output.template)
        expect(markerIdViolations(actual, expected, all)).toEqual([])
      })
    }
  })
}
