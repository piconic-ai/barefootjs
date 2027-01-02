/**
 * BarefootJS - Apply Rest Attributes Helper
 *
 * Applies spread attributes to HTML elements at hydration time.
 * Used when spread props cannot be statically expanded (open types).
 */

import { beginTurn, createEffect, endTurn } from '@barefootjs/client/reactive'
import { classifyDOMProp, type DOMPropClassification } from '@barefootjs/shared'
import { styleToCss } from './style.ts'
import { SAFE_ATTR_NAME, omitsAttr } from './spread-attrs.ts'

/**
 * Convert a JSX event prop name to a DOM event name for addEventListener.
 * Handles: camelCase → lowercase, plus special mappings (doubleclick → dblclick).
 * Mirrors the compiler's toDomEventName in packages/jsx/src/ir-to-client-js/utils.ts.
 */
const jsxToDomEventMap: Record<string, string> = { doubleclick: 'dblclick' }
function toEventName(jsxPropName: string): string {
  const raw = (jsxPropName[2].toLowerCase() + jsxPropName.slice(3)).toLowerCase()
  return jsxToDomEventMap[raw] ?? raw
}

// Assigning these loads the resource again even when the value is unchanged.
// The compiler keeps its own copy of both lists (`jsx-to-ir.ts`).
const RELOADING_ATTRS = new Set(['src', 'srcdoc', 'data'])
const NAVIGATING_TAGS = new Set(['IFRAME', 'OBJECT', 'EMBED'])

/**
 * An `<iframe>` / `<object>` / `<embed>` with nothing listening for the load is
 * not assigned the value it already holds (#4209). A load/error handler or a
 * `ref` may be waiting for the reload, so those elements are always written.
 * `excludeKeys` names what the element's own JSX wires up.
 */
function keepsSameValue(el: Element, source: Record<string, unknown>, excludeKeys: string[], alwaysWrite?: boolean): boolean {
  return !alwaysWrite
    && NAVIGATING_TAGS.has(el.tagName)
    && ![...excludeKeys, ...Object.keys(source)].some(key => /^(on(load|error)(capture)?|ref)$/i.test(key))
}

function setStringAttr(el: Element, name: string, value: string, keepSame: boolean): void {
  if (keepSame && RELOADING_ATTRS.has(name) && el.getAttribute(name) === value) return
  el.setAttribute(name, value)
}

/**
 * Reactively apply rest attributes from a props source onto an HTML element.
 * Runs inside a createEffect so attribute values update when props change.
 * An unchanged `value` / `checked` of an `<input>` or `<textarea>` is not
 * written again.
 *
 * @param el - The target DOM element
 * @param source - The props/rest object to read attributes from, or a thunk
 *   returning the bag of an element's own `{...expr}` (`applyLiveSpread`)
 * @param excludeKeys - Keys already handled statically (don't apply twice)
 * @param turnSite - Profile mode only (#3376): the compiler passes this spread
 *   site's handler id prefix (`<Component>#handler:<slotId>`), and every event
 *   handler wired here is bracketed with `beginTurn("<turnSite>:<event>")` /
 *   `endTurn()`, exactly like an explicit JSX `on*` handler, so the work a
 *   rest-forwarded callback triggers is attributed to an interaction turn.
 *   Production builds never pass it, so their listeners are the bare handlers.
 * @param alwaysWrite - The element's own JSX has a load/error handler or a
 *   `ref`, so a same-value `src` is assigned too (#4209).
 */
export function applyRestAttrs(
  el: Element,
  source: Record<string, unknown> | (() => unknown),
  excludeKeys: string[],
  turnSite?: string,
  alwaysWrite?: boolean,
): void {
  if (typeof source === 'function') {
    applyLiveSpread(el, source, excludeKeys, alwaysWrite)
    return
  }

  const exclude = new Set(excludeKeys)

  // Precompute classifications once — keys are stable for rest props.
  const classified: Array<{ key: string; c: DOMPropClassification }> = []
  for (const key of Object.keys(source)) {
    if (exclude.has(key)) continue
    classified.push({ key, c: classifyDOMProp(key) })
  }

  // Wire up event handlers and ref callbacks once (not reactively)
  for (const { key, c } of classified) {
    if (c.kind === 'ref') {
      const ref = source[key]
      if (typeof ref === 'function') (ref as (el: Element) => void)(el)
    } else if (c.kind === 'event') {
      const handler = source[key]
      if (typeof handler === 'function') {
        const eventName = toEventName(key)
        const handlerId = turnSite === undefined ? undefined : `${turnSite}:${eventName}`
        el.addEventListener(
          eventName,
          handlerId === undefined
            ? (handler as EventListener)
            : function (this: unknown, ...args: unknown[]) {
                // `function` + `apply` keep the DOM receiver (`this` is the
                // element) the bare listener would get.
                beginTurn(handlerId)
                try {
                  return (handler as (...a: unknown[]) => unknown).apply(this, args)
                } finally {
                  endTurn()
                }
              },
        )
      }
    }
  }

  // Filter to only attr-like entries for the reactive loop
  const attrEntries = classified.filter(
    ({ c }) => c.kind !== 'ref' && c.kind !== 'event' && c.kind !== 'skip',
  )

  // `value` / `checked` of a field the reader can edit get an effect each, so
  // another key's change does not write them back over what was typed or
  // ticked (#4372), while their own dependencies still do, as for an attribute
  // written on the element. Every other key shares one effect: a `<select>`
  // takes its value once the options exist.
  const write = ({ key, c }: { key: string; c: DOMPropClassification }) =>
    writeRestAttr(el, c, source[key], () => keepsSameValue(el, source, excludeKeys, alwaysWrite))

  // Decided once, before anything is written: `type` can be one of the keys.
  const typed = new Set(
    source.type === 'range' ? [] : attrEntries.filter(({ c }) => holdsReaderInput(el, c)),
  )

  createEffect(() => {
    for (const entry of attrEntries) if (!typed.has(entry)) write(entry)
  })
  for (const entry of typed) createEffect(() => write(entry))
}

/**
 * Whether `c` is the `value` or `checked` of a field the reader can edit. A
 * range input clamps its value to `min`/`max`, so it is written with them.
 */
function holdsReaderInput(el: Element, c: DOMPropClassification): boolean {
  const editable =
    (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range') || el.tagName === 'TEXTAREA'
  return editable && c.kind === 'property' && (c.attrName === 'value' || c.attrName === 'checked')
}

/** Write one key of a rest object onto the element, or take its attribute away. */
function writeRestAttr(el: Element, c: DOMPropClassification, value: unknown, keepSame: () => boolean): void {
  if (c.kind === 'innerHTML') {
    // `dangerouslySetInnerHTML={{ __html }}` arriving via a rest object —
    // set the element's raw innerHTML (the escape hatch), never an
    // attribute. Reactive: re-runs when `source` changes.
    const html = value as { __html?: unknown } | null | undefined
    el.innerHTML = html != null && html.__html != null ? String(html.__html) : ''
  } else if (!omitsAttr(value, c)) {
    if (c.kind === 'property' && c.attrName === 'value' && 'value' in el) {
      const strVal = String(value)
      if ((el as HTMLInputElement).value !== strVal) (el as HTMLInputElement).value = strVal
    } else if (c.kind === 'property' && c.attrName === 'checked' && 'checked' in el) {
      (el as HTMLInputElement).checked = !!value
    } else if (c.kind === 'boolean') {
      el.setAttribute(c.attrName, '')
    } else if (c.kind === 'style') {
      const css = styleToCss(value)
      if (css == null) el.removeAttribute('style')
      else el.setAttribute('style', css)
    } else {
      setStringAttr(el, c.attrName, String(value), keepSame())
    }
  } else {
    clearRestAttr(el, c)
  }
}

/** Take away a key that `omitsAttr` leaves off. */
function clearRestAttr(el: Element, c: DOMPropClassification): void {
  if (c.kind === 'property' && c.attrName === 'value' && 'value' in el) {
    (el as HTMLInputElement).value = ''
  } else if (c.kind === 'property' && c.attrName === 'checked' && 'checked' in el) {
    (el as HTMLInputElement).checked = false
  } else {
    el.removeAttribute(c.attrName)
  }
}

/** A live spread's attributes: name -> its value in the bag and how to take it away. */
type LiveAttrs = Map<string, { value: string; c: DOMPropClassification }>

const liveNameOf = (key: string) => classifyDOMProp(key).attrName.toLowerCase()

/**
 * The attributes a bag asks for, and the names it holds only as values that
 * leave the attribute off (`omitsAttr`). The first key wins a name, as the parser keeps the first of two
 * attributes the template rendered.
 */
function readLiveBag(bag: unknown, excluded: Set<string>): { next: LiveAttrs; absent: Set<string> } {
  const next: LiveAttrs = new Map()
  const absent = new Set<string>()
  if (!bag || typeof bag !== 'object') return { next, absent }
  for (const [key, raw] of Object.entries(bag)) {
    const c = classifyDOMProp(key)
    if (c.kind === 'event' || c.kind === 'ref' || c.kind === 'skip' || c.kind === 'innerHTML') continue
    if (!SAFE_ATTR_NAME.test(c.attrName) || excluded.has(liveNameOf(key))) continue
    const css = omitsAttr(raw, c) ? null : c.kind === 'style' ? styleToCss(raw) : String(raw)
    if (css == null) absent.add(c.attrName)
    else if (!next.has(c.attrName)) next.set(c.attrName, { value: css, c })
  }
  return { next, absent }
}

function removeLiveAttr(el: Element, c: DOMPropClassification): void {
  if (c.kind === 'property' && c.attrName === 'value' && 'value' in el) (el as HTMLInputElement).value = ''
  if (c.kind === 'property' && c.attrName === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = false
  el.removeAttribute(c.attrName)
}

/**
 * Keep an element in step with a spread expression (`{...attrs()}`) whose keys
 * and values may both change. The template already rendered the first bag, so
 * only attributes are synced, under the same key rules as `spreadAttrs`:
 * handlers, `ref`, `children` and `dangerouslySetInnerHTML` stay unapplied.
 * A key that leaves the bag (or turns to a value `omitsAttr` leaves off) is removed, and an
 * unchanged value is not written again. `excludeKeys` are the element's
 * explicit attributes, which the bag never touches.
 */
function applyLiveSpread(el: Element, source: () => unknown, excludeKeys: string[], alwaysWrite?: boolean): void {
  const excluded = new Set(excludeKeys.map(liveNameOf))
  let written: LiveAttrs = new Map()
  let first = true

  createEffect(() => {
    const bag = source()
    const { next, absent } = readLiveBag(bag, excluded)
    for (const [name, { value, c }] of next) {
      if (written.get(name)?.value === value) continue
      if (c.kind === 'property' && name === 'value' && 'value' in el) {
        if ((el as HTMLInputElement).value !== value) (el as HTMLInputElement).value = value
      } else if (c.kind === 'property' && name === 'checked' && 'checked' in el) {
        (el as HTMLInputElement).checked = true
      } else if (c.kind === 'boolean') {
        el.setAttribute(name, '')
      } else if (!(first && el.getAttribute(name) === value)) {
        // Hydration never reassigns what the server rendered (a `src` would reload).
        setStringAttr(el, name, value, keepsSameValue(el, bag as Record<string, unknown>, excludeKeys, alwaysWrite))
      }
    }
    // The first run may follow a write made during init, so a nullish key is
    // cleared there too, unless another key of the bag provides the name.
    if (first) for (const name of absent) if (!next.has(name)) el.removeAttribute(name)
    for (const [name, entry] of written) if (!next.has(name)) removeLiveAttr(el, entry.c)
    written = next
    first = false
  })
}
