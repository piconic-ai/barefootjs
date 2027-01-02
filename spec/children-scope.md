# Children scope

Status: **implemented for lists** (`.map()`) written directly in a component's `children`. Elements,
text and JSX in other props still use the `^` prefix (see "Steps").

Content passed to a component (`children`, or JSX in any other prop) is written by one
component and rendered inside another. This document says how the HTML declares which
component such content belongs to, so that every hydration marker in it has exactly one owner.

## Problem

Slot ids (`s0`) and loop ids (`l0`) are counted per component, so an id means something only
together with the scope that owns it. A reader takes the owner from the enclosing scope
declaration (`bf-s`, or a `bf-scope:` comment pair). Passed content breaks that: it sits inside
the receiver's declaration but belongs to the caller.

```tsx
function Box(p) { return <div><ul>{p.children}{B.map(b => <li>{b}</li>)}</ul></div> }
function Names() { return <section><Box>{A.map(a => <li>{a}</li>)}</Box></section> }
```

Both lists are written as `<!--bf-loop:l0-->` in the same `<ul>`.

For elements and text, the `^` prefix (`bf="^s1"`) says "not from the scope around this". It
does not say from whom. When `Box` forwards what it received together with content of its own
(`<Inner>{p.children}<button/></Inner>`), the content of `Names` and that of `Box` both read
`^s1` inside `Inner`.

## Declaration

The caller wraps the content it passes in a comment pair that names its own scope id:

```
<!--bf-children:<scopeId>--> …content… <!--bf-/children:<scopeId>-->
```

- It is written where the call is compiled, around the content, so it travels with the content
  through any number of components.
- It is written only where a reader needs it. Today that is `children` holding a list
  (`IRComponent.childrenDeclareScope`; fragments are transparent), outside a list row. All other
  children stay byte-identical.
- `<scopeId>` is the value of the caller's `bf-s` (`spec/scope-ids.md`). No new name is minted.

## Owner rule

**A marker belongs to the scope named by the nearest declaration around it**, where a
declaration is an element with `bf-s`, a `bf-scope:` pair, or a `bf-children:` pair. Pairs nest;
after an end comment the declaration outside it applies again. Ids carry no owner information.

```html
<ul bf-s="Names_x_s4_s4">                       <!-- Inner -->
  <!--bf-children:Names_x_s4-->                 <!-- passed by Box -->
    <!--bf-children:Names_x-->                  <!-- passed by Names, forwarded by Box -->
      <!--bf-loop:l0-->…<!--bf-/loop:l0-->      <!-- l0 of Names -->
    <!--bf-/children:Names_x-->
    <!--bf-loop:l0-->…<!--bf-/loop:l0-->        <!-- l0 of Box -->
  <!--bf-/children:Names_x_s4-->
  <!--bf-loop:l0-->…<!--bf-/loop:l0-->          <!-- l0 of Inner -->
</ul>
```

## Lists

The container of a list passed as `children` is the parent of its own start comment, not the
receiver's root element. Rows are counted from that comment, so siblings the receiver puts before
the list do not shift them. The client names such a list `l0|<scopeId>` in its runtime calls
(`childListHosts`, `mapArray`, `getLoopChildren`).

A component looks up its own list by the plain id (`l0`). Where the container holds several lists
of that id, one that nobody passed is preferred.

A list inside a row repeats the same owner and id once per row, so its lookup stays bounded by
the row, and no pair is written there.

## Requirements on readers and writers

1. Every adapter and the client template write the same pair from the same scope id.
2. A reader that finds no marker for an owner does not take another component's list. A reactive
   list then builds its rows at the end of the receiver's element, as it did before this marker;
   a constant list is left alone.
3. Templates and client JS are built together. Client JS that expects the declaration leaves a
   passed list alone in HTML that lacks it.

## Not covered

- A list inside a conditional within `children`, and a list in a JSX-valued prop: found as before,
  through the child's element.
- A receiver that does not show its `children` when it starts, or replaces them (`{p.loading ?
  <p/> : p.children}`): a reactive list sits at the end of the receiver's element instead.
- Two copies of the content: clicks work in each element that holds one, updates reach the first.

## Not decided

- **Content shown twice.** Both copies answer clicks, and an update reaches one. Updating every
  copy is open.
- **Content moved by a portal.** The pair must move with the content, or `bf-po` must stand in
  for it.
- **The `^` prefix.** It becomes redundant for elements and text. Proposed: keep it while lists
  adopt the declaration, and remove it in a separate step.

## Steps

1. Done: every adapter and the client template write the pair, and lists resolve through it.
2. Resolve elements and text through it, and retire `^`.
