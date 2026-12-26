import { $, $c, __bfSlot, bfChildren, createComponent, createContext, createEffect, createPortal, createSignal, escapeAttr, escapeText, findSiblingSlot, hydrate, initChild, insert, isSSRPortal, markupOrEmpty as __bfMarkupOrEmpty, ownScopeId, provideContext, renderChild, useContext } from '@barefootjs/client/runtime'

var PopoverContext = PopoverContext ?? createContext()

export function initPopover(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const popoverClasses = 'relative inline-block'


  // Provide context for child components
  provideContext(PopoverContext, {
      open: () => _p.open ?? false,
      onOpenChange: _p.onOpenChange ?? (() => {}),
    })
}

hydrate('Popover', { init: initPopover, template: (_p) => `<div data-slot="popover" ${(_p.id) != null ? 'id="' + escapeAttr(_p.id) + '"' : ''} ${(`${('relative inline-block')} ${_p.className ?? ''}`) != null ? 'class="' + escapeAttr(`${('relative inline-block')} ${_p.className ?? ''}`) + '"' : ''}>${__bfMarkupOrEmpty(_p.children)}</div>` })
export function Popover(_p, __bfKey) { return createComponent('Popover', _p, __bfKey) }
var PopoverContext = PopoverContext ?? createContext()
var warnIfMisusedTrigger = warnIfMisusedTrigger ?? function(el, componentName) {
  const interactiveSelector = 'button, [role="button"], a[href]'
  const hasNestedInteractive = el.querySelector(interactiveSelector) != null
  const isEmpty = Array.from(el.childNodes).every(
    (node) => node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()
  )
  const siblingIsInteractive = isEmpty && (el.nextElementSibling?.matches(interactiveSelector) ?? false)

  if (hasNestedInteractive) {
    console.warn(
      `[barefootjs] ${componentName} contains a nested interactive element (<button>, <a href>, or [role="button"]) inside the trigger's own <button> — nested interactive elements don't work reliably. Use <${componentName} asChild> to adopt your element instead.`
    )
  } else if (siblingIsInteractive) {
    console.warn(
      `[barefootjs] ${componentName} rendered an empty trigger followed by an interactive element — this is what the HTML parser produces from a <button>/<Button> nested inside the trigger. Use <${componentName} asChild> to adopt your element instead.`
    )
  }
}

export function initPopoverTrigger(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const popoverTriggerClasses = 'inline-flex items-center disabled:pointer-events-none disabled:opacity-50'
  const handleMount = (el) => {
    const ctx = useContext(PopoverContext)

    createEffect(() => {
      el.setAttribute('aria-expanded', String(ctx.open()))
    })

    el.addEventListener('click', () => {
      ctx.onOpenChange(!ctx.open())
    })

    if (!_p.asChild) warnIfMisusedTrigger(el, 'PopoverTrigger')
  }

  const [_s1, _s0] = $(__scope, 's1', 's0')

  { const __l = []
  createEffect(() => {
    if (_s0) {
      { const __x = _p.id
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('id', String(__v)); else _s0.removeAttribute('id') }
      }
      __l[0] = __x }
      { const __x = _p.disabled ?? false
      if (!(1 in __l) || !Object.is(__l[1], __x)) {
        _s0.disabled = !!(__x)
      }
      __l[1] = __x }
      { const __x = `${popoverTriggerClasses} ${_p.className ?? ''}`
      if (!(2 in __l) || !Object.is(__l[2], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('class', String(__v)); else _s0.removeAttribute('class') }
      }
      __l[2] = __x }
    }
  }) }

  if (_s1) (handleMount)(_s1)
  if (_s0) (handleMount)(_s0)
}

hydrate('PopoverTrigger', { init: initPopoverTrigger, template: (_p) => `${_p.asChild ? `<span data-slot="popover-trigger" aria-expanded="false" style="display:contents" bf="s1">${__bfMarkupOrEmpty(_p.children)}</span>` : `<button data-slot="popover-trigger" type="button" aria-expanded="false" ${(_p.id) != null ? 'id="' + escapeAttr(_p.id) + '"' : ''} ${_p.disabled ?? false ? 'disabled' : ''} ${(`${('inline-flex items-center disabled:pointer-events-none disabled:opacity-50')} ${_p.className ?? ''}`) != null ? 'class="' + escapeAttr(`${('inline-flex items-center disabled:pointer-events-none disabled:opacity-50')} ${_p.className ?? ''}`) + '"' : ''} bf="s0">${__bfMarkupOrEmpty(_p.children)}</button>`}` })
export function PopoverTrigger(_p, __bfKey) { return createComponent('PopoverTrigger', _p, __bfKey) }
var PopoverContext = PopoverContext ?? createContext()
var contentTriggerMap = contentTriggerMap ?? new WeakMap()

export function initPopoverContent(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const popoverContentBaseClasses = 'fixed z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden transform-gpu origin-top transition-[opacity,transform] duration-normal ease-out'
  const popoverContentOpenClasses = 'opacity-100 scale-100'
  const popoverContentClosedClasses = 'opacity-0 scale-95 pointer-events-none'
  const handleMount = (el) => {
    // Get trigger ref before portal (while still inside Popover container)
    const triggerEl = findSiblingSlot(el, '[data-slot="popover-trigger"]')
    if (triggerEl) contentTriggerMap.set(el, triggerEl)

    // Portal to body to escape overflow clipping
    if (el && el.parentNode !== document.body && !isSSRPortal(el)) {
      const ownerScope = el.closest('[bf-s]') ?? undefined
      createPortal(el, document.body, { ownerScope })
    }

    const ctx = useContext(PopoverContext)

    // Position content relative to trigger, clamped to viewport so a trigger
    // near an edge can't push content (and its interactive children) off-screen.
    const updatePosition = () => {
      if (!triggerEl) return
      // display:contents elements have no box model; use first element child for positioning
      const positionEl = (triggerEl.style.display === 'contents' && triggerEl.firstElementChild
        ? triggerEl.firstElementChild
        : triggerEl)
      const rect = positionEl.getBoundingClientRect()
      const align = _p.align ?? 'center'
      const side = _p.side ?? 'bottom'

      const { top, left } = clampPopoverPosition(
        rect,
        { width: el.offsetWidth, height: el.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
        side,
        align,
      )
      el.style.top = `${top}px`
      el.style.left = `${left}px`
    }

    // Track cleanup functions for global listeners
    let cleanupFns = []

    // Reactive show/hide + positioning + global listeners
    createEffect(() => {
      // Clean up previous listeners
      for (const fn of cleanupFns) fn()
      cleanupFns = []

      const isOpen = ctx.open()
      el.dataset.state = isOpen ? 'open' : 'closed'
      el.className = `${popoverContentBaseClasses} ${isOpen ? popoverContentOpenClasses : popoverContentClosedClasses} ${_p.className ?? ''}`

      if (isOpen) {
        // Anchor to the trigger while open; re-anchors on scroll/resize and
        // once more at close (see trackPosition, #2848).
        cleanupFns.push(trackPosition(updatePosition))

        // Close on click outside (content or trigger)
        const handleClickOutside = (e) => {
          if (!el.contains(e.target) && !triggerEl?.contains(e.target)) {
            ctx.onOpenChange(false)
          }
        }

        // Close on ESC
        const handleKeyDown = (e) => {
          if (e.key === 'Escape') {
            ctx.onOpenChange(false)
            triggerEl?.focus()
          }
        }

        document.addEventListener('mousedown', handleClickOutside)
        document.addEventListener('keydown', handleKeyDown)

        cleanupFns.push(
          () => document.removeEventListener('mousedown', handleClickOutside),
          () => document.removeEventListener('keydown', handleKeyDown),
        )
      }
    })
  }

  const [_s0] = $(__scope, 's0')

  { const __l = []
  createEffect(() => {
    if (_s0) {
      { const __x = _p.id
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('id', String(__v)); else _s0.removeAttribute('id') }
      }
      __l[0] = __x }
      { const __x = `${popoverContentBaseClasses} ${popoverContentClosedClasses} ${_p.className ?? ''}`
      if (!(1 in __l) || !Object.is(__l[1], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('class', String(__v)); else _s0.removeAttribute('class') }
      }
      __l[1] = __x }
    }
  }) }

  if (_s0) { (handleMount)(_s0); if (__scopeId) _s0.setAttribute('bf-po', __scopeId) }
}

hydrate('PopoverContent', { init: initPopoverContent, template: (_p) => `<div data-slot="popover-content" data-state="closed" ${(-1) != null ? 'tabindex="' + escapeAttr(-1) + '"' : ''} ${(_p.id) != null ? 'id="' + escapeAttr(_p.id) + '"' : ''} ${(`${('fixed z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden transform-gpu origin-top transition-[opacity,transform] duration-normal ease-out')} ${('opacity-0 scale-95 pointer-events-none')} ${_p.className ?? ''}`) != null ? 'class="' + escapeAttr(`${('fixed z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden transform-gpu origin-top transition-[opacity,transform] duration-normal ease-out')} ${('opacity-0 scale-95 pointer-events-none')} ${_p.className ?? ''}`) + '"' : ''} bf="s0">${__bfMarkupOrEmpty(_p.children)}</div>` })
export function PopoverContent(_p, __bfKey) { return createComponent('PopoverContent', _p, __bfKey) }
var PopoverContext = PopoverContext ?? createContext()

export function initPopoverClose(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = __scope.getAttribute('bf-s')

  const handleMount = (el) => {
    const ctx = useContext(PopoverContext)

    el.addEventListener('click', () => {
      ctx.onOpenChange(false)
    })
  }

  const [_s0] = $(__scope, 's0')

  { const __l = []
  createEffect(() => {
    if (_s0) {
      { const __x = _p.id
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('id', String(__v)); else _s0.removeAttribute('id') }
      }
      __l[0] = __x }
      { const __x = _p.className ?? ''
      if (!(1 in __l) || !Object.is(__l[1], __x)) {
        { const __v = __x; if (__v != null) _s0.setAttribute('class', String(__v)); else _s0.removeAttribute('class') }
      }
      __l[1] = __x }
    }
  }) }

  if (_s0) (handleMount)(_s0)
}

hydrate('PopoverClose', { init: initPopoverClose, template: (_p) => `<button data-slot="popover-close" type="button" ${(_p.id) != null ? 'id="' + escapeAttr(_p.id) + '"' : ''} ${(_p.className ?? '') != null ? 'class="' + escapeAttr(_p.className ?? '') + '"' : ''} bf="s0">${__bfMarkupOrEmpty(_p.children)}</button>` })
export function PopoverClose(_p, __bfKey) { return createComponent('PopoverClose', _p, __bfKey) }
export function initPopoverPreviewDemo(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = ownScopeId(__scope)

  const [open, setOpen] = createSignal(false)

  const [_s0, _s1] = $c(__scope, 's0', 's1')


  // Reactive prop bindings
  { const __m = []
  createEffect(() => {
    if (__scope) {
      if (__m[0] ??= __scope.hasAttribute('open')) __scope.open = !!(open())
    }
  }) }

  // Reactive child component props
  { const __l = []; const __m = []
  createEffect(() => {
    if (__scope) {
      { const __x = open()
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        if (__m[0] ??= __scope.hasAttribute('open')) __scope.open = !!(__x)
      }
      __l[0] = __x }
    }
  }) }

  // Initialize child components with props
  initChild('Popover', __scope, { get open() { return open() }, onOpenChange: setOpen })
  initChild('PopoverTrigger', _s0, {})
  initChild('PopoverContent', _s1, { className: "w-80" })
}

hydrate('PopoverPreviewDemo', { init: initPopoverPreviewDemo, template: (_p, __bf_key) => `${renderChild('Popover', {open: (false), children: bfChildren(`${renderChild('PopoverTrigger', {children: bfChildren(`<span class="inline-flex items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground">Open popover</span>`)}, undefined, 's0')}${renderChild('PopoverContent', {className: "w-80", children: bfChildren(`<div class="grid gap-4"><div class="space-y-2"><h4 class="font-medium leading-none">Dimensions</h4><p class="text-sm text-muted-foreground">Set the dimensions for the layer.</p></div><div class="grid gap-2"><div class="grid grid-cols-3 items-center gap-4"><span class="text-sm">Width</span><input class="col-span-2 h-8 rounded-md border bg-background px-3 text-sm" value="100%" /></div><div class="grid grid-cols-3 items-center gap-4"><span class="text-sm">Max. width</span><input class="col-span-2 h-8 rounded-md border bg-background px-3 text-sm" value="300px" /></div><div class="grid grid-cols-3 items-center gap-4"><span class="text-sm">Height</span><input class="col-span-2 h-8 rounded-md border bg-background px-3 text-sm" value="25px" /></div><div class="grid grid-cols-3 items-center gap-4"><span class="text-sm">Max. height</span><input class="col-span-2 h-8 rounded-md border bg-background px-3 text-sm" value="none" /></div></div></div>`)}, undefined, 's1')}`)}, undefined, 's2')}`, comment: true, keyRelay: true })
export function PopoverPreviewDemo(_p, __bfKey) { return createComponent('PopoverPreviewDemo', _p, __bfKey) }
export function initPopoverBasicDemo(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = ownScopeId(__scope)

  const [open, setOpen] = createSignal(false)

  const [_s0, _s1] = $c(__scope, 's0', 's1')


  // Reactive prop bindings
  { const __m = []
  createEffect(() => {
    if (__scope) {
      if (__m[0] ??= __scope.hasAttribute('open')) __scope.open = !!(open())
    }
  }) }

  // Reactive child component props
  { const __l = []; const __m = []
  createEffect(() => {
    if (__scope) {
      { const __x = open()
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        if (__m[0] ??= __scope.hasAttribute('open')) __scope.open = !!(__x)
      }
      __l[0] = __x }
    }
  }) }

  // Initialize child components with props
  initChild('Popover', __scope, { get open() { return open() }, onOpenChange: setOpen })
  initChild('PopoverTrigger', _s0, {})
  initChild('PopoverContent', _s1, {})
}

hydrate('PopoverBasicDemo', { init: initPopoverBasicDemo, template: (_p, __bf_key) => `${renderChild('Popover', {open: (false), children: bfChildren(`${renderChild('PopoverTrigger', {children: bfChildren(`<span class="inline-flex items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground">Click me</span>`)}, undefined, 's0')}${renderChild('PopoverContent', {children: bfChildren(`<div class="space-y-2"><h4 class="font-medium leading-none">About</h4><p class="text-sm text-muted-foreground">This is a basic popover with simple text content. It opens on click and closes when you click outside or press ESC.</p></div>`)}, undefined, 's1')}`)}, undefined, 's2')}`, comment: true, keyRelay: true })
export function PopoverBasicDemo(_p, __bfKey) { return createComponent('PopoverBasicDemo', _p, __bfKey) }
export function initPopoverFormDemo(__scope, _p = {}) {
  if (!__scope) return
  const __scopeId = ownScopeId(__scope)

  const [open, setOpen] = createSignal(false)
  const [saved, setSaved] = createSignal(false)
  const handleSave = () => {
    setSaved(true)
    setTimeout(() => {
      setSaved(false)
      setOpen(false)
    }, 1500)
  }

  const [_s3, _s2] = $(__scope, '^s3', '^s2')
  const [_s0, _s4, _s1] = $c(__scope, 's0', 's4', 's1')

  insert(__scope, '^s2', () => saved(), {
    template: () => { const __slots = []; return { html: `<!--bf-cond-start:^s2-->${__bfSlot('Saved!', __slots)}<!--bf-cond-end:^s2-->`, slots: __slots } },
    bindEvents: (__branchScope, { isFirstRun: __bfFirstRun = false } = {}) => {
    }
  }, {
    template: () => { const __slots = []; return { html: `<!--bf-cond-start:^s2-->${__bfSlot('Save', __slots)}<!--bf-cond-end:^s2-->`, slots: __slots } },
    bindEvents: (__branchScope, { isFirstRun: __bfFirstRun = false } = {}) => {
    }
  })

  if (_s3) _s3.addEventListener('click', handleSave)

  // Reactive prop bindings
  { const __m = []
  createEffect(() => {
    if (__scope) {
      if (__m[0] ??= __scope.hasAttribute('open')) __scope.open = !!(open())
    }
  }) }

  // Reactive child component props
  { const __l = []; const __m = []
  createEffect(() => {
    if (__scope) {
      { const __x = open()
      if (!(0 in __l) || !Object.is(__l[0], __x)) {
        if (__m[0] ??= __scope.hasAttribute('open')) __scope.open = !!(__x)
      }
      __l[0] = __x }
    }
  }) }

  // Initialize child components with props
  initChild('Popover', __scope, { get open() { return open() }, onOpenChange: setOpen })
  initChild('PopoverTrigger', _s0, {})
  initChild('PopoverContent', _s4, { align: "start", className: "w-80" })
  initChild('PopoverClose', _s1, { className: "inline-flex items-center justify-center rounded-md border bg-background px-3 py-1.5 text-sm hover:bg-accent" })
}

hydrate('PopoverFormDemo', { init: initPopoverFormDemo, template: (_p, __bf_key) => `${renderChild('Popover', {open: (false), children: bfChildren(`${renderChild('PopoverTrigger', {children: bfChildren(`<span class="inline-flex items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground"><svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"></path><circle cx="12" cy="12" r="3"></circle></svg><span>Settings</span></span>`)}, undefined, 's0')}${renderChild('PopoverContent', {align: "start", className: "w-80", children: bfChildren(`<div class="grid gap-4"><div class="space-y-2"><h4 class="font-medium leading-none">Notifications</h4><p class="text-sm text-muted-foreground">Configure how you receive notifications.</p></div><div class="grid gap-3"><div class="flex items-center justify-between"><label class="text-sm" for="popover-email">Email</label><input id="popover-email" type="email" placeholder="you@example.com" class="h-8 w-48 rounded-md border bg-background px-3 text-sm" /></div><div class="flex items-center justify-between"><label class="text-sm" for="popover-frequency">Frequency</label><select id="popover-frequency" class="h-8 w-48 rounded-md border bg-background px-3 text-sm"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></div></div><div class="flex justify-between">${renderChild('PopoverClose', {className: "inline-flex items-center justify-center rounded-md border bg-background px-3 py-1.5 text-sm hover:bg-accent", children: bfChildren(`<span>Cancel</span>`)}, undefined, 's1')}<button type="button" class="inline-flex items-center justify-center rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90" bf="^s3">${(false) ? `<!--bf-cond-start:^s2-->${escapeText('Saved!')}<!--bf-cond-end:^s2-->` : `<!--bf-cond-start:^s2-->${escapeText('Save')}<!--bf-cond-end:^s2-->`}</button></div></div>`)}, undefined, 's4')}`)}, undefined, 's5')}`, comment: true, keyRelay: true })
export function PopoverFormDemo(_p, __bfKey) { return createComponent('PopoverFormDemo', _p, __bfKey) }

// ---- inlined ui/lib/track-position.ts ----
/**
 * BarefootJS UI - Floating-element position tracking
 *
 * Keeps a `position: fixed` overlay (menu, popover, listbox, hover card)
 * anchored to its trigger for as long as it is open. Shared by every
 * `ui/` overlay that positions itself from `getBoundingClientRect()` so
 * the decision below is made in one place (#2848).
 *
 * Internal to `ui/` — not part of `@barefootjs/client`'s public runtime
 * surface (moved out in #3090: this is floating-UI plumbing used only by
 * `ui/` components, not a general-purpose reactive primitive).
 */
/**
 * Run `update` now, re-run it on every scroll (capture phase, so a
 * nested scroll container counts too) and on resize, and return the
 * dispose that detaches both listeners.
 *
 * The dispose re-runs `update` ONCE, synchronously, before detaching —
 * that final sample is the whole point of this helper. `scroll` events
 * are coalesced per rendering frame and report the scroll position at
 * dispatch time, not at scroll time. A programmatic scroll that landed
 * in the current frame (a `focus()` on an offscreen item, a
 * `scrollIntoView()`) has therefore not dispatched yet when a close
 * runs in the same frame; the listener is gone by the time the event
 * fires, and whatever position the listener would have written is lost.
 * Without the final sample the closed element's inline position depends
 * on whether a frame boundary happened to fall between that scroll and
 * the close — measured as the `dropdown-menu` idempotence oracle
 * landing on `top: -580px` / `-606px` / `33px` for the same action
 * sequence. Sampling once at dispose makes the closed position a
 * function of the geometry at close time only.
 *
 * (An `overflow: hidden` scroll lock does not narrow this window: it
 * blocks user gestures, never programmatic scrolling, on `html` and
 * `body` alike — verified in Chromium against the fixture-hydrate host.)
 *
 * @param update - Positions the element from current geometry.
 * @returns Dispose: re-runs `update` once, then detaches the listeners.
 */
export function trackPosition(update) {
    update();
    const onChange = () => update();
    window.addEventListener('scroll', onChange, true);
    window.addEventListener('resize', onChange);
    return () => {
        window.removeEventListener('scroll', onChange, true);
        window.removeEventListener('resize', onChange);
        update();
    };
}

// ---- inlined ui/lib/clamp-position.ts ----
/**
 * Compute the viewport-clamped `{ top, left }` for content positioned
 * relative to a trigger rect. A pure function (no DOM reads/writes) — lives
 * here in `ui/lib/`, not beside `PopoverContent` in
 * `ui/components/ui/popover/`, for two reasons: `popover/index.test.tsx`
 * can import and exercise it directly instead of relying only on the
 * geometry-dependent e2e test that originally surfaced the bug (a trigger
 * near the viewport edge could position content partly or fully off-screen,
 * with a `position: fixed` overlay unreachable by scroll); and
 * `packages/adapter-tests`'s `snapshot-generator.ts` already inlines a
 * `../../../lib/<name>` import into the compiled fixture bundle
 * (`inlineUiLibImports`) the same way it does for `track-position` — a
 * same-directory sibling `.ts` import is NOT inlined the same way, and the
 * `fixture-hydrate`/`oracle` e2e harness serves each fixture's compiled
 * client bundle as a single file with no route for a same-directory sibling
 * module, so that shape 404s loading `./clamp-position` as a real ES module
 * in a real browser (measured on CI, not merely reasoned about).
 *
 * Both axes are bounded to `[gap, viewport - contentSize - gap]`, keeping
 * content anchored as close to the trigger as the viewport allows instead
 * of running off any edge (mirrors `context-menu`'s own floor/ceiling
 * clamp, a distinct computation for a distinct problem — that one
 * repositions from an absolute mouse coordinate, this one from a trigger
 * rect with side/align — so not extracted as one shared function; the two
 * happen to sit in the same directory only because of the constraint above,
 * not because `clampPopoverPosition` is Popover-agnostic).
 */
export function clampPopoverPosition(triggerRect, contentSize, viewport, side, align, gap = 4) {
    let top;
    if (side === 'bottom') {
        const maxTop = viewport.height - contentSize.height - gap;
        top = Math.max(gap, Math.min(triggerRect.bottom + gap, maxTop));
    }
    else {
        top = Math.max(gap, triggerRect.top - contentSize.height - gap);
    }
    const maxLeft = viewport.width - contentSize.width - gap;
    let left;
    if (align === 'start') {
        left = Math.max(gap, Math.min(triggerRect.left, maxLeft));
    }
    else if (align === 'end') {
        left = Math.max(gap, Math.min(triggerRect.right - contentSize.width, maxLeft));
    }
    else {
        // center
        const centered = triggerRect.left + triggerRect.width / 2 - contentSize.width / 2;
        left = Math.max(gap, Math.min(centered, maxLeft));
    }
    return { top, left };
}
