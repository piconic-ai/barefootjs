import { $, applyRestAttrs, createComponent, createEffect, escapeAttr, hydrate, markupOrEmpty as __bfMarkupOrEmpty } from '@barefootjs/client/runtime'


export function initLabel(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const labelClasses = 'flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50'

  const [_s0] = $(__scope, 's0')

  { const __l = []
  createEffect(() => {
    if (_s0) {
      { const __x = `${labelClasses} ${(_p.className === undefined ? '' : _p.className)}`
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('class', String(__v)); else _s0.removeAttribute('class') }
      }
      __l[0] = __x }
    }
  }) }

  if (_s0) applyRestAttrs(_s0, _p, ["className","children","data-slot","class"])

}

hydrate('Label', { init: initLabel, template: (_p) => `<label data-slot="label" ${(`${('flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50')} ${(_p.className === undefined ? '' : _p.className)}`) != null ? 'class="' + escapeAttr(`${('flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50')} ${(_p.className === undefined ? '' : _p.className)}`) + '"' : ''} bf="s0">${__bfMarkupOrEmpty(_p.children)}</label>` })
export function Label(_p, __bfKey) { return createComponent('Label', _p, __bfKey) }
