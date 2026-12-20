import { describe, test, expect } from 'bun:test'
import ts from 'typescript'
import { compileJSX } from '../index'
import { HonoAdapter } from '../../../adapter-hono/src/adapter/index'

function compileClientJs(source: string): string {
  const result = compileJSX(source, 'test.tsx', { adapter: new HonoAdapter() })
  const clientJs = result.files.find(f => f.type === 'clientJs')
  if (!clientJs) throw new Error('No client JS emitted')
  return clientJs.content
}

describe('destructured prop reads in callback scopes', () => {
  const methods = ['filter', 'map', 'some', 'every', 'find']
  const parameters = ['_p', 'p', 'row', 'flag']

  test.each(methods.flatMap(method => parameters.map(parameter => [method, parameter])))(
    '%s keeps the outer prop and the local %s binding in init',
    (method, parameter) => {
      const outer = parameter === 'flag' ? 'target' : 'flag'
      const bag = parameter === '_p' ? '__bf_template_props_1' : '_p'
      const js = compileClientJs(`
        'use client'
        export function Comp({ rows, flag, target }: {
          rows: { on: boolean }[]; flag: boolean; target: boolean
        }) {
          return <button onClick={() => console.log(rows.${method}(
            ${parameter} => ${parameter}.on === ${outer}
            ${parameter === '_p' ? '&& __bf_template_props' : ''}
          ))}>read</button>
        }
        const __bf_template_props = true
      `)
      expect(js).toContain(`${parameter}.on === ${bag}.${outer}`)
      if (parameter === '_p') expect(js).toContain('const __bf_template_props_1 = _p')
    },
  )

  test('uses the same props binding in a reactive attribute and its template', () => {
    const js = compileClientJs(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Comp({ rows, flag }: { rows: { on: boolean }[]; flag: boolean }) {
        const [n] = createSignal(0)
        return <p title={n() + rows.filter(_p => _p.on === flag).length} />
      }
    `)
    const [init, template] = js.split('\nhydrate(')
    expect(init).toContain('_p.on === __bf_template_props.flag')
    expect(template).toContain('_p.on === __bf_template_props.flag')
  })

  test.each(['props', '_p'])('rewrites body aliases when the props parameter is %s', parameter => {
    const js = compileClientJs(`
      'use client'
      export function Comp(${parameter}: { rows: { on: boolean }[]; flag?: boolean }) {
        const { flag: target = true } = ${parameter}
        return <button onClick={() => console.log(${parameter}.rows.some(_p => _p.on === target))}>read</button>
      }
    `)
    expect(js).toContain('_p.on === (__bf_template_props.flag === undefined ? true : __bf_template_props.flag)')
  })
})

describe('prop substitution in reactive attr expressions', () => {
  test('does NOT replace prop name inside double-quoted strings in class attr', () => {
    const source = `
"use client"
const sizeClasses: Record<string, string> = { default: "h-9", icon: "size-9" }
function Comp({ size = 'default' }: { size?: string }) {
  return <div className={\`base \${sizeClasses[size]}\`} />
}
export { Comp }
`
    const js = compileClientJs(source)
    expect(js).toContain('"size-9"')
    expect(js).not.toContain('(_p.size ?? \'default\')-9')
  })

  test('does NOT replace prop name in CSS selector strings', () => {
    const source = `
"use client"
function Comp({ size = 'default' }: { size?: string }) {
  return <button className={\`[&_svg:not([class*="size-"])]:size-4 \${size}\`} />
}
export { Comp }
`
    const js = compileClientJs(source)
    expect(js).toContain('[class*="size-"]')
    expect(js).toContain(':size-4')
  })

  test('rewrites prop name in interpolation positions', () => {
    const source = `
"use client"
function Comp({ size = 'default' }: { size?: string }) {
  return <div className={\`cls-\${size}\`} />
}
export { Comp }
`
    const js = compileClientJs(source)
    expect(js).toContain('_p.size')
  })

  test('Button-like pattern: CSS selectors, variant maps, and prop refs', () => {
    const source = `
"use client"
const base = 'inline-flex [&_svg:not([class*="size-"])]:size-4'
const variants: Record<string, string> = { default: "bg-primary", outline: "border" }
const sizes: Record<string, string> = { default: "h-9", icon: "size-9", "icon-sm": "size-8" }
function Btn({ variant = 'default', size = 'default', className = '' }: { variant?: string, size?: string, className?: string }) {
  return <button className={\`\${base} \${variants[variant]} \${sizes[size]} \${className}\`} />
}
export { Btn }
`
    const js = compileClientJs(source)
    expect(js).toContain('[class*="size-"]')
    expect(js).toContain(':size-4')
    expect(js).toContain('"size-9"')
    expect(js).toContain('"size-8"')
    expect(js).toContain('_p.variant')
    expect(js).toContain('_p.size')
    expect(js).toContain('_p.className')
    expect(js).not.toMatch(/\(_p\.size[^)]*\)-[0-9]/)
  })
})

// #2741: `rewriteDestructuredPropsInExpr` (the reactive `createEffect`
// update path) used to run a bare `\b<prop>\b` regex over the whole
// expression text, so an object-literal property whose KEY happened to
// share a prop's name (`{ tag: tag }`) had the KEY rewritten too
// (`{ _p.tag: _p.tag }`), which is not valid JS — the whole client module
// failed to parse, silently (no diagnostic). Now delegates to the same
// AST-based `rewriteBarePropRefs` (`prop-rewrite.ts`) the hydrate template
// lambda already used, which distinguishes a key from a value reference.
describe('reactive-effect prop rewrite does not touch object-literal keys (#2741)', () => {
  test('an explicit-key object literal used in a reactive attribute keeps its keys', () => {
    const source = `
"use client"
import { queryHref } from '@barefootjs/client'
function Comp({ base, tag, page }: { base: string; tag: string; page: string }) {
  return <a href={queryHref(base, { tag: tag, page: page ? page : '' })}>filter</a>
}
export { Comp }
`
    const js = compileClientJs(source)
    expect(js).toContain("{ tag: _p.tag, page: _p.page ? _p.page : '' }")
    expect(js).not.toContain('_p.tag:')
    expect(js).not.toContain('_p.page:')
  })

  test('a keyed prop with a destructure default still gets the (_p.x ?? default) wrap only in value position', () => {
    const source = `
"use client"
import { queryHref } from '@barefootjs/client'
function Comp({ base, tag = 'all', page }: { base: string; tag?: string; page: string }) {
  return <a href={queryHref(base, { tag: tag, page: page ? page : '' })}>filter</a>
}
export { Comp }
`
    const js = compileClientJs(source)
    expect(js).toContain("{ tag: (_p.tag === undefined ? 'all' : _p.tag), page: _p.page ? _p.page : '' }")
    expect(js).not.toContain("(_p.tag ?? 'all'):")
  })

  test('a prop name shadowed by an inner callback parameter is not rewritten inside that callback', () => {
    const source = `
"use client"
import { createSignal } from '@barefootjs/client'
function Comp({ tag, items }: { tag: string; items: { a: string }[] }) {
  const [n] = createSignal(0)
  return <div data-x={n() + items.map((tag) => tag.a).join(',') + tag}></div>
}
export { Comp }
`
    const js = compileClientJs(source)
    expect(js).toContain("items.map((tag) => tag.a).join(',') + _p.tag")
  })
})

// #2828 follow-up (pullfrog review on #2853): `collectBranchLocalPropRefsViaSubstitution`
// (jsx-to-ir.ts) is a second, independent AST walk that decides whether a
// branch-local variable's TRANSITIVE prop dependency gets unioned into a
// reactive expression's rewrite — same "is this a value reference" question
// #2828 fixed in `collectAstPropRefs`, but this walk had its own,
// un-fixed `isShorthand` exclusion. A branch-local whose own initializer
// reads a prop, referenced via object-literal shorthand inside a REACTIVE
// expression, had its prop dependency silently dropped: the emitted
// module-scope hydrate template lambda kept a bare, unprefixed reference
// to the prop name instead of `_p.<prop>`.
describe('branch-local transitive prop-dep via shorthand reference (#2828 follow-up)', () => {
  test('a branch-local read from a prop, referenced via shorthand, still resolves to _p.<prop> in the hydrate template', () => {
    const source = `
"use client"
import { createSignal } from '@barefootjs/client'
export function Comp({ tag }: { tag: string }) {
  const [n] = createSignal(0)
  if (n() > 0) {
    const local = tag
    return <div data-x={JSON.stringify({ local }) + n()}>{n()}</div>
  }
  return <div>none</div>
}
`
    const js = compileClientJs(source)
    // Pre-fix: the hydrate template's module-scope lambda kept a bare
    // `tag` reference (no binding at that scope -- ReferenceError at pure
    // CSR mount). Post-fix: it resolves through `_p.tag` like every other
    // prop reference, and the shorthand key survives the substitution
    // (#2856 -- the branch-local substitution used to drop it, emitting
    // the invalid `{ (_p.tag) }`).
    expect(js).not.toContain('{ (tag) }')
    expect(js).not.toContain('{ (_p.tag) }')
    expect(js).toContain('{ local: (_p.tag) }')
    // The emitted client JS must actually parse.
    const sf = ts.createSourceFile('__test.ts', js, ts.ScriptTarget.Latest, true)
    const diagnostics = (sf as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics
    expect(diagnostics ?? []).toHaveLength(0)
  })
})
