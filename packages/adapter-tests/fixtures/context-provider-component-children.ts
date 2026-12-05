import { createFixture } from '../src/types'

/**
 * A component that provides a context around its `children`, with a consumer
 * passed in as those children. The consumer renders inside the provider, so
 * it reads the provided value on the server too.
 */
export const fixture = createFixture({
  id: 'context-provider-component-children',
  description: 'A consumer passed as children to a component that provides the context reads the provided value',
  source: `
'use client'
import { createContext, useContext } from '@barefootjs/client'

const ThemeContext = createContext('light')

function ThemeProvider(props: { value: string; children?: unknown }) {
  return (
    <ThemeContext.Provider value={props.value}>
      <div class="provider">{props.children}</div>
    </ThemeContext.Provider>
  )
}

function ThemeLabel() {
  const theme = useContext(ThemeContext)
  return <span class="theme">{theme}</span>
}

export function ThemeRoot() {
  return (
    <div class="root">
      <ThemeProvider value="dark">
        <ThemeLabel />
      </ThemeProvider>
    </div>
  )
}
`,
  expectedHtml: `
    <div bf-s="test" class="root"><div bf-s="test_s1" class="provider"><span bf-s="test_s0" class="theme">dark</span></div></div>
  `,
})
