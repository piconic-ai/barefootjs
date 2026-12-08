package dev.barefootjs.pebble;

import io.pebbletemplates.pebble.PebbleEngine;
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
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The runtime's placement of scope ids (spec/scope-ids.md), through the real
 * Pebble engine and hand-written templates shaped like compiled ones. The
 * golden vectors are held by {@link ScopeIdVectorsTest}; the compiled shapes
 * against the Hono reference by the conformance suite
 * (`packages/adapter-pebble/src/__tests__`).
 */
class ScopeIdRuntimeTest {

  private static final String MARKER =
      "<b bf-s=\"{{ bf.scope_attr() }}\" {{ bf.hydration_attrs() | raw }}{{ bf.props_attr() | raw }}></b>";

  private static PebbleEngine engineFor(Path dir) {
    FileLoader loader = new FileLoader(dir.toString());
    loader.setSuffix(".peb");
    return new PebbleEngine.Builder().loader(loader).strictVariables(false).build();
  }

  private static String render(Path dir, String entry) throws Exception {
    PebbleEngine engine = engineFor(dir);
    Map<String, Object> context = new LinkedHashMap<>();
    context.put("bf", new Bf(engine, Map.of()));
    StringWriter writer = new StringWriter();
    engine.getTemplate(entry).evaluate(writer, context);
    return writer.toString();
  }

  private static void note(Path dir) throws Exception {
    Files.writeString(dir.resolve("note.peb"), "{{ bf.client_root('Note') }}" + MARKER);
  }

  @Test
  void rootsAreMintedAndTheSamePageRendersTheSameIds(@TempDir Path dir) throws Exception {
    note(dir);
    Files.writeString(dir.resolve("page.peb"), "{{ bf.render_child('note', {'_bf_slot': 's0'}) | raw }}{{ bf.render_child('note', {'_bf_slot': 's1'}) | raw }}");
    Files.writeString(dir.resolve("app.peb"), "{{ bf.client_root('App') }}{{ bf.render_child('page', {}) | raw }}" + MARKER);

    String first = render(dir, "app");
    assertEquals(first, render(dir, "app"));
    assertFalse(first.contains("UUID"), first);
  }

  @Test
  void twoRootsOfOneNameAreToldApartByTheirOccurrence(@TempDir Path dir) throws Exception {
    note(dir);
    // Without a manifest an island loads the template named verbatim (a
    // case-sensitive file system tells `Note` from `note`).
    Files.writeString(dir.resolve("Note.peb"), "{{ bf.client_root('Note') }}" + MARKER);
    Files.writeString(dir.resolve("page.peb"), "{{ bf.island('Note') }}{{ bf.island('Note') }}");
    String html = render(dir, "page");
    Matcher m = Pattern.compile("bf-s=\"(Note_[0-9a-z]{6})\"").matcher(html);
    assertTrue(m.find());
    String a = m.group(1);
    assertTrue(m.find());
    assertNotEquals(a, m.group(1));
  }

  @Test
  void rowKeysChangeTheScopeOfTheCallsInTheRow(@TempDir Path dir) throws Exception {
    note(dir);
    Files.writeString(
        dir.resolve("list.peb"),
        "{{ bf.client_root('List') }}{{ bf.row_push('a') }}{{ bf.render_child('note', {'_bf_slot': 's0', '_bf_own': true}) | raw }}{{ bf.row_pop() }}"
            + "{{ bf.row_push('b') }}{{ bf.render_child('note', {'_bf_slot': 's0', '_bf_own': true}) | raw }}{{ bf.row_pop() }}");
    String html = render(dir, "list");
    Matcher m = Pattern.compile("bf-s=\"([^\"]+)\"").matcher(html);
    assertTrue(m.find());
    String a = m.group(1);
    assertTrue(m.find());
    assertNotEquals(a, m.group(1));
  }

  @Test
  void aClientChildInARegionIsAnIndependentRoot(@TempDir Path dir) throws Exception {
    note(dir);
    Files.writeString(
        dir.resolve("shell.peb"),
        "{{ bf.client_root('Shell') }}<div bf-s=\"{{ bf.scope_attr() }}\">"
            + "{{ bf.render_child('note', {'label': 'x', '_bf_slot': 's0', '_bf_unit': bf.region_unit('main')}) | raw }}</div>");
    String html = render(dir, "shell");

    // No host link, a root marker, its own payload, and the call site named.
    assertFalse(html.contains("bf-h="), html);
    assertFalse(html.contains("bf-m="), html);
    assertTrue(html.contains("bf-r=\"\""), html);
    assertTrue(html.contains("bf-p='{&quot;label&quot;:&quot;x&quot;}'"), html);
    assertTrue(html.matches("(?s).*bf-call=\"Shell_[0-9a-z]{6}_s0\".*"), html);
    // The id carries the unit tag.
    assertTrue(html.matches("(?s).*bf-s=\"Note_[0-9a-z]{6}\\.main\".*"), html);
  }

  @Test
  void aFunctionThatCrossesAUnitIsRefused(@TempDir Path dir) throws Exception {
    note(dir);
    Files.writeString(
        dir.resolve("shell.peb"),
        "{{ bf.client_root('Shell') }}<div bf-s=\"{{ bf.scope_attr() }}\">"
            + "{{ bf.render_child('note', {'onPick': bf.callback_mark(), '_bf_slot': 's0', '_bf_unit': bf.region_unit('main')}) | raw }}</div>");
    Throwable cause = assertThrows(Exception.class, () -> render(dir, "shell"));
    while (cause.getCause() != null) {
      cause = cause.getCause();
    }
    assertTrue(cause.getMessage().contains("'onPick' (function)"), cause.getMessage());
    assertTrue(cause.getMessage().contains("the region \"main\""), cause.getMessage());
  }

  @Test
  void aMarkThatPickedNoFunctionIsAbsentAndNotRefused(@TempDir Path dir) throws Exception {
    note(dir);
    String call = "{{ bf.render_child('note', {'onPick': bf.callback_mark(%s), '_bf_slot': 's0', '_bf_unit': bf.region_unit('main')}) | raw }}";
    Files.writeString(
        dir.resolve("none.peb"),
        "{{ bf.client_root('Shell') }}<div bf-s=\"{{ bf.scope_attr() }}\">" + call.formatted("false") + "</div>");
    Files.writeString(
        dir.resolve("some.peb"),
        "{{ bf.client_root('Shell') }}<div bf-s=\"{{ bf.scope_attr() }}\">" + call.formatted("true") + "</div>");
    assertTrue(render(dir, "none").contains("bf-r=\"\""));
    assertThrows(Exception.class, () -> render(dir, "some"));
  }

  @Test
  void aMarkInTheSameUnitIsNotRefused(@TempDir Path dir) throws Exception {
    note(dir);
    Files.writeString(
        dir.resolve("shell.peb"),
        "{{ bf.client_root('Shell') }}<div bf-s=\"{{ bf.scope_attr() }}\">"
            + "{{ bf.render_child('note', {'onPick': bf.callback_mark(), '_bf_slot': 's0'}) | raw }}</div>");
    String html = render(dir, "shell");
    assertTrue(html.contains("bf-h="), html);
    assertFalse(html.contains("onPick"), html);
  }

  @Test
  void filteredRowIndicesCountTheKeptRows() {
    RowCounter rows = new Bf().row_counter();
    assertEquals(0, rows.next());
    assertEquals(1, rows.next());
  }

  @Test
  void hasKeyIsTrueForAKeySetToNullAndFalseForOneTheMapLacks() {
    Bf bf = new Bf();
    Map<String, Object> held = new LinkedHashMap<>();
    held.put("pick", null);
    assertTrue(bf.has_key(held, "pick"));
    assertFalse(bf.has_key(held, "other"));
    assertFalse(bf.has_key(null, "pick"));
    assertFalse(bf.has_key("text", "pick"));
  }
}
