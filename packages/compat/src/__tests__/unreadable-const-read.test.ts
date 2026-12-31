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
import { Async } from '@barefootjs/client'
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
  'a returned fragment': 'return <>{has && <p>y</p>}</>',
  'a found element over another const': 'const f = kept.find(s => s)\n  return <p title={f}>t</p>',
  'a found element with a call in its predicate':
    "const f = props.items.find(s => s.startsWith('a'))\n  return <p title={f}>t</p>",
  "a found element's length": "const f = props.items.find(s => s === 'a')\n  return <p>{f?.length}</p>",
  "a found element's member in an attribute":
    "const f = props.items.find(s => s === 'a')\n  return <p title={f?.big}>t</p>",
  'a found element in a style object':
    "const f = props.items.find(s => s === 'a')\n  return <p style={{ color: f }}>t</p>",
  'a filtered list as an attribute': "const f = props.items.filter(s => s !== 'a')\n  return <p title={f}>t</p>",
  'a loop row element': 'return <ul>{props.items.map(s => <li key={s} title={joined}>{s}</li>)}</ul>',
  'an attribute on a component row\'s child': 'return <ul>{props.items.map(s => <Card key={s}><em title={joined}>e</em></Card>)}</ul>',
  'text in a conditional element': 'return <div>{props.show && <p>{joined}</p>}</div>',
  'an element-rooted if branch': 'if (props.show) return <p>none</p>\n  return <div><Card><em>{joined}</em></Card></div>',
  'an attribute in an element of a root fragment': 'return <><p title={joined}>t</p><b>x</b></>',
}

const COMPILES: Record<string, string> = {
  'text that prints nothing for any value': 'return <p>{has}</p>',
  'a found element, read in place':
    "const f = props.items.find(s => s === 'a')\n  return <p title={f}>{f}</p>",
  'a filtered list printed as children': "const f = props.items.filter(s => s !== 'a')\n  return <p>{f}</p>",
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
  // Places where `/* @client */` does not defer the read in the browser.
  'a returned condition': 'return has && <p>y</p>',
  // The client does not declare a const only these deferred reads name.
  'an attribute in a conditional element': 'return <div>{props.show && <p title={joined}>t</p>}</div>',
  'an attribute in a ternary branch': 'return <div>{props.show ? <p title={joined}>t</p> : <p>n</p>}</div>',
  'an attribute in a nested loop row':
    'return <ul>{props.items.map(s => <li key={s}><ul>{props.items.map(t => <li key={t} title={joined}>{t}</li>)}</ul></li>)}</ul>',
  'text among the children of a component row': 'return <ul>{props.items.map(s => <Card key={s}><em>{joined}</em></Card>)}</ul>',
  'under a component at the root of an if branch':
    "if (props.items.length === 0) return <p>empty</p>\n  return <Card><em title={joined}>{joined}</em>{has && <b>y</b>}</Card>",
  'under a component returned by the guard itself':
    "if (props.show) return <Card><em>{joined}</em></Card>\n  return <p>none</p>",
  'under a fragment at the root of an if branch':
    "if (props.show) return <p>none</p>\n  return <><div><em>{joined}</em></div></>",
  'text in an element of a root fragment': 'return <><p>{joined}</p><b>x</b></>',
  'text directly in a root fragment': 'return <>{joined}<b>x</b></>',
  'under a root <Async>': 'return <Async fallback={<p>f</p>}><div>{joined}</div></Async>',
  'a returned ternary': 'return has ? <p>y</p> : <p>n</p>',
  "a loop row's root condition": 'return <ul>{props.items.map(s => has && <li key={s}>{s}</li>)}</ul>',
  "a loop row's root fragment": 'return <ul>{props.items.map(s => <>{joined}</>)}</ul>',
  'an attribute in a JSX prop': 'return <Card header={<p title={joined}>t</p>} />',
  'an attribute under a component inside a loop row':
    'return <ul>{props.items.map(s => <li key={s}><Card><p title={joined}>t</p></Card></li>)}</ul>',
  'a loop directly in a root fragment': 'return <>{kept.slice(0, 1).map(s => <p key={s}>{s}</p>)}</>',
  'the rows of a loop directly in a component': 'return <Card>{props.items.map(s => <p key={s} title={joined}>{s}</p>)}</Card>',
}

// go-template refuses this predicate on its own, so the check adds nothing there.
const REFUSED_EARLIER: Record<string, string[] | undefined> = { 'loop filter': ['go-template'] }

const CARD = `function Card(props: { label?: string; header?: any; children?: any }) { return <div>{props.header}{props.label}{props.children}</div> }`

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
