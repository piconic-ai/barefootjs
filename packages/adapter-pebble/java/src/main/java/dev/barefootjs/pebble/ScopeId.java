package dev.barefootjs.pebble;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;

/**
 * Deterministic, position-only scope ids (spec/scope-ids.md).
 *
 * <p>Java port of {@code packages/shared/src/scope-id.ts}, held to
 * {@code packages/adapter-tests/vectors/scope-ids.json} by
 * {@code ScopeIdVectorsTest}. A server render names every component instance
 * with a {@code bf-s} id: {@code Name_} + 6 base36 characters + a unit tag
 * (+ an async tag).
 *
 * <ul>
 *   <li>The UNIT is what the router swaps or keeps as a whole: the document
 *       (the shell), the children of one {@code <Region>}, one permanent node,
 *       one fragment response. Its tag is spelled from the name the author
 *       wrote by an injective escape, so the ids of two units never share a
 *       text.
 *   <li>The 6 characters hash the instance's POSITION in its unit, never its
 *       props. A component a compiled parent renders ({@link Position#child})
 *       is placed by the parent's slot scope and its row path; a component
 *       nothing compiled placed ({@link Position#root}) is placed by its call
 *       path.
 *   <li>Within one async domain a per-render set of the id bases already used
 *       settles the rest (duplicate loop keys, a hash collision): the
 *       occurrence number {@code k} advances until the base is free. This
 *       runtime has no async domains, so a render holds one set.
 * </ul>
 *
 * <p>The hash is FNV-1a over the UTF-8 BYTES of the input ({@code
 * String.getBytes}, never {@code String.length()}, which counts UTF-16 units),
 * with the 32-bit multiply done in {@code long} and masked, so no value is ever
 * a negative {@code int}.
 */
public final class ScopeId {

  private ScopeId() {}

  /** Length of the base36 part after {@code Name_}. Existing selectors expect 6. */
  public static final int SUFFIX_LENGTH = 6;

  /** 36^6: the suffix space. Below 2^32, so a 32-bit hash covers it. */
  private static final long SUFFIX_SPACE = 2_176_782_336L;

  public enum Kind {
    DOCUMENT,
    REGION,
    PERMANENT,
    FRAGMENT
  }

  /**
   * A scope unit: {@code name} is the region id, the permanent key or the
   * fragment namespace (empty for the document).
   */
  public record Unit(Kind kind, String name) {}

  public static final Unit DOCUMENT = new Unit(Kind.DOCUMENT, "");

  public static Unit region(String id) {
    return new Unit(Kind.REGION, id);
  }

  public static Unit permanent(String key) {
    return new Unit(Kind.PERMANENT, key);
  }

  public static Unit fragment(String namespace) {
    return new Unit(Kind.FRAGMENT, namespace);
  }

  /**
   * Where an instance renders. A {@code child} is placed by a compiled
   * parent: {@code parent} is the parent's slot scope, {@code row} the encoded
   * row path ({@link #rowPath}). A {@code root} is placed by nothing
   * compiled: {@code row} holds the encoded call path. {@code async} is the
   * list of async-boundary ordinals around it (null outside any).
   */
  public record Position(boolean child, Unit unit, String parent, String row, List<Integer> async) {

    public static Position child(Unit unit, String parent, String row) {
      return new Position(true, unit, parent, row, null);
    }

    public static Position root(Unit unit, String path) {
      return new Position(false, unit, "", path, null);
    }

    public Position withAsync(List<Integer> ordinals) {
      return new Position(child, unit, parent, row, ordinals);
    }
  }

  /** FNV-1a, 32 bits, over the UTF-8 bytes of {@code text}. Returns the unsigned value. */
  public static long fnv1a32(String text) {
    long h = 0x811C9DC5L;
    for (byte b : text.getBytes(StandardCharsets.UTF_8)) {
      // h < 2^32 and the prime < 2^25, so the product fits a long.
      h = ((h ^ (b & 0xFFL)) * 0x01000193L) & 0xFFFFFFFFL;
    }
    return h;
  }

  /** {@code n} (a non-negative integer) in lowercase base36. */
  public static String toBase36(long n) {
    return Long.toString(n, 36);
  }

  /**
   * Spell an author-written name in the tag alphabet: {@code [A-Za-z0-9]} as
   * it is, every other UTF-8 byte as {@code -} and two lowercase hex digits.
   */
  public static String escapeUnitName(String text) {
    StringBuilder out = new StringBuilder();
    for (byte raw : text.getBytes(StandardCharsets.UTF_8)) {
      int b = raw & 0xFF;
      boolean alnum = (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122);
      if (alnum) {
        out.append((char) b);
      } else {
        out.append('-').append(Character.forDigit(b >> 4, 16)).append(Character.forDigit(b & 0xF, 16));
      }
    }
    return out.toString();
  }

  /** The tag a unit appends to every id minted in it. */
  public static String unitTag(Unit unit) {
    return switch (unit.kind()) {
      case DOCUMENT -> "";
      case REGION -> "." + escapeUnitName(unit.name());
      case PERMANENT -> "~" + escapeUnitName(unit.name());
      case FRAGMENT -> "^" + escapeUnitName(unit.name());
    };
  }

  /**
   * {@code :} and the boundary's ordinal in base36 for each async boundary
   * around an instance, outermost first. {@code ""} outside async boundaries.
   */
  public static String asyncTag(List<Integer> ordinals) {
    if (ordinals == null) {
      return "";
    }
    StringBuilder out = new StringBuilder();
    for (Integer n : ordinals) {
      if (n == null || n < 0) {
        throw new IllegalArgumentException(
            "[barefootjs] an async boundary ordinal must be a non-negative integer, got " + n);
      }
      out.append(':').append(toBase36(n));
    }
    return out.toString();
  }

  /**
   * The text a row key contributes. A string is used as it is, an integer in
   * decimal ({@code "10"} and {@code 10} are one key). Any other value is
   * stringified the way JS {@code String()} does ({@link JsValue#jsString}); ids
   * built from such keys are deterministic here but not guaranteed equal across
   * adapters. A non-finite number is refused.
   */
  public static String rowKeyText(Object key) {
    if (key instanceof String s) {
      return s;
    }
    if (key instanceof Number n && !Double.isFinite(n.doubleValue())) {
      throw new IllegalArgumentException("[barefootjs] a scope row key must be finite, got " + JsValue.jsString(key));
    }
    // An integer in decimal, any other number as JS `String()` spells it.
    return JsValue.jsString(key);
  }

  /**
   * Append row keys to an encoded row path. Each key is written as
   * {@code <utf8 bytes>:<text>}, so no key text, NUL included, can make two
   * different paths read the same, and appending to a received path equals
   * encoding the whole key list at once. The length is the UTF-8 BYTE length.
   */
  public static String rowPath(String prefix, List<?> keys) {
    StringBuilder out = new StringBuilder(prefix == null ? "" : prefix);
    for (Object key : keys) {
      String text = rowKeyText(key);
      out.append(text.getBytes(StandardCharsets.UTF_8).length).append(':').append(text);
    }
    return out.toString();
  }

  /** The hash input for one position and occurrence. Fields are joined by NUL. */
  public static String input(String name, Position position, int k) {
    String tag = unitTag(position.unit());
    if (position.child()) {
      return String.join("\0", "c", tag, position.parent(), position.row(), name, Integer.toString(k));
    }
    return String.join("\0", "r", tag, position.row(), name, Integer.toString(k));
  }

  private static String base(String name, Position position, int k) {
    long hash = fnv1a32(input(name, position, k)) % SUFFIX_SPACE;
    StringBuilder suffix = new StringBuilder(toBase36(hash));
    while (suffix.length() < SUFFIX_LENGTH) {
      suffix.insert(0, '0');
    }
    return name + "_" + suffix;
  }

  private static String tag(Position position) {
    return unitTag(position.unit()) + asyncTag(position.async());
  }

  /** The id for one position and occurrence: {@code Name_}, 6 base36 characters, the unit tag and the async tag. */
  public static String id(String name, Position position, int k) {
    return base(name, position, k) + tag(position);
  }

  /**
   * The id for {@code position} whose {@code Name_xxxxxx} base {@code used}
   * does not hold yet; the base is recorded in {@code used}. {@code k} starts at
   * 0 and advances only when the base is taken, so the first instance at a
   * position always gets {@code id(name, position, 0)}. Pass one set per render
   * of one response (and per async domain, where a runtime has them). The set
   * is the monitor: islands of one page may render on separate threads.
   */
  public static String mint(Set<String> used, String name, Position position) {
    // Validate the tag before recording anything, so a refused position leaves `used` as it was.
    String tag = tag(position);
    synchronized (used) {
      int k = 0;
      String base = base(name, position, k);
      while (used.contains(base)) {
        k++;
        base = base(name, position, k);
      }
      used.add(base);
      return base + tag;
    }
  }

  /** The unit as a phrase in a message. */
  public static String describeUnit(Unit unit) {
    return switch (unit.kind()) {
      case DOCUMENT -> "the document";
      case REGION -> "the region \"" + unit.name() + "\"";
      case PERMANENT -> "the permanent node \"" + unit.name() + "\"";
      case FRAGMENT -> "the fragment \"" + unit.name() + "\"";
    };
  }

  /**
   * The refusal for {@code props} ({@code name -> why}, in order) of
   * {@code <component>} rendered in {@code unit} (a phrase), outside the unit of
   * {@code host} (a component name; the phrase "the component that renders it"
   * when unknown). The words are {@code unsendableCrossingMessage} in
   * {@code packages/shared/src/unit-ownership.ts}.
   */
  public static String unsendableCrossingMessage(
      String component, String unit, String host, java.util.Map<String, String> props) {
    String hostText = (host != null && !host.isEmpty()) ? "'" + host + "'" : "the component that renders it";
    StringBuilder listed = new StringBuilder();
    for (java.util.Map.Entry<String, String> e : props.entrySet()) {
      if (listed.length() > 0) {
        listed.append(", ");
      }
      listed.append('\'').append(e.getKey()).append("' (").append(e.getValue()).append(')');
    }
    String ways =
        "Create the state inside <" + component + "> and pass it data only; or share it with provideContext in the layout and useContext in <"
            + component + ">; or keep it in a signal created at module scope, which a client navigation does not reload.";
    return "<" + component + "> is rendered in " + unit + ", outside the unit of " + hostText
        + ". It initializes on its own there and takes props that can be serialized; it cannot take " + listed
        + ": a function, a signal or a memo belongs to " + hostText + ". " + ways;
  }
}
