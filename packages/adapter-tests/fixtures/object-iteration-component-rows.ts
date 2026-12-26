import { createFixture } from '../src/types'

/**
 * A component as the row of a loop over an object's entries, keys or values:
 * the rows come from the map itself, so there is one row per key.
 */
export const fixture = createFixture({
  id: 'object-iteration-component-rows',
  description: 'Component rows of Object.entries/keys/values(record).map',
  source: `
'use client'
import { Row } from './row'
function ObjectIterationComponentRows({ record }: { record: Record<string, string> }) {
  return (
    <div>
      <ul>
        {Object.entries(record).map(([k, v]) => (
          <Row key={k} label={k} value={record[k]} />
        ))}
      </ul>
      <ul>
        {Object.keys(record).map(k => (
          <Row key={k} label={k} value={record[k]} />
        ))}
      </ul>
      <ul>
        {Object.values(record).map(v => (
          <Row key={v} label={v} value={v} />
        ))}
      </ul>
    </div>
  )
}
export { ObjectIterationComponentRows }
`,
  components: {
    './row.tsx': `
'use client'
export function Row({ label, value }: { label: string; value: string }) {
  return <li>{label}: {value}</li>
}
`,
  },
  props: { record: { apple: 'red', banana: 'yellow' } },
  expectedHtml: `
    <div bf-s="test">
      <ul bf="s1">
        <li bf-s="Row_*" bf="s2" data-key="apple"><!--bf:s0-->apple<!--/-->: <!--bf:s1-->red<!--/--></li>
        <li bf-s="Row_*" bf="s2" data-key="banana"><!--bf:s0-->banana<!--/-->: <!--bf:s1-->yellow<!--/--></li>
      </ul>
      <ul bf="s3">
        <li bf-s="Row_*" bf="s2" data-key="apple"><!--bf:s0-->apple<!--/-->: <!--bf:s1-->red<!--/--></li>
        <li bf-s="Row_*" bf="s2" data-key="banana"><!--bf:s0-->banana<!--/-->: <!--bf:s1-->yellow<!--/--></li>
      </ul>
      <ul bf="s5">
        <li bf-s="Row_*" bf="s2" data-key="red"><!--bf:s0-->red<!--/-->: <!--bf:s1-->red<!--/--></li>
        <li bf-s="Row_*" bf="s2" data-key="yellow"><!--bf:s0-->yellow<!--/-->: <!--bf:s1-->yellow<!--/--></li>
      </ul>
    </div>
  `,
})
