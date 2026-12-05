/**
 * `rootPayload` reads the root's hydration payload from the carrier the
 * root's shape calls for. `normalizeHTML` strips both carriers, so this
 * lookup is the only thing that would notice a payload written to the
 * wrong one.
 */

import { describe, expect, test } from 'bun:test'
import { expectedPayload, rootPayload } from '../hydration-payload-conformance'

const JSON_ATTR = '{&quot;ratio&quot;:null,&quot;count&quot;:2}'
const PAYLOAD = { ratio: null, count: 2 }

describe('rootPayload', () => {
  test('reads bf-p from the root element', () => {
    const html = `<div bf-s="~A_1" bf-p="${JSON_ATTR}"><span>2</span></div>`
    expect(rootPayload(html, 'attribute')?.value).toEqual(PAYLOAD)
  })

  test('a `>` inside an earlier attribute value does not end the root tag', () => {
    const html = `<div title="a > b" bf-p="${JSON_ATTR}"></div>`
    expect(rootPayload(html, 'attribute')?.value).toEqual(PAYLOAD)
  })

  test('reads the JSON of the scope comment a fragment root opens with', () => {
    const html = '<!--bf-scope:~A_1|{"ratio":null,"count":2}--><p>a</p><p>b</p><!--/bf-scope:~A_1-->'
    expect(rootPayload(html, 'scope-comment')?.value).toEqual(PAYLOAD)
  })

  test('a fragment root with the payload moved to a bf-p attribute has no payload', () => {
    const html = `<p bf-p="${JSON_ATTR}">a</p><p>b</p>`
    expect(rootPayload(html, 'scope-comment')).toBeUndefined()
  })

  test('an element root with the payload moved to a scope comment has no payload', () => {
    const html = '<!--bf-scope:~A_1|{"ratio":null,"count":2}--><div></div><!--/bf-scope:~A_1-->'
    expect(rootPayload(html, 'attribute')).toBeUndefined()
  })

  test('bf-p on a descendant is not the root payload', () => {
    const html = `<div><span bf-p="${JSON_ATTR}"></span></div>`
    expect(rootPayload(html, 'attribute')).toBeUndefined()
  })

  test('a scope comment after the first node is not the root payload', () => {
    const html = '<p>a</p><!--bf-scope:~A_1|{"ratio":null,"count":2}--><p>b</p>'
    expect(rootPayload(html, 'scope-comment')).toBeUndefined()
  })

  test('reports a payload that is not JSON', () => {
    const html = '<!--bf-scope:~A_1|{"ratio":Inf}--><p>a</p>'
    expect(rootPayload(html, 'scope-comment')?.parseError).toBeDefined()
  })
})

describe('expectedPayload', () => {
  test('a non-finite number is null at any depth, as JSON.stringify writes it', () => {
    expect(expectedPayload({ ratio: Infinity, samples: [1, NaN], range: { max: -Infinity } })).toEqual({
      ratio: null,
      samples: [1, null],
      range: { max: null },
    })
  })
})
