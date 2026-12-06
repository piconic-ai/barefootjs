import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'JSX children a component without the directive passes to a client component are left out of its payload',
  given: 'a component without "use client" rendering a "use client" component with several JSX children (`<Panel title={…}><p>…</p><Avatar … /></Panel>`)',
  expected: 'the client component\'s `bf-p` keeps `children` with each JSX value written as `null` (`{"title":"Ada","children":[null,null]}`)',
  actual: 'omits the `children` key from `bf-p` (`{"title":"Ada"}`)',
  fixtures: [
    'server-component-client-child-jsx-children',
  ],
})
