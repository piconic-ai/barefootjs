/**
 * The JS primitive plan's classifier and decision (#3824,
 * `spec/js-primitive-semantics.md` "Decision point"): `collectOperandTyping`
 * and its scoped view, `operandFacts`, and `planPrimitive` over a
 * `NativeSafeTable`.
 */

import { describe, test, expect } from 'bun:test'
import {
  analyzeComponent,
  BindingScope,
  buildMetadata,
  collectOperandTyping,
  EMPTY_OPERAND_TYPING,
  operandFacts,
  parseExpression,
  planPrimitive,
  foldNegatedNumberLiteral,
  mayHoldObject,
  numberLiteralSpelling,
  collectNullableOptionalProps,
  nilTestOperand,
  exprToString,
  refuseUnspelledNilTest,
  strictEqSpelling,
  withProvenStoredTypes,
  type IRMetadata,
  type NativeSafeTable,
  type OperandFacts,
  type ScopedOperandTyping,
  type TypeInfo,
} from '../index'
import type { JsonValue } from '../ssr-seed-plan'

const prim = (primitive: 'string' | 'number' | 'boolean' | 'null' | 'undefined'): TypeInfo => ({ kind: 'primitive', raw: primitive, primitive })
const union = (...unionTypes: TypeInfo[]): TypeInfo => ({ kind: 'union', raw: unionTypes.map(t => t.raw).join(' | '), unionTypes })
const array = (elementType: TypeInfo): TypeInfo => ({ kind: 'array', raw: `${elementType.raw}[]`, elementType })

type Meta = Pick<IRMetadata, 'signals' | 'memos' | 'propsParams' | 'localConstants' | 'propsObjectName' | 'typeDefinitions'>

function meta(partial: Partial<Meta>): Meta {
  return { signals: [], memos: [], propsParams: [], localConstants: [], propsObjectName: null, typeDefinitions: [], ...partial }
}

function param(name: string, type: TypeInfo, optional = false, defaultValue?: string): Meta['propsParams'][number] {
  return { name, type, optional, ...(defaultValue !== undefined ? { defaultValue } : {}) } as Meta['propsParams'][number]
}

function signal(getter: string, type: TypeInfo, initialValue: string): Meta['signals'][number] {
  return { getter, setter: null, type, initialValue, parsed: parseExpression(initialValue) } as unknown as Meta['signals'][number]
}

const COMPONENT = meta({
  propsObjectName: 'props',
  propsParams: [
    param('n', prim('number')),
    param('s', prim('string')),
    param('on', prim('boolean')),
    param('maybe', prim('number'), true),
    param('nothing', union(prim('number'), prim('null'))),
    param('either', union(prim('number'), prim('null')), true),
    param('size', prim('string'), true, "'md'"),
    param('rows', array(prim('number'))),
  ],
  signals: [signal('count', prim('number'), '0'), signal('und', prim('number'), ''), signal('label', { kind: 'unknown', raw: 'unknown' }, "'x'")],
})

const typing = collectOperandTyping(COMPONENT).at(BindingScope.forComponent('props'))

/** `facts.types` as a sorted list, with the nil reading when there is one. */
function show(facts: OperandFacts): string {
  const types = [...facts.types].sort().join('|')
  return facts.nil ? `${types} (${facts.nil})` : types
}

const factsOf = (src: string, at: ScopedOperandTyping = typing) => show(operandFacts(parseExpression(src), at))

describe('settled text read types', () => {
  const scope = BindingScope.EMPTY.enterLoopRow({ param: 'r', arrayParsed: parseExpression('rows()') })

  function typingForRows(rows: JsonValue[]): ScopedOperandTyping {
    return collectOperandTyping({
      ...meta({}),
      ssrSeedPlan: {
        baseScope: [],
        steps: [{ kind: 'static', name: 'rows', origin: 'signal', value: rows, serverRead: true }],
      },
    }).at(scope)
  }

  test('chained computed keys preserve the types of distinct values and missing keys', () => {
    const at = typingForRows([
      { k: 1, a: { '1': { '1': 'text' } } },
      { k: '1', a: { '1': { '1': 42 } } },
      { k: 'missing', a: {} },
    ])

    expect(at.settledReadTypes?.(parseExpression('r.a[r.k][r.k]'))).toEqual(new Set(['string', 'number', 'nil']))
  })

  test('six chained computed keys stay bounded with 24 identical rows', () => {
    const makeRow = () => ({ k: 'x', a: { x: { x: { x: { x: { x: { x: 'text' } } } } } } })
    const read = parseExpression('r.a' + '[r.k]'.repeat(6))
    const expected = new Set(['string'])
    expect(typingForRows([makeRow(), makeRow()]).settledReadTypes?.(read)).toEqual(expected)

    const at = typingForRows(Array.from({ length: 24 }, makeRow))
    const start = performance.now()
    expect(at.settledReadTypes?.(read)).toEqual(expected)
    expect(performance.now() - start).toBeLessThan(1_000)
  })
})

describe('collectOperandTyping', () => {
  test('a required prop is its declared type; an optional one without a default may be undefined', () => {
    expect(factsOf('props.n')).toBe('number')
    expect(factsOf('props.s')).toBe('string')
    expect(factsOf('props.on')).toBe('boolean')
    expect(factsOf('props.maybe')).toBe('nil|number (undefined)')
    expect(factsOf('props.nothing')).toBe('nil|number (null)')
    expect(factsOf('props.either')).toBe('nil|number (either)')
    // With a props object, a default comes from a body destructure and
    // types that local binding, not `props.size`.
    expect(factsOf('props.size')).toBe('nil|string (undefined)')
  })

  test('a signal is its declared type or literal seed, nil when it has none', () => {
    expect(factsOf('count()')).toBe('number')
    expect(factsOf('und()')).toBe('nil|number (undefined)')
    expect(factsOf('label()')).toBe('string')
  })

  test('destructured props are bare names; a props object reads them only as members', () => {
    const destructured = collectOperandTyping(meta({ propsParams: [param('n', prim('number'))] })).at(BindingScope.EMPTY)
    expect(factsOf('n', destructured)).toBe('number')
    expect(factsOf('n')).toBe('unknown')
  })

  test('a loop binding shadows an outer name; a loop index is a non-negative integer', () => {
    const row = BindingScope.forComponent('props').enterLoopRow({ param: 'count', index: 'i' })
    const at = collectOperandTyping(COMPONENT).at(row)
    expect(factsOf('count', at)).toBe('unknown')
    const index = operandFacts(parseExpression('i'), at)
    expect(show(index)).toBe('number')
    expect(index.index).toBe(true)
  })

  test('a row read takes its type from the loop row type', () => {
    const rowType: TypeInfo = {
      kind: 'object',
      raw: '{ id: string; n?: number }',
      properties: [
        { name: 'id', type: prim('string'), optional: false, readonly: false },
        { name: 'n', type: prim('number'), optional: true, readonly: false },
      ],
    }
    const row = BindingScope.forComponent('props').enterLoopRow({ param: 'r', itemType: rowType })
    const at = collectOperandTyping(COMPONENT).at(row)
    expect(factsOf('r.id', at)).toBe('string')
    expect(factsOf('r.n', at)).toBe('nil|number (undefined)')
    expect(factsOf('r', at)).toBe('object')
  })

  test('a binding named `props` reads its own member, not the prop', () => {
    const shadow = BindingScope.forComponent('props').enterCallback(['props'])
    expect(factsOf('props.n', collectOperandTyping(COMPONENT).at(shadow))).toBe('unknown')
  })
})

describe('operandFacts', () => {
  test('literals and structural results', () => {
    expect(factsOf("'a'")).toBe('string')
    expect(factsOf('1')).toBe('number')
    expect(factsOf('true')).toBe('boolean')
    expect(factsOf('null')).toBe('nil (null)')
    expect(factsOf('undefined')).toBe('nil (undefined)')
    expect(factsOf('`a${props.n}`')).toBe('string')
    expect(factsOf('props.n < 1')).toBe('boolean')
    expect(factsOf('!props.n')).toBe('boolean')
    expect(factsOf('-props.s')).toBe('number')
    expect(factsOf('props.n % 2')).toBe('number')
    expect(factsOf('[1, 2]')).toBe('object')
  })

  test('`+` is a string when either side is one, a number when neither can be', () => {
    expect(factsOf("props.n + 'x'")).toBe('string')
    expect(factsOf('props.n + count()')).toBe('number')
    expect(factsOf('props.n + props.maybe')).toBe('number')
    expect(factsOf('props.n + label2()')).toBe('unknown')
  })

  test('`&&` / `||` / `?:` are the union of their values; `??` drops the nil of its left side', () => {
    expect(factsOf('props.on && props.n > 1')).toBe('boolean')
    expect(factsOf("props.on ? 'a' : 1")).toBe('number|string')
    expect(factsOf("props.on ? 'a' : null")).toBe('nil|string (null)')
    expect(factsOf('props.maybe ?? 0')).toBe('number')
    expect(factsOf('props.on || x()')).toBe('unknown')
  })

  test('a method result and an index read are not typed in step 0', () => {
    expect(factsOf('props.rows.includes(1)')).toBe('unknown')
    expect(factsOf('props.rows[0]')).toBe('unknown')
  })
})

const NONE: NativeSafeTable = {}
/**
 * A table that claims `unproven` too, which the type forbids: the plan must
 * still take the helper for an operand Phase 1 does not prove, since it may
 * be `UNDEF` (spec/js-undefined-value.md).
 */
const CLAIMS_UNPROVEN = {
  'to-boolean': ['boolean', 'unproven'],
  'to-number': ['number-pair', 'number', 'unproven'],
  plus: ['number-pair', 'string', 'unproven'],
  'strict-eq': ['number-pair', 'string-pair', 'boolean-pair', 'unproven'],
  relational: ['number-pair', 'unproven'],
  neg: ['number', 'unproven'],
  'number-literal': ['safe-integer', 'unproven'],
  nullish: ['non-nil', 'unproven'],
  get: ['array-index', 'unproven'],
} as unknown as NativeSafeTable
const PROVEN_ONLY: NativeSafeTable = {
  'to-boolean': ['boolean'],
  'to-number': ['number-pair', 'number'],
  plus: ['number-pair', 'string'],
  'strict-eq': ['number-pair', 'string-pair', 'boolean-pair'],
  relational: ['number-pair'],
  neg: ['number'],
  'number-literal': ['safe-integer'],
  nullish: ['non-nil'],
  get: ['array-index'],
}

/** The plan as `mode op proof|helper`. */
function plan(src: string, target: NativeSafeTable, at: ScopedOperandTyping = typing): string {
  const p = planPrimitive(parseExpression(src), at, target)
  if (p === null) return 'none'
  if (p.mode === 'native') return `native ${p.op} ${p.proof}`
  if (p.mode === 'helper') return `helper ${p.op} ${p.helper} ${p.proof}`
  if (p.mode === 'const') return `const ${p.op} ${p.value}`
  return `refuse ${p.op}`
}

describe('planPrimitive', () => {
  test('ToBoolean (a test position) is native only for a proven boolean the target claims', () => {
    expect(plan('!props.on', PROVEN_ONLY)).toBe('native to-boolean boolean')
    expect(plan('!props.s', PROVEN_ONLY)).toBe('helper to-boolean truthy unproven')
    expect(plan('props.on ? 1 : 2', NONE)).toBe('helper to-boolean truthy boolean')
    expect(plan('props.s && 1', PROVEN_ONLY)).toBe('helper to-boolean truthy unproven')
  })

  test('relational and arithmetic are native only for two proven non-nil numbers', () => {
    expect(plan('props.n < count()', PROVEN_ONLY)).toBe('native relational number-pair')
    expect(plan('props.n <= props.maybe', PROVEN_ONLY)).toBe('helper relational le unproven')
    expect(plan("props.s > '9'", PROVEN_ONLY)).toBe('helper relational gt unproven')
    expect(plan('props.n - 1', PROVEN_ONLY)).toBe('native to-number number-pair')
    expect(plan('props.n * props.nothing', PROVEN_ONLY)).toBe('helper to-number mul unproven')
    expect(plan('props.n - props.maybe', NONE)).toBe('helper to-number sub unproven')
  })

  test('`/` and `%` always name their helper', () => {
    expect(plan('props.n / 2', CLAIMS_UNPROVEN)).toBe('helper to-number div number-pair')
    expect(plan('props.n % 2', CLAIMS_UNPROVEN)).toBe('helper to-number mod number-pair')
  })

  test('`+` adds two numbers, concatenates over a proven string, and is `plus` otherwise', () => {
    expect(plan('props.n + 1', PROVEN_ONLY)).toBe('native plus number-pair')
    expect(plan('props.n + 1', NONE)).toBe('helper plus add number-pair')
    expect(plan("props.n + 'x'", PROVEN_ONLY)).toBe('native plus string')
    expect(plan('props.maybe + 1', PROVEN_ONLY)).toBe('helper plus plus unproven')
  })

  test('`===` is native for a same-typed pair the target pins, and constant across proven types', () => {
    expect(plan("props.s === 'a'", PROVEN_ONLY)).toBe('native strict-eq string-pair')
    expect(plan('props.n === count()', PROVEN_ONLY)).toBe('native strict-eq number-pair')
    expect(plan('props.maybe === 1', PROVEN_ONLY)).toBe('helper strict-eq strict_eq unproven')
    expect(plan("props.n === 'a'", CLAIMS_UNPROVEN)).toBe('const strict-eq false')
    expect(plan("props.n !== 'a'", CLAIMS_UNPROVEN)).toBe('const strict-eq true')
  })

  test('unary minus over a non-zero number literal folds into the literal; any other operand takes `neg`', () => {
    expect(plan('-1', PROVEN_ONLY)).toBe('native number-literal safe-integer')
    expect(plan('-1.5', PROVEN_ONLY)).toBe('helper number-literal number unproven')
    // `-0` does not fold: the zero operand is the case `neg` exists for.
    expect(plan('-0', PROVEN_ONLY)).toBe('helper neg neg unproven')
    expect(plan('-props.n', PROVEN_ONLY)).toBe('helper neg neg unproven')
    expect(plan('+props.n', PROVEN_ONLY)).toBe('native to-number number')
  })

  test('a number literal is native only when it is a safe integer', () => {
    expect(plan('42', PROVEN_ONLY)).toBe('native number-literal safe-integer')
    expect(plan('9007199254740991', PROVEN_ONLY)).toBe('native number-literal safe-integer')
    expect(plan('9007199254740992', PROVEN_ONLY)).toBe('helper number-literal number unproven')
    expect(plan('1.5', PROVEN_ONLY)).toBe('helper number-literal number unproven')
    expect(plan('1e21', PROVEN_ONLY)).toBe('helper number-literal number unproven')
    expect(plan('100000000000000000000', PROVEN_ONLY)).toBe('helper number-literal number unproven')
    expect(plan("'42'", PROVEN_ONLY)).toBe('none')
  })

  test('a number literal is spelled from its plan: host literal, `number` over the JS spelling, or `neg(0)`', () => {
    const spell = (src: string) => {
      const node = parseExpression(src)
      const literal = foldNegatedNumberLiteral(node) ?? node
      const value = literal.kind === 'literal' && typeof literal.value === 'number' ? literal.value : -0
      return numberLiteralSpelling(value, planPrimitive(node, typing, PROVEN_ONLY))
    }
    expect(spell('42')).toEqual({ kind: 'native', text: '42' })
    expect(spell('-3')).toEqual({ kind: 'native', text: '-3' })
    expect(spell('1e21')).toEqual({ kind: 'parse', text: '1e+21' })
    expect(spell('1e-7')).toEqual({ kind: 'parse', text: '1e-7' })
    expect(spell('1e20')).toEqual({ kind: 'parse', text: '100000000000000000000' })
    expect(spell('-1.5')).toEqual({ kind: 'parse', text: '-1.5' })
    expect(spell('9007199254740993')).toEqual({ kind: 'parse', text: '9007199254740992' })
    expect(numberLiteralSpelling(-0, null)).toEqual({ kind: 'negative-zero' })
    // A null plan (an emitter reached outside the dispatcher) gets the safe-integer claim.
    expect(numberLiteralSpelling(7, null)).toEqual({ kind: 'native', text: '7' })
    expect(numberLiteralSpelling(0.5, null)).toEqual({ kind: 'parse', text: '0.5' })
  })

  test('`??` is native when its left side is proven never nil', () => {
    expect(plan("props.s ?? 'x'", PROVEN_ONLY)).toBe('native nullish non-nil')
    expect(plan('props.maybe ?? 0', PROVEN_ONLY)).toBe('helper nullish coalesce unproven')
  })

  test('an index read is native only for a proven array read by a loop index', () => {
    const row = BindingScope.forComponent('props').enterLoopRow({ param: 'item', index: 'i' })
    const at = collectOperandTyping(COMPONENT).at(row)
    expect(plan('props.rows[i]', PROVEN_ONLY, at)).toBe('native get array-index')
    expect(plan('props.rows[props.n]', PROVEN_ONLY, at)).toBe('helper get get unproven')
    // A literal key is a computed member, never a proven index.
    expect(plan('props.rows[0]', PROVEN_ONLY, at)).toBe('helper get get unproven')
    expect(plan('props.rows.length', PROVEN_ONLY, at)).toBe('none')
  })

  test('loose equality and other operators are not planned', () => {
    expect(plan('props.n == 1', CLAIMS_UNPROVEN)).toBe('none')
    expect(plan("'a' in props", CLAIMS_UNPROVEN)).toBe('none')
    expect(plan('typeof props.n', CLAIMS_UNPROVEN)).toBe('none')
  })

  test('the empty typing proves only structure', () => {
    const empty = EMPTY_OPERAND_TYPING.at(BindingScope.EMPTY)
    expect(plan('!props.on', PROVEN_ONLY, empty)).toBe('helper to-boolean truthy unproven')
    expect(plan('!(a < b)', PROVEN_ONLY, empty)).toBe('native to-boolean boolean')
  })
})

describe('every target carries undefined (spec/js-undefined-value.md)', () => {
  test('an operand Phase 1 does not prove takes the helper, even under a claim of `unproven`', () => {
    for (const target of [PROVEN_ONLY, CLAIMS_UNPROVEN]) {
      expect(plan('!props.s', target)).toBe('helper to-boolean truthy unproven')
      expect(plan('props.n - props.maybe', target)).toBe('helper to-number sub unproven')
      expect(plan('props.n <= props.maybe', target)).toBe('helper relational le unproven')
      expect(plan('props.maybe ?? 0', target)).toBe('helper nullish coalesce unproven')
      expect(plan('-props.n', target)).toBe('helper neg neg unproven')
      expect(plan('-1e21', target)).toBe('helper number-literal number unproven')
      expect(plan('props.rows[props.n]', target)).toBe('helper get get unproven')
      // A dynamic `+` (neither side a proven number pair or a proven string).
      expect(plan('props.maybe + props.n', target)).toBe('helper plus plus unproven')
    }
  })

  test('a numeric either operand is planned as the helper, not refused', () => {
    expect(plan('props.either * 2', PROVEN_ONLY)).toBe('helper to-number mul unproven')
  })

  test('`=== null` / `=== undefined` are strict and `== null` is nullish', () => {
    const target = PROVEN_ONLY
    expect(plan('props.maybe === null', target)).toBe('helper nil-test is_null unproven')
    expect(plan('props.maybe !== null', target)).toBe('helper nil-test is_null unproven')
    expect(plan('props.maybe === undefined', target)).toBe('helper nil-test is_undefined unproven')
    expect(plan('undefined !== props.maybe', target)).toBe('helper nil-test is_undefined unproven')
    expect(plan('null === props.maybe', target)).toBe('helper nil-test is_null unproven')
    expect(plan('props.maybe == null', target)).toBe('helper nil-test is_nullish unproven')
    expect(plan('props.maybe != undefined', target)).toBe('helper nil-test is_nullish unproven')
    // Both sides nil literals: the right one names the test.
    expect(plan('null === undefined', target)).toBe('helper nil-test is_undefined unproven')
    // A bound `undefined` is a name, not the nil literal.
    const shadowed = collectOperandTyping(COMPONENT).at(BindingScope.forComponent('props').enterCallback(['undefined']))
    expect(plan('props.n === undefined', target, shadowed)).toBe('helper strict-eq strict_eq unproven')
    // Loose equality against anything but a nil literal stays unplanned.
    expect(plan('props.n == 1', target)).toBe('none')
  })

  test('an emitter that receives a nil test without a spelling refuses loudly', () => {
    const p = planPrimitive(parseExpression('props.maybe === null'), typing, PROVEN_ONLY)
    expect(() => refuseUnspelledNilTest(p)).toThrow('`is_null` nil test')
    expect(() => strictEqSpelling('===', parseExpression('props.maybe'), parseExpression('null'), p)).toThrow('no spelling')
    expect(() => refuseUnspelledNilTest(planPrimitive(parseExpression('props.n === 1'), typing, PROVEN_ONLY))).not.toThrow()
    expect(strictEqSpelling('===', parseExpression('props.maybe'), parseExpression('null'), null)).toEqual({ kind: 'nullish' })
  })

  test('the operand of a nil test is the side that is not the nil literal', () => {
    const operand = (src: string) => {
      const e = parseExpression(src)
      if (e.kind !== 'binary') throw new Error(src)
      return exprToString(nilTestOperand(e.left, e.right, typing))
    }
    expect(operand('props.maybe === null')).toBe('props.maybe')
    expect(operand('undefined !== props.maybe')).toBe('props.maybe')
    expect(operand('null === undefined')).toBe('null')
  })

  test('a defaulted prop typed with `null` is presence-uncertain: the default does not apply to `null`', () => {
    const ir = {
      metadata: meta({
        propsParams: [
          param('v', union(prim('string'), prim('null')), true, "'D'"),
          param('w', prim('string'), true, "'D'"),
          param('x', prim('string'), true),
        ],
      }),
    } as unknown as Parameters<typeof collectNullableOptionalProps>[0]
    const withMeta = { ...ir, metadata: { ...ir.metadata, restPropsExpandedKeys: [] } } as typeof ir
    expect([...collectNullableOptionalProps(withMeta)].sort()).toEqual(['v', 'x'])
  })
})

/** The typing of the one component in `src`, at component scope, from the analyzer's metadata. */
function analyzed(src: string): ScopedOperandTyping {
  const metadata = buildMetadata(analyzeComponent(src, 'foo.tsx'))
  return collectOperandTyping(metadata).at(BindingScope.forComponent(metadata.propsObjectName))
}

const NON_NIL_NULLISH: NativeSafeTable = { nullish: ['non-nil'] }

describe('defaults, from analyzed components', () => {
  test('a renamed body-destructure default types the local binding, not the original property', () => {
    const at = analyzed(
      "export function Foo(props: { label?: string }) { const { label: text = 'none' } = props; return <div>{props.label ?? 'fallback'}{text}</div> }",
    )
    expect(factsOf('props.label', at)).toBe('nil|string (undefined)')
    expect(plan("props.label ?? 'fallback'", NON_NIL_NULLISH, at)).toBe('helper nullish coalesce unproven')
    expect(factsOf('text', at)).toBe('string')
    expect(plan("text ?? 'fallback'", NON_NIL_NULLISH, at)).toBe('native nullish non-nil')
  })

  test('an unrenamed body-destructure default types the local binding, not the original property', () => {
    const at = analyzed(
      "export function Foo(props: { label?: string }) { const { label = 'none' } = props; return <div>{props.label ?? 'fallback'}{label}</div> }",
    )
    expect(factsOf('props.label', at)).toBe('nil|string (undefined)')
    expect(plan("props.label ?? 'fallback'", NON_NIL_NULLISH, at)).toBe('helper nullish coalesce unproven')
    expect(factsOf('label', at)).toBe('string')
  })

  test('a body destructure without a default keeps the optional nil', () => {
    const at = analyzed('export function Foo(props: { label?: string }) { const { label } = props; return <div>{label}</div> }')
    expect(factsOf('label', at)).toBe('nil|string (undefined)')
  })

  test('a literal parameter default proves its own type; an `undefined` default does not prove non-nil', () => {
    const at = analyzed(
      "export function Foo({ on = undefined, n = 1, size = 'md', off = false, alias = off }: { on?: boolean; n?: number; size?: string; off?: boolean; alias?: boolean }) { return <div>{on ?? true}{n}{size}{alias}</div> }",
    )
    expect(factsOf('on', at)).toBe('boolean|nil (undefined)')
    expect(plan('on ?? true', NON_NIL_NULLISH, at)).toBe('helper nullish coalesce unproven')
    expect(factsOf('n', at)).toBe('number')
    expect(plan('n ?? 0', NON_NIL_NULLISH, at)).toBe('native nullish non-nil')
    expect(factsOf('size', at)).toBe('string')
    // A default reading an earlier binding takes that binding's facts.
    expect(factsOf('alias', at)).toBe('boolean')
  })

  test('a destructuring default replaces only `undefined`: a declared `null` survives it', () => {
    const param = analyzed("export function Foo({ label = 'none' }: { label?: string | null }) { return <div>{label ?? 'fallback'}</div> }")
    expect(factsOf('label', param)).toBe('nil|string (null)')
    expect(plan("label ?? 'fallback'", NON_NIL_NULLISH, param)).toBe('helper nullish coalesce unproven')
    const renamed = analyzed(
      "export function Foo(props: { label?: string | null }) { const { label: text = 'none' } = props; return <div>{text ?? 'fallback'}</div> }",
    )
    expect(factsOf('text', renamed)).toBe('nil|string (null)')
    expect(plan("text ?? 'fallback'", NON_NIL_NULLISH, renamed)).toBe('helper nullish coalesce unproven')
    const unrenamed = analyzed(
      "export function Foo(props: { label?: string | null }) { const { label = 'none' } = props; return <div>{label ?? 'fallback'}</div> }",
    )
    expect(factsOf('label', unrenamed)).toBe('nil|string (null)')
    // A required nullable prop keeps its `null` too.
    const required = analyzed("export function Foo({ label = 'none' }: { label: string | null }) { return <div>{label}</div> }")
    expect(factsOf('label', required)).toBe('nil|string (null)')
  })

  test('a hand-written `??` const is never nil: `??` replaces `null` too', () => {
    const at = analyzed(
      "export function Foo(props: { label?: string | null }) { const text = props.label ?? 'none'; return <div>{text ?? 'fallback'}</div> }",
    )
    expect(factsOf('text', at)).toBe('string')
    expect(plan("text ?? 'fallback'", NON_NIL_NULLISH, at)).toBe('native nullish non-nil')
  })

  test('`||` and `&&` initializers prove either operand, as the expression read inline does (#3789)', () => {
    const at = analyzed(
      "export function Foo(props: { label?: string | null; n: number; x: any }) { const a = props.label || 'none'; const b = props.n && 'x'; const c = props.x || 'none'; return <div>{a}{b}{c}</div> }",
    )
    expect(factsOf('a', at)).toBe('nil|string (either)')
    expect(factsOf("props.label || 'none'", at)).toBe('nil|string (either)')
    expect(factsOf('b', at)).toBe('number|string')
    expect(factsOf("props.n && 'x'", at)).toBe('number|string')
    expect(factsOf('c', at)).toBe('unknown')
  })

  test('a default that may be nil, or proves nothing, does not prove non-nil', () => {
    const at = analyzed(
      'export function Foo({ a = null, b = make() }: { a?: number | null; b?: number }) { return <div>{a}{b}</div> }\nfunction make(): number { return 1 }',
    )
    expect(factsOf('a', at)).toBe('nil|number (null)')
    expect(factsOf('b', at)).toBe('unknown')
    expect(plan('b ?? 0', NON_NIL_NULLISH, at)).toBe('helper nullish coalesce unproven')
  })
})

describe('array element evidence through a union (#3824 step 8)', () => {
  const row: TypeInfo = { kind: 'interface', raw: 'Row' }
  const withRows = (type: TypeInfo, optional = false) =>
    collectOperandTyping(meta({ propsParams: [param('rows', type, optional)] })).at(BindingScope.EMPTY)
  const isRow = (name: string) => name === 'Row'

  test('an optional or nullable object array keeps its element evidence for the refusal', () => {
    for (const at of [withRows(array(row), true), withRows(union(array(row), prim('null')))]) {
      expect(mayHoldObject(parseExpression('rows[0]'), at, isRow)).toBe(true)
      expect(mayHoldObject(parseExpression('rows.at(0)'), at, isRow)).toBe(true)
    }
  })

  test('the kept element evidence does not prove a nullable array an array', () => {
    const facts = operandFacts(parseExpression('rows'), withRows(array(row), true))
    expect(facts.array).toBeUndefined()
    expect(facts.types.has('nil')).toBe(true)
  })

  test('a primitive element array is still not refused', () => {
    expect(mayHoldObject(parseExpression('rows[0]'), withRows(array(prim('number')), true), isRow)).toBe(false)
  })
})

describe('stored values read through their initializer (#3789)', () => {
  const SRC = `
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
type Cfg = { flag?: boolean }
export function C(props: { no?: boolean | string; label?: string; n: number; on?: boolean; cfg: Cfg; x: any }) {
  const [flag] = createSignal(false)
  const [seeded] = createSignal(props.no ?? 'x')
  const [text] = createSignal(props.label ?? 'x')
  const local = props.no ?? 'x'
  const annotated: string = props.x ?? 'x'
  const shown = createMemo(() => props.no ?? 'x')
  const again = createMemo(() => shown())
  const viaLocal = createMemo(() => local)
  const early = createMemo(() => late)
  const and = createMemo(() => props.on && 'y')
  const or = createMemo(() => props.no || 'y')
  const pick = createMemo(() => flag() ? 'a' : false)
  const big = createMemo(() => props.n > 1)
  const count = createMemo(() => props.n ?? 5)
  const typed = createMemo<boolean | string>(() => props.cfg.flag ?? 'x')
  const deep = createMemo(() => props.cfg.flag ?? 'x')
  const opaque = createMemo(() => props.x ?? 'x')
  const late = props.no ?? 'x'
  return <p>{shown()}</p>
}
`
  const analyzed = buildMetadata(analyzeComponent(SRC, 'c.tsx'))
  const typing = collectOperandTyping(analyzed).at(BindingScope.forComponent(analyzed.propsObjectName))
  const types = (name: string) => [...typing.name(name).types].sort()

  test('a ?? initializer proves the left operand without its nil, or the fallback', () => {
    expect(types('shown')).toEqual(['boolean', 'string'])
    expect(types('seeded')).toEqual(['boolean', 'string'])
    expect(types('local')).toEqual(['boolean', 'string'])
    expect(types('text')).toEqual(['string'])
    expect(types('count')).toEqual(['number'])
  })

  test('a getter read, &&, || and a ternary prove what their operands do', () => {
    expect(types('again')).toEqual(['boolean', 'string'])
    expect(types('and')).toEqual(['boolean', 'nil', 'string'])
    expect(types('or')).toEqual(['boolean', 'nil', 'string'])
    expect(types('pick')).toEqual(['boolean', 'string'])
    expect(types('big')).toEqual(['boolean'])
  })

  test('an initializer reads the names declared before it', () => {
    expect(types('viaLocal')).toEqual(['boolean', 'string'])
    // `late` is declared after the memo that reads it.
    expect(types('early')).toEqual(['unknown'])
    expect(types('late')).toEqual(['boolean', 'string'])
  })

  test('a declared type and an unprovable initializer keep the analyzer type', () => {
    expect(types('annotated')).toEqual(['string'])
    expect(types('typed')).toEqual(['boolean', 'string'])
    // The operand typing proves nothing about a member of an object prop, so
    // no operator over it is planned differently.
    expect(types('deep')).toEqual(['string'])
    expect(types('opaque')).toEqual(['string'])
  })

  test('withProvenStoredTypes replaces a primitive type its facts contradict', () => {
    const proven = withProvenStoredTypes(analyzed)
    const memoType = (name: string) => proven.memos.find(m => m.name === name)?.type.raw
    const signalType = (getter: string) => proven.signals.find(s => s.getter === getter)?.type.raw
    expect(analyzed.memos.find(m => m.name === 'shown')?.type.raw).toBe('string')
    expect(memoType('shown')).toBe('string | boolean')
    expect(signalType('seeded')).toBe('string | boolean')
    expect(signalType('text')).toBe('string')
    expect(memoType('count')).toBe('number')
    // The declared member may be a boolean, which a `string` field would print.
    expect(memoType('deep')).toBe('string | boolean')
    expect(memoType('opaque')).toBe('string')
    expect(proven.memos.find(m => m.name === 'count')).toBe(analyzed.memos.find(m => m.name === 'count'))
  })

  test('withProvenStoredTypes returns the metadata itself when every type holds', () => {
    const plain = buildMetadata(analyzeComponent(`
'use client'
import { createMemo, createSignal } from '@barefootjs/client'
export function C(props: { n?: number }) {
  const [count] = createSignal(props.n ?? 0)
  const double = createMemo(() => count() * 2)
  return <p>{double()}</p>
}`, 'c.tsx'))
    expect(withProvenStoredTypes(plain)).toBe(plain)
  })
})
