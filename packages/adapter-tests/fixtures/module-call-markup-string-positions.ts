import { createFixture } from '../src/types'

/**
 * Sibling positions of #4031: a zero-argument function returning a string
 * that looks like markup is a plain function, so every server read of its
 * call renders the string, escaped. Covers a module function read in text,
 * an attribute, a condition, a loop row and a child prop, a chain of module
 * functions, and a component-body function. The component-const read is the
 * #4031 fixture, `component-const-children-fallback-module-call-server`.
 */
export const fixture = createFixture({
  id: 'module-call-markup-string-positions',
  description: 'A call of a function returning a markup-looking string renders it in every server position',
  source: `
function fallback() { return '<s>missing</s>' }
function chained() { return fallback() }
function Badge(props: { label: string }) {
  return <i>{props.label}</i>
}
export function Note() {
  function local() { return '<br/>' }
  return (
    <div>
      <b title={fallback()}>{fallback()}</b>
      <p>{chained()}</p>
      <em>{local()}</em>
      <span>{fallback() ? 'yes' : 'no'}</span>
      <ul>{['a', 'b'].map((key) => <li key={key}>{fallback()}</li>)}</ul>
      <Badge label={fallback()} />
    </div>
  )
}
`,
  props: {},
  expectedHtml: `
    <div bf-s="test">
      <b bf="s1" title="&lt;s&gt;missing&lt;/s&gt;"><!--bf:s0-->&lt;s&gt;missing&lt;/s&gt;<!--/--></b>
      <p><!--bf:s2-->&lt;s&gt;missing&lt;/s&gt;<!--/--></p>
      <em><!--bf:s3-->&lt;br/&gt;<!--/--></em>
      <span><!--bf-cond-start:s4-->yes<!--bf-cond-end:s4--></span>
      <ul bf="s6">
        <li data-key="a"><!--bf:s5-->&lt;s&gt;missing&lt;/s&gt;<!--/--></li>
        <li data-key="b"><!--bf:s5-->&lt;s&gt;missing&lt;/s&gt;<!--/--></li>
      </ul>
      <i bf-s="test_s7" bf="s1"><!--bf:s0-->&lt;s&gt;missing&lt;/s&gt;<!--/--></i>
    </div>
  `,
})
