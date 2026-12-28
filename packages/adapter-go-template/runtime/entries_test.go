package bf

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
	"text/template"
)

func TestMapEntries(t *testing.T) {
	got, ok := MapEntries[string](map[string]string{"b": "2", "a": "1"})
	want := []Entry[string]{{"a", "1"}, {"b", "2"}}
	if !ok || !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, %v", got, ok)
	}
	if n, ok := MapEntries[float64](map[string]any{"a": 3}); !ok || n[0].Value != 3 {
		t.Fatalf("an int converts to float64: got %v, %v", n, ok)
	}
	for _, m := range []any{nil, Undefined, []string{"a"}, map[string]any{"a": 1}, map[string]any{"a": nil}} {
		if got, ok := MapEntries[string](m); ok {
			t.Fatalf("%#v: got %v", m, got)
		}
	}
}

func TestMapEntriesKeyOrder(t *testing.T) {
	m := map[string]string{}
	want := []string{"0", "2", "10", "4294967294", "-1", "01", "1.5", "4294967295", "a"}
	for _, k := range want {
		m[k] = k
	}
	entries, ok := MapEntries[string](m)
	got := make([]string, len(entries))
	for i, e := range entries {
		got[i] = e.Key
	}
	if !ok || !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, %v", got, ok)
	}
}

func TestJSOrderRange(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`{{range $k, $v := bf_js_order .}}{{$k}}={{.}};{{end}}`))
	for name, c := range map[string]struct {
		in   any
		want string
	}{
		"index keys":       {map[string]int{"10": 0, "2": 1, "a": 2, "-1": 3}, "2=1;10=0;-1=3;a=2;"},
		"any values":       {map[string]any{"10": "x", "2": false}, "2=false;10=x;"},
		"pointer":          {&map[string]string{"10": "x", "2": "y"}, "2=y;10=x;"},
		"no index keys":    {map[string]int{"b": 2, "a": 1}, "a=1;b=2;"},
		"empty":            {map[string]int{}, ""},
		"nil map":          {map[string]int(nil), ""},
		"nil":              {nil, ""},
		"omitted optional": {Undefined, ""},
	} {
		var out strings.Builder
		if err := tmpl.Execute(&out, c.in); err != nil || out.String() != c.want {
			t.Errorf("%s: got %q, %v; want %q", name, out.String(), err, c.want)
		}
	}
}

func TestStructOrder(t *testing.T) {
	type inner struct{ N int }
	type object struct {
		B       string      `json:"b"`
		Ten     int         `json:"10"`
		A       float64     `json:"a-b"`
		Two     bool        `json:"2"`
		Skipped string      `json:"-"`
		Empty   string      `json:"empty,omitempty"`
		Absent  Opt[string] `json:"absent,omitzero"`
		Undef   Opt[string] `json:"undef,omitzero"`
		Null    Opt[string] `json:"null,omitzero"`
		Set     Opt[string] `json:"set,omitzero"`
		NoPtr   *inner      `json:"noPtr,omitzero"`
		NilPtr  *inner      `json:"nilPtr"`
		Str     *string     `json:"str"`
		Untag   int
		hidden  int
	}
	s := "p"
	o := object{B: "x", Ten: 1, A: 1.5, Undef: Undef[string](), Null: Null[string](), Set: Some("s"), Str: &s}
	render := func(helper string, v any) (string, error) {
		tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(`{{range $k, $v := ` + helper + ` .}}{{$k}}={{bf_json $v}};{{end}}`))
		var out strings.Builder
		err := tmpl.Execute(&out, v)
		return strings.ReplaceAll(out.String(), "&#34;", `"`), err
	}
	want := `2=false;10=1;b="x";a-b=1.5;null=null;set="s";nilPtr=null;str="p";Untag=0;`
	for _, v := range []any{o, &o, Some(o)} {
		if got, err := render("bf_struct_order", v); err != nil || got != want {
			t.Errorf("got  %s, %v\nwant %s", got, err, want)
		}
	}
	if got, err := render("bf_struct_order", (*object)(nil)); err != nil || got != "" {
		t.Errorf("nil pointer: got %q, %v", got, err)
	}
	if got, err := render("bf_struct_order", map[string]int{"b": 1, "2": 2}); err != nil || got != "2=2;b=1;" {
		t.Errorf("a map is ordered as bf_js_order orders it: got %q, %v", got, err)
	}
	if _, err := render("bf_js_order", o); err == nil {
		t.Error("bf_js_order iterates a struct")
	}
}

// The keys are the ones the client parses from Go's own JSON of the struct.
func TestStructEntriesMatchJSON(t *testing.T) {
	type object struct {
		Z []int          `json:"z,omitempty"`
		Y map[string]int `json:"y,omitzero"`
		X [0]int         `json:"x,omitempty"`
		W any            `json:"w,omitempty"`
		V struct{}       `json:"v,omitempty"`
		U int            `json:",omitempty"`
	}
	for _, o := range []object{{}, {Z: []int{}, Y: map[string]int{}, W: 0, U: 1}} {
		data, err := json.Marshal(o)
		if err != nil {
			t.Fatal(err)
		}
		d := json.NewDecoder(strings.NewReader(string(data)))
		var want []string
		if _, err := d.Token(); err != nil {
			t.Fatal(err)
		}
		for d.More() {
			key, _ := d.Token()
			var skip any
			if err := d.Decode(&skip); err != nil {
				t.Fatal(err)
			}
			want = append(want, key.(string))
		}
		var got []string
		entries, ok := structEntries(reflect.ValueOf(o))
		for _, e := range entries {
			got = append(got, e.Key)
		}
		if !ok || !reflect.DeepEqual(got, want) {
			t.Errorf("got %v, want %v", got, want)
		}
	}
}

func TestMapEntriesKeepsNilAsAnyValue(t *testing.T) {
	entries, ok := MapEntries[any](map[string]any{"b": nil, "a": 1.0})
	if !ok || len(entries) != 2 || entries[0].Value != 1.0 || entries[1].Key != "b" || entries[1].Value != nil {
		t.Fatalf("got %#v, %v", entries, ok)
	}
}
