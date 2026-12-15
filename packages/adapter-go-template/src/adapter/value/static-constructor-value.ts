import { decodeUndefinedMembers, hasUnsafeStyleValue, numberLiteralSpelling, type SsrSeedStep } from '@barefootjs/jsx'
import { BOOLEAN_ATTRS, foldAttrName, SVG_XML_CAMEL_ATTRS, toSpreadAttrName } from '@barefootjs/shared'
import { Buffer } from 'node:buffer'

import type { GoEmitContext } from '../emit-context.ts'
import { escapeGoString } from '../lib/go-emit.ts'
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

export type ConstructorStructField = { tsName: string; goName: string; goType: string }

export type ChildInputDestination = {
  kind: 'child-input'
  goType: string
  structs: ReadonlyMap<string, readonly ConstructorStructField[]>
  aliases: ReadonlyMap<string, string>
}

export type ConstructorDestination =
  | { kind: 'field'; goType: string }
  | { kind: 'spread-map' }
  | ChildInputDestination
  | { kind: 'arithmetic' }

const SOURCE_MAP = 'map[string]interface{}'
export const BOXED_CONSTRUCTOR_VALUE = { kind: 'field', goType: 'interface{}' } as const

function destinationGoType(destination: ConstructorDestination): string {
  if (destination.kind === 'spread-map') return SOURCE_MAP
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
  if (destination.kind === 'spread-map' && (!isPlainObject(value) || !Object.entries(value).every(canCarrySpreadMember))) return null
  if (destination.kind === 'arithmetic' && typeof value !== 'number') return null
  const child = destination.kind === 'child-input' ? destination : undefined
  return staticGoLiteral(ctx, value, destinationGoType(destination), child, roundNumber || destination.kind === 'arithmetic')
}

/** A settled object stored as a source-keyed map uses reflective member reads. */
export function isSettledSeedMap(step: StaticStep | undefined, goType: string): boolean {
  return step?.serverRead === true && isSourceMapField(goType) && isPlainObject(decodedValue(step))
}

export function isSourceMapField(goType: string): boolean {
  return goType === SOURCE_MAP || goType === 'interface{}' || goType === 'any'
}

function decodedValue(step: StaticStep): unknown {
  return step.encoding === 'undefined-members' ? decodeUndefinedMembers(step.value) : step.value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const GO_INVALID_ATTR_NAME = /[\s"'<>/=]/
// Hono applies separate name checks to JSX attributes and CSS declarations.
const HONO_INVALID_ATTR_NAME = /[\s"'<>/=`\\\x00-\x1f\x7f-\x9f]/
const HONO_INVALID_STYLE_NAME = /[\s"'():;\\/\[\]{}\x00-\x1f\x7f-\x9f]/
// Hono's styleObjectForEach appends px to numeric values outside this pattern.
const HONO_UNITLESS_STYLE = /^(?:a|border-im|column(?:-c|s)|flex(?:$|-[^b])|grid-(?!.*gap)(?:ar|[^a])|font-w|li|or|sca|st|ta|wido|z)|ty$/
const HONO_EXTRA_BOOLEAN_ATTRS = new Set([
  'allowfullscreen', 'async', 'default', 'defer', 'download', 'inert', 'ismap',
  'itemscope', 'nomodule', 'playsinline', 'reversed', 'shadowrootclonable',
  'shadowrootdelegatesfocus', 'shadowrootserializable',
])

function goSpreadAttrName(key: string): string {
  if (key === 'className' || key === 'htmlFor') return toSpreadAttrName(key)
  if (SVG_XML_CAMEL_ATTRS.has(key)) return key
  return key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
}

/** Mirrors SpreadAttrs in runtime/bf.go where its output agrees with Hono's JSX spread. */
function canCarrySpreadMember([key, value]: [string, unknown]): boolean {
  if (key === 'children') return isEmptySpreadChild(value)
  if (value === null) return true

  const goName = goSpreadAttrName(key)
  const honoName = toSpreadAttrName(key)
  const honoBoolean = BOOLEAN_ATTRS.has(honoName) || HONO_EXTRA_BOOLEAN_ATTRS.has(honoName)
  const goSkips = value === false || !goName || GO_INVALID_ATTR_NAME.test(goName) || /^on[^a-z]/.test(key)
  const honoSkips = (value === false && honoBoolean) || !honoName ||
    HONO_INVALID_ATTR_NAME.test(honoName) || key === 'ref' || value === undefined
  if (goSkips || honoSkips) return goSkips && honoSkips
  if (foldAttrName(goName) !== foldAttrName(honoName)) return false
  if (value === true) return honoBoolean
  if (key === 'style' && isPlainObject(value)) return canCarrySpreadStyle(value)
  if (key === 'style' && value === '') return false
  return typeof value === 'string' || typeof value === 'number'
}

function isEmptySpreadChild(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(isEmptySpreadChild)
  if (isPlainObject(value)) return !value.isEscaped
  return value == null || value === '' || typeof value === 'boolean'
}

/** StyleToCss skips nil, sorts source keys, and stringifies every other map member. */
function canCarrySpreadStyle(style: Record<string, unknown>): boolean {
  const entries = Object.entries(style).filter(([, value]) => value !== null)
  if (entries.length === 0) return false
  const goOrder = entries.map(([key]) => key).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
  return entries.every(([key, value], index) => key === goOrder[index] && canCarryStyleDeclaration(key, value))
}

function canCarryStyleDeclaration(key: string, value: unknown): boolean {
  const name = goSpreadAttrName(key)
  const honoName = key.startsWith('-') ? key : key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
  if (!name || name !== honoName || HONO_INVALID_STYLE_NAME.test(name)) return false
  if (typeof value === 'string') return !hasUnsafeStyleValue(value)
  return typeof value === 'number' && HONO_UNITLESS_STYLE.test(name)
}

function staticGoLiteral(
  ctx: GoEmitContext,
  value: unknown,
  goType: string,
  child?: ChildInputDestination,
  typedNumber = false,
): string | null {
  if (goType.startsWith('bf.Opt[')) return optionalLiteral(ctx, value, goType.slice(7, -1), child, typedNumber)
  const boxed = goType === 'interface{}' || goType === 'any'
  if (value === undefined && boxed) return 'bf.Undefined'
  if (value == null) return boxed || goType.startsWith('[]') || goType.startsWith('*') || goType.startsWith('map[') ? 'nil' : null
  if (typeof value === 'number') return numberLiteral(value, goType, boxed, typedNumber)
  if (typeof value === 'boolean') return boxed || goType === 'bool' ? String(value) : null
  if (typeof value === 'string') return stringLiteral(ctx, value, goType, boxed, child)
  if (Array.isArray(value)) return sliceLiteral(ctx, value, boxed ? '[]interface{}' : goType, boxed, child)
  if (isPlainObject(value)) return isSourceMapField(goType)
    ? mapLiteral(ctx, value, child)
    : structLiteral(ctx, value, goType, child)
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

function sliceLiteral(
  ctx: GoEmitContext,
  value: unknown[],
  goType: string,
  boxed: boolean,
  child?: ChildInputDestination,
): string | null {
  if (!goType.startsWith('[]')) return null
  const elementType = goType.slice(2)
  const needsStructRows = !boxed && (elementType === 'interface{}' || elementType === 'any')
  const items: string[] = []
  for (const item of value) {
    // Go slice fields with an opaque row type still need a synthesized
    // struct before the adapter can emit exact-case row field accesses.
    if (needsStructRows && isPlainObject(item)) return null
    const literal = staticGoLiteral(ctx, item, elementType, child)
    if (literal === null) return null
    items.push(literal)
  }
  return `${goType}{${items.join(', ')}}`
}

function mapLiteral(ctx: GoEmitContext, value: Record<string, unknown>, child?: ChildInputDestination): string | null {
  const entries: string[] = []
  for (const [key, member] of Object.entries(value)) {
    const literal = staticGoLiteral(ctx, member, 'interface{}', child)
    const goKey = stringLiteral(ctx, key, 'string', false)
    if (literal === null || goKey === null) return null
    entries.push(`${goKey}: ${literal}`)
  }
  return `${SOURCE_MAP}{${entries.join(', ')}}`
}

function localStructFields(ctx: GoEmitContext, name: string): readonly ConstructorStructField[] | undefined {
  const definition = ctx.state.currentTypeDefinitions.find(type => type.name === name)
  if (!definition || !ctx.state.localStructFields.has(name)) return undefined
  return structFieldsFor(ctx, name, definition)
}

function structLiteral(
  ctx: GoEmitContext,
  value: Record<string, unknown>,
  goType: string,
  child?: ChildInputDestination,
): string | null {
  const pointer = goType.startsWith('*')
  const name = pointer ? goType.slice(1) : goType
  const fields = child ? child.structs.get(name) : localStructFields(ctx, name)
  if (!fields) return null
  const entries: string[] = []
  for (const [key, member] of Object.entries(value)) {
    const field = fields.find(f => f.tsName === key)
    if (!field) return null
    const literal = staticGoLiteral(ctx, member, field.goType, child)
    if (literal === null) return null
    entries.push(`${field.goName}: ${literal}`)
  }
  for (const field of fields) {
    if (!Object.hasOwn(value, field.tsName) && !field.goType.startsWith('bf.Opt[')) return null
  }
  return `${pointer ? '&' : ''}${name}{${entries.join(', ')}}`
}

function optionalLiteral(
  ctx: GoEmitContext,
  value: unknown,
  element: string,
  child: ChildInputDestination | undefined,
  typedNumber: boolean,
): string | null {
  if (value === undefined) return `bf.Undef[${element}]()`
  if (value === null) return `bf.Null[${element}]()`
  const literal = staticGoLiteral(ctx, value, element, child, typedNumber)
  return literal === null ? null : `bf.Some[${element}](${literal})`
}
