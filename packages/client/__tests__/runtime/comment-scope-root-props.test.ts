/**
 * A fragment-rooted hydration root reads its props from the scope comment
 * (`<!--bf-scope:<id>|<json>-->`). The child marker `|h=<host>|m=<slot>`
 * sits between the id and the JSON, so it is read by position: a root whose
 * props hold the text `|h=` is still a root (#4100, where a `"use client"`
 * component under a server component became such a root).
 */
import { beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

beforeAll(() => {
  if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register()
})

describe('comment-scope root props', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('a root whose props JSON holds `|h=` hydrates with those props', async () => {
    const { hydrate } = await import('../../src/runtime/hydrate')

    document.body.innerHTML =
      `<section>` +
        `<!--bf-scope:CommentRootA_x1|{"label":"a|h=b|m=c"}-->` +
        `<button></button><i></i>` +
        `<!--bf-/scope:CommentRootA_x1-->` +
      `</section>`

    const seen: unknown[] = []
    hydrate('CommentRootA', { comment: true, init: (_el, props) => { seen.push(props) } })
    await Promise.resolve()

    expect(seen).toEqual([{ label: 'a|h=b|m=c' }])
  })

  test('`<` and `>` written as JSON escapes read back as the characters', async () => {
    const { hydrate } = await import('../../src/runtime/hydrate')

    document.body.innerHTML =
      `<section>` +
        `<!--bf-scope:CommentRootB_x1|{"label":"--\\u003e\\u003cb\\u003e"}-->` +
        `<button></button>` +
        `<!--bf-/scope:CommentRootB_x1-->` +
      `</section>`

    const seen: unknown[] = []
    hydrate('CommentRootB', { comment: true, init: (_el, props) => { seen.push(props) } })
    await Promise.resolve()

    expect(seen).toEqual([{ label: '--><b>' }])
  })

  test('a child comment scope (host segment after the id) is left to its parent', async () => {
    const { hydrate } = await import('../../src/runtime/hydrate')

    document.body.innerHTML =
      `<section>` +
        `<!--bf-scope:CommentRootC_x1_s0|h=Parent_x1|m=s0|{"label":"x"}-->` +
        `<button></button>` +
        `<!--bf-/scope:CommentRootC_x1_s0-->` +
      `</section>`

    let ran = 0
    hydrate('CommentRootC', { comment: true, init: () => { ran++ } })
    await Promise.resolve()

    expect(ran).toBe(0)
  })
})
