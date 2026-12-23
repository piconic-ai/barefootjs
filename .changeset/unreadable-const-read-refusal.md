---
"@barefootjs/jsx": minor
"@barefootjs/go-template": minor
"@barefootjs/mojolicious": minor
---

The template adapters now report BF101 when a `"use client"` component's own markup reads a const that no template can compute: one built by an array method with a callback, or a method or getter of an object literal.

For example, `const joined = props.items.map(s => s.toUpperCase()).join(', ')` read as `{joined}`, or `{api.count()}` with `const api = { count() { return props.items.length } }`. Before, such a read rendered empty, took the wrong branch, or failed the server render.

**Breaking.** A component that compiled before can now fail to compile. To keep it, compute the value in your backend and pass it as a prop, or defer the read to the client with `/* @client */` at the start of the enclosing `{…}`.

This includes reads that used to render correctly: one behind a condition that is false on the server (such as `{open() && <b>{joined}</b>}` in a closed menu or dialog), one in a loop over an empty list, one inside a child's children that the child does not render, and one whose server value happened to match the empty result (a false condition or boolean attribute, the `.length` of an empty list).

Reads in places where `/* @client */` was seen not to work are not refused. Also not refused: values passed to a child component or a context provider, returned and loop-row conditions, anything under a component returned from an `if` branch (the final return after a guard included), text in a root fragment or its elements, element spreads, early `return` conditions, `key`, the content of `<textarea>`, HTML `<title>` and `<style>`, server components (no `"use client"`), and reads through a second const (`const b = joined + '!'`). Text whose kind the syntax does not show is not refused either: a `find()` result read as `{found}`, or a method that returns a prop, still renders empty without a diagnostic on Blade, ERB, Jinja, MiniJinja, Pebble, Twig and Xslate.

Also fixed: a const read only by a `/* @client */` attribute or expression is now declared in the client module when the read sits in a conditional element, a nested loop row or a component's children inside a row. It threw a `ReferenceError` in the browser. The const's initializer now runs at init, so `const label = props.user!.name.toUpperCase()` read by a marked attribute inside `{props.user && …}` now throws there when `user` is absent.
