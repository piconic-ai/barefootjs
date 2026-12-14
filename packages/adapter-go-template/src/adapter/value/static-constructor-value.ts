import { decodeUndefinedMembers, freeIdentifiers, numberLiteralSpelling, type ParsedExpr, type SsrSeedStep } from '@barefootjs/jsx'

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

/** A numeric seed that must round to a JS double before another operation reads it. */
export function closedArithmeticSignalSeed(
  ctx: GoEmitContext,
  signal: { getter: string; parsed?: ParsedExpr },
): string | null {
  if (signal.parsed?.kind !== 'binary' || freeIdentifiers(signal.parsed)?.size !== 0) return null
  const step = staticSeedStep(ctx, 'signal', signal.getter)
  if (!step || typeof step.value !== 'number') return null
  const literal = staticConstructorValue(ctx, step, 'float64')
  return literal === null || literal.startsWith('bf.') ? literal : `bf.Number("${literal}")`
}

/** Emit an evaluated seed against the same Go type as its constructor destination. */
export function staticConstructorValue(ctx: GoEmitContext, step: StaticStep, goType: string): string | null {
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
