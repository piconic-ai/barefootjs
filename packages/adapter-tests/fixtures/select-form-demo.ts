import { defineDemoFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'select-form-demo',
  componentName: 'SelectFormDemo',
  sourceFile: 'select-demo',
  description: 'Server-render the SelectFormDemo export',
}

export const fixture = defineDemoFixture(spec)
