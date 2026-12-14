import { defineDemoFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'data-table-filtering-demo',
  componentName: 'DataTableFilteringDemo',
  sourceFile: 'data-table-demo',
  escapes: [{ fixture: 'data-table-filtering-demo-client', kind: 'client-directive' }],
  description: 'Server-render the DataTableFilteringDemo export',
}

export const fixture = defineDemoFixture(spec)
