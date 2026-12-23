// A `/* @client */` read is evaluated by the component's init, so every
// declaration it names has to be emitted there. These run the emitted client
// module: a missing declaration throws only when the effect runs.

import { describe, expect, test } from 'bun:test'
import { renderMountedCsrComponent } from '../csr-render'

const component = (markup: string) => `
'use client'
function Card(props: { n?: string; children?: any }) { return <li>{props.n}{props.children}</li> }
export function DeferredRead(props: { flag?: boolean; items: { id: string; on: boolean }[] }) {
  const selected = props.items.filter(i => i.on).map(i => i.id)
  return ${markup}
}
`

const CLS = `/* @client */ selected.includes(i.id) ? 'on' : 'off'`
const TITLE = `/* @client */ selected.join()`

// Each entry: the markup, and a piece of HTML only the deferred read produces.
const CASES: Record<string, [string, string]> = {
  'an attribute in a conditional element': [`<div>{props.flag && <p title={${TITLE}}>t</p>}</div>`, 'title="a"'],
  'an attribute in a loop row inside a condition': [
    `<div>{props.flag && <ul>{props.items.map(i => <li key={i.id} className={${CLS}}>{i.id}</li>)}</ul>}</div>`,
    'class="on"',
  ],
  'an attribute in a nested loop row': [
    `<ul>{props.items.map(i => <li key={i.id}>{props.items.map(i => <b key={i.id} className={${CLS}}>{i.id}</b>)}</li>)}</ul>`,
    'class="on"',
  ],
  'an attribute in a conditional element of a loop row': [
    `<ul>{props.items.map(i => <li key={i.id}>{i.on ? <b className={${CLS}}>x</b> : <i>n</i>}</li>)}</ul>`,
    'class="on"',
  ],
  'text among the children of a component row': [
    `<ul>{props.items.map(i => <Card key={i.id} n={i.id}><em>{${TITLE}}</em></Card>)}</ul>`,
    '>a<!--/--></em>',
  ],
  'text among the children of a component inside a row': [
    `<ul>{props.items.map(i => <li key={i.id}><Card><em>{${TITLE}}</em></Card></li>)}</ul>`,
    '>a<!--/--></em>',
  ],
}

describe('a const only a /* @client */ read names is declared in the client module', () => {
  for (const [name, [markup, shown]] of Object.entries(CASES)) {
    test(name, async () => {
      const html = await renderMountedCsrComponent({
        source: component(markup),
        componentName: 'DeferredRead',
        props: { flag: true, items: [{ id: 'a', on: true }, { id: 'b', on: false }] },
      })
      expect(html).toContain(shown)
    })
  }
})
