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
})
