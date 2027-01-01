import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'JSX children a component without the directive passes to a client component cannot be toggled by it',
  given: 'a component without "use client" passing JSX children to a "use client" component that renders them under a signal-driven conditional (`{open() && props.children}`)',
  expected: 'hydration keeps the server-rendered children, and the conditional removes and shows them again like any other conditional content',
  actual: 'keeps children that started shown through hydration, but renders nothing when they are shown again after being hidden or started hidden',
  fixtures: [
    'server-component-toggled-children-closed',
    'server-component-toggled-children-open',
  ],
})
