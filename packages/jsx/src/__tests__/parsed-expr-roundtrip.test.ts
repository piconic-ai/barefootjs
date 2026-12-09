import { describe, expect, test } from 'bun:test'
import ts from 'typescript'
import {
  PARSED_EXPR_KINDS, exprToString, inlineBinding, isSupported, mapParsedExpr,
  parseExpression, renameFreeIdentifiers, stringifyParsedExpr, unloweredOperator,
  type ParsedExpr,
} from '../expression-parser'

const printers = Object.entries({ exprToString, stringifyParsedExpr })

// This set may only shrink as the parser and printers become faithful. Delete it when empty.
export const KNOWN_FAILURES: ReadonlySet<string> = new Set([
  'roundtrip:exprToString:a ** b',
  'roundtrip:stringifyParsedExpr:a ** b',
  'roundtrip:exprToString:a = b',
  'roundtrip:stringifyParsedExpr:a = b',
  'roundtrip:exprToString:a ??= b',
  'roundtrip:stringifyParsedExpr:a ??= b',
  'roundtrip:exprToString:a & b',
  'roundtrip:stringifyParsedExpr:a & b',
  'roundtrip:exprToString:a ^ b',
  'roundtrip:stringifyParsedExpr:a ^ b',
  'roundtrip:exprToString:a += b',
  'roundtrip:stringifyParsedExpr:a += b',
  'roundtrip:exprToString:a << b',
  'roundtrip:stringifyParsedExpr:a << b',
  'roundtrip:exprToString:a >> b',
  'roundtrip:stringifyParsedExpr:a >> b',
  'roundtrip:exprToString:a >>> b',
  'roundtrip:stringifyParsedExpr:a >>> b',
  'roundtrip:exprToString:a | b',
  'roundtrip:stringifyParsedExpr:a | b',
  'roundtrip:exprToString:a in b',
  'roundtrip:stringifyParsedExpr:a in b',
  'roundtrip:exprToString:a instanceof b',
  'roundtrip:stringifyParsedExpr:a instanceof b',
  'roundtrip:exprToString:a, b',
  'roundtrip:stringifyParsedExpr:a, b',
  'roundtrip:exprToString:a += 1',
  'roundtrip:stringifyParsedExpr:a += 1',
  'roundtrip:exprToString:a | 0',
  'roundtrip:stringifyParsedExpr:a | 0',
  'roundtrip:exprToString:a << 1',
  'roundtrip:stringifyParsedExpr:a << 1',
  'roundtrip:exprToString:a >> 1',
  'roundtrip:stringifyParsedExpr:a >> 1',
  'roundtrip:exprToString:a >>> 1',
  'roundtrip:stringifyParsedExpr:a >>> 1',
  'roundtrip:exprToString:\'k\' in o',
  'roundtrip:stringifyParsedExpr:\'k\' in o',
  'roundtrip:exprToString:o instanceof C',
  'roundtrip:stringifyParsedExpr:o instanceof C',
  'roundtrip:exprToString:++x',
  'roundtrip:stringifyParsedExpr:++x',
  'roundtrip:exprToString:--x',
  'roundtrip:stringifyParsedExpr:--x',
  'roundtrip:exprToString:a?.b',
  'roundtrip:stringifyParsedExpr:a?.b',
  'roundtrip:exprToString:a?.[0]',
  'roundtrip:stringifyParsedExpr:a?.[0]',
  'roundtrip:exprToString:f(a)?.c',
  'roundtrip:stringifyParsedExpr:f(a)?.c',
  'roundtrip:exprToString:`a\\`b${x}`',
  'roundtrip:stringifyParsedExpr:`a\\`b${x}`',
  'roundtrip:exprToString:`\\${x}${y}`',
  'roundtrip:stringifyParsedExpr:`\\${x}${y}`',
  'roundtrip:exprToString:`a\\\\${x}`',
  'roundtrip:stringifyParsedExpr:`a\\\\${x}`',
  'roundtrip:exprToString:"a\\"b"',
  'roundtrip:exprToString:\'a\\nb\'',
  'roundtrip:exprToString:async x => x',
  'roundtrip:stringifyParsedExpr:async x => x',
  'roundtrip:exprToString:(function* () { return 1 })',
  'roundtrip:stringifyParsedExpr:(function* () { return 1 })',
  'roundtrip:exprToString:[...a]',
  'roundtrip:exprToString:({ a: x, "b-c": y, 2: z, name, ...rest, child: { v: o?.v, t: `x${y}` } })',
  'roundtrip:exprToString:arr[{ a: 1 }]',
  'roundtrip:exprToString:typeof x',
  'roundtrip:exprToString:new Foo()',
  'roundtrip:exprToString:x++',
  'distinct:a?.[i] vs a[i]',
  'distinct:f?.(x) vs f(x)',
  'distinct:(a = 1) => a vs a => a',
  'distinct:(...xs) => xs vs xs => xs',
  'distinct:a & b vs a | b',
  'distinct:++x vs --x',
  'distinct:(function f(x) { return f }) vs x => f',
  'distinct:arr[{ a: 1 }] vs ({ a: 1 })',
  'distinct:a >> b vs a >>> b',
  'rewrite:exprToString:explicit',
  'rewrite:stringifyParsedExpr:explicit',
  'rewrite:exprToString:shorthand',
  'rewrite:stringifyParsedExpr:shorthand',
  'rewrite:exprToString:spread',
  'rewrite:stringifyParsedExpr:spread',
  'rewrite:exprToString:nested',
  'rewrite:stringifyParsedExpr:nested',
  'rewrite:exprToString:array element',
  'rewrite:stringifyParsedExpr:array element',
  'rewrite:exprToString:inline',
  'rewrite:stringifyParsedExpr:inline',
  'rewrite:exprToString:fold',
  'rewrite:stringifyParsedExpr:fold',
  'rewrite:exprToString:destructure',
  'rewrite:stringifyParsedExpr:destructure',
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
  const id = 'roundtrip:stub:x++'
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
function prepareComparison(printed: string, expected: ParsedExpr) {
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
    actual: structure(parseExpression(printed)),
    expected: structure(expected),
  }
}

function assertComparison(result: ReturnType<typeof prepareComparison>): void {
  expect(result.diagnostics).toEqual([])
  expect(result.singleExpression).toBe(true)
  expect(result.actual).toEqual(result.expected)
}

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
      check(`roundtrip:${name}:${source}`, () => prepareComparison(print(tree), tree), assertComparison)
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
      check(`rewrite:${name}:${label}`, () => prepareComparison(print(tree), parseExpression(expected)), assertComparison)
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
