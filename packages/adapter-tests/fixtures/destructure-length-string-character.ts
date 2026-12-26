import { createFixture } from '../src/types'

/**
 * A `length` destructured off an element of a string row (`([{ length }]) =>
 * …`). An array pattern iterates a string by code point, so the first element
 * of `'😀a'` is the whole emoji, two UTF-16 code units long.
 */
export const fixture = createFixture({
  id: 'destructure-length-string-character',
  description: 'Destructured { length } of the first character of string rows',
  source: `
export function FirstCharacters(props: { rows: string[] }) {
  return (
    <ul>
      {props.rows.map(([{ length }], i) => <li key={i}>{length}</li>)}
    </ul>
  )
}
`,
  props: { rows: ['ab', '😀a'] },
  expectedHtml: `
    <ul bf-s="test" bf="s1">
      <li data-key="0"><!--bf:s0-->1<!--/--></li>
      <li data-key="1"><!--bf:s0-->2<!--/--></li>
    </ul>
  `,
})
