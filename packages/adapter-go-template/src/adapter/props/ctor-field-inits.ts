/**
 * The state-field initializers of the `New<Name>Props` constructor (#3425):
 * how each prop, signal and memo field of the returned `<Name>Props` literal
 * gets its constructor-time value, and the locals those values share.
 *
 * `generateNewPropsFunction` (the orchestrator in `go-template-adapter.ts`)
 * decides the order and emits the nested-rows, context, child-instance and
 * spread parts; the decisions about a prop's, signal's or memo's own seed
 * live here as free functions over a {@link GoEmitContext}, next to the
 * field typing in `type/state-fields.ts` they must agree with:
 *
 * - {@link emitPropFallbackLocals} — the hoisted `props.X ?? N` locals.
 * - {@link hoistSiblingMemoLocals} — memos an earlier filter-arm sibling
 *   reads, computed once into a local.
 * - {@link emitPropFieldInits} — each prop field, with its destructure
 *   default, a shared signal fallback or a shadowing memo's fallback folded in.
 * - {@link emitSignalFieldInits} — each signal field's seed.
 * - {@link emitMemoFieldInits} — each memo field's seed.
 */

import { isElidedFactoryGetter, type ComponentIR } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import { finishConstructorSeed } from '../value/static-constructor-value.ts'
import { applyGoFallback } from '../lib/go-emit.ts'
import { GO_KEYWORDS, capitalizeFieldName } from '../lib/go-naming.ts'
import { propsFieldName } from '../lib/props-field-names.ts'
import type { PropFallbackVar } from '../lib/types.ts'
import { filterArmEarlierSiblingRefs, memoPropFallback } from '../memo/memo-compute.ts'
import { getterFieldRepresentation, sharedFieldFallbackVar, signalConstructorSeed } from '../type/state-fields.ts'
import { defaultedBindingGo, resolvePropGoType, seedPassthroughPropName } from './prop-types.ts'

/**
 * Signal-time prop fallbacks: `createSignal(props.X ?? N)` hoists `N` as a
 * local so the signal, any derived memo, and the prop field share one
 * fallback-applied value. Go zero values can't tell an explicit `Initial: 0`
 * from an omitted field, so it also fires on the type's zero value.
 */
export function emitPropFallbackLocals(
  lines: string[],
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): void {
  for (const [, info] of propFallbackVars) {
    if (info.assertType) {
      // Nillable-lowered prop (#2248): the `interface{}` field makes
      // "absent" (nil) distinguishable from an explicit `''`/`0`/`false`,
      // so the fallback applies ONLY on nil — JS `??` semantics. Numbers
      // coerce through the runtime (an untyped `Size: 3` literal boxes as
      // int even into a float64-shaped prop); string/bool assert directly.
      const deref =
        info.assertType === 'int' ? `bf.ToInt(in.${info.fieldName})`
        : info.assertType === 'float64' ? `bf.ToFloat64(in.${info.fieldName})`
        : `in.${info.fieldName}.(${info.assertType})`
      lines.push(`\tvar ${info.varName} ${info.assertType} = ${info.goFallback}`)
      lines.push(`\tif !bf.IsNullish(in.${info.fieldName}) {`)
      lines.push(`\t\t${info.varName} = ${deref}`)
      lines.push(`\t}`)
    } else {
      lines.push(`\t${info.varName} := in.${info.fieldName}`)
      // A boxed local holds the prop's JS value: `??` replaces a nullish one.
      lines.push(info.boxed ? `\tif bf.IsNullish(${info.varName}) {` : `\tif ${info.varName} == ${info.zeroLiteral} {`)
      lines.push(`\t\t${info.varName} = ${info.goFallback}`)
      lines.push(`\t}`)
    }
  }
  if (propFallbackVars.size > 0) lines.push('')
}

/**
 * Sibling-memo hoisting (#2075/#2077 review finding 3): a filter-arm memo
 * whose predicate free vars reference an EARLIER sibling memo would
 * otherwise recompute that sibling's whole expression a second time
 * inline in its `bf.FilterEval` env map, duplicating it against the
 * sibling's own field. Two-pass: first collect which memos are
 * referenced this way, then hoist each into a local emitted once before
 * the `return`; the memo-field loop ({@link emitMemoFieldInits}, and the
 * referencing memo's own env-map entry, via `ctx.state.hoistedMemoLocals`)
 * both reuse the local instead of re-emitting the expression. Declared
 * `var name Type = value` (not `:=`) because an unresolved computation can
 * fall back to the bare `nil` literal, which `:=` can't type-infer.
 */
export function hoistSiblingMemoLocals(
  ctx: GoEmitContext,
  lines: string[],
  ir: ComponentIR,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
): void {
  const hoistNames = new Set<string>()
  for (const memo of ir.metadata.memos) {
    for (const name of filterArmEarlierSiblingRefs(ctx, memo, ir.metadata.signals, ir.metadata.propsParams)) {
      hoistNames.add(name)
    }
  }
  if (hoistNames.size === 0) return
  for (const memo of ir.metadata.memos) {
    if (!hoistNames.has(memo.name)) continue
    const field = getterFieldRepresentation(ctx, memo.name)
    if (!field) continue
    const { goType } = field
    const value = field.seed(propFallbackVars, true)
    if (value === null) continue
    let localName = `memo${capitalizeFieldName(memo.name)}`
    while (GO_KEYWORDS.has(localName)) localName += '_'
    lines.push(`\tvar ${localName} ${goType} = ${value}`)
    ctx.state.hoistedMemoLocals.set(memo.name, localName)
  }
  lines.push('')
}

/**
 * A memo shadowing a same-named prop (`const className = createMemo(() =>
 * props.className ?? '')`) shares the prop's field, so its `?? fallback`
 * folds into the prop initializer. Keyed by that shared field name.
 */
function propShadowingMemoFallbacks(
  ctx: GoEmitContext,
  ir: ComponentIR,
  propTypeOverrides: Map<string, string>,
): Map<string, { name: string; goFallback: string; goType: string }> {
  const memoFallbacks = new Map<string, { name: string; goFallback: string; goType: string }>()
  for (const memo of ir.metadata.memos) {
    const m = memoPropFallback(ctx, memo)
    if (!m) continue
    if (capitalizeFieldName(m.propName) !== capitalizeFieldName(memo.name)) continue
    // `applyGoFallback` emits a string-typed zero check; only `string` /
    // `interface{}` fields take the fold (the latter via the nil-tolerant
    // wrapper in `emitPropFieldInits`), so restrict here.
    const param = ir.metadata.propsParams.find(
      p => propsFieldName(p, ir.metadata) === capitalizeFieldName(memo.name),
    )
    if (!param) continue
    const goType = resolvePropGoType(ctx, param, propTypeOverrides)
    if (goType !== 'string' && goType !== 'interface{}') continue
    memoFallbacks.set(capitalizeFieldName(memo.name), { name: memo.name, goFallback: m.goFallback, goType })
  }
  return memoFallbacks
}

/**
 * Props params' fields of the returned literal. A JSX-declared default
 * (`variant = 'default'`) is baked in so a Go zero value can't shadow it, and
 * so is the signal-side fallback (`props.X ?? N`, via the hoisted var) of a
 * signal sharing the field (`sharedFieldFallbackVar`), and a shadowing memo's
 * fallback ({@link propShadowingMemoFallbacks}).
 *
 * Returns the field names emitted, so the signal and memo loops skip a name
 * already emitted as a prop field.
 */
export function emitPropFieldInits(
  ctx: GoEmitContext,
  lines: string[],
  ir: ComponentIR,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
  propTypeOverrides: Map<string, string>,
): Set<string> {
  const memoFallbacks = propShadowingMemoFallbacks(ctx, ir, propTypeOverrides)

  const propFieldNames = new Set<string>()
  for (const param of ir.metadata.propsParams) {
    // Props field: LOCAL binding, what the template reads (`{{.X}}`),
    // except where `propsFieldNames` moves it (the children prop, a
    // local named `children`).
    // Everything on the right of `:` below reads `in.<inputField>`
    // (caller-facing), never `in.<fieldName>` (local).
    const fieldName = propsFieldName(param, ir.metadata)
    const inputField = capitalizeFieldName(param.sourceName ?? param.name)
    const hoisted = sharedFieldFallbackVar(ir, param.name, propFallbackVars)
    if (hoisted) {
      // #2683: a `collisionWrap` entry means this field is ALSO a
      // colliding signal's shared field — `hoisted.varName` alone only
      // carries the coalesced `props.X ?? <lit>` value, so the surrounding
      // arithmetic (`* 2`, etc.) is composed back on here, giving the
      // FULLY DERIVED value the signal's own initializer computes. Without
      // this the field would silently carry just the coalesce result (the
      // same class of bug this fix addresses, one operator short).
      const signal = ir.metadata.signals.find(s => capitalizeFieldName(s.getter) === fieldName)
      if (signal) ctx.state.recordSeed('signal', signal.getter)
      const value = hoisted.collisionWrap
        ? `${hoisted.varName} ${hoisted.collisionWrap.operator} ${hoisted.collisionWrap.operand}`
        : hoisted.varName
      lines.push(`\t\t${fieldName}: ${value},`)
    } else {
      const before = ctx.state.errors.length
      const defaulted = defaultedBindingGo(ctx, param, ir.metadata.propsParams, propTypeOverrides)
      const memoFold = memoFallbacks.get(fieldName)
      if (defaulted !== null) {
        ctx.state.recordSeed('prop', param.name, false, before)
        lines.push(`\t\t${fieldName}: ${defaulted},`)
      } else if (memoFold !== undefined && memoFold.goType === 'string') {
        ctx.state.recordSeed('memo', memoFold.name)
        lines.push(`\t\t${fieldName}: ${applyGoFallback(`in.${inputField}`, memoFold.goFallback)},`)
      } else if (memoFold !== undefined) {
        ctx.state.recordSeed('memo', memoFold.name)
        // interface{} field (`size ?? 'icon'`): the string zero-check doesn't
        // compile, so wrap in a nil/empty-tolerant IIFE.
        lines.push(
          `\t\t${fieldName}: func() interface{} { v := interface{}(in.${inputField}); if bf.IsNullish(v) { return ${memoFold.goFallback} }; return v }(),`,
        )
      } else {
        const shared = sharingSignalSeedGo(ctx, ir, param, fieldName, propFallbackVars, propTypeOverrides)
        lines.push(`\t\t${fieldName}: ${shared ?? `in.${inputField}`},`)
      }
    }
    propFieldNames.add(fieldName)
  }
  return propFieldNames
}

/**
 * The seed of a signal kept on the field of the prop it falls back from
 * (`const [rows] = createSignal(props.rows ?? [])`, the analyzer's
 * `selfDerived` binding): that field holds the signal's value, which is
 * the prop's only where it is neither `null` nor `undefined`. Null for any
 * other prop, or one whose field is typed: its nil is the fallback's empty
 * value there already.
 */
function sharingSignalSeedGo(
  ctx: GoEmitContext,
  ir: ComponentIR,
  param: ComponentIR['metadata']['propsParams'][number],
  fieldName: string,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
  propTypeOverrides: Map<string, string>,
): string | null {
  const signal = ir.metadata.signals.find(s =>
    !s.envReader && capitalizeFieldName(s.getter) === fieldName &&
    seedPassthroughPropName(ctx, s.parsed) === param.name,
  )
  if (!signal) return null
  const goType = resolvePropGoType(ctx, param, propTypeOverrides)
  if (signal.parsed?.kind !== 'logical' || goType !== 'interface{}') {
    ctx.state.recordSeed('signal', signal.getter)
    return null
  }
  return signalConstructorSeed(ctx, signal, ir.metadata.propsParams, propFallbackVars, { kind: 'field', goType }, {
    nillable: true, record: true,
  })
}

/** Signal initial values (skip a name already emitted as a prop field). */
export function emitSignalFieldInits(
  ctx: GoEmitContext,
  lines: string[],
  ir: ComponentIR,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
  propFieldNames: ReadonlySet<string>,
): void {
  for (const signal of ir.metadata.signals) {
    // Env signals are the request-scoped `SearchParams` reader field, not a
    // stored value — no baked initial value to emit here (#2057).
    if (signal.envReader) continue
    // An elided async-factory value (#3245): no field was emitted for it in
    // `emitPropsDataFields`, so a ctor init here would set a nonexistent
    // field. See that loop's comment (and `isElidedFactoryGetter`'s
    // docstring) for the full rationale.
    if (isElidedFactoryGetter(signal)) continue
    const fieldName = capitalizeFieldName(signal.getter)
    if (propFieldNames.has(fieldName)) continue
    const initialValue = getterFieldRepresentation(ctx, signal.getter)?.seed(propFallbackVars, true) ?? null
    if (initialValue !== null) lines.push(`\t\t${fieldName}: ${initialValue},`)
  }
}

/**
 * Memo initial values (from signal initials). Prop-shadowing memos were
 * folded into the prop field ({@link emitPropFieldInits}); a memo
 * {@link hoistSiblingMemoLocals} already hoisted reuses that local instead of
 * recomputing its expression.
 */
export function emitMemoFieldInits(
  ctx: GoEmitContext,
  lines: string[],
  ir: ComponentIR,
  propFallbackVars: ReadonlyMap<string, PropFallbackVar>,
  propFieldNames: ReadonlySet<string>,
): void {
  for (const memo of ir.metadata.memos) {
    const fieldName = capitalizeFieldName(memo.name)
    if (propFieldNames.has(fieldName)) continue
    const hoistedLocal = ctx.state.hoistedMemoLocals.get(memo.name)
    if (hoistedLocal) {
      lines.push(`\t\t${fieldName}: ${hoistedLocal},`)
      continue
    }
    const memoValue = getterFieldRepresentation(ctx, memo.name)?.seed(propFallbackVars, true) ?? null
    if (memoValue !== null) lines.push(`\t\t${fieldName}: ${memoValue},`)
  }
}

/** A bare getter alias uses its target's storage and has no constructor field of its own. */
export function settleGetterAliases(ctx: GoEmitContext, fallbacks: ReadonlyMap<string, PropFallbackVar>): void {
  for (const [alias, target] of ctx.state.getterAliases) {
    const step = ctx.state.seedStep('memo', alias)
    if (step?.kind !== 'derived' || !step.serverRead) continue
    const field = getterFieldRepresentation(ctx, target)
    const value = field?.seed(fallbacks) ?? null
    finishConstructorSeed(ctx, step, value, ctx.state.errors.length, true, step.parsed.kind)
  }
}
