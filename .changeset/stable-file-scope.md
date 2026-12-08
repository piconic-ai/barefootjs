---
"@barefootjs/jsx": minor
"@barefootjs/vite": minor
"@barefootjs/shared": patch
---

The compiler's file scope, and so a `<Region>`'s `bf-region` id, a private component's client registry key and every server scope id that names a region, is now a hash of the source path relative to the project root, no longer of the absolute path of the checkout that built it. `compileJSX` takes a new `projectRoot` option and `computeFileScope(path, projectRoot?)` a second argument; `@barefootjs/vite` passes Vite's resolved `config.root`. One source tree now builds to the same bytes at any checkout path, so a committed generated file that embeds a region id (the Go integrations' `components.go`) stops changing with where it was built.

Breaking, once: region ids and private-component registry keys change for every project built through `@barefootjs/vite`, because their input changes from an absolute to a relative path. Ids written by an earlier build do not match a new build's (a page cached across the upgrade swaps its regions once). A file outside the root hashes its `..` path from the root; a compile with no `projectRoot` hashes the path as given, as before.
