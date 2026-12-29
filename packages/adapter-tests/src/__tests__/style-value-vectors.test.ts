/**
 * Freshness + reference guard for the style-value vectors.
 *
 * style-values.json is generated from vectors/style-values-generate.ts and
 * consumed by every backend runtime's style-value test.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { styleValueText } from '@barefootjs/shared'
import { styleToCss } from '../../../client/src/runtime/style'
import {
  serializeStyleValueVectors,
  styleDeclarationCases,
  styleValueCases,
  STYLE_VALUE_VECTORS_PATH,
} from '../../vectors/style-values-generate'

describe('style-value vectors', () => {
  test('style-values.json is up to date (run `bun run generate:style-value-vectors`)', () => {
    expect(readFileSync(STYLE_VALUE_VECTORS_PATH, 'utf8')).toBe(serializeStyleValueVectors())
  })

  test('the client runtime writes every case as the reference does', () => {
    for (const { note, key, cssName, value } of styleValueCases) {
      // The client kebab-cases the key itself, without the `-ms-` leading dash.
      const name = key.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)
      expect({ note, css: styleToCss({ [key]: value }) })
        .toEqual({ note, css: `${name}:${styleValueText(cssName, value)}` })
    }
  })

  test('the client runtime writes only the declarations Hono writes', () => {
    for (const { note, key, value, kept } of styleDeclarationCases) {
      const own = kept ? `${key}:${value}` : null
      expect({ note, css: styleToCss({ [key]: value }) }).toEqual({ note, css: own })
      expect({ note, css: styleToCss({ [key]: value, zIndex: 2 }) })
        .toEqual({ note, css: own === null ? 'z-index:2' : `${own};z-index:2` })
    }
  })
})
