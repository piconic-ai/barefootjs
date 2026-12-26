import { createFixture } from '../src/types'

/**
 * The key of `Object.entries()` / `Object.keys()` is a string, while the
 * position of an array `.entries()` / `.keys()` is a number.
 */
export const fixture = createFixture({
  id: 'object-keys-string-type',
  description: 'Object keys compare and concatenate as strings; array positions stay numbers',
  source: `
'use client'
export function ObjectKeys({ record, list }: { record: Record<string, number>; list: string[] }) {
  return <section>
    <ul>{Object.entries(record).map(([k, v]) => <li key={k} data-next={k + 1}>{k === 'x' ? 'YES' : 'NO'}{k ? 'set' : 'unset'}{v + 1}</li>)}</ul>
    <ol>{Object.keys(record).map(k => <li key={k} data-next={k + 1}>{k === 'x' ? 'YES' : 'NO'}{k ? 'set' : 'unset'}</li>)}</ol>
    <ul>{list.entries().map(([i, item]) => <li key={i} data-next={i + 1}>{i === 0 ? 'YES' : 'NO'}{item}</li>)}</ul>
    <ol>{list.keys().map(i => <li key={i} data-next={i + 1}>{i === 0 ? 'YES' : 'NO'}</li>)}</ol>
  </section>
}
`,
  props: { record: { a: 2, x: 1 }, list: ['a', 'b'] },
  expectedHtml: `
    <section bf-s="test">
      <ul bf="s4">
        <li bf="s3" data-key="a" data-next="a1"><!--bf-cond-start:s0-->NO<!--bf-cond-end:s0--><!--bf-cond-start:s1-->set<!--bf-cond-end:s1--><!--bf:s2-->3<!--/--></li>
        <li bf="s3" data-key="x" data-next="x1"><!--bf-cond-start:s0-->YES<!--bf-cond-end:s0--><!--bf-cond-start:s1-->set<!--bf-cond-end:s1--><!--bf:s2-->2<!--/--></li>
      </ul>
      <ol bf="s8">
        <li bf="s7" data-key="a" data-next="a1"><!--bf-cond-start:s5-->NO<!--bf-cond-end:s5--><!--bf-cond-start:s6-->set<!--bf-cond-end:s6--></li>
        <li bf="s7" data-key="x" data-next="x1"><!--bf-cond-start:s5-->YES<!--bf-cond-end:s5--><!--bf-cond-start:s6-->set<!--bf-cond-end:s6--></li>
      </ol>
      <ul bf="s12">
        <li bf="s11" data-key="0" data-next="1"><!--bf-cond-start:s9-->YES<!--bf-cond-end:s9--><!--bf:s10-->a<!--/--></li>
        <li bf="s11" data-key="1" data-next="2"><!--bf-cond-start:s9-->NO<!--bf-cond-end:s9--><!--bf:s10-->b<!--/--></li>
      </ul>
      <ol bf="s15">
        <li bf="s14" data-key="0" data-next="1"><!--bf-cond-start:s13-->YES<!--bf-cond-end:s13--></li>
        <li bf="s14" data-key="1" data-next="2"><!--bf-cond-start:s13-->NO<!--bf-cond-end:s13--></li>
      </ol>
    </section>
  `,
})
