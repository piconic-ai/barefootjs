package bf

import (
	"encoding/json"
	"math"
	"os"
	"regexp"
	"strings"
	"testing"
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
