/**
 * Holds the `declarations` section of `vectors/style-values.json` to Hono
 * itself: the other runtimes are tested against those cases.
 */
import { describe, expect, test } from 'bun:test'
import { jsx } from 'hono/jsx'
import vectors from '../../../adapter-tests/vectors/style-values.json'

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }

/** The CSS text Hono writes for a `style` object. */
const css = (style: Record<string, string | number>) =>
  String(jsx('div', { style }))
    .slice('<div style="'.length, -'"></div>'.length)
    .replace(/&(amp|lt|gt|quot|#39);/g, entity => ENTITIES[entity])

describe('style declaration vectors', () => {
  test('Hono writes exactly the declarations marked as written', () => {
    for (const { note, key, value, expect: own } of vectors.declarations) {
      expect({ note, css: css({ [key]: value }) }).toEqual({ note, css: own ?? '' })
      expect({ note, css: css({ [key]: value, zIndex: 2 }) })
        .toEqual({ note, css: own === null ? 'z-index:2' : `${own};z-index:2` })
    }
  })
})
