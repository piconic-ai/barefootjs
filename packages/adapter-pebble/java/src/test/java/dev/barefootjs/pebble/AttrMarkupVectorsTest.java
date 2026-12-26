package dev.barefootjs.pebble;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/**
 * Markup bound into an attribute ({@code bf.attr_value}): every case of
 * {@code packages/adapter-tests/vectors/attr-markup.json}, shared with the
 * other template runtimes. Skipped outside a monorepo checkout.
 */
class AttrMarkupVectorsTest {

  private static final Path VECTORS_PATH =
      Path.of("../../adapter-tests/vectors/attr-markup.json").normalize();

  @Test
  void markupIsEscapedForAnAttribute() throws IOException {
    assumeTrue(Files.exists(VECTORS_PATH), "attr-markup vectors not available outside the monorepo checkout");
    JsonObject doc = new Gson().fromJson(Files.readString(VECTORS_PATH), JsonObject.class);
    for (JsonElement el : doc.getAsJsonArray("cases")) {
      JsonObject c = el.getAsJsonObject();
      assertEquals(
          c.get("expect").getAsString(),
          Bf.escapeMarkupAttr(c.get("html").getAsString()),
          c.get("note").getAsString());
    }
  }
}
