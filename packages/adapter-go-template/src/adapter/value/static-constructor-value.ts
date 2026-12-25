import { asCallbackMethodCall, bareGetterCallName, decodeUndefinedMembers, numberLiteralSpelling, staticIndexKey, type ParsedExpr, type SourceLocation, type SsrSeedStep } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { escapeGoString, type GoGetter } from '../lib/go-emit.ts'
import type { PropFallbackVar } from '../lib/types.ts'
import { evalExprGo, evaluatedAsGoType } from '../memo/memo-compute.ts'
import { structFieldsFor } from '../type/struct-decls.ts'

type StaticStep = Extract<SsrSeedStep, { kind: 'static' }>

export function staticSeedStep(
  ctx: GoEmitContext,
  origin: 'signal' | 'memo',
  name: string,
): StaticStep | undefined {
  return ctx.state.ssrSeedPlan.steps.find((step): step is StaticStep =>
    step.kind === 'static' && step.origin === origin && step.name === name)
}

export type ConstructorStructField = { tsName: string; goName: string; goType: string; nullableSeed?: boolean }

export type ChildInputDestination = {
  kind: 'child-input'
  goType: string
  structs: ReadonlyMap<string, readonly ConstructorStructField[]>
  aliases: ReadonlyMap<string, string>
}

export type ConstructorDestination =
  /** `use`: an untyped value that no field of this component holds ({@link objectMemoUse}). */
  | { kind: 'field'; goType: string; use?: 'child' | 'operand' }
  | ChildInputDestination
  | { kind: 'arithmetic' }

const SOURCE_MAP = 'map[string]interface{}'
const SOURCE_MAP_TYPE = 'bf.SourceMap'
export const BOXED_CONSTRUCTOR_VALUE = { kind: 'field', goType: 'interface{}' } as const
export const BOXED_CHILD_VALUE = { kind: 'field', goType: 'interface{}', use: 'child' } as const
export const BOXED_OPERAND_VALUE = { kind: 'field', goType: 'interface{}', use: 'operand' } as const

/** Where the object of a memo goes: its own field, a child's Input, or an operand of the evaluator. */
export function objectMemoUse(destination: ConstructorDestination): 'field' | 'child' | 'operand' {
  if (destination.kind === 'child-input') return 'child'
  return destination.kind === 'field' ? destination.use ?? 'field' : 'field'
}

export function destinationGoType(destination: ConstructorDestination): string {
  if (destination.kind === 'arithmetic') return 'float64'
  return destination.goType
}

type SeedOrigin = 'signal' | 'memo' | 'prop'

interface ConstructorOptions {
  record?: boolean
  roundNumber?: boolean
  preferStatic?: boolean
  fallbacks?: ReadonlyMap<string, PropFallbackVar>
  resolving?: ReadonlySet<string>
  evaluate?: boolean
}

/** Resolve one seed using Go lowering, then the settled plan's value or expression. */
export function constructorSeed(
  ctx: GoEmitContext,
  origin: SeedOrigin,
  name: string,
  destination: ConstructorDestination,
  lower: (onDrop: () => void) => string | null,
  { record = true, roundNumber = false, preferStatic = false, fallbacks, resolving = new Set(), evaluate = true }: ConstructorOptions = {},
): string | null {
  if (resolving.has(name)) return null
  const state = ctx.state
  const step = state.seedStep(origin, name)
  const goType = destinationGoType(destination)
  const before = state.errors.length
  const useSettled = step?.kind === 'static' && (
    ((step.useSettledValue || preferStatic) && step.serverRead) || numericSettlementNeeded(step, destination, goType, roundNumber))
  const { legacy, value, unread } = lowerLegacySeed(lower, useSettled, destination)
  if (step?.kind === 'static' && (useSettled || step.serverRead)) {
    return finishConstructorSeed(ctx, step, value ?? settledConstructorValue(ctx, step, destination, roundNumber), before, record, goType)
  }
  if (step?.kind === 'unread' || (step?.kind === 'derived' && !step.serverRead)) {
    state.errors.length = before
    return unread
  }
  if (step?.kind !== 'derived') return legacy
  const evaluated = value ?? (evaluate ? evaluateSeed(ctx, step.parsed, goType, fallbacks, new Set([...resolving, name]), objectMemoUse(destination) === 'child') : null)
  return finishConstructorSeed(ctx, step, evaluated, before, record, step.parsed.kind)
}

function lowerLegacySeed(
  lower: (onDrop: () => void) => string | null,
  useSettled: boolean,
  destination: ConstructorDestination,
) {
  let dropped = false
  const legacy = useSettled ? null : lower(() => { dropped = true })
  const value = dropped ? null : legacy
  // A dropped fallback can initialize the getter's own field, but is not
  // a value to forward into another component's Input type.
  const unread = destination.kind === 'child-input' ? value : legacy
  return { legacy, value, unread }
}

function numericSettlementNeeded(step: StaticStep, destination: ConstructorDestination, goType: string, roundNumber: boolean): boolean {
  return typeof step.value === 'number' &&
    (roundNumber || destination.kind === 'arithmetic' || (goType === 'int' && step.serverRead))
}

function evaluateSeed(
  ctx: GoEmitContext,
  parsed: ParsedExpr,
  goType: string,
  fallbacks: ReadonlyMap<string, PropFallbackVar> | undefined,
  resolving: ReadonlySet<string>,
  child: boolean,
): string | null {
  const { currentSignals, currentPropsParams } = ctx.state
  const value = evalExprGo(ctx, parsed, currentSignals, currentPropsParams, fallbacks ?? new Map(), resolving, child)
  return value === null ? null : evaluatedAsGoType(value, goType)
}

export function finishConstructorSeed(
  ctx: GoEmitContext,
  step: StaticStep | Extract<SsrSeedStep, { kind: 'derived' }>,
  value: string | null,
  before: number,
  record: boolean,
  shape: string,
): string | null {
  if (!record) return value
  const state = ctx.state
  if (step.serverRead && value === null && !state.reuseSeedRefusal(step.origin, step.name)) {
    refuseConstructorValue(ctx, step.loc, constructorRefusalMessage(ctx, step, shape), before)
  }
  state.recordSeed(step.origin, step.name, value === null, before)
  return value
}

export function refuseConstructorValue(ctx: GoEmitContext, declaration: SourceLocation | undefined, message: string, from = ctx.state.errors.length): void {
  const state = ctx.state
  const loc = declaration ?? { file: `${state.componentName}.tsx`, start: { line: 1, column: 0 }, end: { line: 1, column: 0 } }
  const diagnostics = state.errors.splice(from)
  const failed = (error: (typeof diagnostics)[number]) => error.code === 'BF101' && error.severity === 'error'
  const prior = diagnostics.find(failed)
  state.errors.push(...diagnostics.filter(error => !failed(error)))
  state.errors.push({
    code: 'BF101',
    severity: 'error',
    message: prior?.message ?? message,
    loc,
    suggestion: prior?.suggestion ?? {
      message: 'Mark the server reads with /* @client */, or compute the value in the backend and pass it as a prop.',
      escape: [{ kind: 'client-directive' }],
    },
  })
}

function constructorRefusalMessage(
  ctx: GoEmitContext,
  step: StaticStep | Extract<SsrSeedStep, { kind: 'derived' }>,
  shape: string,
): string {
  if (step.kind === 'static') return `Cannot seed static ${step.origin} '${step.name}' into Go type '${shape}' from ${JSON.stringify(step.value)}.`
  return objectSignalRefusal(ctx, step) ??
    `The Go template adapter cannot compute ${step.origin} '${step.name}' in the constructor (${shape}).`
}

function objectSignalRefusal(ctx: GoEmitContext, step: StaticStep | Extract<SsrSeedStep, { kind: 'derived' }>): string | undefined {
  if (step.origin !== 'signal' || step.kind !== 'derived' || step.parsed.kind !== 'object-literal' || !step.frees.length) return
  return `Signal '${step.name}' is seeded from an object literal that references live value(s) (${step.frees.join(', ')}) — the Go template adapter bakes object-typed signal values into Go source at New${ctx.state.componentName}Props time, and that baker is static-only (identifier/member/call operands defer), so the SSR template's read of it would see the Go zero value instead of the derived object.`
}

/** Spell a settled JS value for the Go location that receives it. */
export function settledConstructorValue(
  ctx: GoEmitContext,
  step: StaticStep,
  destination: ConstructorDestination,
  roundNumber = false,
): string | null {
  const value = decodedValue(step)
  if (destination.kind === 'arithmetic' && typeof value !== 'number') return null
  const child = destination.kind === 'child-input' ? destination : undefined
  return staticGoLiteral(ctx, value, destinationGoType(destination), child, roundNumber || destination.kind === 'arithmetic')
}

/** Access shape of the Go value emitted for a settled seed. */
export type SeedShape =
  | { kind: 'scalar' }
  | { kind: 'nullish' }
  | { kind: 'array'; element: SeedShape | undefined }
  | { kind: 'object'; access: 'map' | 'field'; members: ReadonlyMap<string, SeedShape>; rest?: SeedShape }
  | { kind: 'map' }
  | { kind: 'reflective' }
  /**
   * A value inside an object memo the runtime evaluator computes
   * ({@link objectResultShape}). `host`: it may be a Go value the host passed
   * for an untyped prop, whose own members are read as Go fields, as the
   * prop's are.
   */
  | { kind: 'evaluated'; host?: true }

type SeedValue = { literal: string; shape: SeedShape }

const SCALAR: SeedShape = { kind: 'scalar' }
const EVALUATED: SeedShape = { kind: 'evaluated' }
const HOST_VALUE: SeedShape = { kind: 'evaluated', host: true }

export function settledAggregate(
  ctx: GoEmitContext,
  step: StaticStep | undefined,
  destination: ConstructorDestination,
): (SeedValue & { value: unknown; goType: string }) | null | undefined {
  if (!step?.serverRead || step.value === null || typeof step.value !== 'object') return undefined
  const value = decodedValue(step)
  if (!Array.isArray(value) && !isPlainObject(value)) return undefined
  const goType = destinationGoType(destination)
  const stored = staticGoValue(ctx, value, goType, destination.kind === 'child-input' ? destination : undefined)
  // Retain the source-keyed type when the concrete field enters an evaluator.
  const storageType = destination.kind === 'field' && goType === SOURCE_MAP && stored?.shape.kind === 'object' && stored.shape.access === 'map'
    ? SOURCE_MAP_TYPE : goType
  return stored && { ...stored, value, goType: storageType }
}

export function seedMember(shape: SeedShape | undefined, key: string | null): SeedShape | undefined {
  if (shape?.kind === 'array') return key === null || /^(0|[1-9][0-9]*)$/.test(key) ? shape.element : undefined
  if (shape?.kind === 'object') {
    const member = key === null ? undefined : shape.members.get(key)
    return member ?? shape.rest ?? (shape.access === 'map' || key === null ? { kind: 'reflective' } : undefined)
  }
  if (shape?.kind === 'evaluated') return shape
  if (shape?.kind === 'map' || shape?.kind === 'reflective') return { kind: 'reflective' }
  return undefined
}

/**
 * The access shape of an expression whose value is an object literal
 * (`{ n: a() }`, `a() ? { n: 1 } : { n: 2 }`) as the runtime evaluator builds
 * it: a map with the source keys. `reads.getter` answers for a getter call in
 * such a position (`a() ? m() : { n: 2 }`), and `reads.host` says whether a
 * member's value may be a host value. A branch that is a literal, or the
 * falsy left of `&&`, holds no members, so the value is `evaluated`.
 *
 * Undefined for any other expression, one with a branch of unknown value
 * included (`props.item ?? { n: 1 }`): it may be a Go value from the host,
 * whose members, methods among them, only a field read finds.
 */
export function objectResultShape(expr: ParsedExpr, reads: ObjectValueReads): SeedShape | undefined {
  if (expr.kind === 'object-literal') return objectLiteralShape(expr, reads)
  const getter = bareGetterCallName(expr)
  if (getter !== null) return reads.getter(getter)
  if (expr.kind === 'logical' && expr.op === '&&') return objectResultShape(expr.right, reads) && EVALUATED
  if (expr.kind !== 'conditional' && expr.kind !== 'logical') return undefined
  const branches = expr.kind === 'conditional' ? [expr.consequent, expr.alternate] : [expr.left, expr.right]
  const objects = branches.filter(branch => !isMemberlessLiteral(branch))
  const shapes = objects.map(branch => objectResultShape(branch, reads))
  if (shapes.length === 0 || shapes.includes(undefined)) return undefined
  if (objects.length < branches.length) return EVALUATED
  const merged = mergeSeedShapes(shapes[0]!, shapes[1]!)
  return merged.kind === 'object' ? { ...merged, rest: mergeRest(shapes) } : EVALUATED
}

function isMemberlessLiteral(expr: ParsedExpr): boolean {
  return expr.kind === 'literal' || (expr.kind === 'identifier' && expr.name === 'undefined')
}

interface ObjectValueReads {
  getter: (name: string) => SeedShape | undefined
  host: (value: ParsedExpr) => boolean
}

function objectLiteralShape(literal: Extract<ParsedExpr, { kind: 'object-literal' }>, reads: ObjectValueReads): SeedShape {
  const members = new Map<string, SeedShape>()
  let rest: SeedShape = EVALUATED
  for (const prop of literal.properties) {
    if (prop.kind !== 'spread') {
      members.set(prop.key, objectResultShape(prop.value, reads) ?? (reads.host(prop.value) ? HOST_VALUE : EVALUATED))
      continue
    }
    // A spread can replace any member written before it.
    members.clear()
    const spread = objectResultShape(prop.expr, reads)
    if (spread?.kind === 'object') spread.members.forEach((shape, key) => members.set(key, shape))
    if (reads.host(prop.expr) || (spread?.kind === 'object' && isHostValue(spread.rest))) rest = HOST_VALUE
  }
  return { kind: 'object', access: 'map', members, rest }
}

function isHostValue(shape: SeedShape | undefined): boolean {
  return shape?.kind === 'evaluated' && shape.host === true
}

function mergeRest(shapes: readonly (SeedShape | undefined)[]): SeedShape {
  const rests = shapes.flatMap(shape => shape?.kind === 'object' && shape.rest ? [shape.rest] : [])
  return evaluatedShape(...rests) ?? EVALUATED
}

/** Walk member and index reads from a resolver's lexically bound roots. */
export function seedShapeAt(expr: ParsedExpr, root: (node: ParsedExpr) => SeedShape | undefined): SeedShape | undefined {
  if (expr.kind === 'member') return seedMember(seedShapeAt(expr.object, root), expr.property)
  if (expr.kind === 'index-access') return seedMember(seedShapeAt(expr.object, root), staticIndexKey(expr.index))
  // Rows inside an object memo stay readable through a derived array.
  const source = sameRowsSource(expr)
  const rows = source && seedShapeAt(source, root)
  return rows?.kind === 'evaluated' ? rows : root(expr)
}

const SAME_ROWS_METHODS: ReadonlySet<string> = new Set(['slice', 'reverse', 'toReversed', 'filter', 'sort', 'toSorted', 'at'])

/** The array whose own rows `expr` holds, or is one of (`rows.slice(1)`, `rows.filter(cb)`, `rows ?? []`, `rows.at(0)`), if any. */
function sameRowsSource(expr: ParsedExpr): ParsedExpr | undefined {
  if (expr.kind === 'array-method') return SAME_ROWS_METHODS.has(expr.method) ? expr.object : undefined
  if (expr.kind === 'logical') {
    return expr.op !== '&&' && expr.right.kind === 'array-literal' && expr.right.elements.length === 0 ? expr.left : undefined
  }
  const callback = asCallbackMethodCall(expr)
  return callback && SAME_ROWS_METHODS.has(callback.method) ? callback.object : undefined
}

/** Whether a value is an object the runtime evaluator built (only {@link objectResultShape} sets `rest`), or a part of one. */
export function isInsideEvaluatedObject(shape: SeedShape): boolean {
  return shape.kind === 'evaluated' || (shape.kind === 'object' && shape.rest !== undefined)
}

/** Whether a row is a value inside an evaluated object memo, keyed as the source spells it. */
export function isSourceKeyedRow(row: SeedShape | undefined): boolean {
  return row?.kind === 'evaluated' && !row.host
}

/** The template accessor required by a seed receiver, if it cannot use a field. */
export function seedMemberGetter(shape: SeedShape | undefined): GoGetter | undefined {
  if (shape?.kind === 'map' || (shape?.kind === 'object' && shape.access === 'map')) return 'bf_get_exact'
  if (shape?.kind === 'reflective' || (shape?.kind === 'evaluated' && !shape.host)) return 'bf_get'
}

export function aggregateSeed(
  ctx: GoEmitContext,
  step: StaticStep,
  goType: string,
  value: SeedValue | null,
  record: boolean,
): string | null {
  return finishConstructorSeed(ctx, step, value?.literal ?? null, ctx.state.errors.length, record, goType)
}

export function isSourceMapField(goType: string): boolean {
  return goType === SOURCE_MAP || goType === SOURCE_MAP_TYPE || goType === 'interface{}' || goType === 'any'
}

function decodedValue(step: StaticStep): unknown {
  return step.encoding === 'undefined-members' ? decodeUndefinedMembers(step.value) : step.value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function staticGoLiteral(
  ctx: GoEmitContext,
  value: unknown,
  goType: string,
  child?: ChildInputDestination,
  typedNumber = false,
): string | null {
  return staticGoValue(ctx, value, goType, child, typedNumber)?.literal ?? null
}

function staticGoValue(
  ctx: GoEmitContext,
  value: unknown,
  goType: string,
  child?: ChildInputDestination,
  typedNumber = false,
): SeedValue | null {
  if (goType.startsWith('bf.Opt[')) return optionalValue(ctx, value, goType.slice(7, -1), child, typedNumber)
  const boxed = goType === 'interface{}' || goType === 'any'
  if (Array.isArray(value)) return sliceValue(ctx, value, boxed ? '[]interface{}' : goType, boxed, child)
  if (isPlainObject(value)) return isSourceMapField(goType)
    ? mapValue(ctx, value, child)
    : structValue(ctx, value, goType, child)
  const literal = scalarLiteral(ctx, value, goType, boxed, child, typedNumber)
  return literal === null ? null : { literal, shape: value == null ? { kind: 'nullish' } : SCALAR }
}

function scalarLiteral(
  ctx: GoEmitContext,
  value: unknown,
  goType: string,
  boxed: boolean,
  child: ChildInputDestination | undefined,
  typedNumber: boolean,
): string | null {
  if (value === undefined && boxed) return 'bf.Undefined'
  if (value == null) return boxed || goType.startsWith('[]') || goType.startsWith('*') || goType.startsWith('map[') ? 'nil' : null
  if (typeof value === 'number') return numberLiteral(value, goType, boxed, typedNumber)
  if (typeof value === 'boolean') return boxed || goType === 'bool' ? String(value) : null
  if (typeof value === 'string') return stringLiteral(ctx, value, goType, boxed, child)
  return null
}

function numberLiteral(value: number, goType: string, boxed: boolean, typed: boolean): string | null {
  const spelling = numberLiteralSpelling(value, null)
  if (goType === 'int') return spelling.kind === 'native' ? spelling.text : null
  if (!boxed && goType !== 'float64') return null
  if (spelling.kind === 'negative-zero') return 'bf.Number("-0")'
  return spelling.kind === 'native' && !typed ? spelling.text : `bf.Number("${spelling.text}")`
}

function stringLiteral(ctx: GoEmitContext, value: string, goType: string, boxed: boolean, child?: ChildInputDestination): string | null {
  if (!boxed && goType !== 'string' && !(child?.aliases ?? ctx.state.localTypeAliases).has(goType)) return null
  // Go's UTF-8 strings cannot carry an isolated UTF-16 surrogate.
  return /[\uD800-\uDFFF]/u.test(value) ? null : `"${escapeGoString(value)}"`
}

function sliceValue(
  ctx: GoEmitContext,
  value: unknown[],
  goType: string,
  boxed: boolean,
  child?: ChildInputDestination,
): SeedValue | null {
  if (!goType.startsWith('[]')) return null
  const elementType = goType.slice(2)
  const needsStructRows = !boxed && (elementType === 'interface{}' || elementType === 'any')
  const items: string[] = []
  let element: SeedShape | undefined
  for (const item of value) {
    // Untyped object literal signals that declare a slice still require
    // successful struct synthesis before their constructor can seed them.
    if (needsStructRows && isPlainObject(item)) return null
    const next = staticGoValue(ctx, item, elementType, child)
    if (!next) return null
    element = element ? mergeSeedShapes(element, next.shape) : next.shape
    items.push(next.literal)
  }
  return { literal: `${goType}{${items.join(', ')}}`, shape: { kind: 'array', element } }
}

function mergeSeedShapes(left: SeedShape, right: SeedShape): SeedShape {
  // Boxed elements can have different shapes. Reflection can read any of
  // them with the source key, even when there is no common static field.
  if (left.kind !== right.kind) return evaluatedShape(left, right) ?? { kind: 'reflective' }
  if (left.kind === 'evaluated') return evaluatedShape(left, right)!
  if (left.kind === 'array' && right.kind === 'array') {
    if (!left.element || !right.element) return left.element ? left : right
    const element = mergeSeedShapes(left.element, right.element)
    return { kind: 'array', element }
  }
  if (left.kind === 'object' && right.kind === 'object') {
    return left.access === right.access
      ? { ...left, members: mergeSeedMembers(left.members, right.members) }
      : { kind: 'reflective' }
  }
  return left
}

/** `evaluated` when either shape is, `host` when either may be a host value. */
function evaluatedShape(...shapes: SeedShape[]): SeedShape | undefined {
  const evaluated = shapes.filter(shape => shape.kind === 'evaluated')
  if (evaluated.length === 0) return undefined
  return evaluated.some(shape => shape.host) ? HOST_VALUE : EVALUATED
}

function mergeSeedMembers(
  left: ReadonlyMap<string, SeedShape>,
  right: ReadonlyMap<string, SeedShape>,
): Map<string, SeedShape> {
  const members = new Map(left)
  for (const [key, shape] of right) {
    const prior = members.get(key)
    members.set(key, prior ? mergeSeedShapes(prior, shape) : shape)
  }
  return members
}

function mapValue(ctx: GoEmitContext, value: Record<string, unknown>, child?: ChildInputDestination): SeedValue | null {
  const entries: string[] = []
  const members = new Map<string, SeedShape>()
  for (const [key, member] of Object.entries(value)) {
    const next = staticGoValue(ctx, member, 'interface{}', child)
    const goKey = stringLiteral(ctx, key, 'string', false)
    if (!next || goKey === null) return null
    entries.push(`${goKey}: ${next.literal}`)
    members.set(key, next.shape)
  }
  return { literal: `${SOURCE_MAP_TYPE}{${entries.join(', ')}}`, shape: { kind: 'object', access: 'map', members } }
}

function localStructFields(ctx: GoEmitContext, name: string): readonly ConstructorStructField[] | undefined {
  const definition = ctx.state.currentTypeDefinitions.find(type => type.name === name)
  if (!definition || !ctx.state.localStructFields.has(name)) return undefined
  return structFieldsFor(ctx, name, definition) ?? undefined
}

function structValue(
  ctx: GoEmitContext,
  value: Record<string, unknown>,
  goType: string,
  child?: ChildInputDestination,
): SeedValue | null {
  const pointer = goType.startsWith('*')
  const name = pointer ? goType.slice(1) : goType
  const fields = child ? child.structs.get(name) : localStructFields(ctx, name)
  if (!fields) return null
  const entries: string[] = []
  const members = new Map<string, SeedShape>()
  for (const [key, member] of Object.entries(value)) {
    const field = fields.find(f => f.tsName === key)
    if (!field) return null
    const next = staticGoValue(ctx, member, field.goType, child)
    if (!next) return null
    entries.push(`${field.goName}: ${next.literal}`)
    members.set(key, next.shape)
  }
  for (const field of fields) {
    if (!Object.hasOwn(value, field.tsName) && !field.nullableSeed && !field.goType.startsWith('bf.Opt[')) return null
  }
  return { literal: `${pointer ? '&' : ''}${name}{${entries.join(', ')}}`, shape: { kind: 'object', access: 'field', members } }
}

function optionalValue(
  ctx: GoEmitContext,
  value: unknown,
  element: string,
  child: ChildInputDestination | undefined,
  typedNumber: boolean,
): SeedValue | null {
  if (value === undefined) return { literal: `bf.Undef[${element}]()`, shape: { kind: 'nullish' } }
  if (value === null) return { literal: `bf.Null[${element}]()`, shape: { kind: 'nullish' } }
  const next = staticGoValue(ctx, value, element, child, typedNumber)
  return next && { literal: `bf.Some[${element}](${next.literal})`, shape: next.shape }
}
