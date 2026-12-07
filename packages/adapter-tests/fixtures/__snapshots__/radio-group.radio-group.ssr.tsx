/** @jsxImportSource hono/jsx */
import { serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import type { HTMLBaseAttributes, ButtonHTMLAttributes } from '@barefootjs/jsx'
import { createContext, useContext, createSignal, createEffect, createMemo, provideContextSSR } from '@barefootjs/hono/client-shim'
import type { Child } from '../../../types'

interface RadioGroupContextValue {
  value: () => string
  onValueChange: (value: string) => void
  disabled: () => boolean
}

const RadioGroupContext = createContext<RadioGroupContextValue>()

const itemBaseClasses = 'relative flex aspect-square size-4 shrink-0 rounded-full border border-input outline-none transition-[color,box-shadow]'

const itemFocusClasses = 'focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

const itemStateClasses = '[&[data-state=checked]]:border-primary [&[data-state=checked]]:bg-primary [&[data-state=checked]]:text-primary-foreground dark:bg-input/30 dark:[&[data-state=checked]]:bg-primary'

const itemErrorClasses = 'aria-[invalid]:border-destructive aria-[invalid]:ring-3 aria-[invalid]:ring-destructive/20 dark:aria-[invalid]:ring-destructive/40'

const itemDisabledClasses = 'disabled:cursor-not-allowed disabled:opacity-50'

const itemClasses = `${itemBaseClasses} ${itemFocusClasses} ${itemStateClasses} ${itemErrorClasses} ${itemDisabledClasses}`

interface RadioGroupProps extends HTMLBaseAttributes {
  /** Default selected value (for uncontrolled mode). */
  defaultValue?: string
  /** Controlled selected value. When provided, component is in controlled mode. */
  value?: string
  /** Callback when the selected value changes. */
  onValueChange?: (value: string) => void
  /** Whether the entire group is disabled. */
  disabled?: boolean
  /** RadioGroupItem children. */
  children?: Child
}

interface RadioGroupItemProps extends ButtonHTMLAttributes {
  /** Value for this radio item. */
  value: string
  /** Whether this item is disabled. */
  disabled?: boolean
  /**
   * Whether this item is the group's initial selection. Pass `true` on
   * the item whose `value` matches the parent RadioGroup's `defaultValue`
   * (or its initial `value` in controlled mode) so `aria-checked` /
   * `data-state` / the indicator dot render correctly in the
   * server-rendered HTML, instead of "unchecked" being corrected by the
   * `ref`-mount effect only after hydration.
   */
  defaultChecked?: boolean
}

export type { RadioGroupProps, RadioGroupItemProps }

export function RadioGroup(__allProps: RadioGroupProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const internalValue = () => props.defaultValue ?? ''
  const setInternalValue: (valueOrFn: string | ((prev: string) => string)) => void = () => {}
  const controlledValue = () => props.value as string | undefined
  const setControlledValue: (valueOrFn: string | undefined | ((prev: string | undefined) => string | undefined)) => void = () => {}
  const isControlled = () => props.value !== undefined
  const currentValue = () => isControlled() ? (controlledValue() ?? '') : internalValue()
  const __bf = bfScope('RadioGroup', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.defaultValue === 'object' && props.defaultValue !== null && 'isEscaped' in props.defaultValue)) __hydrateProps['defaultValue'] = props.defaultValue
    if (!(typeof props.value === 'object' && props.value !== null && 'isEscaped' in props.value)) __hydrateProps['value'] = props.value
    if (!(typeof props.disabled === 'object' && props.disabled !== null && 'isEscaped' in props.disabled)) __hydrateProps['disabled'] = props.disabled
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'RadioGroup', {})
  }

  return (
    <>{provideContextSSR(RadioGroupContext, {
      value: currentValue,
      onValueChange: (newValue: string) => {
        if (isControlled()) {
          setControlledValue(newValue)
        } else {
          setInternalValue(newValue)
        }
        props.onValueChange?.(newValue)
      },
      disabled: () => props.disabled ?? false,
    }, <><div data-slot="radio-group" role="radiogroup" id={props.id} className={`grid gap-3 ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}>{props.children}</div></>)}</>
  )
}

export function RadioGroupItem(__allProps: RadioGroupItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const __bf = bfScope('RadioGroupItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.defaultChecked === 'object' && props.defaultChecked !== null && 'isEscaped' in props.defaultChecked)) __hydrateProps['defaultChecked'] = props.defaultChecked
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'RadioGroupItem', {})
  }

  return (
    <button data-slot="radio-group-item" data-state={`${props.defaultChecked ? 'checked' : 'unchecked'}`} role="radio" aria-checked={`${props.defaultChecked ? 'true' : 'false'}`} disabled={(props.disabled ?? false) || undefined} id={props.id} className={`${itemClasses} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1"><span data-slot="radio-group-indicator" className="flex size-4 items-center justify-center" style={`${props.defaultChecked ? 'display:flex' : 'display:none'}`} bf="s0"><span className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-foreground" /></span></button>
  )
}
