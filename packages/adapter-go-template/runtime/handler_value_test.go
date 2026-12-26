package bf

import (
	"bytes"
	"html/template"
	"math"
	"strings"
	"testing"
)

// TestHandlerValue renders bf_handler_value where a value of an event
// handler's template literal can stand. html/template decides which place it
// is, so a number or a boolean is written as such in code and as text inside
// a string, a template literal and a regular expression.
func TestHandlerValue(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		"<i onclick=\"f({{bf_handler_value 0 .}}, '{{bf_handler_value 0 .}}', `{{bf_handler_value 0 .}}`, /a{{bf_handler_value 0 .}}/)\"></i>"))
	type named int
	const quoted = "f(&#34;%&#34;, '%', `%`, /a~/)"
	const typed = "f( % , '%', `%`, /a~/)"
	tests := []struct {
		name  string
		value any
		form  string
		text  string
	}{
		{"int", 42, typed, "42"},
		{"zero", 0, typed, "0"},
		{"true", true, typed, "true"},
		{"false", false, typed, "false"},
		{"float", 1234567.5, typed, "1234567.5"},
		{"seven digits", float64(1234567890), typed, "1234567890"},
		{"negative zero", math.Copysign(0, -1), typed, "0"},
		{"float32", float32(0.1), typed, "0.1"},
		{"named number", named(7), typed, "7"},
		{"int64 in range", int64(1<<53 - 1), typed, "9007199254740991"},
		// JavaScript reads these digits as another number.
		{"int64 out of range", int64(1<<53 + 1), quoted, "9007199254740993"},
		{"NaN", math.NaN(), quoted, "NaN"},
		{"infinity", math.Inf(1), quoted, "Infinity"},
		// Anything else is converted as bf_to_string does.
		{"string of digits", "42", quoted, "42"},
		{"string true", "true", quoted, "true"},
		{"nil", nil, quoted, "null"},
		{"undefined", Undefined, quoted, "undefined"},
		{"list", []any{1, 2}, quoted, "1,2"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var buf bytes.Buffer
			if err := tmpl.Execute(&buf, tt.value); err != nil {
				t.Fatal(err)
			}
			form := strings.NewReplacer("%", tt.text, "~", strings.ReplaceAll(tt.text, ".", `\.`))
			want := `<i onclick="` + form.Replace(tt.form) + `"></i>`
			if got := buf.String(); got != want {
				t.Errorf("got  %s\nwant %s", got, want)
			}
		})
	}
}

// Only a number and a boolean are typed: any other value is the plain string
// bf_to_string gives, which html/template escapes as it does without the
// helper.
func TestHandlerValueKeepsStringsPlain(t *testing.T) {
	for _, v := range []any{
		"1); g(", `"); g("`, "'", "</script>", "*/", "`${g()}`",
		template.JS("g()"), template.JSStr("g()"), template.HTML("<b>"),
		[]any{"a", "b"}, map[string]any{"a": 1}, struct{ A int }{1}, nil,
	} {
		got, ok := handlerValue(0, v).(string)
		if !ok || got != ToString(v) {
			t.Errorf("handlerValue(0, %#v) = %#v, want the string %q", v, handlerValue(0, v), ToString(v))
		}
	}
}

// One value that has no JavaScript literal leaves every value of the handler
// a string.
func TestHandlerValueDecidesForAllValues(t *testing.T) {
	tmpl := template.Must(template.New("t").Funcs(FuncMap()).Parse(
		`<i onclick="f({{bf_handler_value 0 .A .B}} + {{bf_handler_value 1 .A .B}})"></i>`))
	const quoted = `<i onclick="f(&#34;2&#34; + &#34;%&#34;)"></i>`
	tests := []struct {
		name string
		b    any
		want string
	}{
		{"number", 3, `<i onclick="f( 2  +  3 )"></i>`},
		{"infinity", math.Inf(1), strings.ReplaceAll(quoted, "%", "Infinity")},
		{"negative infinity", math.Inf(-1), strings.ReplaceAll(quoted, "%", "-Infinity")},
		{"NaN", math.NaN(), strings.ReplaceAll(quoted, "%", "NaN")},
		{"int64 out of range", int64(1<<53 + 1), strings.ReplaceAll(quoted, "%", "9007199254740993")},
		{"string", "3", strings.ReplaceAll(quoted, "%", "3")},
		{"nil", nil, strings.ReplaceAll(quoted, "%", "null")},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var buf bytes.Buffer
			if err := tmpl.Execute(&buf, map[string]any{"A": 2, "B": tt.b}); err != nil {
				t.Fatal(err)
			}
			if got := buf.String(); got != tt.want {
				t.Errorf("got  %s\nwant %s", got, tt.want)
			}
		})
	}
}
