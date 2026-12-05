import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Context consumer passed as children to a component that provides the context',
  given:
    'a component that wraps its `children` in `<Ctx.Provider value={…}>`, and a caller that passes a `useContext(Ctx)` consumer as those children (`<ThemeProvider value="dark"><ThemeLabel /></ThemeProvider>`)',
  expected:
    'the consumer renders inside the provider, so it reads the provided value (`dark`)',
  actual:
    'renders the children before the component that provides the context, so the consumer reads the `createContext` default (`light`) on the server; the client reads the provided value once it hydrates',
  fixtures: ['context-provider-component-children'],
})
