/**
 * A component that renders nothing is an empty comment scope pair
 * (spec/compiler.md "Empty scopes"). The server HTML here is hand-written:
 * no compiler emits the shape yet.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { createSignal, createRoot, createEffect, onCleanup } from '../../src/reactive'
import { createContext, provideContext, useContext, setCurrentScope } from '../../src/runtime/context'
import { hydrate, flushHydration, disposeScope, rehydrateScope } from '../../src/runtime/hydrate'
import { initChild, upsertChild, registerComponent } from '../../src/runtime/registry'
import { $c, childScopesBySlot } from '../../src/runtime/query'
import { ownScopeId, resolveScopeElement } from '../../src/runtime/scope'
import { mapArray } from '../../src/runtime/map-array'
import { createComponent, renderChild } from '../../src/runtime/component'
import { render } from '../../src/runtime/render'
import { registerTemplate } from '../../src/runtime/template'

beforeAll(() => {
  if (typeof window === 'undefined') GlobalRegistrator.register()
})

beforeEach(() => {
  document.body.innerHTML = ''
})

/** The server shape of a component that rendered nothing. */
function empty(id: string, host?: string, mount?: string): string {
  const slot = host ? `|h=${host}|m=${mount}` : ''
  return `<!--bf-scope:${id}${slot}--><!--bf-empty--><!--bf-/scope:${id}-->`
}

/** A wrapper's pair around its child's, each saying it rendered nothing. */
const WRAPPED_NOTHING = ['bf-scope', 'bf-empty', 'bf-scope', 'bf-empty', 'bf-/scope', 'bf-/scope']

/** The visible DOM: elements' text and the scope markers, in order. */
function shape(el: Element): string[] {
  return Array.from(el.childNodes).map(n =>
    n.nodeType === Node.COMMENT_NODE ? (n as Comment).nodeValue!.split('|')[0] : (n as Element).textContent!)
}

describe('hydration', () => {
  test('a root empty scope inits once and claims no other element', () => {
    const seen: Element[] = []
    const sibling: Element[] = []
    document.body.innerHTML =
      `<div>${empty('EmA_1')}<p bf-s="EmASib_1">sib</p></div>`
    hydrate('EmASib', { init: (el) => sibling.push(el) })
    hydrate('EmA', { init: (el) => seen.push(el) })
    flushHydration()
    rehydrateScope(document.body)

    expect(seen).toHaveLength(1)
    expect(seen[0].isConnected).toBe(false)
    expect(ownScopeId(seen[0])).toBe('EmA_1')
    expect(sibling).toHaveLength(1)
    expect(ownScopeId(sibling[0])).toBe('EmASib_1')
  })

  test('two empty children of one host are distinct and leave their siblings alone', () => {
    const inits: Array<[string | null, unknown]> = []
    registerComponent('EmB', (el, p) => inits.push([ownScopeId(el), p.n]))
    document.body.innerHTML =
      `<div bf-s="EmHost_s0">${empty('EmHost_s0_s0', 'EmHost_s0', 's0')}` +
      `${empty('EmHost_s0_s1', 'EmHost_s0', 's1')}<b bf-s="EmHost_s0_s2" bf-h="EmHost_s0" bf-m="s2">b</b></div>`
    const host = document.body.firstElementChild!

    const [a, b] = $c(host, 's0', 's1')
    initChild('EmB', a, { n: 0 })
    initChild('EmB', b, { n: 1 })
    initChild('EmB', $c(host, 's0')[0], { n: 2 })

    expect(a).not.toBe(b)
    expect(inits).toEqual([['EmHost_s0_s0', 0], ['EmHost_s0_s1', 1]])
  })

  test('upsertChild finds an empty child rather than the host that shares its slot suffix', () => {
    const inits: Array<string | null> = []
    registerComponent('EmC', (el) => inits.push(ownScopeId(el)))
    document.body.innerHTML = `<div bf-s="EmCHost_s0">${empty('EmCHost_s0_s0', 'EmCHost_s0', 's0')}</div>`
    const host = document.body.firstElementChild!
    upsertChild(host, 'EmC', 's0', {})
    expect(inits).toEqual(['EmCHost_s0_s0'])
  })

  test('a static array zips one scope per empty row', () => {
    document.body.innerHTML =
      `<ul bf-s="EmD_1">${empty('EmD_1_a', 'EmD_1', 's0')}${empty('EmD_1_b', 'EmD_1', 's0')}</ul>`
    const rows = childScopesBySlot(document.body.firstElementChild!, 'EmD_1', 's0')
    expect(rows.map(ownScopeId)).toEqual(['EmD_1_a', 'EmD_1_b'])
  })

  test('useContext in an empty child reads its host, not the last provider', () => {
    const Ctx = createContext('default')
    const read: string[] = []
    registerComponent('EmEChild', () => read.push(useContext(Ctx)))
    hydrate('EmEHost', {
      init: (_el, p) => {
        provideContext(Ctx, p.v as string)
      },
    })
    document.body.innerHTML =
      `<div bf-s="EmEHost_1" bf-p='{"v":"first"}'>${empty('EmEHost_1_s0', 'EmEHost_1', 's0')}</div>` +
      `<div bf-s="EmEHost_2" bf-p='{"v":"second"}'></div>`
    flushHydration()
    initChild('EmEChild', $c(document.body.firstElementChild!, 's0')[0], {})
    expect(read).toEqual(['first'])
  })

  test('a wrapper around an empty child is itself empty', () => {
    const inits: Array<string | null> = []
    registerComponent('EmFChild', (el) => inits.push(ownScopeId(el)))
    hydrate('EmFWrap', {
      comment: true,
      init: (el) => {
        inits.push(ownScopeId(el))
        initChild('EmFChild', $c(el, 's0')[0], {})
      },
    })
    document.body.innerHTML =
      '<div><!--bf-scope:EmFWrap_1--><!--bf-empty-->' + empty('EmFWrap_1_s0', 'EmFWrap_1', 's0') + '<!--bf-/scope:EmFWrap_1--><p>x</p></div>'
    flushHydration()
    expect(inits).toEqual(['EmFWrap_1', 'EmFWrap_1_s0'])
  })

  test('disposeScope releases an empty scope and rehydrateScope inits it again', () => {
    let runs = 0
    let disposed = 0
    hydrate('EmG', {
      init: () => {
        runs++
        onCleanup(() => disposed++)
      },
    })
    document.body.innerHTML = `<div>${empty('EmG_1')}</div>`
    flushHydration()
    const region = document.body.firstElementChild!
    disposeScope(region)
    expect(disposed).toBe(1)
    rehydrateScope(region)
    expect(runs).toBe(2)
  })
})

describe('a pair without the sentinel is not an empty scope', () => {
  // `<><Ctx.Provider value={p.name}>{p.children}</Ctx.Provider></>` whose
  // children the server moved to its portal outlet: the pair holds nothing,
  // yet the component rendered. HTML as Hono writes it.
  test('a fragment-root provider with portaled children provides to them', () => {
    const Ctx = createContext('none')
    const content = (slot: string, host: string) =>
      `<div class="content" bf-s="${host}_${slot}" bf-h="${host}" bf-m="${slot}" bf-po="${host}_${slot}"></div>`
    // Two page instances, each `<main><Modal><Content/></Modal></main>`.
    const page = (id: string, name: string) =>
      `<main bf-s="${id}" bf-p='{"name":"${name}"}'>` +
      `<!--bf-scope:${id}_s1|h=${id}|m=s1--><!--bf-/scope:${id}_s1--></main>`
    document.body.innerHTML =
      page('EmPage_1', 'first') + page('EmPage_2', 'second') +
      content('s0', 'EmPage_1') + content('s0', 'EmPage_2')
    hydrate('EmPage', {
      init: (el, p) => {
        const [c, m] = $c(el, 's0', 's1')
        initChild('EmModal', m, { name: p.name })
        initChild('EmContent', c, {})
      },
    })
    registerComponent('EmModal', (_el, p) => provideContext(Ctx, p.name as string))
    flushHydration()
    // The consumer's chunk arrives after both providers have run.
    registerComponent('EmContent', (el) => { el.textContent = useContext(Ctx) })

    expect(Array.from(document.querySelectorAll('.content'), c => c.textContent)).toEqual(['first', 'second'])
  })

  test('a wrapper pair holding only an empty child stays the wrapper it was', () => {
    document.body.innerHTML =
      `<div><!--bf-scope:EmBare_1-->${empty('EmBare_1_s0', 'EmBare_1', 's0')}<!--bf-/scope:EmBare_1--><p>x</p></div>`
    const seen: Element[] = []
    hydrate('EmBare', { comment: true, init: (el) => seen.push(el) })
    flushHydration()
    expect(seen[0]).toBe(document.querySelector('p')!)
  })

  test('a CSR template that renders a bare pair is not nothing', () => {
    registerTemplate('EmBareChild', () => '')
    registerTemplate('EmBareWrap', () => '<!--bf-scope:x--><!--bf-/scope:x-->')
    expect(renderChild('EmBareWrap', {})).toBe('<!--bf-scope:x--><!--bf-/scope:x-->')
  })

  test('renderChild and createComponent read a padded template alike', () => {
    const template = () => '\n  <!--bf-empty-->\n  <!--bf-empty-->\n'
    registerTemplate('EmPad', template)
    const once = /^<!--bf-scope:(EmPad_[^-]+)--><!--bf-empty-->\s*<!--bf-empty--><!--bf-\/scope:\1-->$/
    expect(renderChild('EmPad', {})).toMatch(once)
    const host = document.createElement('div')
    host.appendChild(createComponent('EmPad', {}))
    expect(shape(host).map(c => c.replace(/:.*/, ''))).toEqual(['bf-scope', 'bf-empty', 'bf-empty', 'bf-/scope'])
  })
})

describe('mapArray rows that render nothing', () => {
  type Row = { id: string; hidden: boolean }
  const row = (id: string, hidden = false): Row => ({ id, hidden })

  function ssr(rows: Row[]): string {
    return '<li>head</li><!--bf-loop:l0-->' +
      rows.map(r => r.hidden
        ? empty(`Row_${r.id}`, 'List_1', 's0')
        : `<li data-key="${r.id}">${r.id}</li>`).join('') +
      '<!--bf-/loop:l0--><li>tail</li>'
  }

  function expected(rows: Row[]): string[] {
    return ['head', 'bf-loop:l0',
      ...rows.flatMap(r => r.hidden ? [`bf-scope:Row_${r.id}`, 'bf-empty', `bf-/scope:Row_${r.id}`] : [r.id]),
      'bf-/loop:l0', 'tail']
  }

  let n = 0
  function setup(initial: Row[]) {
    const name = `Row${n++}`
    const disposed: string[] = []
    const inited: Record<string, Element> = {}
    registerComponent(name, (el, p) => {
      const id = (p.row as Row).id
      inited[id] = el
      onCleanup(() => disposed.push(id))
    })
    registerTemplate(name, (p) => {
      const item = (p.row as Row)
      return item.hidden ? '<!--bf-empty-->' : `<li>${item.id}</li>`
    })
    const ul = document.createElement('ul')
    ul.innerHTML = ssr(initial)
    document.body.appendChild(ul)
    const [rows, setRows] = createSignal(initial)
    createRoot(() => {
      mapArray(rows, ul, r => r.id, (item, _i, existing) => {
        if (existing) {
          initChild(name, existing, { get row() { return item() } })
          return existing
        }
        return createComponent(name, { get row() { return item() } }, item().id) as HTMLElement
      }, 'l0')
    })
    return { ul, setRows, inited, disposed }
  }

  /** Compare markers by row, ignoring the minted ids of client-built rows. */
  function visible(ul: Element): string[] {
    return shape(ul).map(s => s.replace(/(bf-\/?scope):.*/, '$1'))
  }
  const plain = (rows: Row[]) => expected(rows).map(s => s.replace(/(bf-\/?scope):.*/, '$1'))

  test('hydration pairs every item with its own row', () => {
    const rows = [row('a', true), row('b'), row('c', true), row('d', true), row('e')]
    const { ul, inited } = setup(rows)
    expect(shape(ul)).toEqual(expected(rows))
    expect(inited.b.textContent).toBe('b')
    expect(inited.e.textContent).toBe('e')
    expect(ownScopeId(inited.a)).toBe('Row_a')
    expect(ownScopeId(inited.c)).toBe('Row_c')
    expect(ownScopeId(inited.d)).toBe('Row_d')
  })

  test('reorder moves empty rows with their markers', () => {
    const rows = [row('a', true), row('b'), row('c', true), row('d')]
    const { ul, setRows, disposed } = setup(rows)
    for (const order of [[3, 2, 1, 0], [1, 0, 3, 2], [0, 1, 2, 3]]) {
      const next = order.map(i => rows[i])
      setRows(next)
      expect(shape(ul)).toEqual(expected(next))
    }
    expect(disposed).toEqual([])
  })

  test('removal takes the markers out and disposes the row', () => {
    const rows = [row('a', true), row('b'), row('c', true)]
    const { ul, setRows, disposed } = setup(rows)
    setRows([rows[1], rows[2]])
    expect(shape(ul)).toEqual(expected([rows[1], rows[2]]))
    setRows([rows[1]])
    expect(shape(ul)).toEqual(expected([rows[1]]))
    expect(disposed).toEqual(['a', 'c'])
    setRows([])
    expect(shape(ul)).toEqual(expected([]))
  })

  test('client-built rows may render nothing', () => {
    const rows = [row('a'), row('z')]
    const { ul, setRows } = setup(rows)
    const next = [row('x', true), rows[0], row('y', true), rows[1], row('w', true)]
    setRows(next)
    expect(visible(ul)).toEqual(plain(next))
    const reversed = [...next].reverse()
    setRows(reversed)
    expect(visible(ul)).toEqual(plain(reversed))
    setRows(rows)
    expect(visible(ul)).toEqual(plain(rows))
  })

  test('more items than the server rendered, fewer items than it rendered', () => {
    const [items, setItems] = createSignal([row('a', true), row('b')])
    const ul = document.createElement('ul')
    ul.innerHTML = ssr([row('a', true), row('b'), row('c', true)])
    createRoot(() => {
      mapArray(items, ul, r => r.id, (_item, _i, existing) => existing!, 'l0')
    })
    expect(shape(ul)).toEqual(expected(items()))
    setItems([])
    expect(shape(ul)).toEqual(expected([]))
  })

  test('clearing a list with no loop markers removes every row', () => {
    const [items, setItems] = createSignal([row('a', true), row('b', true)])
    const ul = document.createElement('ul')
    registerTemplate('EmBare', () => '<!--bf-empty-->')
    createRoot(() => {
      mapArray(items, ul, r => r.id, (item) => createComponent('EmBare', {}, item().id) as HTMLElement)
    })
    expect(ul.childNodes).toHaveLength(6)
    setItems([])
    expect(ul.childNodes).toHaveLength(0)
  })
})

describe('client-side creation', () => {
  test('a placeholder is replaced by the pair, with no placeholder box', () => {
    const read: string[] = []
    const Ctx = createContext('default')
    registerTemplate('EmH', () => '<!--bf-empty-->')
    registerComponent('EmH', () => read.push(useContext(Ctx)))
    hydrate('EmHHost', {
      init: (el) => {
        provideContext(Ctx, 'host')
        upsertChild(el, 'EmH', 's0', {})
      },
    })
    document.body.innerHTML = '<div bf-s="EmHHost_1"><div data-bf-ph="s0"></div></div>'
    flushHydration()

    const host = document.body.firstElementChild!
    expect(host.innerHTML).toBe(empty('EmHHost_1_s0', 'EmHHost_1', 's0'))
    expect(read).toEqual(['host'])
  })

  test('a bare mount returns the pair, and the walker does not init it again', () => {
    let runs = 0
    registerTemplate('EmI', () => '<!--bf-empty-->')
    hydrate('EmI', { init: () => runs++, template: () => '<!--bf-empty-->' })
    document.body.appendChild(createComponent('EmI', {}))
    flushHydration()
    rehydrateScope(document.body)
    expect(document.body.innerHTML).toMatch(/^<!--bf-scope:(EmI_[^-]+)--><!--bf-empty--><!--bf-\/scope:\1-->$/)
    expect(runs).toBe(1)
  })

  test('a ComponentDef may render nothing', () => {
    let runs = 0
    const el = createComponent({ name: 'EmJ', init: () => { runs++ }, template: () => '<!--bf-empty-->' }, {})
    document.body.appendChild(el)
    expect(document.body.innerHTML).toMatch(/^<!--bf-scope:EmJ_[^>]*--><!--bf-empty--><!--bf-\/scope:EmJ_[^>]*-->$/)
    expect(runs).toBe(1)
  })

  test('render() mounts the pair', () => {
    let runs = 0
    const container = document.createElement('div')
    render(container, { name: 'EmK', init: () => { runs++ }, template: () => '<!--bf-empty-->' })
    expect(container.innerHTML).toMatch(/^<!--bf-scope:(EmK_[^-]+)--><!--bf-empty--><!--bf-\/scope:\1-->$/)
    expect(runs).toBe(1)
  })

  test('render() connects the pair before init', () => {
    const found: boolean[] = []
    const container = document.createElement('div')
    document.body.appendChild(container)
    render(container, {
      name: 'EmO',
      init: (el) => { found.push(resolveScopeElement(ownScopeId(el)!) === el) },
      template: () => '<!--bf-empty-->',
    })
    expect(found).toEqual([true])
  })

  test('a throwing init leaves no current scope behind', () => {
    const def = { name: 'EmP', init: () => { throw new Error('boom') }, template: () => '<!--bf-empty-->' }
    setCurrentScope(null)
    expect(() => createComponent(def, {})).toThrow('boom')
    expect(setCurrentScope(null)).toBeNull()
  })

  // As for an element root mounted this way: nothing owns its effects, so
  // disposing the container must not let a rehydrate run `init` a second time.
  test('rehydrating a client-mounted empty root does not init it again', () => {
    const [n, setN] = createSignal(0)
    let runs = 0
    let effects = 0
    const def = {
      init: () => {
        runs++
        createEffect(() => { n(); effects++ })
      },
      template: () => '<!--bf-empty-->',
    }
    hydrate('EmQ', def)
    hydrate('EmR', def)
    const container = document.createElement('div')
    document.body.appendChild(container)
    render(container, 'EmQ')
    container.appendChild(createComponent('EmR', {}))
    flushHydration()
    disposeScope(container)
    rehydrateScope(container)
    effects = 0
    setN(1)
    expect(runs).toBe(2)
    expect(effects).toBe(2)
  })

  test('renderChild writes the pair with its slot identity', () => {
    registerTemplate('EmL', () => '<!--bf-empty-->')
    registerTemplate('EmLOuter', () => `<p>${renderChild('EmL', {}, undefined, 's3')}</p>`)
    const html = renderChild('EmLOuter', {})
    expect(html).toMatch(/<!--bf-scope:(EmLOuter_[^|]+_s3)\|h=(EmLOuter_[^|]+)\|m=s3--><!--bf-empty--><!--bf-\/scope:\1-->/)
  })

  test('a wrapper whose only child renders nothing', () => {
    const inits: string[] = []
    registerTemplate('EmMChild', () => '<!--bf-empty-->')
    registerComponent('EmMChild', () => inits.push('child'))
    hydrate('EmM', {
      comment: true,
      template: () => renderChild('EmMChild', {}, undefined, 's0'),
      init: (el) => {
        inits.push('wrap')
        initChild('EmMChild', $c(el, 's0')[0], {})
      },
    })
    const host = document.createElement('div')
    host.appendChild(createComponent('EmM', {}))
    expect(inits).toEqual(['wrap', 'child'])
    expect(shape(host).map(c => c.replace(/:.*/, ''))).toEqual(WRAPPED_NOTHING)
  })

  test('a wrapper whose deferred child renders nothing', () => {
    registerTemplate('EmNChild', () => '<!--bf-empty-->')
    let runs = 0
    registerComponent('EmNChild', () => runs++)
    hydrate('EmN', {
      comment: true,
      template: () => '<div data-bf-ph="s0"></div>',
      init: (el) => { upsertChild(el, 'EmNChild', 's0', {}) },
    })
    const host = document.createElement('div')
    host.appendChild(createComponent('EmN', {}))
    expect(runs).toBe(1)
    expect(shape(host).map(c => c.replace(/:.*/, ''))).toEqual(WRAPPED_NOTHING)
  })
})

describe('server shapes that cannot write their own sentinel', () => {
  const li = (id: string) => `<li>${id}</li>`

  test('a slot wrapper of an empty child is one empty row', () => {
    const wrapper = (id: string) =>
      `<!--bf-scope:${id}|h=List_1|m=s0-->${empty(`${id}_s0`, id, 's0')}<!--bf-/scope:${id}-->`
    document.body.innerHTML = `<ul><!--bf-loop:l0-->${wrapper('W_a')}${li('b')}<!--bf-/loop:l0--></ul>`
    const ul = document.querySelector('ul')!
    const rows: Array<[string, string]> = []
    const [items, setItems] = createSignal(['a', 'b'])
    createRoot(() => mapArray(items, ul, x => x, (item, _i, el) => {
      rows.push([item(), el!.localName])
      return el!
    }, 'l0'))
    expect(rows).toEqual([['a', 'bf-empty'], ['b', 'li']])
    setItems(['b', 'a'])
    expect(shape(ul)).toEqual(['bf-loop:l0', 'b', 'bf-scope:W_a', 'bf-scope:W_a_s0', 'bf-empty', 'bf-/scope:W_a_s0', 'bf-/scope:W_a', 'bf-/loop:l0'])
  })

  test('a multi-root row made only of empty children is one row', () => {
    const child = (id: string) => empty(id, 'List_1', 's0')
    document.body.innerHTML =
      `<ul><!--bf-loop:l0--><!--bf-loop-i-->${child('A_1')}${child('A_2')}` +
      `<!--bf-loop-i-->${li('b')}<!--bf-/loop:l0--></ul>`
    const ul = document.querySelector('ul')!
    const rows: Array<[string, string]> = []
    const [items, setItems] = createSignal(['a', 'b'])
    createRoot(() => mapArray(items, ul, x => x, (item, _i, el) => {
      rows.push([item(), el!.localName])
      return el!
    }, 'l0'))
    expect(rows).toEqual([['a', 'bf-empty'], ['b', 'li']])
    setItems(['b', 'a'])
    expect(shape(ul).filter(n => !n.startsWith('bf-/scope'))).toEqual(
      ['bf-loop:l0', 'bf-loop-i', 'b', 'bf-loop-i', 'bf-scope:A_1', 'bf-empty', 'bf-scope:A_2', 'bf-empty', 'bf-/loop:l0'])
    setItems(['b'])
    expect(shape(ul)).toEqual(['bf-loop:l0', 'bf-loop-i', 'b', 'bf-/loop:l0'])
  })
})
