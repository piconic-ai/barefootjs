package bf

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html/template"
	"math"
	"strings"
	"testing"
	"time"
)

// The four states of an Opt (spec/js-undefined-value.md §3) and their JS
// values.
func TestOptStates(t *testing.T) {
	cases := []struct {
		name      string
		o         Opt[string]
		passed    bool
		undefined bool
		v         any
	}{
		{"absent", Opt[string]{}, false, true, Undefined},
		{"present undefined", Undef[string](), true, true, Undefined},
		{"null", Null[string](), true, false, nil},
		{"value", Some("x"), true, false, "x"},
		{"empty value", Some(""), true, false, ""},
	}
	for _, c := range cases {
		if got := c.o.Passed(); got != c.passed {
			t.Errorf("%s: Passed() = %v, want %v", c.name, got, c.passed)
		}
		if got := c.o.IsUndefined(); got != c.undefined {
			t.Errorf("%s: IsUndefined() = %v, want %v", c.name, got, c.undefined)
		}
		if got := c.o.V(); got != c.v {
			t.Errorf("%s: V() = %#v, want %#v", c.name, got, c.v)
		}
	}
	if !(Opt[string]{}).Forward().Passed() || !IsUndefined((Opt[string]{}).Forward().V()) {
		t.Error("Forward of an absent Opt must be a present undefined")
	}
	if got := Some("x").Forward().V(); got != "x" {
		t.Errorf("Forward of a value = %#v, want x", got)
	}
}

// encoding/json tells a missing key from `null`, and `omitzero` drops an
// undefined member as JSON.stringify does.
func TestOptJSON(t *testing.T) {
	type input struct {
		C Opt[string]  `json:"c,omitzero"`
		N Opt[float64] `json:"n,omitzero"`
	}
	var in input
	if err := json.Unmarshal([]byte(`{"c":null,"n":2}`), &in); err != nil {
		t.Fatal(err)
	}
	if !in.C.Passed() || in.C.V() != nil {
		t.Errorf("c: null decodes to Null, got %#v", in.C)
	}
	if in.N.V() != 2.0 {
		t.Errorf("n: 2 decodes to Some(2), got %#v", in.N)
	}
	var empty input
	if err := json.Unmarshal([]byte(`{}`), &empty); err != nil {
		t.Fatal(err)
	}
	if empty.C.Passed() || empty.N.Passed() {
		t.Error("a missing key decodes to absent")
	}
	for _, c := range []struct {
		in   input
		want string
	}{
		{input{}, `{}`},
		{input{C: Undef[string]()}, `{}`},
		{input{C: Null[string](), N: Some(0.0)}, `{"c":null,"n":0}`},
	} {
		b, err := json.Marshal(c.in)
		if err != nil {
			t.Fatal(err)
		}
		if string(b) != c.want {
			t.Errorf("Marshal(%#v) = %s, want %s", c.in, b, c.want)
		}
	}
}

// OptOf and Coerce turn a JS value into a field's own type: an Opt keeps
// the four states, a plain field the value converted.
func TestOptOfAndCoerce(t *testing.T) {
	if o := OptOf[float64](3); !o.IsSet() || o.Value() != 3 {
		t.Errorf("OptOf[float64](3) = %#v", o)
	}
	if o := OptOf[string](nil); !o.Passed() || o.V() != nil {
		t.Errorf("OptOf(nil) = %#v, want Null", o)
	}
	if o := OptOf[string](Undefined); !o.Passed() || !IsUndefined(o.V()) {
		t.Errorf("OptOf(Undefined) = %#v, want Undef", o)
	}
	// An Opt source keeps its state, absent included.
	if o := Coerce(Opt[string]{}, Opt[string]{}); o.Passed() {
		t.Errorf("Coerce of an absent Opt = %#v, want absent", o)
	}
	if o := Coerce(Opt[string]{}, Null[string]()); !o.Passed() || o.V() != nil {
		t.Errorf("Coerce of a Null Opt = %#v, want Null", o)
	}
	if got := Coerce("", Some("x")); got != "x" {
		t.Errorf("Coerce into string of Some(x) = %q", got)
	}
	if got := Coerce(0.0, 2); got != 2.0 {
		t.Errorf("Coerce into float64 of int 2 = %v", got)
	}
	if got := Coerce("", Undefined); got != "" {
		t.Errorf("Coerce into string of Undefined = %q, want the zero value", got)
	}
	defer func() {
		if recover() == nil {
			t.Error("Coerce of a number into a string must panic, not spell a code point")
		}
	}()
	Coerce("", 65)
}

// A template reads an Opt row field through bf_js, and html/template's own
// `ne x nil` reads Undefined as nil.
func TestOptInTemplate(t *testing.T) {
	type row struct{ S Opt[string] }
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`[{{bf_js .S}}|{{if ne (bf_js .S) nil}}set{{else}}nil{{end}}|{{bf_to_string (bf_js .S)}}]`))
	for _, c := range []struct {
		r    row
		want string
	}{
		{row{}, "[|nil|undefined]"},
		{row{S: Null[string]()}, "[|nil|null]"},
		{row{S: Some("")}, "[|set|]"},
		{row{S: Some("o")}, "[o|set|o]"},
	} {
		var buf bytes.Buffer
		if err := tmpl.Execute(&buf, c.r); err != nil {
			t.Fatal(err)
		}
		if buf.String() != c.want {
			t.Errorf("%#v renders %q, want %q", c.r, buf.String(), c.want)
		}
	}
}

// JSON follows JSON.stringify: an undefined member is dropped, an undefined
// element is null, and a top-level undefined gives no string.
func TestJSONUndefined(t *testing.T) {
	got, err := JSON(map[string]any{"a": nil, "b": Undefined, "c": []any{Undefined, 1}})
	if err != nil {
		t.Fatal(err)
	}
	if got != `{"a":null,"c":[null,1]}` {
		t.Errorf("JSON = %v", got)
	}
	if top, _ := JSON(Undefined); !IsUndefined(top) {
		t.Errorf("JSON(Undefined) = %#v, want Undefined", top)
	}
	type rowT struct {
		K string      `json:"k"`
		S Opt[string] `json:"s,omitzero"`
	}
	got, err = JSON([]rowT{{K: "a"}, {K: "b", S: Null[string]()}})
	if err != nil {
		t.Fatal(err)
	}
	if got != `[{"k":"a"},{"k":"b","s":null}]` {
		t.Errorf("JSON of rows = %v", got)
	}
}

func TestIterAndReshape(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(`{{range bf_iter .U}}x{{end}}{{range bf_iter .N}}x{{end}}{{range bf_iter .S}}{{.}}{{end}}|{{if bf_truthy .O}}t{{else}}f{{end}}{{if bf_truthy .E}}t{{else}}f{{end}}`))
	var buf bytes.Buffer
	data := map[string]any{"U": Undefined, "N": nil, "S": []string{"a", "b"}, "O": Opt[[]string]{}, "E": Some([]string{})}
	if err := tmpl.Execute(&buf, data); err != nil {
		t.Fatal(err)
	}
	if got := buf.String(); got != "ab|ft" {
		t.Errorf("template = %q, want %q", got, "ab|ft")
	}
	type rowA struct {
		ID string `json:"id"`
	}
	type rowB struct {
		ID string `json:"id"`
	}
	if got := Coerce(*new([]rowB), []rowA{{ID: "x"}}); len(got) != 1 || got[0].ID != "x" {
		t.Errorf("Coerce reshape = %#v", got)
	}
	if got := OptOf[[]rowB]([]any{map[string]any{"id": "y"}}); !got.IsSet() || got.Value()[0].ID != "y" {
		t.Errorf("OptOf reshape = %#v", got)
	}
}

func TestTypedNilIsNull(t *testing.T) {
	var s []string
	var m map[string]any
	var p *struct{ A string }
	for _, v := range []any{s, m, p} {
		if got := ToString(v); got != "null" {
			t.Errorf("ToString(%T nil) = %q, want null", v, got)
		}
		if got := ToNumber(v); got != 0 {
			t.Errorf("ToNumber(%T nil) = %v, want 0", v, got)
		}
		if got := Plus(v, "x"); got != "nullx" {
			t.Errorf("Plus(%T nil, x) = %v, want nullx", v, got)
		}
		if Truthy(v) || !IsNull(v) {
			t.Errorf("%T nil: Truthy/IsNull wrong", v)
		}
		if got := Text(v); got != nil {
			t.Errorf("Text(%T nil) = %#v, want nil", v, got)
		}
		if !evalStrictEq(v, nil) || evalStrictEq(v, Undefined) {
			t.Errorf("%T nil === null should hold, === undefined not", v)
		}
	}
	if got := ToString([]string{}); got != "" {
		t.Errorf("ToString([]) = %q, want empty", got)
	}
	if got := ToString(map[string]any{}); got != "[object Object]" {
		t.Errorf("ToString({}) = %q", got)
	}
}

// A child's Children field tells an omitted value (undefined) from a passed
// `null`: PassChildren marks the null, ChildrenIn reads both back (#3987).
func TestPassChildrenAndChildrenIn(t *testing.T) {
	var field interface{}
	if got := ChildrenIn(field); !IsUndefined(got) {
		t.Errorf("ChildrenIn of an omitted field = %#v, want Undefined", got)
	}
	if got := ChildrenIn(PassChildren(field, nil)); got != nil || IsUndefined(got) {
		t.Errorf("ChildrenIn of a passed null = %#v, want nil", got)
	}
	if got := ChildrenIn(PassChildren(field, Null[string]())); got != nil {
		t.Errorf("ChildrenIn of a passed Null Opt = %#v, want nil", got)
	}
	if got := ChildrenIn(PassChildren(field, Undefined)); !IsUndefined(got) {
		t.Errorf("ChildrenIn of a passed undefined = %#v, want Undefined", got)
	}
	if got := ChildrenIn(PassChildren(field, template.HTML("<i>a</i>"))); got != template.HTML("<i>a</i>") {
		t.Errorf("ChildrenIn of markup = %#v", got)
	}
	// A concrete Children field takes its zero value for null, as Coerce does.
	if got := PassChildren("", nil); got != "" {
		t.Errorf("PassChildren into string of null = %q, want the zero value", got)
	}
	if got := PassChildren("", "x"); got != "x" {
		t.Errorf("PassChildren into string of x = %q", got)
	}
}

// An evaluated object (a source-keyed map) reshapes into a struct or map
// without a JSON round trip, which drops what the evaluator holds and JSON
// cannot: a non-finite number, and `undefined` as a present member.
func TestCoerceKeepsEvaluatorValues(t *testing.T) {
	type obj struct {
		K float64     `json:"k"`
		U interface{} `json:"u"`
		O Opt[string] `json:"o"`
		S string      `json:"s"`
	}
	got := Coerce(*new(obj), map[string]any{"k": math.Inf(1), "u": Undefined, "o": Undefined, "s": "x"})
	if !math.IsInf(got.K, 1) {
		t.Errorf("K = %v, want +Inf", got.K)
	}
	if !IsUndefined(got.U) {
		t.Errorf("U = %#v, want Undefined", got.U)
	}
	if !got.O.Passed() || !IsUndefined(got.O.V()) {
		t.Errorf("O = %#v, want Undef", got.O)
	}
	if got.S != "x" {
		t.Errorf("S = %q", got.S)
	}
	// NaN and -Inf too, through a nested struct and a map.
	type outer struct {
		A obj                `json:"a"`
		M map[string]float64 `json:"m"`
	}
	nested := Coerce(*new(outer), map[string]any{
		"a": map[string]any{"k": math.Inf(-1)},
		"m": map[string]any{"n": math.NaN()},
	})
	if !math.IsInf(nested.A.K, -1) || !math.IsNaN(nested.M["n"]) {
		t.Errorf("nested = %#v", nested)
	}
	// A map destination keeps `undefined` as a present member.
	m := Coerce(*new(map[string]interface{}), map[string]any{"k": Undefined})
	if v, ok := m["k"]; !ok || !IsUndefined(v) {
		t.Errorf("map k = %#v (present %v), want Undefined", v, ok)
	}
}

// A nil map or slice member stays nil (JS `null`), apart from an empty one,
// wherever it lands: a typed field, an `interface{}`, an Opt, a nested
// object, a map entry, or the value itself.
func TestCoerceKeepsNilCollections(t *testing.T) {
	type inner struct {
		L []string       `json:"l"`
		M map[string]any `json:"m"`
	}
	type obj struct {
		L  []string         `json:"l"`
		M  map[string]any   `json:"m"`
		I  interface{}      `json:"i"`
		IM interface{}      `json:"im"`
		O  Opt[[]string]    `json:"o"`
		N  inner            `json:"n"`
		EL []string         `json:"el"`
		EM map[string]any   `json:"em"`
		MM map[string][]any `json:"mm"`
		U  interface{}      `json:"u"`
	}
	got := Coerce(*new(obj), map[string]any{
		"l": []any(nil), "m": map[string]any(nil),
		"i": []any(nil), "im": map[string]any(nil),
		"o":  []any(nil),
		"n":  map[string]any{"l": []any(nil), "m": map[string]any(nil)},
		"el": []any{}, "em": map[string]any{},
		"mm": map[string]any{"k": []any(nil)},
		"u":  Undefined,
	})
	if got.L != nil || got.M != nil || got.N.L != nil || got.N.M != nil {
		t.Errorf("nil collections became non-nil: %#v", got)
	}
	if got.I != nil || got.IM != nil {
		t.Errorf("nil collection into interface{} = %#v / %#v, want nil", got.I, got.IM)
	}
	if !got.O.Passed() || got.O.V() != nil {
		t.Errorf("nil collection into Opt = %#v, want Null", got.O)
	}
	if got.EL == nil || len(got.EL) != 0 || got.EM == nil || len(got.EM) != 0 {
		t.Errorf("empty collections = %#v / %#v, want empty, not nil", got.EL, got.EM)
	}
	if v, ok := got.MM["k"]; !ok || v != nil {
		t.Errorf("nil slice map entry = %#v (present %v), want nil", v, ok)
	}
	if !IsUndefined(got.U) {
		t.Errorf("U = %#v, want Undefined", got.U)
	}
	// The value itself.
	if m := Coerce(*new(map[string]any), map[string]any(nil)); m != nil {
		t.Errorf("nil map = %#v, want nil", m)
	}
	if s := Coerce(*new([]string), []any(nil)); s != nil {
		t.Errorf("nil slice = %#v, want nil", s)
	}
}

// The JS values survive under a pointer and an Opt too, at any depth: an
// optional nested object (`Opt[*T]`), a pointer field, a slice of
// pointers, a map of pointers, and an Opt of a slice or a map.
func TestCoerceKeepsEvaluatorValuesThroughPointersAndOpts(t *testing.T) {
	type leaf struct {
		K float64     `json:"k"`
		U interface{} `json:"u"`
		L []string    `json:"l"`
	}
	type obj struct {
		O  Opt[*leaf]              `json:"o"`
		P  *leaf                   `json:"p"`
		S  []*leaf                 `json:"s"`
		M  map[string]*leaf        `json:"m"`
		OS Opt[[]leaf]             `json:"os"`
		OM Opt[map[string]float64] `json:"om"`
		ON Opt[*leaf]              `json:"on"`
		PN *leaf                   `json:"pn"`
		PU *leaf                   `json:"pu"`
	}
	inf := map[string]any{"k": math.Inf(1), "u": Undefined, "l": []any(nil)}
	got := Coerce(*new(obj), map[string]any{
		"o": inf, "p": inf, "s": []any{inf}, "m": map[string]any{"a": inf},
		"os": []any{inf}, "om": map[string]any{"n": math.NaN()},
		"on": nil, "pn": nil, "pu": Undefined,
	})
	check := func(where string, l *leaf) {
		t.Helper()
		if l == nil {
			t.Errorf("%s: nil", where)
			return
		}
		if !math.IsInf(l.K, 1) || !IsUndefined(l.U) || l.L != nil {
			t.Errorf("%s = %#v, want +Inf, Undefined, nil list", where, *l)
		}
	}
	o := got.O.Value()
	check("Opt[*T]", o)
	check("*T", got.P)
	if len(got.S) == 1 {
		check("[]*T", got.S[0])
	} else {
		t.Errorf("[]*T = %#v", got.S)
	}
	check("map[string]*T", got.M["a"])
	if os := got.OS.Value(); len(os) != 1 || !math.IsInf(os[0].K, 1) || !IsUndefined(os[0].U) {
		t.Errorf("Opt[[]T] = %#v", got.OS)
	}
	if om := got.OM.Value(); !math.IsNaN(om["n"]) {
		t.Errorf("Opt[map] = %#v", got.OM)
	}
	if !got.ON.Passed() || got.ON.V() != nil {
		t.Errorf("Opt[*T] of null = %#v, want Null", got.ON)
	}
	if got.PN != nil || got.PU != nil {
		t.Errorf("*T of null / undefined = %#v / %#v, want nil", got.PN, got.PU)
	}
}

// stampText decodes through its own TextUnmarshaler.
type stampText struct{ s string }

func (s *stampText) UnmarshalText(b []byte) error { s.s = "text:" + string(b); return nil }

// stampJSON decodes through its own json.Unmarshaler.
type stampJSON struct{ raw string }

func (s *stampJSON) UnmarshalJSON(b []byte) error { s.raw = "json:" + string(b); return nil }

// A type with its own JSON decoding (json.RawMessage, time.Time, a
// json.Unmarshaler, a TextUnmarshaler) decodes from the value's JSON, as
// before reshapeJS, wherever it sits; a plain pointer keeps the member walk.
func TestCoerceCustomDecodersTakeJSON(t *testing.T) {
	if raw := OptOf[*json.RawMessage]([]any{float64(1), float64(2)}).Value(); raw == nil || string(*raw) != "[1,2]" {
		t.Errorf("OptOf[*json.RawMessage] = %v, want [1,2]", raw)
	}
	// A null member decodes as JSON `null`, as the JSON round trip gave it.
	type nullRaw struct {
		R json.RawMessage `json:"r"`
	}
	if got := Coerce(*new(nullRaw), map[string]any{"r": nil}); string(got.R) != "null" {
		t.Errorf("json.RawMessage member of null = %q, want null", got.R)
	}
	if raw := Coerce(*new(json.RawMessage), map[string]any{"a": float64(1)}); string(raw) != `{"a":1}` {
		t.Errorf("Coerce json.RawMessage = %q", raw)
	}
	type obj struct {
		R  json.RawMessage            `json:"r"`
		PR *json.RawMessage           `json:"pr"`
		T  time.Time                  `json:"t"`
		PT *time.Time                 `json:"pt"`
		J  stampJSON                  `json:"j"`
		PJ *stampJSON                 `json:"pj"`
		X  stampText                  `json:"x"`
		SR []json.RawMessage          `json:"sr"`
		MR map[string]json.RawMessage `json:"mr"`
		OR Opt[json.RawMessage]       `json:"or"`
		K  float64                    `json:"k"`
	}
	got := Coerce(*new(obj), map[string]any{
		"r": []any{float64(1)}, "pr": map[string]any{"b": true},
		"t": "2024-01-02T03:04:05Z", "pt": "2024-01-02T03:04:05Z",
		"j": float64(7), "pj": "s", "x": "hi",
		"sr": []any{float64(1), "two"}, "mr": map[string]any{"a": []any{}},
		"or": []any{float64(3)},
		"k":  math.Inf(1),
	})
	want := time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC)
	switch {
	case string(got.R) != "[1]":
		t.Errorf("R = %q", got.R)
	case got.PR == nil || string(*got.PR) != `{"b":true}`:
		t.Errorf("PR = %v", got.PR)
	case !got.T.Equal(want):
		t.Errorf("T = %v", got.T)
	case got.PT == nil || !got.PT.Equal(want):
		t.Errorf("PT = %v", got.PT)
	case got.J.raw != "json:7":
		t.Errorf("J = %q", got.J.raw)
	case got.PJ == nil || got.PJ.raw != `json:"s"`:
		t.Errorf("PJ = %v", got.PJ)
	case got.X.s != "text:hi":
		t.Errorf("X = %q", got.X.s)
	case len(got.SR) != 2 || string(got.SR[0]) != "1" || string(got.SR[1]) != `"two"`:
		t.Errorf("SR = %q", got.SR)
	case string(got.MR["a"]) != "[]":
		t.Errorf("MR = %q", got.MR)
	case string(got.OR.Value()) != "[3]":
		t.Errorf("OR = %q", got.OR.Value())
	case !math.IsInf(got.K, 1):
		t.Errorf("K = %v, want +Inf (the member walk still runs)", got.K)
	}
}

// The order reshapeJS decides in (#4057 review): an Opt behind a pointer
// takes the JS value itself, a value already of the target type passes
// through as it is (unexported state included), `undefined` keeps the
// zero value, and only what still needs decoding reaches a custom decoder.
func TestReshapeJSDecisionOrder(t *testing.T) {
	type obj struct {
		PO  *Opt[float64]    `json:"po"`
		PU  *Opt[float64]    `json:"pu"`
		J   stampJSON        `json:"j"`
		RU  json.RawMessage  `json:"ru"`
		RN  json.RawMessage  `json:"rn"`
		PR  *json.RawMessage `json:"pr"`
		T   time.Time        `json:"t"`
		TU  time.Time        `json:"tu"`
		ONP Opt[*stampJSON]  `json:"onp"`
	}
	now := time.Date(2024, 1, 2, 3, 4, 5, 6, time.FixedZone("x", 3600))
	got := Coerce(*new(obj), map[string]any{
		"po": math.Inf(1), "pu": Undefined,
		"j":  stampJSON{raw: "kept"},
		"ru": Undefined, "rn": nil,
		"pr": []any{float64(1), float64(2)},
		"t":  now, "tu": Undefined,
		"onp": []any{"s"},
	})
	if got.PO == nil || !math.IsInf(got.PO.Value(), 1) {
		t.Errorf("*Opt[float64] of +Inf = %v", got.PO)
	}
	if got.PU != nil {
		t.Errorf("*Opt[float64] of undefined = %v, want nil", got.PU)
	}
	if got.J.raw != "kept" {
		t.Errorf("a value already of its type = %q, want it as it is", got.J.raw)
	}
	if got.RU != nil {
		t.Errorf("json.RawMessage of undefined = %q, want nil", got.RU)
	}
	if string(got.RN) != "null" {
		t.Errorf("json.RawMessage of null = %q, want null", got.RN)
	}
	if got.PR == nil || string(*got.PR) != "[1,2]" {
		t.Errorf("*json.RawMessage of an evaluated array = %v", got.PR)
	}
	if !got.T.Equal(now) || got.T.Location() != now.Location() {
		t.Errorf("time.Time passed through = %v", got.T)
	}
	if !got.TU.IsZero() {
		t.Errorf("time.Time of undefined = %v, want zero", got.TU)
	}
	if v := got.ONP.Value(); v == nil || v.raw != `json:["s"]` {
		t.Errorf("Opt[*Unmarshaler] = %v", v)
	}
}

// Recursive types (`type P *P`, `type S []S`, `type M map[string]M`) are
// decided one level at a time, so reshaping into them finishes. Each case
// runs with a deadline, so a regression fails here instead of hanging the
// whole test binary.
type recS []recS
type recM map[string]recM

func withDeadline(t *testing.T, name string, f func() error) {
	t.Helper()
	t.Run(name, func(t *testing.T) {
		done := make(chan error, 1)
		go func() {
			defer func() {
				if r := recover(); r != nil {
					done <- fmt.Errorf("panic: %v", r)
				}
			}()
			done <- f()
		}()
		select {
		case err := <-done:
			if err != nil {
				t.Error(err)
			}
		case <-time.After(5 * time.Second):
			t.Fatal("did not finish within 5s")
		}
	})
}

func TestReshapeRecursiveCollectionTypes(t *testing.T) {
	// A cycle through a slice, a map or a struct ends with the data. (A
	// cycle through pointers alone, `type P *P`, is not guarded: the
	// adapter never generates one, and encoding/json never finishes a
	// non-null value for it.)
	type obj struct {
		S recS `json:"s"`
		M recM `json:"m"`
	}
	withDeadline(t, "type S []S and type M map[string]M", func() error {
		got := Coerce(*new(obj), map[string]any{
			"s": []any{[]any{}, []any{[]any{}}},
			"m": map[string]any{"a": map[string]any{"b": map[string]any{}}},
		})
		if len(got.S) != 2 || len(got.S[1]) != 1 || got.S[1][0] == nil || len(got.S[1][0]) != 0 {
			return fmt.Errorf("S = %#v", got.S)
		}
		if b, ok := got.M["a"]["b"]; !ok || b == nil || len(b) != 0 {
			return fmt.Errorf("M = %#v", got.M)
		}
		return nil
	})
	withDeadline(t, "a cycle through a struct, beside an integer-keyed map", func() error {
		type withLabels struct {
			Node   cycleNode      `json:"node"`
			Labels map[int]string `json:"labels"`
		}
		got := Coerce(*new(withLabels), map[string]any{
			"node":   map[string]any{"n": float64(1), "next": map[string]any{"n": float64(2)}},
			"labels": map[string]any{"1": "ok"},
		})
		if got.Node.Next == nil || got.Node.Next.N != 2 || got.Labels[1] != "ok" {
			return fmt.Errorf("withLabels = %#v", got)
		}
		return nil
	})
}

type cycleNode struct {
	Next *cycleNode `json:"next"`
	N    float64    `json:"n"`
}

// with its own text decoding, still goes through JSON.
func TestReshapeIntegerKeyedMaps(t *testing.T) {
	type dest struct {
		Labels map[int]string `json:"labels"`
		Counts map[uint8]int  `json:"counts"`
		K      float64        `json:"k"`
		U      interface{}    `json:"u"`
	}
	got := Coerce(*new(dest), map[string]any{
		"labels": map[string]any{"1": "ok", "-2": "neg"},
		"counts": map[string]any{"255": float64(3)},
		"k":      math.Inf(1),
		"u":      Undefined,
	})
	if got.Labels[1] != "ok" || got.Labels[-2] != "neg" || got.Counts[255] != 3 || !math.IsInf(got.K, 1) || !IsUndefined(got.U) {
		t.Errorf("dest = %#v", got)
	}
	type bad struct {
		Labels map[uint8]string `json:"labels"`
	}
	panicked := false
	func() {
		defer func() { panicked = recover() != nil }()
		Coerce(*new(bad), map[string]any{"labels": map[string]any{"256": "x"}})
	}()
	if !panicked {
		t.Error("a key out of the key type's range converted")
	}
}

// Field resolution and key order match encoding/json, decided once: a field
// promoted from an embedded struct or pointer to a struct, the precedence of
// a key that folds to a field over an exact one, and integer map keys that
// parse to the same number, which JSON settles by processing the keys in
// sorted order (a later key overwrites).

type EmbeddedPlain struct {
	Inner string `json:"inner"`
	K     float64
}

func TestReshapeMatchesJSONFieldResolution(t *testing.T) {
	// The direct walk promotes embedded fields too, keeping what JSON drops.
	type promoted struct {
		*EmbeddedPlain
		Outer string `json:"outer"`
	}
	p := Coerce(*new(promoted), map[string]any{"inner": "i", "K": math.Inf(1), "outer": "o"})
	if p.EmbeddedPlain == nil || p.Inner != "i" || !math.IsInf(p.K, 1) || p.Outer != "o" {
		t.Errorf("promoted = %#v", p)
	}
	// A shallower field hides a promoted one of the same name.
	type shadow struct {
		EmbeddedPlain
		Inner string `json:"inner"`
	}
	if s := Coerce(*new(shadow), map[string]any{"inner": "outer"}); s.Inner != "outer" || s.EmbeddedPlain.Inner != "" {
		t.Errorf("shadow = %#v", s)
	}

	// Matching is decided per key in sorted order, as JSON decodes it.
	type named struct {
		Name string
		Tag  string `json:"tag"`
	}
	for i := 0; i < 50; i++ {
		n := Coerce(*new(named), map[string]any{"NAME": "a", "Name": "b", "name": "c", "TAG": "x", "tag": "y"})
		var viaJSON named
		data, _ := json.Marshal(map[string]any{"NAME": "a", "Name": "b", "name": "c", "TAG": "x", "tag": "y"})
		_ = json.Unmarshal(data, &viaJSON)
		if n != viaJSON {
			t.Fatalf("named = %#v, JSON gives %#v", n, viaJSON)
		}
	}

	// Integer keys that parse to one number: the last in sorted order wins.
	keys := map[string]any{"01": "zero-one", "1": "one", "+1": "plus-one", "001": "double-zero", "-1": "neg", "-01": "neg-zero"}
	for i := 0; i < 50; i++ {
		signed := Coerce(*new(map[int]string), keys)
		var signedJSON map[int]string
		data, _ := json.Marshal(keys)
		_ = json.Unmarshal(data, &signedJSON)
		if fmt.Sprint(signed) != fmt.Sprint(signedJSON) {
			t.Fatalf("map[int]string = %v, JSON gives %v", signed, signedJSON)
		}
		unsigned := map[string]any{"01": "a", "1": "b", "001": "d", "2": "e"}
		gotU := Coerce(*new(map[uint]string), unsigned)
		var unsignedJSON map[uint]string
		data, _ = json.Marshal(unsigned)
		_ = json.Unmarshal(data, &unsignedJSON)
		if fmt.Sprint(gotU) != fmt.Sprint(unsignedJSON) {
			t.Fatalf("map[uint]string = %v, JSON gives %v", gotU, unsignedJSON)
		}
	}
	// JSON refuses a signed spelling for an unsigned key, and so does this.
	panicked := false
	func() {
		defer func() { panicked = recover() != nil }()
		Coerce(*new(map[uint]string), map[string]any{"+1": "c"})
	}()
	if !panicked {
		t.Error(`map[uint]string of "+1" converted, JSON refuses it`)
	}
	// A non-finite value beside colliding keys is still kept.
	type withInf struct {
		M map[int]float64 `json:"m"`
	}
	if w := Coerce(*new(withInf), map[string]any{"m": map[string]any{"01": float64(1), "1": math.Inf(1)}}); !math.IsInf(w.M[1], 1) {
		t.Errorf("withInf = %#v", w)
	}
}

// An input JSON can carry converts exactly as encoding/json converts it:
// two keys reaching one field update it as JSON does (a `null` leaves a
// string as it is, two objects merge into one map), and a field whose tag
// sets only options (`json:",omitempty"`) does not tie with a field the
// tag names explicitly.
func TestCoerceJSONRepresentableInputIsJSON(t *testing.T) {
	viaJSON := func(dst any, v any) {
		data, _ := json.Marshal(v)
		_ = json.Unmarshal(data, dst)
	}
	type aliased struct {
		Name string
		Data map[string]any
	}
	in := map[string]any{"Name": "keep", "name": nil, "Data": map[string]any{"a": float64(1)}, "data": map[string]any{"b": float64(2)}}
	var want aliased
	viaJSON(&want, in)
	if got := Coerce(*new(aliased), in); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Errorf("aliased = %#v, JSON gives %#v", got, want)
	}
	type omit struct {
		A string `json:",omitempty"`
		B string `json:"A"`
	}
	in2 := map[string]any{"A": "x"}
	var want2 omit
	viaJSON(&want2, in2)
	if got := Coerce(*new(omit), in2); got != want2 {
		t.Errorf("omit = %#v, JSON gives %#v", got, want2)
	}
	// The same field resolution where the input holds a value JSON cannot
	// carry, which reshapes member by member.
	type omitInf struct {
		A string  `json:",omitempty"`
		B string  `json:"A"`
		K float64 `json:"k"`
	}
	if got := Coerce(*new(omitInf), map[string]any{"A": "x", "k": math.Inf(1)}); got.B != "x" || got.A != "" || !math.IsInf(got.K, 1) {
		t.Errorf("omitInf = %#v, want B x, A empty, K +Inf", got)
	}
}

// A number JSON would round to another (an integer or float at or past
// 2^53, which JSON spells as the nearest float64 or the shortest decimal)
// is converted directly, keeping its value; below 2^53 JSON carries it as
// it is. A conversion that cannot hold the value (out of an integer kind's
// range, negative into unsigned, fractional or non-finite into an integer)
// fails instead of truncating.
func TestCoerceKeepsLargeNumbers(t *testing.T) {
	const two53 = 1 << 53
	type anyField struct {
		V any `json:"v"`
	}
	for _, n := range []int64{two53 - 1, two53, two53 + 1, -(two53 + 1), 9007199254740993} {
		got := Coerce(*new(anyField), map[string]any{"v": n})
		if got.V != any(n) && got.V != any(float64(n)) {
			t.Errorf("any of int64 %d = %#v", n, got.V)
		}
		if n > two53 || n < -two53 {
			if got.V != any(n) {
				t.Errorf("any of int64 %d = %#v, want the int64 kept", n, got.V)
			}
		}
	}
	if got := Coerce(*new(anyField), map[string]any{"v": uint64(1<<63 + 1)}); got.V != any(uint64(1<<63+1)) {
		t.Errorf("any of uint64 = %#v", got.V)
	}
	type intField struct {
		N int64  `json:"n"`
		U uint64 `json:"u"`
	}
	got := Coerce(*new(intField), map[string]any{"n": float64(1000000000000000128), "u": float64(1 << 60)})
	if got.N != 1000000000000000128 || got.U != 1<<60 {
		t.Errorf("intField = %#v, want 1000000000000000128 and 2^60", got)
	}
	if g := Coerce(*new(intField), map[string]any{"n": float64(-(two53 + 2))}); g.N != -(two53 + 2) {
		t.Errorf("negative = %d", g.N)
	}
	if g := Coerce(*new(intField), map[string]any{"n": float64(two53 - 1)}); g.N != two53-1 {
		t.Errorf("2^53 - 1 = %d", g.N)
	}
	type small struct {
		I int8    `json:"i"`
		U uint8   `json:"u"`
		K float64 `json:"k"`
	}
	for _, in := range []map[string]any{
		{"i": int64(300), "k": math.Inf(1)},
		{"u": int64(-1), "k": math.Inf(1)},
		{"i": float64(1.5), "k": math.Inf(1)},
		{"i": math.NaN(), "k": math.Inf(1)},
		{"i": math.Inf(1)},
		{"u": float64(256), "k": math.Inf(1)},
	} {
		panicked := false
		func() {
			defer func() { panicked = recover() != nil }()
			Coerce(*new(small), in)
		}()
		if !panicked {
			t.Errorf("Coerce(%v) converted, want the conversion to fail", in)
		}
	}
}

// Two keys reaching one field beside a value JSON cannot encode is the one
// input neither path converts: the walk leaves the keys to JSON, which
// cannot encode the value. It fails with a message naming why.
func TestCoerceRepeatedKeysWithNonFiniteValue(t *testing.T) {
	type named struct {
		Name string
		K    float64 `json:"k"`
	}
	var msg string
	func() {
		defer func() { msg = fmt.Sprint(recover()) }()
		Coerce(*new(named), map[string]any{"Name": "a", "name": "b", "k": math.Inf(1)})
	}()
	if !strings.Contains(msg, "repeated field keys") {
		t.Errorf("panic = %q, want it to name repeated field keys", msg)
	}
}
