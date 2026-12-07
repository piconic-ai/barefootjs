import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'by-design',
  title: 'Client child of a no-directive component as a slot of its parent in a client-only render',
  given: 'a component without `"use client"` that renders a `"use client"` component',
  expected:
    'the `"use client"` child is its own hydration root with a scope id of its own (`bf-s="Avatar_…"`), and the no-directive parent ships no client code',
  actual:
    'renders the child as a slot of the parent (`bf-s="test_s0"`), because the parent itself is built by client JS and mounts the child',
  reason:
    'A no-directive component stays on the server only where a server renders it. A client-only render has no server: every component, with or without the directive, is built in the browser from its client JS, so the parent exists there and creates the child through the ordinary parent-to-child path. Nothing crosses a server boundary in that render, so the guarantee about which props reach the browser has no subject. Giving the child a root-style scope id there would change the mounted output of every client-only app for no effect.',
  fixtures: [
    'server-component-client-child',
    'server-component-async-client-child',
    'server-component-client-child-jsx-children',
    'server-component-toggled-children-open',
    'server-component-toggled-children-closed',
    'children-body-const-fallback-read',
    'scope-id-loop-through-server-component',
  ],
})
