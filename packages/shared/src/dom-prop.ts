/**
 * BarefootJS — DOM property classifier
 *
 * Single source of truth for "what does this JSX prop name mean in the DOM?"
 * Consumed by both the client runtime (applyRestAttrs, spreadAttrs) and the
 * compile-time emitter (emit-reactive, html-template). Adding a new special
 * case (e.g. a new boolean DOM attribute) is a one-file edit here.
 *
 * @see https://github.com/piconic-ai/barefootjs/issues/1369
 */

// ---------------------------------------------------------------------------
// Static tables
// ---------------------------------------------------------------------------

/**
 * Attributes whose assignment loads a resource even when the value is the one
 * the element already holds: an `<iframe>` navigates again, a `<video>`
 * restarts. A client write of these compares with the current value first.
 */
export const RELOADING_ATTRS: ReadonlySet<string> = new Set(['src', 'srcdoc', 'data'])

export const BOOLEAN_ATTRS: ReadonlySet<string> = new Set([
  'checked',
  'disabled',
  'readonly',
  'selected',
  'required',
  'hidden',
  'autofocus',
  'autoplay',
  'controls',
  'loop',
  'muted',
  'open',
  'multiple',
  'novalidate',
  'formnovalidate',
])

/**
 * The attributes Hono's JSX runtime writes with an empty value for `true`
 * (`booleanAttributes`, `hono/jsx/base.js`). Any other name prints the value.
 * Wider than {@link BOOLEAN_ATTRS}, which classifies dynamic bindings.
 */
const EMPTY_VALUED_ATTRS: ReadonlySet<string> = new Set([
  'allowfullscreen', 'async', 'autofocus', 'autoplay', 'checked', 'controls', 'default', 'defer', 'disabled',
  'download', 'formnovalidate', 'hidden', 'inert', 'ismap', 'itemscope', 'loop', 'multiple', 'muted', 'nomodule',
  'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed', 'selected', 'shadowrootclonable',
  'shadowrootdelegatesfocus', 'shadowrootserializable',
])

/**
 * Static markup for an intrinsic attribute written without a value
 * (`<input disabled>`, `<p title>`), which JSX reads as `true`.
 */
export function bareAttrMarkup(name: string): string {
  return EMPTY_VALUED_ATTRS.has(name) ? name : `${name}="true"`
}

/**
 * An alias table keyed by user-written names: a null-prototype object, so
 * only its own entries are aliases. On an ordinary object `table.toString`,
 * `table.constructor` or `table.__proto__` would return an inherited member
 * for a prop of that name.
 */
function aliasTable(entries: Record<string, string>): Readonly<Record<string, string>> {
  return Object.freeze(Object.assign(Object.create(null) as Record<string, string>, entries))
}

/**
 * SVG presentation attributes written camelCase in JSX that MUST be emitted
 * as kebab-case in the DOM (`strokeWidth` → `stroke-width`).
 */
const SVG_CAMEL_TO_KEBAB: Readonly<Record<string, string>> = aliasTable({
  // stroke
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  strokeDashoffset: 'stroke-dashoffset',
  strokeMiterlimit: 'stroke-miterlimit',
  strokeOpacity: 'stroke-opacity',
  // fill
  fillOpacity: 'fill-opacity',
  fillRule: 'fill-rule',
  // gradient stops
  stopColor: 'stop-color',
  stopOpacity: 'stop-opacity',
  // text presentation
  textAnchor: 'text-anchor',
  dominantBaseline: 'dominant-baseline',
  alignmentBaseline: 'alignment-baseline',
  fontFamily: 'font-family',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  fontStyle: 'font-style',
  letterSpacing: 'letter-spacing',
  wordSpacing: 'word-spacing',
  // common presentation / interaction
  pointerEvents: 'pointer-events',
  vectorEffect: 'vector-effect',
  colorInterpolation: 'color-interpolation',
  clipPath: 'clip-path',
  clipRule: 'clip-rule',
  // marker references
  markerStart: 'marker-start',
  markerMid: 'marker-mid',
  markerEnd: 'marker-end',
})

/**
 * HTML attributes written in React-style camelCase in JSX that map to a
 * lowercase (or hyphenated) HTML attribute name. Mirrors React DOM's
 * HTML attribute aliases. `className` / `htmlFor` are handled before
 * this table (they predate it); everything here is a plain rename —
 * value semantics are untouched (`readOnly` becomes the BOOLEAN_ATTRS
 * member `readonly`; `spellCheck` stays the *enumerated* — NOT boolean
 * — `spellcheck`).
 *
 * Consumed by `toHTMLAttrName` (compile-time Phase 1: `processAttributes`
 * normalizes IRAttribute.name so adapters emit the HTML name as-is) and
 * by `toHTMLAttrNameRuntime` (runtime spread paths). Names NOT in this
 * table pass through unchanged, so `data-*`, `aria-*`, and custom-element
 * attributes are never rewritten.
 */
const HTML_CAMEL_ALIASES: Readonly<Record<string, string>> = aliasTable({
  acceptCharset: 'accept-charset',
  accessKey: 'accesskey',
  allowFullScreen: 'allowfullscreen',
  autoCapitalize: 'autocapitalize',
  autoComplete: 'autocomplete',
  autoCorrect: 'autocorrect',
  autoFocus: 'autofocus',
  autoPlay: 'autoplay',
  cellPadding: 'cellpadding',
  cellSpacing: 'cellspacing',
  charSet: 'charset',
  colSpan: 'colspan',
  contentEditable: 'contenteditable',
  controlsList: 'controlslist',
  crossOrigin: 'crossorigin',
  dateTime: 'datetime',
  dirName: 'dirname',
  encType: 'enctype',
  enterKeyHint: 'enterkeyhint',
  fetchPriority: 'fetchpriority',
  formAction: 'formaction',
  formEncType: 'formenctype',
  formMethod: 'formmethod',
  formNoValidate: 'formnovalidate',
  formTarget: 'formtarget',
  frameBorder: 'frameborder',
  hrefLang: 'hreflang',
  httpEquiv: 'http-equiv',
  imageSizes: 'imagesizes',
  imageSrcSet: 'imagesrcset',
  inputMode: 'inputmode',
  itemID: 'itemid',
  itemProp: 'itemprop',
  itemRef: 'itemref',
  itemScope: 'itemscope',
  itemType: 'itemtype',
  marginHeight: 'marginheight',
  marginWidth: 'marginwidth',
  maxLength: 'maxlength',
  minLength: 'minlength',
  noModule: 'nomodule',
  noValidate: 'novalidate',
  playsInline: 'playsinline',
  popoverTarget: 'popovertarget',
  popoverTargetAction: 'popovertargetaction',
  radioGroup: 'radiogroup',
  readOnly: 'readonly',
  referrerPolicy: 'referrerpolicy',
  rowSpan: 'rowspan',
  spellCheck: 'spellcheck',
  srcDoc: 'srcdoc',
  srcLang: 'srclang',
  srcSet: 'srcset',
  tabIndex: 'tabindex',
  useMap: 'usemap',
})

/**
 * SVG XML attribute names that are case-sensitive and MUST stay in camelCase.
 *
 * These are distinct from the CSS-style presentation attrs above: `viewBox`
 * lower-cased to `view-box` makes the browser treat it as an unknown attribute
 * and the SVG no longer renders. The list mirrors React DOM's `DOMProperty`
 * case-preserving entries.
 */
const SVG_XML_CAMEL_ATTRS: ReadonlySet<string> = new Set([
  'allowReorder', 'attributeName', 'attributeType', 'autoReverse',
  'baseFrequency', 'baseProfile', 'calcMode', 'clipPathUnits',
  'contentScriptType', 'contentStyleType', 'diffuseConstant', 'edgeMode',
  'externalResourcesRequired', 'filterRes', 'filterUnits', 'glyphRef',
  'gradientTransform', 'gradientUnits', 'kernelMatrix', 'kernelUnitLength',
  'keyPoints', 'keySplines', 'keyTimes', 'lengthAdjust', 'limitingConeAngle',
  'markerHeight', 'markerUnits', 'markerWidth', 'maskContentUnits',
  'maskUnits', 'numOctaves', 'pathLength', 'patternContentUnits',
  'patternTransform', 'patternUnits', 'pointsAtX', 'pointsAtY', 'pointsAtZ',
  'preserveAlpha', 'preserveAspectRatio', 'primitiveUnits', 'refX', 'refY',
  'repeatCount', 'repeatDur', 'requiredExtensions', 'requiredFeatures',
  'specularConstant', 'specularExponent', 'spreadMethod', 'startOffset',
  'stdDeviation', 'stitchTiles', 'surfaceScale', 'systemLanguage',
  'tableValues', 'targetX', 'targetY', 'textLength', 'viewBox', 'viewTarget',
  'xChannelSelector', 'yChannelSelector', 'zoomAndPan',
])

// ---------------------------------------------------------------------------
// Classification result
// ---------------------------------------------------------------------------

export type DOMPropKind =
  | 'skip'      // children — not a DOM concern
  | 'ref'       // ref callback — wire once, not an attribute
  | 'event'     // onClick, onKeyDown, … — addEventListener target
  | 'style'     // routes through styleToCss
  | 'property'  // value, checked — must use DOM property, not setAttribute
  | 'boolean'   // disabled, hidden, … — presence/absence attribute
  | 'attr'      // regular setAttribute target
  | 'innerHTML' // dangerouslySetInnerHTML — { __html } sets el.innerHTML, never an attribute

export interface DOMPropClassification {
  kind: DOMPropKind
  /** HTML attribute name after JSX→DOM mapping (className→class, strokeWidth→stroke-width, etc.) */
  attrName: string
}

// ---------------------------------------------------------------------------
// Classifier
// ---------------------------------------------------------------------------

function isEventProp(key: string): boolean {
  return key.length > 2 && key[0] === 'o' && key[1] === 'n' && key[2] >= 'A' && key[2] <= 'Z'
}

/**
 * Classify a JSX prop name into its DOM handling category.
 *
 * This is the single source of truth for "how should this prop reach the DOM?"
 * Both runtime helpers (applyRestAttrs, spreadAttrs) and compile-time emitters
 * (emitAttrUpdate, html-template) consume this classification.
 */
export function classifyDOMProp(key: string): DOMPropClassification {
  if (key === 'children') return { kind: 'skip', attrName: key }
  if (key === 'ref')      return { kind: 'ref', attrName: key }
  if (key === 'dangerouslySetInnerHTML') return { kind: 'innerHTML', attrName: key }
  if (isEventProp(key))   return { kind: 'event', attrName: key }

  const attrName = toHTMLAttrNameRuntime(key)

  if (attrName === 'style')   return { kind: 'style', attrName }
  if (attrName === 'value')   return { kind: 'property', attrName }
  if (attrName === 'checked') return { kind: 'property', attrName }
  if (BOOLEAN_ATTRS.has(attrName.toLowerCase())) return { kind: 'boolean', attrName }

  return { kind: 'attr', attrName }
}

// ---------------------------------------------------------------------------
// Attribute name mapping (also exported for compile-time use)
// ---------------------------------------------------------------------------

/**
 * Map a JSX prop name to the corresponding HTML/SVG attribute name.
 *
 * - `className` → `class`
 * - `htmlFor` → `for`
 * - SVG presentation attrs → kebab-case (`strokeWidth` → `stroke-width`)
 * - SVG XML attrs → preserved camelCase (`viewBox` stays `viewBox`)
 * - Everything else → passed through unchanged (HTML parsing is case-insensitive)
 *
 * Note: runtime spread paths that need generic camelCase→kebab conversion
 * (e.g. for data-* attributes written in camelCase) should use
 * `toHTMLAttrNameRuntime` instead.
 */
export function toHTMLAttrName(key: string): string {
  if (key === 'className') return 'class'
  if (key === 'htmlFor')   return 'for'
  const htmlAlias = HTML_CAMEL_ALIASES[key]
  if (htmlAlias !== undefined) return htmlAlias
  const svgKebab = SVG_CAMEL_TO_KEBAB[key]
  if (svgKebab !== undefined) return svgKebab
  return key
}

/**
 * The bag keys a JSX spread (`<p {...bag} />`) renames when the reference
 * adapter renders it. Hono's JSX renderer maps these eight React-style
 * names (`hono/jsx`'s `normalizeIntrinsicElementKey`) and writes every
 * other bag key as it is (`tabIndex` stays `tabIndex`, `dataTestId` stays
 * `dataTestId`), so this is narrower than `HTML_CAMEL_ALIASES`, which
 * applies to an attribute written on the element itself.
 *
 * Consumed by `renderElementAttributes` (a key a closed rest or a static
 * object spread expanded into its own attribute) and ported by the
 * template runtimes' `spread_attrs` helpers for an open bag. The shared
 * `spread-*-attr-names` fixtures pin both to the reference.
 */
export const SPREAD_KEY_ATTR_NAMES: Readonly<Record<string, string>> = aliasTable({
  className: 'class',
  htmlFor: 'for',
  crossOrigin: 'crossorigin',
  httpEquiv: 'http-equiv',
  itemProp: 'itemprop',
  fetchPriority: 'fetchpriority',
  noModule: 'nomodule',
  formAction: 'formaction',
})

/**
 * The attribute name a spread bag key renders as ({@link SPREAD_KEY_ATTR_NAMES}).
 * A name outside the table passes through, so an attribute name Phase 1
 * already normalized (`class`, `tabindex`) is left as it is.
 */
export function toSpreadAttrName(key: string): string {
  return SPREAD_KEY_ATTR_NAMES[key] ?? key
}

/**
 * The {@link SPREAD_KEY_ATTR_NAMES} keys every template adapter's native
 * spread helper renames to the same attribute today: the default for an
 * adapter that declares no `spreadKeyRenames`. The other five
 * (`crossOrigin`, `itemProp`, `fetchPriority`, `noModule`, `formAction`) are
 * kebab-cased by most helpers (`cross-origin`, limitation
 * `spread-bag-camel-key-name`); Pebble's helper renames all eight.
 */
export const SPREAD_KEYS_RENAMED_EVERYWHERE: ReadonlySet<string> = new Set(['className', 'htmlFor', 'httpEquiv'])

/**
 * The spread bag keys a spread helper that renames `renamed` renders as the
 * attribute `attrName` ({@link SPREAD_KEY_ATTR_NAMES} reversed, limited to
 * `renamed`): `['htmlFor']` for `for`; `['crossOrigin']` for `crossorigin`
 * only when the helper renames `crossOrigin`. A key spelled as the attribute
 * itself (`for`) is not listed.
 */
export function spreadKeysRenamedTo(attrName: string, renamed: ReadonlySet<string> = SPREAD_KEYS_RENAMED_EVERYWHERE): string[] {
  return Object.keys(SPREAD_KEY_ATTR_NAMES).filter(key => SPREAD_KEY_ATTR_NAMES[key] === attrName && renamed.has(key))
}

/**
 * The name an HTML parser stores the attribute `name` under, for comparing
 * two attribute names: its tokenizer lowercases the ASCII letters `A`-`Z`
 * of every attribute name (and on an SVG or MathML element then restores
 * the case of its fixed table, `viewBox`). So `tabIndex` and `tabindex` are
 * one attribute, and an element that writes both renders it twice, where a
 * browser keeps the first. Any other letter keeps its case: `Ä` and `ä` are
 * two attributes.
 */
export function foldAttrName(name: string): string {
  let folded = ''
  for (const ch of name) folded += ch >= 'A' && ch <= 'Z' ? String.fromCharCode(ch.charCodeAt(0) + 32) : ch
  return folded
}

/**
 * The React-style keys that spell the attribute `attrName` in another letter
 * case (`tabIndex` for `tabindex`, `readOnly` for `readonly`, `viewBox` for
 * `viewbox`). A spread helper that writes a bag key with the bag's spelling,
 * as the reference does, writes such a key as an attribute the browser takes
 * for `attrName` ({@link foldAttrName}). A key the reference renames
 * ({@link SPREAD_KEY_ATTR_NAMES}) is not listed: {@link spreadKeysRenamedTo}
 * answers for it. A boolean attribute (`readonly`) lists none: its presence,
 * not its value, is what renders, and the adapters do not spell a bag's
 * boolean alike, so the literal is left as it is.
 */
export function spreadKeysInOtherCase(attrName: string): string[] {
  const folded = foldAttrName(attrName)
  if (isBooleanAttr(folded)) return []
  return [...Object.keys(HTML_CAMEL_ALIASES), ...SVG_XML_CAMEL_ATTRS].filter(key =>
    key !== attrName
    && foldAttrName(key) === folded
    && SPREAD_KEY_ATTR_NAMES[key] === undefined)
}

/**
 * The spread bag keys a JSX runtime (the reference, the client runtime)
 * renders as the attribute `attrName` while keeping them apart from the key
 * it writes the attribute itself under ({@link jsxAttrKey}): each key the
 * reference renames to it (`htmlFor` for `for`, `crossOrigin` for
 * `crossorigin`) and each key that spells it in another letter case
 * (`tabIndex` for `tabindex`), the lowercase spelling of an attribute
 * written with capitals (`viewbox` for `viewBox`, which an SVG element keeps
 * in camelCase) included. An element that writes the attribute and spreads a
 * bag holding one of these keys holds two props for one attribute. `class`
 * lists none: a bag's `className` is the runtime's own key.
 */
export function spreadKeysAliasingAttr(attrName: string): string[] {
  if (attrName === 'class') return []
  const runtimeKey = jsxAttrKey(attrName)
  const keys = new Set([
    ...spreadKeysRenamedTo(attrName, SPREAD_KEYS_RENAMED_BY_JSX_RUNTIME),
    ...spreadKeysInOtherCase(attrName),
    foldAttrName(attrName),
  ])
  keys.delete(runtimeKey)
  return [...keys]
}

/** Every {@link SPREAD_KEY_ATTR_NAMES} key: a JSX runtime renames all of them. */
const SPREAD_KEYS_RENAMED_BY_JSX_RUNTIME: ReadonlySet<string> = new Set(Object.keys(SPREAD_KEY_ATTR_NAMES))

/**
 * The key a JSX runtime writes the HTML attribute `attrName` under: the
 * attribute name itself, except `class`, which the JSX vocabulary spells
 * `className`. A spread key spelled the same merges with it in the props
 * object, so the runtime itself keeps the last write.
 */
export function jsxAttrKey(attrName: string): string {
  return attrName === 'class' ? 'className' : attrName
}

/**
 * Runtime variant of attribute name mapping that additionally applies
 * camelCase→kebab conversion for `data-*` and `aria-*` convenience
 * props (e.g. `dataTestId` → `data-test-id`) and preserves SVG XML
 * attribute casing. HTML camelCase aliases resolve through the same
 * `HTML_CAMEL_ALIASES` table as the compile-time variant (`tabIndex` →
 * `tabindex`); generic kebab-casing still applies ONLY to `data-*` /
 * `aria-*` — an unknown camelCase key passes through unchanged rather
 * than being guessed into a hyphenated non-attribute.
 */
export function toHTMLAttrNameRuntime(key: string): string {
  if (key === 'className') return 'class'
  if (key === 'htmlFor')   return 'for'
  const htmlAlias = HTML_CAMEL_ALIASES[key]
  if (htmlAlias !== undefined) return htmlAlias
  const svgKebab = SVG_CAMEL_TO_KEBAB[key]
  if (svgKebab !== undefined) return svgKebab
  if (SVG_XML_CAMEL_ATTRS.has(key)) return key
  if (key.startsWith('data') || key.startsWith('aria')) {
    return key.replace(/([A-Z])/g, '-$1').toLowerCase()
  }
  return key
}

/**
 * Check if an attribute name (HTML-level, not JSX-level) is a boolean attribute.
 */
export function isBooleanAttr(name: string): boolean {
  return BOOLEAN_ATTRS.has(name.toLowerCase())
}

/**
 * Check if a JSX prop name is an event handler (onXxx pattern).
 */
export { isEventProp }
