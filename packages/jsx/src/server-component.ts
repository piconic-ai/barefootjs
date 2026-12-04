/**
 * The server/client component boundary.
 *
 * A component is a **server component** when its file has no `"use client"`
 * directive. Every question that depends on the boundary reads it from
 * here, so the compiler and all adapters give the same answer for the same
 * component: `isServerComponent` is the one definition, and the directive
 * flag on the IR (`metadata.isClientComponent`) is its only input.
 */

import type { TemplateAdapter } from './adapters/interface.ts'
import type { ComponentIR } from './types.ts'

/** True when `ir` was compiled from a file without `"use client"`. */
export function isServerComponent(ir: Pick<ComponentIR, 'metadata'>): boolean {
  return !ir.metadata.isClientComponent
}

/**
 * True when `ir`'s code never runs in the browser: a server component
 * compiled for a backend that renders it. Such a component ships no client
 * JS and serializes no props, so the only data that reaches the browser is
 * what it passes to a `"use client"` component (#4100).
 *
 * The adapter matters in two ways. CSR (`emitsTemplates: false`) has no
 * server to render anything, so every component is built by its client JS.
 * And a template adapter answers `true` only once its templates render a
 * server component that way (`serverComponentsStayOnServer`), so the
 * compiler never drops the client JS an adapter's output still relies on.
 */
export function isServerOnlyComponent(
  ir: Pick<ComponentIR, 'metadata'>,
  adapter: Pick<TemplateAdapter, 'emitsTemplates' | 'serverComponentsStayOnServer'>,
): boolean {
  return isServerComponent(ir) && adapter.emitsTemplates !== false && adapter.serverComponentsStayOnServer === true
}
