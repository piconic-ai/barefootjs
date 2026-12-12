import { defineDemoFixture, type SharedFixtureSpec } from './_helpers'

export const spec: SharedFixtureSpec = {
  id: 'data-table-selection-demo',
  componentName: 'DataTableSelectionDemo',
  sourceFile: 'data-table-demo',
  description: 'Server-render the DataTableSelectionDemo export',
}

export const fixture = defineDemoFixture(spec)
