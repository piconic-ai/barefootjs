/**
 * What a value inside an evaluated object memo can be. No Go type tells: the
 * object is a map of `interface{}`. The memo's own expressions do.
 * {@link knownValues} follows a read into them, down to a literal, a declared
 * prop type or an operator's result.
 */

import { asCallbackMethodCall, bareGetterCallName, staticIndexKey } from '@barefootjs/jsx'
import type { ParsedExpr, TypeInfo } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { propsObjectKeyRead } from '../lib/compile-state.ts'
import { decodedValue } from '../value/static-constructor-value.ts'

type ArrayLiteral = Extract<ParsedExpr, { kind: 'array-literal' }>
type ObjectLiteral = Extract<ParsedExpr, { kind: 'object-literal' }>

type KnownValue =
  /** `null` or `undefined`. */
  | { kind: 'nil' }
  /** `scalar`: a string or a number, which of them unknown. */
  | { kind: 'string' | 'number' | 'boolean' | 'scalar' }
  | { kind: 'type'; type: TypeInfo }
  | { kind: 'items'; items: KnownValues }
  | { kind: 'literal'; literal: ArrayLiteral | ObjectLiteral; names: ValueNames }
  /** An object the seed plan settled. */
  | { kind: 'settled'; members: Readonly<Record<string, unknown>> }

/** Every value an expression can hold, or null when one can't be told. */
export type KnownValues = readonly KnownValue[] | null

/** The values of a callback parameter or a loop row name; undefined for any other name. */
export type ValueNames = (name: string) => KnownValues | undefined

const NIL: KnownValues = [{ kind: 'nil' }]
const STRING: KnownValues = [{ kind: 'string' }]
const NUMBER: KnownValues = [{ kind: 'number' }]
const BOOLEAN: KnownValues = [{ kind: 'boolean' }]

const BOOLEAN_OPS: ReadonlySet<string> = new Set(['===', '!==', '==', '!=', '<', '<=', '>', '>='])
const BOOLEAN_METHODS: ReadonlySet<string> = new Set(['includes', 'some', 'every', 'startsWith', 'endsWith'])
const NUMBER_METHODS: ReadonlySet<string> = new Set(['indexOf', 'lastIndexOf', 'findIndex', 'findLastIndex', 'localeCompare'])
const STRING_METHODS: ReadonlySet<string> = new Set([
  'join', 'toUpperCase', 'toLowerCase', 'trim', 'trimStart', 'trimEnd', 'padStart', 'padEnd', 'repeat',
  'replace', 'replaceAll', 'toFixed', 'toString', 'charAt',
])
const RECEIVER_METHODS: ReadonlySet<string> = new Set(['slice', 'filter', 'sort', 'toSorted', 'reverse', 'toReversed'])
const ELEMENT_METHODS: ReadonlySet<string> = new Set(['at', 'find', 'findLast'])

function every(values: KnownValues, test: (value: KnownValue) => boolean): boolean {
  return values !== null && values.every(test)
}

const isScalar = ({ kind }: KnownValue) => kind === 'string' || kind === 'number' || kind === 'boolean' || kind === 'scalar'

export const areScalars = (values: KnownValues) => every(values, isScalar)
export const areScalarsOrNil = (values: KnownValues) => every(values, value => isScalar(value) || value.kind === 'nil')
export const areArrays = (values: KnownValues) => every(values, isArray)
export const areOfKind = (values: KnownValues, kinds: readonly KnownValue['kind'][]) => every(values, value => kinds.includes(value.kind))

/** Whether every value prints as a text child does: a scalar, nothing, or an array, whose items print one after another. */
export const areTextChildren = (values: KnownValues) => every(values, value => isScalar(value) || value.kind === 'nil' || isArray(value))

function isArray(value: KnownValue): boolean {
  return value.kind === 'items' || (value.kind === 'literal' && value.literal.kind === 'array-literal') ||
    (value.kind === 'type' && value.type.kind === 'array')
}

export function knownValues(ctx: GoEmitContext, expr: ParsedExpr, names: ValueNames, seen: ReadonlySet<string> = new Set()): KnownValues {
  const follow = (inner: ParsedExpr) => knownValues(ctx, inner, names, seen)
  switch (expr.kind) {
    case 'literal':
      return primitiveValues(expr.value === null ? 'null' : typeof expr.value)
    case 'template-literal':
      return STRING
    case 'binary':
      return binaryValues(expr.op, follow(expr.left), follow(expr.right))
    case 'unary':
      return expr.op === '!' ? BOOLEAN : expr.op === 'typeof' ? STRING : NUMBER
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
      return expr.name === 'undefined' ? NIL : names(expr.name) ?? propValues(ctx, expr)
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

function primitiveValues(name: string | undefined): KnownValues {
  if (name === 'null' || name === 'undefined') return NIL
  return name === 'string' || name === 'number' || name === 'boolean' ? [{ kind: name }] : null
}

/** A value the seed plan settled at compile time. */
function settledValues(value: unknown): KnownValues {
  if (Array.isArray(value)) return [{ kind: 'items', items: union(value.map(settledValues)) }]
  if (typeof value === 'object' && value !== null) return [{ kind: 'settled', members: value as Record<string, unknown> }]
  return primitiveValues(value === null ? 'null' : typeof value)
}

function binaryValues(op: string, left: KnownValues, right: KnownValues): KnownValues {
  if (BOOLEAN_OPS.has(op)) return BOOLEAN
  if (op !== '+') return NUMBER
  if (areOfKind(left, ['number']) && areOfKind(right, ['number'])) return NUMBER
  return areOfKind(left, ['string']) || areOfKind(right, ['string']) ? STRING : [{ kind: 'scalar' }]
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
    if (callback.method !== 'map') return methodValues(ctx, callback.method, receiver, seen)
    const [item, index] = callback.arrow.params
    const inRow: ValueNames = name => name === item ? row : name === index ? NUMBER : names(name)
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
  if (step?.kind === 'static') return settledValues(decodedValue(step))
  const body = step?.kind === 'derived' ? step.parsed : (signal ?? memo)?.parsed
  return body ? knownValues(ctx, body, () => undefined, new Set([...seen, name])) : null
}

function methodValues(ctx: GoEmitContext, method: string, receiver: KnownValues, seen: ReadonlySet<string>): KnownValues {
  if (STRING_METHODS.has(method)) return STRING
  if (NUMBER_METHODS.has(method)) return NUMBER
  if (BOOLEAN_METHODS.has(method)) return BOOLEAN
  if (RECEIVER_METHODS.has(method)) return receiver
  if (ELEMENT_METHODS.has(method)) return memberValues(ctx, receiver, '0', seen)
  return method === 'split' ? [{ kind: 'items', items: STRING }] : null
}

/** The values of member `key` of an object, or of any item of an array. */
function memberValues(ctx: GoEmitContext, object: KnownValues, key: string | null, seen: ReadonlySet<string>): KnownValues {
  if (key === 'length' && every(object, value => isArray(value) || value.kind === 'string')) return NUMBER
  return object && union(object.map(value => {
    if (value.kind === 'items') return value.items
    if (value.kind === 'type') return typeMemberValues(ctx, value.type, key)
    if (value.kind === 'settled') return key === null ? null : settledValues(value.members[key])
    if (value.kind !== 'literal') return null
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
  return union([...parts, NIL])
}

function propValues(ctx: GoEmitContext, expr: ParsedExpr): KnownValues {
  const { state } = ctx
  const key = propsObjectKeyRead(state.propsObjectName, expr)
  const param = state.currentPropsParams.find(p =>
    key === null ? expr.kind === 'identifier' && p.name === expr.name : (p.sourceName ?? p.name) === key)
  if (param && !param.isRest) return union([typeValues(ctx, param.type), param.optional && !param.defaultValue ? NIL : []])
  // The whole props object: its members are read as props.
  if (expr.kind !== 'identifier' || expr.name !== state.propsObjectName) return null
  const properties = state.currentPropsParams.map(p => ({ name: p.sourceName ?? p.name, type: p.type, optional: p.optional ?? false, readonly: true }))
  return [{ kind: 'type', type: { kind: 'object', raw: expr.name, properties } }]
}

function typeMemberValues(ctx: GoEmitContext, type: TypeInfo, key: string | null): KnownValues {
  if (type.kind === 'array') return type.elementType ? typeValues(ctx, type.elementType) : null
  const member = type.properties?.find(property => property.name === key)
  return member ? union([typeValues(ctx, member.type), member.optional ? NIL : []]) : null
}

/** A declared type as the values it admits, named types resolved. */
function typeValues(ctx: GoEmitContext, type: TypeInfo): KnownValues {
  if (type.kind === 'union') return type.unionTypes ? union(type.unionTypes.map(member => typeValues(ctx, member))) : null
  if (type.kind === 'primitive') return primitiveValues(type.primitive)
  if (type.kind === 'array' || type.kind === 'object') return [{ kind: 'type', type }]
  if (type.kind !== 'interface') return null
  const definition = ctx.state.currentTypeDefinitions.find(td => td.name === type.raw)
  if (definition?.stringLiteralUnion) return STRING
  if (definition?.properties) return [{ kind: 'type', type: { ...type, kind: 'object', properties: definition.properties } }]
  return definition?.aliasType ? typeValues(ctx, definition.aliasType) : null
}
