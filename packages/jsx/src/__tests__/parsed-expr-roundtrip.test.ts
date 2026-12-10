import { describe, expect, test } from 'bun:test'
import ts from 'typescript'
import {
  PARSED_EXPR_KINDS, exprToString, inlineBinding, isSupported, mapParsedExpr, materializeGetterCalls,
  parseExpression, renameFreeIdentifiers, stringifyParsedExpr, unloweredOperator,
  type ParsedExpr,
} from '../expression-parser'

const printers = Object.entries({ exprToString, stringifyParsedExpr })

// An id names one property and excuses only that property, so other regressions stay visible.
// This set may only shrink as the parser and printers become faithful. Delete it when empty.
export const KNOWN_FAILURES: ReadonlySet<string> = new Set()

const registered = new Set<string>()
function runCheck<T>(id: string, known: ReadonlySet<string>, prepare: () => T, assert: (value: T) => void): void {
  const value = prepare()
  if (!known.has(id)) return assert(value)
  try {
    assert(value)
  } catch {
    return
  }
  throw new Error(`${id} now passes: remove it from KNOWN_FAILURES`)
}

test('a known failure propagates a printer crash', () => {
  const id = 'tree:stub:x++'
  const print = (_tree: ParsedExpr): string => { throw new Error('printer crashed') }
  expect(() => runCheck(id, new Set([id]), () => print(parseExpression('x++')), () => {}))
    .toThrow('printer crashed')
})

function check<T>(id: string, prepare: () => T, assert: (value: T) => void): void {
  registered.add(id)
  test(id, () => runCheck(id, KNOWN_FAILURES, prepare, assert))
}

// Object source is a cache. Compare its properties, but keep raw text wherever it carries meaning.
function structure(tree: ParsedExpr): unknown {
  return JSON.parse(JSON.stringify(tree, function (key, value) {
    if (key === 'raw' && this.kind === 'object-literal') return undefined
    return value
  }))
}

// The TypeScript parser accepts text a JavaScript engine rejects (`({ x }) = props` is only a checker error
// there), so the engine's own parser has the last word. Compiling does not run the code.
function engineSyntaxError(text: string): string | null {
  try {
    new Function(`return ${text}`)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

// Parse in expression position so object and function expressions retain their grammar.
function prepareSyntax(printed: string) {
  const text = `(${printed}\n)`
  const fileName = 'printed.js'
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const { diagnostics } = ts.transpileModule(text, { fileName, reportDiagnostics: true })
  const engineError = engineSyntaxError(text)
  const [statement] = file.statements
  const singleExpression = file.statements.length === 1 && statement !== undefined && ts.isExpressionStatement(statement)
    && ts.isParenthesizedExpression(statement.expression)
  return {
    diagnostics: [
      ...(diagnostics?.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')) ?? []),
      ...(engineError === null ? [] : [engineError]),
    ],
    singleExpression,
  }
}

function assertSyntax(result: ReturnType<typeof prepareSyntax>): void {
  expect(result.diagnostics).toEqual([])
  expect(result.singleExpression).toBe(true)
}

function checkPrinted(prefix: '' | 'rewrite-', label: string, print: () => string, expected: ParsedExpr, register = check): void {
  register(`${prefix}syntax:${label}`, () => prepareSyntax(print()), assertSyntax)
  register(`${prefix}tree:${label}`, () => ({
    actual: structure(parseExpression(print())),
    expected: structure(expected),
  }), result => {
    expect(result.actual).toEqual(result.expected)
  })
}

test('a known tree mismatch exposes invalid printed syntax', () => {
  const label = 'exprToString:a?.b'
  const print = () => 'a.b unknown'
  const known = new Set([`tree:${label}`])
  const failures: string[] = []
  checkPrinted('', label, print, parseExpression('a?.b'), (id, prepare, assert) => {
    try {
      runCheck(id, known, prepare, assert)
    } catch {
      failures.push(id)
    }
  })
  expect(failures).toEqual([`syntax:${label}`])
})

const binary = ['+', '-', '*', '/', '%', '===', '!==', '==', '!=', '<', '<=', '>', '>=',
  '&&', '||', '??', '**', '=', '??=', '&', '^', '+=', '<<', '>>', '>>>', '|', 'in', 'instanceof',
  '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=']
const guardedContinuations = [
  'word?.trim().length ?? 0', 'a?.b(1).c', 'word?.trim?.().length',
  'a?.b(1)[i]', 'a?.b(1)(2)', 'a?.b(1)?.c',
]

const corpus = [
  '(-a) ** b', 'a ** -b', 'a ** b ** c', '(a ** b) ** c', 'a = b = c', '(a = b) + c',
  'a | b & c', '(a | b) & c', 'a + b | c', 'a << b + c', '(a, b) + c', 'f((a, b))',
  'x ? (a, b) : c', "'k' in o && o instanceof C", 'a **= 2', 'a ||= b',
  ...binary.map(op => `a ${op} b`), 'a, b', 'a += 1', 'a | 0', 'a << 1', 'a >> 1', 'a >>> 1',
  "'k' in o", 'o instanceof C', '!a', '-a', '+a', '~a', '++x', '--x',
  'a?.b', 'a?.[0]', 'a?.[i]', 'f?.(x)', 'f(a)?.c', 'a[i]', 'a["k"]',
  'a?.b.c', 'a?.b?.c', 'a?.[i]?.[j]', 'a?.b?.(x)', 'a.b?.(x)', 'f?.(x)?.y',
  ...guardedContinuations,
  '(a ?? b)?.c', '(a + b)?.[i]', 'a?.b(x)', 'a?.["k"]', 'x => x?.y', '({ v: a?.b })',
  'flag ? true : null', 'f(a, b)', '1_000', '/a+b/gi',
  '`a\\`b${x}`', '`\\${x}${y}`', '`a\\\\${x}`', '"a\\"b"', "'a\\nb'",
  '`a\nb${x}`', '`a\tb${x}`', '`${x}$`', '`$a${x}`',
  '`${x}\\${tail}`', '`\\\\${x}`', '`a\\rb${x}`', '`\\u00007${x}`',
  '`${a}${b}`', '`${`inner ${x}`}`', '({ value: `\\${text}${x}` })', 'x => `\\${text}${x}`',
  'x => x', '(x, y) => x + y', 'async x => x', '(function* () { return 1 })',
  '(a = 1) => a', '(...xs) => xs', '({ done }) => done', '(function f(x) { return f })',
  'async (a, b) => a + b', 'async () => ({ a: 1 })', '(a, b = a + 1) => b',
  '(a, ...rest) => rest.length', '(a = f(1)) => a', 'x => (y = x) => y',
  'items.map((x, i = 0) => x + i)', '(async x => x)(1)', '(function* (a) { return a })',
  '(function f(x) { return x })', '(a = k) => a', '(a, b = a + 1, ...rest) => b',
  '(function* () { return { a: 1 } })', '(async x => x).name', '(function* (x) { return x })(1)',
  '({ done }) => ({ d: done })', '({ done }) => ({ done })', '({ a, b }) => ({ ...a, c: b })',
  '({ a }) => ({ x: { y: a } })', '({ a }) => [{ k: a }]', '({ a = 1 }) => ({ v: a })',
  '({ a: 1 })', '({})', '({ a })', '({ a, b: 2 })', "({ 'a-b': 1 })", "({ 1: 'x' })",
  '({ ...s })', '({ ...(a, b) })', '({ ...s, a: 1 })', '({ a: 1, ...s })', '({ a: { b: 1 } })', '({ a: [{ b: 1 }] })',
  'f({ a: 1 })', '[{ a: 1 }, { b: 2 }]', 'x => ({ a: x })', 'x => ({ a: x ? 1 : 2 })',
  '({ a: (1, 2) })', '({ a: y => y })', '({ a: b ?? c })', '({ a: `t${x}` })', '({ a: -1 })',
  '({ a: a?.b })', "({ 'a': 1 })",
  '[...a]', '({ a: x, "b-c": y, 2: z, name, ...rest, child: { v: o?.v, t: `x${y}` } })',
  'arr[{ a: 1 }]', 'a.join(",")', 'a.includes(x)', 'a.slice(1, 3)', 'a.filter(x => x.ok)',
  'a.indexOf(x)', 'a.lastIndexOf(x)', 'a.at(0)', 'a.concat(b)', 'a.reverse()', 'a.toReversed()',
  'a.toLowerCase()', 'a.toUpperCase()', 'a.trim()', 'a.trimStart()', 'a.trimEnd()', 'a.toFixed(2)',
  'a.split(",")', 'a.startsWith(b)', 'a.endsWith(b)', 'a.replace(b, c)', 'a.replaceAll(b, c)',
  'a.repeat(2)', 'a.padStart(4, b)', 'a.padEnd(4, b)',
  'a.flat()', 'a.flat(0)', 'a.flat(-1)', 'a.flat(2)', 'a.flat(Infinity)', 'a.flat(depth)',
  'typeof x', 'new Foo()', 'x++',
  '({ x } = props)', '([{ x }] = props)', '[a, b] = pair', 'f(({ x } = props))', 'x => ({ x } = props)',
  '({ n: 2, getN: function () { return this.n } }).getN()', '[1].map(function (x) { return this.n + x })',
  '(function () { return arguments.length })', '(function () { return () => this.n })',
  '(function () { return function () { return this.n } })', '(function () { return new.target })',
  '({ mapRow: ({ id }) => ({ id }) })', '({ __proto__: p })', '({ __proto__ })', "({ '__proto__': p })",
]

describe('round-trip', () => {
  test('printing cooked template text preserves its value and interpolation boundary', () => {
    const controls = Array.from({ length: 32 }, (_, code) => String.fromCharCode(code))
    for (const value of ['`', '\\', '${', '$', '$a', '\0' + '7', '\r\n', ...controls]) {
      const tree: ParsedExpr = { kind: 'template-literal', parts: [
        { type: 'string', value },
        { type: 'expression', expr: { kind: 'identifier', name: 'x' } },
      ] }
      const printed = stringifyParsedExpr(tree)
      expect(printed).not.toMatch(/[\x00-\x08\x0b-\x1f]/)
      expect(parseExpression(printed)).toEqual(tree)
    }
  })

  test('the corpus exercises every ParsedExpr kind', () => {
    const seen = new Set<ParsedExpr['kind']>()
    for (const source of corpus) {
      mapParsedExpr(parseExpression(source), node => {
        seen.add(node.kind)
        return null
      })
    }
    expect(PARSED_EXPR_KINDS.filter(kind => !seen.has(kind))).toEqual([])
  })

  test('both exported names print identical text for every corpus source', () => {
    for (const source of corpus) {
      const tree = parseExpression(source)
      expect(exprToString(tree), source).toBe(stringifyParsedExpr(tree))
    }
  })

  test('an assignment target or brand check the tree cannot hold stays unsupported, with its source', () => {
    for (const source of ['({ x } = props)', '([{ x }] = props)', '[a, b] = pair', '#x in o']) {
      const tree = parseExpression(source)
      expect(tree.kind, source).toBe('unsupported')
      expect(isSupported(tree).supported, source).toBe(false)
    }
    // A plain target keeps its operands, so a rewrite still reaches them.
    expect(parseExpression('a.b = c').kind).toBe('binary')
  })

  test('every known failure has a check', () => {
    expect([...KNOWN_FAILURES].filter(id => !registered.has(id))).toEqual([])
  })

  for (const source of corpus) {
    const tree = parseExpression(source)
    for (const [name, print] of printers) {
      checkPrinted('', `${name}:${source}`, () => print(tree), tree)
    }
  }
})

describe('distinctness', () => {
  for (const [left, right] of [
    ['a?.b.c', 'a.b.c'], ['a?.[i]', 'a[i]'], ['f?.(x)', 'f(x)'], ['a?.b', 'a.b'],
    ['(a = 1) => a', 'a => a'], ['(...xs) => xs', 'xs => xs'],
    ['async x => x', 'x => x'], ['a ** b', 'a * b'], ['a & b', 'a | b'],
    ['++x', '--x'], ['(function f(x) { return f })', 'x => f'],
    ['arr[{ a: 1 }]', '({ a: 1 })'], ['a >> b', 'a >>> b'],
    ['a.flat(0)', 'a.flat(Infinity)'], ['a?.[0]', 'a[0]'],
  ]) {
    check(`distinct:${left} vs ${right}`, () => {
      return { lhs: structure(parseExpression(left)), rhs: structure(parseExpression(right)) }
    }, ({ lhs, rhs }) => expect(lhs).not.toEqual(rhs))
  }
})

describe('rewrite', () => {
  function rewritten(label: string, tree: ParsedExpr, expected: string): void {
    for (const [name, print] of printers) {
      checkPrinted('rewrite-', `${name}:${label}`, () => print(tree), parseExpression(expected))
    }
  }

  for (const [label, before, after] of [
    ['explicit', '{ a: name }', '{ a: alias }'],
    ['shorthand', '{ a: name, name }', '{ a: alias, name: alias }'],
    ['spread', '{ ...name }', '{ ...alias }'],
    ['nested', '{ child: { a: name } }', '{ child: { a: alias } }'],
    ['array element', '[{ a: name }]', '[{ a: alias }]'],
  ]) {
    const tree = parseExpression(`x => (${before})`)
    rewritten(label, renameFreeIdentifiers(tree, new Map([['name', 'alias']])), `x => (${after})`)
  }

  rewritten('inline', inlineBinding(parseExpression('x => ({ a: t })'), 't', parseExpression('props.v')),
    'x => ({ a: props.v })')
  rewritten('fold', parseExpression('() => { const t = 1; return { a: t } }'), '() => ({ a: 1 })')
  rewritten('destructure', parseExpression('({ done }) => ({ d: done })'), '_t => ({ d: _t.done })')
})

describe('loud refusal', () => {
  const cases = [
    ...['**', '&', '|', '^', '<<', '>>', '>>>', 'in', 'instanceof', '=', '+=', '??=',
      '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=']
      .map(op => [op, `a ${op} b`]),
    [',', 'a, b'], ['~', '~a'], ['++', '++x'], ['--', '--x'], ['typeof', 'typeof x'],
  ]
  for (const [op, source] of cases) {
    const tree = parseExpression(source)
    test(`refuse:${source}`, () => expect(isSupported(tree).supported).toBe(false))
    check(`reason:${source}`, () => isSupported(tree).reason, reason => expect(reason).toContain(op))
    check(`operator:${source}`, () => unloweredOperator(tree), operator => expect(operator).toBe(op))
    for (const [name, print] of printers) {
      check(`refusal:${name}:${source}`, () => print(tree), printed => expect(printed).not.toContain('unknown'))
    }
  }
})

test('object shorthand follows the current key and value', () => {
  for (const [, print] of printers) {
    for (const [key, name, shorthand, expected] of [
      ['name', 'alias', true, '({ name: alias })'],
      ['a', 'a', false, '({ a })'],
      ['a-b', 'a', false, '({ "a-b": a })'],
    ] as const) {
      expect(print({ kind: 'object-literal', raw: '({ stale })', properties: [
        { kind: 'prop', key, shorthand, value: { kind: 'identifier', name } },
      ] })).toBe(expected)
    }
  }
})

test('an object-literal index preserves the whole unsupported access', () => {
  const source = 'arr[{ a: 1 }]'
  const tree = parseExpression(source)
  expect(tree).toMatchObject({ kind: 'unsupported', raw: source, reason: expect.stringContaining('object-literal index') })
  for (const [, print] of printers) expect(print(tree)).toBe(source)
})

test('the receiver guard preserves a separate optional call', () => {
  expect(parseExpression('a?.b?.(x)')).toMatchObject({
    kind: 'conditional',
    alternate: { kind: 'call', optional: true, callee: { kind: 'member', optional: false } },
  })
  expect(stringifyParsedExpr(parseExpression('a.method?.(1)'))).toBe('a.method?.(1)')
})

test('optional calls recognize built-ins and preserve a generic optional callee', () => {
  const plain = parseExpression("items.slice(1).join(',')")
  expect(plain).toMatchObject({ kind: 'array-method', object: { kind: 'array-method', method: 'slice' } })
  expect(parseExpression("items.slice?.(1).join(',')")).toEqual(plain)
  expect(stringifyParsedExpr(parseExpression('a.slice?.(1)'))).toBe('a.slice(1)')
  expect(parseExpression('f?.(x)')).toMatchObject({ kind: 'call', optional: true })
})

test('the guard encloses the continuation and groups under nullish coalescing', () => {
  expect(exprToString(parseExpression('word?.trim().length ?? 0')))
    .toBe('(word === null || word === undefined ? undefined : word.trim().length) ?? 0')
  expect(exprToString(parseExpression('a?.b(1).c')))
    .toBe('a === null || a === undefined ? undefined : a.b(1).c')
  expect(exprToString(parseExpression('a?.b(1)?.c')))
    .toBe('a === null || a === undefined ? undefined : a.b(1)?.c')
})

for (const source of guardedContinuations) {
  test(`printed evaluation matches JavaScript for ${source}`, () => {
    const evaluate = (text: string) => new Function('word', 'a', 'i', `return (${text})`)
    const printed = evaluate(exprToString(parseExpression(source)))
    const original = evaluate(source)
    const present = { b: (x: number) => Object.assign((y: number) => x + y, { c: x }) }
    for (const [word, a] of [[undefined, undefined], [' abc ', present]]) {
      expect(printed(word, a, 'c')).toBe(original(word, a, 'c'))
    }
  })
}

test('a plain access cannot resume a parenthesized optional chain', () => {
  for (const source of ['(a?.b).c', '(a?.b)[i]', '((a?.b))()', '(a?.b(1)).c']) {
    expect(parseExpression(source)).toMatchObject({
      kind: 'unsupported', raw: source, reason: expect.stringContaining('Parenthesized optional chain'),
    })
  }
  expect(parseExpression('(a?.b)?.c').kind).toBe('member')
  for (const source of ['(c ? a : b).x', '(c ? a : b)?.x']) {
    expect(parseExpression(source)).toMatchObject({ kind: 'member', object: { kind: 'conditional' } })
  }
})

test('rewriters preserve the optional index and call hops', () => {
  const tree = parseExpression('a?.[f?.(x)]')
  const folded = parseExpression('() => { const x = 1; return a?.[f?.(x)] }')
  for (const result of [
    renameFreeIdentifiers(tree, new Map([['x', 'y']])),
    inlineBinding(tree, 'x', parseExpression('y')),
    mapParsedExpr(tree, () => null),
    materializeGetterCalls(tree, new Set(['y'])),
    folded.kind === 'arrow' && folded.body,
  ]) {
    expect(result).toMatchObject({ kind: 'index-access', optional: true, index: { kind: 'call', optional: true } })
  }
})

test('arrow bindings survive parsing', () => {
  expect(parseExpression('(a = 1) => a')).not.toEqual(parseExpression('a => a'))
  expect(parseExpression('(function f(x) { return f })').kind).toBe('unsupported')
  for (const source of [
    '(function f(x) { return x })', '(function f(f) { return f })',
    '(function f() { const f = 1; return f })', '(function f() { return (f = 1) => f })',
    '(function f(x) { return x.f })',
  ]) expect(parseExpression(source).kind).toBe('arrow')
  expect(parseExpression('(function f(x = f) { return x })').kind).toBe('unsupported')
})

describe('arrow parameter rewrites', () => {
  const free = '(a = k, ...xs) => a'
  const bound = '(k, a = k, ...xs) => k'
  const alias = parseExpression('alias')
  for (const [name, rewrite] of Object.entries({
    rename: (tree: ParsedExpr) => renameFreeIdentifiers(tree, new Map([['k', 'alias']])),
    inline: (tree: ParsedExpr) => inlineBinding(tree, 'k', alias),
    map: (tree: ParsedExpr) => mapParsedExpr(tree, (e, scope) =>
      e.kind === 'identifier' && e.name === 'k' && !scope.has('k') ? alias : null),
  })) {
    test(name, () => {
      expect(rewrite(parseExpression(free))).toEqual(parseExpression('(a = alias, ...xs) => a'))
      expect(rewrite(parseExpression(bound))).toEqual(parseExpression(bound))
    })
  }
  test('fold', () => {
    for (const [source, expected] of [[free, '(a = 7, ...xs) => a'], [bound, bound]]) {
      expect(parseExpression(`() => { const k = 7; return ${source} }`)).toEqual(parseExpression(`() => ${expected}`))
    }
  })
  test('materialize', () => {
    for (const [source, expected] of [
      ['(a = k(), ...xs) => a', free],
      ['(k, a = k(), ...xs) => k()', '(k, a = k(), ...xs) => k()'],
    ]) {
      expect(materializeGetterCalls(parseExpression(source), new Set(['k']))).toEqual(parseExpression(expected))
    }
  })
})

describe('functions that read their own receiver', () => {
  const run = (printed: string, ...args: unknown[]) => new Function('o', `return ${printed}`)(...args)
  for (const source of [
    '({ n: 2, getN: function () { return this.n } }).getN()',
    '(function () { return () => this.n })',
    '(function () { return arguments.length })',
    '(function () { return new.target })',
    '(function () { return { [this.n]() { return 1 } } })',
    '(function () { return class extends this.Base {} })',
    '(function () { return class { [this.n]() {} } })',
  ]) {
    test(`refuse:${source}`, () => {
      const tree = parseExpression(source)
      expect(isSupported(tree).supported).toBe(false)
      expect(stringifyParsedExpr(tree)).toBe(source.startsWith('(') ? source : `(${source})`)
    })
  }
  test('the printed text still evaluates as the source does', () => {
    const source = '({ n: 2, getN: function () { return this.n } }).getN()'
    expect(run(stringifyParsedExpr(parseExpression(source)))).toBe(2)
  })
  test('a nested function that owns its receiver does not taint the outer function', () => {
    for (const source of [
      '(function (x) { return function () { return this } })',
      '(function () { return class { m() { return this } } })',
      '(function () { return { m() { return this.n } } })',
    ]) expect(parseExpression(source).kind).toBe('arrow')
  })
})

describe('__proto__ keeps the spelling that defines it', () => {
  const proto = { marker: true }
  const evaluate = (tree: ParsedExpr) => new Function('p', '__proto__', `return ${stringifyParsedExpr(tree)}`)(proto, { a: 1 })
  test('an explicit initializer sets the prototype, quoted or not', () => {
    expect(Object.getPrototypeOf(evaluate(parseExpression('({ __proto__: p })')))).toBe(proto)
    expect(Object.getPrototypeOf(evaluate(parseExpression('({ "__proto__": p })')))).toBe(proto)
  })
  test('a shorthand defines an own property, and still does after its value is rewritten', () => {
    const shorthand = parseExpression('({ __proto__ })')
    for (const tree of [shorthand, renameFreeIdentifiers(shorthand, new Map([['__proto__', 'p']]))]) {
      const value = evaluate(tree) as Record<string, unknown>
      expect(Object.getPrototypeOf(value)).toBe(Object.prototype)
      expect(Object.keys(value)).toEqual(['__proto__'])
    }
  })
})

describe('rest bindings read inside an object literal', () => {
  for (const source of [
    '({ id, ...rest }) => ({ label: rest.id })',
    '({ id, ...rest }) => ({ ...rest })',
    '({ id, ...rest }) => ({ v: rest.read() })',
    '({ id, ...rest }) => ({ a: { b: rest[id] } })',
    '({ id, ...rest }) => rest[id]',
  ]) {
    test(`refuse:${source}`, () => {
      const tree = parseExpression(source)
      expect(tree.kind).toBe('unsupported')
      expect(stringifyParsedExpr(tree)).toBe(source)
    })
  }
  test('a permitted read of the rest binding is still rewritten', () => {
    expect(stringifyParsedExpr(parseExpression('({ id, ...rest }) => ({ v: rest.name })'))).toBe('_t => ({ v: _t.name })')
  })
})
