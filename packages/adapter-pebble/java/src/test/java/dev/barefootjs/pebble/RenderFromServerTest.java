package dev.barefootjs.pebble;

import io.pebbletemplates.pebble.PebbleEngine;
import io.pebbletemplates.pebble.extension.escaper.SafeString;
import io.pebbletemplates.pebble.loader.FileLoader;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.StringWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link Bf#render_from_server} + {@link Bf#client_root} (#4100): a
 * `"use client"` child that a server component's template renders is a
 * hydration root of its own. Java port of
 * `packages/adapter-perl/t/render_from_server.t`.
 *
 * <p>The `.peb` files below stand in for compiled templates: a client
 * component's template calls `client_root` first, a server component's
 * never does and passes `false` to `hydration_attrs` / `scope_comment`.
 */
class RenderFromServerTest {

  private static final String CLIENT_MARKER =
      "<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | raw }}{{ bf.props_attr() | raw }}></b>";

  /** A server component's template: an element root and a fragment root. */
  private static final String SERVER_CELL =
      "{{ bf.server_root('Cell') }}<td bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | raw }}></td>"
          + "{{ bf.scope_comment(false) | raw }}<i></i>{{ bf.scope_comment_end() | raw }}";

  private static PebbleEngine engineFor(Path dir) {
    FileLoader loader = new FileLoader(dir.toString());
    loader.setSuffix(".peb");
    return new PebbleEngine.Builder().loader(loader).strictVariables(false).build();
  }

  private static String render(Path dir, String entry, String scopeId, Map<String, Object> vars) throws Exception {
    PebbleEngine engine = engineFor(dir);
    Map<String, Object> context = new LinkedHashMap<>(vars);
    context.put("bf", new Bf(engine, Map.of()).pinScopeId(scopeId));
    StringWriter writer = new StringWriter();
    engine.getTemplate(entry).evaluate(writer, context);
    return writer.toString();
  }

  private static void client(Path dir, String file, String name, String inner) throws Exception {
    Files.writeString(dir.resolve(file + ".peb"), "{{ bf.client_root('" + name + "') }}" + CLIENT_MARKER + inner);
  }

  private static int count(String haystack, String needle) {
    int n = 0;
    for (int i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + 1)) {
      n++;
    }
    return n;
  }

  @Test
  void clientChildOfAServerComponentIsItsOwnRoot(@TempDir Path dir) throws Exception {
    client(dir, "avatar", "avatar", "");
    Files.writeString(
        dir.resolve("page.peb"),
        "{{ bf.render_from_server('avatar', {'name': 'Ada', '_bf_slot': 's0', 'key': 'k1'}) | raw }}");

    String html = render(dir, "page", "Page_test", Map.of());

    // Own scope, a root, no host/slot identity, its own props without the render-only keys.
    assertTrue(
        html.matches("<b bf-s=\"avatar_[0-9a-z]{6}\" bf-r=\"\" bf-p='\\{&quot;name&quot;:&quot;Ada&quot;\\}'></b>"),
        html);
  }

  @Test
  void capturedJsxIsNotSerialized(@TempDir Path dir) throws Exception {
    client(dir, "card", "card", "");
    Files.writeString(
        dir.resolve("page.peb"),
        "{{ bf.render_from_server('card', {'title': 'T', 'children': kids, 'header': head, '_bf_slot': 's0'}) | raw }}");

    String html = render(
        dir,
        "page",
        "Page_test",
        Map.of("kids", new SafeString("<i>secret-markup</i>"), "head", new SafeString("<h1>x</h1>")));

    assertTrue(html.contains("bf-p='{&quot;title&quot;:&quot;T&quot;}'"), html);
    assertFalse(Pattern.compile("secret-markup|children|header").matcher(html).find(), html);
  }

  @Test
  void clientChildOfAClientComponentStaysAChild(@TempDir Path dir) throws Exception {
    client(dir, "avatar", "avatar", "");
    Files.writeString(dir.resolve("panel.peb"), "{{ bf.render_child('avatar', {'name': 'Ada', '_bf_slot': 's0'}) | raw }}");

    String html = render(dir, "panel", "Panel_test", Map.of());

    assertEquals("<b bf-s=\"Panel_test_s0\" bf-h=\"Panel_test\" bf-m=\"s0\"></b>", html);
  }

  @Test
  void nestedClientChildDoesNotTakeTheOuterCall(@TempDir Path dir) throws Exception {
    client(dir, "avatar", "avatar", "");
    client(dir, "panel", "panel", "{{ bf.render_child('avatar', {'name': 'inner', '_bf_slot': 's0'}) | raw }}");
    Files.writeString(dir.resolve("page.peb"), "{{ bf.render_from_server('panel', {'title': 'T', '_bf_slot': 's0'}) | raw }}");

    String html = render(dir, "page", "Page_test", Map.of());

    Matcher m = Pattern.compile("bf-s=\"(panel_[0-9a-z]{6})\"").matcher(html);
    assertTrue(m.find(), html);
    String panelId = m.group(1);
    // Its child hangs off the panel scope, as a child, without props of its own.
    assertTrue(html.endsWith("bf-s=\"" + panelId + "_s0\" bf-h=\"" + panelId + "\" bf-m=\"s0\"></b>"), html);
    assertFalse(html.contains("inner"), html);
  }

  @Test
  void serverChildKeepsTheSlotScopeAndItsClientChildIsARoot(@TempDir Path dir) throws Exception {
    client(dir, "avatar", "avatar", "");
    Files.writeString(
        dir.resolve("row.peb"),
        "{{ bf.server_root('Row') }}<li bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | raw }}>"
            + "{{ bf.render_from_server('avatar', {'name': name, '_bf_slot': 's0'}) | raw }}</li>");
    Files.writeString(
        dir.resolve("page.peb"),
        "{{ bf.render_from_server('row', {'name': 'Ada', 'token': 'tok_SECRET', '_bf_slot': 's3'}) | raw }}");

    String html = render(dir, "page", "Page_test", Map.of());

    assertTrue(
        html.matches(
            "<li bf-s=\"Page_test_s3\" ><b bf-s=\"avatar_[0-9a-z]{6}\" bf-r=\"\" bf-p='\\{&quot;name&quot;:&quot;Ada&quot;\\}'></b></li>"),
        html);
    assertFalse(html.contains("tok_SECRET"), html);
  }

  @Test
  void serverChildOfAClientComponentKeepsItsHostLink(@TempDir Path dir) throws Exception {
    Files.writeString(dir.resolve("cell.peb"), SERVER_CELL);
    Files.writeString(dir.resolve("panel.peb"), "{{ bf.render_child('cell', {'token': 'tok_SECRET', '_bf_slot': 's0'}) | raw }}");

    String html = render(dir, "panel", "Panel_test", Map.of());

    // The walk skips it: its id starts with the host name; no bf-r, no props.
    assertEquals(
        "<td bf-s=\"Panel_test_s0\" bf-h=\"Panel_test\" bf-m=\"s0\"></td>"
            + "<!--bf-scope:Panel_test_s0|h=Panel_test|m=s0--><i></i><!--bf-/scope:Panel_test_s0-->",
        html);
  }

  @Test
  void serverGrandchildOfAClientComponentKeepsAHostLink(@TempDir Path dir) throws Exception {
    Files.writeString(dir.resolve("cell.peb"), SERVER_CELL);
    client(dir, "avatar", "avatar", "");
    Files.writeString(
        dir.resolve("section.peb"),
        "{{ bf.server_root('Section') }}<section bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | raw }}>"
            + "{{ bf.render_from_server('cell', {'_bf_slot': 's0'}) | raw }}"
            + "{{ bf.render_from_server('avatar', {'name': 'Ada', '_bf_slot': 's1'}) | raw }}</section>");
    Files.writeString(dir.resolve("panel.peb"), "{{ bf.render_child('section', {'_bf_slot': 's2'}) | raw }}");

    String html = render(dir, "panel", "Panel_test", Map.of());

    assertTrue(html.startsWith("<section bf-s=\"Panel_test_s2\" bf-h=\"Panel_test\" bf-m=\"s2\">"), html);
    // The grandchild names its host too, element and comment: its id still
    // starts with the client component's.
    assertTrue(
        html.contains(
            "<td bf-s=\"Panel_test_s2_s0\" bf-h=\"Panel_test_s2\" bf-m=\"s0\"></td>"
                + "<!--bf-scope:Panel_test_s2_s0|h=Panel_test_s2|m=s0-->"),
        html);
    // A client child down there is still its own root, and the only one.
    assertTrue(Pattern.compile("<b bf-s=\"avatar_[0-9a-z]{6}\" bf-r=\"\" bf-p=").matcher(html).find(), html);
    assertEquals(1, count(html, "bf-r"), html);
  }

  @Test
  void serverChildOfAServerComponentNamesNoHost(@TempDir Path dir) throws Exception {
    Files.writeString(dir.resolve("cell.peb"), SERVER_CELL);
    Files.writeString(dir.resolve("page.peb"), "{{ bf.render_from_server('cell', {'token': 'tok_SECRET', '_bf_slot': 's0'}) | raw }}");

    String html = render(dir, "page", "Page_test", Map.of());

    // Nothing in the browser owns that slot.
    assertEquals(
        "<td bf-s=\"Page_test_s0\" ></td><!--bf-scope:Page_test_s0--><i></i><!--bf-/scope:Page_test_s0-->", html);
  }

  @Test
  void serverOnlyTreeInAnIslandNamesNoHost(@TempDir Path dir) throws Exception {
    Files.writeString(dir.resolve("Row.peb"), "{{ bf.server_root('Row') }}<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | raw }}>row</b>");
    Files.writeString(
        dir.resolve("Page.peb"),
        "{{ bf.server_root('Page') }}<i bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs(false) | raw }}>"
            + "{{ bf.render_from_server('Row', {'_bf_slot': 's0'}) | raw }}</i>");
    // The island is rendered while a client component's template runs: the
    // enclosing `render_child` call is linked.
    Files.writeString(dir.resolve("host.peb"), "{{ bf.island('Page') }}");
    Files.writeString(dir.resolve("panel.peb"), "{{ bf.render_child('host', {'_bf_slot': 's0'}) | raw }}");

    String html = render(dir, "panel", "Panel_test", Map.of());

    assertTrue(html.matches("<i bf-s=\"(Page_[0-9a-z]{6})\" ><b bf-s=\"\\1_s0\" >row</b></i>"), html);
    assertFalse(Pattern.compile("bf-h=|bf-m=|bf-r=|bf-p=").matcher(html).find(), html);
  }

  @Test
  void rootClientComponentIsNamedByTheRuntime(@TempDir Path dir) throws Exception {
    Files.writeString(dir.resolve("counter.peb"), "{{ bf.client_root('Counter') }}" + CLIENT_MARKER);
    PebbleEngine engine = engineFor(dir);
    Map<String, Object> context = new LinkedHashMap<>();
    context.put("bf", new Bf(engine, Map.of(), Map.of("initial", "1")));
    StringWriter writer = new StringWriter();
    engine.getTemplate("counter").evaluate(writer, context);

    // A root nothing compiled placed: its name and an empty call path (`Counter_qn5phd` is the vector).
    assertEquals(
        "<b bf-s=\"Counter_qn5phd\" bf-r=\"\" bf-p='{&quot;initial&quot;:&quot;1&quot;}'></b>", writer.toString());
  }

  // The JSON sits inside an HTML comment, where nothing is decoded: a value
  // holding `-->` would end the comment, so `<` and `>` are written escaped.
  @Test
  void scopeCommentPropsJsonCannotEndTheComment() {
    Bf bf = new Bf(null, Map.of(), Map.of("label", "A|h=x|m=y-->da<b>")).pinScopeId("Badge_abc123");

    String lt = "\\" + "u003c";
    String gt = "\\" + "u003e";
    assertEquals(
        "<!--bf-scope:Badge_abc123|{\"label\":\"A|h=x|m=y--" + gt + "da" + lt + "b" + gt + "\"}-->", bf.scope_comment());
  }

  @Test
  void serverComponentCommentCarriesNoProps() {
    Bf bf = new Bf(null, Map.of(), Map.of("token", "tok_SECRET")).pinScopeId("Page_test");

    assertEquals("<!--bf-scope:Page_test-->", bf.scope_comment(false));
    assertEquals("", bf.hydration_attrs(false));
  }
}
