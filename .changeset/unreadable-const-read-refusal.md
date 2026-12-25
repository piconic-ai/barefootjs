---
"@barefootjs/jsx": minor
"@barefootjs/go-template": minor
"@barefootjs/mojolicious": minor
---

The template adapters now report BF101 when a `"use client"` component's own markup reads a const that no template can compute: one built by an array method with a callback, or a method or getter of an object literal.

For example, `const joined = props.items.map(s => s.toUpperCase()).join(', ')` read as `{joined}`, or `{api.count()}` with `const api = { count() { return props.items.length } }`. Before, such a read rendered empty, took the wrong branch, or failed the server render.

**Breaking.** A component that compiled before can now fail to compile. To keep it, compute the value in your backend and pass it as a prop, or defer the read to the client with `/* @client */` at the start of the enclosing `{…}`. One exception: for a condition or ternary inside a loop row that is a component, where the array is a module, local or inline array, or a prop reached through `!`, `??` or `as`, the marker compiles but can render nothing (it does when the loop is not itself under a condition or inside another row). Pass the value as a prop there.

This includes reads that used to render correctly: one behind a condition that is false on the server (such as `{open() && <b>{joined}</b>}` in a closed menu or dialog), one in a loop over an empty list, one inside a child's children that the child does not render, and one whose server value happened to match the empty result (a false condition or boolean attribute, the `.length` of an empty list).

Reads in places where `/* @client */` was seen not to work are not refused. These include an attribute on an element under a condition (`{open && <p title={joined}>t</p>}`) or in a nested loop, and text under a component inside a loop row, where the client does not declare the const; anything under a component returned from an `if` branch (the final return after a guard included); text in a root fragment or its elements; and returned conditions or the condition at a loop row's root. Also not refused: values passed to a child component or a context provider, element spreads, early `return` conditions, `key`, the content of `<textarea>`, HTML `<title>` and `<style>`, server components (no `"use client"`), and reads through a second const (`const b = joined + '!'`). Text whose kind the syntax does not show is not refused either: a `find()` result read as `{found}`, or a method that returns a prop, still renders empty without a diagnostic on Blade, ERB, Jinja, MiniJinja, Pebble, Twig and Xslate.
