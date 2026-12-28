package bf

import (
	"bytes"
	"html/template"
	"math"
	"reflect"
	"regexp"
	"runtime/debug"
	"strings"
	"testing"
)

func TestAdd(t *testing.T) {
	tests := []struct {
		a, b any
		want any
	}{
		{1, 2, 3},
		{10, -5, 5},
		{1.5, 2.5, 4.0},
		{1, 2.5, 3.5},
	}

	for _, tt := range tests {
		got := Add(tt.a, tt.b)
		if got != tt.want {
			t.Errorf("Add(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}
}

func TestSub(t *testing.T) {
	tests := []struct {
		a, b any
		want any
	}{
		{5, 3, 2},
		{10, -5, 15},
		{5.5, 2.5, 3.0},
	}

	for _, tt := range tests {
		got := Sub(tt.a, tt.b)
		if got != tt.want {
			t.Errorf("Sub(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}
}

func TestMul(t *testing.T) {
	tests := []struct {
		a, b any
		want any
	}{
		{3, 4, 12},
		{-2, 5, -10},
		{2.5, 4.0, 10.0},
	}

	for _, tt := range tests {
		got := Mul(tt.a, tt.b)
		if got != tt.want {
			t.Errorf("Mul(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}
}

func TestDiv(t *testing.T) {
	tests := []struct {
		a, b any
		want any
	}{
		{10, 2, 5.0},
		{7, 2, 3.5},
	}

	for _, tt := range tests {
		got := Div(tt.a, tt.b)
		if got != tt.want {
			t.Errorf("Div(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}

	// A zero divisor is IEEE division, as in JS (#3692): `x / 0` is
	// Infinity / -Infinity by the dividend's sign, and `0 / 0` is NaN. The
	// divisor's sign counts too (`1 / -0` is -Infinity), and a nil operand
	// reads as 0 (`2 / null` is Infinity, `null / null` is NaN).
	zero := 0 // a runtime value, not a constant divisor
	negZero := math.Copysign(0, -1)
	infs := []struct {
		a, b any
		sign int
	}{
		{1, 0, 1}, {-1, 0, -1}, {7.5, zero, 1}, {-7.5, 0.0, -1},
		{1, negZero, -1}, {-1, negZero, 1}, {2, nil, 1}, {-2, nil, -1},
		{1, Mod(-4, 2), -1}, {1, Mod(4, 2), 1},
	}
	for _, tt := range infs {
		got, ok := Div(tt.a, tt.b).(float64)
		if !ok || !math.IsInf(got, tt.sign) {
			t.Errorf("Div(%v, %v) = %v, want Inf(%d)", tt.a, tt.b, got, tt.sign)
		}
	}
	for _, tt := range [][2]any{{0, 0}, {zero, zero}, {0.0, negZero}, {nil, nil}, {math.NaN(), 0}} {
		if got, ok := Div(tt[0], tt[1]).(float64); !ok || !math.IsNaN(got) {
			t.Errorf("Div(%v, %v) = %v, want NaN", tt[0], tt[1], got)
		}
	}
	// The results spell as JS's `String(x)` does.
	for _, tt := range []struct {
		a, b any
		want string
	}{{1, 0, "Infinity"}, {-1, 0, "-Infinity"}, {0, 0, "NaN"}} {
		if got := String(Div(tt.a, tt.b)); got != tt.want {
			t.Errorf("String(Div(%v, %v)) = %q, want %q", tt.a, tt.b, got, tt.want)
		}
	}
}

func TestMin(t *testing.T) {
	tests := []struct {
		a, b any
		want any
	}{
		{3, 4, 3},         // both int-like → int result
		{4, 3, 3},         // order independent
		{100, 12.5, 12.5}, // mixed operands → float64 result
		{-2, 5, -2},       // negatives
	}
	for _, tt := range tests {
		if got := Min(tt.a, tt.b); got != tt.want {
			t.Errorf("Min(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}
}

func TestMax(t *testing.T) {
	tests := []struct {
		a, b any
		want any
	}{
		{3, 4, 4},
		{4, 3, 4},
		{2.5, 1, 2.5}, // mixed operands → float64 result
		{-5, -2, -2},
	}
	for _, tt := range tests {
		if got := Max(tt.a, tt.b); got != tt.want {
			t.Errorf("Max(%v, %v) = %v, want %v", tt.a, tt.b, got, tt.want)
		}
	}
}

func TestMod(t *testing.T) {
	// JS `%`: the truncated remainder, which takes the dividend's sign.
	tests := []struct {
		a, b any
		want any
	}{
		{10, 3, 1},
		{10, 5, 0},
		{-7, 2, -1},          // a floored remainder would give 1
		{7, -2, 1},           // a floored remainder would give -1
		{-7, -2, -1},         // int operands keep an int result
		{7.5, 2, 1.5},        // a fraction is kept, not truncated to an int
		{-7.5, 2, -1.5},      // a fractional dividend keeps its sign
		{nil, 3, float64(0)}, // a nil operand reads as 0
	}

	for _, tt := range tests {
		got := Mod(tt.a, tt.b)
		if got != tt.want {
			t.Errorf("Mod(%v, %v) = %v (%T), want %v (%T)", tt.a, tt.b, got, got, tt.want, tt.want)
		}
	}

	// A zero divisor, a NaN dividend and an infinite dividend give NaN.
	for _, tt := range [][2]any{{10, 0}, {7.5, 0.0}, {math.NaN(), 2}, {math.Inf(1), 2}} {
		if got, ok := Mod(tt[0], tt[1]).(float64); !ok || !math.IsNaN(got) {
			t.Errorf("Mod(%v, %v) = %v, want NaN", tt[0], tt[1], got)
		}
	}
	// A finite dividend over an infinite divisor is the dividend.
	if got := Mod(7, math.Inf(1)); got != float64(7) {
		t.Errorf("Mod(7, +Inf) = %v, want 7", got)
	}
	// A zero remainder of a negative dividend is -0, as in JS, so
	// `1 / (-4 % 2)` is -Infinity; it still prints "0" and indexes as 0.
	for _, tt := range [][2]any{{-4, 2}, {-4, -2}, {-4.0, 2}, {math.Copysign(0, -1), 3}} {
		got, ok := Mod(tt[0], tt[1]).(float64)
		if !ok || got != 0 || !math.Signbit(got) {
			t.Errorf("Mod(%v, %v) = %v, want -0", tt[0], tt[1], got)
		}
	}
	negZero := Mod(-4, 2)
	if s := String(negZero); s != "0" {
		t.Errorf("String(Mod(-4, 2)) = %q, want \"0\"", s)
	}
	if got := getFieldValue([]string{"a", "b"}, negZero); got != "a" {
		t.Errorf("bf_get with Mod(-4, 2) = %v, want a", got)
	}
	// A non-negative dividend keeps the int 0.
	if got := Mod(4, -2); got != 0 {
		t.Errorf("Mod(4, -2) = %v (%T), want int 0", got, got)
	}
}

func TestNeg(t *testing.T) {
	tests := []struct {
		a    any
		want any
	}{
		{5, -5},
		{-3, 3},
		{2.5, -2.5},
	}

	for _, tt := range tests {
		got := Neg(tt.a)
		if got != tt.want {
			t.Errorf("Neg(%v) = %v, want %v", tt.a, got, tt.want)
		}
	}
}

func TestLower(t *testing.T) {
	if got := Lower("HELLO"); got != "hello" {
		t.Errorf("Lower(HELLO) = %v, want hello", got)
	}
}

func TestUpper(t *testing.T) {
	if got := Upper("hello"); got != "HELLO" {
		t.Errorf("Upper(hello) = %v, want HELLO", got)
	}
}

func TestTrim(t *testing.T) {
	if got := Trim("  hello  "); got != "hello" {
		t.Errorf("Trim(  hello  ) = %v, want hello", got)
	}
}

func TestContains(t *testing.T) {
	if !Contains("hello world", "world") {
		t.Error("Contains(hello world, world) should be true")
	}
	if Contains("hello world", "foo") {
		t.Error("Contains(hello world, foo) should be false")
	}
}

func TestJoin(t *testing.T) {
	items := []string{"a", "b", "c"}
	if got := Join(items, ", "); got != "a, b, c" {
		t.Errorf("Join(%v, ', ') = %v, want 'a, b, c'", items, got)
	}
}

func TestSplit(t *testing.T) {
	// Round-trips with Join so the slice is observable.
	if got := Join(Split("a,b,c", ","), "|"); got != "a|b|c" {
		t.Errorf(`Split("a,b,c", ",") joined = %v, want a|b|c`, got)
	}
	// JS keeps trailing empty fields (Perl's bare split drops them —
	// the `bf->split` helper passes -1 to match this).
	if got := Split("a,", ","); len(got) != 2 || got[0] != "a" || got[1] != "" {
		t.Errorf(`Split("a,", ",") = %v, want ["a" ""]`, got)
	}
	// Empty separator splits into individual characters.
	if got := Join(Split("abc", ""), "-"); got != "a-b-c" {
		t.Errorf(`Split("abc", "") joined = %v, want a-b-c`, got)
	}
	// No separator match → single-element slice (the whole string).
	if got := Split("abc", ","); len(got) != 1 || got[0] != "abc" {
		t.Errorf(`Split("abc", ",") = %v, want ["abc"]`, got)
	}
	// Empty input: non-empty separator → single empty field; empty
	// separator → empty slice. Both match JS (and the `bf->split`
	// helper special-cases Perl, whose `split` diverges here).
	if got := Split("", ","); len(got) != 1 || got[0] != "" {
		t.Errorf(`Split("", ",") = %v, want [""]`, got)
	}
	if got := Split("", ""); len(got) != 0 {
		t.Errorf(`Split("", "") = %v, want []`, got)
	}
	// Optional limit caps the pieces (JS `split(sep, limit)`).
	if got := Split("a,b,c,d", ",", 2); len(got) != 2 || got[0] != "a" || got[1] != "b" {
		t.Errorf(`Split("a,b,c,d", ",", 2) = %v, want ["a" "b"]`, got)
	}
	// limit 0 → empty; limit >= len or negative → all pieces.
	if got := Split("a,b", ",", 0); len(got) != 0 {
		t.Errorf(`Split("a,b", ",", 0) = %v, want []`, got)
	}
	if got := Split("a,b", ",", 9); len(got) != 2 {
		t.Errorf(`Split("a,b", ",", 9) = %v, want 2 pieces`, got)
	}
	if got := Split("a,b", ",", -1); len(got) != 2 {
		t.Errorf(`Split("a,b", ",", -1) = %v, want 2 pieces (negative = all)`, got)
	}
}

func TestStartsWith(t *testing.T) {
	if !StartsWith("hello world", "hello") {
		t.Error(`StartsWith("hello world", "hello") should be true`)
	}
	if StartsWith("hello world", "world") {
		t.Error(`StartsWith("hello world", "world") should be false`)
	}
	if !StartsWith("anything", "") {
		t.Error(`StartsWith(_, "") should be true (empty prefix)`)
	}
	// Optional position re-anchors the test (JS `startsWith(p, pos)`).
	if !StartsWith("abc", "b", 1) {
		t.Error(`StartsWith("abc", "b", 1) should be true`)
	}
	if StartsWith("abc", "a", 1) {
		t.Error(`StartsWith("abc", "a", 1) should be false`)
	}
	// Position clamps to [0, len] — out-of-range never panics.
	if StartsWith("abc", "a", 99) {
		t.Error(`StartsWith("abc", "a", 99) should be false (clamped to len)`)
	}
	if !StartsWith("abc", "a", -5) {
		t.Error(`StartsWith("abc", "a", -5) should be true (clamped to 0)`)
	}
}

func TestEndsWith(t *testing.T) {
	if !EndsWith("hello world", "world") {
		t.Error(`EndsWith("hello world", "world") should be true`)
	}
	if EndsWith("hello world", "hello") {
		t.Error(`EndsWith("hello world", "hello") should be false`)
	}
	if !EndsWith("anything", "") {
		t.Error(`EndsWith(_, "") should be true (empty suffix)`)
	}
	// A suffix longer than the string is false (no panic).
	if EndsWith("hi", "longer-than-string") {
		t.Error(`EndsWith("hi", "longer-than-string") should be false`)
	}
	// Optional endPosition treats the string as that many UTF-16 code
	// units long (JS `endsWith(s, endPos)`).
	if !EndsWith("abc", "b", 2) {
		t.Error(`EndsWith("abc", "b", 2) should be true`)
	}
	if EndsWith("abc", "c", 2) {
		t.Error(`EndsWith("abc", "c", 2) should be false`)
	}
	// endPosition clamps to [0, len] — out-of-range never panics.
	if !EndsWith("abc", "c", 99) {
		t.Error(`EndsWith("abc", "c", 99) should be true (clamped to len)`)
	}
	if EndsWith("abc", "a", -1) {
		t.Error(`EndsWith("abc", "a", -1) should be false (clamped to 0 → empty)`)
	}
}

func TestReplace(t *testing.T) {
	// Only the FIRST occurrence is replaced (JS string-pattern
	// semantics — not `.replaceAll`).
	if got := Replace("hello world", "o", "0"); got != "hell0 world" {
		t.Errorf(`Replace("hello world", "o", "0") = %q, want "hell0 world"`, got)
	}
	// No match → unchanged.
	if got := Replace("abc", "z", "Z"); got != "abc" {
		t.Errorf(`Replace("abc", "z", "Z") = %q, want "abc"`, got)
	}
	// Empty pattern inserts at the front (JS + Go parity).
	if got := Replace("abc", "", "X"); got != "Xabc" {
		t.Errorf(`Replace("abc", "", "X") = %q, want "Xabc"`, got)
	}
	// Replacement is literal — `$1` / `$&` are NOT interpreted.
	if got := Replace("ab", "a", "$&"); got != "$&b" {
		t.Errorf(`Replace("ab", "a", "$&") = %q, want "$&b" (literal)`, got)
	}
}

func TestRepeat(t *testing.T) {
	if got := Repeat("ab", 3); got != "ababab" {
		t.Errorf(`Repeat("ab", 3) = %q, want "ababab"`, got)
	}
	if got := Repeat("x", 1); got != "x" {
		t.Errorf(`Repeat("x", 1) = %q, want "x"`, got)
	}
	// Zero and negative counts → "" (negative would panic strings.Repeat).
	if got := Repeat("ab", 0); got != "" {
		t.Errorf(`Repeat("ab", 0) = %q, want ""`, got)
	}
	if got := Repeat("ab", -2); got != "" {
		t.Errorf(`Repeat("ab", -2) = %q, want "" (clamped, no panic)`, got)
	}
}

// A TS `number` reaches a template as a float64 field, so the helpers that
// take a JS integer argument read it as ToIntegerOrInfinity: a fraction
// truncates toward zero, NaN is 0, an infinity clamps past any length.
func TestIntegerArgsFromFloat64(t *testing.T) {
	items := []any{"a", "b", "c"}
	if got := Slice(items, 0.0, 2.0); !reflect.DeepEqual(got, []any{"a", "b"}) {
		t.Errorf("Slice(items, 0.0, 2.0) = %v, want [a b]", got)
	}
	if got := Slice(items, 1.0, 2.9); !reflect.DeepEqual(got, []any{"b"}) {
		t.Errorf("Slice(items, 1.0, 2.9) = %v, want [b]", got)
	}
	if got := Slice(items, -1.5); !reflect.DeepEqual(got, []any{"c"}) {
		t.Errorf("Slice(items, -1.5) = %v, want [c]", got)
	}
	if got := Slice(items, 0.0, math.Inf(1)); !reflect.DeepEqual(got, items) {
		t.Errorf("Slice(items, 0, Infinity) = %v, want %v", got, items)
	}
	if got := Slice("hello", 1.0, 3.0); got != "el" {
		t.Errorf(`Slice("hello", 1.0, 3.0) = %v, want "el"`, got)
	}
	if got := At(items, 1.0); got != "b" {
		t.Errorf("At(items, 1.0) = %v, want b", got)
	}
	if got := At(items, -1.0); got != "c" {
		t.Errorf("At(items, -1.0) = %v, want c", got)
	}
	if got := At(items, math.NaN()); got != "a" {
		t.Errorf("At(items, NaN) = %v, want a", got)
	}
	if got := Repeat("ab", 2.0); got != "abab" {
		t.Errorf(`Repeat("ab", 2.0) = %q, want "abab"`, got)
	}
	if got := Repeat("ab", 2.7); got != "abab" {
		t.Errorf(`Repeat("ab", 2.7) = %q, want "abab"`, got)
	}
	if got := PadStart("7", 3.0, "0"); got != "007" {
		t.Errorf(`PadStart("7", 3.0, "0") = %q, want "007"`, got)
	}
	if got := PadEnd("7", 3.0, "0"); got != "700" {
		t.Errorf(`PadEnd("7", 3.0, "0") = %q, want "700"`, got)
	}
	if got := ToFixed(2.5, 2.0); got != "2.50" {
		t.Errorf("ToFixed(2.5, 2.0) = %q, want 2.50", got)
	}
	if got := Split("a,b,c", ",", 2.0); !reflect.DeepEqual(got, []any{"a", "b"}) {
		t.Errorf(`Split("a,b,c", ",", 2.0) = %v, want [a b]`, got)
	}
	if !StartsWith("abc", "b", 1.0) {
		t.Errorf(`StartsWith("abc", "b", 1.0) = false, want true`)
	}
	if !EndsWith("abc", "b", 2.0) {
		t.Errorf(`EndsWith("abc", "b", 2.0) = false, want true`)
	}
}

// Text spells a float as JS does and passes every other value through
// unchanged, so the template prints it as it would print the bare value.
func TestDisplay(t *testing.T) {
	if got := Display(true); got != "" {
		t.Errorf("Display(true) = %#v, want \"\"", got)
	}
	if got := Display(false); got != "" {
		t.Errorf("Display(false) = %#v, want \"\"", got)
	}
	if got := Display("none"); got != "none" {
		t.Errorf("Display(\"none\") = %#v, want \"none\"", got)
	}
	if got := Display(0.0); got != 0.0 {
		t.Errorf("Display(0.0) = %#v, want 0.0", got)
	}
	if got := Display(nil); got != nil {
		t.Errorf("Display(nil) = %#v, want nil", got)
	}
}

func TestText(t *testing.T) {
	if got := Text(1500000.0); got != "1500000" {
		t.Errorf("Text(1500000.0) = %#v, want \"1500000\"", got)
	}
	if got := Text(float32(2.5)); got != "2.5" {
		t.Errorf("Text(float32(2.5)) = %#v, want \"2.5\"", got)
	}
	if got := Text(3); got != 3 {
		t.Errorf("Text(3) = %#v, want 3", got)
	}
	if got := Text(template.HTML("<b>x</b>")); got != template.HTML("<b>x</b>") {
		t.Errorf("Text(HTML) = %#v, want the HTML unchanged", got)
	}
	if got := Text(nil); got != nil {
		t.Errorf("Text(nil) = %#v, want nil", got)
	}
	var buf bytes.Buffer
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(`{{bf_text .N}}|{{bf_text .H}}|{{bf_text .S}}`))
	if err := tmpl.Execute(&buf, map[string]any{"N": 1.7e12, "H": template.HTML("<i>h</i>"), "S": "<s>"}); err != nil {
		t.Fatal(err)
	}
	if got := buf.String(); got != "1700000000000|<i>h</i>|&lt;s&gt;" {
		t.Errorf("template = %q", got)
	}
}

// A float64 (a TS `number` field) in a spread bag or a style object
// prints as JS `String(n)` does, not in Go's `%v` exponent form.
func TestSpreadAndStyleFloat64(t *testing.T) {
	if got := string(SpreadAttrs(map[string]any{"data-n": 1500000.0})); got != `data-n="1500000"` {
		t.Errorf(`SpreadAttrs(1500000.0) = %q, want data-n="1500000"`, got)
	}
	if got, _ := StyleToCss(map[string]any{"width": 1500000.0}); got != "width:1500000" {
		t.Errorf("StyleToCss(width: 1500000.0) = %q, want width:1500000", got)
	}
	if got, _ := StyleToCss(1500000.0); got != "1500000" {
		t.Errorf("StyleToCss(1500000.0) = %q, want 1500000", got)
	}
}

func TestPadStart(t *testing.T) {
	if got := PadStart("42", 5, "0"); got != "00042" {
		t.Errorf(`PadStart("42", 5, "0") = %q, want "00042"`, got)
	}
	// Default pad is a single space when omitted.
	if got := PadStart("42", 5); got != "   42" {
		t.Errorf(`PadStart("42", 5) = %q, want "   42"`, got)
	}
	// Multi-char pad is repeated then truncated to fill.
	if got := PadStart("x", 5, "ab"); got != "ababx" {
		t.Errorf(`PadStart("x", 5, "ab") = %q, want "ababx"`, got)
	}
	// Already >= target → unchanged. Empty pad → unchanged.
	if got := PadStart("hello", 3, "0"); got != "hello" {
		t.Errorf(`PadStart("hello", 3, "0") = %q, want "hello"`, got)
	}
	if got := PadStart("42", 5, ""); got != "42" {
		t.Errorf(`PadStart("42", 5, "") = %q, want "42"`, got)
	}
}

func TestPadEnd(t *testing.T) {
	if got := PadEnd("42", 5, "."); got != "42..." {
		t.Errorf(`PadEnd("42", 5, ".") = %q, want "42..."`, got)
	}
	if got := PadEnd("42", 5); got != "42   " {
		t.Errorf(`PadEnd("42", 5) = %q, want "42   "`, got)
	}
	if got := PadEnd("x", 5, "ab"); got != "xabab" {
		t.Errorf(`PadEnd("x", 5, "ab") = %q, want "xabab"`, got)
	}
}

func TestLen(t *testing.T) {
	tests := []struct {
		v    any
		want int
	}{
		{[]int{1, 2, 3}, 3},
		{[]string{}, 0},
		{"hello", 5},
		{nil, 0},
		{map[string]int{"a": 1, "b": 2}, 2},
	}

	for _, tt := range tests {
		got := Len(tt.v)
		if got != tt.want {
			t.Errorf("Len(%v) = %v, want %v", tt.v, got, tt.want)
		}
	}
}

func TestAt(t *testing.T) {
	items := []string{"a", "b", "c", "d"}

	tests := []struct {
		index int
		want  any
	}{
		{0, "a"},
		{1, "b"},
		{-1, "d"},        // Last element
		{-2, "c"},        // Second to last
		{10, Undefined},  // Out of bounds
		{-10, Undefined}, // Out of bounds
	}

	for _, tt := range tests {
		got := At(items, tt.index)
		if got != tt.want {
			t.Errorf("At(items, %v) = %v, want %v", tt.index, got, tt.want)
		}
	}
}

func TestIncludes(t *testing.T) {
	items := []int{1, 2, 3, 4, 5}

	if !Includes(items, 3) {
		t.Error("Includes(items, 3) should be true")
	}
	if Includes(items, 10) {
		t.Error("Includes(items, 10) should be false")
	}
}

// IndexOf / LastIndexOf — `Array.prototype.indexOf` /
// `Array.prototype.lastIndexOf` lowering (#1448 Tier A). Value-
// equality via DeepEqual; non-array receivers return -1.
func TestIndexOf(t *testing.T) {
	items := []string{"a", "b", "c", "b", "d"}
	if got := IndexOf(items, "b"); got != 1 {
		t.Errorf("IndexOf(items, b) = %d, want 1", got)
	}
	if got := IndexOf(items, "z"); got != -1 {
		t.Errorf("IndexOf(items, z) = %d, want -1", got)
	}
	if got := IndexOf([]int{1, 2, 3}, 2); got != 1 {
		t.Errorf("IndexOf([1,2,3], 2) = %d, want 1", got)
	}
	if got := IndexOf(map[string]int{"n": 1}, "n"); got != -1 {
		t.Errorf("IndexOf(map, ...) = %d, want -1 (not an array or string)", got)
	}
}

func TestLastIndexOf(t *testing.T) {
	items := []string{"a", "b", "c", "b", "d"}
	// `LastIndexOf` must walk backward — pinning a non-final
	// last-match position so a forward-walking implementation can't
	// pass the assertion.
	if got := LastIndexOf(items, "b"); got != 3 {
		t.Errorf("LastIndexOf(items, b) = %d, want 3", got)
	}
	if got := LastIndexOf(items, "z"); got != -1 {
		t.Errorf("LastIndexOf(items, z) = %d, want -1", got)
	}
	if got := LastIndexOf([]int{}, 0); got != -1 {
		t.Errorf("LastIndexOf([], 0) = %d, want -1", got)
	}
}

// `Array.prototype.concat(other)` lowering (#1448 Tier A). Order is
// preserved (receiver first, then `other`'s elements); non-array
// operands collapse to empty.
func TestConcat(t *testing.T) {
	got := Concat([]string{"a", "b"}, []string{"c", "d"})
	if len(got) != 4 || got[0] != "a" || got[3] != "d" {
		t.Errorf("Concat([a,b], [c,d]) = %v, want [a b c d]", got)
	}

	mixed := Concat([]any{1, "two"}, []int{3, 4})
	if len(mixed) != 4 {
		t.Errorf("Concat mixed types: got length %d, want 4", len(mixed))
	}

	if got := Concat(nil, []string{"a"}); len(got) != 1 || got[0] != "a" {
		t.Errorf("Concat(nil, [a]) = %v, want [a]", got)
	}
	if got := Concat([]string{"a"}, "not an array"); len(got) != 1 || got[0] != "a" {
		t.Errorf("Concat([a], scalar) = %v, want [a]", got)
	}
	if got := Concat([]string{}, []string{}); len(got) != 0 {
		t.Errorf("Concat([], []) = %v, want []", got)
	}
}

// `Array.prototype.slice(start, end?)` lowering (#1448 Tier A). The
// helper accepts the variadic `end` arg from Go template's call
// dispatcher; an absent `end` means "to length".
func TestSlice(t *testing.T) {
	items := []string{"a", "b", "c", "d", "e"}

	// 2-arg form.
	got := Slice(items, 1, 3).([]any)
	if len(got) != 2 || got[0] != "b" || got[1] != "c" {
		t.Errorf("Slice(items, 1, 3) = %v, want [b c]", got)
	}

	// 1-arg form (`end` absent = length).
	got = Slice(items, 2).([]any)
	if len(got) != 3 || got[0] != "c" || got[2] != "e" {
		t.Errorf("Slice(items, 2) = %v, want [c d e]", got)
	}

	// Negative-index normalisation.
	got = Slice(items, -2).([]any)
	if len(got) != 2 || got[0] != "d" || got[1] != "e" {
		t.Errorf("Slice(items, -2) = %v, want [d e]", got)
	}
	got = Slice(items, 0, -1).([]any)
	if len(got) != 4 || got[3] != "d" {
		t.Errorf("Slice(items, 0, -1) = %v, want [a b c d]", got)
	}

	// Clamping (out-of-bounds + start >= end).
	got = Slice(items, 100).([]any)
	if len(got) != 0 {
		t.Errorf("Slice(items, 100) = %v, want []", got)
	}
	got = Slice(items, 3, 1).([]any)
	if len(got) != 0 {
		t.Errorf("Slice(items, 3, 1) = %v, want []", got)
	}

	// Non-array, non-string receiver: empty-array fallback.
	if got := Slice(42, 0, 2).([]any); len(got) != 0 {
		t.Errorf("Slice(42, 0, 2) = %v, want []", got)
	}
}

// `String.prototype.slice(start, end?)` lowering — the `string-slice`
// divergence (a string receiver used to fall into the array branch
// and return an empty `[]any`). Mirrors `TestSlice` shape-for-shape
// with a string receiver instead of a slice.
func TestSlice_String(t *testing.T) {
	word := "barefootjs"

	if got := Slice(word, 0, 4); got != "bare" {
		t.Errorf("Slice(%q, 0, 4) = %v, want %q", word, got, "bare")
	}
	// Negative start.
	if got := Slice(word, -4); got != "otjs" {
		t.Errorf("Slice(%q, -4) = %v, want %q", word, got, "otjs")
	}
	// Zero-arg-end (`end` absent = length).
	if got := Slice(word, 4); got != "footjs" {
		t.Errorf("Slice(%q, 4) = %v, want %q", word, got, "footjs")
	}
	// Clamping (start >= end).
	if got := Slice(word, 5, 2); got != "" {
		t.Errorf("Slice(%q, 5, 2) = %v, want empty string", word, got)
	}
	// Multi-byte runes: index by code point, not byte offset.
	if got := Slice("héllo", 0, 2); got != "hé" {
		t.Errorf(`Slice("héllo", 0, 2) = %v, want "hé"`, got)
	}
}

// `Array.prototype.reverse()` / `toReversed()` lowering (#1448 Tier A).
// Both shapes share the runtime helper — SSR template context makes
// the JS mutate-vs-new distinction immaterial.
func TestReverse(t *testing.T) {
	got := Reverse([]string{"a", "b", "c"})
	if len(got) != 3 || got[0] != "c" || got[1] != "b" || got[2] != "a" {
		t.Errorf("Reverse([a,b,c]) = %v, want [c b a]", got)
	}

	if got := Reverse([]int{}); len(got) != 0 {
		t.Errorf("Reverse([]) = %v, want []", got)
	}

	// Single-element edge case — same input, distinct slice.
	one := []string{"only"}
	got2 := Reverse(one)
	if len(got2) != 1 || got2[0] != "only" {
		t.Errorf("Reverse([only]) = %v, want [only]", got2)
	}

	// Mutation isolation: input must survive.
	src := []string{"a", "b"}
	_ = Reverse(src)
	if src[0] != "a" || src[1] != "b" {
		t.Errorf("Reverse mutated input slice: %v", src)
	}

	// Non-array receiver.
	if got := Reverse("not an array"); len(got) != 0 {
		t.Errorf("Reverse(scalar) = %v, want []", got)
	}
}

// String receiver covers `String.prototype.includes(sub)` (#1448 Tier A).
// Both array and string `.includes` lower to the same `bf_includes` call;
// this helper dispatches on `reflect.Kind()` at evaluation time.
func TestIncludes_StringReceiver(t *testing.T) {
	cases := []struct {
		name   string
		recv   any
		needle any
		want   bool
	}{
		{"present", "hello world", "world", true},
		{"absent", "hello world", "earth", false},
		{"empty needle matches", "hello", "", true},
		{"empty receiver", "", "x", false},
		{"non-string needle stringified", "value=42", 42, true},
		{"unsupported receiver (map) returns false", map[string]int{"a": 1}, "a", false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := Includes(c.recv, c.needle); got != c.want {
				t.Errorf("Includes(%v, %v) = %v, want %v", c.recv, c.needle, got, c.want)
			}
		})
	}
}

// TestIncludes_SameValueZero pins the element-search equality used by
// the slice/array branch of `Includes` to SameValueZero — the same
// algorithm the evaluator's `evalIncludes`/`evalSameValueZero` (eval.go)
// use for the serialized-callback path. Before this, the template-position
// `Includes` used `reflect.DeepEqual`, which is type-strict (never treats
// `int` and `float64` as equal, unlike JS's single "number" type) and never
// matches NaN to NaN; these cases pin the two places that diverge from JS
// `Array.prototype.includes` (and from the evaluator) under DeepEqual.
func TestIncludes_SameValueZero(t *testing.T) {
	// int 2 vs float64 2: DeepEqual says false, SameValueZero (and JS) say true.
	if !Includes([]any{2}, float64(2)) {
		t.Error(`Includes([]any{2}, float64(2)) should be true (SameValueZero: cross-numeric-type match)`)
	}
	// NaN.includes(NaN): DeepEqual on floats uses ==, which is false for
	// NaN; SameValueZero (and JS `.includes`) treat NaN as matching itself.
	nan := math.NaN()
	if !Includes([]any{nan}, nan) {
		t.Error(`Includes([]any{NaN}, NaN) should be true (SameValueZero: NaN matches NaN)`)
	}
	// [2].includes("2"): SameValueZero (and JS) never coerce across types,
	// so a string needle must not match a numeric element.
	if Includes([]any{2}, "2") {
		t.Error(`Includes([]any{2}, "2") should be false (SameValueZero: no cross-type coercion)`)
	}
}

func TestFirst(t *testing.T) {
	items := []string{"a", "b", "c"}
	if got := First(items); got != "a" {
		t.Errorf("First(items) = %v, want 'a'", got)
	}

	empty := []string{}
	if got := First(empty); got != Undefined {
		t.Errorf("First(empty) = %v, want undefined", got)
	}
}

func TestLast(t *testing.T) {
	items := []string{"a", "b", "c"}
	if got := Last(items); got != "c" {
		t.Errorf("Last(items) = %v, want 'c'", got)
	}

	empty := []string{}
	if got := Last(empty); got != Undefined {
		t.Errorf("Last(empty) = %v, want undefined", got)
	}
}

// =============================================================================
// Array literal + truthy filter (#1443)
// =============================================================================

func TestArr_VariadicCollectsArgs(t *testing.T) {
	got := Arr("a", "b", 3)
	if len(got) != 3 || got[0] != "a" || got[1] != "b" || got[2] != 3 {
		t.Errorf("Arr(\"a\", \"b\", 3) = %v, want [\"a\", \"b\", 3]", got)
	}
}

func TestArr_Empty(t *testing.T) {
	got := Arr()
	if len(got) != 0 {
		t.Errorf("Arr() = %v, want []", got)
	}
}

func TestFilterTruthy_DropsJSFalsyValues(t *testing.T) {
	// The full JS Boolean(x) falsy set: false, 0, "", nil. Anything
	// else (including the empty slice/map and a struct{}) is truthy.
	input := []any{"a", "", nil, false, 0, "b", true, 3.14}
	got := FilterTruthy(input)
	want := []any{"a", "b", true, 3.14}
	if len(got) != len(want) {
		t.Fatalf("FilterTruthy: got %v (len %d), want %v (len %d)", got, len(got), want, len(want))
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("FilterTruthy[%d] = %v, want %v", i, got[i], want[i])
		}
	}
}

func TestFilterTruthy_NaNIsFalsy(t *testing.T) {
	// `Boolean(NaN)` is false in JS — mirror that explicitly so JSON
	// round-trips through `bf_number` don't sneak NaN through as a
	// truthy float.
	nan := math.NaN()
	got := FilterTruthy([]any{1.0, nan, 2.0})
	if len(got) != 2 {
		t.Errorf("FilterTruthy([1, NaN, 2]) = %v, want [1, 2]", got)
	}
}

func TestFilterTruthy_Float32NaNIsFalsy(t *testing.T) {
	// JS `Boolean(NaN)` is false regardless of float width. Pre-fix
	// the float32 arm didn't check IsNaN and treated NaN as truthy
	// (Copilot review on #1445).
	var nan32 float32 = float32(math.NaN())
	got := FilterTruthy([]any{float32(1.0), nan32, float32(2.0)})
	if len(got) != 2 {
		t.Errorf("FilterTruthy([f32 1, f32 NaN, f32 2]) = %v, want [1, 2]", got)
	}
}

func TestJoin_AcceptsFixedArray(t *testing.T) {
	// JS `Array.prototype.join` doesn't distinguish slice / array;
	// `bf_join` should accept fixed-size Go arrays too (Copilot
	// review on #1445). Pre-fix this returned "" for any non-slice.
	arr := [3]string{"a", "b", "c"}
	if got := Join(arr, ","); got != "a,b,c" {
		t.Errorf("Join(fixed array, ',') = %q, want 'a,b,c'", got)
	}
}

// Truthy is JS `Boolean(x)`: a nil of any kind is null/undefined (falsy) —
// an absent optional prop decodes to a typed nil slice/map/pointer — while a
// non-nil EMPTY slice or map is a JS `[]` / `{}` and is truthy. Go's own
// `not` / `{{if}}` read both empties as false, which is why `!x` lowers to
// `not (bf_truthy x)`.
func TestTruthy_NilVersusEmpty(t *testing.T) {
	type named string
	zero, one := 0, 1
	var nilAny any
	cases := []struct {
		name string
		v    any
		want bool
	}{
		{"untyped nil", nil, false},
		{"typed nil slice", []string(nil), false},
		{"typed nil map", map[string]any(nil), false},
		{"typed nil pointer", (*string)(nil), false},
		{"pointer to nil interface", &nilAny, false},
		{"empty slice", []string{}, true},
		{"empty any slice", []any{}, true},
		{"empty map", map[string]any{}, true},
		{"empty struct", struct{}{}, true},
		{"non-empty slice", []string{"a"}, true},
		{"false", false, false},
		{"true", true, true},
		{"empty string", "", false},
		{"string", "0", true},
		{"named empty string", named(""), false},
		{"named string", named("x"), true},
		{"int zero", 0, false},
		{"int64 zero", int64(0), false},
		{"uint8 one", uint8(1), true},
		{"float zero", 0.0, false},
		{"float NaN", math.NaN(), false},
		{"float32 NaN", float32(math.NaN()), false},
		{"float", 0.5, true},
		{"pointer to zero", &zero, false},
		{"pointer to one", &one, true},
	}
	for _, c := range cases {
		if got := Truthy(c.v); got != c.want {
			t.Errorf("Truthy(%s) = %v, want %v", c.name, got, c.want)
		}
	}
}

// Filter's no-match result is a JS `[]`, so it must not be the nil slice
// Truthy reads as null/undefined.
func TestFilter_NoMatchIsEmptyNotNil(t *testing.T) {
	got := Filter([]map[string]any{{"done": true}}, "done", false)
	if got == nil || len(got) != 0 || !Truthy(got) {
		t.Errorf("Filter(no match) = %#v, want non-nil []any{}", got)
	}
}

func TestFilterTruthy_NilSliceReturnsNil(t *testing.T) {
	if got := FilterTruthy(nil); got != nil {
		t.Errorf("FilterTruthy(nil) = %v, want nil", got)
	}
}

// End-to-end shape that the #1443 registry-Slot fix relies on: the
// chain `[className, childClass].filter(Boolean).join(' ')` lowers to
// `(bf_join (bf_filter_truthy (bf_arr .ClassName .ChildClass)) " ")`.
// Pin the composed behaviour so regressions in any one helper surface
// here, not just at adapter-conformance time.
func TestArrFilterTruthyJoin_RegistrySlotShape(t *testing.T) {
	got := Join(FilterTruthy(Arr("btn", "", "btn-primary", nil)), " ")
	want := "btn btn-primary"
	if got != want {
		t.Errorf("composed chain = %q, want %q", got, want)
	}
}

// =============================================================================
// Find / FindIndex Tests
// =============================================================================

type findItem struct {
	Id   int
	Name string
	Done bool
}

func TestFind_ByBooleanField(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A", Done: false},
		{Id: 2, Name: "B", Done: true},
		{Id: 3, Name: "C", Done: false},
	}

	got := Find(items, "done", true)
	if got == nil {
		t.Fatal("Find by bool: got nil, want item B")
	}
	if got.(findItem).Name != "B" {
		t.Errorf("Find by bool: got %v, want B", got.(findItem).Name)
	}
}

func TestFind_ByIntField(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A"},
		{Id: 2, Name: "B"},
		{Id: 3, Name: "C"},
	}

	got := Find(items, "id", 2)
	if got == nil {
		t.Fatal("Find by int: got nil, want item B")
	}
	if got.(findItem).Name != "B" {
		t.Errorf("Find by int: got %v, want B", got.(findItem).Name)
	}
}

func TestFind_NotFound(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A"},
	}

	got := Find(items, "id", 99)
	if got != Undefined {
		t.Errorf("Find not found: got %v, want undefined", got)
	}
}

func TestFind_EmptySlice(t *testing.T) {
	var items []findItem
	got := Find(items, "id", 1)
	if got != Undefined {
		t.Errorf("Find empty: got %v, want undefined", got)
	}
}

func TestFindIndex_Found(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A", Done: false},
		{Id: 2, Name: "B", Done: true},
		{Id: 3, Name: "C", Done: false},
	}

	got := FindIndex(items, "done", true)
	if got != 1 {
		t.Errorf("FindIndex found: got %d, want 1", got)
	}
}

func TestFindIndex_NotFound(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A"},
	}

	got := FindIndex(items, "id", 99)
	if got != -1 {
		t.Errorf("FindIndex not found: got %d, want -1", got)
	}
}

// =============================================================================
// FindLast / FindLastIndex Tests
// =============================================================================

func TestFindLast_ByBooleanField(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A", Done: true},
		{Id: 2, Name: "B", Done: false},
		{Id: 3, Name: "C", Done: true},
	}

	got := FindLast(items, "done", true)
	if got == nil {
		t.Fatal("FindLast by bool: got nil, want item C")
	}
	if got.(findItem).Name != "C" {
		t.Errorf("FindLast by bool: got %v, want C", got.(findItem).Name)
	}
}

func TestFindLast_ByIntField(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A"},
		{Id: 2, Name: "B"},
		{Id: 2, Name: "C"},
	}

	got := FindLast(items, "id", 2)
	if got == nil {
		t.Fatal("FindLast by int: got nil, want item C")
	}
	if got.(findItem).Name != "C" {
		t.Errorf("FindLast by int: got %v, want C", got.(findItem).Name)
	}
}

func TestFindLast_NotFound(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A"},
	}

	got := FindLast(items, "id", 99)
	if got != Undefined {
		t.Errorf("FindLast not found: got %v, want undefined", got)
	}
}

func TestFindLast_EmptySlice(t *testing.T) {
	var items []findItem
	got := FindLast(items, "id", 1)
	if got != Undefined {
		t.Errorf("FindLast empty: got %v, want undefined", got)
	}
}

func TestFindLastIndex_Found(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A", Done: true},
		{Id: 2, Name: "B", Done: false},
		{Id: 3, Name: "C", Done: true},
	}

	got := FindLastIndex(items, "done", true)
	if got != 2 {
		t.Errorf("FindLastIndex found: got %d, want 2", got)
	}
}

func TestFindLastIndex_NotFound(t *testing.T) {
	items := []findItem{
		{Id: 1, Name: "A"},
	}

	got := FindLastIndex(items, "id", 99)
	if got != -1 {
		t.Errorf("FindLastIndex not found: got %d, want -1", got)
	}
}

func TestComment(t *testing.T) {
	got := Comment("cond-start:slot_0")
	want := "<!--bf-cond-start:slot_0-->"
	if string(got) != want {
		t.Errorf("Comment(cond-start:slot_0) = %v, want %v", got, want)
	}
}

func TestTextMarkers(t *testing.T) {
	gotStart := TextStart("s0")
	wantStart := "<!--bf:s0-->"
	if string(gotStart) != wantStart {
		t.Errorf("TextStart(s0) = %v, want %v", gotStart, wantStart)
	}

	gotEnd := TextEnd()
	wantEnd := "<!--/-->"
	if string(gotEnd) != wantEnd {
		t.Errorf("TextEnd() = %v, want %v", gotEnd, wantEnd)
	}
}

func TestFuncMap(t *testing.T) {
	fm := FuncMap()

	// Check that all expected functions are present
	expectedFuncs := []string{
		"bf_add", "bf_sub", "bf_mul", "bf_div", "bf_mod", "bf_neg",
		"bf_lower", "bf_upper", "bf_trim", "bf_contains", "bf_join",
		"bf_len", "bf_at", "bf_includes", "bf_first", "bf_last",
		"bf_arr", "bf_map", "bf_merge", "bf_filter_truthy", "bf_ternary", "bf_truthy",
		"bf_keep_truthy", "bf_keep_falsy", "bf_keep_nonnil",
		"bf_every", "bf_some", "bf_filter", "bf_find", "bf_find_index", "bf_sort",
		"bf_sort_eval", "bf_reduce_eval", "bf_env",
		"bf_filter_eval", "bf_every_eval", "bf_some_eval",
		"bf_find_eval", "bf_find_index_eval", "bf_flat_map_eval",
		"bfComment", "bfTextStart", "bfTextEnd", "bfPortalHTML",
	}

	for _, name := range expectedFuncs {
		if _, ok := fm[name]; !ok {
			t.Errorf("FuncMap missing function: %s", name)
		}
	}
}

func TestEnv(t *testing.T) {
	env := Env("factor", 2, "label", "x")
	if env["factor"] != 2 || env["label"] != "x" {
		t.Fatalf("Env built wrong map: %v", env)
	}
	if got := Env(); len(got) != 0 {
		t.Fatalf("Env() with no pairs should be empty, got %v", got)
	}
	if got := Env("k"); len(got) != 0 {
		t.Fatalf("Env with a dangling key should drop it, got %v", got)
	}
	// A non-string key (only reachable by a malformed template call) is
	// skipped, not collapsed into an `env[""]` slot.
	if got := Env(42, "v", "real", 7); len(got) != 1 || got["real"] != 7 {
		t.Fatalf("Env should skip a non-string key, got %v", got)
	}
}

// TestMerge exercises `Merge` (`bf_merge` in the template FuncMap), the
// object-literal SPREAD counterpart to `Env`/`bf_map` (#2696 Step 2).
func TestMerge(t *testing.T) {
	// Later arguments win on a shared key (JS object-spread semantics).
	got := Merge(map[string]any{"id": "row-1", "done": false}, map[string]any{"done": true})
	if got["id"] != "row-1" || got["done"] != true {
		t.Fatalf("Merge should override 'done' from the later argument, got %v", got)
	}
	// A non-map argument (nil included — a JS null/undefined spread source)
	// is skipped rather than panicking or clobbering the accumulator.
	if got := Merge(nil, map[string]any{"a": 1}, "not a map", 42); len(got) != 1 || got["a"] != 1 {
		t.Fatalf("Merge should skip non-map arguments, got %v", got)
	}
	// Zero arguments → a non-nil empty map, same as Env().
	if got := Merge(); got == nil || len(got) != 0 {
		t.Fatalf("Merge() with no arguments should be a non-nil empty map, got %v", got)
	}
}

// End-to-end wiring of the #2018 evaluator-driven folds through the template
// FuncMap, driven by the exact JSON `serializeParsedExpr` emits for the callback
// body — proves the P1 path from template call (`bf_sort_eval` / `bf_reduce_eval`
// / `bf_env`) to result, including a captured free var in base_env.
func TestEvalTemplateFuncs(t *testing.T) {
	fm := FuncMap()
	items := []any{
		map[string]any{"price": 3.0},
		map[string]any{"price": 1.0},
		map[string]any{"price": 2.0},
	}

	// sort: a.price - b.price → ascending by price, no captures.
	cmp := mustJSON(t, nbin("-", nmem(nid("a"), "price"), nmem(nid("b"), "price")))
	sortTmpl := template.Must(template.New("s").Funcs(fm).Parse(
		`{{range bf_sort_eval .Items .Cmp "a" "b" bf_env}}{{.price}} {{end}}`))
	var sb strings.Builder
	if err := sortTmpl.Execute(&sb, map[string]any{"Items": items, "Cmp": cmp}); err != nil {
		t.Fatalf("sort tmpl: %v", err)
	}
	if got := sb.String(); got != "1 2 3 " {
		t.Fatalf("bf_sort_eval = %q, want %q", got, "1 2 3 ")
	}

	// reduce: acc + item.price, init 0 → sum 6.
	body := mustJSON(t, nbin("+", nid("acc"), nmem(nid("item"), "price")))
	redTmpl := template.Must(template.New("r").Funcs(fm).Parse(
		`{{bf_reduce_eval .Items .Body "acc" "item" 0.0 "left" bf_env}}`))
	sb.Reset()
	if err := redTmpl.Execute(&sb, map[string]any{"Items": items, "Body": body}); err != nil {
		t.Fatalf("reduce tmpl: %v", err)
	}
	if got := sb.String(); got != "6" {
		t.Fatalf("bf_reduce_eval = %q, want %q", got, "6")
	}

	// captured free var: comparator reads `factor` from base_env (bf_env).
	cmp2 := mustJSON(t, nbin("-",
		nbin("*", nmem(nid("a"), "price"), nid("factor")),
		nbin("*", nmem(nid("b"), "price"), nid("factor"))))
	capTmpl := template.Must(template.New("c").Funcs(fm).Parse(
		`{{range bf_sort_eval .Items .Cmp "a" "b" (bf_env "factor" .Factor)}}{{.price}} {{end}}`))
	sb.Reset()
	if err := capTmpl.Execute(&sb, map[string]any{"Items": items, "Cmp": cmp2, "Factor": 2.0}); err != nil {
		t.Fatalf("capture tmpl: %v", err)
	}
	if got := sb.String(); got != "1 2 3 " {
		t.Fatalf("bf_sort_eval w/ base_env = %q, want %q", got, "1 2 3 ")
	}
}

// SSR data is Go structs with capitalised fields, but a serialized callback
// body carries the JS field name (`x.id`). Verify the evaluator's field reader
// resolves it case-variantly against the struct field (ID) for both fold and
// sort — the path the real template render uses.
func TestEvalFoldSortOverStruct(t *testing.T) {
	type item struct{ ID int }
	items := []item{{ID: 10}, {ID: 5}, {ID: 7}}

	// reduce: acc + x.id, seed 0 → 22
	body := mustJSON(t, nbin("+", nid("acc"), nmem(nid("x"), "id")))
	if got := evalToNumber(FoldEval(items, body, "acc", "x", 0.0, "left", nil)); got != 22 {
		t.Fatalf("FoldEval over struct = %v, want 22", got)
	}

	// sort: a.id - b.id → ascending by ID
	cmp := mustJSON(t, nbin("-", nmem(nid("a"), "id"), nmem(nid("b"), "id")))
	sorted := SortEval(items, cmp, "a", "b", nil)
	got := make([]int, len(sorted))
	for i, s := range sorted {
		got[i] = s.(item).ID
	}
	if got[0] != 5 || got[1] != 7 || got[2] != 10 {
		t.Fatalf("SortEval over struct = %v, want [5 7 10]", got)
	}
}

// TestEvalFoldSortOverPascalKeyedMap reproduces the conformance render shape:
// an inline anonymous prop (`items: { duration: number }[]`) has no named Go
// struct, so the test harness emits `[]any{map[string]any{"Duration": 95}, …}`
// with PascalCase keys (test-render.ts goArrayLiteralFromArray, capitalizeKeys).
// The callback body carries the raw JS property (`t.duration`), so the map read
// must resolve `duration` → `Duration` case-insensitively — otherwise the field
// reads as null and the fold collapses to its seed (#2030 reduce-sum-field).
func TestEvalFoldSortOverPascalKeyedMap(t *testing.T) {
	items := []any{
		map[string]any{"Duration": 95.0},
		map[string]any{"Duration": 213.0},
		map[string]any{"Duration": 185.0},
	}

	// reduce: sum + t.duration, seed 0 → 493
	body := mustJSON(t, nbin("+", nid("sum"), nmem(nid("t"), "duration")))
	if got := evalToNumber(FoldEval(items, body, "sum", "t", 0.0, "left", nil)); got != 493 {
		t.Fatalf("FoldEval over PascalCase-keyed map = %v, want 493", got)
	}

	// sort: a.duration - b.duration → ascending
	cmp := mustJSON(t, nbin("-", nmem(nid("a"), "duration"), nmem(nid("b"), "duration")))
	sorted := SortEval(items, cmp, "a", "b", nil)
	got := make([]float64, len(sorted))
	for i, s := range sorted {
		got[i] = s.(map[string]any)["Duration"].(float64)
	}
	if got[0] != 95 || got[1] != 185 || got[2] != 213 {
		t.Fatalf("SortEval over PascalCase-keyed map = %v, want [95 185 213]", got)
	}
}

// =============================================================================
// Portal HTML Rendering Tests
// =============================================================================

func TestPortalHTML_Static(t *testing.T) {
	result := PortalHTML(nil, "<div>Hello</div>")
	expected := template.HTML("<div>Hello</div>")
	if result != expected {
		t.Errorf("PortalHTML static = %q, want %q", result, expected)
	}
}

func TestPortalHTML_Dynamic(t *testing.T) {
	data := struct {
		Name string
	}{Name: "World"}

	result := PortalHTML(data, "<div>Hello {{.Name}}</div>")
	expected := template.HTML("<div>Hello World</div>")
	if result != expected {
		t.Errorf("PortalHTML dynamic = %q, want %q", result, expected)
	}
}

func TestPortalHTML_Conditional(t *testing.T) {
	data := struct {
		Open bool
	}{Open: true}

	result := PortalHTML(data, `<div data-state="{{if .Open}}open{{else}}closed{{end}}"></div>`)
	expected := template.HTML(`<div data-state="open"></div>`)
	if result != expected {
		t.Errorf("PortalHTML conditional = %q, want %q", result, expected)
	}

	// Test with Open = false
	data.Open = false
	result = PortalHTML(data, `<div data-state="{{if .Open}}open{{else}}closed{{end}}"></div>`)
	expected = template.HTML(`<div data-state="closed"></div>`)
	if result != expected {
		t.Errorf("PortalHTML conditional (false) = %q, want %q", result, expected)
	}
}

func TestPortalHTML_InvalidTemplate(t *testing.T) {
	result := PortalHTML(nil, "{{.Unclosed")
	// Should return error comment instead of panicking
	if !contains(string(result), "bfPortalHTML error") {
		t.Errorf("PortalHTML invalid template should return error comment, got %q", result)
	}
}

// =============================================================================
// Portal Collection Tests
// =============================================================================

func TestNewPortalCollector(t *testing.T) {
	pc := NewPortalCollector()
	if pc == nil {
		t.Error("NewPortalCollector() returned nil")
	}
	if len(pc.portals) != 0 {
		t.Errorf("NewPortalCollector() should have empty portals, got %d", len(pc.portals))
	}
	if pc.counter != 0 {
		t.Errorf("NewPortalCollector() counter should be 0, got %d", pc.counter)
	}
}

func TestPortalCollector_Add(t *testing.T) {
	pc := NewPortalCollector()

	// Add first portal
	result := pc.Add("scope-1", "<div>Content 1</div>")
	if result != "" {
		t.Errorf("Add() should return empty string, got %q", result)
	}
	if len(pc.portals) != 1 {
		t.Errorf("After first Add(), portals count should be 1, got %d", len(pc.portals))
	}
	if pc.portals[0].ID != "bf-portal-1" {
		t.Errorf("First portal ID should be 'bf-portal-1', got %q", pc.portals[0].ID)
	}
	if pc.portals[0].OwnerID != "scope-1" {
		t.Errorf("First portal OwnerID should be 'scope-1', got %q", pc.portals[0].OwnerID)
	}

	// Add second portal
	pc.Add("scope-2", "<div>Content 2</div>")
	if len(pc.portals) != 2 {
		t.Errorf("After second Add(), portals count should be 2, got %d", len(pc.portals))
	}
	if pc.portals[1].ID != "bf-portal-2" {
		t.Errorf("Second portal ID should be 'bf-portal-2', got %q", pc.portals[1].ID)
	}
}

func TestPortalCollector_Render_Empty(t *testing.T) {
	pc := NewPortalCollector()
	result := pc.Render()
	if result != "" {
		t.Errorf("Render() on empty collector should return empty string, got %q", result)
	}
}

func TestPortalCollector_Render_Nil(t *testing.T) {
	var pc *PortalCollector
	result := pc.Render()
	if result != "" {
		t.Errorf("Render() on nil collector should return empty string, got %q", result)
	}
}

func TestPortalCollector_Render_Single(t *testing.T) {
	pc := NewPortalCollector()
	pc.Add("scope-abc", "<div>Portal Content</div>")

	result := string(pc.Render())
	expected := `<div bf-pi="bf-portal-1" bf-po="scope-abc"><div>Portal Content</div></div>` + "\n"
	if result != expected {
		t.Errorf("Render() = %q, want %q", result, expected)
	}
}

func TestPortalCollector_Render_Multiple(t *testing.T) {
	pc := NewPortalCollector()
	pc.Add("scope-1", "<div>Content 1</div>")
	pc.Add("scope-2", "<span>Content 2</span>")

	result := string(pc.Render())

	// Check that both portals are rendered
	if !contains(result, `bf-pi="bf-portal-1"`) {
		t.Error("Render() should contain first portal ID")
	}
	if !contains(result, `bf-pi="bf-portal-2"`) {
		t.Error("Render() should contain second portal ID")
	}
	if !contains(result, `bf-po="scope-1"`) {
		t.Error("Render() should contain first portal owner")
	}
	if !contains(result, `bf-po="scope-2"`) {
		t.Error("Render() should contain second portal owner")
	}
	if !contains(result, "<div>Content 1</div>") {
		t.Error("Render() should contain first portal content")
	}
	if !contains(result, "<span>Content 2</span>") {
		t.Error("Render() should contain second portal content")
	}
}

// helper function for string contains check
func contains(s, substr string) bool {
	return len(s) >= len(substr) && (s == substr || len(s) > 0 && containsHelper(s, substr))
}

// =============================================================================
// PortalCollector.AddElement / PropagatePortals (#3119)
// =============================================================================

func TestPortalCollector_AddElement(t *testing.T) {
	pc := NewPortalCollector()
	result := pc.AddElement(`<div bf-po="scope-1"></div>`)
	if result != "" {
		t.Errorf("AddElement() should return empty string, got %q", result)
	}
	if len(pc.elements) != 1 {
		t.Fatalf("After AddElement(), elements count should be 1, got %d", len(pc.elements))
	}
	// Unlike Add, no bf-pi/bf-po wrapper div — the caller already stamped
	// bf-po directly on the element's own tag.
	if string(pc.elements[0]) != `<div bf-po="scope-1"></div>` {
		t.Errorf("elements[0] = %q, want the content unchanged", pc.elements[0])
	}
}

func TestPortalCollector_AddElement_Nil(t *testing.T) {
	var pc *PortalCollector
	result := pc.AddElement("<div></div>")
	if result != "" {
		t.Errorf("AddElement() on nil collector should return empty string, got %q", result)
	}
}

func TestPortalCollector_Add_Nil(t *testing.T) {
	var pc *PortalCollector
	result := pc.Add("scope-1", "<div></div>")
	if result != "" {
		t.Errorf("Add() on nil collector should return empty string, got %q", result)
	}
}

// Render emits explicit <Portal> content wrapped (bf-pi/bf-po container
// div) AND ref-callback SSR-portal elements unwrapped, in one output.
func TestPortalCollector_Render_MixedAddAndAddElement(t *testing.T) {
	pc := NewPortalCollector()
	pc.Add("scope-1", "<div>Portal children</div>")
	pc.AddElement(`<div data-slot="dialog-content" bf-po="scope-2"></div>`)

	result := string(pc.Render())
	if !contains(result, `bf-pi="bf-portal-1" bf-po="scope-1"`) {
		t.Error("Render() should still wrap explicit <Portal> content in its bf-pi/bf-po div")
	}
	if !contains(result, `<div data-slot="dialog-content" bf-po="scope-2"></div>`) {
		t.Error("Render() should emit the AddElement entry UNWRAPPED, with its own bf-po intact")
	}
	// The AddElement entry must NOT also pick up an Add-style bf-pi
	// wrapper — that would double the bf-po attribute pattern and diverge
	// from what the client's createPortal stamps at hydrate time.
	if contains(result, `bf-pi="bf-portal-1" bf-po="scope-2"`) {
		t.Error("Render() must not wrap an AddElement entry in Add's bf-pi/bf-po container div")
	}
}

func TestPortalCollector_Render_ElementsOnly(t *testing.T) {
	pc := NewPortalCollector()
	pc.AddElement(`<div bf-po="scope-1">overlay</div>`)
	result := string(pc.Render())
	expected := `<div bf-po="scope-1">overlay</div>` + "\n"
	if result != expected {
		t.Errorf("Render() = %q, want %q", result, expected)
	}
}

// PropagatePortals must reach a portal-owning element nested TWO
// "use client" component boundaries below the page root (the shape
// DialogOverlay/DialogContent-inside-Dialog actually has) — not just a
// direct child, which single-level propagation (the pattern Scripts still
// uses) would miss entirely.
type grandchildProps struct {
	ScopeID string
	Scripts *ScriptCollector
	Portals *PortalCollector
}

type childProps struct {
	ScopeID    string
	Scripts    *ScriptCollector
	Portals    *PortalCollector
	Grandchild *grandchildProps
}

type rootPropsForPropagation struct {
	ScopeID string
	Scripts *ScriptCollector
	Portals *PortalCollector
	Child   *childProps
}

func TestPropagatePortals_ReachesGrandchild(t *testing.T) {
	root := &rootPropsForPropagation{
		ScopeID: "root",
		Child: &childProps{
			ScopeID:    "child",
			Grandchild: &grandchildProps{ScopeID: "grandchild"},
		},
	}
	collector := NewPortalCollector()

	PropagatePortals(root, collector)

	if root.Portals != collector {
		t.Error("PropagatePortals did not set the root's own Portals field")
	}
	if root.Child.Portals != collector {
		t.Error("PropagatePortals did not reach the direct child's Portals field")
	}
	if root.Child.Grandchild.Portals != collector {
		t.Error("PropagatePortals did not reach the GRANDCHILD's Portals field — single-level propagation regression (#3119)")
	}

	// The SAME collector instance everywhere — not three independently
	// allocated ones — is what lets an element collected two levels deep
	// reach the SAME outlet the page root's own template reads.
	if root.Portals != root.Child.Portals || root.Child.Portals != root.Child.Grandchild.Portals {
		t.Error("PropagatePortals should install the SAME collector instance at every level")
	}

	root.Child.Grandchild.Portals.AddElement(`<div bf-po="grandchild"></div>`)
	rendered := string(collector.Render())
	if !contains(rendered, `<div bf-po="grandchild"></div>`) {
		t.Errorf("an element added via the grandchild's Portals field should be visible through the SHARED collector's Render(); got %q", rendered)
	}
}

type childSliceItemProps struct {
	ScopeID string
	Scripts *ScriptCollector
	Portals *PortalCollector
}

type rootWithSliceProps struct {
	ScopeID string
	Scripts *ScriptCollector
	Portals *PortalCollector
	Items   []childSliceItemProps
}

func TestPropagatePortals_ReachesSliceChildren(t *testing.T) {
	root := &rootWithSliceProps{
		ScopeID: "root",
		Items:   []childSliceItemProps{{ScopeID: "item-0"}, {ScopeID: "item-1"}},
	}
	collector := NewPortalCollector()

	PropagatePortals(root, collector)

	for i, item := range root.Items {
		if item.Portals != collector {
			t.Errorf("Items[%d].Portals not propagated (got %v, want %v)", i, item.Portals, collector)
		}
	}
}

// =============================================================================
// Sort Tests
// =============================================================================

type sortItem struct {
	Name     string
	Priority int
	Price    float64
}

func TestSort_AscendingByInt(t *testing.T) {
	items := []sortItem{
		{Name: "C", Priority: 3},
		{Name: "A", Priority: 1},
		{Name: "B", Priority: 2},
	}

	result := Sort(items, "field", "Priority", "numeric", "asc")

	if len(result) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(result))
	}
	if result[0].(sortItem).Name != "A" {
		t.Errorf("Sort asc: first item = %v, want A", result[0].(sortItem).Name)
	}
	if result[1].(sortItem).Name != "B" {
		t.Errorf("Sort asc: second item = %v, want B", result[1].(sortItem).Name)
	}
	if result[2].(sortItem).Name != "C" {
		t.Errorf("Sort asc: third item = %v, want C", result[2].(sortItem).Name)
	}
}

func TestSort_DescendingByInt(t *testing.T) {
	items := []sortItem{
		{Name: "A", Priority: 1},
		{Name: "C", Priority: 3},
		{Name: "B", Priority: 2},
	}

	result := Sort(items, "field", "Priority", "numeric", "desc")

	if len(result) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(result))
	}
	if result[0].(sortItem).Name != "C" {
		t.Errorf("Sort desc: first item = %v, want C", result[0].(sortItem).Name)
	}
	if result[2].(sortItem).Name != "A" {
		t.Errorf("Sort desc: last item = %v, want A", result[2].(sortItem).Name)
	}
}

func TestSort_ByFloat(t *testing.T) {
	items := []sortItem{
		{Name: "Expensive", Price: 99.99},
		{Name: "Cheap", Price: 9.99},
		{Name: "Mid", Price: 49.99},
	}

	result := Sort(items, "field", "Price", "numeric", "asc")

	if len(result) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(result))
	}
	if result[0].(sortItem).Name != "Cheap" {
		t.Errorf("Sort by float asc: first = %v, want Cheap", result[0].(sortItem).Name)
	}
	if result[2].(sortItem).Name != "Expensive" {
		t.Errorf("Sort by float asc: last = %v, want Expensive", result[2].(sortItem).Name)
	}
}

func TestSort_EmptySlice(t *testing.T) {
	var items []sortItem
	result := Sort(items, "field", "Priority", "numeric", "asc")

	if result == nil {
		t.Error("Sort of empty slice should return empty slice, not nil")
	}
	if len(result) != 0 {
		t.Errorf("Sort of empty slice returned %d items, want 0", len(result))
	}
}

func TestSort_NilSlice(t *testing.T) {
	result := Sort(nil, "field", "Priority", "numeric", "asc")

	if result != nil {
		t.Errorf("Sort of nil should return nil, got %v", result)
	}
}

func TestSort_NonMutating(t *testing.T) {
	items := []sortItem{
		{Name: "C", Priority: 3},
		{Name: "A", Priority: 1},
		{Name: "B", Priority: 2},
	}

	Sort(items, "field", "Priority", "numeric", "asc")

	// Original slice should be unchanged
	if items[0].Name != "C" {
		t.Errorf("Sort mutated original: first = %v, want C", items[0].Name)
	}
}

// `(a, b) => a - b` on a primitive number array — the `keyKind=self`
// case introduced by #1448 Tier B. Pre-Tier-B `bf_sort` only handled
// struct-field comparisons.
func TestSort_PrimitiveNumeric(t *testing.T) {
	got := Sort([]int{3, 1, 2}, "self", "", "numeric", "asc")
	if len(got) != 3 || got[0] != 3-2 || got[1] != 2 || got[2] != 3 {
		// `got[0] != 3-2` is the literal 1; spelled as expression to
		// make the desc test below easy to read by symmetry.
		t.Errorf("Sort primitive numeric asc = %v, want [1 2 3]", got)
	}

	got = Sort([]int{1, 3, 2}, "self", "", "numeric", "desc")
	if len(got) != 3 || got[0] != 3 || got[1] != 2 || got[2] != 1 {
		t.Errorf("Sort primitive numeric desc = %v, want [3 2 1]", got)
	}
}

// `(a, b) => a.localeCompare(b)` (`compareType=string`).
func TestSort_PrimitiveString(t *testing.T) {
	got := Sort([]string{"charlie", "alice", "bob"}, "self", "", "string", "asc")
	if len(got) != 3 || got[0] != "alice" || got[1] != "bob" || got[2] != "charlie" {
		t.Errorf("Sort primitive string asc = %v, want [alice bob charlie]", got)
	}

	got = Sort([]string{"alice", "charlie", "bob"}, "self", "", "string", "desc")
	if len(got) != 3 || got[0] != "charlie" || got[1] != "bob" || got[2] != "alice" {
		t.Errorf("Sort primitive string desc = %v, want [charlie bob alice]", got)
	}
}

// `a.field.localeCompare(b.field)` — string compare on a struct field.
func TestSort_FieldString(t *testing.T) {
	items := []struct{ Name string }{{Name: "c"}, {Name: "a"}, {Name: "b"}}
	got := Sort(items, "field", "Name", "string", "asc")
	if len(got) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(got))
	}
	// `getFieldValue` extracts the `Name` field; cmp orders them.
	first := got[0].(struct{ Name string }).Name
	last := got[2].(struct{ Name string }).Name
	if first != "a" || last != "c" {
		t.Errorf("Sort field string asc = %v, want first=a last=c", got)
	}
}

// Multi-key (`||`-chain): a tie on the primary key falls through to
// the next. `(a,b) => a.Priority - b.Priority || a.Name.localeCompare(b.Name)`
// → two 4-string groups.
func TestSort_MultiKey_TieBreak(t *testing.T) {
	items := []sortItem{
		{Name: "b", Priority: 1},
		{Name: "a", Priority: 1},
		{Name: "c", Priority: 0},
	}
	got := Sort(items, "field", "Priority", "numeric", "asc", "field", "Name", "string", "asc")
	names := []string{got[0].(sortItem).Name, got[1].(sortItem).Name, got[2].(sortItem).Name}
	want := []string{"c", "a", "b"} // Priority 0 first; Priority-1 tie broken by Name asc
	for i := range want {
		if names[i] != want[i] {
			t.Errorf("multi-key sort = %v, want %v", names, want)
			break
		}
	}
}

// Multi-key with a descending secondary key: all primaries tie, so the
// secondary `Price desc` orders the result.
func TestSort_MultiKey_DescSecondary(t *testing.T) {
	items := []sortItem{
		{Name: "a", Priority: 1, Price: 10},
		{Name: "a", Priority: 1, Price: 30},
		{Name: "a", Priority: 1, Price: 20},
	}
	got := Sort(items, "field", "Name", "string", "asc", "field", "Price", "numeric", "desc")
	prices := []float64{got[0].(sortItem).Price, got[1].(sortItem).Price, got[2].(sortItem).Price}
	if prices[0] != 30 || prices[1] != 20 || prices[2] != 10 {
		t.Errorf("multi-key desc secondary = %v, want [30 20 10]", prices)
	}
}

// `compareType=auto` (relational-ternary lowering) on a numeric array:
// both keys parse as numbers → numeric compare.
func TestSort_Auto_Numeric(t *testing.T) {
	got := Sort([]int{3, 1, 2}, "self", "", "auto", "asc")
	if len(got) != 3 || got[0] != 1 || got[1] != 2 || got[2] != 3 {
		t.Errorf("auto numeric asc = %v, want [1 2 3]", got)
	}
}

// `auto` on non-numeric strings → lexical compare.
func TestSort_Auto_StringFallback(t *testing.T) {
	got := Sort([]string{"charlie", "alice", "bob"}, "self", "", "auto", "asc")
	if len(got) != 3 || got[0] != "alice" || got[1] != "bob" || got[2] != "charlie" {
		t.Errorf("auto string asc = %v, want [alice bob charlie]", got)
	}
}

// `auto` treats numeric strings as numbers (Go/Perl parity via
// `looks_like_number`): "10" sorts after "9", not lexically before it.
// Documented divergence from JS `<`/`>`, which compares these lexically.
func TestSort_Auto_NumericStringsCompareNumerically(t *testing.T) {
	got := Sort([]string{"10", "9", "100"}, "self", "", "auto", "asc")
	if len(got) != 3 || got[0] != "9" || got[1] != "10" || got[2] != "100" {
		t.Errorf("auto numeric-string asc = %v, want [9 10 100]", got)
	}
}

// (#1487) `bf_sort` is called with a PascalCase key name (the IR
// emits `bf_sort .Items "field" "Price" ...`), but user data flows
// in as a `map[string]any` whose keys may be either lowercase
// (JS-style — JSON.parse output, test-renderer top-level objects)
// or PascalCase (Go-side data, test-renderer nested-in-array
// objects). `getFieldValue`'s map fallback resolves both via a
// case-variant lookup.
func TestSort_FieldOnMapReceiver_PascalCaseKeys(t *testing.T) {
	items := []any{
		map[string]any{"Name": "c", "Price": 30},
		map[string]any{"Name": "a", "Price": 10},
		map[string]any{"Name": "b", "Price": 20},
	}
	got := Sort(items, "field", "Price", "numeric", "asc")
	if len(got) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(got))
	}
	firstPrice := got[0].(map[string]any)["Price"]
	lastPrice := got[2].(map[string]any)["Price"]
	if firstPrice != 10 || lastPrice != 30 {
		t.Errorf("Sort PascalCase map asc = %v, want first.Price=10 last.Price=30", got)
	}
}

func TestSort_FieldOnMapReceiver_LowercaseKeys(t *testing.T) {
	items := []any{
		map[string]any{"name": "c", "price": 30},
		map[string]any{"name": "a", "price": 10},
		map[string]any{"name": "b", "price": 20},
	}
	got := Sort(items, "field", "Price", "numeric", "asc")
	if len(got) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(got))
	}
	firstPrice := got[0].(map[string]any)["price"]
	lastPrice := got[2].(map[string]any)["price"]
	if firstPrice != 10 || lastPrice != 30 {
		t.Errorf("Sort lowercase map asc = %v, want first.price=10 last.price=30", got)
	}
}

// (#1489 review) `MapIndex(reflect.ValueOf(string))` panics on a
// `map[NamedString]V` because the dynamic key type doesn't match
// `string`. `getFieldValue` converts the lookup to the map's
// declared key type so JSON-decoded data with `type Key string`
// keys still resolves.
func TestSort_FieldOnMapReceiver_NamedStringKey(t *testing.T) {
	type Key string
	items := []any{
		map[Key]any{"price": 30, "name": "c"},
		map[Key]any{"price": 10, "name": "a"},
		map[Key]any{"price": 20, "name": "b"},
	}
	got := Sort(items, "field", "Price", "numeric", "asc")
	if len(got) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(got))
	}
	firstPrice := got[0].(map[Key]any)["price"]
	if firstPrice != 10 {
		t.Errorf("Sort named-key map asc first.price = %v, want 10", firstPrice)
	}
}

// (#1489 review) Nil interface entries inside `[]any` must not panic
// — `getFieldValue`'s IsNil guards keep a single bad row from taking
// the whole sort down.
func TestSort_FieldOnMapReceiver_TolerantToNilEntries(t *testing.T) {
	items := []any{
		map[string]any{"price": 30},
		nil,
		map[string]any{"price": 10},
	}
	got := Sort(items, "field", "Price", "numeric", "asc")
	if len(got) != 3 {
		t.Fatalf("Sort returned %d items, want 3", len(got))
	}
	// nil projects to 0 (toFloat64(nil)) and sorts to the front
	// alongside any other zero-keyed entries — the assertion here
	// is that we didn't panic, and the result length is preserved.
}

// (#2491) `getFieldValue` (`bf_get`) is a strict superset of the `index`
// builtin: it now dispatches on the receiver's reflected kind so a
// slice/array/string receiver resolves a NUMERIC `field` the same way
// `index` would, while a map/struct receiver still resolves a STRING
// `field` through the existing case-tolerant lookup. This is what lets
// `indexAccess` route every dynamic-key element access — including a
// genuine numeric loop index (`selected()[i]`) — through one accessor
// without a compile-time guess about which shape `field` will be.
func TestGetFieldValue_NonIntegralIndexIsNotFound(t *testing.T) {
	arr := []string{"row0", "row1", "row2"}
	// JS `arr[1.2]` is a property lookup (undefined), not index 1 —
	// truncating would diverge from every other adapter.
	if got := getFieldValue(arr, 1.2); got != Undefined {
		t.Errorf("getFieldValue(arr, 1.2) = %v, want undefined", got)
	}
	if got := getFieldValue(arr, float32(0.5)); got != Undefined {
		t.Errorf("getFieldValue(arr, 0.5) = %v, want undefined", got)
	}
	// An integral float still indexes, matching JS `arr[1.0]`.
	if got := getFieldValue(arr, 1.0); got != "row1" {
		t.Errorf("getFieldValue(arr, 1.0) = %v, want row1", got)
	}
	// A non-numeric string key is not an index either.
	if got := getFieldValue(arr, "not-numeric"); got != Undefined {
		t.Errorf("getFieldValue(arr, \"not-numeric\") = %v, want undefined", got)
	}
}

func TestGetFieldValue_SliceNumericIndex(t *testing.T) {
	items := []any{"row0", "row1", "row2"}
	if got := getFieldValue(items, 1); got != "row1" {
		t.Errorf("getFieldValue(slice, 1) = %v, want row1", got)
	}
	// A named int type (e.g. a loop-index variable of a distinct
	// underlying kind) must still resolve via `isIntLike`.
	if got := getFieldValue(items, int64(2)); got != "row2" {
		t.Errorf("getFieldValue(slice, int64(2)) = %v, want row2", got)
	}
}

func TestGetFieldValue_SliceIndexOutOfRange(t *testing.T) {
	items := []any{"row0", "row1"}
	if got := getFieldValue(items, 5); got != Undefined {
		t.Errorf("getFieldValue(slice, 5) = %v, want undefined", got)
	}
	if got := getFieldValue(items, -1); got != Undefined {
		t.Errorf("getFieldValue(slice, -1) = %v, want undefined", got)
	}
}

func TestGetFieldValue_ArrayNumericIndex(t *testing.T) {
	arr := [3]int{10, 20, 30}
	if got := getFieldValue(arr, 2); got != 30 {
		t.Errorf("getFieldValue(array, 2) = %v, want 30", got)
	}
}

func TestGetFieldValue_StringNumericIndex(t *testing.T) {
	if got := getFieldValue("hello", 1); got != "e" {
		t.Errorf("getFieldValue(string, 1) = %v, want e", got)
	}
	if got := getFieldValue("hello", 99); got != Undefined {
		t.Errorf("getFieldValue(string, 99) = %v, want undefined", got)
	}
}

// This is the direct regression for #2491: a `.map((tone) => ...)` row
// keyed PascalCase (`goFieldNameForKey`'s contract) accessed by a
// dynamic STRING key (the loop param's runtime value, `k = "a"`) must
// resolve case-tolerantly, same as a static `tone.a` would.
func TestGetFieldValue_MapDynamicStringKey(t *testing.T) {
	row := map[string]any{"ID": 1, "A": "row1-a", "B": "row1-b"}
	if got := getFieldValue(row, "a"); got != "row1-a" {
		t.Errorf(`getFieldValue(row, "a") = %v, want row1-a`, got)
	}
}

// `bf_get` / the callback index read (indexValue) never lowers a key: JS
// `{id: "present"}["ID"]` is undefined, so a JS-keyed map read with an
// upper-case variant of its key reads nil. It still tries the Go field
// spelling of a JS key (`a` → `A`) for a row map keyed by Go field names,
// and a struct still resolves a JS key to its exported field.
func TestIndexValue_MapKeyIsNotLowered(t *testing.T) {
	obj := map[string]any{"id": "present"}
	for _, k := range []string{"ID", "Id", "iD"} {
		if got := indexValue(obj, k); got != Undefined {
			t.Errorf("indexValue(obj, %q) = %v, want undefined", k, got)
		}
	}
	if got := indexValue(obj, "id"); got != "present" {
		t.Errorf(`indexValue(obj, "id") = %v, want present`, got)
	}
	row := map[string]any{"ID": 1, "A": "row1-a"}
	if got := indexValue(row, "a"); got != "row1-a" {
		t.Errorf(`indexValue(row, "a") = %v, want row1-a`, got)
	}
	type rowStruct struct{ ID int }
	if got := indexValue(rowStruct{ID: 7}, "id"); got != 7 {
		t.Errorf(`indexValue(struct, "id") = %v, want 7`, got)
	}
	if got := evalReadIndex(obj, "ID"); got != Undefined {
		t.Errorf(`evalReadIndex(obj, "ID") = %v, want undefined`, got)
	}
}

func TestGetFieldValue_NumericFieldAgainstMapReturnsNil(t *testing.T) {
	row := map[string]any{"A": "row1-a"}
	if got := getFieldValue(row, 0); got != Undefined {
		t.Errorf("getFieldValue(map, 0) = %v, want undefined", got)
	}
}

// =============================================================================
// JS-compat callees (#1188): bf_json / bf_string / bf_number /
// bf_floor / bf_ceil / bf_round / bf_replace.
// =============================================================================

func TestJSON(t *testing.T) {
	cases := []struct {
		name string
		in   any
		want string
	}{
		{"map", map[string]any{"a": 1}, `{"a":1}`},
		{"slice", []any{1, 2, 3}, `[1,2,3]`},
		{"string", "hi", `"hi"`},
		{"nil", nil, "null"},
		// JS-parity carve-out: top-level NaN / ±Inf → "null".
		{"NaN", math.NaN(), "null"},
		{"+Inf", math.Inf(1), "null"},
		{"-Inf", math.Inf(-1), "null"},
		// JS writes -0 as 0 at any depth; other numbers and strings
		// that merely contain "-0" keep their spelling.
		{"-0", math.Copysign(0, -1), "0"},
		{"-0 nested", []any{[]any{math.Copysign(0, -1)}, 1}, `[[0],1]`},
		{"-0 in map", map[string]any{"a": math.Copysign(0, -1)}, `{"a":0}`},
		{"-0 in struct", struct{ A float64 }{math.Copysign(0, -1)}, `{"A":0}`},
		{"-0.5", -0.5, "-0.5"},
		{"-10", -10.0, "-10"},
		{"-0 string", []any{"-0", `x\"-0`, math.Copysign(0, -1)}, `["-0","x\\\"-0",0]`},
		// NaN / ±Inf are null at any depth of a slice or map (#3787),
		// and finite floats take JS's spelling.
		{"-Inf nested", []any{math.Inf(-1), []any{math.NaN()}}, `[null,[null]]`},
		{"+Inf in map", map[string]any{"a": math.Inf(1)}, `{"a":null}`},
		{"Inf in []float64", []float64{math.Inf(1), -2}, `[null,-2]`},
		{"Inf in map of slices", map[string][]any{"a": {math.NaN(), 1.5}}, `{"a":[null,1.5]}`},
		{"exponents", []any{-4e-8, -4e20, -4e21, -1e-6, -1e-7}, `[-4e-8,-400000000000000000000,-4e+21,-0.000001,-1e-7]`},
		{"bytes", []byte("hi"), `"aGk="`},
	}
	for _, c := range cases {
		got, err := JSON(c.in)
		if err != nil {
			t.Errorf("JSON(%s) unexpected err: %v", c.name, err)
		}
		if got != c.want {
			t.Errorf("JSON(%s) = %v, want %v", c.name, got, c.want)
		}
	}
}

// A self-referencing container is a marshal error, as with
// `encoding/json` alone, not a stack overflow in the non-finite walk
// (#3787 review). The input is left as it was. The stack is bounded so
// a regression fails fast.
func TestJSONCyclicContainer(t *testing.T) {
	defer debug.SetMaxStack(debug.SetMaxStack(64 << 20))
	m := map[string]any{"n": math.Inf(1)}
	m["self"] = m
	s := make([]any, 2)
	s[0] = math.NaN()
	s[1] = s
	for name, in := range map[string]any{"map": m, "slice": s} {
		got, err := JSON(in)
		if err == nil || !strings.Contains(err.Error(), "encountered a cycle") {
			t.Errorf("JSON(cyclic %s) = %q, %v; want a cycle error", name, got, err)
		}
	}
	if !math.IsInf(m["n"].(float64), 1) || !math.IsNaN(s[0].(float64)) {
		t.Errorf("JSON mutated its cyclic input")
	}
	// A value reached twice without a cycle is not one.
	shared := []any{math.Inf(-1)}
	if got, err := JSON([]any{shared, shared}); err != nil || got != `[[null],[null]]` {
		t.Errorf("JSON(shared) = %q, %v", got, err)
	}
}

// A NaN / ±Inf float inside a struct is `null` too, where `encoding/json`
// alone refuses the whole value. The rebuilt struct keeps its fields'
// order, names and tags; a struct holding no such float is written by the
// encoder untouched, `omitempty` included.
// spelledFloat marshals itself through a pointer receiver, so the encoder
// calls it only on a value it can address.
type spelledFloat float64

func (f *spelledFloat) MarshalJSON() ([]byte, error) {
	return []byte(`"spelled"`), nil
}

// recursiveSlice is a named container type that contains itself.
type recursiveSlice []recursiveSlice

// mutualA and mutualB are container types that contain each other.
type (
	mutualA []mutualB
	mutualB []mutualA
	mutualM map[string]mutualS
	mutualS []mutualM
)

// TestJSONKeepsWhatTheEncoderAlreadyWrote pins that the non-finite walk
// changes nothing the encoder accepted before it existed: a recursive
// container type, and a pointer-receiver marshaler on an addressable value.
func TestJSONKeepsWhatTheEncoderAlreadyWrote(t *testing.T) {
	inf := math.Inf(1)
	type holder struct {
		Tree recursiveSlice
	}
	type spelled struct {
		Own   spelledFloat
		Plain float64
	}
	type outer struct {
		First spelled
		Rest  []spelled
	}
	cases := []struct {
		name string
		in   any
		want string
	}{
		{"recursive slice type in a struct", holder{recursiveSlice{}}, `{"Tree":[]}`},
		{"recursive slice type", recursiveSlice{{}}, `[[]]`},
		{"mutually recursive slice types", mutualA{}, `[]`},
		{"mutually recursive slice types, nested", mutualA{mutualB{mutualA{}}}, `[[[]]]`},
		{"mutually recursive types in a struct", struct{ T mutualA }{mutualA{{}}}, `{"T":[[]]}`},
		{"mutually recursive map and slice", mutualM{"a": mutualS{mutualM{}}}, `{"a":[{}]}`},
		{"recursive slice type in a map", map[string]any{"t": holder{recursiveSlice{}}}, `{"t":{"Tree":[]}}`},
		{"pointer-receiver marshaler behind a pointer", &spelled{spelledFloat(inf), 1}, `{"Own":"spelled","Plain":1}`},
		{"with a non-finite sibling", &spelled{spelledFloat(inf), inf}, `{"Own":"spelled","Plain":null}`},
		{"finite, with a non-finite sibling", &spelled{2, inf}, `{"Own":"spelled","Plain":null}`},
		{"in a slice element", []spelled{{spelledFloat(inf), inf}, {1, 1}}, `[{"Own":"spelled","Plain":null},{"Own":"spelled","Plain":1}]`},
		{"in the first field of a struct behind a pointer", &outer{spelled{spelledFloat(inf), inf}, []spelled{{1, inf}}},
			`{"First":{"Own":"spelled","Plain":null},"Rest":[{"Own":"spelled","Plain":null}]}`},
		{"in an array field of a struct behind a pointer", &struct{ Rows [2]spelled }{[2]spelled{{2, inf}, {3, 1}}},
			`{"Rows":[{"Own":"spelled","Plain":null},{"Own":"spelled","Plain":1}]}`},
		{"in a pointer to an array", &[1]spelled{{2, inf}}, `[{"Own":"spelled","Plain":null}]`},
		// Not addressable: the encoder reads the float, which is null in JS.
		{"by value", spelled{spelledFloat(inf), 1}, `{"Own":null,"Plain":1}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := JSON(tc.in)
			if err != nil {
				t.Fatalf("JSON(%#v): %v", tc.in, err)
			}
			if got != tc.want {
				t.Errorf("JSON(%#v) = %v, want %s", tc.in, got, tc.want)
			}
		})
	}
}

func TestJSONNonFiniteInStruct(t *testing.T) {
	type rng struct {
		Min float64 `json:"min"`
		Max float64 `json:"max"`
	}
	type tagged struct {
		Plain   float64
		Renamed float64 `json:"renamed,omitempty"`
		Zero    float64 `json:"zero,omitempty"`
		Skipped float64 `json:"-"`
		hidden  float64
		Label   string `json:"label,omitempty"`
		Empty   string `json:"empty,omitempty"`
	}
	type node struct {
		Value float64 `json:"value"`
		Next  *node   `json:"next,omitempty"`
	}
	inf, nan := math.Inf(1), math.NaN()
	cases := []struct {
		name string
		in   any
		want string
	}{
		{"struct", rng{0, inf}, `{"min":0,"max":null}`},
		{"finite struct", rng{0, 1.5}, `{"min":0,"max":1.5}`},
		{"pointer", &rng{math.Inf(-1), nan}, `{"min":null,"max":null}`},
		{"struct in map", map[string]any{"range": rng{0, inf}, "label": "load"}, `{"label":"load","range":{"min":0,"max":null}}`},
		{"struct in typed map", map[string]rng{"a": {0, inf}}, `{"a":{"min":0,"max":null}}`},
		{"struct in slice", []rng{{0, 1}, {nan, 2}}, `[{"min":0,"max":1},{"min":null,"max":2}]`},
		{"pointer in slice", []*rng{{0, inf}, nil}, `[{"min":0,"max":null},null]`},
		{"nested struct", struct {
			Range   rng       `json:"range"`
			Samples []float64 `json:"samples"`
		}{rng{0, inf}, []float64{1, nan}}, `{"range":{"min":0,"max":null},"samples":[1,null]}`},
		// The null field keeps its name and loses `omitempty`; the other
		// fields keep theirs, and `-` / unexported fields stay unwritten.
		{"tags", tagged{Plain: nan, Renamed: inf, Skipped: inf, hidden: inf, Label: "x"}, `{"Plain":null,"renamed":null,"label":"x"}`},
		{"tags, finite", tagged{Plain: 1, Skipped: inf, hidden: inf}, `{"Plain":1}`},
		{"linked", &node{inf, &node{2, nil}}, `{"value":null,"next":{"value":2}}`},
	}
	for _, c := range cases {
		got, err := JSON(c.in)
		if err != nil {
			t.Errorf("JSON(%s) unexpected err: %v", c.name, err)
		}
		if got != c.want {
			t.Errorf("JSON(%s) = %v, want %v", c.name, got, c.want)
		}
	}

	// The input is not mutated.
	in := &rng{0, inf}
	if _, err := JSON(in); err != nil || !math.IsInf(in.Max, 1) {
		t.Errorf("JSON mutated its struct input: %v, %v", in, err)
	}

	// A pointer cycle through a struct is the encoder's cycle error, not a
	// stack overflow.
	defer debug.SetMaxStack(debug.SetMaxStack(64 << 20))
	loop := &node{Value: inf}
	loop.Next = loop
	if got, err := JSON(loop); err == nil || !strings.Contains(err.Error(), "encountered a cycle") {
		t.Errorf("JSON(cyclic struct) = %q, %v; want a cycle error", got, err)
	}

	// A struct with an embedded field is not rebuilt: the encoder still
	// reports the float.
	type embedding struct {
		rng
		Extra float64
	}
	if got, err := JSON(embedding{rng{0, inf}, 1}); err == nil {
		t.Errorf("JSON(embedding) = %q, want the encoder's error", got)
	}
}

// The bf-p payload goes through the same encoding: a non-finite float in a
// struct-typed prop is `null`, not a render error.
func TestBfPropsAttrNullsNonFiniteStructMember(t *testing.T) {
	type rng struct {
		Min float64 `json:"min"`
		Max float64 `json:"max"`
	}
	type props struct {
		BfIsRoot      bool
		ScopeID       string
		BfCallerProps map[string]interface{}
	}
	p := props{BfIsRoot: true, ScopeID: "Gauge_x", BfCallerProps: map[string]interface{}{"range": rng{0, math.Inf(1)}, "ratio": math.NaN()}}
	got, err := BfPropsAttr(p)
	if err != nil {
		t.Fatalf("BfPropsAttr unexpected err: %v", err)
	}
	if want := `bf-p="{&#34;range&#34;:{&#34;min&#34;:0,&#34;max&#34;:null},&#34;ratio&#34;:null}"`; string(got) != want {
		t.Errorf("BfPropsAttr = %q, want %q", got, want)
	}
	comment, err := ScopeComment(p)
	if err != nil {
		t.Fatalf("ScopeComment unexpected err: %v", err)
	}
	if want := `<!--bf-scope:Gauge_x|{"range":{"min":0,"max":null},"ratio":null}-->`; string(comment) != want {
		t.Errorf("ScopeComment = %q, want %q", comment, want)
	}
}

func TestJSONPropagatesError(t *testing.T) {
	// Cyclic / unsupported values must surface as a real error so
	// `template.Execute` aborts loudly. Channels aren't marshallable.
	_, err := JSON(make(chan int))
	if err == nil {
		t.Errorf("JSON(chan) expected error, got nil")
	}
}

// Same loud-failure policy as `JSON`: any helper that serialises
// user-supplied data through `encoding/json` must propagate
// marshal errors so `template.Execute` aborts loudly instead of
// silently dropping content. Pre-fix, both helpers returned an
// empty value on error (the same #1187 silent-data-loss class
// `JSON` was changed to avoid).

func TestBfPropsAttrPropagatesError(t *testing.T) {
	// Use a struct whose root field is a chan to defeat marshalling
	// while still satisfying `getBoolField(props, "BfIsRoot")`.
	type bad struct {
		BfIsRoot bool
		Ch       chan int
	}
	_, err := BfPropsAttr(bad{BfIsRoot: true, Ch: make(chan int)})
	if err == nil {
		t.Errorf("BfPropsAttr(bad props) expected error, got nil")
	}
	// Non-root components must still succeed (bf-p is suppressed by design).
	got, err := BfPropsAttr(bad{BfIsRoot: false})
	if err != nil {
		t.Errorf("BfPropsAttr(non-root) unexpected err: %v", err)
	}
	if got != "" {
		t.Errorf("BfPropsAttr(non-root) = %q, want empty", got)
	}
}

// #2684: when props exposes a non-nil BfCallerProps map, BfPropsAttr must
// marshal THAT instead of the whole struct. An empty map still renders a
// literal `bf-p="{}"` (NOT an omitted attribute) — the reference (Hono)
// does the same for a root component with declared client-tracked props
// none of which the caller supplied (`JSON.stringify({x: undefined})`
// drops the key but still stringifies to "{}", it doesn't return
// `undefined` the way an ENTIRELY prop-less component's `{}` does).
func TestBfPropsAttrUsesCallerPropsSidecar(t *testing.T) {
	type withSidecar struct {
		BfIsRoot      bool
		Name          string      `json:"name"`
		X             interface{} `json:"x"`
		BfCallerProps map[string]interface{}
	}

	// Caller passed only "name" — the sidecar carries just that key, even
	// though the struct's own "X" field (a defaulted/zero value a template
	// would read) is also present with a real json tag.
	got, err := BfPropsAttr(withSidecar{
		BfIsRoot:      true,
		Name:          "Ada",
		X:             nil,
		BfCallerProps: map[string]interface{}{"name": "Ada"},
	})
	if err != nil {
		t.Fatalf("BfPropsAttr unexpected err: %v", err)
	}
	if got != `bf-p="{&#34;name&#34;:&#34;Ada&#34;}"` {
		t.Errorf("BfPropsAttr = %q, want the sidecar map only (no \"x\" key)", got)
	}

	// Empty sidecar (caller passed nothing hydration-relevant) → still a
	// real, present attribute with an empty object, matching Hono.
	got, err = BfPropsAttr(withSidecar{
		BfIsRoot:      true,
		BfCallerProps: map[string]interface{}{},
	})
	if err != nil {
		t.Fatalf("BfPropsAttr unexpected err: %v", err)
	}
	if got != `bf-p="{}"` {
		t.Errorf("BfPropsAttr(empty sidecar) = %q, want bf-p=\"{}\"", got)
	}

	// A struct with NO BfCallerProps field at all (hand-built Props value,
	// or code generated before this field existed) falls back to marshaling
	// the whole struct, unchanged from the pre-#2684 behavior.
	type noSidecar struct {
		BfIsRoot bool   `json:"-"`
		Name     string `json:"name"`
	}
	got, err = BfPropsAttr(noSidecar{BfIsRoot: true, Name: "Ada"})
	if err != nil {
		t.Fatalf("BfPropsAttr unexpected err: %v", err)
	}
	if got != `bf-p="{&#34;name&#34;:&#34;Ada&#34;}"` {
		t.Errorf("BfPropsAttr(no sidecar) = %q, want whole-struct marshal", got)
	}
}

func TestScopeCommentPropagatesError(t *testing.T) {
	type bad struct {
		BfIsRoot bool
		ScopeID  string
		Ch       chan int
	}
	_, err := ScopeComment(bad{BfIsRoot: true, ScopeID: "x", Ch: make(chan int)})
	if err == nil {
		t.Errorf("ScopeComment(bad props) expected error, got nil")
	}
	// Non-root case: no JSON marshal happens, so no error.
	if _, err := ScopeComment(bad{BfIsRoot: false, ScopeID: "x"}); err != nil {
		t.Errorf("ScopeComment(non-root) unexpected err: %v", err)
	}
}

// #2289: a fragment root has no wrapping element to bound the client's
// scope query, so the begin marker alone lets the range leak onto later
// siblings. ScopeCommentEnd must carry the SAME scope id ScopeComment used,
// with no `|h=`/`|m=`/props segment, so the client's exact-match boundary
// check (getCommentScopeBoundary) can close the range.
func TestScopeCommentEndMatchesBeginScopeID(t *testing.T) {
	type props struct {
		BfIsRoot bool
		ScopeID  string
	}
	p := props{BfIsRoot: true, ScopeID: "Wrapper_abc123"}

	begin, err := ScopeComment(p)
	if err != nil {
		t.Fatalf("ScopeComment: unexpected err: %v", err)
	}
	end := ScopeCommentEnd(p)

	wantEnd := template.HTML("<!--bf-/scope:Wrapper_abc123-->")
	if end != wantEnd {
		t.Errorf("ScopeCommentEnd = %q, want %q", end, wantEnd)
	}
	if !strings.HasPrefix(string(begin), "<!--bf-scope:Wrapper_abc123") {
		t.Errorf("ScopeComment = %q, want prefix bf-scope:Wrapper_abc123", begin)
	}
}

func TestScopeCommentEndChildComponent(t *testing.T) {
	// A child (non-root) fragment carries |h=/|m= on the BEGIN marker only
	// — ScopeCommentEnd never emits that segment, matching the Hono
	// wrapWithScopeComment reference (`bf-/scope:<scopeId>`, no host/mount).
	type props struct {
		BfIsRoot bool
		ScopeID  string
		BfParent string
		BfMount  string
	}
	p := props{BfIsRoot: false, ScopeID: "child_s1", BfParent: "Wrapper_abc123", BfMount: "s1"}

	end := ScopeCommentEnd(p)
	want := template.HTML("<!--bf-/scope:child_s1-->")
	if end != want {
		t.Errorf("ScopeCommentEnd = %q, want %q", end, want)
	}
}

func TestString(t *testing.T) {
	if got := String(42); got != "42" {
		t.Errorf("String(42) = %v, want 42", got)
	}
	if got := String("hi"); got != "hi" {
		t.Errorf("String(hi) = %v, want hi", got)
	}
	if got := String(true); got != "true" {
		t.Errorf("String(true) = %v, want true", got)
	}
	if got := String(nil); got != "" {
		t.Errorf("String(nil) = %q, want empty", got)
	}
}

func TestNumberStringJSNotation(t *testing.T) {
	for _, tt := range []struct {
		value float64
		want  string
	}{
		{1234567891.5, "1234567891.5"},
		{-1234567888.5, "-1234567888.5"},
		{1851851835, "1851851835"},
		{1e-6, "0.000001"}, {1e-7, "1e-7"},
		{1e20, "100000000000000000000"}, {1e21, "1e+21"},
		{math.Copysign(0, -1), "0"},
		{math.NaN(), "NaN"}, {math.Inf(1), "Infinity"}, {math.Inf(-1), "-Infinity"},
	} {
		if got := String(tt.value); got != tt.want {
			t.Errorf("String(%v) = %q, want %q", tt.value, got, tt.want)
		}
		if got := toString(tt.value); got != tt.want {
			t.Errorf("toString(%v) = %q, want %q", tt.value, got, tt.want)
		}
	}
}

func TestNumber(t *testing.T) {
	if got := Number("3.14"); got != 3.14 {
		t.Errorf("Number(3.14 string) = %v, want 3.14", got)
	}
	if got := Number(42); got != 42.0 {
		t.Errorf("Number(int 42) = %v, want 42", got)
	}
	if got := Number(true); got != 1.0 {
		t.Errorf("Number(true) = %v, want 1", got)
	}
	if got := Number(false); got != 0.0 {
		t.Errorf("Number(false) = %v, want 0", got)
	}
	// JS `Number("garbage")` and `Number(null)` both return NaN —
	// match that so chained primitives (e.g. `Math.floor`) stay
	// JS-compat.
	if got := Number("not a number"); !math.IsNaN(got) {
		t.Errorf("Number(garbage) = %v, want NaN", got)
	}
	if got := Number(nil); !math.IsNaN(got) {
		t.Errorf("Number(nil) = %v, want NaN", got)
	}
}

func TestFloor(t *testing.T) {
	if got := Floor(3.7); got != 3.0 {
		t.Errorf("Floor(3.7) = %v, want 3", got)
	}
	if got := Floor(-3.2); got != -4.0 {
		t.Errorf("Floor(-3.2) = %v, want -4", got)
	}
	if got := Floor("4.9"); got != 4.0 {
		t.Errorf("Floor(\"4.9\") = %v, want 4", got)
	}
}

func TestCeil(t *testing.T) {
	if got := Ceil(3.1); got != 4.0 {
		t.Errorf("Ceil(3.1) = %v, want 4", got)
	}
	if got := Ceil(-3.7); got != -3.0 {
		t.Errorf("Ceil(-3.7) = %v, want -3", got)
	}
}

func TestRound(t *testing.T) {
	if got := Round(3.5); got != 4.0 {
		t.Errorf("Round(3.5) = %v, want 4", got)
	}
	if got := Round(3.4); got != 3.0 {
		t.Errorf("Round(3.4) = %v, want 3", got)
	}
}

func containsHelper(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

func TestSpreadAttrs(t *testing.T) {
	tests := []struct {
		name string
		bag  any
		want template.HTMLAttr
	}{
		{"nil", nil, ""},
		{"empty", map[string]any{}, ""},
		{"non-map", "x", ""},
		{
			// A key that is not one attribute name to the HTML parser is
			// dropped in both emit branches (a string and a `true` value),
			// as the JS reference's `SAFE_ATTR_NAME` drops it; a valid key
			// beside it is kept.
			name: "unsafe attribute names dropped",
			bag: map[string]any{
				"id":                     "ok",
				"a b":                    "x",
				"x=y":                    "x",
				"x>y":                    true,
				"onload\"":               "x",
				"o'k":                    true,
				"a/b":                    "x",
				"a<b":                    "x",
				"a\tb":                   true,
				"a\u00a0b":               "x",
				"a\u2003b":               "x",
				"a\ufeffb":               true,
				"":                       "x",
				"hidden":                 true,
				"x onmouseover=alert(1)": "x",
			},
			want: `hidden id="ok"`,
		},
		{
			// U+0085 is no JS `\s`, so the reference keeps the key.
			name: "U+0085 kept as in JS",
			bag:  map[string]any{"a\u0085b": "x"},
			want: "a\u0085b=\"x\"",
		},
		{
			// A camelCase key's kebab-cased name is the one checked.
			name: "unsafe camelCase key dropped",
			bag:  map[string]any{"dataX Y": "x", "dataX": "ok"},
			want: `data-x="ok"`,
		},
		{
			name: "single string",
			bag:  map[string]any{"id": "a"},
			want: `id="a"`,
		},
		{
			name: "alphabetic order",
			bag:  map[string]any{"id": "a", "class": "on"},
			want: `class="on" id="a"`,
		},
		{
			name: "className → class remap",
			bag:  map[string]any{"className": "foo"},
			want: `class="foo"`,
		},
		{
			name: "htmlFor → for remap",
			bag:  map[string]any{"htmlFor": "x"},
			want: `for="x"`,
		},
		{
			name: "camelCase → kebab-case",
			bag:  map[string]any{"dataPriority": "high"},
			want: `data-priority="high"`,
		},
		{
			name: "SVG viewBox preserved",
			bag:  map[string]any{"viewBox": "0 0 10 10"},
			want: `viewBox="0 0 10 10"`,
		},
		{
			name: "event handler skipped",
			bag:  map[string]any{"onClick": "fn", "id": "a"},
			want: `id="a"`,
		},
		{
			name: "children skipped",
			bag:  map[string]any{"children": "x", "id": "a"},
			want: `id="a"`,
		},
		{
			// Parity with JS `spreadAttrs` — it doesn't filter `ref`,
			// so neither do we (#1411 review).
			name: "ref passes through (parity with JS spreadAttrs)",
			bag:  map[string]any{"ref": "x", "id": "a"},
			want: `id="a" ref="x"`,
		},
		{
			name: "nil value skipped",
			bag:  map[string]any{"a": nil, "b": "x"},
			want: `b="x"`,
		},
		{
			name: "false skipped",
			bag:  map[string]any{"hidden": false, "id": "a"},
			want: `id="a"`,
		},
		{
			name: "true → bare attribute",
			bag:  map[string]any{"hidden": true, "id": "a"},
			want: `hidden id="a"`,
		},
		{
			name: "HTML escape value",
			bag:  map[string]any{"title": `<b>"x"</b>`},
			want: `title="&lt;b&gt;&#34;x&#34;&lt;/b&gt;"`,
		},
		{
			name: "number stringified",
			bag:  map[string]any{"tabindex": 0},
			want: `tabindex="0"`,
		},
		{
			name: "style object lowered to CSS",
			bag:  map[string]any{"style": map[string]any{"backgroundColor": "red", "color": "white"}},
			want: `style="background-color:red;color:white"`,
		},
		{
			name: "style string passthrough",
			bag:  map[string]any{"style": "color:red"},
			want: `style="color:red"`,
		},
		// #1411 review parity tests — mirror JS `spreadAttrs` for
		// edge keys.
		{
			name: "leading-uppercase key emits leading dash (parity with JS)",
			bag:  map[string]any{"XData": "x"},
			want: `-x-data="x"`,
		},
		{
			name: "event handler with underscore third char skipped (parity with JS)",
			bag:  map[string]any{"on_custom": "fn", "id": "a"},
			want: `id="a"`,
		},
		{
			name: "event handler with digit third char skipped (parity with JS)",
			bag:  map[string]any{"on0": "fn", "id": "a"},
			want: `id="a"`,
		},
		{
			name: "on followed by lowercase letter NOT treated as event",
			bag:  map[string]any{"oncology": "x"},
			want: `oncology="x"`,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := SpreadAttrs(tt.bag)
			if got != tt.want {
				t.Errorf("SpreadAttrs(%v) = %q, want %q", tt.bag, got, tt.want)
			}
		})
	}
}

// TestJSKeys covers the loop-row Go-casing reversal (#2490): struct via
// json tag, map via the `capitalizeFieldName` inverse, and the end-to-end
// composition with `SpreadAttrs` that motivated the helper.
func TestJSKeys(t *testing.T) {
	t.Run("struct with json tags", func(t *testing.T) {
		type row struct {
			ID       string `json:"id"`
			Title    string `json:"title"`
			DataKind string `json:"data-kind"`
		}
		got := JSKeys(row{ID: "1", Title: "first", DataKind: "a"})
		want := map[string]any{"id": "1", "title": "first", "data-kind": "a"}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("JSKeys(struct) = %v, want %v", got, want)
		}
	})

	t.Run("struct without json tag falls back to un-cased field name", func(t *testing.T) {
		type row struct {
			ID    string
			Title string
		}
		got := JSKeys(row{ID: "1", Title: "first"})
		want := map[string]any{"id": "1", "title": "first"}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("JSKeys(struct, no tags) = %v, want %v", got, want)
		}
	})

	t.Run("initialism with trailing digits round-trips", func(t *testing.T) {
		// `capitalizeFieldName` maps the catalogued initialism `utf8` to
		// `UTF8`; the inverse must consume the digit run too, or it
		// decapitalizes to the wrong `uTF8`.
		got := JSKeys(map[string]any{"UTF8": "y", "ID": "1"})
		want := map[string]any{"utf8": "y", "id": "1"}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("JSKeys(map w/ UTF8) = %v, want %v", got, want)
		}
	})

	t.Run("map with Go-cased keys", func(t *testing.T) {
		got := JSKeys(map[string]any{"ID": "1", "Title": "first", "DataKind": "a"})
		want := map[string]any{"id": "1", "title": "first", "dataKind": "a"}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("JSKeys(map) = %v, want %v", got, want)
		}
	})

	t.Run("map with already-lowercase keys is unchanged", func(t *testing.T) {
		got := JSKeys(map[string]any{"id": "1", "data-kind": "a"})
		want := map[string]any{"id": "1", "data-kind": "a"}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("JSKeys(map, lowercase) = %v, want %v", got, want)
		}
	})

	t.Run("nil returns empty map", func(t *testing.T) {
		got := JSKeys(nil)
		if len(got) != 0 {
			t.Errorf("JSKeys(nil) = %v, want empty", got)
		}
	})

	t.Run("non-struct/non-map returns empty map", func(t *testing.T) {
		got := JSKeys("x")
		if len(got) != 0 {
			t.Errorf("JSKeys(string) = %v, want empty", got)
		}
	})

	t.Run("end-to-end composition with SpreadAttrs", func(t *testing.T) {
		bag := map[string]any{"ID": "1", "Title": "first", "DataKind": "a"}
		got := SpreadAttrs(JSKeys(bag))
		want := template.HTMLAttr(`data-kind="a" id="1" title="first"`)
		if got != want {
			t.Errorf("SpreadAttrs(JSKeys(bag)) = %q, want %q", got, want)
		}
	})
}

func TestStyleToCss(t *testing.T) {
	tests := []struct {
		name   string
		input  any
		want   string
		wantOk bool
	}{
		{"nil", nil, "", false},
		{"empty map", map[string]any{}, "", false},
		{"string passthrough", "color:red", "color:red", true},
		{
			name:   "camelCase keys",
			input:  map[string]any{"backgroundColor": "red"},
			want:   "background-color:red",
			wantOk: true,
		},
		{
			name:   "multiple keys sorted",
			input:  map[string]any{"color": "white", "backgroundColor": "red"},
			want:   "background-color:red;color:white",
			wantOk: true,
		},
		{
			name:   "nil value skipped",
			input:  map[string]any{"color": "red", "padding": nil},
			want:   "color:red",
			wantOk: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := StyleToCss(tt.input)
			if got != tt.want || ok != tt.wantOk {
				t.Errorf("StyleToCss(%v) = (%q, %v), want (%q, %v)", tt.input, got, ok, tt.want, tt.wantOk)
			}
		})
	}
}

// Regression for #1442 echo TodoApp repro: template execution errors
// (e.g. a non-existent field reference like `.Todo.Done` on a
// `{{range $_, $todo := .Todos}}` body, the old loop-var bug) used
// to be silently swallowed. ExecuteTemplate's return value was
// dropped, the partial output flushed as HTTP 200, and the user saw a
// truncated page with no error in the logs. `Render` now always
// surfaces the failure: a visible inline panel goes into the page,
// and a single line goes to stderr.
func TestRenderer_TemplateErrorSurfaces(t *testing.T) {
	// Template references a field the props struct doesn't define.
	tmpl, err := template.New("Broken").Funcs(FuncMap()).Parse(`<p>{{.Missing.Whatever}}</p>`)
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	r := &Renderer{
		templates: tmpl,
		layout: func(ctx *RenderContext) string {
			// Layout passes the component HTML through verbatim so the
			// test can assert on the rendered fragment directly.
			return string(ctx.ComponentHTML)
		},
	}
	type Props struct {
		ScopeID   string
		BfIsRoot  bool
		BfIsChild bool
	}
	out := r.Render(RenderOptions{ComponentName: "Broken", Props: &Props{}})
	if !strings.Contains(out, "Template error in") {
		t.Errorf("expected error panel in output, got:\n%s", out)
	}
	if !strings.Contains(out, "Broken") {
		t.Errorf("expected component name in error panel, got:\n%s", out)
	}
}

// --- Reduce (#1448 Tier C) ---------------------------------------------------

func TestReduce_SumField(t *testing.T) {
	items := []any{
		map[string]any{"duration": 95},
		map[string]any{"duration": 213},
		map[string]any{"duration": 185},
	}
	got := Reduce(items, "+", "field", "Duration", "numeric", "0", "left")
	if got != float64(493) {
		t.Errorf("Reduce sum field = %v, want 493", got)
	}
}

func TestReduce_SumSelf(t *testing.T) {
	got := Reduce([]any{10, 20, 30, 5}, "+", "self", "", "numeric", "0", "left")
	if got != float64(65) {
		t.Errorf("Reduce sum self = %v, want 65", got)
	}
}

func TestReduce_Product(t *testing.T) {
	items := []any{
		map[string]any{"qty": 2},
		map[string]any{"qty": 3},
		map[string]any{"qty": 4},
	}
	got := Reduce(items, "*", "field", "Qty", "numeric", "1", "left")
	if got != float64(24) {
		t.Errorf("Reduce product = %v, want 24", got)
	}
}

func TestReduce_Concat(t *testing.T) {
	items := []any{
		map[string]any{"label": "a"},
		map[string]any{"label": "b"},
		map[string]any{"label": "c"},
	}
	got := Reduce(items, "+", "field", "Label", "string", "", "left")
	if got != "abc" {
		t.Errorf("Reduce concat = %v, want abc", got)
	}
}

// Empty receiver returns the init unchanged — like JS reduce(fn, init).
func TestReduce_EmptyReturnsInit(t *testing.T) {
	if got := Reduce([]any{}, "*", "self", "", "numeric", "1", "left"); got != float64(1) {
		t.Errorf("Reduce empty product = %v, want 1", got)
	}
	if got := Reduce([]any{}, "+", "self", "", "string", "seed", "left"); got != "seed" {
		t.Errorf("Reduce empty concat = %v, want seed", got)
	}
}

// #1728 review: a Go-initialism field projects as an all-caps key
// (`id` → `ID`). JSON-decoded data is a `map[string]any` keyed by the
// lowercase JS name, so `getFieldValue` must fall back to the
// all-lowercase key to resolve it (the `decapitalize("ID")` = "iD"
// fallback alone would miss).
func TestReduce_InitialismFieldOnLowercaseMap(t *testing.T) {
	items := []any{
		map[string]any{"id": 10},
		map[string]any{"id": 20},
		map[string]any{"id": 30},
	}
	got := Reduce(items, "+", "field", "ID", "numeric", "0", "left")
	if got != float64(60) {
		t.Errorf("Reduce over initialism field on lowercase-keyed map = %v, want 60", got)
	}
}

// #1728 review: numeric-string keys ("5") must parse like Perl's
// `looks_like_number`, not coerce to 0 (plain toFloat64), so the two
// template adapters (Go + Mojo) stay byte-equal. Non-numeric strings
// fold as 0. (The JS / Hono path's `+` string-concatenates once an
// operand is a string, so numeric-string data diverges from CSR
// regardless — a documented limitation; genuine numbers agree on all
// three.)
func TestReduce_NumericStringKeysParse(t *testing.T) {
	items := []any{
		map[string]any{"n": "5"},
		map[string]any{"n": "10"},
		map[string]any{"n": 3},
	}
	if got := Reduce(items, "+", "field", "N", "numeric", "0", "left"); got != float64(18) {
		t.Errorf("Reduce over numeric-string keys = %v, want 18", got)
	}
	mixed := []any{"5", "x", 2}
	if got := Reduce(mixed, "+", "self", "", "numeric", "0", "left"); got != float64(7) {
		t.Errorf("Reduce mixed self = %v, want 7 (non-numeric → 0)", got)
	}
}

// reduceRight folds right-to-left. Only observable for string concat:
// [a,b,c] concatenated right-to-left from "" yields "cba". Numeric sums
// are commutative, so the direction doesn't change them.
func TestReduce_RightConcatReverses(t *testing.T) {
	items := []any{
		map[string]any{"label": "a"},
		map[string]any{"label": "b"},
		map[string]any{"label": "c"},
	}
	if got := Reduce(items, "+", "field", "Label", "string", "", "right"); got != "cba" {
		t.Errorf("reduceRight concat = %v, want cba", got)
	}
	// Numeric sum is identical left vs right.
	nums := []any{10, 20, 30, 5}
	if got := Reduce(nums, "+", "self", "", "numeric", "0", "right"); got != float64(65) {
		t.Errorf("reduceRight numeric sum = %v, want 65 (commutative)", got)
	}
}

// --- Scope ids are assigned by the render, from the position ----------------

// Render assigns every scope id, in a copy of the props it is given, before
// executing the template, so application code never mints or names one and a
// value reused for another render is placed afresh: a row of a slice is minted
// from its position (the index when it has no key), twice the same in two renders.
func TestRender_AssignsScopeIDs(t *testing.T) {
	type childProps struct {
		ScopeID   string
		Scripts   *ScriptCollector
		BfIsChild bool
		Label     string
	}
	type listProps struct {
		ScopeID  string
		Scripts  *ScriptCollector
		BfIsRoot bool
		Items    []childProps
	}

	tmpl := template.New("").Funcs(FuncMap())
	template.Must(tmpl.New("List").Parse(`{{range .Items}}<i bf-s="{{bfScopeAttr .}}">{{.Label}}</i>{{end}}`))

	r := NewRenderer(tmpl, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
	render := func() (string, *listProps) {
		props := &listProps{Items: []childProps{{Label: "a"}, {Label: "b"}}}
		return r.Render(RenderOptions{ComponentName: "List", Props: props}), props
	}
	out, props := render()

	ids := regexp.MustCompile(`bf-s="(child_[0-9a-z]{6})"`).FindAllStringSubmatch(out, -1)
	if len(ids) != 2 || ids[0][1] == ids[1][1] {
		t.Fatalf("expected two distinct child_ ids in output, got: %s", out)
	}
	if props.ScopeID != "" || props.Items[0].ScopeID != "" {
		t.Fatalf("expected Render to leave the caller's props untouched: %+v", props)
	}
	if again, _ := render(); again != out {
		t.Fatalf("two renders of one input differ:\n%s\n%s", out, again)
	}
}

// Query (`bf_query`)'s cross-backend behaviour — control flow plus form-encoding
// parity with the browser's URLSearchParams — lives in the shared golden helper
// vectors (TestHelperVectors, fn "query"), the same vectors the Perl backend
// runs. This direct test keeps a few representative cases for always-on coverage
// (the golden file is monorepo-only), including the slice-typed value path the
// JSON golden args can only exercise as []any (a compiled template passes a
// []string field).
func TestQuery(t *testing.T) {
	tests := []struct {
		name    string
		base    string
		triples []any
		want    string
	}{
		{"one included pair", "/", []any{true, "sort", "title"}, "/?sort=title"},
		{"order + overwrite at first position", "/blog", []any{true, "sort", "title", true, "tag", "go", true, "sort", "date"}, "/blog?sort=date&tag=go"},
		// formEscape (not url.QueryEscape): `~` → %7E, `*` kept, space → `+`.
		{"form-encode ~ * space", "/s", []any{true, "t", "a~b *c"}, "/s?t=a%7Eb+*c"},
		// An included-but-empty value is dropped (helper-side non-empty check,
		// matching the client / Perl).
		{"included-but-empty value is omitted", "/", []any{true, "tag", ""}, "/"},
		// Array value ([]string, the compiled-template type) appends each
		// non-empty member; an all-empty/empty array contributes nothing.
		{"[]string value appends members", "/l", []any{true, "tag", []string{"a", "b"}}, "/l?tag=a&tag=b"},
		{"empty members in a slice are skipped", "/l", []any{true, "tag", []string{"a", "", "b"}}, "/l?tag=a&tag=b"},
		{"empty slice contributes nothing", "/l", []any{true, "sort", "name", true, "tag", []string{}}, "/l?sort=name"},
	}
	for _, tt := range tests {
		if got := Query(tt.base, tt.triples...); got != tt.want {
			t.Errorf("%s: Query(%q, %v) = %q, want %q", tt.name, tt.base, tt.triples, got, tt.want)
		}
	}
}

// Attr (`bf_attr`, #2743) emits a whole `name="value"` attribute as
// template.HTMLAttr, HTML-escaping the value and nothing else — no URL
// normalization, no scheme filter.
func TestAttr(t *testing.T) {
	tests := []struct {
		name  string
		attr  string
		value any
		want  string
	}{
		{"markup value is HTML-escaped only", "href", `<b>&"'</b>`, `href="&lt;b&gt;&amp;&#34;&#39;&lt;/b&gt;"`},
		{"multibyte passes through untouched", "href", "日本語", `href="日本語"`},
		{"nil value renders empty", "href", nil, `href=""`},
		{"composition with Query preserves + for space, drops %-encoding", "href", Query("日本語", true, "q", "a b"), `href="日本語?q=a+b"`},
	}
	for _, tt := range tests {
		if got := string(Attr(tt.attr, tt.value)); got != tt.want {
			t.Errorf("%s: Attr(%q, %v) = %q, want %q", tt.name, tt.attr, tt.value, got, tt.want)
		}
	}
}

// TestAttr_BypassesContextualURLEscaper is the end-to-end assertion that
// `bf_attr` actually defeats html/template's URL-context auto-escaping
// (#2743) — not just that the Go function returns the right string in
// isolation, but that html/template doesn't re-escape it when the whole
// attribute is inserted via a real template execution. A `javascript:`
// scheme and an embedded `<z>` survive verbatim (HTML-escaped, never
// percent-encoded, never replaced with `#ZgotmplZ`).
func TestAttr_BypassesContextualURLEscaper(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`<a {{bf_attr "href" .U}}>x</a>`,
	))
	var buf strings.Builder
	if err := tmpl.Execute(&buf, struct{ U string }{U: "javascript:x?y=<z>"}); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	want := `<a href="javascript:x?y=&lt;z&gt;">x</a>`
	if got := buf.String(); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

// TestAttr_InsideIfOmitsAttribute (#2842) is the end-to-end assertion for the
// `undefined`-alternate omission shape's generated form,
// `{{if}}{{bf_attr …}}{{end}}`: html/template's context checker accepts it
// (the if-branch ends in attr-name state, the empty else-branch in tag state
// — they nudge-join), the attribute is emitted unescaped-by-URL-context when
// the condition holds, and omitted entirely when it doesn't.
func TestAttr_InsideIfOmitsAttribute(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`<a {{if .Ok}}{{bf_attr "href" (bf_query .B true "tag" .T)}}{{end}} class="x">x</a>`,
	))
	type data struct {
		Ok bool
		B  string
		T  string
	}
	var buf strings.Builder
	if err := tmpl.Execute(&buf, data{Ok: true, B: "日本語", T: "a b"}); err != nil {
		t.Fatalf("Execute (Ok=true): %v", err)
	}
	want := `<a href="日本語?tag=a+b" class="x">x</a>`
	if got := buf.String(); got != want {
		t.Errorf("Ok=true: got %q, want %q", got, want)
	}

	var buf2 strings.Builder
	if err := tmpl.Execute(&buf2, data{Ok: false, B: "日本語", T: "a b"}); err != nil {
		t.Fatalf("Execute (Ok=false): %v", err)
	}
	want2 := `<a  class="x">x</a>`
	if got := buf2.String(); got != want2 {
		t.Errorf("Ok=false: got %q, want %q", got, want2)
	}
}

// TestAttrName_ValueEscapedAsPlainText (#3309): a `data-on…` attribute whose
// name is a literal in the template is escaped as an event handler (a JS
// string literal); the same name supplied by `bf_attr_name` leaves the value
// plain HTML-escaped text for every value shape the compiler emits — a bare
// action, literal text interleaved with actions, an `{{if}}` whose branches
// contain JS-significant text (`'`), and an omission wrapper.
func TestAttrName_ValueEscapedAsPlainText(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`<div {{bf_attr_name "data-on"}}="{{.X}}" {{bf_attr_name "data-onload"}}="v-{{.X}}"` +
			` {{bf_attr_name "data-onset"}}="{{if .On}}it's{{else}}b{{end}}"` +
			`{{if ne .Y nil}} {{bf_attr_name "data-onclear"}}="{{.Y}}"{{end}} data-state="{{.X}}">x</div>`,
	))
	type data struct {
		X  string
		On bool
		Y  interface{}
	}
	var buf strings.Builder
	if err := tmpl.Execute(&buf, data{X: `a"b&c`, On: true}); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	want := `<div data-on="a&#34;b&amp;c" data-onload="v-a&#34;b&amp;c" data-onset="it's" data-state="a&#34;b&amp;c">x</div>`
	if got := buf.String(); got != want {
		t.Errorf("got %q, want %q", got, want)
	}

	var buf2 strings.Builder
	if err := tmpl.Execute(&buf2, data{X: "x", Y: "z"}); err != nil {
		t.Fatalf("Execute (Y set): %v", err)
	}
	want2 := `<div data-on="x" data-onload="v-x" data-onset="b" data-onclear="z" data-state="x">x</div>`
	if got := buf2.String(); got != want2 {
		t.Errorf("Y set: got %q, want %q", got, want2)
	}
}

// TestAttrName_NativeHandlerKeepsJSEscaping pins the boundary of the #3309
// bypass: the compiler emits a native handler attribute (`onclick`) with a
// LITERAL name, so html/template still escapes its value as a JS string and an
// untrusted value cannot become executable handler code. Only `data-on…`
// names go through bf_attr_name.
func TestAttrName_NativeHandlerKeepsJSEscaping(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`<button onclick="{{.P}}" {{bf_attr_name "data-on"}}="{{.P}}">x</button>`,
	))
	var buf strings.Builder
	if err := tmpl.Execute(&buf, struct{ P string }{P: "alert(document.domain)"}); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	want := `<button onclick="&#34;alert(document.domain)&#34;" data-on="alert(document.domain)">x</button>`
	if got := buf.String(); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

// TestAttrName_URLClassifiedDataAttrPlainText (#3326): a literal
// `data-src` / `data-url` / `data-style` name is escaped as a URL / CSS
// attribute (percent-normalized, `#ZgotmplZ` for a non-web scheme); the same
// name supplied by bf_attr_name keeps the value plain HTML-escaped text,
// while a real `href` keeps its URL escaping.
func TestAttrName_URLClassifiedDataAttrPlainText(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`<a href="{{.U}}" {{bf_attr_name "data-src"}}="{{.V}}" {{bf_attr_name "data-url"}}="{{.U}}"` +
			` {{bf_attr_name "data-style"}}="{{.Q}}" {{bf_attr_name "data-image-url"}}="/p/{{.V}}">x</a>`,
	))
	var buf strings.Builder
	if err := tmpl.Execute(&buf, struct{ U, V, Q string }{U: "javascript:x", V: "a b", Q: `q"&'<`}); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	want := `<a href="#ZgotmplZ" data-src="a b" data-url="javascript:x" data-style="q&#34;&amp;&#39;&lt;" data-image-url="/p/a b">x</a>`
	if got := buf.String(); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

// AsMap normalizes any string-keyed map kind held in an interface{} prop
// field into map[string]interface{} for object-valued context bindings, and
// returns nil for every "absent" shape so the generated `?? {}` fallback
// engages (#2111 review: a bare `.(map[string]interface{})` assertion
// silently dropped a caller-supplied map[string]string).
func TestAsMap(t *testing.T) {
	// Present values normalize (or pass through) with entries intact.
	direct := map[string]interface{}{"label": "Sales"}
	if got := AsMap(direct); len(got) != 1 || got["label"] != "Sales" {
		t.Errorf("AsMap(map[string]interface{}) = %v, want pass-through", got)
	}
	typed := map[string]string{"label": "Sales"}
	if got := AsMap(typed); len(got) != 1 || got["label"] != "Sales" {
		t.Errorf("AsMap(map[string]string) = %v, want converted map with entries", got)
	}
	type key string
	named := map[key]int{"n": 1}
	if got := AsMap(named); got != nil {
		// Non-plain-string key kinds are still reflect.String — verify they convert.
		if len(got) != 1 || got["n"] != 1 {
			t.Errorf("AsMap(map[named-string]int) = %v, want converted map", got)
		}
	} else {
		t.Errorf("AsMap(map[named-string]int) = nil, want converted map")
	}
	empty := map[string]interface{}{}
	if got := AsMap(empty); got == nil || len(got) != 0 {
		t.Errorf("AsMap(empty map) = %v, want present-but-empty map (not nil)", got)
	}

	// Absent shapes return nil so `?? {}` falls back.
	if got := AsMap(nil); got != nil {
		t.Errorf("AsMap(nil) = %v, want nil", got)
	}
	var typedNil map[string]string
	if got := AsMap(typedNil); got != nil {
		t.Errorf("AsMap(typed-nil map) = %v, want nil", got)
	}
	var ifaceNil map[string]interface{}
	if got := AsMap(ifaceNil); got != nil {
		t.Errorf("AsMap(typed-nil map[string]interface{}) = %v, want nil", got)
	}
	if got := AsMap("not a map"); got != nil {
		t.Errorf("AsMap(string) = %v, want nil", got)
	}
	if got := AsMap(map[int]string{1: "x"}); got != nil {
		t.Errorf("AsMap(int-keyed map) = %v, want nil", got)
	}
	ptr := &direct
	if got := AsMap(ptr); len(got) != 1 || got["label"] != "Sales" {
		t.Errorf("AsMap(*map[string]interface{}) = %v, want dereferenced map", got)
	}
}

// #2344: FormatDate resolves canonical IANA zone names through tzdata and
// ERRORS on anything unresolvable — the loud-not-silent replacement for the
// pre-#2344 normalize-to-UTC total function. The resolvable grid lives in
// the golden vectors (vectors_test.go); this pins the error side, which is
// outside the vector domain (spec/template-helpers.md JS-throws rule).
func TestFormatDateUnresolvableTZ(t *testing.T) {
	recv := "2024-01-01T23:00:00.000Z"
	for _, tz := range []string{"garbage", "Asia/Tokyoo", "+9:00", "+25:00", "asia/tokyo", "Local", ""} {
		if _, err := FormatDate(recv, "YYYY-MM-DD", tz, nil); err == nil {
			t.Errorf("FormatDate(tz=%q) = nil error, want unresolvable-timeZone error", tz)
		}
	}
	// The receiver contract precedes tz validation: a nil/unparseable
	// receiver renders '' without inspecting tz, on every backend.
	if s, err := FormatDate(nil, "YYYY-MM-DD", "garbage", nil); err != nil || s != "" {
		t.Errorf("FormatDate(nil recv, bad tz) = (%q, %v), want (\"\", nil)", s, err)
	}
	// Named-zone happy path (redundant with the vectors, but keeps this
	// file self-sufficient outside the monorepo checkout).
	if s, err := FormatDate(recv, "YYYY-MM-DD", "Asia/Tokyo", nil); err != nil || s != "2024-01-02" {
		t.Errorf("FormatDate(Asia/Tokyo) = (%q, %v), want (\"2024-01-02\", nil)", s, err)
	}
}

// #2445: bf_with_props is the props-argument sibling of bf_with_children —
// a child component nested inside a composite loop row shares ONE
// constructor-built Props instance across rows, so a prop that depends on
// the row is reapplied per row via this helper inside {{range}}.
func TestWithProps(t *testing.T) {
	type BadgeProps struct {
		ScopeID string
		Text    string
		Count   int
		Note    interface{}
	}

	t.Run("overrides a string field and leaves the original untouched", func(t *testing.T) {
		original := BadgeProps{ScopeID: "test_s0", Text: "one"}
		got, err := WithProps(original, "Text", "two")
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		copy, ok := got.(BadgeProps)
		if !ok {
			t.Fatalf("WithProps returned %T, want BadgeProps", got)
		}
		if copy.Text != "two" {
			t.Errorf("copy.Text = %q, want %q", copy.Text, "two")
		}
		if copy.ScopeID != "test_s0" {
			t.Errorf("copy.ScopeID = %q, want unchanged %q", copy.ScopeID, "test_s0")
		}
		if original.Text != "one" {
			t.Errorf("original.Text = %q, want unchanged %q (by-value semantics)", original.Text, "one")
		}
	})

	t.Run("overrides multiple fields, including a numeric one", func(t *testing.T) {
		got, err := WithProps(BadgeProps{}, "Text", "hi", "Count", 5)
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		copy := got.(BadgeProps)
		if copy.Text != "hi" || copy.Count != 5 {
			t.Errorf("WithProps(Text, Count) = %+v, want Text=hi Count=5", copy)
		}
	})

	t.Run("sets an interface-typed field", func(t *testing.T) {
		got, err := WithProps(BadgeProps{}, "Note", 42)
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		copy := got.(BadgeProps)
		if copy.Note != 42 {
			t.Errorf("copy.Note = %v, want 42", copy.Note)
		}
	})

	t.Run("nil value zeroes the field", func(t *testing.T) {
		got, err := WithProps(BadgeProps{Note: "was set"}, "Note", nil)
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		copy := got.(BadgeProps)
		if copy.Note != nil {
			t.Errorf("copy.Note = %v, want nil", copy.Note)
		}
	})

	t.Run("unknown field name passes through unchanged for that pair", func(t *testing.T) {
		original := BadgeProps{Text: "kept"}
		got, err := WithProps(original, "NoSuchField", "ignored")
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		copy := got.(BadgeProps)
		if copy.Text != "kept" {
			t.Errorf("copy.Text = %q, want unchanged %q", copy.Text, "kept")
		}
	})

	t.Run("odd key/value arity errors", func(t *testing.T) {
		if _, err := WithProps(BadgeProps{}, "Text"); err == nil {
			t.Error("WithProps with odd kv count: want error, got nil")
		}
	})

	t.Run("non-string field name errors", func(t *testing.T) {
		if _, err := WithProps(BadgeProps{}, 1, "x"); err == nil {
			t.Error("WithProps with non-string field name: want error, got nil")
		}
	})

	t.Run("non-struct props pass through unchanged", func(t *testing.T) {
		got, err := WithProps("not a struct", "Text", "x")
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		if got != "not a struct" {
			t.Errorf("WithProps(non-struct) = %v, want passthrough", got)
		}
	})

	t.Run("string-kind target covers template.HTML too", func(t *testing.T) {
		type HTMLProps struct {
			Body template.HTML
		}
		got, err := WithProps(HTMLProps{}, "Body", "<b>hi</b>")
		if err != nil {
			t.Fatalf("WithProps returned error: %v", err)
		}
		copy := got.(HTMLProps)
		if copy.Body != template.HTML("<b>hi</b>") {
			t.Errorf("copy.Body = %q, want %q", copy.Body, "<b>hi</b>")
		}
	})
}

// A loop row whose row component renders from its one slot instance takes a
// scope of its own per row: bf_row_scope mints it on a copy, from the slot
// scope and the row path.
func TestRowScope(t *testing.T) {
	type BadgeProps struct {
		ScopeID  string
		BfParent string
		Scopes   *ScopeSet
		Label    string
	}
	scopeID := regexp.MustCompile(`^Badge_[a-z0-9]{6}$`)
	row := func(key string) string { return RowPath("", key) }

	t.Run("mints a scope on a copy and leaves the instance untouched", func(t *testing.T) {
		slot := BadgeProps{ScopeID: "test_s0", BfParent: "test", Scopes: NewScopeSet(), Label: "a"}
		out, err := RowScope(slot, "Badge", row("a"))
		if err != nil {
			t.Fatal(err)
		}
		first := out.(BadgeProps)
		out, _ = RowScope(slot, "Badge", row("b"))
		second := out.(BadgeProps)
		if !scopeID.MatchString(first.ScopeID) || !scopeID.MatchString(second.ScopeID) {
			t.Errorf("ScopeIDs = %q, %q, want Badge_<6 lowercase alphanumerics>", first.ScopeID, second.ScopeID)
		}
		if first.ScopeID == second.ScopeID {
			t.Errorf("two rows share the scope %q", first.ScopeID)
		}
		if first.BfParent != "test" || first.Label != "a" {
			t.Errorf("copy = %+v, want the other fields unchanged", first)
		}
		if slot.ScopeID != "test_s0" {
			t.Errorf("slot.ScopeID = %q, want unchanged %q", slot.ScopeID, "test_s0")
		}
	})

	t.Run("the id is the position's: the slot scope and the row path", func(t *testing.T) {
		slot := BadgeProps{ScopeID: "test_s0", Scopes: NewScopeSet()}
		out, _ := RowScope(slot, "Badge", row("a"))
		want := NewScopeSet().Child("Badge", "", "test_s0", row("a"))
		if got := out.(BadgeProps).ScopeID; got != want {
			t.Errorf("ScopeID = %q, want %q", got, want)
		}
	})

	t.Run("accepts a pointer and returns the struct value", func(t *testing.T) {
		out, _ := RowScope(&BadgeProps{ScopeID: "test_s0", Scopes: NewScopeSet()}, "Badge", row("a"))
		got, ok := out.(BadgeProps)
		if !ok || !scopeID.MatchString(got.ScopeID) {
			t.Errorf("RowScope(pointer) = %#v, want a BadgeProps with a scope of its own", got)
		}
	})

	t.Run("returns a value without a string ScopeID field unchanged", func(t *testing.T) {
		type NoScope struct{ Label string }
		if got, _ := RowScope(NoScope{Label: "a"}, "Badge", ""); got != (NoScope{Label: "a"}) {
			t.Errorf("RowScope(struct without ScopeID) = %#v, want it unchanged", got)
		}
		if got, _ := RowScope("row", "Badge", ""); got != "row" {
			t.Errorf("RowScope(non-struct) = %#v, want it unchanged", got)
		}
	})
}

func TestWithBagEntry(t *testing.T) {
	type CardProps struct {
		ScopeID string
		Rest    map[string]interface{}
	}

	t.Run("sets a key on a nil rest map", func(t *testing.T) {
		got, err := WithBagEntry(CardProps{ScopeID: "test_s0"}, "Rest", "header", template.HTML("<b>hi</b>"))
		if err != nil {
			t.Fatalf("WithBagEntry returned error: %v", err)
		}
		copy := got.(CardProps)
		if copy.Rest["header"] != template.HTML("<b>hi</b>") {
			t.Errorf("copy.Rest[header] = %v, want <b>hi</b>", copy.Rest["header"])
		}
	})

	t.Run("adds a key to an existing map without mutating the original", func(t *testing.T) {
		original := CardProps{Rest: map[string]interface{}{"footer": "kept"}}
		got, err := WithBagEntry(original, "Rest", "header", "new")
		if err != nil {
			t.Fatalf("WithBagEntry returned error: %v", err)
		}
		copy := got.(CardProps)
		if copy.Rest["header"] != "new" {
			t.Errorf("copy.Rest[header] = %v, want new", copy.Rest["header"])
		}
		if copy.Rest["footer"] != "kept" {
			t.Errorf("copy.Rest[footer] = %v, want kept (sibling key preserved)", copy.Rest["footer"])
		}
		if _, ok := original.Rest["header"]; ok {
			t.Errorf("original.Rest gained %q — map was mutated in place, not cloned", "header")
		}
		if len(original.Rest) != 1 {
			t.Errorf("original.Rest = %v, want unchanged single-entry map", original.Rest)
		}
	})

	t.Run("nil value stores the map's zero element", func(t *testing.T) {
		got, err := WithBagEntry(CardProps{}, "Rest", "header", nil)
		if err != nil {
			t.Fatalf("WithBagEntry returned error: %v", err)
		}
		copy := got.(CardProps)
		if copy.Rest["header"] != nil {
			t.Errorf("copy.Rest[header] = %v, want nil", copy.Rest["header"])
		}
		if _, ok := copy.Rest["header"]; !ok {
			t.Error("copy.Rest missing the header key entirely, want a present nil entry")
		}
	})

	t.Run("missing field errors", func(t *testing.T) {
		if _, err := WithBagEntry(CardProps{}, "NoSuchField", "header", "x"); err == nil {
			t.Error("WithBagEntry with unknown bag field: want error, got nil")
		}
	})

	t.Run("non-map field errors", func(t *testing.T) {
		if _, err := WithBagEntry(CardProps{}, "ScopeID", "header", "x"); err == nil {
			t.Error("WithBagEntry targeting a non-map field: want error, got nil")
		}
	})

	t.Run("non-struct props pass through unchanged", func(t *testing.T) {
		got, err := WithBagEntry("not a struct", "Rest", "header", "x")
		if err != nil {
			t.Fatalf("WithBagEntry returned error: %v", err)
		}
		if got != "not a struct" {
			t.Errorf("WithBagEntry(non-struct) = %v, want passthrough", got)
		}
	})
}

// TestCompareJS (#3330): bf_eq / bf_ne / bf_lt / bf_le / bf_gt / bf_ge
// follow JS across Go numeric kinds instead of html/template's built-ins,
// which refuse a float64 against an int.
func TestCompareJS(t *testing.T) {
	type myInt int
	cases := []struct {
		name           string
		a, b           any
		eq, lt, le, gt bool
	}{
		{"float gt int", 1.5, 0, false, false, false, true},
		{"int lt float", 0, 1.5, false, true, true, false},
		{"negative float", -2.5, 0, false, true, true, false},
		{"int equals float", 3, 3.0, true, false, true, false},
		{"named int equals int", myInt(2), 2, true, false, true, false},
		{"uint vs int", uint(4), -1, false, false, false, true},
		{"strings by code unit", "b", "a", false, false, false, true},
		{"numeric string relational", "10", 9, false, false, false, true},
		{"numeric string never strict-equals a number", "3", 3, false, false, true, false},
		{"nil relational as 0", nil, 0, false, false, true, false},
		{"bool relational as number", true, 0, false, false, false, true},
		{"nil equals nil", nil, nil, true, false, true, false},
		{"non-numeric string is NaN", "abc", 1, false, false, false, false},
		// JS StringToNumber, shared with the evaluator: Go-only spellings are
		// NaN, an overflowing decimal literal is Infinity.
		{"underscore separator is NaN", "1_0", 1, false, false, false, false},
		{"hex float is NaN", "0x1p2", 1, false, false, false, false},
		{"inf spelling is NaN", "inf", 1, false, false, false, false},
		{"Infinity string", "Infinity", 1, false, false, false, true},
		{"overflowing decimal is Infinity", "1e1000", 1, false, false, false, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := Eq(c.a, c.b); got != c.eq {
				t.Errorf("Eq(%#v, %#v) = %v, want %v", c.a, c.b, got, c.eq)
			}
			if got := Ne(c.a, c.b); got != !c.eq {
				t.Errorf("Ne(%#v, %#v) = %v, want %v", c.a, c.b, got, !c.eq)
			}
			if got := Lt(c.a, c.b); got != c.lt {
				t.Errorf("Lt(%#v, %#v) = %v, want %v", c.a, c.b, got, c.lt)
			}
			if got := Le(c.a, c.b); got != c.le {
				t.Errorf("Le(%#v, %#v) = %v, want %v", c.a, c.b, got, c.le)
			}
			if got := Gt(c.a, c.b); got != c.gt {
				t.Errorf("Gt(%#v, %#v) = %v, want %v", c.a, c.b, got, c.gt)
			}
			ge := c.gt || (c.le && !c.lt)
			if got := Ge(c.a, c.b); got != ge {
				t.Errorf("Ge(%#v, %#v) = %v, want %v", c.a, c.b, got, ge)
			}
		})
	}

	t.Run("typed nil equals nil", func(t *testing.T) {
		type user struct{ Name string }
		var u *user
		var m map[string]any
		var sl []any
		for _, v := range []any{u, m, sl} {
			if !Eq(v, nil) || !Eq(nil, v) || Ne(v, nil) || Ne(nil, v) {
				t.Errorf("%T nil must equal nil in both operand orders", v)
			}
		}
		if Eq(&user{}, nil) || !Ne(&user{}, nil) {
			t.Error("a non-nil pointer must not equal nil")
		}
	})

	t.Run("typed nil in a template matches the builtin eq", func(t *testing.T) {
		type user struct{ Name string }
		tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
			`{{eq .U nil}}/{{bf_eq .U nil}}/{{bf_ne .U nil}}/{{bf_eq nil .U}}|` +
				`{{if bf_ne .U nil}}{{.U.Name}}{{else}}anon{{end}}`,
		))
		for _, c := range []struct {
			u    *user
			want string
		}{
			{nil, "true/true/false/true|anon"},
			{&user{Name: "ann"}, "false/false/true/false|ann"},
		} {
			var buf strings.Builder
			if err := tmpl.Execute(&buf, map[string]any{"U": c.u}); err != nil {
				t.Fatalf("Execute: %v", err)
			}
			if got := buf.String(); got != c.want {
				t.Errorf("got %q, want %q", got, c.want)
			}
		}
	})

	t.Run("NaN compares false and unequal", func(t *testing.T) {
		nan := math.NaN()
		if Eq(nan, nan) || Lt(nan, 1) || Gt(nan, 1) || Le(nan, nan) || Ge(nan, nan) || !Ne(nan, nan) {
			t.Error("NaN comparisons must follow JS")
		}
	})

	t.Run("executes in a template", func(t *testing.T) {
		tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
			`{{range .}}{{if bf_gt . 0}}+{{else}}-{{end}}{{if bf_eq (bf_mul . 2) 3}}={{end}}{{end}}`,
		))
		var buf strings.Builder
		if err := tmpl.Execute(&buf, []any{1.5, -2.5, 0, 3}); err != nil {
			t.Fatalf("Execute: %v", err)
		}
		if got, want := buf.String(), "+=--+"; got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	})
}

func TestCapitalizeUnderscorePrefix(t *testing.T) {
	for in, want := range map[string]string{
		"value":           "Value",
		"_value":          "X_value",
		"__bf_root_value": "X__bf_root_value",
	} {
		if got := capitalize(in); got != want {
			t.Errorf("capitalize(%q) = %q, want %q", in, got, want)
		}
	}
	type row struct{ X_value string }
	if got := getFieldValue(row{X_value: "one"}, capitalize("_value")); got != "one" {
		t.Errorf("getFieldValue(_value) = %v, want one", got)
	}
}

// TestLoopRowPortalCompanionDefine renders a loop-row `ref`-callback portal
// element the way the adapter emits it (#3420): collected from inside the
// `{{range}}` through `bf_tmpl` + `bf_portal_scope`, with the template set
// loaded like the integrations do (FuncMap and TemplateFuncMap registered
// before parsing).
func TestLoopRowPortalCompanionDefine(t *testing.T) {
	src := `{{define "Host"}}<ul>{{range $i, $r := .Rows}}<li>{{$.Portals.AddElement (bf_tmpl "Host__portal_0" (bf_portal_scope $ . "i" $i))}}</li>{{end}}</ul>{{end}}` +
		`{{define "Host__portal_0"}}{{$__bfRoot := index . "root"}}{{$i := index . "i"}}{{range index . "dot"}}<b title="{{$__bfRoot.Prefix}}">{{$i}}:{{.}}</b>{{end}}{{end}}`
	root := template.New("").Funcs(FuncMap())
	root.Funcs(TemplateFuncMap(root))
	template.Must(root.Parse(src))

	portals := NewPortalCollector()
	data := struct {
		Rows    []interface{}
		Prefix  string
		Portals *PortalCollector
	}{Rows: []interface{}{0, "b"}, Prefix: "p", Portals: portals}
	var buf bytes.Buffer
	if err := root.ExecuteTemplate(&buf, "Host", data); err != nil {
		t.Fatal(err)
	}
	if got, want := buf.String(), "<ul><li></li><li></li></ul>"; got != want {
		t.Errorf("rows = %q, want %q", got, want)
	}
	if got, want := string(portals.Render()), `<b title="p">0:0</b>`+"\n"+`<b title="p">1:b</b>`+"\n"; got != want {
		t.Errorf("outlet = %q, want %q", got, want)
	}
}

// String receivers of the index-method helpers (#3613) count UTF-16 code
// units, like JS: a BMP character ('本') is one unit, an astral one ('😀')
// is two. Before #3613 `IndexOf` / `LastIndexOf` / `At` returned -1 / -1 /
// nil for every string, and the `position` of `StartsWith` / `EndsWith`
// was a byte offset.
func TestIndexMethods_StringReceiverUTF16(t *testing.T) {
	intCases := []struct {
		name string
		got  int
		want int
	}{
		{"indexOf ascii", IndexOf("banana", "an"), 1},
		{"indexOf bmp", IndexOf("日本語", "本"), 1},
		{"indexOf astral counts two units", IndexOf("a😀b", "b"), 3},
		{"indexOf astral needle", IndexOf("a😀b", "😀"), 1},
		{"indexOf missing", IndexOf("abc", "z"), -1},
		{"indexOf empty needle", IndexOf("abc", ""), 0},
		{"indexOf needle longer than receiver", IndexOf("ab", "abc"), -1},
		{"indexOf empty receiver and needle", IndexOf("", ""), 0},
		{"indexOf stringifies the needle", IndexOf("v=42", 42), 2},
		{"lastIndexOf ascii", LastIndexOf("banana", "an"), 3},
		{"lastIndexOf bmp", LastIndexOf("日本語本", "本"), 3},
		{"lastIndexOf astral", LastIndexOf("a😀b😀", "😀"), 4},
		{"lastIndexOf missing", LastIndexOf("abc", "z"), -1},
		{"lastIndexOf empty needle", LastIndexOf("abc", ""), 3},
		{"lastIndexOf overlapping matches", LastIndexOf("aaa", "aa"), 1},
		{"lastIndexOf needle longer than receiver", LastIndexOf("ab", "abc"), -1},
	}
	for _, c := range intCases {
		if c.got != c.want {
			t.Errorf("%s: got %d, want %d", c.name, c.got, c.want)
		}
	}

	atCases := []struct {
		recv  string
		index int
		want  any
	}{
		{"banana", -1, "a"},
		{"日本語", -1, "語"},
		{"日本語", 1, "本"},
		{"a😀b", -1, "b"},
		{"a😀b", 3, "b"},
		{"a😀b", 0, "a"},
		{"abc", 3, Undefined},
		{"abc", -4, Undefined},
		{"", 0, Undefined},
		// Half of a surrogate pair: JS returns a lone surrogate, which a
		// Go string can't carry, so U+FFFD stands in (pinned divergence,
		// limitation `string-at-lone-surrogate`).
		{"a😀b", 1, "\uFFFD"},
		{"a😀b", 2, "\uFFFD"},
	}
	for _, c := range atCases {
		if got := At(c.recv, c.index); got != c.want {
			t.Errorf("At(%q, %d) = %#v, want %#v", c.recv, c.index, got, c.want)
		}
	}
	// Non-finite and fractional indices follow ToIntegerOrInfinity: NaN is
	// 0, ±Infinity is out of range, fractions truncate toward zero.
	nonFinite := []struct {
		index any
		want  any
	}{
		{math.NaN(), "a"},
		{math.Inf(1), Undefined},
		{math.Inf(-1), Undefined},
		{1.9, "b"},
		{-1.5, "c"},
	}
	for _, c := range nonFinite {
		if got := At("abc", c.index); got != c.want {
			t.Errorf("At(abc, %v) = %#v, want %#v", c.index, got, c.want)
		}
	}
	if !StartsWith("abc", "a", math.NaN()) || !StartsWith("abc", "", math.Inf(1)) || EndsWith("abc", "c", math.NaN()) || !EndsWith("abc", "c", math.Inf(1)) {
		t.Error("StartsWith / EndsWith must read a non-finite position as ToIntegerOrInfinity")
	}

	boolCases := []struct {
		name string
		got  bool
		want bool
	}{
		{"startsWith bmp position", StartsWith("日本語", "本", 1), true},
		{"startsWith astral position after pair", StartsWith("a😀b", "b", 3), true},
		{"startsWith astral position at pair", StartsWith("a😀b", "😀", 1), true},
		{"startsWith astral position inside pair", StartsWith("a😀b", "b", 2), false},
		{"endsWith bmp endPosition", EndsWith("日本語", "本", 2), true},
		{"endsWith astral endPosition", EndsWith("a😀b", "😀", 3), true},
		{"endsWith astral endPosition inside pair", EndsWith("a😀b", "a", 2), false},
		{"includes bmp", Includes("日本語", "本"), true},
		{"includes astral", Includes("a😀b", "😀"), true},
	}
	for _, c := range boolCases {
		if c.got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, c.got, c.want)
		}
	}
}

// A value-position JS `l || r` / `l && r` lowers to
// `index (or (bf_keep_truthy l) (bf_arr r)) 0` /
// `index (or (bf_keep_falsy l) (bf_arr r)) 0` (#3824): each operand appears
// once, the operand JS yields comes back (a falsy `l` included), and `r` is
// not evaluated when `l` decides the result.
func TestKeepTruthyFalsyLogicalValue(t *testing.T) {
	fm := FuncMap()
	fm["boom"] = func() (any, error) { panic("r evaluated after the short circuit") }
	render := func(src string, data map[string]any) string {
		t.Helper()
		var buf bytes.Buffer
		tmpl := template.Must(template.New("t").Funcs(fm).Parse(src))
		if err := tmpl.Execute(&buf, data); err != nil {
			t.Fatalf("%s: %v", src, err)
		}
		return buf.String()
	}
	or := func(l, r string) string { return "(index (or (bf_keep_truthy " + l + ") (bf_arr " + r + ")) 0)" }
	and := func(l, r string) string { return "(index (or (bf_keep_falsy " + l + ") (bf_arr " + r + ")) 0)" }
	data := map[string]any{"Zero": 0, "Empty": "", "Nil": nil, "S": "s", "Arr": []any{}, "NaN": math.NaN()}
	cases := []struct{ src, want string }{
		// `||` returns the first JS-truthy operand, else the last one.
		{"{{bf_text " + or(".Zero", ".S") + "}}", "s"},
		{"{{bf_text " + or(".S", "boom") + "}}", "s"},
		// An empty slice is JS-truthy (Go's own `or` would skip it).
		{"{{bf_text (bf_len " + or(".Arr", ".S") + ")}}", "0"},
		{"{{bf_text " + or(".NaN", ".S") + "}}", "s"},
		{"{{bf_text " + or(".Nil", ".Empty") + "}}|", "|"},
		// `&&` returns its falsy left operand itself, without evaluating `r`.
		{"{{bf_text " + and(".Zero", "boom") + "}}", "0"},
		{"{{bf_text " + and(".Empty", "boom") + "}}|", "|"},
		{"{{bf_text " + and(".S", ".Zero") + "}}", "0"},
		// Nested: `(0 || '') || 's'` and `('s' && 0) || 's'`.
		{"{{bf_text " + or(or(".Zero", ".Empty"), ".S") + "}}", "s"},
		{"{{bf_text " + or(and(".S", ".Zero"), ".S") + "}}", "s"},
		{"{{bf_text " + and(or(".Zero", ".Nil"), "boom") + "}}|", "|"},
	}
	for _, c := range cases {
		if got := render(c.src, data); got != c.want {
			t.Errorf("%s = %q, want %q", c.src, got, c.want)
		}
	}
	if got := KeepTruthy(0); len(got) != 0 {
		t.Errorf("KeepTruthy(0) = %v, want empty", got)
	}
	if got := KeepFalsy(0); len(got) != 1 || got[0] != 0 {
		t.Errorf("KeepFalsy(0) = %v, want [0]", got)
	}
}

// A value-position JS `l ?? r` lowers to
// `index (or (bf_keep_nonnil l) (bf_arr r)) 0` (#3824 step 7): only a nil
// `l` falls through, a present `false` / `0` / `""` / NaN / `[]` is kept,
// and `r` is not evaluated when `l` is not nil.
func TestKeepNonNilNullishValue(t *testing.T) {
	fm := FuncMap()
	fm["boom"] = func() (any, error) { panic("r evaluated after the short circuit") }
	render := func(src string, data map[string]any) string {
		t.Helper()
		var buf bytes.Buffer
		tmpl := template.Must(template.New("t").Funcs(fm).Parse(src))
		if err := tmpl.Execute(&buf, data); err != nil {
			t.Fatalf("%s: %v", src, err)
		}
		return buf.String()
	}
	nullish := func(l, r string) string { return "(index (or (bf_keep_nonnil " + l + ") (bf_arr " + r + ")) 0)" }
	var nilSlice []any
	data := map[string]any{
		"False": false, "Zero": 0, "Empty": "", "NaN": math.NaN(), "Arr": []any{},
		"Nil": nil, "NilSlice": nilSlice, "S": "s",
	}
	cases := []struct{ src, want string }{
		{"{{bf_text " + nullish(".False", "boom") + "}}", "false"},
		{"{{bf_text " + nullish(".Zero", "boom") + "}}", "0"},
		{"{{bf_text " + nullish(".Empty", "boom") + "}}|", "|"},
		{"{{bf_text " + nullish(".NaN", "boom") + "}}", "NaN"},
		{"{{bf_text (bf_len " + nullish(".Arr", "boom") + ")}}", "0"},
		{"{{bf_text " + nullish(".Nil", ".S") + "}}", "s"},
		{"{{bf_text " + nullish(".NilSlice", ".S") + "}}", "s"},
		{"{{bf_text " + nullish(".Missing", ".S") + "}}", "s"},
		// A nil right operand is the result: `null ?? null` is null.
		{"{{bf_text " + nullish(".Nil", ".Nil") + "}}|", "|"},
		// Chains: `null ?? undefined ?? 0 ?? boom` stops at `0`.
		{"{{bf_text " + nullish(nullish(nullish(".Nil", ".Missing"), ".Zero"), "boom") + "}}", "0"},
	}
	for _, c := range cases {
		if got := render(c.src, data); got != c.want {
			t.Errorf("%s = %q, want %q", c.src, got, c.want)
		}
	}
}

// A compound `??` left operand reads a leaf Go stores as a concrete zero
// (an omitted alias-typed prop) as nil with `or x nil`, and the whole left
// operand is nil-tested once (#3824 step 7). This is the exact template the
// adapter emits for `(props.flag ? 'ok' : props.tone) ?? JSON.stringify(props.config)`
// and `(props.flag && props.tone) ?? 'fb'` (pinned in go-template-adapter.test.ts):
// the fallback is evaluated once when the selected value is nil and never
// when it is present, and a present `false` from `&&` is kept.
func TestAbsentAsNilCompoundNullishLeft(t *testing.T) {
	const ternary = `{{bf_text (index (or (bf_keep_nonnil (bf_ternary (bf_truthy .Flag) "ok" (or .Tone nil))) (bf_arr (bf_json .Config))) 0)}}`
	const and = `{{bf_to_string (index (or (bf_keep_nonnil (index (or (bf_keep_falsy .Flag) (bf_arr (or .Tone nil))) 0)) (bf_arr "fb")) 0)}}`
	calls := 0
	fm := FuncMap()
	fm["bf_json"] = func(v any) (any, error) {
		calls++
		return JSON(v)
	}
	render := func(src string, data map[string]any) string {
		t.Helper()
		var buf bytes.Buffer
		tmpl := template.Must(template.New("t").Funcs(fm).Parse(src))
		if err := tmpl.Execute(&buf, data); err != nil {
			t.Fatalf("%s: %v", src, err)
		}
		return buf.String()
	}
	config := map[string]any{"a": 1}
	cases := []struct {
		name, src string
		data      map[string]any
		want      string
		calls     int
	}{
		{"ternary picks a present literal", ternary, map[string]any{"Flag": true, "Tone": "", "Config": config}, "ok", 0},
		{"ternary picks a present alias prop", ternary, map[string]any{"Flag": false, "Tone": "warm", "Config": config}, "warm", 0},
		{"ternary picks an omitted alias prop", ternary, map[string]any{"Flag": false, "Tone": "", "Config": config}, `{&#34;a&#34;:1}`, 1},
		{"&& yields a present false", and, map[string]any{"Flag": false, "Tone": "warm"}, "false", 0},
		{"&& yields its right side", and, map[string]any{"Flag": true, "Tone": "cool"}, "cool", 0},
		{"&& yields an omitted alias prop", and, map[string]any{"Flag": true, "Tone": ""}, "fb", 0},
		{"&& yields an omitted flag", and, map[string]any{"Flag": nil, "Tone": "warm"}, "fb", 0},
	}
	for _, c := range cases {
		calls = 0
		if got := render(c.src, c.data); got != c.want || calls != c.calls {
			t.Errorf("%s: got %q with %d fallback calls, want %q with %d", c.name, got, calls, c.want, c.calls)
		}
	}
}

// TestRawTextLiteral_PrintsAsWritten pins #3967: the literal text of a
// <style> / <script> holding `{{` prints unchanged when typed for the context
// html/template reads at the start of the element body, where a `{{"{"}}`
// guard would print `ZgotmplZ` (CSS) or a quoted string (JS).
func TestRawTextLiteral_PrintsAsWritten(t *testing.T) {
	cases := []struct{ name, src, want string }{
		{"style", `<style>{{bf_raw_text_literal "css" ".t {{color:red}} .w {"}}</style>`, `<style>.t {{color:red}} .w {</style>`},
		{"script", `<script>{{bf_raw_text_literal "js" "if (a) {{ b(\"{{\", /\\{{2}/) }}"}}</script>`, `<script>if (a) {{ b("{{", /\{{2}/) }}</script>`},
		{"json-ld", `<script type="application/ld+json">{{bf_raw_text_literal "js" "{\"a\":\"{{x}}\"}"}}</script>`, `<script type="application/ld+json">{"a":"{{x}}"}</script>`},
		{"non-js type", `<script type="text/template">{{bf_raw_text_literal "html" "\\u003ca href=\"{{u}}\" title='{{t}}'> & {"}}</script>`, `<script type="text/template">\u003ca href="{{u}}" title='{{t}}'> & {</script>`},
	}
	for _, c := range cases {
		tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(c.src))
		var buf strings.Builder
		if err := tmpl.Execute(&buf, nil); err != nil {
			t.Fatalf("%s: Execute: %v", c.name, err)
		}
		if got := buf.String(); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
	if _, err := RawTextLiteral("url", "x"); err == nil {
		t.Errorf("an unknown context must be an error")
	}
}

// TestRawText_PrintsValueAsWritten pins #4008: a dynamic
// dangerouslySetInnerHTML value on a <style> / <script> prints unchanged when
// typed for the body's context, where RawHTML's template.HTML prints
// `ZgotmplZ` (CSS) or a quoted string (JS, a JSON-LD body).
func TestRawText_PrintsValueAsWritten(t *testing.T) {
	cases := []struct {
		name, src string
		v         any
		want      string
	}{
		{"style", `<style>{{bf_raw_text "css" .}}</style>`, `.a > .b { content: "&" }`, `<style>.a > .b { content: "&" }</style>`},
		{"script", `<script>{{bf_raw_text "js" .}}</script>`, `void "a & 'b' <c>"`, `<script>void "a & 'b' <c>"</script>`},
		{"json-ld", `<script type="application/ld+json">{{bf_raw_text "js" .}}</script>`, `{"a":"<i>&</i>"}`, `<script type="application/ld+json">{"a":"<i>&</i>"}</script>`},
		{"non-js type", `<script type="text/template">{{bf_raw_text "html" .}}</script>`, `<a title='t'>&</a>`, `<script type="text/template"><a title='t'>&</a></script>`},
		{"number", `<script>{{bf_raw_text "js" .}}</script>`, 1.5, `<script>1.5</script>`},
		{"nil", `<script>{{bf_raw_text "js" .}}</script>`, nil, `<script></script>`},
	}
	for _, c := range cases {
		tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(c.src))
		var buf strings.Builder
		if err := tmpl.Execute(&buf, c.v); err != nil {
			t.Fatalf("%s: Execute: %v", c.name, err)
		}
		if got := buf.String(); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
	if _, err := RawText("url", "x"); err == nil {
		t.Errorf("an unknown context must be an error")
	}
}

// TestRawTextLiteral_ScriptTypeOutsideASCII pins why the compiler refuses a
// literal brace under a <script type> with text outside ASCII (#3967):
// html/template reads such a type with Go's strings.TrimSpace / ToLower,
// which disagree with JS trim / toLowerCase there. A BOM is not trimmed (a
// text type), U+0085 is trimmed and a dotted capital I lower-cases to `i`
// (both JavaScript). Checked through the JS-typed print: unchanged in a
// JavaScript body, HTML-escaped in a text one.
func TestRawTextLiteral_ScriptTypeOutsideASCII(t *testing.T) {
	cases := []struct {
		name, typ string
		js        bool
	}{
		{"BOM", "module\ufeff", false},
		{"NEL", "module\u0085", true},
		{"dotted capital I", "application/javascr\u0130pt", true},
		{"no-break space", "module\u00a0", true},
	}
	for _, c := range cases {
		src := `<script type="` + c.typ + `">{{bf_raw_text_literal "js" "\"q\""}}</script>`
		tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(src))
		var buf strings.Builder
		if err := tmpl.Execute(&buf, nil); err != nil {
			t.Fatalf("%s: Execute: %v", c.name, err)
		}
		gotJS := strings.Contains(buf.String(), `>"q"<`)
		if gotJS != c.js {
			t.Errorf("%s: read as JavaScript = %v, want %v (%q)", c.name, gotJS, c.js, buf.String())
		}
	}
}

func TestExactMapRead(t *testing.T) {
	get, ok := FuncMap()["bf_get_exact"].(func(any, any) any)
	if !ok {
		t.Fatal("bf_get_exact is not registered")
	}

	type key string
	both := map[key]any{"Label": "upper", "label": "", "ID": 42, "id": 0, "null": "converted", "nil": nil}
	tests := []struct {
		name string
		item any
		key  any
		want any
	}{
		{"upper", both, "Label", "upper"},
		{"empty lower", both, "label", ""},
		{"initialism", both, "ID", 42},
		{"zero lower", both, "id", 0},
		{"property key", both, nil, "converted"},
		{"explicit null", both, "nil", nil},
		{"only upper", map[string]any{"Label": "upper"}, "label", Undefined},
		{"only lower", map[string]any{"label": "lower"}, "Label", Undefined},
		{"nil map", map[string]any(nil), "label", Undefined},
		{"nil different key type", map[int]string(nil), "1", Undefined},
		{"nil pointer", (*map[string]any)(nil), "label", Undefined},
		{"nil intermediate", get(map[string]any{}, "nested"), "label", Undefined},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := get(tt.item, tt.key); got != tt.want {
				t.Errorf("bf_get_exact(%v, %v) = %#v, want %#v", tt.item, tt.key, got, tt.want)
			}
		})
	}
}

func TestSourceMapReadsInEvaluator(t *testing.T) {
	env := map[string]any{"row": SourceMap{"Label": "upper", "ID": "U", "id": "u"}}
	const member = `{"kind":"member","object":{"kind":"identifier","name":"row"},"property":"label"}`
	const index = `{"kind":"index-access","object":{"kind":"identifier","name":"row"},"index":{"kind":"literal","value":"id"}}`
	if got := EvalExpr(member, env); !IsUndefined(got) {
		t.Errorf("missing member = %#v, want undefined", got)
	}
	if got := EvalExpr(index, env); got != "u" {
		t.Errorf("index = %#v, want u", got)
	}
	env["row"] = struct{ Label string }{Label: "upper"}
	if got := EvalExpr(member, env); got != "upper" {
		t.Errorf("struct member = %#v, want upper", got)
	}
}

// A row without a named Go struct is a map keyed by Go field names, so a JS
// key that is a Go initialism (`id` → `ID`, `url` → `URL`) has to reach it,
// from a plain read and from an evaluated predicate alike.
func TestInitialismKeyReachesGoKeyedMap(t *testing.T) {
	rows := []any{
		map[string]any{"ID": 1.0, "URL": "/a"},
		map[string]any{"ID": 2.0, "URL": "/b"},
	}
	for field, want := range map[string]any{"id": 2.0, "url": "/b"} {
		if got := GetOpt(rows[1], field); got != want {
			t.Errorf("GetOpt(%q) = %#v, want %#v", field, got, want)
		}
	}
	pred := `{"kind":"binary","op":"===","left":{"kind":"member","object":{"kind":"identifier","name":"i"},"property":"id"},"right":{"kind":"literal","value":2}}`
	if got := FindIndexEval(rows, pred, "i", true, nil); got != 1 {
		t.Errorf("FindIndexEval = %d, want 1", got)
	}
	// The exact key still wins, and a source-keyed object reads no other spelling.
	if got := indexValue(map[string]any{"id": "exact", "ID": "go"}, "id"); got != "exact" {
		t.Errorf("exact key: got %#v", got)
	}
	if got := indexValue(SourceMap{"ID": "go"}, "id"); got != any(Undefined) {
		t.Errorf("SourceMap: got %#v, want Undefined", got)
	}
}
