---
"@barefootjs/jsx": minor
"@barefootjs/hono": minor
"@barefootjs/vite": minor
---

Hono: a component without `"use client"` no longer sends its props to the browser. The only data in the page is the value of each prop passed to a `"use client"` component.

Before, a server component that rendered a client component became a hydration root: all of its props were serialized into `bf-p` and its client JS was shipped, so a `token` or a whole `user` object passed to it ended up in the HTML. Now a server component emits no `bf-p`, no `bf-r` and no client JS. Each `"use client"` component it renders is its own root with its own props, so `<Avatar name={user.name} />` sends `{"name":"…"}` and nothing else of `user`. A JSX value among a root's props is rendered on the server and left out of `bf-p`.

**Breaking, Hono only.** A server component can no longer contain the following. Each is a build error whose message names the fix:

- `BF004`: a function passed to a `"use client"` component. Pass the values and define the function in the client component, or wrap it in a `"use client"` component.
- `BF005`: an event handler or `ref` on an element. Move the element into a `"use client"` component.
- `BF006`: a `/* @client */` expression. Move it into a `"use client"` component.
- `BF007`: a `Context.Provider`. Use a `"use client"` component that takes the value as a prop and renders its `children`.

Adding `"use client"` to the file fixes all four; its props then go to the browser. A `"use client"` parent with `"use client"` children, and the CSR adapter, behave as before.

Every template adapter in this repository behaves this way (each has its own entry). `TemplateAdapter.serverComponentsStayOnServer` is how an adapter declares it, and an adapter that does not set it keeps the old behavior; `@barefootjs/jsx` exports `isServerOnlyComponent`, and `discoverComponents` in `@barefootjs/vite` takes it into account when deciding which files need a client entry.
