import { describe, expect, test } from 'bun:test'
import { compileJSX } from '../index.ts'
import { TestAdapter } from '../adapters/test-adapter.ts'
import { foldRenderReassignmentsInSource } from '../fold-render-reassignments.ts'

/**
 * A `let`'s render-time reassignments fold into its initializer (#3501), so
 * every stage reads the one value the binding holds when the component
 * returns. Only side-effect-free reassignments that directly follow the
 * declaration fold; anything else is left as written.
 */
function fold(body: string): string | null {
  const out = foldRenderReassignmentsInSource(`export function S(props: { label?: string }) {\n${body}\n  return <p>{label}</p>\n}\n`, 'S.tsx')
  return out === null ? null : out.split('\n').slice(1, -3).join('\n')
}

describe('foldRenderReassignmentsInSource', () => {
  test('an `if` reassignment becomes a conditional over the value so far', () => {
    const [decl, removed] = fold("  let label = props.label ?? 'Default'\n  if (!label) label = 'Fallback'")!.split('\n')
    expect(decl).toBe("  const label_1 = props.label ?? 'Default'; let label = ((!(label_1)) ? ('Fallback') : (label_1))")
    expect(removed!.trim()).toBe('')
  })

  test('`if`/`else`, blocks and compound assignments fold in order', () => {
    const out = fold("  let label = 'a'\n  if (props.label) { label = props.label } else { label += '!' }\n  label ??= 'z'")
    expect(out?.split('\n')[0]).toBe(
      "  const label_1 = ((props.label) ? (props.label) : ((('a') + ('!')))); let label = ((label_1) ?? ('z'))",
    )
  })

  test('removed statements keep their lines, so later locations stay valid', () => {
    const body = "  let label = 'a'\n  if (props.label) {\n    label = 'b'\n  }"
    expect(fold(body)?.split('\n').length).toBe(body.split('\n').length)
  })

  test('a computed value inside a statement that would be repeated, reordered or dropped is not folded', () => {
    expect(fold("  let label = 'a'\n  if (props.label) { label = props.label; label = label + label }")).toBeNull()
    expect(fold("  let label = 'a'\n  if (props.label) { label = props.label; label = props.b + label }")).toBeNull()
    expect(fold('  let label = 0\n  { label = props.label; label = 7 }')).toBeNull()
    expect(fold("  let label = 'a'\n  { label = props.label; if (props.b) label = 1 }")).toBeNull()
  })

  test('a reassignment with a side effect is not folded', () => {
    expect(fold("  let label = 'a'\n  if (check()) label = 'b'")).toBeNull()
    expect(fold("  let label = 'a'\n  label = make()")).toBeNull()
  })

  test('a reassignment after an unrelated statement is not folded', () => {
    expect(fold("  let label = 'a'\n  console.log(label)\n  label = 'b'")).toBeNull()
  })

  test('a reassignment in a loop is not folded', () => {
    expect(fold("  let label = 'a'\n  for (const t of [1]) label = 'b'")).toBeNull()
  })

  test('a `const` and a `let` with no reassignment are left as written', () => {
    expect(fold("  const label = 'a'")).toBeNull()
    expect(fold("  let label = 'a'")).toBeNull()
  })
})

/**
 * The folded source evaluates every expression as often, and in the same
 * order, as the original: a getter on the props object observes the same
 * reads and the binding ends with the same value.
 */
describe('folding preserves evaluation', () => {
  const bodies = [
    "let label = props.label ?? 'Default'\n  if (!label) label = 'Fallback'",
    'let label = props.label\n  if (label) label = 0',
    "let label = props.label\n  if (props.label) { label = props.label } else { label += '!' }\n  label ??= 'z'",
    "let label = 'a'\n  if (props.label) { label = props.label; label += '!' }",
    "let label = 0\n  label = props.label\n  label = 7",
  ]
  const run = (source: string, values: unknown[]) => {
    const log: unknown[] = []
    let k = 0
    const props = {
      get label() {
        const v = values[k++ % values.length]
        log.push(v)
        return v
      },
    }
    const fn = new Function('props', source.slice(source.indexOf('{') + 1, source.lastIndexOf('}')))
    return { value: fn(props), log }
  }
  for (const body of bodies) {
    for (const values of [[undefined], [''], ['x'], [0, 1, 2]]) {
      test(`${JSON.stringify(body)} with label reads ${JSON.stringify(values)}`, () => {
        const original = `function S(props) {\n  ${body}\n  return label\n}\n`
        const folded = foldRenderReassignmentsInSource(original, 'S.js')
        expect(folded).not.toBeNull()
        expect(run(folded!, values)).toEqual(run(original, values))
      })
    }
  }
})

const declaration = "let { b: local = 'x' } = props"

function component(body: string, params = 'props: { b?: string }', markup = '<p>{local}</p>'): string {
  return `'use client'
import { createEffect, createSignal, createMemo } from '@barefootjs/client'
export function C(${params}) {
  ${body}
  return ${markup}
}`
}

function normalize(source: string): string {
  const out = foldRenderReassignmentsInSource(source, 'C.tsx')
  expect(out).not.toBeNull()
  return out!
}

describe('versioning render assignments to destructured props', () => {
  test('preserves an aliased default and uses the preceding version for each self-read', () => {
    const out = normalize(component(`${declaration}
  const local_1 = 'reserved'
  local = local + '!'
  local = local + local_1`))
    expect(out).toContain(declaration)
    expect(out).toContain("const local_2 = local + '!'")
    expect(out).toContain('const local_3 = local_2 + local_1')
    expect(out).toContain('<p>{local_3}</p>')
  })

  test('versions a shorthand body destructure and a destructured parameter', () => {
    for (const source of [
      component("let { b = 'x' } = props\n  b += '!'", undefined, '<p>{b}</p>'),
      component("b += '!'", "{ b = 'x' }: { b?: string }", '<p>{b}</p>'),
    ]) {
      const out = normalize(source)
      expect(out).toContain("b = 'x'")
      expect(out).toMatch(/const b_1 = b \+ \('!'\)/)
      expect(out).toContain('<p>{b_1}</p>')
    }
  })

  test('versions post-write seeds, effects, and handler reads and preserves lexical shadows and object keys', () => {
    const out = normalize(component(`${declaration}
  local += '!'
  const later = local
  const [seed] = createSignal(local)
  const memo = createMemo(() => local)
  createEffect(() => report({ local: 1 }, { local }, (local) => local))`,
    undefined, '<button local="key" onClick={() => report(local)}>{later}/{seed()}/{memo()}</button>'))
    expect(out).toContain('const later = local_1')
    expect(out).toContain('createSignal(local_1)')
    expect(out).toContain('createMemo(() => local_1)')
    expect(out).toContain('report({ local: 1 }, { local: local_1 }, (local) => local)')
    expect(out).toContain('local="key" onClick={() => report(local_1)}')
  })

  test.each([
    ['a signal seed', 'const [seed] = createSignal(b)', '<p>{seed()}</p>', 'createSignal(b_1)'],
    ['a memo read', 'const memo = createMemo(() => b)', '<p>{memo()}</p>', 'createMemo(() => b_1)'],
    ['a child prop', '', '<Child v={b} />', '<Child v={b_1} />'],
    ['a scalar call argument', 'f(b)', '<p>{b}</p>', 'f(b_1)'],
    ['an unknown-typed call argument', 'f((b))', '<p>{b}</p>', 'f((b_1))', 'unknown'],
    ['JSX text', '', '<p>{b}</p>', '<p>{b_1}</p>'],
    ['a template interpolation', '', '<p>{`${b}!`}</p>', '<p>{`${b_1}!`}</p>'],
    ['string concatenation', '', "<p>{b + '!'}</p>", "<p>{b_1 + '!'}</p>"],
  ])('versions %s for prop copies and string assignments', (_name, body, markup, expected, type = 'string') => {
    for (const rhs of ['props.other', "props.other + '!'"]) {
      const source = component(`let { b } = props\n  b = ${rhs}\n  ${body}`,
        `props: { b: ${type}; other: ${type} }`, markup)
      const out = normalize(source)
      expect(out).toContain(`const b_1 = ${rhs};`)
      expect(out).toContain(expected)
    }
  })

  test.each([
    ['switch discriminant and case binding',
      "switch (b) { case 'x!': let b = 'shadow'; read(b) }",
      "switch (b_1) { case 'x!': let b = 'shadow'; read(b) }"],
    ['switch binding shared across cases',
      "switch (1) { case 0: const b = 'shadow'; case 1: read(b) }"],
    ['switch class declaration', 'switch (1) { case 1: class b {}; read(b) }'],
    ['switch function declaration', 'switch (1) { case b(): function b() {}; read(b) }'],
    ['nested block in a case',
      'switch (1) { case 1: { let b = 0; read(b) } read(b) }',
      'switch (1) { case 1: { let b = 0; read(b) } read(b_1) }'],
    ['catch parameter', 'try {} catch (b) { read(b) }'],
    ['for initializer', 'for (let b = 0; b < 1; b++) read(b)'],
    ['for-of binding', "for (const b of ['shadow']) read(b)"],
    ['for-in binding', 'for (const b in {}) read(b)'],
    ['labeled block', "label: { let b = 'shadow'; read(b); break label }"],
    ['nested function parameter', 'function inner(b) { read(b) }'],
    ['nested function declaration', 'function inner() { read(b); function b() {} }'],
    ['named class expression', 'const C = class b { field = b; static [b.name]() {} }'],
    ['class declaration', 'class b { field = b }'],
    ['class static block', 'class C { static { read(b); if (true) { var b = 0 } } }'],
    ['method computed name', 'const o = { [b](b) { read(b) } }', 'const o = { [b_1](b) { read(b) } }'],
    ['default parameter and body binding',
      'function inner(value = b) { var b = 0; read(b) }',
      'function inner(value = b_1) { var b = 0; read(b) }'],
    ['default parameter and sibling parameter', 'function inner(value = b, b = 0) { read(b) }'],
  ])('respects %s when rewriting handler reads', (_name, handler, expected = handler) => {
    const source = component("let { b } = props; b += '!'", undefined,
      `<button onClick={() => { { ${handler} } read(b) }}>{b}</button>`)
    expect(normalize(source)).toContain(`onClick={() => { { ${expected} } read(b_1) }}>{b_1}</button>`)
  })

  test('reads the current versions of other targets in the chain', () => {
    const out = normalize(component(`let { a, b: local = 'x' } = props
  a += '!'
  local = a + local
  a = local + a`, 'props: { a: string; b?: string }', '<p>{a}/{local}</p>'))
    expect(out).toContain('const local_1 = a_1 + local')
    expect(out).toContain('const a_2 = local_1 + a_1')
    expect(out).toContain('<p>{a_2}/{local_1}</p>')
  })

  test('a seed can read a version copied from another versioned prop', () => {
    const out = normalize(component(`let { a, b } = props
  a = props.other
  b = a
  const [seed] = createSignal(b)`, 'props: { a: string; b: string; other: string }', '<p>{seed()}</p>'))
    expect(out).toContain('const a_1 = props.other;')
    expect(out).toContain('const b_1 = a_1;')
    expect(out).toContain('createSignal(b_1)')
  })

  for (const [op, left, shouldRead] of [
    ['+=', 'x', true], ['-=', 10, true], ['||=', 'x', false], ['||=', '', true],
    ['&&=', '', false], ['&&=', 'x', true], ['??=', '', false], ['??=', null, true],
  ] as const) {
    test(`${op} with ${JSON.stringify(left)} preserves right-hand evaluation`, () => {
      const source = `function S(props) {
  let { b: local = 'x' } = props
  local ${op} props.right
  return local
}`
      let reads = 0
      const props = { b: left, get right() { reads++; return 2 } }
      const run = (text: string) => new Function('props', text.slice(text.indexOf('{') + 1, text.lastIndexOf('}')))(props)
      const value = run(source)
      expect(reads).toBe(Number(shouldRead))
      reads = 0
      expect(run(normalize(source))).toBe(value)
      expect(reads).toBe(Number(shouldRead))
    })
  }
})

describe('out-of-scope destructured writes and reads', () => {
  const write = "local = local + '!'"
  const cases = [
    ['an early const', `const before = local; ${write}`, '<p>{before}/{local}</p>'],
    ['an early seed', `const [before] = createSignal(local); ${write}`, '<p>{before()}/{local}</p>'],
    ['an early memo', `const before = createMemo(() => local); ${write}`, '<p>{before()}/{local}</p>'],
    ['a closure between writes', `${write}; const before = () => local; ${write}`, '<p>{before()}/{local}</p>'],
    ['a branch', `if (props.b) { ${write} }`, '<p>{local}</p>'],
    ['a loop', `for (const item of [1]) { ${write} }`, '<p>{local}</p>'],
    ['an eager callback', `;[1].forEach(() => { ${write} })`, '<p>{local}</p>'],
    ['an increment', 'local++', '<p>{local}</p>'],
    ['a decrement', 'local--', '<p>{local}</p>'],
    ['a property write', 'local = local; local.n = 2', '<p>{local.n}</p>'],
    ['a method write', 'local = local; local.push(2)', '<p>{local.length}</p>'],
    ['a deferred writer after an eager write', write, "<button onClick={() => { local = 'later' }}>{local}</button>"],
  ] as const
  for (const [name, body, markup] of cases) {
    test(`preserves the write refusal for ${name}`, () => {
      const decl = name === 'a property write' ? 'let { box: local } = props'
        : name === 'a method write' ? 'let { items: local } = props' : declaration
      const source = component(`${decl}\n  ${body}`, 'props: { b?: string; box: { n: number }; items: number[] }', markup)
      expect(foldRenderReassignmentsInSource(source, 'C.tsx')).toBeNull()
      expect(compileJSX(source, 'C.tsx', { adapter: new TestAdapter() }).errors).toContainEqual(
        expect.objectContaining({ code: 'BF101', message: expect.stringContaining('a statement in the component body') }),
      )
    })
  }

  test.each([
    ['member assignment', 'const alias = b; alias.n = 2'],
    ['direct member assignment', 'b.n = 2'],
    ['push', 'const alias = b.items; alias.push(2)'],
    ['sort', 'const alias = b.items; alias.sort()'],
    ['splice', 'const alias = b.items; alias.splice(0, 1)'],
    ['set', 'const alias = b.map; alias.set("key", 2)'],
    ['add', 'const alias = b.set; alias.add(2)'],
    ['delete', 'const alias = b; delete alias.n'],
    ['Object.assign', 'const alias = b; Object.assign(alias, { n: 2 })'],
    ['Reflect.set through a holder', 'const box = { value: b }; Reflect.set(box.value, "n", 2)'],
    ['destructuring and increment', 'const { value: alias } = { value: b }; alias.n++'],
    ['a store into a destination', 'const dest: Box[] = []; dest.push(b)'],
    ['escape to an unknown call', 'const alias = b; update(alias)'],
  ])('preserves the statement-write refusal for %s', (_name, mutation) => {
    const source = component(`let { b } = props
  b = props.other
  ${mutation}`, 'props: { b: Box; other: Box }', '<p>{b.n}/{b.items.length}</p>')
      + '\ntype Box = { n?: number; items: number[]; map: Map<string, number>; set: Set<number> }'
    const { errors } = compileJSX(source, 'C.tsx', { adapter: new TestAdapter() })
    expect(errors).toContainEqual(expect.objectContaining({
      code: 'BF101',
      loc: expect.objectContaining({ start: expect.objectContaining({ line: 5 }) }),
      suggestion: expect.objectContaining({ escape: expect.arrayContaining([{ kind: 'rewrite' }]) }),
    }))
    expect(foldRenderReassignmentsInSource(source, 'C.tsx')).toBeNull()
  })

  test('preserves BF052 for a tuple target', () => {
    const source = component("let [local] = props.items\n  local = local + '!'", 'props: { items: [string] }')
    expect(foldRenderReassignmentsInSource(source, 'C.tsx')).toBeNull()
    expect(compileJSX(source, 'C.tsx', { adapter: new TestAdapter() }).errors).toContainEqual(
      expect.objectContaining({ code: 'BF052' }),
    )
  })
})
