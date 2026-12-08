package dev.barefootjs.pebble;

/**
 * The value a compiled call puts in the props at the place the caller wrote a
 * function ({@code onPick={() => {}}}). A template is given data, never a
 * function, so the call cannot pass the callback itself; passing this mark in
 * its position lets the ordered fold of the props (spreads included) decide
 * whether the function is still the effective value of the prop, exactly as JSX
 * does: a later spread that supplies the prop replaces the mark, a spread
 * before it does not. {@code Bf.render_child} takes the marks off the props
 * and, when the child renders as an independent root across a unit, refuses the
 * functions (spec/scope-ids.md "Ownership across units").
 *
 * <p>The mark is identified by value identity, never by a prop name.
 */
public final class CallbackMark {

  public static final CallbackMark INSTANCE = new CallbackMark();

  private CallbackMark() {}

  @Override
  public String toString() {
    return "";
  }
}
