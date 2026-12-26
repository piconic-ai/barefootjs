/**
 * A value beside a ternary or a `Record` lookup in a template-literal
 * attribute, across the eight DSL adapters (#3824). `splitLiteralValue`
 * decides once how such a value is converted; the fixtures
 * `attr-branch-value-text`, `attr-branch-rendered-children` and
 * `url-attr-branch-absent-value` pin what it renders. This test pins what
 * a render does not show: a value is lowered as in the same literal without
 * the branch, and a call to a local helper, which no DSL template can make,
 * is still refused, once.
 */
import { describe, test, expect } from 'bun:test'
import { compileFixtureJSX } from '../harness-program'
import { DSL_ADAPTERS, helperCalls, type DslAdapterCase } from '../dsl-helper-calls'

// Sixteen compiles per case.
const COMPILE_TIMEOUT_MS = 60_000

function compile(adapter: DslAdapterCase, before: string, value: string) {
  const source = `
const BASE: Record<'docs' | 'blog', string> = { docs: 'd', blog: 'b' }
export function Split({ on, kind, d, n, flag, nums }: { on: boolean; kind: 'docs' | 'blog'; d?: string; n: number; flag: boolean; nums: number[] }) {
  const double = (x: number) => x * 2
  return <p title={\`${before}\${${value}}\`} />
}
`
  const result = compileFixtureJSX(source, 'split.tsx', { adapter: adapter.make() })
  return {
    template: result.files.filter(f => f.type === 'markedTemplate').map(f => f.content).join('\n'),
    errors: result.errors.filter(e => e.severity === 'error').map(e => e.message),
  }
}

const BRANCHES = { ternary: "${on ? 'a' : 'b'}", lookup: '${BASE[kind]}' }

describe('a value beside a branch in a template-literal attribute, on every DSL adapter (#3824)', () => {
  for (const [name, branch] of Object.entries(BRANCHES)) {
    test(`beside a ${name}, a value goes through the ToString a plain literal gives it`, () => {
      for (const adapter of DSL_ADAPTERS) {
        for (const value of ['n', 'flag', 'nums']) {
          const conversions = (before: string) =>
            helperCalls(compile(adapter, before, value).template, adapter, new Set(['to_string', 'bool_str']))
          const plain = conversions('a')
          expect({ adapter: adapter.name, value, calls: plain.length }).toEqual({ adapter: adapter.name, value, calls: 1 })
          expect({ adapter: adapter.name, value, calls: conversions(branch) }).toEqual({ adapter: adapter.name, value, calls: plain })
        }
      }
    }, COMPILE_TIMEOUT_MS)

    test(`beside a ${name}, a local helper call is refused as in a plain literal`, () => {
      for (const adapter of DSL_ADAPTERS) {
        const { errors } = compile(adapter, branch, 'double(n)')
        expect({ adapter: adapter.name, count: errors.length }).toEqual({ adapter: adapter.name, count: 1 })
        expect({ adapter: adapter.name, errors }).toEqual({ adapter: adapter.name, errors: compile(adapter, 'a', 'double(n)').errors })
      }
    }, COMPILE_TIMEOUT_MS)
  }
})
