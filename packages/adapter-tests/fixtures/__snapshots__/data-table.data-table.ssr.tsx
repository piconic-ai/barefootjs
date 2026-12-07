/** @jsxImportSource hono/jsx */
import { bfComment, bfText, bfTextEnd, serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import type { HTMLBaseAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { ChevronUpIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ArrowUpDownIcon } from '../icon'

const columnHeaderClasses = 'inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer select-none'

const paginationClasses = 'flex items-center justify-between px-2 py-4'

type SortDirection = 'asc' | 'desc' | false

interface DataTableColumnHeaderProps extends HTMLBaseAttributes {
  /** Column title */
  title: string
  /** Current sort direction */
  sorted?: SortDirection
  /** Callback when sort is toggled */
  onSort?: () => void
}

interface DataTablePaginationProps extends HTMLBaseAttributes {
  /** Whether previous page is available */
  canPrev: boolean
  /** Whether next page is available */
  canNext: boolean
  /** Callback for previous page */
  onPrev: () => void
  /** Callback for next page */
  onNext: () => void
  /** Page info label (rendered as children) */
  children?: Child
}

const paginationButtonClasses = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] border bg-background text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 h-8 px-3 has-[>svg]:px-2'

type DataTableColumnHeaderPropsWithHydration = DataTableColumnHeaderProps & {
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

type DataTablePaginationPropsWithHydration = DataTablePaginationProps & {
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

export type { DataTableColumnHeaderProps, DataTablePaginationProps, SortDirection }

export function DataTableColumnHeader({ title, sorted = false, onSort, className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: DataTableColumnHeaderPropsWithHydration) {
  const __bf = bfScope('DataTableColumnHeader', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof title === 'object' && title !== null && 'isEscaped' in title)) __hydrateProps['title'] = title
    if (!(typeof sorted === 'object' && sorted !== null && 'isEscaped' in sorted)) __hydrateProps['sorted'] = sorted
    if (!(typeof className === 'object' && className !== null && 'isEscaped' in className)) __hydrateProps['className'] = className
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DataTableColumnHeader', {})
  }

  return (
    <button data-slot="data-table-column-header" type="button" className={`${columnHeaderClasses} ${className}`} {...props} onClick={() => {}} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s6">{bfText("s0")}{title}{bfTextEnd()}{sorted === 'asc' ? <>{bfComment("cond-start:s1")}<ChevronUpIcon size="sm" __instanceId={`${__scopeId}_s2`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s2'} __bfRow={__bfRow} __bfUnit={__bf.unit} />{bfComment("cond-end:s1")}</> : <>{bfComment("cond-start:s1")}{sorted === 'desc' ? <>{bfComment("cond-start:s3")}<ChevronDownIcon size="sm" __instanceId={`${__scopeId}_s4`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s4'} __bfRow={__bfRow} __bfUnit={__bf.unit} />{bfComment("cond-end:s3")}</> : <>{bfComment("cond-start:s3")}<ArrowUpDownIcon size="sm" __instanceId={`${__scopeId}_s5`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s5'} __bfRow={__bfRow} __bfUnit={__bf.unit} />{bfComment("cond-end:s3")}</>}{bfComment("cond-end:s1")}</>}</button>
  )
}

export function DataTablePagination({ canPrev, canNext, onPrev, onNext, children, className = '', __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props }: DataTablePaginationPropsWithHydration) {
  const __bf = bfScope('DataTablePagination', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof canPrev === 'object' && canPrev !== null && 'isEscaped' in canPrev)) __hydrateProps['canPrev'] = canPrev
    if (!(typeof canNext === 'object' && canNext !== null && 'isEscaped' in canNext)) __hydrateProps['canNext'] = canNext
    if (!(typeof children === 'object' && children !== null && 'isEscaped' in children)) __hydrateProps['children'] = children
    if (!(typeof className === 'object' && className !== null && 'isEscaped' in className)) __hydrateProps['className'] = className
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'DataTablePagination', {})
  }

  return (
    <div data-slot="data-table-pagination" className={`${paginationClasses} ${className}`} {...props} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s4"><div className="text-sm text-muted-foreground">{children}</div><div className="flex items-center gap-2"><button type="button" className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] border bg-background text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 h-8 px-3 has-[>svg]:px-2`} disabled={(!canPrev) || undefined} onClick={() => {}} bf="s1"><ChevronLeftIcon size="sm" __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} />Previous</button><button type="button" className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] border bg-background text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50 h-8 px-3 has-[>svg]:px-2`} disabled={(!canNext) || undefined} onClick={() => {}} bf="s3">Next<ChevronRightIcon size="sm" __instanceId={`${__scopeId}_s2`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s2'} __bfRow={__bfRow} __bfUnit={__bf.unit} /></button></div></div>
  )
}
