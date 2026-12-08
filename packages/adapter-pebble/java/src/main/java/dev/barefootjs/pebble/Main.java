package dev.barefootjs.pebble;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.ToNumberPolicy;
import dev.barefootjs.pebble.ext.JsLogicalExtension;
import dev.barefootjs.pebble.ext.SetBlockExtension;
import io.pebbletemplates.pebble.PebbleEngine;
import io.pebbletemplates.pebble.loader.FileLoader;
import io.pebbletemplates.pebble.template.PebbleTemplate;

import java.io.StringWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * CLI entry point `packages/adapter-pebble/src/test-render.ts` shells out
 * to via `java -jar` (Phase 3a — the hand-written `.peb` smoke-test
 * plumbing; Phase 4 wires the full conformance harness against this same
 * entry point).
 *
 * <p>Usage: {@code java -jar barefootjs-pebble-runtime.jar
 * <templatesDir> <entryTemplateBaseName> <varsJsonFile> [scopeId]}
 *
 * <ul>
 *   <li>{@code templatesDir} — directory containing one or more
 *       {@code .peb} files (a {@link FileLoader} base directory).
 *   <li>{@code entryTemplateBaseName} — the template to render, WITHOUT
 *       its {@code .peb} extension (e.g. {@code "greeting"} for
 *       {@code greeting.peb}).
 *   <li>{@code varsJsonFile} — a JSON object file: the render context
 *       (props/signals/memos). Numbers decode as {@code Double}
 *       (see {@link JsNumber}); every other JSON shape decodes to this
 *       runtime's ordinary value domain (see {@link JsValue}).
 *   <li>{@code scopeId} — optional; the value {@code bf.scope_attr()}
 *       returns for this render (default {@code "test"}). The conformance
 *       harness only: {@code --mint-root} instead lets the runtime mint the
 *       root's id, as it does for a host's page root. A host has no such
 *       input.
 * </ul>
 *
 * <p>Island mode, {@code java -jar barefootjs-pebble-runtime.jar --island
 * <templatesDir> <componentName> <callsJsonFile>}: loads the build
 * {@code manifest.json} in {@code templatesDir} the way a host app does,
 * renders {@code bf.island(componentName, props)} from a host template
 * ({@code __island_host.peb}, written there) once
 * per entry of the {@code callsJsonFile} array, and prints the results as a
 * JSON array of HTML strings.
 *
 * <p>Prints the rendered HTML to stdout; on error, prints the exception to
 * stderr and exits non-zero. {@code strictVariables} is left at Pebble's
 * default ({@code false}) — matching the TS adapter's documented
 * assumption (see `pebble-adapter.ts`'s file header, "Pebble
 * variable/null handling").
 */
public final class Main {

  private static final Gson GSON = new GsonBuilder()
      .setObjectToNumberStrategy(ToNumberPolicy.DOUBLE)
      .create();

  /** The `scopeId` argument that leaves the root's scope id to the runtime. */
  static final String MINT_ROOT = "--mint-root";

  public static void main(String[] args) {
    if (args.length == 4 && args[0].equals("--island")) {
      try {
        String result = GSON.toJson(renderIslands(args[1], args[2], args[3]));
        System.out.write(result.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        System.out.flush();
      } catch (Exception e) {
        e.printStackTrace(System.err);
        System.exit(1);
      }
      return;
    }
    if (args.length < 3) {
      System.err.println(
          "usage: java -jar barefootjs-pebble-runtime.jar <templatesDir> <entryTemplateBaseName> <varsJsonFile> [scopeId]");
      System.exit(2);
      return;
    }
    String templatesDir = args[0];
    String entryName = args[1];
    String varsJsonFile = args[2];
    String scopeId = args.length >= 4 ? (args[3].equals(MINT_ROOT) ? null : args[3]) : "test";

    try {
      String result = render(templatesDir, entryName, varsJsonFile, scopeId);
      // Write raw UTF-8 bytes directly, NOT `System.out.print(result)`:
      // `System.out`'s charset is the JVM's platform-default (`file.
      // encoding`/`stdout.encoding`), which is NOT guaranteed to be UTF-8
      // in every environment this CLI runs in (a container with `LANG`
      // unset falls back to US-ASCII/ANSI_X3.4, silently mangling every
      // non-ASCII codepoint — emoji, CJK, accented Latin, em dashes — into
      // `?` before the bytes ever leave the JVM, independent of how the
      // CALLER decodes stdout). The render pipeline's own contract is
      // UTF-8 throughout (`vars.json` is read as UTF-8 by
      // `Files.readString`, and the TS test harness decodes this process's
      // stdout as UTF-8), so encode explicitly here rather than trust the
      // ambient platform default.
      System.out.write(result.getBytes(java.nio.charset.StandardCharsets.UTF_8));
      System.out.flush();
    } catch (Exception e) {
      e.printStackTrace(System.err);
      System.exit(1);
    }
  }

  /** The host template island mode renders (the app's own markup), written to the templates dir. */
  private static final String ISLAND_HOST = "__island_host";

  static java.util.List<String> renderIslands(String templatesDir, String componentName, String callsJsonFile)
      throws Exception {
    PebbleEngine engine = new PebbleEngine.Builder()
        .loader(pebLoader(templatesDir))
        .strictVariables(false)
        .extension(new SetBlockExtension())
        .extension(new JsLogicalExtension())
        .build();
    Map<String, ChildMeta> manifest = ManifestLoader.loadFromBuildManifest(Path.of(templatesDir, "manifest.json"));
    Files.writeString(Path.of(templatesDir, ISLAND_HOST + ".peb"), "{{ bf.island(island_name, island_props) }}");
    Bf bf = new Bf(engine, manifest);
    PebbleTemplate host = engine.getTemplate(ISLAND_HOST);
    Object calls = JsonDecode.materialize(GSON.fromJson(Files.readString(Path.of(callsJsonFile)), JsonElement.class));
    java.util.List<String> out = new java.util.ArrayList<>();
    for (Object props : (java.util.List<?>) calls) {
      Map<String, Object> context = new LinkedHashMap<>();
      context.put("bf", bf);
      context.put("island_name", componentName);
      context.put("island_props", props);
      StringWriter writer = new StringWriter();
      host.evaluate(writer, context);
      out.add(writer.toString());
    }
    return out;
  }

  private static FileLoader pebLoader(String templatesDir) {
    FileLoader loader = new FileLoader(templatesDir);
    loader.setSuffix(".peb");
    return loader;
  }

  static String render(String templatesDir, String entryName, String varsJsonFile, String scopeId)
      throws Exception {
    FileLoader loader = new FileLoader(templatesDir);
    loader.setSuffix(".peb");
    PebbleEngine engine = new PebbleEngine.Builder()
        .loader(loader)
        .strictVariables(false)
        // Phase 3b (#2101): replaces stock Pebble's `set` tag handler with
        // one that also understands `{% set NAME %}...{% endset %}`
        // block-capture (see SetBlockExtension's own doc comment for why
        // this REPLACES rather than adds to the stock tag).
        .extension(new SetBlockExtension())
        // #3824: JS's value-position `||` / `&&`, which yield an operand
        // (see JsLogicalExtension's own doc comment).
        .extension(new JsLogicalExtension())
        .build();

    PebbleTemplate template = engine.getTemplate(entryName);

    String varsJson = Files.readString(Path.of(varsJsonFile));
    JsonElement varsEl = GSON.fromJson(varsJson, JsonElement.class);
    Object materialized = varsEl == null ? null : JsonDecode.materialize(varsEl);
    @SuppressWarnings("unchecked")
    Map<String, Object> vars = materialized instanceof Map
        ? (Map<String, Object>) materialized
        : new LinkedHashMap<>();

    Map<String, ChildMeta> manifest = ManifestLoader.load(Path.of(templatesDir, "_bf_manifest.json"));

    Map<String, Object> context = new LinkedHashMap<>(vars);
    seedRoot(context, manifest.get(entryName));
    // (#1922) Request-scoped `searchParams()` reader: the conformance test
    // harness (`renderPebbleComponent`) seeds this special key ONLY when
    // the component imports `searchParams` (mirrors the Rust/Jinja
    // harnesses' `payload.search_params` / `SearchParams('')` binding) —
    // replaced here with a real `SearchParams` object the compiled
    // template calls as `{{ searchParams.get('key') }}`.
    Object rawSearchParams = context.remove("__bf_search_params");
    if (rawSearchParams instanceof String) {
      context.put("searchParams", new SearchParams((String) rawSearchParams));
    }
    // The root's `bf-p` hydration payload: the conformance harness seeds
    // the caller's RAW props under this reserved key (never a template
    // var), mirroring `integrations/spring`'s `Render.renderRoot` handing
    // its route's `props` to the `(String, PebbleEngine, Map, Object)`
    // constructor. Empty / absent → `null`, same rule `renderRoot` applies.
    Object rootProps = context.remove("__bf_root_props");
    if (rootProps instanceof Map && ((Map<?, ?>) rootProps).isEmpty()) {
      rootProps = null;
    }
    Bf bf = new Bf(engine, manifest, rootProps);
    // A fixture's expected HTML names its root `test`, so the harness pins that
    // id by hand; with `MINT_ROOT` the root template names itself and the runtime
    // mints its id, as a host's page root does (spec/scope-ids.md "Positions").
    if (scopeId != null) {
      bf.pinScopeId(scopeId);
    }
    context.put("bf", bf);

    StringWriter writer = new StringWriter();
    template.evaluate(writer, context);
    // Mirrors where a real host's own layout places the SSR-portal outlet
    // (see `integrations/spring`'s `Layout.render`, `opts.portals`) — after
    // the component's own output (#3119). Collected but never emitted
    // otherwise, since this single-component CLI renders no layout at all.
    return writer.toString() + bf.portals();
  }

  /**
   * The root's seed (spec/js-undefined-value.md, "Shared: the seed and the
   * default"): the conformance harness hands the caller's props, as given,
   * under the reserved `__bf_seed_props` key (never a template var), and
   * every declared prop, signal and memo is seeded by the production
   * {@link DeriveStashFromDefaults} over them and the root's own
   * `ssrDefaults` — exactly what `integrations/spring`'s `Render` does
   * through {@link DeriveStashFromDefaults#rootVars}. An omitted prop is its
   * default when it has one, {@link Undefined} otherwise; an explicit `null`
   * stays `null`. The harness routes the rest bag itself, so a rest entry it
   * already set is kept.
   */
  @SuppressWarnings("unchecked")
  private static void seedRoot(Map<String, Object> context, ChildMeta meta) {
    Object seedProps = context.remove("__bf_seed_props");
    if (!(seedProps instanceof Map) || meta == null) {
      return;
    }
    String restKey = meta.restPropsName == null ? null : PebbleIdent.mangle(meta.restPropsName);
    Map<String, Object> seed = DeriveStashFromDefaults.derive(
        meta.ssrDefaults, PebbleIdent.mangleKeys((Map<String, ?>) seedProps));
    for (Map.Entry<String, Object> e : seed.entrySet()) {
      if (e.getKey().equals(restKey) && context.containsKey(restKey)) {
        continue;
      }
      context.put(e.getKey(), e.getValue());
    }
  }

}
