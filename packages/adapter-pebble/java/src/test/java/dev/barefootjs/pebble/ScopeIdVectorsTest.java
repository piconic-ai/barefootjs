package dev.barefootjs.pebble;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.ToNumberPolicy;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Golden scope-id vectors (spec/scope-ids.md): every section of
 * {@code packages/adapter-tests/vectors/scope-ids.json}, generated from the JS
 * reference {@code packages/shared/src/scope-id.ts}, run against
 * {@link ScopeId}: the hash, the id for each position kind, unit and async
 * domain (through this runtime's own {@link ScopeId#rowPath}), and the
 * occurrence rule within and across domains. Cases are reported by their
 * {@code note}.
 *
 * <p>Like {@link HelperVectorsTest}, the file is read by its monorepo-relative
 * path and the test is skipped (visibly) outside a monorepo checkout.
 */
class ScopeIdVectorsTest {

  private static final Path VECTORS_PATH =
      Path.of("../../adapter-tests/vectors/scope-ids.json").normalize();

  private static final Gson GSON = new GsonBuilder()
      .setObjectToNumberStrategy(ToNumberPolicy.DOUBLE)
      .create();

  /** A vector's unit object as this runtime's {@link ScopeId.Unit}. */
  private static ScopeId.Unit unitOf(JsonObject raw) {
    return switch (raw.get("kind").getAsString()) {
      case "document" -> ScopeId.DOCUMENT;
      case "region" -> ScopeId.region(raw.get("id").getAsString());
      case "permanent" -> ScopeId.permanent(raw.get("key").getAsString());
      case "fragment" -> ScopeId.fragment(raw.get("namespace").getAsString());
      default -> throw new IllegalArgumentException("unknown unit kind in the vectors: " + raw);
    };
  }

  /** The values of a JSON array as the keys a template hands the runtime (strings and doubles). */
  private static List<Object> keysOf(JsonArray array) {
    List<Object> keys = new ArrayList<>();
    for (JsonElement el : array) {
      var prim = el.getAsJsonPrimitive();
      keys.add(prim.isString() ? prim.getAsString() : (Object) prim.getAsDouble());
    }
    return keys;
  }

  private static List<Integer> asyncOf(JsonObject raw) {
    if (!raw.has("async")) {
      return null;
    }
    List<Integer> ordinals = new ArrayList<>();
    for (JsonElement el : raw.getAsJsonArray("async")) {
      ordinals.add(el.getAsInt());
    }
    return ordinals;
  }

  /**
   * The position of a vector case, built through this runtime's {@code rowPath}:
   * the case's own {@code path} / {@code row} is then what it must reproduce.
   */
  private static ScopeId.Position positionOf(JsonObject raw) {
    ScopeId.Unit unit = unitOf(raw.getAsJsonObject("unit"));
    ScopeId.Position position;
    if (raw.get("kind").getAsString().equals("child")) {
      position = ScopeId.Position.child(
          unit, raw.get("parent").getAsString(), ScopeId.rowPath("", keysOf(raw.getAsJsonArray("rowKeys"))));
    } else {
      position = ScopeId.Position.root(unit, ScopeId.rowPath("", keysOf(raw.getAsJsonArray("pathOrdinals"))));
    }
    return position.withAsync(asyncOf(raw));
  }

  private static JsonObject load() throws IOException {
    return GSON.fromJson(Files.readString(VECTORS_PATH), JsonObject.class);
  }

  private static Stream<DynamicTest> absent() {
    return Stream.of(DynamicTest.dynamicTest(
        "skipped (golden vectors not available outside the monorepo checkout)", () -> {}));
  }

  @TestFactory
  Stream<DynamicTest> hash() throws IOException {
    if (!Files.exists(VECTORS_PATH)) {
      return absent();
    }
    List<DynamicTest> tests = new ArrayList<>();
    for (JsonElement el : load().getAsJsonArray("hash")) {
      JsonObject c = el.getAsJsonObject();
      tests.add(DynamicTest.dynamicTest("hash: " + c.get("note").getAsString(), () ->
          assertEquals(c.get("expect").getAsLong(), ScopeId.fnv1a32(c.get("text").getAsString()))));
    }
    return tests.stream();
  }

  @TestFactory
  Stream<DynamicTest> ids() throws IOException {
    if (!Files.exists(VECTORS_PATH)) {
      return absent();
    }
    List<DynamicTest> tests = new ArrayList<>();
    for (JsonElement el : load().getAsJsonArray("ids")) {
      JsonObject c = el.getAsJsonObject();
      tests.add(DynamicTest.dynamicTest("ids: " + c.get("note").getAsString(), () -> {
        JsonObject raw = c.getAsJsonObject("position");
        ScopeId.Position position = positionOf(raw);
        String encoded = raw.get("kind").getAsString().equals("child") ? raw.get("row").getAsString() : raw.get("path").getAsString();
        assertEquals(encoded, position.row(), "the encoded path");
        assertEquals(
            raw.get("tag").getAsString(),
            ScopeId.unitTag(position.unit()) + ScopeId.asyncTag(position.async()),
            "the tags");
        int k = c.get("k").getAsInt();
        String name = c.get("name").getAsString();
        assertEquals(c.get("input").getAsString(), ScopeId.input(name, position, k), "the hash input");
        assertEquals(c.get("expect").getAsString(), ScopeId.id(name, position, k));
      }));
    }
    return tests.stream();
  }

  @TestFactory
  Stream<DynamicTest> mintAndDomains() throws IOException {
    if (!Files.exists(VECTORS_PATH)) {
      return absent();
    }
    JsonObject doc = load();
    List<DynamicTest> tests = new ArrayList<>();
    for (String section : List.of("mint", "domains")) {
      for (JsonElement el : doc.getAsJsonArray(section)) {
        JsonObject c = el.getAsJsonObject();
        tests.add(DynamicTest.dynamicTest(section + ": " + c.get("note").getAsString(), () -> {
          // One used-set per async domain: a domain is its ordinals.
          Map<String, Set<String>> domains = new HashMap<>();
          List<String> minted = new ArrayList<>();
          for (JsonElement m : c.getAsJsonArray("mints")) {
            JsonObject mint = m.getAsJsonObject();
            ScopeId.Position position = positionOf(mint.getAsJsonObject("position"));
            String domain = position.async() == null ? "" : position.async().toString();
            Set<String> used = domains.computeIfAbsent(domain, d -> new LinkedHashSet<>());
            minted.add(ScopeId.mint(used, mint.get("name").getAsString(), position));
          }
          List<String> expect = new ArrayList<>();
          for (JsonElement e : c.getAsJsonArray("expect")) {
            expect.add(e.getAsString());
          }
          assertEquals(expect, minted);
        }));
      }
    }
    return tests.stream();
  }

  @Test
  void rowPathAppendingEqualsEncodingTheWholeList() {
    assertEquals(
        ScopeId.rowPath("", List.of("a", 3.0)),
        ScopeId.rowPath(ScopeId.rowPath("", List.of("a")), List.of(3.0)));
  }

  @Test
  void rowPathAnIntegerKeyAndItsStringAreOneKey() {
    assertEquals(ScopeId.rowPath("", List.of("10")), ScopeId.rowPath("", List.of(10)));
    assertEquals(ScopeId.rowPath("", List.of("10")), ScopeId.rowPath("", List.of(10.0)));
    assertEquals(ScopeId.rowPath("", List.of("10")), ScopeId.rowPath("", List.of(10L)));
  }

  @Test
  void rowPathLengthIsInUtf8Bytes() {
    // `é` is 1 UTF-16 unit and 2 bytes; the emoji is 2 units and 4 bytes.
    assertEquals("2:é", ScopeId.rowPath("", List.of("é")));
    assertEquals("4:😀", ScopeId.rowPath("", List.of("😀")));
  }

  @Test
  void rowPathNonFiniteNumberIsRefused() {
    for (double v : new double[] {Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NaN}) {
      var e = assertThrows(IllegalArgumentException.class, () -> ScopeId.rowPath("", List.of(v)));
      assertTrue(e.getMessage().contains("must be finite"), e.getMessage());
    }
  }

  @Test
  void fnv1a32HashesTheBytesOfAStringHoldingNulAndNonAsciiText() {
    // Values of the JS reference (`fnv1a32` in packages/shared/src/scope-id.ts):
    // the NUL is one byte, a non-ASCII character is its UTF-8 bytes.
    assertEquals(513665217L, ScopeId.fnv1a32("é"));
    assertEquals(284404690L, ScopeId.fnv1a32("a\0b"));
    assertEquals(2670128721L, ScopeId.fnv1a32("日本"));
  }

  @Test
  void fnv1a32IsUnsignedAboveTwoToTheThirtyFirst() {
    // 3826002220 does not fit a signed int: the value must not wrap negative.
    assertEquals(3826002220L, ScopeId.fnv1a32("a"));
    assertTrue(ScopeId.fnv1a32("a") > Integer.MAX_VALUE);
  }

  @Test
  void aRefusedPositionLeavesTheUsedSetAsItWas() {
    Set<String> used = new LinkedHashSet<>();
    var bad = ScopeId.Position.root(ScopeId.DOCUMENT, "").withAsync(List.of(-1));
    assertThrows(IllegalArgumentException.class, () -> ScopeId.mint(used, "Counter", bad));
    assertTrue(used.isEmpty());
  }
}
