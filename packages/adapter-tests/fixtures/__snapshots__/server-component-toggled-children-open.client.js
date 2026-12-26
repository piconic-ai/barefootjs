import { $, __bfSlot, createComponent, createSignal, hydrate, insert, markupOrEmpty as __bfMarkupOrEmpty } from '@barefootjs/client/runtime'

export function initToggledChildrenPanel(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const [open, setOpen] = createSignal(_p.defaultOpen ?? false)

  const [_s0, _s1] = $(__scope, 's0', 's1')

  insert(__scope, 's1', () => open(), {
    template: () => { const __slots = []; return { html: `<!--bf-cond-start:s1-->${__bfSlot(_p.children, __slots)}<!--bf-cond-end:s1-->`, slots: __slots } },
    bindEvents: (__branchScope, { isFirstRun: __bfFirstRun = false } = {}) => {
    }
  }, {
    template: () => { const __slots = []; return { html: `<!--bf-cond-start:s1--><!--bf-cond-end:s1-->`, slots: __slots } },
    bindEvents: (__branchScope, { isFirstRun: __bfFirstRun = false } = {}) => {
    }
  })

  if (_s0) _s0.addEventListener('click', () => setOpen(v => !v))
}

hydrate('ToggledChildrenPanel', { init: initToggledChildrenPanel, template: (_p) => `<div class="panel" bf="s2"><button bf="s0">toggle</button>${(_p.defaultOpen ?? false) ? `<!--bf-cond-start:s1-->${__bfMarkupOrEmpty(_p.children)}<!--bf-cond-end:s1-->` : `<!--bf-cond-start:s1--><!--bf-cond-end:s1-->`}</div>` })
export function ToggledChildrenPanel(_p, __bfKey) { return createComponent('ToggledChildrenPanel', _p, __bfKey) }
