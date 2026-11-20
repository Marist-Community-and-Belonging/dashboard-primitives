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

func loadDashboardLayout(content fs.FS, overview datasetCollection[overviewDataset]) (dashboardLayout, error) {
	const path = "web/dashboard.yaml"
	payload, err := fs.ReadFile(content, path)
	if err != nil {
		return dashboardLayout{}, fmt.Errorf("read %s: %w", path, err)
	}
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
		for year, dataset := range overview.byYear {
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
	return layout, nil
}
