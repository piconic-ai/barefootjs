/**
 * BarefootJS - Spread Attributes Helper (Template Mode)
 *
 * Converts an object to an HTML attribute string for use inside template literals.
 * Unlike applyRestAttrs (which manipulates DOM elements reactively), this produces
 * a static string for server/template rendering of computed local spreads.
 */

import { bareAttrMarkup, classifyDOMProp, type DOMPropClassification } from '@barefootjs/shared'
import { styleToCss } from './style.ts'
import { escapeAttr } from './markup.ts'

/** An attribute name the HTML parser reads as one name (no space, quote, `<`, `>`, `/` or `=`). */
export const SAFE_ATTR_NAME = /^[^\s"'<>/=]+$/

/**
 * Whether a spread value leaves its attribute off. `null` / `undefined` always
 * do. `false` does only where presence is the meaning: a boolean attribute, and
 * `style` / `value` / `checked`. Every other attribute is written as `"false"`,
 * as an attribute written on the element is and as the reference serves it:
 * `aria-expanded="false"` and `spellcheck="false"` differ from no attribute
 * (#4371). `bareAttrMarkup` answers with the name alone for the reference's
 * boolean attributes (`inert`, `download`), which `classifyDOMProp` does not
 * all class as boolean.
 */
export function omitsAttr(value: unknown, c: DOMPropClassification): boolean {
  if (value !== false) return value == null
  if (c.kind === 'boolean' || c.kind === 'property' || c.kind === 'style') return true
  const name = c.attrName.toLowerCase()
  return bareAttrMarkup(name) === name
}

/**
 * Convert an object to an HTML attribute string.
 * Uses the shared classifyDOMProp classifier to determine how each prop
 * maps to the DOM. Skips what `omitsAttr` leaves off, event handlers, ref,
 * and children. The `style` prop is routed through `styleToCss` so object
 * literals serialize to a real CSS string.
 */
export function spreadAttrs(obj: Record<string, unknown>): string {
  if (!obj || typeof obj !== 'object') return ''
  const parts: string[] = []
  for (const [key, value] of Object.entries(obj)) {
    const c = classifyDOMProp(key)
    if (omitsAttr(value, c)) continue
    if (c.kind === 'event' || c.kind === 'skip' || c.kind === 'ref') continue
    // `dangerouslySetInnerHTML` is not an attribute — its `{ __html }` is the
    // element's content, which this attribute-string builder can't emit. Skip
    // it so a spread carrying it never serialises a bogus
    // `dangerouslySetInnerHTML="[object Object]"`. (Content is set by the
    // template for an explicit attr, or by `applyRestAttrs` for a rest object.)
    if (c.kind === 'innerHTML') continue
    // The caller's keys and values are data: a key that is not one plain
    // attribute name is dropped, and each value is attribute-escaped on its
    // own, so neither can close the attribute or open a new element (#3917).
    if (!SAFE_ATTR_NAME.test(c.attrName)) continue
    if (c.kind === 'style') {
      const css = styleToCss(value)
      if (css != null) parts.push(`style="${escapeAttr(css)}"`)
      continue
    }
    if (c.kind === 'boolean' && value === true) {
      parts.push(c.attrName)
    } else {
      parts.push(`${c.attrName}="${escapeAttr(value)}"`)
    }
  }
  return parts.join(' ')
}
