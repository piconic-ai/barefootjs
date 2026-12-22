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

- A const that runs a callback array method (`const joined = items.map(i => i).join('')`) now renders like the expression written in place. A callback with no template form is refused with BF101.
- A member read off an object literal holding a method shorthand, a getter, a setter or a computed key (`api.count()`) is now refused with BF101, like the arrow-function spelling. Defer it with `/* @client */`, or compute the value on the server and pass it as a prop.
