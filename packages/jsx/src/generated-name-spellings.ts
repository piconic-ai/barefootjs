/**
 * Source spellings a compiler-generated name must avoid (#4021).
 *
 * Phase 2 introduces names of its own into emitted code (a CSR template's
 * per-evaluation const bindings, `__bf_const_B`). A source binding with the
 * same spelling (`[1, 2].map(__bf_const_B => B.k + __bf_const_B)`) would
 * capture a read the compiler substitutes into its scope. Phase 1 records
 * every authored `__bf_` identifier and the legacy props name `_p`.
 * Phase 2 can then choose names outside that set.
 */

import ts from 'typescript'

const GENERATED_PREFIX = '__bf_'
export const TEMPLATE_PROPS_PARAM = '_p'

/** The reserved source identifier spellings, sorted. */
export function generatedPrefixSpellings(sourceFile: ts.SourceFile): string[] {
  return [...generatedPrefixSpellingSet(sourceFile)].sort()
}

const spellingsByFile = new WeakMap<ts.SourceFile, ReadonlySet<string>>()

/**
 * The same spellings as a set, walked once per source file: Phase 1 reads
 * it per constant (`templatePropReads`), so the template's prop parameters
 * it spells are the ones Phase 2 binds.
 */
export function generatedPrefixSpellingSet(sourceFile: ts.SourceFile): ReadonlySet<string> {
  const cached = spellingsByFile.get(sourceFile)
  if (cached) return cached
  const found = new Set<string>()
  const visit = (node: ts.Node): void => {
    if ((ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && (node.text === TEMPLATE_PROPS_PARAM || node.text.startsWith(GENERATED_PREFIX))) {
      found.add(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  spellingsByFile.set(sourceFile, found)
  return found
}

/** A client props alias when the legacy parameter could be captured by authored code. */
export function clientPropsAlias(reserved: ReadonlySet<string> | undefined): string | undefined {
  if (!reserved?.has(TEMPLATE_PROPS_PARAM)) return undefined
  const base = '__bf_template_props'
  let name = base
  for (let suffix = 1; reserved.has(name); suffix++) name = `${base}_${suffix}`
  return name
}
