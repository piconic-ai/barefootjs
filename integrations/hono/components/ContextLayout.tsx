'use client'

import { Region, createContext, createSignal, onMount, useContext } from '@barefootjs/client'

/**
 * A layout that wraps whatever page renders inside it, for the router e2e that
 * pins the scope-id contract (`e2e/blog-scope-ids.spec.ts`, spec/scope-ids.md
 * requirement 5): a page component is `<ContextLayout>…</ContextLayout>`, and a
 * navigation between two pages swaps the region and keeps this layout.
 *
 * Its state is shared with the page's children through context, not through
 * props: a child in the region is an independent root that may not be handed a
 * signal (spec/scope-ids.md, "Ownership across units").
 */
interface LevelContextValue {
  level: () => number
}

const LevelContext = createContext<LevelContextValue>({ level: () => -1 })

interface ContextLayoutProps {
  children?: unknown
}

export function ContextLayout(props: ContextLayoutProps) {
  const [level, setLevel] = createSignal(1)

  // The layout's own init runs once per document; a region swap must not run
  // it again. The e2e reads this count.
  onMount(() => {
    const w = window as unknown as { __ctxLayoutInits?: number }
    w.__ctxLayoutInits = (w.__ctxLayoutInits ?? 0) + 1
  })

  return (
    <LevelContext.Provider value={{ level }}>
      <div className="ctx-layout">
        <button className="ctx-bump" type="button" onClick={() => setLevel((n) => n + 1)}>
          bump <span className="v">{level()}</span>
        </button>
        <Region id="ctx-page">{props.children}</Region>
      </div>
    </LevelContext.Provider>
  )
}

/** A region child that reads the layout's state from context and keeps its own. */
export function LevelProbe() {
  const ctx = useContext(LevelContext)
  const [clicks, setClicks] = createSignal(0)

  return (
    <p className="ctx-probe">
      level <span className="ctx-level">{ctx.level()}</span>
      <button className="ctx-clicks" type="button" onClick={() => setClicks((n) => n + 1)}>
        clicks <span className="v">{clicks()}</span>
      </button>
    </p>
  )
}
