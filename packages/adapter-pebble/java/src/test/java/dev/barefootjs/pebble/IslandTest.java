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
        "{% set _bf_reg0 = bf.register_script('/static/like.js') %}"
            + "<button bf-s=\"{{ bf.scope_attr() }}\"{{ bf.props_attr() | raw }}>{{ initial }}</button>\n");
    Files.writeString(
        dir.resolve("Counter.peb"),
        "{% set _bf_reg0 = bf.register_script('/static/counter.js') %}"
            + "<span bf-s=\"{{ bf.scope_attr() }}\">{{ count }}</span>\n");
  }

  private static String render(Path dir, String host, Map<String, Object> vars, Map<String, ChildMeta> manifest)
      throws Exception {
    Files.writeString(dir.resolve("host.peb"), host);
    PebbleEngine engine = engineFor(dir);
    PebbleTemplate template = engine.getTemplate("host");
    Map<String, Object> context = new LinkedHashMap<>(vars);
    context.put("bf", new Bf("page", engine, manifest));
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
    assertTrue(scopes.get(0).matches("LikeButton_[0-9a-f]{6}"), scopes.get(0));
    assertTrue(scopes.get(1).matches("LikeButton_[0-9a-f]{6}"), scopes.get(1));
    assertTrue(scopes.get(2).matches("Counter_[0-9a-f]{6}"), scopes.get(2));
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
    assertTrue(html.matches("<span bf-s=\"Counter_[0-9a-f]{6}\">7</span>"), html);
  }
}
