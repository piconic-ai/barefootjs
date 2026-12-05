/**
 * Exposure conformance (#4100): what a rendered page hands the browser.
 *
 * The contract is "the only data that reaches the browser is the value of
 * each prop passed to a `"use client"` component". A component without the
 * directive is rendered on the server and never runs in the browser, so its
 * props are not serialized; a `"use client"` component it renders is its own
 * hydration root and carries its own props, evaluated on the server.
 *
 * `normalizeHTML` erases `bf-r` and `bf-p` before the cross-adapter HTML
 * comparison, so neither half of that is visible to `expectedHtml`. A
 * fixture that declares `exposure` is checked on the RAW HTML instead:
 *
 *   - `roots`: every hydration root and every serialized payload in the
 *     document, in order. A root is an element carrying `bf-r`; its payload
 *     is its decoded `bf-p`. A fragment-rooted component has no element of
 *     its own, so its root is the `<!--bf-scope:id|json-->` comment: one
 *     with a payload and no host segment (`|h=…|m=…`, a child its parent
 *     initializes). The comment is read as a browser reads it: it ends at
 *     the first `-->` and nothing in it is entity-decoded, so a payload
 *     that a value could cut short shows up here as unparsable text. An
 *     element that carries `bf-p` without `bf-r`, and a child comment's
 *     payload, are listed too (with `root: false`), so a payload cannot
 *     hide outside a root. A scope comment without a payload is not listed:
 *     a server component's fragment root writes one with its scope id
 *     alone, as its element root writes `bf-s`.
 *   - `absent`: strings that must not occur anywhere in the HTML, raw or
 *     entity-decoded: the values of the props that were never passed to a
 *     client component.
 */

import {
  decodeHtmlEntities,
  findTagEnd,
  jsonDeepEqual,
  normalizeBfSValue,
} from './hydration-props-conformance'

/** One hydration root or serialized payload in a rendered document. */
export interface ExposedScope {
  /** The scope id with its per-render suffix collapsed (`Avatar_*`), as `normalizeHTML` writes it. */
  scope: string
  /** The decoded payload. Omitted when the scope serializes none. */
  props?: unknown
  /** `false` for a payload outside a hydration root. Omitted for a root. */
  root?: false
}

export interface ExposureExpectation {
  roots: ReadonlyArray<ExposedScope>
  absent: ReadonlyArray<string>
}

const SCOPE_COMMENT_PREFIX = 'bf-scope:'
const ATTR_NAME_END = /[\s=/>]/

/**
 * The attributes of one opening tag (`<tag a="1" b>`), name → raw value
 * (`''` for a bare attribute). Scanned token by token, so an attribute name
 * that only appears inside another attribute's quoted value is not one.
 */
function tagAttributes(tagText: string): Map<string, string> {
  const attrs = new Map<string, string>()
  const skipSpace = (from: number): number => {
    let at = from
    while (at < tagText.length && /\s/.test(tagText[at])) at++
    return at
  }
  const endOfName = (from: number): number => {
    let at = from
    while (at < tagText.length && !ATTR_NAME_END.test(tagText[at])) at++
    return at
  }
  // Skip `<tag`.
  let i = endOfName(1)
  while (i < tagText.length) {
    i = skipSpace(i)
    if (i >= tagText.length || tagText[i] === '>' || tagText[i] === '/') {
      i++
      continue
    }
    const nameEnd = endOfName(i)
    const name = tagText.slice(i, nameEnd)
    i = skipSpace(nameEnd)
    if (tagText[i] !== '=') {
      if (name) attrs.set(name, '')
      else i++
      continue
    }
    i = skipSpace(i + 1)
    const quote = tagText[i]
    if (quote === '"' || quote === "'") {
      const close = tagText.indexOf(quote, i + 1)
      const end = close === -1 ? tagText.length : close
      attrs.set(name, tagText.slice(i + 1, end))
      i = end + 1
    } else {
      const end = endOfUnquoted(tagText, i)
      attrs.set(name, tagText.slice(i, end))
      i = end
    }
  }
  return attrs
}

function endOfUnquoted(tagText: string, from: number): number {
  let at = from
  while (at < tagText.length && !/[\s>]/.test(tagText[at])) at++
  return at
}

function parsePayload(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // An unparsable payload is still something the page ships: report its text.
    return text
  }
}

function scopeOfTag(tagText: string): ExposedScope | null {
  const attrs = tagAttributes(tagText)
  const isRoot = attrs.has('bf-r')
  const payload = attrs.get('bf-p')
  if (!isRoot && payload === undefined) return null
  const scope: ExposedScope = { scope: normalizeBfSValue(attrs.get('bf-s') ?? '') }
  if (payload !== undefined) scope.props = parsePayload(decodeHtmlEntities(payload))
  if (!isRoot) scope.root = false
  return scope
}

/**
 * `<id>[|h=<host>][|m=<slot>][|<json>]`: the host segments come right after
 * the id, so they are read by position and a `|h=` inside the JSON is data.
 */
function scopeOfComment(commentText: string): ExposedScope | null {
  if (!commentText.startsWith(SCOPE_COMMENT_PREFIX)) return null
  const segments = commentText.slice(SCOPE_COMMENT_PREFIX.length).split('|')
  let at = 1
  let isChild = false
  while (at < segments.length && (segments[at].startsWith('h=') || segments[at].startsWith('m='))) {
    isChild = true
    at++
  }
  if (at >= segments.length) return null
  const scope: ExposedScope = { scope: normalizeBfSValue(segments[0]), props: parsePayload(segments.slice(at).join('|')) }
  if (isChild) scope.root = false
  return scope
}

/** Every hydration root and serialized payload in `html`, in document order. */
export function extractExposedScopes(html: string): ExposedScope[] {
  const scopes: ExposedScope[] = []
  const nextRe = /<!--|<[a-zA-Z]/g
  let i = 0
  while (i < html.length) {
    nextRe.lastIndex = i
    const m = nextRe.exec(html)
    if (!m) break
    if (m[0] === '<!--') {
      const end = html.indexOf('-->', m.index + 4)
      if (end === -1) break
      const scope = scopeOfComment(html.slice(m.index + 4, end))
      if (scope) scopes.push(scope)
      i = end + 3
      continue
    }
    const tagEnd = findTagEnd(html, m.index)
    if (tagEnd === -1) break
    const scope = scopeOfTag(html.slice(m.index, tagEnd))
    if (scope) scopes.push(scope)
    i = tagEnd
  }
  return scopes
}

/**
 * The ways `html` breaks `expected`, one message each; empty when it holds.
 */
export function exposureViolations(html: string, expected: ExposureExpectation): string[] {
  const violations: string[] = []
  const actual = extractExposedScopes(html)
  if (!jsonDeepEqual(actual, expected.roots)) {
    violations.push(
      `hydration roots and payloads differ.\n  expected: ${JSON.stringify(expected.roots)}\n  actual:   ${JSON.stringify(actual)}`,
    )
  }
  const decoded = decodeHtmlEntities(html)
  for (const value of expected.absent) {
    if (html.includes(value) || decoded.includes(value)) {
      violations.push(`the HTML contains ${JSON.stringify(value)}, a value that was never passed to a client component`)
    }
  }
  return violations
}
