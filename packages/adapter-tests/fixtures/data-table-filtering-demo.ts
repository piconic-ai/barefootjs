import { defineDemoFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'data-table-filtering-demo',
  componentName: 'DataTableFilteringDemo',
  sourceFile: 'data-table-demo',
  description: 'Server-render the DataTableFilteringDemo export',
}

export const fixture = defineDemoFixture(spec)
