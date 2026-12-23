// Which component-const reads `refuseUnreadableConstReads` (`@barefootjs/jsx`)
// refuses on every template adapter, and which keep compiling. The second list
// is the check's contract as much as the first: each of those renders the same
// as the reference on at least one adapter, or has no `/* @client */` to defer
// it with.

import { describe, expect, test } from 'bun:test'
import { compileJSX } from '@barefootjs/jsx'
import { harnessProgramFor } from '../../../adapter-tests/src/harness-program'
import { loadAllCompatAdapters } from '../adapter-registry'

const adapters = (await loadAllCompatAdapters()).filter(a => a.id !== 'hono')

const PRELUDE = `
  const joined = props.items.map(s => s).join()
  const kept = props.items.map(s => s)
  const has = props.items.some(s => s === 'a')
  const api = { label: 'L', count() { return props.items.length }, join() { return props.items.length }, get size() { return props.items.length }, reset() {} }`

const component = (body: string, directive = `'use client'`) => `${directive}
export function C(props: { items: string[]; show?: boolean }) {${PRELUDE}
  ${body}
}
`

/** BF101 messages the check raises for `source` on `adapter`. */
function refusals(source: string, adapter: (typeof adapters)[number]): string[] {
  const result = compileJSX(source, 'component.tsx', {
    adapter: adapter.factory(),
    program: harnessProgramFor(source, 'component.tsx'),
  })
  return result.errors
    .filter(e => e.severity === 'error' && e.message.includes('which no template evaluates'))
    .map(e => e.message)
}

const REFUSED: Record<string, string> = {
  text: 'return <p>{joined}</p>',
  'text of a length': 'return <p>{kept.length}</p>',
  'text in a concatenation': "return <p>{'n: ' + has}</p>",
  attribute: 'return <p title={joined}>t</p>',
  'template attribute': 'return <p className={`a ${joined}`}>t</p>',
  'boolean attribute': 'return <button disabled={has}>b</button>',
  condition: 'return <div>{has && <b>y</b>}</div>',
  'loop source': 'return <ul>{kept.slice(0, 1).map(s => <li key={s}>{s}</li>)}</ul>',
  'loop filter': 'return <ul>{props.items.filter(s => kept.includes(s)).map(s => <li key={s}>{s}</li>)}</ul>',
  'method call': 'return <p>{api.count()}</p>',
  'a method named like an array method': 'return <p>{api.join()}</p>',
  getter: 'return <p>{api.size}</p>',
  "a child's children": 'return <Card><p>{joined}</p></Card>',
}

const COMPILES: Record<string, string> = {
  'text that prints nothing for any value': 'return <p>{has}</p>',
  'a comparison as text': 'return <p>{kept.length > 1}</p>',
  '@client': 'return <p title={/* @client */ joined}>{/* @client */ api.count()}</p>',
  'a child prop': 'return <Card label={joined} />',
  'an element spread': 'return <p {...{ title: joined }}>t</p>',
  'an early return condition': 'if (has) return <p>a</p>\n  return <p>b</p>',
  'a raw-text host child': 'return <textarea>{joined}</textarea>',
  'an event handler': 'return <button onClick={() => console.log(joined)}>b</button>',
  'a data member beside a method': 'return <p>{api.label}</p>',
  'a void method': 'return <p>{api.reset()}</p>',
  'a filter count': "const n = props.items.filter(s => s === 'a').length\n  return <p>{n}</p>",
  'a static list': "const R = ['q']\n  const x = R.map(s => s).join()\n  return <p>{x}</p>",
  'a callback param of the same name': 'return <p>{props.items.map(joined => joined).join()}</p>',
}

// go-template refuses this predicate on its own, so the check adds nothing there.
const REFUSED_EARLIER: Record<string, string[] | undefined> = { 'loop filter': ['go-template'] }

const CARD = `function Card(props: { label?: string; children?: any }) { return <div>{props.label}{props.children}</div> }`

describe('server reads of a const no template binds', () => {
  for (const [name, body] of Object.entries(REFUSED)) {
    test(`refused: ${name}`, () => {
      const source = component(body) + CARD
      expect(adapters.filter(a => refusals(source, a).length === 0).map(a => a.id)).toEqual(REFUSED_EARLIER[name] ?? [])
    })
  }

  for (const [name, body] of Object.entries(COMPILES)) {
    test(`not refused: ${name}`, () => {
      const source = component(body) + CARD
      expect(adapters.filter(a => refusals(source, a).length > 0).map(a => a.id)).toEqual([])
    })
  }

  test('not refused: a server component, which cannot carry /* @client */', () => {
    const source = component('return <p>{joined}</p>', '')
    expect(adapters.filter(a => refusals(source, a).length > 0).map(a => a.id)).toEqual([])
  })
})
