package main

import (
	"bytes"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"sync"

	"github.com/deglebe/flare"
)

func dashboardLayoutHandler(app application, path string, logger *slog.Logger) (flare.Handler, error) {
	layout := app.layout
	var lastRead []byte
	var validationError error
	read := func() error {
		payload, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if lastRead != nil && bytes.Equal(payload, lastRead) {
			return validationError
		}
		next, err := parseDashboardLayout(payload, app)
		lastRead, validationError = payload, err
		if err != nil {
			return err
		}
		layout = next
		return nil
	}
	if path != "" {
		if err := read(); err != nil {
			return nil, fmt.Errorf("load live dashboard layout %s: %w", path, err)
		}
	}
	var mutex sync.Mutex
	var lastError string
	return func(c *flare.Ctx) {
		mutex.Lock()
		defer mutex.Unlock()
		c.Response.Header.Set("Cache-Control", "no-store")
		if path != "" {
			c.Response.Header.Set("X-Dashboard-Layout-Live", "true")
			if err := read(); err != nil {
				if err.Error() != lastError {
					logger.Warn("dashboard layout edit rejected; keeping last valid layout", "file", path, "error", err)
					lastError = err.Error()
				}
			} else {
				lastError = ""
			}
		}
		c.JSON(http.StatusOK, layout)
	}, nil
}
