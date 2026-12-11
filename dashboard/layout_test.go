package main

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"strings"
	"testing"
	"testing/fstest"
)

func TestDashboardLayoutValidation(t *testing.T) {
	app, err := loadApplication(webAssets)
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name, yaml, want string
	}{
		{"empty", "elements: []", "at least one"},
		{"syntax", "elements: [", "decode"},
		{"unknown field", "element: []", "field element"},
		{"element typo", "elements: [{type: metric, metric: pell_share, titel: Access}]", "field titel"},
		{"type", "elements: [{type: html, metric: pell_share}]", "must be metric, trend, or summary"},
		{"metric", "elements: [{type: metric, metric: typo}]", "unknown metric"},
		{"missing metric", "elements: [{type: metric}]", "unknown metric"},
		{"unknown section", "sections: {typo: {title: Test}}\nelements: [{type: metric, metric: pell_share}]", "unknown section"},
		{"section typo", "sections: {trends: {titel: Test}}\nelements: [{type: metric, metric: pell_share}]", "field titel"},
		{"summary source", "elements: [{type: summary, source: typo}]", "unknown summary source"},
		{"summary labels", "elements: [{type: summary, source: campus}]", "summary requires"},
		{"summary metric", "elements: [{type: summary, source: campus, metric: pell_share, title: Campus, description: Events, link_label: Explore}]", "cannot use metric"},
		{"metric source", "elements: [{type: metric, metric: pell_share, source: campus}]", "only supported for summary"},
		{"trend link", "elements: [{type: trend, metric: pell_share, link_label: Explore}]", "only supported for summary"},
		{"duplicate summary", "elements: [{type: summary, source: campus, title: Campus, description: Events, link_label: Explore}, {type: summary, source: campus, title: Campus, description: Events, link_label: Explore}]", "duplicate"},
		{"duplicate", "elements: [{type: metric, metric: pell_share}, {type: metric, metric: pell_share}]", "duplicate"},
		{"multiple documents", "elements: [{type: metric, metric: pell_share}]\n---\nelements: []", "exactly one"},
		{"valid", "elements: [{type: trend, metric: pell_share, title: Access}, {type: metric, metric: retention_rate}]", ""},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			content := fstest.MapFS{"web/dashboard.yaml": {Data: []byte(test.yaml)}}
			layout, err := loadDashboardLayout(content, app)
			if test.want != "" {
				if err == nil || !strings.Contains(err.Error(), test.want) {
					t.Fatalf("error = %v, want %q", err, test.want)
				}
				return
			}
			if err != nil || len(layout.Elements) != 2 || layout.Elements[0].Title != "Access" {
				t.Fatalf("layout = %+v, error = %v", layout, err)
			}
		})
	}
	if _, err := loadDashboardLayout(fstest.MapFS{}, app); err == nil {
		t.Fatal("missing YAML was accepted")
	}
	collection := app.overview.byYear[app.overview.defaultYear]
	collection.dataset.Metrics = nil
	app.overview.byYear[app.overview.defaultYear] = collection
	if _, err := loadDashboardLayout(webAssets, app); err == nil {
		t.Fatal("metric missing from one collection was accepted")
	}
}

func TestDefaultSummaryLayout(t *testing.T) {
	app, err := loadApplication(webAssets)
	if err != nil {
		t.Fatal(err)
	}
	if len(app.layout.Elements) != 13 || len(app.layout.Sections) != 3 {
		t.Fatalf("unexpected default layout: %+v", app.layout)
	}
	if len(app.layout.Tables["values"].Measures) != 20 || len(app.layout.Tables["history"].Measures) != 6 {
		t.Fatalf("unexpected default tables: %+v", app.layout.Tables)
	}
	for name, count := range map[string]int{"diversity_composition": 9, "diversity_institutions": 4, "success_outcomes": 4, "success_equity": 14, "affordability_income": 5} {
		if len(app.layout.Tables[name].Measures) != count {
			t.Fatalf("table %s: got %d default measures, want %d", name, len(app.layout.Tables[name].Measures), count)
		}
	}
	for index, source := range []string{"enrollment", "diversity", "success", "affordability", "campus"} {
		if app.layout.Elements[index].Source != source {
			t.Fatalf("summary %d = %+v, want %s", index, app.layout.Elements[index], source)
		}
	}
}

func TestTopicTableValidation(t *testing.T) {
	app, err := loadApplication(webAssets)
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"diversity_composition", "diversity_institutions", "success_outcomes", "success_equity", "affordability_income"} {
		t.Run(name, func(t *testing.T) {
			measure := app.layout.Tables[name].Measures[0]
			tests := []struct {
				name     string
				measures []dashboardTableMeasure
				want     string
			}{
				{"valid", []dashboardTableMeasure{measure}, ""},
				{"empty", nil, "at least one"},
				{"duplicate", []dashboardTableMeasure{measure, measure}, "duplicate"},
				{"wrong source", []dashboardTableMeasure{{Source: "typo", Metric: measure.Metric}}, "supports only"},
				{"unknown metric", []dashboardTableMeasure{{Source: measure.Source, Metric: "typo"}}, "unknown measure"},
				{"area", []dashboardTableMeasure{{Source: measure.Source, Metric: measure.Metric, Area: "ignored"}}, "cannot use area"},
			}
			for _, test := range tests {
				t.Run(test.name, func(t *testing.T) {
					err := validateDashboardTables(map[string]dashboardTable{name: {Measures: test.measures}}, app)
					if test.want == "" && err != nil || test.want != "" && (err == nil || !strings.Contains(err.Error(), test.want)) {
						t.Fatalf("error = %v, want %q", err, test.want)
					}
				})
			}
		})
	}
	for _, source := range []string{"subgroups", "institutions"} {
		err := validateDashboardTables(map[string]dashboardTable{"values": {Measures: []dashboardTableMeasure{{Source: source, Metric: "men"}}}}, app)
		if err == nil || !strings.Contains(err.Error(), "only supported") {
			t.Fatalf("values accepted unsupported %s source: %v", source, err)
		}
	}
	collection := app.success.byYear[app.success.defaultYear]
	collection.dataset.Subgroups = nil
	app.success.byYear[app.success.defaultYear] = collection
	if err := validateDashboardTables(map[string]dashboardTable{"success_equity": app.layout.Tables["success_equity"]}, app); err == nil || !strings.Contains(err.Error(), "unknown measure") {
		t.Fatalf("missing collection subgroup accepted: %v", err)
	}
}

func TestDashboardTableValidation(t *testing.T) {
	app, err := loadApplication(webAssets)
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct{ name, yaml, want string }{
		{"unknown table", "typo: {measures: []}", "unknown table"},
		{"empty", "values: {measures: []}", "at least one"},
		{"unknown field", "values: {columns: []}", "field columns"},
		{"measure typo", "values: {measures: [{source: overview, metric: pell_share, titel: Access}]}", "field titel"},
		{"missing source", "values: {measures: [{metric: pell_share}]}", "unknown source"},
		{"unknown source", "values: {measures: [{source: typo, metric: pell_share}]}", "unknown source"},
		{"unknown metric", "values: {measures: [{source: overview, metric: typo}]}", "unknown measure"},
		{"composition metric", "values: {measures: [{source: composition, metric: typo}]}", "unknown measure"},
		{"race metric", "values: {measures: [{source: race, metric: typo}]}", "unknown measure"},
		{"outcome metric", "values: {measures: [{source: outcomes, metric: typo}]}", "unknown measure"},
		{"income metric", "values: {measures: [{source: income, metric: typo}]}", "unknown measure"},
		{"history source", "history: {measures: [{source: outcomes, metric: retention}]}", "only overview"},
		{"history area", "history: {measures: [{source: overview, metric: pell_share, area: Access}]}", "cannot use area"},
		{"duplicate", "values: {measures: [{source: overview, metric: pell_share}, {source: overview, metric: pell_share}]}", "duplicate"},
		{"valid", "values: {measures: [{source: income, metric: income_over_110, title: Higher income, area: Cost}, {source: overview, metric: retention_rate}]}", ""},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			payload := "elements: [{type: metric, metric: pell_share}]\ntables:\n  " + test.yaml
			layout, err := loadDashboardLayout(fstest.MapFS{"web/dashboard.yaml": {Data: []byte(payload)}}, app)
			if test.want != "" {
				if err == nil || !strings.Contains(err.Error(), test.want) {
					t.Fatalf("error = %v, want %q", err, test.want)
				}
			} else if err != nil || layout.Tables["values"].Measures[0].Title != "Higher income" {
				t.Fatalf("layout = %+v, error = %v", layout, err)
			}
		})
	}
	for _, source := range []string{"race", "outcomes", "income"} {
		t.Run("missing collection measure "+source, func(t *testing.T) {
			app, err := loadApplication(webAssets)
			if err != nil {
				t.Fatal(err)
			}
			year := app.overview.defaultYear
			switch source {
			case "race":
				collection := app.diversity.byYear[year]
				collection.dataset.Categories = nil
				app.diversity.byYear[year] = collection
			case "outcomes":
				collection := app.success.byYear[year]
				collection.dataset.Outcomes = nil
				app.success.byYear[year] = collection
			case "income":
				collection := app.affordability.byYear[year]
				collection.dataset.IncomeBands = nil
				app.affordability.byYear[year] = collection
			}
			if _, err := loadDashboardLayout(webAssets, app); err == nil || !strings.Contains(err.Error(), "unknown measure") {
				t.Fatalf("missing %s measure accepted: %v", source, err)
			}
		})
	}
}

func TestDashboardLayoutEndpointUsesYAML(t *testing.T) {
	content := fstest.MapFS{}
	err := fs.WalkDir(webAssets, "web", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		payload, err := fs.ReadFile(webAssets, path)
		content[path] = &fstest.MapFile{Data: payload}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	content["web/dashboard.yaml"].Data = []byte("sections: {snapshot: {title: Overview}}\ntables: {history: {title: Access history, measures: [{source: overview, metric: pell_share}]}}\nelements:\n  - type: trend\n    metric: pell_share\n    title: Access over time\n  - type: summary\n    source: campus\n    title: Campus\n    description: Events\n    link_label: Explore\n")
	router, err := newRouter(content)
	if err != nil {
		t.Fatal(err)
	}
	response := testRequest(t, router.Handler(), http.MethodGet, "/api/v1/dashboard-layout")
	var layout dashboardLayout
	if err := json.Unmarshal(response.Body(), &layout); err != nil {
		t.Fatal(err)
	}
	if response.StatusCode() != http.StatusOK || len(layout.Elements) != 2 || layout.Elements[0].Metric != "pell_share" || layout.Elements[1].Source != "campus" || layout.Sections["snapshot"].Title != "Overview" {
		t.Fatalf("unexpected configured layout: %+v", layout)
	}
	if layout.Tables["history"].Title != "Access history" || len(layout.Tables["history"].Measures) != 1 || layout.Tables["history"].Measures[0].Metric != "pell_share" {
		t.Fatalf("unexpected configured tables: %+v", layout.Tables)
	}
	content["web/dashboard.yaml"].Data = []byte("elements: [{type: metric, metric: typo}]")
	if _, err := newRouter(content); err == nil {
		t.Fatal("server started with invalid configuration")
	}
}
