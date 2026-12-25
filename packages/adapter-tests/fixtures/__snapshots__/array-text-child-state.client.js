import { $, __bfSlot, createComponent, createDisposableEffect, createEffect, createMemo, createSignal, escapeAttr, escapeText, escapeTextOrMarkup, escapeTextOrNode, hydrate, insert, lazySlots, mapArrayLazy, textOrNode } from '@barefootjs/client/runtime'


export function initArrayTextChildState(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const [tags, setTags] = createSignal(_p.initial ?? undefined)
  createEffect(() => {
    const __val = _p.initial
    if (__val !== undefined) setTags(__val)
  })
  const [mixed, setMixed] = createSignal(['m', null, true, 1.5])
  const [rows, setRows] = createSignal([{ id: '1', cells: ['r', 's'] }])
  const same = createMemo(() => tags())
  const again = createMemo(() => same())
  const rest = createMemo(() => tags().slice(1))
  const update = () => {
    setTags(['c,d', '<i>', 'e'])
    setMixed([false, 0, 'n'])
    setRows([{ id: '1', cells: ['t', 'u'] }, { id: '2', cells: ['v', 'w'] }])
  }

  const [_s0, _s1, _s10, _s14] = $(__scope, 's0', 's1', 's10', 's14')

  const __bfw_s2 = lazySlots(__scope, [{ id: 's2', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = tags()
    __bfw_s2('s2', escapeTextOrNode(__val))
  })

  const __bfw_s4 = lazySlots(__scope, [{ id: 's4', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = mixed()
    __bfw_s4('s4', escapeTextOrNode(__val))
  })

  const __bfw_s6 = lazySlots(__scope, [{ id: 's6', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = again()
    __bfw_s6('s6', escapeTextOrNode(__val))
  })

  const __bfw_s8 = lazySlots(__scope, [{ id: 's8', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = rest()
    __bfw_s8('s8', escapeTextOrNode(__val))
  })

  insert(__scope, 's10', () => tags().length > 0, {
    template: () => { const __slots = []; return { html: `<!--bf-cond-start:s10--><!--bf:s11-->${__bfSlot(tags(), __slots)}<!--/--><!--bf-cond-end:s10-->`, slots: __slots } },
    bindEvents: (__branchScope, { isFirstRun: __bfFirstRun = false } = {}) => {
      const __disposers = []
      const __bfw_s11 = lazySlots(__branchScope, [{ id: 's11', kind: 'markup', path: [] }])
      __disposers.push(createDisposableEffect(() => { __bfw_s11('s11', escapeTextOrNode(tags())) }))
      return () => __disposers.forEach(d => d())
    }
  }, {
    template: () => { const __slots = []; return { html: `<!--bf-cond-start:s10-->${__bfSlot('none', __slots)}<!--bf-cond-end:s10-->`, slots: __slots } },
    bindEvents: (__branchScope, { isFirstRun: __bfFirstRun = false } = {}) => {
    }
  })

  if (_s0) _s0.addEventListener('click', update)
  if (_s1) _s1.addEventListener('click', () => setTags([]))
  const __tpl_l0 = document.createElement('template')
  __tpl_l0.innerHTML = `<li data-key=""><!--bf:s13--><!--/--></li>`
  const __lzp_l0 = [[0]]
  const __lzs_l0 = [{ id: 's13', kind: 'text', path: [] }]
  const __lzsc_l0 = [{ id: 's13', kind: 'text', path: __lzp_l0[0] }]
  mapArrayLazy(() => rows(), _s14, (row) => String(row.id), {
    createRow: (__e, __idx) => {
      const row = () => __e.item
      const __el = __tpl_l0.content.firstElementChild.cloneNode(true)
      const __r = __e.refs = [lazySlots(__el, __lzsc_l0)]
      const __l = __e.last = []
      { const __x = row().cells
      __r[0]('s13', textOrNode(__x))
      __l[0] = __x }
      return __el
    },
    applyItem: (__e) => {
      const row = () => __e.item
      const __r = __e.refs ?? (__e.refs = [])
      const __l = __e.last ?? (__e.last = [])
      const __d = __r[0] ?? (__r[0] = lazySlots(__e.primaryEl, __lzs_l0))
      { const __x = row().cells
      if (!(0 in __l) || !Object.is(__l[0], __x)) __d('s13', textOrNode(__x))
      __l[0] = __x }
    },
  }, 'l0')

}

hydrate('ArrayTextChildState', { init: initArrayTextChildState, template: (_p) => `<div><button class="update" bf="s0">update</button><button class="clear" bf="s1">clear</button><p class="signal" bf="s3"><!--bf:s2-->${escapeTextOrMarkup((_p.initial))}<!--/--></p><p class="mixed" bf="s5"><!--bf:s4-->${escapeTextOrMarkup((['m', null, true, 1.5]))}<!--/--></p><p class="memo" bf="s7"><!--bf:s6-->${escapeTextOrMarkup((((_p.initial))))}<!--/--></p><p class="rest" bf="s9"><!--bf:s8-->${escapeTextOrMarkup(((_p.initial).slice(1)))}<!--/--></p><p class="ternary" bf="s12">${(_p.initial).length > 0 ? `<!--bf-cond-start:s10--><!--bf:s11-->${escapeText((_p.initial))}<!--/--><!--bf-cond-end:s10-->` : `<!--bf-cond-start:s10-->${escapeText('none')}<!--bf-cond-end:s10-->`}</p><ul bf="s14"><!--bf-loop:l0-->${([{ id: '1', cells: ['r', 's'] }]).map((row) => `<li data-key="${escapeAttr(row.id)}"><!--bf:s13-->${escapeText(row.cells)}<!--/--></li>`).join('')}<!--bf-/loop:l0--></ul></div>` })
export function ArrayTextChildState(_p, __bfKey) { return createComponent('ArrayTextChildState', _p, __bfKey) }
