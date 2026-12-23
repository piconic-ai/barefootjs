---
"@barefootjs/jsx": patch
---

Treat an argument of `get` / `has` / `set` / `add` / `delete` as possibly written unless the receiver is proven to be a built-in `Map`, `Set`, `WeakMap` or `WeakSet`. A custom object that may stand in for the collection, or an instance whose method is replaced by a direct write, could write to the argument while the output kept the value from before the write. Such a read now reports BF101, which `/* @client */` escapes: from the template adapters for a module-level receiver, and from every adapter, Hono included, for a receiver in a component body.
