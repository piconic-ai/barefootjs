/**
 * What a value renders as a JSX child, in a client-rendered HTML string.
 *
 * `childMarkup` is the ONE decision between text and markup for a value a
 * component receives (its children, a JSX-valued prop). The client template,
 * `renderChild`, the reactive writers and the children `createComponent`
 * inserts after `init` all ask it, or the mark it reads.
 */

import { isSlotMarker } from '../slot.ts'
import { childText } from './child-text.ts'

/**
 * The key a markup value is recognised by. A symbol, not a string: props,
 * loop data and fetched JSON can hold an object with any string key, and
 * only `bfMarkup()` may say a value is markup. Registered (`Symbol.for`), so
 * a value marked by one copy of the runtime is markup to another.
 */
const BF_MARKUP = Symbol.for('barefootjs.markup')

/** Markup the compiler built, as `bfMarkup()` carries it. Compiler-emitted code only. */
export interface BfMarkup {
  readonly [BF_MARKUP]: string
  toString(): string
}

class MarkupValue implements BfMarkup {
  readonly [BF_MARKUP]: string

  constructor(html: string) {
    this[BF_MARKUP] = html
  }

  /** Its HTML, where a component uses its children as a string (`props.children + '!'`). */
  toString(): string {
    return this[BF_MARKUP]
  }
}

/**
 * Mark a compiler-built HTML string as markup (#2651). The compiler emits
 * this only around HTML it assembled from JSX: a JSX-valued prop
 * (`header={<strong>Title</strong>}`), a component's JSX children, and the
 * elements a `.map()` preamble builds. Every text segment inside was escaped
 * node by node during the assembly (`spliceChildValue`, `safe-html.ts`), so
 * the result is as safe as any other compiler-emitted fragment.
 *
 * Not exported from the public `@barefootjs/client` surface, only from
 * `@barefootjs/client/runtime`. Calling it on an arbitrary string is exactly
 * as unsafe as assigning that string to `innerHTML`.
 */
export function bfMarkup(html: string): BfMarkup {
  return new MarkupValue(html)
}

/**
 * `bfMarkup()` for a component's children. HTML that holds no tag and no
 * character reference is its own text, so it stays a plain string, as the
 * server passes it: `props.children === 'Save'` holds for `<Btn>{LABEL}</Btn>`
 * and for a string a wrapper forwards, and children that render nothing are
 * `''`, which `props.children ? … : …` and `props.children || 'x'` see as
 * absent.
 */
export function bfChildren(html: string): BfMarkup | string {
  return /[<&]/.test(html) ? bfMarkup(html) : html
}

/** Whether `value` is markup `bfMarkup()` made. */
export function isBfMarkup(value: unknown): value is BfMarkup {
  return typeof value === 'object' && value !== null && typeof (value as Partial<BfMarkup>)[BF_MARKUP] === 'string'
}

/** The HTML of a value `isBfMarkup` accepted. */
export function markupHtml(value: BfMarkup): string {
  return value[BF_MARKUP]
}

/**
 * HTML-escape a single attribute *value* before it is concatenated into a
 * client-rendered template string. Matches the SSR adapters' attribute
 * escaping (Hono's `escapeToBuffer`: `& " ' < >`) so client-rendered DOM
 * is byte-identical to the server-rendered form and metacharacter-bearing
 * values (UnoCSS `[class*="size-"]`, `has-[>svg]`, …) don't corrupt
 * attribute parsing when the template is inserted via `innerHTML`. `&` is
 * replaced first so the emitted entities aren't themselves re-escaped.
 */
export function escapeAttr(value: unknown): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * The HTML a child-position value renders as: marked markup and a `__slot()`
 * marker (whose content is built through this same function) as they are, an
 * array as its items one after another, and anything else as escaped text.
 * Nullish and boolean values render nothing.
 */
export function childMarkup(value: unknown): string {
  if (isBfMarkup(value)) return markupHtml(value)
  if (isSlotMarker(value)) return String(value)
  if (Array.isArray(value)) return value.map(childMarkup).join('')
  return escapeAttr(childText(value))
}

/** Whether `value` is markup, or an array holding some at any depth. */
function holdsMarkup(value: unknown): boolean {
  return Array.isArray(value) ? value.some(holdsMarkup) : isBfMarkup(value) || isSlotMarker(value)
}

/**
 * One value for an array of children, which a component's template reads as
 * `props.children`: markup when an item is markup, else the plain text.
 */
export function joinChildren(children: readonly unknown[]): BfMarkup | string {
  return holdsMarkup(children) ? bfChildren(childMarkup(children)) : childText(children)
}
