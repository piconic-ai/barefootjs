/**
 * #4067: a loop row's text slot must never resolve to a nested child
 * component's same-numbered `<!--bf:sN-->` marker.
 *
 * Slot ids are counted per component file, so a child rendered inside a
 * parent's loop row can carry a text slot with the same id as the row's own.
 * A loop row carries no `bf-s`, and `$t` used to skip its ownership check for
 * such a root, so the first marker in document order won, even inside the
 * child's subtree. `claimSlots`' marker scan already asked `isOwnedByScope`
 * for every root; `$t` now asks the same question (the text-slot twin of
 * #4058's conditional anchors).
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

beforeAll(() => {
  if (typeof window === 'undefined') {
    GlobalRegistrator.register()
  }
})

const { $t } = await import('../../src/runtime/query.ts')
const { claimSlots } = await import('../../src/runtime/claim-slots.ts')
const { commentScopeRegistry } = await import('../../src/runtime/scope.ts')

const childFirst =
  '<ul><li id="row">' +
  '<p bf-s="Child_abc" class="meta"><!--bf:s5-->author<!--/--></p>' +
  '<span class="title"><!--bf:s5-->title<!--/--></span>' +
  '</li></ul>'

function row(): Element {
  return document.getElementById('row')!
}

describe('$t: loop row text slot vs. nested child text slot with the same id (#4067)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('child first in DOM: the row\'s own marker is resolved', () => {
    document.body.innerHTML = childFirst
    const [text] = $t(row(), 's5')
    expect(text?.nodeValue).toBe('title')
  })

  test('child after the row\'s own marker: the row\'s own marker is still resolved', () => {
    document.body.innerHTML =
      '<ul><li id="row">' +
      '<span class="title"><!--bf:s5-->title<!--/--></span>' +
      '<p bf-s="Child_abc"><!--bf:s5-->author<!--/--></p>' +
      '</li></ul>'
    const [text] = $t(row(), 's5')
    expect(text?.nodeValue).toBe('title')
  })

  test('only the child has the id: nothing is resolved, the child\'s text is never written', () => {
    document.body.innerHTML =
      '<ul><li id="row"><p bf-s="Child_abc"><!--bf:s5-->author<!--/--></p></li></ul>'
    const [text] = $t(row(), 's5')
    expect(text).toBeNull()
  })

  test('a marker nested in plain elements of the row is still found', () => {
    document.body.innerHTML =
      '<ul><li id="row"><div><section><!--bf:s5-->deep<!--/--></section></div></li></ul>'
    const [text] = $t(row(), 's5')
    expect(text?.nodeValue).toBe('deep')
  })

  test('the child deeper than one level is skipped too', () => {
    document.body.innerHTML =
      '<ul><li id="row">' +
      '<div><p bf-s="Child_abc"><em><!--bf:s5-->author<!--/--></em></p></div>' +
      '<!--bf:s5-->title<!--/-->' +
      '</li></ul>'
    const [text] = $t(row(), 's5')
    expect(text?.nodeValue).toBe('title')
  })

  test('several ids in one call: each resolves to the row\'s own marker', () => {
    document.body.innerHTML =
      '<ul><li id="row">' +
      '<p bf-s="Child_abc"><!--bf:s1-->c1<!--/--><!--bf:s2-->c2<!--/--></p>' +
      '<!--bf:s1-->r1<!--/--><!--bf:s2-->r2<!--/-->' +
      '</li></ul>'
    const [a, b] = $t(row(), 's1', 's2')
    expect(a?.nodeValue).toBe('r1')
    expect(b?.nodeValue).toBe('r2')
  })

  test('a parent-owned (^) id inside the child is still found', () => {
    document.body.innerHTML =
      '<ul><li id="row"><p bf-s="Child_abc"><!--bf:^s5-->forwarded<!--/--></p></li></ul>'
    const [text] = $t(row(), '^s5')
    expect(text?.nodeValue).toBe('forwarded')
  })

  test('writing through the resolved node leaves the child untouched', () => {
    document.body.innerHTML = childFirst
    const [text] = $t(row(), 's5')
    text!.nodeValue = 'patched'
    expect(row().querySelector('.meta')!.innerHTML).toBe('<!--bf:s5-->author<!--/-->')
    expect(row().querySelector('.title')!.innerHTML).toBe('<!--bf:s5-->patched<!--/-->')
  })

  test('$t and claimSlots write to the same marker of a row', () => {
    document.body.innerHTML = childFirst
    const [text] = $t(row(), 's5')
    text!.nodeValue = 'patched'
    const viaT = row().innerHTML

    document.body.innerHTML = childFirst
    claimSlots(row(), [{ id: 's5', kind: 'text', path: [] }]).write('s5', 'patched')

    expect(viaT).toBe(row().innerHTML)
  })
})

// A fragment-root child has no `bf-s` element of its own: its range is the
// `<!--bf-scope:X-->` … `<!--bf-/scope:X-->` run among siblings, so an
// ancestor walk alone cannot see it. A closed range is skipped (the rule
// `findOwnedCondNode` applies to a conditional's anchors, #4058); an unclosed
// one (older SSR output) does not say where the child ends, so it is not.
const frag = (inner: string, id = 'Child_abc') => `<!--bf-scope:${id}-->${inner}<!--bf-/scope:${id}-->`
const own = '<span class="title"><!--bf:s5-->title<!--/--></span>'

/** Resolve `s5` with `$t` and with `claimSlots` on two fresh copies of `html`; write `patched` through each. */
function writeBoth(rootOpen: string, html: string): { viaT: string; viaClaim: string } {
  const mount = () => {
    document.body.innerHTML = `<ul>${rootOpen}${html}</li></ul>`
    return row()
  }
  const [text] = $t(mount(), 's5')
  if (text) text.nodeValue = 'patched'
  const viaT = row().innerHTML
  claimSlots(mount(), [{ id: 's5', kind: 'text', path: [] }]).write('s5', 'patched')
  return { viaT, viaClaim: row().innerHTML }
}

const roots: Array<[string, string]> = [
  ['a loop row (no bf-s)', '<li id="row">'],
  ['a component scope (bf-s)', '<li id="row" bf-s="Parent_1">'],
]

for (const [label, rootOpen] of roots) {
  describe(`fragment-root child range vs. the own text slot, on ${label} (#4067)`, () => {
    beforeEach(() => {
      document.body.innerHTML = ''
    })

    const cases: Array<[string, string, string]> = [
      ['closed range first', frag('<p><!--bf:s5-->author<!--/--></p>') + own, frag('<p><!--bf:s5-->author<!--/--></p>') + '<span class="title"><!--bf:s5-->patched<!--/--></span>'],
      ['marker directly at the range\'s top level', frag('<!--bf:s5-->author<!--/-->') + own, frag('<!--bf:s5-->author<!--/-->') + '<span class="title"><!--bf:s5-->patched<!--/--></span>'],
      ['two ranges first', frag('<!--bf:s5-->a<!--/-->', 'A_1') + frag('<p><!--bf:s5-->b<!--/--></p>', 'B_1') + own, frag('<!--bf:s5-->a<!--/-->', 'A_1') + frag('<p><!--bf:s5-->b<!--/--></p>', 'B_1') + '<span class="title"><!--bf:s5-->patched<!--/--></span>'],
      ['a nested fragment inside the range', frag(frag('<!--bf:s5-->inner<!--/-->', 'Inner_1') + '<!--bf:s5-->outer<!--/-->', 'Outer_1') + own, frag(frag('<!--bf:s5-->inner<!--/-->', 'Inner_1') + '<!--bf:s5-->outer<!--/-->', 'Outer_1') + '<span class="title"><!--bf:s5-->patched<!--/--></span>'],
      ['a range inside a plain element of the scope', `<div>${frag('<!--bf:s5-->author<!--/-->')}</div>${own}`, `<div>${frag('<!--bf:s5-->author<!--/-->')}</div><span class="title"><!--bf:s5-->patched<!--/--></span>`],
      ['a range inside a plain element, own marker in the same element after it', `<div>${frag('<!--bf:s5-->author<!--/-->')}<!--bf:s5-->title<!--/--></div>`, `<div>${frag('<!--bf:s5-->author<!--/-->')}<!--bf:s5-->patched<!--/--></div>`],
      ['the range after the own marker', own + frag('<!--bf:s5-->author<!--/-->'), '<span class="title"><!--bf:s5-->patched<!--/--></span>' + frag('<!--bf:s5-->author<!--/-->')],
      ['an unclosed (legacy) range does not hide the own later marker', '<!--bf-scope:Child_abc--><p>child</p>' + own, '<!--bf-scope:Child_abc--><p>child</p><span class="title"><!--bf:s5-->patched<!--/--></span>'],
    ]

    for (const [name, html, expected] of cases) {
      test(`${name}: $t and claimSlots write the own marker only`, () => {
        const { viaT, viaClaim } = writeBoth(rootOpen, html)
        expect(viaT).toBe(expected)
        expect(viaClaim).toBe(expected)
      })
    }

    test('only the closed range has the id: nothing is resolved', () => {
      document.body.innerHTML = `<ul>${rootOpen}${frag('<!--bf:s5-->author<!--/-->')}</li></ul>`
      expect($t(row(), 's5')[0]).toBeNull()
    })

    test('a parent-owned (^) id inside a closed range is still found', () => {
      document.body.innerHTML = `<ul>${rootOpen}${frag('<p><!--bf:^s5-->forwarded<!--/--></p>')}</li></ul>`
      expect($t(row(), '^s5')[0]?.nodeValue).toBe('forwarded')
      document.body.innerHTML = `<ul>${rootOpen}${frag('<p><!--bf:^s5-->forwarded<!--/--></p>')}</li></ul>`
      claimSlots(row(), [{ id: '^s5', kind: 'text', path: [] }]).write('^s5', 'patched')
      expect(row().innerHTML).toBe(frag('<p><!--bf:^s5-->patched<!--/--></p>'))
    })
  })
}

describe('fragment-root child range inside a comment-registered scope (#4067)', () => {
  test('the scope\'s own range is not taken for a child\'s; a nested closed range in it is skipped', () => {
    document.body.innerHTML =
      '<div bf-s="App_1"><!--bf-scope:Frag_1-->' +
      frag('<!--bf:s5-->author<!--/-->') +
      '<span><!--bf:s5-->own<!--/--></span><!--bf-/scope:Frag_1--></div>'
    const host = document.querySelector('[bf-s="App_1"]')!
    const proxy = document.createElement('div')
    commentScopeRegistry.set(proxy, { commentNode: host.firstChild as Comment, scopeId: 'Frag_1' })
    expect($t(proxy, 's5')[0]?.nodeValue).toBe('own')
  })
})

// A bare `createComponent()` mount runs `init` while the fragment root's
// nodes still sit in the returned DocumentFragment: the anchor has no
// parent element, and the scope's own opener must not be taken for a nested
// child's range (the second root's slot then resolved to nothing).
describe('fragment root\'s own range during a bare createComponent() mount (#4067)', () => {
  async function mount(id: string, template: string, resolve: (scope: Element) => void): Promise<string> {
    const { hydrate, createComponent } = await import('../../src/runtime/index.ts')
    hydrate(id, { init: resolve, template: () => template, comment: true, fragmentRoot: true } as never)
    const host = document.createElement('div')
    host.append(createComponent(id, {}) as Node)
    return host.innerHTML
  }
  const tpl = '<div>first</div><span><!--bf:s5-->own<!--/--></span>'

  test('$t resolves the later root\'s own marker inside init', async () => {
    let seen: string | null | undefined
    const html = await mount('Own4067T', tpl, scope => {
      const [text] = $t(scope, 's5')
      seen = text?.nodeValue
      if (text) text.nodeValue = 'patched'
    })
    expect(seen).toBe('own')
    expect(html).toContain('<span><!--bf:s5-->patched<!--/--></span>')
  })

  test('claimSlots writes the later root\'s own marker inside init', async () => {
    const html = await mount('Own4067C', tpl, scope => {
      claimSlots(scope, [{ id: 's5', kind: 'text', path: [] }]).write('s5', 'patched')
    })
    expect(html).toContain('<span><!--bf:s5-->patched<!--/--></span>')
  })

  test('a nested fragment child range in it is still skipped', async () => {
    const html = await mount('Own4067N', frag('<!--bf:s5-->author<!--/-->') + tpl, scope => {
      claimSlots(scope, [{ id: 's5', kind: 'text', path: [] }]).write('s5', 'patched')
    })
    expect(html).toContain(frag('<!--bf:s5-->author<!--/-->') + '<div>first</div><span><!--bf:s5-->patched<!--/--></span>')
  })
})
