/**
 * `Object.entries/keys/values(o)` over a prop whose Go value is a generated
 * struct. `{{range}}` can't iterate a struct (and the constructor can't build
 * rows from one), so `renderLoop` refuses the loop.
 */

import type { BindingScope, ParsedExpr } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { resolvePropGoType } from '../props/prop-types.ts'
import { propRead } from '../type/number-read.ts'
import { optFieldElemType, propertyInfoToGo } from '../type/type-codegen.ts'

/**
 * The struct type Go holds for `expr`, a prop or a field path into one; else
 * null. A prop held as a map or `interface{}` (a `Record`, an optional or
 * nullable object) is not a struct, and neither is anything read through it.
 * Signals, memos and row bindings are not classified: their Go type does not
 * follow from the declared type alone.
 */
export function structObjectGoType(ctx: GoEmitContext, expr: ParsedExpr, scope: BindingScope): string | null {
  const prop = propRead(ctx, expr, scope)
  if (prop) return asStruct(ctx, resolvePropGoType(ctx, prop, ctx.state.propTypeOverrides))
  if (expr.kind !== 'member' || expr.computed) return null
  const owner = structObjectGoType(ctx, expr.object, scope)
  if (!owner) return null
  const field = ctx.state.currentTypeDefinitions.find(td => td.name === owner)?.properties?.find(p => p.name === expr.property)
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
