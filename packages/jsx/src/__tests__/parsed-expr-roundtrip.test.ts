import { describe, expect, test } from 'bun:test'
import ts from 'typescript'
import {
  PARSED_EXPR_KINDS, exprToString, inlineBinding, isSupported, mapParsedExpr,
  parseExpression, renameFreeIdentifiers, stringifyParsedExpr, unloweredOperator,
  type ParsedExpr,
} from '../expression-parser'

const printers = Object.entries({ exprToString, stringifyParsedExpr })

// An id names one property and excuses only that property, so other regressions stay visible.
// This set may only shrink as the parser and printers become faithful. Delete it when empty.
export const KNOWN_FAILURES: ReadonlySet<string> = new Set([
  'syntax:exprToString:a ** b',
  'tree:exprToString:a ** b',
  'syntax:stringifyParsedExpr:a ** b',
  'tree:stringifyParsedExpr:a ** b',
  'syntax:exprToString:a = b',
  'tree:exprToString:a = b',
  'syntax:stringifyParsedExpr:a = b',
  'tree:stringifyParsedExpr:a = b',
  'syntax:exprToString:a ??= b',
  'tree:exprToString:a ??= b',
  'syntax:stringifyParsedExpr:a ??= b',
  'tree:stringifyParsedExpr:a ??= b',
  'syntax:exprToString:a & b',
  'tree:exprToString:a & b',
  'syntax:stringifyParsedExpr:a & b',
  'tree:stringifyParsedExpr:a & b',
  'syntax:exprToString:a ^ b',
  'tree:exprToString:a ^ b',
  'syntax:stringifyParsedExpr:a ^ b',
  'tree:stringifyParsedExpr:a ^ b',
  'syntax:exprToString:a += b',
  'tree:exprToString:a += b',
  'syntax:stringifyParsedExpr:a += b',
  'tree:stringifyParsedExpr:a += b',
  'syntax:exprToString:a << b',
  'tree:exprToString:a << b',
  'syntax:stringifyParsedExpr:a << b',
  'tree:stringifyParsedExpr:a << b',
  'syntax:exprToString:a >> b',
  'tree:exprToString:a >> b',
  'syntax:stringifyParsedExpr:a >> b',
  'tree:stringifyParsedExpr:a >> b',
  'syntax:exprToString:a >>> b',
  'tree:exprToString:a >>> b',
  'syntax:stringifyParsedExpr:a >>> b',
  'tree:stringifyParsedExpr:a >>> b',
  'syntax:exprToString:a | b',
  'tree:exprToString:a | b',
  'syntax:stringifyParsedExpr:a | b',
  'tree:stringifyParsedExpr:a | b',
  'syntax:exprToString:a in b',
  'tree:exprToString:a in b',
  'syntax:stringifyParsedExpr:a in b',
  'tree:stringifyParsedExpr:a in b',
  'syntax:exprToString:a instanceof b',
  'tree:exprToString:a instanceof b',
  'syntax:stringifyParsedExpr:a instanceof b',
  'tree:stringifyParsedExpr:a instanceof b',
  'syntax:exprToString:a, b',
  'tree:exprToString:a, b',
  'syntax:stringifyParsedExpr:a, b',
  'tree:stringifyParsedExpr:a, b',
  'syntax:exprToString:a += 1',
  'tree:exprToString:a += 1',
  'syntax:stringifyParsedExpr:a += 1',
  'tree:stringifyParsedExpr:a += 1',
  'syntax:exprToString:a | 0',
  'tree:exprToString:a | 0',
  'syntax:stringifyParsedExpr:a | 0',
  'tree:stringifyParsedExpr:a | 0',
  'syntax:exprToString:a << 1',
  'tree:exprToString:a << 1',
  'syntax:stringifyParsedExpr:a << 1',
  'tree:stringifyParsedExpr:a << 1',
  'syntax:exprToString:a >> 1',
  'tree:exprToString:a >> 1',
  'syntax:stringifyParsedExpr:a >> 1',
  'tree:stringifyParsedExpr:a >> 1',
  'syntax:exprToString:a >>> 1',
  'tree:exprToString:a >>> 1',
  'syntax:stringifyParsedExpr:a >>> 1',
  'tree:stringifyParsedExpr:a >>> 1',
  'syntax:exprToString:\'k\' in o',
  'tree:exprToString:\'k\' in o',
  'syntax:stringifyParsedExpr:\'k\' in o',
  'tree:stringifyParsedExpr:\'k\' in o',
  'syntax:exprToString:o instanceof C',
  'tree:exprToString:o instanceof C',
  'syntax:stringifyParsedExpr:o instanceof C',
  'tree:stringifyParsedExpr:o instanceof C',
  'tree:exprToString:++x',
  'tree:stringifyParsedExpr:++x',
  'tree:exprToString:--x',
  'tree:stringifyParsedExpr:--x',
  'tree:exprToString:a?.b',
  'tree:stringifyParsedExpr:a?.b',
  'tree:exprToString:a?.[0]',
  'tree:stringifyParsedExpr:a?.[0]',
  'tree:exprToString:f(a)?.c',
  'tree:stringifyParsedExpr:f(a)?.c',
  'syntax:exprToString:`a\\`b${x}`',
  'tree:exprToString:`a\\`b${x}`',
  'syntax:stringifyParsedExpr:`a\\`b${x}`',
  'tree:stringifyParsedExpr:`a\\`b${x}`',
  'tree:exprToString:`\\${x}${y}`',
  'tree:stringifyParsedExpr:`\\${x}${y}`',
  'tree:exprToString:`a\\\\${x}`',
  'tree:stringifyParsedExpr:`a\\\\${x}`',
  'syntax:exprToString:"a\\"b"',
  'tree:exprToString:"a\\"b"',
  'syntax:exprToString:\'a\\nb\'',
  'tree:exprToString:\'a\\nb\'',
  'tree:exprToString:async x => x',
  'tree:stringifyParsedExpr:async x => x',
  'tree:exprToString:(function* () { return 1 })',
  'tree:stringifyParsedExpr:(function* () { return 1 })',
  'syntax:exprToString:[...a]',
  'tree:exprToString:[...a]',
  'syntax:exprToString:({ a: x, "b-c": y, 2: z, name, ...rest, child: { v: o?.v, t: `x${y}` } })',
  'tree:exprToString:({ a: x, "b-c": y, 2: z, name, ...rest, child: { v: o?.v, t: `x${y}` } })',
  'syntax:exprToString:arr[{ a: 1 }]',
  'tree:exprToString:arr[{ a: 1 }]',
  'syntax:exprToString:typeof x',
  'tree:exprToString:typeof x',
  'syntax:exprToString:new Foo()',
  'tree:exprToString:new Foo()',
  'syntax:exprToString:x++',
  'tree:exprToString:x++',
  'distinct:a?.[i] vs a[i]',
  'distinct:f?.(x) vs f(x)',
  'distinct:(a = 1) => a vs a => a',
  'distinct:(...xs) => xs vs xs => xs',
  'distinct:a & b vs a | b',
  'distinct:++x vs --x',
  'distinct:(function f(x) { return f }) vs x => f',
  'distinct:arr[{ a: 1 }] vs ({ a: 1 })',
  'distinct:a >> b vs a >>> b',
  'rewrite-syntax:exprToString:explicit',
  'rewrite-tree:exprToString:explicit',
  'rewrite-tree:stringifyParsedExpr:explicit',
  'rewrite-syntax:exprToString:shorthand',
  'rewrite-tree:exprToString:shorthand',
  'rewrite-tree:stringifyParsedExpr:shorthand',
  'rewrite-syntax:exprToString:spread',
  'rewrite-tree:exprToString:spread',
  'rewrite-tree:stringifyParsedExpr:spread',
  'rewrite-syntax:exprToString:nested',
  'rewrite-tree:exprToString:nested',
  'rewrite-tree:stringifyParsedExpr:nested',
  'rewrite-syntax:exprToString:array element',
  'rewrite-tree:exprToString:array element',
  'rewrite-tree:stringifyParsedExpr:array element',
  'rewrite-syntax:exprToString:inline',
  'rewrite-tree:exprToString:inline',
  'rewrite-tree:stringifyParsedExpr:inline',
  'rewrite-syntax:exprToString:fold',
  'rewrite-tree:exprToString:fold',
  'rewrite-tree:stringifyParsedExpr:fold',
  'rewrite-syntax:exprToString:destructure',
  'rewrite-tree:exprToString:destructure',
  'rewrite-tree:stringifyParsedExpr:destructure',
  'reason:a ** b',
  'operator:a ** b',
  'refusal:exprToString:a ** b',
  'refusal:stringifyParsedExpr:a ** b',
  'reason:a & b',
  'operator:a & b',
  'refusal:exprToString:a & b',
  'refusal:stringifyParsedExpr:a & b',
  'reason:a | b',
  'operator:a | b',
  'refusal:exprToString:a | b',
  'refusal:stringifyParsedExpr:a | b',
  'reason:a ^ b',
  'operator:a ^ b',
  'refusal:exprToString:a ^ b',
  'refusal:stringifyParsedExpr:a ^ b',
  'reason:a << b',
  'operator:a << b',
  'refusal:exprToString:a << b',
  'refusal:stringifyParsedExpr:a << b',
  'reason:a >> b',
  'operator:a >> b',
  'refusal:exprToString:a >> b',
  'refusal:stringifyParsedExpr:a >> b',
  'reason:a >>> b',
  'operator:a >>> b',
  'refusal:exprToString:a >>> b',
  'refusal:stringifyParsedExpr:a >>> b',
  'reason:a in b',
  'operator:a in b',
  'refusal:exprToString:a in b',
  'refusal:stringifyParsedExpr:a in b',
  'reason:a instanceof b',
  'operator:a instanceof b',
  'refusal:exprToString:a instanceof b',
  'refusal:stringifyParsedExpr:a instanceof b',
  'reason:a = b',
  'operator:a = b',
  'refusal:exprToString:a = b',
  'refusal:stringifyParsedExpr:a = b',
  'reason:a += b',
  'operator:a += b',
  'refusal:exprToString:a += b',
  'refusal:stringifyParsedExpr:a += b',
  'reason:a ??= b',
  'operator:a ??= b',
  'refusal:exprToString:a ??= b',
  'refusal:stringifyParsedExpr:a ??= b',
  'reason:a, b',
  'operator:a, b',
  'refusal:exprToString:a, b',
  'refusal:stringifyParsedExpr:a, b',
  'reason:++x',
  'operator:++x',
  'refusal:exprToString:++x',
  'refusal:stringifyParsedExpr:++x',
  'reason:--x',
  'operator:--x',
  'refusal:exprToString:--x',
  'refusal:stringifyParsedExpr:--x',
  'reason:typeof x',
])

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

// Parse in expression position so object and function expressions retain their grammar.
function prepareSyntax(printed: string) {
  const text = `(${printed}\n)`
  const fileName = 'printed.js'
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  const { diagnostics } = ts.transpileModule(text, { fileName, reportDiagnostics: true })
  const [statement] = file.statements
  const singleExpression = file.statements.length === 1 && statement !== undefined && ts.isExpressionStatement(statement)
    && ts.isParenthesizedExpression(statement.expression)
  return {
    diagnostics: diagnostics?.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')) ?? [],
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
  '&&', '||', '??', '**', '=', '??=', '&', '^', '+=','<<', '>>', '>>>', '|', 'in', 'instanceof']
const corpus = [
  ...binary.map(op => `a ${op} b`), 'a, b', 'a += 1', 'a | 0', 'a << 1', 'a >> 1', 'a >>> 1',
  "'k' in o", 'o instanceof C', '!a', '-a', '+a', '~a', '++x', '--x',
  'a?.b', 'a?.[0]', 'a?.[i]', 'f?.(x)', 'f(a)?.c', 'a[i]', 'a["k"]',
  'flag ? true : null', 'f(a, b)', '1_000', '/a+b/gi',
  '`a\\`b${x}`', '`\\${x}${y}`', '`a\\\\${x}`', '"a\\"b"', "'a\\nb'",
  'x => x', '(x, y) => x + y', 'async x => x', '(function* () { return 1 })',
  '(a = 1) => a', '(...xs) => xs', '({ done }) => done', '(function f(x) { return f })',
  '[...a]', '({ a: x, "b-c": y, 2: z, name, ...rest, child: { v: o?.v, t: `x${y}` } })',
  'arr[{ a: 1 }]', 'a.join(",")', 'a.includes(x)', 'a.slice(1, 3)', 'a.filter(x => x.ok)',
  'a.indexOf(x)', 'a.lastIndexOf(x)', 'a.at(0)', 'a.concat(b)', 'a.reverse()', 'a.toReversed()',
  'a.toLowerCase()', 'a.toUpperCase()', 'a.trim()', 'a.trimStart()', 'a.trimEnd()', 'a.toFixed(2)',
  'a.split(",")', 'a.startsWith(b)', 'a.endsWith(b)', 'a.replace(b, c)', 'a.replaceAll(b, c)',
  'a.repeat(2)', 'a.padStart(4, b)', 'a.padEnd(4, b)',
  'a.flat()', 'a.flat(0)', 'a.flat(-1)', 'a.flat(2)', 'a.flat(Infinity)', 'a.flat(depth)',
  'typeof x', 'new Foo()', 'x++',
]

describe('round-trip', () => {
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
    ['a?.[i]', 'a[i]'], ['f?.(x)', 'f(x)'], ['a?.b', 'a.b'],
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
    ...['**', '&', '|', '^', '<<', '>>', '>>>', 'in', 'instanceof', '=', '+=', '??=']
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
