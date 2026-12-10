import { expect, test } from 'bun:test'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'
import { renderGoTemplateComponent } from '../test-render'

test('the Go harness includes same-file children of an imported component transitively', async () => {
  const html = await renderGoTemplateComponent({
    adapter: new GoTemplateAdapter(),
    source: `import { Outer } from './note'
      export function Host() { return <div><Outer /></div> }`,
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
