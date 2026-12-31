---
"@barefootjs/go-template": patch
---

An object a parent passes to a child component now reaches it. A child that types the prop as a named type (`user: User`), an array of objects or a nested object takes an object literal or a forwarded value without a Go compile error, an empty render or `BF101`. A field read off a prop typed `any`, `unknown`, `object` or `Record<…>` (`user.name`) renders the value instead of an empty string.
