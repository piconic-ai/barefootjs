/**
 * A `data-bf-permanent` child scope survives its parent's disposal once a
 * router has moved its live node out of the parent's subtree.
 *
 * The child's effects are owned through its parent (it is mounted by the
 * parent's `initChild`). A router keeps the live node by moving it into the
 * incoming content and then disposes the outgoing content, parent included.
 * Without its own detachable root the moved node would stay on the page with
 * every effect stopped.
 */
import { test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { createSignal, createEffect, onCleanup } from '../../src/reactive'
import { hydrate, rehydrateScope, disposeScope, flushHydration } from '../../src/runtime/hydrate'
import { initChild, upsertChild } from '../../src/runtime/registry'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

beforeEach(() => {
  document.body.innerHTML = ''
})

const [tick, setTick] = createSignal(0)
const cleanups: string[] = []

hydrate('PChild', {
  name: 'PChild',
  init: (scope) => {
    createEffect(() => {
      scope.textContent = String(tick())
    })
    onCleanup(() => cleanups.push(scope.getAttribute('bf-s')!))
  },
})
hydrate('PParent', {
  name: 'PParent',
  init: (scope) => {
    initChild('PChild', scope.querySelector('[bf-h]'), {})
  },
})
flushHydration()

function mount(child: string): { region: HTMLElement; parent: Element; child: Element } {
  const region = document.createElement('main')
  region.innerHTML = `<div bf-s="PParent_a">${child}</div>`
  document.body.appendChild(region)
  rehydrateScope(region)
  return { region, parent: region.firstElementChild!, child: region.querySelector('[bf-h]')! }
}

/** What a router does: move the kept node into new content, dispose the old. */
function swapKeeping(region: HTMLElement, kept: Element): void {
  const outgoing = document.createElement('main')
  while (region.firstChild) outgoing.append(region.firstChild)
  const incoming = document.createElement('div')
  incoming.append(kept)
  region.append(incoming)
  disposeScope(outgoing)
}

test('a moved permanent child keeps reacting after its parent is disposed', () => {
  setTick(0)
  const { region, child } = mount('<p bf-s="PChild_k" bf-h="PParent_a" bf-m="s0" data-bf-permanent="np"></p>')
  setTick(1)
  expect(child.textContent).toBe('1')

  swapKeeping(region, child)
  setTick(2)
  expect(child.textContent).toBe('2')

  // It is disposed once a later swap lets it go with the outgoing content.
  const outgoing = document.createElement('main')
  outgoing.append(child)
  disposeScope(outgoing)
  setTick(3)
  expect(child.textContent).toBe('2')
})

test('a permanent child that stays with its parent is disposed with it', () => {
  setTick(0)
  cleanups.length = 0
  const { region, child } = mount('<p bf-s="PChild_s" bf-h="PParent_a" bf-m="s0" data-bf-permanent="np"></p>')
  disposeScope(region)
  setTick(5)
  expect(child.textContent).toBe('0')
  expect(cleanups).toEqual(['PChild_s'])
})

test('an unmarked child stops with its parent, moved or not', () => {
  setTick(0)
  const { region, child } = mount('<p bf-s="PChild_u" bf-h="PParent_a" bf-m="s0"></p>')
  swapKeeping(region, child)
  setTick(7)
  expect(child.textContent).toBe('0')
})

test('a permanent child that is a comment-rooted wrapper\'s proxy: both roots are disposed', () => {
  // The wrapper renders no element of its own, so its proxy element is the
  // child's root, and both scopes keep a disposer keyed on that element.
  setTick(0)
  cleanups.length = 0
  let wrapperRuns = 0
  hydrate('PWrap', {
    name: 'PWrap',
    comment: true,
    init: (scope) => {
      createEffect(() => {
        tick()
        wrapperRuns += 1
      })
      initChild('PChild', scope, {})
    },
  })
  flushHydration()
  const region = document.createElement('main')
  region.innerHTML =
    '<!--bf-scope:PWrap_w--><p bf-s="PChild_w" bf-h="PWrap_w" bf-m="s0" data-bf-permanent="np"></p>'
  document.body.appendChild(region)
  rehydrateScope(region)
  const child = region.querySelector('p')!
  setTick(1)
  expect(child.textContent).toBe('1')
  const runs = wrapperRuns

  disposeScope(region)
  setTick(2)
  expect(child.textContent).toBe('1') // the child's root is gone
  expect(wrapperRuns).toBe(runs) // and so is the wrapper's
  expect(cleanups).toEqual(['PChild_w']) // the child's cleanup ran once
})

test('a permanent child the client materializes from a placeholder survives a swap too', () => {
  setTick(0)
  hydrate('PCsrChild', {
    name: 'PCsrChild',
    init: (scope) => {
      createEffect(() => {
        scope.textContent = String(tick())
      })
    },
    template: () => '<p data-bf-permanent="csr"></p>',
  })
  hydrate('PCsrParent', {
    name: 'PCsrParent',
    init: (scope) => {
      upsertChild(scope, 'PCsrChild', 's0', {})
    },
  })
  flushHydration()
  const region = document.createElement('main')
  region.innerHTML = '<div bf-s="PCsrParent_a"><span data-bf-ph="s0"></span></div>'
  document.body.appendChild(region)
  rehydrateScope(region)
  const child = region.querySelector('[data-bf-permanent]')!
  expect(child.hasAttribute('bf-h')).toBe(true)
  setTick(1)
  expect(child.textContent).toBe('1')

  swapKeeping(region, child)
  setTick(2)
  expect(child.textContent).toBe('2')

  const outgoing = document.createElement('main')
  outgoing.append(child)
  disposeScope(outgoing)
  setTick(3)
  expect(child.textContent).toBe('2')
})

test('a permanent child mounted through a wrapper whose root is its placeholder survives a swap', () => {
  // The wrapper renders nothing but the child's placeholder, so the child
  // replaces the wrapper's own root: no host element is left to point at.
  // Ownership is read from the reactive owner chain instead.
  setTick(0)
  let leafCleanups = 0
  hydrate('PLeaf', {
    name: 'PLeaf',
    init: (scope) => {
      createEffect(() => {
        scope.textContent = String(tick())
      })
      onCleanup(() => {
        leafCleanups += 1
      })
    },
    template: () => '<p data-bf-permanent="leaf"></p>',
  })
  hydrate('PRootWrap', {
    name: 'PRootWrap',
    comment: true,
    init: (scope) => {
      upsertChild(scope, 'PLeaf', 's0', {})
    },
    template: () => '<div data-bf-ph="s0"></div>',
  })
  hydrate('PIsland', {
    name: 'PIsland',
    init: (scope) => {
      upsertChild(scope, 'PRootWrap', 'w0', {})
    },
  })
  flushHydration()
  const region = document.createElement('main')
  region.innerHTML = '<div bf-s="PIsland_a"><span data-bf-ph="w0"></span></div>'
  document.body.appendChild(region)
  rehydrateScope(region)
  const leaf = region.querySelector('[data-bf-permanent="leaf"]')!
  setTick(1)
  expect(leaf.textContent).toBe('1')

  swapKeeping(region, leaf)
  setTick(2)
  expect(leaf.textContent).toBe('2')
  expect(leafCleanups).toBe(0)

  const outgoing = document.createElement('main')
  outgoing.append(leaf)
  disposeScope(outgoing)
  setTick(3)
  expect(leaf.textContent).toBe('2')
  expect(leafCleanups).toBe(1)

  // Reinserted later, the same element can be initialized again.
  const again = document.createElement('main')
  again.append(leaf)
  document.body.appendChild(again)
  rehydrateScope(again)
  setTick(4)
  expect(leaf.textContent).toBe('4')
})

test('every root a re-run init makes on one permanent element is disposed', () => {
  // A top-level reconcile (`upsertChild`) re-runs `init` on the same element.
  setTick(0)
  cleanups.length = 0
  const box = document.createElement('section')
  box.innerHTML = '<p bf-s="PChild_r" data-bf-permanent="re"></p>'
  document.body.appendChild(box)
  const el = box.firstElementChild!
  initChild('PChild', el, {})
  initChild('PChild', el, {})
  setTick(1)
  expect(el.textContent).toBe('1')

  disposeScope(box)
  el.textContent = 'stopped'
  setTick(2)
  expect(el.textContent).toBe('stopped') // neither root's effect reacts
  expect(cleanups).toEqual(['PChild_r', 'PChild_r'])
})

test('a permanent child disposed with its parent (parent first) is initialized again when reinserted', () => {
  // Its parent's disposal reaches the child's root before the disposal walk
  // reaches the child element; the element must still be released for a
  // later `rehydrateScope`.
  setTick(0)
  hydrate('PLeaf2', {
    name: 'PLeaf2',
    init: (scope) => {
      createEffect(() => {
        scope.textContent = String(tick())
      })
    },
    template: () => '<p data-bf-permanent="leaf2"></p>',
  })
  // As above, a wrapper whose root is the leaf's placeholder leaves the leaf
  // without `bf-h`, so `rehydrateScope` is its only way back.
  hydrate('PRootWrap2', {
    name: 'PRootWrap2',
    comment: true,
    init: (scope) => {
      upsertChild(scope, 'PLeaf2', 's0', {})
    },
    template: () => '<div data-bf-ph="s0"></div>',
  })
  hydrate('PIsland2', {
    name: 'PIsland2',
    init: (scope) => {
      upsertChild(scope, 'PRootWrap2', 'w0', {})
    },
  })
  flushHydration()
  const region = document.createElement('main')
  region.innerHTML = '<div bf-s="PIsland2_a"><span data-bf-ph="w0"></span></div>'
  document.body.appendChild(region)
  rehydrateScope(region)
  const leaf = region.querySelector('[data-bf-permanent="leaf2"]')!
  setTick(1)
  expect(leaf.textContent).toBe('1')

  disposeScope(region)
  setTick(2)
  expect(leaf.textContent).toBe('1')

  const again = document.createElement('main')
  again.append(leaf)
  document.body.appendChild(again)
  rehydrateScope(again)
  setTick(3)
  expect(leaf.textContent).toBe('3')
})
