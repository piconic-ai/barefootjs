'use client'

import { createContext, createSignal, useContext } from '@barefootjs/client'

interface ThemeContextValue {
  theme: () => string
}

const ThemeContext = createContext<ThemeContextValue>({ theme: () => 'unset' })

interface IslandThemeProviderProps {
  initial: string
  children?: unknown
}

/**
 * The `"use client"` wrapper a server component uses to provide a context:
 * it takes the value as a prop and renders the children the server composed.
 */
export function IslandThemeProvider(props: IslandThemeProviderProps) {
  const [theme, setTheme] = createSignal(props.initial)

  return (
    <ThemeContext.Provider value={{ theme }}>
      <div className="island-theme" data-theme={theme()}>
        <button
          className="btn island-theme-toggle"
          onClick={() => setTheme(t => (t === 'dark' ? 'light' : 'dark'))}
        >
          Toggle theme
        </button>
        {props.children}
      </div>
    </ThemeContext.Provider>
  )
}

/** A consumer the server component places inside the provider. */
export function IslandThemeLabel() {
  const ctx = useContext(ThemeContext)

  return <p className="island-theme-label">theme: {ctx.theme()}</p>
}
