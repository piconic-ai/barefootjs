/**
 * BarefootJS Compiler - analyzeComponent Tests
 */

import { describe, test, expect } from 'bun:test'
import { analyzeComponent } from '../analyzer'

describe('analyzeComponent', () => {
  test('extracts signals', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const [count, setCount] = createSignal(0)
          return <div>{count()}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.componentName).toBe('Counter')
    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('count')
    expect(ctx.signals[0].setter).toBe('setCount')
    expect(ctx.signals[0].initialValue).toBe('0')
    expect(ctx.hasUseClientDirective).toBe(true)
  })

  test('extracts props', () => {
    const source = `
        'use client'

        interface CounterProps {
          initial?: number
        }

        export function Counter({ initial = 0 }: CounterProps) {
          return <div>{initial}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.componentName).toBe('Counter')
    expect(ctx.propsParams).toHaveLength(1)
    expect(ctx.propsParams[0].name).toBe('initial')
    expect(ctx.propsParams[0].defaultValue).toBe('0')
    expect(ctx.typeDefinitions).toHaveLength(1)
    expect(ctx.typeDefinitions[0].name).toBe('CounterProps')
  })

  test('records string-literal union members in any quoting or layout (#3542)', () => {
    const source = `
        export type Mode =
          | 'light'
          | 'dark'
        type Tone = "warm" | "cool"
        type One = ('only')
        type Paren = 'a' | ('b')
        type Nested = (('x') | ('y' | 'z'))
        type Size = 'auto' | number
        type ParenMixed = 'a' | (1)
        type Point = { x: number }

        export function Shapes(props: { mode: Mode; tone: Tone; one: One; paren: Paren; nested: Nested; size: Size; parenMixed: ParenMixed; point: Point }) {
          return <div>{props.mode}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Shapes.tsx')
    const members = Object.fromEntries(ctx.typeDefinitions.map(td => [td.name, td.stringLiteralUnion]))

    expect(members).toEqual({
      Mode: ['light', 'dark'],
      Tone: ['warm', 'cool'],
      One: ['only'],
      Paren: ['a', 'b'],
      Nested: ['x', 'y', 'z'],
      Size: undefined,
      ParenMixed: undefined,
      Point: undefined,
    })
  })

  test('extracts memos', () => {
    const source = `
        'use client'
        import { createSignal, createMemo } from '@barefootjs/client'

        export function Counter() {
          const [count, setCount] = createSignal(0)
          const doubled = createMemo(() => count() * 2)
          return <div>{doubled()}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.memos).toHaveLength(1)
    expect(ctx.memos[0].name).toBe('doubled')
    expect(ctx.memos[0].computation).toBe('() => count() * 2')
  })

  test('does not collect variables from nested function declarations', () => {
    const source = `
        'use client'

        export function FilterList() {
          const topLevelConst = 'visible'

          function getInitialFilter() {
            const hash = window.location.hash
            return hash ? hash.slice(1) : 'all'
          }

          return <div>{topLevelConst}</div>
        }
      `

    const ctx = analyzeComponent(source, 'FilterList.tsx')

    // Should collect top-level const
    expect(ctx.localConstants.some((c) => c.name === 'topLevelConst')).toBe(
      true
    )
    // Should NOT collect variables from nested function declaration
    expect(ctx.localConstants.some((c) => c.name === 'hash')).toBe(false)
  })

  test('ternary constant has valueBranches', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'

      export function Demo() {
        const [active, setActive] = createSignal(false)
        const cls = active() ? 'a b' : 'c d'
        return <div className={cls}></div>
      }
    `

    const ctx = analyzeComponent(source, 'test.tsx')
    const cls = ctx.localConstants.find(c => c.name === 'cls')
    expect(cls).toBeDefined()
    expect(cls!.valueBranches).toEqual(["'a b'", "'c d'"])
  })

  test('nested ternary constant has flattened valueBranches', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'

      export function Demo() {
        const [state, setState] = createSignal(0)
        const cls = state() === 0 ? 'a' : state() === 1 ? 'b' : 'c'
        return <div className={cls}></div>
      }
    `

    const ctx = analyzeComponent(source, 'test.tsx')
    const cls = ctx.localConstants.find(c => c.name === 'cls')
    expect(cls).toBeDefined()
    expect(cls!.valueBranches).toEqual(["'a'", "'b'", "'c'"])
  })

  test('non-ternary constant has no valueBranches', () => {
    const source = `
      'use client'

      export function Demo() {
        const cls = 'hello world'
        return <div className={cls}></div>
      }
    `

    const ctx = analyzeComponent(source, 'test.tsx')
    const cls = ctx.localConstants.find(c => c.name === 'cls')
    expect(cls).toBeDefined()
    expect(cls!.valueBranches).toBeUndefined()
  })

  test('export { X } named export syntax sets isExported', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'

      const MY_CONST = 42

      export { MY_CONST }

      export function Widget() {
        const [val, setVal] = createSignal(0)
        return <div>{MY_CONST}</div>
      }
    `
    const ctx = analyzeComponent(source, 'Widget.tsx')
    const constInfo = ctx.localConstants.find(c => c.name === 'MY_CONST')
    expect(constInfo).toBeDefined()
    expect(constInfo!.isExported).toBe(true)
  })

  test('isExported flag for export const, internal const, and export let', () => {
    const source = `
      'use client'
      import { createSignal } from '@barefootjs/client'

      export const EXPORTED_A = 'aaa'
      const INTERNAL_B = 'bbb'
      export let EXPORTED_C = 100

      export function MyComponent() {
        const [val, setVal] = createSignal(0)
        return <div />
      }
    `
    const ctx = analyzeComponent(source, 'Test.tsx')

    const a = ctx.localConstants.find(c => c.name === 'EXPORTED_A')
    expect(a).toBeDefined()
    expect(a!.isExported).toBe(true)
    expect(a!.declarationKind).toBe('const')

    const b = ctx.localConstants.find(c => c.name === 'INTERNAL_B')
    expect(b).toBeDefined()
    expect(b!.isExported).toBeFalsy()

    const c = ctx.localConstants.find(c => c.name === 'EXPORTED_C')
    expect(c).toBeDefined()
    expect(c!.isExported).toBe(true)
    expect(c!.declarationKind).toBe('let')
  })

  test('let without initializer is captured', () => {
    const source = `
      'use client'
      import { createSignal, createEffect, onCleanup } from '@barefootjs/client'

      type ApiType = { scrollPrev: () => void }

      export function Carousel() {
        let emblaApi: ApiType | undefined
        const [canScrollPrev, setCanScrollPrev] = createSignal(false)

        createEffect(() => {
          if (emblaApi) {
            setCanScrollPrev(true)
          }
        })

        return <div>{canScrollPrev() ? 'yes' : 'no'}</div>
      }
    `

    const ctx = analyzeComponent(source, 'Carousel.tsx')
    const letConstant = ctx.localConstants.find(c => c.name === 'emblaApi')
    expect(letConstant).toBeDefined()
    expect(letConstant!.declarationKind).toBe('let')
    expect(letConstant!.value).toBeUndefined()
  })

  test('extracts signal with getter only (no setter)', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function ReadOnlyList() {
          const [items] = createSignal([1, 2, 3])
          return <div>{items().length}</div>
        }
      `

    const ctx = analyzeComponent(source, 'ReadOnlyList.tsx')

    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('items')
    expect(ctx.signals[0].setter).toBeNull()
    expect(ctx.signals[0].initialValue).toBe('[1, 2, 3]')
  })

  test('extracts signal via direct index access: const count = createSignal(0)[0]', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const count = createSignal(0)[0]
          return <div>{count()}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('count')
    expect(ctx.signals[0].setter).toBeNull()
    expect(ctx.signals[0].initialValue).toBe('0')
  })

  test('extracts signal via direct setter-only index access: const setCount = createSignal(0)[1]', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const setCount = createSignal(0)[1]
          setCount(1)
          return <div>no getter</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].setter).toBe('setCount')
    expect(ctx.signals[0].getter.startsWith('__bf_unused_getter_')).toBe(true)
    expect(ctx.signals[0].initialValue).toBe('0')
  })

  test('extracts signal via late extraction: const s = createSignal(0); const v = s[0]', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const s = createSignal(0)
          const v = s[0]
          return <div>{v()}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('v')
    expect(ctx.signals[0].setter).toBeNull()
    expect(ctx.signals[0].initialValue).toBe('0')
  })

  test('extracts signal via late extraction with both getter and setter', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const s = createSignal(0)
          const count = s[0]
          const setCount = s[1]
          return <button onClick={() => setCount(count() + 1)}>{count()}</button>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('count')
    expect(ctx.signals[0].setter).toBe('setCount')
    expect(ctx.signals[0].initialValue).toBe('0')
  })

  test('preserves type argument across index-access patterns', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const count = createSignal<number>(0)[0]
          return <div>{count()}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('count')
    expect(ctx.signals[0].type.kind).toBe('primitive')
    if (ctx.signals[0].type.kind === 'primitive') {
      expect(ctx.signals[0].type.primitive).toBe('number')
    }
  })

  test('does not confuse unrelated tuple-like access with signals', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Things() {
          const [count, setCount] = createSignal(0)
          const items = [1, 2, 3]
          const first = items[0]
          return <div>{count()} {first}</div>
        }
      `

    const ctx = analyzeComponent(source, 'Things.tsx')

    // Only one signal (the destructured one) — `items` is an array literal,
    // not a createSignal tuple, so items[0] must not become a signal.
    expect(ctx.signals).toHaveLength(1)
    expect(ctx.signals[0].getter).toBe('count')
  })

  test('detects export default function pattern', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export default function Counter() {
          const [count, setCount] = createSignal(0)
          return <button onClick={() => setCount(count() + 1)}>{count()}</button>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.componentName).toBe('Counter')
    expect(ctx.hasDefaultExport).toBe(true)
  })

  test('detects export default ComponentName pattern', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        function Counter() {
          const [count, setCount] = createSignal(0)
          return <button onClick={() => setCount(count() + 1)}>{count()}</button>
        }
        export default Counter
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.componentName).toBe('Counter')
    expect(ctx.hasDefaultExport).toBe(true)
  })

  test('hasDefaultExport is false when no default export', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        export function Counter() {
          const [count, setCount] = createSignal(0)
          return <button onClick={() => setCount(count() + 1)}>{count()}</button>
        }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.componentName).toBe('Counter')
    expect(ctx.hasDefaultExport).toBe(false)
  })

  test('hasDefaultExport is false with named export only', () => {
    const source = `
        'use client'
        import { createSignal } from '@barefootjs/client'

        function Counter() {
          const [count, setCount] = createSignal(0)
          return <button onClick={() => setCount(count() + 1)}>{count()}</button>
        }
        export { Counter }
      `

    const ctx = analyzeComponent(source, 'Counter.tsx')

    expect(ctx.componentName).toBe('Counter')
    expect(ctx.hasDefaultExport).toBe(false)
  })

  describe('browser-only APIs require "use client"', () => {
    const apis: Array<{ name: string; usage: string }> = [
      {
        name: 'useContext',
        usage: 'const v = useContext(Ctx)',
      },
      {
        name: 'provideContext',
        usage: 'provideContext(Ctx, 1)',
      },
      {
        name: 'createPortal',
        usage: 'createPortal("<div/>", document.body)',
      },
    ]

    for (const { name, usage } of apis) {
      test(`${name} without "use client" is an error`, () => {
        const source = `
          import { ${name}, createContext } from '@barefootjs/client'
          const Ctx = createContext<number>(0)
          export function Comp() {
            ${usage}
            return <div />
          }
        `
        const ctx = analyzeComponent(source, 'Comp.tsx')
        const hasMissingUseClient = ctx.errors.some(e => e.code === 'BF001')
        expect(hasMissingUseClient).toBe(true)
      })

      test(`${name} with "use client" passes`, () => {
        const source = `
          'use client'
          import { ${name}, createContext } from '@barefootjs/client'
          const Ctx = createContext<number>(0)
          export function Comp() {
            ${usage}
            return <div />
          }
        `
        const ctx = analyzeComponent(source, 'Comp.tsx')
        const hasMissingUseClient = ctx.errors.some(e => e.code === 'BF001')
        expect(hasMissingUseClient).toBe(false)
      })
    }

    test('createContext alone does NOT require "use client"', () => {
      const source = `
        import { createContext } from '@barefootjs/client'
        export const Ctx = createContext<number>(0)
      `
      const ctx = analyzeComponent(source, 'ctx.ts')
      const hasMissingUseClient = ctx.errors.some(e => e.code === 'BF006')
      expect(hasMissingUseClient).toBe(false)
    })
  })
})

// #2040: complete, value-producing block-bodied memos are folded to a single
// `parsed` expression so adapters lower them through the expression path
// (retiring the per-idiom block recognizers). Idempotent reactive getter reads
// count as pure, so a guard read on several branches still folds.
describe('block-bodied memo → parsed fold (#2040)', () => {
  test('guard-and-return-const memo folds to a conditional `parsed`', () => {
    const source = `
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      const ALL = ['a', 'b']
      export function Tags() {
        const [sel, setSel] = createSignal<string | null>(null)
        const visible = createMemo(() => {
          const k = sel()
          if (!k) return ALL
          return ALL.filter(t => t === k)
        })
        return <ul>{visible().map(t => (<li key={t}>{t}</li>))}</ul>
      }
    `
    const ctx = analyzeComponent(source, 'Tags.tsx')
    const memo = ctx.memos.find(m => m.name === 'visible')
    expect(memo?.parsedBlockComplete).toBe(true)
    // `const k = sel(); if (!k) return ALL; return ALL.filter(...)` →
    // `!sel() ? ALL : ALL.filter(...)`. `sel()` (a signal read) inlined twice.
    expect(memo?.parsed?.kind).toBe('conditional')
    const cond = memo?.parsed as { kind: 'conditional'; test: any; consequent: any }
    expect(cond.test).toEqual({ kind: 'unary', op: '!', argument: { kind: 'call', optional: false, callee: { kind: 'identifier', name: 'sel' }, args: [] } })
    expect(cond.consequent).toEqual({ kind: 'identifier', name: 'ALL' })
  })

  test('imperative block-bodied memo leaves `parsed` unset', () => {
    const source = `
      'use client'
      import { createSignal, createMemo } from '@barefootjs/client'
      export function C() {
        const [n, setN] = createSignal(0)
        const total = createMemo(() => {
          let s = 0
          for (const x of [1, 2, 3]) s += x
          return s + n()
        })
        return <div>{total()}</div>
      }
    `
    const ctx = analyzeComponent(source, 'C.tsx')
    const memo = ctx.memos.find(m => m.name === 'total')
    // The `for` loop can't be represented → tolerant parser drops it →
    // parsedBlockComplete is false → no fold → parsed stays undefined.
    expect(memo?.parsed).toBeUndefined()
  })
})
