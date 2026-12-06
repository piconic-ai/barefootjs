---
title: Component Authoring
description: Write server and client components, compose them, type their props, and reach the DOM with ref callbacks.
---

# Component Authoring

A component is a function that returns JSX. There are two kinds: **server components** and **client components**.


## Server components

A server component has no directive and ships no JavaScript. It renders once per request, so it can read databases, files, and secrets.

```tsx
export function Greeting({ name }: { name: string }) {
  return <h1>Hello, {name}</h1>
}
```

### What reaches the browser

**The only data sent to the browser is the value of each prop passed to a `"use client"` component.** A server component's own props are never serialized, and it has no client code.

```tsx
// Row.tsx: no directive
import { Avatar } from './Avatar' // "use client"

export function Row({ token, user }: { token: string; user: User }) {
  const res = lookup(token) // stays on the server
  return (
    <li>
      {user.name}
      <Avatar name={user.name} />
    </li>
  )
}
```

The page contains the text `user.name` and `Avatar`'s props, `{"name":"Ada"}`. It does not contain `token`, `user.email`, or the rest of `user`. To keep a value on the server, do not pass it to a client component; passing a whole object (`<Avatar user={user} />`) sends every field of it.

Each client component a server component renders hydrates on its own, with its own props. This works for a single child, for children inside `.map()`, and for client components nested as `children` of another client component.

The body of a server component is evaluated for its declarations (`const total = price * qty`). Statements with side effects (`console.log(...)`, an assignment to an outer variable) do not run in the template backends, so do not rely on them. Compute values before rendering and pass them as props.

### What a server component cannot contain

These need the browser, so the build stops and the message says how to fix it:

| In a server component | Error | Fix |
|---|---|---|
| A function passed to a client component (`<Button onClick={save} />`) | `BF004` | Pass the values the function needs and define it inside the client component, or wrap the child in a small `"use client"` component |
| An event handler or `ref` on an element (`<button onClick={...}>`) | `BF005` | Move the element into a `"use client"` component |
| A `/* @client */` expression | `BF006` | Move the expression into a `"use client"` component |
| A context provider (`<Theme.Provider value={...}>`) | `BF007` | Use a `"use client"` component that takes the value as a prop, provides it, and renders its `children` |

Adding `"use client"` to the file fixes all four. The component's props then go to the browser, so check that none of them is a secret.

A provider wrapper looks like this:

```tsx
// ThemeProvider.tsx
"use client"
import { createContext, useContext } from '@barefootjs/client'

const ThemeContext = createContext('light')

export function ThemeProvider(props: { theme: string; children?: unknown }) {
  return <ThemeContext.Provider value={props.theme}>{props.children}</ThemeContext.Provider>
}

export function ThemeLabel() {
  return <span>{useContext(ThemeContext)}</span>
}
```

```tsx
// Page.tsx: no directive
<ThemeProvider theme={settings.theme}>
  <ThemeLabel />
</ThemeProvider>
```

On the template adapters (every adapter except Hono), `children` are rendered before the component they are passed to. A consumer among them reads the `createContext` default in the server-rendered HTML (`light` above) and the provided value once the page hydrates. Hono renders the provided value on the server. This holds for a `"use client"` caller as well; it is tracked as the limitation `context-consumer-in-provider-component-children`.

Elements a server component passes as `children` are rendered on the server and are not sent as data. A client component can place them (`{props.children}`), but it cannot remove them and render them again later (`{open() && props.children}`). To show and hide such content, toggle an attribute or a class on a wrapper element. Nothing reports the `&&` form yet: hydration removes children that started shown, and showing them renders nothing. This is tracked as the limitation `server-component-children-toggled-by-client`.

These rules apply to every adapter that renders templates on a server. The CSR adapter has no server, so every component is built by client JS there.


## Client components

A client component starts with `"use client"`. The compiler turns it into a marked template (server HTML with `bf-*` attributes) plus client JS for its signals, effects, and event handlers — see [How It Works](../how-it-works.mdx).

```tsx
"use client"
import { createSignal } from '@barefootjs/client'

export function Counter() {
  const [count, setCount] = createSignal(0)

  return (
    <button onClick={() => setCount(n => n + 1)}>
      Count: {count()}
    </button>
  )
}
```

### When `"use client"` is required

Add the directive when a component uses:

- `createSignal`, `createEffect`, `createMemo`
- `onMount`, `onCleanup`, `untrack`
- `createContext`, `useContext`
- Event handlers (`onClick`, `onChange`, etc.)

Without it the build stops:

```
error[BF001]: 'use client' directive required for components with createSignal
```

Component names must start with an uppercase letter (`TodoItem`, not `todoItem`); a lowercase name is error `BF042`.


## Composition rules

| From | To | Allowed |
|------|----|---------|
| Server component | Server component | ✅ |
| Server component | Client component | ✅ |
| Client component | Client component | ✅ |
| Client component | Server component | ❌ |

Server-only code does not exist in the browser, so a client component cannot import a server component. The compiler reports `BF003`:

```tsx
// Dashboard.tsx — "use client"
import { Counter } from './Counter'    // ✅ Client → Client
import { UserList } from './UserList'  // ❌ BF003: Client → Server
```


## Props

Type props with an interface. In client components props are reactive — see [Props Reactivity](../reactivity/props-reactivity.md).

```tsx
interface GreetingProps {
  name: string
  greeting?: string
}

export function Greeting(props: GreetingProps) {
  return <h1>{props.greeting ?? 'Hello'}, {props.name}</h1>
}
```

Give a prop a default with `??` on the props object, or with a destructure default. Both stay reactive.

```tsx
function Badge(props: { variant?: 'default' | 'primary'; children?: Child }) {
  const variant = props.variant ?? 'default'
  return <span className={variant}>{props.children}</span>
}
```

```tsx
"use client"
import { createSignal } from '@barefootjs/client'

export function Counter({ initial = 0 }: { initial?: number }) {
  const [count, setCount] = createSignal(initial)
  return <button onClick={() => setCount(n => n + 1)}>{count()}</button>
}
```

A component that wraps a native element extends the matching attribute type from `@barefootjs/jsx`, so callers can pass `type`, `disabled`, `aria-label`, and any other standard attribute alongside its own props:

```tsx
import type { ButtonHTMLAttributes } from '@barefootjs/jsx'

interface ButtonProps extends ButtonHTMLAttributes {
  variant?: 'default' | 'primary' | 'destructive'
}

function Button(props: ButtonProps) {
  const variant = props.variant ?? 'default'
  const classes = `btn btn-${variant} ${props.className ?? ''}`

  return <button className={classes} {...props}>{props.children}</button>
}
```


## Ref callbacks

A `ref` callback receives the element after it mounts, for imperative DOM access:

```tsx
"use client"
import { createEffect } from '@barefootjs/client'

export function AutoFocus() {
  const handleMount = (el: HTMLInputElement) => {
    el.focus()
  }

  return <input ref={handleMount} placeholder="Focused on mount" />
}
```

Wrap DOM writes in `createEffect` inside the callback to keep them in sync with a signal:

```tsx
const handleMount = (el: HTMLElement) => {
  createEffect(() => {
    el.className = isActive() ? 'active' : 'inactive'
  })
}
```
