---
"@barefootjs/jsx": patch
---

A destructured props binding that the render body reassigns in a straight line (`let { b = 'x' } = props; b = b + '!'`, also as a destructured parameter) now renders its reassigned value on the server, in the client and in CSR. Before, Hono dropped the write and rendered the declared value (`x` where the source gives `x!`), and every template adapter refused with BF101. The analyzer now turns each such write into a versioned `const` at the write's position (`b_1`), keeps the original destructure and its defaults, and resolves every later read to the version in effect there. Branch, loop and callback writes, `x++`, property and method writes, and array-pattern targets stay refused as before.
