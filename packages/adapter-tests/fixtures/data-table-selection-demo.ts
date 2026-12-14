import { defineDemoFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'data-table-selection-demo',
  componentName: 'DataTableSelectionDemo',
  sourceFile: 'data-table-demo',
  escapes: [{ fixture: 'data-table-filtering-demo-client', kind: 'client-directive' }],
  description: 'Server-render the DataTableSelectionDemo export',
}

export const fixture = defineDemoFixture(spec)
