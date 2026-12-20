/**
 * Unit-level tests for relocate(). Pin the §2.2 decision matrix
 * directly without going through the analyzer / emit pipeline. These
 * tests document each (fromScope, toScope, BindingKind) combination
 * with its expected action and rewrittenAs.
 */

import { describe, test, expect } from 'bun:test'
import type { RelocateEnv } from '../../relocate'
import { isInlinableInTemplate, relocate } from '../../relocate'
import type { BindingKind } from '../../types'

function envWith(
  bindings: Array<[string, BindingKind]>,
  options?: Partial<RelocateEnv>,
): RelocateEnv {
  return {
    bindings: new Map(bindings),
    inlinable: options?.inlinable ?? new Map(),
    propsForLift: new Set(
      bindings.filter(([, k]) => k === 'prop').map(([n]) => n),
    ),
    propSourceNames: options?.propSourceNames ?? new Map(),
    propsObjectName: options?.propsObjectName ?? 'props',
    allowFallback: options?.allowFallback ?? true,
    ...(options?.propTemplateReads && { propTemplateReads: options.propTemplateReads }),
  }
}

describe('relocate: same-scope is pass-through', () => {
  test('init → init: text unchanged', () => {
    const env = envWith([['count', 'signal-getter']])
    const r = relocate('count() * 2', null, 'init', 'init', env)
    expect(r.text).toBe('count() * 2')
    expect(r.ok).toBe(true)
  })
})

describe('relocate: init → template, props lift to _p.X', () => {
  test('bare prop ref → _p.X', () => {
    const env = envWith([['name', 'prop']])
    const r = relocate('"hello " + name', null, 'init', 'template', env)
    expect(r.text).toContain('_p.name')
    expect(r.ok).toBe(true)
  })

  test('multiple props lifted', () => {
    const env = envWith([['a', 'prop'], ['b', 'prop']])
    const r = relocate('a + b', null, 'init', 'template', env)
    expect(r.text).toContain('_p.a')
    expect(r.text).toContain('_p.b')
  })

  // The props *object name* (e.g. `props` in `function Foo(props: P)`) is
  // tracked as a `prop`-kind binding so bare references to it (`makeStore(props)`)
  // get bridged. But bridging it to `_p.props` (the per-key form) would point
  // at a non-existent property: the template lambda receives `_p` directly,
  // not an object that wraps it. Lift the props object to the whole `_p`
  // instead. Pre-fix this produced `customSerialize(_p.props.config)` for
  // `customSerialize(props.config)`, which html-template's `props.→_p.`
  // rewrite then double-substituted into `_p._p.config`.
  test('the props object itself lifts to bare `_p`, not `_p.props`', () => {
    const env = envWith([['props', 'prop']], { propsObjectName: 'props' })
    const r = relocate('makeStore(props)', null, 'init', 'template', env)
    expect(r.ok).toBe(true)
    expect(r.text).toContain('makeStore(_p)')
    expect(r.text).not.toContain('_p.props')
  })

  test('destructured prop key keeps the per-key form (`_p.config`)', () => {
    // Sanity check: only the props-object-name special-cases to bare `_p`.
    // Destructured props still lift to `_p.<name>`.
    const env = envWith([['props', 'prop'], ['config', 'prop']], {
      propsObjectName: 'props',
    })
    const r = relocate('serialize(props.config)', null, 'init', 'template', env)
    expect(r.ok).toBe(true)
    // `props` rewrites to `_p`; `config` is a member access, untouched.
    expect(r.text).toContain('serialize(_p.config)')
    // No double-prefix.
    expect(r.text).not.toContain('_p._p')
    expect(r.text).not.toContain('_p.props')
  })
})

describe('relocate: init → template, module imports pass through', () => {
  test('module-import bare name stays bare', () => {
    const env = envWith([['nodeTypes', 'module-import']])
    const r = relocate('nodeTypes', null, 'init', 'template', env)
    expect(r.text).toBe('nodeTypes')
    expect(r.usedExternals.has('nodeTypes')).toBe(true)
  })
})

describe('relocate: init → template, init-locals fall back when not inlinable', () => {
  test('init-local with no inlinable form → undefined', () => {
    const env = envWith([['cachedViewport', 'init-local']])
    const r = relocate('cachedViewport', null, 'init', 'template', env)
    expect(r.text).toBe('undefined')
    const decision = r.decisions.find(d => d.name === 'cachedViewport')
    expect(decision?.action).toBe('fallback')
  })

  test('init-local with inlinable form → inlined', () => {
    const env = envWith([['greeting', 'init-local']], {
      inlinable: new Map([['greeting', '"hello"']]),
    })
    const r = relocate('greeting', null, 'init', 'template', env)
    expect(r.text).toBe('"hello"')
    const decision = r.decisions.find(d => d.name === 'greeting')
    expect(decision?.action).toBe('inline')
  })
})

describe('relocate: init → template, reactive bindings reject (or fallback)', () => {
  test('signal-getter falls back to undefined', () => {
    const env = envWith([['count', 'signal-getter']])
    const r = relocate('count', null, 'init', 'template', env)
    expect(r.text).toBe('undefined')
    const decision = r.decisions.find(d => d.name === 'count')
    expect(decision?.action).toBe('fallback')
  })

  test('signal-getter rejects (ok=false) when allowFallback=false', () => {
    const env = envWith([['count', 'signal-getter']], { allowFallback: false })
    const r = relocate('count', null, 'init', 'template', env)
    expect(r.ok).toBe(false)
    const decision = r.decisions.find(d => d.name === 'count')
    expect(decision?.action).toBe('reject')
  })

  test('memo-getter rejects similarly', () => {
    const env = envWith([['doubled', 'memo-getter']], { allowFallback: false })
    const r = relocate('doubled', null, 'init', 'template', env)
    expect(r.ok).toBe(false)
  })
})

describe('relocate: shadow precedence (#1132)', () => {
  test('signal getter shadowing prop name does NOT lift', () => {
    // `count` is a signal getter; even though it could be a prop,
    // env.bindings has it as signal-getter (analyzer won the shadow).
    const env = envWith([['count', 'signal-getter']])
    const r = relocate('count() * 2', null, 'init', 'template', env)
    // Signal-getter falls back, but does NOT become _p.count.
    expect(r.text).not.toContain('_p.count')
  })

  test('local-init shadowing prop name does NOT lift', () => {
    const env = envWith([['label', 'init-local']])
    const r = relocate('label.toUpperCase()', null, 'init', 'template', env)
    expect(r.text).not.toContain('_p.label')
  })
})

describe('buildRelocateEnv: builds env from analyzer/IR state', () => {
  test('analyzer-based and IR-based builders produce identical envs', async () => {
    const { analyzeComponent } = await import('../../analyzer')
    const { jsxToIR } = await import('../../jsx-to-ir')
    const { buildRelocateEnv, buildRelocateEnvFromIR } = await import('../../relocate')

    const ctx = analyzeComponent(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      import { helper } from './helper'

      interface Props { name: string }
      export function Foo(props: Props) {
        const [count, setCount] = createSignal(0)
        const greeting = 'hi'
        return <div>{count()}</div>
      }
    `, 'Foo.tsx')
    jsxToIR(ctx)

    const fromAnalyzer = buildRelocateEnv(ctx)
    const fromIR = buildRelocateEnvFromIR({
      componentName: ctx.componentName ?? 'Foo',
      hasDefaultExport: ctx.hasDefaultExport,
      isExported: ctx.isExported,
      isClientComponent: true,
      typeDefinitions: ctx.typeDefinitions,
      propsType: ctx.propsType,
      propsParams: ctx.propsParams,
      propsObjectName: ctx.propsObjectName,
      restPropsName: ctx.restPropsName,
      restPropsExpandedKeys: ctx.restPropsExpandedKeys,
      signals: ctx.signals,
      memos: ctx.memos,
      effects: ctx.effects,
      onMounts: ctx.onMounts,
      initStatements: ctx.initStatements,
      imports: ctx.imports,
      templateImports: ctx.imports,
      namedExports: ctx.namedExports,
      localFunctions: ctx.localFunctions,
      localConstants: ctx.localConstants,
    })

    expect([...fromAnalyzer.bindings.entries()].sort()).toEqual(
      [...fromIR.bindings.entries()].sort(),
    )
    expect([...fromAnalyzer.propsForLift].sort()).toEqual(
      [...fromIR.propsForLift].sort(),
    )
    expect(fromAnalyzer.propsObjectName).toBe(fromIR.propsObjectName)
  })

  test('shadow precedence: signal getter wins over prop with same name', async () => {
    const { analyzeComponent } = await import('../../analyzer')
    const { buildRelocateEnv } = await import('../../relocate')

    const ctx = analyzeComponent(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      interface Props { count?: number }
      export function Foo(props: Props) {
        const [count, setCount] = createSignal(0)
        return <span>{count()}</span>
      }
    `, 'Foo.tsx')
    const env = buildRelocateEnv(ctx)
    // The local getter is distinct from the bare prop. It must still
    // classify as a getter, never as a prop eligible for lifting.
    const getter = ctx.signals[0].getter
    expect(env.bindings.get(getter)).toBe('signal-getter')
    expect(env.propsForLift.has(getter)).toBe(false)
    expect(env.bindings.get('count')).toBe('prop')
  })

  test('pure prop alias stays classified as prop (eligible for lift)', async () => {
    const { analyzeComponent } = await import('../../analyzer')
    const { buildRelocateEnv } = await import('../../relocate')

    const ctx = analyzeComponent(`
      'use client'
      interface Props { name: string }
      export function Foo(props: Props) {
        const { name } = props
        return <span>{name}</span>
      }
    `, 'Foo.tsx')
    const env = buildRelocateEnv(ctx)
    // `name` is a pure alias → eligible to lift to _p.name in template.
    expect(env.bindings.get('name')).toBe('prop')
    expect(env.propsForLift.has('name')).toBe(true)
  })
})

describe('relocate: usedExternals tracking for import preservation (#1133)', () => {
  test('module-import refs are recorded in usedExternals', () => {
    const env = envWith([['useYjs', 'module-import']])
    const r = relocate('useYjs(123)', null, 'init', 'template', env)
    expect(r.usedExternals.has('useYjs')).toBe(true)
  })

  test('inlined initializer contributes its bare names to usedExternals', () => {
    const env = envWith([['yjs', 'init-local']], {
      inlinable: new Map([['yjs', 'useYjs(_p.roomId)']]),
    })
    const r = relocate('yjs.id', null, 'init', 'template', env)
    expect(r.usedExternals.has('useYjs')).toBe(true)
  })
})

describe('relocate: a prop the template reads live takes that read (#3980)', () => {
  test('a lifted prop applies its destructure default', () => {
    const env = envWith([['b', 'prop']], {
      propsObjectName: null,
      propTemplateReads: new Map([['b', "(_p.b === undefined ? ['y'] : _p.b)"]]),
    })
    const r = isInlinableInTemplate("[b.length, 'z']", env)
    expect(r.ok).toBe(true)
    expect(r.rewrittenValue).toBe("[(_p.b === undefined ? ['y'] : _p.b).length, 'z']")
  })

  test('a spliced default is not rewritten again for another lifted name', () => {
    // `'x a'` spells the prop `a`; only the reference itself is rewritten.
    const env = envWith([['a', 'prop'], ['s', 'prop']], {
      propsObjectName: null,
      propTemplateReads: new Map([['s', "(_p.s === undefined ? 'x a' : _p.s)"]]),
    })
    const r = isInlinableInTemplate('[s, a]', env)
    expect(r.rewrittenValue).toBe("[(_p.s === undefined ? 'x a' : _p.s), _p.a]")
  })
})

describe('relocate: pure global calls in a filter count', () => {
  test.each([
    ['row => Boolean(row.on)', [], true],
    ['row => String(Number(row.on)) === "1"', [], true],
    ['row => Math.abs(Number(row.on)) > 0', [], true],
    ['Boolean => Boolean(true)', [], false],
    ['Math => Math.abs(-1)', [], false],
    ['row => Boolean(row.on)', [['Boolean', 'module-local']], false],
    ['row => Boolean(row.on)', [['Boolean', 'prop']], false],
    ['row => Math.sin(Number(row.on)) > 0', [], false],
    ['row => Number.isNaN(row.on)', [], false],
    ['row => Boolean(...row)', [], false],
  ] satisfies [string, [string, BindingKind][], boolean][])('%s with bindings %j', (callback, bindings, expected) => {
    const env = {
      ...envWith([['props', 'prop'], ...bindings]),
      clientTemplateProps: [{ name: 'rows', optional: false, type: { kind: 'array', raw: 'unknown[]' } }],
    } satisfies RelocateEnv
    expect(isInlinableInTemplate(`props.rows.filter(${callback}).length`, env).ok).toBe(expected)
  })
})
