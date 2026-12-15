import { decodeUndefinedMembers, numberLiteralSpelling, staticIndexKey, type ParsedExpr, type SsrSeedStep } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { escapeGoString, type GoGetter } from '../lib/go-emit.ts'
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
  | { kind: 'field'; goType: string }
  | ChildInputDestination
  | { kind: 'arithmetic' }

const SOURCE_MAP = 'map[string]interface{}'
const SOURCE_MAP_TYPE = 'bf.SourceMap'
export const BOXED_CONSTRUCTOR_VALUE = { kind: 'field', goType: 'interface{}' } as const

function destinationGoType(destination: ConstructorDestination): string {
  if (destination.kind === 'arithmetic') return 'float64'
  return destination.goType
}

/**
 * Preserve working Go lowering and use the settled value when lowering
 * drops the seed. Numeric operands and closed numeric computations need
 * the settled JS double before participating in further Go arithmetic.
 */
export function constructorSeed(
  ctx: GoEmitContext,
  origin: 'signal' | 'memo',
  name: string,
  destination: ConstructorDestination,
  lower: (onDrop: () => void) => string | null,
  { record = true, roundNumber = false } = {},
): string | null {
  const before = ctx.state.errors.length
  let dropped = false
  const step = staticSeedStep(ctx, origin, name)
  const goType = destinationGoType(destination)
  const numeric = typeof step?.value === 'number'
  const useSettled = numeric && (roundNumber || destination.kind === 'arithmetic' || (goType === 'int' && step.serverRead))
  const legacy = useSettled ? null : lower(() => { dropped = true })
  if (!useSettled && ((!dropped && legacy !== null) || !step?.serverRead)) {
    if (record) ctx.state.recordSeed(origin, name, dropped || legacy === null, before)
    return legacy
  }

  if (!step) return null
  const literal = settledConstructorValue(ctx, step, destination, roundNumber)
  if (literal === null) warnUnseedableStaticValue(ctx, step, goType)
  if (record) ctx.state.recordSeed(origin, name, literal === null, before)
  return literal
}

function warnUnseedableStaticValue(ctx: GoEmitContext, step: StaticStep, goType: string): void {
  const message = `Cannot seed static ${step.origin} '${step.name}' into Go type '${goType}' from ${JSON.stringify(step.value)}.`
  const loc = step.loc ?? {
    file: `${ctx.state.componentName}.tsx`,
    start: { line: 1, column: 0 },
    end: { line: 1, column: 0 },
  }
  if (ctx.state.errors.some(error => error.code === 'BF101' && error.message === message &&
    error.loc.file === loc.file && error.loc.start.line === loc.start.line && error.loc.start.column === loc.start.column)) return
  ctx.state.errors.push({
    code: 'BF101',
    severity: 'warning',
    message,
    loc,
  })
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
  | { kind: 'object'; access: 'map' | 'field'; members: ReadonlyMap<string, SeedShape> }
  | { kind: 'map' }
  | { kind: 'reflective' }

type SeedValue = { literal: string; shape: SeedShape }

const SCALAR: SeedShape = { kind: 'scalar' }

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
    return member ?? (shape.access === 'map' || key === null ? { kind: 'reflective' } : undefined)
  }
  if (shape?.kind === 'map' || shape?.kind === 'reflective') return { kind: 'reflective' }
  return undefined
}

/** Walk member and index reads from a resolver's lexically bound roots. */
export function seedShapeAt(expr: ParsedExpr, root: (node: ParsedExpr) => SeedShape | undefined): SeedShape | undefined {
  if (expr.kind === 'member') return seedMember(seedShapeAt(expr.object, root), expr.property)
  if (expr.kind === 'index-access') return seedMember(seedShapeAt(expr.object, root), staticIndexKey(expr.index))
  return root(expr)
}

/** The template accessor required by a seed receiver, if it cannot use a field. */
export function seedMemberGetter(shape: SeedShape | undefined): GoGetter | undefined {
  if (shape?.kind === 'map' || (shape?.kind === 'object' && shape.access === 'map')) return 'bf_get_exact'
  if (shape?.kind === 'reflective') return 'bf_get'
}

export function aggregateSeed(
  ctx: GoEmitContext,
  step: StaticStep,
  goType: string,
  value: SeedValue | null,
  record: boolean,
): string | null {
  const before = ctx.state.errors.length
  if (value === null) warnUnseedableStaticValue(ctx, step, goType)
  if (record) ctx.state.recordSeed(step.origin, step.name, value === null, before)
  return value?.literal ?? null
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
  if (left.kind !== right.kind) return { kind: 'reflective' }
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
