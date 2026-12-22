import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'A const no template can compute, handed whole to a provider or an imported component',
  given:
    "a component const whose callback has no template form (`const joined = b.map(([first]) => first).join('')`), passed whole as a context value or an imported component's prop that is read during the server render (`<Ctx.Provider value={joined}>`)",
  expected: 'the consumer renders the computed value (`y`)',
  actual: 'renders the value empty with no diagnostic, or fails the server render',
  fixtures: [
    'component-const-unreadable-provided-whole',
  ],
})
