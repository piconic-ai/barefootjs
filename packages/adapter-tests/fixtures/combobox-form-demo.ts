import { defineDemoFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'combobox-form-demo',
  componentName: 'ComboboxFormDemo',
  sourceFile: 'combobox-demo',
  description: 'Server-render the ComboboxFormDemo export',
}

export const fixture = defineDemoFixture(spec)
