package dev.barefootjs.pebble;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** An object-valued {@code style} in a spread keeps only the declarations Hono would write. */
class SpreadStyleTest {
  private final Bf bf = new Bf();

  private String spread(Object... pairs) {
    Map<String, Object> style = new LinkedHashMap<>();
    for (int i = 0; i < pairs.length; i += 2) {
      style.put((String) pairs[i], pairs[i + 1]);
    }
    return bf.spread_attrs(Map.of("style", style)).toString();
  }

  @Test
  void dropsAValueThatEndsTheDeclaration() {
    assertEquals(
        "style=\"width:3px\"", spread("color", "red;display:none", "width", 3));
  }

  @Test
  void dropsAnInvalidPropertyName() {
    assertEquals(
        "style=\"width:3px\"",
        spread("a:b;display", "none", "x y", "1", "", "1", "p\u00A0q", "1", "width", 3));
  }

  @Test
  void keepsAQuotedSeparatorAndEscapesItOnce() {
    assertEquals("style=\"content:&quot;a;b&amp;&quot;\"", spread("content", "\"a;b&\""));
  }

  @Test
  void omitsAnAttributeLeftWithoutDeclarations() {
    assertEquals("", spread("color", "red;display:none"));
  }
}
