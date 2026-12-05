/**
 * Component-root scope comment (#3141): decide, EXACTLY ONCE and right after
 * `metadata.clientAnalysis` becomes available, whether a client-interactive
 * component's render ROOT — when that root is itself a single child-
 * component call with no wrapping element of its own — needs a comment-based
 * scope marker pair around its rendered output.
 *
 * Before this, the decision was answered independently by Hono
 * (`isRootComponent` + `wrapWithScopeComment` in `hono-adapter.ts`) and NOT
 * AT ALL by the eight DSL adapters, which only ever wrap a `needsScopeComment`
 * FRAGMENT root (the analogous multi-element-root case) — go-template alone
 * had a partial, adapter-local re-derivation that emitted the opening marker
 * but not the closing one. That's the "one decision, two implementations"
 * defect CLAUDE.md calls out: this function is the single shared answer
 * every adapter's `IRNodeEmitter.emitComponent` now reads off
 * `IRComponent.needsScopeComment` instead of re-deriving.
 *
 * Mirrors `IRFragment.needsScopeComment`, computed inside `jsx-to-ir.ts`'s
 * `transformFragment` at parse time — but THIS flag can't live there: "is
 * this component client-interactive" isn't knowable until
 * `analyzeClientNeeds` has run over the whole IR, which happens in
 * `compiler.ts` after `jsxToIR` returns. So, like Slot Unification Step B's
 * `decideClientOnlyElision`, this is a post-hoc mutation of the already-built
 * IR, run once, before any adapter or `generateClientJs` sees it.
 */

import type { ComponentIR, IRComponent } from './types.ts'
import type { TemplateAdapter } from './adapters/interface.ts'
import { isServerComponent, isServerOnlyComponent } from './server-component.ts'

/**
 * True when `ir`'s render root needs the comment-based scope marker pair:
 * the root is a single component call (no wrapping element) AND the
 * component hydrates. The pair is what gives such a component a scope for
 * the hydration walk to find, and it carries the component's serialized
 * props, so a server component (`isServerOnlyComponent`) gets none: it
 * does not hydrate, and its props stay on the server (#4100).
 */
function needsComponentRootScopeComment(
  ir: ComponentIR,
  adapter: Pick<TemplateAdapter, 'emitsTemplates'>,
): boolean {
  if (ir.root.type !== 'component') return false
  if (isServerOnlyComponent(ir, adapter)) return false
  return !isServerComponent(ir) || (ir.metadata.clientAnalysis?.needsInit ?? false)
}

/**
 * Mutate `ir.root` in place, marking it `needsScopeComment: true` when
 * `needsComponentRootScopeComment` says so. A no-op otherwise (including
 * when the root isn't a `component` node at all) — mirrors
 * `decideClientOnlyElision`'s in-place-mutation convention so both
 * `compileMultipleComponents` and the single-component path can call it
 * identically right after `metadata.clientAnalysis` is set.
 */
export function decideComponentRootScopeComment(
  ir: ComponentIR,
  adapter: Pick<TemplateAdapter, 'emitsTemplates'>,
): void {
  if (!needsComponentRootScopeComment(ir, adapter)) return
  ;(ir.root as IRComponent).needsScopeComment = true
}
