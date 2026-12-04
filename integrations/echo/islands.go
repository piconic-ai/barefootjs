package main

import (
	"bytes"
	"html/template"
	"net/http"

	bf "github.com/barefootjs/runtime/bf"
	"github.com/labstack/echo/v4"
)

// islandsHost is an app-owned html/template page (not compiled by
// BarefootJS) that embeds compiled components with `bf_island`. Each call is
// its own hydration root; the page emits every island's scripts once.
//
// Slots c and d render the SAME Toggle props value. Its ToggleItem rows are
// loop rows the generated constructor gave their own scope ids, so this is
// the case where each render must re-identify the rows: a click in one
// Toggle must not reach the other.
const islandsHost = `<section class="islands-host">
    <p class="host-note">This markup belongs to the app's own template.</p>
    <div class="island-slot" data-slot="a">{{bf_island "Counter" .A .Islands}}</div>
    <div class="island-slot" data-slot="b">{{bf_island "Counter" .B .Islands}}</div>
    <div class="island-slot" data-slot="c">{{bf_island "Toggle" .Toggle .Islands}}</div>
</section>
<section class="islands-twice">
    <div data-slot="d">{{bf_island "Toggle" .Toggle .Islands}}</div>
</section>`

func islandsHandler(c echo.Context) error {
	c.Response().Header().Set("Cache-Control", cacheableCacheControl)
	// bf_island renders from the compiled component set; the host template
	// itself is parsed on its own, so the component set is never cloned.
	host := template.Must(template.New("islands").
		Funcs(bf.FuncMap()).
		Funcs(bf.TemplateFuncMap(currentTemplates())).
		Parse(islandsHost))

	islands := bf.NewIslands()
	data := map[string]any{
		"A": NewCounterProps(CounterInput{Initial: bf.Some[float64](3)}),
		"B": NewCounterProps(CounterInput{Initial: bf.Some[float64](10)}),
		"Toggle": NewToggleProps(ToggleInput{
			ToggleItems: []ToggleSetting{
				{Label: "Setting 1", DefaultOn: bf.Some(true)},
				{Label: "Setting 2", DefaultOn: bf.Some(false)},
			},
		}),
		"Islands": islands,
	}
	var body bytes.Buffer
	if err := host.Execute(&body, data); err != nil {
		return err
	}
	return c.HTML(http.StatusOK, defaultLayout(&bf.RenderContext{
		Title:         "Islands - BarefootJS",
		Heading:       "Islands in a host template",
		ComponentHTML: template.HTML(body.String()),
		Scripts:       islands.ScriptTags(),
		Portals:       islands.PortalTags(),
	}))
}
