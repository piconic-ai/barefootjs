/**
 * BarefootJS - Component Registry
 *
 * Component registry for parent-child communication.
 * Each component registers its init function so parents can initialize children with props.
 */

import { BF_SCOPE, BF_HOST, BF_PLACEHOLDER } from '@barefootjs/shared'
import { hydratedScopes } from './hydration-state.ts'
import { getCurrentScope, setCurrentScope } from './context.ts'
import { wrappedChildScope, withWrappedChildScope } from './scope.ts'
import { createComponent } from './component.ts'
import { findSsrScopeBySlotIn, buildSlotInfo } from './slot-resolver.ts'
import { runChildInit } from './permanent.ts'
import type { InitFn } from './types.ts'

/**
 * Component registry for parent-child communication.
 */
const componentRegistry = new Map<string, InitFn>()

/**
 * Queue of pending child initializations waiting for components to register.
 * Key: component name, Value: array of pending init requests
 */
const pendingChildInits = new Map<string, Array<{ scope: Element; props: Record<string, unknown> }>>()

/**
 * Register a component's init function for parent initialization.
 * Also processes any pending child initializations for this component.
 *
 * @param name - Component name (e.g., 'Counter', 'AddTodoForm')
 * @param init - Init function that takes (scope, props)
 */
export function registerComponent(name: string, init: InitFn): void {
  componentRegistry.set(name, init)

  // Drain any pending child initializations queued before this component
  // registered. Re-enter through initChild so the same hydratedScopes
  // bookkeeping + currentScope wrapping applies to deferred and immediate
  // calls alike.
  const pending = pendingChildInits.get(name)
  if (pending) {
    pendingChildInits.delete(name)
    for (const { scope, props } of pending) {
      initChild(name, scope, props)
    }
  }
}

/**
 * Get a component's init function from the registry.
 * Used by createComponent() to initialize dynamically created components.
 *
 * @param name - Component name
 * @returns Init function or undefined if not registered
 */
export function getComponentInit(name: string): InitFn | undefined {
  return componentRegistry.get(name)
}

/**
 * Initialize a child component with props from parent.
 * Used by parent components to pass function props (like onAdd) to children.
 *
 * If the child component's script hasn't loaded yet (component not registered),
 * queues the initialization request. When the component registers via
 * registerComponent(), pending initializations are processed synchronously.
 *
 * @param name - Child component name
 * @param childScope - The child's scope element (found by parent)
 * @param props - Props to pass to the child (including function props)
 */
export function initChild(
  name: string,
  childScope: Element | null,
  props: Record<string, unknown> = {}
): void {
  if (!childScope) return
  // The current scope as the child's: a wrapper initializing its root child.
  const wrapper = childScope === getCurrentScope() ? childScope : null
  if (wrapper) childScope = wrappedChildScope(wrapper)

  const init = componentRegistry.get(name)
  if (!init) {
    // Component not registered yet - queue initialization for when it registers
    // This handles cases where parent script loads before child script
    if (!pendingChildInits.has(name)) {
      pendingChildInits.set(name, [])
    }
    pendingChildInits.get(name)!.push({ scope: childScope, props })
    return
  }

  // Child scopes are owned by their parent's initChild entirely — once
  // we've run their init, never re-enter. Top-level scopes (no `bf-h`)
  // reach this path through `upsertChild` during reconcile, where
  // re-invoking init is the documented way to deliver fresh
  // closure-captured callback props to the child.
  if (hydratedScopes.has(childScope) && childScope.hasAttribute(BF_HOST)) {
    return
  }

  const scope = childScope
  const run = () => init(scope, props)
  const prevScope = setCurrentScope(scope)
  try {
    runChildInit(scope, scope === wrapper ? () => withWrappedChildScope(scope, run) : run)
  } finally {
    setCurrentScope(prevScope)
  }

  // Mark the scope as hydrated AFTER init runs so the doc-order walker in
  // hydrate.ts knows to skip this element on its later pass — the parent
  // has just claimed responsibility for it. This is what lets the walker
  // get away with a single `hydratedScopes.has(el)` check instead of an
  // ancestor-name guard.
  hydratedScopes.add(childScope)
}

/**
 * Upsert a child component at a slot inside `parent`. Resolves the SSR vs
 * CSR shape at runtime in one place — so the compiler doesn't need a
 * `mode: 'csr' | 'ssr'` argument for child component emission.
 *
 *   1. SSR: a `[bf-h][bf-m]` element exists for this (parent,
 *      slot). Initialise it via initChild and return it.
 *   2. CSR: a `[data-bf-ph="<slotId|name>"]` placeholder exists. Replace it
 *      with `createComponent(name, props, key)` and return the new element.
 *   3. Neither matches (already initialised on a previous reconcile pass) —
 *      no-op, return null.
 *
 * The returned element is the live component scope element — callers can
 * use it for follow-up effects (e.g. a children-textContent createEffect).
 */
export function upsertChild(
  parent: Element,
  name: string,
  slotId: string | null,
  props: Record<string, unknown>,
  key?: string | number,
  anchorScope?: Element | null,
): HTMLElement | null {
  // SSR: scope element is already in the tree.
  // With slotId: (bf-h, bf-m) primary lookup (unique by construction).
  // Without slotId: name-prefix bf-s scan for top-level component lookup.
  let ssr: HTMLElement | null = null
  if (slotId) {
    // selfMatch: true — mirrors the CSR/placeholder branch below (`parent`
    // itself may carry `data-bf-ph`), because the SSR shape has the same
    // degenerate case: a comment-scoped wrapper whose root IS the deferred
    // child renders NO wrapper element of its own, so `parent` (the
    // wrapper's proxy) IS the child's own (bf-h, bf-m)-stamped root, not an
    // ancestor of it (#2910). Without this, `parent.querySelector(...)`
    // only searches DESCENDANTS and never matches `parent` itself, so the
    // deferred child's init never runs.
    ssr = findSsrScopeBySlotIn(parent, slotId, anchorScope, /* selfMatch */ true)
  } else {
    ssr = parent.querySelector(`[${BF_SCOPE}^="${name}_"]`) as HTMLElement | null
  }
  if (ssr) {
    initChild(name, ssr, props)
    return ssr
  }
  // CSR: replace placeholder with a freshly-created component.
  // The placeholder is normally a descendant of `parent`; but a
  // comment-scope parent whose root IS the deferred child renders the
  // placeholder as `parent` itself (no wrapper element), so match the
  // parent element directly before falling back to a subtree query.
  const phId = slotId ?? name
  const ph = (parent.getAttribute(BF_PLACEHOLDER) === phId
    ? (parent as HTMLElement)
    : parent.querySelector(`[${BF_PLACEHOLDER}="${phId}"]`)) as HTMLElement | null
  if (ph) {
    const slot = slotId ? buildSlotInfo(parent, slotId, anchorScope) : undefined
    // Hand the placeholder to `createComponent` so the new element is
    // connected before its init runs — `useContext` resolves by DOM
    // position, and a detached init silently fell back to the global
    // context store. `mountAt` (`ph`) is always given here, so this lands
    // on `createComponent`'s non-null-`mountAt` overload and is typed
    // `HTMLElement` — the bare-fragment-root `DocumentFragment` shape is
    // unreachable from a call that names its mount point.
    return createComponent(name, props, key, slot, ph)
  }
  return null
}
