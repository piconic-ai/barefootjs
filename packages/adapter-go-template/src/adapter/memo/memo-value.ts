/**
 * Memo value computation for block-body / object-returning memos.
 *
 * Free functions over a {@link GoEmitContext}:
 *   - `resolveBlockBodyMemoModuleConst` recognises a guard-and-return-module-
 *     const memo and reports the constant, reading `state.localConstants`.
 *   - `computeObjectMemoInitialValue` lowers a `searchParams()`-derived
 *     object-returning memo to a Go `map[string]interface{}` literal, reading
 *     the analyzer-carried `parsedBlock` and `state.searchParamsLocals` and
 *     delegating value lowering to `lowerCtorExpr`.
 *   - `objectMemoSeed` decides how a memo that returns an object literal is
 *     computed and how its keys are spelled, for each place that reads it.
 */

import { asCallbackMethodCall, bareGetterCallName, foldBlockToExpr } from '@barefootjs/jsx'
import type { ParsedExpr, ParsedStatement, TypeInfo, JsSourceText } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import type { CtorLowerEnv } from '../lib/types.ts'
import { capitalizeFieldName } from '../lib/go-naming.ts'
import { propsObjectKeyRead } from '../lib/compile-state.ts'
import { getterFieldRepresentation } from '../type/state-fields.ts'
import { typeInfoToGo } from '../type/type-codegen.ts'
import { isInsideEvaluatedObject, isSourceMapField, objectResultShape, seedShapeAt, type objectMemoUse, type SeedShape } from '../value/static-constructor-value.ts'
import { lowerCtorExpr } from './ctor-lowering.ts'

type GuardConstResult = {
  constName: string
  constValue: string | undefined
  constType: TypeInfo | undefined
  constParsed: ParsedExpr | undefined
}

const FALSY_INITS = new Set(['null', "''", '""', '0', 'false'])

/** Look the returned const name up as a module-scope constant and package it. */
function packageModuleConst(ctx: GoEmitContext, name: string): GuardConstResult | null {
  const constant = ctx.state.localConstants.find(
    c => c.name === name && c.origin?.scope === 'module',
  )
  if (!constant) return null
  return {
    constName: constant.name,
    constValue: constant.value,
    constType: constant.type ?? undefined,
    constParsed: constant.parsed,
  }
}

/**
 * Recognise a block-body memo whose SSR path returns a module-const array when
 * the guard signal starts falsy:
 *   `() => { const k = getter(); if (!k) return MODULE_CONST; … }`
 *
 * Primary path: the block is normalized to a single expression upstream (#2040,
 * `foldBlockToExpr` in the analyzer), so this reads the folded `MemoInfo.parsed`
 * conditional `!getter() ? MODULE_CONST : <derived>`. When the guard signal's
 * initial value is falsy, `!guard` is `true`, so the `consequent` is the const
 * rendered at SSR.
 *
 * Fallback path: a block the fold REFUSES (e.g. an impure local binding that
 * isn't used exactly once per path sits alongside the guard) leaves
 * `MemoInfo.parsed` unset, but the guard prefix is still present in the tolerant
 * `MemoInfo.parsedBlock`. Scan that prefix so the SSR const bake matches `main`
 * exactly — the bake depends only on the guard, not on the unfoldable tail.
 *
 * @returns the constant's name, value, inferred type and parsed tree, or null
 */
export function resolveBlockBodyMemoModuleConst(
  ctx: GoEmitContext,
  memo: { parsed?: ParsedExpr; parsedBlock?: ParsedStatement[] },
  signals: { getter: string; initialValue: JsSourceText }[],
): GuardConstResult | null {
  return (
    fromFoldedConditional(ctx, memo.parsed, signals) ??
    fromStatementPrefix(ctx, memo.parsedBlock, signals)
  )
}

/** Primary: read the folded `!getter() ? MODULE_CONST : <derived>` conditional. */
function fromFoldedConditional(
  ctx: GoEmitContext,
  parsed: ParsedExpr | undefined,
  signals: { getter: string; initialValue: JsSourceText }[],
): GuardConstResult | null {
  if (!parsed || parsed.kind !== 'conditional') return null
  const test = parsed.test
  if (test.kind !== 'unary' || test.op !== '!') return null
  const guardCall = test.argument
  if (
    guardCall.kind !== 'call' ||
    guardCall.callee.kind !== 'identifier' ||
    guardCall.args.length !== 0
  ) {
    return null
  }
  const guardSignal = signals.find(sg => sg.getter === (guardCall.callee as { name: string }).name)
  if (!guardSignal || !FALSY_INITS.has(guardSignal.initialValue.trim())) return null
  // `!falsy` is true → the consequent is the returned module const.
  if (parsed.consequent.kind !== 'identifier') return null
  return packageModuleConst(ctx, parsed.consequent.name)
}

/**
 * Fallback for blocks the fold refused: scan the tolerant statements for the
 * guard prefix `const k = getter(); if (!k) return MODULE_CONST` (later
 * statements are ignored — they don't affect the guard-falsy SSR value).
 */
function fromStatementPrefix(
  ctx: GoEmitContext,
  parsedBlock: ParsedStatement[] | undefined,
  signals: { getter: string; initialValue: JsSourceText }[],
): GuardConstResult | null {
  if (!parsedBlock) return null
  const varToSignal = new Map<string, string>()
  let guardSignalGetter: string | null = null
  let returnedConst: string | null = null

  for (const s of parsedBlock) {
    if (s.kind === 'var-decl' && s.init.kind === 'call' && s.init.callee.kind === 'identifier') {
      const callee = s.init.callee.name
      if (signals.some(sg => sg.getter === callee)) varToSignal.set(s.name, callee)
    }
    if (
      s.kind === 'if' &&
      s.condition.kind === 'unary' &&
      s.condition.op === '!' &&
      s.condition.argument.kind === 'identifier'
    ) {
      const signalGetter = varToSignal.get(s.condition.argument.name)
      if (!signalGetter) continue
      for (const rs of s.consequent) {
        if (rs.kind === 'return' && rs.value.kind === 'identifier') {
          guardSignalGetter = signalGetter
          returnedConst = rs.value.name
        }
      }
    }
    if (guardSignalGetter && returnedConst) break
  }

  if (!guardSignalGetter || !returnedConst) return null
  const guardSignal = signals.find(sg => sg.getter === guardSignalGetter)
  if (!guardSignal || !FALSY_INITS.has(guardSignal.initialValue.trim())) return null
  return packageModuleConst(ctx, returnedConst)
}

/**
 * Compute the SSR value of an object-returning block-body memo derived from
 * `searchParams()`:
 *   () => { const sp = searchParams(); return { sort: asSortKey(sp.get('sort')),
 *                                               tag: sp.get('tag') ?? '' } }
 * Emits a Go `map[string]interface{}{ "Sort": …, "Tag": … }` whose values are
 * lowered from the request query (see `lowerCtorExpr`). Keys are capitalized to
 * match the template's `.Params.<Field>` map access, unless `keys` asks for
 * the source spelling.
 *
 * @returns the Go map literal, or null for any shape the lowerer can't
 *   represent (→ nil-map fallback)
 */
export function computeObjectMemoInitialValue(
  ctx: GoEmitContext,
  memo: { parsed?: ParsedExpr; parsedBlock?: ParsedStatement[]; parsedBlockComplete?: boolean },
  keys: ObjectMemoSeed['keys'] = 'field',
): string | null {
  // Normalize the block to a single object-literal expression (#2040). The
  // analyzer's fold treats only signal/memo reads as pure, so a
  // `const sp = searchParams()` (read twice) isn't folded there; redo the fold
  // here with `searchParams` added to the purity oracle — it is an idempotent
  // request-query read, so inlining `sp` at each `sp.get('k')` site is sound.
  // The folded object's values become `searchParams().get('k')` (sp inlined),
  // lowered by `lowerCtorExpr`. A block that doesn't fold to an object literal
  // (extra control flow, an impure non-searchParams binding) yields null → the
  // caller's nil fallback, exactly as the previous statement walk did.
  let retObj = memo.parsed?.kind === 'object-literal' ? memo.parsed : null
  if (!retObj) {
    if (!memo.parsedBlock || !memo.parsedBlockComplete) return null
    const folded = foldBlockToExpr(memo.parsedBlock, {
      pureCallNames: ctx.state.searchParamsLocals,
    })
    if (!folded.ok || folded.expr.kind !== 'object-literal') return null
    retObj = folded.expr
  }
  if (retObj.properties.length === 0) return null

  // `sp` is inlined to `searchParams()` in the folded values, so no
  // local→searchParams var env is needed; `lowerCtorExpr` recognises the
  // `searchParams().get('k')` receiver shape directly.
  const env: CtorLowerEnv = { searchParamsVars: new Set(), params: new Map() }
  const entries: string[] = []
  for (const prop of retObj.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) has no per-key `.Params.<Field>`
    // accessor to match against — bail, same as any other unsupported shape.
    if (prop.kind === 'spread') return null
    // Bail on a shorthand property (`return { tag }`): its value is a bare
    // identifier whose name need not match a `.Params.<Field>` accessor.
    if (prop.shorthand) return null
    // The key must be identifier- or string-named (a numeric key has no
    // matching `.Params.<Field>` accessor).
    if (prop.keyKind !== undefined && prop.keyKind !== 'identifier' && prop.keyKind !== 'string') {
      return null
    }
    const go = lowerCtorExpr(ctx, prop.value, env)
    if (go === null) return null
    entries.push(`${JSON.stringify(keys === 'field' ? capitalizeFieldName(prop.key) : prop.key)}: ${go}`)
  }
  return `map[string]interface{}{\n\t\t${entries.join(',\n\t\t')},\n\t}`
}

/**
 * How a memo that returns an object literal is computed:
 *
 * - `field`: the Go map literal the constructor lowers itself
 *   ({@link computeObjectMemoInitialValue}), keyed by Go field names and read
 *   as `.Params.Sort`. Hand-written Go reads and writes these keys.
 * - `source`: a map keyed as the source spells the keys. The runtime
 *   evaluator computes it from `body`; `lowered`, when set, is the
 *   constructor's own literal, for a body the evaluator cannot compute (one
 *   that reads the request). `shape` is the access shape a template read
 *   takes (`bf_get_exact .M "n"`).
 */
export type ObjectMemoSeed =
  | { keys: 'field'; lowered: string }
  | { keys: 'source'; body: ParsedExpr; shape: SeedShape; lowered: string | null }

/**
 * Decide the {@link ObjectMemoSeed} of `memo` for `use` (its own Props field, a
 * value that reaches a child's Input, or an operand the evaluator reads by
 * member), or null when no branch of it returns an object literal. The one decision the constructor and every
 * template read consult, so the keys written and the keys read cannot
 * disagree.
 *
 * A memo the constructor lowers itself keeps its Go field keys, in its own
 * field and in a child. The evaluator reads a member by its source key, so an
 * operand takes the source keys, and so does a literal with two keys that
 * share one Go name (`name`, `Name`).
 */
export function objectMemoSeed(
  ctx: GoEmitContext,
  memo: { name: string; parsed?: ParsedExpr; parsedBlock?: ParsedStatement[]; parsedBlockComplete?: boolean },
  use: ReturnType<typeof objectMemoUse>,
): ObjectMemoSeed | null {
  const step = ctx.state.seedStep('memo', memo.name)
  const body = step?.kind === 'derived' ? step.parsed : memo.parsed
  if (use !== 'operand' && (!body || hasDistinctFieldNames(body))) {
    const lowered = computeObjectMemoInitialValue(ctx, memo)
    if (lowered !== null) return { keys: 'field', lowered }
  }
  const shape = body && objectResultShape(body, {
    getter: getter => earlierMemoShape(ctx, memo.name, getter),
    host: value => mayBeHostValue(ctx, value) || insideObjectMemo(ctx, memo.name, value)?.host === true,
  })
  return body && shape
    ? { keys: 'source', body, shape, lowered: computeObjectMemoInitialValue(ctx, memo, 'source') }
    : null
}

/**
 * The shape of a memo that reads into an object memo declared earlier
 * (`() => m().rows.filter(cb)`): `evaluated` when its value comes from inside
 * the evaluated object, else undefined.
 */
export function objectMemoReadShape(ctx: GoEmitContext, memo: { name: string; parsed?: ParsedExpr }): SeedShape | undefined {
  const step = ctx.state.seedStep('memo', memo.name)
  const body = step?.kind === 'derived' ? step.parsed : memo.parsed
  return body && insideObjectMemo(ctx, memo.name, body)
}

/** The shape of a value read inside an object memo, for a read in memo `reader`. */
function insideObjectMemo(ctx: GoEmitContext, reader: string, value: ParsedExpr) {
  const shape = seedShapeAt(value, root => {
    const getter = bareGetterCallName(root)
    return getter === null ? undefined : earlierMemoShape(ctx, reader, getter)
  })
  return shape?.kind === 'evaluated' ? shape : undefined
}

/**
 * The shape of the object memo `getter` as an operand of the evaluator, for a
 * read in memo `reader`. Only a memo declared earlier is followed, which also
 * ends a cycle.
 */
function earlierMemoShape(ctx: GoEmitContext, reader: string, getter: string): SeedShape | undefined {
  const memos = ctx.state.currentMemos
  const index = memos.findIndex(m => m.name === getter)
  if (index < 0 || index >= memos.findIndex(m => m.name === reader)) return undefined
  const seed = objectMemoSeed(ctx, memos[index], 'operand')
  return seed?.keys === 'source' ? seed.shape : getterFieldRepresentation(ctx, getter)?.shape
}

/**
 * Whether a value may be what the host passed for an untyped prop (`any`,
 * `Record`, a type with no Go struct): the prop, something inside it, or a
 * signal or memo that hands it on. A prop of an inline object type is none:
 * its map holds the source keys.
 */
function mayBeHostValue(ctx: GoEmitContext, value: ParsedExpr, seen: ReadonlySet<string> = new Set()): boolean {
  const { state } = ctx
  const recurse = (expr: ParsedExpr) => mayBeHostValue(ctx, expr, seen)
  const getter = bareGetterCallName(value)
  if (getter !== null) {
    const source = [...state.currentSignals, ...state.currentMemos.map(m => ({ ...m, getter: m.name }))].find(s => s.getter === getter)
    return source?.parsed !== undefined && !seen.has(getter) && mayBeHostValue(ctx, source.parsed, new Set([...seen, getter]))
  }
  const prop = propsObjectKeyRead(state.propsObjectName, value) ??
    (value.kind === 'identifier' && state.propsObjectName === null ? value.name : null)
  if (prop !== null) {
    const param = state.currentPropsParams.find(p => (p.sourceName ?? p.name) === prop || p.name === prop)
    return param !== undefined && !state.objectTypedPropNames.has(param.name) && isSourceMapField(typeInfoToGo(ctx, param.type))
  }
  switch (value.kind) {
    case 'member':
    case 'index-access':
    case 'array-method':
      return recurse(value.object)
    case 'conditional':
      return recurse(value.consequent) || recurse(value.alternate)
    case 'logical':
      return recurse(value.left) || recurse(value.right)
    default: {
      const callback = asCallbackMethodCall(value)
      return callback !== null && recurse(callback.object)
    }
  }
}

function hasDistinctFieldNames(body: ParsedExpr): boolean {
  if (body.kind !== 'object-literal') return true
  const names = body.properties.flatMap(prop => prop.kind === 'spread' ? [] : [capitalizeFieldName(prop.key)])
  return new Set(names).size === names.length
}

/**
 * Whether a value can hand over a whole object some getter holds (`m()`,
 * `on && m()`, `({ ...m() })`), as opposed to reading a member of it or
 * computing a scalar from it.
 */
export function passesObjectOn(expr: ParsedExpr): boolean {
  return handedOnValues(expr).some(value => {
    if (value.kind === 'identifier') return false
    if (value.kind !== 'member' && value.kind !== 'index-access') return true
    return bareGetterCallName(value.object) === null && passesObjectOn(value.object)
  })
}

/**
 * The reads and calls whose own value `expr` may hold, whole or inside a
 * literal. An operator's scalar result (`m().n + 1`) holds none.
 */
function handedOnValues(expr: ParsedExpr): ParsedExpr[] {
  switch (expr.kind) {
    case 'literal':
    case 'binary':
    case 'unary':
    case 'template-literal':
      return []
    case 'conditional':
      return [...handedOnValues(expr.consequent), ...handedOnValues(expr.alternate)]
    case 'logical':
      return [...handedOnValues(expr.left), ...handedOnValues(expr.right)]
    case 'array-literal':
      return expr.elements.flatMap(handedOnValues)
    case 'object-literal':
      return expr.properties.flatMap(prop => handedOnValues(prop.kind === 'spread' ? prop.expr : prop.value))
    default:
      return [expr]
  }
}

/**
 * Whether `value` hands on something from an evaluated object memo whose
 * field is a Go map: the object, a part of it, or its rows. Its keys are the
 * source's, and only a read the template or the evaluator follows into the
 * memo finds them, so a use that hands the value elsewhere has to refuse it.
 * A memo of unknown type (an `interface{}` field) is not covered: it compiles
 * without a refusal and such a use renders empty
 * (`object-memo-whole-child-prop`).
 */
export function handsOnSourceKeys(ctx: GoEmitContext, value: ParsedExpr, seen: ReadonlySet<string> = new Set()): boolean {
  return handedOnValues(value).some(read => {
    const getter = rootGetter(read)
    const memo = getter === null || seen.has(getter) ? undefined : ctx.state.currentMemos.find(m => m.name === getter)
    if (!memo) return false
    const step = ctx.state.seedStep('memo', memo.name)
    if (step?.kind === 'static') return false
    const isMap = getterFieldRepresentation(ctx, memo.name)?.goType.startsWith('map[') ?? false
    if (isMap && objectMemoSeed(ctx, memo, 'field')?.keys === 'source') return true
    const body = step?.kind === 'derived' ? step.parsed : memo.parsed
    return body !== undefined && handsOnSourceKeys(ctx, body, new Set([...seen, memo.name]))
  })
}

/** Whether `value` hands on something a template position reads inside an evaluated object (`shapeOf`), a loop row included. */
export function handsOnEvaluated(value: ParsedExpr, shapeOf: (read: ParsedExpr) => SeedShape | undefined): boolean {
  return handedOnValues(value).some(read => {
    const shape = shapeOf(read)
    return shape !== undefined && isInsideEvaluatedObject(shape)
  })
}

/**
 * Whether text or an attribute would print an object of such a memo whole
 * (`{m()}`, `` `${m().deep}` ``), in the template runtime's notation for a map.
 */
export function printsObjectMemo(
  ctx: GoEmitContext,
  value: ParsedExpr,
  shapeOf: (read: ParsedExpr) => SeedShape | undefined,
): boolean {
  if (value.kind === 'template-literal') {
    return value.parts.some(part => part.type === 'expression' && printsObjectMemo(ctx, part.expr, shapeOf))
  }
  if (value.kind === 'binary' && value.op === '+') {
    return printsObjectMemo(ctx, value.left, shapeOf) || printsObjectMemo(ctx, value.right, shapeOf)
  }
  return handedOnValues(value).some(read => shapeOf(read)?.kind === 'object' && handsOnSourceKeys(ctx, read))
}

/** The getter a chain of member reads and array methods starts from, if any. A `.length` is a number, not a part of it. */
function rootGetter(read: ParsedExpr): string | null {
  if (read.kind === 'member' && read.property === 'length') return null
  if (read.kind === 'member' || read.kind === 'index-access' || read.kind === 'array-method') return rootGetter(read.object)
  const callback = asCallbackMethodCall(read)
  return callback ? rootGetter(callback.object) : bareGetterCallName(read)
}
