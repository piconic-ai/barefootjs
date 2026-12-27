import { describe, test, expect } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ADAPTERS, DEFAULT_ADAPTER, CSS_LIBRARIES, DEFAULT_CSS_LIBRARY } from '../lib/templates'
import { CSS_LINKS_BEGIN } from '../lib/adapters/shared'

describe('adapter registry', () => {
  test('default adapter is registered', () => {
    expect(ADAPTERS[DEFAULT_ADAPTER]).toBeDefined()
  })

  test('default adapter is hono', () => {
    expect(DEFAULT_ADAPTER).toBe('hono')
  })

  test.each(['hono', 'hono-node', 'echo', 'gin', 'chi', 'nethttp', 'mojo', 'xslate', 'csr'])(
    '%s adapter is registered',
    id => {
      expect(ADAPTERS[id]).toBeDefined()
    },
  )

  test.each(['gin', 'chi', 'nethttp'])(
    '%s Go adapter scaffolds the shared Go runtime + render glue',
    id => {
      const adapter = ADAPTERS[id]
      // Framework-specific entry files.
      expect(adapter.files['main.go']).toBeDefined()
      expect(adapter.files['bf_render.go']).toBeDefined()
      expect(adapter.files['go.mod']).toContain('barefoot-app')
      // Shared Go pieces every Go adapter contributes.
      expect(adapter.files['renderer.go']).toContain('func defaultLayout')
      expect(adapter.files['env.go']).toContain('func IsDev')
      // Vendored runtime, including the bfdev subpackage the dev
      // auto-reload handler lives in and eval.go (ParsedExpr evaluator).
      expect(adapter.files['bf-runtime/bf.go']).toContain('package bf')
      expect(adapter.files['bf-runtime/eval.go']).toContain('package bf')
      // reprops.go carries RegisterReprops, which every generated
      // components file with a constructor-derived field calls from init()
      // — a scaffold missing it fails to compile (#2448).
      expect(adapter.files['bf-runtime/reprops.go']).toContain('func RegisterReprops(')
      expect(adapter.files['bf-runtime/bfdev/bfdev.go']).toContain('package bfdev')
      expect(adapter.files['go.mod']).toContain(
        'replace github.com/barefootjs/runtime/bf => ./bf-runtime',
      )
      // The render bridge wires the dev auto-reload endpoint + snippet,
      // and registers TemplateFuncMap so bf_tmpl calls resolve (#2120).
      expect(adapter.files['bf_render.go']).toContain('/_bf/reload')
      expect(adapter.files['bf_render.go']).toContain('bfdev.Snippet')
      expect(adapter.files['bf_render.go']).toContain('bf.TemplateFuncMap(root)')
      // Client JS and public assets are served from disjoint prefixes
      // (so Gin's router tree doesn't panic on nested catch-alls).
      expect(adapter.files['vite.config.ts']).toContain("base: '/client/'")
    },
  )

  // Compared against the directory itself, so a new runtime source can't be
  // left out of the scaffold, whichever way the file list is built.
  test.each(['echo', 'gin', 'chi', 'nethttp'])(
    '%s vendors every Go runtime source and pins its Go version',
    id => {
      const runtimeDir = resolve(import.meta.dir, '../../../adapter-go-template/runtime')
      const sources = (readdirSync(runtimeDir, { recursive: true }) as string[])
        .map(p => p.replaceAll('\\', '/'))
        .filter(p => p === 'go.mod' || (p.endsWith('.go') && !p.endsWith('_test.go')))
      const { files } = ADAPTERS[id]
      const vendored = Object.keys(files).filter(p => p.startsWith('bf-runtime/'))
      expect(vendored.sort()).toEqual(sources.map(p => `bf-runtime/${p}`).sort())
      for (const p of sources) {
        expect(files[`bf-runtime/${p}`]).toBe(readFileSync(resolve(runtimeDir, p), 'utf-8'))
      }
      // Go refuses to build an app whose `go` line is below a dependency's.
      const goLine = /^go \S+$/m
      expect(files['go.mod'].match(goLine)?.[0]).toBe(files['bf-runtime/go.mod'].match(goLine)?.[0])
    },
  )

  test('hono and hono-node disambiguate via shortLabel in confirmation', () => {
    // Both have "Hono" as the root noun, so the menu confirmation
    // would collapse to the same word without an explicit shortLabel.
    expect(ADAPTERS.hono.shortLabel).toBe('Hono / Cloudflare Workers')
    expect(ADAPTERS['hono-node'].shortLabel).toBe('Hono / Node')
  })

  test('only hono (Cloudflare Workers) advertises a deploy story', () => {
    // The CW variant has a one-command deploy via wrangler; the Node
    // variant doesn't bind to a specific host so init suppresses the
    // post-scaffold Deploy section.
    expect(ADAPTERS.hono.deploy?.target).toBe('Cloudflare Workers')
    expect(ADAPTERS['hono-node'].deploy).toBeUndefined()
  })

  test('hono-node wires dev-reload through the @barefootjs/hono library', () => {
    // factory.ts owns the SSE endpoint as a single constant and mounts
    // the middleware; renderer.tsx places <BfDevReload /> which reads
    // the endpoint off the request context. No project-side snippet
    // file: the library's boot-id based middleware handles
    // reconnection cleanly across `tsx watch` server restarts (the
    // old fs-watch reloader fired its reload event before the new
    // server was ready, which left the browser one edit behind).
    const honoNode = ADAPTERS['hono-node']
    expect(honoNode.files['dev-reload.tsx']).toBeUndefined()
    expect(honoNode.files['factory.ts']).toContain('barefootDevReload')
    expect(honoNode.files['factory.ts']).toContain("DEV_RELOAD_ENDPOINT = '/_bf/reload'")
    expect(honoNode.files['renderer.tsx']).toContain('BfDevReload')
    expect(honoNode.files['renderer.tsx']).not.toContain("from './dev-reload'")
  })

  test('hono-node centralises NODE_ENV checks in env.ts', () => {
    // Generated files import `isDev` / `isProd` from env.ts instead of
    // sprinkling `process.env.NODE_ENV` calls across the project.
    // renderer.tsx doesn't need env.ts — the Vite pipeline bakes each
    // component's script URL(s) in at codegen time, so there's no live
    // manifest to gate a dev-only re-read behind.
    const honoNode = ADAPTERS['hono-node']
    expect(honoNode.files['env.ts']).toContain('export const isProd')
    expect(honoNode.files['env.ts']).toContain('export const isDev')
    expect(honoNode.files['factory.ts']).toContain("from './env'")
    // @types/node provides the `process` type the env file relies on.
    expect(honoNode.devDependencies['@types/node']).toBeTruthy()
  })

  test('hono-node tsconfig keeps dist/components in JSX-transform scope', () => {
    // The server imports the compiled SSR templates from dist/components
    // (via the @/components/* path mapping). `tsx` applies the JSX
    // transform per-file, honouring this tsconfig's include/exclude — so
    // excluding dist/components strips `jsxImportSource` from those .tsx
    // files and SSR throws `ReferenceError: React is not defined` on the
    // first render. Pin that they stay in scope.
    const tsconfig = ADAPTERS['hono-node'].files['tsconfig.json']
    expect(tsconfig).toContain('"jsxImportSource": "@barefootjs/hono/jsx"')
    const excludeMatch = tsconfig.match(/"exclude":\s*\[([^\]]*)\]/)
    expect(excludeMatch).not.toBeNull()
    expect(excludeMatch![1]).not.toContain('dist/components')
  })

  // Regression guards for the "edits don't reach the browser" class
  // of bug. Each adapter that does SSR has to invalidate *something*
  // per request in dev — otherwise the boot-time render cache buries
  // every `bf build --watch` rebuild.
  //
  // We've shipped this bug twice (hono-node held a stale build
  // manifest, echo cached the parsed templates). These tests pin the
  // contract so the next adapter that forgets to thread dev re-read
  // through fails CI loudly instead of silently in someone's hand
  // test.
  describe('dev-time re-read contract', () => {
    test('hono-node has no live-manifest cache left to go stale', () => {
      // Under the Vite pipeline, `HonoAdapter.generate()` bakes each
      // component's resolved script URL(s) into its compiled SSR
      // template at codegen time (`vite dev`'s eager pass re-runs that
      // codegen on every component edit) — there is no in-process
      // manifest cache for renderer.tsx to read, live or otherwise.
      // Staleness is instead handled by `tsx watch server.tsx`
      // restarting the whole process on the next `dist/components`
      // rewrite, which is the same mechanism `server.tsx`'s static
      // `@/components/Counter` import already depends on.
      const renderer = ADAPTERS['hono-node'].files['renderer.tsx']
      expect(renderer).not.toContain('manifest')
      expect(renderer).not.toContain('readFileSync')
      expect(ADAPTERS['hono-node'].scripts.dev).toContain('tsx watch server.tsx')
    })

    test('echo centralises dev/prod detection in env.go via APP_ENV', () => {
      // The Go web-app convention is APP_ENV (not BAREFOOT_DEV).
      // Centralising in env.go means a future second dev gate
      // (debug headers, verbose errors, ...) doesn't grow a parallel
      // os.Getenv read somewhere else.
      const env = ADAPTERS.echo.files['env.go']
      expect(env).toContain('func IsDev() bool')
      expect(env).toMatch(/os\.Getenv\("APP_ENV"\) != "production"/)
      // bf_render.go consults IsDev() rather than reading the env
      // var itself.
      const bfRender = ADAPTERS.echo.files['bf_render.go']
      expect(bfRender).toContain('IsDev()')
      expect(bfRender).not.toContain('BAREFOOT_DEV')
      // Dev script doesn't need to export anything — unset APP_ENV
      // = dev by default.
      expect(ADAPTERS.echo.scripts.dev).not.toContain('BAREFOOT_DEV')
      expect(ADAPTERS.echo.scripts.dev).not.toContain('APP_ENV=')
    })

    test('echo re-parses templates per request in dev', () => {
      const bfRender = ADAPTERS.echo.files['bf_render.go']
      // Render method consults a devMode flag and re-loads templates.
      expect(bfRender).toMatch(/devMode\s+bool/)
      expect(bfRender).toMatch(/if r\.devMode/)
    })

    test('echo ships SSE-based browser auto-reload (fsnotify + boot-id)', () => {
      const bfRender = ADAPTERS.echo.files['bf_render.go']
      // Server side: middleware mounts /_bf/reload SSE endpoint, a
      // dist/templates fsnotify watcher broadcasts to every live
      // SSE client on each `bf build --watch` write, and the
      // initial handshake compares Last-Event-ID against the
      // per-process bootID so a Go restart also triggers a reload.
      expect(bfRender).toContain('DevReloadMiddleware')
      expect(bfRender).toContain('/_bf/reload')
      expect(bfRender).toContain('bootID')
      expect(bfRender).toContain('Last-Event-ID')
      expect(bfRender).toContain('fsnotify')
      expect(bfRender).toContain('startTemplateWatcher')
      expect(bfRender).toContain('broadcastReload')
      // Browser side: snippet returned by DevReloadScript subscribes
      // and calls location.reload().
      expect(bfRender).toContain('DevReloadScript')
      expect(bfRender).toContain('EventSource')
      // main.go wires the middleware; renderer.go drops the snippet
      // into <body>.
      expect(ADAPTERS.echo.files['main.go']).toContain('DevReloadMiddleware()')
      expect(ADAPTERS.echo.files['renderer.go']).toContain('DevReloadScript()')
      // fsnotify must land in go.mod so `go mod tidy` picks it up.
      expect(ADAPTERS.echo.files['go.mod']).toContain('github.com/fsnotify/fsnotify')
    })

    test('mojo route handler is a one-liner — plugin auto-seeds stash', () => {
      // After #1416 the manifest carries each component's prop /
      // signal / memo defaults, and the `BarefootJS` plugin's
      // `before_render` hook stashes them automatically. The
      // route handler is left as a single `$c->render(...)` line
      // so adding a new UI component via `bf add badge` doesn't
      // require parallel edits to `app.pl`.
      const appPl = ADAPTERS.mojo.files['app.pl']
      expect(appPl).toMatch(/\$c->render\(template => 'Counter', layout => 'default', initial => 0\)/)
      expect(appPl).not.toMatch(/signal_init\s*=>/)
      expect(appPl).not.toMatch(/_scope_id\(/)
    })

    test('mojo route passes the Counter prop explicitly (#2126)', () => {
      // The stock `/` page must never depend on the manifest being
      // present at server boot: `npm run dev` starts `bf build --watch`
      // and morbo concurrently, so the first request can arrive before
      // the first build seeds the stash defaults. Passing `initial => 0`
      // keeps the happy path self-sufficient — and doubles as the worked
      // example of how props reach a component (they're stash values).
      const appPl = ADAPTERS.mojo.files['app.pl']
      expect(appPl).toContain('initial => 0')
    })

    test('mojo disables template cache in development mode', () => {
      // Mojolicious caches parsed templates by default. `morbo`
      // (the dev server in the `dev` npm script) sets mode to
      // 'development' automatically, so the cache flush below kicks
      // in and `bf build --watch` edits surface immediately.
      const appPl = ADAPTERS.mojo.files['app.pl']
      expect(appPl).toMatch(/app->mode eq 'development'/)
      expect(appPl).toMatch(/renderer->cache->max_keys\(0\)/)
      // dev script must launch via morbo (which auto-enables dev
      // mode). Plain `perl app.pl daemon` would default to
      // production and re-introduce the cache.
      expect(ADAPTERS.mojo.scripts.dev).toMatch(/morbo app\.pl/)
    })
  })

  // Regression guard for the "flash of unstyled content" bug.
  // styles.css used to chain tokens.css and uno.css via @import,
  // which deferred them to a second round-trip and left the DOM
  // visible without styles in between. Each adapter's HTML layout
  // must link all three sheets directly so the browser fetches them
  // in parallel.
  describe('CSS link contract (no @import FOUC)', () => {
    // shared.ts ships STYLES_CSS to every adapter. If anyone
    // re-introduces @import here it propagates to every scaffold,
    // so guard at the source.
    test('STYLES_CSS does not @import tokens.css or uno.css', () => {
      // Sample via the hono adapter (which we know uses STYLES_CSS).
      const styles = ADAPTERS.hono.files['public/styles.css']
      expect(styles).not.toMatch(/@import\s+url\(['"]\.\/tokens\.css['"]\)/)
      expect(styles).not.toMatch(/@import\s+url\(['"]\.\/uno\.css['"]\)/)
    })

    // [adapter id, file holding the <head> markup, all three href regexes]
    const layoutCases: Array<[string, string, RegExp[]]> = [
      ['hono', 'renderer.tsx', [
        /href="\/tokens\.css"/,
        /href="\/styles\.css"/,
        /href="\/uno\.css"/,
      ]],
      ['hono-node', 'renderer.tsx', [
        /href="\/static\/tokens\.css"/,
        /href="\/static\/styles\.css"/,
        /href="\/static\/uno\.css"/,
      ]],
      ['echo', 'renderer.go', [
        /href="\/static\/tokens\.css"/,
        /href="\/static\/styles\.css"/,
        /href="\/static\/uno\.css"/,
      ]],
      // mojo embeds layouts inline in app.pl (Mojolicious @@ DATA
      // section), so we check the script file rather than a separate
      // template file.
      ['mojo', 'app.pl', [
        /href="\/static\/tokens\.css"/,
        /href="\/static\/styles\.css"/,
        /href="\/static\/uno\.css"/,
      ]],
      // xslate embeds the layout inline in app.psgi (a Perl heredoc).
      ['xslate', 'app.psgi', [
        /href="\/static\/tokens\.css"/,
        /href="\/static\/styles\.css"/,
        /href="\/static\/uno\.css"/,
      ]],
      ['csr', 'pages/index.html', [
        /href="\/static\/tokens\.css"/,
        /href="\/static\/styles\.css"/,
        /href="\/static\/uno\.css"/,
      ]],
    ]
    test.each(layoutCases)('%s/%s links tokens + styles + uno', (id, file, links) => {
      const contents = ADAPTERS[id].files[file]
      expect(contents, `${id} missing ${file}`).toBeTruthy()
      for (const link of links) {
        expect(contents).toMatch(link)
      }
    })
  })

  test('every adapter has a label, port, and vite.config.ts file', () => {
    for (const [id, adapter] of Object.entries(ADAPTERS)) {
      expect(adapter.label, `${id} missing label`).toBeTruthy()
      expect(adapter.port, `${id} missing port`).toBeGreaterThan(0)
      expect(adapter.files['vite.config.ts'], `${id} missing vite.config.ts`).toBeTruthy()
    }
  })

  test('every adapter contributes a Counter component', () => {
    for (const [id, adapter] of Object.entries(ADAPTERS)) {
      expect(
        adapter.files['components/Counter.tsx'],
        `${id} missing components/Counter.tsx`,
      ).toBeTruthy()
    }
  })

  test('echo bundles the vendored Go runtime', () => {
    const echo = ADAPTERS.echo
    expect(echo.files['bf-runtime/bf.go']).toMatch(/package bf/)
    expect(echo.files['bf-runtime/eval.go']).toMatch(/package bf/)
    expect(echo.files['bf-runtime/streaming.go']).toBeTruthy()
    expect(echo.files['bf-runtime/reprops.go']).toContain('func RegisterReprops(')
    expect(echo.files['bf-runtime/go.mod']).toMatch(/^module github\.com\/barefootjs\/runtime\/bf/m)
    expect(echo.files['go.mod']).toMatch(/replace github\.com\/barefootjs\/runtime\/bf => \.\/bf-runtime/)
    expect(echo.files['bf_render.go']).toContain('bf.TemplateFuncMap(root)')
  })

  test('mojo declares its BarefootJS Perl deps via cpanfile (not vendored lib/)', () => {
    const mojo = ADAPTERS.mojo
    // The Perl modules ship on CPAN now, so the scaffold pulls them via
    // `cpanm --installdeps .` rather than vendoring `.pm` copies under lib/.
    // `Mojolicious::Plugin::BarefootJS` ships the plugin, the dev-reload
    // plugin, and `BarefootJS::Backend::Mojo`; `BarefootJS` is the core
    // runtime. Both are declared explicitly alongside Mojolicious.
    const cpanfile = mojo.files['cpanfile']
    expect(cpanfile).toMatch(/^requires 'BarefootJS'/m)
    expect(cpanfile).toMatch(/^requires 'Mojolicious::Plugin::BarefootJS'/m)
    expect(cpanfile).toMatch(/^requires 'Mojolicious'/m)
    // Nothing vendored: the scaffold ships no .pm files, and app.pl no
    // longer prepends a local lib/ dir to @INC.
    const vendored = Object.keys(mojo.files).filter(f => f.endsWith('.pm'))
    expect(vendored).toEqual([])
    expect(mojo.files['app.pl']).not.toContain("use lib 'lib'")
  })

  test('xslate scaffolds a Plack/PSGI app rendering via Text::Xslate', () => {
    const xslate = ADAPTERS.xslate
    // Plain Plack/PSGI entry — no web framework. Renders the runtime via
    // BarefootJS::Backend::Xslate.
    expect(xslate.files['app.psgi']).toMatch(/use Plack::Builder/)
    expect(xslate.files['app.psgi']).toContain('BarefootJS::Backend::Xslate')
    // The runtime mints scope ids (the template's `client_root`); the host
    // names none and has no random suffix of its own (spec/scope-ids.md).
    expect(xslate.files['app.psgi']).not.toMatch(/_scope_id\(/)
    expect(xslate.files['app.psgi']).not.toContain('rand_suffix')
    // Dev-reload SSE endpoint, gated to dev, with the snippet in <body>.
    expect(xslate.files['app.psgi']).toContain('/_bf/reload')
    expect(xslate.files['app.psgi']).toContain('BarefootJS::DevReload->snippet')
    // CPAN deps declared (not vendored): the Xslate backend, Text::Xslate,
    // and Plack/Starman for serving.
    const cpanfile = xslate.files['cpanfile']
    expect(cpanfile).toMatch(/^requires 'BarefootJS::Backend::Xslate'/m)
    expect(cpanfile).toMatch(/^requires 'Text::Xslate'/m)
    expect(cpanfile).toMatch(/^requires 'Starman'/m)
    expect(Object.keys(xslate.files).filter(f => f.endsWith('.pm'))).toEqual([])
    // Plain PSGI has no plugin to auto-seed the SSR stash (the Mojo
    // adapter's plugin does), so app.psgi must read each component's
    // `ssrDefaults` from the build manifest and bind them as render vars —
    // otherwise `<: $count :>` / `my $count = ($initial // 0)` reference
    // unbound variables.
    expect(xslate.files['app.psgi']).toContain('dist/templates/manifest.json')
    expect(xslate.files['app.psgi']).toContain('ssrDefaults')
    expect(xslate.files['app.psgi']).toMatch(/sub ssr_defaults/)
    // Config targets the xslate Vite composition.
    expect(xslate.files['vite.config.ts']).toContain("from '@barefootjs/xslate/vite'")
    // Starter Counter is self-contained (native buttons, no registry fetch).
    expect(xslate.bundledRegistryComponents).toEqual([])
    expect(xslate.files['components/Counter.tsx']).toContain('<button')
  })

  test('csr scaffolds a static HTML page + node:http server (no Bun runtime)', () => {
    const csr = ADAPTERS.csr
    // Plain node:http so an npm / pnpm / yarn user isn't forced to
    // install Bun. Runs via `tsx` like the hono-node starter.
    expect(csr.files['server.ts']).toMatch(/from 'node:http'/)
    expect(csr.files['server.ts']).toMatch(/createServer\(/)
    expect(csr.files['server.ts']).not.toMatch(/\bBun\./)
    expect(csr.scripts.start).toBe('tsx server.ts')
    expect(csr.devDependencies.tsx).toBeTruthy()
    expect(csr.devDependencies['@types/bun']).toBeUndefined()
    expect(csr.files['pages/index.html']).toMatch(/<div id="app">/)
    expect(csr.files['pages/index.html']).toMatch(/@barefootjs\/client\/runtime/)
    expect(csr.files['vite.config.ts']).toMatch(/@barefootjs\/client\/csr-adapter/)
  })

  // Recurring regression guard (this has bitten us more than once): a
  // scaffold must run under whatever package manager / runtime the user
  // already has. The Bun *global* API (`Bun.serve`, `Bun.file`, ...) and
  // Bun-only modules (`import ... from 'bun'` / `'bun:sqlite'`) only work
  // under the Bun runtime, and a bare `bun` / `bunx` token in a script
  // hard-wires the Bun binary. None of our adapters target Bun
  // specifically — they target Go, Perl, Cloudflare Workers, or
  // Node-via-tsx — so no scaffolded file or script should force Bun onto
  // a user who picked npm / pnpm / yarn. PM-aware scripts are rendered
  // here with a NON-bun PM precisely so a `bunx` that's only correct
  // when pm=bun would still trip this guard.
  describe('no adapter forces the Bun runtime on users', () => {
    const NON_BUN_PM = 'npm' as const

    // Only JS/TS scaffold files can actually execute the Bun global API —
    // the Go/Perl runtimes can't, and their doc comments legitimately
    // mention `Bun.serve` (idle-timeout trivia). Scope the content check
    // to the files where a Bun-ism would really run.
    const isJsLike = (file: string) => /\.(m|c)?[jt]sx?$/.test(file)

    test.each(Object.keys(ADAPTERS))(
      '%s JS/TS scaffold files use no Bun-only global API or module',
      (id) => {
        for (const [file, contents] of Object.entries(ADAPTERS[id].files)) {
          if (!isJsLike(file)) continue
          expect(
            contents,
            `${id}/${file} calls the Bun-only global API`,
          ).not.toMatch(/\bBun\.(serve|file|write|spawn|spawnSync|env|build|\$|connect|listen)\b/)
          expect(
            contents,
            `${id}/${file} imports a Bun-only module`,
          ).not.toMatch(/from\s+['"]bun(:[a-z]+)?['"]/)
        }
      },
    )

    test.each(Object.keys(ADAPTERS))(
      '%s scripts do not invoke the bun runtime for a non-bun PM',
      (id) => {
        for (const [name, value] of Object.entries(ADAPTERS[id].scripts)) {
          const rendered = typeof value === 'function' ? value(NON_BUN_PM) : value
          expect(
            rendered,
            `${id} script "${name}" forces the bun runtime: ${rendered}`,
          ).not.toMatch(/\bbunx?\b/)
        }
      },
    )

    // Scaffold files and prereq warnings have no package-manager context
    // to render against (unlike scripts), so a literal `bun run` /
    // `bun install` / `bunx` token there is always wrong for an
    // npm/pnpm/yarn user — it tells them to drive their project with a
    // runtime they didn't pick. Generated Go source ("did you run
    // `bf build`?") and prereq warnings ("...before starting the dev
    // server") must stay PM-neutral. The Bun *global API* is covered
    // separately above; this catches the command-string form.
    const BUN_COMMAND = /\bbunx\b|\bbun\s+(run|install|add|create|x|--watch)\b|\bbun\s+server\b/

    test.each(Object.keys(ADAPTERS))(
      '%s scaffold files hardcode no bun command',
      (id) => {
        for (const [file, contents] of Object.entries(ADAPTERS[id].files)) {
          expect(
            contents,
            `${id}/${file} hardcodes a bun command (should be PM-neutral / use \`bf\`)`,
          ).not.toMatch(BUN_COMMAND)
        }
      },
    )

    test.each(Object.keys(ADAPTERS))(
      '%s prereq warnings hardcode no bun command',
      (id) => {
        for (const warning of ADAPTERS[id].prereqWarnings()) {
          expect(
            warning,
            `${id} prereq warning hardcodes a bun command: ${warning}`,
          ).not.toMatch(BUN_COMMAND)
        }
      },
    )
  })

  // Every adapter must ship a `.gitignore` so the user's first
  // `git init && git add .` doesn't stage every generated file
  // (compiled SSR templates, regenerated uno.css, build cache,
  // dev-server scratch). `docs/core/quick-start.md` promises this
  // for the Hono target; the contract extends to every adapter
  // since each one carries its own outDir + dev-state directories.
  // See onboarding round 5 / PR #1450.
  test.each(['hono', 'hono-node', 'csr', 'mojo', 'xslate', 'echo'])(
    '%s adapter ships a .gitignore that covers the shared base',
    (id) => {
      const gitignore = ADAPTERS[id].files['.gitignore']
      expect(gitignore).toBeDefined()
      // Shared base (every adapter, via buildGitignore).
      expect(gitignore).toContain('node_modules/')
      expect(gitignore).toContain('public/uno.css')
      expect(gitignore).toContain('.DS_Store')
    },
  )

  test('hono adapter .gitignore covers public-as-outDir specifics, not whole-public', () => {
    // Hono's vite `build.outDir` IS a subdirectory of `public/`
    // (`public/components`), so we have to thread the needle: ignore
    // `public/components/` (vite-bundled client JS) and `dist/`
    // (compiled SSR templates) but commit `public/styles.css` /
    // `public/tokens.css`. Other adapters use a single top-level `dist/`
    // for everything; only Hono needs the per-subdirectory split since
    // its build output lives inside the committed `public/` tree.
    const gitignore = ADAPTERS.hono.files['.gitignore']!
    expect(gitignore).toContain('.wrangler/')
    expect(gitignore).toContain('public/components/')
    expect(gitignore).toContain('dist/')
    // Negative guard: hand-written starter assets must NOT be ignored.
    expect(gitignore).not.toMatch(/^public\/styles\.css/m)
    expect(gitignore).not.toMatch(/^public\/tokens\.css/m)
    // Negative guard: don't ignore `public/` wholesale — that would
    // hide the committed CSS too.
    expect(gitignore).not.toMatch(/^public\/?\s*$/m)
  })

  test.each(['hono-node', 'csr', 'mojo', 'xslate', 'echo'])(
    '%s adapter .gitignore ignores `dist/` as the build output root',
    (id) => {
      expect(ADAPTERS[id].files['.gitignore']!).toMatch(/^dist\/?\s*$/m)
    },
  )

  test('echo adapter .gitignore covers the `go build` artifacts', () => {
    // `go build` drops a binary named after the project dir in the
    // working directory by default. The pattern `/main` covers the
    // common case the scaffold ships (main.go entrypoint), and
    // `*.exe` / `*.test` / `*.out` cover the platform / test
    // variants without enumerating every project-rename case.
    const gitignore = ADAPTERS.echo.files['.gitignore']!
    expect(gitignore).toContain('/main')
    expect(gitignore).toContain('*.exe')
    expect(gitignore).toContain('*.test')
  })

  test('mojo adapter .gitignore covers Perl-side scratch (`local/`, `log/`)', () => {
    const gitignore = ADAPTERS.mojo.files['.gitignore']!
    expect(gitignore).toContain('local/')
    expect(gitignore).toContain('log/')
  })

  test('hono scaffold tsconfig + devDeps stay PM-agnostic; init.ts resolves per detected PM', () => {
    // The adapter map carries a `{{__PM_TYPES_ENTRY__}}` placeholder
    // in `tsconfig.json`'s `types` array and ships zero PM-specific
    // devDependencies. init.ts resolves both at scaffold time
    // against the user's detected PM — today only bun contributes
    // (`bun-types` + `@types/bun`); npm / pnpm / yarn collapse the
    // placeholder to an empty string and ship the adapter's base
    // devDeps unchanged. The contract pinned here is "the adapter
    // surface is PM-agnostic", so a future PM / test runner that
    // needs its own types can plug into the same slot in init.ts
    // without reshaping the adapter map. See onboarding round 5 /
    // PR #1450.
    const hono = ADAPTERS.hono
    // Adapter ships the PM-extension placeholder, not a baked-in
    // bun-types literal — and the slot prefix carries its own
    // separator so the empty case stays a valid JSON array. Match
    // against the rendered `types` array specifically so the
    // assertion isn't fooled by the comment block that mentions
    // the literal name for documentation purposes.
    expect(hono.files['tsconfig.json']).toContain('{{__PM_TYPES_ENTRY__}}')
    expect(hono.files['tsconfig.json']).toMatch(
      /"types":\s*\[\s*"@cloudflare\/workers-types",\s*"node"\{\{__PM_TYPES_ENTRY__\}\}\s*\]/,
    )
    // Static devDeps don't presume any PM. init.ts merges the
    // PM-specific entries (today: `@types/bun` when bun) onto this.
    expect(hono.devDependencies['@types/bun']).toBeUndefined()
  })

  test('hono adapter pins wrangler as a devDependency and invokes it bare (#2123)', () => {
    // Before #2123, `dev`/`deploy` wrapped wrangler in
    // `commandsFor(pm).exec(...)` (`npx wrangler` / `bunx wrangler` /
    // `pnpm dlx wrangler`) and wrangler was absent from
    // devDependencies — so the very first `<pm> run dev` paused to
    // download an unpinned wrangler. Now it's a real devDependency
    // and the scripts call it directly; package.json scripts resolve
    // `node_modules/.bin` automatically, so no dlx wrapper is needed.
    const hono = ADAPTERS.hono
    expect(hono.devDependencies.wrangler).toBeTruthy()
    expect(hono.devDependencies.wrangler).not.toBe('latest')

    // Scripts are now plain strings (no PM-specific dlx rendering
    // needed), and call `wrangler` bare.
    expect(typeof hono.scripts.dev).toBe('string')
    expect(typeof hono.scripts.deploy).toBe('string')
    expect(hono.scripts.dev).toContain('wrangler dev --live-reload')
    expect(hono.scripts.deploy).toContain('wrangler deploy')
    for (const script of [hono.scripts.dev, hono.scripts.deploy]) {
      expect(script as string).not.toContain('npx wrangler')
      expect(script as string).not.toContain('bunx wrangler')
      expect(script as string).not.toContain('dlx wrangler')
    }
  })

  test('every adapter keeps the \'latest\' sentinel on @barefootjs/* deps in the static template', () => {
    // The adapter map is the *unsubstituted* template — `bf init`
    // (`pinBarefootDeps` in `../commands/init.ts`) is what swaps
    // `'latest'` for `^<CLI_VERSION>` at scaffold time (#2123). This
    // pins the other half of that contract: every adapter still
    // carries the sentinel here, so a future edit that accidentally
    // hardcodes a version in one adapter's template silently
    // reintroduces the version-skew bug the central substitution
    // fixes.
    for (const adapter of Object.values(ADAPTERS)) {
      const allDeps = { ...adapter.dependencies, ...adapter.devDependencies }
      const barefootDeps = Object.entries(allDeps).filter(([name]) => name.startsWith('@barefootjs/'))
      expect(barefootDeps.length).toBeGreaterThan(0)
      for (const [, value] of barefootDeps) {
        expect(value).toBe('latest')
      }
    }
  })

  // Issue #2124 item 1: no scaffold shipped a favicon, so the first
  // `npm run dev` showed a red 404 in the console for `/favicon.ico`.
  describe('favicon (issue #2124)', () => {
    test.each(Object.keys(ADAPTERS))('%s ships public/favicon.svg', (id) => {
      const svg = ADAPTERS[id].files['public/favicon.svg']
      expect(svg, `${id} missing public/favicon.svg`).toBeTruthy()
      expect(svg).toContain('<svg')
    })

    // [adapter id, head-bearing file, the href the adapter serves
    // public/favicon.svg at — mirrors the CSS link contract cases
    // above, since favicon.svg rides the same static dir as
    // tokens.css/styles.css/uno.css for every adapter.]
    const FAVICON_HEAD_CASES: Array<[string, string, string]> = [
      ['hono', 'renderer.tsx', '/favicon.svg'],
      ['hono-node', 'renderer.tsx', '/static/favicon.svg'],
      ['echo', 'renderer.go', '/static/favicon.svg'],
      ['gin', 'renderer.go', '/static/favicon.svg'],
      ['chi', 'renderer.go', '/static/favicon.svg'],
      ['nethttp', 'renderer.go', '/static/favicon.svg'],
      ['mojo', 'app.pl', '/static/favicon.svg'],
      ['xslate', 'app.psgi', '/static/favicon.svg'],
      ['csr', 'pages/index.html', '/static/favicon.svg'],
    ]

    test.each(FAVICON_HEAD_CASES)('%s/%s links the favicon at the right static prefix', (id, file, href) => {
      const contents = ADAPTERS[id].files[file]
      expect(contents, `${id} missing ${file}`).toBeTruthy()
      expect(contents).toContain(`<link rel="icon" type="image/svg+xml" href="${href}" />`)
    })

    test.each(FAVICON_HEAD_CASES)(
      '%s/%s links the favicon OUTSIDE the CSS_LINKS_BEGIN/END marker region',
      (id, file, href) => {
        // processCssHead (lib/css.ts) strips the whole marker region
        // under `--css none` — the favicon link has to sit outside it
        // so the bare (no-UnoCSS) scaffold still resolves the icon.
        const contents = ADAPTERS[id].files[file]
        const linkIdx = contents.indexOf(`href="${href}"`)
        const beginIdx = contents.indexOf(CSS_LINKS_BEGIN)
        expect(linkIdx, `${id}/${file} missing favicon link`).toBeGreaterThan(-1)
        expect(beginIdx, `${id}/${file} missing CSS_LINKS_BEGIN`).toBeGreaterThan(-1)
        expect(linkIdx).toBeLessThan(beginIdx)
      },
    )
  })

  // Issue #2124 item 3a: the scaffold's production build must match the
  // site's "~14 kB min+gzip" runtime-size claim (site/core/build.ts),
  // which is measured on a minified build. `vite build` minifies by
  // default, so there's no separate flag to pass or pin — this pins
  // instead that every build/deploy script actually invokes `vite build`
  // (so it participates in that default minification at all), and that
  // no script hand-rolls a `--minify`-style flag `vite build` doesn't
  // recognize.
  describe('build/deploy scripts invoke `vite build` (issue #2124)', () => {
    test.each(Object.keys(ADAPTERS))('%s build script includes vite build', (id) => {
      const build = ADAPTERS[id].scripts.build
      const rendered = typeof build === 'function' ? build('npm') : build
      expect(rendered).toMatch(/\bvite build\b/)
    })

    test('hono deploy script includes vite build', () => {
      const deploy = ADAPTERS.hono.scripts.deploy!
      const rendered = typeof deploy === 'function' ? deploy('npm') : deploy
      expect(rendered).toMatch(/\bvite build\b/)
    })

    test.each(Object.keys(ADAPTERS))('%s scripts pass no --minify flag (vite build has none)', (id) => {
      for (const [name, value] of Object.entries(ADAPTERS[id].scripts)) {
        const rendered = typeof value === 'function' ? value('npm') : value
        expect(rendered, `${id} script "${name}" should not pass --minify`).not.toContain('--minify')
      }
    })
  })
})

describe('CSS library registry', () => {
  test('default CSS library is registered', () => {
    expect(CSS_LIBRARIES[DEFAULT_CSS_LIBRARY]).toBeDefined()
  })

  test('default CSS library is unocss', () => {
    expect(DEFAULT_CSS_LIBRARY).toBe('unocss')
  })

  test('every CSS library entry has a label', () => {
    for (const [id, lib] of Object.entries(CSS_LIBRARIES)) {
      expect(lib.label, `CSS library ${id} missing label`).toBeTruthy()
    }
  })
})
