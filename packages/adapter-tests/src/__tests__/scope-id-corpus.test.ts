import { describe, expect, test } from 'bun:test'
import { jsxFixtures } from '../../fixtures'
import {
  SCOPE_ID_CORPUS,
  firstDifference,
  idOfRef,
  judgeScopeIds,
  repeatedMintedScopes,
  scopeIdsOf,
} from '../scope-id-corpus'

describe('scopeIdsOf', () => {
  test('reads bf-s, bf-h and bf-po of each tag in document order, whatever order the tag spells them', () => {
    const html =
      '<div bf-s="Page_aaaaaa"><button bf-h="Page_aaaaaa" bf-m="s0" bf-s="Note_bbbbbb.main">x</button>' +
      '<p bf-po="Page_aaaaaa" bf-s="Tip_cccccc~tip"></p></div>'
    expect(scopeIdsOf(html)).toEqual([
      'bf-s=Page_aaaaaa',
      'bf-s=Note_bbbbbb.main',
      'bf-h=Page_aaaaaa',
      'bf-s=Tip_cccccc~tip',
      'bf-po=Page_aaaaaa',
    ])
  })

  test('reads the id and the host of a bf-scope comment', () => {
    const html =
      '<!--bf-scope:Page_aaaaaa--><!--bf-scope:Row_bbbbbb_s0|h=Page_aaaaaa|m=s0|{"name":"a"}--><!--bf-/scope:Page_aaaaaa-->'
    expect(scopeIdsOf(html)).toEqual(['bf-scope=Page_aaaaaa', 'bf-scope=Row_bbbbbb_s0', 'bf-scope-host=Page_aaaaaa'])
  })

  test('keeps the marker: the same id as a host link and as a portal owner is not the same answer', () => {
    const asHost = '<i bf-s="Tip_aaaaaa" bf-h="Host_bbbbbb"></i>'
    const asPortal = '<i bf-s="Tip_aaaaaa" bf-po="Host_bbbbbb"></i>'
    expect(scopeIdsOf(asHost)).not.toEqual(scopeIdsOf(asPortal))
    expect(firstDifference(scopeIdsOf(asHost), scopeIdsOf(asPortal))).toEqual({
      index: 1,
      expected: 'bf-h=Host_bbbbbb',
      actual: 'bf-po=Host_bbbbbb',
    })
    expect(idOfRef('bf-po=Host_bbbbbb')).toBe('Host_bbbbbb')
  })

  test('keeps unit tags, async tags and slot suffixes as emitted', () => {
    const html = '<i bf-s="List_ab12cd.main:1:0_s0"></i><b bf-s="Card_dxp8ti^feed-3a2"></b>'
    expect(scopeIdsOf(html)).toEqual(['bf-s=List_ab12cd.main:1:0_s0', 'bf-s=Card_dxp8ti^feed-3a2'])
  })

  test('does not read bf-call, a payload that mentions an attribute, or text', () => {
    const html =
      '<b bf-s="Note_aaaaaa" bf-call="Host_bbbbbb_s0" bf-p="{&quot;x&quot;:&quot; bf-s=\\&quot;Fake_cccccc\\&quot;&quot;}">bf-s="Fake_dddddd"</b>'
    expect(scopeIdsOf(html)).toEqual(['bf-s=Note_aaaaaa'])
  })

  test('an element with none yields none', () => {
    expect(scopeIdsOf('<div class="a"><span>bf-s</span></div>')).toEqual([])
  })
})

describe('repeatedMintedScopes', () => {
  test('lists a minted id that occurs twice, once', () => {
    const html = '<a bf-s="Note_aaaaaa"></a><a bf-s="Note_bbbbbb"></a><a bf-s="Note_aaaaaa"></a><a bf-s="Note_aaaaaa"></a>'
    expect(repeatedMintedScopes(html)).toEqual(['Note_aaaaaa'])
  })

  test('a slot scope repeats on every row of a loop and is not a mint', () => {
    const html = '<li bf-s="Host_aaaaaa_s0" bf-h="Host_aaaaaa"></li><li bf-s="Host_aaaaaa_s0" bf-h="Host_aaaaaa"></li>'
    expect(repeatedMintedScopes(html)).toEqual([])
  })

  test('a host named by bf-h of several children is not a repeat', () => {
    const html = '<a bf-s="Note_aaaaaa" bf-h="Host_cccccc"></a><a bf-s="Note_bbbbbb" bf-h="Host_cccccc"></a>'
    expect(repeatedMintedScopes(html)).toEqual([])
  })
})

describe('firstDifference', () => {
  test('equal lists have none', () => {
    expect(firstDifference(['a', 'b'], ['a', 'b'])).toBeNull()
  })

  test('names the first index, and the side that ends early', () => {
    expect(firstDifference(['a', 'b', 'c'], ['a', 'x', 'c'])).toEqual({ index: 1, expected: 'b', actual: 'x' })
    expect(firstDifference(['a', 'b'], ['a'])).toEqual({ index: 1, expected: 'b', actual: undefined })
    expect(firstDifference(['a'], ['a', 'b'])).toEqual({ index: 1, expected: undefined, actual: 'b' })
  })
})

describe('judgeScopeIds (the ledger is asserted both ways)', () => {
  const pending = { pending: { limitation: 'a-silent-registry-entry' } }
  const byDesign = { byDesign: { 'scope-id-keyed-loop': { limitation: 'some-by-design-entry' } } }

  test('no declaration: an input must match', () => {
    expect(judgeScopeIds({}, 'scope-id-keyed-loop', false)).toBe('ok')
    expect(judgeScopeIds({}, 'scope-id-keyed-loop', true)).toBe('must-match')
  })

  test('pending: any input may differ', () => {
    expect(judgeScopeIds(pending, 'scope-id-keyed-loop', true)).toBe('ok')
    expect(judgeScopeIds(pending, 'scope-id-keyed-loop', false)).toBe('ok')
  })

  test('byDesign: the declared input must differ, the others must match', () => {
    expect(judgeScopeIds(byDesign, 'scope-id-keyed-loop', true)).toBe('ok')
    expect(judgeScopeIds(byDesign, 'scope-id-keyed-loop', false)).toBe('by-design-but-equal')
    expect(judgeScopeIds(byDesign, 'scope-id-nested-loops', true)).toBe('must-match')
    expect(judgeScopeIds(byDesign, 'scope-id-nested-loops', false)).toBe('ok')
  })
})

describe('SCOPE_ID_CORPUS', () => {
  test('names conformance fixtures, each once', () => {
    const ids = new Set(jsxFixtures.map(f => f.id))
    expect(SCOPE_ID_CORPUS.filter(input => !ids.has(input.fixture)).map(input => input.fixture)).toEqual([])
    expect(new Set(SCOPE_ID_CORPUS.map(input => input.fixture)).size).toBe(SCOPE_ID_CORPUS.length)
  })

  test('a host-placed input names its component and how many roots', () => {
    for (const input of SCOPE_ID_CORPUS.filter(i => i.placement === 'host')) {
      expect(jsxFixtures.find(f => f.id === input.fixture)?.componentName).toBeTruthy()
      expect(input.calls).toBeGreaterThan(1)
    }
  })
})
