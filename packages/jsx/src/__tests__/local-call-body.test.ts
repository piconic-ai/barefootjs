// Which zero-argument calls a template reads as the called function's
// returned expression (`localCallBodies`) and which it refuses
// (`uninlinableLocalCalls`), against metadata built by the real pipeline. The
// rendered values are asserted by the conformance fixtures
// `memo-local-function-named-like-prop`, `signal-seed-local-function-named-like-prop`,
// `markup-local-function-named-like-prop` and `local-bindings-named-like-props`.

import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'
import { buildMetadata } from '../compiler'
import { localCallBodies, uninlinableLocalCalls } from '../local-call-body'
import { stringifyParsedExpr } from '../expression-parser'
import { jsxToIR } from '../jsx-to-ir'

function metadataFor(body: string, signature = 'props: { value?: number }', preamble = '') {
  return buildMetadata(analyzeComponent(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    ${preamble}
    export function C(${signature}) {
      ${body}
      return <p>x</p>
    }
  `, 'C.tsx'))
}

function bodies(metadata: ReturnType<typeof metadataFor>): Record<string, string> {
  return Object.fromEntries([...localCallBodies(metadata)].map(([name, c]) => [`${name}@${c.scope}`, stringifyParsedExpr(c.body)]))
}

function evaluateTextChild(ctx: ReturnType<typeof analyzeComponent>): unknown {
  const root = jsxToIR(ctx)
  expect(root?.type).toBe('element')
  if (root?.type !== 'element') return
  const child = root.children[0]
  expect(child.type).toBe('expression')
  if (child.type !== 'expression') return
  return new Function(`return ${child.expr}`)()
}

describe('localCallBodies', () => {
  test('a component function named like a typed prop the body never binds', () => {
    expect(bodies(metadataFor('function value() { return 1 }'))).toEqual({ 'value@component': '1' })
  })

  test('a zero-param arrow const and a module function', () => {
    const m = metadataFor('const value = () => 1', 'props: { value?: number }', "function tag() { return 'T' }")
    expect(bodies(m)).toEqual({ 'value@component': '1', 'tag@module': '"T"' })
  })

  // A JSX helper is inlined into the markup elsewhere, so it is neither listed
  // nor refused here; a function only returning markup-looking text is not one.
  test('a function returning a markup-looking string or regex is listed, a JSX helper is not', () => {
    const m = metadataFor(
      "function br() { return '<br/>' }",
      'props: { value?: number }',
      "function tag() { return '<s>x</s>' } function close() { /* </s> */ return 'a<b'.indexOf('/>') } function view() { return <s>x</s> }",
    )
    expect(bodies(m)).toEqual({ 'br@component': '"<br/>"', 'tag@module': '"<s>x</s>"', 'close@module': '"a<b".indexOf("/>")' })
    expect([...uninlinableLocalCalls(m)]).toEqual([])
  })

  test('a function with a parameter or a multi-statement body is not listed', () => {
    expect(bodies(metadataFor('function a(n: number) { return n } function b() { const v = 1; return v }'))).toEqual({})
  })

  test('a module function a destructured parameter of the same name hides', () => {
    expect(bodies(metadataFor('', '{ tag }: { tag?: string }', "function tag() { return 'T' }"))).toEqual({})
  })

  test('a module function a body destructure of the prop hides', () => {
    expect(bodies(metadataFor('const { tag } = props', 'props: { tag?: string }', "function tag() { return 'T' }"))).toEqual({})
  })
})

describe('lexical resolution', () => {
  // The rendered refusal is `signal-seed-uninlinable-local-function-hides-module-function`.
  test('a component function a template cannot inline hides the module function of its name', () => {
    const m = metadataFor('function value() { const x = 2; return x }', 'props: { value?: number }', 'function value() { return 1 }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)]).toEqual(['value'])
    // A module function's body still calls the module's.
    expect(Object.fromEntries([...localCallBodies(m, 'module')].map(([n, c]) => [n, stringifyParsedExpr(c.body)]))).toEqual({ value: '1' })
  })

  test('a component arrow const with a parameter hides the module function of its name', () => {
    const m = metadataFor('const value = (a?: number) => 2', 'props: { value?: number }', 'function value() { return 1 }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)]).toEqual(['value'])
  })

  test('a function declared inside a nested function hides nothing', () => {
    const m = metadataFor("function inner() { function tag() { return 'X' } return tag() }", 'props: {}', "function tag() { return 'T' }")
    expect(bodies(m)['tag@module']).toBe('"T"')
  })

  test("a module function's call of another function is the module's, inlined in module scope", () => {
    const m = metadataFor("function inner() { return 'component' }", 'props: {}', "function inner() { return 'module' } function outer() { return inner() }")
    expect(bodies(m)).toEqual({ 'inner@component': '"component"', 'outer@module': '"module"' })
  })

  test('a module function calling one a template cannot inline is not inlinable either', () => {
    const m = metadataFor('', 'props: {}', 'function inner() { const x = 1; return x } function outer() { return inner() }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)].sort()).toEqual(['inner', 'outer'])
  })

  test('a module function calling itself is not inlinable', () => {
    const m = metadataFor('', 'props: {}', 'function loop(): number { return loop() }')
    expect(bodies(m)).toEqual({})
    expect([...uninlinableLocalCalls(m)]).toEqual(['loop'])
  })
})

test('a bare local function in text lowers to empty while other reads keep their bindings', () => {
  const ctx = analyzeComponent(`
    'use client'
    import { createSignal } from '@barefootjs/client'
    import { Child } from './Child'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      const [rows] = createSignal([2, 3])
      return <p>{value}{value()}{props.value}
        <Child callback={value} />
        {rows().map(value => <b key={value}>{value}</b>)}
      </p>
    }
  `, 'C.tsx')
  const root = jsxToIR(ctx)
  expect(root?.type).toBe('element')
  if (root?.type !== 'element') return

  const [read, call, prop, child, loop] = root.children
  expect(read).toMatchObject({ expr: 'true', parsed: { kind: 'literal', literalType: 'boolean', value: true } })
  expect(call).toMatchObject({ parsed: { kind: 'call', callee: { kind: 'identifier', name: 'value' } } })
  expect(prop).toMatchObject({ expr: 'props.value' })
  expect(child).toMatchObject({
    type: 'component',
    props: [{ name: 'callback', value: { parsed: { kind: 'identifier', name: 'value' } } }],
  })
  expect(loop).toMatchObject({
    type: 'loop',
    children: [{ children: [{ parsed: { kind: 'identifier', name: 'value' } }] }],
  })
})

test.each(['??', '||'])('a bare local function selected by %s renders as empty text', operator => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      return <p>{(value) ${operator} <i>fallback</i>}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    type: 'element',
    children: [{
      type: 'conditional',
      parsedCondition: operator === '??'
        ? { kind: 'binary', op: '!=', left: { kind: 'literal', value: true } }
        : { kind: 'literal', literalType: 'boolean', value: true },
      whenTrue: { parsed: { kind: 'literal', literalType: 'boolean', value: true } },
    }],
  })
})

test.each(['??', '||'])('a scalar %s fallback selects the bare function and renders empty text', operator => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      return <p>{((value as unknown) ${operator} 'fallback')}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    type: 'element',
    children: [{ parsed: { kind: 'literal', literalType: 'boolean', value: true } }],
  })
})

test('selected function reads lower in fallback operands, ternary arms and interpolations', () => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number; pick: boolean }) {
      function value() { return 1 }
      return <p title={\`fn:\${value && 'yes'}\`} data-test={value ? 'yes' : 'no'}>
        {props.value ?? value}{props.value || value}{props.pick && value}
        {props.pick ? (value) : (value as unknown)}{\`fn:\${value && 'yes'}\`}</p>
    }
  `, 'C.tsx')
  const invisible = { kind: 'literal', literalType: 'boolean', value: true }
  const tested = { kind: 'logical', op: '&&', left: invisible }
  expect(jsxToIR(ctx)).toMatchObject({
    attrs: [
      { name: 'title', value: { kind: 'template', parts: [
        { type: 'string', value: 'fn:' },
        { type: 'expression', parsed: tested },
        { type: 'string', value: '' },
      ] } },
      { name: 'data-test', value: { kind: 'template', parts: [{ type: 'ternary', condition: 'true' }] } },
    ],
    children: [
      { parsed: { kind: 'logical', op: '??', right: invisible } },
      { parsed: { kind: 'logical', op: '||', right: invisible } },
      { parsed: { kind: 'logical', op: '&&', right: invisible } },
      { whenTrue: { parsed: invisible }, whenFalse: { parsed: invisible } },
      { parsed: { kind: 'template-literal', parts: [
        { type: 'string', value: 'fn:' },
        { type: 'expression', expr: tested },
      ] } },
    ],
  })
})

test('a nested fallback retains one call to its left operand', () => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number }) {
      let picks = 0
      function pick() { return ++picks === 1 ? 'first' : 'second' }
      function value() { return 1 }
      return <p>{(pick() || value) || 'fallback'}</p>
    }
  `, 'C.tsx')
  const root = jsxToIR(ctx)
  expect(root?.type).toBe('element')
  if (root?.type !== 'element') return
  const child = root.children[0]
  expect(child.type).toBe('expression')
  if (child.type !== 'expression') return
  let picks = 0
  const pick = () => ++picks === 1 ? 'first' : 'second'
  expect(new Function('pick', `return (${child.expr})`)(pick)).toBe('first')
  expect(picks).toBe(1)
})

test.each([
  "props.items.map(value).join(',')",
  'props.items.forEach(value)',
  'props.items.filter(value).length',
  'props.items.reduce(value, 0)',
  "props.items.map(n => n * 2).join(',')",
  'props.apply(value)',
  'props.tag`value:${value}`',
  'typeof value',
  '[value]',
])('preserves a local function in %s for the adapter to lower', expression => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { items: number[]; apply: Function; tag: Function; callback?: Function }) {
      function value(n: number) { return n * 2 }
      return <p>{${expression}}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({ children: [{ expr: expression }] })
  expect(ctx.errors).toEqual([])
})

test.each([
  ['value.length', 1],
  ['value?.length', 1],
  ["(value)['length']", 1],
  ['value.name', 'value'],
  ['value.length + 1', 2],
  ['String(value.length)', '1'],
  ['value.length.toString()', '1'],
  ["[value.length].join(',')", '1'],
  ['[value.length, ,].length', 2],
])('reads %s from the lexical function binding', (expression, expected) => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: { length: number; name: string } }) {
      function value(this: void, n: number, step = 2, ...rest: number[]) { return n * step }
      return <p>{${expression}}</p>
    }
  `, 'C.tsx')
  expect(evaluateTextChild(ctx)).toBe(expected)
  expect(ctx.errors).toEqual([])
})

test('a function that escapes cannot be folded to its declared length', () => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: { length: number }; change: (fn: Function) => void }) {
      function value(n: number) { return n }
      props.change(value)
      return <p>{value.length}</p>
    }
  `, 'C.tsx')
  jsxToIR(ctx)
  expect(ctx.errors).toContainEqual(expect.objectContaining({
    code: 'BF101',
    message: expect.stringContaining('member'),
  }))
})

test('a shadowed String call preserves the function argument', () => {
  const ctx = analyzeComponent(`
    'use client'
    export function C({ String }: { String: (callback: () => number) => string }) {
      function value() { return 1 }
      return <p>{String(value)}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({ children: [{ expr: 'String(value)' }] })
  expect(ctx.errors).toEqual([])
})

test.each(['value || pick()', 'value ?? pick()', '!value && pick()'])(
  'a JSX fallback for %s discards the unreachable call',
  left => {
    const ctx = analyzeComponent(`
      'use client'
      export function C() {
        function value() { return 1 }
        function pick() { return 'picked' }
        return <p>{(${left}) || <i>fallback</i>}</p>
      }
    `, 'C.tsx')
    const selected = !left.startsWith('!')
    expect(jsxToIR(ctx)).toMatchObject({
      children: [{
        type: 'conditional',
        hasFunctionCalls: undefined,
        parsedCondition: { kind: 'literal', value: selected },
        whenTrue: { parsed: { kind: 'literal', value: selected } },
        whenFalse: { type: 'element', tag: 'i' },
      }],
    })
    expect(ctx.errors).toEqual([])
  },
)

test('a JSX fallback only checks reachable calls inside its left operand', () => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { early: boolean }) {
      function value() { return 1 }
      return <p>{(props.early && (value || String(value))) || <i>fallback</i>}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    children: [{ parsedCondition: { kind: 'logical', op: '&&', right: { kind: 'literal', value: true } } }],
  })
  expect(ctx.errors).toEqual([])
})

test.each([
  'pick() || value',
  '!value || pick()',
  'pick() ?? value',
  '(props.early ? value : null) ?? pick()',
  'value && pick()',
  'pick(value)',
  'pick(props.early ? value : null)',
])(
  'a reachable call in the JSX fallback for %s refuses duplicate evaluation',
  left => {
    const ctx = analyzeComponent(`
      'use client'
      export function C(props: { early: boolean }) {
        function value() { return 1 }
        let count = 0
        function pick(callback?: (() => number) | null) { return (callback?.() ?? 0) + ++count }
        return <p>{(${left}) || <i>fallback</i>}</p>
      }
    `, 'C.tsx')
    jsxToIR(ctx)
    expect(ctx.errors).toContainEqual(expect.objectContaining({
      code: 'BF101',
      message: expect.stringContaining('would evaluate its left operand twice'),
    }))
  },
)

test.each([
  'value + 1', '1 + value', '1 + (props.value || value)',
  'value == props.value', 'value < props.value.length', '[...value]', '({...value})',
])('refuses an unrepresentable local-function operand in %s', expression => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: { length: number } }) {
      function value(n: number) { return n * 2 }
      return <p>{${expression}}</p>
    }
  `, 'C.tsx')
  jsxToIR(ctx)
  expect(ctx.errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
})

test.each(['value - 1', '2 * value', 'value / 2', '+value'])('lowers numeric coercion in %s to NaN', expression => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: number }) {
      function value() { return 1 }
      return <p>{${expression}}</p>
    }
  `, 'C.tsx')
  expect(evaluateTextChild(ctx)).toBeNaN()
  expect(ctx.errors).toEqual([])
})

test.each([
  ['value < 2', false],
  ['value === 1', false],
  ['value === props.value', false],
  ['value === props.value?.length', false],
  ['value === value', true],
  ['JSON.stringify({...value})', '{}'],
])('preserves the local function semantics of %s', (expression, expected) => {
  const ctx = analyzeComponent(`
    'use client'
    export function C(props: { value?: { length: number } }) {
      function value() { return 1 }
      return <p>{${expression}}</p>
    }
  `, 'C.tsx')
  expect(evaluateTextChild(ctx)).toBe(expected)
  expect(ctx.errors).toEqual([])
})

test.each([
  '`fn:${value}`',
  "'fn:' + (props.value || value)",
  'String(value)',
  'value.trim()',
  "value['trim']()",
  'value.toString()',
  'String(value).length',
  'String(value) === props.value',
])(
  'string coercion of a JSX-returning function in %s refuses',
  expression => {
    const ctx = analyzeComponent(`
      'use client'
      export function C(props: { value?: number }) {
        function value() { return <b>Hi</b> }
        return <p>{${expression}}</p>
      }
    `, 'C.tsx')
    jsxToIR(ctx)
    expect(ctx.errors).toContainEqual(expect.objectContaining({ code: 'BF101' }))
  },
)

test.each(['value && <b>yes</b>', 'value ? <b>yes</b> : <i>no</i>', "(value || '') ? <b>yes</b> : <i>no</i>"])(
  'a bare local function used in the JSX test %s is truthy',
  expression => {
    const ctx = analyzeComponent(`
      'use client'
      export function C(props: { value?: number }) {
        function value() { return 1 }
        return <p>{${expression}}</p>
      }
    `, 'C.tsx')
    expect(jsxToIR(ctx)).toMatchObject({
      children: [{
        type: 'conditional',
        parsedCondition: { kind: 'literal', literalType: 'boolean', value: true },
        whenTrue: { type: 'element', tag: 'b' },
      }],
    })
  },
)

test.each([
  ['module literal', 'const value = 42', '', { kind: 'literal', literalType: 'number', value: 42 }],
  ['component binding', '', 'const value = 0', { kind: 'identifier', name: 'value' }],
])('a branch-local function leaves the enclosing %s visible outside its block', (_label, moduleBinding, componentBinding, fallback) => {
  const ctx = analyzeComponent(`
    'use client'
    ${moduleBinding}
    export function C(props: { early: boolean }) {
      ${componentBinding}
      if (props.early) {
        function value() { return 1 }
        return <p>{value}</p>
      }
      return <p>{value}</p>
    }
  `, 'C.tsx')
  expect(jsxToIR(ctx)).toMatchObject({
    type: 'if-statement',
    consequent: { children: [{ parsed: { kind: 'literal', literalType: 'boolean', value: true } }] },
    alternate: { children: [{ parsed: fallback }] },
  })
})

describe('uninlinableLocalCalls', () => {
  test('lists the functions a template cannot inline, not the ones it can', () => {
    const m = metadataFor('function a(n: number) { return n } function b() { const v = 1; return v } function c() { return 1 }')
    expect([...uninlinableLocalCalls(m)].sort()).toEqual(['a', 'b'])
  })

  test('a signal getter is not a function call to refuse', () => {
    expect([...uninlinableLocalCalls(metadataFor('const [n] = createSignal(0)'))]).toEqual([])
  })
})
