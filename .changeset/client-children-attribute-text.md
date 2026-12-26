---
"@barefootjs/client": minor
"@barefootjs/jsx": minor
---

The client now renders a string passed as the `children` attribute as text, as Hono renders it.

`<Box children={s} />` prints `s` as text when the component is created in the browser: on a client mount, in a branch that opens, in a new `.map()` row, through a wrapper that forwards its children, and when `Box` reads its children through a fallback or a renamed binding. An array prints its items one after another (`children={['a', 'b']}` is `ab`, not `a,b`), and a boolean or `null` among them prints nothing. Children written as JSX (`<Box><b>x</b></Box>`) render as markup, as before.

This holds for text beside elements too: `<Box><i>a</i> {name}</Box>` in a row added in the browser prints `name` as text. A JSX-valued prop that mixes text and an element (`header={<>Hi <b>x</b></>}`) now renders its element as markup after hydration, where it printed the tags.

**Breaking.**

- **Recompile.** Compiled client JS says which children are markup, so update `@barefootjs/client` and `@barefootjs/jsx` together and rebuild. Client JS from an older compiler passes JSX children without the mark, and they would print with their tags spelled out.
- **Code that calls the runtime by hand.** A string of HTML given as `children` to `createComponent`, `render` or `renderChild` prints as text. Pass a DOM node through a getter (`createComponent('Box', { get children() { return node } })`), or write the content as JSX. A component that must insert a string of HTML does so itself with `dangerouslySetInnerHTML`.
- **Code that reads `props.children` in the browser.** JSX children that hold an element, a value the caller updates, or a `<` or `&` in their text are now an object where they were a string of HTML. `String(props.children)`, `props.children + '!'`, `??`, `||` and a truth test work as before; `typeof`, `===` against that HTML and string methods do not. Children that are only text (`<Box>Save</Box>`, `<Box>{LABEL}</Box>`) are still a string, and text written in the JSX no longer has HTML escapes in it.

`@barefootjs/client/runtime` gains the export `bfChildren`, which only compiled code calls. A module-level function of your own with that name is refused with BF057, as for the other runtime helpers.
