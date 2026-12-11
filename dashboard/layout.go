package main

import (
	"bytes"
	"fmt"
	"io"
	"io/fs"
	"strings"

	"gopkg.in/yaml.v3"
)

type dashboardLayout struct {
	Elements []dashboardElement          `yaml:"elements" json:"elements"`
	Sections map[string]dashboardSection `yaml:"sections" json:"sections,omitempty"`
	Tables   map[string]dashboardTable   `yaml:"tables" json:"tables,omitempty"`
}

type dashboardTable struct {
	Title    string                  `yaml:"title" json:"title,omitempty"`
	Caption  string                  `yaml:"caption" json:"caption,omitempty"`
	Measures []dashboardTableMeasure `yaml:"measures" json:"measures"`
}

type dashboardTableMeasure struct {
	Source string `yaml:"source" json:"source"`
	Metric string `yaml:"metric" json:"metric"`
	Title  string `yaml:"title" json:"title,omitempty"`
	Area   string `yaml:"area" json:"area,omitempty"`
}

type dashboardSection struct {
	Title       string `yaml:"title" json:"title,omitempty"`
	Description string `yaml:"description" json:"description,omitempty"`
}

type dashboardElement struct {
	Type        string `yaml:"type" json:"type"`
	Metric      string `yaml:"metric" json:"metric"`
	Source      string `yaml:"source" json:"source,omitempty"`
	LinkLabel   string `yaml:"link_label" json:"link_label,omitempty"`
	Title       string `yaml:"title" json:"title,omitempty"`
	Description string `yaml:"description" json:"description,omitempty"`
}

func loadDashboardLayout(content fs.FS, app application) (dashboardLayout, error) {
	const path = "web/dashboard.yaml"
	payload, err := fs.ReadFile(content, path)
	if err != nil {
		return dashboardLayout{}, fmt.Errorf("read %s: %w", path, err)
	}
	return parseDashboardLayout(payload, app)
}

func parseDashboardLayout(payload []byte, app application) (dashboardLayout, error) {
	const path = "dashboard YAML"
	var layout dashboardLayout
	decoder := yaml.NewDecoder(bytes.NewReader(payload))
	decoder.KnownFields(true)
	if err := decoder.Decode(&layout); err != nil {
		return layout, fmt.Errorf("decode %s: %w", path, err)
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return layout, fmt.Errorf("%s must contain exactly one YAML document", path)
	}
	if len(layout.Elements) == 0 {
		return layout, fmt.Errorf("%s: elements must contain at least one metric, trend, or summary", path)
	}
	for section := range layout.Sections {
		if section != "snapshot" && section != "measures" && section != "trends" {
			return layout, fmt.Errorf("%s: unknown section %q; use snapshot, measures, or trends", path, section)
		}
	}
	seen := make(map[string]bool)
	for index, element := range layout.Elements {
		label := fmt.Sprintf("%s: element %d", path, index+1)
		if element.Type != "metric" && element.Type != "trend" && element.Type != "summary" {
			return layout, fmt.Errorf("%s: type %q must be metric, trend, or summary", label, element.Type)
		}
		key := element.Type + ":" + element.Metric
		if element.Type == "summary" {
			switch element.Source {
			case "enrollment", "diversity", "success", "affordability", "campus":
			default:
				return layout, fmt.Errorf("%s: unknown summary source %q", label, element.Source)
			}
			if element.Metric != "" || strings.TrimSpace(element.Title) == "" || strings.TrimSpace(element.Description) == "" || strings.TrimSpace(element.LinkLabel) == "" {
				return layout, fmt.Errorf("%s: summary requires title, description, and link_label, and cannot use metric", label)
			}
			key = "summary:" + element.Source
		} else if element.Source != "" || element.LinkLabel != "" {
			return layout, fmt.Errorf("%s: source and link_label are only supported for summary elements", label)
		}
		if seen[key] {
			return layout, fmt.Errorf("%s: duplicate %s", label, key)
		}
		seen[key] = true
		if element.Type == "summary" {
			continue
		}
		for year, dataset := range app.overview.byYear {
			found := false
			for _, metric := range dataset.dataset.Metrics {
				if metric.MetricID == element.Metric && strings.TrimSpace(element.Metric) != "" {
					found = true
					break
				}
			}
			if !found {
				return layout, fmt.Errorf("%s: unknown metric %q in collection %s", label, element.Metric, year)
			}
		}
	}
	if err := validateDashboardTables(layout.Tables, app); err != nil {
		return layout, fmt.Errorf("%s: %w", path, err)
	}
	return layout, nil
}

func validateDashboardTables(tables map[string]dashboardTable, app application) error {
	topicSources := map[string]string{
		"diversity_composition":  "race",
		"diversity_institutions": "institutions",
		"success_outcomes":       "outcomes",
		"success_equity":         "subgroups",
		"affordability_income":   "income",
	}
	for name, table := range tables {
		if name != "values" && name != "history" && topicSources[name] == "" {
			return fmt.Errorf("unknown table %q; use values, history, diversity_composition, diversity_institutions, success_outcomes, success_equity, or affordability_income", name)
		}
		if len(table.Measures) == 0 {
			return fmt.Errorf("table %s: measures must contain at least one entry", name)
		}
		seen := make(map[string]bool)
		for index, measure := range table.Measures {
			label := fmt.Sprintf("table %s: measure %d", name, index+1)
			if name == "history" && (measure.Source != "overview" || measure.Area != "") {
				return fmt.Errorf("%s: history supports only overview measures and cannot use area", label)
			}
			if source := topicSources[name]; source != "" && (measure.Source != source || measure.Area != "") {
				return fmt.Errorf("%s: %s supports only %s measures and cannot use area", label, name, source)
			}
			key := measure.Source + ":" + measure.Metric
			if seen[key] {
				return fmt.Errorf("%s: duplicate %s", label, key)
			}
			seen[key] = true
			for year, overview := range app.overview.byYear {
				found := false
				switch measure.Source {
				case "overview":
					for _, metric := range overview.dataset.Metrics {
						found = found || metric.MetricID == measure.Metric
					}
				case "composition":
					found = measure.Metric == "women_share" || measure.Metric == "men_share"
				case "race":
					for _, category := range app.diversity.byYear[year].dataset.Categories {
						found = found || category.CategoryID == measure.Metric
					}
				case "outcomes":
					for _, outcome := range app.success.byYear[year].dataset.Outcomes {
						found = found || outcome.MetricID == measure.Metric
					}
				case "income":
					for _, band := range app.affordability.byYear[year].dataset.IncomeBands {
						found = found || band.BandID == measure.Metric
					}
				case "subgroups":
					if name != "success_equity" {
						return fmt.Errorf("%s: subgroups is only supported for success_equity", label)
					}
					for _, subgroup := range app.success.byYear[year].dataset.Subgroups {
						found = found || subgroup.SubgroupID == measure.Metric
					}
				case "institutions":
					if name != "diversity_institutions" {
						return fmt.Errorf("%s: institutions is only supported for diversity_institutions", label)
					}
					found = measure.Metric == "group" || measure.Metric == "diversity_index" || measure.Metric == "graduation_rate" || measure.Metric == "enrollment"
				default:
					return fmt.Errorf("%s: unknown source %q; use overview, composition, race, outcomes, or income", label, measure.Source)
				}
				if !found || strings.TrimSpace(measure.Metric) == "" {
					return fmt.Errorf("%s: unknown measure %q for source %s in collection %s", label, measure.Metric, measure.Source, year)
				}
			}
		}
	}
	return nil
}
