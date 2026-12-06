/**
 * BarefootJS - Hydration State
 *
 * Tracks which scope elements have been hydrated using a WeakSet
 * instead of a DOM attribute. This avoids polluting the DOM and
 * enables tree-shaking.
 */

/**
 * Set of scope elements that have been initialized/hydrated.
 * Used to prevent duplicate initialization.
 */
export const hydratedScopes = new WeakSet<Element>()

/**
 * Per-scope disposal registry. Each top-level scope's `init` runs inside a
 * `createRoot`, so all the effects/memos it (and its `initChild`-mounted
 * descendants) create are owned by one root. `disposeScope(root)` calls
 * the stored dispose fn to tear them down — enabling a client router to
 * release the islands leaving the page precisely, instead of leaking
 * timers/listeners or relying on GC (see `disposeScope`). A
 * `data-bf-permanent` child scope has an entry of its own too (see
 * `permanent.ts`).
 *
 * Keyed by the scope element; a `WeakMap` so detached scopes are
 * reclaimed even if `disposeScope` is never called.
 */
export const scopeDisposers = new WeakMap<Element, () => void>()
