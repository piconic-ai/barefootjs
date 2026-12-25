---
"@barefootjs/go-template": patch
---

Render branches in URL attributes, template literals in an omitting ternary, literal `<script>` / `<style>` text with comments, and attributes without a value as the JSX reference does.

- A value after a ternary or a `Record` lookup with literal text in only some arms, in a URL attribute (`` href={`${on ? '/x' : ''}${a}`} ``), failed at render time with "appears in an ambiguous context within a URL". The rest of the attribute is now written into each arm, so the value is escaped as it is after the text of the arm taken.
- A template literal in a ternary that omits the attribute (`` href={on ? `/p/${a}` : undefined} ``) compiled to a template Go cannot parse. It renders. In a URL, `style` or event-handler attribute, one that chooses between texts inside (`` `/p${more ? "?q=" : ""}${a}` ``, a `Record` lookup, a const holding one) is refused with BF101.
- Literal `<script>` / `<style>` text, a literal `dangerouslySetInnerHTML` on them included, lost its comments, lost everything after a `//` in a `<style>` (`--u: https://example.test`), and failed at render time when a `<script>` ended in a line comment or an open string. It renders as written.
- An attribute written without a value renders `true` as the JSX reference does (`<script type>` is `type="true"`), unless it is a boolean attribute (`disabled`). It rendered the name alone.

Literal text holding `{{` in a `<script>` whose literal `type` is empty or holds a character outside ASCII, or whose `type` is a `/* @client */` value, was refused with BF101. It now renders too.

A large number in a template literal beside a ternary or a `Record` lookup (`` `${on ? '/x/' : ''}${id}` ``) prints as JavaScript spells it. It printed `1.23456789e+09` for `1234567890`.
