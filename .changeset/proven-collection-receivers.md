---
"@barefootjs/jsx": patch
---

Treat an argument of `get` / `has` / `set` / `add` / `delete` as possibly written unless the receiver is proven to be a built-in `Map`, `Set`, `WeakMap` or `WeakSet`. A custom object that may stand in for the collection, or an instance with a replaced method, could write to the argument while the template adapters rendered the value from before the write; they now report BF101, which `/* @client */` escapes.
