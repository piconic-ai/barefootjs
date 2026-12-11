import { expect, test } from 'bun:test'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent } from '../test-render'

const host = `import { Outer } from './note'
  export function Host() { return <div><Outer /></div> }`

test('the Go harness includes same-file children of an imported component transitively', async () => {
  const html = await renderGoTemplateComponent({
    adapter: new GoTemplateAdapter(),
    source: host,
    components: {
      './note.tsx': `
        export function Outer() { return <section><Middle /></section> }
        export function Middle() { return <aside><Check /></aside> }
        export function Check() { return <p>nested child</p> }
      `,
    },
  })
  expect(html).toContain('>nested child</p>')
})

const check = 'export function Check() { return <p>nested child</p> }'
const noteProp = `
  export function Outer() { return <section><Wrapper note={<Check />} /></section> }
  export function Wrapper(props: { note: any }) { return <aside>{props.note}</aside> }
`

test('the Go harness renders a same-file component passed as a JSX prop', async () => {
  const html = await renderGoTemplateComponent({
    adapter: new GoTemplateAdapter(),
    source: host,
    components: { './note.tsx': `${noteProp}${check}` },
  })
  expect(html).toContain('>nested child</p>')
})

test('the Go harness renders a same-file component passed as children', async () => {
  const html = await renderGoTemplateComponent({
    adapter: new GoTemplateAdapter(),
    source: host,
    components: {
      './note.tsx': `
        export function Outer() { return <section><Wrapper><Check /></Wrapper></section> }
        export function Wrapper(props: { children?: any }) { return <aside>{props.children}</aside> }
        ${check}
      `,
    },
  })
  expect(html).toContain('>nested child</p>')
})

test('the Go harness renders an imported component passed as a JSX prop', async () => {
  const html = await renderGoTemplateComponent({
    adapter: new GoTemplateAdapter(),
    source: host,
    components: {
      './note.tsx': `import { Check } from './check'
        ${noteProp}`,
      './check.tsx': check,
    },
  })
  expect(html).toContain('>nested child</p>')
})
