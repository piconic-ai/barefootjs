package dev.barefootjs.pebble;

import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;

import static org.junit.jupiter.api.Assertions.assertEquals;

class SpreadAttrsTest {
  private final Bf bf = new Bf();

  @Test
  void dropsUnsafeAttributeNames() {
    LinkedHashMap<String, Object> bag = new LinkedHashMap<>();
    bag.put("id", "ok");
    bag.put("hidden", true);
    bag.put("a b", "x");
    bag.put("x=y", "x");
    bag.put("x>y", true);
    bag.put("onload\"", "x");
    bag.put("o'k", true);
    bag.put("a/b", "x");
    bag.put("a<b", "x");
    bag.put("a\tb", true);
    bag.put("a\u00A0b", "x");
    bag.put("a\u3000b", "x");
    bag.put("a\uFEFFb", true);
    bag.put("", "x");
    bag.put("x onmouseover=alert(1)", "x");
    assertEquals("id=\"ok\" hidden", bf.spread_attrs(bag).toString());
  }

  @Test
  void keepsNextLine() {
    LinkedHashMap<String, Object> bag = new LinkedHashMap<>();
    bag.put("a\u0085b", "x");
    assertEquals("a\u0085b=\"x\"", bf.spread_attrs(bag).toString());
  }

  @Test
  void checksConvertedAttributeNames() {
    LinkedHashMap<String, Object> bag = new LinkedHashMap<>();
    bag.put("dataX Y", "x");
    bag.put("dataX", "ok");
    assertEquals("dataX=\"ok\"", bf.spread_attrs(bag).toString());
  }

  @Test
  void skipsAnEntryWithoutAValueBeforeReadingItsName() {
    LinkedHashMap<String, Object> bag = new LinkedHashMap<>();
    bag.put(null, false);
    bag.put("id", "ok");
    assertEquals("id=\"ok\"", bf.spread_attrs(bag).toString());
  }
}
