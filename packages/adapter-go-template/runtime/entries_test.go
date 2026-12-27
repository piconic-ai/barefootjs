package bf

import (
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
