import { createFixture } from '../../src/types'

/**
 * `$` patterns in a string-pattern `.replace` / `.replaceAll` replacement:
 * `$$`, `$&`, `` $` `` and `$'` expand, while `$1` / `$<name>` (no captures)
 * and backslashes stay literal. The replacement is covered both as a prop,
 * which only the runtime helper can expand, and as a literal, which each
 * template language must carry through unchanged.
 */
export const fixture = createFixture({
  id: 'string-replace-patterns',
  description: '.replace/.replaceAll expand $ patterns in the replacement',
  source: `
function StringReplacePatterns({ value, repl }: { value: string; repl: string }) {
  return (
    <div>
      <p>{value.replace('-', repl)}</p>
      <p>{value.replaceAll('-', repl)}</p>
      <p>{value.replace('-', '[$&|$$|$1]')}</p>
      <p>{value.replaceAll('-', "($\`/$')")}</p>
    </div>
  )
}
export { StringReplacePatterns }
`,
  props: { value: 'a-b-c', repl: '{$&$$$1\\1}' },
  expectedHtml: `
    <div bf-s="test">
      <p bf="s1"><!--bf:s0-->a{-$$1\\1}b-c<!--/--></p>
      <p bf="s3"><!--bf:s2-->a{-$$1\\1}b{-$$1\\1}c<!--/--></p>
      <p bf="s5"><!--bf:s4-->a[-|$|$1]b-c<!--/--></p>
      <p bf="s7"><!--bf:s6-->a(a/b-c)b(a-b/c)c<!--/--></p>
    </div>
  `,
})
