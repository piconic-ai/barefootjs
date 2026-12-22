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

A member read off an object literal holding a method shorthand, a getter, a setter or a computed key (`api.count()`) no longer renders nothing on the template adapters (#4159). It is now refused with BF101, like the arrow-function spelling; defer it with `/* @client */`, or compute the value on the server and pass it as a prop. A static string or number entry beside such a member keeps rendering, on Go too.
