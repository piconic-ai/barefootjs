import { createFixture } from '../src/types'

/**
 * String literals that spell a PHP opening tag, as a text child, an operand,
 * an attribute, a const and the items of an array.
 */
export const fixture = createFixture({
  id: 'string-literal-php-tag',
  description: 'A string literal holding a PHP tag renders as text',
  source: `
'use client'
const TAG = '<?php echo 1; ?>'
const TAGS = ['<?= 2 ?>', 'a']
export function StringLiteralPhpTag(props: { label?: string }) {
  return (
    <div title={props.label ?? '<?php ?>'}>
      <p>{'<?php ?>'}</p>
      <p>{props.label ?? '<? x ?>'}</p>
      <p>{TAG}</p>
      <p>{TAGS}</p>
    </div>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test" bf="s2" title="&lt;?php ?&gt;">
      <p>&lt;?php ?&gt;</p>
      <p bf="s1"><!--bf:s0-->&lt;? x ?&gt;<!--/--></p>
      <p>&lt;?php echo 1; ?&gt;</p>
      <p>&lt;?= 2 ?&gt;a</p>
    </div>
  `,
})
