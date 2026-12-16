import type { ConstantInfo } from './types.ts'

/** Whether the initializer still describes this binding when the template renders. */
export function hasStableRenderValue(binding: ConstantInfo): boolean {
  if (binding.mutatedAfterDeclaration) return false
  if (binding.declarationKind === 'const') return true
  // A module let written by a handler can span renders, so refuse it even
  // when no write occurs during render. Component lets need an explicit write check.
  if (!binding.parsed || (binding.isModule ? binding.moduleReassigned : binding.reassigned === undefined)) return false
  // Literal aggregate lookups require a const declaration.
  return binding.parsed.kind !== 'object-literal' && binding.parsed.kind !== 'array-literal'
}
