/** @jsxImportSource hono/jsx */
import { serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import type { ButtonHTMLAttributes, HTMLBaseAttributes } from '@barefootjs/jsx'
import { createContext, useContext, createMemo, createEffect, provideContextSSR } from '@barefootjs/hono/client-shim'
import type { Child } from '../../../types'
import { ChevronDownIcon } from '../icon'

interface AccordionItemContextValue {
  open: () => boolean
  onOpenChange: (open: boolean) => void
}

const AccordionItemContext = createContext<AccordionItemContextValue>()

const accordionClasses = 'w-full'

const accordionItemClasses = 'border-b last:border-b-0'

const accordionTriggerBaseClasses = 'flex flex-1 items-start justify-between gap-4 rounded-md py-4 text-left text-sm font-medium transition-all outline-none hover:underline disabled:pointer-events-none disabled:opacity-50'

const accordionTriggerFocusClasses = 'focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]'

const accordionContentBaseClasses = 'grid transition-[grid-template-rows,visibility] duration-normal ease-out'

const accordionContentOpenClasses = 'grid-rows-[1fr] visible'

const accordionContentClosedClasses = 'grid-rows-[0fr] invisible'

const accordionContentInnerClasses = 'overflow-hidden text-sm'

interface AccordionProps extends HTMLBaseAttributes {
  /** AccordionItem components */
  children?: Child
}

interface AccordionItemProps extends HTMLBaseAttributes {
  /** Unique identifier for this item */
  value: string
  /** Whether this item is open */
  open?: boolean
  /** Whether this item is disabled */
  disabled?: boolean
  /** Callback when open state changes */
  onOpenChange?: (open: boolean) => void
  /** AccordionTrigger and AccordionContent */
  children?: Child
}

interface AccordionTriggerProps extends ButtonHTMLAttributes {
  /** Whether disabled */
  disabled?: boolean
  /** Render child element as trigger instead of built-in button */
  asChild?: boolean
  /**
   * Whether this item is open. Pass the same expression given to the
   * sibling `AccordionItem`'s `open` prop (e.g. `openItem() === 'item-1'`)
   * so `aria-expanded` is correct in the server-rendered HTML instead of
   * being corrected by a mount effect after hydration. Falls back to the
   * `AccordionItemContext`-driven effect when omitted.
   */
  open?: boolean
  /** Trigger label */
  children?: Child
}

interface AccordionContentProps extends HTMLBaseAttributes {
  /** Content to display */
  children?: Child
  /**
   * Whether this item is open. Pass the same expression given to the
   * sibling `AccordionItem`'s `open` prop (e.g. `openItem() === 'item-1'`)
   * so `data-state` and the open/closed grid classes are correct in the
   * server-rendered HTML instead of being corrected by a mount effect
   * after hydration. Falls back to the `AccordionItemContext`-driven
   * effect when omitted.
   */
  open?: boolean
}

type AccordionPropsWithHydration = AccordionProps & {
  __instanceId?: string
  __bfScope?: string
  __bfChild?: boolean
  __bfNoSerialize?: boolean
  __bfParentProps?: string
  __bfParent?: string
  __bfMount?: string
  __bfRow?: string
  __bfUnit?: string
  __bfServerParent?: string
  __bfServerMount?: string
  __bfUnsendable?: Record<string, string>
  "data-key"?: string | number
}

export type { AccordionProps, AccordionItemProps, AccordionTriggerProps, AccordionContentProps }

export function Accordion({ children, className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: AccordionPropsWithHydration = {} as AccordionPropsWithHydration) {
  const __bf = bfScope('Accordion', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    for (const [__k, __v] of Object.entries(props)) if (!(typeof __v === 'object' && __v !== null && 'isEscaped' in __v)) __hydrateProps[__k] = __v
    if (!(typeof children === 'object' && children !== null && 'isEscaped' in children)) __hydrateProps['children'] = children
    if (!(typeof className === 'object' && className !== null && 'isEscaped' in className)) __hydrateProps['className'] = className
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Accordion', {})
  }

  return (
    <div data-slot="accordion" className={`${accordionClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</div>
  )
}

export function AccordionItem(__allProps: AccordionItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('AccordionItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.value === 'object' && props.value !== null && 'isEscaped' in props.value)) __hydrateProps['value'] = props.value
    if (!(typeof props.open === 'object' && props.open !== null && 'isEscaped' in props.open)) __hydrateProps['open'] = props.open
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'AccordionItem', {})
  }

  return (
    <>{provideContextSSR(AccordionItemContext, {
      open: () => props.open ?? false,
      onOpenChange: props.onOpenChange ?? (() => {}),
    }, <><div data-slot="accordion-item" id={props.id} data-state={`${props.open ? 'open' : 'closed'}`} data-value={props.value} className={`${accordionItemClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div></>)}</>
  )
}

export function AccordionTrigger(__allProps: AccordionTriggerProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const className = props.className ?? ''
  const __bf = bfScope('AccordionTrigger', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.open === 'object' && props.open !== null && 'isEscaped' in props.open)) __hydrateProps['open'] = props.open
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'AccordionTrigger', {})
  }

  if (props.asChild) {
    return (
      <h3 className="flex" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}><span data-slot="accordion-trigger" style="display:contents" aria-expanded={`${props.open ? 'true' : 'false'}`} bf="s2">{props.children}</span></h3>
    )
  }
  return (
    <h3 className="flex" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}><button data-slot="accordion-trigger" id={props.id} className={`flex flex-1 items-start justify-between gap-4 rounded-md py-4 text-left text-sm font-medium transition-all outline-none hover:underline disabled:pointer-events-none disabled:opacity-50 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] ${className}`} disabled={(props.disabled) || undefined} aria-expanded={`${props.open ? 'true' : 'false'}`} aria-disabled={(props.disabled) || undefined} bf="s1">{props.children}<ChevronDownIcon size="sm" className={`text-muted-foreground pointer-events-none shrink-0 translate-y-0.5 transition-transform duration-normal`} __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} /></button></h3>
  )
}

export function AccordionContent(__allProps: AccordionContentProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const className = () => props.className ?? ''
  const __bf = bfScope('AccordionContent', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.open === 'object' && props.open !== null && 'isEscaped' in props.open)) __hydrateProps['open'] = props.open
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'AccordionContent', {})
  }

  return (
    <div data-slot="accordion-content" id={props.id} role="region" data-state={`${props.open ? 'open' : 'closed'}`} className={`${accordionContentBaseClasses} ${props.open ? accordionContentOpenClasses : accordionContentClosedClasses}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1"><div className={`overflow-hidden text-sm`}><div className={`pt-0 pb-4 ${className()}`} bf="s0">{props.children}</div></div></div>
  )
}
