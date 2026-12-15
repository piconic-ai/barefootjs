/**
 * Lower a structured literal `ParsedExpr` (carried on the IR) to a Go literal,
 * for baking a signal's inline initial value into the SSR data context.
 *
 * Covers scalar literals, a unary-minus number, arrays of those, and object
 * literals baked against a concrete local struct — including, per #2087, a
 * struct property whose OWN value is a nested array or object literal
 * (`{ id, cells: ['a', 'b'] }`, `{ id, user: { name: 'Ada' } }`): the struct's
 * declared property TYPE (looked up from `ctx.state.currentTypeDefinitions`)
 * threads through so a typed nested array bakes via the normal array branch
 * below, and a nested INLINE object (one with no named Go struct —
 * `typeInfoToGo`'s `'object'` case always falls back to
 * `map[string]interface{}`) bakes as a capitalized-key Go map literal instead
 * — the same convention `test-render.ts`'s harness-prop baking already uses
 * for object elements, since `html/template`'s map field access is an exact
 * case-sensitive `MapIndex`.
 *
 * Contract is **null-means-defer**: returns null for anything not reproduced
 * exactly — an object whose target type isn't a known struct, a key the struct
 * doesn't declare, an empty array, an identifier/call, or a numeric literal
 * missing its `raw` token. The caller then keeps `nil`.
 */

import { foldNegatedNumberLiteral, numberLiteralSpelling, type ParsedExpr, type PropertyInfo, type TypeDefinition, type TypeInfo } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { goNumberLiteral } from '../lib/go-emit.ts'
import { goFieldNameForKey } from '../lib/go-naming.ts'
import { optFieldElemType, propertyInfoToGo, typeInfoToGo } from '../type/type-codegen.ts'

/**
 * Look up a struct property's declared type and optionality by source key. Resolves
 * against ANY registered `TypeDefinition` — a user-written type, a #2674
 * anonymous-object synthesis, or (#2800) an untyped-literal signal struct
 * synthesized by `synthesizeStructFromSignal`, which pushes one
 * `TypeDefinition` per struct (top-level and nested) via the same
 * `registerSynthStruct` door #2674 uses, specifically so a nested
 * array-of-objects field's declared element type is findable here exactly
 * like a user-declared nested property's is. Returns undefined when the
 * struct name isn't registered or the key isn't declared — callers treat
 * that as "nested type unknown" and fall back to the generic/inline
 * lowering.
 */
function structProperty(ctx: GoEmitContext, structGoType: string, key: string) {
  const td = ctx.state.currentTypeDefinitions.find((t: TypeDefinition) => t.name === structGoType)
  return td?.properties?.find(p => p.name === key)
}

/**
 * Bake a nested INLINE object-literal property value — one whose declared
 * type has no named Go struct (`user: { name: string }` lowers its field to
 * `map[string]interface{}`, not a struct) — as a Go map literal with
 * CAPITALIZED keys, recursing for further nesting. `html/template`'s dot
 * access on a map value does an exact-string `MapIndex`, so a template
 * action like `.User.Name` only resolves when the baked key is literally
 * `"Name"`, not the source-cased `"name"` — mirrors the same convention
 * `test-render.ts`'s `goArrayLiteralFromArray` uses for object elements
 * passed as harness props.
 *
 * Keys are sanitized with `goFieldNameForKey` — the SAME function the
 * accessor side (`buildSegmentAccessor` / `structFieldsFor`) uses — so a
 * non-identifier key (`'data-x'`) bakes as `"DataX"` and dot access
 * `.Meta.DataX` finds it. `capitalizeFieldName` alone would bake
 * `"Data-x"`, a key no emitted accessor can ever reach (Copilot review,
 * PR #2089).
 */
function bakeInlineObjectAsGoMap(ctx: GoEmitContext, expr: ParsedExpr): string | null {
  if (expr.kind !== 'object-literal') return null
  const entries: string[] = []
  for (const prop of expr.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) has no static key to bake as a Go
    // map entry — bail, same as any other unsupported shape.
    if (prop.kind === 'spread') return null
    if (prop.shorthand) return null
    const go =
      prop.value.kind === 'object-literal'
        ? bakeInlineObjectAsGoMap(ctx, prop.value)
        : parsedLiteralToGo(ctx, prop.value)
    if (go === null) return null
    entries.push(`${JSON.stringify(goFieldNameForKey(prop.key))}: ${go}`)
  }
  return `map[string]interface{}{${entries.join(', ')}}`
}

/**
 * Bake a whole object-literal signal seed (#3353) as a Go map literal keyed
 * by the SOURCE property names, recursing for nested objects. Used where the
 * signal's field is `interface{}` / `map[string]interface{}` rather than a
 * named struct, so the object is read only through `bf_get` (which looks a
 * map up by the source key first) and serialized through `bf_json`. Unlike
 * `bakeInlineObjectAsGoMap` — a struct property's nested value, read through
 * Go-cased dot access — the keys stay as written, so `JSON.stringify` keeps
 * them and a non-identifier key (`'data-x'`) is still found. Omitted members
 * stay absent; an `undefined` member is present, holding `bf.Undefined`.
 * Null-means-defer, like the rest of this module.
 */
export function bakeSourceKeyedObjectAsGoMap(ctx: GoEmitContext, expr: ParsedExpr): string | null {
  if (expr.kind !== 'object-literal') return null
  const entries: string[] = []
  for (const prop of expr.properties) {
    if (prop.kind === 'spread') return null
    if (prop.shorthand) return null
    const go = sourceKeyedValueGo(ctx, prop.value)
    if (go === null) return null
    entries.push(`${JSON.stringify(prop.key)}: ${go}`)
  }
  return `map[string]interface{}{${entries.join(', ')}}`
}

/**
 * A member or element of a source-keyed seed (`bakeSourceKeyedObjectAsGoMap`):
 * an object is a source-keyed map, an array an `[]interface{}` of such
 * values, and `undefined` JS `undefined` itself (`bf.Undefined`), which
 * `Object.entries` yields as a present member and `JSON.stringify` drops.
 * The keys are data as written, so an object shaped like a sentinel
 * (`{ $undef: true }`) stays an ordinary map. Null-means-defer.
 */
function sourceKeyedValueGo(ctx: GoEmitContext, value: ParsedExpr): string | null {
  if (isUndefinedIdentifier(value)) return 'bf.Undefined'
  if (value.kind === 'object-literal') return bakeSourceKeyedObjectAsGoMap(ctx, value)
  if (value.kind === 'array-literal' && value.elements.some(e => e.kind === 'object-literal')) {
    const elems: string[] = []
    for (const el of value.elements) {
      const go = sourceKeyedValueGo(ctx, el)
      if (go === null) return null
      elems.push(go)
    }
    return `[]interface{}{${elems.join(', ')}}`
  }
  return parsedLiteralToGo(ctx, value)
}

/**
 * A number literal's value and exact source token, unwrapping a leading unary
 * minus (`-1` parses as `{kind:'unary', op:'-', argument:{literalType:'number'}}`);
 * null for any other shape, and for a literal with no `raw` token (a
 * synthesized one): re-stringifying the parsed VALUE could change spelling,
 * so that defers like every other non-literal shape here.
 */
function numberLiteralOf(expr: ParsedExpr): { value: number; raw: string } | null {
  const folded = foldNegatedNumberLiteral(expr)
  const negated = expr.kind === 'unary' && expr.op === '-'
  const literal = negated ? expr.argument : expr
  if (literal.kind !== 'literal' || literal.literalType !== 'number' || literal.raw === undefined) return null
  if (typeof literal.value !== 'number') return null
  if (!negated) return { value: literal.value, raw: literal.raw }
  // `-0` does not fold: it is the negative zero, spelled by the plan.
  return { value: folded ? folded.value : -literal.value, raw: `-${literal.raw}` }
}

/**
 * A number literal's Go source text (the `New<Component>Props` constructor),
 * spelled from the primitive plan (#3824 step 6): a safe integer is its
 * exact source token; any other literal is `bf.Number` over its JS spelling
 * (an untyped Go constant past 2^63 does not convert to `interface{}`), and
 * `-0` is a run-time negation, since Go constant arithmetic has no negative
 * zero.
 *
 * Shared by `parsedLiteralToGo`'s own number/unary-minus cases below and
 * `convertInitialValue`'s primitive-number branch (`value-lowering.ts`) —
 * the SAME literal needs the SAME handling wherever it's baked.
 */
export function numberLiteralRawGo(expr: ParsedExpr): string | null {
  const literal = numberLiteralOf(expr)
  if (!literal) return null
  const spelled = numberLiteralSpelling(literal.value, null)
  if (spelled.kind === 'native') return literal.raw
  return spelled.kind === 'parse' ? `bf.Number(${JSON.stringify(spelled.text)})` : '-bf.Number(0)'
}

/**
 * The same literal spelled as a template action (a module const inlined into
 * `{{…}}`): `bf_number "1e+21"` / `bf_neg 0`, as the emitter's `literal`
 * spells it.
 */
export function numberLiteralTemplateGo(expr: ParsedExpr): string | null {
  const literal = numberLiteralOf(expr)
  if (!literal) return null
  return Number.isSafeInteger(literal.value) && !Object.is(literal.value, -0) ? literal.raw : goNumberLiteral(literal.value, null)
}

function isUndefinedIdentifier(expr: ParsedExpr): boolean {
  return expr.kind === 'identifier' && expr.name === 'undefined'
}

/** The array-literal case of `parsedLiteralToGo`. */
function arrayLiteralToGo(
  ctx: GoEmitContext,
  expr: Extract<ParsedExpr, { kind: 'array-literal' }>,
  typeInfo?: TypeInfo,
): string | null {
  // Empty array → null so the field stays nil (JSON-marshals as `null`)
  // rather than an empty slice.
  if (expr.elements.length === 0) return null
  const elemType = typeInfo?.kind === 'array' ? typeInfo.elementType : undefined
  const sliceHeader = typeInfo?.kind === 'array' ? typeInfoToGo(ctx, typeInfo) : '[]interface{}'
  const elems: string[] = []
  // An `undefined` element still occupies a slot: JS iterates it and renders
  // an empty row, as it does for `null` (#3610). An element that can hold
  // any value holds JS `undefined` itself (`bf.Undefined`), apart from
  // `null`; a typed element keeps its nil.
  const undefinedElement = sliceHeader === '[]interface{}' || sliceHeader === '[]any' ? 'bf.Undefined' : 'nil'
  for (const el of expr.elements) {
    const go = isUndefinedIdentifier(el) ? undefinedElement : parsedLiteralToGo(ctx, el, elemType)
    // Any non-scalar element (object / call / identifier) defers the WHOLE
    // array — struct-element baking is owned elsewhere.
    if (go === null) return null
    elems.push(go)
  }
  return `${sliceHeader}{${elems.join(', ')}}`
}

export function parsedLiteralToGo(
  ctx: GoEmitContext,
  expr: ParsedExpr,
  typeInfo?: TypeInfo,
): string | null {
  const numberGo = numberLiteralRawGo(expr)
  if (numberGo !== null) return numberGo

  if (expr.kind === 'literal') {
    switch (expr.literalType) {
      case 'string':
        // `value` is the unquoted text; `JSON.stringify` re-quotes it for Go.
        return JSON.stringify(expr.value)
      case 'number':
        // A number literal with no `raw` token (`numberLiteralRawGo` already
        // returned null above) — defer.
        return null
      case 'boolean':
        return expr.value ? 'true' : 'false'
      case 'null':
        return 'nil'
    }
  }

  if (expr.kind === 'array-literal') return arrayLiteralToGo(ctx, expr, typeInfo)

  if (expr.kind === 'object-literal') return objectLiteralToGoStruct(ctx, expr, typeInfo)

  // identifier / call / member / … → defer.
  return null
}

/**
 * An object literal baked as a Go struct literal of the local struct
 * `typeInfo` names, or null to defer: an optional scalar field
 * (`optFieldElemType`) takes `bf.Some` / `bf.Null` / `bf.Undef`.
 */
function objectLiteralToGoStruct(
  ctx: GoEmitContext,
  expr: Extract<ParsedExpr, { kind: 'object-literal' }>,
  typeInfo: TypeInfo | undefined,
): string | null {
  // Bake against a concrete local struct only. The struct's field map is the
  // source of truth for each source key's Go field name (and, by omission,
  // which keys it declares); defer when the target type isn't a known struct.
  const goType = typeInfo ? typeInfoToGo(ctx, typeInfo) : 'interface{}'
  const structFields = ctx.state.localStructFields.get(goType)
  if (!structFields) return null
  const entries: string[] = []
  for (const prop of expr.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) has no static key to match a
    // struct field against — defer the whole object, same as any other
    // unsupported shape.
    if (prop.kind === 'spread') return null
    const goField = structFields.get(prop.key)
    const property = structProperty(ctx, goType, prop.key)
    const fieldType = property && propertyInfoToGo(ctx, property, goType)
    const optElem = fieldType && fieldType.startsWith('bf.Opt[') ? fieldType.slice(7, -1) : null
    if (!prop.shorthand && isUndefinedIdentifier(prop.value)) {
      const seed = explicitUndefinedFieldSeed(fieldType, optElem)
      if (seed !== null && goField) entries.push(`${goField}: ${seed}`)
      continue
    }
    // A shorthand `{ a }` carries an identifier value → lowers to null below
    // and defers the whole object.
    if (!goField) return null
    const go = structFieldValueGo(ctx, prop.value, property, goType)
    if (go === null) return null
    entries.push(`${goField}: ${optElem === null ? go : go === 'nil' ? `bf.Null[${optElem}]()` : `bf.Some[${optElem}](${go})`}`)
  }
  return `${goType}{${entries.join(', ')}}`
}

/** Preserve explicit undefined wherever a field can carry it (#3610). */
function explicitUndefinedFieldSeed(fieldType: string | undefined, optElem: string | null): string | null {
  if (optElem !== null) return `bf.Undef[${optElem}]()`
  return fieldType === 'interface{}' ? 'bf.Undefined' : null
}

/** One property value of {@link objectLiteralToGoStruct}, against the struct field's declared `property`; null to defer. */
function structFieldValueGo(
  ctx: GoEmitContext,
  value: ParsedExpr,
  property: PropertyInfo | undefined,
  goType: string,
): string | null {
  const propType = property?.type
  let go: string | null
  if (value.kind === 'array-literal') {
    // A nested array property (`cells: readonly string[]`, #2087):
    // thread the struct's own declared property type through so the
    // array branch below bakes a properly-typed slice (`[]string{…}`)
    // instead of deferring.
    go = parsedLiteralToGo(ctx, value, propType)
    // An empty nested array (`tags: []`) is an empty slice of the
    // declared type. The top-level empty-array deferral would otherwise
    // drop the whole object, and the signal seed with it (#3447).
    if (go === null && value.elements.length === 0) {
      go = `${propType?.kind === 'array' ? typeInfoToGo(ctx, propType) : '[]interface{}'}{}`
    }
  } else if (value.kind === 'object-literal') {
    // A nested object property (`user: { name: string }`, #2087): bake
    // against a named struct if the declared type resolves to one,
    // else fall back to the capitalized-key inline-map convention.
    const nestedGoType = propType ? typeInfoToGo(ctx, propType) : undefined
    go =
      nestedGoType && ctx.state.localStructFields.has(nestedGoType)
        ? parsedLiteralToGo(ctx, value, propType)
        : bakeInlineObjectAsGoMap(ctx, value)
    // An optional nested struct is held by pointer, plain or in a `bf.Opt`.
    if (go !== null && property && (propertyInfoToGo(ctx, property, goType).startsWith('*') || optFieldElemType(ctx, property)?.startsWith('*'))) {
      go = `&${go}`
    }
  } else {
    go = parsedLiteralToGo(ctx, value)
  }
  return go
}
