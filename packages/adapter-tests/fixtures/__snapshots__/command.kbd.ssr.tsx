/** @jsxImportSource hono/jsx */
import { serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import type { HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { Slot } from '../slot'

const kbdBaseClasses = 'pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3'

const kbdGroupBaseClasses = 'inline-flex items-center gap-1'

interface KbdProps extends HTMLBaseAttributes {
  /**
   * When true, renders child element with kbd styling instead of `<kbd>`.
   * Useful for custom elements with keyboard key appearance.
   * @default false
   */
  asChild?: boolean
  /**
   * Children to render inside the kbd element.
   */
  children?: Child
}

interface KbdGroupProps extends HTMLBaseAttributes {
  /**
   * When true, renders child element with group styling instead of `<kbd>`.
   * @default false
   */
  asChild?: boolean
  /**
   * Children to render inside the group.
   */
  children?: Child
}

type KbdPropsWithHydration = KbdProps & {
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

type KbdGroupPropsWithHydration = KbdGroupProps & {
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

export type { KbdProps, KbdGroupProps }

export function Kbd({ className = '', asChild = false, children, __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: KbdPropsWithHydration = {} as KbdPropsWithHydration) {
  const __bf = bfScope('Kbd', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof className === 'object' && className !== null && 'isEscaped' in className)) __hydrateProps['className'] = className
    if (!(typeof asChild === 'object' && asChild !== null && 'isEscaped' in asChild)) __hydrateProps['asChild'] = asChild
    if (!(typeof children === 'object' && children !== null && 'isEscaped' in children)) __hydrateProps['children'] = children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Kbd', {})
  }

  if (asChild) {
    return (
      <Slot className={`pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${className}`} {...props} __instanceId={`${__scopeId}_s1`} __bfParentProps={__bfPropsJson} __bfNoSerialize={true} __bfParent={__scopeId} __bfMount={'s1'} bf-s={__scopeId} __bfRow={__bfRow} __bfUnit={__bf.unit}>{children}</Slot>
    )
  }
  return (
    <kbd data-slot="kbd" className={`pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm border bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none [&_svg:not([class*=size-])]:size-3 ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</kbd>
  )
}

export function KbdGroup({ className = '', asChild = false, children, __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: KbdGroupPropsWithHydration = {} as KbdGroupPropsWithHydration) {
  const __bf = bfScope('KbdGroup', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof className === 'object' && className !== null && 'isEscaped' in className)) __hydrateProps['className'] = className
    if (!(typeof asChild === 'object' && asChild !== null && 'isEscaped' in asChild)) __hydrateProps['asChild'] = asChild
    if (!(typeof children === 'object' && children !== null && 'isEscaped' in children)) __hydrateProps['children'] = children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'KbdGroup', {})
  }

  if (asChild) {
    return (
      <Slot className={`inline-flex items-center gap-1 ${className}`} {...props} __instanceId={`${__scopeId}_s1`} __bfParentProps={__bfPropsJson} __bfNoSerialize={true} __bfParent={__scopeId} __bfMount={'s1'} bf-s={__scopeId} __bfRow={__bfRow} __bfUnit={__bf.unit}>{children}</Slot>
    )
  }
  return (
    <kbd data-slot="kbd-group" className={`inline-flex items-center gap-1 ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</kbd>
  )
}
