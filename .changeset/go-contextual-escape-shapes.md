---
"@barefootjs/go-template": patch
---

Render branches in URL attributes, template literals in an omitting ternary, and attributes without a value.

- A value after a ternary or a `Record` lookup with literal text in only some arms, in a URL attribute (`` href={`${on ? '/x' : ''}${a}`} ``), failed at render time with "appears in an ambiguous context within a URL". The rest of the attribute is now written into each arm, so the value is escaped as it is after the text of the arm taken.
- A template literal in a ternary that omits the attribute (`` href={on ? `/p/${a}` : undefined} ``) compiled to a template Go cannot parse. It renders. In a URL, `style` or event-handler attribute, one that chooses between texts inside (`` `/p${more ? "?q=" : ""}${a}` ``, a `Record` lookup, a const holding one) is refused with BF101.
- An attribute written without a value (`<p title data-x>`) renders `true` as the JSX reference does, unless it is a boolean attribute (`disabled`). It rendered the name alone. The `type` of a `<script>` still does.
