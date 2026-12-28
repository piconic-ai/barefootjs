/**
 * `rest-attr-applications` phase — emit `applyRestAttrs(_v, source, exclude)`
 * for HTML elements with unresolved spread attributes.
 *
 * The runtime helper applies the spread source's enumerable properties as
 * DOM attributes, skipping the keys statically set on the element. In profile
 * mode a 4th argument names the site for turn attribution of the event
 * handlers the spread carries. A 5th argument `true` marks an element whose
 * own JSX may be waiting for a load (#4209).
 */

import type { ClientJsContext } from '../types.ts'
import { varSlotId } from '../utils.ts'
import { makeCataloguedCallLowerer, rewriteDestructuredPropsInExpr } from '../emit-reactive.ts'
import { codeSafeStringLiteral, codeSafeStringArray } from '../../js-string-literal.ts'

export function emitRestAttrApplications(lines: string[], ctx: ClientJsContext): void {
  if (ctx.restAttrElements.length === 0) return
  const lower = makeCataloguedCallLowerer(ctx)
  for (const elem of ctx.restAttrElements) {
    // Lower before the bare-prop rewrite, as `emitReactiveAttributeUpdates` does.
    const source = elem.live ? `() => (${rewriteDestructuredPropsInExpr(lower(elem.source), ctx)})` : elem.source
    const v = varSlotId(elem.slotId)
    const excludeKeys = codeSafeStringArray(elem.excludeKeys)
    // Profile mode (#3376): hand the runtime this site's handler id prefix so
    // the event handlers it wires from the spread get the same turn markers
    // an explicit `on*` handler gets in `event-handlers.ts`.
    const turnSite = ctx.profile ? codeSafeStringLiteral(`${ctx.componentName}#handler:${elem.slotId}`) : undefined
    const trailing = elem.alwaysWrite ? [turnSite ?? 'undefined', 'true'] : turnSite ? [turnSite] : []
    lines.push(`  if (_${v}) applyRestAttrs(_${v}, ${[source, excludeKeys, ...trailing].join(', ')})`)
  }
  lines.push('')
}
