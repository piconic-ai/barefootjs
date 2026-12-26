/**
 * Loop lowering, across the eight DSL adapters (#3473).
 *
 * Every DSL adapter must make the same decisions for a loop, whatever its
 * spelling. This test pins the decisions that once differed:
 *
 * - the loop body renders once: a diagnostic inside it is reported once,
 *   on every adapter (Jinja, MiniJinja, Pebble, Twig, Blade and Xslate used
 *   to render the children twice and report it twice);
 * - `planLoop`'s gates refuse the same loops on every adapter: an
 *   unlowerable destructure (BF104), a computed const source no
 *   template binds (BF101) and a sort comparator neither the evaluator nor
 *   the `{keys: …}` descriptor models (BF101), over the loop fixture
 *   families (destructure, entries / keys / values, shadowing, preamble,
 *   sort, static and computed sources, filter chains);
 * - every adapter plans each loop of those fixtures the same: the
 *   `planLoop` decisions (destructure, static source, unresolvable const,
 *   sort chain, filter predicate and capture aliases, item var, index local,
 *   destructure locals) and the row window `renderLoopRow` enters (the
 *   names the row binds, the root props it newly shadows).
 *
 * The one declared difference: Perl has no boolean literal, so Mojolicious
 * and Xslate cannot spell a static source with a boolean item and refuse it
 * (BF101) where the other adapters inline it.
 */
import { describe, test, expect } from 'bun:test'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { CompilerError, IRLoop, LoopPlan, LoopRow } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { compileFixtureJSX } from '../harness-program'
import type { JSXFixture } from '../types'
import { DSL_ADAPTERS } from '../dsl-helper-calls'

const fixturesDir = join(import.meta.dir, '..', '..', 'fixtures')
const LOOP_FIXTURE = /destructure|entries|loop-param-shadows|preamble|sort|static-loop|static-array|const-loop|filter-.*(loop|map)/
const loopFixtures: JSXFixture[] = await Promise.all(
  readdirSync(fixturesDir)
    .filter((file) => file.endsWith('.ts') && !file.endsWith('-client.ts') && LOOP_FIXTURE.test(file))
    .sort()
    .map(async (file) => (await import(join(fixturesDir, file))).fixture as JSXFixture),
)

/** Static sources with a boolean item, which Perl cannot spell. */
const PERL_UNSPELLABLE_STATIC: Record<string, ReadonlySet<string>> = {
  mojolicious: new Set(['static-loop-item-boolean-attr', 'static-loop-item-conditional']),
  xslate: new Set(['static-loop-item-boolean-attr', 'static-loop-item-conditional']),
}

// Eight compiles per case.
const COMPILE_TIMEOUT_MS = 60_000

/** The protected `DslTemplateAdapter` hooks every adapter's `renderLoop` goes through. */
interface LoopHooks {
  loopPlanFor(loop: IRLoop, spelling: unknown): LoopPlan<unknown>
  renderLoopRow(loop: IRLoop, spelling: unknown): LoopRow
}

/**
 * Each loop's plan and row window, by marker id, as one adapter decides
 * them: the spelled parts (the static source's literal, the refusals'
 * wording) reduce to what was decided.
 */
function loopPlansOf(source: string, file: string, adapter: (typeof DSL_ADAPTERS)[number]): Record<string, unknown> {
  const instance = adapter.make()
  const hooks = instance as unknown as LoopHooks
  const plan = hooks.loopPlanFor.bind(instance)
  const renderRow = hooks.renderLoopRow.bind(instance)
  const plans: Record<string, Record<string, unknown>> = {}
  hooks.loopPlanFor = (loop, spelling) => {
    const p = plan(loop, spelling)
    plans[loop.markerId] = {
      destructure: p.destructure,
      staticSource: p.staticSource !== null,
      unresolvableConst: p.unresolvableConst?.name ?? null,
      sort: p.sort?.kind ?? null,
      captureAliases: p.captureAliases,
      filter: p.filter && (p.filter.kind === 'predicate' ? { param: p.filter.param, onRow: p.filter.onRow } : p.filter.kind),
      itemVar: p.itemVar,
      indexLocal: p.indexLocal,
      destructureLocals: p.destructureLocals,
    }
    return p
  }
  hooks.renderLoopRow = (loop, spelling) => {
    const row = renderRow(loop, spelling)
    plans[loop.markerId] = { ...plans[loop.markerId], rowNames: row.row.innermostNames(), rootAliases: row.rootAliases }
    return row
  }
  compileFixtureJSX(source, file, { adapter: instance })
  return plans
}

function errorsOf(source: string, adapter: (typeof DSL_ADAPTERS)[number]): string[] {
  const result = compileFixtureJSX(source, 'Loop.tsx', { adapter: adapter.make() })
  return result.errors.map((e: CompilerError) => e.code)
}

describe('loop lowering decides the same on every DSL adapter (#3473)', () => {
  test('a pattern that reads inside an entries pair is refused on every template adapter', () => {
    const patterns = [
      'Object.entries(props.byId).map(([, { name }]) => <li key={name}>{name}</li>)',
      'props.rows.entries().map(([, { name }]) => <li key={name}>{name}</li>)',
      'props.rows.entries().map(([i, { name }]) => <li key={i}>{name}</li>)',
      'props.rows.entries().map(([...pair]) => <li key={pair[0]}>{pair[0]}</li>)',
      "Object.entries(props.byId).map(([, v = 'none']) => <li>{String(v)}</li>)",
      "props.rows.entries().map(([i = 0]) => <li key={i}>{i}</li>)",
    ]
    for (const pattern of patterns) {
      const source = `
export function Loop(props: { rows: { name: string }[]; byId: Record<string, { name: string }> }) {
  return <ul>{${pattern}}</ul>
}
`
      for (const adapter of [...DSL_ADAPTERS, { name: 'go-template', make: () => new GoTemplateAdapter() }]) {
        const { errors } = compileFixtureJSX(source, 'Loop.tsx', { adapter: adapter.make() })
        expect({ adapter: adapter.name, pattern, bf104: errors.filter((e) => e.code === 'BF104').length }).toEqual({ adapter: adapter.name, pattern, bf104: 1 })
      }
    }
  }, COMPILE_TIMEOUT_MS)

  test('a diagnostic in the loop body is reported once', () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Loop(props: { seed: number }) {
  const [rows, setRows] = createSignal<{ id: string; xs: number[] }[]>([])
  return <ul>{rows().map(row => <li key={row.id}>{row.xs.reduce((a, x) => a + x, props.seed)}</li>)}</ul>
}
`
    for (const adapter of DSL_ADAPTERS) {
      const bf101 = errorsOf(source, adapter).filter((code) => code === 'BF101')
      expect({ adapter: adapter.name, bf101: bf101.length }).toEqual({ adapter: adapter.name, bf101: 1 })
    }
  }, COMPILE_TIMEOUT_MS)

  test('a nested loop body is reported once too', () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Loop(props: { seed: number }) {
  const [rows, setRows] = createSignal<{ id: string; groups: { id: string; xs: number[] }[] }[]>([])
  return <ul>{rows().map(row => <li key={row.id}>{row.groups.map(g => <b key={g.id}>{g.xs.reduce((a, x) => a + x, props.seed)}</b>)}</li>)}</ul>
}
`
    for (const adapter of DSL_ADAPTERS) {
      const bf101 = errorsOf(source, adapter).filter((code) => code === 'BF101')
      expect({ adapter: adapter.name, bf101: bf101.length }).toEqual({ adapter: adapter.name, bf101: 1 })
    }
  }, COMPILE_TIMEOUT_MS)

  test('a loop source sorted by a comparator outside both forms is refused on every adapter', () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Loop() {
  const [rows, setRows] = createSignal<{ id: string; n: number }[]>([])
  return <ul>{rows().toSorted((a, b) => Math.sign(a.n - b.n)).map(row => <li key={row.id}>{row.n}</li>)}</ul>
}
`
    for (const adapter of DSL_ADAPTERS) {
      const { errors } = compileFixtureJSX(source, 'Loop.tsx', { adapter: adapter.make() })
      const refusals = errors.filter((e) => e.code === 'BF101' && e.message.includes('comparator is outside')).length
      expect({ adapter: adapter.name, refusals }).toEqual({ adapter: adapter.name, refusals: 1 })
    }
  }, COMPILE_TIMEOUT_MS)

  for (const fixture of loopFixtures) {
    test(`the loop gates agree: ${fixture.id}`, () => {
      const results = DSL_ADAPTERS.map((adapter) => {
        const { errors } = compileFixtureJSX(fixture.source, `${fixture.id}.tsx`, { adapter: adapter.make() })
        return {
          adapter: adapter.name,
          bf104: errors.filter((e) => e.code === 'BF104').length,
          constSource: errors.filter((e) => e.code === 'BF101' && e.message.startsWith('Loop array `')).length,
          sortRefusal: errors.filter((e) => e.code === 'BF101' && e.message.includes('comparator is outside')).length,
        }
      })
      const reference = results.find((r) => !PERL_UNSPELLABLE_STATIC[r.adapter])!
      for (const result of results) {
        const unspellable = PERL_UNSPELLABLE_STATIC[result.adapter]?.has(fixture.id) === true
        expect(result).toEqual({ ...reference, adapter: result.adapter, constSource: unspellable ? 1 : reference.constSource })
      }
    }, COMPILE_TIMEOUT_MS)
  }

  test('the plan hooks see every loop', () => {
    const source = `
'use client'
import { createSignal } from '@barefootjs/client'
export function Loop() {
  const [rows, setRows] = createSignal<{ id: string; tags: string[] }[]>([])
  return <ul>{rows().map(row => <li key={row.id}>{row.tags.map(tag => <b>{tag}</b>)}</li>)}</ul>
}
`
    for (const adapter of DSL_ADAPTERS) {
      const plans = Object.values(loopPlansOf(source, 'Loop.tsx', adapter)) as Array<{ rowNames: string[] }>
      expect({ adapter: adapter.name, rows: plans.map((p) => p.rowNames) }).toEqual({ adapter: adapter.name, rows: [['row'], ['tag']] })
    }
  }, COMPILE_TIMEOUT_MS)

  for (const fixture of loopFixtures) {
    test(`every adapter plans the same loops: ${fixture.id}`, () => {
      const sources: Record<string, string> = { [`${fixture.id}.tsx`]: fixture.source, ...(fixture.components ?? {}) }
      for (const [file, source] of Object.entries(sources)) {
        const results = DSL_ADAPTERS.map((adapter) => ({ adapter: adapter.name, plans: loopPlansOf(source, file, adapter) }))
        const reference = results.find((r) => !PERL_UNSPELLABLE_STATIC[r.adapter])!
        for (const result of results) {
          // A static source Perl cannot spell names a const no template binds (BF101).
          const unspellable = PERL_UNSPELLABLE_STATIC[result.adapter]?.has(fixture.id) === true
          const expected = unspellable
            ? Object.fromEntries(
                Object.entries(reference.plans).map(([id, p]) => [
                  id,
                  (p as { staticSource: boolean }).staticSource
                    ? { ...(p as object), staticSource: false, unresolvableConst: expect.any(String) }
                    : p,
                ]),
              )
            : reference.plans
          expect({ adapter: result.adapter, file, plans: result.plans }).toEqual({ adapter: result.adapter, file, plans: expected })
        }
      }
    }, COMPILE_TIMEOUT_MS)
  }
})
