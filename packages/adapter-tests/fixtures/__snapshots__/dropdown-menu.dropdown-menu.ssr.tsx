/** @jsxImportSource hono/jsx */
import { serializeHydrationProps, bfComment } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import { createContext, useContext, createSignal, createMemo, createEffect, createPortal, isSSRPortal, findSiblingSlot, provideContextSSR } from '@barefootjs/hono/client-shim'
import { trackPosition } from '../../../lib/track-position'
import { clampDropdownMenuPosition } from '../../../lib/clamp-dropdown-menu-position'
import type { ButtonHTMLAttributes, HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { CheckIcon, ChevronRightIcon } from '../icon'
import { collectSsrPortalElement } from '@barefootjs/hono/portals'

interface DropdownMenuContextValue {
  open: () => boolean
  onOpenChange: (open: boolean) => void
}

const DropdownMenuContext = createContext<DropdownMenuContextValue>()

interface DropdownMenuSubContextValue {
  subOpen: () => boolean
  onSubOpenChange: (open: boolean) => void
}

const DropdownMenuSubContext = createContext<DropdownMenuSubContextValue>()

interface DropdownMenuRadioGroupContextValue {
  value: () => string
  onValueChange: (value: string) => void
}

const DropdownMenuRadioGroupContext = createContext<DropdownMenuRadioGroupContextValue>()

const dropdownMenuClasses = 'relative inline-block'

const dropdownMenuTriggerClasses = 'inline-flex items-center disabled:pointer-events-none disabled:opacity-50'

const dropdownMenuContentBaseClasses = 'fixed z-50 min-w-[8rem] rounded-md border bg-popover p-1 shadow-md transform-gpu origin-top transition-[opacity,transform] duration-normal ease-out'

const dropdownMenuContentOpenClasses = 'opacity-100 scale-100'

const dropdownMenuContentClosedClasses = 'opacity-0 scale-95 pointer-events-none'

const dropdownMenuItemBaseClasses = 'relative flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden'

const dropdownMenuItemDefaultClasses = 'text-popover-foreground hover:bg-accent/50 focus:bg-accent focus:text-accent-foreground'

const dropdownMenuItemDisabledClasses = 'pointer-events-none opacity-50'

const dropdownMenuItemDestructiveClasses = 'text-destructive hover:bg-accent/50 focus:bg-accent focus:text-destructive'

const dropdownMenuCheckableItemClasses = 'relative flex cursor-pointer select-none items-center gap-2 rounded-sm py-1.5 pl-8 pr-2 text-sm outline-hidden'

const dropdownMenuIndicatorClasses = 'absolute left-2 flex size-3.5 shrink-0 items-center justify-center'

const dropdownMenuSubTriggerClasses = 'relative flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden'

const dropdownMenuSubContentBaseClasses = 'absolute z-50 min-w-[8rem] rounded-md border bg-popover p-1 shadow-md'

const dropdownMenuLabelClasses = 'px-2 py-1.5 text-sm font-semibold text-foreground'

const dropdownMenuSeparatorClasses = '-mx-1 my-1 h-px bg-border'

const dropdownMenuShortcutClasses = 'ml-auto text-xs tracking-widest text-muted-foreground'

interface DropdownMenuProps extends HTMLBaseAttributes {
  /** Whether the dropdown menu is open */
  open?: boolean
  /** Callback when open state should change */
  onOpenChange?: (open: boolean) => void
  /** DropdownMenuTrigger and DropdownMenuContent */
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

interface DropdownMenuTriggerProps extends ButtonHTMLAttributes {
  /** Whether disabled */
  disabled?: boolean
  /**
   * Render the child element as the trigger instead of DropdownMenuTrigger's own
   * `<button>`. Required whenever `children` is itself an interactive element
   * (e.g. `<Button>`) — without it, the nested `<button>` gets auto-closed by the
   * HTML parser and the menu silently never opens.
   */
  asChild?: boolean
  /** Trigger content (any element: button, avatar, icon, etc.) */
  children?: Child
}

interface DropdownMenuContentProps extends HTMLBaseAttributes {
  /** DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator components */
  children?: Child
  /** Alignment relative to trigger */
  align?: 'start' | 'end'
}

interface DropdownMenuItemProps extends HTMLBaseAttributes {
  /** Whether disabled */
  disabled?: boolean
  /** Callback when item is selected (menu auto-closes) */
  onSelect?: () => void
  /** Visual variant */
  variant?: 'default' | 'destructive'
  /** Item content (text, icons, shortcuts) */
  children?: Child
}

interface DropdownMenuCheckboxItemProps extends HTMLBaseAttributes {
  /** Whether the checkbox is checked */
  checked?: boolean
  /** Callback when checked state changes */
  onCheckedChange?: (checked: boolean) => void
  /** Whether disabled */
  disabled?: boolean
  /** Item content */
  children?: Child
}

interface DropdownMenuRadioGroupProps extends HTMLBaseAttributes {
  /** Currently selected value */
  value?: string
  /** Callback when value changes */
  onValueChange?: (value: string) => void
  /** RadioItem children */
  children?: Child
}

interface DropdownMenuRadioItemProps extends HTMLBaseAttributes {
  /** Value for this radio item */
  value: string
  /** Whether disabled */
  disabled?: boolean
  /** Item content */
  children?: Child
}

interface DropdownMenuSubProps extends HTMLBaseAttributes {
  /** SubTrigger and SubContent */
  children?: Child
}

interface DropdownMenuSubTriggerProps extends HTMLBaseAttributes {
  /** Whether disabled */
  disabled?: boolean
  /** Trigger content */
  children?: Child
}

interface DropdownMenuSubContentProps extends HTMLBaseAttributes {
  /** SubContent items */
  children?: Child
}

interface DropdownMenuLabelProps extends HTMLBaseAttributes {
  /** Label text */
  children?: Child
}

interface DropdownMenuSeparatorProps extends HTMLBaseAttributes {
}

interface DropdownMenuShortcutProps extends HTMLBaseAttributes {
  /** Shortcut text (e.g., "Ctrl+Q") */
  children?: Child
}

interface DropdownMenuGroupProps extends HTMLBaseAttributes {
  /** Grouped menu items */
  children?: Child
}

type DropdownMenuLabelPropsWithHydration = DropdownMenuLabelProps & {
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

type DropdownMenuSeparatorPropsWithHydration = DropdownMenuSeparatorProps & {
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

type DropdownMenuShortcutPropsWithHydration = DropdownMenuShortcutProps & {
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

type DropdownMenuGroupPropsWithHydration = DropdownMenuGroupProps & {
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

export type { DropdownMenuProps, DropdownMenuTriggerProps, DropdownMenuContentProps, DropdownMenuItemProps, DropdownMenuCheckboxItemProps, DropdownMenuRadioGroupProps, DropdownMenuRadioItemProps, DropdownMenuSubProps, DropdownMenuSubTriggerProps, DropdownMenuSubContentProps, DropdownMenuLabelProps, DropdownMenuSeparatorProps, DropdownMenuShortcutProps, DropdownMenuGroupProps }

export function DropdownMenu(__allProps: DropdownMenuProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('DropdownMenu', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenu', {})
  }

  return (
    <>{provideContextSSR(DropdownMenuContext, {
      open: () => props.open ?? false,
      onOpenChange: props.onOpenChange ?? (() => {}),
    }, <><div data-slot="dropdown-menu" id={props.id} className={`${dropdownMenuClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}>{props.children}</div></>)}</>
  )
}

export function DropdownMenuTrigger(__allProps: DropdownMenuTriggerProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('DropdownMenuTrigger', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuTrigger', {})
  }

  if (props.asChild) {
    return (
      <span data-slot="dropdown-menu-trigger" aria-expanded="false" aria-haspopup="menu" style="display:contents" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1">{props.children}</span>
    )
  }
  return (
    <button data-slot="dropdown-menu-trigger" type="button" id={props.id} aria-expanded="false" aria-haspopup="menu" disabled={(props.disabled ?? false) || undefined} className={`${dropdownMenuTriggerClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</button>
  )
}

export function DropdownMenuContent(__allProps: DropdownMenuContentProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('DropdownMenuContent', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuContent', {})
  }

  return (
    <>{collectSsrPortalElement(__scopeId, <div data-slot="dropdown-menu-content" data-state="closed" role="menu" id={props.id} tabindex={-1} className={`${dropdownMenuContentBaseClasses} ${dropdownMenuContentClosedClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0" bf-po={__scopeId}>{props.children}</div>)}</>
  )
}

export function DropdownMenuItem(__allProps: DropdownMenuItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const isDisabled = () => props.disabled ?? false
  const isDestructive = () => props.variant === 'destructive'
  const stateClasses = () => isDisabled()
    ? dropdownMenuItemDisabledClasses
    : isDestructive()
      ? dropdownMenuItemDestructiveClasses
      : dropdownMenuItemDefaultClasses
  const __bf = bfScope('DropdownMenuItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.variant === 'object' && props.variant !== null && 'isEscaped' in props.variant)) __hydrateProps['variant'] = props.variant
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuItem', {})
  }

  return (
    <div data-slot="dropdown-menu-item" role="menuitem" id={props.id} aria-disabled={(isDisabled()) || undefined} tabindex={isDisabled() ? -1 : 0} className={`${dropdownMenuItemBaseClasses} ${stateClasses()} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div>
  )
}

export function DropdownMenuCheckboxItem(__allProps: DropdownMenuCheckboxItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const isDisabled = () => props.disabled ?? false
  const __bf = bfScope('DropdownMenuCheckboxItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.checked === 'object' && props.checked !== null && 'isEscaped' in props.checked)) __hydrateProps['checked'] = props.checked
    if (!(typeof props.disabled === 'object' && props.disabled !== null && 'isEscaped' in props.disabled)) __hydrateProps['disabled'] = props.disabled
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuCheckboxItem', {})
  }

  return (
    <div data-slot="dropdown-menu-item" role="menuitemcheckbox" id={props.id} aria-checked={String(props.checked ?? false)} aria-disabled={(isDisabled()) || undefined} tabindex={isDisabled() ? -1 : 0} className={`${dropdownMenuCheckableItemClasses} ${isDisabled() ? dropdownMenuItemDisabledClasses : dropdownMenuItemDefaultClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s3"><span className={`absolute left-2 flex size-3.5 shrink-0 items-center justify-center`} bf="s2">{(props.checked ?? false) ? <>{bfComment("cond-start:s0")}<CheckIcon className="size-4" __instanceId={`${__scopeId}_s1`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s1'} __bfRow={__bfRow} __bfUnit={__bf.unit} />{bfComment("cond-end:s0")}</> : <>{bfComment("cond-start:s0")}{bfComment("cond-end:s0")}</>}</span>{props.children}</div>
  )
}

export function DropdownMenuRadioGroup(__allProps: DropdownMenuRadioGroupProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('DropdownMenuRadioGroup', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuRadioGroup', {})
  }

  return (
    <>{provideContextSSR(DropdownMenuRadioGroupContext, {
      value: () => props.value ?? '',
      onValueChange: props.onValueChange ?? (() => {}),
    }, <><div data-slot="dropdown-menu-radio-group" role="group" id={props.id} className={props.className ?? ''} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}>{props.children}</div></>)}</>
  )
}

export function DropdownMenuRadioItem(__allProps: DropdownMenuRadioItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const isDisabled = () => props.disabled ?? false
  const __bf = bfScope('DropdownMenuRadioItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.disabled === 'object' && props.disabled !== null && 'isEscaped' in props.disabled)) __hydrateProps['disabled'] = props.disabled
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuRadioItem', {})
  }

  return (
    <div data-slot="dropdown-menu-item" role="menuitemradio" id={props.id} aria-checked="false" aria-disabled={(isDisabled()) || undefined} tabindex={isDisabled() ? -1 : 0} className={`${dropdownMenuCheckableItemClasses} ${isDisabled() ? dropdownMenuItemDisabledClasses : dropdownMenuItemDefaultClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0"><span className={`absolute left-2 flex size-3.5 shrink-0 items-center justify-center`} data-slot="dropdown-menu-radio-indicator" />{props.children}</div>
  )
}

export function DropdownMenuSub(__allProps: DropdownMenuSubProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const subOpen = () => false
  const setSubOpen: (valueOrFn: boolean | ((prev: boolean) => boolean)) => void = () => {}
  const __bf = bfScope('DropdownMenuSub', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuSub', {})
  }

  return (
    <>{provideContextSSR(DropdownMenuSubContext, {
      subOpen,
      onSubOpenChange: setSubOpen,
    }, <><div data-slot="dropdown-menu-sub" id={props.id} className={`relative ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}>{props.children}</div></>)}</>
  )
}

export function DropdownMenuSubTrigger(__allProps: DropdownMenuSubTriggerProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const isDisabled = props.disabled ?? false
  const __bf = bfScope('DropdownMenuSubTrigger', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuSubTrigger', {})
  }

  return (
    <div data-slot="dropdown-menu-item" data-sub-trigger="true" role="menuitem" id={props.id} aria-haspopup="menu" aria-expanded="false" aria-disabled={(isDisabled) || undefined} tabindex={isDisabled ? -1 : 0} className={`${dropdownMenuSubTriggerClasses} ${isDisabled ? dropdownMenuItemDisabledClasses : dropdownMenuItemDefaultClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1">{props.children}<ChevronRightIcon className="ml-auto size-4" __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} /></div>
  )
}

export function DropdownMenuSubContent(__allProps: DropdownMenuSubContentProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('DropdownMenuSubContent', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuSubContent', {})
  }

  return (
    <div data-slot="dropdown-menu-sub-content" data-state="closed" role="menu" id={props.id} tabindex={-1} style="display:none" className={`${dropdownMenuSubContentBaseClasses} left-full top-0 ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div>
  )
}

export function DropdownMenuLabel({ children, className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: DropdownMenuLabelPropsWithHydration = {} as DropdownMenuLabelPropsWithHydration) {
  const __bf = bfScope('DropdownMenuLabel', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuLabel', {})
  }

  return (
    <div data-slot="dropdown-menu-label" className={`${dropdownMenuLabelClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</div>
  )
}

export function DropdownMenuSeparator({ className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: DropdownMenuSeparatorPropsWithHydration = {} as DropdownMenuSeparatorPropsWithHydration) {
  const __bf = bfScope('DropdownMenuSeparator', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuSeparator', {})
  }

  return (
    <div data-slot="dropdown-menu-separator" role="separator" className={`${dropdownMenuSeparatorClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0" />
  )
}

export function DropdownMenuShortcut({ children, className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: DropdownMenuShortcutPropsWithHydration = {} as DropdownMenuShortcutPropsWithHydration) {
  const __bf = bfScope('DropdownMenuShortcut', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuShortcut', {})
  }

  return (
    <span data-slot="dropdown-menu-shortcut" className={`${dropdownMenuShortcutClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</span>
  )
}

export function DropdownMenuGroup({ children, className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: DropdownMenuGroupPropsWithHydration = {} as DropdownMenuGroupPropsWithHydration) {
  const __bf = bfScope('DropdownMenuGroup', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DropdownMenuGroup', {})
  }

  return (
    <div data-slot="dropdown-menu-group" role="group" className={className} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</div>
  )
}
