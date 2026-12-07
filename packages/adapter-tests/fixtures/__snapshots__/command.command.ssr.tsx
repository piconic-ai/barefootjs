/** @jsxImportSource hono/jsx */
import { serializeHydrationProps, bfComment, bfText, bfTextEnd, escapeCommentJson } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import { createContext, useContext, createSignal, createMemo, createEffect, onCleanup, provideContextSSR } from '@barefootjs/hono/client-shim'
import { Dialog, DialogOverlay, DialogContent } from '../dialog'
import type { HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { SearchIcon } from '../icon'

interface CommandItemEntry {
  el: HTMLElement
  /** The enclosing group root (resolved once, at registration), if any. */
  group: HTMLElement | null
  value: () => string
  keywords: () => string[] | undefined
}

interface CommandContextValue {
  search: () => string
  onSearchChange: (value: string) => void
  selectedValue: () => string
  onSelect: (value: string) => void
  registerItem: (entry: CommandItemEntry) => void
  unregisterItem: (entry: CommandItemEntry) => void
  /** Every registered item, in document order (kept sorted at registration). */
  items: () => ReadonlyArray<CommandItemEntry>
  /** The registered items the current search keeps, in document order. */
  visibleItems: () => ReadonlyArray<CommandItemEntry>
  /** The registered items whose enclosing group root is `group`. */
  itemsInGroup: (group: HTMLElement) => ReadonlyArray<CommandItemEntry>
  /**
   * Whether `entry` survives the current search. Depends on `search` (and
   * the filter) only, never on the registry, so an item's own `hidden`
   * effect does not re-run when a sibling registers.
   */
  isVisible: (entry: CommandItemEntry) => boolean
}

function documentOrder(a: HTMLElement, b: HTMLElement): number {
  const pos = a.compareDocumentPosition(b)
  if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1
  if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1
  return 0
}

function insertInDocumentOrder(list: ReadonlyArray<CommandItemEntry>, entry: CommandItemEntry): CommandItemEntry[] {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (documentOrder(list[mid].el, entry.el) <= 0) lo = mid + 1
    else hi = mid
  }
  const next = list.slice()
  next.splice(lo, 0, entry)
  return next
}

const CommandContext = createContext<CommandContextValue>()

const commandRootClasses = 'flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground'

const commandInputWrapperClasses = 'flex items-center border-b px-3'

const commandInputClasses = 'flex h-10 w-full rounded-md bg-transparent py-3 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50'

const commandListClasses = 'max-h-[300px] overflow-y-auto overflow-x-hidden'

const commandGroupClasses = 'overflow-hidden p-1 text-foreground [&_[data-slot=command-group-heading]]:px-2 [&_[data-slot=command-group-heading]]:py-1.5 [&_[data-slot=command-group-heading]]:text-xs [&_[data-slot=command-group-heading]]:font-medium [&_[data-slot=command-group-heading]]:text-muted-foreground'

const commandItemClasses = 'relative flex cursor-default gap-2 select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0'

const commandEmptyClasses = 'py-6 text-center text-sm'

const commandSeparatorClasses = '-mx-1 h-px bg-border'

const commandShortcutClasses = 'ml-auto text-xs tracking-widest text-muted-foreground'

const commandDialogContentClasses = 'overflow-hidden p-0'

const commandDialogCommandClasses = '[&_[data-slot=command-input-wrapper]]:h-12'

interface CommandProps extends HTMLBaseAttributes {
  /** Custom filter function */
  filter?: (value: string, search: string, keywords?: string[]) => boolean
  /** Callback when an item is selected */
  onValueChange?: (value: string) => void
  /** Children */
  children?: Child
}

interface CommandInputProps extends HTMLBaseAttributes {
  /** Placeholder text */
  placeholder?: string
  /** Whether disabled */
  disabled?: boolean
}

interface CommandListProps extends HTMLBaseAttributes {
  /** Children */
  children?: Child
}

interface CommandEmptyProps extends HTMLBaseAttributes {
  /** Children */
  children?: Child
}

interface CommandGroupProps extends HTMLBaseAttributes {
  /** Group heading text */
  heading?: string
  /** Children */
  children?: Child
}

interface CommandItemProps extends HTMLBaseAttributes {
  /** Value for filtering and selection (defaults to textContent) */
  value?: string
  /** Keywords for search matching */
  keywords?: string[]
  /** Whether disabled */
  disabled?: boolean
  /**
   * Whether this item is the list's initial auto-selection. Pass `true` on
   * the first `CommandItem` rendered (in document order, across groups) so
   * `data-selected` renders correctly in the server-rendered HTML instead
   * of "unselected" being corrected by the root `Command`'s mount effect
   * only after hydration — the root always auto-selects the first visible
   * item once its item registry settles, and with an empty initial search
   * every item is visible, so the first-rendered item is always that
   * initial pick. Give that item an explicit `value` as well: the
   * textContent fallback only resolves after hydration, so a value-less
   * item's `data-value` still appears only then.
   */
  defaultSelected?: boolean
  /** Callback when selected */
  onSelect?: (value: string) => void
  /** Children */
  children?: Child
}

interface CommandSeparatorProps extends HTMLBaseAttributes {
}

interface CommandShortcutProps extends HTMLBaseAttributes {
  /** Children */
  children?: Child
}

interface CommandDialogProps extends HTMLBaseAttributes {
  /** Whether the dialog is open */
  open?: boolean
  /** Callback when open state changes */
  onOpenChange?: (open: boolean) => void
  /** Command filter function */
  filter?: (value: string, search: string, keywords?: string[]) => boolean
  /** Children */
  children?: Child
}

type CommandListPropsWithHydration = CommandListProps & {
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

type CommandSeparatorPropsWithHydration = CommandSeparatorProps & {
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

type CommandShortcutPropsWithHydration = CommandShortcutProps & {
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

export type { CommandProps, CommandInputProps, CommandListProps, CommandEmptyProps, CommandGroupProps, CommandItemProps, CommandSeparatorProps, CommandShortcutProps, CommandDialogProps }

export function Command(__allProps: CommandProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const search = () => ''
  const setSearch: (valueOrFn: string | ((prev: string) => string)) => void = () => {}
  const selectedValue = () => ''
  const setSelectedValue: (valueOrFn: string | ((prev: string) => string)) => void = () => {}
  const entries = () => [] as CommandItemEntry[]
  const setEntries: (valueOrFn: CommandItemEntry[] | ((prev: CommandItemEntry[]) => CommandItemEntry[])) => void = () => {}
  const filterFn = () => props.filter ?? ((value: string, search: string) => {
    if (!search) return true
    return value.toLowerCase().includes(search.toLowerCase())
  })
  const visibleItems = () => {
    const s = search()
    return entries().filter(entry => matches(entry, s))
  }
  const itemsByGroup = () => {
    const byGroup = new Map<HTMLElement | null, CommandItemEntry[]>()
    for (const entry of entries()) {
      const list = byGroup.get(entry.group)
      if (list) list.push(entry)
      else byGroup.set(entry.group, [entry])
    }
    return byGroup
  }
  const matches = (entry: CommandItemEntry, s: string): boolean => filterFn()(entry.value(), s, entry.keywords())
  const __bf = bfScope('Command', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.filter === 'object' && props.filter !== null && 'isEscaped' in props.filter)) __hydrateProps['filter'] = props.filter
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Command', {"filter":"(value: string, search: string, keywords?: string[]) => boolean"})
  }

  return (
    <>{provideContextSSR(CommandContext, {
      search,
      onSearchChange: setSearch,
      selectedValue,
      onSelect: (value: string) => {
        setSelectedValue(value)
        props.onValueChange?.(value)
      },
      registerItem: (entry: CommandItemEntry) => setEntries(prev => insertInDocumentOrder(prev, entry)),
      unregisterItem: (entry: CommandItemEntry) => setEntries(prev => prev.filter(e => e !== entry)),
      items: entries,
      visibleItems,
      itemsInGroup: (group: HTMLElement) => itemsByGroup().get(group) ?? [],
      isVisible: (entry: CommandItemEntry) => matches(entry, search()),
    }, <><div data-slot="command" id={props.id} className={`${commandRootClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div></>)}</>
  )
}

export function CommandInput(__allProps: CommandInputProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('CommandInput', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.placeholder === 'object' && props.placeholder !== null && 'isEscaped' in props.placeholder)) __hydrateProps['placeholder'] = props.placeholder
    if (!(typeof props.disabled === 'object' && props.disabled !== null && 'isEscaped' in props.disabled)) __hydrateProps['disabled'] = props.disabled
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandInput', {})
  }

  return (
    <div data-slot="command-input-wrapper" className={`flex items-center border-b px-3`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s2"><SearchIcon className="mr-2 size-4 shrink-0 opacity-50" __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} /><input data-slot="command-input" id={props.id} type="text" placeholder={props.placeholder} disabled={(props.disabled ?? false) || undefined} className={`${commandInputClasses} ${props.className ?? ''}`} autocomplete="off" bf="s1" /></div>
  )
}

export function CommandList({ className = '', children, __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: CommandListPropsWithHydration = {} as CommandListPropsWithHydration) {
  const __bf = bfScope('CommandList', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof children === 'object' && children !== null && 'isEscaped' in children)) __hydrateProps['children'] = children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandList', {})
  }

  return (
    <div data-slot="command-list" role="listbox" className={`${commandListClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</div>
  )
}

export function CommandEmpty(__allProps: CommandEmptyProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('CommandEmpty', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandEmpty', {})
  }

  return (
    <div data-slot="command-empty" id={props.id} hidden className={`${commandEmptyClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div>
  )
}

export function CommandGroup(__allProps: CommandGroupProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('CommandGroup', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.heading === 'object' && props.heading !== null && 'isEscaped' in props.heading)) __hydrateProps['heading'] = props.heading
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandGroup', {})
  }

  return (
    <div data-slot="command-group" id={props.id} role="group" className={`${commandGroupClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s3">{props.heading ? <div bf-c="s0" data-slot="command-group-heading" aria-hidden="true" bf="s2">{bfText("s1")}{props.heading}{bfTextEnd()}</div> : <>{bfComment("cond-start:s0")}{bfComment("cond-end:s0")}</>}{props.children}</div>
  )
}

export function CommandItem(__allProps: CommandItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const isDisabled = () => props.disabled ?? false
  const __bf = bfScope('CommandItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.keywords === 'object' && props.keywords !== null && 'isEscaped' in props.keywords)) __hydrateProps['keywords'] = props.keywords
    if (!(typeof props.disabled === 'object' && props.disabled !== null && 'isEscaped' in props.disabled)) __hydrateProps['disabled'] = props.disabled
    if (!(typeof props.defaultSelected === 'object' && props.defaultSelected !== null && 'isEscaped' in props.defaultSelected)) __hydrateProps['defaultSelected'] = props.defaultSelected
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandItem', {})
  }

  return (
    <div data-slot="command-item" id={props.id} role="option" data-disabled={(isDisabled()) || undefined} data-value={props.value} data-selected={`${props.defaultSelected ? 'true' : 'false'}`} className={`${commandItemClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div>
  )
}

export function CommandSeparator({ className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: CommandSeparatorPropsWithHydration = {} as CommandSeparatorPropsWithHydration) {
  const __bf = bfScope('CommandSeparator', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandSeparator', {})
  }

  return (
    <div data-slot="command-separator" role="separator" className={`${commandSeparatorClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0" />
  )
}

export function CommandShortcut({ className = '', children, __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: CommandShortcutPropsWithHydration = {} as CommandShortcutPropsWithHydration) {
  const __bf = bfScope('CommandShortcut', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof children === 'object' && children !== null && 'isEscaped' in children)) __hydrateProps['children'] = children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandShortcut', {})
  }

  return (
    <span data-slot="command-shortcut" className={`${commandShortcutClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{children}</span>
  )
}

export function CommandDialog(__allProps: CommandDialogProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": _dataKey, ...props } = __allProps
  const __bf = bfScope('CommandDialog', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.filter === 'object' && props.filter !== null && 'isEscaped' in props.filter)) __hydrateProps['filter'] = props.filter
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CommandDialog', {"filter":"(value: string, search: string, keywords?: string[]) => boolean"})
  }

  return (
    <>{bfComment(`scope:${__scopeId}${__bf.link.host ? `|h=${__bf.link.host}|m=${__bf.link.mount}` : ""}${__bfPropsJson ? `|${escapeCommentJson(__bfPropsJson)}` : ""}`)}<Dialog open={props.open ?? false} onOpenChange={props.onOpenChange ?? (() => {})} __instanceId={`${__scopeId}_s3`} __bfParentProps={__bfPropsJson} __bfNoSerialize={true} __bfParent={__scopeId} __bfMount={'s3'} bf-s={__scopeId} __bfRow={__bfRow} __bfUnit={__bf.unit}><DialogOverlay __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} /><DialogContent className={`${commandDialogContentClasses} max-w-lg p-0`} __instanceId={`${__scopeId}_s2`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s2'} __bfRow={__bfRow} __bfUnit={__bf.unit}><Command id={props.id} filter={props.filter} className={`[&_[data-slot=command-input-wrapper]]:h-12`} __instanceId={`${__scopeId}_s1`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s1'} __bfRow={__bfRow} __bfUnit={__bf.unit}>{props.children}</Command></DialogContent></Dialog>{bfComment(`/scope:${__scopeId}`)}</>
  )
}
