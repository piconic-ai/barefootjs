package bf

import (
	"html/template"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

// Server components (#4100). The structs mirror what the go-template adapter
// generates: a server component's Props declares BfNoHost, a "use client"
// component's does not. The templates mirror the compiled ones: a server
// root writes bfServerHostAttrs and calls its children through
// bf_from_server; a client root writes bfHydrationAttrs and bfPropsAttr.

type srvAvatarProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	Name          string                 `json:"name"`
	Children      template.HTML          `json:"-"`
}

func newSrvAvatar(scope, parent, mount, name string) srvAvatarProps {
	return srvAvatarProps{
		ScopeID: scope, BfParent: parent, BfMount: mount,
		BfCallerProps: map[string]interface{}{"name": name}, Name: name,
	}
}

// A server component with a server child (Cell) and a client child (Avatar).
type srvRowProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfNoHost      bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	Token         string                 `json:"token"`
	CellSlot0     srvCellProps           `json:"-"`
	AvatarSlot1   srvAvatarProps         `json:"-"`
}

type srvCellProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfNoHost      bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
}

func newSrvRow(scope, parent, mount string) srvRowProps {
	return srvRowProps{
		ScopeID: scope, BfParent: parent, BfMount: mount,
		BfCallerProps: map[string]interface{}{"token": "tok_SECRET"}, Token: "tok_SECRET",
		CellSlot0:   srvCellProps{ScopeID: scope + "_s0", BfParent: scope, BfMount: "s0", BfCallerProps: map[string]interface{}{}},
		AvatarSlot1: newSrvAvatar(scope+"_s1", scope, "s1", "Ada"),
	}
}

// A "use client" component rendering the server Row.
type srvPanelProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	RowSlot0      srvRowProps            `json:"-"`
}

const serverTemplates = `{{define "Avatar" -}}
{{if .Scripts}}{{.Scripts.Register "/client/Avatar.js"}}{{end -}}
<b bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}} {{bfPropsAttr .}}>{{.Children}}</b>
{{- end}}
{{define "Cell" -}}
<td bf-s="{{bfScopeAttr .}}" {{bfServerHostAttrs .}}></td>{{bfServerScopeComment .}}<i></i>{{bfScopeCommentEnd .}}
{{- end}}
{{define "Row" -}}
<li bf-s="{{bfScopeAttr .}}" {{bfServerHostAttrs .}}>{{template "Cell" (bf_from_server "Cell" .CellSlot0)}}{{template "Avatar" (bf_from_server "Avatar" .AvatarSlot1)}}</li>
{{- end}}
{{define "Panel" -}}
{{if .Scripts}}{{.Scripts.Register "/client/Panel.js"}}{{end -}}
<div bf-s="{{bfScopeAttr .}}" {{bfHydrationAttrs .}} {{bfPropsAttr .}}>{{template "Row" .RowSlot0}}</div>
{{- end}}`

func serverRenderer(t *testing.T) *Renderer {
	t.Helper()
	root := template.New("").Funcs(FuncMap())
	root.Funcs(TemplateFuncMap(root))
	template.Must(root.Parse(serverTemplates))
	return NewRenderer(root, func(ctx *RenderContext) string {
		return string(ctx.ComponentHTML) + string(ctx.Scripts)
	})
}

func TestServerRootSerializesNothingAndItsClientChildIsARoot(t *testing.T) {
	props := newSrvRow("Row_test", "", "")
	out := serverRenderer(t).Render(RenderOptions{ComponentName: "Row", Props: &props})

	if strings.Contains(out, "tok_SECRET") {
		t.Fatalf("the server component's prop reached the output:\n%s", out)
	}
	root := regexp.MustCompile(`^<li bf-s="(srvRow_[a-z0-9]{6})" >`).FindStringSubmatch(out)
	if root == nil {
		t.Fatalf("server root: want bf-s alone (no bf-r, no bf-p, no host), got:\n%s", out)
	}
	// With no client component above, the server child names no host, and
	// takes its host's slot scope.
	cell := root[1] + "_s0"
	if !strings.Contains(out, `<td bf-s="`+cell+`" ></td><!--bf-scope:`+cell+`--><i></i><!--bf-/scope:`+cell+`-->`) {
		t.Fatalf("server child of a server root: want the scope id alone, got:\n%s", out)
	}
	// A client child of a server component is on its own: it mints an id from
	// the slot scope, and is not the slot.
	avatar := regexp.MustCompile(`<b bf-s="(srvAvatar_[a-z0-9]{6})" bf-r="" bf-p="\{&#34;name&#34;:&#34;Ada&#34;\}"></b>`)
	if !avatar.MatchString(out) {
		t.Fatalf("client child: want its own scope, bf-r and its own props, no bf-h / bf-m, got:\n%s", out)
	}
	if strings.Count(out, "bf-r") != 1 {
		t.Fatalf("want exactly one root, got:\n%s", out)
	}
	// The root registers its own script through the collector the server
	// components passed down; the server components register none.
	if !strings.Contains(out, `/client/Avatar.js`) {
		t.Fatalf("the client child's script was not registered:\n%s", out)
	}
	// The caller's value is untouched.
	if props.AvatarSlot1.BfIsRoot || props.AvatarSlot1.BfParent != props.ScopeID {
		t.Fatalf("bf_from_server mutated the caller's props: %+v", props.AvatarSlot1)
	}
}

func TestServerComponentsBelowAClientComponentKeepAHostLink(t *testing.T) {
	props := srvPanelProps{
		ScopeID:       "Panel_test",
		BfCallerProps: map[string]interface{}{},
		RowSlot0:      newSrvRow("Panel_test_s0", "Panel_test", "s0"),
	}
	out := serverRenderer(t).Render(RenderOptions{ComponentName: "Panel", Props: &props})

	// The walk skips them: each id starts with the client component's.
	panel := regexp.MustCompile(`<div bf-s="(srvPanel_[a-z0-9]{6})" bf-r="" bf-p="\{\}">`).FindStringSubmatch(out)
	if panel == nil {
		t.Fatalf("the client root: want its own id and payload, got:\n%s", out)
	}
	row, cell := panel[1]+"_s0", panel[1]+"_s0_s0"
	if !strings.Contains(out, `<li bf-s="`+row+`" bf-h="`+panel[1]+`" bf-m="s0">`) {
		t.Fatalf("server child of a client component: want its host link, got:\n%s", out)
	}
	if !strings.Contains(out, `<td bf-s="`+cell+`" bf-h="`+row+`" bf-m="s0"></td><!--bf-scope:`+cell+`|h=`+row+`|m=s0-->`) {
		t.Fatalf("server grandchild: want a host link on the element and the comment, got:\n%s", out)
	}
	// A client child down there is still its own root.
	if !regexp.MustCompile(`<b bf-s="srvAvatar_[a-z0-9]{6}" bf-r="" bf-p="\{&#34;name&#34;:&#34;Ada&#34;\}"></b>`).MatchString(out) {
		t.Fatalf("client child of the server child: want a root with its own props, got:\n%s", out)
	}
	if strings.Count(out, "bf-r") != 2 {
		t.Fatalf("want two roots (Panel and Avatar), got:\n%s", out)
	}
	if strings.Contains(out, "tok_SECRET") {
		t.Fatalf("the server component's prop reached the output:\n%s", out)
	}
	// Two levels below the page root, through a server component.
	if !strings.Contains(out, `/client/Avatar.js`) {
		t.Fatalf("the client child's script was not registered:\n%s", out)
	}
}

func TestIslandOfAServerComponentNamesNoHost(t *testing.T) {
	out := string(serverRenderer(t).Island("Row", newSrvRow("Row_x", "", ""), NewIslands()))
	if regexp.MustCompile(`bf-h=|\|h=`).MatchString(out) {
		t.Fatalf("a server-only tree in an island names no host:\n%s", out)
	}
	if strings.Count(out, "bf-r") != 1 || !strings.Contains(out, `bf-s="srvAvatar_`) {
		t.Fatalf("want the client child as the only root, got:\n%s", out)
	}
}

func TestFromServerLeavesAClientChildOfAClientComponentAlone(t *testing.T) {
	// A client component's template does not call bf_from_server: the child
	// keeps its slot identity and serializes nothing.
	root := template.New("").Funcs(FuncMap())
	template.Must(root.Parse(serverTemplates + `{{define "Host"}}{{template "Avatar" .}}{{end}}`))
	var b strings.Builder
	child := newSrvAvatar("Panel_test_s0", "Panel_test", "s0", "Ada")
	child.BfIsChild = true
	if err := root.ExecuteTemplate(&b, "Host", child); err != nil {
		t.Fatal(err)
	}
	if got, want := b.String(), `<b bf-s="Panel_test_s0" bf-h="Panel_test" bf-m="s0" ></b>`; got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
}

func TestFromServerRootCarriesTheRowsOverride(t *testing.T) {
	// bf_with_props patches a field per row; the root's payload follows it.
	base := newSrvAvatar("Page_test_s0", "Page_test", "s0", "shared")
	patched, err := WithProps(base, "Name", "row-b")
	if err != nil {
		t.Fatal(err)
	}
	root := FromServer("Avatar", patched).(srvAvatarProps)
	attr, err := BfPropsAttr(root)
	if err != nil {
		t.Fatal(err)
	}
	if want := template.HTMLAttr(`bf-p="{&#34;name&#34;:&#34;row-b&#34;}"`); attr != want {
		t.Fatalf("got %s, want %s", attr, want)
	}
	if base.BfCallerProps["name"] != "shared" {
		t.Fatalf("the shared instance's payload was changed: %v", base.BfCallerProps)
	}
}

func TestFromServerDoesNotSerializeCapturedChildren(t *testing.T) {
	base := newSrvAvatar("Page_test_s0", "Page_test", "s0", "Ada")
	withKids, err := WithChildren(base, template.HTML("<i>secret-markup</i>"))
	if err != nil {
		t.Fatal(err)
	}
	attr, err := BfPropsAttr(FromServer("Avatar", withKids))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(attr), "secret-markup") || strings.Contains(string(attr), "children") {
		t.Fatalf("captured markup reached bf-p: %s", attr)
	}
}

func TestFromServerPassesNonComponentValuesThrough(t *testing.T) {
	if got := FromServer("X", "datum"); got != "datum" {
		t.Fatalf("got %v", got)
	}
	cell := srvCellProps{ScopeID: "Page_test_s0"}
	if got := FromServer("Cell", cell).(srvCellProps); got.ScopeID != "Page_test_s0" || got.BfIsRoot {
		t.Fatalf("a server child must pass through unchanged, got %+v", got)
	}
}

// A JSX prop arrives as markup the server rendered: baked by the constructor
// (in the payload as template.HTML) or delivered per render by bf_with_props.
type srvCardProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	Title         string                 `json:"title"`
	Header        interface{}            `json:"header"`
	Footer        string                 `json:"footer"`
}

func TestFromServerDoesNotSerializeMarkupProps(t *testing.T) {
	base := srvCardProps{
		ScopeID: "Page_test_s0", BfParent: "Page_test", BfMount: "s0",
		BfCallerProps: map[string]interface{}{
			"title":  "T",
			"header": template.HTML("<b>baked-markup</b>"),
			"footer": "",
		},
		Title: "T", Header: template.HTML("<b>baked-markup</b>"),
	}
	// The field is a plain string, so the value loses its type there; the
	// payload keeps it.
	patched, err := WithProps(base, "Footer", template.HTML("<i>late-markup</i>"))
	if err != nil {
		t.Fatal(err)
	}
	attr, err := BfPropsAttr(FromServer("Card", patched))
	if err != nil {
		t.Fatal(err)
	}
	if want := template.HTMLAttr(`bf-p="{&#34;title&#34;:&#34;T&#34;}"`); attr != want {
		t.Fatalf("got %s, want %s", attr, want)
	}
	if _, kept := base.BfCallerProps["header"]; !kept {
		t.Fatalf("the caller's payload was changed: %v", base.BfCallerProps)
	}
}

// A loop row wrapper embeds its component's Props (the generated
// `<Parent><Child>LoopBodyProps`): the row component's own child slots live
// in the embedded struct, and are part of the row itself.
type srvRowWrapper struct {
	srvRowProps
	Label string `json:"-"`
}

type srvPageProps struct {
	ScopeID       string                 `json:"-"`
	BfIsRoot      bool                   `json:"-"`
	BfIsChild     bool                   `json:"-"`
	BfNoHost      bool                   `json:"-"`
	BfParent      string                 `json:"-"`
	BfMount       string                 `json:"-"`
	Scripts       *ScriptCollector       `json:"-"`
	Portals       *PortalCollector       `json:"-"`
	BfCallerProps map[string]interface{} `json:"-"`
	Rows          []srvRowWrapper        `json:"-"`
}

func TestPropagateServerVisitsTheSlotsOfAnEmbeddedRowProps(t *testing.T) {
	page := srvPageProps{
		ScopeID: "Page_test",
		Rows: []srvRowWrapper{
			{srvRowProps: newSrvRow("Page_test_s0", "Page_test", "s0"), Label: "a"},
		},
	}
	scripts := NewScriptCollector()
	PropagateServer(&page, scripts)

	row := page.Rows[0]
	if !row.BfNoHost {
		t.Fatalf("a server row of a server page names no host")
	}
	// The row's own slots, inside the embedded Props.
	if !row.CellSlot0.BfNoHost {
		t.Fatalf("a server child in the row's own template names no host in a server-only tree")
	}
	if row.AvatarSlot1.Scripts != scripts {
		t.Fatalf("the client child in the row's own template did not get the script collector")
	}
}

func TestRepropsKeepsTheCallersPayloadAndAppliesTheRowsOverride(t *testing.T) {
	// The constructor a rebuilder re-runs resolves defaults, and reports them
	// as if the caller had passed them. The payload is the caller's.
	type counterProps struct {
		ScopeID       string                 `json:"-"`
		Scripts       *ScriptCollector       `json:"-"`
		BfCallerProps map[string]interface{} `json:"-"`
		Initial       int                    `json:"initial"`
		Note          string                 `json:"note"`
	}
	RegisterReprops("srvRepropsCounter", func(base interface{}, kv ...interface{}) (interface{}, error) {
		b := base.(counterProps)
		b.Initial = kv[1].(int)
		b.BfCallerProps = map[string]interface{}{"initial": b.Initial, "note": b.Note}
		return b, nil
	})
	base := counterProps{
		ScopeID: "Page_test_s0", Initial: 0, Note: "fallback",
		BfCallerProps: map[string]interface{}{"initial": 0},
	}
	out, err := Reprops("srvRepropsCounter", base, "Initial", 7)
	if err != nil {
		t.Fatal(err)
	}
	got := out.(counterProps).BfCallerProps
	if len(got) != 1 || got["initial"] != 7 {
		t.Fatalf("want the caller's keys with the row's value, got %v", got)
	}
	if base.BfCallerProps["initial"] != 0 {
		t.Fatalf("the shared instance's payload was changed: %v", base.BfCallerProps)
	}
}

func TestRepropsLeavesOutAnOverrideTheRowDidNotPass(t *testing.T) {
	// A row with no value for the prop passes nothing, as a direct call
	// passing undefined does: the field keeps the resolved default and the
	// key is absent from the payload.
	type counterProps struct {
		ScopeID       string                 `json:"-"`
		Scripts       *ScriptCollector       `json:"-"`
		BfCallerProps map[string]interface{} `json:"-"`
		Label         string                 `json:"label"`
		Initial       int                    `json:"initial"`
	}
	RegisterReprops("srvRepropsUnpassed", func(base interface{}, kv ...interface{}) (interface{}, error) {
		b := base.(counterProps)
		// As a generated rebuilder: the Input is seeded from the base's
		// resolved field, so the constructor reports the default as passed.
		if !IsUndefined(kv[1]) {
			b.Initial = kv[1].(int)
		}
		b.BfCallerProps = map[string]interface{}{"label": b.Label, "initial": b.Initial}
		return b, nil
	})
	base := counterProps{
		ScopeID: "Page_test_s0", Label: "a", Initial: 7,
		BfCallerProps: map[string]interface{}{"label": "a", "initial": 3},
	}
	out, err := Reprops("srvRepropsUnpassed", base, "Initial", Undefined)
	if err != nil {
		t.Fatal(err)
	}
	got := out.(counterProps).BfCallerProps
	if _, has := got["initial"]; has || got["label"] != "a" {
		t.Fatalf("want the unpassed key left out, got %v", got)
	}
	if out.(counterProps).Initial != 7 {
		t.Fatalf("want the resolved default on the field, got %d", out.(counterProps).Initial)
	}
	if base.BfCallerProps["initial"] != 3 {
		t.Fatalf("the shared instance's payload was changed: %v", base.BfCallerProps)
	}
}

// A server component rendered into a streamed boundary (StreamRenderer +
// RenderFragment) gets the same treatment as a page render: its props stay on
// the server and its client child arrives as its own root.
func TestServerComponentInAStreamedBoundary(t *testing.T) {
	r := serverRenderer(t)
	sr := NewStreamRenderer(r.templates, func(ctx *RenderContext) string {
		return "<html><body>" + string(ctx.ComponentHTML) + "</body></html>"
	})

	page := NewIslands()
	rec := httptest.NewRecorder()
	w := &mockFlusher{ResponseRecorder: rec}
	err := sr.Stream(w, StreamOptions{
		ComponentName: "Cell",
		Props:         &srvCellProps{ScopeID: "Cell_page", BfCallerProps: map[string]interface{}{}},
		Boundaries: []AsyncBoundary{{
			ID:           "a0",
			FallbackHTML: "<p>Loading...</p>",
			Resolve: func() (string, error) {
				props := newSrvRow("Row_stream", "", "")
				html := r.RenderFragment(RenderOptions{ComponentName: "Row", Props: &props}, page)
				return string(html) + string(BfScripts(page.Scripts)), nil
			},
		}},
	})
	if err != nil {
		t.Fatalf("Stream: %v", err)
	}
	body := rec.Body.String()
	chunk := body[strings.Index(body, `<template bf-async-resolve="a0">`):]
	if strings.Contains(body, "tok_SECRET") {
		t.Fatalf("the server component's prop reached the stream:\n%s", body)
	}
	if !regexp.MustCompile(`<li bf-s="srvRow_[a-z0-9]{6}" >`).MatchString(chunk) {
		t.Fatalf("server root in the chunk: want bf-s alone, got:\n%s", chunk)
	}
	avatar := regexp.MustCompile(`<b bf-s="srvAvatar_[a-z0-9]{6}" bf-r="" bf-p="\{&#34;name&#34;:&#34;Ada&#34;\}"></b>`)
	if !avatar.MatchString(chunk) || strings.Count(chunk, "bf-r") != 1 {
		t.Fatalf("client child in the chunk: want one root with its own props, got:\n%s", chunk)
	}
	if !strings.Contains(chunk, `/client/Avatar.js`) {
		t.Fatalf("the client child's script did not reach the chunk:\n%s", chunk)
	}
}
