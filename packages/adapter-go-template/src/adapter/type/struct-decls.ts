/**
 * Go struct declarations for the types a component file defines or the
 * compiler synthesizes: the Go fields of a named or anonymous object type,
 * their declaration lines, and the register-and-emit step shared by the
 * synthesis call sites (#3425). Free functions over `GoEmitContext`, so
 * `type-synthesis.ts` can call them directly. Must not import
 * `type-synthesis.ts` (it imports this module).
 */

import type { PropertyInfo, SourceLocation, TypeDefinition } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { structFieldLayout, toJsonTag } from '../lib/go-naming.ts'
import { propertyInfoToGo } from './type-codegen.ts'

/**
 * Placeholder `SourceLocation` for a `TypeDefinition` `emitSynthPropStructs`
 * (#2674) pushes onto `ctx.state.currentTypeDefinitions` for a synthesized
 * anonymous-object struct. Never rendered or used for diagnostics — the
 * synthesized entry exists only so `parsed-literal-to-go.ts`'s
 * `structPropertyType` can look its properties up BY NAME the same way it
 * looks up a real user type.
 */
const SYNTH_TYPE_LOC: SourceLocation = {
  file: '<synthesized>',
  start: { line: 0, column: 0 },
  end: { line: 0, column: 0 },
}

/** Convert a TS type definition to Go: object types → structs, string-literal unions → a `string` alias. */
export function typeDefinitionToGo(ctx: GoEmitContext, td: TypeDefinition): string | null {
  // A string-literal union (`type Filter = 'all' | 'active'`) carries no
  // `properties`; Phase 1 records its members instead.
  if (td.stringLiteralUnion) {
    return `// ${td.name} is a string type.\ntype ${td.name} = string`
  }

  const fields = structFieldsFor(ctx, td.name, td)
  if (!fields?.length) return null

  const goFields = fields.map(f => structFieldDeclaration(f))
  return `// ${td.name} represents a ${td.name.toLowerCase()}.\ntype ${td.name} struct {\n${goFields.join('\n')}\n}`
}

/** Resolve the fields of a source object, or refuse a layout that aliases keys. */
export function checkedStructFieldNames(
  ctx: GoEmitContext,
  owner: string,
  keys: readonly string[],
  loc: SourceLocation,
): ReturnType<typeof structFieldLayout>['fields'] | null {
  const { fields, collisions } = structFieldLayout(keys)
  for (const { first, second, goName } of collisions) {
    const message = `Properties '${first}' and '${second}' of '${owner}' both map to the Go struct field '${goName}'. The Go template adapter cannot represent keys differing only in case or keys that otherwise produce the same Go field name.`
    // Type preparation runs both before and after rendering.
    if (ctx.state.errors.some(error => error.message === message)) continue
    ctx.state.errors.push({ code: 'BF101', severity: 'error', message, loc })
  }
  return collisions.length === 0 ? fields : null
}

/** Shared by struct emission and literal baking so both use the same fields. */
export function structFieldsFor(
  ctx: GoEmitContext,
  owner: string,
  td: { properties?: PropertyInfo[]; loc: SourceLocation },
): Array<{ tsName: string; goName: string; goType: string; nullableSeed: boolean }> | null {
  const propertyByName = new Map((td.properties ?? []).map(p => [p.name, p]))
  const fields = checkedStructFieldNames(ctx, owner, [...propertyByName.keys()], td.loc)
  return fields?.map(({ tsName, goName }) => ({
    tsName,
    goName,
    goType: propertyInfoToGo(ctx, propertyByName.get(tsName)!, owner),
    nullableSeed: ctx.state.nullableSeedStructFields.has(`${owner}.${tsName}`),
  })) ?? null
}

export function structFieldDeclaration(field: { tsName: string; goName: string; goType: string; nullableSeed?: boolean }): string {
  return `\t${field.goName} ${field.goType} \`json:"${toJsonTag(field.tsName)}${structFieldOmit(field)}"\``
}

/** The `json` tag option under which a struct field drops an absent member, or ''. */
export function structFieldOmit(field: { goType: string; nullableSeed?: boolean }): string {
  // Pointer fields represent optional nested objects. Keep a nil field
  // absent from the hydration payload rather than serializing it as null.
  // A field flipped to `interface{}` for a nullable signal seed (#3323)
  // likewise leaves a missing member out of the payload, as JS does.
  // A `bf.Opt[T]` field (an optional scalar) drops an omitted member the
  // same way, through `omitzero` (`Opt.IsZero`).
  return field.goType.startsWith('bf.Opt[') ? ',omitzero' : field.goType.startsWith('*') || field.nullableSeed ? ',omitempty' : ''
}

/**
 * Register a synthesized struct (fields as Go source lines, `properties`
 * for `structPropertyType`'s nested-type lookups) and emit its
 * declaration — the one register+emit sequence shared by
 * `emitSynthPropStructs.visitObject` (anonymous TS object types, #2674)
 * and `emitSynthStructs` (untyped object-array signals, #2800), so
 * localTypeNames/localStructFields/currentTypeDefinitions registration
 * can't drift between the two synthesis call sites.
 */
export function registerSynthStruct(
  ctx: GoEmitContext,
  lines: string[],
  name: string,
  fields: Array<{ tsName: string; goName: string; goType: string }>,
  properties: PropertyInfo[],
  comment: string,
): void {
  ctx.state.localTypeNames.add(name)
  ctx.state.localStructFields.set(name, new Map(fields.map(f => [f.tsName, f.goName])))
  ctx.state.currentTypeDefinitions.push({
    kind: 'type',
    name,
    definition: '',
    properties,
    loc: SYNTH_TYPE_LOC,
  })
  const goFields = fields.map(f => structFieldDeclaration(f))
  lines.push(comment)
  lines.push(`type ${name} struct {\n${goFields.join('\n')}\n}`)
  lines.push('')
}
