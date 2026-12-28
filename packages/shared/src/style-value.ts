/**
 * How a value of a `style={{ … }}` object is written as CSS text.
 *
 * A number gets `px`, as the reference adapter (Hono's `styleObjectForEach`)
 * writes it, unless the property takes a plain number:
 *
 * - a custom property (`--*`);
 * - a property Hono's unitless pattern matches;
 * - a property React treats as unitless, vendor-prefixed spellings included
 *   (Hono suffixes some of these, which is invalid CSS).
 *
 * A string is never changed. Every backend runtime ports this; they are held
 * to it by `adapter-tests/vectors/style-values.json`.
 */

/** Hono's own unitless pattern (`hono/jsx/utils`), matched against the CSS name. */
const HONO_UNITLESS_PATTERN =
  /^(?:a|border-im|column(?:-c|s)|flex(?:$|-[^b])|grid-(?!.*gap)(?:ar|[^a])|font-w|li|or|sca|st|ta|wido|z)|ty$/

/** React's unitless properties (`isUnitlessNumber`), as CSS names without a vendor prefix. */
export const REACT_UNITLESS_STYLE_PROPERTIES: readonly string[] = [
  'animation-iteration-count', 'aspect-ratio', 'border-image-outset', 'border-image-slice',
  'border-image-width', 'box-flex', 'box-flex-group', 'box-ordinal-group', 'column-count',
  'columns', 'flex', 'flex-grow', 'flex-positive', 'flex-shrink', 'flex-negative', 'flex-order',
  'grid-area', 'grid-row', 'grid-row-end', 'grid-row-span', 'grid-row-start', 'grid-column',
  'grid-column-end', 'grid-column-span', 'grid-column-start', 'font-weight', 'line-clamp',
  'line-height', 'opacity', 'order', 'orphans', 'scale', 'tab-size', 'widows', 'z-index', 'zoom',
  'fill-opacity', 'flood-opacity', 'stop-opacity', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-miterlimit', 'stroke-opacity', 'stroke-width',
]

const REACT_UNITLESS = new Set(REACT_UNITLESS_STYLE_PROPERTIES)

// `web-kit` is React's own `WebKitBoxFlexGroup` entry, kebab-cased.
const VENDOR_PREFIX = /^-?(?:webkit|web-kit|moz|ms|o)-/

/** Whether a number on the CSS property `cssName` is written without a unit. */
export function isUnitlessStyleProperty(cssName: string): boolean {
  return cssName.startsWith('--')
    || HONO_UNITLESS_PATTERN.test(cssName)
    || REACT_UNITLESS.has(cssName.replace(VENDOR_PREFIX, ''))
}

/** The CSS text of the style value `value` on the property `cssName`. */
export function styleValueText(cssName: string, value: unknown): string {
  return typeof value === 'number' && !isUnitlessStyleProperty(cssName) ? `${value}px` : String(value)
}
