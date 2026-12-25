/**
 * Memo value computation for block-body / object-returning memos.
 *
 * Free functions over a {@link GoEmitContext}:
 *   - `resolveBlockBodyMemoModuleConst` recognises a guard-and-return-module-
 *     const memo and reports the constant, reading `state.localConstants`.
 *   - `objectMemoSeed` decides how a memo that returns an object literal is
 *     stored, for the constructor and the template reads alike.
 *   - `computeObjectMemoInitialValue` lowers an object-returning memo to a Go
 *     `map[string]interface{}` literal, delegating value lowering to
 *     `lowerCtorExpr`.
 */

import { foldBlockToExpr } from '@barefootjs/jsx'
import type { ParsedExpr, ParsedStatement, TypeInfo, JsSourceText } from '@barefootjs/jsx'

import type { GoEmitContext } from '../emit-context.ts'
import type { CtorLowerEnv } from '../lib/types.ts'
import { getterFieldRepresentation } from '../type/state-fields.ts'
import { objectResultShape, type SeedShape } from '../value/static-constructor-value.ts'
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

/** The memo fields the object seed reads. */
interface ObjectMemo {
  name: string
  parsed?: ParsedExpr
  parsedBlock?: ParsedStatement[]
  parsedBlockComplete?: boolean
}

/**
 * The value of a memo that returns an object literal: a map with the keys as
 * the source spells them. `body` is the expression the constructor computes
 * it from, `shape` how a read reaches its members (`bf_get_exact .M "n"`).
 */
export interface ObjectMemoSeed {
  body: ParsedExpr
  shape: SeedShape
}

/**
 * The {@link ObjectMemoSeed} of `memo`, or null when no branch of it returns
 * an object literal. The constructor (`computeMemoInitialValueOrNull`) and
 * every template read (`getterFieldRepresentation`'s shape) consult it, so
 * the keys written and the keys read cannot disagree. A branch reading
 * another memo has that memo's shape; only a memo declared earlier is
 * followed, which also ends a cycle.
 */
export function objectMemoSeed(ctx: GoEmitContext, memo: ObjectMemo): ObjectMemoSeed | null {
  const step = ctx.state.seedStep('memo', memo.name)
  const body = step?.kind === 'derived' ? step.parsed : memo.parsed ?? foldedObjectBody(ctx, memo)
  const earlier = ctx.state.currentMemos.slice(0, Math.max(0, ctx.state.currentMemos.findIndex(m => m.name === memo.name)))
  const shape = body && objectResultShape(body, getter =>
    earlier.some(m => m.name === getter) ? getterFieldRepresentation(ctx, getter)?.shape : undefined)
  return body && shape ? { body, shape } : null
}

/**
 * A block body as the object literal it returns (#2040). The analyzer's fold
 * treats only signal/memo reads as pure, so a `const sp = searchParams()`
 * (read twice) isn't folded there; redo the fold here with `searchParams`
 * added to the purity oracle — it is an idempotent request-query read, so
 * inlining `sp` at each `sp.get('k')` site is sound. Undefined for a block
 * that doesn't fold to one (extra control flow, an impure binding).
 */
function foldedObjectBody(ctx: GoEmitContext, memo: ObjectMemo): ParsedExpr | undefined {
  if (!memo.parsedBlock || !memo.parsedBlockComplete) return undefined
  const folded = foldBlockToExpr(memo.parsedBlock, { pureCallNames: ctx.state.searchParamsLocals })
  return folded.ok && folded.expr.kind === 'object-literal' ? folded.expr : undefined
}

/**
 * Compute the SSR value of an object literal a memo returns, entry by entry:
 *   { sort: asSortKey(searchParams().get('sort')), tag: … }
 * Emits a Go `map[string]interface{}{ "sort": …, "tag": … }` whose values are
 * lowered in the constructor (see `lowerCtorExpr`). A memo reading the request
 * needs it: the runtime evaluator cannot call the reader.
 *
 * @returns the Go map literal, or null for any shape the lowerer can't
 *   represent (→ nil-map fallback)
 */
export function computeObjectMemoInitialValue(ctx: GoEmitContext, literal: ParsedExpr): string | null {
  if (literal.kind !== 'object-literal' || literal.properties.length === 0) return null

  // `sp` is inlined to `searchParams()` in the folded values, so no
  // local→searchParams var env is needed; `lowerCtorExpr` recognises the
  // `searchParams().get('k')` receiver shape directly.
  const env: CtorLowerEnv = { searchParamsVars: new Set(), params: new Map() }
  const entries: string[] = []
  for (const prop of literal.properties) {
    // A spread (`{ ...t }`, #2696 Step 2) has no entry of its own to lower —
    // bail, same as any other unsupported shape.
    if (prop.kind === 'spread') return null
    const go = lowerCtorExpr(ctx, prop.value, env)
    if (go === null) return null
    entries.push(`${JSON.stringify(prop.key)}: ${go}`)
  }
  return `map[string]interface{}{\n\t\t${entries.join(',\n\t\t')},\n\t}`
}
