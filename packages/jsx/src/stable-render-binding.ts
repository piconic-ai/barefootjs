import type { ConstantInfo } from './types.ts'

/** Whether the initializer still describes this binding when the template renders. */
export function hasStableRenderValue(binding: ConstantInfo): boolean {
  if (binding.mutatedAfterDeclaration) return false
  if (binding.declarationKind === 'const') return true
  if (!binding.parsed) return false
  // A module let written by a handler can span renders. A component let
  // needs an explicit assignment check, and an aggregate also needs proof
  // that no one writes through it, including in a deferred callback.
  if (binding.isModule) return !binding.moduleReassigned
  if (binding.parsed.kind === 'object-literal' || binding.parsed.kind === 'array-literal') {
    return binding.reassigned === false
  }
  return binding.reassigned !== undefined
}

/**
 * The mark on an array const the file may write, under its own name or an
 * alias. It is an own property, so it survives a copied or serialized IR,
 * and it is left off `ConstantInfo`: only the two functions below read it.
 */
type WriteMarked = ConstantInfo & { mayBeWrittenThroughReference?: true }

export function markWrittenThroughReference(binding: ConstantInfo): void {
  (binding as WriteMarked).mayBeWrittenThroughReference = true
}

export function mayBeWrittenThroughReference(binding: ConstantInfo): boolean {
  return (binding as WriteMarked).mayBeWrittenThroughReference === true
}
