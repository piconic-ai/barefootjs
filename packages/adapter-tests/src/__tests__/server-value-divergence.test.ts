import { expect, spyOn, test } from 'bun:test'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { fixture } from '../../fixtures/server-value/server-value-memo-body-module-map-false'
import { checkJSXFixture, type RunJSXConformanceOptions } from '../jsx-runner'

function checkRender(render: RunJSXConformanceOptions['render'], onRenderError?: RunJSXConformanceOptions['onRenderError']) {
  return checkJSXFixture(fixture, {
    createAdapter: () => new HonoAdapter(),
    render,
    onRenderError,
    referenceAdapter: () => new HonoAdapter(),
    referenceRender: async () => '<p>reference</p>',
  }, true)
}

test('a normalized match exposes a stale declaration', async () => {
  await expect(checkRender(async () => '  <p>reference</p>  ')).rejects.toThrow('declaration is stale: delete the cell from renderDivergences')
})

test('a differing render confirms the declared divergence', async () => {
  await expect(checkRender(async () => '<p>different</p>')).resolves.toBeUndefined()
})

test('a render error confirms the declared divergence', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const firstLine = 'x'.repeat(165)
    await expect(checkRender(async () => { throw new Error(`${firstLine}\nmore detail`) })).resolves.toBeUndefined()
    expect(warn.mock.calls).toEqual([[`[hono] ${fixture.id}: declared divergence confirmed by a render error: ${firstLine.slice(0, 160)}`]])
  } finally {
    warn.mockRestore()
  }
})

test('an unavailable renderer follows the normal skip policy', async () => {
  const unavailable = new Error('toolchain unavailable')
  let handled = false
  const check = checkRender(async () => { throw unavailable }, (err, id) => {
    handled = err === unavailable && id === fixture.id
    return handled
  })
  if (process.env.BF_REQUIRE_RENDER === '1') await expect(check).rejects.toThrow(unavailable.message)
  else await expect(check).resolves.toBeUndefined()
  expect(handled).toBe(true)
})
