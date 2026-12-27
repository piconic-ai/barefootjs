---
"@barefootjs/cli": patch
---

Go scaffolds (Echo, Gin, Chi, net/http) build again. `bf-runtime/` was missing several runtime source files, so `go build` failed with errors such as `undefined: Undefined`. Every runtime source is now included, and the scaffold's `go.mod` takes its Go version from the runtime (currently 1.25.6) instead of declaring 1.22.
