/**
 * Style attribute helpers for client-side DOM updates.
 */

import { styleValueText } from '@barefootjs/shared'

// A character Hono's `isValidStylePropertyName` rejects.
const UNSAFE_NAME = /[\s"'():;\\/[\]{}\x00-\x1f\x7f-\x9f]/

/**
 * The index ending the CSS string or comment that opens at `start` (the closing
 * quote, or the closing `/`), or -1 when it does not end.
 */
function endOfStringOrComment(v: string, start: number): number {
  if (v[start] === '/') {
    const end = v.indexOf('*/', start + 2)
    return end < 0 ? end : end + 1
  }
  for (let i = start + 1; i < v.length; i++) {
    if (v[i] === '\\') i++
    else if (v[i] === v[start]) return i
    else if ('\n\f\r'.includes(v[i])) break
  }
  return -1
}

/** Hono's `hasUnsafeStyleValue`: whether `v` would not stay inside its declaration. */
function hasUnsafeStyleValue(v: string): boolean {
  const open: string[] = []
  for (let i = 0; i < v.length; i++) {
    const c = v[i]
    if (c === '\\') {
      if (++i === v.length) return true
    } else if (c === '"' || c === "'" || (c === '/' && v[i + 1] === '*')) {
      i = endOfStringOrComment(v, i)
      if (i < 0) return true
    } else if (c === '(') open.push(')')
    else if (c === '[') open.push(']')
    else if (c === ')' || c === ']') {
      if (open.pop() !== c) return true
    } else if (c === '{' || c === '}' || (c === ';' && !open.length)) return true
  }
  return open.length > 0
}

/**
 * Convert a style value (string or object) to a CSS string, or null to remove the attribute.
 *
 * - null/undefined → null (remove the attribute)
 * - string → the string as-is
 * - object → camelCase keys converted to kebab-case, joined with semicolons;
 *   a number gets `px` unless the property takes a plain number
 *   (`styleValueText`); a declaration Hono would leave out is left out
 *
 * @example
 * styleToCss({ backgroundColor: 'red', fontSize: '16px' }) // "background-color:red;font-size:16px"
 * styleToCss('color:red')   // "color:red"
 * styleToCss(null)          // null
 */
export function styleToCss(value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== 'object') return String(value)
  const parts: string[] = []
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v == null) continue
    const prop = k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)
    const text = styleValueText(prop, v)
    if (prop && !UNSAFE_NAME.test(prop) && !hasUnsafeStyleValue(text)) parts.push(`${prop}:${text}`)
  }
  return parts.join(';') || null
}
