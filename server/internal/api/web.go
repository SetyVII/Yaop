package api

import (
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// Static hosting for the web client (docs/web-plan.md, product §18).
//
// Off by default: the operator passes -serve-web <dir> and the bundle is served from that
// directory only. There is no upload, no templating and no third-party origin: the client is
// a static SPA whose CSP forbids anything but 'self'.

// WebCSP is the Content-Security-Policy every HTML response carries. 'unsafe-inline' is only
// for style attributes (React writes layout inline); scripts never get it. 'wasm-unsafe-eval'
// lets the bundled Argon2id (spec/auth.md) compile its WebAssembly; it allows no JS eval.
const WebCSP = "default-src 'self'; " +
	"script-src 'self' 'wasm-unsafe-eval'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"img-src 'self' data: blob:; " +
	"media-src 'self' blob:; " +
	"font-src 'self'; " +
	"connect-src 'self'; " +
	"worker-src 'self' blob:; " +
	"object-src 'none'; " +
	"base-uri 'none'; " +
	"form-action 'self'; " +
	"frame-ancestors 'none'"

// SetWebRoot enables static hosting of the directory. Empty (the default) keeps the server a
// pure API.
func (s *Server) SetWebRoot(dir string) { s.webRoot = dir }

// SetPublicURL is the URL other devices use to reach this server (spec/sync.md §Server URL).
func (s *Server) SetPublicURL(u string) { s.publicURL = strings.TrimRight(strings.TrimSpace(u), "/") }

// webFileServer answers one static request. It never lists a directory, never follows a path
// outside the root and falls back to index.html for client-side routes.
func (s *Server) serveWeb(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	setWebHeaders(w)

	clean := path.Clean("/" + strings.TrimPrefix(r.URL.Path, "/"))
	if strings.Contains(clean, "..") {
		http.NotFound(w, r)
		return
	}
	file := filepath.Join(s.webRoot, filepath.FromSlash(strings.TrimPrefix(clean, "/")))
	if !withinRoot(s.webRoot, file) {
		http.NotFound(w, r)
		return
	}

	info, err := os.Stat(file)
	if err == nil && info.IsDir() {
		// A directory is a route, not a listing.
		file = filepath.Join(file, "index.html")
		info, err = os.Stat(file)
	}
	if err != nil || info.IsDir() {
		// SPA fallback: a route without an extension gets the shell, everything else is 404.
		if path.Ext(clean) != "" {
			http.NotFound(w, r)
			return
		}
		file = filepath.Join(s.webRoot, "index.html")
		if _, statErr := os.Stat(file); statErr != nil {
			http.NotFound(w, r)
			return
		}
	}

	if ext := filepath.Ext(file); ext != "" {
		if ct := mime.TypeByExtension(ext); ct != "" {
			w.Header().Set("Content-Type", ct)
		}
	}
	if strings.EqualFold(filepath.Base(file), "index.html") {
		w.Header().Set("Cache-Control", "no-cache")
	} else if strings.HasPrefix(clean, "/assets/") {
		// Content-hashed filenames: safe to cache forever, and the bundle gets smaller.
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFile(w, r, file)
}

func setWebHeaders(w http.ResponseWriter) {
	h := w.Header()
	h.Set("Content-Security-Policy", WebCSP)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Cross-Origin-Opener-Policy", "same-origin")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("Permissions-Policy", "geolocation=(), camera=(), microphone=(self), payment=()")
}

// withinRoot reports whether file stays inside root after cleaning (defence in depth on top of
// the http.Dir semantics of filepath.Join).
func withinRoot(root, file string) bool {
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return false
	}
	absFile, err := filepath.Abs(file)
	if err != nil {
		return false
	}
	rel, err := filepath.Rel(absRoot, absFile)
	if err != nil {
		return false
	}
	return rel == "." || (!strings.HasPrefix(rel, ".."+string(filepath.Separator)) && rel != "..")
}
