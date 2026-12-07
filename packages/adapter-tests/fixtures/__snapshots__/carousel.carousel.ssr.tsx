/** @jsxImportSource hono/jsx */
import { serializeHydrationProps } from '@barefootjs/hono/utils'
import { bfScope } from '@barefootjs/hono/scope-ids'
import { createContext, useContext, createSignal, createMemo, createEffect, onCleanup, provideContextSSR } from '@barefootjs/hono/client-shim'
import type { HTMLBaseAttributes, ButtonHTMLAttributes } from '@barefootjs/jsx'
import type { Child } from '../../../types'
import { ChevronLeftIcon, ChevronRightIcon } from '../icon'

type EmblaOptionsType = {
  axis?: 'x' | 'y'
  loop?: boolean
  align?: 'start' | 'center' | 'end'
  dragFree?: boolean
  containScroll?: 'trimSnaps' | 'keepSnaps' | false
  [key: string]: any
}

type EmblaCarouselType = {
  scrollPrev: () => void
  scrollNext: () => void
  canScrollPrev: () => boolean
  canScrollNext: () => boolean
  on: (event: any, callback: () => void) => any
  destroy: () => void
}

interface CarouselContextValue {
  orientation: 'horizontal' | 'vertical'
  scrollPrev: () => void
  scrollNext: () => void
  canScrollPrev: () => boolean
  canScrollNext: () => boolean
  setApi: (api: EmblaCarouselType) => void
  setCanScrollPrev: (v: boolean) => void
  setCanScrollNext: (v: boolean) => void
}

const CarouselContext = createContext<CarouselContextValue>()

const carouselClasses = 'relative'

const carouselItemClasses = 'min-w-0 shrink-0 grow-0 basis-full'

const carouselButtonBaseClasses = 'inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] border border-input bg-background text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:hover:bg-input/50 absolute h-8 w-8 rounded-full'

interface CarouselProps extends HTMLBaseAttributes {
  /** Scroll orientation */
  orientation?: 'horizontal' | 'vertical'
  /** Embla Carousel options */
  opts?: EmblaOptionsType
  /** Carousel content */
  children?: Child
}

interface CarouselContentProps extends HTMLBaseAttributes {
  /** Carousel items */
  children?: Child
  /** Orientation override (read from parent via data attribute during SSR) */
  orientation?: 'horizontal' | 'vertical'
}

interface CarouselItemProps extends HTMLBaseAttributes {
  /** Scroll orientation (must match parent Carousel) */
  orientation?: 'horizontal' | 'vertical'
  /** Slide content */
  children?: Child
}

interface CarouselPreviousProps extends ButtonHTMLAttributes {
  /** Scroll orientation (must match parent Carousel) */
  orientation?: 'horizontal' | 'vertical'
  /** Button content override */
  children?: Child
}

const prevHorizontalClasses = '-left-12 top-1/2 -translate-y-1/2'

const prevVerticalClasses = '-top-12 left-1/2 -translate-x-1/2 rotate-90'

interface CarouselNextProps extends ButtonHTMLAttributes {
  /** Scroll orientation (must match parent Carousel) */
  orientation?: 'horizontal' | 'vertical'
  /** Button content override */
  children?: Child
}

const nextHorizontalClasses = '-right-12 top-1/2 -translate-y-1/2'

const nextVerticalClasses = '-bottom-12 left-1/2 -translate-x-1/2 rotate-90'

export type { CarouselProps, CarouselContentProps, CarouselItemProps, CarouselPreviousProps, CarouselNextProps }

export function Carousel(__allProps: CarouselProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const canScrollPrev = () => false
  const setCanScrollPrev: (valueOrFn: boolean | ((prev: boolean) => boolean)) => void = () => {}
  const canScrollNext = () => true
  const setCanScrollNext: (valueOrFn: boolean | ((prev: boolean) => boolean)) => void = () => {}
  const orientation = () => props.orientation ?? 'horizontal'
  let emblaApi: EmblaCarouselType | undefined
  const scrollPrev = () => emblaApi?.scrollPrev()
  const scrollNext = () => emblaApi?.scrollNext()
  const __bf = bfScope('Carousel', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.orientation === 'object' && props.orientation !== null && 'isEscaped' in props.orientation)) __hydrateProps['orientation'] = props.orientation
    if (!(typeof props.opts === 'object' && props.opts !== null && 'isEscaped' in props.opts)) __hydrateProps['opts'] = props.opts
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'Carousel', {})
  }

  return (
    <>{provideContextSSR(CarouselContext, {
      orientation: orientation(),
      scrollPrev,
      scrollNext,
      canScrollPrev,
      canScrollNext,
      setApi: (api: EmblaCarouselType) => { emblaApi = api },
      setCanScrollPrev,
      setCanScrollNext,
    }, <><div data-slot="carousel" role="region" aria-roledescription="carousel" className={`${carouselClasses} ${props.className ?? ''}`} tabindex={0} data-orientation={orientation()} data-opts={props.opts ? JSON.stringify(props.opts) : undefined} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div></>)}</>
  )
}

export function CarouselContent(__allProps: CarouselContentProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const orientation = () => props.orientation ?? 'horizontal'
  const directionClasses = () => orientation() === 'vertical' ? 'flex-col -mt-4' : 'flex -ml-4'
  const __bf = bfScope('CarouselContent', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.orientation === 'object' && props.orientation !== null && 'isEscaped' in props.orientation)) __hydrateProps['orientation'] = props.orientation
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CarouselContent', {})
  }

  return (
    <div data-slot="carousel-viewport" className="overflow-hidden" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})}><div data-slot="carousel-content" className={`${directionClasses()} ${props.className ?? ''}`} style="transform: translate3d(0px, 0px, 0px);" bf="s0">{props.children}</div></div>
  )
}

export function CarouselItem(__allProps: CarouselItemProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const paddingClass = () => (props.orientation ?? 'horizontal') === 'vertical' ? 'pt-4' : 'pl-4'
  const __bf = bfScope('CarouselItem', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.orientation === 'object' && props.orientation !== null && 'isEscaped' in props.orientation)) __hydrateProps['orientation'] = props.orientation
    if (!(typeof props.children === 'object' && props.children !== null && 'isEscaped' in props.children)) __hydrateProps['children'] = props.children
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CarouselItem', {})
  }

  return (
    <div data-slot="carousel-item" role="group" aria-roledescription="slide" className={`${carouselItemClasses} ${paddingClass()} ${props.className ?? ''}`} bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s0">{props.children}</div>
  )
}

export function CarouselPrevious(__allProps: CarouselPreviousProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const orientation = () => props.orientation ?? 'horizontal'
  const positionClasses = () => orientation() === 'vertical' ? prevVerticalClasses : prevHorizontalClasses
  const __bf = bfScope('CarouselPrevious', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.orientation === 'object' && props.orientation !== null && 'isEscaped' in props.orientation)) __hydrateProps['orientation'] = props.orientation
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CarouselPrevious', {})
  }

  return (
    <button data-slot="carousel-previous" type="button" className={`${carouselButtonBaseClasses} ${positionClasses()} ${props.className ?? ''}`} disabled aria-label="Previous slide" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1"><ChevronLeftIcon size="sm" __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} /><span className="sr-only">Previous slide</span></button>
  )
}

export function CarouselNext(__allProps: CarouselNextProps & { __instanceId?: string; __bfScope?: string; __bfChild?: boolean; __bfNoSerialize?: boolean; __bfParentProps?: string; __bfParent?: string; __bfMount?: string; __bfRow?: string; __bfUnit?: string; __bfServerParent?: string; __bfServerMount?: string; __bfUnsendable?: Record<string, string>; "data-key"?: string | number }) {
  const { __instanceId, __bfScope, __bfChild, __bfNoSerialize, __bfParentProps, __bfParent, __bfMount, __bfRow: __bfRowIn, __bfUnit, __bfServerParent: _bfServerParent, __bfServerMount: _bfServerMount, __bfUnsendable, "data-key": __dataKey, ...props } = __allProps
  const orientation = () => props.orientation ?? 'horizontal'
  const positionClasses = () => orientation() === 'vertical' ? nextVerticalClasses : nextHorizontalClasses
  const __bf = bfScope('CarouselNext', { instance: __instanceId, scope: __bfScope, row: __bfRowIn, unit: __bfUnit, link: { child: __bfChild, noSerialize: __bfNoSerialize, parentProps: __bfParentProps, host: __bfParent, mount: __bfMount }, unsendable: __bfUnsendable, received: arguments[0] ?? {} })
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
    if (!(typeof props.orientation === 'object' && props.orientation !== null && 'isEscaped' in props.orientation)) __hydrateProps['orientation'] = props.orientation
    __bfPropsJson = __bf.link.parentProps || serializeHydrationProps(__hydrateProps, 'CarouselNext', {})
  }

  return (
    <button data-slot="carousel-next" type="button" className={`${carouselButtonBaseClasses} ${positionClasses()} ${props.className ?? ''}`} aria-label="Next slide" bf-s={__scopeId} {...(__bf.link.host ? { "bf-h": __bf.link.host } : {})} {...(__bf.link.mount ? { "bf-m": __bf.link.mount } : {})} {...(__bf.callSite ? { "bf-call": __bf.callSite } : {})} {...(!__bf.link.child ? { "bf-r": "" } : {})} {...(!__bf.link.child && __bfPropsJson ? { "bf-p": __bfPropsJson } : {})} {...(__dataKey !== undefined ? { "data-key": __dataKey } : {})} bf="s1"><ChevronRightIcon size="sm" __instanceId={`${__scopeId}_s0`} __bfChild={true} __bfParent={__scopeId} __bfMount={'s0'} __bfRow={__bfRow} __bfUnit={__bf.unit} /><span className="sr-only">Next slide</span></button>
  )
}
