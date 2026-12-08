package bf

import (
	"html/template"
	"regexp"
	"strings"
	"testing"
)

// likeButtonProps / counterProps mirror what the go-template adapter
// generates for `LikeButton({ id, initial })` and `Counter({ start = 5 })`:
// the constructor seeds defaults and records the caller's props for bf-p.
type likeButtonProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	BfDataKey     string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	ID            float64                `json:"id"`
	Initial       float64                `json:"initial"`
	Likes         float64                `json:"-"`
	Liked         bool                   `json:"-"`
}

func newLikeButtonProps(id, initial float64) likeButtonProps {
	return likeButtonProps{
		BfCallerProps: map[string]interface{}{"id": id, "initial": initial},
		ID:            id, Initial: initial, Likes: initial,
	}
}

type counterProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	Start         float64                `json:"start"`
	Count         float64                `json:"-"`
}

const islandTemplates = `{{define "LikeButton" -}}
{{if .Scripts}}{{.Scripts.RegisterPreload "/client/runtime.js"}}{{.Scripts.Register "/client/LikeButton.js"}}{{end -}}
<button class="like" bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}} {{bfPropsAttr .}}>{{if .Liked}}{{"♥"}}{{else}}{{"♡"}}{{end}}{{" "}}{{bf_text .Likes}}</button>
{{- end}}
{{define "Counter" -}}
{{if .Scripts}}{{.Scripts.RegisterPreload "/client/runtime.js"}}{{.Scripts.Register "/client/Counter.js"}}{{end -}}
<button class="counter" bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}} {{bfPropsAttr .}}>{{bf_text .Count}}</button>
{{- end}}
{{define "index" -}}
{{range .Entries}}<article><h2>{{.Title}}</h2>{{bf_island "LikeButton" .Like $.Islands}}</article>
{{end}}{{bf_island "Counter" .Counter $.Islands}}
{{$.Islands.ScriptTags}}
{{- end}}`

type islandEntry struct {
	Title string
	Like  likeButtonProps
}

func TestIslandFromHostTemplate(t *testing.T) {
	root := template.New("").Funcs(FuncMap())
	root.Funcs(TemplateFuncMap(root))
	template.Must(root.Parse(islandTemplates))

	data := map[string]interface{}{
		"Entries": []islandEntry{
			{Title: "<First>", Like: newLikeButtonProps(1, 12)},
			{Title: "Second", Like: newLikeButtonProps(2, 3)},
		},
		"Counter": counterProps{BfCallerProps: map[string]interface{}{}, Start: 5, Count: 5},
		"Islands": NewIslands(),
	}
	var buf strings.Builder
	if err := root.ExecuteTemplate(&buf, "index", data); err != nil {
		t.Fatal(err)
	}
	html := buf.String()

	scopes := regexp.MustCompile(`bf-s="([^"]+)"`).FindAllStringSubmatch(html, -1)
	if len(scopes) != 3 {
		t.Fatalf("want 3 islands, got %d:\n%s", len(scopes), html)
	}
	seen := map[string]bool{}
	for _, m := range scopes {
		seen[m[1]] = true
	}
	if len(seen) != 3 {
		t.Errorf("islands share a scope id: %v", scopes)
	}
	if !regexp.MustCompile(`^likeButton_[a-z0-9]{6}$`).MatchString(scopes[0][1]) {
		t.Errorf("scope id shape: %q", scopes[0][1])
	}
	for _, want := range []string{
		`<article><h2>&lt;First&gt;</h2><button class="like" bf-s="` + scopes[0][1] + `" bf-r="" bf-p="{&#34;id&#34;:1,&#34;initial&#34;:12}">♡ 12</button></article>`,
		`bf-p="{&#34;id&#34;:2,&#34;initial&#34;:3}">♡ 3</button>`,
		`bf-p="{}">5</button>`,
	} {
		if !strings.Contains(html, want) {
			t.Errorf("missing %q in:\n%s", want, html)
		}
	}
	if got := strings.Count(html, `<script type="module" src="/client/LikeButton.js"></script>`); got != 1 {
		t.Errorf("LikeButton script emitted %d times", got)
	}
	if got := strings.Count(html, `href="/client/runtime.js"`); got != 1 {
		t.Errorf("runtime preload emitted %d times", got)
	}
}

func TestIslandRendersACopy(t *testing.T) {
	root := template.New("").Funcs(FuncMap())
	root.Funcs(TemplateFuncMap(root))
	template.Must(root.Parse(islandTemplates))
	r := NewRenderer(root, nil)
	islands := NewIslands()

	props := newLikeButtonProps(1, 1)
	a := r.Island("LikeButton", props, islands)
	b := r.Island("LikeButton", &props, islands)
	if props.ScopeID != "" || props.BfIsRoot || props.Scripts != nil {
		t.Errorf("caller props mutated: %+v", props)
	}
	scope := regexp.MustCompile(`bf-s="([^"]+)"`)
	if scope.FindStringSubmatch(string(a))[1] == scope.FindStringSubmatch(string(b))[1] {
		t.Errorf("two renders of one Props value share a scope id")
	}
	if got := len(islands.Scripts.Scripts()); got != 1 {
		t.Errorf("want 1 script, got %d", got)
	}
}

// panelProps / panelItemProps mirror a constructor-built parent: the
// constructor assigns no id. It records where each child is mounted (the slot
// the child takes the scope of, or the slot a loop row is minted under), and the
// render assigns every id and host link from those positions.
type panelItemProps struct {
	ScopeID   string           `json:"-"`
	BfParent  string           `json:"-"`
	BfMount   string           `json:"-"`
	BfSlot    bool             `json:"-"`
	Scripts   *ScriptCollector `json:"-"`
	BfIsChild bool             `json:"-"`
	Label     string           `json:"label"`
}

type panelProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	Item          panelItemProps         `json:"-"`
	Rows          []panelRow             `json:"-"`
}

// PanelRowProps is a loop row's component Props. Customer is an ordinary model
// whose JSON-visible `ScopeID` field is user data.
type PanelRowProps struct {
	ScopeID  string           `json:"-"`
	BfParent string           `json:"-"`
	BfMount  string           `json:"-"`
	Scripts  *ScriptCollector `json:"-"`
	Customer customerModel    `json:"customer"`
}

type customerModel struct {
	ScopeID string `json:"scopeID"`
}

// panelRow is the generated loop wrapper shape: the row's Props embedded by
// value, plus a slot for the row body's child, which derives from the row.
type panelRow struct {
	PanelRowProps
	Child panelItemProps `json:"-"`
}

func newPanelProps() panelProps {
	return panelProps{
		BfCallerProps: map[string]interface{}{},
		Item:          panelItemProps{BfMount: "s0", BfSlot: true, Label: "a"},
		Rows: []panelRow{{
			PanelRowProps: PanelRowProps{BfMount: "s1", Customer: customerModel{ScopeID: "customer_123"}},
			Child:         panelItemProps{BfMount: "s1", BfSlot: true},
		}},
	}
}

func TestIslandAssignsScopesToConstructorBuiltProps(t *testing.T) {
	root := template.New("").Funcs(FuncMap())
	root.Funcs(TemplateFuncMap(root))
	template.Must(root.Parse(`{{define "Panel" -}}
<div bf-s="{{bfScopeAttr .}}">{{with .Item}}<i bf-s="{{.ScopeID}}" data-parent="{{.BfParent}}"></i>{{end}}{{range .Rows}}<b bf-s="{{.ScopeID}}" data-parent="{{.BfParent}}"><u bf-s="{{.Child.ScopeID}}" data-parent="{{.Child.BfParent}}">{{.Customer.ScopeID}}</u></b>{{end}}</div>
{{- end}}`))
	r := NewRenderer(root, nil)
	islands := NewIslands()

	props := newPanelProps()
	a := string(r.Island("Panel", props, islands))
	b := string(r.Island("Panel", &props, islands))

	re := regexp.MustCompile(`^<div bf-s="(panel_[0-9a-z]{6})"><i bf-s="([^"]+)" data-parent="([^"]+)"></i><b bf-s="([^"]+)" data-parent="([^"]+)"><u bf-s="([^"]+)" data-parent="([^"]+)">([^<]*)</u></b></div>$`)
	ma, mb := re.FindStringSubmatch(a), re.FindStringSubmatch(b)
	if ma == nil || mb == nil {
		t.Fatalf("unexpected markup:\n%s\n%s", a, b)
	}
	// Two islands of one name, placed by the host with no call path, are told
	// apart by the occurrence number: render order.
	if ma[1] == mb[1] {
		t.Errorf("each island needs its own root scope: %q %q", ma[1], mb[1])
	}
	for _, m := range [][]string{ma, mb} {
		if m[2] != m[1]+"_s0" || m[3] != m[1] {
			t.Errorf("slotted child not under its root: %v", m)
		}
		if !regexp.MustCompile(`^PanelRow_[0-9a-z]{6}$`).MatchString(m[4]) || m[5] != m[1] {
			t.Errorf("loop row not minted under its root: %v", m)
		}
		// What the row's forwarded children render belongs to the host that wrote
		// the loop, at its slot: not to the row component.
		if m[6] != m[1]+"_s1" || m[7] != m[1] {
			t.Errorf("a wrapper's child is not at the host's slot: %v", m)
		}
		if m[8] != "customer_123" {
			t.Errorf("a model's own ScopeID field is data and must be kept: %v", m)
		}
	}
	// A row owns portals and nested children by its scope id, which the
	// client resolves document-wide: two islands must not share it.
	if ma[4] == mb[4] {
		t.Errorf("both islands share the loop row id %q", ma[4])
	}
	if props.ScopeID != "" || props.Item.ScopeID != "" || props.Rows[0].ScopeID != "" || props.Rows[0].Child.ScopeID != "" || props.Rows[0].BfParent != "" {
		t.Errorf("caller props mutated: %+v", props)
	}
	// The same page rendered again from a fresh set gives the same ids.
	again := string(r.Island("Panel", newPanelProps(), NewIslands()))
	if again != a {
		t.Errorf("a render is not deterministic:\n%s\n%s", a, again)
	}
}
