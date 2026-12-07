/** @jsxImportSource hono/jsx */
import { serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import { createContext, useContext, createEffect, createPortal, isSSRPortal, findSiblingSlot, provideContextSSR } from '@barefootjs/hono/client-shim'
import { trackPosition } from '../../../lib/track-position'
import type { ButtonHTMLAttributes, HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { clampPopoverPosition } from '../../../lib/clamp-position'
import { collectSsrPortalElement } from '@barefootjs/hono/portals'

interface PopoverContextValue {
  open: () => boolean
  onOpenChange: (open: boolean) => void
}

const PopoverContext = createContext<PopoverContextValue>()

const popoverClasses = 'relative inline-block'

const popoverTriggerClasses = 'inline-flex items-center disabled:pointer-events-none disabled:opacity-50'

const popoverContentBaseClasses = 'fixed z-50 w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden transform-gpu origin-top transition-[opacity,transform] duration-normal ease-out'

const popoverContentOpenClasses = 'opacity-100 scale-100'

const popoverContentClosedClasses = 'opacity-0 scale-95 pointer-events-none'

interface PopoverProps extends HTMLBaseAttributes {
  /** Whether the popover is open */
  open?: boolean
  /** Callback when open state should change */
  onOpenChange?: (open: boolean) => void
  /** PopoverTrigger and PopoverContent */
  children?: Child
}

function warnIfMisusedTrigger(el: HTMLElement, componentName: string): void {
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

interface PopoverTriggerProps extends ButtonHTMLAttributes {
  /** Whether disabled */
  disabled?: boolean
  /**
   * Render the child element as the trigger instead of PopoverTrigger's own
   * `<button>`. Required whenever `children` is itself an interactive element
   * (e.g. `<Button>`) — without it, the nested `<button>` gets auto-closed by the
   * HTML parser and the popover silently never opens.
   */
  asChild?: boolean
  /** Trigger content */
  children?: Child
}

interface PopoverContentProps extends HTMLBaseAttributes {
  /** Popover content */
  children?: Child
  /** Alignment relative to trigger */
  align?: 'start' | 'center' | 'end'
  /** Side relative to trigger */
  side?: 'top' | 'bottom'
}

interface PopoverCloseProps extends ButtonHTMLAttributes {
  /** Button content */
  children?: Child
}

export type { PopoverProps, PopoverTriggerProps, PopoverContentProps, PopoverCloseProps }

export function Popover(__allProps: PopoverProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('Popover', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
  const __scopeId = __bf.id
  // The loops around a call extend this path; see renderLoop.
  const __bfRow = __bf.row

  // Serialize props for client hydration — root mounts only. A child's bf-p
  // is never read (it gets props live via initChild), and noSerialize
  // says the same for a component that is its parent's entire JSX body, so
  // neither one pays for — or can fail SSR on — a value nothing will read.
  let __bfPropsJson = __bf.link.parentProps
  if (!__bf.link.child && !__bf.link.noSerialize) {
    const __hydrateProps: Record<string, unknown> = {}
    if (!(typeof props.open === 'object' && props.open !== null && 'isEscaped' in props.open)) __hydrateProps['open'] = props.open
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Popover', {})
  }

  return (
    <>{provideContextSSR(PopoverContext, {
      open: () => props.open ?? false,
      onOpenChange: props.onOpenChange ?? (() => {}),
    }, <><div data-slot="popover" id={props.id} className={`${popoverClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}>{props.children}</div></>)}</>
  )
}

export function PopoverTrigger(__allProps: PopoverTriggerProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('PopoverTrigger', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
  const __scopeId = __bf.id
  // The loops around a call extend this path; see renderLoop.
  const __bfRow = __bf.row

  // Serialize props for client hydration — root mounts only. A child's bf-p
  // is never read (it gets props live via initChild), and noSerialize
  // says the same for a component that is its parent's entire JSX body, so
  // neither one pays for — or can fail SSR on — a value nothing will read.
  let __bfPropsJson = __bf.link.parentProps
  if (!__bf.link.child && !__bf.link.noSerialize) {
    const __hydrateProps: Record<string, unknown> = {}
    if (!(typeof props.disabled === 'object' && props.disabled !== null && 'isEscaped' in props.disabled)) __hydrateProps['disabled'] = props.disabled
    if (!(typeof props.asChild === 'object' && props.asChild !== null && 'isEscaped' in props.asChild)) __hydrateProps['asChild'] = props.asChild
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'PopoverTrigger', {})
  }

  if (props.asChild) {
    return (
      <span data-slot="popover-trigger" aria-expanded="false" style="display:contents" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1">{props.children}</span>
    )
  }
  return (
    <button data-slot="popover-trigger" type="button" aria-expanded="false" id={props.id} disabled={(props.disabled ?? false) || undefined} className={`${popoverTriggerClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</button>
  )
}

export function PopoverContent(__allProps: PopoverContentProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('PopoverContent', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
  const __scopeId = __bf.id
  // The loops around a call extend this path; see renderLoop.
  const __bfRow = __bf.row

  // Serialize props for client hydration — root mounts only. A child's bf-p
  // is never read (it gets props live via initChild), and noSerialize
  // says the same for a component that is its parent's entire JSX body, so
  // neither one pays for — or can fail SSR on — a value nothing will read.
  let __bfPropsJson = __bf.link.parentProps
  if (!__bf.link.child && !__bf.link.noSerialize) {
    const __hydrateProps: Record<string, unknown> = {}
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    if (!(typeof props.align === 'object' && props.align !== null && 'isEscaped' in props.align)) __hydrateProps['align'] = props.align
    if (!(typeof props.side === 'object' && props.side !== null && 'isEscaped' in props.side)) __hydrateProps['side'] = props.side
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'PopoverContent', {})
  }

  return (
    <>{collectSsrPortalElement(__scopeId, <div data-slot="popover-content" data-state="closed" tabindex={-1} id={props.id} className={`${popoverContentBaseClasses} ${popoverContentClosedClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0" bf-po={__scopeId}>{props.children}</div>)}</>
  )
}

export function PopoverClose(__allProps: PopoverCloseProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('PopoverClose', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
  const __scopeId = __bf.id
  // The loops around a call extend this path; see renderLoop.
  const __bfRow = __bf.row

  // Serialize props for client hydration — root mounts only. A child's bf-p
  // is never read (it gets props live via initChild), and noSerialize
  // says the same for a component that is its parent's entire JSX body, so
  // neither one pays for — or can fail SSR on — a value nothing will read.
  let __bfPropsJson = __bf.link.parentProps
  if (!__bf.link.child && !__bf.link.noSerialize) {
    const __hydrateProps: Record<string, unknown> = {}
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'PopoverClose', {})
  }

  return (
    <button data-slot="popover-close" type="button" id={props.id} className={props.className ?? ''} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</button>
  )
}
