/**
 * Derived-state SSR for the Go adapter (PostList blocker, #1897 follow-up).
 *
 * Capability A: an object-returning block-body memo that derives from
 * `searchParams()` must compute a NON-nil `map[string]interface{}` in
 * `NewXxxProps`, so the template's `bf_get_exact .Params "sort"`
 * accesses resolve at execute time instead of reading a nil map.
 */
import { describe, test, expect } from 'bun:test'
import { compileJSX, type ComponentIR } from '@barefootjs/jsx'
import { GoTemplateAdapter } from '../adapter/go-template-adapter'

function generate(src: string) {
  const adapter = new GoTemplateAdapter()
  const result = compileJSX(src.trimStart(), 'T.tsx', { adapter, outputIR: true })
  const irFile = result.files.find(f => f.type === 'ir')
  if (!irFile) throw new Error('no IR')
  const ir = JSON.parse(irFile.content) as ComponentIR
  return { ...adapter.generate(ir), errors: result.errors }
}

describe('Capability A: object-returning searchParams memo → computed map field', () => {
  const SRC = `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
const SORT_KEYS = ['date', 'title', 'tag']
const asSortKey = (raw) => (SORT_KEYS.includes(raw) ? raw : 'date')
export function P() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { sort: asSortKey(sp.get('sort')), tag: sp.get('tag') ?? '' }
  })
  return (
    <div>
      <span>{params().sort}</span>
      <span>{params().tag}</span>
    </div>
  )
}
`

  test('NewProps computes the map instead of nil', () => {
    const { types } = generate(SRC)
    expect(types).not.toContain('Params: nil')
    expect(types).toContain('Params: map[string]interface{}{')
  })

  test('object keys are the source keys the template reads', () => {
    const { types } = generate(SRC)
    expect(types).toContain('"sort":')
    expect(types).toContain('"tag":')
  })

  test('searchParams().get is lowered to the SSR SearchParams field', () => {
    const { types } = generate(SRC)
    expect(types).toContain('in.SearchParams.Get("sort")')
    expect(types).toContain('in.SearchParams.Get("tag")')
  })

  test('module helper asSortKey is inlined with bf.Includes over the const array', () => {
    const { types } = generate(SRC)
    expect(types).toContain('bf.Includes([]string{"date", "title", "tag"}')
  })

  test('template reads the map by its source keys', () => {
    const { template } = generate(SRC)
    expect(template).toContain('bf_get_exact .Params "sort"')
    expect(template).toContain('bf_get_exact .Params "tag"')
  })

  // A ternary whose condition is string-valued (`sp.get('tag') ? … : …`) is
  // truthy in JS but `if "<string>"` does not compile in Go (#1941 review).
  test('refuses a string-valued ternary condition in an object-returning memo', () => {
    const src = `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function P() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { label: sp.get('tag') ? 'has' : 'none' }
  })
  return <div>{params().label}</div>
}
`
    const { types, errors } = generate(src)
    expect(errors).toContainEqual(expect.objectContaining({ code: 'BF101', severity: 'error' }))
    expect(types).not.toContain('Params: nil')
    // Must NOT emit a string as a Go bool condition.
    expect(types).not.toContain('if in.SearchParams.Get')
  })

  // A block with control flow (an early `return` inside an `if`, plus the final
  // return) requires executing the return branches in order (#1941 review).
  test('refuses an object-returning block-body memo with unsupported control flow', () => {
    const src = `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function P() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    if (sp.get('x')) return { sort: 'early' }
    return { sort: sp.get('sort') ?? '' }
  })
  return <div>{params().sort}</div>
}
`
    const { types, errors } = generate(src)
    expect(errors).toContainEqual(expect.objectContaining({ code: 'BF101', severity: 'error' }))
    expect(types).not.toContain('Params: nil')
    expect(types).not.toContain('Params: map[string]interface{}{')
  })
})

describe('Capability B: inline local pure helper calls at attribute call sites', () => {
  test('sortClass(k) inlines to a conditional, not a .SortClass method call', () => {
    const src = `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
const SORT_KEYS = ['date', 'title', 'tag']
const asSortKey = (raw) => (SORT_KEYS.includes(raw) ? raw : 'date')
export function P() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { sort: asSortKey(sp.get('sort')), tag: sp.get('tag') ?? '' }
  })
  const sortClass = (k) => (params().sort === k ? 'sort on' : 'sort')
  return <a className={sortClass('date')}>date</a>
}
`
    const { template } = generate(src)
    expect(template).not.toContain('.SortClass')
    // The inlined ternary lowers to the pipeline `bf_ternary` (#2335), not an
    // `{{if}}…{{end}}` fragment. `params().sort` is interface{} (a map value),
    // so `eq` coerces it via `bf_string` before comparing to the string literal.
    expect(template).toContain(
      'class="{{(bf_ternary (bf_eq (bf_string (bf_get_exact .Params "sort")) "date") "sort on" "sort")}}"',
    )
  })

  test('tagClass(t) inlines inside a loop, resolving the loop var and root memo', () => {
    const src = `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
export function P(props: { tags: string[] }) {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { tag: sp.get('tag') ?? '' }
  })
  const tagClass = (t) => (params().tag === t ? 'tag on' : 'tag')
  return <div>{props.tags.map((t) => <a key={t} className={tagClass(t)}>#{t}</a>)}</div>
}
`
    const { template } = generate(src)
    expect(template).not.toContain('.TagClass')
    // params() is a root memo (→ $.Params) and t is the loop var (→ .); the
    // inlined ternary lowers to the pipeline `bf_ternary` (#2335).
    expect(template).toContain('{{(bf_ternary (bf_eq (bf_get_exact $.Params "tag") .) "tag on" "tag")}}')
  })

  test('a helper that delegates to a non-URL-builder local helper is not inlined', () => {
    const src = `
'use client'
import { createSignal } from '@barefootjs/client'
export function P() {
  const [sig] = createSignal('x')
  const label = (k) => (sig() === k ? 'on' : 'off')
  const wrap = (k) => '[' + label(k) + ']'
  return <a className={wrap('y')}>x</a>
}
`
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(src.trimStart(), 'T.tsx', { adapter, outputIR: true })
    const irFile = result.files.find(f => f.type === 'ir')
    if (!irFile) throw new Error('no IR')
    adapter.generate(JSON.parse(irFile.content) as ComponentIR)
    // wrap delegates to label (a local helper) and isn't a URL builder → not
    // inlined. #2994: falling back to an (un-backed) `.Wrap` method-call
    // reference used to crash `html/template` at RENDER time with no
    // compile diagnostic — the generic `call()` fallback now refuses this
    // bare-name call loudly instead.
    expect(adapter.errors.some(e => e.code === 'BF101')).toBe(true)
  })

  // A compound argument must keep its precedence when spliced into the body —
  // `sig() === <param>` with arg `a ?? b` must not become `sig() === a ?? b`
  // (#1943 review). The substituted arg is parenthesized.
  test('compound call argument is parenthesized (precedence preserved)', () => {
    const src = `
'use client'
import { createSignal } from '@barefootjs/client'
export function P(props: { a?: string; b?: string }) {
  const [sig] = createSignal('x')
  const cls = (k) => (sig() === k ? 'on' : 'off')
  return <a className={cls(props.a ?? props.b)}>x</a>
}
`
    const { template } = generate(src)
    expect(template).not.toContain('.Cls')
    // The inlined ternary lowers to the pipeline `bf_ternary` (#2335), so the
    // test sits in `bf_ternary`'s first argument. `===` must stay the outer
    // operation there (`bf_eq .Sig …`). Without parenthesizing the arg,
    // `sig() === props.a ?? props.b` would bind as
    // `(sig() === props.a) ?? props.b` → a `bf_nullish`/`or`-rooted test. This
    // matches what a direct `sig() === (props.a ?? props.b)` lowers to.
    expect(template).toContain('(bf_ternary (bf_eq .Sig')
    expect(template).not.toContain('(bf_ternary (bf_nullish')
    expect(template).not.toContain('(bf_ternary (or')
  })

  // The splicer is scope-blind, so a helper whose body contains a nested
  // function is NOT inlined (avoids shadowing / param-position corruption) —
  // it falls back to the method-call form (#1943 review).
  test('helper with a nested function scope is not inlined', () => {
    const src = `
'use client'
import { createSignal } from '@barefootjs/client'
export function P(props: { xs: string[] }) {
  const [sig] = createSignal('x')
  const has = (k) => (props.xs.some((x) => x === k) ? 'on' : 'off')
  return <a className={has('y')}>x</a>
}
`
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(src.trimStart(), 'T.tsx', { adapter, outputIR: true })
    const irFile = result.files.find(f => f.type === 'ir')
    if (!irFile) throw new Error('no IR')
    adapter.generate(JSON.parse(irFile.content) as ComponentIR)
    // Not inlined. #2994: falling back to an (un-backed) `.Has` method-call
    // reference used to crash `html/template` at RENDER time with no
    // compile diagnostic — the generic `call()` fallback now refuses this
    // bare-name call loudly instead.
    expect(adapter.errors.some(e => e.code === 'BF101')).toBe(true)
  })
})

describe('Derived string-const → computed Go struct field (#1945)', () => {
  // The trailing-slash strip `(props.base ?? '').replace(/\/+$/, '')` lowers in
  // the `NewXxxProps` constructor to `strings.TrimRight`, and `base || '/'`
  // becomes a computed `Root` field referenced by the template. (The former
  // `URLSearchParams` href-builder recognizer that shared this fixture was
  // retired in #2042 once `queryHref` replaced it.)
  test('derived `root` const (trailing-slash strip) becomes a computed Root field', () => {
    const src = `
'use client'
export function P(props: { base: string }) {
  const base = (props.base ?? '').replace(/\\/+$/, '')
  const root = base || '/'
  return <a href={root}>home</a>
}
`
    const { types } = generate(src)
    expect(types).toContain('Root string `json:"-"`')
    expect(types).toContain(
      'Root: func() string { v := strings.TrimRight(in.Base, "/"); if v != "" { return v }; return "/" }(),',
    )
    expect(types).toContain('"strings"')
  })

  // A non-string derived const referenced by the template must not be emitted
  // as a `string` field with a non-string initializer (#1945 review).
  test('a numeric derived const is not emitted as a string field', () => {
    const src = `
'use client'
export function P(props: { count: number }) {
  const n = props.count + 1
  return <span>{n}</span>
}
`
    const { types } = generate(src)
    expect(types).not.toContain('N string')
  })

  // `||`/`??` evaluate to one operand, so a non-string left makes the result
  // non-string even when the right is a string literal (#1945 review).
  test('a `?? ""` over a non-string is not emitted as a string field', () => {
    const src = `
'use client'
export function P(props: { count: number }) {
  const c = props.count ?? ''
  return <span>{c}</span>
}
`
    const { types } = generate(src)
    expect(types).not.toContain('C string')
  })
})

describe('Derived string-const fields in a multi-component file (#3737)', () => {
  // `generateTypes(ir)` called on its own, after every component of the file
  // has rendered, used to take the derived consts of the LAST rendered
  // component: every other component lost its field.
  const SRC = `
export function Card(props: { base: string }) {
  const root = props.base.replace(/\\/+$/, '') || '/'
  return <a href={root}><Badge label={props.base} /></a>
}
function Badge(props: { label: string }) {
  const tag = props.label.replace(/\\/+$/, '') || 'none'
  return <em title={tag}>{tag}</em>
}
`
  function compile() {
    const adapter = new GoTemplateAdapter()
    const result = compileJSX(SRC.trimStart(), 'T.tsx', { adapter, outputIR: true })
    const irs = result.files.filter(f => f.type === 'ir').map(f => JSON.parse(f.content) as ComponentIR)
    const byName = (name: string) => {
      const ir = irs.find(i => i.metadata.componentName === name)
      if (!ir) throw new Error(`no IR for ${name}`)
      return ir
    }
    return { adapter, result, card: byName('Card'), badge: byName('Badge') }
  }

  test('the compiled types file carries each component its own field', () => {
    const types = compile().result.files.find(f => f.path.endsWith('.types'))?.content ?? ''
    expect(types).toContain('Root string `json:"-"`')
    expect(types).toContain('Tag string `json:"-"`')
  })

  test('a standalone generateTypes() reads the consts of the component it is given', () => {
    const { adapter, card, badge } = compile()
    // `Badge` rendered last; `Card` is asked first.
    const cardTypes = adapter.generateTypes(card) ?? ''
    expect(cardTypes).toContain('Root string `json:"-"`')
    expect(cardTypes).toContain('Root: func() string { v := strings.TrimRight(in.Base, "/"); if v != "" { return v }; return "/" }(),')
    expect(cardTypes).not.toContain('Tag string')
    const badgeTypes = adapter.generateTypes(badge) ?? ''
    expect(badgeTypes).toContain('Tag string `json:"-"`')
    expect(badgeTypes).not.toContain('Root string')
    // Asking again, in the other order, gives the same answer.
    expect(adapter.generateTypes(badge)).toBe(badgeTypes)
    expect(adapter.generateTypes(card)).toBe(cardTypes)
  })
})

describe('Capability D: array-memo .length → handler-filled loop slice count', () => {
  test('visible().length lowers to len .<Slice>, not the nil memo field', () => {
    const src = `
'use client'
import { createMemo, createSearchParams } from '@barefootjs/client'
import { Row } from './Row'
export function P(props: { items: { id: string }[] }) {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    const sp = searchParams()
    return { tag: sp.get('tag') ?? '' }
  })
  const visible = createMemo(() => {
    const { tag } = params()
    return props.items.filter((p) => !tag || p.id === tag)
  })
  return (
    <div>
      <span>{visible().length} / {props.items.length} shown</span>
      <ul>
        {visible().map((p) => (
          <Row key={p.id} id={p.id} />
        ))}
      </ul>
    </div>
  )
}
`
    const { template } = generate(src)
    expect(template).not.toContain('len .Visible')
    expect(template).not.toContain('bf_length .Visible')
    // The loop over visible() is handler-filled as `.Rows`; this is one of
    // the specialized ARRAY-only `.length` shapes (memo-backed loop slice
    // count) that stays on native `len` even after #2255 — see the
    // `member()` docstring on the generic `bf_length` fallback.
    expect(template).toContain('len .Rows')
    // props.items.length is the GENERIC (non-specialized) `.length`
    // fallback, which #2255 routed through `bf_length` (UTF-16-aware for
    // strings, and functionally equivalent to `len` for an array/slice —
    // both dispatch on the underlying value's shape).
    expect(template).toContain('bf_length .Items')
  })
})

describe('typed memo bodies parse from the type-stripped computation (#1976 review)', () => {
  const mk = (body: string) => `
"use client"
import { createSignal, createMemo } from '@barefootjs/client'
export function T() {
  const [count, setCount] = createSignal(3)
  const doubled = createMemo(() => ${body})
  return <div>{doubled()}</div>
}`

  // `MemoInfo.parsed` is parsed from the type-STRIPPED body (`ctx.getJS`), not
  // the raw source — otherwise TypeScript-only syntax (`as T`, `!`, satisfies)
  // would make `parseExpression` bail, `parsed` would be undefined, and the
  // adapter would lose the arithmetic shape it used to match on the stripped
  // `computation` (changing the SSR default).
  test('a TS-annotated memo body yields the same SSR as the untyped form', () => {
    const typed = generate(mk('(count() as number) * 2'))
    const untyped = generate(mk('count() * 2'))
    expect(typed.types).toContain('Doubled: bf.Number("3") * 2,')
    expect(typed.types).toBe(untyped.types)
  })
})

// #2040 PR-B: guard-and-return-const block memos lower via the analyzer fold
// (`MemoInfo.parsed`), with a tolerant `parsedBlock` fallback for blocks the
// fold refuses (so the SSR const bake never regresses vs. the old statement
// walker).
describe('Capability C: guard-const block memo via fold (#2040 PR-B)', () => {
  test('folded guard memo bakes the module-const array (not nil)', () => {
    const { types } = generate(`
"use client"
import { createSignal, createMemo } from "@barefootjs/client"
const ALL = ['a', 'b', 'c']
export function Tags() {
  const [sel, setSel] = createSignal<string | null>(null)
  const visible = createMemo(() => {
    const k = sel()
    if (!k) return ALL
    return ALL.filter(t => t === k)
  })
  return <ul>{visible().map(t => (<li key={t}>{t}</li>))}</ul>
}
`)
    expect(types).toContain(`[]interface{}{"a", "b", "c"}`)
  })

  test('guard memo with an impure tail binding still bakes the const (fallback path)', () => {
    // `const n = ext()` is impure (not a reactive getter) and used more than
    // once in the tail, so `foldBlockToExpr` refuses → `parsed` is unset. The
    // tolerant `parsedBlock` fallback must still bake `ALL`; otherwise the first
    // server render is an empty list (regression vs. main). (PR #2053 review #1)
    const { types } = generate(`
"use client"
import { createSignal, createMemo } from "@barefootjs/client"
const ALL = ['a', 'b', 'c']
function ext() { return 1 }
export function Tags() {
  const [sel, setSel] = createSignal<string | null>(null)
  const visible = createMemo(() => {
    const k = sel()
    const n = ext()
    if (!k) return ALL
    return ALL.filter(t => t.length === n).concat(ALL.slice(n))
  })
  return <ul>{visible().map(t => (<li key={t}>{t}</li>))}</ul>
}
`)
    expect(types).toContain(`[]interface{}{"a", "b", "c"}`)
  })

  test('early-return string-const block memo bakes the initial branch (#2040 scope)', () => {
    // `() => { if (vert()) return A; return B }` folds to `vert() ? A : B`; with
    // `vert` starting false the SSR value is B. Now lowered via the general
    // `memoInitialFromParsedBody` conditional path. (PR #2053 review #2)
    const { types } = generate(`
"use client"
import { createSignal, createMemo } from "@barefootjs/client"
const A = 'flex-col'
const B = 'flex'
export function Box() {
  const [vert, setVert] = createSignal(false)
  const cls = createMemo(() => {
    if (vert()) return A
    return B
  })
  return <div className={cls()}>x</div>
}
`)
    expect(types).toContain('"flex"')
  })
})

// #2040 PR-C: the object-returning searchParams memo lowers via the general
// fold (`foldBlockToExpr` with `searchParams` treated as a pure idempotent
// read), not a bespoke statement walk.
describe('Capability D: searchParams object memo via fold (#2040 PR-C)', () => {
  test('object memo using searchParams() directly (no const binding) lowers', () => {
    // The old statement walk required a `const sp = searchParams()` binding to
    // populate its env; the fold inlines any binding, so a direct
    // `searchParams().get('k')` in the returned object now lowers too.
    const { types } = generate(`
"use client"
import { createMemo, createSearchParams } from "@barefootjs/client"
export function PostList() {
  const [searchParams] = createSearchParams()
  const params = createMemo(() => {
    return { tag: searchParams().get('tag') ?? '' }
  })
  return <div>{params().tag}</div>
}
`)
    expect(types).toContain('map[string]interface{}{')
    expect(types).toContain('"tag":')
    expect(types).toContain('in.SearchParams.Get("tag")')
  })

  test('aliased env-signal getter still lowers (local-name oracle)', () => {
    const { types } = generate(`
"use client"
import { createMemo, createSearchParams } from "@barefootjs/client"
export function PostList() {
  const [sp] = createSearchParams()
  const params = createMemo(() => {
    const q = sp()
    return { tag: q.get('tag') ?? '' }
  })
  return <div>{params().tag}</div>
}
`)
    expect(types).toContain('in.SearchParams.Get("tag")')
  })
})
