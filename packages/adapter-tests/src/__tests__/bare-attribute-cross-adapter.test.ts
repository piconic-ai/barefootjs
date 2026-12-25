/**
 * An attribute written without a value (`<script type>`) is `true` in JSX,
 * and the reference decides by the name whether that prints as an empty
 * value or as `true`. The go-template adapter decides it at compile time from
 * its own list of names, compared here with what the installed Hono renders,
 * since the normalized fixture HTML hides the empty value of some names.
 */
import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '@barefootjs/go-template/adapter'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { renderHonoComponent } from '@barefootjs/hono/test-render'

const NAMES = [
  // Hono's `booleanAttributes`.
  'allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls', 'default', 'defer', 'disabled',
  'download', 'formnovalidate', 'hidden', 'inert', 'ismap', 'itemscope', 'loop', 'multiple', 'muted', 'nomodule',
  'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed', 'selected', 'shadowrootclonable',
  'shadowrootdelegatesfocus', 'shadowrootserializable',
  // Names with a value.
  'type', 'title', 'data-x', 'aria-hidden', 'draggable', 'contenteditable', 'spellcheck', 'translate', 'popover', 'credentialless',
]
const source = `export function T() { return <div>${NAMES.map(name => `<my-el ${name} />`).join('')}</div> }`

/** The attribute of each `<my-el>`; an empty value and no value are the same to an HTML parser. */
const attributes = (html: string): string[] =>
  [...html.matchAll(/<my-el ([^>]*?)>/g)].map(match => match[1].trim().replace(/=""$/, ''))

describe('an attribute written without a value', () => {
  test('go-template gives it the value Hono does', async () => {
    const { files } = compileJSX(source, 'test.tsx', { adapter: new GoTemplateAdapter(), outputIR: false })
    const template = files.find(file => file.type === 'markedTemplate')?.content ?? ''
    const reference = attributes(await renderHonoComponent({ source, adapter: new HonoAdapter() }))
    expect(reference).toHaveLength(NAMES.length)
    expect(attributes(template)).toEqual(reference)
  })
})
