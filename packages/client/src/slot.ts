/**
 * Slot marker for JSX props that contain components.
 *
 * When a caller passes `<Button />` inside a JSX prop, the compiler wraps
 * the value with `__slot()`. The callee's text effect checks `__isSlot`
 * and skips the destructive `nodeValue = String(...)` update, preserving
 * the server-rendered DOM for hydration.
 */

import { childMarkup } from './runtime/markup.ts'

/**
 * Marker object `__slot` wraps component-valued props in.
 *
 * @since 0.1.0
 * @internal
 */
export interface SlotMarker {
  __isSlot: true
  toString(): string
}

/**
 * `toString()` is the HTML of the value `thunk` builds: the JSX the caller
 * wrote is markup, a string beside it is text (`childMarkup`).
 *
 * @since 0.1.0
 * @internal
 */
export function __slot(thunk: () => unknown): SlotMarker {
  return {
    __isSlot: true,
    toString() {
      return childMarkup(thunk())
    },
  }
}

/**
 * Whether `value` is a {@link SlotMarker}. The one check every content-slot
 * writer and the value wrappers in front of them (`escapeTextOrNode`) ask, so
 * a marker reaches the writer intact and leaves the server-rendered DOM alone.
 *
 * @since 0.1.0
 * @internal
 */
export function isSlotMarker(value: unknown): value is SlotMarker {
  return value != null && (value as { __isSlot?: boolean }).__isSlot === true
}
