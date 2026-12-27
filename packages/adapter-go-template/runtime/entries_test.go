package bf

import (
	"reflect"
	"testing"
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
