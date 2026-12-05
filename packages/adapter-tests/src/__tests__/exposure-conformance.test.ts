import { describe, expect, test } from 'bun:test'
import { extractExposedScopes, extractHostedScopes, exposureViolations } from '../exposure-conformance'

describe('extractExposedScopes', () => {
  test('a server component with a scope but no bf-r and no bf-p is not listed', () => {
    expect(extractExposedScopes('<p bf-s="Row_ab12cd" bf="s1">Ada</p>')).toEqual([])
  })

  test('a root is listed with its decoded payload and a collapsed scope id', () => {
    const html = '<li bf-s="Row_ab12cd"><span bf-s="Avatar_x1y2z3" bf-r="" bf-p="{&quot;name&quot;:&quot;Ada&quot;}">A</span></li>'
    expect(extractExposedScopes(html)).toEqual([{ scope: 'Avatar_*', props: { name: 'Ada' } }])
  })

  test('a root without a payload has no props key', () => {
    expect(extractExposedScopes('<div bf-s="Clock_ab12cd" bf-r></div>')).toEqual([{ scope: 'Clock_*' }])
  })

  test('roots are listed in document order', () => {
    const html =
      '<a bf-s="One_aaaaaa" bf-r="" bf-p="{&quot;n&quot;:1}"></a><b bf-s="Two_bbbbbb" bf-r="" bf-p="{&quot;n&quot;:2}"></b>'
    expect(extractExposedScopes(html).map(s => s.scope)).toEqual(['One_*', 'Two_*'])
  })

  test('a payload on an element that is not a root is listed as such', () => {
    expect(extractExposedScopes('<div bf-s="Row_ab12cd" bf-p="{&quot;token&quot;:&quot;t&quot;}"></div>')).toEqual([
      { scope: 'Row_*', props: { token: 't' }, root: false },
    ])
  })

  test('a scope comment with a payload and no host segment is a root; one without a payload is not listed', () => {
    expect(extractExposedScopes('<!--bf-scope:Row_ab12cd|{"token":"t"}--><!--bf-scope:Row_ab12cd-->')).toEqual([
      { scope: 'Row_*', props: { token: 't' } },
    ])
  })

  test('a child scope comment (host segment after the id) is a payload outside a root', () => {
    expect(extractExposedScopes('<!--bf-scope:Form_ab12cd_s0|h=Form_ab12cd|m=s0|{"name":"a"}-->')).toEqual([
      { scope: 'Form_*_s0', props: { name: 'a' }, root: false },
    ])
  })

  test('`|h=` inside the JSON is data, and JSON escapes for `<` / `>` read back', () => {
    expect(extractExposedScopes('<!--bf-scope:Row_ab12cd|{"name":"a|h=b--\\u003e"}-->')).toEqual([
      { scope: 'Row_*', props: { name: 'a|h=b-->' } },
    ])
  })

  test('a comment is not entity-decoded, and a `-->` in a value cuts the payload short', () => {
    expect(extractExposedScopes('<!--bf-scope:Row_ab12cd|{"name":"&amp;"}-->')).toEqual([
      { scope: 'Row_*', props: { name: '&amp;' } },
    ])
    expect(extractExposedScopes('<!--bf-scope:Row_ab12cd|{"name":"a-->b"}-->')).toEqual([
      { scope: 'Row_*', props: '{"name":"a' },
    ])
  })

  test('a payload that is not JSON is reported as its text', () => {
    expect(extractExposedScopes('<div bf-s="Row_ab12cd" bf-r="" bf-p="{oops"></div>')).toEqual([
      { scope: 'Row_*', props: '{oops' },
    ])
  })

  test('`bf-r` inside an attribute value or in text is not a root', () => {
    expect(extractExposedScopes('<p title="x bf-r y" bf-s="Row_ab12cd">bf-r bf-p="{}"</p>')).toEqual([])
  })
})

describe('exposureViolations', () => {
  const expected = { roots: [{ scope: 'Avatar_*', props: { name: 'Ada' } }], absent: ['tok_SECRET', 'ada@example.test'] }
  const avatar = '<span bf-s="Avatar_x1y2z3" bf-r="" bf-p="{&quot;name&quot;:&quot;Ada&quot;}">A</span>'

  test('holds for the expected roots and no absent value', () => {
    expect(exposureViolations(`<li bf-s="Row_ab12cd">${avatar}</li>`, expected)).toEqual([])
  })

  test('reports a server component that became a root', () => {
    const html = `<li bf-s="Row_ab12cd" bf-r="" bf-p="{&quot;token&quot;:&quot;x&quot;}">${avatar}</li>`
    expect(exposureViolations(html, expected)).toHaveLength(1)
  })

  test('reports a wider payload than expected', () => {
    const html = '<span bf-s="Avatar_x1y2z3" bf-r="" bf-p="{&quot;name&quot;:&quot;Ada&quot;,&quot;role&quot;:&quot;admin&quot;}">A</span>'
    expect(exposureViolations(html, expected)).toHaveLength(1)
  })

  test('reports an absent value in text, in an attribute, and entity-encoded', () => {
    expect(exposureViolations(`${avatar}<i>tok_SECRET</i>`, expected)).toHaveLength(1)
    expect(exposureViolations(`${avatar}<i data-x="ada@example.test"></i>`, expected)).toHaveLength(1)
    expect(exposureViolations(`${avatar}<i data-x="ada&#64;example.test"></i>`, expected)).toHaveLength(1)
  })
})

describe('extractHostedScopes', () => {
  test('an element with bf-h is listed with its host and slot, ids collapsed', () => {
    const html = '<div bf-s="Panel_ab12cd" bf-r=""><span bf-s="Panel_ab12cd_s0" bf-h="Panel_ab12cd" bf-m="s0">A</span></div>'
    expect(extractHostedScopes(html)).toEqual([{ scope: 'Panel_*_s0', host: 'Panel_*', mount: 's0' }])
  })

  test('a scope comment with the host segment is listed; one without is not', () => {
    const html = '<!--bf-scope:test_s0|h=test|m=s0--><dt>a</dt><!--bf-/scope:test_s0--><!--bf-scope:Row_ab12cd--><dd>b</dd>'
    expect(extractHostedScopes(html)).toEqual([{ scope: 'test_s0', host: 'test', mount: 's0' }])
  })

  test('`|h=` inside a root comment payload is data', () => {
    expect(extractHostedScopes('<!--bf-scope:Badge_ab12cd|{"label":"A|h=x|m=y"}-->')).toEqual([])
  })
})

describe('exposureViolations: hosted', () => {
  const html = '<div bf-s="test" bf-r=""><span bf-s="test_s0">A</span></div>'

  test('reports a slot child that lost its host link', () => {
    const violations = exposureViolations(html, {
      roots: [{ scope: 'test' }],
      absent: [],
      hosted: [{ scope: 'test_s0', host: 'test', mount: 's0' }],
    })
    expect(violations).toHaveLength(1)
    expect(violations[0]).toContain('scopes that name a host differ')
  })

  test('is not checked when the fixture declares none', () => {
    expect(exposureViolations(html, { roots: [{ scope: 'test' }], absent: [] })).toEqual([])
  })
})
