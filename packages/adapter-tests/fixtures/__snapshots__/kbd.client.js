import { $, $c, applyRestAttrs, bfChildren, createComponent, createEffect, escapeAttr, escapeText, forwardProps, hydrate, initChild, markupOrEmpty as __bfMarkupOrEmpty, renderChild, spreadChildProps } from '@barefootjs/client/runtime'

var isValidElement = isValidElement ?? function(element) {
  return !!(element && typeof element === 'object' && 'tag' in element && 'props' in element)
}

export function initSlot(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const children = _p.children

  const [_s0] = $c(__scope, 's0')


  // Reactive child component props
  { const __l = []; const __m = []
  createEffect(() => {
    const [__Tag_s0El] = $c(__scope, 's0')
    if (__Tag_s0El) {
      { const __x = ([_p.className, (((children.props).className) || '')].filter(Boolean).join(' ')) || undefined
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) __Tag_s0El.setAttribute('class', String(__v)); else __Tag_s0El.removeAttribute('class') }
      }
      __l[0] = __x }
    }
  }) }

  // Initialize child components with props
  initChild('Tag', _s0, spreadChildProps(() => ((children.props)), forwardProps(_p, {}, ["children","className"]), { get className() { return ([_p.className, (((children.props).className) || '')].filter(Boolean).join(' ')) || undefined }, get children() { return (children.props).children } }))
}

hydrate('Slot', { init: initSlot, template: (_p, __bf_key) => `${_p.children && isValidElement(_p.children) ? `${renderChild('Tag', {...(_p.children.props), ...forwardProps(_p, {}, ["children","className"]), className: ([_p.className, (((_p.children.props).className) || '')].filter(Boolean).join(' ')) || undefined, children: bfChildren(`${escapeText((_p.children.props).children)}`)}, undefined, 's0')}` : `${__bfMarkupOrEmpty(_p.children)}`}`, keyRelay: true })
export function Slot(_p, __bfKey) { return createComponent('Slot', _p, __bfKey) }
export function initKbd(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const children = _p.children

  const kbdBaseClasses = 'pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3'

  const [_s0] = $(__scope, 's0')
  const [_s1] = $c(__scope, 's1')

  { const __l = []
  createEffect(() => {
    if (_s0) {
      { const __x = `pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${(_p.className === undefined ? '' : _p.className)}`
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('class', String(__v)); else _s0.removeAttribute('class') }
      }
      __l[0] = __x }
    }
  }) }

  if (_s0) applyRestAttrs(_s0, _p, ["className","asChild","children","data-slot","class"])


  // Reactive child component props
  { const __l = []; const __m = []
  createEffect(() => {
    const [__Slot_s1El] = $c(__scope, 's1')
    if (__Slot_s1El) {
      { const __x = `pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${(_p.className === undefined ? '' : _p.className)}`
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) __Slot_s1El.setAttribute('class', String(__v)); else __Slot_s1El.removeAttribute('class') }
      }
      __l[0] = __x }
    }
  }) }

  // Initialize child components with props
  initChild('Slot', _s1, forwardProps(_p, { get className() { return `pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${(_p.className === undefined ? '' : _p.className)}` }, get children() { return children } }, ["className","asChild","children"]))
}

hydrate('Kbd', { init: initKbd, template: (_p, __bf_key) => `${(_p.asChild === undefined ? false : _p.asChild) ? `${renderChild('Slot', {className: `pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${(_p.className === undefined ? '' : _p.className)}`, ...forwardProps(_p, {}, ["className","asChild","children"]), children: bfChildren(`${__bfMarkupOrEmpty(_p.children)}`)}, undefined, 's1')}` : `<kbd data-slot="kbd" ${(`pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${(_p.className === undefined ? '' : _p.className)}`) != null ? 'class="' + escapeAttr(`pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${(_p.className === undefined ? '' : _p.className)}`) + '"' : ''} ${__bf_key !== undefined ? 'data-key="' + escapeAttr(__bf_key) + '"' : ''} bf="s0">${__bfMarkupOrEmpty(_p.children)}</kbd>`}`, keyRelay: true })
export function Kbd(_p, __bfKey) { return createComponent('Kbd', _p, __bfKey) }
export function initKbdGroup(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const children = _p.children

  const kbdGroupBaseClasses = 'inline-flex items-center gap-1'

  const [_s0] = $(__scope, 's0')
  const [_s1] = $c(__scope, 's1')

  { const __l = []
  createEffect(() => {
    if (_s0) {
      { const __x = `inline-flex items-center gap-1 ${(_p.className === undefined ? '' : _p.className)}`
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('class', String(__v)); else _s0.removeAttribute('class') }
      }
      __l[0] = __x }
    }
  }) }

  if (_s0) applyRestAttrs(_s0, _p, ["className","asChild","children","data-slot","class"])


  // Reactive child component props
  { const __l = []; const __m = []
  createEffect(() => {
    const [__Slot_s1El] = $c(__scope, 's1')
    if (__Slot_s1El) {
      { const __x = `inline-flex items-center gap-1 ${(_p.className === undefined ? '' : _p.className)}`
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) __Slot_s1El.setAttribute('class', String(__v)); else __Slot_s1El.removeAttribute('class') }
      }
      __l[0] = __x }
    }
  }) }

  // Initialize child components with props
  initChild('Slot', _s1, forwardProps(_p, { get className() { return `inline-flex items-center gap-1 ${(_p.className === undefined ? '' : _p.className)}` }, get children() { return children } }, ["className","asChild","children"]))
}

hydrate('KbdGroup', { init: initKbdGroup, template: (_p, __bf_key) => `${(_p.asChild === undefined ? false : _p.asChild) ? `${renderChild('Slot', {className: `inline-flex items-center gap-1 ${(_p.className === undefined ? '' : _p.className)}`, ...forwardProps(_p, {}, ["className","asChild","children"]), children: bfChildren(`${__bfMarkupOrEmpty(_p.children)}`)}, undefined, 's1')}` : `<kbd data-slot="kbd-group" ${(`inline-flex items-center gap-1 ${(_p.className === undefined ? '' : _p.className)}`) != null ? 'class="' + escapeAttr(`inline-flex items-center gap-1 ${(_p.className === undefined ? '' : _p.className)}`) + '"' : ''} ${__bf_key !== undefined ? 'data-key="' + escapeAttr(__bf_key) + '"' : ''} bf="s0">${__bfMarkupOrEmpty(_p.children)}</kbd>`}`, keyRelay: true })
export function KbdGroup(_p, __bfKey) { return createComponent('KbdGroup', _p, __bfKey) }
