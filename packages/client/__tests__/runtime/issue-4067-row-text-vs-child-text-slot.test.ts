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
