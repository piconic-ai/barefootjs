---
"@barefootjs/jsx": patch
---

An exported `'use client'` component that returns JSX in a form that compiles to no template (for example a lone `if (a) return <p/>` or a `switch` returning JSX) is now reported as BF021 instead of producing no output without any diagnostic.
