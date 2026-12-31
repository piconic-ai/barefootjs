/**
 * Operand typing for the JS primitive plan (`spec/js-primitive-semantics.md`,
 * "Decision point"). One `collectOperandTyping` per component reads the
 * Phase-1 metadata (props with their optionality and declared types, signals,
 * memos, local constants, named types) into the facts a name read proves;
 * `typing.at(scope)` sees it through a `BindingScope`, so a loop or callback
 * binding shadows an outer name and a row read takes its type from
 * `ScopeBinding.row` (as `BindingScope.isStringValueName` does for strings).
 *
 * This module only answers "what does a read of this name prove". The
 * expression-level classifier is `operandFacts` (`primitive-plan.ts`).
 */

import type { IRMetadata, SourceLocation, TypeInfo } from '../types.ts'
import type { ParsedExpr } from '../expression-parser.ts'
import { decodeUndefinedMembers } from '../ssr-defaults.ts'
import { staticIndexKey } from '../static-const-member.ts'
import {
  BindingScope,
  PROPS_OBJECT_IDENTIFIER,
  loopValueTypeAt,
  type LoopValueType,
  type NamedTypeFields,
  type RowPathSegment,
  type ScopeBinding,
} from '../scope/binding-scope.ts'

/** A JS type an operand can have at its read; `unknown` when not proven. */
export type OperandType = 'number' | 'string' | 'boolean' | 'nil' | 'object' | 'unknown'

/** Which JS value a host nil stands for at a read. */
export type NilReading = 'null' | 'undefined' | 'either'

/** What Phase-1 types prove about an operand at its read. */
export interface OperandFacts {
  /** The JS types the value can have; `unknown` when not proven. */
  readonly types: ReadonlySet<OperandType>
  /** Which JS value a nil stands for, when `types` has `nil`. */
  readonly nil?: NilReading
  /** A non-negative integer (a loop index binding). */
  readonly index?: boolean
  /**
   * The value is an array. Not in the design note's sketch: the `get` plan's
   * `array-index` proof needs the receiver proven an array, and `object`
   * alone does not tell an array from a record.
   */
  readonly array?: boolean
  /**
   * What an element proves when the value is or may be an array and the
   * declared element type or the array-literal seed says (#3824 step 8:
   * `===` refuses an element read that may be an object). A union keeps it
   * from any member that has it (`rows?: Row[]` is `Row[]` or nil), so it is
   * possible-object evidence only and never proves the value an array:
   * `array` does that. Read only by `mayHoldObject`; no plan reads it.
   */
  readonly element?: OperandFacts
  /**
   * When `types` has `object` only because of named type references (a
   * declared `Row` or `Tone`, which Phase 1 types as `interface` whatever
   * the name resolves to): those names. Absent when a structural object
   * type or literal contributed `object`. Read only by `mayHoldObject`
   * (#3824 step 8), which resolves the names against the component's type
   * definitions: `type Tone = 'warm' | 'cool'` is not an object.
   */
  readonly namedObjects?: readonly string[]
}

/**
 * Facts whose `string` is a backend's fallback guess for an undeclared prop
 * (`augmentInheritedPropAccesses`), not proof: `+` and template literals still
 * convert the value with `to_string`. Held beside `OperandFacts` so the
 * public type does not change.
 */
const GUESSED_FACTS = new WeakSet<OperandFacts>()

/** Whether `facts` rest on a guessed prop type. */
export function isGuessed(facts: OperandFacts): boolean {
  return GUESSED_FACTS.has(facts)
}

/** `facts`, marked as a guess when any of `from` is one. */
function keepGuess(facts: OperandFacts, ...from: OperandFacts[]): OperandFacts {
  if (from.some(isGuessed)) GUESSED_FACTS.add(facts)
  return facts
}

/** Facts proving nothing. */
export const UNKNOWN_FACTS: OperandFacts = { types: new Set<OperandType>(['unknown']) }

/** Facts of a value of exactly one JS type (never nil). */
export function factsOf(type: Exclude<OperandType, 'nil' | 'unknown'>): OperandFacts {
  return { types: new Set<OperandType>([type]) }
}

/** Facts of a nil read as `reading`. */
export function nilFacts(reading: Exclude<NilReading, 'either'>): OperandFacts {
  return { types: new Set<OperandType>(['nil']), nil: reading }
}

function mergeNil(a: NilReading | undefined, b: NilReading | undefined): NilReading | undefined {
  if (a === undefined) return b
  if (b === undefined || a === b) return a
  return 'either'
}

/**
 * The facts of a value that is one of `a` or `b`. An unknown member makes the
 * whole value unknown; `index` and `array` hold only when both hold, while
 * `element` is kept from either member ({@link mergeElement}).
 */
export function unionFacts(a: OperandFacts, b: OperandFacts): OperandFacts {
  if (a.types.has('unknown') || b.types.has('unknown')) return UNKNOWN_FACTS
  const types = new Set<OperandType>([...a.types, ...b.types])
  const nil = mergeNil(a.nil, b.nil)
  const namedObjects = mergeNamedObjects(a, b)
  const element = mergeElement(a.element, b.element)
  const union: OperandFacts = {
    types,
    ...(nil !== undefined ? { nil } : {}),
    ...(a.index && b.index ? { index: true } : {}),
    ...(a.array && b.array ? { array: true } : {}),
    ...(element ? { element } : {}),
    ...(namedObjects ? { namedObjects } : {}),
  }
  return keepGuess(union, a, b)
}

/**
 * The `element` of a union, as possible-object evidence: the one member's
 * when only one has it (a nil or non-array member has no elements), else
 * their union, or, when that proves nothing, the member whose elements may be
 * objects (an unknown element type must not erase a known `Row`).
 */
function mergeElement(a: OperandFacts | undefined, b: OperandFacts | undefined): OperandFacts | undefined {
  if (!a || !b) return a ?? b
  const both = unionFacts(a, b)
  if (!both.types.has('unknown')) return both
  return a.types.has('object') ? a : b
}

/** The `namedObjects` of a union: kept only while every `object` member came from a named reference. */
function mergeNamedObjects(a: OperandFacts, b: OperandFacts): readonly string[] | undefined {
  const ao = a.types.has('object')
  const bo = b.types.has('object')
  if (ao && bo) return a.namedObjects && b.namedObjects ? [...a.namedObjects, ...b.namedObjects] : undefined
  return ao ? a.namedObjects : bo ? b.namedObjects : undefined
}

/** `facts` with the nil member removed (the value after a `??`). */
export function withoutNil(facts: OperandFacts): OperandFacts {
  if (!facts.types.has('nil')) return facts
  const types = new Set(facts.types)
  types.delete('nil')
  if (types.size === 0) return UNKNOWN_FACTS
  const present: OperandFacts = {
    types,
    ...(facts.index ? { index: true } : {}),
    ...(facts.array ? { array: true } : {}),
    ...(facts.element ? { element: facts.element } : {}),
    ...(facts.namedObjects ? { namedObjects: facts.namedObjects } : {}),
  }
  return keepGuess(present, facts)
}

/** `facts` that may also be nil read as `reading`. */
export function withNil(facts: OperandFacts, reading: Exclude<NilReading, 'either'>): OperandFacts {
  return unionFacts(facts, nilFacts(reading))
}

/** Whether `facts` prove exactly the one type `type`, never nil. */
export function isExactly(facts: OperandFacts, type: OperandType): boolean {
  return facts.types.size === 1 && facts.types.has(type)
}

/** The one primitive type `facts` prove (never nil), or null. */
export function provenPrimitive(facts: OperandFacts): 'number' | 'string' | 'boolean' | null {
  if (facts.types.size !== 1) return null
  const [only] = facts.types
  return only === 'number' || only === 'string' || only === 'boolean' ? only : null
}

/** Whether `facts` prove the value is never nil. */
export function isNeverNil(facts: OperandFacts): boolean {
  return !facts.types.has('nil') && !facts.types.has('unknown')
}

/** The facts of a declared type (a `TypeInfo`, or the structural `LoopValueType` a row carries). */
export function factsOfType(type: LoopValueType | null | undefined): OperandFacts {
  if (!type) return UNKNOWN_FACTS
  if (type.kind === 'primitive') return factsOfPrimitive(type.primitive)
  if (type.kind === 'union' && type.unionTypes && type.unionTypes.length > 0) {
    return type.unionTypes.map(factsOfType).reduce(unionFacts)
  }
  if (type.kind === 'array') {
    const element = type.elementType ? factsOfType(type.elementType) : undefined
    return { types: new Set<OperandType>(['object']), array: true, ...(element ? { element } : {}) }
  }
  if (type.kind === 'interface') return { types: new Set<OperandType>(['object']), namedObjects: [type.raw ?? ''] }
  if (type.kind === 'object') return factsOf('object')
  return UNKNOWN_FACTS
}

/**
 * What an element of an array-literal seed proves (`createSignal([{ id: 1 }])`
 * is typed `unknown[]`): the union of its elements' literal facts, an object
 * or array literal element proving `object`. Unknown when an element proves
 * nothing or the literal is empty.
 */
function arrayLiteralElementFacts(seed: Extract<ParsedExpr, { kind: 'array-literal' }>): OperandFacts {
  if (seed.elements.length === 0) return UNKNOWN_FACTS
  return seed.elements
    .map((e): OperandFacts => {
      if (e.kind === 'object-literal') return factsOf('object')
      if (e.kind === 'array-literal') return { types: new Set<OperandType>(['object']), array: true }
      return factsOfLiteral(e) ?? UNKNOWN_FACTS
    })
    .reduce(unionFacts)
}

function factsOfPrimitive(primitive: string | undefined): OperandFacts {
  if (primitive === 'string' || primitive === 'number' || primitive === 'boolean') return factsOf(primitive)
  if (primitive === 'null') return nilFacts('null')
  if (primitive === 'undefined') return nilFacts('undefined')
  return UNKNOWN_FACTS
}

const COMPARISON_OPS: ReadonlySet<string> = new Set(['<', '>', '<=', '>=', '==', '===', '!=', '!=='])

/**
 * The facts of a literal initializer (`createSignal(0)`, `const x = 'a'`),
 * or of one that always yields a boolean (`createSignal(n > 1)`,
 * `const off = !on`, #3824 step 5); null when it is neither.
 */
function factsOfLiteral(parsed: ParsedExpr | undefined): OperandFacts | null {
  if (!parsed) return null
  if (parsed.kind === 'identifier' && parsed.name === 'undefined') return nilFacts('undefined')
  if (parsed.kind === 'binary' && COMPARISON_OPS.has(parsed.op)) return factsOf('boolean')
  if (parsed.kind === 'unary' && parsed.op === '!') return factsOf('boolean')
  if (parsed.kind !== 'literal') return null
  return parsed.literalType === 'null' ? nilFacts('null') : factsOf(parsed.literalType)
}

/**
 * A local constant's facts: an annotated type, or an inferred one that
 * {@link provesInferredType proves its value}; else what a body destructure
 * ({@link bodyDestructureFacts}) or its initializer proves
 * (`const text = props.label ?? 'x'` is never nil: `??` replaces `null`
 * too), and the inferred type again when that proves nothing.
 */
function constantFacts(
  constant: TypingMetadata['localConstants'][number],
  params: TypingMetadata['propsParams'],
  typed: TypedNames,
): OperandFacts {
  const declared = factsOfType(constant.type)
  const trusted = constant.typeAnnotation !== undefined || provesInferredType(constant.parsed)
  if (trusted && !declared.types.has('unknown')) return declared
  const own = constant.propsDestructure
    ? bodyDestructureFacts(constant, constant.propsDestructure.sourceKey, params, typed)
    : (initializerFacts(constant.parsed, typed) ?? UNKNOWN_FACTS)
  return own.types.has('unknown') ? declared : own
}

/** A declared type that proves something, else the literal seed's facts. */
function declaredOrSeeded(type: TypeInfo | null | undefined, seed: ParsedExpr | undefined): OperandFacts {
  const declared = factsOfType(type)
  if (declared.array && !declared.element && seed?.kind === 'array-literal') {
    return { ...declared, element: arrayLiteralElementFacts(seed) }
  }
  if (!declared.types.has('unknown')) return declared
  return factsOfLiteral(seed) ?? UNKNOWN_FACTS
}

/**
 * Whether the type the analyzer infers for an initializer without a declared
 * one proves its value. The analyzer reads that type off the end of the
 * initializer's text, so for an expression that yields one of several
 * operands (`l ?? r`, `l && r`, `l || r`, `c ? a : b`) it names the last
 * operand alone: `props.no ?? 'x'` reads as `string` while its value may be
 * the boolean `props.no`. What such an initializer proves is what
 * {@link initializerFacts} reads from its operands.
 */
function provesInferredType(initializer: ParsedExpr | undefined): boolean {
  return initializer?.kind !== 'logical' && initializer?.kind !== 'conditional'
}

/**
 * What a read of a stored value (a signal's seed, a memo's body) proves:
 * `declared`, the facts of its declared or inferred type, when they
 * {@link provesInferredType prove its value}; else what its initializer
 * proves from the names typed so far (`createMemo(() => props.n > 1)` is a
 * boolean, `createMemo(() => props.no ?? 'x')` whatever `props.no` is, or a
 * string). An initializer that proves nothing leaves `declared`, which is
 * the author's type argument or the analyzer's reading of the last operand.
 */
function storedValueFacts(declared: OperandFacts, initializer: ParsedExpr | undefined, typed: TypedNames): OperandFacts {
  if (provesInferredType(initializer) && !declared.types.has('unknown')) return declared
  const own = initializerFacts(initializer, typed) ?? UNKNOWN_FACTS
  return own.types.has('unknown') ? declared : own
}

/** The component-level operand typing, built once per component. */
export interface OperandTyping {
  /** This typing seen through `scope`. */
  at(scope: BindingScope): ScopedOperandTyping
}

/**
 * {@link OperandTyping} at one emission site. Every answer respects the
 * nearest binding: a loop row, a callback param or a preamble local shadows
 * an outer name.
 */
export interface ScopedOperandTyping {
  readonly scope: BindingScope
  /** A bare-name read: an identifier, or a zero-argument getter call. */
  name(name: string): OperandFacts
  /** Possible types of a settled data read in JSX text position. */
  settledReadTypes?(expr: ParsedExpr): ReadonlySet<OperandType> | undefined
  /** The metadata this typing was collected from, for `mayBeChildOf`; absent when it types no component. */
  readonly metadata?: TypingMetadata
  /** The literal `props.<key>` read. */
  prop(key: string): OperandFacts
  /** The member chain `root.<path…>` (`row.id`); `name(root)` for an empty path. */
  path(root: string, path: readonly string[]): OperandFacts
  /**
   * This typing inside a callback whose `params` bind (`BindingScope.enterCallback`):
   * each param shadows an outer name and proves nothing itself.
   */
  enterCallback(params: readonly string[]): ScopedOperandTyping
}

export interface OperandTypingOptions {
  /** The fields of a named type, for a row read through a named element type. */
  readonly namedFields?: NamedTypeFields
}

/** The component metadata a typing is collected from. */
export type TypingMetadata = Pick<
  IRMetadata,
  'signals' | 'memos' | 'propsParams' | 'localConstants' | 'propsObjectName' | 'typeDefinitions' | 'ssrSeedPlan'
> & Partial<Pick<IRMetadata, 'propsType' | 'restPropsName'>>

/** The names and `props.<key>` reads typed so far, which an initializer can read. */
interface TypedNames {
  readonly names: ReadonlyMap<string, OperandFacts>
  readonly props: ReadonlyMap<string, OperandFacts>
  /** The identifier naming the component's props object, when it has one. */
  readonly propsObject: string | null
}

/**
 * What an initializer or default expression proves, read at component
 * level: a literal, a template literal, an array or object literal, a read
 * of a name, getter or prop typed so far, `l ?? r` (the left side without
 * its nil, or the right side), `l && r`, `l || r` and `c ? a : b`. Null when the expression proves
 * nothing, so a default whose value is not provable never proves non-nil.
 */
function initializerFacts(expr: ParsedExpr | undefined, typed: TypedNames): OperandFacts | null {
  if (!expr) return null
  const literal = factsOfLiteral(expr)
  if (literal) return literal
  switch (expr.kind) {
    case 'template-literal':
      return factsOf('string')
    case 'array-literal':
      return { types: new Set<OperandType>(['object']), array: true }
    case 'object-literal':
      return factsOf('object')
    case 'identifier':
      return typed.names.get(expr.name) ?? null
    case 'member':
      return propsMemberFacts(expr, typed)
    case 'call':
      // A getter read (`count()`, `total()`): the signal's or memo's facts.
      return expr.callee.kind === 'identifier' && expr.args.length === 0 ? (typed.names.get(expr.callee.name) ?? null) : null
    case 'logical':
      // `l && r` and `l || r` yield either operand.
      return expr.op === '??' ? nullishFacts(expr.left, expr.right, typed) : bothFacts(expr.left, expr.right, typed)
    case 'conditional':
      return bothFacts(expr.consequent, expr.alternate, typed)
    default:
      return null
  }
}

/** `<propsObject>.<key>`: the prop's facts; null for any other member. */
function propsMemberFacts(expr: Extract<ParsedExpr, { kind: 'member' }>, typed: TypedNames): OperandFacts | null {
  const isPropsRead = !expr.computed && expr.object.kind === 'identifier' && expr.object.name === typed.propsObject
  return isPropsRead ? (typed.props.get(expr.property) ?? null) : null
}

function nullishFacts(left: ParsedExpr, right: ParsedExpr, typed: TypedNames): OperandFacts | null {
  const l = initializerFacts(left, typed)
  const r = initializerFacts(right, typed)
  if (!r) return null
  // `l ?? r` is `r` whenever `l` is nil, and `l` (never nil) otherwise.
  return l ? unionFacts(withoutNil(l), r) : null
}

function bothFacts(a: ParsedExpr, b: ParsedExpr, typed: TypedNames): OperandFacts | null {
  const fa = initializerFacts(a, typed)
  const fb = initializerFacts(b, typed)
  return fa && fb ? unionFacts(fa, fb) : null
}

/** Params whose `string` type is a fallback guess, not a declaration. */
const GUESSED_PROP_TYPES = new WeakSet<TypingMetadata['propsParams'][number]>()

/** Record that `param`'s type proves nothing about the value a caller passes. */
export function markGuessedPropType(param: TypingMetadata['propsParams'][number]): void {
  GUESSED_PROP_TYPES.add(param)
}

/** A prop's declared facts: its declared type, and `undefined` when it may be omitted. */
function declaredPropFacts(param: TypingMetadata['propsParams'][number]): OperandFacts {
  const type = factsOfType(param.declaredType ?? param.type)
  // A fresh copy: the mark must not land on a shared facts object.
  const declared = GUESSED_PROP_TYPES.has(param) ? { ...type } : type
  if (declared !== type) GUESSED_FACTS.add(declared)
  return param.optional ? withNil(declared, 'undefined') : declared
}

/**
 * `facts` once a destructuring default has replaced `undefined`: JS applies
 * the default to `undefined` only, so a `null` survives it. A nil read as
 * `either` keeps its `null`; null when nothing but `undefined` was possible.
 */
function withoutUndefined(facts: OperandFacts): OperandFacts | null {
  if (facts.nil === undefined || facts.nil === 'null') return facts
  if (facts.nil === 'either') return { ...facts, nil: 'null' }
  return facts.types.size === 1 ? null : withoutNil(facts)
}

/**
 * The facts of a destructured binding (`{ n = 1 }`, `const { label: text = 'x' } = props`)
 * of a value with `declared` facts: with a default, the value without its
 * `undefined`, or the default's facts (`{ on = undefined }` may still be
 * `undefined`, a `label?: string | null` may still be `null`). A default that
 * proves nothing makes the binding unknown.
 */
function destructuredFacts(declared: OperandFacts, fallbackExpr: ParsedExpr | undefined, hasDefault: boolean, typed: TypedNames): OperandFacts {
  if (!hasDefault) return declared
  const fallback = initializerFacts(fallbackExpr, typed)
  if (!fallback) return UNKNOWN_FACTS
  const kept = withoutUndefined(declared)
  return kept ? unionFacts(kept, fallback) : fallback
}

/** A destructured prop parameter's facts ({@link destructuredFacts}). */
function boundPropFacts(param: TypingMetadata['propsParams'][number], typed: TypedNames): OperandFacts {
  return destructuredFacts(declaredPropFacts(param), param.parsed, param.defaultValue !== undefined, typed)
}

/**
 * A body destructure of the props object (`ConstantInfo.propsDestructure`):
 * the prop's declared facts under the binding's own default
 * ({@link destructuredFacts}), which the `propsParams` entry of the same
 * name and key carries. Its initializer text (`props.label ?? 'x'`) is not
 * read as a `??`: a destructuring default does not replace `null`.
 */
function bodyDestructureFacts(
  constant: TypingMetadata['localConstants'][number],
  sourceKey: string,
  params: TypingMetadata['propsParams'],
  typed: TypedNames,
): OperandFacts {
  const declared = typed.props.get(sourceKey) ?? UNKNOWN_FACTS
  const param = params.find(p => p.name === constant.name && (p.sourceName ?? p.name) === sourceKey)
  // No entry of its own: a binding without a default reads the prop itself.
  if (!param) return constant.parsed?.kind === 'member' ? declared : UNKNOWN_FACTS
  return destructuredFacts(declared, param.parsed, param.defaultValue !== undefined, typed)
}

/**
 * Type the props. With a props object (`function C(props)`), every default
 * a `propsParams` entry carries comes from a body destructure
 * (`const { label: text = 'x' } = props`): it types the local binding (a
 * local constant), never `props.<key>`, which keeps its declared facts. A
 * renamed body destructure (`sourceName`) never replaces the original
 * property's entry. Without one, the props are destructured bindings, read
 * bare and as `props.<key>`, and a default applies to both.
 */
function collectPropFacts(metadata: TypingMetadata, names: Map<string, OperandFacts>, props: Map<string, OperandFacts>): void {
  const propsObject = metadata.propsObjectName ?? null
  for (const param of metadata.propsParams) {
    const key = param.sourceName ?? param.name
    if (propsObject) {
      if (param.sourceName === undefined || !props.has(key)) props.set(key, declaredPropFacts(param))
      continue
    }
    const facts = boundPropFacts(param, { names, props, propsObject })
    props.set(key, facts)
    names.set(param.name, facts)
  }
}

/**
 * A signal's facts: its declared type or literal seed, and the nil its seed
 * is (`createSignal<number>()` and `createSignal<number | null>(null)` start
 * nil). The SSR read is the seed.
 */
function signalFacts(signal: TypingMetadata['signals'][number], typed: TypedNames): OperandFacts {
  const facts = storedValueFacts(declaredOrSeeded(signal.type, signal.parsed), signal.parsed, typed)
  if (signal.initialValue.trim() === '') return withNil(facts, 'undefined')
  const seed = factsOfLiteral(signal.parsed)
  return seed?.nil === undefined ? facts : withNil(facts, seed.nil === 'null' ? 'null' : 'undefined')
}

/** A signal, memo or local constant, with the facts its read proves given the names typed before it. */
interface StoredValue {
  readonly name: string
  readonly at: SourceLocation | undefined
  facts(typed: TypedNames): OperandFacts
}

/**
 * The component's signals, memos and local constants in declaration order,
 * so that each initializer reads the facts of the names declared before it
 * (a memo over a local constant, a constant over a memo). Values without a
 * location keep the order signals, memos, constants.
 */
function storedValuesInSourceOrder(metadata: TypingMetadata): StoredValue[] {
  const stored: StoredValue[] = [
    ...metadata.signals.map((signal): StoredValue => ({
      name: signal.getter,
      at: signal.loc,
      facts: typed => signalFacts(signal, typed),
    })),
    ...(metadata.memos ?? []).map((memo): StoredValue => ({
      name: memo.name,
      at: memo.loc,
      facts: typed => storedValueFacts(factsOfType(memo.type), memo.parsed, typed),
    })),
    ...(metadata.localConstants ?? []).map((constant): StoredValue => ({
      name: constant.name,
      at: constant.loc,
      facts: typed => constantFacts(constant, metadata.propsParams, typed),
    })),
  ]
  const line = (value: StoredValue) => value.at?.start.line ?? 0
  const column = (value: StoredValue) => value.at?.start.column ?? 0
  return stored.sort((a, b) => line(a) - line(b) || column(a) - column(b))
}

/**
 * Build the component's {@link OperandTyping} from its metadata. Bare names
 * hold signal getters, memos, local constants and (only when the props are
 * destructured) the props; `props.<key>` reads hold the props by their
 * caller-facing key. A stored value shadows a destructured prop of the same
 * name, and a later declaration an earlier one.
 *
 * Unlike `collectNumberValueNames` and the adapters' `collectStringValueNames`,
 * an optional prop without a default is not proven its declared type: an
 * omitted prop reads nil (`undefined`).
 */
export function collectOperandTyping(metadata: TypingMetadata, options: OperandTypingOptions = {}): OperandTyping {
  const names = new Map<string, OperandFacts>()
  const props = new Map<string, OperandFacts>()
  collectPropFacts(metadata, names, props)
  const typed: TypedNames = { names, props, propsObject: metadata.propsObjectName ?? null }
  for (const stored of storedValuesInSourceOrder(metadata)) names.set(stored.name, stored.facts(typed))
  const namedFields: NamedTypeFields =
    options.namedFields ?? (typeName => metadata.typeDefinitions?.find(td => td.name === typeName)?.properties)
  const settled = new Map<string, unknown>()
  for (const step of metadata.ssrSeedPlan?.steps ?? []) {
    if (step.kind === 'static' && step.serverRead && step.origin !== 'prop') {
      settled.set(step.name, step.encoding ? decodeUndefinedMembers(step.value) : step.value)
    }
  }
  return {
    at: scope => scopedTyping(scope, names, props, namedFields, settled, metadata),
  }
}

const PRIMITIVE_TYPE_NAMES = ['string', 'number', 'boolean'] as const

/** The `TypeInfo` of `facts` when every type they hold is a primitive or nil; null otherwise. */
function typeInfoOfPrimitiveFacts(facts: OperandFacts): TypeInfo | null {
  if (facts.types.has('object') || facts.types.has('unknown')) return null
  const nils = facts.nil === 'either' ? (['null', 'undefined'] as const) : facts.nil ? [facts.nil] : []
  const members = [...PRIMITIVE_TYPE_NAMES.filter(name => facts.types.has(name)), ...nils].map(
    (name): TypeInfo => ({ kind: 'primitive', raw: name, primitive: name }),
  )
  return members.length === 1 ? members[0] : { kind: 'union', raw: members.map(m => m.raw).join(' | '), unionTypes: members }
}

/**
 * `type`, the analyzer's type of a stored value, unless it is a primitive
 * that `facts`, what a read of the value proves, contradict: the type the
 * analyzer read off the last operand of `props.no ?? 'x'` is `string`, while
 * the value is `props.no` (a `boolean | string`) or the string. Then the
 * type the facts spell, or `unknown` when they hold a non-primitive.
 */
function typeProvenByFacts(type: TypeInfo, facts: OperandFacts): TypeInfo {
  if (type.kind !== 'primitive' || facts.types.has('unknown')) return type
  const declared = factsOfPrimitive(type.primitive)
  if ([...facts.types].every(t => t === 'nil' || declared.types.has(t))) return type
  return typeInfoOfPrimitiveFacts(facts) ?? { kind: 'unknown', raw: 'unknown' }
}

/**
 * `metadata` with the `type` of each signal and memo as a read of it proves
 * it ({@link typeProvenByFacts}), for a target that derives a typed field
 * from that type: a field typed by the last operand alone would coerce the
 * other operand's value into it. `metadata` itself when every type holds.
 */
export function withProvenStoredTypes<M extends TypingMetadata>(metadata: M): M {
  const typing = collectOperandTyping(metadata).at(BindingScope.EMPTY)
  const signals = metadata.signals.map(signal => {
    const type = typeProvenByFacts(signal.type, typing.name(signal.getter))
    return type === signal.type ? signal : { ...signal, type }
  })
  const memos = (metadata.memos ?? []).map(memo => {
    const type = typeProvenByFacts(memo.type, typing.name(memo.name))
    return type === memo.type ? memo : { ...memo, type }
  })
  const changed = signals.some((s, i) => s !== metadata.signals[i]) || memos.some((m, i) => m !== metadata.memos[i])
  return changed ? { ...metadata, signals, memos } : metadata
}

/** An {@link OperandTyping} proving nothing about any outer name; loop bindings still type. */
export const EMPTY_OPERAND_TYPING: OperandTyping = {
  at: scope => scopedTyping(scope, new Map(), new Map(), () => undefined),
}

function scopedTyping(
  scope: BindingScope,
  names: ReadonlyMap<string, OperandFacts>,
  props: ReadonlyMap<string, OperandFacts>,
  namedFields: NamedTypeFields,
  settled?: ReadonlyMap<string, unknown>,
  metadata?: TypingMetadata,
): ScopedOperandTyping {
  const typing: ScopedOperandTyping = {
    scope,
    name: name => {
      const hit = scope.lookup(name)
      return hit ? bindingFacts(hit.binding, [], namedFields) : (names.get(name) ?? UNKNOWN_FACTS)
    },
    prop: key => {
      // A binding named `props` reads its own member (#3693); in a component
      // whose props object has another name, an unbound `props` is nothing.
      if (scope.isBound(PROPS_OBJECT_IDENTIFIER)) return typing.path(PROPS_OBJECT_IDENTIFIER, [key])
      if (scope.propsObject !== PROPS_OBJECT_IDENTIFIER) return UNKNOWN_FACTS
      return props.get(key) ?? UNKNOWN_FACTS
    },
    path: (root, path) => {
      if (path.length === 0) return typing.name(root)
      // An outer name's typing covers the name itself, not a member of it.
      const hit = scope.lookup(root)
      return hit ? bindingFacts(hit.binding, path, namedFields) : UNKNOWN_FACTS
    },
    settledReadTypes: expr => settled?.size ? settledTextReadTypes(expr, scope, settled) : undefined,
    ...(metadata ? { metadata } : {}),
    enterCallback: params => scopedTyping(scope.enterCallback([...params]), names, props, namedFields, settled, metadata),
  }
  return typing
}

function settledTextReadTypes(
  expr: ParsedExpr,
  scope: BindingScope,
  settled: ReadonlyMap<string, unknown>,
): ReadonlySet<OperandType> | undefined {
  if (expr.kind !== 'identifier' && expr.kind !== 'member' && expr.kind !== 'index-access') return undefined
  const values = settledRead(expr, scope, settled)
  return values && new Set(values.map(settledValueType))
}

function settledValueType(value: unknown): OperandType {
  if (value === null || value === undefined) return 'nil'
  const type = typeof value
  return type === 'function' || type === 'symbol' || type === 'bigint' || type === 'undefined' ? 'unknown' : type
}

function distinctCandidates<T, U = unknown>(
  sources: readonly T[],
  collect: (source: T, add: (candidate: U) => void) => void,
): readonly U[] {
  const candidates = new Set<U>()
  const add = (candidate: U) => { candidates.add(candidate) }
  for (const source of sources) collect(source, add)
  return [...candidates]
}

/** Walk the same member/index reads regardless of what supplied the receiver.
 *  Undefined means the read is not settled; an undefined value is a candidate. */
function settledRead(expr: ParsedExpr, scope: BindingScope, settled: ReadonlyMap<string, unknown>): readonly unknown[] | undefined {
  if (expr.kind === 'identifier') {
    const binding = scope.lookup(expr.name)?.binding
    if (!binding && expr.name === 'undefined') return [undefined]
    return settledRowRead(binding?.rowRead, settled)
  }
  if (expr.kind === 'call' && expr.callee.kind === 'identifier' && expr.args.length === 0) {
    const name = expr.callee.name
    return !scope.isBound(name) && settled.has(name) ? [settled.get(name)] : undefined
  }
  if (expr.kind !== 'member' && expr.kind !== 'index-access') return undefined
  const values = settledRead(expr.object, scope, settled)
  if (!values) return undefined
  if (expr.kind === 'member') {
    return distinctCandidates(values, (value, add) => add(readSettledMember(value, expr.property)))
  }
  return readSettledIndices(values, expr.index, scope, settled)
}

function readSettledIndices(
  values: readonly unknown[],
  index: ParsedExpr,
  scope: BindingScope,
  settled: ReadonlyMap<string, unknown>,
): readonly unknown[] | undefined {
  const key = staticIndexKey(index)
  if (key !== null) {
    return distinctCandidates(values, (value, add) => add(readSettledMember(value, key)))
  }
  const keys = settledRead(index, scope, settled)
  if (keys && keys.every(key => key === null || typeof key !== 'object')) {
    const propertyKeys = distinctCandidates<unknown, string>(keys, (key, add) => add(String(key)))
    return distinctCandidates(values, (value, add) => {
      for (const propertyKey of propertyKeys) add(readSettledMember(value, propertyKey))
    })
  }
  // A dynamic key on a settled array can read an element, length, or a missing key.
  if (values.every(Array.isArray)) {
    return distinctCandidates(values, (items, add) => {
      for (const item of items) add(item)
      add(items.length)
      add(undefined)
    })
  }
  return undefined
}

function settledRowRead(
  row: ScopeBinding['rowRead'],
  settled: ReadonlyMap<string, unknown>,
): readonly unknown[] | undefined {
  if (!row) return undefined
  const arrays = settledRead(row.array, row.outside, settled)
  if (!arrays?.every(Array.isArray)) return undefined
  return distinctCandidates(arrays, (items: readonly unknown[], add) => {
    items.forEach(item => add(readSettledPath(item, row.segments)))
  })
}

function readSettledPath(value: unknown, segments: readonly RowPathSegment[]): unknown {
  return segments.reduce(
    (receiver, segment) => readSettledMember(receiver, segment.kind === 'field' ? segment.key : String(segment.index)),
    value,
  )
}

function readSettledMember(receiver: unknown, key: string): unknown {
  if (receiver == null || !Object.hasOwn(Object(receiver), key)) return undefined
  return (receiver as Record<string, unknown>)[key]
}

/** What a read of a loop / callback binding (and a field path below it) proves. */
function bindingFacts(binding: ScopeBinding, path: readonly string[], namedFields: NamedTypeFields): OperandFacts {
  if (path.length === 0 && binding.stringValue === true) return factsOf('string')
  if (path.length === 0 && binding.source === 'index') return { types: new Set<OperandType>(['number']), index: true }
  if (!binding.row) return UNKNOWN_FACTS
  const segments = [...binding.row.segments, ...path.map(key => ({ kind: 'field' as const, key, isIdent: true }))]
  return factsOfType(loopValueTypeAt(binding.row.itemType, segments, namedFields))
}

/**
 * An {@link OperandTyping}-shaped view over name tests, for the legacy
 * classifiers that take a callback instead of a typing (`isBooleanResultParsed`'s
 * `isBooleanName`). A name the test accepts is proven `type`; nothing else is.
 */
export function typingFromNameTest(
  type: 'boolean' | 'string' | 'number',
  test: ((name: string, componentProperty?: boolean) => boolean) | undefined,
): ScopedOperandTyping {
  const proven = factsOf(type)
  const typing: ScopedOperandTyping = {
    scope: BindingScope.EMPTY,
    name: name => (test?.(name) ? proven : UNKNOWN_FACTS),
    prop: key => (test?.(key, true) ? proven : UNKNOWN_FACTS),
    path: (root, path) => (path.length === 0 && test?.(root) ? proven : UNKNOWN_FACTS),
    enterCallback: () => typing,
  }
  return typing
}
