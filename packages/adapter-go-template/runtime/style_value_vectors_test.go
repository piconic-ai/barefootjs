package bf

import (
	"encoding/json"
	"html"
	"math"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

// styleValueVectorsPath is the golden file the shared reference
// (packages/shared/src/style-value.ts) generates: how a value of a style
// object is written. It only exists in the monorepo checkout, so the test
// skips elsewhere.
const styleValueVectorsPath = "../../adapter-tests/vectors/style-values.json"

var capitalLetter = regexp.MustCompile(`[A-Z]`)

func TestStyleValueVectors(t *testing.T) {
	data, err := os.ReadFile(styleValueVectorsPath)
	if os.IsNotExist(err) {
		t.Skip("style-value vectors not available outside the monorepo checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Cases []struct {
			Note    string `json:"note"`
			Key     string `json:"key"`
			CSSName string `json:"cssName"`
			Value   any    `json:"value"`
			Expect  string `json:"expect"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	special := map[string]float64{
		"NaN": math.NaN(), "Infinity": math.Inf(1), "-Infinity": math.Inf(-1), "-0": math.Copysign(0, -1),
	}
	for _, c := range file.Cases {
		values := []any{c.Value}
		if sentinel, ok := c.Value.(map[string]any); ok {
			values = []any{special[sentinel["$num"].(string)]}
		} else if n, ok := c.Value.(float64); ok && n == math.Trunc(n) && math.Abs(n) < 1e15 {
			// A Go template passes an integer literal or field as an int.
			values = append(values, int(n))
		}
		spreadName := capitalLetter.ReplaceAllStringFunc(c.Key, func(m string) string { return "-" + strings.ToLower(m) })
		for _, value := range values {
			if got, want := string(StyleObjectToCSS(c.CSSName, value)), c.CSSName+":"+c.Expect; got != want {
				t.Errorf("%s: style_object(%q, %#v) = %q, want %q", c.Note, c.CSSName, value, got, want)
			}
			got := string(SpreadAttrs(map[string]any{"style": map[string]any{c.Key: value}}))
			if want := `style="` + spreadName + ":" + c.Expect + `"`; got != want {
				t.Errorf("%s: spread style %q: %#v = %q, want %q", c.Note, c.Key, value, got, want)
			}
		}
	}
}

// Which declarations of a spread `style` object are written at all.
func TestStyleDeclarationVectors(t *testing.T) {
	data, err := os.ReadFile(styleValueVectorsPath)
	if os.IsNotExist(err) {
		t.Skip("style-value vectors not available outside the monorepo checkout")
	}
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Declarations []struct {
			Note   string  `json:"note"`
			Key    string  `json:"key"`
			Value  string  `json:"value"`
			Expect *string `json:"expect"`
		} `json:"declarations"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Declarations) == 0 {
		t.Fatal("no declaration cases")
	}
	css := func(attr string) string {
		return html.UnescapeString(strings.TrimSuffix(strings.TrimPrefix(attr, `style="`), `"`))
	}
	for _, c := range file.Declarations {
		own, beside := "", "z-index:2"
		if c.Expect != nil {
			own, beside = *c.Expect, *c.Expect+";z-index:2"
		}
		got := css(string(SpreadAttrs(map[string]any{"style": map[string]any{c.Key: c.Value}})))
		if got != own {
			t.Errorf("%s: spread style = %q, want %q", c.Note, got, own)
		}
		got = css(string(SpreadAttrs(map[string]any{"style": map[string]any{c.Key: c.Value, "zIndex": 2}})))
		if got != beside {
			t.Errorf("%s: spread style with a sibling = %q, want %q", c.Note, got, beside)
		}
		if c.Key == "content" {
			if got := html.UnescapeString(string(StyleObjectToCSS(c.Key, c.Value))); got != own {
				t.Errorf("%s: style_object = %q, want %q", c.Note, got, own)
			}
		}
	}
}

type cssSize int

func (s cssSize) String() string { return strconv.Itoa(int(s)) + "em" }

type cssError float64

func (cssError) Error() string { return "auto" }

// A numeric kind that writes its own text is that text, and a boolean is not a
// number: neither gets a unit.
func TestStyleValueKeepsOwnText(t *testing.T) {
	size := cssSize(3)
	for _, c := range []struct {
		value any
		want  string
	}{
		{time.Second, "1s"},
		{size, "3em"},
		{&size, "3em"},
		{cssError(1), "auto"},
		{false, "false"},
		{true, "true"},
	} {
		if got, want := string(StyleObjectToCSS("width", c.value)), "width:"+c.want; got != want {
			t.Errorf("style_object(%#v) = %q, want %q", c.value, got, want)
		}
		if got, _ := StyleToCss(map[string]any{"width": c.value}); got != "width:"+c.want {
			t.Errorf("StyleToCss(%#v) = %q, want %q", c.value, got, "width:"+c.want)
		}
	}
}

// A pointer to a number is the number.
func TestStyleValueThroughAPointer(t *testing.T) {
	width, big, none := 1.5, 1500000.0, (*float64)(nil)
	for _, c := range []struct {
		name  string
		value any
		want  string
	}{
		{"width", &width, "1.5px"},
		{"width", &big, "1500000px"},
		{"opacity", &width, "1.5"},
		{"width", none, ""},
	} {
		if got, want := string(StyleObjectToCSS(c.name, c.value)), c.name+":"+c.want; got != want {
			t.Errorf("style_object(%q, %v) = %q, want %q", c.name, c.want, got, want)
		}
	}
}
