package dev.barefootjs.pebble;

import io.pebbletemplates.pebble.PebbleEngine;
import io.pebbletemplates.pebble.loader.FileLoader;
import io.pebbletemplates.pebble.template.PebbleTemplate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.StringWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link Bf#island}: compiled components rendered as islands inside a host
 * template BarefootJS did not compile (partial adoption).
 */
class IslandTest {

  private static PebbleEngine engineFor(Path dir) {
    FileLoader loader = new FileLoader(dir.toString());
    loader.setSuffix(".peb");
    return new PebbleEngine.Builder().loader(loader).strictVariables(false).build();
  }

  private static Map<String, ChildMeta> manifest() {
    return Map.of(
        "like_button",
        new ChildMeta(
            "LikeButton",
            Map.of("initial", Map.of("propName", "initial", "value", 0)),
            null,
            List.of("id", "initial")),
        "counter",
        new ChildMeta(
            "Counter",
            Map.of("count", Map.of("propName", "start", "value", 5)),
            null,
            List.of("start")));
  }

  private static void writeComponents(Path dir) throws Exception {
    Files.writeString(
        dir.resolve("LikeButton.peb"),
        "{{ bf.client_root('LikeButton') }}{% set _bf_reg0 = bf.register_script('/static/like.js') %}"
            + "<button bf-s=\"{{ bf.scope_attr() }}\"{{ bf.props_attr() | raw }}>{{ initial }}</button>\n");
    Files.writeString(
        dir.resolve("Counter.peb"),
        "{{ bf.client_root('Counter') }}{% set _bf_reg0 = bf.register_script('/static/counter.js') %}"
            + "<span bf-s=\"{{ bf.scope_attr() }}\">{{ count }}</span>\n");
  }

  private static String render(Path dir, String host, Map<String, Object> vars, Map<String, ChildMeta> manifest)
      throws Exception {
    Files.writeString(dir.resolve("host.peb"), host);
    PebbleEngine engine = engineFor(dir);
    PebbleTemplate template = engine.getTemplate("host");
    Map<String, Object> context = new LinkedHashMap<>(vars);
    context.put("bf", new Bf(engine, manifest).pinScopeId("page"));
    StringWriter writer = new StringWriter();
    template.evaluate(writer, context);
    return writer.toString();
  }

  @Test
  void rendersIslandsInsideHostTemplate(@TempDir Path dir) throws Exception {
    writeComponents(dir);
    String html = render(
        dir,
        "<main class=\"legacy\">{{ title }}"
            + "{{ bf.island('LikeButton', {'id': 1, 'initial': 12}) }}"
            + "{{ bf.island('LikeButton', {'id': 2}) }}"
            + "{{ bf.island('Counter') }}"
            + "</main>{{ bf.scripts() | raw }}",
        Map.of("title", "<Entries>"),
        manifest());

    // Host markup and escaping untouched.
    assertTrue(html.startsWith("<main class=\"legacy\">&lt;Entries&gt;<button"), html);

    Matcher m = Pattern.compile("bf-s=\"([^\"]+)\"").matcher(html);
    List<String> scopes = new java.util.ArrayList<>();
    while (m.find()) {
      scopes.add(m.group(1));
    }
    assertEquals(3, scopes.size(), html);
    assertTrue(scopes.get(0).matches("LikeButton_[0-9a-z]{6}"), scopes.get(0));
    assertTrue(scopes.get(1).matches("LikeButton_[0-9a-z]{6}"), scopes.get(1));
    assertTrue(scopes.get(2).matches("Counter_[0-9a-z]{6}"), scopes.get(2));
    assertNotEquals(scopes.get(0), scopes.get(1));

    // Props recorded for bf-p; ssrDefaults seed the omitted ones.
    // (A Pebble map literal does not keep insertion order.)
    assertTrue(
        html.contains("bf-p='{&quot;id&quot;:1,&quot;initial&quot;:12}'>12</button>")
            || html.contains("bf-p='{&quot;initial&quot;:12,&quot;id&quot;:1}'>12</button>"),
        html);
    assertTrue(html.contains("bf-p='{&quot;id&quot;:2}'>0</button>"), html);
    assertTrue(html.contains(">5</span>"), html);

    // One shared collector: each script emitted once.
    assertEquals(1, html.split("/static/like.js", -1).length - 1, html);
    assertEquals(1, html.split("/static/counter.js", -1).length - 1, html);
  }

  @Test
  void sourceFileSiblingsRenderAsChildrenWithTheirOwnDefaults(@TempDir Path dir) throws Exception {
    // A real build manifest: `Panel.tsx` lists `PanelItem` first.
    Files.writeString(dir.resolve("manifest.json"), """
        {"Panel": {"markedTemplate": "PanelItem.peb",
          "ssrDefaults": {"on": {"propName": "defaultOn", "value": false}},
          "components": {
            "PanelItem": {"markedTemplate": "PanelItem.peb", "ssrDefaults": {"on": {"propName": "defaultOn", "value": false}}},
            "Panel": {"markedTemplate": "Panel.peb", "ssrDefaults": {"title": {"propName": "title", "value": "T"}}}}}}
        """);
    Files.writeString(
        dir.resolve("Panel.peb"),
        "{{ bf.client_root('Panel') }}<div bf-s=\"{{ bf.scope_attr() }}\">{{ title }}{{ bf.render_child('panel_item', {'label': 'a'}) | raw }}</div>\n");
    // The child loads the file the build wrote, not a snake_case alias.
    Files.writeString(dir.resolve("PanelItem.peb"), "{{ bf.server_root('PanelItem') }}<i>{{ label }}:{{ on ? 'on' : 'off' }}</i>\n");
    Map<String, ChildMeta> manifest = ManifestLoader.loadFromBuildManifest(dir.resolve("manifest.json"));

    String html = render(dir, "{{ bf.island('Panel') }}", Map.of(), manifest);
    assertTrue(html.matches("<div bf-s=\"Panel_[0-9a-z]{6}\">T<i>a:off</i></div>"), html);
  }

  @Test
  void islandUnderASubdirectoryLoadsItsBuildPath(@TempDir Path dir) throws Exception {
    Files.createDirectories(dir.resolve("ui/badge"));
    Files.writeString(dir.resolve("manifest.json"), """
        {"ui/badge/index": {"markedTemplate": "ui/badge/Badge.peb",
          "components": {"Badge": {"markedTemplate": "ui/badge/Badge.peb",
            "ssrDefaults": {"text": {"propName": "text", "value": "new"}}}}}}
        """);
    Files.writeString(dir.resolve("ui/badge/Badge.peb"), "{{ bf.client_root('Badge') }}<span bf-s=\"{{ bf.scope_attr() }}\">{{ text }}</span>\n");
    Map<String, ChildMeta> manifest = ManifestLoader.loadFromBuildManifest(dir.resolve("manifest.json"));

    String html = render(dir, "{{ bf.island('Badge') }}", Map.of(), manifest);
    assertTrue(html.matches("<span bf-s=\"Badge_[0-9a-z]{6}\">new</span>"), html);
  }

  @Test
  void islandIdsAreDeterministicAndDistinctWithinARender(@TempDir Path dir) throws Exception {
    writeComponents(dir);
    String host = "{{ bf.island('Counter') }}{{ bf.island('Counter') }}{{ bf.island('LikeButton') }}";
    String first = render(dir, host, Map.of(), manifest());
    // Occurrence numbers follow render order: the two Counters differ, and a
    // second render of the same page gives the same ids (no random mint).
    Matcher m = Pattern.compile("bf-s=\"([^\"]+)\"").matcher(first);
    List<String> ids = new java.util.ArrayList<>();
    while (m.find()) {
      ids.add(m.group(1));
    }
    assertEquals(3, ids.size(), first);
    assertNotEquals(ids.get(0), ids.get(1));
    assertEquals(first, render(dir, host, Map.of(), manifest()));
  }

  @Test
  void unknownNameFailsLoudlyWithManifest(@TempDir Path dir) throws Exception {
    writeComponents(dir);
    Exception e = assertThrows(
        Exception.class, () -> render(dir, "{{ bf.island('Nope') }}", Map.of(), manifest()));
    Throwable cause = e;
    while (cause.getCause() != null) {
      cause = cause.getCause();
    }
    assertTrue(cause.getMessage().contains("no component named 'Nope'"), cause.getMessage());
  }

  @Test
  void rendersByNameWithoutManifest(@TempDir Path dir) throws Exception {
    writeComponents(dir);
    String html = render(dir, "{{ bf.island('Counter', {'count': 7}) }}", Map.of(), Map.of());
    assertTrue(html.matches("<span bf-s=\"Counter_[0-9a-z]{6}\">7</span>"), html);
  }
}
