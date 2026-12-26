import { createComponent, createSignal, hydrate, markupOrEmpty as __bfMarkupOrEmpty, escapeText, $, initChild, mapArray, renderChild } from '@barefootjs/client/runtime'

function initNested() {}

hydrate('Nested__ac02e83d', { init: initNested, template: (_p) => `<li><span class="target">${__bfMarkupOrEmpty(_p.children)}</span></li>`, name: 'Nested' })
export function Nested(_p, __bfKey) { return createComponent('Nested__ac02e83d', _p, __bfKey) }
function initFallback() {}

hydrate('Fallback__ac02e83d', { init: initFallback, template: (_p) => `<li>${!_p.children ? escapeText(_p.children || 'empty') : __bfMarkupOrEmpty(_p.children)}</li>`, name: 'Fallback' })
export function Fallback(_p, __bfKey) { return createComponent('Fallback__ac02e83d', _p, __bfKey) }
export function initLoopRowAddedChildren(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const [rows, setRows] = createSignal(['a'])

  const [_s0, _s2, _s4] = $(__scope, 's0', 's2', 's4')

  if (_s0) _s0.addEventListener('click', () => setRows([...rows(), 'b']))
  mapArray(() => rows(), _s2, (row) => String(row), (row, __idx, __existing) => {
    if (__existing) { initChild('Nested__ac02e83d', __existing, { get children() { return row() } }); return __existing }
    return createComponent('Nested__ac02e83d', { get children() { return row() } }, row())
  }, 'l0')

  mapArray(() => rows(), _s4, (row) => String(row), (row, __idx, __existing) => {
    if (__existing) { initChild('Fallback__ac02e83d', __existing, { get children() { return row() } }); return __existing }
    return createComponent('Fallback__ac02e83d', { get children() { return row() } }, row())
  }, 'l1')

}

hydrate('LoopRowAddedChildren', { init: initLoopRowAddedChildren, template: (_p) => `<div><button type="button" class="add" bf="s0">add</button><ul class="nested" bf="s2"><!--bf-loop:l0-->${(['a']).map((row) => `${renderChild('Nested__ac02e83d', {children: row}, row, 's1', true)}`).join('')}<!--bf-/loop:l0--></ul><ul class="fallback" bf="s4"><!--bf-loop:l1-->${(['a']).map((row) => `${renderChild('Fallback__ac02e83d', {children: row}, row, 's3', true)}`).join('')}<!--bf-/loop:l1--></ul></div>` })
export function LoopRowAddedChildren(_p, __bfKey) { return createComponent('LoopRowAddedChildren', _p, __bfKey) }
