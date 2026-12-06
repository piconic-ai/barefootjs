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
import { initChild } from '../../src/runtime/registry'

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
