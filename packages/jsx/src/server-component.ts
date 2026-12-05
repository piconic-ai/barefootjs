/**
 * The server/client component boundary.
 *
 * A component is a **server component** when its file has no `"use client"`
 * directive. Every question that depends on the boundary reads it from
 * here, so the compiler and all adapters give the same answer for the same
 * component: `isServerComponent` is the one definition, and the directive
 * flag on the IR (`metadata.isClientComponent`) is its only input.
 */

import type { ComponentIR } from './types.ts'

/** True when `ir` was compiled from a file without `"use client"`. */
export function isServerComponent(ir: Pick<ComponentIR, 'metadata'>): boolean {
  return !ir.metadata.isClientComponent
}
