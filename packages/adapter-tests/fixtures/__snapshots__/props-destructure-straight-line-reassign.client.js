import { $, createComponent, createEffect, escapeTextOrMarkup, escapeTextOrNode, hydrate, lazySlots } from '@barefootjs/client/runtime'


export function initPropsDestructureStraightLineReassign(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  let local = _p.b === undefined ? 'x' : _p.b
  const local_1 = local + '!'

  const [_s1] = $(__scope, 's1')

  const __bfw_s0 = lazySlots(__scope, [{ id: 's0', kind: 'markup', path: [] }])
  createEffect(() => {
    const __val = local_1
    __bfw_s0('s0', escapeTextOrNode(__val))
  })

  if (_s1) _s1.addEventListener('click', (event) => { event.currentTarget.dataset.clicked = local_1 })
}

hydrate('PropsDestructureStraightLineReassign', { init: initPropsDestructureStraightLineReassign, template: (_p) => `<p bf="s1"><!--bf:s0-->${escapeTextOrMarkup(((_p.b ?? 'x') + '!'))}<!--/--></p>` })
export function PropsDestructureStraightLineReassign(_p, __bfKey) { return createComponent('PropsDestructureStraightLineReassign', _p, __bfKey) }
