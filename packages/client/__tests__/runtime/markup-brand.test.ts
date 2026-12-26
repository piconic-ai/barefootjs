/**
 * The mark on compiler-built markup (`bfMarkup()`), and the functions that
 * read it: `escapeTextOrMarkup` / `markupOrEmpty` (initial render) and
 * `escapeTextOrNode` (reactive write), #2651, #2775.
 *
 * A JSX-valued prop (`header={<strong>Title</strong>}`) and a component's
 * JSX children are compiler-built HTML that must reach the receiving
 * template as they are. Any value without the mark is text. The mark is
 * compiler-emitted code only (exported from `@barefootjs/client/runtime`,
 * not the public `@barefootjs/client` entry): see `bfMarkup`'s docstring for
 * why calling it from userland is unsafe.
 */
import { describe, test, expect, beforeAll } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { escapeText, escapeTextOrMarkup, escapeTextOrNode, markupOrEmpty } from '../../src/runtime/component'
import { bfChildren, bfMarkup, isBfMarkup, joinChildren } from '../../src/runtime/markup'

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register()
  }
})

describe('bfMarkup / isBfMarkup', () => {
  test('marks a string, which still reads as its HTML', () => {
    const m = bfMarkup('<strong>Title</strong>')
    expect(isBfMarkup(m)).toBe(true)
    expect(String(m)).toBe('<strong>Title</strong>')
  })

  test('rejects plain strings, nullish, and shapeless objects', () => {
    expect(isBfMarkup('<strong>Title</strong>')).toBe(false)
    expect(isBfMarkup(null)).toBe(false)
    expect(isBfMarkup(undefined)).toBe(false)
    expect(isBfMarkup({})).toBe(false)
  })

  test('rejects data, whatever its keys', () => {
    expect(isBfMarkup({ __bfMarkup: '<b>x</b>' })).toBe(false)
    expect(isBfMarkup({ 'barefootjs.markup': '<b>x</b>' })).toBe(false)
    expect(isBfMarkup(JSON.parse(JSON.stringify(bfMarkup('<b>x</b>'))))).toBe(false)
    expect(isBfMarkup(structuredClone(bfMarkup('<b>x</b>')))).toBe(false)
    expect(isBfMarkup(document.createElement('div'))).toBe(false)
  })
})

describe('escapeTextOrMarkup (static/initial-render escape)', () => {
  // Quadrant 1: plain string → escaped, same as escapeText.
  test('escapes a plain string exactly like escapeText', () => {
    const s = 'Tom & Jerry <b>"x"</b>'
    expect(escapeTextOrMarkup(s)).toBe(escapeText(s))
  })

  // Quadrant 2: marked → raw, unescaped.
  test('unwraps a marked value raw, without escaping', () => {
    const html = '<strong bf-s="__BF_PARENT_SCOPE__">Title</strong>'
    expect(escapeTextOrMarkup(bfMarkup(html))).toBe(html)
  })

  // Quadrant 3: nullish → ''.
  test('renders nullish as empty text, matching escapeText', () => {
    expect(escapeTextOrMarkup(null)).toBe('')
    expect(escapeTextOrMarkup(undefined)).toBe('')
  })

  // Quadrant 4 (superset guarantee): identical to escapeText for every
  // non-branded value, so switching a call site never changes output
  // unless the value is actually branded.
  test('is byte-identical to escapeText for every non-branded value', () => {
    const samples: unknown[] = ['plain', 0, false, '<script>', null, undefined]
    for (const v of samples) expect(escapeTextOrMarkup(v)).toBe(escapeText(v))
  })
})

describe('escapeTextOrNode (reactive-write escape)', () => {
  // Quadrant 1: plain string → escaped.
  test('escapes a plain string', () => {
    expect(escapeTextOrNode('Tom & Jerry')).toBe('Tom &amp; Jerry')
  })

  // Quadrant 2: marked → raw string, not re-escaped, not
  // stringified to "[object Object]".
  test('unwraps a marked value raw', () => {
    const html = '<em>reactive header</em>'
    expect(escapeTextOrNode(bfMarkup(html))).toBe(html)
  })

  // Quadrant 3: live Node → identity passthrough, checked after the
  // bfMarkup branch (the two shapes are mutually exclusive).
  test('passes a live Node through by identity', () => {
    const node = document.createElement('span')
    expect(escapeTextOrNode(node)).toBe(node)
  })

  // Quadrant 4: nullish → ''.
  test('renders nullish as empty text', () => {
    expect(escapeTextOrNode(null)).toBe('')
    expect(escapeTextOrNode(undefined)).toBe('')
  })
})

describe('an array child', () => {
  const items = ['a < b', bfMarkup('<i>i</i>'), 1, null, false, ['<b>']]

  test('renders its items one after another, markup as markup and strings as text', () => {
    const html = 'a &lt; b<i>i</i>1&lt;b&gt;'
    expect(escapeTextOrMarkup(items)).toBe(html)
    expect(escapeTextOrNode(items)).toBe(html)
    expect(markupOrEmpty(items)).toBe(html)
  })

  test('joins to markup only when it holds some', () => {
    expect(isBfMarkup(joinChildren(items))).toBe(true)
    expect(joinChildren(['<b>', 1, null])).toBe('<b>1')
  })
})

describe('children', () => {
  test('a string is text, marked markup is markup, absent children are empty', () => {
    expect(markupOrEmpty('<b>x</b>')).toBe('&lt;b&gt;x&lt;/b&gt;')
    expect(markupOrEmpty(bfChildren('<b>x</b>'))).toBe('<b>x</b>')
    expect(markupOrEmpty(undefined)).toBe('')
  })

  test('children that hold only text stay a string, and empty children stay falsy', () => {
    expect(bfChildren('')).toBe('')
    expect(bfChildren('Save')).toBe('Save')
    expect(isBfMarkup(bfChildren('a &lt; b'))).toBe(true)
    expect(markupOrEmpty(bfChildren('a &lt; b'))).toBe('a &lt; b')
  })
})
