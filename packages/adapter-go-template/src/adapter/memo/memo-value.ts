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
 *   - `evaluatedMemoShape` decides which object memos the runtime evaluator
 *     computes with the source keys, and how a template reads them.
 */

import { asCallbackMethodCall, bareGetterCallName, foldBlockToExpr } from '@barefootjs/jsx'
import type { ParsedExpr, ParsedStatement, TypeInfo, JsSourceText } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import type { CtorLowerEnv } from '../lib/types.ts'
import { capitalizeFieldName } from '../lib/go-naming.ts'
import { propsObjectKeyRead } from '../lib/compile-state.ts'
import { getterFieldRepresentation } from '../type/state-fields.ts'
import { typeInfoToGo } from '../type/type-codegen.ts'
import { isInsideEvaluatedObject, isSourceMapField, objectResultShape, seedShapeAt, type SeedShape } from '../value/static-constructor-value.ts'
import { lowerCtorExpr } from './ctor-lowering.ts'
import { areScalars, type KnownValues } from './printed-value.ts'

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
 * match the template's `.Params.<Field>` map access.
 *
 * @returns the Go map literal, or null for any shape the lowerer can't
 *   represent (→ nil-map fallback)
 */
export function computeObjectMemoInitialValue(
  ctx: GoEmitContext,
  memo: { parsed?: ParsedExpr; parsedBlock?: ParsedStatement[]; parsedBlockComplete?: boolean },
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
    entries.push(`${JSON.stringify(capitalizeFieldName(prop.key))}: ${go}`)
  }
  return `map[string]interface{}{\n\t\t${entries.join(',\n\t\t')},\n\t}`
}

/**
 * The access shape of a memo whose object literal the runtime evaluator
 * computes: a map keyed as the source spells the keys, which a template reads
 * with `bf_get_exact .M "n"`. The one decision the constructor and every
 * template read consult, so the keys written and the keys read cannot
 * disagree.
 *
 * Undefined, which leaves the memo and its reads as Go fields, for a memo the
 * constructor lowers itself ({@link computeObjectMemoInitialValue}, whose Go
 * field keys hand-written Go reads and writes), and for a literal that
 * spreads anything but objects of known source keys: a Go struct has no
 * members for the evaluator to spread, and such a memo's keys are Go names.
 */
export function evaluatedMemoShape(
  ctx: GoEmitContext,
  memo: { name: string; parsed?: ParsedExpr; parsedBlock?: ParsedStatement[]; parsedBlockComplete?: boolean },
): SeedShape | undefined {
  if (computeObjectMemoInitialValue(ctx, memo) !== null) return undefined
  const step = ctx.state.seedStep('memo', memo.name)
  const body = step?.kind === 'derived' ? step.parsed : memo.parsed
  if (!body) return undefined
  // Each getter is resolved once, so a chain of spreads stays linear.
  const shapes = new Map<string, SeedShape | undefined>()
  const reads = {
    getter: (getter: string) => {
      if (!shapes.has(getter)) shapes.set(getter, earlierMemoShape(ctx, memo.name, getter))
      return shapes.get(getter)
    },
    host: (value: ParsedExpr) => mayBeHostValue(ctx, value) || insideObjectMemo(ctx, memo.name, value)?.host === true,
  }
  const followed = (operand: ParsedExpr) =>
    (operand.kind === 'identifier' && operand.name === ctx.state.propsObjectName) || objectResultShape(operand, reads) !== undefined
  return spreadOperands(body).every(followed) ? objectResultShape(body, reads) : undefined
}

/** The operand of every object spread anywhere in `node`. */
function spreadOperands(node: unknown): ParsedExpr[] {
  if (Array.isArray(node)) return node.flatMap(spreadOperands)
  if (typeof node !== 'object' || node === null) return []
  const own = 'kind' in node && node.kind === 'spread' && 'expr' in node ? [node.expr as ParsedExpr] : []
  return [...own, ...Object.values(node).flatMap(spreadOperands)]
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
 * The shape of the object memo `getter` for a read in memo `reader`. Only a
 * memo declared earlier is followed, which also ends a cycle.
 */
function earlierMemoShape(ctx: GoEmitContext, reader: string, getter: string): SeedShape | undefined {
  const memos = ctx.state.currentMemos
  const index = memos.findIndex(m => m.name === getter)
  if (index < 0 || index >= memos.findIndex(m => m.name === reader)) return undefined
  return evaluatedMemoShape(ctx, memos[index]) ?? getterFieldRepresentation(ctx, getter)?.shape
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
    if (isMap && evaluatedMemoShape(ctx, memo) !== undefined) return true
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
 * Whether text or an attribute would print, in the template runtime's
 * notation, an array or object of such a memo. `valuesOf` answers what a read
 * of one can be, undefined for any other read. A text child prints the items
 * of an array; an attribute or a string holds scalars only.
 */
export function printsObjectMemo(
  value: ParsedExpr,
  valuesOf: (read: ParsedExpr) => KnownValues | undefined,
  prints: (values: KnownValues) => boolean,
): boolean {
  if (value.kind === 'template-literal') {
    return value.parts.some(part => part.type === 'expression' && printsObjectMemo(part.expr, valuesOf, areScalars))
  }
  if (value.kind === 'binary' && value.op === '+') {
    return printsObjectMemo(value.left, valuesOf, areScalars) || printsObjectMemo(value.right, valuesOf, areScalars)
  }
  return handedOnValues(value).some(read => {
    const values = valuesOf(read)
    return values !== undefined && !prints(values)
  })
}

/** The getter a chain of member reads and array methods starts from, if any. */
function rootGetter(read: ParsedExpr): string | null {
  const object = chainObject(read)
  return object ? rootGetter(object) : bareGetterCallName(read)
}

/** The value a member read or an array method reads from. None for `.length`: a number is no part of it. */
function chainObject(read: ParsedExpr): ParsedExpr | null {
  if (read.kind === 'member' && read.property === 'length') return null
  if (read.kind === 'member' || read.kind === 'index-access' || read.kind === 'array-method') return read.object
  return asCallbackMethodCall(read)?.object ?? null
}

/** The name a chain of member reads and array methods starts from, if any. */
export function rootIdentifier(read: ParsedExpr): string | null {
  if (read.kind === 'identifier') return read.name
  const object = chainObject(read)
  return object && rootIdentifier(object)
}
