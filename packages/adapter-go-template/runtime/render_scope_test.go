package bf

import (
	"html/template"
	"regexp"
	"strings"
	"testing"
	"time"
)

// The scope walk is wired into the public renderer by renderComponentInto
// (Render, RenderFragment, Island). These tests go through that wiring, with
// Props shaped like generated ones, because the walk alone does not show what a
// render writes: what the wiring does after it (script collectors, the child
// flag) and what it does to props a caller reuses.

type renderLeaf struct {
	ScopeID   string           `json:"-"`
	BfIsRoot  bool             `json:"-"`
	BfIsChild bool             `json:"-"`
	BfParent  string           `json:"-"`
	BfMount   string           `json:"-"`
	BfSlot    bool             `json:"-"`
	BfUnit    string           `json:"-"`
	BfCall    string           `json:"-"`
	BfRow     string           `json:"-"`
	Scopes    *ScopeSet        `json:"-"`
	Scripts   *ScriptCollector `json:"-"`
	Label     string           `json:"label"`
}

type renderMid struct {
	ScopeID   string           `json:"-"`
	BfIsRoot  bool             `json:"-"`
	BfIsChild bool             `json:"-"`
	BfParent  string           `json:"-"`
	BfMount   string           `json:"-"`
	BfSlot    bool             `json:"-"`
	BfCall    string           `json:"-"`
	BfRow     string           `json:"-"`
	Scopes    *ScopeSet        `json:"-"`
	Scripts   *ScriptCollector `json:"-"`
	Leaf      renderLeaf       `json:"-"`
	// Body is markup a constructor baked for children that take the host's scope.
	Body template.HTML `json:"-"`
}

type renderHost struct {
	ScopeID   string           `json:"-"`
	BfIsRoot  bool             `json:"-"`
	BfIsChild bool             `json:"-"`
	BfParent  string           `json:"-"`
	BfMount   string           `json:"-"`
	BfCall    string           `json:"-"`
	BfRow     string           `json:"-"`
	Scopes    *ScopeSet        `json:"-"`
	Scripts   *ScriptCollector `json:"-"`
	Leaf      renderLeaf       `json:"-"`
	Mid       renderMid        `json:"-"`
}

const renderTemplates = `{{define "renderLeaf" -}}
{{if .Scripts}}{{.Scripts.Register "/client/leaf.js"}}{{end -}}
<i bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}}>{{.Label}}</i>
{{- end}}
{{define "renderMid" -}}
{{if .Scripts}}{{.Scripts.Register "/client/mid.js"}}{{end -}}
<b bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}}>{{template "renderLeaf" .Leaf}}{{.Body}}</b>
{{- end}}
{{define "renderHost" -}}
{{if .Scripts}}{{.Scripts.Register "/client/host.js"}}{{end -}}
<div bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}}>{{template "renderLeaf" .Leaf}}{{template "renderMid" .Mid}}</div>
{{- end}}
{{define "renderNested" -}}
{{if .Scripts}}{{.Scripts.Register "/client/host.js"}}{{end -}}
<div bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}}>{{template "renderMid" .Mid}}</div>
{{- end}}`

func newRenderer(t *testing.T) *Renderer {
	t.Helper()
	root := template.New("").Funcs(FuncMap())
	template.Must(root.Parse(renderTemplates))
	return NewRenderer(root, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
}

// attrsOf returns the attribute text of the opening tag that carries bf-s="id".
func attrsOf(t *testing.T, html, id string) string {
	t.Helper()
	m := regexp.MustCompile(`<[a-z]+ bf-s="` + regexp.QuoteMeta(id) + `"([^>]*)>`).FindStringSubmatch(html)
	if m == nil {
		t.Fatalf("no element with bf-s=%q in %s", id, html)
	}
	return m[1]
}

// A region child that is a direct child of the root keeps its root marker and
// names its call site: the wiring must not mark it a child of the host.
func TestRender_IndependentRootDirectChildKeepsItsRootMarker(t *testing.T) {
	region := RegionUnitTag("main")
	h := renderHost{Leaf: renderLeaf{BfMount: "s0", BfSlot: true, BfUnit: region, Label: "x"}}
	html := string(newRenderer(t).Island("renderHost", &h, NewIslands()))

	// Island renders a copy: read the child's id from the markup.
	m := regexp.MustCompile(`<i bf-s="([^"]+)"`).FindStringSubmatch(html)
	if m == nil {
		t.Fatalf("no leaf in %s", html)
	}
	attrs := attrsOf(t, html, m[1])
	if !strings.Contains(attrs, `bf-r=""`) {
		t.Errorf("an independent root carries bf-r, got %q", attrs)
	}
	if !strings.Contains(attrs, `bf-call="renderHost_`) || !strings.HasSuffix(strings.Split(attrs, `bf-call="`)[1][:strings.Index(strings.Split(attrs, `bf-call="`)[1], `"`)], "_s0") {
		t.Errorf("an independent root names its slot in bf-call, got %q", attrs)
	}
	if strings.Contains(attrs, "bf-h=") || strings.Contains(attrs, "bf-m=") {
		t.Errorf("an independent root names no host, got %q", attrs)
	}
}

// An independent root registers its own client script at any depth, also when
// the host above it was assigned before the response's collector was installed.
func TestRender_NestedIndependentRootRegistersItsScript(t *testing.T) {
	region := RegionUnitTag("main")
	h := renderHost{Mid: renderMid{BfMount: "s0", BfSlot: true, Leaf: renderLeaf{BfMount: "s0", BfSlot: true, BfUnit: region}}}
	islands := NewIslands()
	newRenderer(t).Island("renderNested", &h, islands)

	tags := string(islands.ScriptTags())
	for _, want := range []string{"/client/host.js", "/client/mid.js", "/client/leaf.js"} {
		if !strings.Contains(tags, want) {
			t.Errorf("ScriptTags() lacks %s: %s", want, tags)
		}
	}
}

// Props a caller reuses render at each position they are placed: the markup a
// constructor baked for forwarded children names the root it renders under, not
// the one of the first render.
func TestRenderFragment_ReusedPropsPointAtTheirOwnRoot(t *testing.T) {
	h := renderHost{Mid: renderMid{BfMount: "s0", BfSlot: true, Body: template.HTML(`<u data-for="` + ScopeToken + `"></u>`)}}
	islands := NewIslands()
	r := newRenderer(t)
	first := string(r.RenderFragment(RenderOptions{ComponentName: "renderHost", Props: &h}, islands))
	second := string(r.RenderFragment(RenderOptions{ComponentName: "renderHost", Props: &h}, islands))

	id := func(html string) (root, forwarded string) {
		root = regexp.MustCompile(`<div bf-s="([^"]+)"`).FindStringSubmatch(html)[1]
		forwarded = regexp.MustCompile(`data-for="([^"]+)"`).FindStringSubmatch(html)[1]
		return
	}
	r1, f1 := id(first)
	r2, f2 := id(second)
	if r1 == r2 {
		t.Fatalf("two renders of one name share a root id %q", r1)
	}
	if f1 != r1 || f2 != r2 {
		t.Errorf("forwarded markup names the wrong root: first %q under %q, second %q under %q", f1, r1, f2, r2)
	}
}

type renderCategory struct {
	Name     string
	Parent   *renderCategory
	Children []*renderCategory
}

type renderCyclic struct {
	ScopeID  string           `json:"-"`
	BfIsRoot bool             `json:"-"`
	Scripts  *ScriptCollector `json:"-"`
	Scopes   *ScopeSet        `json:"-"`
	Cat      *renderCategory  `json:"-"`
}

// Application data with back-references (a parent pointer, a tree) renders as
// it did before the renderer copied its props: the copy follows a pointer once
// and keeps the shape, instead of recursing for ever.
func TestRender_PropsWithCyclicDataRender(t *testing.T) {
	root := &renderCategory{Name: "root"}
	child := &renderCategory{Name: "child", Parent: root}
	root.Children = []*renderCategory{child}

	tmpl := template.Must(template.New("").Funcs(FuncMap()).Parse(`{{define "renderCyclic"}}{{.Cat.Name}}/{{(index .Cat.Children 0).Name}}/{{(index .Cat.Children 0).Parent.Name}}{{end}}`))
	r := NewRenderer(tmpl, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
	got := r.Render(RenderOptions{ComponentName: "renderCyclic", Props: &renderCyclic{Cat: child.Parent}})
	if got != "root/child/root" {
		t.Errorf("got %q, want root/child/root", got)
	}
}

type renderRowsHost struct {
	ScopeID  string           `json:"-"`
	BfIsRoot bool             `json:"-"`
	Scripts  *ScriptCollector `json:"-"`
	Scopes   *ScopeSet        `json:"-"`
	Rows     []*renderLeaf    `json:"-"`
	Extra    []interface{}    `json:"-"`
	Cat      *renderCategory  `json:"-"`
}

// One Props pointer placed at two positions (two rows of a hand-written host)
// is two instances: the copy gives each its own, so the ids stay apart.
func TestRender_OnePropsPointerInTwoRowsGetsTwoIDs(t *testing.T) {
	shared := &renderLeaf{Label: "x"}
	h := renderRowsHost{Rows: []*renderLeaf{shared, shared}}
	tmpl := template.Must(template.New("").Funcs(FuncMap()).Parse(
		`{{define "renderRowsHost"}}{{range .Rows}}<i bf-s="{{bfScopeAttr .}}"></i>{{end}}{{end}}`))
	r := NewRenderer(tmpl, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
	out := string(r.Render(RenderOptions{ComponentName: "renderRowsHost", Props: &h}))

	ids := regexp.MustCompile(`bf-s="([^"]+)"`).FindAllStringSubmatch(out, -1)
	if len(ids) != 2 || ids[0][1] == ids[1][1] {
		t.Errorf("two rows must have two scope ids, got %s", out)
	}
	if shared.ScopeID != "" {
		t.Errorf("the caller's props must stay untouched, got ScopeID %q", shared.ScopeID)
	}
}

// A container that holds itself renders: the copy remembers the slice it has
// copied.
func TestRender_SelfReferentialSliceRenders(t *testing.T) {
	loop := make([]interface{}, 1)
	loop[0] = loop
	h := renderRowsHost{Extra: loop}
	tmpl := template.Must(template.New("").Funcs(FuncMap()).Parse(`{{define "renderRowsHost"}}ok{{end}}`))
	r := NewRenderer(tmpl, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
	if got := r.Render(RenderOptions{ComponentName: "renderRowsHost", Props: &h}); got != "ok" {
		t.Errorf("got %q", got)
	}
}

// Application data a component only reads is not copied: a model keeps its
// identity (and any back-reference) through the render.
func TestCloneProps_LeavesApplicationDataShared(t *testing.T) {
	cat := &renderCategory{Name: "root"}
	cat.Parent = cat
	h := &renderRowsHost{Cat: cat}
	cp := cloneProps(h).(*renderRowsHost)
	if cp == h {
		t.Fatal("the props themselves are copied")
	}
	if cp.Cat != cat {
		t.Error("application data is shared with the caller")
	}
}

type renderRowsTwice struct {
	ScopeID  string           `json:"-"`
	BfIsRoot bool             `json:"-"`
	Scripts  *ScriptCollector `json:"-"`
	Scopes   *ScopeSet        `json:"-"`
	Left     []renderLeaf     `json:"-"`
	Right    []renderLeaf     `json:"-"`
}

// One row slice rendered in two fields is two placements: each is assigned on
// its own, so the ids differ.
func TestRender_OneRowSliceInTwoFieldsGetsDistinctIDs(t *testing.T) {
	rows := []renderLeaf{{Label: "a"}}
	h := renderRowsTwice{Left: rows, Right: rows}
	tmpl := template.Must(template.New("").Funcs(FuncMap()).Parse(
		`{{define "renderRowsTwice"}}{{range .Left}}<i bf-s="{{bfScopeAttr .}}"></i>{{end}}{{range .Right}}<i bf-s="{{bfScopeAttr .}}"></i>{{end}}{{end}}`))
	r := NewRenderer(tmpl, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
	out := string(r.Render(RenderOptions{ComponentName: "renderRowsTwice", Props: &h}))
	ids := regexp.MustCompile(`bf-s="([^"]+)"`).FindAllStringSubmatch(out, -1)
	if len(ids) != 2 || ids[0][1] == ids[1][1] {
		t.Errorf("two placements of one slice must have two ids, got %s", out)
	}
	if rows[0].ScopeID != "" {
		t.Errorf("the caller's rows must stay untouched, got %q", rows[0].ScopeID)
	}
}

type renderWrapper struct {
	Rows []renderLeaf `json:"-"`
}

type renderEmbedding struct {
	ScopeID  string           `json:"-"`
	BfIsRoot bool             `json:"-"`
	Scripts  *ScriptCollector `json:"-"`
	Scopes   *ScopeSet        `json:"-"`
	renderWrapper
}

// A struct embedded in a component (no scope metadata of its own) is walked as
// the component's own fields, so the copy covers it too: the caller's rows are
// not written to.
func TestRender_EmbeddedWrapperRowsAreNotWrittenTo(t *testing.T) {
	h := renderEmbedding{renderWrapper: renderWrapper{Rows: []renderLeaf{{Label: "a"}}}}
	tmpl := template.Must(template.New("").Funcs(FuncMap()).Parse(
		`{{define "renderEmbedding"}}{{range .Rows}}<i bf-s="{{bfScopeAttr .}}"></i>{{end}}{{end}}`))
	r := NewRenderer(tmpl, func(ctx *RenderContext) string { return string(ctx.ComponentHTML) })
	out := string(r.Render(RenderOptions{ComponentName: "renderEmbedding", Props: &h}))
	if !strings.Contains(out, `bf-s="renderLeaf_`) {
		t.Fatalf("the embedded rows get ids: %s", out)
	}
	if h.Rows[0].ScopeID != "" {
		t.Errorf("the caller's rows must stay untouched, got %q", h.Rows[0].ScopeID)
	}
}

type renderMapsHost struct {
	ScopeID  string                 `json:"-"`
	BfIsRoot bool                   `json:"-"`
	Scripts  *ScriptCollector       `json:"-"`
	Scopes   *ScopeSet              `json:"-"`
	Data     map[string]interface{} `json:"-"`
}

// A graph of shared maps copies in time linear in the number of maps, not in
// the number of paths to them.
func TestCloneProps_SharedMapsCopyLinearly(t *testing.T) {
	m := map[string]interface{}{"leaf": 1}
	for i := 0; i < 40; i++ {
		m = map[string]interface{}{"a": m, "b": m}
	}
	h := &renderMapsHost{Data: m}
	done := make(chan struct{})
	go func() {
		cloneProps(h)
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("copying 40 levels of doubly shared maps did not finish: the copy is exponential")
	}
}
