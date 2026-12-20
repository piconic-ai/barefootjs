import { $, createComponent, createEffect, createSignal, escapeTextOrMarkup, escapeTextOrNode, hydrate, lazySlots } from '@barefootjs/client/runtime'


export function initDestructuredPropCallbackCapture(__scope, _p = {}) {
  if (!__scope) return
  const __bf_template_props = _p
  const __scopeId = __scope.getAttribute('bf-s')

  const count = (__bf_template_props.rows ?? {}).filter(_p => _p.on === __bf_template_props.flag).length
  const [selected, setSelected] = createSignal(0)

  const [_s2] = $(__scope, 's2')

  const __bfw_s0 = lazySlots(__scope, [{ id: 's0', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = count
    __bfw_s0('s0', escapeTextOrNode(__val))
  })

  const __bfw_s1 = lazySlots(__scope, [{ id: 's1', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = selected()
    __bfw_s1('s1', escapeTextOrNode(__val))
  })

  if (_s2) _s2.addEventListener('click', () => setSelected(count))
}

hydrate('DestructuredPropCallbackCapture', { init: initDestructuredPropCallbackCapture, template: (_p) => { const __bf_template_props = _p; return `${((__bf_const_count) => `<button bf="s2"><!--bf:s0-->${escapeTextOrMarkup((__bf_const_count))}<!--/-->/<!--bf:s1-->${escapeTextOrMarkup((0))}<!--/--></button>`)((__bf_template_props.rows.filter(_p => _p.on === __bf_template_props.flag).length))}` } })
export function DestructuredPropCallbackCapture(_p, __bfKey) { return createComponent('DestructuredPropCallbackCapture', _p, __bfKey) }
