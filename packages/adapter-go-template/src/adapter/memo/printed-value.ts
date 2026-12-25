/**
 * What a value inside an evaluated object memo can be, for the positions that
 * print it. No Go type tells there: the object is a `map[string]interface{}`.
 * The memo's own expressions do. {@link knownValues} follows a read into them,
 * down to a literal, a declared prop type or an operator's result.
 */

import { asCallbackMethodCall, bareGetterCallName, staticIndexKey } from '@barefootjs/jsx'
import type { ParsedExpr, TypeInfo } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { propsObjectKeyRead } from '../lib/compile-state.ts'

type ArrayLiteral = Extract<ParsedExpr, { kind: 'array-literal' }>
type ObjectLiteral = Extract<ParsedExpr, { kind: 'object-literal' }>

type KnownValue =
  | { kind: 'scalar' }
  | { kind: 'type'; type: TypeInfo }
  | { kind: 'items'; items: KnownValues }
  | { kind: 'literal'; literal: ArrayLiteral | ObjectLiteral; names: ValueNames }

/** Every value an expression can hold (none for `undefined`), or null when one can't be told. */
export type KnownValues = readonly KnownValue[] | null

/** The values of a callback parameter or a loop row name; undefined for any other name. */
export type ValueNames = (name: string) => KnownValues | undefined

const SCALAR: KnownValues = [{ kind: 'scalar' }]

const SCALAR_METHODS: ReadonlySet<string> = new Set([
  'join', 'includes', 'indexOf', 'lastIndexOf', 'some', 'every', 'findIndex', 'findLastIndex',
  'toUpperCase', 'toLowerCase', 'trim', 'trimStart', 'trimEnd', 'padStart', 'padEnd', 'repeat',
  'replace', 'replaceAll', 'toFixed', 'toString', 'charAt', 'startsWith', 'endsWith',
])
const RECEIVER_METHODS: ReadonlySet<string> = new Set(['slice', 'filter', 'sort', 'toSorted', 'reverse', 'toReversed'])
const ELEMENT_METHODS: ReadonlySet<string> = new Set(['at', 'find', 'findLast'])

/** Whether every value prints as an attribute or inside a string does: a string, a number or a boolean. */
export function areScalars(values: KnownValues): boolean {
  return values !== null && values.every(value => value.kind === 'scalar' || (value.kind === 'type' && value.type.kind === 'primitive'))
}

/** Whether every value prints as a text child does: a scalar, or an array, whose items print one after another. */
export function areTextChildren(values: KnownValues): boolean {
  return values !== null && values.every(value => areScalars([value]) || isArray(value))
}

function isArray(value: KnownValue): boolean {
  return value.kind === 'items' || (value.kind === 'literal' && value.literal.kind === 'array-literal') ||
    (value.kind === 'type' && value.type.kind === 'array')
}

export function knownValues(ctx: GoEmitContext, expr: ParsedExpr, names: ValueNames, seen: ReadonlySet<string> = new Set()): KnownValues {
  const follow = (inner: ParsedExpr) => knownValues(ctx, inner, names, seen)
  switch (expr.kind) {
    case 'literal':
      return expr.value === null ? [] : SCALAR
    case 'template-literal':
    case 'binary':
    case 'unary':
      return SCALAR
    case 'array-literal':
    case 'object-literal':
      return [{ kind: 'literal', literal: expr, names }]
    case 'conditional':
      return union([follow(expr.consequent), follow(expr.alternate)])
    case 'logical':
      return union([follow(expr.left), follow(expr.right)])
    case 'array-method':
      return methodValues(ctx, expr.method, follow(expr.object), seen)
    case 'identifier':
      return expr.name === 'undefined' ? [] : names(expr.name) ?? propValues(ctx, expr)
    case 'member':
      return propsObjectKeyRead(ctx.state.propsObjectName, expr) === null
        ? memberValues(ctx, follow(expr.object), expr.property, seen)
        : propValues(ctx, expr)
    case 'index-access':
      return memberValues(ctx, follow(expr.object), staticIndexKey(expr.index), seen)
    case 'call':
      return callValues(ctx, expr, names, seen)
    default:
      return null
  }
}

/** The values at `path` below `values`: a row's member, or the row itself for the path `['0']`. */
export function valuesAt(ctx: GoEmitContext, values: KnownValues, path: readonly string[]): KnownValues {
  return path.reduce<KnownValues>((object, key) => memberValues(ctx, object, key, new Set()), values)
}

function union(parts: readonly KnownValues[]): KnownValues {
  const known = parts.flatMap(part => part ?? [])
  return parts.includes(null) ? null : known
}

function callValues(ctx: GoEmitContext, expr: Extract<ParsedExpr, { kind: 'call' }>, names: ValueNames, seen: ReadonlySet<string>): KnownValues {
  const getter = bareGetterCallName(expr)
  if (getter !== null) return getterValues(ctx, getter, seen)
  const callback = asCallbackMethodCall(expr)
  if (callback) {
    const receiver = knownValues(ctx, callback.object, names, seen)
    const row = memberValues(ctx, receiver, '0', seen)
    if (callback.method === 'reduce' || callback.method === 'reduceRight') {
      const [acc, item] = callback.arrow.params
      const init = callback.args[0] ? knownValues(ctx, callback.args[0], names, seen) : row
      const inFold: ValueNames = name => name === acc ? init : name === item ? row : names(name)
      return union([init, knownValues(ctx, callback.arrow.body, inFold, seen)])
    }
    if (callback.method !== 'map') return methodValues(ctx, callback.method, receiver, seen)
    const [item, index] = callback.arrow.params
    const inRow: ValueNames = name => name === item ? row : name === index ? SCALAR : names(name)
    return [{ kind: 'items', items: knownValues(ctx, callback.arrow.body, inRow, seen) }]
  }
  return expr.callee.kind === 'member' && !expr.callee.computed
    ? methodValues(ctx, expr.callee.property, knownValues(ctx, expr.callee.object, names, seen), seen)
    : null
}

/** A signal's seed or a memo's body: the value the server renders. */
function getterValues(ctx: GoEmitContext, name: string, seen: ReadonlySet<string>): KnownValues {
  if (seen.has(name)) return null
  const { state } = ctx
  const signal = state.currentSignals.find(s => s.getter === name)
  const memo = signal ? undefined : state.currentMemos.find(m => m.name === name)
  const step = state.seedStep(signal ? 'signal' : 'memo', name)
  const body = step?.kind === 'derived' ? step.parsed : (signal ?? memo)?.parsed
  return body ? knownValues(ctx, body, () => undefined, new Set([...seen, name])) : null
}

function methodValues(ctx: GoEmitContext, method: string, receiver: KnownValues, seen: ReadonlySet<string>): KnownValues {
  if (SCALAR_METHODS.has(method)) return SCALAR
  if (RECEIVER_METHODS.has(method)) return receiver
  if (ELEMENT_METHODS.has(method)) return memberValues(ctx, receiver, '0', seen)
  return method === 'split' ? [{ kind: 'items', items: SCALAR }] : null
}

/** The values of member `key` of an object, or of any item of an array. */
function memberValues(ctx: GoEmitContext, object: KnownValues, key: string | null, seen: ReadonlySet<string>): KnownValues {
  if (key === 'length' && object?.every(value => isArray(value) || areScalars([value]))) return SCALAR
  return object && union(object.map(value => {
    if (value.kind === 'scalar') return null
    if (value.kind === 'items') return value.items
    if (value.kind === 'type') return typeMemberValues(ctx, value.type, key)
    const follow = (expr: ParsedExpr) => knownValues(ctx, expr, value.names, seen)
    return value.literal.kind === 'array-literal'
      ? union(value.literal.elements.map(follow))
      : entryValues(value.literal, key, follow, spread => memberValues(ctx, follow(spread), key, seen))
  }))
}

/** The last entry of `literal` that writes `key`, and any spread after it that may. */
function entryValues(
  literal: ObjectLiteral,
  key: string | null,
  follow: (expr: ParsedExpr) => KnownValues,
  spreadMember: (operand: ParsedExpr) => KnownValues,
): KnownValues {
  if (key === null) return null
  const parts: KnownValues[] = []
  for (const prop of [...literal.properties].reverse()) {
    if (prop.kind === 'spread') parts.push(spreadMember(prop.expr))
    else if (prop.key === key) return union([...parts, follow(prop.value)])
  }
  return union(parts)
}

function propValues(ctx: GoEmitContext, expr: ParsedExpr): KnownValues {
  const { state } = ctx
  const key = propsObjectKeyRead(state.propsObjectName, expr)
  const param = state.currentPropsParams.find(p =>
    key === null ? expr.kind === 'identifier' && p.name === expr.name : (p.sourceName ?? p.name) === key)
  if (param && !param.isRest) return typeValues(ctx, param.type)
  // The whole props object: its members are read as props.
  if (expr.kind !== 'identifier' || expr.name !== state.propsObjectName) return null
  const properties = state.currentPropsParams.map(p => ({ name: p.sourceName ?? p.name, type: p.type, optional: true, readonly: true }))
  return [{ kind: 'type', type: { kind: 'object', raw: expr.name, properties } }]
}

function typeMemberValues(ctx: GoEmitContext, type: TypeInfo, key: string | null): KnownValues {
  if (type.kind === 'array') return type.elementType ? typeValues(ctx, type.elementType) : null
  const member = type.properties?.find(property => property.name === key)
  return member ? typeValues(ctx, member.type) : null
}

/** A declared type as the values it admits, named types resolved and nullish ones left out. */
function typeValues(ctx: GoEmitContext, type: TypeInfo): KnownValues {
  if (type.kind === 'union') return type.unionTypes ? union(type.unionTypes.map(member => typeValues(ctx, member))) : null
  if (type.kind === 'primitive') return type.primitive === 'null' || type.primitive === 'undefined' ? [] : SCALAR
  if (type.kind === 'array' || type.kind === 'object') return [{ kind: 'type', type }]
  if (type.kind !== 'interface') return null
  const definition = ctx.state.currentTypeDefinitions.find(td => td.name === type.raw)
  if (definition?.stringLiteralUnion) return SCALAR
  if (definition?.properties) return [{ kind: 'type', type: { ...type, kind: 'object', properties: definition.properties } }]
  return definition?.aliasType ? typeValues(ctx, definition.aliasType) : null
}
