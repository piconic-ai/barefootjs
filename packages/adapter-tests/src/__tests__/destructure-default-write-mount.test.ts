import { expect, spyOn, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createComponent } from '@barefootjs/client/runtime'
import { HonoAdapter } from '@barefootjs/hono/adapter'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { CSRAdapter } from '../../../client/src/csr-adapter'
import { fixture as clientFixture } from '../../fixtures/destructure-default-earlier-assignment-client'
import { fixture as eventFixture } from '../../fixtures/destructure-default-earlier-assignment-event'
import { fixture as lateHelperFixture } from '../../fixtures/destructure-default-earlier-assignment-late-helper'
import { compileFixtureJSX } from '../harness-program'

const lateHelperName = 'DestructureDefaultEarlierAssignmentLateHelper'
const orderedHelperName = 'DestructureDefaultEarlierAssignmentOrderedHelper'
const orderedHelperSource = lateHelperFixture.source
  .replace(lateHelperName, orderedHelperName)
  .replace('props.flag ? c : 2', 'props.flag ? a : 2')

const cases = [
  { props: {}, value: 2 },
  { props: { b: 0 }, value: 1 },
]

test.each([
  ['Hono', () => new HonoAdapter()],
  ['CSR', () => new CSRAdapter()],
] as const)('%s client init preserves destructuring writes for slots and handlers', async (_name, adapter) => {
  const shouldRegister = typeof document === 'undefined'
  if (shouldRegister) GlobalRegistrator.register()
  const dir = await mkdtemp(join(import.meta.dir, '.default-write-'))
  const host = document.createElement('div')
  document.body.append(host)
  try {
    const mount = async (source: string, name: string, props: Record<string, unknown>) => {
      const result = compileFixtureJSX(source, name + '.tsx', { adapter: adapter() })
      const errors = result.errors.filter(error => error.severity === 'error')
      if (errors.length) throw new Error(errors.map(error => `${error.code} ${error.message}`).join('\n'))
      const js = result.files.find(file => file.type === 'clientJs')!
      const path = join(dir, name + '.mjs')
      await Bun.write(path, js.content)
      await import(path)
      const element = createComponent(name, props) as HTMLElement
      host.append(element)
      return element
    }

    const log = spyOn(console, 'log').mockImplementation(() => {})
    try {
      for (const { props, value } of cases) {
        const text = await mount(clientFixture.source, 'DestructureDefaultEarlierAssignmentClient', props)
        expect(text.textContent).toBe(String(value))
        const button = await mount(eventFixture.source, 'DestructureDefaultEarlierAssignmentEvent', props)
        button.click()
        expect(log).toHaveBeenLastCalledWith(value)
      }
      expect(log).toHaveBeenCalledTimes(cases.length)
    } finally {
      log.mockRestore()
    }

    await expect(mount(lateHelperFixture.source, lateHelperName, {})).rejects.toThrow(/BF101 .*writes 'a'/)
    for (const { props, value } of cases) {
      const text = await mount(orderedHelperSource, orderedHelperName, props)
      expect(text.textContent).toBe(String(value))
    }
  } finally {
    host.remove()
    await rm(dir, { recursive: true, force: true })
    if (shouldRegister) await GlobalRegistrator.unregister()
  }
})
