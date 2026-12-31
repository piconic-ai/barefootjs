/**
 * Whether the value in a JSX child position is, or may be, an array, a
 * boolean or a number (#3824), the three kinds of value a template that
 * prints them as they are may spell unlike JSX: an array renders its items
 * one after another, a boolean renders nothing, a number prints as JS
 * `String` does. This is the one place that follows a read to answer it;
 * `planTextDisplay` and `planTextChild` turn the answer into the display
 * every adapter spells through its runtime's helpers.
 *
 * The evidence is a declared type or the syntax: a read is followed to what
 * its declaration says and to what it is initialised with ({@link valuesOf}),
 * through the members of an object (`props.cfg.on`), which `operandFacts`
 * does not type. "May be" is enough, because the helpers look at the value: a
 * `string | string[]` prop holding a string prints as it did. A value nothing
 * types proves nothing and keeps its text sink.
 */

import { asCallbackMethodCall, type ParsedExpr } from '../expression-parser.ts'
import { derefNamedType } from '../rich-type-evidence.ts'
import { BindingScope, type RowPathSegment, type ScopeBinding } from '../scope/binding-scope.ts'
import { staticIndexKey } from '../static-const-member.ts'
import type { TypeInfo } from '../types.ts'
import type { ScopedOperandTyping, TypingMetadata } from './operand-typing.ts'

type LiteralExpr = Extract<ParsedExpr, { kind: 'array-literal' | 'object-literal' }>
type MemberRead = Extract<ParsedExpr, { kind: 'member' | 'index-access' }>
type CallExpr = Extract<ParsedExpr, { kind: 'call' }>

/** Something a read can hold: a value of a declared type, or a literal in the scope it is written in. */
type Value = { readonly type: TypeInfo } | { readonly literal: LiteralExpr; readonly site: Site }

/** Where an expression is read. */
interface Site {
  readonly metadata: TypingMetadata
  readonly scope: BindingScope
  /** The expression is a module const's initializer, which sees no component binding. */
  readonly inModule: boolean
  /** The values of each stored name, one entry per question, so a shared name is followed once and a cycle ends. */
  readonly stored: Map<string, readonly Value[]>
}

/** An array of elements nothing types. */
const SOME_ARRAY: Value = { type: { kind: 'array', raw: 'unknown[]' } }

/** Methods whose result is an array with nothing known about its elements. */
const NEW_ARRAY_METHODS: ReadonlySet<string> = new Set(['split', 'map', 'flatMap'])
/** Methods whose result is an array holding the receiver's elements. */
const SAME_ELEMENT_METHODS: ReadonlySet<string> = new Set(['filter', 'sort', 'toSorted', 'reverse', 'toReversed'])
/** Methods whose result is one element of the receiver. */
const ELEMENT_METHODS: ReadonlySet<string> = new Set(['at', 'find', 'findLast'])

/** Whether `expr`, read as a JSX child in `typing`'s scope, is or may be a value of `kind`. */
export function mayBeChildOf(kind: 'array' | 'boolean' | 'number' | 'string', expr: ParsedExpr, typing: ScopedOperandTyping): boolean {
  const { metadata, scope } = typing
  if (!metadata) return false
  const values = valuesOf(expr, { metadata, scope, inModule: false, stored: new Map() })
  return values.some(kind === 'array' ? isArrayValue : value => primitiveOf(value) === kind)
}

function isArrayValue(value: Value): boolean {
  if ('literal' in value) return value.literal.kind === 'array-literal'
  return value.type.kind === 'array'
}

/** The primitive type a value is declared as; undefined for any other value. */
function primitiveOf(value: Value): TypeInfo['primitive'] {
  return 'type' in value && value.type.kind === 'primitive' ? value.type.primitive : undefined
}

/** What `expr` can yield, as far as declarations and initializers say. Empty when nothing says. */
function valuesOf(expr: ParsedExpr, site: Site): readonly Value[] {
  switch (expr.kind) {
    case 'array-literal':
    case 'object-literal':
      return [{ literal: expr, site }]
    case 'logical':
      // An array or object is truthy, so `l && r` yields only a primitive `l`.
      return [...valuesOf(expr.left, site).filter(value => expr.op !== '&&' || primitiveOf(value)), ...valuesOf(expr.right, site)]
    case 'conditional':
      return [...valuesOf(expr.consequent, site), ...valuesOf(expr.alternate, site)]
    case 'array-method':
      return methodValues(expr.method, expr.object, expr.args, site)
    case 'call':
      return callValues(expr, site)
    case 'identifier':
      return nameValues(expr.name, site)
    case 'member':
    case 'index-access':
      return memberValues(expr, site)
    default:
      return []
  }
}

function methodValues(method: string, object: ParsedExpr, args: readonly ParsedExpr[], site: Site): readonly Value[] {
  if (NEW_ARRAY_METHODS.has(method)) return [SOME_ARRAY]
  if (SAME_ELEMENT_METHODS.has(method)) return [SOME_ARRAY, ...valuesOf(object, site)]
  if (method === 'flat') return [SOME_ARRAY, ...elementsOf(object, site)]
  if (ELEMENT_METHODS.has(method)) return elementsOf(object, site)
  // A string has these two as well, so the receiver decides.
  if (method === 'slice') return valuesOf(object, site)
  if (method !== 'concat') return []
  const receiver = valuesOf(object, site)
  return receiver.some(isArrayValue) ? [...receiver, ...args.flatMap(arg => valuesOf(arg, site))] : receiver
}

function callValues(expr: CallExpr, site: Site): readonly Value[] {
  const callback = asCallbackMethodCall(expr)
  if (callback) return methodValues(callback.method, callback.object, [], site)
  if (expr.callee.kind !== 'identifier') return []
  const { name } = expr.callee
  if (name === 'useContext') return contextValues(expr.args[0], site)
  if (expr.args.length > 0 || site.scope.isBound(name) || site.inModule) return []
  const { metadata } = site
  const stored = metadata.signals.find(s => s.getter === name) ?? metadata.memos?.find(m => m.name === name)
  return stored ? storedValues(`${name}()`, stored.type, stored.parsed, false, site) : []
}

/** What a context holds, as its `createContext` default says. */
function contextValues(context: ParsedExpr | undefined, site: Site): readonly Value[] {
  if (context?.kind !== 'identifier') return []
  const created = constantOf(context.name, site)?.parsed
  const fallback = created?.kind === 'call' && created.callee.kind === 'identifier' && created.callee.name === 'createContext' ? created.args[0] : undefined
  return fallback ? valuesOf(fallback, componentSite(site, true)) : []
}

function elementsOf(array: ParsedExpr, site: Site): readonly Value[] {
  return valuesOf(array, site).flatMap(value => membersOf(value, null, site.metadata))
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** What a bare name holds: a loop or callback binding, a destructured prop, or a const. */
function nameValues(name: string, site: Site): readonly Value[] {
  const local = site.scope.lookup(name)
  if (local) return bindingValues(name, local.binding, site)
  const constant = constantOf(name, site)
  const readsProp = !site.inModule && site.metadata.propsObjectName === null && (!constant || constant.isModule)
  const param = readsProp ? site.metadata.propsParams.find(p => !p.isRest && p.name === name) : undefined
  if (param) return propValues(param.sourceName ?? param.name, site)
  return constant ? storedValues(name, constant.type, constant.parsed, Boolean(constant.isModule), site) : []
}

/** The const `name` reads: the component's own, else the module's. */
function constantOf(name: string, { metadata, inModule }: Site) {
  const named = (metadata.localConstants ?? []).filter(c => c.name === name)
  return (inModule ? undefined : named.find(c => !c.isModule)) ?? named.find(c => c.isModule)
}

/**
 * A stored value's declared type and what its initializer holds. An array type
 * with no element type is not a declaration: the analyzer reads it off the
 * start of an initializer's text, so `['a'].includes(x) ? 'y' : 'n'` has it
 * too. The initializer itself answers there.
 */
function storedValues(key: string, type: TypeInfo | null, initializer: ParsedExpr | undefined, inModule: boolean, site: Site): readonly Value[] {
  const id = inModule ? `module ${key}` : key
  const known = site.stored.get(id)
  if (known) return known
  site.stored.set(id, [])
  const values = [
    ...(type?.kind === 'array' && !type.elementType ? [] : typeValues(type, site.metadata)),
    ...(initializer ? valuesOf(initializer, componentSite(site, inModule)) : []),
  ]
  const distinct = [...new Map(values.map(value => ['literal' in value ? value.literal : value.type, value])).values()]
  site.stored.set(id, distinct)
  return distinct
}

/** The site of an initializer written at component or module level, outside every loop row. */
function componentSite(site: Site, inModule: boolean): Site {
  return { ...site, inModule, scope: BindingScope.forComponent(inModule ? null : (site.metadata.propsObjectName ?? null)) }
}

/** What a loop preamble local or a row binding holds. */
function bindingValues(name: string, { initializer, row, rowRead }: ScopeBinding, site: Site): readonly Value[] {
  if (initializer) {
    // A later local reads an earlier one; its own name inside its initializer is an outer binding's.
    const id = `local ${name}`
    if (site.stored.has(id)) return []
    return valuesOf(initializer, { ...site, stored: new Map(site.stored).set(id, []) })
  }
  const rows = rowRead ? elementsOf(rowRead.array, { ...site, scope: rowRead.outside }) : []
  return [
    ...segmentValues(rows, rowRead?.segments ?? [], site.metadata),
    // The row type the adapter entered the loop with, where the array itself does not say.
    ...(row ? segmentValues(typeValues(row.itemType as TypeInfo, site.metadata), row.segments, site.metadata) : []),
  ]
}

function segmentValues(values: readonly Value[], segments: readonly RowPathSegment[], metadata: TypingMetadata): readonly Value[] {
  return segments.reduce<readonly Value[]>(
    (current, segment) => current.flatMap(value => membersOf(value, segment.kind === 'field' ? segment.key : String(segment.index), metadata)),
    values,
  )
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

/** What `object.key` or `object[i]` holds; a prop when `object` is the props object or its rest. */
function memberValues(expr: MemberRead, site: Site): readonly Value[] {
  const key = expr.kind === 'member' ? expr.property : staticIndexKey(expr.index)
  const { metadata, scope, inModule } = site
  if (key !== null && !inModule && expr.object.kind === 'identifier' && !scope.isBound(expr.object.name)) {
    const { name } = expr.object
    if (name === metadata.propsObjectName || name === metadata.restPropsName) return propValues(key, site)
  }
  return valuesOf(expr.object, site).flatMap(value => membersOf(value, key, site.metadata))
}

/** What the prop `key` is declared as: on its own, or in the props type (an inherited member). */
function propValues(key: string, site: Site): readonly Value[] {
  const { propsParams, propsType } = site.metadata
  const param = propsParams.find(p => !p.isRest && (p.sourceName ?? p.name) === key)
  return [
    ...typeValues(param?.type, site.metadata),
    ...typeValues(param?.declaredType, site.metadata),
    ...(param?.parsed ? valuesOf(param.parsed, componentSite(site, false)) : []),
    ...typeValues(propsType, site.metadata).flatMap(value => membersOf(value, key, site.metadata)),
  ]
}

/** What `key` reads off a value; every element or property when no static key is given. */
function membersOf(value: Value, key: string | null, metadata: TypingMetadata): readonly Value[] {
  if ('literal' in value) return literalMembers(value.literal, key).flatMap(member => valuesOf(member, value.site))
  const { type } = value
  if (type.kind === 'array') {
    return key === null || Number.isInteger(Number(key)) ? typeValues(type.elementType, metadata) : []
  }
  const { properties } = derefNamedType(type, { typeDefinitions: metadata.typeDefinitions ?? [] })
  return (properties ?? []).filter(p => key === null || p.name === key).flatMap(p => typeValues(p.type, metadata))
}

function literalMembers(literal: LiteralExpr, key: string | null): ParsedExpr[] {
  if (literal.kind === 'array-literal') return literal.elements.filter((_, index) => key === null || key === String(index))
  return literal.properties.flatMap(p => (p.kind === 'prop' && (key === null || p.key === key) ? [p.value] : []))
}

/**
 * The values a declared type admits, one per member it may have: a union's
 * members, the type an alias names, and the array a tuple or `readonly T[]`
 * declares (`TypeInfo.arrayForm`). A nil member is dropped, since a nil child
 * prints nothing and a read through one yields none. Only the type itself is
 * followed, never what it holds, and each alias once, so a recursive or
 * widely shared alias costs nothing more.
 */
function typeValues(type: TypeInfo | null | undefined, metadata: TypingMetadata, seen: Set<string> = new Set()): readonly Value[] {
  if (!type || type.primitive === 'null' || type.primitive === 'undefined') return []
  if (type.arrayForm) return typeValues(type.arrayForm, metadata, seen)
  if (type.unionTypes) return type.unionTypes.flatMap(member => typeValues(member, metadata, seen))
  const alias = type.kind === 'interface' ? metadata.typeDefinitions?.find(d => d.name === type.raw)?.aliasType : undefined
  if (!alias) return [{ type }]
  if (seen.has(type.raw)) return []
  seen.add(type.raw)
  return typeValues(alias, metadata, seen)
}
