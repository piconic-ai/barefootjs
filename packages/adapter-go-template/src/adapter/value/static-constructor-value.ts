import { decodeUndefinedMembers, numberLiteralSpelling, type SsrSeedStep } from '@barefootjs/jsx'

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

/**
 * Preserve a working Go lowering, and use the settled value when the
 * constructor would otherwise fall back. The plan owns SSR reachability.
 */
export function constructorSeed(
  ctx: GoEmitContext,
  origin: 'signal' | 'memo',
  name: string,
  goType: string,
  lower: (onDrop: () => void) => string | null,
  { record = true, fieldType = goType, roundNumber = false } = {},
): string | null {
  const before = ctx.state.errors.length
  let dropped = false
  const step = staticSeedStep(ctx, origin, name)
  const round = roundNumber && typeof step?.value === 'number'
  // An int destination cannot accept a float64 expression or a fractional constant.
  const needsIntLiteral = goType === 'int' && fieldType !== goType && step?.serverRead
  const useSettled = round || needsIntLiteral
  const legacy = useSettled ? null : lower(() => { dropped = true })
  if (!useSettled && ((!dropped && legacy !== null) || !step?.serverRead)) {
    if (record) ctx.state.recordSeed(origin, name, dropped || legacy === null, before)
    return legacy
  }

  if (!step) return null
  const fieldLiteral = staticConstructorValue(ctx, step, fieldType)
  const literal = goType === fieldType || fieldLiteral === null ? fieldLiteral : staticConstructorValue(ctx, step, goType)
  if (literal !== null) {
    if (record) ctx.state.recordSeed(origin, name)
    // Bind the JS double before another Go arithmetic operation can use it
    // as an untyped constant.
    return round && goType !== 'int' && /^-?\d+$/.test(literal) ? `bf.Number("${literal}")` : literal
  }

  warnUnseedableStaticValue(ctx, step, fieldLiteral === null ? fieldType : goType)
  if (record) ctx.state.recordSeed(origin, name, true, before)
  return null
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

/** Emit an evaluated seed against the same Go type as its constructor destination. */
function staticConstructorValue(ctx: GoEmitContext, step: StaticStep, goType: string): string | null {
  const value = step.encoding === 'undefined-members' ? decodeUndefinedMembers(step.value) : step.value
  return staticGoLiteral(ctx, value, goType)
}

function staticGoLiteral(ctx: GoEmitContext, value: unknown, goType: string): string | null {
  if (goType.startsWith('bf.Opt[')) return optionalLiteral(ctx, value, goType.slice(7, -1))
  const boxed = goType === 'interface{}' || goType === 'any'
  if (value === undefined && boxed) return 'bf.Undefined'
  if (value == null) return boxed || goType.startsWith('[]') || goType.startsWith('*') || goType.startsWith('map[') ? 'nil' : null
  if (typeof value === 'number') return numberLiteral(value, goType, boxed)
  if (typeof value === 'boolean') return boxed || goType === 'bool' ? String(value) : null
  if (typeof value === 'string') return stringLiteral(ctx, value, goType, boxed)
  if (Array.isArray(value)) return sliceLiteral(ctx, value, boxed ? '[]interface{}' : goType)
  if (typeof value === 'object') return structLiteral(ctx, value, goType)
  return null
}

function numberLiteral(value: number, goType: string, boxed: boolean): string | null {
  const spelling = numberLiteralSpelling(value, null)
  if (goType === 'int') return spelling.kind === 'native' ? spelling.text : null
  if (!boxed && goType !== 'float64') return null
  if (spelling.kind === 'negative-zero') return 'bf.Number("-0")'
  return spelling.kind === 'native' ? spelling.text : `bf.Number("${spelling.text}")`
}

function stringLiteral(ctx: GoEmitContext, value: string, goType: string, boxed: boolean): string | null {
  if (!boxed && goType !== 'string' && !ctx.state.localTypeAliases.has(goType)) return null
  // Go's UTF-8 strings cannot carry an isolated UTF-16 surrogate.
  return /[\uD800-\uDFFF]/u.test(value) ? null : `"${escapeGoString(value)}"`
}

function sliceLiteral(ctx: GoEmitContext, value: unknown[], goType: string): string | null {
  if (!goType.startsWith('[]')) return null
  const items: string[] = []
  for (const item of value) {
    const literal = staticGoLiteral(ctx, item, goType.slice(2))
    if (literal === null) return null
    items.push(literal)
  }
  return `${goType}{${items.join(', ')}}`
}

function structLiteral(ctx: GoEmitContext, value: object, goType: string): string | null {
  const pointer = goType.startsWith('*')
  const name = pointer ? goType.slice(1) : goType
  const definition = ctx.state.currentTypeDefinitions.find(type => type.name === name)
  if (!definition || !ctx.state.localStructFields.has(name)) return null
  const fields = structFieldsFor(ctx, name, definition)
  const entries: string[] = []
  for (const [key, member] of Object.entries(value)) {
    const field = fields.find(f => f.tsName === key)
    if (!field) return null
    const literal = staticGoLiteral(ctx, member, field.goType)
    if (literal === null) return null
    entries.push(`${field.goName}: ${literal}`)
  }
  for (const field of fields) {
    if (!Object.hasOwn(value, field.tsName) && !field.goType.startsWith('bf.Opt[')) return null
  }
  return `${pointer ? '&' : ''}${name}{${entries.join(', ')}}`
}

function optionalLiteral(ctx: GoEmitContext, value: unknown, element: string): string | null {
  if (value === undefined) return `bf.Undef[${element}]()`
  if (value === null) return `bf.Null[${element}]()`
  const literal = staticGoLiteral(ctx, value, element)
  return literal === null ? null : `bf.Some[${element}](${literal})`
}
