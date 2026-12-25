import { createFixture } from '../src/types'

/**
 * A template literal as an item of an array: in a const read as a text child,
 * in the fallback of `??`, in an array literal and in a joined one.
 */
export const fixture = createFixture({
  id: 'array-text-child-template-literal-item',
  description: 'A template literal among the items of an array renders as an item',
  source: `
'use client'
const suffixes: string[] = [\`\${2}\`, 'b']
export function ArrayTextChildTemplateLiteralItem({ xs, none, n }: { xs?: string[]; none?: string[]; n: number }) {
  return (
    <div>
      <p>{suffixes}</p>
      <p>{xs ?? suffixes.join('')}</p>
      <p>{none ?? suffixes.join('')}</p>
      <p>{[\`\${n}\`, 'b']}</p>
      <p>{[\`x\${n}y\`, 'b']}</p>
      <p>{[\`\${n}\`, 'b'].join('-')}</p>
    </div>
  )
}
`,
  props: { xs: ['a', 'c'], n: 2 },
  expectedHtml: `
    <div bf-s="test">
      <p>2b</p>
      <p bf="s1"><!--bf:s0-->ac<!--/--></p>
      <p bf="s3"><!--bf:s2-->2b<!--/--></p>
      <p bf="s5"><!--bf:s4-->2b<!--/--></p>
      <p bf="s7"><!--bf:s6-->x2yb<!--/--></p>
      <p bf="s9"><!--bf:s8-->2-b<!--/--></p>
    </div>
  `,
})
