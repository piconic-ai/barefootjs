/**
 * Child component imports + IR-tree name collection.
 *
 * Each component referenced from the current component's IR tree
 * (directly, via a loop, or inside a conditional branch) needs a
 * `@bf-child:<Name>` import marker so the bundler can wire up the
 * cross-file reference. Siblings in the same compilation unit are
 * skipped — they are declared in the same file and already resolve.
 */

import type { IRNode } from '../types.ts'
import type { ClientJsContext, ConditionalElement } from './types.ts'
import { resolveImportedComponentName } from './component-scope.ts'

/** Emit child-component import marker lines for every component name
 *  reachable from the current component's IR (minus siblings). */
export function emitChildComponentImports(
  lines: string[],
  ctx: ClientJsContext,
  siblingSet: ReadonlySet<string>,
): void {
  const childComponentNames = new Set<string>()
  for (const loop of ctx.loopElements) {
    if (loop.childComponent) {
      childComponentNames.add(loop.childComponent.name)
      collectComponentNamesFromIR(loop.childComponent.children, childComponentNames)
    }
    // A component nested in the row body (`<li><Badge /></li>`) is
    // initialised by the row's init whichever way the loop is reconciled —
    // composite element reconciliation or a static array — so it is named
    // for every loop that has one (#3921).
    for (const comp of loop.nestedComponents ?? []) {
      childComponentNames.add(comp.name)
    }
  }
  for (const child of ctx.childInits) {
    childComponentNames.add(child.name)
  }
  for (const cond of [...ctx.conditionalElements, ...ctx.clientOnlyConditionals]) {
    collectChildNamesFromBranches(cond, childComponentNames)
  }
  for (const childName of childComponentNames) {
    if (!siblingSet.has(childName)) {
      // #2777 — resolve an import alias (`import { Foo as Bar }`, `<Bar/>`)
      // to the declared name (`Foo`) the child's own module registers
      // under, so `packages/vite`'s child-name index (keyed by exported
      // names) and `combine-client-js.ts`'s `hydrate('Name')` scan both
      // find it. `siblingSet` is checked against the LOCAL name above —
      // a same-file sibling is never reached through an import alias.
      lines.push(`import '/* @bf-child:${resolveImportedComponentName(childName)} */'`)
    }
  }
}

/**
 * Recursively collect component names from IR children.
 * Used to ensure all nested components are imported, and to detect
 * which components are used as children (for conditional CSR fallback).
 */
export function collectComponentNamesFromIR(nodes: IRNode[], names: Set<string>): void {
  for (const node of nodes) {
    if (node.type === 'component') {
      names.add(node.name)
      collectComponentNamesFromIR(node.children, names)
      // Traverse JSX prop children for nested component references
      for (const prop of node.props) {
        if (prop.value.kind === 'jsx-children') {
          collectComponentNamesFromIR(prop.value.children, names)
        }
      }
    } else if (node.type === 'element' || node.type === 'fragment' || node.type === 'provider') {
      collectComponentNamesFromIR(node.children, names)
    } else if (node.type === 'conditional') {
      collectComponentNamesFromIR([node.whenTrue], names)
      collectComponentNamesFromIR([node.whenFalse], names)
    } else if (node.type === 'loop') {
      collectComponentNamesFromIR(node.children, names)
      if (node.childComponent) {
        names.add(node.childComponent.name)
        collectComponentNamesFromIR(node.childComponent.children, names)
      }
      if (node.nestedComponents) {
        for (const nested of node.nestedComponents) {
          names.add(nested.name)
          collectComponentNamesFromIR(nested.children, names)
        }
      }
    }
  }
}

/**
 * Collect child component names from conditional branches: the branch's
 * own child components, components inside composite loops within the
 * branch (e.g., Badge inside a branch loop), and nested conditionals.
 * A branch-owned child is initialized by the branch's `insert()`
 * bindEvents, not through `ctx.childInits`, so it is named here.
 */
function collectChildNamesFromBranches(
  cond: Pick<ConditionalElement, 'whenTrue' | 'whenFalse'>,
  names: Set<string>,
): void {
  for (const child of [...cond.whenTrue.childComponents, ...cond.whenFalse.childComponents]) {
    names.add(child.name)
  }
  for (const loop of [...cond.whenTrue.loops, ...cond.whenFalse.loops]) {
    if (loop.childComponent) names.add(loop.childComponent.name)
    if (loop.nestedComponents) {
      for (const comp of loop.nestedComponents) names.add(comp.name)
    }
  }
  for (const nested of [...cond.whenTrue.conditionals, ...cond.whenFalse.conditionals]) {
    collectChildNamesFromBranches(nested, names)
  }
}
