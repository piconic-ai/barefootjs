/**
 * `bareAttrMarkup` is what every template adapter and the CSR template write for
 * an attribute without a value. It must agree with Hono's JSX runtime, the
 * reference, for names on both sides of its boolean attribute set.
 */
import { describe, expect, test } from 'bun:test'
import { bareAttrMarkup } from '@barefootjs/jsx'
import { jsx } from 'hono/jsx'

const NAMES = [
  'disabled', 'checked', 'hidden', 'inert', 'download', 'async', 'allowfullscreen', 'itemscope',
  'draggable', 'contenteditable', 'spellcheck', 'popover', 'title', 'type', 'data-active', 'aria-hidden',
]

describe('bareAttrMarkup', () => {
  test.each(NAMES)('%s matches the Hono JSX runtime', name => {
    const markup = bareAttrMarkup(name)
    const expected = markup === name ? `${name}=""` : markup
    expect(String(jsx('div', { [name]: true }))).toBe(`<div ${expected}></div>`)
  })
})
