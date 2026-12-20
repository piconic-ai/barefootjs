/**
 * `props-extraction` phase — emit the one-time prop extractions:
 * `const children = _p.children [<fallback>]` (or `const kids =
 * _p.children` for a renamed `{ children: kids }`), and `let start =
 * _p.start [?? <default>]` for each prop the component writes
 * (`ParamInfo.reassigned`, see `keepsDeclaredValue`).
 *
 * `children` must stay a ONE-TIME read: a prop's slot-children value is a
 * getter that INSTANTIATES child components when read (see
 * `prune-unused-prop-extractions.ts`), so reading it live at every
 * `{children}` reference would re-mount the children each time. Every
 * other destructured prop is rewritten to a live read instead, by
 * `rewriteDestructuredPropReads` (`generate-init.ts`).
 *
 * The line is composed with `composePropRead` rather than
 * `livePropReadExpr` so it stays unparenthesized — that exact
 * `const X = <prop read>` shape is what `pruneUnusedPropExtractions`'s AST
 * matcher recognizes when the init body never reads `children`.
 *
 * Skipped entirely for an opaque props object (`propsObjectName != null`):
 * downstream code there reads `_p.X` directly via the late-stage rename.
 */

import { type ParamInfo, type PropUsage, isChildrenPropParam } from '../../types.ts'
import { computePropsUsedAsConditions } from '../compute-prop-usage.ts'
import { composePropRead, propReadBase, propReadFallback, keepsDeclaredValue, retainedPropLocals } from '../../props-binding.ts'
import type { ClientJsContext } from '../types.ts'
import { clientPropsAlias } from '../../generated-name-spellings.ts'

export function emitPropsExtraction(
  lines: string[],
  ctx: ClientJsContext,
  neededProps: Set<string>,
  propUsage: Map<string, PropUsage>,
): void {
  if (ctx.propsObjectName) return
  const propsAlias = clientPropsAlias(ctx.generatedNameSpellings)
  emitWrittenPropLocals(lines, ctx, propUsage, propsAlias)
  // The children prop's local binding: `children`, or the renamed local of
  // `{ children: kids }` (`isChildrenPropParam`, #3572), which reads
  // `_p.children` the same one-time way. A local named `children` that binds
  // another prop (`{ items: children }`) is an ordinary prop, read live.
  // `neededProps` holds only props-param locals, so a component with no
  // children param has nothing to extract.
  const prop = extractedChildrenProp(ctx, neededProps)
  if (!prop) return
  const local = prop.name

  const usedAsCondition = computePropsUsedAsConditions(ctx, neededProps).has(local)
  const fallback = propReadFallback(prop, propUsage.get(local), usedAsCondition, undefined, propsAlias)
  const read = composePropRead(propReadBase(prop), fallback)
  // A children binding the component writes needs a `let` to take the write.
  lines.push(`  ${keepsDeclaredValue(prop) ? 'const' : 'let'} ${local} = ${read}`, '')
}

export function extractedChildrenProp(ctx: ClientJsContext, neededProps: ReadonlySet<string>): ParamInfo | undefined {
  if (ctx.propsObjectName) return undefined
  return ctx.propsParams.find(p => isChildrenPropParam(p) && neededProps.has(p.name))
}

export function writtenPropLocals(ctx: ClientJsContext): ParamInfo[] {
  if (ctx.propsObjectName) return []
  return ctx.propsParams.filter(p => !p.isRest && !isChildrenPropParam(p) && !keepsDeclaredValue(p))
}

/**
 * A prop the component writes (`++start`, `start = clamp(start)`) is a
 * local it owns, as in JS: declared once from the prop, then read and
 * written in place. It is declared whether or not `neededProps` lists it,
 * since a write is itself a use.
 */
function emitWrittenPropLocals(lines: string[], ctx: ClientJsContext, propUsage: Map<string, PropUsage>, propsAlias?: string): void {
  const written = writtenPropLocals(ctx)
  if (written.length === 0) return
  const usedAsCondition = computePropsUsedAsConditions(ctx, new Set(written.map(p => p.name)))
  // The locals are declared in parameter order, so a default reading an
  // earlier written prop reads its local, as in JS (`{ a = [], b = a }`
  // shares `a`'s array); an earlier prop that is not written reads live.
  const retained = retainedPropLocals(ctx)
  for (const prop of written) {
    const fallback = propReadFallback(prop, propUsage.get(prop.name), usedAsCondition.has(prop.name), retained, propsAlias)
    lines.push(`  let ${prop.name} = ${composePropRead(propReadBase(prop), fallback)}`)
  }
  lines.push('')
}
