/**
 * The object and array props a `return null` guard may test, and the reads of
 * them that are text (spec/compiler.md "`return null` guards"). Only shapes
 * declared in the component's file count: an imported or built-in name may
 * stand for a function or another value the server cannot hold.
 */

import type { AnalyzerContext } from './analyzer-context.ts'
import type { PropertyInfo, TypeInfo } from './types.ts'

export type DataShape =
  | { readonly array: true }
  | { readonly array: false; readonly fields: readonly PropertyInfo[] }

/** The shape of a plain object or array type, optionally nullish; null for anything else. */
export function dataShape(type: TypeInfo, ctx: AnalyzerContext, seen: ReadonlySet<string> = new Set()): DataShape | null {
  if (type.kind === 'union') {
    const present = type.unionTypes?.filter(t => t.primitive !== 'null' && t.primitive !== 'undefined') ?? []
    return present.length === 1 ? dataShape(present[0], ctx, seen) : null
  }
  if (type.hasCallSignatures) return null
  if (type.kind === 'array') return { array: true }
  if (type.kind === 'object') return { array: false, fields: type.properties ?? [] }
  if (type.kind !== 'interface' || seen.has(type.raw)) return null
  const definition = ctx.typeDefinitions.find(d => d.name === type.raw)
  if (!definition) return type.raw.startsWith('Record<') ? { array: false, fields: [] } : null
  if (definition.hasCallSignatures) return null
  if (definition.properties) return { array: false, fields: definition.properties }
  return definition.aliasType ? dataShape(definition.aliasType, ctx, new Set([...seen, type.raw])) : null
}

/** The primitive types, or nil, a declared field type holds; null when it may be anything else. */
export function primitiveMembers(type: TypeInfo): ReadonlySet<string> | null {
  const members = type.kind === 'union' ? type.unionTypes ?? [] : [type]
  const names = members.map(member => member.primitive)
  return names.length > 0 && names.every(name => name !== undefined) ? new Set(names) : null
}
