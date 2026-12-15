/**
 * Value lowering: convert a JS signal/const initial value into a Go literal for
 * the SSR data context — scalars, prop references, and fully-literal
 * arrays/objects — falling back to `nil`/`0` for anything not reducible to a
 * literal. Pure free functions over a {@link GoEmitContext}.
 */

import { getterCallName } from '../memo/memo-seed-shape.ts'

import type { ParsedExpr, TypeInfo, JsSourceText } from '@barefootjs/jsx'
import {
  asCallbackMethodCall,
  freeVarsInBody,
  isNullishLiteral,
  materializeGetterCalls,
  serializeParsedExpr,
} from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import type { PropFallbackVar } from '../lib/types.ts'
import { capitalizeFieldName } from '../lib/go-naming.ts'
import { escapeGoString } from '../lib/go-emit.ts'
import { bakeSourceKeyedObjectAsGoMap, numberLiteralRawGo, parsedLiteralToGo } from './parsed-literal-to-go.ts'
import { BOXED_CONSTRUCTOR_VALUE } from './static-constructor-value.ts'
import { signalConstructorSeed } from '../type/state-fields.ts'
import { collapseLiteralUnion, typeInfoToGo, withoutNilMembers } from '../type/type-codegen.ts'
import { embeddedPropMemberChain, resolvePropMemberSeed } from './prop-member-seed.ts'
import { nonScalarLiteralDefaultGo, seedPassthroughPropName } from '../props/prop-types.ts'

/** Fallback locals are unavailable when lowering a standalone value. */
const EMPTY_PROP_FALLBACK_VARS: ReadonlyMap<string, PropFallbackVar> = new Map()

/**
 * Unwrap a `T | undefined`/`T | null` union — the controlled-component
 * idiom's widened signal/prop type, e.g. `createSignal<string | undefined>
 * ('one')` — to its single non-nullish PRIMITIVE branch. The `| undefined`/
 * `| null` half is source-level documentation of nullability, not a
 * Go-representable branch or evidence about the INITIAL VALUE (#3061).
 *
 * Only fires for the EXACT shape "one nullish primitive member, one other
 * PRIMITIVE member" — every other two-member union is returned unchanged:
 * - `string | number` (no `undefined`/`null` at all) — picking a branch by
 *   declaration order would silently mistype whichever literal doesn't
 *   match it (e.g. a `number` initial value baked as the `""` string zero
 *   value because `string` happened to sort first in `unionTypes`), worse
 *   than the pre-existing `nil`/unhandled fallback for that genuinely
 *   ambiguous shape.
 * - `T[] | undefined` / `SomeInterface | undefined` — the non-nullish side
 *   isn't a primitive literal-baking decision at all; left on the
 *   pre-existing fallback rather than silently widening the covered scope
 *   to an untested one. The covered scope is what the `#3061 nullable-union
 *   signal seed` unit tests (`go-template-adapter.test.ts`) and the
 *   `signal-optional-init` fixture pin: a string / number / boolean literal
 *   under `| undefined` or `| null`, and the `string | number` bail-out.
 *
 * Shared with `memo-compute.ts`'s boolean-getter classification so the
 * "which half of a nullable union is the real type" decision lives in one
 * place (a looser inline copy there used to accept `boolean | number`).
 */
export function unwrapNullableUnion(typeInfo: TypeInfo): TypeInfo {
  if (typeInfo.kind !== 'union' || typeInfo.unionTypes?.length !== 2) return typeInfo
  const isNullish = (t: TypeInfo): boolean =>
    t.kind === 'primitive' && (t.primitive === 'undefined' || t.primitive === 'null')
  const isOtherPrimitive = (t: TypeInfo): boolean => t.kind === 'primitive' && !isNullish(t)
  const [a, b] = typeInfo.unionTypes
  if (isNullish(a) && isOtherPrimitive(b)) return b
  if (isNullish(b) && isOtherPrimitive(a)) return a
  return typeInfo
}

/**
 * A bare prop-field reference (`in.<Field>`), type-asserted when the prop
 * was flipped to nillable `interface{}` (#2248/#2259/#2260's
 * `resolvePropGoType` flips) while THE CONSUMER's own expected type is a
 * concrete scalar — e.g. `createSignal<boolean | undefined>(props.pressed)`
 * resolves to a plain `bool` signal field (the `| undefined` half doesn't
 * itself trigger a flip), but `props.pressed` now bakes as `interface{}`.
 * A bare `interface{}` value can't assign into a `bool` field/branch (Go
 * compile error) — safely type-assert with a zero-value fallback for the
 * concrete-scalar case instead of the bare field reference. Object/array
 * expected types are left alone (already `interface{}`-compatible).
 *
 * `param.name` is the LOCAL binding — `nillablePropNames` (a source-level
 * analysis set, `collectNillablePropNames`) stays keyed by it — while the
 * emitted `in.<Field>` reference is caller-facing (`sourceName ?? name`,
 * #2525), so the two must resolve separately rather than off one name.
 */
function nillableAwarePropRef(
  ctx: GoEmitContext,
  param: { name: string; sourceName?: string },
  expectedType: TypeInfo,
): string {
  const fieldRef = `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
  if (!ctx.state.nillablePropNames.has(param.name)) return fieldRef
  return assertNillableScalar(fieldRef, expectedType) ?? typedNonScalarPropRef(ctx, param, fieldRef) ?? fieldRef
}

/**
 * The field of an optional slice or map prop that holds its JS value
 * (`interface{}`, `resolvePropGoType`) as the prop's own Go type, through
 * `bf.Coerce`: `null` and `undefined` both become that type's nil there.
 * Null for any other prop.
 */
export function typedNonScalarPropRef(
  ctx: GoEmitContext,
  param: { name: string; sourceName?: string },
  fieldRef: string,
): string | null {
  const binding = ctx.state.currentPropsParams.find(p => p.name === param.name)
  if (!binding?.type) return null
  const goType = ctx.state.propTypeOverrides.get(binding.name) ?? typeInfoToGo(ctx, withoutNilMembers(binding.type))
  if (!goType.startsWith('[]') && !goType.startsWith('map[')) return null
  return `bf.Coerce(*new(${goType}), ${fieldRef})`
}

/**
 * A flipped `interface{}` member (#3323) unboxed into the concrete scalar a
 * non-nillable destination declares — `typeInfoToGo`'s choice, so a
 * `number` lands as `float64`. A number arrives boxed as `float64`
 * (JSON-decoded input) or `int` (a Go caller's literal); either converts. Nil or a mismatched value takes the
 * zero value.
 */
function unboxMemberScalar(ctx: GoEmitContext, ref: string, expectedType: TypeInfo): string | null {
  const scalar = unwrapNullableUnion(expectedType)
  if (scalar.kind !== 'primitive' || scalar.primitive !== 'number') return assertNillableScalar(ref, expectedType)
  const goType = typeInfoToGo(ctx, scalar)
  if (goType !== 'int' && goType !== 'float64') return null
  return unboxToGoScalar(ref, goType)
}

/**
 * `ref` (an `interface{}` value) unboxed into the concrete Go scalar
 * `expectedType` names, zero-defaulting a nil or mismatched value — or null
 * when `expectedType` isn't a string / number / boolean. A number arrives
 * boxed as `float64` (JSON-decoded input) or `int` (a Go caller's literal),
 * so it goes through `unboxToGoScalar`'s type switch rather than a
 * `float64`-only assertion, which would read a boxed `int` as `0`.
 */
function assertNillableScalar(ref: string, expectedType: TypeInfo): string | null {
  const scalar = unwrapNullableUnion(expectedType)
  if (scalar.kind !== 'primitive') return null
  const goType =
    scalar.primitive === 'boolean' ? 'bool' :
    scalar.primitive === 'number' ? 'float64' :
    scalar.primitive === 'string' ? 'string' : null
  if (!goType) return null
  return unboxToGoScalar(ref, goType)
}

/**
 * `ref` (an `interface{}` value) unboxed into the concrete Go scalar
 * `goType` — `string` / `bool` by assertion, `int` / `float64` from either
 * boxed numeric type (JSON-decoded input arrives as `float64`, a Go
 * caller's literal as `int`). Nil or a mismatched value takes the zero
 * value; null when `goType` isn't one of those four.
 */
export function unboxToGoScalar(ref: string, goType: string): string | null {
  if (goType === 'int' || goType === 'float64') {
    return `func() ${goType} { switch v := ${ref}.(type) { case int: return ${goType}(v); case float64: return ${goType}(v) }; return 0 }()`
  }
  if (goType !== 'string' && goType !== 'bool') return null
  const zero = goType === 'bool' ? 'false' : '""'
  return `func() ${goType} { if v, ok := ${ref}.(${goType}); ok { return v }; return ${zero} }()`
}

/**
 * Lower a signal/const initial value to its Go SSR literal: a prop reference
 * becomes `in.<Field>`, a non-literal falls back to the type's zero value.
 */
export function convertInitialValue(
  ctx: GoEmitContext,
  value: string,
  _typeInfo: TypeInfo,
  propsParams?: { name: string; sourceName?: string }[],
  preParsed?: ParsedExpr,
  /** The destination is an `interface{}` field that keeps a nillable seed whole (#3323). */
  ownNillableField = false,
  onDrop?: () => void,
): string {
  // Literal unions collapse to their backing primitive the same way
  // `typeInfoToGo` collapses the field's type — the two MUST agree, or a
  // `string` field gets a `nil` seed (#2477's `go run` failure).
  const fallback = (zero: string) => droppedInitialValue(zero, onDrop)
  const typeInfo = collapseLiteralUnion(_typeInfo)
  const propRef = (param: { name: string; sourceName?: string }): string =>
    // A nullable seed of a prop flipped for it (#3323) bakes into the
    // signal's own `interface{}` field whole, keeping the prop's nil. Any
    // other destination — a memo reading the signal
    // (`getSignalInitialValueAsGo`), a child Input the signal is passed to
    // — keeps `nillableAwarePropRef`'s concrete form.
    ownNillableField && ctx.state.nullableSignalSeedPropNames.has(param.name)
      ? `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
      : nillableAwarePropRef(ctx, param, typeInfo)

  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(value)) {
    const param = propsParams?.find(p => p.name === value)
    if (param) {
      return propRef(param)
    }
    // Module-const seed (#2794/#2815/#2862): a signal seeded from a bare
    // identifier that refers to a module-level const (`const PAYLOAD = 'x';
    // createSignal(PAYLOAD)`, or `const INITIAL: Row[] = [...];
    // createSignal(INITIAL)`) types `unknown` — the analyzer's type
    // inference is text-shaped and never chases an identifier to its
    // declaration — so none of the typed branches below ever see it and
    // this used to fall through to the final `nil`. Checked AFTER the
    // prop lookup so a destructured prop that happens to share the
    // const's name still wins (shadowing). Both resolvers return null
    // for anything that isn't a statically-inlinable module const
    // (a call-initialized const, a loop var, a component-scope const),
    // leaving that case on the pre-existing `nil` path unchanged.
    const inlinedStr = ctx.resolveModuleStringConst(value)
    if (inlinedStr !== null) return inlinedStr
    const inlinedConst = ctx.resolveModuleConstAsGo(value, { kind: 'go-source', bakeType: typeInfo })
    if (inlinedConst !== null) return inlinedConst
  }

  const propSeed = propSliceFallbackSeed(ctx, preParsed, propsParams) ?? passthroughPropSeed(ctx, preParsed, propsParams, propRef)
  if (propSeed !== null) return propSeed

  // A member of an object-typed prop (`createSignal(initial.items)`) bakes
  // as its Input field path (`in.Initial.Items`), typed exactly like the
  // signal's own Props field (`propMemberSeedGoType`). A path that doesn't
  // resolve to a generated struct field refuses loudly (BF101) instead of
  // falling through to the literal-baking branches below (none of which
  // match a `member` node) and silently baking `nil` (#3142).
  const memberSeed = resolvePropMemberSeed(ctx, preParsed, propsParams)
  if (memberSeed?.kind === 'resolved') {
    // A member field flipped to `interface{}` for a nullable seed (#3323)
    // bakes whole only into another `interface{}` destination; a concrete
    // one (a child's `string` Input, a memo) gets the asserted scalar.
    if (memberSeed.goType === 'interface{}' && !ownNillableField) {
      return unboxMemberScalar(ctx, memberSeed.goRef, typeInfo) ?? memberSeed.goRef
    }
    return memberSeed.goRef
  }
  if (memberSeed) {
    ctx.state.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `Signal seeded from '${memberSeed.propName}.${memberSeed.path.join('.')}' has no Go template lowering — ${memberSeed.reason}, so the value cannot be baked into the constructor.`,
      loc: { file: `${ctx.state.componentName}.tsx`, start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
      suggestion: {
        message: `Declare '${memberSeed.propName}' as a required prop with a same-file object type (inline, or an interface/type alias), or pass the value as its own top-level prop.`,
      },
    })
  }
  // The same member chain read INSIDE a larger seed expression
  // (`initial?.label ?? 'none'`) has no lowering either: only a bare chain
  // bakes to a field path, and the literal branches below would bake the
  // type's zero value in its place.
  const embedded = memberSeed ? null : embeddedPropMemberChain(ctx, preParsed, propsParams)
  if (embedded) {
    ctx.state.errors.push({
      code: 'BF101',
      severity: 'error',
      message: `Signal seeded from '${value}' has no Go template lowering — it reads '${embedded.propName}.${embedded.path.join('.')}' inside a larger expression, and only a bare prop member chain can be baked into the constructor.`,
      loc: { file: `${ctx.state.componentName}.tsx`, start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
      suggestion: {
        message: `Pass the computed value as its own top-level prop, or seed the signal from '${embedded.propName}.${embedded.path.join('.')}' alone and derive the rest with a memo.`,
      },
    })
  }

  // A `T | undefined`/`T | null` union's literal initial value silently fell
  // through to `nil` before #3061: `collapseLiteralUnion` above
  // intentionally leaves this heterogeneous union alone (member families
  // differ: `string` vs `undefined`), so none of the primitive/array/
  // interface branches below ever matched. `unwrapNullableUnion` (above)
  // unwraps it to the union's single non-nullish branch for THIS
  // literal-baking decision only — the field itself keeps its `interface{}`
  // type from `typeInfoToGo`, which doesn't collapse this shape either — an
  // `interface{}` holding a baked Go string/bool/float64 still renders
  // correctly through `{{.Field}}`/`title="{{.Field}}"`, and the
  // `undefined` step of a toggling signal keeps its `nil` zero value on the
  // branches that don't match below.
  const literalTypeInfo = unwrapNullableUnion(typeInfo)
  // ...but a nullish initial value of that union is the absent value
  // itself, not a literal of the non-nullish branch: it stays the field's
  // `nil`. Baking it as the branch's zero value (`""`, `0`) rendered an
  // attribute Hono omits (`title=""`, `data-n="0"`) — `createSignal<string |
  // undefined>(undefined)` and the equivalent zero-arg `createSignal<T>()`
  // (#3215).
  if (literalTypeInfo !== typeInfo && isNullishLiteral(preParsed)) return 'nil'

  if (literalTypeInfo.kind === 'primitive') {
    if (literalTypeInfo.primitive === 'boolean') {
      // Structural first: the SAME initial value, already parsed
      // (`SignalInfo.parsed`/module-const `parsed`) — text-matching
      // `value === 'true'` is the fallback for a caller with no `preParsed`
      // (an unsupported shape `tsNodeToParsedExpr` couldn't represent).
      if (preParsed?.kind === 'literal' && preParsed.literalType === 'boolean' && typeof preParsed.value === 'boolean') {
        return preParsed.value ? 'true' : 'false'
      }
      return value === 'true' ? 'true' : falseInitialValue(value, fallback)
    }
    if (literalTypeInfo.primitive === 'number') {
      // Structural first — `numberLiteralRawGo` unwraps a leading unary minus
      // (#2168 math-methods: `createSignal(-7.6)`) off the literal's OWN
      // `raw` token (exact source spelling, never a re-stringified value).
      const numGo = preParsed ? numberLiteralRawGo(preParsed) : null
      if (numGo !== null) return numGo
      // Text fallback for a caller with no `preParsed`. Leading `-` handled
      // the same way (without it, a negative initial value never matches
      // either literal shape below and silently falls to the `0`
      // zero-value fallback, regardless of the field's Go type).
      if (/^-?\d+$/.test(value)) return value
      if (/^-?\d+\.\d+$/.test(value)) return value
      return fallback('0')
    }
    if (literalTypeInfo.primitive === 'string') {
      // Structural first: `JSON.stringify` re-quotes/escapes the literal's
      // unquoted `value` for Go — correct for any embedded quote/backslash,
      // unlike the text fallback's blind `'` → `"` swap below.
      if (preParsed?.kind === 'literal' && preParsed.literalType === 'string' && typeof preParsed.value === 'string') {
        return JSON.stringify(preParsed.value)
      }
      if (value.startsWith("'") && value.endsWith("'")) {
        return value.replace(/'/g, '"')
      }
      if (value.startsWith('"') && value.endsWith('"')) {
        return value
      }
      // A `.map(cb).join(sep)` chain (#2492): the analyzer's `.join()`
      // trailing-suffix rule (`inferTypeFromValue`) types a signal carrying
      // this shape `string`, so it lands HERE rather than the `array`
      // branch below — bake it the same way a memo's derived `.map().join()`
      // value bakes (`memoInitialFromParsedBody`'s sibling arm in
      // `memo-compute.ts`), through the runtime evaluator's `MapEval` +
      // `Join` composition, instead of falling to the `""` zero value.
      if (preParsed) {
        const chain = matchMapJoinChain(preParsed)
        if (chain) {
          const chainGo = mapJoinChainToGo(ctx, chain, [], propsParams ?? [], EMPTY_PROP_FALLBACK_VARS)
          if (chainGo !== null) return chainGo
        }
      }
      return fallback('""')
    }
  }

  if (literalTypeInfo.kind === 'array') {
    return jsLiteralToGo(ctx, literalTypeInfo, preParsed) ?? fallback('nil')
  }

  // A named local type: a string alias, a struct, or another alias (#3542).
  if (literalTypeInfo.kind === 'interface' && literalTypeInfo.raw) {
    const named = namedLocalTypeSeed(ctx, literalTypeInfo, literalTypeInfo.raw, value, preParsed, fallback)
    if (named !== null) return named
  }

  // An object-literal seed whose field is not a named struct (#3353): a
  // nullable union of an object type (`createSignal<User | undefined>({…})`,
  // or an inline `{ name?: string } | undefined`) types the field
  // `interface{}`, and an untyped seed (`createSignal({…})`) types it
  // `map[string]interface{}`. Bake the literal into either rather than `nil`,
  // which every read rendered as absent. It bakes as a map keyed by the
  // source property names: `bf_get` reads members by those names, an
  // omitted optional member stays absent (a struct would zero-fill it), and
  // `bf_json` serializes the object with its source keys, as on Hono. Any
  // other field type keeps `nil`.
  if (preParsed?.kind === 'object-literal') {
    const fieldGo = typeInfoToGo(ctx, typeInfo)
    if (fieldGo === 'interface{}' || fieldGo === 'map[string]interface{}') {
      const map = bakeSourceKeyedObjectAsGoMap(ctx, preParsed)
      if (map !== null) return map
    }
  }

  return nilInitialValue(preParsed, fallback)
}

function droppedInitialValue(zero: string, onDrop?: () => void): string {
  onDrop?.()
  return zero
}

function falseInitialValue(value: string, fallback: (zero: string) => string): string {
  return value === 'false' ? 'false' : fallback('false')
}

function nilInitialValue(parsed: ParsedExpr | undefined, fallback: (zero: string) => string): string {
  return isNullishLiteral(parsed) ? 'nil' : fallback('nil')
}

/** A seed that reads a prop whole (`props.x`, `x ?? 'd'`): that prop's field, else null. */
function passthroughPropSeed(
  ctx: GoEmitContext,
  preParsed: ParsedExpr | undefined,
  propsParams: { name: string; sourceName?: string }[] | undefined,
  propRef: (param: { name: string; sourceName?: string }) => string,
): string | null {
  const propName = seedPassthroughPropName(ctx, preParsed)
  const param = propName ? propsParams?.find(p => p.name === propName) : undefined
  return param ? propRef(param) : null
}

/**
 * A slice prop seed with an array-literal fallback (`props.items ?? [{ id:
 * 'z' }]`, or `items || [...]`): the prop's slice when the caller passed one,
 * else the fallback baked as that slice. An array is never falsy, so `||`
 * falls back exactly when `??` does. Null for any other seed, so a scalar
 * fallback keeps its hoisted local and the bare prop read its field.
 */
function propSliceFallbackSeed(
  ctx: GoEmitContext,
  preParsed: ParsedExpr | undefined,
  propsParams: { name: string; sourceName?: string }[] | undefined,
): string | null {
  if (preParsed?.kind !== 'logical' || (preParsed.op !== '??' && preParsed.op !== '||')) return null
  if (preParsed.right.kind !== 'array-literal') return null
  const propName = seedPassthroughPropName(ctx, preParsed)
  if (!propName || !propsParams?.some(p => p.name === propName)) return null
  const param = ctx.state.currentPropsParams.find(p => p.name === propName)
  // A destructure default (`{ items: rows = [] }`) applies to an undefined
  // prop only (`optDefaultedInputRead`), before `??` / `||` reads the
  // binding: the field's nil is then an explicit `null`, the fallback's cue
  // as it is for a prop with no default. Any other default keeps the
  // defaulted prop read.
  if (!param || (param.defaultValue !== undefined && nonScalarLiteralDefaultGo(ctx, param, typeInfoToGo(ctx, param.type)) === null)) return null
  const goType = typeInfoToGo(ctx, param.type)
  if (!goType.startsWith('[]')) return null
  const fallback = parsedLiteralToGo(ctx, preParsed.right, param.type)
  if (fallback === null) return null
  const ref = `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
  const typed = ctx.state.nillablePropNames.has(param.name) ? typedNonScalarPropRef(ctx, param, ref) ?? ref : ref
  return `func() ${goType} { if !bf.IsNullish(${ref}) { return ${typed} }; return ${fallback} }()`
}

/**
 * The seed of a signal typed by a named local type, or null to fall through:
 * a string alias keeps its string value, a struct bakes its object literal
 * (or its zero value), and any other local alias (a union mixing in a
 * non-string member, `type Size = 'auto' | number`) types the field
 * `interface{}`, which holds a scalar literal seed as it is (#3542).
 */
function namedLocalTypeSeed(
  ctx: GoEmitContext,
  literalTypeInfo: TypeInfo,
  raw: string,
  value: string,
  preParsed: ParsedExpr | undefined,
  fallback: (zero: string) => string,
): string | null {
  const aliasBase = ctx.state.localTypeAliases.get(raw)
  if (aliasBase === 'string') {
    if (value.startsWith("'") || value.startsWith('"')) {
      return value.replace(/'/g, '"')
    }
    return fallback('""')
  }
  // A struct-backed `interface` kind (an explicitly-typed object signal,
  // `createSignal<User>({...})`) — #2168 signal-object-field. Mirrors the
  // `array` branch above: `jsLiteralToGo` → `parsedLiteralToGo`'s
  // object-literal case already bakes an object literal against a named
  // local struct correctly (proven by the existing typed-array-of-objects
  // test); it just wasn't reachable from a SCALAR struct signal, which
  // fell straight through to `nil` — a compile error for a non-pointer
  // struct field (`cannot use nil as User value in struct literal`), not
  // merely a silently-dropped initial value.
  if (ctx.state.localStructFields.has(raw)) {
    const baked = jsLiteralToGo(ctx, literalTypeInfo, preParsed)
    if (baked !== null) return baked
    // Baking failed (a non-literal initial value, or no `preParsed` tree)
    // — `nil` is STILL invalid Go for this non-pointer struct field, so
    // the same compile error would resurface for any such case (Copilot
    // review, #2201). The struct's own zero value (`User{}`) is the
    // correct fallback here — mirrors this function's own docstring
    // ("falls back to the type's zero value") for every other typed
    // branch above.
    return fallback(`${raw}{}`)
  }
  // Any other local alias (a union mixing in a non-string member,
  // `type Size = 'auto' | number`) types the field `interface{}`, which
  // holds a scalar literal seed as it is instead of nil (#3542).
  return ctx.state.localTypeNames.has(raw) ? scalarLiteralGo(preParsed) : null
}

/** The Go spelling of a string, number or boolean literal seed, else null. */
function scalarLiteralGo(parsed: ParsedExpr | undefined): string | null {
  if (parsed?.kind !== 'literal') return null
  if (typeof parsed.value === 'string') return JSON.stringify(parsed.value)
  if (typeof parsed.value === 'number' && Number.isFinite(parsed.value)) return String(parsed.value)
  if (typeof parsed.value === 'boolean') return String(parsed.value)
  return null
}

/**
 * Lower a fully-literal value — from the analyzer's carried `ParsedExpr` tree —
 * to a Go literal typed as `typeInfo`:
 *
 *   `["x", "y"]`    (string[])  → `[]string{"x", "y"}`
 *   `["x", "y"]`    (unknown[]) → `[]interface{}{"x", "y"}`
 *   `[{ id: "a" }]` (Item[])    → `[]Item{Item{ID: "a"}}`
 *
 * Returns null (caller keeps `nil`) for a non-literal, or a shape that can't be
 * expressed in the target type (e.g. an object in a `[]interface{}`, unreachable
 * via the template's struct-field access).
 */
export function jsLiteralToGo(
  ctx: GoEmitContext,
  typeInfo: TypeInfo,
  preParsed?: ParsedExpr,
): string | null {
  if (preParsed) {
    const structured = parsedLiteralToGo(ctx, preParsed, typeInfo)
    if (structured !== null) return structured
  }
  return null
}

/**
 * `objectLiteralToGoComposite`'s destination: either the historical
 * `map[string]interface{}` convention, or a synthesized/named Go struct
 * (`ChildComponentShape.structTypedObjectParams`, #2925) — the two are NOT
 * Go-interchangeable, so which one applies must be decided by the caller
 * against the actual destination field's registered shape, never guessed
 * from the literal's own contents.
 */
export type ObjectLiteralBakeTarget =
  | { kind: 'map' }
  | { kind: 'struct'; goType: string; fields: ReadonlyMap<string, string> }

/**
 * Bake a flat object literal (`{ align: 'start' }`) into a Go
 * `map[string]interface{}` (keyed by SOURCE property names, so it round-trips
 * through `bf_json` like `JSON.stringify`) or a named struct literal (keyed by
 * `target.fields`' Go field names) — see `ObjectLiteralBakeTarget`. Returns
 * null for a non-object / shorthand / nested / empty object, an unresolvable
 * property value, or (struct target only) a source key the struct doesn't
 * declare.
 *
 * `resolveIdentifier`, when given, is consulted for a property value that's a
 * bare identifier (`{ v: count }`) and `parsedLiteralToGo` alone can't bake
 * (it deliberately defers on identifier/call/member operands) — e.g. a local
 * signal/memo getter's own constructor-time seed (#2925). It returns ALREADY-
 * LOWERED Go source for the SAME destination this composite literal is being
 * built for (exactly what `parsedLiteralToGo` itself would have returned for
 * a literal), not a `ParsedExpr` to re-lower — a signal's seed is frequently
 * `in.Label` / a hoisted fallback-var name / an inlined module const, none of
 * which is itself a literal tree. Returning `null` means "can't resolve this
 * name," which defers the WHOLE object literal, same as any other
 * unresolvable property.
 */
export function objectLiteralToGoComposite(
  ctx: GoEmitContext,
  expr: ParsedExpr,
  target: ObjectLiteralBakeTarget,
  resolveIdentifier?: (name: string, key: string) => string | null,
): string | null {
  if (expr.kind !== 'object-literal') return null
  const entries: string[] = []
  for (const prop of expr.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) has no static key to bake as a Go
    // field/map-entry — bail, same as any other unsupported shape.
    if (prop.kind === 'spread') return null
    if (prop.shorthand) return null
    let val = parsedLiteralToGo(ctx, prop.value)
    const name = prop.value.kind === 'identifier' ? prop.value.name : getterCallName(prop.value)
    if (val === null && name && resolveIdentifier) val = resolveIdentifier(name, prop.key)
    if (val === null) return null
    if (target.kind === 'map') {
      entries.push(`${JSON.stringify(prop.key)}: ${val}`)
    } else {
      const goField = target.fields.get(prop.key)
      if (!goField) return null
      entries.push(`${goField}: ${val}`)
    }
  }
  if (entries.length === 0) return null
  return target.kind === 'map'
    ? `map[string]interface{}{${entries.join(', ')}}`
    : `${target.goType}{${entries.join(', ')}}`
}

/**
 * Bake a flat object literal (`{ align: 'start' }`) into a Go
 * `map[string]interface{}` keyed by SOURCE property names, so it round-trips
 * through `bf_json` like `JSON.stringify` (only the supplied keys, no zero-filled
 * struct fields). Used for an inline object passed to a child's optional object
 * prop. Returns null for a non-object / shorthand / nested / empty object.
 * Thin wrapper over `objectLiteralToGoComposite` with a `'map'` target, kept
 * for this function's two other (map-only, no identifier resolution) callers.
 */
export function objectLiteralToGoMap(
  ctx: GoEmitContext,
  expr: ParsedExpr,
  resolveIdentifier?: (name: string, key: string) => string | null,
): string | null {
  return objectLiteralToGoComposite(ctx, expr, { kind: 'map' }, resolveIdentifier)
}

/**
 * The hoisted `props.X ?? N` local (`collectPropFallbackVars`) that seeds
 * `parsed`: only when `parsed` is `props.X ?? N` with that local's own `N`.
 * The local is keyed by prop, so another seed of the same prop with another
 * fallback, or a bare read of it, is not its value (#3577).
 */
export function seedFallbackVar(
  ctx: GoEmitContext,
  parsed: ParsedExpr | undefined,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): PropFallbackVar | undefined {
  const match = ctx.extractPropFallbackFromParsed(parsed)
  const hoisted = match ? propFallbackVars.get(match.propName) : undefined
  return hoisted !== undefined && hoisted.goFallback === match?.goFallback ? hoisted : undefined
}

/**
 * Get a signal's initial value as Go code — a literal, or a props reference
 * (`in.<Field>`, or the hoisted fallback var when `props.X ?? N` has one).
 * Reports a fallback to the constructor seed resolver. The evaluator can
 * decline an unresolved operand instead of substituting zero.
 *
 * `signalType`, when passed, drives the same nillable-prop type-assertion
 * `convertInitialValue` applies (#2260) — a caller resolving a getter as the
 * operand of a boolean condition/ternary branch (`resolveGetterValueAsGo`)
 * needs a concrete-typed result, not a bare `interface{}` field reference,
 * when the referenced prop was flipped to nillable. Omitted by call sites
 * that splice the result into an `interface{}`-typed context (e.g. a
 * `map[string]any{...}` env entry), where the bare reference is fine.
 *
 * `parsed` (the signal's own `SignalInfo.parsed`) lets a prop-member seed
 * (`createSignal(initial.items)`) resolve to the same Input field path
 * `convertInitialValue` bakes (`resolvePropMemberSeed`).
 */
export function getSignalInitialValueAsGo(
  ctx: GoEmitContext,
  initialValue: JsSourceText,
  propsParams: { name: string; sourceName?: string }[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar> = EMPTY_PROP_FALLBACK_VARS,
  signalType?: TypeInfo,
  parsed?: ParsedExpr,
  onDrop?: () => void,
  omitUnresolved = false,
): string | null {
  // A prop-member seed (`initial.items`) reads its Input field path — the
  // same value `convertInitialValue` bakes into the signal's own field.
  const memberSeed = resolvePropMemberSeed(ctx, parsed, propsParams)
  if (memberSeed?.kind === 'resolved') return memberSeed.goRef

  const propRef = (param: { name: string; sourceName?: string }): string =>
    signalType
      ? nillableAwarePropRef(ctx, param, signalType)
      : `in.${capitalizeFieldName(param.sourceName ?? param.name)}`

  // A bare prop read is the prop itself, not a sibling seed's hoisted
  // `x ?? N` local (#3577).
  const directParam = propsParams.find(p => p.name === initialValue)
  if (directParam) return propRef(directParam)

  const propName = seedPassthroughPropName(ctx, parsed)
  const param = propName ? propsParams.find(p => p.name === propName) : undefined
  if (param) {
    const hoisted = seedFallbackVar(ctx, parsed, propFallbackVars)
    if (hoisted) return hoisted.varName
    return propRef(param)
  }

  // single quotes are normalized to Go double quotes
  if (/^-?\d+$/.test(initialValue)) {
    return initialValue
  }
  if (/^-?\d+\.\d+$/.test(initialValue)) {
    return initialValue
  }
  if (initialValue === 'true' || initialValue === 'false') {
    return initialValue
  }
  if ((initialValue.startsWith("'") && initialValue.endsWith("'")) ||
      (initialValue.startsWith('"') && initialValue.endsWith('"'))) {
    return initialValue.replace(/'/g, '"')
  }

  return omitUnresolved ? null : droppedInitialValue('0', onDrop)
}

/**
 * A value-producing `.map(cb).join(sep)` chain — `<object>.map((param) =>
 * <body>).join(<sepExpr>)` — the constructor-Go-source analogue of the
 * template-position `bf_join (bf_map_eval …)` lowering (`emitMapEval`,
 * `go-emit.ts`). `.join(...)` folds to the `array-method` IR node at parse
 * time (`expression-parser.ts`); its `object` is recognised as a `.map(cb)`
 * callback call via `asCallbackMethodCall` (the same recognition
 * `matchFilterArmMemo`, `memo-compute.ts`, uses for `.filter`). Returns the
 * receiver array, the mapper arrow, and the join separator argument (absent
 * when `.join()` was called with no argument — JS defaults to `,`), or null
 * when `expr` isn't this shape.
 */
export function matchMapJoinChain(expr: ParsedExpr): {
  object: ParsedExpr
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>
  sepArg?: ParsedExpr
} | null {
  if (expr.kind !== 'array-method' || expr.method !== 'join') return null
  const mapCb = asCallbackMethodCall(expr.object)
  if (!mapCb || mapCb.method !== 'map') return null
  return { object: mapCb.object, arrow: mapCb.arrow, sepArg: expr.args[0] }
}

/**
 * Resolve a `.map().join()` chain's receiver array to a Go expression — a
 * signal-backed field, a prop field, or an inline array literal.
 *
 * A SIGNAL receiver (`items()`) re-derives the signal's own initial value
 * from ITS OWN initializer (`convertInitialValue`, baked against the
 * synthesised element struct in `state.synthStructTypes` when one was
 * inferred for it) rather than referencing a struct field — this expression
 * is itself one field value inside the SAME `<Props>{ ... }` composite
 * literal the signal's own field is being built into, so it can't reference
 * a sibling field by name. Mirrors `resolveGetterValueAsGo` /
 * `getSignalInitialValueAsGo`'s existing convention of re-deriving a
 * referenced signal rather than pointing at a not-yet-assigned field.
 *
 * A PROP receiver (`props.X` / bare destructured `X`) resolves to a bare
 * `in.<Field>` reference, mirroring `matchFilterArmMemo`'s `itemsField` (no
 * nillable-scalar type assertion — the receiver is an array, never one of
 * the scalar kinds that assertion guards).
 *
 * An array-LITERAL receiver bakes element-by-element: an object element goes
 * through `objectLiteralToGoMap` (a plain `map[string]interface{}`, source-
 * cased keys) rather than `jsLiteralToGo`'s struct-backed baking, since this
 * nested literal is a `.map()` RECEIVER, not a signal's own typed value, and
 * so has no named struct synthesised for it.
 *
 * @returns the Go expression, or null when the receiver isn't one of the
 *   three shapes above, or an object-array-literal element doesn't bake.
 */
function resolveMapJoinBaseAsGo(
  ctx: GoEmitContext,
  object: ParsedExpr,
  signals: { getter: string; initialValue: JsSourceText; type?: TypeInfo; parsed?: ParsedExpr }[],
  propsParams: { name: string; sourceName?: string }[],
): string | null {
  if (object.kind === 'call' && object.callee.kind === 'identifier' && object.args.length === 0) {
    const calleeName = object.callee.name
    const sig = signals.find(s => s.getter === calleeName)
    if (sig) {
      const bakeType = ctx.state.synthStructTypes.get(sig.getter) ?? sig.type ?? { kind: 'array', raw: 'unknown[]' }
      return signalConstructorSeed(ctx, sig, propsParams, EMPTY_PROP_FALLBACK_VARS, BOXED_CONSTRUCTOR_VALUE, {
        lower: (signal, onDrop) => convertInitialValue(ctx, signal.initialValue, bakeType, propsParams, signal.parsed, false, onDrop),
      })
    }
  }

  const propName =
    object.kind === 'member' && !object.computed && object.object.kind === 'identifier' && object.object.name === 'props'
      ? object.property
      : object.kind === 'identifier'
        ? object.name
        : null
  const param = propName ? propsParams.find(p => p.name === propName) : undefined
  if (param) {
    return `in.${capitalizeFieldName(param.sourceName ?? param.name)}`
  }

  if (object.kind === 'array-literal') {
    if (object.elements.length === 0) return '[]interface{}{}'
    const elems: string[] = []
    for (const el of object.elements) {
      const go = el.kind === 'object-literal' ? objectLiteralToGoMap(ctx, el) : parsedLiteralToGo(ctx, el)
      if (go === null) return null
      elems.push(go)
    }
    return `[]interface{}{${elems.join(', ')}}`
  }

  return null
}

/** `.map`/`.filter` → the runtime evaluator function that composes it. Both
 *  take `items any` and return `[]any` (`eval.go`), so nesting one call's
 *  result straight into another's `items` argument is exactly `.a().b()`'s
 *  JS semantics — no expression-tree fusion needed (#2696 review). */
const CALLBACK_EVAL_FUNC: Record<string, string> = { map: 'bf.MapEval', filter: 'bf.FilterEval' }

/**
 * Lower ONE `.map(cb)`/`.filter(cb)` step to a runtime-evaluator call over an
 * already-resolved `itemsGo` Go expression: `bf.MapEval(<itemsGo>,
 * "<projJSON>", "<param>", <envMap>)` (or `bf.FilterEval` for `.filter`).
 * Shared by {@link resolveMapChainAsGo} (an intermediate step feeding the
 * NEXT step's `items`) and {@link mapJoinChainToGo} (the outermost step,
 * whose result feeds `bf.Join`).
 *
 * @returns the Go expression, or null when the callback body isn't
 *   representable to the runtime evaluator (`serializeParsedExpr` refusal)
 *   or a captured free variable doesn't resolve.
 */
function callbackStepToGo(
  ctx: GoEmitContext,
  method: string,
  itemsGo: string,
  arrow: Extract<ParsedExpr, { kind: 'arrow' }>,
  signals: { getter: string; initialValue: JsSourceText; type?: TypeInfo; parsed?: ParsedExpr }[],
  propsParams: { name: string; sourceName?: string }[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): string | null {
  const evalFunc = CALLBACK_EVAL_FUNC[method]
  if (!evalFunc) return null

  const knownGetterNames = new Set(signals.map(s => s.getter))
  const materialized = materializeGetterCalls(arrow.body, knownGetterNames)
  const projJSON = serializeParsedExpr(materialized)
  if (projJSON === null) return null

  const paramName = arrow.params[0] ?? '_'
  const freeVars = freeVarsInBody(materialized, new Set(arrow.params))
  const envEntries: string[] = []
  for (const name of freeVars) {
    const sig = signals.find(s => s.getter === name)
    let goExpr: string | null = null
    const freeVarParam = propsParams.find(p => p.name === name)
    if (sig) {
      goExpr = signalConstructorSeed(ctx, sig, propsParams, propFallbackVars, BOXED_CONSTRUCTOR_VALUE, {
        lower: (_signal, onDrop) =>
          getSignalInitialValueAsGo(ctx, sig.initialValue, propsParams, propFallbackVars, sig.type, sig.parsed, onDrop),
      })
    } else if (freeVarParam) {
      const hoisted = propFallbackVars.get(name)
      goExpr = hoisted ? hoisted.varName : `in.${capitalizeFieldName(freeVarParam.sourceName ?? name)}`
    }
    if (goExpr === null) return null
    envEntries.push(`${JSON.stringify(name)}: ${goExpr}`)
  }
  const envMap = `map[string]any{${envEntries.join(', ')}}`

  return `${evalFunc}(${itemsGo}, "${escapeGoString(projJSON)}", ${JSON.stringify(paramName)}, ${envMap})`
}

/**
 * Resolve a `.map()`/`.filter()` CHAIN of any depth to a Go expression:
 * peel off callback-method layers one at a time (`asCallbackMethodCall`),
 * composing a `bf.MapEval`/`bf.FilterEval` call around the PREVIOUS layer's
 * result for each one, down to the base receiver
 * ({@link resolveMapJoinBaseAsGo} — a signal call, prop field, or array
 * literal). `rows().map(t => ({ id: t.id, … })).map(r => r.id)` composes as
 * `bf.MapEval(bf.MapEval(<rows>, "{id:t.id,…}", "t", {}), "r.id", "r", {})`
 * — before this, only a chain whose FIRST layer already matched a base
 * shape resolved; a nested map/filter layer silently fell to `null` (#2696
 * review: `map-object-literal-body`'s two chained `.map()`s).
 *
 * @returns the Go expression, or null when the base receiver doesn't
 *   resolve or any layer's callback isn't representable
 *   ({@link callbackStepToGo}).
 */
function resolveMapChainAsGo(
  ctx: GoEmitContext,
  expr: ParsedExpr,
  signals: { getter: string; initialValue: JsSourceText; type?: TypeInfo; parsed?: ParsedExpr }[],
  propsParams: { name: string; sourceName?: string }[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): string | null {
  const cb = asCallbackMethodCall(expr)
  if (cb && cb.method in CALLBACK_EVAL_FUNC) {
    const innerGo = resolveMapChainAsGo(ctx, cb.object, signals, propsParams, propFallbackVars)
    if (innerGo === null) return null
    return callbackStepToGo(ctx, cb.method, innerGo, cb.arrow, signals, propsParams, propFallbackVars)
  }
  return resolveMapJoinBaseAsGo(ctx, expr, signals, propsParams)
}

/**
 * Lower a `.map(cb).join(sep)` chain (matched by {@link matchMapJoinChain})
 * to a `bf.Join(<chain>, <sep>)` Go expression, where `<chain>` is the
 * chain's OWN `.map()` step composed by {@link callbackStepToGo} over
 * whatever {@link resolveMapChainAsGo} resolves its receiver to (a base
 * shape, or one or more nested `.map()`/`.filter()` layers) — the
 * constructor-source analogue of `matchFilterArmMemo`'s `bf.FilterEval`
 * emit (`memo-compute.ts`), reusing the SAME runtime evaluator functions
 * (`MapEval`/`FilterEval`, `eval.go`; `Join`, `bf.go`) the template-position
 * `bf_map_eval`/`bf_join` lowering already calls. Shared by a memo's
 * derived value (`memoInitialFromParsedBody`'s concatenation-chain arm and
 * bare-chain arm) and a SIGNAL's own initializer (`convertInitialValue`'s
 * `string` branch, #2492).
 *
 * @returns the Go expression, or null when the receiver doesn't resolve
 *   ({@link resolveMapChainAsGo}), the projection body isn't representable
 *   to the runtime evaluator (`serializeParsedExpr` refusal), a captured
 *   free variable doesn't resolve, or the separator isn't a string literal
 *   (a dynamic separator — out of scope for this arm).
 */
export function mapJoinChainToGo(
  ctx: GoEmitContext,
  chain: { object: ParsedExpr; arrow: Extract<ParsedExpr, { kind: 'arrow' }>; sepArg?: ParsedExpr },
  signals: { getter: string; initialValue: JsSourceText; type?: TypeInfo; parsed?: ParsedExpr }[],
  propsParams: { name: string; sourceName?: string }[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): string | null {
  const itemsGo = resolveMapChainAsGo(ctx, chain.object, signals, propsParams, propFallbackVars)
  if (itemsGo === null) return null

  const mapGo = callbackStepToGo(ctx, 'map', itemsGo, chain.arrow, signals, propsParams, propFallbackVars)
  if (mapGo === null) return null

  let sepGo: string
  if (!chain.sepArg) {
    sepGo = JSON.stringify(',')
  } else if (chain.sepArg.kind === 'literal' && chain.sepArg.literalType === 'string') {
    sepGo = JSON.stringify(chain.sepArg.value)
  } else {
    return null
  }

  return `bf.Join(${mapGo}, ${sepGo})`
}
