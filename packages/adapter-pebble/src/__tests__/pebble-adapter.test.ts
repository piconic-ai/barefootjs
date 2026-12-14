import { describe, expect, test } from 'bun:test'
import { PebbleAdapter, pebbleAdapter } from '../adapter/index.ts'
import { compileJSX, type ComponentIR, type ObjectLiteralProperty, type ParsedExpr } from '@barefootjs/jsx'
import { PebbleTopLevelEmitter } from '../adapter/expr/emitters.ts'
import type { PebbleEmitContext } from '../adapter/emit-context.ts'

/**
 * Phase 2 smoke tests (#2101 adapter core). The render methods now emit real
 * `.peb` template text — these tests exercise the main render paths
 * end-to-end through the real compiler pipeline (`compileJSX`) rather than
 * hand-built IR, the same pattern the Jinja/Twig adapters' unit tests use.
 *
 * This is NOT the conformance suite (`runAdapterConformanceTests` against the
 * ~190 shared fixtures) — that is Phase 4, wired up once the Java runtime
 * (Phase 3) exists to actually execute the emitted templates. These tests
 * only assert the TEMPLATE TEXT SHAPE compiles without throwing and contains
 * the syntax markers this file's `pebble-adapter.ts` documents (`{% elseif
 * %}`, `bf.truthy`, `bf.string`, the symbolic ternary, `bf.eq`/`bf.neq`,
 * `bf.merge`, the `{% set %}...{% endset %}` children-capture shape, …).
 */

function compileToIR(source: string): ComponentIR {
  const result = compileJSX(source.trimStart(), 'test.tsx', {
    adapter: new PebbleAdapter(),
    outputIR: true,
  })
  const irFile = result.files.find(f => f.type === 'ir')
  if (!irFile) throw new Error('No IR output')
  return JSON.parse(irFile.content) as ComponentIR
}

function compileAndGenerate(source: string) {
  return new PebbleAdapter().generate(compileToIR(source))
}

describe('PebbleAdapter', () => {
  test('declares its name and extension', () => {
    expect(pebbleAdapter.name).toBe('pebble')
    expect(pebbleAdapter.extension).toBe('.peb')
    expect(pebbleAdapter.templatesPerComponent).toBe(true)
  })

  test('seed fallback emits the same template for unread and refused steps', () => {
    const ir = compileToIR(`
'use client'
import { createSignal } from '@barefootjs/client'
export function Example(props: { label: string }) {
  const [unread] = createSignal(external())
  const [read] = createSignal(external())
  const [label] = createSignal(props.label)
  return <button onClick={() => unread()}>{read()}{label()}</button>
}
`)
    expect(ir.metadata.ssrSeedPlan?.steps.map(step => step.kind)).toEqual(['unread', 'refuse', 'derived'])
    const planned = new PebbleAdapter().generate(structuredClone(ir)).template
    delete ir.metadata.ssrSeedPlan
    expect(new PebbleAdapter().generate(ir).template).toBe(planned)
  })

  test('renders a static element with a text expression', () => {
    const { template } = compileAndGenerate(`
export function Greeting({ name }: { name: string }) {
  return <div class="greeting">Hello, {name}!</div>
}
`)
    expect(template).toContain('class="greeting"')
    expect(template).toContain('bf.string(')
  })

  test('renders a conditional as {% if %}/{% else %}/{% endif %}', () => {
    const { template } = compileAndGenerate(`
export function Toggle({ on }: { on: boolean }) {
  return <div>{on ? <span>On</span> : <span>Off</span>}</div>
}
`)
    expect(template).toContain('{% if ')
    expect(template).toContain('{% else %}')
    expect(template).toContain('{% endif %}')
  })

  test('renders an early-return if-statement chain with {% elseif %}, not Jinja-style {% elif %}', () => {
    const { template } = compileAndGenerate(`
export function Status({ code }: { code: number }) {
  if (code === 200) return <span>OK</span>
  if (code === 404) return <span>Not Found</span>
  return <span>Error</span>
}
`)
    expect(template).toContain('{% if ')
    expect(template).toContain('{% elseif ')
    expect(template).not.toContain('{% elif ')
    // `===` never routes through a native Pebble equality operator.
    expect(template).toContain('bf.eq(')
  })

  test('renders a .map() loop with the loop:/…/loop: marker pair and loop.index', () => {
    const { template } = compileAndGenerate(`
export function List({ items }: { items: string[] }) {
  return <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
}
`)
    expect(template).toContain('{% for ')
    expect(template).toContain('{% endfor %}')
    expect(template).toContain('bf.comment("loop:')
    expect(template).toContain('bf.comment("/loop:')
    // Pebble's own 0-based `loop.index` — never `loop.index0`.
    expect(template).toContain('loop.index')
    expect(template).not.toContain('loop.index0')
  })

  test('renders a child component invocation via bf.render_child with a map literal', () => {
    const { template } = compileAndGenerate(`
'use client'
export function Parent() {
  return <div><Child label="hi" /></div>
}
function Child({ label }: { label: string }) {
  return <span>{label}</span>
}
`)
    expect(template).toContain("bf.render_child('child'")
    expect(template).toContain('| raw')
  })

  test('forwards JSX children via a {% set %}...{% endset %} capture', () => {
    const { template } = compileAndGenerate(`
export function Parent() {
  return <Box><span>inside</span></Box>
}
function Box({ children }: { children: unknown }) {
  return <div class="box">{children}</div>
}
`)
    expect(template).toMatch(/\{% set bf_children_\w+ %\}/)
    expect(template).toContain('{% endset %}')
    expect(template).toContain("'children':")
  })

  test('renders JS `+` on a string-typed operand as `~`, a non-string operand through bf.to_string', () => {
    const { template } = compileAndGenerate(`
export function Greeting({ first, last, n }: { first: string; last: string; n: number }) {
  return <span>{first + ' ' + last}|{first + n}</span>
}
`)
    // Confirmed during Phase 3 research: Pebble's `~` calls each operand's
    // raw Java .toString() directly (no JS-compatible null/number
    // coercion), so an operand not proven a non-nil string goes through
    // the runtime's JS ToString (#3824 step 4); proven strings need nothing.
    expect(template).toContain("(first ~ ' ') ~ last")
    expect(template).toContain('first ~ bf.to_string(n)')
  })

  test('renders nullish-coalescing via bf.coalesce, not a native `??` operator', () => {
    // Pebble has no `??` operator at all (a template PARSE ERROR, confirmed
    // during Phase 3 Java-runtime research) — this was previously assumed
    // native and has since been fixed to route through bf.coalesce.
    const { template } = compileAndGenerate(`
export function Label({ label }: { label?: string }) {
  return <span>{label ?? 'default'}</span>
}
`)
    expect(template).toContain('bf.coalesce(')
    expect(template).not.toContain('??')
  })

  test('objectLiteral: a single spread segment still emits bf.merge(...)', () => {
    // Regression pin for a pullfrog-caught bug (#2971): `Array.prototype
    // .reduce` with no initial value returns its sole element unchanged
    // (never invoking the callback) when there is exactly one segment, so a
    // bare `{ ...t }` with no sibling props previously emitted plain `t`
    // and skipped `bf.merge` entirely. Unit-tested directly against the
    // emitter (rather than through `compileJSX`) since `objectLiteral` only
    // reaches this spread branch in specific value positions the full
    // pipeline may otherwise resolve away.
    const emitter = new PebbleTopLevelEmitter({} as PebbleEmitContext)
    const spreadT: ObjectLiteralProperty = { kind: 'spread', expr: { kind: 'identifier', name: 't' } as ParsedExpr }
    const emit = (e: ParsedExpr) => (e as { name: string }).name
    expect(emitter.objectLiteral({ kind: 'object-literal', properties: [spreadT] }, emit)).toBe('bf.merge([t])')
  })
})

// The runtime carries JS `undefined` (`Undefined.INSTANCE`, `bf.undefined()`)
// apart from `null` (#3848 U7): every nil test, an optional or untyped field
// read and an unproven `-` / `*` go through the runtime, never Pebble's own
// `is null` / `.k` / `-`, which read `UNDEF` as a value (or throw on it).
describe('PebbleAdapter - JS undefined apart from null (U7)', () => {
  test('a nil test is the strict or loose runtime predicate', () => {
    const { template } = compileAndGenerate(`
export function C({ u }: { u?: string | null }) {
  return <p>{u === null ? 'N' : 'n'}{u === undefined ? 'U' : 'u'}{u == null ? 'L' : 'l'}</p>
}
`)
    expect(template).toContain('{% if bf.is_null(u) %}')
    expect(template).toContain('{% if bf.is_undefined(u) %}')
    expect(template).toContain('{% if bf.is_nullish(u) %}')
  })

  test('an optional attribute is omitted through bf.is_nullish', () => {
    const { template } = compileAndGenerate(`
export function C({ t }: { t?: string }) {
  return <a title={t}>x</a>
}
`)
    expect(template).toContain('{% if not bf.is_nullish(t) %}')
  })

  test('an untyped or optional field reads through bf.get, a proven one natively', () => {
    const { template } = compileAndGenerate(`
type R = { a?: string; b: string }
export function C({ rows, r }: { rows: R[]; r?: R }) {
  return <ul>{rows.map(x => <li key={x.b}>{x.a}|{x.b}</li>)}<i>{r?.a}</i></ul>
}
`)
    expect(template).toContain("bf.string(bf.get(x, 'a'))")
    expect(template).toContain('bf.string(x.b)')
    expect(template).toContain("bf.get_opt(r, 'a')")
  })

  test('undefined, ?.length over a nullish receiver and an unproven `-` go through the runtime', () => {
    const { template } = compileAndGenerate(`
export function C({ items, v }: { items?: string[]; v: any }) {
  return <p>{items?.length}|{String(undefined)}|{v - 1}</p>
}
`)
    expect(template).toContain('(bf.is_nullish(items) ? bf.undefined() : bf.length(items))')
    expect(template).toContain('bf.to_string(bf.undefined())')
    expect(template).toContain('bf.sub(v, 1)')
  })
})

// =============================================================================
// Server components stay on the server (#4100)
// =============================================================================

describe('PebbleAdapter - server components (#4100)', () => {
  test('a no-directive component is no root, serializes nothing, and renders children with render_from_server', () => {
    const { template } = compileAndGenerate(`
      import { Avatar } from './avatar'
      export function Profile({ token, name }: { token: string; name: string }) {
        return <section data-sig={token.length}><Avatar name={name} /></section>
      }
    `)
    // `hydration_attrs(false)`: the host link only, and only under a client parent.
    expect(template).toContain('bf-s="{{ bf.scope_attr() }}" {{ bf.hydration_attrs(false) | raw }}')
    expect(template).not.toContain('bf.hydration_attrs()')
    expect(template).not.toContain('bf.props_attr()')
    expect(template).not.toContain('bf.client_root(')
    expect(template).toContain("bf.render_from_server('avatar'")
  })

  test('a fragment-rooted no-directive component asks for its scope id alone', () => {
    const { template } = compileAndGenerate(`
      export function Row({ token, name }: { token: string; name: string }) {
        return <><dt data-sig={token.length}>name</dt><dd>{name}</dd></>
      }
    `)
    expect(template).toContain('{{ bf.scope_comment(false) | raw }}')
    expect(template).not.toContain('bf.scope_comment()')
  })

  test('a no-directive component registers no client module of its own', () => {
    // The default compile path (no `scriptAssets`): `<Name>.client.js` is
    // not built for a server component, so nothing registers it.
    const { template } = compileAndGenerate(`
      import { Avatar } from './avatar'
      export function Profile({ name }: { name: string }) {
        return <section title={name}><Avatar name={name} /></section>
      }
    `)
    expect(template).not.toContain('register_script')
  })

  test('a "use client" component starts with client_root and keeps render_child', () => {
    const { template } = compileAndGenerate(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { Avatar } from './avatar'
      export function Panel({ name }: { name: string }) {
        const [open, setOpen] = createSignal(false)
        return <div onClick={() => setOpen(!open())}><Avatar name={name} /></div>
      }
    `)
    expect(template).toContain("{{ bf.client_root('Panel') }}")
    expect(template).toContain('{{ bf.hydration_attrs() | raw }} {{ bf.props_attr() | raw }}')
    expect(template).toContain("bf.render_child('avatar'")
    expect(template).not.toContain('render_from_server')
  })
})
