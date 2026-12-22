---
"@barefootjs/jsx": patch
"@barefootjs/blade": patch
"@barefootjs/erb": patch
"@barefootjs/go-template": patch
"@barefootjs/jinja": patch
"@barefootjs/mojolicious": patch
"@barefootjs/pebble": patch
"@barefootjs/rust": patch
"@barefootjs/twig": patch
"@barefootjs/xslate": patch
---

Template adapters now render, or refuse with BF101, more reads of component-body consts that they used to render empty (#4159):

- A const that runs a callback array method (`const joined = items.map(i => i).join('')`) renders like the expression written in place.
- A direct read the server render is known to get wrong is refused: a getter, a method call or a callback with no template form, in text, an attribute, a condition, a loop source, or an input a same-file component renders. Defer it with `/* @client */`, or compute the value on the server and pass it as a prop.

Everything else builds as before, including values that are still rendered empty: one handed whole or inside a value (`value={{ label: joined }}`) to a context provider, an imported component or a component's children, and a read whose kind of result the compiler cannot tell.

A static entry of an object literal is read as JavaScript reads it: a later spread, getter, method or computed key with a static value overrides it.
