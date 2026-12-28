import { describe, test, expect } from 'bun:test'
import { GoTemplateAdapter, conformancePins as goTemplatePins } from '@barefootjs/go-template'
import { compileForCompat, buildCompatCell, COMPILE_THREW_CODE } from '../engine'
import { harnessProgramFor } from '../../../adapter-tests/src/harness-program'
import { buildCompatReport, formatCompatJson, formatCompatMarkdown } from '../report'

// #2038 repro shape — a filter predicate with a NESTED higher-order
// callback call. The Go template adapter has no faithful lowering and
// refuses with BF101 (packages/adapter-go-template/src/conformance-pins.ts,
// `filter-nested-callback-predicate` entry). Inlined here rather than
// imported from the shared fixture corpus so this unit test stays
// self-contained; compat-pins.test.ts is what cross-checks against the
// real corpus.
const NESTED_CALLBACK_PREDICATE_SOURCE = `
'use client'
import { createSignal } from '@barefootjs/client'
type Item = { id: number }
export function NestedCallbackPredicate() {
  const [items, setItems] = createSignal<Item[]>([])
  const [picked, setPicked] = createSignal<Item[]>([])
  return <ul>{items().filter(t => !picked().some(p => p.id === t.id)).map((t, i) => <li key={i}>{t.id}</li>)}</ul>
}
`

const OK_SOURCE = `
export function Hello() {
  return <div>Hello</div>
}
`

describe('compileForCompat', () => {
  test('build mode: clean component produces no diagnostics', () => {
    const adapter = new GoTemplateAdapter()
    const errors = compileForCompat(OK_SOURCE, 'component.tsx', adapter, 'build', undefined, harnessProgramFor)
    expect(errors).toEqual([])
    const cell = buildCompatCell(errors, {})
    expect(cell).toEqual({ ok: true, diagnostics: [] })
  })

  test('build mode: a refused shape fires BF101 and the cell is not ok', () => {
    const adapter = new GoTemplateAdapter()
    const errors = compileForCompat(NESTED_CALLBACK_PREDICATE_SOURCE, 'component.tsx', adapter, 'build', undefined, harnessProgramFor)
    expect(errors.some(e => e.code === 'BF101' && e.severity === 'error')).toBe(true)

    const cell = buildCompatCell(errors, goTemplatePins)
    expect(cell.ok).toBe(false)
    // `limitations` is the UNION of every registry id any BF101 pin carries
    // on this adapter (buildCompatCell attributes by code, not by fixture —
    // see its docstring), so limitations this test's nested-filter-callback
    // shape never touches surface here too. See `go-template`'s
    // `conformance-pins.ts` for which fixture cites which.
    expect(cell.diagnostics).toEqual([
      {
        code: 'BF101',
        severity: 'error',
        limitations: [
          'ambient-locale-number-formatting',
          'array-const-mapped-join-fallback-element',
          'array-fill',
          'array-literal-element-spread',
          'array-self-equality',
          'body-destructure-without-const-form',
          'body-rest-props-name-shadowed',
          'body-rest-taken-key-read',
          'body-statement-write-read-as-declared',
          'brace-in-script-text-with-non-ascii-type',
          'callback-index-param',
          'callback-outside-evaluator',
          'caller-rows-computed-key',
          'child-prop-literal-const-method-call',
          'client-only-loop-in-static-loop',
          'component-const-callback-method-read',
          'component-const-render-reference',
          'computed-const-loop-source',
          'const-iife-unlowered',
          'const-literal-inherited-key',
          'const-object-spread-unresolved',
          'derived-object-literal-signal',
          'destructure-default-assigns-earlier-binding',
          'destructure-default-reads-component-state',
          'dynamic-text-in-style-script-element',
          'foreign-rcdata-dynamic-child',
          'go-constructor-child-prop',
          'go-constructor-helper-number-format',
          'go-constructor-nested-method',
          'go-struct-field-name-collision',
          'imported-helper-initial-value',
          'init-statement-mutation-unrun-on-server',
          'literal-const-method-shorthand-read',
          'loop-iterator-position',
          'loop-row-child-children-attrs-frozen',
          'loop-row-child-forwarded-row-prop-no-rebuild',
          'loop-row-child-scalar-row-nested-component',
          'loop-row-dynamic-jsx-prop',
          'loop-row-key-outer-state',
          'memo-literal-const-method-call',
          'module-let-reassigned-const-read',
          'module-scope-helper-call',
          'nested-callback-in-filter-predicate',
          'nested-loop-row-child-own-child-no-rebuild',
          'object-array-literal-child-prop',
          'object-equality-by-contents',
          'object-spread-onto-child-component',
          'off-subset-callback-body',
          'omitted-template-literal-choice-of-text',
          'opaque-local-accessor-call',
          'open-object-prop-bag-spread',
          'prop-member-chain-signal-seed',
          'props-nested-destructure',
          'provider-unlowerable-seed',
          'raw-html-in-script-with-non-ascii-type',
          'reactive-aggregate-shadowed-getter',
          'server-read-unlowered-operator',
        'settled-intrinsic-spread',
          'signal-seed-array-const-reading-prop',
          'signal-seed-array-literal-length-arithmetic',
          'statement-body',
          'static-literal-loop-absent-row-field',
          'static-literal-loop-component-row',
          'template-time-children-read-into-state',
          'unbound-name',
          'uninlinable-local-function-call',
          'unlowerable-loop-filter-predicate',
          'unlowered-method-call',
          'unsupported-shape',
          'untyped-loop-array-no-row-struct',
          'url-with-many-branches',
        ],
      },
    ])
  })

  test('conformance mode compiles components children before the entry', () => {
    const adapter = new GoTemplateAdapter()
    const childSource = `
export function Child() {
  return <span>child</span>
}
`
    const parentSource = `
import { Child } from './child'
export function Parent() {
  return <div><Child /></div>
}
`
    // Should not throw — children compile first, then the parent, and
    // errors from both are concatenated (mirrors collectFixtureDiagnostics).
    const errors = compileForCompat(
      parentSource,
      'component.tsx',
      adapter,
      'conformance',
      { 'child.tsx': childSource },
      harnessProgramFor,
    )
    expect(Array.isArray(errors)).toBe(true)
  })

  test('a thrown compileJSX becomes a synthetic COMPILE_THREW error diagnostic', () => {
    const throwingAdapter = new GoTemplateAdapter()
    // Corrupt the adapter after construction so `generate()` throws instead
    // of returning normally — proves compileForCompat never propagates.
    ;(throwingAdapter as unknown as { generate: () => never }).generate = () => {
      throw new Error('boom')
    }
    const errors = compileForCompat(OK_SOURCE, 'component.tsx', throwingAdapter, 'build', undefined, harnessProgramFor)
    expect(errors).toEqual([
      {
        code: COMPILE_THREW_CODE,
        severity: 'error',
        message: '',
        loc: { file: 'component.tsx', start: { line: 0, column: 0 }, end: { line: 0, column: 0 } },
      },
    ])
    const cell = buildCompatCell(errors, {})
    expect(cell.ok).toBe(false)
  })
})

describe('buildCompatCell', () => {
  test('dedupes, sorts by code then severity, and drops info severity', () => {
    const cell = buildCompatCell(
      [
        { code: 'BF102', severity: 'warning', message: '', loc: { file: 'f', start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } },
        { code: 'BF101', severity: 'error', message: '', loc: { file: 'f', start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } },
        { code: 'BF101', severity: 'error', message: 'duplicate', loc: { file: 'f', start: { line: 1, column: 0 }, end: { line: 1, column: 0 } } },
        { code: 'BF999', severity: 'info', message: '', loc: { file: 'f', start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } },
      ],
      {},
    )
    expect(cell.diagnostics).toEqual([
      { code: 'BF101', severity: 'error', limitations: [] },
      { code: 'BF102', severity: 'warning', limitations: [] },
    ])
    expect(cell.ok).toBe(false)
  })

  test('warning-only cells are ok', () => {
    const cell = buildCompatCell(
      [{ code: 'BF102', severity: 'warning', message: '', loc: { file: 'f', start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } }],
      {},
    )
    expect(cell.ok).toBe(true)
  })

  test('limitation ids are attached from pins matching the code, deduped and sorted', () => {
    const pins = {
      'fixture-a': [{ code: 'BF101', severity: 'error' as const, limitation: 'lim-2' }],
      'fixture-b': [{ code: 'BF101', severity: 'error' as const, limitation: 'lim-1' }],
      'fixture-c': [{ code: 'BF101', severity: 'error' as const, limitation: 'lim-1' }],
      'fixture-d': [{ code: 'BF999', severity: 'error' as const, limitation: 'lim-other' }],
    }
    const cell = buildCompatCell(
      [{ code: 'BF101', severity: 'error', message: '', loc: { file: 'f', start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } }],
      pins,
    )
    expect(cell.diagnostics).toEqual([
      { code: 'BF101', severity: 'error', limitations: ['lim-1', 'lim-2'] },
    ])
  })
})

describe('buildCompatReport adapter ordering', () => {
  test('hono sorts first when present; the remainder stays alphabetical', () => {
    const report = buildCompatReport({
      widget: {
        twig: { ok: true, diagnostics: [] },
        'go-template': { ok: true, diagnostics: [] },
        hono: { ok: true, diagnostics: [] },
        erb: { ok: true, diagnostics: [] },
      },
    })
    expect(report.adapters).toEqual(['hono', 'erb', 'go-template', 'twig'])
    // Row key order (from `for (const id of adapters)` in buildCompatReport)
    // mirrors the column order — hono leads each component's row too.
    expect(Object.keys(report.components.widget)).toEqual(['hono', 'erb', 'go-template', 'twig'])
  })

  test('a report without hono is purely alphabetical', () => {
    const report = buildCompatReport({
      widget: {
        twig: { ok: true, diagnostics: [] },
        'go-template': { ok: true, diagnostics: [] },
        erb: { ok: true, diagnostics: [] },
      },
    })
    expect(report.adapters).toEqual(['erb', 'go-template', 'twig'])
  })
})

describe('formatCompatMarkdown', () => {
  test('a component missing a cell for an adapter renders `?`, never `✓`', () => {
    // `beta` ran against both adapters; `alpha` only ran against
    // `adapter-a` (e.g. a partial run), so `cells.alpha['adapter-b']` is
    // absent. buildCompatReport derives the adapter column list from the
    // union of columns actually present, so `adapter-b` still appears as
    // a column even though alpha has no cell for it.
    const report = buildCompatReport({
      alpha: { 'adapter-a': { ok: true, diagnostics: [] } },
      beta: {
        'adapter-a': { ok: true, diagnostics: [] },
        'adapter-b': { ok: true, diagnostics: [] },
      },
    })

    // No fixture divergences, so the corpus size never reaches the output.
    const md = formatCompatMarkdown(report, 0)
    const alphaLine = md.split('\n').find(line => line.startsWith('| alpha |'))
    expect(alphaLine).toBe('| alpha | ✓ | ? |')
  })
})

describe('determinism', () => {
  test('two engine runs over the same inputs produce deep-equal and byte-equal reports', () => {
    const runOnce = () => {
      const adapter = new GoTemplateAdapter()
      const errors = compileForCompat(NESTED_CALLBACK_PREDICATE_SOURCE, 'component.tsx', adapter, 'build', undefined, harnessProgramFor)
      const cell = buildCompatCell(errors, goTemplatePins)
      return buildCompatReport({ 'nested-callback-predicate': { 'go-template': cell } })
    }

    const first = runOnce()
    const second = runOnce()
    expect(first).toEqual(second)
    expect(formatCompatJson(first)).toBe(formatCompatJson(second))
  })
})
