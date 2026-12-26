/**
 * The mark on markup the compiler builds (`bfMarkup()`, `bfChildren()`), at
 * the client-JS emit layer (#2651): the value of a JSX-valued component prop
 * (`header={<strong>Title</strong>}`) and a component's JSX children, both in
 * the template's `renderChild(...)` props and in the getters `initChild` /
 * `createComponent` receive.
 *
 * A receiving slot cannot tell compiler-built HTML from a string the caller
 * passed, so the producer says which it is and the runtime renders every
 * value without the mark as text (`childMarkup`; its contract is pinned in
 * `packages/client/__tests__/runtime/markup-brand.test.ts` and
 * `children-attribute-text.test.ts`). This file pins the COMPILER side: which
 * producer emissions carry the mark, which stay plain values, and that the
 * markup-classified slot's template evaluation uses `escapeTextOrMarkup`.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX } from '../compiler'
import { TestAdapter } from '../adapters/test-adapter'

const adapter = new TestAdapter()

function clientJsFor(source: string, filePath = 'Test.tsx'): string {
  const result = compileJSX(source, filePath, { adapter })
  expect(result.errors.filter(e => e.severity === 'error')).toHaveLength(0)
  const clientJs = result.files.find(f => f.type === 'clientJs')
  expect(clientJs).toBeDefined()
  return clientJs!.content
}

describe('markup-prop brand (#2651)', () => {
  // The exact shape `jsx-element-prop` exercises: a single JSX element
  // passed at a non-`children` prop position, alongside real children.
  const singleElementSource = `
    export function Card(props: { header?: any; children?: any }) {
      return (
        <section>
          <header>{props.header}</header>
          <div>{props.children}</div>
        </section>
      )
    }
    export function JsxElementProp() {
      return (
        <Card header={<strong>Title</strong>}>
          <p>body text</p>
        </Card>
      )
    }
  `

  test('(a) renderChild / static-template prop emission wraps the JSX-element prop in bfMarkup(...)', () => {
    const clientJs = clientJsFor(singleElementSource)
    // The parent's static template calls renderChild('Card', {header: bfMarkup(`...`), ...}, ...) —
    // not a bare backtick string.
    expect(clientJs).toMatch(/renderChild\('Card',\s*\{header:\s*bfMarkup\(`<strong[^`]*Title[^`]*<\/strong>`\)/)
  })

  test('(b) initChild getter prop emission wraps the JSX-element prop in bfMarkup(...)', () => {
    const clientJs = clientJsFor(singleElementSource)
    // initChild('Card', _s0, { get header() { return bfMarkup(`<strong>Title</strong>`) } })
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return bfMarkup\(`<strong>Title<\/strong>`\)\s*\}/)
  })

  test("(c) the receiving component's markup-classified slot uses escapeTextOrMarkup, not escapeText", () => {
    const clientJs = clientJsFor(singleElementSource)
    expect(clientJs).toContain('escapeTextOrMarkup(_p.header)')
    expect(clientJs).not.toContain('escapeText(_p.header)')
    // The reactive write for the same slot already went through
    // escapeTextOrNode before this fix; still present, now brand-aware.
    expect(clientJs).toContain('escapeTextOrNode(__val)')
  })

  test('(d) a plain string prop (no JSX literal) is never branded and keeps the plain expression form', () => {
    const source = `
      export function Card(props: { header?: any }) {
        return <header>{props.header}</header>
      }
      export function PlainStringProp(props: { label: string }) {
        return <Card header={props.label} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).not.toContain('bfMarkup(')
    // The prop stays a bare expression reference — `expression` AttrValue
    // kind, not `jsx-children` — routed straight through to `renderChild`.
    expect(clientJs).toMatch(/renderChild\('Card',\s*\{header:\s*_p\.label\}/)
    // The slot is still claim-plan 'markup' (any component prop can be
    // dynamic) — escapeTextOrMarkup is still the right call, just never
    // fed a branded value here.
    expect(clientJs).toContain('escapeTextOrMarkup(_p.header)')
  })

  test('(e) an explicit `children={<jsx/>}` prop is marked as markup too', () => {
    const source = `
      function Box({ children }: { children: any }) { return <div>{children}</div> }
      export function ChildrenJsxExpression() {
        return <Box children={<span>x</span>} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toContain('children: bfChildren(`<span bf-s="__BF_PARENT_SCOPE__">x</span>`)')
    expect(clientJs).toContain('get children() { return bfMarkup(`<span>x</span>`) }')
  })

  test('(f) between-tag JSX children are marked as markup', () => {
    const source = `
      export function Card(props: { header?: any; children?: any }) {
        return (
          <section>
            <header>{props.header}</header>
            <div>{props.children}</div>
          </section>
        )
      }
      export function JsxElementProp() {
        return (
          <Card header={<strong>Title</strong>}>
            <p>body text</p>
          </Card>
        )
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toContain('children: bfChildren(`<p>body text</p>`)')
  })

  test('(g) a JSX element nested inside another component prop value (door via createComponent getters) is also branded', () => {
    // `header` itself contains a component (`Wrapper`), which routes
    // through the `__slot(...)` live-node mechanism (unaffected by this
    // fix); `Wrapper`'s OWN `bar` prop is a lone JSX element and reaches
    // the SAME brand through the nested `irNodeToJsExprs` door.
    const source = `
      export function Wrapper(props: { bar?: any }) {
        return <em>{props.bar}</em>
      }
      export function Card(props: { header?: any }) {
        return <header>{props.header}</header>
      }
      export function NestedJsxProp() {
        return <Card header={<Wrapper bar={<b>Nested</b>} />} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(/get bar\(\)\s*\{\s*return bfMarkup\(`<b>Nested<\/b>`\)\s*\}/)
    // The outer `header` (contains a component) keeps the pre-existing
    // `__slot(...)` live-node wrapping — not itself re-wrapped in bfMarkup.
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return __slot\(/)
  })

  // #2702: a conditional-in-fragment jsx-children prop now brands EACH
  // element branch with `bfMarkup()` (`irChildrenToJsExpr`,
  // `ir-to-client-js/html-template.ts`) — the shape `isSingleElementJsx
  // Children`'s narrower single-element gate (#2651) left unbranded,
  // which corrupted the DOM the moment the child's own `escapeTextOrNode`
  // reactive effect first ran (re-escaped the chosen branch's HTML as
  // literal text; see `jsx-element-prop-fragment-conditional`'s fixture
  // docstring for the full mechanism). Branding each LEAF rather than the
  // whole ternary keeps a non-element branch (text/expression/`&&`'s
  // `''`) unbranded and thus still escaped normally — see the sibling
  // tests below.
  test('(h) a conditional-in-fragment jsx-children prop brands each element branch with bfMarkup()', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Card(props: { header?: any; children?: any }) {
        return (
          <section>
            <header>{props.header}</header>
            <div>{props.children}</div>
          </section>
        )
      }
      export function JsxElementPropFragmentConditional() {
        const [cond, setCond] = createSignal(true)
        return (
          <Card header={<>{cond() ? <a>x</a> : <b>y</b>}</>}>
            <p>body text</p>
          </Card>
        )
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return cond\(\)\s*\?\s*bfMarkup\(`<a>x<\/a>`\)\s*:\s*bfMarkup\(`<b>y<\/b>`\)\s*\}/)
  })

  test('(i) a conditional-in-fragment jsx-children prop leaves a non-element branch unbranded', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Card(props: { header?: any }) {
        return <section><header>{props.header}</header></section>
      }
      export function label() { return 'x' }
      export function TextBranch() {
        const [cond, setCond] = createSignal(true)
        return <Card header={<>{cond() ? <a>x</a> : 'plain'}</>} />
      }
      export function ExpressionBranch() {
        const [cond, setCond] = createSignal(true)
        return <Card header={<>{cond() ? <a>x</a> : label()}</>} />
      }
      export function LogicalAnd() {
        const [cond, setCond] = createSignal(true)
        return <Card header={<>{cond() && <a>x</a>}</>} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return cond\(\)\s*\?\s*bfMarkup\(`<a>x<\/a>`\)\s*:\s*'plain'\s*\}/)
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return cond\(\)\s*\?\s*bfMarkup\(`<a>x<\/a>`\)\s*:\s*label\(\)\s*\}/)
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return cond\(\)\s*\?\s*bfMarkup\(`<a>x<\/a>`\)\s*:\s*''\s*\}/)
  })

  test('(j) nested conditionals brand every element branch', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Card(props: { header?: any }) {
        return <section><header>{props.header}</header></section>
      }
      export function P() {
        const [a, setA] = createSignal(true)
        const [b, setB] = createSignal(true)
        return <Card header={<>{a() ? (b() ? <a>x</a> : <c>z</c>) : <b>y</b>}</>} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(
      /get header\(\)\s*\{\s*return a\(\)\s*\?\s*b\(\)\s*\?\s*bfMarkup\(`<a>x<\/a>`\)\s*:\s*bfMarkup\(`<c>z<\/c>`\)\s*:\s*bfMarkup\(`<b>y<\/b>`\)\s*\}/,
    )
  })

  // Only the element is marked; the text beside it is a string the runtime
  // renders as text (`childMarkup`).
  test('(k) a multi-child fragment jsx-children prop marks its element and not its text', () => {
    const source = `
      'use client'
      export function Card(props: { header?: any }) {
        return <section><header>{props.header}</header></section>
      }
      export function P() {
        return <Card header={<>text<strong>x</strong></>} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(/get header\(\)\s*\{\s*return \["text", bfMarkup\(`<strong>x<\/strong>`\)\]\s*\}/)
  })

  // pullfrog review, PR #2820: the shared door test (h)-(k) pin wasn't wired into EVERY builder
  // that constructs the identical `get <propName>() { return <expr> }`
  // getter — `buildComponentPropsExpr` (`control-flow/shared.ts`, shared by
  // loop AND conditional-branch component reconciliation) and
  // `buildStaticPropsExpr` (`build-static-array-child-init.ts`) both still
  // built an unmarked value. The same
  // conditional-in-fragment shape test (h) pins for a top-level component
  // corrupted the DOM at hydrate time when the component was instead
  // instantiated inside a `.map()` loop.
  test('(m) a conditional-in-fragment jsx-children prop is branded for a component instantiated inside a .map() loop', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Card(props: { header?: any }) {
        return <header>{props.header}</header>
      }
      export function List() {
        const [items, setItems] = createSignal([{ id: 1 }])
        return (
          <div>
            {items().map(item => (
              <Card key={item.id} header={<>{item.id > 0 ? <a>x</a> : <b>y</b>}</>} />
            ))}
          </div>
        )
      }
    `
    const clientJs = clientJsFor(source)
    // Both the reactive-patch (initChild) and initial-mount (createComponent)
    // paths through mapArray's callback must brand each element branch.
    expect(clientJs).toMatch(
      /initChild\('Card', __existing, \{ get header\(\) \{ return item\(\)\.id > 0 \? bfMarkup\(`<a>x<\/a>`\) : bfMarkup\(`<b>y<\/b>`\) \} \}\)/,
    )
    expect(clientJs).toMatch(
      /createComponent\('Card', \{ get header\(\) \{ return item\(\)\.id > 0 \? bfMarkup\(`<a>x<\/a>`\) : bfMarkup\(`<b>y<\/b>`\) \} \}, item\(\)\.id\)/,
    )
  })

  // pullfrog review, PR #2820: test (m) covers the SIGNAL-driven `.map()`
  // loop (`buildComponentPropsExpr`); `buildStaticPropsExpr`
  // (`build-static-array-child-init.ts`) — the sibling builder for a
  // STATIC, non-signal array `.map()` — got the identical fix but no
  // dedicated test, which is exactly the untested-call-site pattern that
  // let #2702's original corruption go uncaught. Pins the hydrate-time
  // `initChild` path this builder feeds.
  test('(n) a conditional-in-fragment jsx-children prop is branded for a component instantiated inside a static (non-signal) array .map()', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Card(props: { header?: any }) {
        return <header>{props.header}</header>
      }
      export function List() {
        const [cond, setCond] = createSignal(true)
        return (
          <div>
            {[{ id: 1 }].map(item => (
              <Card key={item.id} header={<>{cond() ? <a>x</a> : <b>y</b>}</>} />
            ))}
          </div>
        )
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(
      /initChild\('Card', childScope, \{ get header\(\) \{ return cond\(\) \? bfMarkup\(`<a>x<\/a>`\) : bfMarkup\(`<b>y<\/b>`\) \} \}\)/,
    )
  })

  test('(l) an explicit children prop with a conditional marks each element branch', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'
      export function Card(props: { children?: any }) {
        return <section>{props.children}</section>
      }
      export function P() {
        const [cond, setCond] = createSignal(true)
        return <Card children={<>{cond() ? <a>x</a> : <b>y</b>}</>} />
      }
    `
    const clientJs = clientJsFor(source)
    expect(clientJs).toMatch(/get children\(\)\s*\{\s*return cond\(\)\s*\?\s*bfMarkup\(`<a>x<\/a>`\)\s*:\s*bfMarkup\(`<b>y<\/b>`\)\s*\}/)
  })

  test('(o) a string passed as the children attribute, and text children, stay plain values', () => {
    const clientJs = clientJsFor(`
      function Box(props: { children?: any }) { return <div>{props.children}</div> }
      export function Host(props: { s: string }) {
        return <section><Box children={props.s} /><Box>a &lt; b</Box></section>
      }
    `)
    expect(clientJs).not.toContain('bfMarkup(')
    expect(clientJs).not.toContain('bfChildren(')
    expect(clientJs).toContain('{children: _p.s}')
    expect(clientJs).toContain('{children: "a \\u003c b"}')
  })

  test('(p) an element a .map() preamble builds is marked, so a component it is passed to renders it as markup', () => {
    const clientJs = clientJsFor(`
      'use client'
      import { createSignal } from '@barefootjs/client'
      function Box(props: { children?: any }) { return <div>{props.children}</div> }
      export function Host() {
        const [rows] = createSignal(['a'])
        return <ul>{rows().map(row => {
          const cells = []
          cells.push(<i>x</i>)
          return <li key={row}><Box>{cells}</Box></li>
        })}</ul>
      }
    `)
    expect(clientJs).toContain('cells.push(bfMarkup(`<i>x</i>`))')
    expect(clientJs).not.toContain('cells.push(`')
  })
})
