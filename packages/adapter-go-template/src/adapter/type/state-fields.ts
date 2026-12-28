/**
 * Signal and memo state fields: their Go field TYPE and their constructor
 * SEED, in one place (#3425).
 *
 * A `createSignal` / `createMemo` becomes a field on the `<Name>Props`
 * struct (`emitPropsDataFields`) and an initializer in `New<Name>Props`
 * (`generateNewPropsFunction`). The two must agree: the NaN fix (#3390)
 * needed `inferMemoType` and the memo seed to agree on `interface{}`, the
 * struct-field fix (#3419) needed the field, the constructor seed and the
 * child input to agree. So the decisions live here as free functions over a
 * {@link GoEmitContext}, and the struct generator and the constructor
 * generator both call them; a representation change is made once.
 *
 * - {@link getterFieldRepresentation} — a getter's Go type, seed and member reads.
 * - {@link collectPropFallbackVars} — the hoisted `props.X ?? N` locals the
 *   signal seed, the memo seed and the prop field share.
 * - {@link isNillableSeedSignal} — the #3323 nil-preserving seed shape both
 *   the field type and the seed consult.
 */

import type { ComponentIR, ParsedExpr, ParsedStatement, TypeInfo, JsSourceText } from '@barefootjs/jsx'
import { asCallbackMethodCall, freeIdentifiers, hasComputedDefault, isElidedFactoryGetter, isStringConcatBinary, staticIndexKey } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { resolveSignalParsedThroughSeedPlan } from '../lib/compile-state.ts'
import { structFieldsFor } from './struct-decls.ts'
import { GO_KEYWORDS, capitalizeFieldName, toJsonTag } from '../lib/go-naming.ts'
import { SCALAR_ROW_GO_TYPES } from '../lib/constants.ts'
import type { PropFallbackVar } from '../lib/types.ts'
import { propsFieldName } from '../lib/props-field-names.ts'
import { findNestedComponents } from '../analysis/component-tree.ts'
import { isBooleanMemo, isListFilterMemo, isStringTernaryMemo } from '../memo/memo-type.ts'
import { resolveBlockBodyMemoModuleConst } from '../memo/memo-value.ts'
import { computeMemoInitialValue, computeMemoInitialValueOrNull, evaluatedAsGoType, isIntegerValued } from '../memo/memo-compute.ts'
import { getterCallName, memoSeedRepresentation } from '../memo/memo-seed-shape.ts'
import { NULLISH_SCALAR_GO_TYPES, bareSeedPropName, buildPropTypeOverrides, defaultedBindingGo, propLiteralDefaultGo, resolvePropGoType, seedPassthroughPropName } from '../props/prop-types.ts'
import { isMathMinMax, propMemberSeedGoType, resolvePropMemberSeed } from '../value/prop-member-seed.ts'
import { convertInitialValue, seedFallbackVar } from '../value/value-lowering.ts'
import { aggregateSeed, constructorSeed, destinationGoType, finishConstructorSeed, isSourceMapField, seedMember, settledAggregate, staticGoLiteral, staticSeedStep, type ConstructorDestination, type SeedShape } from '../value/static-constructor-value.ts'
import { typeInfoToGo } from './type-codegen.ts'

/** The minimal signal shape these decisions read (the IR's `SignalInfo` is not exported). */
export interface StateSignal {
  getter: string
  initialValue: JsSourceText
  type: TypeInfo
  parsed?: ParsedExpr
}

/** The minimal props-param shape these decisions read. */
export interface StatePropParam {
  name: string
  type: TypeInfo
  defaultValue?: string
  parsed?: ParsedExpr
  optional?: boolean
}

/** The minimal memo shape `inferMemoType` reads. */
export interface StateMemo {
  name: string
  computation: JsSourceText
  type: TypeInfo
  deps: string[]
  bodyIsTemplateLiteral?: boolean
  parsed?: ParsedExpr
  parsedBlock?: ParsedStatement[]
}

/**
 * A nullable signal seeded whole from a prop flipped to `interface{}` for it
 * (#3323), or one whose seed reaches such props through a ternary branch or a
 * logical operand (`absentPropSeedSignals`, #3567).
 */
export function isNillableSeedSignal(ctx: GoEmitContext, signal: { getter?: string; parsed?: ParsedExpr }): boolean {
  if (signal.getter !== undefined && ctx.state.absentPropSeedSignals.has(signal.getter)) return true
  const name = bareSeedPropName(ctx, signal.parsed)
  return name !== null && ctx.state.nullableSignalSeedPropNames.has(name)
}

/**
 * The Go type of a signal's Props-struct field, decided in this order:
 *
 * 1. A synthesised struct type wins outright — the signal is an untyped
 *    object array we gave a concrete element type.
 * 2. A signal seeded from a member of an object-typed prop
 *    (`createSignal(initial.items)`) takes the Go type of the Input field
 *    path its seed reads (`in.Initial.Items`), so the baked value is always
 *    assignable to it.
 * 3. Seeded whole from an optional prop flipped to `interface{}` so the
 *    signal stays nil when the caller omits it (#3323).
 * 4. Seeded from a prop: the "prop type wins" heuristic helps when the
 *    signal infer is less specific than the prop (e.g. `createSignal(
 *    props.todos)` wants `[]Todo`, not `interface{}`). It HURTS when the
 *    initial expression transforms the prop type — `createSignal(
 *    (props.todos ?? []).length)` is a `number`, not the prop's `[]Todo`.
 *    So a specific signal type overrides a less-specific prop type in
 *    either direction, and `.length` / `.some()` / `.every()` chains land
 *    on their actual Go type.
 * 5. Otherwise the signal's own inferred type.
 *
 * `concreteDest` skips step 3: the type a concrete child Input field takes
 * the signal's value as, where nil cannot be stored (#3569 review).
 */
export function signalFieldGoType(
  ctx: GoEmitContext,
  signal: StateSignal,
  propsParamMap: ReadonlyMap<string, StatePropParam>,
  concreteDest = false,
): string {
  const synthType = ctx.state.synthStructTypes.get(signal.getter)
  if (synthType) return typeInfoToGo(ctx, synthType)
  const memberSeedType = propMemberSeedGoType(ctx, signal)
  if (memberSeedType) return memberSeedType
  if (!concreteDest && isNillableSeedSignal(ctx, signal)) return 'interface{}'
  const referencedProp = seedingProp(ctx, signal, propsParamMap)
  const signalGoType = typeInfoToGo(ctx, signal.type, signal.initialValue, signal.parsed)
  if (!referencedProp) {
    return signalGoType === 'interface{}' ? numericArithmeticSeedGoType(ctx, signal.parsed, propsParamMap) ?? signalGoType : signalGoType
  }
  const propGoType = typeInfoToGo(ctx, referencedProp.type, referencedProp.defaultValue, referencedProp.parsed)
  if (propGoType.includes('interface{}')) return signalGoType
  // Both sides resolved but disagree — trust the signal's inferred shape
  // (based on the literal expression text, including the trailing accessor).
  if (!signalGoType.includes('interface{}') && signalGoType !== propGoType) return signalGoType
  return propGoType
}

/**
 * The Go number type of an arithmetic seed over numeric props and literals
 * (`props.n * 2`, `n - 1`), so its evaluated value (#3519) is stored as a
 * `float64` rather than an `interface{}`. Null for any other seed. `+`
 * (which may concatenate), `/` (a fraction) and `%` (`NaN` for a zero
 * divisor) are left untyped.
 */
function numericArithmeticSeedGoType(
  ctx: GoEmitContext,
  parsed: ParsedExpr | undefined,
  propsParamMap: ReadonlyMap<string, StatePropParam>,
): 'float64' | null {
  const leaf = (e: ParsedExpr): boolean => {
    // A defaulted optional prop (`props.n ?? 1`), whose field is nillable
    // for the `??` (#3532), is a number when both sides are.
    if (e.kind === 'logical' && e.op === '??') return leaf(e.left) && leaf(e.right)
    if (e.kind === 'literal') return typeof e.value === 'number'
    const name =
      e.kind === 'identifier' ? e.name :
      e.kind === 'member' && e.object.kind === 'identifier' && e.object.name === ctx.state.propsObjectName ? e.property :
      null
    const prop = name === null ? undefined : propsParamMap.get(name)
    if (!prop) return false
    // The prop's resolved field type, a signal's override included.
    const goType = ctx.state.propTypeOverrides.get(prop.name) ?? typeInfoToGo(ctx, prop.type, prop.defaultValue, prop.parsed)
    return goType === 'float64'
  }
  const visit = (e: ParsedExpr): boolean => {
    if (e.kind === 'binary' && (e.op === '*' || e.op === '-')) return visit(e.left) && visit(e.right)
    // `Math.max` / `Math.min` over numbers is a number (#3540).
    if (isMathMinMax(e)) return e.args.length > 0 && e.args.every(visit)
    return leaf(e)
  }
  if (!parsed || (parsed.kind !== 'binary' && !isMathMinMax(parsed)) || !visit(parsed)) return null
  return 'float64'
}

/**
 * The prop a signal's initial value reads — `props.X` / a destructured `x`
 * by name, or through the `props.X ?? …` / `x ?? …` seed shape — else
 * undefined.
 */
function seedingProp(
  ctx: GoEmitContext,
  signal: StateSignal,
  propsParamMap: ReadonlyMap<string, StatePropParam>,
): StatePropParam | undefined {
  const direct = propsParamMap.get(signal.initialValue)
  if (direct) return direct
  const propName = seedPassthroughPropName(ctx, signal.parsed)
  return propName ? propsParamMap.get(propName) : undefined
}

/**
 * Whether `parsed` is a non-empty array literal of string/number literals
 * (a negated number included): rows that carry their bare value.
 */
export function isPrimitiveLiteralArray(parsed: ParsedExpr | undefined): boolean {
  if (parsed?.kind !== 'array-literal' || parsed.elements.length === 0) return false
  return parsed.elements.every(el =>
    (el.kind === 'literal' && (el.literalType === 'string' || el.literalType === 'number')) ||
    (el.kind === 'unary' && el.op === '-' && el.argument.kind === 'literal' && el.argument.literalType === 'number'),
  )
}

/**
 * How the constructor builds the forwarded-children rows of a loop over an
 * array signal (`rows().map(…)`): it ranges over the signal's own seed,
 * typed as the signal's Props field (`sliceGoType`, `signalFieldGoType`),
 * and each row is either a generated struct whose fields the wrapper copies
 * (`itemType`) or a scalar carried bare on `BfLoopItem`. The wrapper's
 * datum fields, its `BfLoopItem`, the template's scalar-row reads and the
 * constructor's rows all read this one answer.
 *
 * The row type is checked against the field type the seed actually
 * produces: the element type of the synthesized struct, of a prop-member
 * seed's field path (`initial.items`), of the signal's declared type, or of
 * the array prop seeding it must spell `sliceGoType`'s element. Null when
 * none does (an `interface{}` field of a computed seed, an untyped row): the
 * constructor then builds no rows, so no wrapper reads a field it lacks.
 */
export function signalLoopRows(
  ctx: GoEmitContext,
  signal: StateSignal,
  propsParams: readonly StatePropParam[],
): { sliceGoType: string; itemType: TypeInfo; scalar: boolean } | null {
  const propsParamMap = new Map(propsParams.map(p => [p.name, p]))
  const sliceGoType = getterFieldRepresentation(ctx, signal.getter)?.goType
  if (!sliceGoType) return null
  const memberSeed = resolvePropMemberSeed(ctx, signal.parsed, ctx.state.currentPropsParams)
  const candidates = [
    ctx.state.synthStructTypes.get(signal.getter)?.elementType,
    memberSeed?.kind === 'resolved' ? memberSeed.type.elementType : undefined,
    signal.type?.elementType,
    seedingProp(ctx, signal, propsParamMap)?.type?.elementType,
  ]
  for (const element of candidates) {
    if (!element) continue
    // A primitive element whose field stays boxed (`number[]` is
    // `[]interface{}`, #3310) is still a scalar row.
    if (sliceGoType === '[]interface{}' && element.kind === 'primitive') return { sliceGoType, itemType: element, scalar: true }
    const goName = typeInfoToGo(ctx, element)
    if (`[]${goName}` !== sliceGoType) continue
    if (ctx.state.localStructFields.has(goName)) return { sliceGoType, itemType: { kind: 'interface', raw: goName }, scalar: false }
    if (SCALAR_ROW_GO_TYPES.has(goName)) return { sliceGoType, itemType: element, scalar: true }
  }
  // An untyped primitive-literal seed (`createSignal(['x', 'y'])`) is a
  // `[]interface{}` field of scalars.
  if (sliceGoType === '[]interface{}' && isPrimitiveLiteralArray(resolveSignalParsedThroughSeedPlan(ctx.state, signal))) {
    return { sliceGoType, itemType: { kind: 'unknown', raw: 'unknown' }, scalar: true }
  }
  return null
}

/**
 * A memo's arithmetic body (`*`, `/`, `+`, `-`) is a number when one of its
 * dependency signals is number-typed, either through the prop that seeds it
 * or through its own inferred type. A body that is a string concatenation
 * (`'a=' + a()`, the shared `isStringConcatBinary` decision) is a string
 * whatever its operands.
 */
function isNumericArithmeticMemo(
  ctx: GoEmitContext,
  memo: StateMemo,
  signals: StateSignal[],
  propsParamMap: Map<string, StatePropParam>,
): boolean {
  const c = memo.computation
  if (!c.includes('*') && !c.includes('/') && !c.includes('+') && !c.includes('-')) return false
  const body = memo.parsed
  if (body?.kind === 'binary' &&
      isStringConcatBinary(body.op, body.left, body.right, n => ctx.state.stringValueNames.has(n))) {
    return false
  }
  for (const dep of memo.deps) {
    const signal = signals.find(s => s.getter === dep)
    if (!signal) continue
    const referencedProp = seedingProp(ctx, signal, propsParamMap)
    if (referencedProp) {
      const propType = typeInfoToGo(ctx, referencedProp.type, referencedProp.defaultValue, referencedProp.parsed)
      if (propType === 'int' || propType === 'float64') return true
    }
    const signalType = propMemberSeedGoType(ctx, signal) ??
      typeInfoToGo(ctx, signal.type, signal.initialValue, signal.parsed)
    if (signalType === 'int' || signalType === 'float64') return true
  }
  return false
}

/**
 * The Go type of a memo's Props-struct field (and so the zero value its
 * constructor seed falls back to), decided in this order:
 *
 * 1. A LIST-valued `.filter(arrow)` memo (#2075 — the blog PostList
 *    `visible` shape) is a slice of the receiver's boxed elements, not a
 *    scalar. Decided FIRST, ahead of the memo's declared `type` and every
 *    other heuristic: the analyzer's simple per-memo type inference doesn't
 *    model `.filter`'s predicate shape and can land on a bogus primitive
 *    (observed: `boolean`, from the predicate's own `!`/`||` structure),
 *    which would otherwise sail through the `typeInfoToGo(memo.type) ===
 *    'interface{}'` gates below unchallenged. `bf.FilterEval` (the SSR
 *    constructor lowering, memo-compute.ts) returns `[]any`; the template's
 *    `range` / reflective field access handle the boxed elements the same
 *    way it already handles other `interface{}`-typed slices.
 * 2. A template-literal memo always produces a string. Decided before the
 *    arithmetic heuristic so a class-string `/` (e.g. `ring-ring/50`)
 *    doesn't trip it into `int`. The analyzer classified the body shape
 *    from the arrow AST (`MemoInfo.bodyIsTemplateLiteral`).
 * 3. Arithmetic whose SSR result is `NaN` (#3390) needs a field that can
 *    hold a float64 NaN.
 * 4. The shared arithmetic runtime returns an integer or float as needed;
 *    keep its boxed result rather than truncating it to an int field.
 * 5. Arithmetic over a number-typed dependency signal → `float64`.
 * 6. A string-literal-branch ternary memo (`directionClasses`) is a string
 *    even though its condition has `===`. Decided before the boolean
 *    heuristic so it's typed `string` (zero value `""`), not `interface{}`
 *    (whose nil zero renders `<nil>`).
 * 7. Boolean memo: a comparison/negation/ternary whose dependency signals
 *    are all boolean (`isChecked = isControlled() ? controlledChecked() :
 *    internalChecked()`). Inferring `bool` makes the field render `false`
 *    (not the int `0`) for `aria-checked={isChecked()}`. Only fires when
 *    the declared memo type is unknown so an explicitly-typed memo still
 *    wins.
 * 8. Block-body memo returning a module-const array: the constant's array
 *    type instead of the memo's generic `object`.
 * 9. The memo's declared type. A `number` memo whose body is an integer
 *    whatever its inputs (`items().length`, `isIntegerValued`) keeps the
 *    `int` its Go value (`bf.Length`) has.
 */
function inferMemoType(
  ctx: GoEmitContext,
  memo: StateMemo,
  signals: StateSignal[],
  propsParamMap: Map<string, StatePropParam>,
): string {
  if (isListFilterMemo(memo)) return '[]any'
  if (memo.parsed?.kind === 'array-method' && memo.parsed.method === 'slice') return 'interface{}'
  if (memo.bodyIsTemplateLiteral) return templateLiteralMemoGoType(ctx, memo)
  // A NaN or boxed-arithmetic seed: the same classification the constructor
  // seed is emitted from (memo-seed-shape.ts), so the two agree.
  if (memoSeedRepresentation(ctx, memo.parsed, signals, [...propsParamMap.values()]) !== null) return 'interface{}'
  if (isNumericArithmeticMemo(ctx, memo, signals, propsParamMap)) return 'float64'
  const declaredIsUnknown = typeInfoToGo(ctx, memo.type) === 'interface{}'
  if (declaredIsUnknown && isStringTernaryMemo(ctx, memo.parsed)) return 'string'
  if (declaredIsUnknown && isBooleanMemo(ctx, memo, signals, propsParamMap)) return 'bool'
  const blockReturn = resolveBlockBodyMemoModuleConst(ctx, memo, signals)
  if (blockReturn?.constType?.kind === 'array') {
    return typeInfoToGo(ctx, blockReturn.constType)
  }
  const declared = staticBlockMemoGoType(ctx, memo) ?? typeInfoToGo(ctx, memo.type)
  if (declared === 'float64' && memo.parsed && isIntegerValued(memo.parsed)) return 'int'
  return declared
}

type GetterField = {
  name: string
  goType: string
  shape: SeedShape | undefined
  /** Undefined for legacy lowering and null when the settled value cannot be stored. */
  aggregate: ReturnType<typeof settledAggregate>
  signal?: ComponentIR['metadata']['signals'][number]
  seed: (fallbacks: ReadonlyMap<string, PropFallbackVar>, record?: boolean) => string | null
  forward: (
    fallbacks: ReadonlyMap<string, PropFallbackVar>,
    destination: ConstructorDestination,
    keepsNil: boolean,
  ) => string | null
}

/** Resolve the stored field once, following identity memos to the value they share. */
export function getterFieldRepresentation(ctx: GoEmitContext, getter: string): GetterField | null {
  const name = ctx.state.getterAliases.get(getter) ?? getter
  const field = resolveGetterField(ctx, name)
  if (!field || field.name === name) return field
  return {
    ...field,
    seed(fallbacks, record = false) {
      const before = ctx.state.errors.length
      const value = field.seed(fallbacks)
      const step = ctx.state.seedStep('memo', name)
      if (!step || (step.kind !== 'static' && step.kind !== 'derived')) return value
      return finishConstructorSeed(ctx, step, value, before, record, 'getter alias')
    },
  }
}

function resolveGetterField(ctx: GoEmitContext, getter: string): GetterField | null {
  const seen = new Set<string>()
  let name = getter
  while (!seen.has(name)) {
    seen.add(name)
    const signal = ctx.state.currentSignals.find(signal => signal.getter === name)
    if (signal) {
      return signal.envReader || isElidedFactoryGetter(signal) ? null : signalFieldRepresentation(ctx, signal)
    }
    const memo = ctx.state.currentMemos.find(memo => memo.name === name)
    if (!memo) return null
    const dep = memo.parsed && getterCallName(memo.parsed)
    if (!dep) return memoFieldRepresentation(ctx, memo)
    const source = ctx.state.getterAliases.get(dep) ?? dep
    if (!isStateGetter(ctx, source)) return memoFieldRepresentation(ctx, memo)
    name = source
  }
  return null
}

export function loopGetterField(ctx: GoEmitContext, array: ParsedExpr | undefined): GetterField | null {
  const getter = array && getterCallName(array)
  return getter ? getterFieldRepresentation(ctx, getter) : null
}

function isStateGetter(ctx: GoEmitContext, name: string): boolean {
  return ctx.state.currentSignals.some(signal => signal.getter === name && !signal.envReader) ||
    ctx.state.currentMemos.some(memo => memo.name === name)
}

function stateProps(ctx: GoEmitContext): Map<string, StatePropParam> {
  return new Map(ctx.state.currentPropsParams.map(prop => [prop.name, prop]))
}

function signalFieldRepresentation(ctx: GoEmitContext, signal: NonNullable<GetterField['signal']>): GetterField {
  const props = ctx.state.currentPropsParams
  const goType = signalFieldGoType(ctx, signal, stateProps(ctx))
  const step = staticSeedStep(ctx, 'signal', signal.getter)
  const destination = { kind: 'field', goType } as const
  const aggregate = settledAggregate(ctx, step, destination)
  const legacyMap = isSourceMapField(goType) && signal.parsed?.kind === 'object-literal'
  const emptyArray = aggregate?.shape.kind === 'array' && aggregate.shape.element === undefined
  return {
    name: signal.getter,
    goType: aggregate?.goType ?? goType,
    signal,
    shape: aggregate?.shape ?? (legacyMap ? { kind: 'map' } : undefined),
    aggregate,
    seed: (fallbacks, record = false) => step && aggregate !== undefined && !emptyArray
      ? aggregateSeed(ctx, step, goType, aggregate, record)
      : signalConstructorSeed(ctx, signal, props, fallbacks, destination, { nillable: true, record }),
    forward: (fallbacks, target, keepsNil) => aggregate !== undefined
      ? forwardAggregate(ctx, step, destination, aggregate, target)
      : signalConstructorSeed(ctx, signal, props, fallbacks, target, { nillable: keepsNil, bakeType: signal.type }),
  }
}

function memoFieldRepresentation(ctx: GoEmitContext, memo: ComponentIR['metadata']['memos'][number]): GetterField {
  const { currentSignals: signals, currentPropsParams: props } = ctx.state
  const goType = inferMemoType(ctx, memo, signals, stateProps(ctx))
  const step = staticSeedStep(ctx, 'memo', memo.name)
  const destination = { kind: 'field', goType } as const
  const aggregate = settledAggregate(ctx, step, destination)
  return {
    name: memo.name,
    goType: aggregate?.goType ?? goType,
    shape: aggregate?.shape,
    aggregate,
    seed: (fallbacks, record = false) => asTypedRows(ctx, memo, step && aggregate !== undefined
      ? aggregateSeed(ctx, step, goType, aggregate, record)
      : constructorSeed(ctx, 'memo', memo.name, destination, onDrop =>
        computeMemoInitialValue(ctx, memo, signals, props, fallbacks, goType, onDrop), { record, fallbacks, preferStatic: memo.parsedBlock !== undefined })),
    forward: (fallbacks, target) => aggregate !== undefined
      ? forwardAggregate(ctx, step, destination, aggregate, target)
      : ctx.state.hoistedMemoLocals.get(memo.name) ??
        constructorSeed(ctx, 'memo', memo.name, target, () =>
          computeMemoInitialValueOrNull(ctx, memo, signals, props, fallbacks, new Set([memo.name]), target),
        { record: false, fallbacks, preferStatic: memo.parsedBlock !== undefined }),
  }
}

/** The JS literal type each row field type holds with nothing lost. */
const LOSSLESS_ROW_FIELD_TYPES: ReadonlyMap<string, string> = new Map([
  ['string', 'string'], ['bool', 'boolean'], ['int', 'number'], ['float64', 'number'],
])

/**
 * The value of a `.filter()` / `.slice()` memo over rows written as literals,
 * with those rows as their Go struct. The evaluator builds them as maps keyed
 * by the source spelling (`id`), which the template's field reads (`.ID`)
 * miss. The memo is computed over the maps, so only the result is converted.
 *
 * `bf.Coerce` converts through JSON, so this is limited to rows the compiler
 * can read in full: a Go caller's rows may hold a `NaN`, which JSON cannot,
 * and are structs already. Each row's keys must also be the struct's JSON
 * tags in the struct's order, or `JSON.stringify` and a spread of a row would
 * change.
 */
function asTypedRows(ctx: GoEmitContext, memo: ComponentIR['metadata']['memos'][number], value: string | null): string | null {
  if (value === null || value === 'nil') return value
  const rowType = memoSourceRowType(ctx, ctx.state.declaredMemos.find(m => m.name === memo.name)?.parsed)
  return rowType ? `bf.ToSlice(bf.Coerce([]${rowType}{}, ${value}))` : value
}

function memoSourceRowType(ctx: GoEmitContext, body: ParsedExpr | undefined): string | null {
  if (!body) return null
  const source = asCallbackMethodCall(body)?.method === 'filter'
    ? asCallbackMethodCall(body)!.object
    : body.kind === 'array-method' && body.method === 'slice' ? body.object : null
  const rows = source && literalRows(ctx, source)
  if (!rows) return null
  const rowType = rows.goType.match(/^\[\](\w+)$/)?.[1]
  const definition = ctx.state.currentTypeDefinitions.find(td => td.name === rowType)
  if (!rowType || !definition) return null
  const fields = structFieldsFor(ctx, rowType, definition)
  return fields?.length && rows.elements.every(row => isStructShapedRow(row, fields)) ? rowType : null
}

/** Whether `row` is an object literal that `fields`' struct reproduces key for key. */
function isStructShapedRow(row: ParsedExpr, fields: NonNullable<ReturnType<typeof structFieldsFor>>): boolean {
  return row.kind === 'object-literal' && row.properties.length === fields.length &&
    fields.every((field, i) => {
      const prop = row.properties[i]
      return prop.kind !== 'spread' && prop.key === field.tsName && toJsonTag(prop.key) === prop.key &&
        prop.value.kind === 'literal' && typeof prop.value.value === LOSSLESS_ROW_FIELD_TYPES.get(field.goType) &&
        (typeof prop.value.value !== 'number' || Number.isFinite(prop.value.value))
    })
}

/**
 * The array literal behind a module const, or behind a signal seeded with one
 * or with such a const, with the Go type the source declares. Null for any
 * other source, a prop above all.
 */
function literalRows(ctx: GoEmitContext, source: ParsedExpr): { goType: string; elements: readonly ParsedExpr[] } | null {
  const getter = getterCallName(source)
  if (!getter) {
    const constant = moduleConst(ctx, source)
    return constant?.type && constant.parsed?.kind === 'array-literal'
      ? { goType: typeInfoToGo(ctx, constant.type), elements: constant.parsed.elements }
      : null
  }
  const signal = ctx.state.currentSignals.find(s => s.getter === getter)
  if (!signal?.parsed) return null
  const seed = moduleConst(ctx, signal.parsed)?.parsed ?? signal.parsed
  return seed.kind === 'array-literal'
    ? { goType: signalFieldGoType(ctx, signal, stateProps(ctx)), elements: seed.elements }
    : null
}

/** The module const `expr` names, unless a prop or a local const shares the name. */
function moduleConst(ctx: GoEmitContext, expr: ParsedExpr) {
  if (expr.kind !== 'identifier') return undefined
  // A destructured prop binds its own name; `props.x` leaves `x` to the module.
  if (!ctx.state.propsObjectName && ctx.state.currentPropsParams.some(p => p.name === expr.name)) return undefined
  const named = ctx.state.localConstants.filter(c => c.name === expr.name)
  return named.length === 1 && named[0].isModule ? named[0] : undefined
}

/** Re-encode a represented aggregate for the child's distinct Input storage. */
function forwardAggregate(
  ctx: GoEmitContext,
  step: ReturnType<typeof staticSeedStep>,
  source: Extract<ConstructorDestination, { kind: 'field' }>,
  value: Exclude<ReturnType<typeof settledAggregate>, undefined>,
  target: ConstructorDestination,
): string | null {
  if (!value) return null
  if (target.kind === 'field' && target.goType === source.goType) return value.literal
  return settledAggregate(ctx, step, target)?.literal ?? null
}

/** The constructor value of a literal-key read through a represented getter. */
export function forwardSettledMember(
  ctx: GoEmitContext,
  expr: ParsedExpr,
  destination: ConstructorDestination,
): string | null | undefined {
  if (expr.kind !== 'member' && expr.kind !== 'index-access') return undefined
  const projected = projectSettledValue(ctx, expr)
  if (!projected || destination.kind === 'arithmetic') return undefined
  return staticGoLiteral(ctx, projected.value, destination.goType, destination.kind === 'child-input' ? destination : undefined)
}

function projectSettledValue(
  ctx: GoEmitContext,
  expr: ParsedExpr,
): { value: unknown; shape: SeedShape } | undefined {
  const getter = getterCallName(expr)
  if (getter !== null) return getterFieldRepresentation(ctx, getter)?.aggregate ?? undefined
  if (expr.kind !== 'member' && expr.kind !== 'index-access') return undefined
  const key = expr.kind === 'member' ? expr.property : staticIndexKey(expr.index)
  if (key === null) return undefined
  const parent = projectSettledValue(ctx, expr.object)
  if (!parent || typeof parent.value !== 'object' || parent.value === null || !Object.hasOwn(parent.value, key)) return undefined
  const shape = seedMember(parent.shape, key)
  const value = (parent.value as Record<string, unknown>)[key]
  return shape ? { value, shape } : undefined
}

function templateLiteralMemoGoType(ctx: GoEmitContext, memo: StateMemo): string {
  const seed = staticSeedStep(ctx, 'memo', memo.name)
  // A block can return null before it reaches its template-literal return.
  if (seed?.serverRead && seed.value === null && typeInfoToGo(ctx, memo.type) === 'interface{}') return 'interface{}'
  return 'string'
}

function staticBlockMemoGoType(ctx: GoEmitContext, memo: StateMemo): string | null {
  // The analyzer's untyped block placeholder comes from the opening brace,
  // not the returned value. A settled scalar can give it a concrete type.
  if (memo.parsed || !memo.parsedBlock || memo.type.kind !== 'object' || memo.type.raw !== 'object') return null
  const seed = staticSeedStep(ctx, 'memo', memo.name)
  if (!seed?.serverRead) return null
  switch (typeof seed.value) {
    case 'string': return 'string'
    case 'number': return 'float64'
    case 'boolean': return 'bool'
    default: return null
  }
}

/**
 * The constructor locals a hoisted prop fallback must not reuse: `scopeID`
 * and every loop site's rows local (`allocateRowsFields`).
 */
function constructorRowsLocals(ctx: GoEmitContext, ir: ComponentIR): Set<string> {
  const taken = new Set(['scopeID'])
  for (const nested of findNestedComponents(ir.root)) {
    taken.add(`${nested.name.charAt(0).toLowerCase()}${nested.name.slice(1)}s`)
  }
  for (const { varName } of ctx.state.rowsFields.values()) taken.add(varName)
  return taken
}

/**
 * Walk signals to collect prop fallbacks: `createSignal(props.X ?? N)`
 * hoists `N` as a local so the signal, any derived memo, and a prop field the
 * signal shares ({@link sharedFieldFallbackVar}) share one fallback-applied
 * value. The first seed per prop wins; a later seed with another fallback is
 * evaluated instead of reusing it (#3577). Skips props that already have a
 * destructure-side default (`{ X = N }`) or signals whose fallback resolves
 * to the type's Go zero value (no-op).
 */
export function collectPropFallbackVars(ctx: GoEmitContext, ir: ComponentIR): Map<string, PropFallbackVar> {
  const result = new Map<string, PropFallbackVar>()
  const localTaken = constructorRowsLocals(ctx, ir)

  const propTypeOverrides = buildPropTypeOverrides(ctx, ir)
  for (const signal of ir.metadata.signals) {
    const resolvedParsed = resolveSignalParsedThroughSeedPlan(ctx.state, signal)
    let match = ctx.extractPropFallbackFromParsed(resolvedParsed)
    // #2683: the idempotent fold above declines a non-idempotent
    // derivation (`(props.count ?? 1) * 2`) at the top level. When that
    // signal's Go field name COLLIDES with the prop's own field — the
    // exact condition under which the props-field loop would otherwise
    // silently drop the derivation and emit the raw prop instead — fall
    // back to the collision-derivation matcher so the coalesced value
    // still gets hoisted; the props-field loop composes the surrounding
    // arithmetic back on top of it (`collisionWrap`). Gated strictly on the
    // collision so a differently-named signal deriving from the same prop
    // (not colliding) is untouched — that path's own dedicated field keeps
    // today's behavior byte-for-byte.
    let collisionWrap: { operator: string; operand: string } | undefined
    if (!match) {
      const collision = ctx.extractCollisionDerivation(resolvedParsed)
      if (collision) {
        const collisionParam = ir.metadata.propsParams.find(p => p.name === collision.propName)
        const collisionField = collisionParam
          ? capitalizeFieldName(collisionParam.sourceName ?? collision.propName)
          : null
        if (collisionField && capitalizeFieldName(signal.getter) === collisionField) {
          match = { propName: collision.propName, goFallback: collision.goFallback }
          collisionWrap = { operator: collision.operator, operand: collision.operand }
        }
      }
    }
    if (!match) continue
    if (!hoistsFallbackVar(ctx, ir, signal, match.propName, result)) continue
    const param = ir.metadata.propsParams.find(p => p.name === match.propName)
    if (!param) continue
    // A destructure default already wins via applyGoFallback.
    if (propLiteralDefaultGo(param) !== null) continue
    // `PropFallbackVar.fieldName` is read off the INPUT struct (every
    // consumer does `in.${fieldName}`, #2525) — caller-facing, not
    // `match.propName`'s local binding.
    const fieldName = capitalizeFieldName(param.sourceName ?? match.propName)
    // A `??`-consumed optional scalar lowered to `interface{}` (#2248) —
    // detected off the SAME `resolvePropGoType` pipeline the struct
    // generators use, so this can't drift from the emitted field type. The
    // concrete pre-flip type is what the hoisted local materializes as.
    const concreteType = propTypeOverrides.get(param.name) ?? typeInfoToGo(ctx, param.type, param.defaultValue, param.parsed)
    const boxedField = resolvePropGoType(ctx, param, propTypeOverrides) === 'interface{}'
    const nullishLowered = NULLISH_SCALAR_GO_TYPES.has(concreteType) && boxedField
    const zeroLiteral = fallbackZeroLiteral(match.goFallback)
    if (zeroLiteral === null) continue
    // Zero-equivalent fallback is a no-op against the Go zero value
    // (`?? 0`, `?? ''`, `?? false`, `?? 0.0`). Compare against the computed
    // zeroLiteral so spelling variants like `0.0` collapse to the same skip
    // as `0`.
    //
    // NOT a no-op for a prop held in an `interface{}` field, where an absent
    // prop is nil, not the zero value. A nillable-lowered prop (#2248): the
    // typed hoisted local is what downstream consumers (`Count: size`, memo
    // env maps) assign from — a nil interface into a concrete field is a
    // compile error. A boxed mixed-union prop (#3789): the signal would
    // hold the nil where JS holds the fallback (`props.x ?? false`).
    if (!boxedField) {
      if (match.goFallback === zeroLiteral) continue
      if (zeroLiteral === '0' && Number(match.goFallback) === 0) continue
    }
    // The JSX-side identifier is the natural local name; suffix with `_` if it
    // collides with a Go keyword or a local we already emit.
    let varName = match.propName
    while (localTaken.has(varName) || GO_KEYWORDS.has(varName)) {
      varName += '_'
    }
    localTaken.add(varName)
    result.set(match.propName, {
      varName,
      fieldName,
      goFallback: match.goFallback,
      zeroLiteral,
      ...fallbackLocalRepresentation(nullishLowered, boxedField, concreteType),
      ...(collisionWrap ? { collisionWrap } : {}),
    })
  }
  return result
}

/**
 * How a hoisted fallback local holds the value of an `interface{}` prop
 * field: as the concrete scalar a nillable-lowered prop asserts to
 * (`assertType`, #2248), or `boxed` as the JS value itself (#3789). Neither
 * for a concrete field, whose zero value stands for an absent prop.
 */
function fallbackLocalRepresentation(
  nullishLowered: boolean,
  boxedField: boolean,
  concreteType: string,
): Pick<PropFallbackVar, 'assertType' | 'boxed'> {
  if (nullishLowered) return { assertType: concreteType }
  return boxedField ? { boxed: true } : {}
}

/**
 * Whether `signal`'s `props.X ?? N` seed hoists the local for `propName`:
 * no earlier seed hoisted one, and the constructor line this signal owns
 * reads it, so the local is never declared unused (#3577 review). That line
 * is the Props field the signal shares with a prop
 * ({@link sharedFieldFallbackVar}), which reads the local only when the
 * prop is `propName` itself, or else the signal's own field
 * ({@link signalConstructorSeed}), which reads it unless the seed is evaluated (a
 * seed over a boxed dependent-default prop, #3531). A seed that would not
 * read it leaves the prop to a later seed; other readers (a memo seed, a
 * child prop) use the local only when it exists.
 */
function hoistsFallbackVar(
  ctx: GoEmitContext,
  ir: ComponentIR,
  signal: ComponentIR['metadata']['signals'][number],
  propName: string,
  hoisted: ReadonlyMap<string, PropFallbackVar>,
): boolean {
  if (hoisted.has(propName)) return false
  const fieldName = capitalizeFieldName(signal.getter)
  const sharedProp = ir.metadata.propsParams.find(p => propsFieldName(p, ir.metadata) === fieldName)
  if (sharedProp) return sharedProp.name === propName
  return ctx.computedSignalSeed(signal, ir.metadata.propsParams, hoisted) === null
}

/**
 * The hoisted `props.X ?? N` local the prop's own Props field takes, else
 * undefined. The local is a signal's value, so it belongs on the prop's
 * field only when a signal shares that field
 * (`const [x] = createSignal(props.x ?? N)`). Otherwise the field is the
 * prop itself, which a template read such as `props.x ?? 'd'` or a bare
 * `props.x` reads (#3577).
 */
export function sharedFieldFallbackVar(
  ir: ComponentIR,
  propName: string,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): PropFallbackVar | undefined {
  // The prop's own Props field (`propsFieldName`), which may not be named
  // after its local (`{ label: children }` is held in `Label`, #3572).
  const param = ir.metadata.propsParams.find(p => p.name === propName)
  const fieldName = param ? propsFieldName(param, ir.metadata) : capitalizeFieldName(propName)
  if (!ir.metadata.signals.some(s => capitalizeFieldName(s.getter) === fieldName)) return undefined
  return propFallbackVars.get(propName)
}

/**
 * The Go zero literal for a fallback's literal shape, or null when the
 * fallback is not a hoistable literal. Bool fallbacks (`?? true`) hoist
 * against the `false` zero — the same Go-zero conflation the int / string
 * cases accept: the caller can't distinguish "explicit false" from "unset",
 * the documented SSR-default trade-off.
 */
function fallbackZeroLiteral(goFallback: string): string | null {
  if (goFallback === 'true' || goFallback === 'false') return 'false'
  if (/^-?\d+(\.\d+)?$/.test(goFallback)) return '0'
  if (goFallback.startsWith('"')) return '""'
  return null
}

type ConstructorSignal = Omit<StateSignal, 'type'> & { type?: TypeInfo }
type SeedPropParam = { name: string; sourceName?: string; type?: TypeInfo; defaultValue?: string }

interface SignalSeedLowering {
  nillable?: boolean
  record?: boolean
  bakeType?: TypeInfo
  literalOnly?: boolean
  resolving?: ReadonlySet<string>
  lower?: (signal: StateSignal, onDrop: () => void) => string | null
}

/**
 * Read the signal's constructor value. The field and its readers share the
 * same settled value when their legacy lowering cannot reproduce the seed.
 */
export function signalConstructorSeed(
  ctx: GoEmitContext,
  input: ConstructorSignal,
  propsParams: SeedPropParam[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
  destination: ConstructorDestination,
  lowering: SignalSeedLowering = {},
): string | null {
  const signal: StateSignal = { ...input, type: input.type ?? { kind: 'unknown', raw: 'unknown' } }
  const roundNumber = signal.parsed?.kind === 'binary' && freeIdentifiers(signal.parsed)?.size === 0
  return constructorSeed(
    ctx, 'signal', signal.getter, destination,
    onDrop => lowerSignalSeed(ctx, signal, propsParams, propFallbackVars, destination, lowering, onDrop),
    { record: lowering.record ?? false, roundNumber, fallbacks: propFallbackVars, resolving: lowering.resolving, evaluate: !lowering.literalOnly },
  )
}

function lowerSignalSeed(
  ctx: GoEmitContext,
  signal: StateSignal,
  propsParams: SeedPropParam[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
  destination: ConstructorDestination,
  lowering: SignalSeedLowering,
  onDrop: () => void,
): string | null {
  if (!lowering.literalOnly) {
    const computed = ctx.computedSignalSeed(signal, propsParams, propFallbackVars, lowering.nillable === false)
    if (computed !== null) return computed
    const binding = boxedComputedDefaultBinding(ctx, signal.parsed)
    if (binding !== null) return evaluatedAsGoType(binding, destinationGoType(destination))
  }
  const settled = resolveSignalParsedThroughSeedPlan(ctx.state, signal)
  const hoisted = seedFallbackVar(ctx, settled, propFallbackVars)
  if (hoisted) return hoisted.varName
  // The field and every reader of the signal take one seed. A `??` / `||`
  // seed is read as the plan settled it: written, its fallback can hide
  // behind a call or a const, leaving the bare prop (#4031).
  const parsed = settled?.kind === 'logical' && settled.op !== '&&' ? settled : signal.parsed
  if (lowering.lower) return lowering.lower({ ...signal, parsed }, onDrop)
  const ownNillableField = lowering.nillable === true && (
    isNillableSeedSignal(ctx, signal) || propMemberSeedGoType(ctx, signal) === 'interface{}')
  const bakeType = lowering.bakeType ?? ctx.state.synthStructTypes.get(signal.getter) ?? signal.type
  return convertInitialValue(ctx, signal.initialValue, bakeType, propsParams, parsed, ownNillableField, onDrop)
}

/**
 * The seed plan can rewrite a destructured binding read as `props.x ?? d`.
 * Read the binding itself so its default applies only to undefined. A
 * binding that shares the Input field applies its default on read. Otherwise
 * the constructor has already applied it to the field.
 */
function boxedComputedDefaultBinding(ctx: GoEmitContext, parsed: ParsedExpr | undefined): string | null {
  if (parsed?.kind !== 'identifier') return null
  const { currentPropsParams, propTypeOverrides } = ctx.state
  const binding = currentPropsParams.find(param => param.name === parsed.name)
  if (!binding || !hasComputedDefault(binding) || resolvePropGoType(ctx, binding, propTypeOverrides) !== 'interface{}') return null
  return defaultedBindingGo(ctx, binding, currentPropsParams, propTypeOverrides) ??
    `in.${capitalizeFieldName(binding.sourceName ?? binding.name)}`
}
