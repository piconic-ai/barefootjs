package bf

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html/template"
	"math"
	"reflect"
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
type recP *recP
type recA *recB
type recB *recA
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

func TestReshapeJSRecursiveTypes(t *testing.T) {
	type obj struct {
		P recP `json:"p"`
		S recS `json:"s"`
		M recM `json:"m"`
	}
	withDeadline(t, "null into type P *P", func() error {
		if got := Coerce(*new(obj), map[string]any{"p": nil}); got.P != nil {
			return fmt.Errorf("P = %v, want nil", got.P)
		}
		return nil
	})
	withDeadline(t, "undefined into type P *P", func() error {
		if got := Coerce(*new(obj), map[string]any{"p": Undefined}); got.P != nil {
			return fmt.Errorf("P = %v, want nil", got.P)
		}
		return nil
	})
	withDeadline(t, "an object into type P *P is refused, not walked forever", func() error {
		_, ok := reshapeJS(map[string]any{}, reflect.TypeOf(recP(nil)))
		if ok {
			return fmt.Errorf("reshapeJS into type P *P succeeded")
		}
		return nil
	})
	withDeadline(t, "null and an object into type A *B; type B *A", func() error {
		type pair struct {
			A recA `json:"a"`
		}
		if got := Coerce(*new(pair), map[string]any{"a": nil}); got.A != nil {
			return fmt.Errorf("A = %v, want nil", got.A)
		}
		if _, ok := reshapeJS(map[string]any{}, reflect.TypeOf(recA(nil))); ok {
			return fmt.Errorf("reshapeJS into type A *B succeeded")
		}
		return nil
	})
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
}

// A value a pointer cycle cannot hold fails the public conversion at once,
// with its usual panic, instead of the JSON fallback allocating pointer
// elements forever; a struct field, a slice element and a map value of such
// a type fail the same way. `null` still converts.
func TestCoerceRefusesPointerCyclesWithoutJSON(t *testing.T) {
	mustPanic := func(f func()) error {
		panicked := false
		func() {
			defer func() { panicked = recover() != nil }()
			f()
		}()
		if !panicked {
			return fmt.Errorf("converted, want the conversion panic")
		}
		return nil
	}
	type field struct {
		P recP `json:"p"`
	}
	type pair struct {
		A recA `json:"a"`
	}
	type elems struct {
		S []recP          `json:"s"`
		M map[string]recP `json:"m"`
	}
	withDeadline(t, "Coerce: top-level type P *P", func() error {
		return mustPanic(func() { Coerce(*new(recP), map[string]any{"k": float64(1)}) })
	})
	withDeadline(t, "OptOf: type P *P", func() error {
		return mustPanic(func() { OptOf[recP](map[string]any{}) })
	})
	withDeadline(t, "Coerce: a struct field of type P *P", func() error {
		return mustPanic(func() { Coerce(*new(field), map[string]any{"p": map[string]any{}}) })
	})
	withDeadline(t, "Coerce: type A *B; type B *A", func() error {
		return mustPanic(func() { Coerce(*new(pair), map[string]any{"a": []any{}}) })
	})
	withDeadline(t, "Coerce: a slice element and a map value of type P *P", func() error {
		if err := mustPanic(func() { Coerce(*new(elems), map[string]any{"s": []any{map[string]any{}}}) }); err != nil {
			return err
		}
		return mustPanic(func() { Coerce(*new(elems), map[string]any{"m": map[string]any{"a": map[string]any{}}}) })
	})
	withDeadline(t, "Coerce: null into them still converts", func() error {
		got := Coerce(*new(elems), map[string]any{"s": []any{nil}, "m": map[string]any{"a": nil}})
		if len(got.S) != 1 || got.S[0] != nil || got.M["a"] != nil {
			return fmt.Errorf("elems = %#v", got)
		}
		return nil
	})
}

// Whether a conversion may fall back to JSON depends on the value as well
// as the type: a pointer cycle the value leaves `null` or absent does not
// stop the fallback (which a map with integer keys needs), and one it fills
// with a non-null value fails at once.
type cycleNode struct {
	Next *cycleNode `json:"next"`
	N    float64    `json:"n"`
}

func TestReshapeFallbackLooksAtTheValue(t *testing.T) {
	mustPanic := func(f func()) error {
		panicked := false
		func() {
			defer func() { panicked = recover() != nil }()
			f()
		}()
		if !panicked {
			return fmt.Errorf("converted, want the conversion panic")
		}
		return nil
	}
	type dest struct {
		Next   recP           `json:"next"`
		Labels map[int]string `json:"labels"`
	}
	type pairDest struct {
		A      recA           `json:"a"`
		Labels map[int]string `json:"labels"`
	}
	type elemDest struct {
		S      []recP          `json:"s"`
		M      map[string]recP `json:"m"`
		Labels map[int]string  `json:"labels"`
	}
	labels := map[string]any{"1": "ok"}
	withDeadline(t, "a null cycle beside an integer-keyed map converts through JSON", func() error {
		got := Coerce(*new(dest), map[string]any{"next": nil, "labels": labels})
		if got.Next != nil || got.Labels[1] != "ok" {
			return fmt.Errorf("dest = %#v", got)
		}
		return nil
	})
	withDeadline(t, "an absent cycle beside an integer-keyed map converts through JSON", func() error {
		got := Coerce(*new(dest), map[string]any{"labels": labels})
		if got.Next != nil || got.Labels[1] != "ok" {
			return fmt.Errorf("dest = %#v", got)
		}
		return nil
	})
	withDeadline(t, "a non-null cycle still fails at once", func() error {
		return mustPanic(func() { Coerce(*new(dest), map[string]any{"next": map[string]any{}, "labels": labels}) })
	})
	withDeadline(t, "type A *B; type B *A: null converts, non-null fails", func() error {
		got := Coerce(*new(pairDest), map[string]any{"a": nil, "labels": labels})
		if got.A != nil || got.Labels[1] != "ok" {
			return fmt.Errorf("pairDest = %#v", got)
		}
		return mustPanic(func() { Coerce(*new(pairDest), map[string]any{"a": []any{}, "labels": labels}) })
	})
	withDeadline(t, "slice and map elements of type P *P: null converts, non-null fails", func() error {
		got := Coerce(*new(elemDest), map[string]any{"s": []any{nil}, "m": map[string]any{"a": nil}, "labels": labels})
		if len(got.S) != 1 || got.S[0] != nil || got.M["a"] != nil || got.Labels[1] != "ok" {
			return fmt.Errorf("elemDest = %#v", got)
		}
		if err := mustPanic(func() { Coerce(*new(elemDest), map[string]any{"s": []any{map[string]any{}}, "labels": labels}) }); err != nil {
			return err
		}
		return mustPanic(func() { Coerce(*new(elemDest), map[string]any{"m": map[string]any{"a": []any{}}, "labels": labels}) })
	})
	withDeadline(t, "top-level type P *P fails, through Coerce and OptOf", func() error {
		if err := mustPanic(func() { Coerce(*new(recP), map[string]any{}) }); err != nil {
			return err
		}
		return mustPanic(func() { OptOf[recP]([]any{}) })
	})
	withDeadline(t, "an Opt of type P *P after an integer-keyed map: null converts, non-null fails", func() error {
		type optDest struct {
			Labels map[int]string `json:"labels"`
			O      Opt[recP]      `json:"o"`
		}
		got := Coerce(*new(optDest), map[string]any{"labels": labels, "o": nil})
		if got.Labels[1] != "ok" || !got.O.Passed() || got.O.V() != nil {
			return fmt.Errorf("optDest = %#v", got)
		}
		return mustPanic(func() { Coerce(*new(optDest), map[string]any{"labels": labels, "o": map[string]any{}}) })
	})
	withDeadline(t, "a cycle through a struct converts with its data", func() error {
		type withLabels struct {
			Node   cycleNode      `json:"node"`
			Labels map[int]string `json:"labels"`
		}
		got := Coerce(*new(withLabels), map[string]any{
			"node":   map[string]any{"n": float64(1), "next": map[string]any{"n": float64(2)}},
			"labels": labels,
		})
		if got.Node.Next == nil || got.Node.Next.N != 2 || got.Labels[1] != "ok" {
			return fmt.Errorf("withLabels = %#v", got)
		}
		return nil
	})
}

// A map with integer keys is built member by member too, so a value beside
// it keeps what JSON cannot carry; a key that does not parse, or a key type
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
type EmbeddedCycle struct {
	P recP `json:"p"`
	N float64
}

type EmbeddedPlain struct {
	Inner string `json:"inner"`
	K     float64
}

func TestReshapeMatchesJSONFieldResolution(t *testing.T) {
	type viaPtr struct {
		*EmbeddedCycle
		Fixed [1]int `json:"fixed"`
	}
	type viaValue struct {
		EmbeddedCycle
		Fixed [1]int `json:"fixed"`
	}
	mustPanic := func(f func()) error {
		panicked := false
		func() {
			defer func() { panicked = recover() != nil }()
			f()
		}()
		if !panicked {
			return fmt.Errorf("converted, want the conversion panic")
		}
		return nil
	}
	fixed := []any{float64(7)}
	withDeadline(t, "a promoted P through an embedded pointer: non-null fails", func() error {
		return mustPanic(func() { Coerce(*new(viaPtr), map[string]any{"fixed": fixed, "p": map[string]any{}}) })
	})
	withDeadline(t, "a promoted P through an embedded value: non-null fails", func() error {
		return mustPanic(func() { Coerce(*new(viaValue), map[string]any{"fixed": fixed, "p": map[string]any{}}) })
	})
	withDeadline(t, "a promoted P: null and absent convert", func() error {
		got := Coerce(*new(viaPtr), map[string]any{"fixed": fixed, "p": nil, "N": float64(2)})
		if got.Fixed[0] != 7 || got.EmbeddedCycle == nil || got.EmbeddedCycle.P != nil || got.EmbeddedCycle.N != 2 {
			return fmt.Errorf("viaPtr = %#v", got)
		}
		got2 := Coerce(*new(viaValue), map[string]any{"fixed": fixed})
		if got2.Fixed[0] != 7 || got2.P != nil {
			return fmt.Errorf("viaValue = %#v", got2)
		}
		return nil
	})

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
