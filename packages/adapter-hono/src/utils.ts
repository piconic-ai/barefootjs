import { escapeRawText, type RawTextTag } from '@barefootjs/shared'
import { raw } from 'hono/html'
import { isValidElement } from 'hono/jsx'

/**
 * Output HTML comment marker for conditional reconciliation.
 * Same signature as Go template bfComment function.
 */
export function bfComment(key: string) {
  return raw(`<!--bf-${key}-->`)
}

/**
 * Neutralize a value for splicing into `bfComment`'s HTML comment content
 * (#2795 follow-up). `comment`/`bfComment` itself is `<!--bf-${text}-->`
 * with no escaping — fine for every OTHER caller (`cond-start:s0`,
 * `loop:l0`, ...), whose text is entirely compiler-generated marker IDs,
 * but the whole-item-conditional loop's `loop-i:<key>` anchor
 * (`hono-adapter.ts`'s `bodyIsItemConditional` branch) carries a
 * user-controlled key. Standard HTML escaping doesn't help inside a
 * comment — only the literal sequence `-->` terminates it early, and
 * `&`/`<`/`>`/`"`/`'` are not special there. The key's exact text doesn't
 * need to round-trip (the client's `mapArrayAnchored` matches items
 * positionally and by its own JS-computed key, never by re-parsing the
 * anchor `Comment.nodeValue`), so replacing every `-` with the
 * visually-similar U+2010 is sufficient and needs no decoding.
 */
export function escapeCommentKey(value: unknown): string {
  if (value == null) return ''
  return String(value).replace(/-/g, '‐')
}

/**
 * Output opening comment marker for reactive text expressions.
 * Renders <!--bf:slotId-->
 */
export function bfText(slotId: string) {
  return raw(`<!--bf:${slotId}-->`)
}

/**
 * Output closing comment marker for reactive text expressions.
 * Renders <!--/-->
 */
export function bfTextEnd() {
  return raw('<!--/-->')
}

/** The text a value renders as a JSX child: nothing for nullish / boolean, an array's items one after another. */
function childText(value: unknown): string {
  if (value == null || typeof value === 'boolean') return ''
  if (Array.isArray(value)) return value.map(childText).join('')
  return String(value)
}

/**
 * The text of a `<style>` / `<script>` element (#3934). The HTML parser
 * decodes no character reference in these elements, so Hono's own text
 * escape would put `&quot;` / `&lt;` into the CSS / JS. The value is written
 * as it is, with each `<` that could begin markup and each `&` that could
 * begin a character reference rewritten to its CSS / JS escape
 * (`escapeRawText`), and handed to Hono as already-safe markup.
 *
 * `value` is the element's WHOLE text: the compiler passes the list of its
 * pieces (static text and each expression's value), which is joined first
 * and encoded once, because an end tag can be spelled across pieces
 * (`['<', '/style>']`).
 */
export function bfRawText(tag: RawTextTag, value: unknown) {
  return raw(escapeRawText(tag, childText(value)))
}

/**
 * Serialize a component's hydration props into the `bf-p` JSON payload,
 * throwing a clear, actionable error instead of `JSON.stringify`'s opaque
 * `TypeError` (for a `BigInt`) or silently succeeding with data loss (for a
 * `Map`/`Set`/etc.) — the runtime backstop for #2643's compile-time check
 * (`checkRichTypePropSerialization`, BF049), which can only catch a prop
 * whose type is PROVABLE from `propsType`. An imported/aliased type
 * (`type Timestamp = Map<…>`), or a prop typed too loosely to resolve
 * statically, reaches this function uncaught by BF049, so it needs its own
 * check here to avoid regressing to the pre-#2643 failure modes.
 *
 * Deliberately checks only TOP-LEVEL prop values, not nested shapes —
 * `JSON.stringify`'s existing deep-degradation behavior for a nested rich
 * value (e.g. a `RegExp` inside a plain object) is unchanged, matching a
 * real, shipped, TOLERATED pattern in this repo (`site/ui`'s InputOTP demo
 * passes a live `RegExp` `pattern` prop that degrades to `{}` today; the
 * component's own design accounts for that). Widening this to a deep walk
 * would turn that accepted degradation into a new SSR 500.
 *
 * The throw set is narrower than BF049's flag set, but NOT because
 * `RegExp` / `Error` / `URLSearchParams` preserve more data than a `Map` or
 * `Set` — `JSON.stringify` degrades `RegExp` and `Error` to `{}` exactly
 * like a `Map`/`Set` (only `URLSearchParams` happens to round-trip its
 * key/value pairs as a plain object). They're excluded from the runtime
 * throw purely to avoid a breaking behavior change: `site/ui`'s InputOTP
 * demo already ships a live `RegExp` `pattern` prop that degrades to `{}`
 * today, and the component's own design tolerates that. They stay
 * diagnosable at compile time (BF049) only, not a runtime hard-stop.
 *
 * `liveOnlyProps` (Move C) is a separate check sharing this function, not
 * another entry in the offender ladder above. A function VALUE only matters
 * when the component's own client code calls that prop live — the map
 * (`clientAnalysis.liveOnlyProps`, built by `computeLiveOnlyProps` in
 * `packages/jsx/src/ir-to-client-js/index.ts`) is keyed by caller-facing
 * prop name and valued by the declared type's text, so the error can name
 * the real shape. A function-typed prop the component never reads is absent
 * from the map and keeps `JSON.stringify`'s silent drop; throwing for it
 * would be a false refusal.
 *
 * Generated code calls this only for a mount that actually reads bf-p, so
 * the throw can't fire for a component that is always someone's compiled
 * child — the case BF049's declaration-time check cannot tell apart.
 *
 * A JSX value (`children`, or any prop holding an element) is never
 * serialized, at any depth. A JSX node is an un-rendered tree that still
 * holds the props of every component inside it, so `JSON.stringify` on it
 * would copy a server component's props (`<Card><Profile user={user} /></Card>`)
 * into the payload of the client component that only receives the rendered
 * result. It is dropped the way `JSON.stringify` drops a function: omitted
 * as an object member, `null` as an array element. The generated code
 * already leaves out a prop whose whole value is one element; this covers
 * the element inside an array (several children) or an object. Strings
 * between the elements stay: they are the text the HTML already shows.
 * A plain record that merely has `tag` and `props` keys is data and stays
 * (see `isJsxNode`).
 */
export function serializeHydrationProps(
  props: Record<string, unknown>,
  componentName: string,
  liveOnlyProps: Record<string, string> = {},
): string | undefined {
  const keys = Object.keys(props)
  if (keys.length === 0) return undefined
  for (const key of keys) {
    const value = props[key]
    if (typeof value === 'function') {
      const declaredType = liveOnlyProps[key]
      if (declaredType === undefined) continue
      throw new TypeError(
        `[barefootjs] Cannot serialize prop '${key}' of <${componentName}> for hydration: it is declared ` +
          `\`${declaredType}\` and read by the component's client code, but a function cannot cross the bf-p ` +
          `JSON boundary (the client would hydrate against \`undefined\` and throw). A function-typed prop can ` +
          `only reach <${componentName}> live — render <${componentName}> from a "use client" parent component ` +
          `(initChild) or mount it client-side (createComponent); from a route handler pass the data and let the ` +
          `component own the accessor.`,
      )
    }
    const offender =
      typeof value === 'bigint'
        ? 'BigInt'
        : typeof value === 'symbol'
          ? 'Symbol'
          : value instanceof Map
            ? 'Map'
            : value instanceof Set
              ? 'Set'
              : value instanceof WeakMap
                ? 'WeakMap'
                : value instanceof WeakSet
                  ? 'WeakSet'
                  : value instanceof Promise
                    ? 'Promise'
                    : null
    if (offender !== null) {
      const consequence =
        offender === 'BigInt'
          ? ''
          : offender === 'Symbol'
            ? ' (the prop would be silently omitted from the payload entirely)'
            : offender === 'Promise'
              ? " (its eventual value would be silently unreachable — JSON.stringify can't wait for a promise to settle)"
              : ' (its entries would be silently dropped, serializing to {})'
      throw new TypeError(
        `[barefootjs] Cannot serialize prop '${key}' of <${componentName}> for hydration: a ${offender} does not ` +
          `survive the bf-p JSON boundary${consequence}. Pre-compute a JSON-safe value (string/number/array/plain ` +
          `object) server-side and pass that instead. See BF049 (https://github.com/piconic-ai/barefootjs/issues/2643).`,
      )
    }
  }
  return JSON.stringify(props, (_key, value) => (isJsxNode(value) ? undefined : value))
}

/**
 * True for a node `hono/jsx` built. Hono's own `isValidElement` accepts any
 * object with `tag` and `props` keys, which a plain data record can have
 * (`{ tag: 'div', props: { x: 42 } }`), so the node's render method is
 * required as well: data that crossed a JSON or database boundary holds no
 * function. The method is checked rather than the class because `JSXNode`
 * is not exported, and so that a second copy of `hono` in the app's
 * dependency tree does not turn a JSX tree into serialized data.
 */
function isJsxNode(value: unknown): boolean {
  return (
    isValidElement(value) &&
    typeof (value as { toStringToBuffer?: unknown }).toStringToBuffer === 'function'
  )
}

/**
 * A props JSON as it is written inside a `<!--bf-scope:…|<json>-->` comment.
 * Nothing is decoded inside an HTML comment, and `-->` (or `--!>`) ends it,
 * so a string value holding one would cut the payload short and let the
 * rest of the value into the document as markup. `<` and `>` are written as
 * JSON `\uXXXX` escapes, which only ever occur inside JSON strings and which
 * `JSON.parse` reads back as the same characters.
 */
export function escapeCommentJson(json: string): string {
  return json.replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
}

