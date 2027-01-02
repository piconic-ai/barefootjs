/** @jsxImportSource hono/jsx */
import { serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import type { Child } from '../../../types'

interface SlotProps {
  /** Child element to merge props with */
  children?: Child
  /** CSS class to merge with child's class */
  className?: string
  /** Additional props to merge with child element */
  [key: string]: unknown
}
function isValidElement(element: unknown): element is { tag: unknown; props: Record<string, unknown> } {
  return !!(element && typeof element === 'object' && 'tag' in element && 'props' in element)
}

type SlotPropsWithHydration = SlotProps & {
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

export type { SlotProps }

export function Slot({ children, className, __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": _dataKey, ...props }: SlotPropsWithHydration = {} as SlotPropsWithHydration) {
  const __bf = bfScope('Slot', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Slot', {})
  }

  if (children && isValidElement(children)) {
    const Tag = children.tag as any
    const childProps = children.props
    const childClass = (childProps.className as string) || ''
    const childChildren = childProps.children
    const mergedClass = [className, childClass].filter(Boolean).join(' ')
    return (
      <Tag {...(children.props)} {...props} className={([className, (((children.props).className) || '')].filter(Boolean).join(' ')) || undefined} __instanceId={`${__scopeId}_s0`} __bfParentProps={__bfPropsJson} __bfNoSerialize={true} __bfParent={__scopeId} __bfMount={'s0'} bf-s={__scopeId} __bfRow={__bfRow} __bfUnit={__bf.unit}>{(children.props).children}</Tag>
    )
  }
  return (
    <>{children}</>
  )
}
