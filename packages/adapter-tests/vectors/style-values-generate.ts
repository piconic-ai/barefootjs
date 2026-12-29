/**
 * Style-value vector generator: how a number or string in a `style` object is
 * written as CSS text.
 *
 * Runs every case below through the `@barefootjs/shared` reference
 * (`styleValueText`) and writes style-values.json: the language-independent
 * data each adapter runtime's style helpers are held to. A runtime runs each
 * case twice, through its `style_object` helper with `cssName`, and through a
 * spread's object-valued `style` with `key`.
 *
 * A second section, `declarations`, lists which declarations are written at
 * all. A runtime runs each through a spread's object-valued `style`, alone
 * (`expect`, or no attribute when null) and beside a `zIndex` sibling; a case
 * on `content` also runs through `style_object`. Expected texts are CSS, not
 * HTML: compare after decoding the attribute.
 *
 *   cd packages/adapter-tests && bun run generate:style-value-vectors
 *
 * The freshness test in src/__tests__/style-value-vectors.test.ts fails CI
 * when style-values.json is out of date with these cases.
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { REACT_UNITLESS_STYLE_PROPERTIES, styleValueText } from '@barefootjs/shared'

export const STYLE_VALUE_VECTORS_PATH = join(dirname(fileURLToPath(import.meta.url)), 'style-values.json')

interface Case {
  note: string
  /** The object key as JSX writes it (what a spread bag carries). */
  key: string
  /** The CSS name a compiled `style_object` call passes. */
  cssName: string
  value: number | string
}

const camel = (css: string) => css.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
const c = (note: string, key: string, cssName: string, value: number | string): Case => ({ note, key, cssName, value })

/** `WebkitLineClamp` for (`webkit`, `line-clamp`): the key, and the CSS name each path derives. */
function prefixed(prefix: 'Webkit' | 'Moz' | 'ms' | 'O', css: string): Case {
  const name = camel(css)
  const key = prefix + name[0].toUpperCase() + name.slice(1)
  const spreadName = key.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)
  return c(`${key} is unitless`, key, spreadName, 2)
}

export const styleValueCases: Case[] = [
  c('integer gets px', 'width', 'width', 3),
  c('zero gets px', 'top', 'top', 0),
  c('negative zero', 'top', 'top', -0),
  c('negative', 'marginTop', 'margin-top', -4),
  c('fraction', 'width', 'width', 1.5),
  c('float noise', 'width', 'width', 0.1 + 0.2),
  c('large exponent', 'width', 'width', 1e21),
  c('small exponent', 'width', 'width', 1e-7),
  c('NaN', 'width', 'width', NaN),
  c('Infinity', 'width', 'width', Infinity),
  c('negative Infinity', 'width', 'width', -Infinity),
  c('NaN unitless', 'opacity', 'opacity', NaN),
  c('numeric string unchanged', 'width', 'width', '3'),
  c('exponent string unchanged', 'width', 'width', '1e3'),
  c('padded numeric string unchanged', 'width', 'width', ' 5 '),
  c('zero string unchanged', 'width', 'width', '0'),
  c('string with unit unchanged', 'width', 'width', '50%'),
  c('custom property', '--gap', '--gap', 3),
  c('custom property zero', '--w', '--w', 0),
  c('gap is not a grid unitless', 'gridRowGap', 'grid-row-gap', 4),
  c('flex-basis takes a length', 'flexBasis', 'flex-basis', 4),
  c('vendor property that takes a length', 'WebkitTextStrokeWidth', '-webkit-text-stroke-width', 2),
  c('vendor duration takes px as Hono writes it', 'WebkitTransitionDuration', '-webkit-transition-duration', 2),
  c('kebab key', 'line-height', 'line-height', 2),
  // Hono's pattern, past React's list.
  c('Hono pattern: a', 'animationDuration', 'animation-duration', 2),
  c('Hono pattern: ty', 'shapeImageOpacity', 'shape-image-opacity', 1),
  // React's list, unprefixed and prefixed.
  ...REACT_UNITLESS_STYLE_PROPERTIES.map(css => c(`${css} is unitless`, camel(css), css, 2)),
  ...(['Webkit', 'Moz', 'ms', 'O'] as const).flatMap(prefix =>
    ['box-flex', 'line-clamp', 'flex-positive'].map(css => prefixed(prefix, css))),
  c('leading dash ms prefix', 'msFlexPositive', '-ms-flex-positive', 2),
  c('React spelling WebKitBoxFlexGroup', 'WebKitBoxFlexGroup', '-web-kit-box-flex-group', 2),
]

interface Declaration {
  note: string
  key: string
  value: string
  /** Whether Hono writes the declaration. */
  kept: boolean
}

// Which declarations of a spread `style` object are written, as Hono decides it
// (`isValidStylePropertyName` and `hasUnsafeStyleValue` in `hono/jsx/utils`);
// adapter-hono's style-declarations test holds `kept` to Hono itself. Every key
// sorts before `zIndex`, the sibling the runners add.
const d = (note: string, key: string, value: string, kept: boolean): Declaration => ({ note, key, value, kept })

const values = (kept: boolean, cases: [string, string][]) => cases.map(([note, value]) => d(note, 'content', value, kept))

const names = (kept: boolean, cases: [string, string][]) => cases.map(([note, key]) => d(note, key, 'v', kept))

export const styleDeclarationCases: Declaration[] = [
  ...values(true, [
    ['empty', ''],
    ['single-quoted semicolon', "'a;b'"],
    ['double-quoted semicolon and braces', '"a;{b}"'],
    ['escaped quote', "'it\\'s'"],
    ['escaped semicolon', 'a\\;b'],
    ['semicolon in parentheses', 'url(data:image/png;base64,AA==)'],
    ['semicolon in brackets', '[a;b]'],
    ['nested functions', 'calc(1px + (2px * 3))'],
    ['custom property reference', 'var(--a, 1px)'],
    ['semicolon in a comment', 'a /* ;} */ b'],
    ['slashes', 'rgb(0 0 0 / 50%)'],
    ['non-ASCII text', '"日本語 é"'],
    ['markup characters', '<b>&'],
  ]),
  ...values(false, [
    ['semicolon', 'a;b:c'],
    ['trailing semicolon', 'a;'],
    ['opening brace', 'a{'],
    ['closing brace', 'a}'],
    ['unclosed parenthesis', 'url(a'],
    ['unopened parenthesis', 'a)'],
    ['unclosed bracket', '[a'],
    ['mismatched brackets', '(a]'],
    ['unclosed single quote', "'a"],
    ['unclosed double quote', '"a'],
    ['newline in a string', "'a\nb'"],
    ['unclosed comment', 'a /* b'],
    ['comment closed by its own star', '/*/'],
    ['trailing backslash', 'a\\'],
    ['semicolon after a closed block', 'f(a);b:c'],
  ]),
  ...names(true, [
    ['custom property', '--gap-x'],
    ['non-ASCII custom property', '--テーマ'],
    ['dot', 'a.b'],
    ['angle bracket and ampersand', 'a<&'],
  ]),
  ...names(false, [
    ['empty name', ''],
    ['colon', 'a:b'],
    ['semicolon in a name', 'a:b;c'],
    ['space', 'a b'],
    ['tab', 'a\tb'],
    ['newline', 'a\nb'],
    ['double quote', 'a"b'],
    ['single quote', "a'b"],
    ['backslash', 'a\\b'],
    ['slash', 'a/*b'],
    ['parentheses', 'a(b)'],
    ['brackets', 'a[b]'],
    ['braces', 'a{b}'],
    ['NUL', 'a\u0000b'],
    ['delete', 'a\u007fb'],
    ['C1 control', 'a\u0085b'],
    ['no-break space', 'a\u00a0b'],
    ['ideographic space', 'a\u3000b'],
    ['byte order mark', 'a\ufeffb'],
  ]),
]

function encodeValue(value: number | string): unknown {
  if (typeof value !== 'number') return value
  if (!Number.isFinite(value)) return { $num: String(value) }
  if (Object.is(value, -0)) return { $num: '-0' }
  return value
}

export function buildStyleValueVectors() {
  return {
    version: 1,
    generator: 'vectors/style-values-generate.ts',
    cases: styleValueCases.map(({ note, key, cssName, value }) => ({
      note,
      key,
      cssName,
      value: encodeValue(value),
      expect: styleValueText(cssName, value),
    })),
    declarations: styleDeclarationCases.map(({ note, key, value, kept }) => ({
      note,
      key,
      value,
      expect: kept ? `${key}:${value}` : null,
    })),
  }
}

export function serializeStyleValueVectors(): string {
  return JSON.stringify(buildStyleValueVectors(), null, 2) + '\n'
}

if (import.meta.main) {
  await Bun.write(STYLE_VALUE_VECTORS_PATH, serializeStyleValueVectors())
}
