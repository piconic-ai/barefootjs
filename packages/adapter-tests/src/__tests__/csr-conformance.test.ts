/**
 * CSR Conformance Tests
 *
 * Verifies that CSR template HTML output matches HonoAdapter reference output.
 * For each JSX fixture, compiles to client JS, evaluates the template function,
 * and compares the resulting HTML against the fixture's expectedHtml.
 */

import { describe, test, expect } from 'bun:test'
import { jsxFixtures } from '../../fixtures'
import { normalizeHTML, stripConditionalMarkersForCrossAdapter } from '../jsx-runner'
import { renderCsrComponent, renderMountedCsrComponent } from '../csr-render'
import { CSR_REFERENCE_REFUSALS, CSR_RENDER_DIVERGENCES, CSR_SKIP_FIXTURES } from '../csr-skip-set'
import { findLimitation } from '../../limitations'
import { limitationDiagnostics } from '../limitations'
import { conformancePins as honoConformancePins } from '@barefootjs/hono'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { compileJSX } from '@barefootjs/jsx'
import { fixture as filterCountCapture } from '../../fixtures/server-value-component-const-filter-capture'
import { fixture as filterPredicateMemo } from '../../fixtures/server-value-filter-predicate-memo'
import { fixture as compound } from '../../fixtures/body-statement-reassign-compound'
import { fixture as seedOrder } from '../../fixtures/body-statement-reassign-seed-order'
import { fixture as childMethodCall } from '../../fixtures/child-prop-literal-const-method-call'
import { fixture as callbackChildProp } from '../../fixtures/component-const-callback-child-prop'
import { fixture as scriptTypeNonAscii } from '../../fixtures/dangerous-inner-html-script-type-non-ascii'

// CSR renders these escape twins' client-only loops (and client-only
// `dangerouslySetInnerHTML`) where the server HTML leaves them empty: the
// content is what the JS render computes.
const clientLoopTwinRows: Record<string, string | undefined> = {
  'server-value-filter-predicate-memo-client': filterPredicateMemo.expectedHtml,
  'dangerous-inner-html-script-type-non-ascii-client': scriptTypeNonAscii.expectedHtml,
  'data-table-filtering-demo-client':
    '<ul bf-s="test" bf="s1"><li data-key="1"><!--bf:s0-->a@example.com<!--/--></li>' +
    '<li data-key="2"><!--bf:s0-->b@example.com<!--/--></li></ul>',
}

// These fixtures exercise value imports or init-phase DOM writes. The
// template evaluator stubs both, so use the real module and runtime here.
const mountFixtures = new Set([
  // JSX children held in state, or beside a reactive fallback: the template
  // renders them, and `init` then writes the slot.
  'children-element-read-into-state',
  'children-markup-nullish-seed',
  'children-markup-nullish-memo',
  'children-markup-nullish-seed-bindings',
  'children-param-default-nullish-seed',
  'children-fallback-reactive-read',
  'server-value-component-const-dynamic-date-field',
  'server-value-component-const-imported-helper',
  'server-value-component-const-imported-helper-fallback',
  // A value the component's init computes (a module call, a const read through a
  // prop, a literal const's method): the template-only evaluator omits init.
  'component-const-children-fallback-module-call-server',
  'array-const-callback-item',
  'array-const-prop-method-item',
  'memo-array-const-mapped-join-length',
  'memo-literal-const-method-length',
  'component-const-mapped-join-read',
  'component-const-callback-position-reads',
  'component-const-callback-find-read',
  'component-const-filter-read',
  'const-type-filter-join-read',
  'memo-array-const-nullish-mapped-join-length',
  'memo-array-const-or-mapped-join-length',
  'signal-seed-literal-const-label-beside-method',
  'signal-seed-literal-const-prop-label-beside-method',
  'signal-seed-fallback-call-read-by-memo',
])

describe('CSR Conformance Tests', () => {
  test.each([
    { expression: 'Math.max(props.a, props.b)', props: { a: -3, b: 0 }, expected: '0' },
    { expression: 'Math.max(props.a, props.b)', props: { a: -3, b: -4 }, expected: '-3' },
    { expression: '(props.label ?? "").toUpperCase()', props: { label: 'é' }, expected: 'É' },
    { expression: '(props.label ?? "").toUpperCase()', props: {}, expected: '' },
    {
      expression: 'props.rows.filter(value => value.on).length',
      props: { rows: [{ on: true }, { on: false }, { on: true }] },
      expected: '2',
    },
    { expression: 'props.rows.filter(value => value.on).length', props: { rows: [{ on: false }] }, expected: '0' },
    ...[
      ['props.rows.filter(async row => row.on).length', '2'],
      ['props.rows.filter(function* (row) { return row.on }).length', '2'],
      ['props.rows.filter(_p => _p.on === props.flag).length', '1'],
      ['props.rows.filter((_p, __bf_template_props) => _p.on === props.flag).length', '1'],
      ['props.rows.filter(row => Boolean(row.on)).length', '1'],
      ['props.rows.filter(row => String(Number(row.on)) === "1").length', '1'],
      ['props.rows.filter(row => Math.abs(Number(row.on)) > 0).length', '1'],
    ].map(([expression, expected]) => ({
      expression, expected, props: { flag: true, rows: [{ on: false }, { on: true }] },
    })),
  ])('evaluates $expression as "$expected" in text and attributes', async ({ expression, props, expected }) => {
    const source = `
      'use client'
      export function Count(props: { a: number; b: number; label?: string; flag?: boolean; rows: { on: boolean }[] }) {
        const value = ${expression}
        return <p title={value}>{value}</p>
      }
    `
    const html = await renderCsrComponent({ source, props })
    expect(html).toContain(`title="${expected}"`)
    expect(html).toContain(`-->${expected}<!--`)
  })

  test.each([
    ['', 'props.rows.filter(_p => _p.on === props.flag).length'],
    ['const count = createMemo(() => props.rows.filter(_p => _p.on === props.flag).length)', 'count()'],
    ['const count = createMemo(() => props.rows.filter(_p => _p.on === props.flag).length); const total = createMemo(() => count())', 'total()'],
  ])('keeps props captured by a filter in a loop row (%s)', async (declarations, value) => {
    const source = `
      'use client'
      import { createMemo } from '@barefootjs/client'
      export function Count(props: { rows: { on: boolean }[]; flag: boolean; labels: string[] }) {
        ${declarations}
        return <ul>{props.labels.map(_p => <li key={_p}>{_p}: {${value}}</li>)}</ul>
      }
    `
    const props = { rows: [{ on: false }, { on: true }], flag: true, labels: ['matches'] }
    const html = await renderCsrComponent({ source, props })
    expect(html.replace(/<!--.*?-->/g, '')).toContain('matches: 1</li>')
  })

  test('keeps the outer props read in the filter count during init', () => {
    const result = compileJSX(filterCountCapture.source, 'C.tsx', { adapter: new HonoAdapter() })
    const clientJs = result.files.find(f => f.type === 'clientJs')?.content
    expect(clientJs).toContain('const count = __bf_template_props_1.rows.filter((_p, __bf_template_props) => _p.on === __bf_template_props_1.flag).length')
  })

  test('refuses a class field read with unrepresentable reassignment timing', async () => {
    const source = `
      'use client'
      export function FieldRead(props: { initial: number }) {
        let { initial: x } = props
        class Box { value = x }
        x = 2
        return <button onClick={() => console.log(new Box().value)}>read</button>
      }
    `
    const { errors } = compileJSX(source, 'FieldRead.tsx', { adapter: new HonoAdapter() })
    expect(errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
    await expect(renderCsrComponent({ source, props: { initial: 1 } })).rejects.toThrow(
      'The initialization order of a local class declaration cannot be represented.',
    )
  })

  test.each(compound.dataPoints!)('[body-statement-reassign-compound] $name', async ({ props }) => {
    const html = await renderCsrComponent({ source: compound.source, props })
    const n = props.initial as number
    expect(normalizeHTML(html).replace(/<!--.*?-->/g, '')).toBe(
      `<p bf-s="test" bf="s4">${n}/${n + 3}/${(n + 3) * 2}/${(n + 3) * 2 - 4}</p>`,
    )
  })

  test.each(seedOrder.dataPoints!)('[body-statement-reassign-seed-order] $name', async ({ props }) => {
    const html = await renderCsrComponent({ source: seedOrder.source, props })
    const n = props.initial as number
    expect(normalizeHTML(html).replace(/<!--.*?-->/g, '')).toBe(
      `<p bf-s="test" bf="s6">${n}/${n}/${n}/${n + 1}/${n + 1}/${n + 1}</p>`,
    )
  })

  test.each([
    ['ChildPropLiteralConstMethodCall', childMethodCall],
    ['ComponentConstCallbackChildProp', callbackChildProp],
  ])('mounts the child an init-computed const feeds: %s', async (_name, fixture) => {
    const html = await renderMountedCsrComponent({ source: fixture.source })
    expect(normalizeHTML(html)).toBe(normalizeHTML(fixture.expectedHtml!))
  })

  // Fixtures to skip in CSR conformance tests — see `../csr-skip-set.ts`
  // for the full set and per-entry rationale (extracted, #2613, so
  // `escape-coverage.test.ts`'s tier-2 check can read the same set).
  const skipFixtures = CSR_SKIP_FIXTURES

  for (const fixture of jsxFixtures) {
    if (skipFixtures.has(fixture.id)) continue
    if (!fixture.expectedHtml) continue
    // A fixture the reference adapter refuses at compile time (a shared
    // analyzer refusal, pinned on Hono) keeps its correct `expectedHtml` as
    // the contract a future lowering must meet; the client compile refuses
    // it too, which is what is asserted here.
    const referenceRefusal = CSR_REFERENCE_REFUSALS[fixture.id]
    const referencePins = honoConformancePins[fixture.id]
    if (referencePins?.length || referenceRefusal) {
      test(`[${fixture.id}] ${fixture.description} (refused)`, async () => {
        if (referenceRefusal) {
          const entry = findLimitation(referenceRefusal)!
          expect(entry.fixtures).toContain(fixture.id)
          expect(limitationDiagnostics(entry)).toContain('BF101')
        }
        const expectedError = referenceRefusal
          ? /BF101 .*can be mutated or observed by reference/
          : referencePins?.some(pin => pin.code === 'BF101') ? /\nBF101 / : 'Compilation errors'
        await expect(renderCsrComponent({
          source: fixture.source,
          props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
          components: fixture.components,
          componentName: fixture.componentName,
        })).rejects.toThrow(expectedError)
      })
      continue
    }

    test(`[${fixture.id}] ${fixture.description}`, async () => {
      const render = mountFixtures.has(fixture.id) ? renderMountedCsrComponent : renderCsrComponent
      const html = await render({
        source: fixture.source,
        // Clone props per render so a mutating method in the fixture
        // source (`.reverse()`, `.sort()`) doesn't poison the shared
        // `fixture.props` object across SSR and CSR runs. Mirrors the
        // same isolation in `jsx-runner.ts` for the SSR side.
        props: fixture.props !== undefined ? structuredClone(fixture.props) : undefined,
        components: fixture.components,
        componentName: fixture.componentName,
      })

      expect(html).toBeTruthy()

      // Strip the conditional-branch marker divergence (#1266) on both
      // sides so the Go comment-pair form and the Hono bf-c attribute
      // form collapse to the same canonical shape. `normalizeHTML`
      // intentionally preserves both forms so the canonical fixture
      // HTML (and the SSR-hydration contract test that reads it) keeps
      // the SSR-side markers; cross-adapter collapsing happens only
      // here at compare time.
      const normalizedHtml = stripConditionalMarkersForCrossAdapter(normalizeHTML(html))
      const expectedHtml = clientLoopTwinRows[fixture.id] ?? fixture.expectedHtml
      const normalizedExpected = stripConditionalMarkersForCrossAdapter(normalizeHTML(expectedHtml!))
      const divergence = CSR_RENDER_DIVERGENCES[fixture.id]
      if (divergence) {
        if (normalizedHtml === normalizedExpected) {
          throw new Error(
            `[${fixture.id}] now matches the reference in CSR: the CSR_RENDER_DIVERGENCES entry citing ` +
              `'${divergence.limitation}' is stale — delete it (and the fixture from the limitation entry).`,
          )
        }
        return
      }
      expect(normalizedHtml).toBe(normalizedExpected)
    })
  }
})
