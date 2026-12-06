/** @jsxImportSource hono/jsx */
/**
 * `<Region>` from `@barefootjs/client` in a hand-written hono/jsx template:
 * no compiler lowers it, so it renders through the renderer `region-ssr.ts`
 * publishes (imported by `render.ts` and `app.ts`).
 */

import { describe, test, expect } from 'bun:test'
import { Region } from '@barefootjs/client'
import { renderToHtml } from '../render'

const Comp = () => <nav>c</nav>

describe('<Region> in a hand-written template', () => {
  test('wraps its children in a div carrying the id', async () => {
    expect(await renderToHtml(<Region id="a:0"><p>x</p><p>y</p></Region>))
      .toBe('<div bf-region="a:0"><p>x</p><p>y</p></div>')
  })

  test('asChild marks the single element child and keeps its attributes', async () => {
    expect(await renderToHtml(
      <Region id="nav" asChild>
        <aside class="side" data-x="1"><a href="/">A</a></aside>
      </Region>,
    )).toBe('<aside class="side" data-x="1" bf-region="nav"><a href="/">A</a></aside>')
  })

  test('asChild accepts the intrinsics Hono builds as function nodes (form, button)', async () => {
    expect(await renderToHtml(
      <Region id="editor" asChild><form method="post"><input name="q" /></form></Region>,
    )).toBe('<form method="post" bf-region="editor"><input name="q"/></form>')
    expect(await renderToHtml(<Region id="b" asChild><button type="button">Go</button></Region>))
      .toBe('<button type="button" bf-region="b">Go</button>')
  })

  test('nested regions', async () => {
    expect(await renderToHtml(
      <Region id="o" asChild><main><Region id="i" asChild><section>in</section></Region></main></Region>,
    )).toBe('<main bf-region="o"><section bf-region="i">in</section></main>')
  })

  const refused: Array<[string, () => unknown, RegExp]> = [
    ['a missing id', () => <Region><p /></Region>, /needs an explicit id/],
    ['an id an attribute cannot hold verbatim', () => <Region id={'a"b'}><p /></Region>, /may only contain/],
    ['asChild with two children', () => <Region id="x" asChild><p /><p /></Region>, /exactly one HTML element child/],
    ['asChild with a component child', () => <Region id="x" asChild><Comp /></Region>, /exactly one HTML element child/],
    ['asChild with text', () => <Region id="x" asChild>hi</Region>, /exactly one HTML element child/],
    ['asChild with an element and a non-breaking space', () => <Region id="x" asChild><span>t</span>{'\u00a0'}</Region>, /exactly one HTML element child/],
    ['asChild with an element and a space', () => <Region id="x" asChild><span>t</span>{' '}</Region>, /exactly one HTML element child/],
  ]
  for (const [name, render, message] of refused) {
    test(`refuses ${name}`, async () => {
      await expect((async () => renderToHtml(render()))()).rejects.toThrow(message)
    })
  }
})
