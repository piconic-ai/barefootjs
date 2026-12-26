import { createComponent, createEffect, escapeTextOrMarkup, escapeTextOrNode, hydrate, lazySlots, $c, bfMarkup, initChild, renderChild } from '@barefootjs/client/runtime'

export function initCard(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const __bfw_s0 = lazySlots(__scope, [{ id: 's0', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = _p.header
    __bfw_s0('s0', escapeTextOrNode(__val))
  })

}

hydrate('Card__aa81aafc', { init: initCard, template: (_p) => `<p class="header" bf="s1"><!--bf:s0-->${escapeTextOrMarkup(_p.header)}<!--/--></p>`, name: 'Card' })
export function Card(_p, __bfKey) { return createComponent('Card__aa81aafc', _p, __bfKey) }
export function initJsxPropSpaceBetweenElements(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const [_s0] = $c(__scope, 's0')


  // Initialize child components with props
  initChild('Card__aa81aafc', _s0, { get header() { return [bfMarkup(`<i>1</i>`), bfMarkup(`<i>2</i>`)] } })
}

hydrate('JsxPropSpaceBetweenElements', { init: initJsxPropSpaceBetweenElements, template: (_p) => `<div>${renderChild('Card__aa81aafc', {header: bfMarkup(`<i>1</i> <i>2</i>`)}, undefined, 's0')}</div>` })
export function JsxPropSpaceBetweenElements(_p, __bfKey) { return createComponent('JsxPropSpaceBetweenElements', _p, __bfKey) }
