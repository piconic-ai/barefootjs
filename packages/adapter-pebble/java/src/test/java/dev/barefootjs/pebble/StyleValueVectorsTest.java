package dev.barefootjs.pebble;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

/**
 * Golden style-value vectors: every case of {@code
 * packages/adapter-tests/vectors/style-values.json}, generated from the JS reference {@code
 * packages/shared/src/style-value.ts}, run through {@code style_object} and through a spread's
 * object-valued {@code style}. Passes vacuously outside a monorepo checkout.
 */
class StyleValueVectorsTest {

  private static final Path VECTORS_PATH =
      Path.of("../../adapter-tests/vectors/style-values.json").normalize();

  private static final Pattern CAPITAL = Pattern.compile("[A-Z]");

  private static Object valueOf(JsonElement raw) {
    if (raw.isJsonObject()) {
      return Double.parseDouble(raw.getAsJsonObject().get("$num").getAsString());
    }
    JsonPrimitive primitive = raw.getAsJsonPrimitive();
    return primitive.isString() ? primitive.getAsString() : (Object) primitive.getAsDouble();
  }

  @Test
  void cases() throws IOException {
    if (!Files.exists(VECTORS_PATH)) {
      return;
    }
    Bf bf = new Bf();
    JsonObject file = new Gson().fromJson(Files.readString(VECTORS_PATH), JsonObject.class);
    for (JsonElement el : file.getAsJsonArray("cases")) {
      JsonObject c = el.getAsJsonObject();
      String note = c.get("note").getAsString();
      String key = c.get("key").getAsString();
      String cssName = c.get("cssName").getAsString();
      String expect = c.get("expect").getAsString();
      Object value = valueOf(c.get("value"));
      assertEquals(cssName + ":" + expect, bf.style_object(List.of(cssName, value)).toString(), note);
      String spreadName =
          CAPITAL.matcher(key).replaceAll(m -> "-" + m.group().toLowerCase());
      assertEquals(
          "style=\"" + spreadName + ":" + expect + "\"",
          bf.spread_attrs(Map.of("style", Map.of(key, value))).toString(),
          note);
    }
  }

  private static String css(Object attr) {
    return String.valueOf(attr)
        .replaceAll("^style=\"|\"$", "")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#34;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&amp;", "&");
  }

  /** Which declarations of a spread {@code style} object are written at all. */
  @Test
  void declarations() throws IOException {
    if (!Files.exists(VECTORS_PATH)) {
      return;
    }
    Bf bf = new Bf();
    JsonObject file = new Gson().fromJson(Files.readString(VECTORS_PATH), JsonObject.class);
    for (JsonElement el : file.getAsJsonArray("declarations")) {
      JsonObject c = el.getAsJsonObject();
      String note = c.get("note").getAsString();
      String key = c.get("key").getAsString();
      String value = c.get("value").getAsString();
      String own = c.get("expect").isJsonNull() ? null : c.get("expect").getAsString();
      Map<String, Object> bag = new LinkedHashMap<>();
      bag.put(key, value);
      assertEquals(
          own == null ? "" : own, css(bf.spread_attrs(Map.of("style", bag))), note);
      bag.put("zIndex", 2);
      assertEquals(
          own == null ? "z-index:2" : own + ";z-index:2",
          css(bf.spread_attrs(Map.of("style", bag))),
          note);
      if (key.equals("content")) {
        assertEquals(own == null ? "" : own, css(bf.style_object(List.of(key, value))), note);
      }
    }
  }
}
