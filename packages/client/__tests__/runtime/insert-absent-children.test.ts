/**
 * A fragment conditional whose branch reads a value `init` was not handed (the
 * caller's JSX `children`, which the server / parent template already rendered
 * between the markers) must keep that content on the first pass.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { createSignal } from '@barefootjs/client/reactive'
import { insert, type BranchConfig } from '../../src/runtime/insert'
import { __bfSlot } from '../../src/runtime/branch-slot'
import { GlobalRegistrator } from '@happy-dom/global-registrator'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

const range = (inner: string) => `<!--bf-cond-start:s0-->${inner}<!--bf-cond-end:s0-->`

function valueBranch(value: () => unknown, tail = ''): BranchConfig {
  return {
    template: () => {
      const slots: Node[] = []
      return { html: range(__bfSlot(value(), slots) + tail), slots }
    },
    bindEvents: () => {},
  }
}

const nullBranch: BranchConfig = {
  template: () => ({ html: range(''), slots: [] }),
  bindEvents: () => {},
}

function mount(served: string): Element {
  document.body.innerHTML = `<div bf-s="Box_test" bf="s1"><b>x</b>${range(served)}<i>y</i></div>`
  return document.body.firstElementChild!
}

const content = (inner: string) => `<b>x</b>${range(inner)}<i>y</i>`

describe('insert: first pass over content the branch cannot reproduce', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  test('keeps the rendered content, by identity', () => {
    const scope = mount('<span>hello</span> text')
    const span = scope.querySelector('span')
    insert(scope, 's0', () => true, valueBranch(() => undefined), nullBranch)
    expect(scope.innerHTML).toBe(content('<span>hello</span> text'))
    expect(scope.querySelector('span')).toBe(span)
  })

  test('replaces it when the branch also renders markup of its own', () => {
    const scope = mount('<span>hello</span><em></em>')
    insert(scope, 's0', () => true, valueBranch(() => undefined, '<em></em>'), nullBranch)
    expect(scope.innerHTML).toBe(content('<em></em>'))
  })

  test('replaces a mismatched server branch with a mixed client branch', () => {
    const scope = mount('<p>closed</p>')
    insert(scope, 's0', () => true, valueBranch(() => undefined, '<em></em>'), nullBranch)
    expect(scope.innerHTML).toBe(content('<em></em>'))
  })

  test('replaces it when the other branch renders content', () => {
    // `{open() ? props.children : 'closed'}`, served closed, mounted open.
    const scope = mount('closed')
    const closed: BranchConfig = { template: () => ({ html: range('closed'), slots: [] }), bindEvents: () => {} }
    insert(scope, 's0', () => true, valueBranch(() => undefined), closed)
    expect(scope.innerHTML).toBe(content(''))
  })

  test('an inactive branch that throws does not abort the mount', () => {
    // `{!props.payload ? props.children : JSON.parse(props.payload)}`, mounted with no payload.
    const scope = mount('closed')
    const closed: BranchConfig = {
      template: () => {
        throw new SyntaxError('Unexpected end of JSON input')
      },
      bindEvents: () => {},
    }
    insert(scope, 's0', () => true, valueBranch(() => undefined), closed)
    expect(scope.innerHTML).toBe(content(''))
  })

  test('replaces it when the other branch also reads an absent value', () => {
    const scope = mount('<span>footer</span>')
    insert(scope, 's0', () => true, valueBranch(() => undefined), valueBranch(() => undefined))
    expect(scope.innerHTML).toBe(content(''))
  })

  test('still fills a range that was rendered empty', () => {
    const scope = mount('')
    insert(scope, 's0', () => true, valueBranch(() => undefined, '<em></em>'), nullBranch)
    expect(scope.innerHTML).toBe(content('<em></em>'))
  })

  test('still clears the range when the selected branch renders nothing', () => {
    const scope = mount('<span>hello</span>')
    insert(scope, 's0', () => false, valueBranch(() => undefined), nullBranch)
    expect(scope.innerHTML).toBe(content(''))
  })

  test('still clears the range for a null value', () => {
    const scope = mount('<span>stale</span>')
    insert(scope, 's0', () => true, valueBranch(() => null), nullBranch)
    expect(scope.innerHTML).toBe(content(''))
  })

  test('a later close still removes the content', () => {
    const scope = mount('<span>hello</span>')
    const [open, setOpen] = createSignal(true)
    insert(scope, 's0', () => open(), valueBranch(() => undefined), nullBranch)
    setOpen(false)
    expect(scope.innerHTML).toBe(content(''))
  })
})
