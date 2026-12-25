/**
 * The literal text of a `<style>` / `<script>` element that html/template
 * would not print as written: a `{` that would open a Go action (#3967), or
 * text its tokenizer edits or cannot finish (#4008).
 *
 * Template text guards such a brace with `{{"{"}}` (`escapeGoStaticText`),
 * but html/template escapes that action's output for the element's context:
 * `\7b ` / `ZgotmplZ` in a `<style>`, a quoted JS string (or an escape error)
 * in a `<script>`. The text is printed instead as ONE `bf_raw_text_literal`
 * action at the start of the element body, typed for the context
 * html/template reads there (`template.CSS`, `template.JS` or
 * `template.HTML`), which html/template passes through unchanged. The text
 * is already the `escapeRawText` encoding the reference prints, and a
 * compile-time constant, so no contextual sanitizing of data is skipped.
 *
 * Template text goes through html/template's tokenizer for that context, which
 * drops comments (`/* … *\/`, and `//` in a `<style>` too, so
 * `--u: https://example.test` loses the rest of the sheet), prints a stray `<`
 * of an HTML-read body as `&lt;`, and fails at render time on text that ends
 * inside a comment or a string. Text holding a character that can start any
 * of these is printed through the same action (`TOKENIZED`). So is the
 * literal text of a `<script>` whose `type` is known only at render time
 * (`isRuntimeTypedScript`): html/template reads no type there, and parses the
 * text as JavaScript.
 */

import { resolveDangerousInnerHtml, type IRElement, type IRNode } from '@barefootjs/jsx'
import { escapeHtml, escapeRawText, isRawTextTag, type RawTextTag } from '@barefootjs/shared'

import { escapeGoStaticText, escapeGoString } from './go-emit.ts'

/** How html/template reads the body of a raw-text element, by the type its value is printed as. */
export type GoRawTextContext = 'css' | 'js' | 'html'

/**
 * The MIME types html/template reads as JavaScript in a `<script type>`
 * (`isJSType`, `html/template/js.go`), in every Go release from 1.25 on. Any
 * other non-empty type makes it read the body as HTML text. The empty type
 * is read as HTML text or as JavaScript depending on the patch release (as
 * JavaScript in 1.25.10, 1.26.4 and 1.27), so it is not in either set (see
 * `goMimeType`).
 */
const GO_JS_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/ecmascript',
  'application/javascript',
  'application/json',
  'application/ld+json',
  'application/x-ecmascript',
  'application/x-javascript',
  'module',
  'text/ecmascript',
  'text/javascript',
  'text/javascript1.0',
  'text/javascript1.1',
  'text/javascript1.2',
  'text/javascript1.3',
  'text/javascript1.4',
  'text/javascript1.5',
  'text/jscript',
  'text/livescript',
  'text/x-ecmascript',
  'text/x-javascript',
])

/** The MIME type html/template's `isJSType` compares: parameters dropped, then lower-cased and trimmed. */
function goMimeType(attrText: string): string {
  const semicolon = attrText.indexOf(';')
  return (semicolon === -1 ? attrText : attrText.slice(0, semicolon)).toLowerCase().trim()
}

/** Whether html/template reads this `type` text as JavaScript (never asked of an empty type). */
export function isGoJsMimeType(attrText: string): boolean {
  return GO_JS_MIME_TYPES.has(goMimeType(attrText))
}

/**
 * Whether a `<script>` prints its body as one typed action: a dynamic
 * `dangerouslySetInnerHTML` value (`emitRawValue`), or literal text that
 * needs one (`printsRawTextAsAction`). Its `type` name is then written
 * through an action wherever the value holds one
 * (`ElementAttrHost.valueAttrNameToken`), so html/template reads no type
 * there and the body is JavaScript on every Go release; the typed print is
 * right in that context whatever the type. Other literal text keeps the name
 * as text, so html/template parses it by the type it reads (#4008), unless
 * the Go releases read that type differently (`isUnsettledType`). `parsed`:
 * see `printsRawTextAsAction`.
 */
export function printsScriptBodyAsAction(element: IRElement, parsed: boolean): boolean {
  const html = resolveDangerousInnerHtml(element)
  if (html?.kind === 'dynamic') return true
  const literal = html?.kind === 'static' ? html.html : literalRawText(element, 'script')?.text
  return literal !== undefined && printsRawTextAsAction(element, 'script', literal, parsed)
}

/**
 * The characters at which html/template's tokenizer (`transition.go`) can
 * leave the context a body starts in: the start of a comment, a string, a
 * regular expression, a `url(`, or a tag. Text without one of them is printed
 * as written. The tokenizer also stops at the braces of JavaScript, which
 * only count inside a template literal.
 */
const TOKENIZED: Readonly<Record<GoRawTextContext, RegExp>> = {
  css: /["'(/]/,
  js: /["'`/<#-]/,
  html: /</,
}

/**
 * Whether `encoded`, the literal text of the `tag` element `element`
 * (`literalRawText`, or a literal `__html`), prints as one typed action.
 * `parsed` is false for markup html/template never parses, a string it prints
 * whole (`GoTemplateAdapter.verbatimMarkup`): neither its tokenizer nor a `{`
 * can change the text there, and an action would print as text.
 */
export function printsRawTextAsAction(element: IRElement, tag: RawTextTag, encoded: string, parsed: boolean): boolean {
  if (encoded === '') return false
  if (isRuntimeTypedScript(element)) return true
  return parsed && (needsRawTextLiteralAction(encoded) || TOKENIZED[goLiteralTextContext(tag, element.attrs)].test(encoded))
}

/**
 * The context html/template reads at the start of a body of literal text.
 * Unlike a dynamic value's (`goRawTextContext`), it is always settled: a
 * literal `type` that Go releases read differently is written with its name
 * in an action (`isUnsettledType`), so html/template reads no type.
 */
export function goLiteralTextContext(tag: RawTextTag, attrs: IRElement['attrs']): GoRawTextContext {
  return goRawTextContext(tag, attrs.filter(attr => !isTypeAttr(attr) || scriptTypeContext(attr) !== null)) ?? 'js'
}

/** Whether Go releases may read the literal `value` of an attribute `name` differently as a script `type`. */
export function isUnsettledType(name: string, value: string): boolean {
  return name.toLowerCase() === 'type' && typeTextContext(value) === null
}

/**
 * Whether `element` is a `<script>` whose `type` only the render knows: a
 * dynamic `type`, a literal one a spread may replace, or a spread that may
 * hold one. html/template reads no type
 * there, so it parses the body as JavaScript whatever the type turns out to
 * be, and drops the comments of literal text, or fails at render time on text
 * that ends inside a comment or a string (`https://example.test`).
 */
export function isRuntimeTypedScript(element: IRElement): boolean {
  return element.tag === 'script'
    && goRawTextContext('script', element.attrs) === 'js'
    && element.attrs.some(attr => attr.value.kind === 'spread' || (isTypeAttr(attr) && scriptTypeContext(attr) === 'unread'))
}

function isTypeAttr(attr: IRElement['attrs'][number]): boolean {
  return attr.name.toLowerCase() === 'type'
}

/**
 * The context html/template reads at the start of the body of an element
 * that prints it as one typed action (`printsScriptBodyAsAction` for a
 * `<script>`), or `null` when this adapter does not settle it at compile
 * time. A `<style>` is CSS. A `<script>` is JavaScript unless html/template
 * reads a `type` attribute that is not a JavaScript type (`isJSType`). It
 * reads one only where the template writes the attribute name as text: a
 * static literal value without a `{` (`emitLiteralAttr`), or a bare `type`
 * (`type="true"`).
 * For such an element every other value is written with its name in an
 * action (`goAttrNameToken`, or the whole attribute through `bf_attr`), and an
 * attribute spread is one action, so html/template reads no type there. It reads the name
 * case-insensitively, leaves script context at the first `type` that is not
 * a JavaScript type, and reads no later one, so a body is JavaScript only
 * when every `type` it reads is.
 */
export function goRawTextContext(tag: RawTextTag, attrs: IRElement['attrs']): GoRawTextContext | null {
  if (tag === 'style') return 'css'
  let context: GoRawTextContext = 'js'
  for (const attr of attrs) {
    if (attr.value.kind === 'spread' || !isTypeAttr(attr)) continue
    const read = scriptTypeContext(attr)
    if (read === null) return null
    if (read === 'html') context = 'html'
  }
  return context
}

/**
 * How html/template reads a `<script>` body after this `type` attribute
 * (see `goRawTextContext`); `'unread'` when the template writes no type
 * name it can read.
 */
function scriptTypeContext(attr: IRElement['attrs'][number]): GoRawTextContext | 'unread' | null {
  // A `/* @client */` value is left out of the template.
  if (attr.clientOnly) return null
  // A value a spread may replace prints under a condition, its name written
  // through an action (`ElementAttrHost.attrNameToken`).
  if (attr.spreadOverridable) return 'unread'
  const value = attr.value
  if (value.kind === 'literal') return typeTextContext(value.value)
  // A bare `type` is written `type="true"` (`emitBareAttr`).
  if (value.kind === 'boolean-attr') return typeTextContext('true')
  return 'unread'
}

function isAscii(text: string): boolean {
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) > 0x7e) return false
  return true
}

/** The context after a literal `type` whose value is `text`. */
function typeTextContext(text: string): GoRawTextContext | 'unread' | null {
  const written = escapeHtml(text)
  // A `{` the Go lexer would read makes `emitLiteralAttr` write the whole
  // attribute through `bf_attr`, which html/template does not read.
  if (needsRawTextLiteralAction(written)) return 'unread'
  // html/template trims with Go's `strings.TrimSpace` and lower-cases with
  // `strings.ToLower`, which differ from JS `trim` / `toLowerCase` outside
  // ASCII (a BOM, U+0085, a dotted capital I), so only ASCII text is read
  // here. Over ASCII both trim the same six spaces and lower-case the same.
  if (!isAscii(written)) return null
  // An empty type is read differently by the Go release the template runs on.
  if (goMimeType(written) === '') return null
  return isGoJsMimeType(written) ? 'js' : 'html'
}

/**
 * The whole literal text of a `<style>` / `<script>` as the reference prints
 * it, or `null` when it is not text alone (the children render one by one):
 * in HTML content the `escapeRawText` encoding of its `rawTextContent` (an
 * expression part was refused, and prints nothing); in foreign content
 * (`foreignRawTextTag`), where the children are ordinary text, their
 * HTML-escaped values, joined.
 */
export function literalRawText(element: IRElement, tag: RawTextTag): { tag: RawTextTag; text: string } | null {
  if (element.rawTextContent) {
    const text = element.rawTextContent.map(part => (part.type === 'text' ? part.value : '')).join('')
    return { tag, text: escapeRawText(tag, text) }
  }
  if (!element.foreignRawTextTag) return null
  const values: string[] = []
  return collectTextValues(element.children, values) ? { tag, text: values.map(escapeHtml).join('') } : null
}

/** The values of `children`, fragments flattened, or `false` when one is not text. */
function collectTextValues(children: readonly IRNode[], values: string[]): boolean {
  for (const child of children) {
    if (child.type === 'text') values.push(child.value)
    else if (child.type !== 'fragment' || !collectTextValues(child.children, values)) return false
  }
  return true
}

/** Whether the encoded text has a `{` that template text would have to guard from the Go lexer. */
function needsRawTextLiteralAction(encoded: string): boolean {
  return escapeGoStaticText(encoded) !== encoded
}

/** The encoded text as one typed action (see the module docstring). */
export function emitRawTextLiteral(context: GoRawTextContext, encoded: string): string {
  return `{{bf_raw_text_literal "${context}" "${escapeGoString(encoded)}"}}`
}

/**
 * A dynamic `dangerouslySetInnerHTML` value (`arg`, one Go template argument)
 * printed as the body of `element` (#4008). In a `<style>` / `<script>`
 * html/template reads the body as CSS or JS, where the `template.HTML` of
 * `bf_raw_html` is escaped (`ZgotmplZ`, a quoted JS string), so the value is
 * typed for the context instead, as literal text is. `null` when the context
 * is not settled at compile time (`goRawTextContext`), which no typed print
 * is right for on every Go release.
 */
export function emitRawValue(element: IRElement, arg: string): string | null {
  const tag = element.tag
  if (!isRawTextTag(tag)) return `{{bf_raw_html ${arg}}}`
  const context = goRawTextContext(tag, element.attrs)
  if (context === null) return null
  return context === 'html' ? `{{bf_raw_html ${arg}}}` : `{{bf_raw_text "${context}" ${arg}}}`
}
