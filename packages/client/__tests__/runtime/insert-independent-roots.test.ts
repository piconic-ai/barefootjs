/**
 * The first hydration pass of a conditional rebuilds what the server rendered
 * (spec/scope-ids.md "Ownership across units"). A child the server rendered as an
 * independent root (another unit than its host: no `bf-h`, its own `bf-r`) is not
 * the host's to rebuild: the host's template call for it must take the server's
 * node, and no other call may.
 *
 * Which call a node belongs to is written on it by the server (`bf-call`, the id
 * the host would have given the call) and derived by the client from the same two
 * facts (the host's scope id and the call's slot), so two calls of one component
 * in one conditional — one hosted, one independent — are told apart in either order.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { insert } from '../../src/runtime/insert'
import { renderChild } from '../../src/runtime/component'
import { hydrate } from '../../src/runtime/hydrate'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
  hydrate('IndependentRootsCounter', {
    name: 'IndependentRootsCounter',
    init: () => {},
    template: () => '<button class="count">0</button>',
  })
})

beforeEach(() => {
  document.body.innerHTML = ''
})

const child = (slot: string): string => renderChild('IndependentRootsCounter', {}, undefined, slot)
const held = (inner: string): string => `<div class="held" data-bf-permanent="held">${inner}</div>`

/** What the server renders for a call that kept its host. */
const hostedAt = (slot: string): string =>
  `<button class="count hosted" bf-s="IndependentRootsCounter_h_${slot}" bf-h="Host_t1" bf-m="${slot}">0</button>`
/** What the server renders for a call in another unit: no host link, the call written down. */
const independentAt = (slot: string): string =>
  `<button class="count independent" bf-s="IndependentRootsCounter_i~held" bf-r bf-call="Host_t1_${slot}">0</button>`

const never = { template: () => '', bindEvents: () => {} }

function openFragment(served: string, branch: () => string): { scope: Element; independent: Element } {
  document.body.innerHTML = `<div bf-s="Host_t1" bf-r><!--bf-cond-start:s0-->${served}<!--bf-cond-end:s0--></div>`
  const scope = document.querySelector('[bf-s="Host_t1"]')!
  const independent = scope.querySelector('.independent')!
  insert(scope, 's0', () => true, {
    template: () => `<!--bf-cond-start:s0-->${branch()}<!--bf-cond-end:s0-->`,
    bindEvents: () => {},
  }, never)
  return { scope, independent }
}

describe('the first pass of a fragment conditional', () => {
  test('the hosted call first: the independent root stays at its own call', () => {
    const { scope, independent } = openFragment(
      hostedAt('s1') + held(independentAt('s2')),
      () => child('s1') + held(child('s2')),
    )
    expect(scope.querySelector('.held .count')).toBe(independent)
    expect(independent.hasAttribute('bf-h')).toBe(false)
    expect(scope.querySelectorAll('.count').length).toBe(2)
    expect(scope.querySelectorAll('.count[bf-h]').length).toBe(1)
    expect(scope.querySelector('.held .count[bf-h]')).toBeNull()
    // The rebuilt call is the host's: slot s1 of Host_t1.
    expect(scope.querySelector('.count[bf-h]')!.getAttribute('bf-m')).toBe('s1')
  })

  test('the independent call first: the independent root stays at its own call', () => {
    const { scope, independent } = openFragment(
      held(independentAt('s1')) + hostedAt('s2'),
      () => held(child('s1')) + child('s2'),
    )
    expect(scope.querySelector('.held .count')).toBe(independent)
    expect(independent.hasAttribute('bf-h')).toBe(false)
    expect(scope.querySelectorAll('.count[bf-h]').length).toBe(1)
    expect(scope.querySelector('.held .count[bf-h]')).toBeNull()
    expect(scope.querySelector('.count[bf-h]')!.getAttribute('bf-m')).toBe('s2')
  })

  test('a call that crossed no unit is rebuilt as the host\'s own even when an independent root of the same component is served', () => {
    const { scope, independent } = openFragment(
      held(independentAt('s2')),
      () => child('s1') + held(child('s2')),
    )
    expect(scope.querySelector('.held .count')).toBe(independent)
    const hosted = scope.querySelectorAll('.count[bf-h]')
    expect(hosted.length).toBe(1)
    expect(hosted[0].getAttribute('bf-m')).toBe('s1')
  })
})

describe('the first pass of a fragment conditional holding the rows of a keyed loop', () => {
  const row = (key: string): string =>
    `<button class="count independent" bf-s="IndependentRootsCounter_${key}~${key}" bf-r bf-call="Host_t1_s1" data-key="${key}">0</button>`
  const rowCall = (key: string): string => renderChild('IndependentRootsCounter', {}, key, 's1', true)

  test('rows share one call site and keep their own nodes, told apart by key', () => {
    // The rows are rendered in the reverse order of the server's, so only the key can tell them apart.
    const { scope } = openFragment(row('a') + row('b'), () => rowCall('b') + rowCall('a'))
    const [first, second] = Array.from(scope.querySelectorAll('.count'))
    expect(first.getAttribute('data-key')).toBe('b')
    expect(second.getAttribute('data-key')).toBe('a')
    expect(scope.querySelectorAll('.count[bf-h]').length).toBe(0)
    expect(scope.querySelectorAll('.count[bf-r]').length).toBe(2)
  })

  test('a row the server did not render is rebuilt', () => {
    const { scope } = openFragment(row('a'), () => rowCall('a') + rowCall('c'))
    const rows = Array.from(scope.querySelectorAll('.count'))
    expect(rows.length).toBe(2)
    expect(rows[0].hasAttribute('bf-r')).toBe(true)
    expect(rows[1].getAttribute('data-key')).toBe('c')
  })
})

describe('the first pass of an element conditional', () => {
  const element = (cls: string, inner: string): string => `<div bf-c="s0" class="${cls}">${inner}</div>`

  function openElement(serverClass: string, branchClass: string): { scope: Element; independent: Element; served: Element } {
    document.body.innerHTML = `<div bf-s="Host_t1" bf-r>${element(serverClass, hostedAt('s1') + held(independentAt('s2')))}</div>`
    const scope = document.querySelector('[bf-s="Host_t1"]')!
    const independent = scope.querySelector('.independent')!
    const served = scope.querySelector('[bf-c="s0"]')!
    insert(scope, 's0', () => true, {
      template: () => element(branchClass, child('s1') + held(child('s2'))),
      bindEvents: () => {},
    }, never)
    return { scope, independent, served }
  }

  test('a rebuilt element keeps the independent root it contained, at its own call', () => {
    const { scope, independent, served } = openElement('server', 'client')
    expect(scope.querySelector('[bf-c="s0"]')).not.toBe(served)
    expect(scope.querySelector('[bf-c="s0"]')!.className).toBe('client')
    expect(scope.querySelector('.held .count')).toBe(independent)
    expect(independent.hasAttribute('bf-h')).toBe(false)
    expect(scope.querySelectorAll('.count[bf-h]').length).toBe(1)
    expect(scope.querySelector('.held .count[bf-h]')).toBeNull()
  })

  test('an element that already matches is left in place, with the independent root in it', () => {
    const { scope, independent, served } = openElement('same', 'same')
    expect(scope.querySelector('[bf-c="s0"]')).toBe(served)
    expect(scope.querySelector('.held .count')).toBe(independent)
  })
})
