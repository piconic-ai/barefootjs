import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Props of a component without "use client" serialized into the HTML',
  given:
    'a component without `"use client"`, rendered with props it only reads on the server (`token`, the rest of `user`), alone or as the parent of a `"use client"` component it passes one value to (`<Avatar name={user.name} />`)',
  expected:
    'no `bf-r` and no `bf-p` on the no-directive component, so the values of its props are absent from the HTML; the `"use client"` child is its own hydration root (`bf-s="Avatar_…"`, `bf-r`) whose `bf-p` holds only its own props (`{"name":"Ada"}`)',
  actual:
    'renders the no-directive component as a hydration root whose `bf-p` holds every prop it was rendered with (`token`, the whole `user`), and the `"use client"` child as a slot of that root (`bf-s="test_s0"`) with no payload of its own',
  fixtures: [
    'server-component-props',
    'server-component-client-child',
    'server-component-fragment-client-child',
    'server-component-fragment-root',
    'children-body-const-fallback-read',
    'client-parent-server-child',
    'client-parent-server-grandchild',
    'client-parent-server-fragment-grandchild',
  ],
})
