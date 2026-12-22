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

Template adapters no longer render nothing, without a diagnostic, for two component-body const reads (#4159):

- A const that runs a callback array method (`const joined = items.map(i => i).join('')`) now renders like the expression written in place.
- A method, getter or other computed member of an object literal no template can read (`api.count()`) is refused with BF101, like the arrow-function spelling.

Where the value cannot be computed and the server render needs it, the build fails with BF101; defer the read with `/* @client */`, or compute the value on the server and pass it as a prop. A function or value handed on to a child that does not read it, and a const handed whole to a context provider or an imported component, still compile. A static entry beside an unreadable one keeps rendering, with later computed keys and spreads applied.
