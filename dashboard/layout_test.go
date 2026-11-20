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
			layout, err := loadDashboardLayout(content, app.overview)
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
	if _, err := loadDashboardLayout(fstest.MapFS{}, app.overview); err == nil {
		t.Fatal("missing YAML was accepted")
	}
	collection := app.overview.byYear[app.overview.defaultYear]
	collection.dataset.Metrics = nil
	app.overview.byYear[app.overview.defaultYear] = collection
	if _, err := loadDashboardLayout(webAssets, app.overview); err == nil {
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
	for index, source := range []string{"enrollment", "diversity", "success", "affordability", "campus"} {
		if app.layout.Elements[index].Source != source {
			t.Fatalf("summary %d = %+v, want %s", index, app.layout.Elements[index], source)
		}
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
	content["web/dashboard.yaml"].Data = []byte("sections: {snapshot: {title: Overview}}\nelements:\n  - type: trend\n    metric: pell_share\n    title: Access over time\n  - type: summary\n    source: campus\n    title: Campus\n    description: Events\n    link_label: Explore\n")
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
	content["web/dashboard.yaml"].Data = []byte("elements: [{type: metric, metric: typo}]")
	if _, err := newRouter(content); err == nil {
		t.Fatal("server started with invalid configuration")
	}
}
