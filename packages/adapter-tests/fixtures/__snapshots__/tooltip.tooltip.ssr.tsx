/** @jsxImportSource hono/jsx */
import { bfText, bfTextEnd, serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import { createSignal } from '@barefootjs/hono/client-shim'
import type { HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'

type TooltipPlacement = 'top' | 'right' | 'bottom' | 'left'
const tooltipContainerClasses = 'relative inline-block'
const tooltipContentBaseClasses = 'z-50 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground whitespace-nowrap'
const tooltipTransitionClasses = 'absolute transition-[opacity,transform] duration-fast ease-out'
const tooltipContentOpenClasses = 'opacity-100 scale-100'
const tooltipContentClosedClasses = 'opacity-0 scale-95 pointer-events-none'
const placementClasses = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
  right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
  left: 'right-full top-1/2 -translate-y-1/2 mr-2',
}
const arrowClasses = {
  top: 'top-full left-1/2 -translate-x-1/2 border-t-primary border-l-transparent border-r-transparent border-b-transparent',
  right: 'right-full top-1/2 -translate-y-1/2 border-r-primary border-t-transparent border-b-transparent border-l-transparent',
  bottom: 'bottom-full left-1/2 -translate-x-1/2 border-b-primary border-l-transparent border-r-transparent border-t-transparent',
  left: 'left-full top-1/2 -translate-y-1/2 border-l-primary border-t-transparent border-b-transparent border-r-transparent',
}
interface TooltipProps extends HTMLBaseAttributes {
  /** Tooltip content text */
  content: string
  /** Trigger element */
  children?: Child
  /**
   * Placement of tooltip relative to trigger.
   * @default 'top'
   */
  placement?: TooltipPlacement
  /**
   * Delay in ms before showing tooltip on hover.
   * @default 0
   */
  delayDuration?: number
  /**
   * Delay in ms before hiding tooltip after mouse leave.
   * @default 0
   */
  closeDelay?: number
}

export type { TooltipPlacement, TooltipProps }

export function Tooltip(__allProps: TooltipProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const open = () => false
  const __bf = bfScope('Tooltip', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.content === 'object' && props.content !== null && 'isEscaped' in props.content)) __hydrateProps['content'] = props.content
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    if (!(typeof props.placement === 'object' && props.placement !== null && 'isEscaped' in props.placement)) __hydrateProps['placement'] = props.placement
    if (!(typeof props.delayDuration === 'object' && props.delayDuration !== null && 'isEscaped' in props.delayDuration)) __hydrateProps['delayDuration'] = props.delayDuration
    if (!(typeof props.closeDelay === 'object' && props.closeDelay !== null && 'isEscaped' in props.closeDelay)) __hydrateProps['closeDelay'] = props.closeDelay
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Tooltip', {})
  }

  return (
    <span data-slot="tooltip" id={props.id} className={`${tooltipContainerClasses} ${props.className ?? ''}`} aria-describedby={props.id} onMouseEnter={() => {}} onMouseLeave={() => {}} onFocus={() => {}} onBlur={() => {}} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s3"><span>{props.children}</span><div data-slot="tooltip-content" data-state={`${open() ? 'open' : 'closed'}`} className={`absolute transition-[opacity,transform] duration-fast ease-out ${({"top": "bottom-full left-1/2 -translate-x-1/2 mb-2", "right": "left-full top-1/2 -translate-y-1/2 ml-2", "bottom": "top-full left-1/2 -translate-x-1/2 mt-2", "left": "right-full top-1/2 -translate-y-1/2 mr-2"} as Record<string, string>)[props.placement ?? 'top']} z-50 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground whitespace-nowrap ${open() ? tooltipContentOpenClasses : tooltipContentClosedClasses}`} role="tooltip" id={props.id} bf="s2">{bfText("s0")}{props.content}{bfTextEnd()}<span className={`absolute w-0 h-0 border-4 ${({"top": "top-full left-1/2 -translate-x-1/2 border-t-primary border-l-transparent border-r-transparent border-b-transparent", "right": "right-full top-1/2 -translate-y-1/2 border-r-primary border-t-transparent border-b-transparent border-l-transparent", "bottom": "bottom-full left-1/2 -translate-x-1/2 border-b-primary border-l-transparent border-r-transparent border-t-transparent", "left": "left-full top-1/2 -translate-y-1/2 border-l-primary border-t-transparent border-b-transparent border-r-transparent"} as Record<string, string>)[props.placement ?? 'top']}`} aria-hidden="true" bf="s1" /></div></span>
  )
}
