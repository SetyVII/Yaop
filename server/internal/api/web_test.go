package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// webBundle writes the smallest thing that behaves like `vite build`: an index.html, a hashed
// asset and a nested route target.
func webBundle(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		"index.html":       "<!doctype html><div id=root></div>",
		"assets/app-1.js":  "console.log('yaop')",
		"assets/app-1.css": ":root{--bg-canvas:#fff}",
		"favicon.svg":      "<svg/>",
	}
	for name, body := range files {
		full := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(full, []byte(body), 0o600); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}
	return dir
}

func TestServeWebDisabledByDefault(t *testing.T) {
	server, _, _, cleanup := setupTestServer(t)
	defer cleanup()
	rec := doRequest(t, server.Handler(), http.MethodGet, "/", "", nil, "")
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("static hosting must be off by default: got %d", rec.Code)
	}
}

func TestServeWebShieldsBundleWithCSP(t *testing.T) {
	server, _, _, cleanup := setupTestServer(t)
	defer cleanup()
	server.SetWebRoot(webBundle(t))
	h := server.Handler()

	rec := doRequest(t, h, http.MethodGet, "/", "", nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("index: got %d", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `id=root`) {
		t.Fatalf("index body: %q", rec.Body.String())
	}
	csp := rec.Header().Get("Content-Security-Policy")
	if !strings.HasPrefix(csp, "default-src 'self'") || strings.Contains(csp, "http") {
		t.Fatalf("CSP must be strict and third-party free: %q", csp)
	}
	for header, want := range map[string]string{
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy":        "no-referrer",
		"X-Frame-Options":        "DENY",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Fatalf("%s = %q, want %q", header, got, want)
		}
	}

	// Hashed assets are cacheable; the shell is not.
	asset := doRequest(t, h, http.MethodGet, "/assets/app-1.js", "", nil, "")
	if asset.Code != http.StatusOK || !strings.Contains(asset.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("asset: %d cache=%q", asset.Code, asset.Header().Get("Cache-Control"))
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("index cache = %q", cc)
	}
}

func TestServeWebSPAFallbackAnd404(t *testing.T) {
	server, _, _, cleanup := setupTestServer(t)
	defer cleanup()
	server.SetWebRoot(webBundle(t))
	h := server.Handler()

	route := doRequest(t, h, http.MethodGet, "/note/daily-2026-11-27", "", nil, "")
	if route.Code != http.StatusOK || !strings.Contains(route.Body.String(), `id=root`) {
		t.Fatalf("SPA route: %d %q", route.Code, route.Body.String())
	}
	missing := doRequest(t, h, http.MethodGet, "/assets/gone.js", "", nil, "")
	if missing.Code != http.StatusNotFound {
		t.Fatalf("missing asset must 404: %d", missing.Code)
	}
}

func TestServeWebRejectsTraversalAndNonReadMethods(t *testing.T) {
	server, _, _, cleanup := setupTestServer(t)
	defer cleanup()
	server.SetWebRoot(webBundle(t))
	h := server.Handler()

	for _, p := range []string{"/../go.mod", "/assets/../../go.mod", "/..%2fgo.mod"} {
		rec := doRequest(t, h, http.MethodGet, p, "", nil, "")
		if rec.Code == http.StatusOK && strings.Contains(rec.Body.String(), "module ") {
			t.Fatalf("traversal leaked through %s", p)
		}
	}
	post := doRequest(t, h, http.MethodPost, "/", "", nil, "")
	if post.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST on the bundle: %d", post.Code)
	}
}

func TestServeWebLeavesTheAPIAlone(t *testing.T) {
	server, _, token, cleanup := setupTestServer(t)
	defer cleanup()
	server.SetWebRoot(webBundle(t))
	h := server.Handler()

	health := doRequest(t, h, http.MethodGet, "/health", "", nil, "")
	if health.Code != http.StatusOK {
		t.Fatalf("health: %d", health.Code)
	}
	status := doRequest(t, h, http.MethodGet, "/v1/sync/status", token, nil, "")
	if status.Code != http.StatusOK {
		t.Fatalf("API must keep its auth: %d", status.Code)
	}
	anon := doRequest(t, h, http.MethodGet, "/v1/sync/status", "", nil, "")
	if anon.Code != http.StatusUnauthorized {
		t.Fatalf("API without token must stay 401 with the bundle on: %d", anon.Code)
	}
}
