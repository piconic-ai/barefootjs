/**
 * The elements that make up one row of a list whose rows are multi-root
 * fragments (#1212). Shared by the explicit item-wide lookups (`qsa-item.ts`)
 * and by the lookups that are handed only the row's first element (`qsa`,
 * conditional anchors, claim plans).
 */

import { BF_SCOPE, BF_LOOP_ITEM, BF_LOOP_START, BF_LOOP_END } from '@barefootjs/shared'
import { commentScopeRegistry } from './scope.ts'
import { relocatedRowElements } from './row-portal.ts'

/** Iterate the elements that belong to an item — primary, in-tree siblings within bounds, any pre-insertion extras stash, then any portaled-out elements. */
export function* itemRootElements(primaryEl: Element): Iterable<Element> {
  yield primaryEl
  const startPrefix = `${BF_LOOP_START}:`
  const endPrefix = `${BF_LOOP_END}:`
  let n: Node | null = primaryEl.nextSibling
  while (n) {
    if (n.nodeType === Node.COMMENT_NODE) {
      const v = (n as Comment).nodeValue ?? ''
      // Hard stops: another item starts, or the loop range ends. The
      // BF_LOOP_START check defends against a sibling loop block whose
      // start marker happens to follow ours.
      // `break`, not `return`: stop the SIBLING walk, but still fall through
      // to the `__bfExtras` stash below. A `return` ends the generator, and
      // the stash is the only way to reach extras that are not siblings yet.
      // That difference is invisible while the primary is detached — then
      // `nextSibling` is `null`, this loop never runs, and control reaches the
      // stash anyway — and decides the outcome the moment it is attached.
      if (v === BF_LOOP_ITEM
          || v === BF_LOOP_START || v.startsWith(startPrefix)
          || v === BF_LOOP_END || v.startsWith(endPrefix)) {
        break
      }
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      yield n as Element
    }
    n = n.nextSibling
  }
  // CSR pre-insertion path: extras are not yet siblings in the DOM, but
  // the compiler stashed them on the primary so the renderItem body can
  // still reach them during setup.
  const stashed = (primaryEl as unknown as { __bfExtras?: HTMLElement[] }).__bfExtras
  if (stashed) {
    for (const ex of stashed) yield ex
  }
  // Elements portaled out of the row (#3318): registered, not positional.
  yield* relocatedRowElements(primaryEl)
}

/**
 * True when `el` is the first root of a multi-root row: freshly cloned (the
 * other roots are still stashed on it) or preceded by its `<!--bf-loop-i-->`.
 *
 * An element with its own `bf-s` or a comment scope is left out: it is also a
 * component's root, and that component's own lookups must not reach the
 * siblings, whose slot ids belong to the list's component and can collide.
 *
 * So is a row the compiler cannot vouch for (`__bfOwnRootOnly`): one with a
 * root other than an intrinsic element, whose later siblings may be a child
 * component's or, in a static list, another item's.
 */
function isMultiRootRowStart(el: Element): boolean {
  if (el.hasAttribute(BF_SCOPE) || commentScopeRegistry.has(el)) return false
  if ((el as unknown as { __bfOwnRootOnly?: boolean }).__bfOwnRootOnly) return false
  if ((el as unknown as { __bfExtras?: Element[] }).__bfExtras) return true
  for (let n = el.previousSibling; n && n.nodeType !== Node.ELEMENT_NODE; n = n.previousSibling) {
    if (n.nodeType !== Node.COMMENT_NODE) continue
    const value = (n as Comment).nodeValue ?? ''
    if (value === BF_LOOP_ITEM) return true
    if (value.startsWith(`${BF_LOOP_START}:`) || value.startsWith(`${BF_LOOP_END}:`)) return false
  }
  return false
}

/**
 * The row's roots after `el`, when `el` is the first root of a multi-root row;
 * nothing otherwise. A lookup that misses in `el`'s own subtree continues here,
 * because a slot in the second or later root is a sibling of `el`, not a
 * descendant.
 */
export function* laterRowRoots(el: Element): Iterable<Element> {
  if (!isMultiRootRowStart(el)) return
  for (const root of itemRootElements(el)) {
    if (root !== el) yield root
  }
}
