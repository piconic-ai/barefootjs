// @jsxRuntime automatic
// @jsxImportSource hono/jsx
//
// Pragmas as line-comments above the JSDoc; see scripts.tsx for the rationale.

/**
 * Portal Component for SSR
 *
 * Renders children to document.body during SSR via BfPortals collection.
 * On client-side, renders children normally (to be moved by createPortal).
 *
 * Usage:
 * ```tsx
 * import { Portal } from '@barefootjs/hono'
 *
 * function MyDialog({ scopeId }: { scopeId: string }) {
 *   return (
 *     <Portal scopeId={scopeId}>
 *       <div class="dialog">Dialog content</div>
 *     </Portal>
 *   )
 * }
 * ```
 */

import { useRequestContext } from 'hono/jsx-renderer'
import { Fragment } from 'hono/jsx'
import type { Child } from 'hono/jsx'
import { collectPortal, isPortalsRendered } from './portals.tsx'

/**
 * The next portal id for this request (`bf-portal-1`, `bf-portal-2`, …). The
 * count lives on the request context, so every request starts at 1 and the
 * same page renders the same ids; a module-level counter grew for the life of
 * the process and made each render's HTML differ.
 */
function nextPortalId(c: { get(key: string): unknown; set(key: string, value: unknown): void }): string {
  const n = ((c.get('bfPortalCounter') as number | undefined) ?? 0) + 1
  c.set('bfPortalCounter', n)
  return `bf-portal-${n}`
}

/**
 * Kept for compatibility. Portal ids are counted per request, so there is no
 * process-wide counter to reset.
 *
 * @deprecated No longer needed: portal ids restart at 1 for every request.
 */
export function resetPortalCounter(): void {}

export interface PortalProps {
  children: Child
  scopeId?: string
}

/**
 * Portal component that moves children to document.body during SSR.
 *
 * During SSR:
 * - Collects content for BfPortals output (before BfPortals renders)
 * - Returns placeholder <template> for hydration matching
 * - If BfPortals already rendered (Suspense), outputs inline
 *
 * On client:
 * - Renders children normally (createPortal moves them later)
 */
export function Portal(props: PortalProps) {
  try {
    // Throws outside a request (client-side rendering), handled below.
    const portalId = nextPortalId(useRequestContext())

    if (isPortalsRendered()) {
      // BfPortals already rendered (e.g., inside Suspense boundary)
      // Output portal content inline
      return (
        <div bf-pi={portalId} bf-po={props.scopeId || ''}>
          {props.children}
        </div>
      )
    }

    // Collect portal content for BfPortals output
    collectPortal(portalId, props.scopeId || '', props.children)

    // Return placeholder for hydration matching
    // Client will find this and know the portal content is at body end
    return <template bf-pp={portalId} />
  } catch {
    // Outside request context (client-side rendering)
    // Render children normally - they will be moved by createPortal on mount
    return <Fragment>{props.children}</Fragment>
  }
}
