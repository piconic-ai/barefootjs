---
"@barefootjs/client": patch
---

Fix keyed list rows whose component renders zero, one or several elements over time, such as `<>{props.open && <li/>}</>`: they now show, toggle, reorder and are removed as one row, on client mount and after hydration.
