package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestLiveDashboardLayout(t *testing.T) {
	path := filepath.Join(t.TempDir(), "dashboard.yaml")
	t.Setenv("DASHBOARD_LAYOUT_FILE", path)
	write := func(payload string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(payload), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("elements: [{type: metric, metric: pell_share, title: Original}]")
	var logs bytes.Buffer
	router, err := newRouterWithLogger(webAssets, slog.New(slog.NewTextHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	read := func(title string) {
		t.Helper()
		response := testRequest(t, router.Handler(), http.MethodGet, "/api/v1/dashboard-layout")
		if response.StatusCode() != http.StatusOK || string(response.Header.Peek("Cache-Control")) != "no-store" || string(response.Header.Peek("X-Dashboard-Layout-Live")) != "true" {
			t.Fatalf("unexpected live response: %s", response.Header.String())
		}
		var layout dashboardLayout
		if err := json.Unmarshal(response.Body(), &layout); err != nil {
			t.Fatal(err)
		}
		if len(layout.Elements) != 1 || layout.Elements[0].Title != title {
			t.Fatalf("layout = %+v, want title %q", layout, title)
		}
	}
	read("Original")
	write("elements: [{type: metric, metric: acceptance_rate, title: Updated}]")
	read("Updated")
	for _, invalid := range []string{"elements: [", "elements: [{type: metric, metric: typo}]"} {
		write(invalid)
		read("Updated")
		read("Updated")
	}
	if strings.Count(logs.String(), "edit rejected") != 2 {
		t.Fatalf("invalid edits should log once per error: %s", logs.String())
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	read("Updated")
	// A replacement save and a return to earlier valid contents must both work.
	replacement := path + ".new"
	if err := os.WriteFile(replacement, []byte("elements: [{type: metric, metric: pell_share, title: Original}]"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(replacement, path); err != nil {
		t.Fatal(err)
	}
	read("Original")
}

func TestLiveDashboardLayoutStartupErrors(t *testing.T) {
	path := filepath.Join(t.TempDir(), "dashboard.yaml")
	t.Setenv("DASHBOARD_LAYOUT_FILE", path)
	if _, err := newRouter(webAssets); err == nil || !strings.Contains(err.Error(), "load live dashboard layout") {
		t.Fatalf("missing file accepted: %v", err)
	}
	if err := os.WriteFile(path, []byte("elements: []"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := newRouter(webAssets); err == nil || !strings.Contains(err.Error(), "at least one") {
		t.Fatalf("invalid startup YAML accepted: %v", err)
	}
}

func TestEmbeddedDashboardLayoutIsNotLive(t *testing.T) {
	t.Setenv("DASHBOARD_LAYOUT_FILE", "")
	response := testRequest(t, testRouter(t), http.MethodGet, "/api/v1/dashboard-layout")
	if len(response.Header.Peek("X-Dashboard-Layout-Live")) != 0 || string(response.Header.Peek("Cache-Control")) != "no-store" {
		t.Fatalf("unexpected embedded response: %s", response.Header.String())
	}
}

func TestLiveDashboardLayoutConcurrentRequests(t *testing.T) {
	path := filepath.Join(t.TempDir(), "dashboard.yaml")
	t.Setenv("DASHBOARD_LAYOUT_FILE", path)
	if err := os.WriteFile(path, []byte("elements: [{type: metric, metric: pell_share}]"), 0600); err != nil {
		t.Fatal(err)
	}
	handler := testRouter(t)
	if err := os.WriteFile(path, []byte("elements: [{type: metric, metric: acceptance_rate}]"), 0600); err != nil {
		t.Fatal(err)
	}
	var requests sync.WaitGroup
	for range 8 {
		requests.Go(func() {
			response := testRequest(t, handler, http.MethodGet, "/api/v1/dashboard-layout")
			if response.StatusCode() != http.StatusOK {
				t.Errorf("status = %d", response.StatusCode())
			}
		})
	}
	requests.Wait()
}
