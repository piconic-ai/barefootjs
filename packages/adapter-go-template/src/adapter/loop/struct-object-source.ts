/**
 * `Object.entries/keys/values(o)` over a generated struct: `bf_struct_order`
 * iterates the object the struct's JSON holds. It is emitted only where the
 * source is positively a struct whose JSON holds the authored keys; every
 * other source keeps `bf_js_order`, which leaves a struct to fail the range.
 */

import type { BindingScope, ParsedExpr, PropertyInfo } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { toJsonTag } from '../lib/go-naming.ts'
import { resolvePropGoType } from '../props/prop-types.ts'
import { propRead } from '../type/number-read.ts'
import { structFieldOmit } from '../type/struct-decls.ts'
import { optFieldElemType, propertyInfoToGo } from '../type/type-codegen.ts'

/** A name `encoding/json` takes from a struct tag as it is written. */
const JSON_TAG_NAME = /^[\p{L}\p{N} !#$%&()*+\-./:;<=>?@[\]^_{|}~]+$/u

/** Whether `expr` is a struct whose JSON keys are the authored object's. */
export function hasReproducibleStructKeys(ctx: GoEmitContext, expr: ParsedExpr, scope: BindingScope): boolean {
  const owner = structObjectGoType(ctx, expr, scope)
  if (owner === null) return false
  const properties = structProperties(ctx, owner)
  return properties.length > 0 && properties.every(p => keepsKey(ctx, p, owner))
}

/**
 * Whether the struct writes `property` under its authored name, and omits it
 * when it is optional and absent.
 */
function keepsKey(ctx: GoEmitContext, property: PropertyInfo, owner: string): boolean {
  const { name } = property
  // `-` alone drops the field, and a comma starts the tag's options.
  if (name === '-' || !JSON_TAG_NAME.test(name) || toJsonTag(name) !== name) return false
  if (!property.optional) return true
  const goType = propertyInfoToGo(ctx, property, owner)
  const nullableSeed = ctx.state.nullableSeedStructFields.has(`${owner}.${name}`)
  return structFieldOmit({ goType, nullableSeed }) !== ''
}

function structProperties(ctx: GoEmitContext, name: string): PropertyInfo[] {
  return ctx.state.currentTypeDefinitions.find(td => td.name === name)?.properties ?? []
}

/**
 * The struct type Go holds for `expr`, a prop or a field path into one; else
 * null. A prop held as a map or `interface{}` (a `Record`, an optional or
 * nullable object) is not a struct, and neither is anything read through it.
 * Signals, memos and row bindings are not classified: their Go type does not
 * follow from the declared type alone.
 */
function structObjectGoType(ctx: GoEmitContext, expr: ParsedExpr, scope: BindingScope): string | null {
  const prop = propRead(ctx, expr, scope)
  if (prop) return asStruct(ctx, resolvePropGoType(ctx, prop, ctx.state.propTypeOverrides))
  if (expr.kind !== 'member' || expr.computed) return null
  const owner = structObjectGoType(ctx, expr.object, scope)
  if (!owner) return null
  const field = structProperties(ctx, owner).find(p => p.name === expr.property)
  if (!field) return null
  // An optional struct field is held by pointer (`*T`, or `bf.Opt[*T]`).
  const goType = optFieldElemType(ctx, field) ?? propertyInfoToGo(ctx, field, owner)
  return asStruct(ctx, goType.startsWith('*') ? goType.slice(1) : goType)
}

/** `goType` when it names a generated struct. */
function asStruct(ctx: GoEmitContext, goType: string): string | null {
  const { localStructFields, synthObjectStructNames } = ctx.state
  return localStructFields.has(goType) || [...synthObjectStructNames.values()].includes(goType) ? goType : null
}
