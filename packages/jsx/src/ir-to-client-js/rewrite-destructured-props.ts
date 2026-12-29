/**
 * Live-read rewrite for destructured props.
 *
 * A destructured name can appear bare in a dozen raw-captured text shapes
 * (effect bodies, memo computations, signal initials, handler bodies,
 * `mapArray` row bodies, conditional thunks, …), so rewriting it per
 * emitter would mean N places to keep in sync; the single door is the
 * joined init body, same precedent as `rewritePropsObjectRef`
 * (`rewrite-props-object.ts`) one step earlier in the same pipeline.
 *
 * Two shapes reach this door, dispatched on `ctx.propsObjectName`:
 *
 *   - PARAMETER destructuring (`function Child({ value })`,
 *     `propsObjectName === null`) — `rewriteParamDestructuredReads`, Move
 *     B's original mechanism (#2932).
 *   - a BODY destructure or bare-member alias off the whole props object
 *     (`function Child(props) { const { value } = props; ... }`,
 *     `propsObjectName` set) — `rewriteBodyAliasReads` (#2934). Move B left
 *     this branch a no-op: `rewritePropsObjectRef` (the pass immediately
 *     before this one) already turns `props.value` into `_p.value`
 *     wherever the SOURCE wrote it as a member access, but a body
 *     destructure's downstream USES are bare identifiers (`value`, not
 *     `props.value`), which that rename never touches — they stayed
 *     captured at the local's ONE declaration-time read forever.
 */

import ts from 'typescript'
import { type PropUsage, isChildrenPropParam } from '../types.ts'
import { computePropsUsedAsConditions } from './compute-prop-usage.ts'
import { boundPropLocalNames, livePropReadExpr, keepsDeclaredValue, resolveBodyPropAliases, type BodyPropAlias, type LivePropReadInfo } from '../props-binding.ts'
import { parsePropReadInitializer } from './prune-unused-prop-extractions.ts'
import { rewriteScopedValueRefs } from '../prop-rewrite.ts'
import { identifierPattern } from '../identifier-pattern.ts'
import { PROPS_PARAM } from './utils.ts'
import type { ClientJsContext } from './types.ts'

export function rewriteDestructuredPropReads(
  code: string,
  ctx: ClientJsContext,
  propUsage: ReadonlyMap<string, PropUsage>,
  propsName = PROPS_PARAM,
): string {
  return ctx.propsObjectName === null
    ? rewriteParamDestructuredReads(code, ctx, propUsage, propsName)
    : rewriteBodyAliasReads(code, ctx, propsName)
}

/**
 * Rewrite every bare value-position read of a PARAMETER-destructured prop in
 * `code` (the joined `init*` body, already past `rewritePropsObjectRef`) to a
 * live `_p.<key>` read.
 *
 * The walk is `rewriteScopedValueRefs` (`prop-rewrite.ts`), which carries a
 * binding-scope stack, so `items.map((title) => title.a)` and a
 * handler-local `const title = 'local'` keep their own binding even when
 * `title` is also a prop name.
 *
 * Excluding the children prop (`isChildrenPropParam`, renamed or not):
 * reading `_p.children` live re-invokes a getter that
 * instantiates child components (see `emitPropsExtraction`) — `children`
 * must stay a captured-once read, by design.
 *
 * A null result can only mean `code` did not parse — never that a
 * substitution broke it, since the walk parses the pristine input and every
 * substituted string is a well-formed expression spliced where the walk
 * already proved an identifier sat. The one shape that trips it is a
 * tracked pre-existing hole (`map-body-no-silent-divergence.test.ts`'s
 * `KNOWN_HOLES`): a `.map()` preamble leaking raw JSX, which is already a
 * browser `SyntaxError` with or without this rewrite. Warning and passing
 * the code through keeps that a tracked silent hole instead of promoting it
 * to a compiler crash — same precedent as `pruneUnusedPropExtractions`.
 */
function rewriteParamDestructuredReads(
  code: string,
  ctx: ClientJsContext,
  propUsage: ReadonlyMap<string, PropUsage>,
  propsName: string,
): string {
  const names = new Set(boundPropLocalNames(ctx))
  for (const p of ctx.propsParams) if (isChildrenPropParam(p) || !keepsDeclaredValue(p)) names.delete(p.name)
  if (names.size === 0) return code

  const propsUsedAsConditions = computePropsUsedAsConditions(ctx, names)
  const propByName = new Map<string, LivePropReadInfo>()
  for (const p of ctx.propsParams) propByName.set(p.name, p)

  const replacementFor = (name: string, ref: ts.Identifier): string => {
    // `names` comes from `ctx.propsParams`, so the fallback is unreachable —
    // kept over a non-null assertion.
    const prop = propByName.get(name)
    if (!prop) return `${propsName}.${name}`
    // The `{}` guard is there for a bare member read. On the object of an
    // optional chain it would defeat the `?.` (#4327). A loop array's `[]`
    // guard stays: `items?.length` reads 0 through it.
    const usage = propUsage.get(name)
    const unguarded = isOptionalChainObject(ref) && !usage?.usedAsLoopArray
    return livePropReadExpr(prop, unguarded ? undefined : usage, propsUsedAsConditions.has(name), undefined, propsName)
  }

  const result = rewriteScopedValueRefs(code, names, replacementFor, { allowStatements: true })
  if (result === null) {
    console.warn(
      `[barefootjs] rewriteDestructuredPropReads: the generated init body for ` +
        `component "${ctx.componentName}" did not parse as JS/TSX (most likely a ` +
        `pre-existing raw-JSX leak — see this function's docstring); skipping the ` +
        `live-prop-read rewrite for it.`,
    )
    return code
  }
  return result
}

/** Whether `ref` is what a `?.` tests: `x?.a`, `x?.[k]`, `x?.()`, `(x)?.a`. */
function isOptionalChainObject(ref: ts.Expression): boolean {
  let node = ref
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent
  const parent = node.parent
  return (
    (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent) || ts.isCallExpression(parent)) &&
    parent.expression === node &&
    parent.questionDotToken !== undefined
  )
}

/**
 * The `defaultParts` the analyzer recorded on a body-destructured local's
 * props param (`ParamInfo.defaultParts`), when its default reads an earlier
 * binding of the same pattern.
 */
function bodyAliasDefaultParts(ctx: ClientJsContext, local: string, key: string): Pick<LivePropReadInfo, 'defaultParts'> {
  const param = ctx.propsParams.find(p => !p.isRest && p.name === local && (p.sourceName ?? p.name) === key)
  return param?.defaultParts ? { defaultParts: param.defaultParts } : {}
}

/**
 * Drop from `aliases` every body alias whose default reads an earlier
 * binding the init body keeps as a local (`const { a = [], b = a } = props;
 * a.push(x)`, or a `let` destructure): JS binds `b` to that local's value
 * once, so `b` keeps its declaration (`const b = _p.b === undefined ? a :
 * _p.b`) instead of a live read that would build a fresh `a` default. The
 * kept locals are the body-destructured constants that are not aliases;
 * an alias dropped here is kept too, so the walk repeats until it settles.
 */
function keepAliasesReadingRetainedLocals(aliases: Map<string, { key: string }>, ctx: ClientJsContext): void {
  const retained = new Set(
    ctx.localConstants.filter(c => c.propsDestructure && !c.isModule && !aliases.has(c.name)).map(c => c.name),
  )
  for (let changed = true; changed; ) {
    changed = false
    for (const [local, alias] of aliases) {
      const parts = bodyAliasDefaultParts(ctx, local, alias.key).defaultParts ?? []
      if (!parts.some(part => part.kind === 'param' && retained.has(part.param.name))) continue
      aliases.delete(local)
      retained.add(local)
      changed = true
    }
  }
}

/**
 * Rewrite every bare value-position read of a BODY-destructured (or
 * bare-member-alias) prop local in `code` to a live `_p.<key>` read, for a
 * bare-props-form component (`function Foo(props: Props)`).
 *
 * `resolveBodyPropAliases` treats `const { value } = props` and `const value
 * = props.value` alike (their `value` text is identical; only
 * `ConstantInfo.propsDestructure` tells them apart, #3501), and so does this
 * rewrite. That's the correct call, not a shortcut: BOTH are pure
 * single-prop passthroughs with no computation of their own, so both should
 * read live, matching
 * `props.value` used directly (which already reads live via
 * `rewritePropsObjectRef`).
 *
 * A body alias's declaration is a REAL statement in `code` (unlike a
 * parameter-destructured name, which never had one) — `const value =
 * _p.value;`, physically sitting in the init body. Left in place, it would
 * shadow every reference the rewrite is trying to make live (the walk sees
 * it as a `Block`-scope declaration and treats every use as already
 * correctly bound, exactly as it should for a genuine local). So this pass
 * locates and DELETES each qualifying declaration BEFORE walking, rather
 * than relying on `pruneUnusedPropExtractions` (which runs after this pass
 * and only prunes an EXACT `const X = _p.X` shape — never a renamed alias's
 * `const v = _p.value`, since its bound name doesn't match the read key).
 *
 * Only a declaration whose initializer is *exactly* `_p.<key>` [`?? <d>`] is
 * touched — matched via `parsePropReadInitializer`, the same recognizer
 * `pruneUnusedPropExtractions` uses for its narrower same-name case. A local
 * this pass can't re-locate in that exact shape is left alone entirely
 * (conservative false-keep: it stays captured, i.e. today's behavior, never
 * a half-rewrite).
 *
 * Excluding `key === 'children'`: same hazard as the parameter form above,
 * keyed by the CALLER-FACING name (`const { children: kids } = props`
 * aliases `kids -> children` and must stay captured-once too).
 */
function rewriteBodyAliasReads(code: string, ctx: ClientJsContext, propsName: string): string {
  const aliases = resolveBodyPropAliases(ctx.localConstants, ctx.propsObjectName)
  for (const [local, alias] of aliases) {
    if (alias.key === 'children') aliases.delete(local)
  }
  keepAliasesReadingRetainedLocals(aliases, ctx)
  if (aliases.size === 0) return code
  // Quick exit when none of the candidate local names appear at all.
  if (![...aliases.keys()].some((name) => identifierPattern(name).test(code))) return code

  const { located, spans } = findBodyAliasDeclarations(code, ctx, aliases, propsName)
  if (located.size === 0) return code

  // Remove the declarations before the walk so they do not shadow their reads.
  let stripped = code
  for (const [start, end] of spans.reverse()) {
    stripped = stripped.slice(0, start) + stripped.slice(end)
  }

  const names = new Set(located.keys())
  const replacementFor = (name: string): string =>
    livePropReadExpr(located.get(name) ?? { name }, undefined, false, undefined, propsName)

  const result = rewriteScopedValueRefs(stripped, names, replacementFor, { allowStatements: true })
  if (result === null) {
    console.warn(
      `[barefootjs] rewriteDestructuredPropReads: the generated init body for ` +
        `component "${ctx.componentName}" did not parse as JS/TSX after removing its ` +
        `body-destructured prop-alias declarations; skipping the live-prop-read ` +
        `rewrite for it.`,
    )
    return code
  }
  return result
}

/** Locate the declarations and recover the prop reads they already spell. */
function findBodyAliasDeclarations(
  code: string,
  ctx: ClientJsContext,
  aliases: ReadonlyMap<string, BodyPropAlias>,
  propsName: string,
): { located: Map<string, LivePropReadInfo>; spans: Array<readonly [number, number]> } {
  const sourceFile = ts.createSourceFile('init-body.ts', code, ts.ScriptTarget.Latest, /*setParentNodes*/ true, ts.ScriptKind.TS)
  // The init parameter still binds the authored receiver when it is named
  // `_p`. The replacement reads can appear deeper, so they use propsName.
  const declarationReceiver = ctx.propsObjectName === PROPS_PARAM ? PROPS_PARAM : propsName
  const spans: Array<readonly [number, number]> = []
  const located = new Map<string, LivePropReadInfo>()
  for (const stmt of sourceFile.statements) {
    if (!ts.isFunctionDeclaration(stmt) || !stmt.name?.text.startsWith('init') || !stmt.body) continue
    for (const inner of stmt.body.statements) {
      const prop = bodyAliasDeclaration(inner, ctx, aliases, declarationReceiver)
      if (!prop) continue
      located.set(prop.name, prop)
      spans.push([inner.getFullStart(), inner.getEnd()])
    }
  }
  return { located, spans }
}

function bodyAliasDeclaration(
  stmt: ts.Statement,
  ctx: ClientJsContext,
  aliases: ReadonlyMap<string, BodyPropAlias>,
  propsName: string,
): LivePropReadInfo | null {
  if (!ts.isVariableStatement(stmt) || (stmt.declarationList.flags & ts.NodeFlags.Const) === 0) return null
  const [decl, extra] = stmt.declarationList.declarations
  if (!decl || extra || !ts.isIdentifier(decl.name) || !decl.initializer) return null
  const name = decl.name.text
  const alias = aliases.get(name)
  if (!alias) return null
  const parsedInit = parsePropReadInitializer(decl.initializer, propsName)
  if (parsedInit === null || parsedInit.key !== alias.key) return null
  const { fallback, coalescesNull } = parsedInit
  if ((fallback !== null) !== alias.hasDefault) return null
  return {
    name,
    sourceName: alias.key,
    defaultValue: fallback?.getText(),
    // An authored `props.x ?? d` also replaces null. A destructure default
    // replaces undefined only.
    coalescesNull,
    // The emitted initializer has already wrapped an arrow default (#2940).
    defaultContainsArrow: alias.defaultContainsArrow && !(fallback && ts.isParenthesizedExpression(fallback)),
    ...bodyAliasDefaultParts(ctx, name, alias.key),
  }
}
